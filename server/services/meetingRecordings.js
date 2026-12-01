// Meeting recordings (Phase 160) — a whole meeting with a customer (sales or production) is
// recorded, transcribed and summarised.
//
// The recorder (the CRM in the browser now, the dialer app next) cuts the recording into short
// parts and uploads each part as soon as it is ready, so a one-hour meeting never has to fit in
// one upload, and whatever was recorded before a dead battery or a closed tab is already here.
// Each part is transcribed when it arrives; when the meeting ends the parts are joined, the
// important details are pulled out (dates, prices, special offers, number of guests, what was
// promised), a "פגישה" entry is written in the lead's timeline, and for a production meeting the
// transcript also goes into the brief's "תיעוד פגישת הפקה", where the brief assistant reads it.
//
// Audio follows the same retention rule as call recordings (recordingRetention.js): deleted one
// month after a lead was lost / two months after an event was completed. The text stays.
const pool = require('../db/pool');
const { toFile } = require('openai');
const { openai } = require('./openaiClient');
const { biz } = require('./businessProfile');

const TRANSCRIBE_MODEL = process.env.MEETING_TRANSCRIBE_MODEL || 'gpt-transcribe';
const FALLBACK_MODEL   = 'whisper-1';
const SUMMARY_MODEL    = process.env.MEETING_SUMMARY_MODEL || process.env.CONTRACT_ASSISTANT_MODEL || 'gpt-4.1';
const STALE_MINUTES    = 20;   // no new part for this long while "recording" → the recorder is gone
const KINDS = ['sales', 'production'];

const str = (v) => (v === null || v === undefined ? '' : String(v)).trim();
const extOf = (mime = '') => (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('mpeg') ? 'mp3' : mime.includes('wav') ? 'wav' : 'webm');

/* ───────────── transcription of one part ───────────── */

async function transcribeBuffer(buffer, mime, seconds, before) {
  const mk = () => toFile(buffer, `part.${extOf(mime)}`, { type: mime || 'audio/webm' });
  // the venue's vocabulary + the end of the previous part, so a sentence cut between two parts reads on
  const prompt = `פגישה של ${biz().name || 'מקום אירועים'} עם לקוח על אירוע: תאריך, מספר אורחים, מחיר לאורח, חבילה, מקדמה, תפריט, בר, הצעת מחיר, חוזה.${before ? ` ${before.slice(-200)}` : ''}`;
  try {
    const t = await openai('meeting-recording').audio.transcriptions.create({ model: TRANSCRIBE_MODEL, file: await mk(), language: 'he', prompt, audioSeconds: seconds });
    if (str(t.text)) return t.text.trim();
  } catch (e) {
    console.error(`[Meeting] ${TRANSCRIBE_MODEL} failed, falling back to ${FALLBACK_MODEL}:`, e.message);
  }
  const t = await openai('meeting-recording').audio.transcriptions.create({ model: FALLBACK_MODEL, file: await mk(), language: 'he', prompt, audioSeconds: seconds });
  return str(t.text);
}

// Transcribe one stored part. `buffer` is passed when the part has just been uploaded; otherwise
// the audio is fetched back from storage.
async function transcribeChunk(chunkId, buffer) {
  const { rows: [c] } = await pool.query(`SELECT * FROM meeting_recording_chunks WHERE id = $1`, [chunkId]);
  if (!c || c.transcribed_at) return;
  try {
    if (!buffer) {
      if (!c.stored_name) throw new Error('the audio is no longer stored');
      const { getSignedUrl } = require('./storageService');
      const res = await fetch(await getSignedUrl(c.stored_name, 300));
      if (!res.ok) throw new Error(`storage answered ${res.status}`);
      buffer = Buffer.from(await res.arrayBuffer());
    }
    const { rows: [prev] } = await pool.query(
      `SELECT transcript FROM meeting_recording_chunks WHERE recording_id = $1 AND seq < $2 AND transcript IS NOT NULL ORDER BY seq DESC LIMIT 1`, [c.recording_id, c.seq]);
    const text = await transcribeBuffer(buffer, c.mime, c.seconds, prev?.transcript || '');
    await pool.query(`UPDATE meeting_recording_chunks SET transcript = $2, transcribed_at = NOW(), error = NULL WHERE id = $1`, [chunkId, text]);
  } catch (err) {
    console.error('[Meeting] part', c.recording_id, '#' + c.seq, 'transcription error:', err.message);
    await pool.query(`UPDATE meeting_recording_chunks SET error = $2 WHERE id = $1`, [chunkId, String(err.message).slice(0, 300)]);
  }
}

/* ───────────── the important details ───────────── */

const SYSTEM = `You read the transcript of a meeting between an events venue and a customer and write, in Hebrew,
what the venue's team needs to keep from it. The transcript was made automatically from a phone lying
on the table: there are no speaker names, and words may be misheard — when a detail is unclear, say so
instead of guessing.

Return JSON:
{
 "summary": ["<4–8 short lines: what the meeting was about and where things stand now>"],
 "dates": ["<every date or time that was said and what it is for — event date, alternatives, a deadline, a next meeting>"],
 "guests": ["<everything said about the number of people: the number, a range, children, changes>"],
 "prices": ["<every price, budget, discount or payment term that was said, with who said it when that is clear>"],
 "special_offers": ["<anything offered or agreed that is not standard: an extra included, an upgrade, an exception, a condition>"],
 "promised": ["<what the venue's side undertook to do or to send, and what the customer undertook>"],
 "event_details": ["<what was decided or asked about the event itself: menu, bar, schedule, space, music, suppliers, special requests, sensitivities>"],
 "open_questions": ["<what was left open or has to be checked>"],
 "next_steps": ["<what happens next and who does it>"],
 "fields": { "event_date_text": "<the event date as said, only if one clear date was agreed>", "event_time": "<HH:MM start, only if said>", "event_end_time": "<HH:MM end, only if said>", "guest_count": "<a number or a range like 110-130, only if said>", "event_type": "<only if said>", "budget": "<the customer's budget, only if the customer said one>" }
}
Rules:
- Only what was said in the meeting. Never invent or complete a number, a date or a name.
- Keep numbers exactly as said. A price always comes with what it is for (per guest, total, before / including VAT) when that was said.
- Short lines, one fact each. An empty list is fine. Leave a field of "fields" out when it was not clearly said.
- Small talk and the venue's standard sales pitch are not part of the summary.`;

const SECTIONS = [
  ['summary', 'סיכום'], ['dates', 'תאריכים ושעות'], ['guests', 'כמות אנשים'], ['prices', 'מחירים ותשלום'],
  ['special_offers', 'הצעות מיוחדות'], ['promised', 'מה הובטח'], ['event_details', 'פרטי האירוע'],
  ['open_questions', 'נשאר פתוח'], ['next_steps', 'הצעדים הבאים'],
];
const FIELD_KEYS = ['event_date_text', 'event_time', 'event_end_time', 'guest_count', 'event_type', 'budget'];

function cleanSummary(out) {
  const res = {};
  for (const [k] of SECTIONS) {
    res[k] = (Array.isArray(out?.[k]) ? out[k] : (str(out?.[k]) ? [out[k]] : [])).map(x => str(x).slice(0, 400)).filter(Boolean).slice(0, 20);
  }
  res.fields = {};
  for (const k of FIELD_KEYS) { const v = str(out?.fields?.[k]).slice(0, 100); if (v) res.fields[k] = v; }
  return res;
}

async function summarise(transcript, rec, lead) {
  const head = `MEETING: ${rec.kind === 'production' ? 'production meeting (the event is already closed; the details of the event are being finalised)' : 'sales meeting'} · CUSTOMER: ${[lead?.name, lead?.event_type, lead?.event_date_text].filter(Boolean).join(' · ') || 'unknown'}`;
  // a one-hour meeting fits in one request; anything far beyond that keeps its beginning and its end
  const text = transcript.length > 120000 ? `${transcript.slice(0, 60000)}\n[…]\n${transcript.slice(-60000)}` : transcript;
  const res = await openai('meeting-summary').chat.completions.create({
    model: SUMMARY_MODEL, temperature: 0.1, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: `${head}\n\nTRANSCRIPT:\n${text}` }],
  });
  let out = {};
  try { out = JSON.parse(res.choices?.[0]?.message?.content || '{}'); } catch { out = {}; }
  return cleanSummary(out);
}

function summaryText(summary) {
  return SECTIONS.filter(([k]) => (summary?.[k] || []).length)
    .map(([k, title]) => `${title}:\n${summary[k].map(l => `• ${l}`).join('\n')}`).join('\n\n');
}

/* ───────────── end of a meeting ───────────── */

const finalising = new Set();
async function finalise(id) {
  if (finalising.has(id)) return;
  finalising.add(id);
  try {
    const { rows: [rec] } = await pool.query(`SELECT * FROM meeting_recordings WHERE id = $1`, [id]);
    if (!rec || rec.status === 'done') return;
    await pool.query(`UPDATE meeting_recordings SET status = 'processing', ended_at = COALESCE(ended_at, NOW()) WHERE id = $1`, [id]);
    // parts that are not transcribed yet (the upload-time attempt failed or is still running): two more tries
    for (let attempt = 0; attempt < 2; attempt++) {
      const { rows: left } = await pool.query(`SELECT id FROM meeting_recording_chunks WHERE recording_id = $1 AND transcribed_at IS NULL ORDER BY seq`, [id]);
      if (!left.length) break;
      for (const c of left) await transcribeChunk(c.id);
    }
    const { rows: chunks } = await pool.query(`SELECT seq, seconds, transcript, transcribed_at FROM meeting_recording_chunks WHERE recording_id = $1 ORDER BY seq`, [id]);
    if (!chunks.length) {
      await pool.query(`UPDATE meeting_recordings SET status = 'failed', error = 'לא הגיעה הקלטה' WHERE id = $1`, [id]);
      return;
    }
    const missing = chunks.filter(c => !c.transcribed_at).length;
    const transcript = chunks.map(c => str(c.transcript)).filter(Boolean).join('\n');
    const seconds = rec.seconds || chunks.reduce((n, c) => n + (c.seconds || 0), 0);
    if (!transcript) {
      await pool.query(`UPDATE meeting_recordings SET status = 'failed', seconds = $2, error = $3 WHERE id = $1`,
        [id, seconds, missing ? 'התמלול נכשל – אפשר לנסות שוב' : 'לא זוהה דיבור בהקלטה']);
      return;
    }
    const { rows: [lead] } = await pool.query(`SELECT name, event_type, event_date_text FROM leads WHERE id = $1`, [rec.lead_id]);
    let summary = null, error = missing ? `${missing} חלקים מההקלטה לא תומללו` : null;
    try { summary = await summarise(transcript, rec, lead); }
    catch (e) { console.error('[Meeting] summary error:', e.message); error = 'התמלול מוכן, הסיכום נכשל – אפשר לנסות שוב'; }

    // timeline entry (once)
    let interactionId = rec.interaction_id;
    const mins = Math.max(1, Math.round(seconds / 60));
    const body = `🎙 ${rec.kind === 'production' ? 'פגישת הפקה' : 'פגישת מכירה'} מוקלטת (${mins} דק')${summary ? `\n\n${summaryText(summary)}` : '\n\nהתמלול מוכן. הסיכום לא הצליח.'}`;
    if (interactionId) await pool.query(`UPDATE lead_interactions SET body = $2 WHERE id = $1`, [interactionId, body]);
    else {
      const { rows: [it] } = await pool.query(
        `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, source) VALUES ($1, 'meeting', NULL, $2, $3, 'meeting-recording') RETURNING id`,
        [rec.lead_id, body, rec.started_by]);
      interactionId = it.id;
      await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [rec.lead_id]);
    }
    // production meeting: the transcript goes into the brief's meeting notes (once), next to what is there
    if (rec.kind === 'production' && !rec.brief_noted_at) {
      const block = `— הקלטת פגישת הפקה, ${new Date(rec.started_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Jerusalem' })} —\n${transcript}`;
      await pool.query(
        `INSERT INTO event_briefs (lead_id, data, updated_at, updated_by) VALUES ($1, jsonb_build_object('meeting_notes', $2::text), NOW(), $3)
         ON CONFLICT (lead_id) DO UPDATE SET
           data = jsonb_set(event_briefs.data, '{meeting_notes}', to_jsonb(
             CASE WHEN COALESCE(btrim(event_briefs.data->>'meeting_notes'), '') = '' THEN $2::text
                  ELSE (event_briefs.data->>'meeting_notes') || E'\\n\\n' || $2::text END)),
           updated_at = NOW(), updated_by = $3`,
        [rec.lead_id, block, rec.started_by]);
      await pool.query(`UPDATE meeting_recordings SET brief_noted_at = NOW() WHERE id = $1`, [id]);
    }
    await pool.query(
      `UPDATE meeting_recordings SET status = 'done', transcript = $2, summary = $3, seconds = $4, error = $5, interaction_id = $6 WHERE id = $1`,
      [id, transcript, summary ? JSON.stringify(summary) : null, seconds, error, interactionId]);
  } catch (err) {
    console.error('[Meeting] finalise error:', id, err.message);
    await pool.query(`UPDATE meeting_recordings SET status = 'failed', error = $2 WHERE id = $1`, [id, 'העיבוד נכשל – אפשר לנסות שוב']).catch(() => {});
  } finally { finalising.delete(id); }
}

// A recording whose recorder disappeared (closed tab, dead battery): what arrived is processed.
// Also picks up meetings that were being processed when the server restarted.
async function sweep() {
  try {
    const { rows } = await pool.query(
      `SELECT r.id FROM meeting_recordings r
       WHERE (r.status = 'recording' AND COALESCE((SELECT MAX(c.created_at) FROM meeting_recording_chunks c WHERE c.recording_id = r.id), r.started_at) < NOW() - ($1 || ' minutes')::interval)
          OR (r.status = 'processing' AND r.ended_at < NOW() - INTERVAL '15 minutes')
       ORDER BY r.id LIMIT 20`, [String(STALE_MINUTES)]);
    for (const r of rows) await finalise(r.id);
  } catch (err) { console.error('[Meeting] sweep error:', err.message); }
}

/* ───────────── retention: audio goes, text stays ───────────── */

async function runRetention() {
  const { LOST_DAYS, COMPLETED_DAYS } = require('./recordingRetention');
  let deleted = 0;
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.stored_name, c.recording_id FROM meeting_recording_chunks c
       JOIN meeting_recordings r ON r.id = c.recording_id AND r.status = 'done' AND COALESCE(length(r.transcript), 0) > 0
       JOIN leads l ON l.id = r.lead_id
       WHERE c.stored_name IS NOT NULL AND (
         (l.stage = 'lost' AND r.started_at < NOW() - ($1 || ' days')::interval
           AND COALESCE((SELECT MAX(h.created_at) FROM lead_stage_history h WHERE h.lead_id = l.id AND h.to_stage = 'lost'), l.updated_at) < NOW() - ($1 || ' days')::interval)
         OR
         (l.stage = 'completed' AND r.started_at < NOW() - ($2 || ' days')::interval
           AND COALESCE((SELECT MAX(h.created_at) FROM lead_stage_history h WHERE h.lead_id = l.id AND h.to_stage = 'completed'), l.event_date::timestamptz, l.updated_at) < NOW() - ($2 || ' days')::interval))
       ORDER BY c.id LIMIT 500`, [String(LOST_DAYS), String(COMPLETED_DAYS)]);
    const { deleteStored } = require('./storageService');
    const touched = new Set();
    for (const c of rows) {
      try {
        await deleteStored(c.stored_name);
        await pool.query(`UPDATE meeting_recording_chunks SET stored_name = NULL WHERE id = $1`, [c.id]);
        touched.add(c.recording_id); deleted++;
      } catch (err) { console.error('[Meeting] retention could not delete part', c.id, '-', err.message); }
    }
    for (const id of touched) await pool.query(`UPDATE meeting_recordings SET audio_deleted_at = NOW() WHERE id = $1`, [id]);
    if (deleted) console.log(`[Meeting] retention deleted the audio of ${deleted} part(s); transcripts kept`);
  } catch (err) { console.error('[Meeting] retention error:', err.message); }
  return { deleted };
}

module.exports = { KINDS, SECTIONS, FIELD_KEYS, TRANSCRIBE_MODEL, transcribeChunk, finalise, sweep, runRetention, summarise, cleanSummary, summaryText };
