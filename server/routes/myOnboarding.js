// Phase 174 — the employee's own side of the onboarding ("קליטה להשלים").
//
// Oran, 2.12.2026: the onboarding is for employees who have a user. So there is no public link and
// no token: the manager ties the employee file to a user (routes/employees.js → POST /:id/send) and
// that user, once logged in, sees the five steps here. Every route works only on the caller's own
// file (employees.user_id = req.user.id) — an id is never taken from the request.
//
//   1 details   personal details, bank account, photo of the id card (+ its appendix)
//   2 form101   the answers of tax form 101 + the employee's signature on its declaration.
//               The answers are kept as data; printing them onto the official form is the next stage.
//   3 pension   does he already have an active fund (decides from when the employer deposits)
//   4 contract  reads the contract built from his terms and signs with a finger. What he signed is
//               frozen in contract_snapshot, with the time, the user, the IP and the browser.
//   5 consents  two separate ones: location at the moment of the punch only (he may refuse), and the
//               sexual-harassment policy.
// When all five are done the file moves to 'waiting_approval' and is read-only for the employee.
const router = require('express').Router();
const multer = require('multer');
const pool   = require('../db/pool');
const { biz } = require('../services/businessProfile');
const { uploadBuffer } = require('../services/storageService');
const { STEPS, contractFor } = require('./employees');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 2 } });
const clean = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

// Israeli id number: 9 digits with a check digit
function validId(id) {
  if (!/^\d{5,9}$/.test(id)) return false;
  const d = id.padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 9; i++) { let n = Number(d[i]) * ((i % 2) + 1); if (n > 9) n -= 9; sum += n; }
  return sum % 10 === 0;
}

const mine = userId => pool.query(
  `SELECT * FROM employees WHERE user_id = $1 AND status IN ('sent','in_progress','waiting_approval','active')
    ORDER BY created_at DESC LIMIT 1`, [userId]).then(r => r.rows[0] || null);
// the employee gets the contract itself — not the manager's preview marks (which clauses came from free text, the AI's questions)
async function contractOf(e) { const { custom, ai_notes, ai_failed, missing, edited, stale, removed, ...c } = await contractFor(e); return c; } // eslint-disable-line no-unused-vars
const isOpen = e => e.status === 'sent' || e.status === 'in_progress';
const stepsState = e => Object.fromEntries(STEPS.map(k => [k, !!e.steps?.[k]?.done]));

// A finger signature arrives as a PNG data URL → stored file name
async function storeSignature(dataUrl, name) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m || m[1].length < 800 || m[1].length > 600000) return null;
  return (await uploadBuffer(Buffer.from(m[1], 'base64'), name, 'image/png')).storedName;
}

// Save one step: its columns, the step mark, and — when it was the last one — hand over to the manager.
const originOf = req => (req.headers.origin || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
async function finishStep(req, e, key, cols) {
  const steps = { ...(e.steps || {}), [key]: { done: true, at: new Date().toISOString() } };
  const all = STEPS.every(k => steps[k]?.done);
  const names = Object.keys(cols);
  const { rows: [row] } = await pool.query(
    `UPDATE employees SET ${names.map((c, i) => `${c} = $${i + 4}${c === 'contract_signed_at' ? '::timestamptz' : '::jsonb'}, `).join('')}
            steps = $2::jsonb, status = $3::text, completed_at = CASE WHEN $3::text = 'waiting_approval' THEN NOW() ELSE completed_at END, updated_at = NOW()
      WHERE id = $1 RETURNING *`,
    [e.id, JSON.stringify(steps), all ? 'waiting_approval' : 'in_progress',
      ...names.map(c => (c === 'contract_signed_at' ? cols[c] : JSON.stringify(cols[c])))]);
  // Phase 189 / 193: with the last step he is sent a link to his documents (never the files — see employeeDocs.sendDocs)
  const origin = originOf(req);
  if (all) setImmediate(() => require('../services/employeeDocs').sendOnCompletion(row, origin).catch(() => {}));
  return { ok: true, steps: stepsState(row), status: row.status, completed: all };
}

// Phase 195 (Oran: "גם למי שמחובר - שיכניס את שם המשתמש והסיסמה"): being logged in is not enough to open
// a document. The employee types his user name and password again (POST /unlock) and gets a pass that
// is good for ten minutes and only for his own documents; GET /pdf/:which refuses (423) without it.
// So a phone left open, or a link opened on a device where he is still signed in, does not give the
// files away. Five wrong tries lock the unlocking for ten minutes.
// Phase 197: the page-wide gate of Phase 196 is gone again — Oran: "אם הוא מחובר אז זה בסדר שזה יכניס
// אותו, רק שלא יכניס עובד אחר; אני לא רוצה שהוא יצטרך להקיש סיסמה פעמיים". Being logged in as that user is
// what opens the onboarding (every route here works only on the caller's own file). The pass is asked
// for only at the documents (GET /pdf/:which), as he approved in Phase 195, and holds 30 minutes.
// (Phase 196, removed: the same for the onboarding itself — "מי שהוא לא אותו העובד לא יוכל לפתוח את מילוי
// הפרטים וחתימה על החוזה"): the pass is now needed for everything here except the badge (/status) and
// /unlock itself — reading the onboarding, saving a step, signing, the documents. It holds 30 minutes;
// when it runs out in the middle of a step the screen asks for the password again and keeps what was typed.
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const UNLOCK_MIN = 30;   // how long one typing of the password holds
const LOCKOUT_MIN = 10;  // the wait after five wrong tries
const tries = new Map(); // user id → { n, until }
router.post('/unlock', async (req, res) => {
  const t = tries.get(req.user.id);
  if (t && t.n >= 5 && Date.now() < t.until) return res.status(429).json({ error: `יותר מדי ניסיונות. נסו שוב בעוד ${LOCKOUT_MIN} דקות.` });
  try {
    const { rows: [u] } = await pool.query('SELECT username, password_hash FROM users WHERE id = $1', [req.user.id]);
    const name = String(req.body?.username || '').trim().toLowerCase();
    const ok = !!u && name === String(u.username).trim().toLowerCase() && await bcrypt.compare(String(req.body?.password || ''), u.password_hash);
    if (!ok) {
      tries.set(req.user.id, { n: (t && Date.now() < t.until ? t.n : 0) + 1, until: Date.now() + LOCKOUT_MIN * 60000 });
      return res.status(403).json({ error: 'שם המשתמש או הסיסמה לא נכונים' });
    }
    tries.delete(req.user.id);
    res.json({ pass: jwt.sign({ id: req.user.id, scope: 'employee-docs' }, process.env.JWT_SECRET, { expiresIn: `${UNLOCK_MIN}m` }), minutes: UNLOCK_MIN });
  } catch (err) { console.error('[MyOnboarding] unlock:', err.message); res.status(500).json({ error: 'הבדיקה נכשלה. נסו שוב.' }); }
});
function unlocked(req) {
  try { const p = jwt.verify(String(req.headers['x-doc-pass'] || ''), process.env.JWT_SECRET); return p.scope === 'employee-docs' && p.id === req.user.id; }
  catch { return false; }
}

// For the "קליטה להשלים" badge at the top of the system
router.get('/status', async (req, res) => {
  try {
    const e = await mine(req.user.id);
    if (!e) return res.json({ open: false, exists: false });
    if (!isOpen(e)) return res.json({ open: false, exists: true }); // done: the card on his own screen becomes "המסמכים שלי"
    res.json({ open: true, exists: true, done: STEPS.filter(k => e.steps?.[k]?.done).length, total: STEPS.length });
  } catch (err) { console.error('[MyOnboarding] status:', err.message); res.json({ open: false }); }
});

router.get('/', async (req, res) => {
  try {
    let e = await mine(req.user.id);
    if (!e) return res.json({ employee: null });
    if (e.status === 'sent') { // first time he opens it
      ({ rows: [e] } = await pool.query(`UPDATE employees SET status='in_progress', opened_at=NOW(), updated_at=NOW() WHERE id=$1 RETURNING *`, [e.id]));
    }
    const start = e.start_date instanceof Date ? e.start_date.toISOString().slice(0, 10) : String(e.start_date).slice(0, 10);
    const { signature_file, ...f101 } = e.form101 || {}; // eslint-disable-line no-unused-vars
    res.json({
      employee: { full_name: e.full_name, phone: e.phone, role_title: e.role_title, start_date: start, business: biz().name, status: e.status },
      open: isOpen(e),
      steps: stepsState(e),
      personal: e.personal || null,
      has_id_photo: !!e.files?.id_front,
      form101: e.form101 ? f101 : null,
      pension: e.pension || null,
      consents: e.consents || null,
      contract: e.contract_snapshot || await contractOf(e),
      contract_signed_at: e.contract_signed_at,
      // Phase 234: he signed once, the employer changed the contract, and it waits for his signature again
      contract_reopened: Array.isArray(e.contract_history) && e.contract_history.length > 0 && !e.steps?.contract?.done,
      docs: { form101: !!(e.form101 && e.personal), contract: !!e.contract_snapshot?.signed }, // Phase 189: what can be viewed / sent as PDF
    });
  } catch (err) { console.error('[MyOnboarding] get:', err.message); res.status(500).json({ error: 'טעינת הקליטה נכשלה' }); }
});

// Every write goes through here: the caller's own file, and only while it is still his to fill
async function own(req, res) {
  const e = await mine(req.user.id);
  if (!e) { res.status(404).json({ error: 'לא נמצא תהליך קליטה למשתמש שלך' }); return null; }
  if (!isOpen(e)) { res.status(409).json({ error: 'הקליטה כבר הושלמה. לשינוי פרטים פונים למנהל.' }); return null; }
  return e;
}

// 1 — personal details + photo of the id card
router.post('/details', upload.fields([{ name: 'id_front', maxCount: 1 }, { name: 'id_appendix', maxCount: 1 }]), async (req, res) => {
  try {
    const e = await own(req, res); if (!e) return;
    let b = {}; try { b = JSON.parse(req.body?.data || '{}'); } catch { /* handled below */ }
    const p = {
      first_name: clean(b.first_name, 60), last_name: clean(b.last_name, 60),
      id_number: clean(b.id_number, 9).replace(/\D/g, ''), birth_date: clean(b.birth_date, 10),
      street: clean(b.street), city: clean(b.city, 60), zip: clean(b.zip, 7).replace(/\D/g, ''),
      email: clean(b.email), bank_name: clean(b.bank_name, 40), bank_branch: clean(b.bank_branch, 6).replace(/\D/g, ''),
      bank_account: clean(b.bank_account, 12).replace(/\D/g, ''),
    };
    if (!p.first_name || !p.last_name) return res.status(400).json({ error: 'חסר שם פרטי או שם משפחה' });
    if (!validId(p.id_number)) return res.status(400).json({ error: 'מספר תעודת הזהות לא תקין' });
    if (!isDate(p.birth_date) || p.birth_date > new Date().toISOString().slice(0, 10)) return res.status(400).json({ error: 'חסר תאריך לידה' });
    if (!p.street || !p.city) return res.status(400).json({ error: 'חסרה כתובת מלאה' });
    if (p.email && !/^\S+@\S+\.\S+$/.test(p.email)) return res.status(400).json({ error: 'כתובת המייל לא תקינה' });
    if (!p.bank_name || !p.bank_branch || p.bank_account.length < 4) return res.status(400).json({ error: 'חסרים פרטי חשבון הבנק' });

    const files = { ...(e.files || {}) };
    for (const key of ['id_front', 'id_appendix']) {
      const f = req.files?.[key]?.[0];
      if (!f) continue;
      if (!/^image\/|^application\/pdf$/.test(f.mimetype)) return res.status(400).json({ error: 'אפשר לצרף תמונה או PDF בלבד' });
      files[key] = (await uploadBuffer(f.buffer, f.originalname || `${key}.jpg`, f.mimetype)).storedName;
    }
    if (!files.id_front) return res.status(400).json({ error: 'חסר צילום של תעודת הזהות' });
    res.json(await finishStep(req, e, 'details', { personal: p, files }));
  } catch (err) { console.error('[MyOnboarding] details:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

// 2 — form 101: the answers, as data, and the signature on the declaration (part י of the form)
const INCOME_TYPES = ['monthly', 'additional', 'partial', 'daily', 'pension', 'grant'];
router.post('/form101', async (req, res) => {
  try {
    const e = await own(req, res); if (!e) return;
    if (!e.steps?.details?.done) return res.status(409).json({ error: 'קודם ממלאים את הפרטים האישיים (שלב 1), הם מופיעים בטופס 101' });
    const a = req.body?.answers;
    if (!a || typeof a !== 'object' || Array.isArray(a) || JSON.stringify(a).length > 20000) return res.status(400).json({ error: 'הטופס לא תקין' });
    if (!['male', 'female'].includes(a.gender)) return res.status(400).json({ error: 'חסר: מין' });
    if (!['single', 'married', 'divorced', 'widowed', 'separated'].includes(a.marital)) return res.status(400).json({ error: 'חסר: מצב משפחתי' });
    if (typeof a.resident !== 'boolean') return res.status(400).json({ error: 'חסר: תושב/ת ישראל' });
    if (!INCOME_TYPES.includes(a.income_type)) return res.status(400).json({ error: 'חסר: סוג ההכנסה מהמעסיק הזה' });
    if (!['none', 'has'].includes(a.other_income)) return res.status(400).json({ error: 'חסר: הכנסות אחרות' });
    if (a.other_income === 'has' && !['here', 'elsewhere'].includes(a.credit_points)) return res.status(400).json({ error: 'חסר: היכן מתקבלות נקודות הזיכוי' });
    for (const c of Array.isArray(a.children) ? a.children : []) {
      if (!clean(c?.name) || !isDate(c?.birth_date)) return res.status(400).json({ error: 'חסרים שם או תאריך לידה של אחד הילדים' });
    }
    if (a.marital === 'married' && !clean(a.spouse?.first_name)) return res.status(400).json({ error: 'חסרים פרטי בן/בת הזוג' });
    if (req.body?.declare !== true) return res.status(400).json({ error: 'צריך לאשר את ההצהרה' });
    const sig = await storeSignature(req.body?.signature, 'form101-signature.png');
    if (!sig) return res.status(400).json({ error: 'חסרה חתימה' });
    const now = new Date();
    const form101 = { ...a, tax_year: Number(now.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 4)),
      signed_at: now.toISOString(), signed_ip: req.ip, signature_file: sig };
    res.json(await finishStep(req, e, 'form101', { form101, files: { ...(e.files || {}), sig101: sig } }));
  } catch (err) { console.error('[MyOnboarding] form101:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

// 3 — pension
router.post('/pension', async (req, res) => {
  try {
    const e = await own(req, res); if (!e) return;
    const has_fund = req.body?.has_fund;
    if (!['yes', 'no', 'unsure'].includes(has_fund)) return res.status(400).json({ error: 'צריך לבחור תשובה' });
    const fund_name = has_fund === 'yes' ? clean(req.body?.fund_name) : '';
    res.json(await finishStep(req, e, 'pension', { pension: { has_fund, fund_name, at: new Date().toISOString() } }));
  } catch (err) { console.error('[MyOnboarding] pension:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

// 4 — the contract: read, tick, sign. Signed once.
router.post('/contract', async (req, res) => {
  try {
    const e = await own(req, res); if (!e) return;
    if (e.steps?.contract?.done) return res.status(409).json({ error: 'החוזה כבר נחתם' });
    if (!e.steps?.details?.done) return res.status(409).json({ error: 'קודם ממלאים את הפרטים האישיים, כדי שיופיעו בחוזה' });
    if (req.body?.read !== true) return res.status(400).json({ error: 'צריך לאשר שקראת את החוזה' });
    const sig = await storeSignature(req.body?.signature, 'contract-signature.png');
    if (!sig) return res.status(400).json({ error: 'חסרה חתימה' });
    const at = new Date().toISOString();
    const snapshot = { ...(await contractOf(e)), signed: { at, user_id: req.user.id, name: e.full_name, ip: req.ip, ua: clean(req.headers['user-agent'], 300) } };
    res.json(await finishStep(req, e, 'contract', { contract_snapshot: snapshot, contract_signed_at: at, files: { ...(e.files || {}), sig_contract: sig } }));
  } catch (err) { console.error('[MyOnboarding] contract:', err.message); res.status(500).json({ error: 'החתימה נכשלה' }); }
});

// 5 — consents. Location is a real choice (attendance works without it); the policy is an acknowledgment.
router.post('/consents', async (req, res) => {
  try {
    const e = await own(req, res); if (!e) return;
    if (req.body?.harassment !== true) return res.status(400).json({ error: 'צריך לאשר שקראת את התקנון למניעת הטרדה מינית' });
    if (typeof req.body?.location !== 'boolean') return res.status(400).json({ error: 'צריך לבחור: מסכים/ה או לא מסכים/ה לרישום מיקום' });
    res.json(await finishStep(req, e, 'consents', { consents: { location: req.body.location, harassment: true, at: new Date().toISOString(), ip: req.ip } }));
  } catch (err) { console.error('[MyOnboarding] consents:', err.message); res.status(500).json({ error: 'השמירה נכשלה' }); }
});

// Phase 189 — his own documents: view / download as PDF, and "שלח לי" by WhatsApp or email. Open also
// after the onboarding was completed (mine() covers waiting_approval and active).
router.get('/pdf/:which', async (req, res) => {
  if (!unlocked(req)) return res.status(423).json({ error: 'כדי לפתוח את המסמך צריך להזין שם משתמש וסיסמה', code: 'locked' });
  try {
    const docs = require('../services/employeeDocs');
    const e = await mine(req.user.id);
    if (!e || !docs.BUILD[req.params.which] || !docs.available(e)[req.params.which]) return res.status(404).json({ error: 'המסמך עוד לא מוכן' });
    const d = await docs.BUILD[req.params.which](e);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(d.name)}`, 'Cache-Control': 'no-store' }).send(d.buffer);
  } catch (err) { console.error('[MyOnboarding] pdf:', err.message); res.status(500).json({ error: 'יצירת הקובץ נכשלה. נסו שוב.' }); }
});

// Phase 233 — a five-minute link to one of his documents (routes/employeeFile.js). Needs the password
// pass, like the documents themselves.
router.post('/file-link', async (req, res) => {
  if (!unlocked(req)) return res.status(423).json({ error: 'כדי לפתוח את המסמך צריך להזין שם משתמש וסיסמה', code: 'locked' });
  try {
    const docs = require('../services/employeeDocs');
    const e = await mine(req.user.id);
    const which = req.body?.which;
    if (!e || !docs.BUILD[which] || !docs.available(e)[which]) return res.status(404).json({ error: 'המסמך עוד לא מוכן' });
    res.json({ url: require('./employeeFile').linkFor(e.id, which, false) });
  } catch (err) { console.error('[MyOnboarding] file-link:', err.message); res.status(500).json({ error: 'יצירת הקישור נכשלה' }); }
});

router.post('/send-me', async (req, res) => {
  try {
    const e = await mine(req.user.id);
    if (!e) return res.status(404).json({ error: 'לא נמצא תהליך קליטה למשתמש שלך' });
    const which = (Array.isArray(req.body?.which) ? req.body.which : []).filter(k => k === 'form101' || k === 'contract');
    try { res.json(await require('../services/employeeDocs').sendDocs(e, { to: 'employee', via: req.body?.via === 'email' ? 'email' : 'whatsapp', which, origin: originOf(req) })); }
    catch (err) { console.error('[MyOnboarding] send-me:', err.message); res.status(400).json({ error: /[\u0590-\u05ff]/.test(err.message) ? err.message : 'השליחה נכשלה. נסו שוב.' }); }
  } catch (err) { console.error('[MyOnboarding] send-me:', err.message); res.status(500).json({ error: 'השליחה נכשלה' }); }
});

module.exports = router;
