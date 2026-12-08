const router  = require('express').Router();
const pool    = require('../db/pool');
const A       = require('../utils/assignees');
const multer  = require('multer');
const os      = require('os');
const fs      = require('fs');
const { uploadFile, uploadBuffer, getSignedUrl, storedNameFromUrl } = require('../services/storageService');
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 20 * 1024 * 1024 } });

const STATUS_LABELS = { open: 'פתוח', in_progress: 'בטיפול', done: 'הושלם', resolved: 'נפתר' };

async function logActivity(entityType, entityId, type, body, userId) {
  await pool.query(
    `INSERT INTO op_activity_log (entity_type, entity_id, type, body, created_by) VALUES ($1,$2,$3,$4,$5)`,
    [entityType, entityId, type, body, userId || null]
  );
}

// GET /api/operations/users — team member list for assignee pickers
router.get('/users', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT id, display_name FROM users WHERE NOT COALESCE(blocked, false) ORDER BY display_name');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/operations/summary — dashboard stat cards
router.get('/summary', async (req, res) => {
  try {
    const [tasksRes, maintenanceRes, faultsRes, runsRes] = await Promise.all([
      pool.query(`SELECT COUNT(*) FROM op_tasks WHERE status != 'done'`),
      pool.query(`SELECT COUNT(*) FROM op_maintenance WHERE next_due IS NOT NULL AND next_due < CURRENT_DATE`),
      pool.query(`SELECT COUNT(*) FROM op_faults WHERE status != 'resolved'`),
      pool.query(`SELECT items_state FROM op_checklist_runs WHERE completed_at IS NULL`),
    ]);
    let pendingMissing = 0;
    for (const row of runsRes.rows) {
      const items = Array.isArray(row.items_state) ? row.items_state : [];
      for (const item of items) {
        if ((item.missing_qty || 0) > 0) pendingMissing++;
      }
    }
    res.json({
      openTasks:         parseInt(tasksRes.rows[0].count),
      pendingMissing,
      overdueMaintenace: parseInt(maintenanceRes.rows[0].count),
      openFaults:        parseInt(faultsRes.rows[0].count),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── OP TASKS ──────────────────────────────────────────────────────────
router.get('/tasks', async (req, res) => {
  const done = req.query.done === '1';
  try {
    const { rows } = await pool.query(`
      SELECT t.*, ${A.ids('t', 'assigned_to')} AS assignee_ids, ${A.names('t', 'assigned_to')} AS assigned_to_name, u2.display_name AS created_by_name
      FROM op_tasks t
      LEFT JOIN users u2 ON t.created_by = u2.id
      WHERE ${done ? "t.status = 'done'" : "t.status != 'done'"}
      ORDER BY ${done ? 't.completed_at DESC NULLS LAST' :
        `CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
        t.due_date ASC NULLS LAST, t.created_at DESC`}
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/tasks', async (req, res) => {
  const { title, description, priority, due_date } = req.body;
  if (!title) return res.status(400).json({ error: 'כותרת חובה' });
  const who = A.fromBody(req.body, 'assigned_to');
  try {
    const { rows } = await pool.query(
      `INSERT INTO op_tasks (title, description, assigned_to, created_by, priority, due_date, extra_assignees)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [title, description || null, who.primary, req.user.id, priority || 'normal', due_date || null, who.extras || []]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/tasks/:id', async (req, res) => {
  const { title, description, priority, due_date, status, notes } = req.body;
  const who = A.fromBody(req.body, 'assigned_to');
  try {
    const { rows: existing } = await pool.query('SELECT status FROM op_tasks WHERE id=$1', [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: 'Not found' });
    const oldStatus = existing[0].status;
    const { rows } = await pool.query(
      `UPDATE op_tasks SET title=$1, description=$2, assigned_to=$3, priority=$4, due_date=$5, status=$6,
       notes=$7, completed_at = CASE WHEN $6='done' THEN COALESCE(completed_at, NOW()) ELSE NULL END,
       extra_assignees = ${A.setExtras('$9', '$3')}
       WHERE id=$8 RETURNING *`,
      [title, description || null, who.primary, priority || 'normal', due_date || null, status || 'open', notes || null, req.params.id, who.extras]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    if (status && status !== oldStatus) {
      await logActivity('task', req.params.id, 'status_change',
        `סטטוס שונה ל-${STATUS_LABELS[status] || status}`, req.user.id);
      if (status === 'done') require('../services/taskDoneNotice').notifyGiverDone('op', req.params.id, req.user, null);   // Phase 213
    }
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/tasks/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM op_tasks WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── CHECKLISTS ────────────────────────────────────────────────────────
// The drinks inventory ("מלאי משקאות", kind = 'drinks') is the one list the count by photo works
// in (Phase 207, Oran: drinks and napkins must not share a list). It is created by the system the
// first time the lists are loaded, and again if someone deletes it.
const DRINKS_LIST_NAME = 'מלאי משקאות';
async function ensureDrinksList() {
  await pool.query(
    `INSERT INTO op_checklists (name, items, kind)
     SELECT $1, '[]'::jsonb, 'drinks' WHERE NOT EXISTS (SELECT 1 FROM op_checklists WHERE kind = 'drinks')`,
    [DRINKS_LIST_NAME]
  );
}

router.get('/checklists', async (req, res) => {
  try {
    await ensureDrinksList();
    const { rows } = await pool.query(`
      SELECT c.*,
        (SELECT row_to_json(r) FROM (
          SELECT * FROM op_checklist_runs
          WHERE checklist_id = c.id
          ORDER BY created_at DESC LIMIT 1
        ) r) AS latest_run
      FROM op_checklists c ORDER BY c.name
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/checklists', async (req, res) => {
  const { name, items } = req.body;
  if (!name) return res.status(400).json({ error: 'שם חובה' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO op_checklists (name, items, created_by) VALUES ($1, $2, $3) RETURNING *`,
      [name, JSON.stringify(items || []), req.user.id]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/checklists/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM op_checklists WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const { rows: runs } = await pool.query(
      `SELECT r.*, u.display_name AS created_by_name FROM op_checklist_runs r
       LEFT JOIN users u ON r.created_by = u.id
       WHERE r.checklist_id = $1 ORDER BY r.created_at DESC LIMIT 1`,
      [req.params.id]
    );
    res.json({ ...rows[0], latest_run: runs[0] || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/checklists/:id', async (req, res) => {
  const { name, items } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE op_checklists SET name=$1, items=$2 WHERE id=$3 RETURNING *`,
      [name, JSON.stringify(items || []), req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/checklists/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM op_checklists WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/checklists/:id/item-notes/:itemIndex', async (req, res) => {
  const { body } = req.body;
  const { id, itemIndex } = req.params;
  try {
    const { rows } = await pool.query('SELECT item_notes FROM op_checklists WHERE id=$1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const notes = rows[0].item_notes || {};
    if (!notes[itemIndex]) notes[itemIndex] = [];
    const note = { text: body, author: req.user?.display_name || req.user?.username || '', created_at: new Date().toISOString() };
    notes[itemIndex].push(note);
    await pool.query('UPDATE op_checklists SET item_notes=$1 WHERE id=$2', [JSON.stringify(notes), id]);
    res.json(note);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/checklists/:id/item-notes/:itemIndex/:noteIndex', async (req, res) => {
  const { id, itemIndex, noteIndex } = req.params;
  try {
    const { rows } = await pool.query('SELECT item_notes FROM op_checklists WHERE id=$1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const notes = rows[0].item_notes || {};
    if (notes[itemIndex]) notes[itemIndex].splice(Number(noteIndex), 1);
    await pool.query('UPDATE op_checklists SET item_notes=$1 WHERE id=$2', [JSON.stringify(notes), id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── CHECKLIST RUNS ────────────────────────────────────────────────────
router.post('/checklist-runs', async (req, res) => {
  const { checklist_id } = req.body;
  if (!checklist_id) return res.status(400).json({ error: 'checklist_id חובה' });
  try {
    const { rows: cl } = await pool.query('SELECT * FROM op_checklists WHERE id=$1', [checklist_id]);
    if (!cl.length) return res.status(404).json({ error: 'Not found' });
    const items_state = (cl[0].items || []).map(item => ({
      name: item.name, unit: item.unit || '', expected_qty: item.expected_qty || 0,
      actual_qty: null, missing_qty: 0, assigned_to: null,
      ...(item.per_column ? { per_column: item.per_column } : {}),
    }));
    const { rows } = await pool.query(
      `INSERT INTO op_checklist_runs (checklist_id, created_by, items_state) VALUES ($1, $2, $3) RETURNING *`,
      [checklist_id, req.user.id, JSON.stringify(items_state)]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/checklist-runs/:id', async (req, res) => {
  const { items_state, completed } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE op_checklist_runs SET items_state=$1,
       completed_at = CASE WHEN $2 THEN NOW() ELSE NULL END
       WHERE id=$3 RETURNING *`,
      [JSON.stringify(items_state), !!completed, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── INVENTORY COUNT BY PHOTO (Phase 203) ──────────────────────────────
// POST /checklist-runs/:id/photo-count (multipart `photo`, field `location`) — a vision model reads
// one shelf photo against the run's items; returns what it counted and what it is unsure about.
// Saves only the photo (so a manager can check the count later); the numbers are saved by the
// client through PUT /checklist-runs/:id after the worker confirms them.
const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 25 } });
const PHOTO_SESSION_MS = 18 * 60 * 60 * 1000; // photo parts older than this belong to a previous count
// All the photos of one count → the counted result (and the photos kept with the run). Throws
// { status, message } for a refusal the worker should read.
async function countRunPhotos(runId, files, location, userId) {
  const { countShelfPhotos } = require('../services/inventoryPhotoCount');
  const { rows } = await pool.query(
    `SELECT r.id, r.items_state, c.kind FROM op_checklist_runs r JOIN op_checklists c ON c.id = r.checklist_id WHERE r.id=$1`, [runId]);
  if (!rows.length) throw Object.assign(new Error('Not found'), { status: 404 });
  if (rows[0].kind !== 'drinks') throw Object.assign(new Error('ספירה בצילום עובדת רק ברשימת "מלאי משקאות"'), { status: 400 });
  // An empty list is fine: every drink in the photos comes back as "not on the list" and is added on save.
  const state = Array.isArray(rows[0].items_state) ? rows[0].items_state : [];
  const now = Date.now();
  const items = state.map(it => {
    const fresh = (Array.isArray(it.photo_parts) ? it.photo_parts : []).some(p => now - Date.parse(p.at) < PHOTO_SESSION_MS);
    // "before" = the count this session replaces: a remembered previous count, or what is typed now.
    const prev = fresh ? (it.prev_qty ?? null) : (it.actual_qty ?? it.prev_qty ?? null);
    return { name: it.name, unit: it.unit, per_column: it.per_column, prev };
  });
  const result = await countShelfPhotos(files.map(f => ({ buffer: f.buffer, mime: f.mimetype })), items, location);
  // Keep the photos with the run; each one remembers the drinks that were counted from it.
  const photoIds = [];
  const entries = [];
  for (let i = 0; i < files.length; i++) {
    try {
      const { storedName } = await uploadBuffer(files[i].buffer, `inventory-${runId}.jpg`, files[i].mimetype);
      const id = `${now}-${i}-${Math.round(Math.random() * 1e6)}`;
      entries.push({ id, stored_name: storedName, location, by: userId, at: new Date(now).toISOString(),
        counted: [...result.rows, ...result.unlisted].filter(r => r.photo === i).map(r => ({ name: r.name, min: r.min, max: r.max })) });
      photoIds.push(id);
    } catch (e) { photoIds.push(null); console.error('[Operations] photo-count: photo not kept:', e.message); }
  }
  if (entries.length) {
    await pool.query(`UPDATE op_checklist_runs SET photos = COALESCE(photos, '[]'::jsonb) || $1::jsonb WHERE id=$2`, [JSON.stringify(entries), runId])
      .catch(e => console.error('[Operations] photo-count: photos not recorded:', e.message));
  }
  return { photo_ids: photoIds, location, ...result };
}

// Phase 209 — the count runs on the SERVER in the background: the phone uploads the photos, gets a
// job id and asks for the result. Counting used to live in the browser's request, so it stopped
// whenever the worker left the app. Phase 210: one job = all the photos of the pick, counted in one
// model call. Jobs are kept in memory (one server instance): a restart loses the ones in flight,
// and the phone reports them as not counted.
const photoJobs = new Map();           // id → { runId, status: queued|running|done|error, result, error, at, work }
const photoQueue = [];
let photoRunning = 0;
const PHOTO_PARALLEL = 2;
const PHOTO_JOB_TTL_MS = 2 * 60 * 60 * 1000;
function pumpPhotoJobs() {
  while (photoRunning < PHOTO_PARALLEL && photoQueue.length) {
    const job = photoJobs.get(photoQueue.shift());
    if (!job) continue;
    photoRunning++;
    job.status = 'running';
    const { files, location, userId } = job.work;
    countRunPhotos(job.runId, files, location, userId)
      .then(result => { job.status = 'done'; job.result = result; })
      .catch(err => {
        console.error('[Operations] photo-count job error:', err.message);
        job.status = 'error';
        job.error = err.status ? err.message : 'הספירה מהתמונות נכשלה, נסה שוב';
      })
      .finally(() => { job.work = null; photoRunning--; pumpPhotoJobs(); });
  }
}

// POST /checklist-runs/:id/photo-count — multipart `photos` (all the photos of the count) + `location`.
// With background=1 it answers at once with { job_id }; otherwise it waits for the count.
const photoFields = photoUpload.fields([{ name: 'photos', maxCount: 24 }, { name: 'photo', maxCount: 1 }]);
router.post('/checklist-runs/:id/photo-count', (req, res, next) => photoFields(req, res, err => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'תמונה גדולה מדי (עד 12MB)' : 'העלאת התמונות נכשלה' });
  next();
}), async (req, res) => {
  const files = [...(req.files?.photos || []), ...(req.files?.photo || [])]
    .filter(f => /^image\/(png|jpe?g|webp)$/i.test(f.mimetype)).map(f => ({ buffer: f.buffer, mimetype: f.mimetype }));
  if (!files.length) return res.status(400).json({ error: 'לא נבחרה תמונה (JPG / PNG / WEBP)' });
  const { LOCATIONS } = require('../services/inventoryPhotoCount');
  const location = LOCATIONS[req.body.location] ? req.body.location : 'storeroom';
  if (req.body.background === '1') {
    for (const [id, j] of photoJobs) if (Date.now() - j.at > PHOTO_JOB_TTL_MS) photoJobs.delete(id);
    const id = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    photoJobs.set(id, { runId: String(req.params.id), status: 'queued', result: null, error: null, at: Date.now(), work: { files, location, userId: req.user.id } });
    photoQueue.push(id);
    pumpPhotoJobs();
    return res.json({ job_id: id, photos: files.length });
  }
  try {
    res.json(await countRunPhotos(req.params.id, files, location, req.user.id));
  } catch (err) {
    console.error('[Operations] photo-count error:', err.message);
    if (err.status) return res.status(err.status).json({ error: err.message });
    res.status(500).json({ error: 'הספירה מהתמונות נכשלה, נסה שוב', detail: String(err.message || '').slice(0, 200) });
  }
});

// GET /checklist-runs/:id/photo-count/jobs?ids=a,b — where the background counts stand.
// A job the server does not know (restarted since) comes back as status "lost".
router.get('/checklist-runs/:id/photo-count/jobs', (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 60);
  res.json(ids.map(id => {
    const j = photoJobs.get(id);
    if (!j || j.runId !== String(req.params.id)) return { id, status: 'lost' };
    return { id, status: j.status, ...(j.status === 'done' ? { result: j.result } : {}), ...(j.status === 'error' ? { error: j.error } : {}) };
  }));
});

// GET /checklist-runs/:id/photos — the photos of the count, newest first, with short-lived links
router.get('/checklist-runs/:id/photos', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT photos FROM op_checklist_runs WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const photos = (Array.isArray(rows[0].photos) ? rows[0].photos : []).slice(-60).reverse();
    const { rows: users } = await pool.query('SELECT id, display_name FROM users');
    const out = [];
    for (const p of photos) {
      let url = null;
      try { url = await getSignedUrl(p.stored_name, 600); } catch {}
      out.push({ id: p.id, location: p.location, at: p.at, by_name: users.find(u => u.id === p.by)?.display_name || '', counted: p.counted || [], url });
    }
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── MAINTENANCE ───────────────────────────────────────────────────────
router.get('/maintenance', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.*, ${A.ids('m', 'assignee_id')} AS assignee_ids, ${A.names('m', 'assignee_id')} AS assignee_name
       FROM op_maintenance m
       ORDER BY m.next_due ASC NULLS LAST`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/maintenance/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.*, ${A.ids('m', 'assignee_id')} AS assignee_ids, ${A.names('m', 'assignee_id')} AS assignee_name FROM op_maintenance m
       WHERE m.id = $1`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const { rows: hist } = await pool.query(
      `SELECT h.*, u.display_name AS done_by_name FROM op_maintenance_history h
       LEFT JOIN users u ON h.done_by = u.id
       WHERE h.maintenance_id = $1 ORDER BY h.done_date DESC`,
      [req.params.id]
    );
    res.json({ ...rows[0], history: hist });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/maintenance', async (req, res) => {
  const { name, interval_days } = req.body;
  const who = A.fromBody(req.body, 'assignee_id');
  if (!name || !interval_days) return res.status(400).json({ error: 'שם ומרווח זמן חובה' });
  const next_due = new Date();
  next_due.setDate(next_due.getDate() + parseInt(interval_days));
  try {
    const { rows } = await pool.query(
      `INSERT INTO op_maintenance (name, interval_days, assignee_id, next_due, extra_assignees) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [name, parseInt(interval_days), who.primary, next_due.toISOString().split('T')[0], who.extras || []]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/maintenance/:id', async (req, res) => {
  const { name, interval_days, status } = req.body;
  const who = A.fromBody(req.body, 'assignee_id');
  try {
    const { rows } = await pool.query(
      `UPDATE op_maintenance SET name=COALESCE($1, name), interval_days=COALESCE($2, interval_days),
       assignee_id = CASE WHEN $7 THEN $3 ELSE assignee_id END,
       status=COALESCE($4, status),
       extra_assignees = CASE WHEN $7 THEN ${A.setExtras('$6', '$3')} ELSE extra_assignees END
       WHERE id=$5 RETURNING *`,
      [name || null, interval_days ? parseInt(interval_days) : null, who.primary, status || null, req.params.id, who.extras,
       'assignee_id' in req.body || Array.isArray(req.body.assignee_ids)]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/maintenance/:id/complete', async (req, res) => {
  const { notes, done_by } = req.body;
  try {
    const { rows: existing } = await pool.query('SELECT * FROM op_maintenance WHERE id=$1', [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: 'Not found' });
    const today = new Date();
    const next  = new Date(today);
    next.setDate(next.getDate() + existing[0].interval_days);
    const todayStr = today.toISOString().split('T')[0];
    const nextStr  = next.toISOString().split('T')[0];
    await pool.query(
      `INSERT INTO op_maintenance_history (maintenance_id, done_date, notes, done_by) VALUES ($1, $2, $3, $4)`,
      [req.params.id, todayStr, notes || null, done_by || req.user.id]
    );
    const { rows } = await pool.query(
      `UPDATE op_maintenance SET last_done=$1, next_due=$2, status='open' WHERE id=$3 RETURNING *`,
      [todayStr, nextStr, req.params.id]
    );
    await logActivity('maintenance', req.params.id, 'completion',
      'תחזוקה בוצעה' + (notes ? ': ' + notes : ''), req.user.id);
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/maintenance/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM op_maintenance WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── FAULTS ────────────────────────────────────────────────────────────
router.get('/faults', async (req, res) => {
  const all = req.query.all === 'true';
  try {
    const { rows } = await pool.query(
      `SELECT f.*, u1.display_name AS reported_by_name, ${A.ids('f', 'assignee_id')} AS assignee_ids, ${A.names('f', 'assignee_id')} AS assignee_name
       FROM op_faults f
       LEFT JOIN users u1 ON f.reported_by = u1.id
       ${all ? '' : "WHERE f.status != 'resolved'"}
       ORDER BY f.created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/faults/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT f.*, u1.display_name AS reported_by_name, ${A.ids('f', 'assignee_id')} AS assignee_ids, ${A.names('f', 'assignee_id')} AS assignee_name
       FROM op_faults f
       LEFT JOIN users u1 ON f.reported_by = u1.id
       WHERE f.id = $1`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/faults', async (req, res) => {
  const { title, description } = req.body;
  const who = A.fromBody(req.body, 'assignee_id');
  if (!title) return res.status(400).json({ error: 'כותרת חובה' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO op_faults (title, description, reported_by, assignee_id, extra_assignees) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [title, description || null, req.user.id, who.primary, who.extras || []]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/faults/:id', async (req, res) => {
  const { status, title, description, notes } = req.body;
  const who = A.fromBody(req.body, 'assignee_id');
  try {
    const { rows: existing } = await pool.query('SELECT status FROM op_faults WHERE id=$1', [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: 'Not found' });
    const oldStatus = existing[0].status;
    const { rows } = await pool.query(
      `UPDATE op_faults SET status=$1, assignee_id=$2, title=COALESCE($3, title), description=$4,
       notes=$5, resolved_at = CASE WHEN $1='resolved' THEN NOW() ELSE NULL END,
       extra_assignees = ${A.setExtras('$7', '$2')}
       WHERE id=$6 RETURNING *`,
      [status || 'open', who.primary, title || null, description || null, notes || null, req.params.id, who.extras]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    if (status && status !== oldStatus) {
      await logActivity('fault', req.params.id, 'status_change',
        `סטטוס שונה ל-${STATUS_LABELS[status] || status}`, req.user.id);
    }
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/faults/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM op_faults WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── ACTIVITY LOG ──────────────────────────────────────────────────────
router.get('/activity/:entityType/:entityId', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.*, u.display_name AS created_by_name FROM op_activity_log a
       LEFT JOIN users u ON a.created_by = u.id
       WHERE a.entity_type=$1 AND a.entity_id=$2 ORDER BY a.created_at DESC`,
      [req.params.entityType, req.params.entityId]
    );
    for (const row of rows) {
      if (row.type === 'file') {
        try {
          const meta = JSON.parse(row.body);
          // Legacy entries: no storedName — recover it from the old public URL
          const storedName = meta.storedName || storedNameFromUrl(meta.url);
          if (storedName) {
            meta.signed_url = await getSignedUrl(storedName, 3600);
            row.body = JSON.stringify(meta);
          }
        } catch {}
      }
    }
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/activity/:entityType/:entityId', async (req, res) => {
  const { body } = req.body;
  if (!body?.trim()) return res.status(400).json({ error: 'תוכן חובה' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO op_activity_log (entity_type, entity_id, type, body, created_by) VALUES ($1,$2,'note',$3,$4) RETURNING *`,
      [req.params.entityType, req.params.entityId, body, req.user.id]
    );
    const { rows: full } = await pool.query(
      `SELECT a.*, u.display_name AS created_by_name FROM op_activity_log a
       LEFT JOIN users u ON a.created_by = u.id WHERE a.id=$1`,
      [rows[0].id]
    );
    res.json(full[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/activity/:entityType/:entityId/file', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'לא נשלח קובץ' });
  const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  try {
    const { url, storedName } = await uploadFile(req.file.path, originalName, req.file.mimetype);
    fs.unlinkSync(req.file.path);
    const body = JSON.stringify({ url, storedName, filename: originalName, mime_type: req.file.mimetype });
    const { rows } = await pool.query(
      `INSERT INTO op_activity_log (entity_type, entity_id, type, body, created_by) VALUES ($1,$2,'file',$3,$4) RETURNING *`,
      [req.params.entityType, req.params.entityId, body, req.user.id]
    );
    const { rows: full } = await pool.query(
      `SELECT a.*, u.display_name AS created_by_name FROM op_activity_log a
       LEFT JOIN users u ON a.created_by = u.id WHERE a.id=$1`,
      [rows[0].id]
    );
    res.json(full[0]);
  } catch (err) {
    if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
    res.status(500).json({ error: err.message });
  }
});

// ── REMINDERS ─────────────────────────────────────────────────────────
router.get('/reminders/:entityType/:entityId', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.*, u.display_name AS assigned_to_name FROM op_reminders r
       LEFT JOIN users u ON r.assigned_to = u.id
       WHERE r.entity_type=$1 AND r.entity_id=$2
       ORDER BY r.done ASC, r.due_date ASC NULLS LAST, r.created_at ASC`,
      [req.params.entityType, req.params.entityId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/reminders/:entityType/:entityId', async (req, res) => {
  const { title, due_date, due_time, assigned_to } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: 'כותרת חובה' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO op_reminders (entity_type, entity_id, title, due_date, due_time, assigned_to, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.params.entityType, req.params.entityId, title, due_date || null, due_time || null, assigned_to || null, req.user.id]
    );
    const { rows: full } = await pool.query(
      `SELECT r.*, u.display_name AS assigned_to_name FROM op_reminders r
       LEFT JOIN users u ON r.assigned_to = u.id WHERE r.id=$1`,
      [rows[0].id]
    );
    res.json(full[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/reminders/:id', async (req, res) => {
  const { done } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE op_reminders SET done=$1, done_at = CASE WHEN $1 THEN NOW() ELSE NULL END WHERE id=$2 RETURNING *`,
      [!!done, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/reminders/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM op_reminders WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
