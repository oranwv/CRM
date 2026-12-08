// Phase 240 — what to do about a financial insight: who to contact, what to say, a ready email,
// the task that goes to ניהול משימות (category כספים), and the income-report reader.
const crypto = require('crypto');
const XLSX = require('xlsx');
const pool = require('../db/pool');
const { biz } = require('./businessProfile');

// Contact details are written here only from a source that was read, with the source named.
// A provider that is not here gets "לא נמצאו פרטי קשר מאומתים" — never a guess.
const PROVIDERS = [
  { match: ['גולן טלקום', 'גולן'], name: 'גולן טלקום', phone: '*0058 (מקו גולן)', email: 'gtcontact@golantelecom.co.il', site: 'https://www.golantelecom.co.il', verified: true, source: 'עמוד "צור קשר" באתר גולן טלקום, נבדק 8.12.2026' },
  { match: ['בזק'], name: 'בזק', phone: '199 (מקו בזק)', email: null, site: 'https://www.bezeq.co.il', verified: false, source: 'המספר לא נלקח מהאתר הרשמי של בזק — כדאי לוודא באתר לפני שמתקשרים' },
];

const money = (n) => Number(n).toLocaleString('he-IL', { maximumFractionDigits: 2 });
const heDay = (iso) => { const [y, m, d] = String(iso).split('-'); return `${d}.${m}.${y}`; };

function providerFor(name) {
  const t = String(name || '');
  return PROVIDERS.find(p => p.match.some(w => t.includes(w))) || null;
}

// The address a supplier's invoices come from — a real mailbox of his, when it is not a no-reply one.
async function invoiceSender(name) {
  const word = String(name || '').split(/\s+/).filter(w => w.length >= 3).sort((a, b) => b.length - a.length)[0];
  if (!word) return null;
  try {
    const { rows } = await pool.query(
      `SELECT email_from FROM finance_invoice_files
       WHERE (email_from ILIKE $1 OR email_subject ILIKE $1) AND email_from IS NOT NULL
       ORDER BY email_date DESC NULLS LAST LIMIT 5`, [`%${word}%`]);
    for (const r of rows) {
      const m = String(r.email_from).match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);
      if (m && !/no-?reply|do-?not-?reply|donotreply|notification|mailer|invoice4u|invoice-one|shaked|greeninvoice/i.test(m[0])) return m[0];
    }
  } catch { /* the hint is optional */ }
  return null;
}

async function contactFor(name) {
  const p = providerFor(name);
  const sender = await invoiceSender(name);
  return {
    known: !!p, name: p?.name || name, phone: p?.phone || null, email: p?.email || null, site: p?.site || null,
    verified: !!p?.verified, source: p?.source || null, invoiceSender: p?.email ? null : sender,
    note: p ? null : 'לא נמצאו פרטי קשר מאומתים לספק הזה. אפשר למצוא אותם על החשבונית שלו או באתר שלו.',
  };
}

const signature = () => `${biz().name}\n[שם] · [טלפון]`;

// item: one entry of the insights lists (hikes / small / duplicates / newMerchants)
async function buildAction(kind, item) {
  const contact = kind === 'new' ? null : await contactFor(item.name);
  const to = contact?.email || contact?.invoiceSender || '';
  if (kind === 'hike') {
    const script = `שלום, אני לקוח של ${item.name}. עד לא מזמן שילמתי ${money(item.from)} ₪ לחודש. מ${item.sinceLabel} החיוב עלה ל-${money(item.to)} ₪, בלי שביקשתי שינוי. אני מבקש לחזור למחיר הקודם או לעבור למסלול זול יותר. אם אין אפשרות כזו, אבדוק מעבר לספק אחר.`;
    return {
      title: `${item.name}: החיוב עלה`, summary: `+${money(item.diffMonthly)} ₪ לחודש מ${item.sinceLabel} · ${money(item.diffYearly)} ₪ בשנה`,
      history: item.history, contact, script,
      email: { to, subject: `בקשה לבדיקת עליית מחיר – ${biz().name}, לקוח [מספר לקוח]`,
        body: `שלום,\n\nהחיוב החודשי שלנו עלה מ-${money(item.from)} ₪ ל-${money(item.to)} ₪ החל מ${item.sinceLabel}. לא ביקשנו שינוי במסלול.\nנבקש להחזיר את המחיר הקודם או להציע מסלול מתאים במחיר נמוך יותר.\n\nתודה,\n${signature()}` },
      steps: null,
    };
  }
  if (kind === 'small') {
    return {
      title: `${item.name}: חיוב קבוע קטן`, summary: `${money(item.monthly)} ₪ לחודש · ${money(item.yearly)} ₪ בשנה · ${item.months} חודשים`,
      history: item.history, contact,
      steps: ['לבדוק אם מישהו בעסק עדיין משתמש בשירות.', 'אם לא – לבטל באתר או באפליקציה של השירות (בדרך כלל תחת "מנוי" או "חשבון").', `אם לא מזהים את החיוב – לבקש מחברת האשראי${item.card ? ` (כרטיס ${item.card})` : ''} פרטים על בית העסק.`, 'אחרי הביטול לסגור את המשימה. המערכת תבדוק בחודשים הבאים שהחיוב נעלם.'],
      script: `שלום, יש לנו חיוב קבוע של ${money(item.monthly)} ₪ לחודש על שם ${item.name}. אני מבקש לבטל את המנוי ולקבל אישור ביטול בכתב.`,
      email: { to, subject: `בקשה לביטול מנוי – ${biz().name}`,
        body: `שלום,\n\nנבקש לבטל את המנוי שלנו (חיוב חודשי של ${money(item.monthly)} ₪) החל מהיום, ולקבל אישור ביטול בכתב.\n\nתודה,\n${signature()}` },
    };
  }
  if (kind === 'dup') {
    return {
      title: `${item.name}: חיוב כפול?`, summary: `${money(item.amount)} ₪ פעמיים – ${heDay(item.firstDate)} ו-${heDay(item.date)} (${item.source}${item.card ? ` ${item.card}` : ''})`,
      history: null, contact,
      steps: ['לבדוק אם באמת היו שתי קניות נפרדות באותו סכום.', 'אם לא – לפנות לבית העסק ולבקש זיכוי.', 'אם בית העסק לא עונה – לפנות לחברת האשראי ולבקש בירור עסקה.'],
      script: `שלום, חויבנו פעמיים ב-${money(item.amount)} ₪, ב-${heDay(item.firstDate)} וב-${heDay(item.date)}. אני מבקש לבדוק, ואם זה חיוב כפול – לזכות אותנו.`,
      email: { to, subject: `בירור חיוב כפול – ${biz().name}`,
        body: `שלום,\n\nחויבנו פעמיים בסכום של ${money(item.amount)} ₪, בתאריכים ${heDay(item.firstDate)} ו-${heDay(item.date)}.\nנבקש לבדוק, ואם מדובר בחיוב כפול – לזכות אותנו.\n\nתודה,\n${signature()}` },
    };
  }
  return {
    title: `${item.name}: בית עסק חדש`, summary: `חיוב ראשון של ${money(item.amount)} ₪ ב-${heDay(item.date)} (${item.source || ''})`,
    history: null, contact: null, script: null, email: null,
    steps: ['לבדוק מי בעסק ביצע את החיוב ולמה.', 'אם אף אחד לא מזהה אותו – לפנות לחברת האשראי.', 'אם זה מנוי חדש – לוודא שהוא באמת נחוץ.'],
  };
}

function contactLines(c) {
  if (!c) return '';
  const out = [];
  if (c.phone) out.push(`טלפון: ${c.phone}`);
  if (c.email) out.push(`מייל: ${c.email}`);
  if (c.site) out.push(`אתר: ${c.site}`);
  if (c.invoiceSender) out.push(`הכתובת שממנה מגיעות החשבוניות: ${c.invoiceSender}`);
  if (c.source) out.push(`(${c.source})`);
  if (!out.length && c.note) out.push(c.note);
  return out.join('\n');
}

// The hub task of one insight — title + notes that carry everything needed to act.
async function taskFor(kind, item) {
  const a = await buildAction(kind, item);
  const parts = [a.summary];
  const cl = contactLines(a.contact);
  if (cl) parts.push(`איך יוצרים קשר:\n${cl}`);
  if (a.steps) parts.push(`מה עושים:\n${a.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  if (a.script) parts.push(`מה להגיד:\n${a.script}`);
  parts.push('נוצר מתוך "תובנות פיננסיות" במסך כספים.');
  const title = kind === 'hike' ? `לדבר עם ${item.name} – החיוב החודשי עלה ב-${money(item.diffMonthly)} ₪`
    : kind === 'small' ? `לבדוק חיוב קבוע קטן: ${item.name} (${money(item.monthly)} ₪ לחודש)`
    : kind === 'dup' ? `לבדוק חיוב כפול: ${item.name}, ${money(item.amount)} ₪`
    : `לבדוק חיוב מבית עסק חדש: ${item.name}, ${money(item.amount)} ₪`;
  const amountMonthly = kind === 'hike' ? item.to : kind === 'small' ? item.monthly : null;
  return { title, notes: parts.join('\n\n'), amountMonthly };
}

// ── income reports (חשבונית ירוקה and the like: xlsx / xls / csv) ───────────────
const DATE_HEADS = ['תאריך מסמך', 'תאריך הפקה', 'תאריך', 'date'];
const AMOUNT_HEADS = ['סה"כ כולל מע"מ', 'סכום כולל מע"מ', 'סה"כ כולל', 'סכום כולל', 'סה"כ לתשלום', 'סה"כ', 'סהכ', 'סכום', 'total', 'amount'];
const NAME_HEADS = ['שם לקוח', 'שם הלקוח', 'לקוח', 'client', 'customer', 'שם', 'תיאור', 'פרטים'];
const TYPE_HEADS = ['סוג מסמך', 'סוג המסמך', 'סוג'];
const NUM_HEADS = ['מספר מסמך', 'מס\' מסמך', 'מספר', 'אסמכתא'];
const cell = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const findCol = (heads, wanted) => { for (const w of wanted) { const i = heads.findIndex(h => h.toLowerCase().includes(w.toLowerCase())); if (i !== -1) return i; } return -1; };

function toDay(v) {
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const s = cell(v);
  let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
function toAmount(v) {
  if (typeof v === 'number') return v;
  const s = cell(v).replace(/[₪,\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : null;
}

function parseIncomeSheet(buffer, filename = '') {
  let wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const grid = (w) => XLSX.utils.sheet_to_json(w.Sheets[w.SheetNames[0]], { header: 1, defval: null });
  let rows = grid(wb);
  // a Hebrew CSV saved by Excel is usually windows-1255
  if (/\.csv$/i.test(filename) && rows.slice(0, 5).some(r => r.some(c => typeof c === 'string' && c.includes('�')))) {
    wb = XLSX.read(buffer, { type: 'buffer', cellDates: true, codepage: 1255 });
    rows = grid(wb);
  }
  let head = -1, dc = -1, ac = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const heads = (rows[i] || []).map(cell);
    const d = findCol(heads, DATE_HEADS), a = findCol(heads, AMOUNT_HEADS);
    if (d !== -1 && a !== -1 && d !== a) { head = i; dc = d; ac = a; break; }
  }
  if (head === -1) throw new Error(`"${filename}": לא נמצאו בקובץ עמודת תאריך ועמודת סכום`);
  const heads = rows[head].map(cell);
  const nc = findCol(heads, NAME_HEADS), tc = findCol(heads, TYPE_HEADS), numc = findCol(heads, NUM_HEADS);
  const out = [];
  for (let i = head + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const day = toDay(r[dc]), amount = toAmount(r[ac]);
    if (!day || amount == null || amount === 0) continue;
    out.push({ date: day, name: nc !== -1 ? cell(r[nc]) : '', type: tc !== -1 ? cell(r[tc]) : '', amount, ref: numc !== -1 ? cell(r[numc]) : `row${i}` });
  }
  return out;
}

// Credits (זכות) of a checking-account statement PDF — the rows the expense reader skips.
async function parseBankCredits(buffer) {
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    const pages = (result.pages && result.pages.length) ? result.pages.map(p => p.text || '') : String(result.text || '').split('\f');
    const out = [];
    for (const line of pages.join('\n').split('\n').map(l => l.trim())) {
      if (!/^\d{2}\/\d{2}\/\d{2,4}\t/.test(line) || /₪/.test(line)) continue;
      const f = line.split('\t').map(x => x.trim());
      if (f.length < 3 || !/^-?[\d,]+\.\d{2}$/.test(f[2])) continue;
      const signed = parseFloat(f[2].replace(/,/g, ''));
      const day = toDay(f[0]);
      if (signed <= 0 || !day) continue;
      const desc = (f[1] || '').replace(/\)\s*[יפ]\s*\(/g, '').replace(/^[<>]\s*/, '').trim();
      out.push({ date: day, name: desc, type: 'זיכוי בבנק', amount: signed, ref: f[4] || f[3] || '' });
    }
    return out;
  } finally { await parser.destroy(); }
}

async function saveIncome(rows, source) {
  if (!rows.length) return 0;
  const seen = new Map();
  const fps = rows.map(r => {
    const base = `${source}|${r.date}|${r.amount}|${r.name}|${r.type}|${r.ref}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    return crypto.createHash('sha1').update(`${base}|${n}`).digest('hex');
  });
  const { rowCount } = await pool.query(
    `INSERT INTO finance_income_entries (entry_date, name, doc_type, amount, source, fingerprint)
     SELECT u.d, u.n, u.t, u.a, $6, u.f FROM unnest($1::date[], $2::text[], $3::text[], $4::numeric[], $5::text[]) AS u(d, n, t, a, f)
     ON CONFLICT (fingerprint) DO NOTHING`,
    [rows.map(r => r.date), rows.map(r => r.name), rows.map(r => r.type || null), rows.map(r => r.amount), fps, source]);
  return rowCount;
}

module.exports = { buildAction, taskFor, contactFor, parseIncomeSheet, parseBankCredits, saveIncome, PROVIDERS };
