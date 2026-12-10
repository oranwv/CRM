// "שמור טיוטה" (Phase 248) — a contract / price offer saved in the middle, to come back to later.
// The draft is the window's own state (the same object "שתף לפני שליחה" saves), kept as is.
//
//   GET    /api/leads/:id/doc-drafts         → { contract: {saved_at, saved_by_name} | null, offer: … }   (no state — for the badges)
//   GET    /api/leads/:id/doc-drafts/:kind   → { state, saved_at, saved_by_name } | null
//   PUT    /api/leads/:id/doc-drafts/:kind   { state }   save (replaces the previous draft of that kind)
//   DELETE /api/leads/:id/doc-drafts/:kind
//
// One draft per lead per kind, visible to everyone who can open the lead. It is removed when the
// document is sent to the customer (docReviews POST /sent calls removeOnSend) — a PDF download keeps it.
const express = require('express');
const pool = require('../db/pool');

const router = express.Router({ mergeParams: true });

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS doc_drafts (
    lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('contract','offer')),
    state JSONB NOT NULL,
    saved_by INT REFERENCES users(id) ON DELETE SET NULL,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (lead_id, kind)
  );
`;
const KINDS = ['contract', 'offer'];
const MAX_STATE = 600 * 1024;
const validState = s => s && typeof s === 'object' && !Array.isArray(s) && s.fields && typeof s.fields === 'object' && JSON.stringify(s).length <= MAX_STATE;
const NAME = `(SELECT COALESCE(NULLIF(u.display_name, ''), u.username) FROM users u WHERE u.id = d.saved_by) AS saved_by_name`;

router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT d.kind, d.saved_at, ${NAME} FROM doc_drafts d WHERE d.lead_id = $1`, [Number(req.params.id)]);
    const out = { contract: null, offer: null };
    for (const r of rows) out[r.kind] = { saved_at: r.saved_at, saved_by_name: r.saved_by_name };
    res.json(out);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:kind', async (req, res) => {
  try {
    if (!KINDS.includes(req.params.kind)) return res.status(400).json({ error: 'סוג מסמך לא תקין' });
    const { rows } = await pool.query(
      `SELECT d.state, d.saved_at, ${NAME} FROM doc_drafts d WHERE d.lead_id = $1 AND d.kind = $2`, [Number(req.params.id), req.params.kind]);
    res.json(rows[0] || null);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:kind', async (req, res) => {
  try {
    if (!KINDS.includes(req.params.kind)) return res.status(400).json({ error: 'סוג מסמך לא תקין' });
    const state = req.body?.state;
    if (!validState(state)) return res.status(400).json({ error: 'אין מה לשמור' });
    const { rows } = await pool.query(
      `INSERT INTO doc_drafts AS d (lead_id, kind, state, saved_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (lead_id, kind) DO UPDATE SET state = EXCLUDED.state, saved_by = EXCLUDED.saved_by, saved_at = NOW()
       RETURNING d.saved_at, ${NAME}`, [Number(req.params.id), req.params.kind, JSON.stringify(state), req.user.id]);
    res.json(rows[0]);
  } catch (err) { res.status(err.code === '23503' ? 404 : 500).json({ error: err.code === '23503' ? 'הליד לא נמצא' : err.message }); }
});

router.delete('/:kind', async (req, res) => {
  try {
    await pool.query(`DELETE FROM doc_drafts WHERE lead_id = $1 AND kind = $2`, [Number(req.params.id), req.params.kind]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// the document went to the customer — its draft is no longer needed
const removeOnSend = (leadId, kind) =>
  pool.query(`DELETE FROM doc_drafts WHERE lead_id = $1 AND kind = $2`, [leadId, kind]).catch(err => console.error('[DocDraft] remove:', err.message));

module.exports = { router, MIGRATION, removeOnSend };
