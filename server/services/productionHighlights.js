// Production screen (Phase 154): "דגשים מהשיחות" — one AI summary of everything that was said with the
// customer during the sale (system calls, WhatsApp, notes on the card), kept only for what matters to
// running the event. Stored per lead in production_highlights and rebuilt on demand.
const pool = require('../db/pool');
const { openai } = require('./openaiClient');

const MODEL = process.env.HIGHLIGHTS_MODEL || process.env.BRIEF_ASSISTANT_MODEL || process.env.CONTRACT_ASSISTANT_MODEL || 'gpt-4.1';
const MAX_CHARS = 70000;

const GROUPS = [
  { key: 'promised',  title: 'הובטח ללקוח' },
  { key: 'food',      title: 'אוכל ושתייה' },
  { key: 'flow',      title: 'מהלך האירוע' },
  { key: 'space',     title: 'חלל, ציוד וספקים' },
  { key: 'attention', title: 'לשים לב' },
];

const dm = (d) => {
  const x = new Date(d);
  return isNaN(x.getTime()) ? '' : x.toLocaleDateString('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit' });
};
const clip = (s, n) => { s = String(s || '').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };

// Everything the venue has in writing about the conversations with this customer.
// Returns [{ id, label, at, text }] oldest first; `id` is what the model cites.
async function collectSources(leadId) {
  const [calls, notes, msgs, lead] = await Promise.all([
    pool.query(
      `SELECT id, started_at, direction, summary, transcript, analysis FROM calls
       WHERE lead_id = $1 AND status = 'completed' AND (summary IS NOT NULL OR transcript IS NOT NULL)
       ORDER BY started_at`, [leadId]),
    pool.query(
      `SELECT id, type, body, created_at FROM lead_interactions
       WHERE lead_id = $1 AND type IN ('note', 'meeting', 'call', 'email') AND body IS NOT NULL AND length(trim(body)) > 3
       ORDER BY created_at`, [leadId]),
    pool.query(
      `SELECT direction, body, timestamp FROM messages
       WHERE lead_id = $1 AND body IS NOT NULL AND length(trim(body)) > 1
       ORDER BY timestamp DESC LIMIT 400`, [leadId]),
    pool.query(`SELECT notes, production_notes FROM leads WHERE id = $1`, [leadId]),
  ]);
  const out = [];
  // system calls: the transcript when there is one (the summary is written for sales, not for production)
  const callInteractionIds = new Set();
  calls.rows.forEach((c, i) => {
    const text = c.transcript && c.transcript.length > 40 ? clip(c.transcript, 9000) : clip(c.summary, 3000);
    if (!text) return;
    out.push({ id: `C${i + 1}`, label: `שיחה ${dm(c.started_at)}`, at: c.started_at, kind: 'call', text });
  });
  (await pool.query(`SELECT interaction_id FROM calls WHERE lead_id = $1 AND interaction_id IS NOT NULL`, [leadId]))
    .rows.forEach(r => callInteractionIds.add(r.interaction_id));
  const TYPE = { note: 'הערה', meeting: 'פגישה', call: 'שיחה', email: 'מייל' };
  notes.rows.filter(n => !callInteractionIds.has(n.id)).forEach((n, i) => {
    out.push({ id: `N${i + 1}`, label: `${TYPE[n.type] || 'הערה'} ${dm(n.created_at)}`, at: n.created_at, kind: n.type, text: clip(n.body, 2500) });
  });
  // WhatsApp: one block per day, so the model can cite the day
  const byDay = new Map();
  msgs.rows.reverse().forEach(m => {
    const day = dm(m.timestamp);
    if (!byDay.has(day)) byDay.set(day, { at: m.timestamp, lines: [] });
    byDay.get(day).lines.push(`${m.direction === 'inbound' ? 'לקוח' : 'אנחנו'}: ${clip(m.body, 500)}`);
  });
  let w = 0;
  for (const [day, v] of byDay) out.push({ id: `W${++w}`, label: `וואטסאפ ${day}`, at: v.at, kind: 'whatsapp', text: clip(v.lines.join('\n'), 6000) });
  const l = lead.rows[0] || {};
  if (String(l.notes || '').trim()) out.push({ id: 'L1', label: 'הערות בכרטיס', at: null, kind: 'card', text: clip(l.notes, 3000) });
  if (String(l.production_notes || '').trim()) out.push({ id: 'L2', label: 'הערות הפקה', at: null, kind: 'card', text: clip(l.production_notes, 3000) });
  out.sort((a, b) => (a.at ? new Date(a.at).getTime() : Infinity) - (b.at ? new Date(b.at).getTime() : Infinity));
  return out;
}

// A cheap fingerprint of the sources: when it changes, the stored highlights are marked as out of date.
function fingerprint(sources) {
  return `${sources.length}:${sources.reduce((n, s) => n + s.text.length, 0)}`;
}

const SYSTEM = `You prepare a production manager of an events venue for an event. You get everything that was
said or written with the customer while the event was being sold (phone-call transcripts, WhatsApp, notes).
Each source starts with its id in square brackets, like [C2] or [W5].

Pull out ONLY what matters for RUNNING THE EVENT ITSELF and write it in Hebrew, as short lines a shift
manager can act on. Groups:
- promised: things the venue promised or agreed to give this customer that are not the standard — an extra
  hour, something included for free, an exception, a special arrangement.
- food: food and drink — choice of menu or dishes, vegetarians / vegans, allergies, kosher, alcohol, a cake
  or food the customer brings, special requests for the bar.
- flow: the run of the event — times, ceremony, speeches, a presentation, a surprise, music, dancing, when
  the customer or the suppliers arrive.
- space: the space, equipment and suppliers — seating, layout, projector, microphone, DJ, photographer,
  decoration, anything the customer brings or that has to be prepared.
- attention: things to be careful about — a sensitive guest or family situation, accessibility, children,
  something the customer was worried or unhappy about, a number that is still not final, a question that was
  left open.

Rules:
- Only facts that appear in the sources. Never guess, never complete a detail, never add general advice.
- Leave out everything that is only about the sale: prices, discounts, negotiation, payment terms, how the
  lead arrived, scheduling of sales calls and meetings, small talk.
- When something changed along the way, write only the latest state.
- One fact per line, at most 22 words. No duplicates between the groups. At most 7 lines per group; an empty
  group is fine.
- "source" is the id of the ONE source the line mainly comes from, exactly as given (for example "C2").

Return JSON: {"promised":[{"text":"…","source":"C1"}],"food":[],"flow":[],"space":[],"attention":[]}`;

async function generate(leadId, userId) {
  const sources = await collectSources(leadId);
  if (!sources.length) return { data: { groups: [] }, source_count: 0, generated_at: null, empty: true };
  // newest material is kept when everything does not fit
  let total = 0; const used = [];
  for (const s of [...sources].reverse()) {
    if (total + s.text.length > MAX_CHARS) continue;
    total += s.text.length; used.unshift(s);
  }
  const { rows: [lead] } = await pool.query(`SELECT name, event_name, event_type, event_date_text, event_date, guest_count FROM leads WHERE id = $1`, [leadId]);
  const head = `EVENT: ${[lead?.event_name, lead?.name, lead?.event_type, lead?.event_date_text || (lead?.event_date ? dm(lead.event_date) : ''), lead?.guest_count ? `${lead.guest_count} guests` : ''].filter(Boolean).join(' · ')}`;
  const res = await openai('production-highlights').chat.completions.create({
    model: MODEL,
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: `${head}\n\n${used.map(s => `[${s.id}] ${s.label}\n${s.text}`).join('\n\n')}` },
    ],
  });
  let out = {};
  try { out = JSON.parse(res.choices?.[0]?.message?.content || '{}'); } catch { out = {}; }
  const data = toData(out, used);
  data.counts = {
    calls: sources.filter(s => s.kind === 'call').length,
    whatsapp_days: sources.filter(s => s.kind === 'whatsapp').length,
    notes: sources.filter(s => !['call', 'whatsapp'].includes(s.kind)).length,
  };
  const fp = fingerprint(sources);
  const { rows: [row] } = await pool.query(
    `INSERT INTO production_highlights (lead_id, data, source_count, source_hash, generated_at, generated_by)
     VALUES ($1, $2, $3, $4, NOW(), $5)
     ON CONFLICT (lead_id) DO UPDATE SET data = $2, source_count = $3, source_hash = $4, generated_at = NOW(), generated_by = $5
     RETURNING generated_at`,
    [leadId, JSON.stringify(data), sources.length, fp, userId || null]);
  return { data, source_count: sources.length, generated_at: row.generated_at, stale: false };
}

// The model's answer → { groups: [{ key, title, items: [{ text, source }] }] }; `source` becomes the
// readable label ("שיחה 12/11"). Lines without text are dropped; an unknown source id is left out.
function toData(out, sources) {
  const label = Object.fromEntries(sources.map(s => [s.id, s.label]));
  const seen = new Set();
  const groups = GROUPS.map(g => ({
    key: g.key, title: g.title,
    items: (Array.isArray(out?.[g.key]) ? out[g.key] : [])
      .map(x => ({ text: String((x && x.text) || (typeof x === 'string' ? x : '') || '').trim().slice(0, 300), source: label[String(x && x.source || '').replace(/[\[\]\s]/g, '')] || '' }))
      .filter(x => x.text && !seen.has(x.text) && seen.add(x.text))
      .slice(0, 7),
  })).filter(g => g.items.length);
  return { groups };
}

// What is stored + whether new conversations arrived since.
async function load(leadId) {
  const [{ rows: [row] }, sources] = await Promise.all([
    pool.query(`SELECT data, source_count, source_hash, generated_at FROM production_highlights WHERE lead_id = $1`, [leadId]),
    collectSources(leadId),
  ]);
  return {
    data: row?.data || null,
    generated_at: row?.generated_at || null,
    source_count: sources.length,
    stale: !!row && row.source_hash !== fingerprint(sources),
  };
}

// Plain text of the stored highlights — one of the brief assistant's sources.
function asText(data) {
  return (data?.groups || []).map(g => `${g.title}:\n${g.items.map(i => `- ${i.text}${i.source ? ` (${i.source})` : ''}`).join('\n')}`).join('\n\n');
}

module.exports = { GROUPS, collectSources, generate, load, toData, asText, fingerprint };
