// Meeting recordings (Phase 160) — see services/meetingRecordings.js.
// Any recorder works against these routes: the CRM in the browser, and the dialer app.
const router = require('express').Router();
const multer = require('multer');
const pool   = require('../db/pool');
const M      = require('../services/meetingRecordings');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const isManager = (u) => u?.roles?.includes('admin') || u?.roles?.includes('manager') || ['admin', 'manager'].includes(u?.role); // same rule as call recordings

const LIST = `SELECT r.id, r.lead_id, r.kind, r.status, r.source, r.started_at, r.ended_at, r.seconds, r.error, r.audio_deleted_at,
                     u.display_name AS started_by_name,
                     (SELECT count(*)::int FROM meeting_recording_chunks c WHERE c.recording_id = r.id) AS parts,
                     (SELECT count(*)::int FROM meeting_recording_chunks c WHERE c.recording_id = r.id AND c.transcribed_at IS NOT NULL) AS parts_done
              FROM meeting_recordings r LEFT JOIN users u ON u.id = r.started_by`;

// GET /api/meetings?lead_id=  — the lead's recorded meetings, newest first
router.get('/', async (req, res) => {
  try {
    const leadId = parseInt(req.query.lead_id, 10);
    if (!leadId) return res.status(400).json({ error: 'lead_id is required' });
    const { rows } = await pool.query(`${LIST} WHERE r.lead_id = $1 ORDER BY r.started_at DESC`, [leadId]);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/meetings  { lead_id, kind: 'sales' | 'production', source? }  — a meeting starts
router.post('/', async (req, res) => {
  try {
    const leadId = parseInt(req.body?.lead_id, 10);
    const kind = M.KINDS.includes(req.body?.kind) ? req.body.kind : 'sales';
    const { rows: [lead] } = await pool.query('SELECT id FROM leads WHERE id = $1', [leadId || 0]);
    if (!lead) return res.status(404).json({ error: 'הליד לא נמצא' });
    const { rows: [r] } = await pool.query(
      `INSERT INTO meeting_recordings (lead_id, kind, status, source, started_by) VALUES ($1, $2, 'recording', $3, $4) RETURNING id, started_at`,
      [lead.id, kind, req.body?.source === 'app' ? 'app' : 'web', req.user?.id || null]);
    res.status(201).json(r);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/meetings/:id — status, summary, transcript
router.get('/:id', async (req, res) => {
  try {
    const { rows: [r] } = await pool.query(`${LIST} WHERE r.id = $1`, [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Not found' });
    const { rows: [full] } = await pool.query(`SELECT transcript, summary FROM meeting_recordings WHERE id = $1`, [r.id]);
    const { rows: parts } = await pool.query(`SELECT seq, seconds, (stored_name IS NOT NULL) AS has_audio FROM meeting_recording_chunks WHERE recording_id = $1 ORDER BY seq`, [r.id]);
    res.json({ ...r, transcript: full.transcript || '', summary: full.summary || null, audio: parts });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/meetings/:id/chunks  (multipart: audio, seq, seconds) — one part of the recording.
// Sending the same seq again is harmless (a retry after a lost answer).
router.post('/:id/chunks', upload.single('audio'), async (req, res) => {
  try {
    const seq = parseInt(req.body?.seq, 10);
    if (!req.file || !req.file.size || !(seq >= 0)) return res.status(400).json({ error: 'חסר קובץ או מספר חלק' });
    const { rows: [r] } = await pool.query(`SELECT id, status FROM meeting_recordings WHERE id = $1`, [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Not found' });
    if (r.status === 'done') return res.status(409).json({ error: 'הפגישה כבר סוכמה' });
    const { rows: [dup] } = await pool.query(`SELECT id FROM meeting_recording_chunks WHERE recording_id = $1 AND seq = $2`, [r.id, seq]);
    if (dup) return res.json({ ok: true, duplicate: true });
    const mime = req.file.mimetype || 'audio/webm';
    const { uploadBuffer } = require('../services/storageService');
    const { storedName } = await uploadBuffer(req.file.buffer, `meeting-${r.id}-${seq}.${mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'}`, mime);
    const seconds = Math.max(1, Math.round(Number(req.body?.seconds) || req.file.size / 4000));
    const { rows: [c] } = await pool.query(
      `INSERT INTO meeting_recording_chunks (recording_id, seq, stored_name, mime, seconds, bytes) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (recording_id, seq) DO NOTHING RETURNING id`,
      [r.id, seq, storedName, mime, seconds, req.file.size]);
    res.json({ ok: true });
    // transcribed right away, in the background — by the end of the meeting most of the text is ready
    if (c) M.transcribeChunk(c.id, req.file.buffer).catch(() => {});
  } catch (err) {
    console.error('[Meeting] part upload error:', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'החלק לא נשמר, מנסה שוב' });
  }
});

// POST /api/meetings/:id/finish  { seconds } — the meeting ended; join, summarise (in the background)
// Also the "try again" of a meeting that failed.
router.post('/:id/finish', async (req, res) => {
  try {
    const { rows: [r] } = await pool.query(`SELECT id, status FROM meeting_recordings WHERE id = $1`, [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Not found' });
    if (r.status === 'done') return res.json({ ok: true });
    const seconds = Math.round(Number(req.body?.seconds) || 0);
    await pool.query(`UPDATE meeting_recordings SET status = 'processing', ended_at = COALESCE(ended_at, NOW()), seconds = COALESCE(NULLIF($2, 0), seconds), error = NULL WHERE id = $1`, [r.id, seconds]);
    res.json({ ok: true });
    M.finalise(r.id).catch(() => {});
  } catch (err) { if (!res.headersSent) res.status(500).json({ error: err.message }); }
});

// GET /api/meetings/:id/audio/:seq — a short-lived link to one part's audio. Everyone can listen;
// only managers get a download link (same rule as call recordings).
router.get('/:id/audio/:seq', async (req, res) => {
  try {
    const { rows: [c] } = await pool.query(`SELECT stored_name FROM meeting_recording_chunks WHERE recording_id = $1 AND seq = $2`, [req.params.id, req.params.seq]);
    if (!c?.stored_name) return res.status(404).json({ error: 'ההקלטה נמחקה לפי מדיניות השמירה – המלל נשמר' });
    const { getSignedUrl } = require('../services/storageService');
    const download = req.query.download === '1' && isManager(req.user);
    res.json({ url: await getSignedUrl(c.stored_name, 600, download ? `meeting-${req.params.id}-${req.params.seq}.webm` : undefined) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
