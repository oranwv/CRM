// /api/payment-signals — "בקשות לחשבונית": a deposit / full payment marked as received, with its
// payment proof, waiting for a חשבונית מס קבלה (see services/paymentSignals.js)
const router = require('express').Router();
const multer = require('multer');
const os     = require('os');
const fs     = require('fs');
const pool   = require('../db/pool');
const { uploadFile } = require('../services/storageService');
const { createDraft, existingKinds, KIND_LABEL, MAX_REMINDERS } = require('../services/paymentSignals');

const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 20 * 1024 * 1024, files: 10 } });

const FIN = ['admin', 'manager', 'finance'];
const rolesOf = u => (u.roles?.length ? u.roles : [u.role]);

// One request with everything the manager needs: who marked it, the proof files, and where the
// invoice details stand (complete / waiting for the customer / the customer did not fill).
const SELECT = `
  SELECT s.id, s.lead_id, l.name AS lead_name, l.event_type, l.event_date, l.stage,
         s.kind, s.amount, s.method, s.method_code, s.snippet, s.said_at, s.detected_at,
         s.no_proof, s.no_proof_reason, u.display_name AS marked_by_name,
         COALESCE((SELECT json_agg(json_build_object('id', f.id, 'filename', f.filename, 'file_type', f.file_type) ORDER BY f.id)
                   FROM files f WHERE f.id = ANY(s.proof_file_ids)), '[]'::json) AS proof_files,
         NULLIF(TRIM(COALESCE(l.invoice_name, c.orderer_name, '')), '') AS invoice_name,
         NULLIF(regexp_replace(COALESCE(l.invoice_tax_id, c.signer_id_number, ''), '\\D', '', 'g'), '') AS invoice_tax_id,
         l.invoice_entity,
         a.details_sent_at, COALESCE(a.details_reminders, 0) AS details_reminders,
         (a.details_sent_at IS NOT NULL AND COALESCE(a.details_reminders, 0) >= ${MAX_REMINDERS}
            AND a.details_sent_at + INTERVAL '${MAX_REMINDERS + 1} days' <= NOW()) AS details_gave_up
  FROM payment_signals s
  JOIN leads l ON l.id = s.lead_id
  LEFT JOIN users u ON u.id = s.marked_by
  LEFT JOIN LATERAL (
    SELECT signer_id_number, orderer_name FROM contracts
    WHERE lead_id = l.id AND status = 'signed' ORDER BY signed_at DESC LIMIT 1
  ) c ON true
  LEFT JOIN LATERAL (
    -- the customer is asked once per lead; every request of the lead shows that state
    SELECT details_sent_at, details_reminders FROM payment_signals
    WHERE lead_id = s.lead_id AND details_sent_at IS NOT NULL ORDER BY details_sent_at DESC LIMIT 1
  ) a ON true`;

// GET /api/payment-signals/count — badge for managers / finance
router.get('/count', async (req, res) => {
  if (!rolesOf(req.user).some(r => FIN.includes(r))) return res.json({ count: 0 });
  try {
    const { rows } = await pool.query(`SELECT COUNT(*)::int AS count FROM payment_signals WHERE status = 'open'`);
    res.json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/payment-signals — open list (managers / finance), newest first
router.get('/', async (req, res) => {
  if (!rolesOf(req.user).some(r => FIN.includes(r))) return res.status(403).json({ error: 'אין הרשאה' });
  try {
    const { rows } = await pool.query(`${SELECT} WHERE s.status = 'open' ORDER BY s.detected_at DESC LIMIT 100`);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/payment-signals/lead/:leadId — open requests of one lead (anyone who can open the lead)
router.get('/lead/:leadId', async (req, res) => {
  try {
    const { rows } = await pool.query(`${SELECT} WHERE s.lead_id = $1 AND s.status = 'open' ORDER BY s.detected_at DESC`, [Number(req.params.leadId)]);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/payment-signals/lead/:leadId/kinds — kinds that already have a request, so the card
// does not ask for a proof a second time
router.get('/lead/:leadId/kinds', async (req, res) => {
  try { res.json({ kinds: await existingKinds(Number(req.params.leadId)) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/payment-signals/mark (multipart) — the proof step, right before the lead is saved.
// Fields: leadId, kind, amount, date, methodCode, methodLabel, noProof, reason; files[] = the proof,
// and/or existingFileIds = ids of files already in the lead's files that are the proof.
// The files go into the lead's files; the row is a draft until the lead update confirms the marking.
router.post('/mark', upload.array('files', 10), async (req, res) => {
  const files = req.files || [];
  const cleanup = () => files.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
  try {
    const { leadId, kind, amount, date, methodCode, methodLabel, reason } = req.body;
    const noProof = req.body.noProof === 'true' || req.body.noProof === '1';
    if (!KIND_LABEL[kind]) { cleanup(); return res.status(400).json({ error: 'סוג תשלום לא תקין' }); }
    if (!(Number(amount) > 0)) { cleanup(); return res.status(400).json({ error: 'יש למלא סכום' }); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) { cleanup(); return res.status(400).json({ error: 'יש למלא תאריך תשלום' }); }
    if (!String(methodLabel || '').trim()) { cleanup(); return res.status(400).json({ error: 'יש לבחור אמצעי תשלום' }); }
    // Phase 199 — the proof may already be in the lead's files: existingFileIds = "12,15"
    const existingIds = [...new Set(String(req.body.existingFileIds || '').split(',').map(x => Number(x.trim())).filter(n => Number.isInteger(n) && n > 0))].slice(0, 10);
    if (!noProof && !files.length && !existingIds.length) { cleanup(); return res.status(400).json({ error: 'יש לצרף אסמכתא, לבחור אחת מהקבצים, או לסמן "אין אסמכתא"' }); }
    if (noProof && String(reason || '').trim().length < 2) { cleanup(); return res.status(400).json({ error: 'יש לכתוב למה אין אסמכתא' }); }
    const { rows: [lead] } = await pool.query('SELECT id FROM leads WHERE id = $1', [Number(leadId)]);
    if (!lead) { cleanup(); return res.status(404).json({ error: 'הליד לא נמצא' }); }

    const fileIds = [];
    if (!noProof && existingIds.length) {
      const { rows: own } = await pool.query('SELECT id FROM files WHERE lead_id = $1 AND id = ANY($2::int[]) ORDER BY id', [lead.id, existingIds]);
      if (own.length !== existingIds.length) { cleanup(); return res.status(400).json({ error: 'אחד הקבצים שנבחרו לא שייך לליד הזה' }); }
      fileIds.push(...own.map(r => r.id));
    }
    for (const f of (noProof ? [] : files)) {
      const original = Buffer.from(f.originalname, 'latin1').toString('utf8');
      const filename = `אסמכתא-${KIND_LABEL[kind]}-${original}`;
      const { storedName } = await uploadFile(f.path, original, f.mimetype);
      const { rows: [row] } = await pool.query(
        `INSERT INTO files (lead_id, filename, url, stored_name, file_type, uploaded_by)
         VALUES ($1, $2, '', $3, $4, $5) RETURNING id`,
        [lead.id, filename, storedName, f.mimetype, req.user.id]);
      fileIds.push(row.id);
    }
    cleanup();
    const id = await createDraft({
      leadId: lead.id, kind, amount: Number(amount), date, methodCode: Number(methodCode) || null,
      methodLabel: String(methodLabel).trim().slice(0, 60), fileIds, noProof,
      reason: String(reason || '').trim().slice(0, 500), userId: req.user.id,
    });
    res.status(201).json({ id });
  } catch (err) {
    cleanup();
    res.status(500).json({ error: err.message });
  }
});

// POST /api/payment-signals/read-proof { leadId, fileId } — Phase 199. Reads the payment date
// (and amount / method when clear) out of a proof that is already in the lead's files, so the
// marking window can fill them. Reads only; { date: null } means "could not read — fill by hand".
router.post('/read-proof', async (req, res) => {
  try {
    const { rows: [file] } = await pool.query(
      'SELECT id, filename, stored_name, url, file_type FROM files WHERE id = $1 AND lead_id = $2',
      [Number(req.body?.fileId), Number(req.body?.leadId)]);
    if (!file) return res.status(404).json({ error: 'הקובץ לא נמצא בקבצי הליד' });
    res.json(await require('../services/paymentProofReader').readPaymentProof(file));
  } catch (err) {
    console.error('[PaymentSignals] read-proof error:', err.message);
    res.json({ date: null, amount: null, method: null, unreadable: 'error' });
  }
});

// POST /api/payment-signals/:id/dismiss — "לא רלוונטי"
router.post('/:id/dismiss', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE payment_signals SET status = 'dismissed', resolved_at = NOW(), resolved_by = $2 WHERE id = $1 AND status = 'open' RETURNING id`,
      [Number(req.params.id), req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'לא נמצא' });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/payment-signals/:id/done — closed by hand (the document was made elsewhere)
router.post('/:id/done', async (req, res) => {
  try {
    await pool.query(
      `UPDATE payment_signals SET status = 'done', resolved_at = NOW(), resolved_by = $2 WHERE id = $1 AND status = 'open'`,
      [Number(req.params.id), req.user.id]
    );
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
