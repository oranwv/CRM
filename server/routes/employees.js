// Phase 171 — עובדים: the employee file, starting with the onboarding the manager opens.
//
// Oran: employees change often, there is no written contract, hours and days off are not recorded,
// and when someone leaves and claims more than he is owed there is nothing to answer with. This
// module is the paper trail. Stage 1 (this file): a manager opens "תהליך קליטה לעובד חדש" and fills
// in the terms himself — name, phone, role, start date, pay. The row is the employee's file from
// then on. Later stages hang on the same row: the link the employee fills in on his phone (personal
// details, form 101, pension, signing the contract, consents), the manager's approval, and
// "סיום העסקה". `steps` already holds the five onboarding steps so the screen can show progress.
//
// Legal anchors (researched 29.11–2.12.2026, to be confirmed by a labour lawyer before this is
// sold to other businesses):
//   - written terms / contract within 30 days of the start date → `contract_due`
//   - hourly pay may not be under the minimum wage (adults) → MIN_HOURLY_WAGE
//   - under 18: no shifts after 22:00, medical certificate → `over_18` is asked up front
// Travel is paid through the payslip (Oran, 2.12.2026), so it is a fixed line and not a question.
// Tips are deliberately not part of this module (his decision, 2.12.2026).
// Nothing is hard-deleted: an onboarding opened by mistake becomes status 'cancelled'.
const router = require('express').Router();
const pool   = require('../db/pool');

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS employees (
    id SERIAL PRIMARY KEY,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    role_title TEXT NOT NULL,
    start_date DATE NOT NULL,
    pay_type TEXT NOT NULL DEFAULT 'hourly' CHECK (pay_type IN ('hourly','monthly')),
    wage NUMERIC(10,2) NOT NULL,
    scope TEXT NOT NULL DEFAULT 'shifts' CHECK (scope IN ('shifts','fixed')),
    over_18 BOOLEAN NOT NULL DEFAULT TRUE,
    travel TEXT NOT NULL DEFAULT 'payslip',
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'draft'
      CHECK (status IN ('draft','sent','in_progress','waiting_approval','active','ended','cancelled')),
    steps JSONB NOT NULL DEFAULT '{}'::jsonb,
    onboarding_token TEXT UNIQUE,
    sent_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    approved_by INT REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    end_date DATE,
    end_reason TEXT,
    user_id INT REFERENCES users(id) ON DELETE SET NULL,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS employees_status ON employees (status);
`;

// Minimum hourly wage for an adult, from 1.4.2026 (ביטוח לאומי). Updated every April.
const MIN_HOURLY_WAGE = 35.40;
const CONTRACT_DAYS   = 30;   // חוק הודעה לעובד: written terms within 30 days of the start
const STEPS = ['details', 'form101', 'pension', 'contract', 'consents'];
const ONBOARDING = ['draft', 'sent', 'in_progress', 'waiting_approval'];

const rolesOf   = u => (u.roles?.length ? u.roles : [u.role]).filter(Boolean);
const isManager = u => rolesOf(u).some(r => r === 'admin' || r === 'manager');
router.use((req, res, next) => {
  if (!isManager(req.user)) return res.status(403).json({ error: 'אין הרשאה' });
  next();
});

const clean = v => (typeof v === 'string' ? v.trim() : '');

// The manager's form → a validated row, or { error } in Hebrew for the screen.
function readTerms(body) {
  const full_name  = clean(body.full_name);
  const phone      = clean(body.phone).replace(/[^\d+]/g, '');
  const role_title = clean(body.role_title);
  const start_date = clean(body.start_date);
  const pay_type   = body.pay_type === 'monthly' ? 'monthly' : 'hourly';
  const scope      = body.scope === 'fixed' ? 'fixed' : 'shifts';
  const over_18    = body.over_18 !== false && body.over_18 !== 'false';
  const wage       = Number(body.wage);
  const notes      = clean(body.notes) || null;

  if (full_name.length < 2)  return { error: 'חסר שם מלא' };
  if (!/^(\+972|0)\d{8,9}$/.test(phone)) return { error: 'מספר הטלפון לא תקין' };
  if (!role_title)           return { error: 'חסר תפקיד' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || Number.isNaN(Date.parse(start_date))) return { error: 'חסר תאריך תחילת עבודה' };
  if (!Number.isFinite(wage) || wage <= 0) return { error: 'חסר שכר' };
  if (pay_type === 'hourly' && over_18 && wage < MIN_HOURLY_WAGE) {
    return { error: `השכר לשעה נמוך משכר המינימום (${MIN_HOURLY_WAGE.toFixed(2)} ₪)` };
  }
  return { row: { full_name, phone, role_title, start_date, pay_type, wage, scope, over_18, notes } };
}

// What the screen needs on top of the row: progress and the contract deadline.
function present(e) {
  const steps = e.steps || {};
  const done = STEPS.filter(k => steps[k]?.done).length;
  const start = e.start_date instanceof Date ? e.start_date.toISOString().slice(0, 10) : String(e.start_date).slice(0, 10);
  const due = new Date(Date.parse(start) + CONTRACT_DAYS * 86400000).toISOString().slice(0, 10);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  return {
    ...e,
    start_date: start,
    wage: Number(e.wage),
    onboarding_token: undefined,
    steps_done: done,
    steps_total: STEPS.length,
    steps_state: STEPS.map(k => !!steps[k]?.done),
    contract_signed: !!steps.contract?.done,
    contract_due: due,
    contract_days_left: Math.round((Date.parse(due) - Date.parse(today)) / 86400000),
  };
}

router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM employees WHERE status <> 'cancelled' ORDER BY created_at DESC`);
    const list = rows.map(present);
    res.json({
      employees: list,
      counts: {
        onboarding: list.filter(e => ONBOARDING.includes(e.status)).length,
        active:     list.filter(e => e.status === 'active').length,
        ended:      list.filter(e => e.status === 'ended').length,
      },
      min_hourly_wage: MIN_HOURLY_WAGE,
    });
  } catch (err) { console.error('[Employees] list:', err.message); res.status(500).json({ error: 'טעינת העובדים נכשלה' }); }
});

// "החל תהליך קליטה לעובד חדש"
router.post('/', async (req, res) => {
  const { row, error } = readTerms(req.body || {});
  if (error) return res.status(400).json({ error });
  try {
    const { rows: [dup] } = await pool.query(
      `SELECT id, full_name FROM employees WHERE phone = $1 AND status NOT IN ('ended','cancelled') LIMIT 1`, [row.phone]);
    if (dup) return res.status(409).json({ error: `כבר קיים עובד עם הטלפון הזה: ${dup.full_name}` });
    const { rows: [e] } = await pool.query(
      `INSERT INTO employees (full_name, phone, role_title, start_date, pay_type, wage, scope, over_18, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [row.full_name, row.phone, row.role_title, row.start_date, row.pay_type, row.wage, row.scope, row.over_18, row.notes, req.user.id]);
    res.status(201).json(present(e));
  } catch (err) { console.error('[Employees] create:', err.message); res.status(500).json({ error: 'פתיחת הקליטה נכשלה' }); }
});

router.put('/:id', async (req, res) => {
  const { row, error } = readTerms(req.body || {});
  if (error) return res.status(400).json({ error });
  try {
    const { rows: [cur] } = await pool.query(`SELECT id, steps FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
    if (!cur) return res.status(404).json({ error: 'העובד לא נמצא' });
    // Once the employee signed, the terms he signed on are not edited here (a change of terms will
    // be its own signed notice in a later stage).
    if (cur.steps?.contract?.done) return res.status(409).json({ error: 'החוזה כבר נחתם, אי אפשר לשנות את התנאים מכאן' });
    const { rows: [dup] } = await pool.query(
      `SELECT id, full_name FROM employees WHERE phone = $1 AND id <> $2 AND status NOT IN ('ended','cancelled') LIMIT 1`, [row.phone, cur.id]);
    if (dup) return res.status(409).json({ error: `כבר קיים עובד עם הטלפון הזה: ${dup.full_name}` });
    const { rows: [e] } = await pool.query(
      `UPDATE employees SET full_name=$2, phone=$3, role_title=$4, start_date=$5, pay_type=$6, wage=$7, scope=$8, over_18=$9, notes=$10, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [cur.id, row.full_name, row.phone, row.role_title, row.start_date, row.pay_type, row.wage, row.scope, row.over_18, row.notes]);
    res.json(present(e));
  } catch (err) { console.error('[Employees] update:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

// An onboarding opened by mistake. Only before anything was sent to the employee.
router.post('/:id/cancel', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(
      `UPDATE employees SET status='cancelled', updated_at=NOW() WHERE id=$1 AND status='draft' RETURNING id`, [req.params.id]);
    if (!e) return res.status(409).json({ error: 'אפשר לבטל רק קליטה שעוד לא נשלחה לעובד' });
    res.json({ ok: true });
  } catch (err) { console.error('[Employees] cancel:', err.message); res.status(500).json({ error: 'הביטול נכשל' }); }
});

module.exports = router;
module.exports.SCHEMA_SQL = SCHEMA_SQL;
module.exports.readTerms = readTerms;
module.exports.present = present;
