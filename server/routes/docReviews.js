// "שתף לפני שליחה" (Phase 142) — a contract / price-offer draft handed to another user to
// look over before it goes to the customer. The draft is the modal's own state, saved as is.
//
//   POST   /api/leads/:id/doc-reviews            { kind, state, reviewers: [userId], note }
//   GET    /api/leads/:id/doc-reviews            → open reviews of the lead (pending / returned)
//   PATCH  /api/leads/:id/doc-reviews/:rid       { state }           save edits on the draft
//   POST   /api/leads/:id/doc-reviews/:rid/return { state, note }    reviewer → back to the author
//   POST   /api/leads/:id/doc-reviews/sent       { kind }            the document went to the customer
//
// It is a request, not a lock: nobody is blocked from sending. One open review per document
// kind per lead — a new share replaces the previous one. Every step leaves a task for whoever
// has to act and a WhatsApp message to their phone (users.phone; no phone → task only).
const express = require('express');
const pool = require('../db/pool');

const router = express.Router({ mergeParams: true });

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS doc_reviews (
    id SERIAL PRIMARY KEY,
    lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('contract','offer')),
    state JSONB NOT NULL,
    note TEXT,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    reviewers INT[] NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','returned','sent','replaced')),
    return_note TEXT,
    returned_by INT REFERENCES users(id) ON DELETE SET NULL,
    closed_by INT REFERENCES users(id) ON DELETE SET NULL,
    task_ids INT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS doc_reviews_open ON doc_reviews(lead_id) WHERE status IN ('pending','returned');
`;

const KIND_HE = { contract: 'החוזה', offer: 'הצעת המחיר' };
const MAX_STATE = 600 * 1024; // a contract draft is ~30 KB; this only stops junk
const baseUrl = () => process.env.SERVER_URL || 'https://www.proevent.co.il';
const clean = (v, max = 1000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function validState(state) {
  return state && typeof state === 'object' && !Array.isArray(state) && state.fields && typeof state.fields === 'object'
    && JSON.stringify(state).length <= MAX_STATE;
}

// WhatsApp to system users, in the background (the helper waits 5 s between sends).
function notify(userRows, message) {
  const { sendWhatsApp } = require('../services/reminderService');
  (async () => { for (const u of userRows) if (u.phone) await sendWhatsApp(u.phone, message); })()
    .catch(err => console.error('[DocReview] notify failed:', err.message));
}

async function usersByIds(ids) {
  if (!ids.length) return [];
  const { rows } = await pool.query(
    `SELECT id, COALESCE(NULLIF(display_name, ''), username) AS name, phone FROM users WHERE id = ANY($1) AND NOT COALESCE(blocked, false)`, [ids]);
  return rows;
}

async function addTask(leadId, title, assignedTo, createdBy) {
  const { rows } = await pool.query(
    `INSERT INTO tasks (lead_id, title, due_at, remind_via, assigned_to, created_by, kind)
     VALUES ($1,$2,NOW() + INTERVAL '3 hours','app',$3,$4,'doc_review') RETURNING id`, [leadId, title.slice(0, 300), assignedTo, createdBy]);
  return rows[0].id;
}
const completeTasks = (ids) => (ids && ids.length
  ? pool.query(`UPDATE tasks SET completed_at = NOW() WHERE id = ANY($1) AND completed_at IS NULL AND cancelled_at IS NULL`, [ids])
  : Promise.resolve());

async function leadName(leadId) {
  const { rows } = await pool.query('SELECT name FROM leads WHERE id = $1', [leadId]);
  return rows[0] ? (rows[0].name || '') : null;
}
const link = (leadId, rid) => `${baseUrl()}/leads/${leadId}?review=${rid}`;

// Shape sent to the client
async function present(rows) {
  const ids = [...new Set(rows.flatMap(r => [r.created_by, r.returned_by, ...(r.reviewers || [])]).filter(Boolean))];
  const names = new Map((await usersByIds(ids)).map(u => [u.id, u.name]));
  return rows.map(r => ({
    id: r.id, kind: r.kind, status: r.status, note: r.note || '', return_note: r.return_note || '',
    created_by: r.created_by, created_by_name: names.get(r.created_by) || '',
    returned_by: r.returned_by, returned_by_name: names.get(r.returned_by) || '',
    reviewers: (r.reviewers || []).map(id => ({ id, name: names.get(id) || '' })),
    state: r.state, created_at: r.created_at, updated_at: r.updated_at,
  }));
}

router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM doc_reviews WHERE lead_id = $1 AND status IN ('pending','returned') ORDER BY updated_at DESC`, [req.params.id]);
    res.json(await present(rows));
  } catch (err) {
    console.error('[DocReview] list error:', err.message);
    res.status(500).json({ error: 'שגיאה בטעינת הטיוטות' });
  }
});

router.post('/', async (req, res) => {
  try {
    const leadId = Number(req.params.id);
    const { kind, state } = req.body || {};
    const note = clean(req.body?.note);
    if (!KIND_HE[kind]) return res.status(400).json({ error: 'סוג מסמך לא תקין' });
    if (!validState(state)) return res.status(400).json({ error: 'הטיוטה לא תקינה' });
    const ids = [...new Set((Array.isArray(req.body?.reviewers) ? req.body.reviewers : []).map(Number).filter(n => Number.isInteger(n) && n !== req.user.id))].slice(0, 10);
    const reviewers = await usersByIds(ids);
    if (!reviewers.length) return res.status(400).json({ error: 'צריך לבחור לפחות משתמש אחד' });
    const name = await leadName(leadId);
    if (name == null) return res.status(404).json({ error: 'ליד לא נמצא' });
    const [me] = await usersByIds([req.user.id]);
    const meName = me?.name || 'משתמש';

    // a new share replaces the open one of the same kind
    const { rows: old } = await pool.query(
      `UPDATE doc_reviews SET status = 'replaced', updated_at = NOW() WHERE lead_id = $1 AND kind = $2 AND status IN ('pending','returned') RETURNING task_ids`, [leadId, kind]);
    for (const o of old) await completeTasks(o.task_ids);

    const { rows } = await pool.query(
      `INSERT INTO doc_reviews (lead_id, kind, state, note, created_by, reviewers) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [leadId, kind, JSON.stringify(state), note || null, req.user.id, reviewers.map(u => u.id)]);
    const review = rows[0];
    const taskIds = [];
    for (const u of reviewers) taskIds.push(await addTask(leadId, `לעבור על ${KIND_HE[kind]} של ${name} לפני שליחה (${meName} ביקש/ה)`, u.id, req.user.id));
    await pool.query('UPDATE doc_reviews SET task_ids = $1 WHERE id = $2', [taskIds, review.id]);
    await pool.query(
      `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by) VALUES ($1,'note','outbound',$2,$3)`,
      [leadId, `${KIND_HE[kind]} שותף/ה לבדיקה לפני שליחה עם ${reviewers.map(u => u.name).join(', ')}${note ? ` — "${note}"` : ''}`, req.user.id]);
    notify(reviewers, `${meName} מבקש/ת שתעבור/י על ${KIND_HE[kind]} של ${name} לפני שליחה.${note ? `\nהערה: ${note}` : ''}\nלפתיחה במערכת:\n${link(leadId, review.id)}`);
    res.status(201).json({ ...(await present([{ ...review, task_ids: taskIds }]))[0], noPhone: reviewers.filter(u => !u.phone).map(u => u.name) });
  } catch (err) {
    console.error('[DocReview] share error:', err.message);
    res.status(500).json({ error: 'השיתוף נכשל, נסה שוב' });
  }
});

// The document was sent to the customer (by anyone): close the open review of that kind and tell the others.
router.post('/sent', async (req, res) => {
  try {
    const leadId = Number(req.params.id);
    const kind = req.body?.kind;
    if (!KIND_HE[kind]) return res.status(400).json({ error: 'סוג מסמך לא תקין' });
    require('./docDrafts').removeOnSend(leadId, kind); // Phase 248: the saved draft of a sent document is dropped
    const { rows } = await pool.query(
      `UPDATE doc_reviews SET status = 'sent', closed_by = $3, updated_at = NOW()
       WHERE lead_id = $1 AND kind = $2 AND status IN ('pending','returned') RETURNING *`, [leadId, kind, req.user.id]);
    if (rows.length) {
      const name = await leadName(leadId);
      const [me] = await usersByIds([req.user.id]);
      for (const r of rows) {
        await completeTasks(r.task_ids);
        const others = await usersByIds([r.created_by, ...(r.reviewers || [])].filter(id => id && id !== req.user.id));
        notify(others, `${me?.name || 'משתמש'} שלח/ה ללקוח את ${KIND_HE[kind]} של ${name}. הבדיקה נסגרה.`);
      }
    }
    res.json({ closed: rows.length });
  } catch (err) {
    console.error('[DocReview] sent error:', err.message);
    res.status(500).json({ error: 'שגיאה' });
  }
});

async function openReview(req) {
  const { rows } = await pool.query(
    `SELECT * FROM doc_reviews WHERE id = $1 AND lead_id = $2 AND status IN ('pending','returned')`, [req.params.rid, req.params.id]);
  return rows[0] || null;
}

router.patch('/:rid', async (req, res) => {
  try {
    const review = await openReview(req);
    if (!review) return res.status(404).json({ error: 'הטיוטה כבר לא פתוחה' });
    if (!validState(req.body?.state)) return res.status(400).json({ error: 'הטיוטה לא תקינה' });
    await pool.query('UPDATE doc_reviews SET state = $1, updated_at = NOW() WHERE id = $2', [JSON.stringify(req.body.state), review.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[DocReview] save error:', err.message);
    res.status(500).json({ error: 'השמירה נכשלה' });
  }
});

router.post('/:rid/return', async (req, res) => {
  try {
    const leadId = Number(req.params.id);
    const review = await openReview(req);
    if (!review) return res.status(404).json({ error: 'הטיוטה כבר לא פתוחה' });
    if (!validState(req.body?.state)) return res.status(400).json({ error: 'הטיוטה לא תקינה' });
    const note = clean(req.body?.note);
    const name = await leadName(leadId);
    const [me] = await usersByIds([req.user.id]);
    const meName = me?.name || 'משתמש';
    await completeTasks(review.task_ids);
    const taskIds = [];
    const [author] = review.created_by ? await usersByIds([review.created_by]) : [];
    if (author) taskIds.push(await addTask(leadId, `${meName} החזיר/ה את ${KIND_HE[review.kind]} של ${name}${note ? `: ${note}` : ''}`, author.id, req.user.id));
    await pool.query(
      `UPDATE doc_reviews SET state = $1, status = 'returned', return_note = $2, returned_by = $3, task_ids = $4, updated_at = NOW() WHERE id = $5`,
      [JSON.stringify(req.body.state), note || null, req.user.id, taskIds, review.id]);
    await pool.query(
      `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by) VALUES ($1,'note','outbound',$2,$3)`,
      [leadId, `${KIND_HE[review.kind]} הוחזר/ה אחרי בדיקה${author ? ` ל${author.name}` : ''}${note ? ` — "${note}"` : ''}`, req.user.id]);
    if (author) notify([author], `${meName} עבר/ה על ${KIND_HE[review.kind]} של ${name} והחזיר/ה אליך.${note ? `\nהערה: ${note}` : ''}\nלפתיחה במערכת:\n${link(leadId, review.id)}`);
    res.json({ ok: true });
  } catch (err) {
    console.error('[DocReview] return error:', err.message);
    res.status(500).json({ error: 'ההחזרה נכשלה, נסה שוב' });
  }
});

module.exports = { router, MIGRATION };
