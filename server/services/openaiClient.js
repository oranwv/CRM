// One OpenAI client for the whole server, with usage metering.
//
//   const { openai } = require('./openaiClient');
//   openai('deal-advisor').chat.completions.create({...})   // same API as the SDK
//
// Every chat completion / transcription is written to `ai_usage` with tokens, audio
// seconds and an estimated USD cost (price table below), tagged with the feature that
// made the call. The costs panel in ניהול reads that table — nothing else changes for
// callers. Streaming calls get `stream_options.include_usage` added so the final chunk
// carries the token counts.
const { OpenAI } = require('openai');
const pool = require('../db/pool');

// USD per 1M tokens (input, output) / per minute of audio. Update when OpenAI changes prices.
const PRICES = {
  'gpt-4o':               { input: 2.50, output: 10.00 },
  'gpt-4o-mini':          { input: 0.15, output: 0.60 },
  'gpt-4.1':              { input: 2.00, output: 8.00 },
  'gpt-4.1-mini':         { input: 0.40, output: 1.60 },
  'gpt-6.2-sol':          { input: 2.00, output: 10.00 }, // prices read from OpenAI's pricing page, 2026-12-02
  'gpt-6.2-astra':        { input: 8.00, output: 40.00 },
  'gpt-6.1-sol':          { input: 2.00, output: 10.00 },
  'gpt-6-astra':          { input: 10.00, output: 50.00 },
  'whisper-1':            { perMinute: 0.006 },
  'gpt-transcribe':       { perMinute: 0.0045 },
  'gpt-4o-transcribe':    { perMinute: 0.006 },
  'gpt-4o-mini-transcribe': { perMinute: 0.003 },
};

function priceFor(model) {
  if (PRICES[model]) return PRICES[model];
  // Dated ids ("gpt-4o-mini-2024-07-18") are priced by their LONGEST matching name. Taking the first
  // match priced every dated gpt-4o-mini call as gpt-4o — about 17 times too much (found 2026-12-02).
  const base = Object.keys(PRICES).filter(k => model?.startsWith(k)).sort((x, y) => y.length - x.length)[0];
  return base ? PRICES[base] : null;
}

function estimateCost(model, { inputTokens = 0, outputTokens = 0, audioSeconds = 0 }) {
  const p = priceFor(model);
  if (!p) return null;
  let usd = 0;
  if (p.input)  usd += (inputTokens / 1e6) * p.input;
  if (p.output) usd += (outputTokens / 1e6) * p.output;
  if (p.perMinute) usd += (audioSeconds / 60) * p.perMinute;
  return Math.round(usd * 1e6) / 1e6;
}

async function record({ feature, model, inputTokens = 0, outputTokens = 0, audioSeconds = 0, meta = null }) {
  const cost = estimateCost(model, { inputTokens, outputTokens, audioSeconds });
  try {
    await pool.query(
      `INSERT INTO ai_usage (provider, feature, model, input_tokens, output_tokens, audio_seconds, cost_usd, meta)
       VALUES ('openai', $1, $2, $3, $4, $5, $6, $7)`,
      [feature || 'unknown', model || null, inputTokens || 0, outputTokens || 0, Math.round(audioSeconds || 0), cost, meta ? JSON.stringify(meta) : null]
    );
  } catch (err) {
    console.error('[ai_usage] record failed:', err.message);
  }
}

function splitMeta(split, model, usage) {
  const p = priceFor(model);
  const total = split ? Object.values(split).reduce((a, b) => a + (Number(b) || 0), 0) : 0;
  if (!split || !p?.input || !total || !usage) return null;
  const inputUsd = ((usage.prompt_tokens || 0) / 1e6) * p.input;
  const usd = {};
  for (const [k, v] of Object.entries(split)) usd[k] = Math.round(inputUsd * ((Number(v) || 0) / total) * 1e6) / 1e6;
  usd.output = Math.round((((usage.completion_tokens || 0) / 1e6) * (p.output || 0)) * 1e6) / 1e6;
  return { usd };
}

let _raw = null;
function raw() {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY is not set');
  if (!_raw) _raw = new OpenAI({ apiKey: key });
  return _raw;
}

// Wraps an async iterable stream so the usage chunk (last one) is recorded when consumed.
function meteredStream(stream, feature, model) {
  const it = stream[Symbol.asyncIterator]();
  let usage = null;
  const wrapped = {
    [Symbol.asyncIterator]() { return this; },
    async next() {
      const r = await it.next();
      if (!r.done && r.value?.usage) usage = r.value.usage;
      if (r.done) {
        record({ feature, model, inputTokens: usage?.prompt_tokens, outputTokens: usage?.completion_tokens });
      }
      return r;
    },
    async return(v) { if (usage) record({ feature, model, inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens }); return it.return ? it.return(v) : { done: true, value: v }; },
    controller: stream.controller,
  };
  return wrapped;
}

// ── Model upgrades (Phase 166, 2026-12-02) ───────────────────────────────────────────────────
// Oran: the contract assistant "feels too dumb" on gpt-4.1 → everything that ran on gpt-4.1 /
// gpt-4o moves to GPT-6.2 Sol (same price tier). Callers keep naming the model they were written
// for; the swap happens here, so there is one place to change and one safety net:
//  - a parameter the new model refuses (temperature, max_tokens, …) is dropped / converted and the
//    call is repeated;
//  - if the new model still refuses the call (400 / 403 / 404), the call runs on the model the
//    caller asked for, and the upgrade is skipped for 10 minutes — a feature never breaks because
//    of the upgrade.
// OPENAI_MODEL_UPGRADES=off turns all of it off. FEATURE_UPGRADES moves one feature regardless of
// its model (used for features on gpt-4o-mini, where the move costs more and is the owner's call).
const UPGRADES = { 'gpt-4.1': 'gpt-6.2-sol', 'gpt-4o': 'gpt-6.2-sol' };
const FEATURE_UPGRADES = {
  'assistant-chat': 'gpt-6.2-sol', // the general assistant (AI button) — Oran, 2.12.2026: ≈ $0.03 → ≈ $0.5 a month at November volume
};
const droppedParams = new Map(); // model → Set of params it refused
const brokenUntil = new Map();   // model → timestamp until which the upgrade is skipped

function upgradedModel(feature, model) {
  if (process.env.OPENAI_MODEL_UPGRADES === 'off') return model;
  const to = FEATURE_UPGRADES[feature] || UPGRADES[model];
  if (!to || (brokenUntil.get(to) || 0) > Date.now()) return model;
  return to;
}
// Params without what this model is known to refuse. Reasoning models count their thinking
// inside the completion budget, so a small max_tokens is widened when it is converted.
function fitParams(params, model) {
  const refused = droppedParams.get(model);
  if (!refused) return params;
  const p = { ...params };
  for (const k of refused) {
    if (k === 'max_tokens' && p.max_tokens != null) { p.max_completion_tokens = Math.max(Number(p.max_tokens) * 4, 6000); delete p.max_tokens; }
    else delete p[k];
  }
  return p;
}
const ADJUSTABLE = ['temperature', 'max_tokens', 'top_p', 'presence_penalty', 'frequency_penalty', 'logit_bias', 'seed'];
// Runs one chat completion on the upgraded model with the safety net above. → { res, model }
async function createWithUpgrade(client, feature, params, options) {
  const wanted = params.model;
  const model = upgradedModel(feature, wanted);
  if (model === wanted) return { res: await client.chat.completions.create(params, options), model };
  for (let i = 0; i < 4; i++) {
    try {
      return { res: await client.chat.completions.create({ ...fitParams(params, model), model }, options), model };
    } catch (err) {
      const status = err?.status || err?.response?.status;
      const msg = String(err?.error?.message || err?.message || '');
      const refused = status === 400 ? ADJUSTABLE.find(k => params[k] != null && !(droppedParams.get(model) || new Set()).has(k) && msg.includes(k)) : null;
      if (refused) { droppedParams.set(model, new Set([...(droppedParams.get(model) || []), refused])); continue; }
      if (![400, 403, 404].includes(status)) throw err; // rate limits / outages are not the upgrade's fault
      brokenUntil.set(model, Date.now() + 10 * 60 * 1000);
      console.error(`[openai] ${feature}: ${model} refused the call (${status}: ${msg.slice(0, 200)}) — running on ${wanted}`);
      break;
    }
  }
  return { res: await client.chat.completions.create(params, options), model: wanted };
}

// Returns an object with the same shape callers already use:
//   .chat.completions.create(...)  and  .audio.transcriptions.create(...)
function openai(feature = 'unknown') {
  const client = raw();
  return {
    chat: {
      completions: {
        // `usageSplit` (not an OpenAI param): { part: characters } of what the input was made of —
        // the input cost is divided between the parts in that proportion and kept in meta.usd,
        // with the output under `output` (costs panel: what a call summary is made of).
        async create({ usageSplit, ...params }, options) {
          if (params.stream) {
            const { res: stream, model } = await createWithUpgrade(client, feature, { ...params, stream_options: { include_usage: true, ...(params.stream_options || {}) } }, options);
            return meteredStream(stream, feature, model);
          }
          const { res } = await createWithUpgrade(client, feature, params, options);
          record({ feature, model: res.model || params.model, inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens,
            meta: splitMeta(usageSplit, res.model || params.model, res.usage) });
          return res;
        },
      },
    },
    audio: {
      transcriptions: {
        // Pass `audioSeconds` (not an OpenAI param) when the caller knows the duration; otherwise
        // the size of the uploaded bytes is used as a rough estimate (~16 KB/s for webm/mp3 voice).
        async create({ audioSeconds, ...params }, options) {
          const res = await client.audio.transcriptions.create(params, options);
          let seconds = Number(audioSeconds) || 0;
          if (!seconds) {
            const size = params.file?.size || params.file?.length || 0;
            seconds = size ? Math.max(1, Math.round(size / 16000)) : 0;
          }
          record({ feature, model: params.model, audioSeconds: seconds });
          return res;
        },
      },
    },
    _raw: client,
  };
}

module.exports = {
  upgradedModel, UPGRADES, FEATURE_UPGRADES, openai, record, estimateCost, PRICES };
