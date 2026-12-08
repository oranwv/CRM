// Phase 172 — עובדים: the employee file, starting with the onboarding the manager opens.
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
const { biz } = require('../services/businessProfile');
const { buildContract, withEdits, editOne } = require('../services/employmentContract');

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS employees (
    id SERIAL PRIMARY KEY,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    role_title TEXT NOT NULL,
    start_date DATE NOT NULL,
    pay_type TEXT NOT NULL DEFAULT 'hourly' CHECK (pay_type IN ('hourly','monthly','global')),
    wage NUMERIC(10,2) NOT NULL,
    scope TEXT NOT NULL DEFAULT 'shifts' CHECK (scope IN ('shifts','fixed')),
    over_18 BOOLEAN NOT NULL DEFAULT TRUE,
    travel TEXT NOT NULL DEFAULT 'payslip',
    notes TEXT,
    job_description TEXT,
    supervisor TEXT,
    rest_day TEXT,
    work_days TEXT,
    work_hours TEXT,
    global_amount NUMERIC(10,2),
    global_hours NUMERIC(5,1),
    commission_rate NUMERIC(5,2),
    trial_months INT NOT NULL DEFAULT 3,
    non_compete BOOLEAN NOT NULL DEFAULT FALSE,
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
  -- Phase 173: columns for the contract, for a table created by 1.64.0
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS job_description TEXT;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS supervisor TEXT;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS rest_day TEXT;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS work_days TEXT;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS work_hours TEXT;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS global_amount NUMERIC(10,2);
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS global_hours NUMERIC(5,1);
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(5,2);
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS trial_months INT NOT NULL DEFAULT 3;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS non_compete BOOLEAN NOT NULL DEFAULT FALSE;
  -- Phase 174: what the employee fills in himself (his user is employees.user_id)
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS personal JSONB;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS form101 JSONB;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS pension JSONB;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS consents JSONB;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS contract_snapshot JSONB;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS contract_signed_at TIMESTAMPTZ;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS files JSONB NOT NULL DEFAULT '{}'::jsonb;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ;
  -- Phase 178: "שמור טיוטה" — a file can be saved with only a name; the rest is filled in later
  -- Phase 180: the manager's free text per topic, and the clauses the AI worded from it
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS extra JSONB;
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS extra_clauses JSONB;
  -- Phase 181: the manager's manual edits of the contract text, per key
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS contract_edits JSONB;
  -- Phase 234: every signed version that was later reopened for editing (snapshot, signature file, when, by whom)
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS contract_history JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE employees ALTER COLUMN phone DROP NOT NULL;
  ALTER TABLE employees ALTER COLUMN role_title DROP NOT NULL;
  ALTER TABLE employees ALTER COLUMN start_date DROP NOT NULL;
  ALTER TABLE employees ALTER COLUMN wage DROP NOT NULL;
  -- Phase 175: of the global overtime hours, how many are paid at 150% (third overtime hour of a day onward)
  ALTER TABLE employees ADD COLUMN IF NOT EXISTS global_hours_150 NUMERIC(5,1);
  ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_pay_type_check;
  ALTER TABLE employees ADD CONSTRAINT employees_pay_type_check CHECK (pay_type IN ('hourly','monthly','global'));
`;

// Minimum hourly wage for an adult, from 1.4.2026 (ביטוח לאומי). Updated every April.
const MIN_HOURLY_WAGE = 35.40;
const MIN_MONTHLY_WAGE = 6443.85; // full-time, from 1.4.2026
const FULL_TIME_HOURS = 182;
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
const TERM_COLS = ['full_name', 'phone', 'role_title', 'start_date', 'pay_type', 'wage', 'scope', 'over_18', 'notes', 'job_description', 'supervisor', 'rest_day', 'work_days', 'work_hours', 'global_amount', 'global_hours', 'commission_rate', 'trial_months', 'non_compete', 'global_hours_150', 'user_id', 'extra'];

// Global pay arithmetic. hours = overtime hours a month the component covers, h150 of them at 150%.
// overtimeFactor = what those hours are worth as a fraction of the base salary (hour value = base / 182).
const overtimeFactor = (hours, h150 = 0) => (1.25 * (hours - h150) + 1.5 * h150) / FULL_TIME_HOURS;
// Phase 176 (Oran: "תשים את המקס שעות של 125 ואז אם נכנס עוד תעלה ל-150"): the split between the two
// rates is not asked, it is derived. 125% applies to the first two overtime hours of each day, so a
// month holds at most 2 × working days of them: 43 in a 5-day week (182 / 8.4 = 21.67 days). Hours
// above that are necessarily at 150%. This is the lowest lawful value of the hours — it assumes they
// are spread at no more than two a day; a day with more than two is paid the difference on top.
const MAX_HOURS_125 = 43;
const hoursAt150 = hours => Math.max(0, Math.round((hours - MAX_HOURS_125) * 10) / 10);
// total gross → base + component. The component is rounded up to a whole shekel, so it is never
// worth less than the hours it covers.
function splitGlobal(total, hours, h150 = 0) {
  const amount = Math.ceil(total - total / (1 + overtimeFactor(hours, h150)));
  return { base: Math.round((total - amount) * 100) / 100, amount };
}

// The manager's form → a validated row, or { error } in Hebrew for the screen.
function readTerms(body, { draft = false } = {}) {
  const full_name  = clean(body.full_name);
  const phone      = clean(body.phone).replace(/[^\d+]/g, '');
  const role_title = clean(body.role_title);
  const start_date = clean(body.start_date);
  const pay_type   = ['monthly', 'global'].includes(body.pay_type) ? body.pay_type : 'hourly';
  const scope      = body.scope === 'fixed' ? 'fixed' : 'shifts';
  const over_18    = body.over_18 !== false && body.over_18 !== 'false';
  // global pay given as a total gross: the base is computed below (splitGlobal), so the total stands in here
  const wage       = Number(pay_type === 'global' && body.gross_total ? body.gross_total : body.wage);
  const notes      = clean(body.notes) || null;

  // Phase 179: the employee is picked from the system's users when the onboarding is opened (Oran:
  // "אחרת איך זה ידע למי להציג את זה?"). The route checks that the user exists and is free (checkUser).
  const user_id = Number.isInteger(Number(body.user_id)) && Number(body.user_id) > 0 ? Number(body.user_id) : null;
  // Phase 180: free text per topic (the AI words it into contract clauses on save). Stored as JSON text.
  const ex = {};
  for (const k of ['hours', 'pay', 'commission', 'general']) { const t = clean(body.extra?.[k]).slice(0, 1500); if (t) ex[k] = t; }
  const extra = Object.keys(ex).length ? JSON.stringify(ex) : null;
  if (full_name.length < 2)  return { error: 'חסר שם מלא' };
  // Phase 178 — "שמור טיוטה": keep whatever was typed, check nothing but the name. A value that
  // cannot be stored as typed (not a date, not a number) is left empty. The full checks below run
  // when the manager saves for real, and termsError() tells the screen what a stored draft still lacks.
  if (draft) {
    const t = (k, max = 300) => clean(body[k]).slice(0, max) || null;
    const num = (x, max) => (x !== '' && x !== null && x !== undefined && Number.isFinite(Number(x)) && Number(x) > 0 && Number(x) <= max ? Number(x) : null);
    const isGlobal = pay_type === 'global';
    const hours = isGlobal ? num(body.global_hours, 60) : null;
    const total = isGlobal ? num(body.gross_total, 1e7) : null;
    let w = num(body.wage, 1e7), amount = isGlobal ? num(body.global_amount, 1e7) : null;
    if (total && hours) ({ base: w, amount } = splitGlobal(total, hours, hoursAt150(hours)));
    else if (total) { w = total; amount = null; } // hours not typed yet: the total is kept as it is
    const trial = Number(body.trial_months);
    return { row: { full_name, phone: phone || null, role_title: role_title || null,
      start_date: /^\d{4}-\d{2}-\d{2}$/.test(start_date) && !Number.isNaN(Date.parse(start_date)) ? start_date : null,
      pay_type, wage: w, scope: isGlobal ? 'fixed' : scope, over_18, notes,
      job_description: t('job_description', 600), supervisor: t('supervisor', 120), rest_day: t('rest_day', 20),
      work_days: t('work_days', 80), work_hours: t('work_hours', 80), global_amount: amount, global_hours: hours,
      commission_rate: num(body.commission_rate, 50), trial_months: Number.isInteger(trial) && trial >= 0 && trial <= 6 ? trial : 3,
      non_compete: body.non_compete === true || body.non_compete === 'true', global_hours_150: hours ? hoursAt150(hours) : null, user_id, extra } };
  }
  if (!user_id) return { error: 'צריך לבחור את העובד מרשימת המשתמשים במערכת' };
  if (!phone) return { error: 'חסר מספר טלפון' };
  if (!/^(\+972|0)\d{8,9}$/.test(phone)) return { error: 'מספר הטלפון לא תקין' };
  if (!role_title)           return { error: 'חסר תפקיד' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || Number.isNaN(Date.parse(start_date))) return { error: 'חסר תאריך תחילת עבודה' };
  if (!Number.isFinite(wage) || wage <= 0) return { error: 'חסר שכר' };
  if (pay_type === 'hourly' && over_18 && wage < MIN_HOURLY_WAGE) {
    return { error: `השכר לשעה נמוך משכר המינימום (${MIN_HOURLY_WAGE.toFixed(2)} ₪)` };
  }

  // Phase 173: what the contract needs beyond the basic terms
  const text = (k, max = 300) => clean(body[k]).slice(0, max) || null;
  const job_description = text('job_description', 600);
  const supervisor = text('supervisor', 120);
  const rest_day   = text('rest_day', 20);
  const work_days  = text('work_days', 80);
  const work_hours = text('work_hours', 80);
  const non_compete = body.non_compete === true || body.non_compete === 'true';
  const trial_months = body.trial_months === undefined || body.trial_months === '' ? 3 : Number(body.trial_months);
  if (!Number.isInteger(trial_months) || trial_months < 0 || trial_months > 6) return { error: 'תקופת ניסיון: 0 עד 6 חודשים' };

  let commission_rate = null;
  if (body.commission_rate !== undefined && body.commission_rate !== null && body.commission_rate !== '') {
    commission_rate = Number(body.commission_rate);
    if (!Number.isFinite(commission_rate) || commission_rate <= 0 || commission_rate > 50) return { error: 'שיעור העמלה לא תקין' };
  }

  // Global pay = base salary for a full-time job + a separate overtime component for an agreed
  // number of hours. Phase 175 (Oran: "תעשה את החישוב אוטומטי כשאני מזין שכר ברוטו שאני רוצה לתת"):
  // the manager gives the total gross he wants to pay and the hours; the split is computed here
  // (splitGlobal) so that the component is exactly worth those hours at the legal premium —
  // 125% for the first two overtime hours of a day, 150% from the third (חוק שעות עבודה ומנוחה, s.16).
  // A body with wage + global_amount (the 1.65.0 form) is still accepted and checked the same way.
  let global_amount = null, global_hours = null, global_hours_150 = null;
  let base = wage;
  if (pay_type === 'global') {
    global_hours = Number(body.global_hours);
    if (!Number.isFinite(global_hours) || global_hours <= 0 || global_hours > 60) return { error: 'חסר מספר השעות הנוספות שהגמול הגלובלי מכסה (עד 60 בחודש)' };
    global_hours_150 = hoursAt150(global_hours);
    if (body.gross_total !== undefined && body.gross_total !== null && body.gross_total !== '') {
      const total = Number(body.gross_total);
      if (!Number.isFinite(total) || total <= 0) return { error: 'חסר שכר הברוטו הכולל' };
      ({ base, amount: global_amount } = splitGlobal(total, global_hours, global_hours_150));
    } else {
      global_amount = Number(body.global_amount);
      if (!Number.isFinite(global_amount) || global_amount <= 0) return { error: 'חסר סכום הגמול הגלובלי' };
    }
    if (over_18 && base < MIN_MONTHLY_WAGE) {
      const need = Math.ceil(MIN_MONTHLY_WAGE * (1 + overtimeFactor(global_hours, global_hours_150)));
      return { error: `שכר היסוד יוצא נמוך משכר המינימום החודשי (${MIN_MONTHLY_WAGE.toLocaleString('he-IL')} ₪). כדי לכסות ${global_hours} שעות נוספות צריך ברוטו כולל של ${need.toLocaleString('he-IL')} ₪ לפחות` };
    }
    const floor = Math.ceil(base * overtimeFactor(global_hours, global_hours_150));
    if (global_amount < floor) return { error: `הגמול הגלובלי נמוך מהמינימום עבור ${global_hours} שעות נוספות (${floor.toLocaleString('he-IL')} ₪ לפחות)` };
  }

  return { row: { full_name, phone, role_title, start_date, pay_type, wage: base, scope: pay_type === 'global' ? 'fixed' : scope, over_18, notes,
    job_description, supervisor, rest_day, work_days, work_hours, global_amount, global_hours, commission_rate, trial_months, non_compete, global_hours_150, user_id, extra } };
}

// Phase 180 — after a save: have the AI word the manager's free text into clauses, once per change
// of the text (a draft save does not call it; a failed attempt is retried on the next save).
const { draftClauses } = require('../services/employmentClausesAI');
async function wordExtra(e, isDraft) {
  const same = e.extra_clauses && !e.extra_clauses.failed && JSON.stringify(e.extra_clauses.for || null) === JSON.stringify(e.extra || null);
  if (isDraft || same) return e;
  let drafted = null;
  if (e.extra) {
    const base = buildContract(present({ ...e, extra_clauses: null }), {});
    const pick = h => base.sections.find(x => x.heading.startsWith(h))?.paragraphs || [];
    drafted = await draftClauses(e.extra, {
      employee: { role: e.role_title, pay_type: e.pay_type, commission_rate: e.commission_rate == null ? null : Number(e.commission_rate) },
      existing: { hours: pick('6.'), pay: pick('7.'), commission: base.appendices.find(x => x.heading.startsWith('נספח ב'))?.paragraphs || [], general: pick('14.') },
    });
  }
  const { rows: [row] } = await pool.query(`UPDATE employees SET extra_clauses = $2::jsonb WHERE id = $1 RETURNING *`, [e.id, drafted ? JSON.stringify(drafted) : null]);
  return row;
}

// The contract for this employee as it stands now: his terms + the id number and address he filled
// in himself (Phase 174). Business id number: settings key biz_company_id.
async function contractFor(e) {
  let companyId = '';
  try {
    const { rows: [st] } = await pool.query(`SELECT value FROM settings WHERE key = 'biz_company_id'`);
    companyId = (st?.value || '').trim();
  } catch { /* no settings row yet */ }
  const b = biz(), p = e.personal || {};
  return withEdits(buildContract(
    { ...present(e), extra_clauses: e.extra_clauses, id_number: p.id_number, address: [p.street, p.city].filter(Boolean).join(', ') },
    { name: b.name, address: b.venueAddress || b.address, city: b.city, companyId }), e.contract_edits);
}

// A stored row put through the full checks of the form → the first thing missing, or null.
function termsError(e) {
  const n = x => (x == null ? '' : Number(x));
  return readTerms({ ...e, start_date: e.start_date || '', phone: e.phone || '', role_title: e.role_title || '', wage: n(e.wage),
    global_amount: n(e.global_amount), global_hours: n(e.global_hours), commission_rate: n(e.commission_rate), gross_total: undefined }).error || null;
}

// What the screen needs on top of the row: progress and the contract deadline.
function present(e) {
  const steps = e.steps || {};
  const done = STEPS.filter(k => steps[k]?.done).length;
  const start = !e.start_date ? null : e.start_date instanceof Date ? e.start_date.toISOString().slice(0, 10) : String(e.start_date).slice(0, 10);
  const due = start ? new Date(Date.parse(start) + CONTRACT_DAYS * 86400000).toISOString().slice(0, 10) : null;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  return {
    ...e,
    start_date: start,
    wage: e.wage == null ? null : Number(e.wage),
    global_amount: e.global_amount == null ? null : Number(e.global_amount),
    global_hours: e.global_hours == null ? null : Number(e.global_hours),
    global_hours_150: e.global_hours_150 == null ? null : Number(e.global_hours_150),
    commission_rate: e.commission_rate == null ? null : Number(e.commission_rate),
    onboarding_token: undefined,
    // Phase 174: the employee's answers hold his id number and bank account — the list never
    // carries them; the manager opens them one employee at a time (GET /:id/file).
    extra_clauses: undefined, contract_edits: undefined, contract_history: undefined,
    // Phase 234: the contract was signed once, reopened by the manager, and waits for a new signature
    contract_reopened: Array.isArray(e.contract_history) && e.contract_history.length > 0 && !steps.contract?.done,
    personal: undefined, form101: undefined, pension: undefined, consents: undefined, contract_snapshot: undefined, files: undefined,
    steps_done: done,
    steps_total: STEPS.length,
    steps_state: STEPS.map(k => !!steps[k]?.done),
    contract_signed: !!steps.contract?.done,
    contract_due: due,
    contract_days_left: due ? Math.round((Date.parse(due) - Date.parse(today)) / 86400000) : null,
    // Phase 178: what a saved draft still lacks before a contract can be built from it (null = complete)
    terms_error: e.status === 'draft' ? termsError({ ...e, start_date: start }) : null,
  };
}

// Phase 179 — the users an onboarding can be opened for. taken_by = already tied to another open file.
async function userList(exceptId) {
  const { rows: all } = await pool.query(`SELECT id, username, display_name, phone FROM users WHERE NOT COALESCE(blocked, false)`);
  const { rows: linked } = await pool.query(
    `SELECT id, user_id, full_name FROM employees WHERE user_id IS NOT NULL AND status <> 'ended' AND status <> 'cancelled'`);
  return all.map(u => ({ id: u.id, name: (u.display_name || '').trim() || u.username, username: u.username, phone: u.phone || '',
    taken_by: linked.find(l => l.user_id === u.id && l.id !== exceptId)?.full_name || null }))
    .sort((x, y) => x.name.localeCompare(y.name, 'he'));
}
// → Hebrew error, or null when the user can be tied to this file
async function checkUser(userId, exceptId) {
  if (!userId) return null;
  const u = (await userList(exceptId)).find(x => x.id === userId);
  if (!u) return 'המשתמש לא נמצא';
  return u.taken_by ? `המשתמש הזה כבר מחובר לעובד אחר: ${u.taken_by}` : null;
}
router.get('/users', async (req, res) => {
  try { res.json({ users: await userList(Number(req.query.for) || null) }); }
  catch (err) { console.error('[Employees] users:', err.message); res.status(500).json({ error: 'טעינת המשתמשים נכשלה' }); }
});

router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM employees WHERE status <> 'cancelled' ORDER BY created_at DESC`);
    const users = await userList(null);
    const list = rows.map(e => ({ ...present(e), user_name: users.find(u => u.id === e.user_id)?.name || null }));
    res.json({
      employees: list,
      counts: {
        onboarding: list.filter(e => ONBOARDING.includes(e.status)).length,
        active:     list.filter(e => e.status === 'active').length,
        ended:      list.filter(e => e.status === 'ended').length,
      },
      min_hourly_wage: MIN_HOURLY_WAGE,
      min_monthly_wage: MIN_MONTHLY_WAGE,
      max_hours_125: MAX_HOURS_125,
    });
  } catch (err) { console.error('[Employees] list:', err.message); res.status(500).json({ error: 'טעינת העובדים נכשלה' }); }
});

// "החל תהליך קליטה לעובד חדש"
router.post('/', async (req, res) => {
  const { row, error } = readTerms(req.body || {}, { draft: req.body?.draft === true });
  if (error) return res.status(400).json({ error });
  try {
    const { rows: [dup] } = row.phone ? await pool.query(
      `SELECT id, full_name FROM employees WHERE phone = $1 AND status NOT IN ('ended','cancelled') LIMIT 1`, [row.phone]) : { rows: [] };
    if (dup) return res.status(409).json({ error: `כבר קיים עובד עם הטלפון הזה: ${dup.full_name}` });
    const userError = await checkUser(row.user_id, null);
    if (userError) return res.status(409).json({ error: userError });
    const { rows: [e] } = await pool.query(
      `INSERT INTO employees (${TERM_COLS.join(', ')}, created_by)
       VALUES (${TERM_COLS.map((_, i) => `$${i + 1}`).join(',')}, $${TERM_COLS.length + 1}) RETURNING *`,
      [...TERM_COLS.map(c => row[c]), req.user.id]);
    res.status(201).json(present(await wordExtra(e, req.body?.draft === true)));
  } catch (err) { console.error('[Employees] create:', err.message); res.status(500).json({ error: 'פתיחת הקליטה נכשלה' }); }
});

router.put('/:id', async (req, res) => {
  try {
    const { rows: [cur] } = await pool.query(`SELECT id, steps, status, user_id FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
    if (!cur) return res.status(404).json({ error: 'העובד לא נמצא' });
    // Once the employee signed, the terms he signed on are not edited here (a change of terms will
    // be its own signed notice in a later stage).
    if (cur.steps?.contract?.done) return res.status(409).json({ error: 'החוזה כבר נחתם, אי אפשר לשנות את התנאים מכאן' });
    // a draft save is only for a file that was not sent yet — what the employee already sees stays complete
    const body = cur.status === 'draft' ? (req.body || {}) : { ...(req.body || {}), user_id: cur.user_id };
    const { row, error } = readTerms(body, { draft: req.body?.draft === true && cur.status === 'draft' });
    if (error) return res.status(400).json({ error });
    const { rows: [dup] } = row.phone ? await pool.query(
      `SELECT id, full_name FROM employees WHERE phone = $1 AND id <> $2 AND status NOT IN ('ended','cancelled') LIMIT 1`, [row.phone, cur.id]) : { rows: [] };
    if (dup) return res.status(409).json({ error: `כבר קיים עובד עם הטלפון הזה: ${dup.full_name}` });
    // the user can be changed only before the onboarding was sent; afterwards it stays as it is
    if (cur.status !== 'draft') row.user_id = cur.user_id;
    else { const userError = await checkUser(row.user_id, cur.id); if (userError) return res.status(409).json({ error: userError }); }
    const { rows: [e] } = await pool.query(
      `UPDATE employees SET ${TERM_COLS.map((c, i) => `${c}=$${i + 2}`).join(', ')}, updated_at=NOW() WHERE id=$1 RETURNING *`,
      [cur.id, ...TERM_COLS.map(c => row[c])]);
    res.json(present(await wordExtra(e, req.body?.draft === true)));
  } catch (err) { console.error('[Employees] update:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

// The contract as it stands for this employee, built from his terms (preview for the manager; the
// employee's own signing page is a later stage). Business id number: settings key biz_company_id.
router.get('/:id/contract', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
    if (!e) return res.status(404).json({ error: 'העובד לא נמצא' });
    if (e.status === 'draft' && present(e).terms_error) return res.status(409).json({ error: `הטיוטה עוד לא מלאה: ${present(e).terms_error}` });
    res.json(e.contract_snapshot || await contractFor(e)); // once signed: exactly what he signed
  } catch (err) { console.error('[Employees] contract:', err.message); res.status(500).json({ error: 'בניית החוזה נכשלה' }); }
});

// ---- Phase 174: sending the onboarding to the employee's own user, his file, approval ----------
// The employee fills everything in while logged in with his user (Oran, 2.12.2026: "אני הולך לעשות
// את זה לעובדים עם משתמש"), so "sending" = tying the file to a user. From then on that user sees
// "קליטה להשלים" at the top of the system until he finishes. The WhatsApp message is optional and
// the screen shows its text before anything goes out.
const { sendTextToPhones } = require('../services/waOutbound');
const { getSignedUrl } = require('../services/storageService');
const waPhone = p => String(p).replace(/\D/g, '').replace(/^0/, '972');
function inviteText(e, origin) {
  return `היי ${e.full_name.split(' ')[0]}, נפתח לך תהליך קליטה לעבודה ב${biz().name}.\n` +
    `נכנסים למערכת עם המשתמש שלך, ולמעלה יופיע "קליטה להשלים". חמישה שלבים קצרים, כ-7 דקות:\n${origin}/my-onboarding`;
}
const originOf = req => (req.headers.origin || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

// Users the file can be tied to, and the message that would be sent
router.get('/:id/send-options', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
    if (!e) return res.status(404).json({ error: 'העובד לא נמצא' });
    const users = await userList(e.id);
    res.json({ users, user_id: e.user_id, message: inviteText(e, originOf(req)) });
  } catch (err) { console.error('[Employees] send-options:', err.message); res.status(500).json({ error: 'הטעינה נכשלה' }); }
});

router.post('/:id/send', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1`, [req.params.id]);
    // the user chosen when the onboarding was opened (Phase 179); a body value is for files opened before that
    const userId = Number(req.body?.user_id) || e?.user_id;
    if (!Number.isInteger(userId)) return res.status(400).json({ error: 'צריך לבחור את המשתמש של העובד' });
    if (!e || !['draft', 'sent', 'in_progress'].includes(e.status)) return res.status(409).json({ error: 'אי אפשר לשלוח קליטה במצב הזה' });
    if (present(e).terms_error) return res.status(409).json({ error: `אי אפשר לשלוח טיוטה שלא הושלמה: ${present(e).terms_error}` });
    if (e.user_id && e.user_id !== userId && e.status !== 'draft') return res.status(409).json({ error: 'העובד כבר התחיל למלא, אי אפשר להחליף משתמש' });
    const { rows: [u] } = await pool.query(`SELECT id FROM users WHERE id = $1 AND NOT COALESCE(blocked, false)`, [userId]);
    if (!u) return res.status(400).json({ error: 'המשתמש לא נמצא' });
    const { rows: [taken] } = await pool.query(
      `SELECT full_name FROM employees WHERE user_id = $1 AND id <> $2 AND status <> 'ended' AND status <> 'cancelled' LIMIT 1`, [userId, e.id]);
    if (taken) return res.status(409).json({ error: `המשתמש הזה כבר מחובר לעובד אחר: ${taken.full_name}` });
    const { rows: [row] } = await pool.query(
      `UPDATE employees SET user_id = $2, status = CASE WHEN status = 'draft' THEN 'sent' ELSE status END,
              sent_at = COALESCE(sent_at, NOW()), updated_at = NOW() WHERE id = $1 RETURNING *`, [e.id, userId]);
    let whatsapp = null;
    if (req.body?.notify) {
      try { whatsapp = (await sendTextToPhones([waPhone(e.phone)], inviteText(e, originOf(req)))).length > 0; }
      catch (err) { console.error('[Employees] invite WhatsApp:', err.message); whatsapp = false; }
    }
    res.json({ ...present(row), whatsapp });
  } catch (err) { console.error('[Employees] send:', err.message); res.status(500).json({ error: 'השליחה נכשלה' }); }
});

// Everything the employee filled in, for the manager who has to approve it. Files are short links.
router.get('/:id/file', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
    if (!e) return res.status(404).json({ error: 'העובד לא נמצא' });
    const files = {};
    for (const [k, name] of Object.entries(e.files || {})) {
      try { files[k] = await getSignedUrl(name, 600); } catch { files[k] = null; }
    }
    const set = async key => ((await pool.query('SELECT value FROM settings WHERE key = $1', [key]).catch(() => ({ rows: [] }))).rows[0]?.value || '').trim();
    res.json({ docs: { form101: !!(e.form101 && e.personal), contract: !!e.contract_snapshot?.signed },
      accountant_email: await set('finance_accountant_email'), deductions_file: await set('biz_deductions_file'), business_phone: await set('biz_phone'),
      personal: e.personal, form101: e.form101, pension: e.pension, consents: e.consents,
      contract_signed_at: e.contract_signed_at, files, steps: e.steps || {} });
  } catch (err) { console.error('[Employees] file:', err.message); res.status(500).json({ error: 'טעינת התיק נכשלה' }); }
});

// Phase 189 — the employee's documents as PDF (services/employeeDocs.js): form 101 on the official
// form and the signed contract. Shown / downloaded here, and sent to the employee (WhatsApp or email),
// to the accountant or to any address (email).
router.get('/:id/pdf/:which', async (req, res) => {
  try {
    const docs = require('../services/employeeDocs');
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
    if (!e || !docs.BUILD[req.params.which]) return res.status(404).json({ error: 'המסמך לא נמצא' });
    if (!docs.available(e)[req.params.which]) return res.status(409).json({ error: 'המסמך עוד לא מוכן: העובד לא סיים את השלב הזה' });
    const d = await docs.BUILD[req.params.which](e);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(d.name)}`, 'Cache-Control': 'no-store' }).send(d.buffer);
  } catch (err) { console.error('[Employees] pdf:', err.message); res.status(500).json({ error: 'יצירת הקובץ נכשלה. נסו שוב.' }); }
});

// Phase 233 — a five-minute link to one document (routes/employeeFile.js), for הצגה / הורדה. For the
// contract the manager also gets it before the signature, as an unsigned draft.
router.post('/:id/file-link', async (req, res) => {
  const which = req.body?.which;
  try {
    const docs = require('../services/employeeDocs');
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
    if (!e || !docs.BUILD[which]) return res.status(404).json({ error: 'המסמך לא נמצא' });
    const ready = docs.available(e)[which];
    const draft = which === 'contract' && !ready;
    if (draft && present(e).terms_error) return res.status(409).json({ error: `אי אפשר להפיק חוזה מטיוטה שלא הושלמה: ${present(e).terms_error}` });
    if (!ready && !draft) return res.status(409).json({ error: 'המסמך עוד לא מוכן: העובד לא סיים את השלב הזה' });
    res.json({ url: require('./employeeFile').linkFor(e.id, which, draft), draft });
  } catch (err) { console.error('[Employees] file-link:', err.message); res.status(500).json({ error: 'יצירת הקישור נכשלה' }); }
});

router.post('/:id/send-docs', async (req, res) => {
  const to = ['employee', 'accountant', 'email'].includes(req.body?.to) ? req.body.to : 'employee';
  const via = req.body?.via === 'email' ? 'email' : 'whatsapp';
  const which = (Array.isArray(req.body?.which) ? req.body.which : ['form101', 'contract']).filter(k => k === 'form101' || k === 'contract');
  try {
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
    if (!e) return res.status(404).json({ error: 'העובד לא נמצא' });
    try { res.json(await require('../services/employeeDocs').sendDocs(e, { to, via, which, origin: originOf(req), email: typeof req.body?.email === 'string' ? req.body.email.trim() : undefined })); }
    catch (err) { console.error('[Employees] send-docs:', err.message); res.status(400).json({ error: /[\u0590-\u05ff]/.test(err.message) ? err.message : 'השליחה נכשלה. נסו שוב.' }); }
  } catch (err) { console.error('[Employees] send-docs:', err.message); res.status(500).json({ error: 'השליחה נכשלה' }); }
});

// The employer's details that form 101 needs and the business profile does not hold: the deductions
// file number (תיק ניכויים) and a phone number. Kept in settings (biz_deductions_file, biz_phone).
router.put('/business/form101', async (req, res) => {
  // only the fields that were sent are saved (Phase 192: the business id number is saved from the contract window)
  const body = req.body || {}, save = [];
  if ('deductions_file' in body) {
    const file = String(body.deductions_file || '').replace(/\D/g, '').slice(0, 9);
    if (file && file.length < 8) return res.status(400).json({ error: 'מספר תיק ניכויים הוא 9 ספרות' });
    save.push(['biz_deductions_file', file]);
  }
  if ('phone' in body) save.push(['biz_phone', String(body.phone || '').replace(/[^\d-]/g, '').slice(0, 12)]);
  if ('company_id' in body) {
    const id = String(body.company_id || '').replace(/\D/g, '').slice(0, 9);
    if (id.length < 8) return res.status(400).json({ error: 'מספר עוסק או ח.פ. הוא 9 ספרות' });
    save.push(['biz_company_id', id]);
  }
  try {
    for (const [k, v] of save) {
      await pool.query(`INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`, [k, v]);
    }
    const out = Object.fromEntries(save);
    res.json({ deductions_file: out.biz_deductions_file, business_phone: out.biz_phone, company_id: out.biz_company_id });
  } catch (err) { console.error('[Employees] business/form101:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

// The manager went over the file → the employee is active
router.post('/:id/approve', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(
      `UPDATE employees SET status='active', approved_by=$2, approved_at=NOW(), updated_at=NOW()
        WHERE id=$1 AND status='waiting_approval' RETURNING *`, [req.params.id, req.user.id]);
    if (!e) return res.status(409).json({ error: 'אפשר לאשר רק אחרי שהעובד סיים את כל השלבים' });
    res.json(present(e));
  } catch (err) { console.error('[Employees] approve:', err.message); res.status(500).json({ error: 'האישור נכשל' }); }
});

// Phase 181 / 182 — changing the text of the contract, until the employee signs.
// PUT  /:id/contract-text      one change by hand (click-to-edit, "הוסף סעיף", "הסר סעיף") — see editOne
// POST /:id/contract-assistant the assistant's proposal for a request in free words (changes nothing)
// POST /:id/contract-ops       apply an approved proposal; answers with the edits from before it, for undo
// PUT  /:id/contract-edits     put a previous edits map back ("חזור לפני השינוי")
async function editable(req, res) {
  const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status <> 'cancelled'`, [req.params.id]);
  if (!e) { res.status(404).json({ error: 'העובד לא נמצא' }); return null; }
  if (e.steps?.contract?.done) { res.status(409).json({ error: 'החוזה כבר נחתם, אי אפשר לערוך אותו' }); return null; }
  return e;
}
const autoText = async e => (await contractFor({ ...e, contract_edits: null })).base; // the automatic wording, by key
async function saveEdits(e, edits) {
  const { rows: [row] } = await pool.query(`UPDATE employees SET contract_edits = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING *`, [e.id, JSON.stringify(edits)]);
  return contractFor(row);
}

router.put('/:id/contract-text', async (req, res) => {
  const key = typeof req.body?.key === 'string' ? req.body.key.slice(0, 60) : '';
  const text = req.body?.text === null ? null : typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 4000) : undefined;
  if (!key || text === undefined) return res.status(400).json({ error: 'העריכה לא תקינה' });
  try {
    const e = await editable(req, res); if (!e) return;
    const r = editOne(e.contract_edits, await autoText(e), key, text, req.user.id);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(await saveEdits(e, r.edits));
  } catch (err) { console.error('[Employees] contract-text:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

router.post('/:id/contract-assistant', async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) return res.status(400).json({ error: 'חסרה בקשה' });
  try {
    const e = await editable(req, res); if (!e) return;
    const { propose } = require('../services/employmentContractAssistant');
    res.json(await propose(await contractFor(e), { message, history: Array.isArray(req.body?.history) ? req.body.history : [] }));
  } catch (err) { console.error('[Employees] contract-assistant:', err.message); res.status(500).json({ error: 'העוזר לא זמין כרגע. נסו שוב בעוד רגע.' }); }
});

router.post('/:id/contract-ops', async (req, res) => {
  const ops = Array.isArray(req.body?.ops) ? req.body.ops.slice(0, 20) : [];
  if (!ops.length) return res.status(400).json({ error: 'אין מה לבצע' });
  try {
    const e = await editable(req, res); if (!e) return;
    const auto = await autoText(e);
    let edits = e.contract_edits || {};
    for (const o of ops) {
      const text = o?.text === null ? null : typeof o?.text === 'string' ? o.text.trim().slice(0, 4000) : undefined;
      if (typeof o?.key !== 'string' || text === undefined) return res.status(400).json({ error: 'ההצעה לא תקינה' });
      const r = editOne(edits, auto, o.key.slice(0, 60), text, req.user.id);
      if (r.error) return res.status(400).json({ error: r.error }); // nothing was saved: all or nothing
      edits = r.edits;
    }
    res.json({ contract: await saveEdits(e, edits), before: e.contract_edits || {} });
  } catch (err) { console.error('[Employees] contract-ops:', err.message); res.status(500).json({ error: 'הביצוע נכשל' }); }
});

router.put('/:id/contract-edits', async (req, res) => {
  const edits = req.body?.edits;
  if (!edits || typeof edits !== 'object' || Array.isArray(edits) || JSON.stringify(edits).length > 200000) return res.status(400).json({ error: 'השחזור לא תקין' });
  try {
    const e = await editable(req, res); if (!e) return;
    res.json(await saveEdits(e, edits));
  } catch (err) { console.error('[Employees] contract-edits:', err.message); res.status(500).json({ error: 'השחזור נכשל' }); }
});

// Phase 234 — editing a contract that was already sent, and one that was already signed.
// Oran, 7.12.2026: "אני רוצה שתהיה לי האפשרות לערוך חוזה של עובד שכבר נשלח ואז אני אוכל ללחוץ שמור לאחר
// העריכה וזה יופיע אצל העובד שוב כשהוא יחזור להסתכל על זה".
//   sent, not signed yet → it was editable all along (every change is saved as it is made, and the
//     employee always reads the current wording). POST /:id/contract-updated is the "שמור" at the end:
//     it changes nothing in the contract, it tells the employee (optional WhatsApp) that there is a
//     new version to read.
//   already signed → POST /:id/contract-reopen. A signature covers the exact text that was signed, so
//     the signed version is not edited in place: it is moved to contract_history (text, signature,
//     dates — nothing is lost), the signature step is opened again, and the file goes back to
//     "ממתין לעובד" until he reads the new version and signs it. Then the manager approves again.
router.post('/:id/contract-reopen', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status NOT IN ('ended','cancelled')`, [req.params.id]);
    if (!e) return res.status(404).json({ error: 'העובד לא נמצא' });
    if (!e.steps?.contract?.done) return res.status(409).json({ error: 'החוזה עוד לא נחתם, אפשר לערוך אותו כרגיל' });
    const history = [...(Array.isArray(e.contract_history) ? e.contract_history : []), {
      snapshot: e.contract_snapshot, signed_at: e.contract_signed_at, signature: e.files?.sig_contract || null,
      reopened_by: req.user.id, reopened_at: new Date().toISOString(),
    }];
    const steps = { ...(e.steps || {}) };
    delete steps.contract;
    const { rows: [row] } = await pool.query(
      `UPDATE employees SET contract_history = $2::jsonb, steps = $3::jsonb, contract_snapshot = NULL, contract_signed_at = NULL,
              status = CASE WHEN status IN ('waiting_approval','active') THEN 'in_progress' ELSE status END,
              completed_at = NULL, updated_at = NOW()
        WHERE id = $1 RETURNING *`, [e.id, JSON.stringify(history), JSON.stringify(steps)]);
    res.json(present(row));
  } catch (err) { console.error('[Employees] contract-reopen:', err.message); res.status(500).json({ error: 'פתיחת החוזה לעריכה נכשלה' }); }
});

router.post('/:id/contract-updated', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status IN ('sent','in_progress')`, [req.params.id]);
    if (!e) return res.status(409).json({ error: 'אין חוזה פתוח לעדכון אצל העובד הזה' });
    if (e.steps?.contract?.done) return res.status(409).json({ error: 'החוזה כבר נחתם' });
    let whatsapp = null;
    if (req.body?.notify) {
      const text = `היי ${e.full_name.split(' ')[0]}, חוזה ההעסקה שלך ב${biz().name} עודכן.\nנכנסים למערכת עם המשתמש שלך, קוראים את הנוסח המעודכן וחותמים:\n${originOf(req)}/my-onboarding`;
      try { whatsapp = (await sendTextToPhones([waPhone(e.phone)], text)).length > 0; }
      catch (err) { console.error('[Employees] contract-updated WhatsApp:', err.message); whatsapp = false; }
    }
    await pool.query(`UPDATE employees SET updated_at = NOW() WHERE id = $1`, [e.id]);
    res.json({ ok: true, whatsapp });
  } catch (err) { console.error('[Employees] contract-updated:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

// An employee file opened by mistake or as a trial run (Phase 183: at any stage, not only before it was
// sent — Oran runs the whole onboarding once as a test employee and has to be able to clear it).
// Nothing is deleted: the row becomes 'cancelled', leaves the lists, and its user is free again.
router.post('/:id/cancel', async (req, res) => {
  try {
    const { rows: [e] } = await pool.query(
      `UPDATE employees SET status='cancelled', updated_at=NOW() WHERE id=$1 AND status <> 'ended' AND status <> 'cancelled' RETURNING id`, [req.params.id]);
    if (!e) return res.status(409).json({ error: 'אי אפשר להסיר את העובד הזה מהרשימה' });
    res.json({ ok: true });
  } catch (err) { console.error('[Employees] cancel:', err.message); res.status(500).json({ error: 'הביטול נכשל' }); }
});

module.exports = router;
module.exports.SCHEMA_SQL = SCHEMA_SQL;
module.exports.readTerms = readTerms;
module.exports.present = present;
module.exports.STEPS = STEPS;
module.exports.contractFor = contractFor;
