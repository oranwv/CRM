// Phase 189 — the employee's documents as PDF files: tax form 101 printed on the official form, and
// the signed employment contract. Shown to the employee and to the manager, downloaded, and sent by
// WhatsApp or email (to the employee, to the accountant, to the business).
//
// Built the way the customer's digital contract is (routes/contracts.js, Oran: "תיקח את המודולים של
// החתימה ממה שכבר עשינו בחוזה הדיגיטלי שנשלח ללקוח"): an HTML page → headless Chromium → PDF, the
// employer's side signed with the staff signature kept in settings (key staff_signature), the files
// sent with waOutbound / gmailService. A PDF is never stored: it is rendered on demand from what is
// stored — the answers and the frozen contract snapshot, plus the signature images — so what is shown,
// downloaded and sent is always the same document.
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const puppeteer = require('puppeteer-core');
const pool = require('../db/pool');
const { biz } = require('./businessProfile');
const { getSignedUrl } = require('./storageService');
const { sendTextToPhones } = require('./waOutbound');
const { sendEmail } = require('./gmailService');
const { layout, PAGE } = require('./form101Layout');

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dmy = iso => { const [y, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}.${m}.${y}` : ''; };
const waPhone = p => String(p || '').replace(/\D/g, '').replace(/^0/, '972');
const setting = async key => { try { return ((await pool.query('SELECT value FROM settings WHERE key = $1', [key])).rows[0]?.value || '').trim(); } catch { return ''; } };

async function renderPdf(html, margin = { top: 0, bottom: 0, left: 0, right: 0 }) {
  let browser;
  try {
    browser = await Promise.race([
      puppeteer.launch({
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || '/usr/bin/chromium-browser',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        headless: true,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('PDF timeout')), 30000)),
    ]);
    const page = await browser.newPage();
    page.setDefaultTimeout(25000);
    await page.setContent(html, { waitUntil: 'load' });
    return Buffer.from(await page.pdf({ format: 'A4', printBackground: true, margin }));
  } finally { if (browser) await browser.close().catch(() => {}); }
}

// A stored signature (PNG in the private bucket) → data URL, or '' when it cannot be read
async function storedImage(name) {
  if (!name) return '';
  try {
    const { data } = await axios.get(await getSignedUrl(name, 120), { responseType: 'arraybuffer', timeout: 20000 });
    return `data:image/png;base64,${Buffer.from(data).toString('base64')}`;
  } catch (err) { console.error('[EmployeeDocs] signature:', err.message); return ''; }
}

// ---- form 101 -----------------------------------------------------------------------------
const PAGES_101 = ['p1.png', 'p2.png'].map(f => path.join(__dirname, '../assets/form101', f));
function form101Html(pages) {
  const bg = PAGES_101.map(f => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`);
  const draw = it => {
    if (it.k === 'img') return `<img src="${it.src}" style="position:absolute;left:${it.x}pt;top:${it.y}pt;width:${it.w}pt;height:${it.h}pt;object-fit:contain">`;
    if (it.k === 'check') return `<div class="t" style="left:${it.x - 6}pt;top:${it.y - 4.6}pt;width:12pt;text-align:center;font-size:9pt;font-weight:bold">X</div>`;
    if (it.k === 'cells') return [...it.s].map((ch, j) => `<div class="t" style="left:${it.x + j * it.step - 6}pt;top:${it.y - 7.6}pt;width:12pt;text-align:center;font-size:9pt">${esc(ch)}</div>`).join('');
    const size = it.size || 9, top = it.y - size * 0.84;
    if (it.align === 'l') return `<div class="t" dir="ltr" style="left:${it.x}pt;top:${top}pt;font-size:${size}pt">${esc(it.s)}</div>`;
    if (it.align === 'c') return `<div class="t" dir="auto" style="left:${it.x - 80}pt;top:${top}pt;width:160pt;text-align:center;font-size:${size}pt">${esc(it.s)}</div>`;
    return `<div class="t" dir="rtl" style="right:${PAGE.w - it.x}pt;top:${top}pt;font-size:${size}pt">${esc(it.s)}</div>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${PAGE.w}pt ${PAGE.h}pt; margin: 0 } html, body { margin: 0; padding: 0 }
    .pg { position: relative; width: ${PAGE.w}pt; height: ${PAGE.h}pt; background-size: 100% 100%; overflow: hidden; page-break-after: always }
    .pg:last-child { page-break-after: auto }
    .t { position: absolute; white-space: nowrap; line-height: 1; font-family: Arial, 'DejaVu Sans', sans-serif; color: #0b1f6b }
  </style></head><body>${pages.map((items, i) => `<div class="pg" style="background-image:url(${bg[i]})">${items.map(draw).join('')}</div>`).join('')}</body></html>`;
}
async function form101Pdf(e) {
  if (!e.form101 || !e.personal) throw new Error('טופס 101 עוד לא מולא');
  const b = biz(), p = e.personal;
  const start = e.start_date instanceof Date ? e.start_date.toISOString().slice(0, 10) : String(e.start_date || '').slice(0, 10);
  const pages = layout({
    year: e.form101.tax_year,
    employer: { name: b.name, address: b.venueAddress || b.address, phone: await setting('biz_phone'), file: await setting('biz_deductions_file') },
    emp: { first: p.first_name, last: p.last_name, id: p.id_number, birth: p.birth_date, street: p.street, city: p.city, zip: p.zip, phone: e.phone, email: p.email },
    start_date: start, a: e.form101, signature: await storedImage(e.files?.sig101),
  });
  return { buffer: await renderPdf(form101Html(pages)), name: `טופס 101 ${e.full_name} ${e.form101.tax_year}.pdf`, mime: 'application/pdf' };
}

// ---- the signed contract --------------------------------------------------------------------
// allowDraft (the manager only, Phase 198): before the employee signed, the contract as it stands now
// with empty date and signature lines — to read on paper or pass to a lawyer.
async function contractPdf(e, { allowDraft = false } = {}) {
  let c = e.contract_snapshot;
  const signed = !!c?.signed;
  if (!signed) {
    if (!allowDraft) throw new Error('החוזה עוד לא נחתם');
    c = await require('../routes/employees').contractFor(e);
  }
  const [mine, staff] = signed ? await Promise.all([storedImage(e.files?.sig_contract), setting('staff_signature')]) : ['', ''];
  // Laid out like the customer's signed contract (routes/contracts.js, Oran 3.12.2026): the date at the
  // top as "שנערך ונחתם ביום ____" with the value on an underline, the employee's name and id number
  // underlined in the parties line, and each signature sitting on its line with the party's title under it.
  const date = signed ? new Date(c.signed.at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' }) : '';
  const blank = '<span style="display:inline-block;min-width:110px;border-bottom:1px solid #333">&nbsp;</span>';
  const ul = (text, pad = 30) => `<span style="display:inline-block;border-bottom:1px solid #333;padding:0 ${pad}px 0 ${pad}px">${esc(text)}</span>`;
  const para = t => `<p>${esc(t).replace(/\n/g, '<br>')}</p>`;
  // the employee's line of the parties: his name and id number get the underline of a filled-in blank
  const party = (t, i) => {
    let h = esc(t);
    if (i === 1 && signed) for (const v of [c.signed.name, e.personal?.id_number]) if (v && h.includes(esc(v))) h = h.replace(esc(v), ul(v, 14));
    return `<p>${h}</p>`;
  };
  const sig = src => (src ? `<img src="${src}" style="max-height:70px;max-width:180px;display:block;margin:0 auto">` : '<div style="height:70px"></div>');
  const html = `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><style>
    body { font-family: Arial, 'DejaVu Sans', sans-serif; font-size: 10.5pt; line-height: 1.6; color: #111; margin: 0 }
    h1 { text-align: center; font-size: 16pt; margin: 0 0 10pt } h2 { font-size: 11.5pt; margin: 12pt 0 3pt; page-break-after: avoid }
    p { margin: 0 0 5pt } .last { font-weight: bold }
    table.sign { width: 100%; margin-top: 24pt; page-break-inside: avoid; border-collapse: collapse }
    table.sign td { width: 50%; text-align: center; vertical-align: bottom; padding: 8pt }
    table.sign .who { border-top: 1px solid #333; padding-top: 4pt; margin-top: 4pt }
  </style></head><body>
    <h1>${esc(c.title)}</h1>
    <p>שנערך ונחתם ביום ${signed ? ul(date) : blank}</p>
    ${c.parties.map(party).join('')}
    ${c.recitals.map((t, i) => (i === c.recitals.length - 1 ? `<p class="last">${esc(t)}</p>` : para(t))).join('')}
    ${[...c.sections, ...c.appendices].map(sec => `<h2>${esc(sec.heading)}</h2>${sec.paragraphs.map(para).join('')}`).join('')}
    <table class="sign"><tr>
      <td>${sig(mine)}<div class="who">העובד</div></td>
      <td>${sig(staff.startsWith('data:image/') ? staff : '')}<div class="who">המעסיק</div></td>
    </tr></table>
  </body></html>`;
  return { buffer: await renderPdf(html, { top: '16mm', bottom: '16mm', left: '16mm', right: '16mm' }), name: signed ? `הסכם עבודה חתום ${e.full_name} ${dmy(c.signed.at)}.pdf` : `הסכם עבודה (טיוטה לא חתומה) ${e.full_name}.pdf`, mime: 'application/pdf' };
}

const BUILD = { form101: form101Pdf, contract: contractPdf };
const TITLES = { form101: 'טופס 101', contract: 'הסכם העבודה החתום' };
const available = e => ({ form101: !!(e.form101 && e.personal), contract: !!e.contract_snapshot?.signed });

// → { sent: true, to } or throws an Error whose message is Hebrew for the screen.
//   to: 'employee' | 'accountant' | 'email' (any address, `email`)   via: 'whatsapp' | 'email'
//
// Phase 194 (Oran, 3.12.2026): the employee never gets the files themselves. The business WhatsApp is
// read by other people, so what goes to him — by WhatsApp or by email — is a link to his own page
// (/my-onboarding), where the documents can be viewed and downloaded only after he logs in with his
// user name and password. The accountant (or another address the manager types) still gets the PDFs
// attached, by email only.
async function sendDocs(e, { to = 'employee', via = 'whatsapp', which = ['form101', 'contract'], email, origin = '' } = {}) {
  const ok = available(e);
  const list = which.filter(k => BUILD[k] && ok[k]);
  if (!list.length) throw new Error('אין עדיין מסמך לשלוח');
  const names = list.map(k => TITLES[k]).join(' ו');
  const first = e.full_name.split(' ')[0];

  if (to === 'employee') {
    const link = `${origin || process.env.APP_URL || ''}/my-onboarding`;
    const text = `היי ${first}, ${names} שלך ${list.length > 1 ? 'מוכנים' : 'מוכן'} לצפייה ולהורדה:\n${link}\nנכנסים עם שם המשתמש והסיסמה שלך במערכת.\n${biz().name}`;
    if (via === 'whatsapp') {
      const phone = waPhone(e.phone);
      if (!phone) throw new Error('אין לעובד מספר טלפון');
      if (!(await sendTextToPhones([phone], text)).length) throw new Error('הוואטסאפ לא נשלח');
      return { sent: true, to: e.phone };
    }
    const address = e.personal?.email;
    if (!address || !/^\S+@\S+\.\S+$/.test(address)) throw new Error('העובד לא מסר כתובת מייל');
    await sendEmail({ to: address, subject: `${names} שלך — ${biz().name}`, body: text });
    return { sent: true, to: address };
  }

  if (via !== 'email') throw new Error('לרואה החשבון שולחים במייל');
  const address = email || (to === 'accountant' ? await setting('finance_accountant_email') : '');
  if (!address || !/^\S+@\S+\.\S+$/.test(address)) throw new Error('חסרה כתובת מייל');
  const docs = [];
  for (const k of list) docs.push(await BUILD[k](e));
  await sendEmail({
    to: address,
    subject: `${names} — ${e.full_name} (${biz().name})`,
    body: `שלום,\n\nמצורפים ${names} של העובד/ת ${e.full_name}${e.personal?.id_number ? `, ת"ז ${e.personal.id_number}` : ''}, תחילת עבודה ${dmy(e.start_date instanceof Date ? e.start_date.toISOString() : e.start_date)}.\n\nבברכה,\n${biz().name}`,
    attachments: docs.map(d => ({ buffer: d.buffer, name: d.name, mime: d.mime })),
  });
  if (to === 'accountant') await pool.query(
    `INSERT INTO settings (key, value, updated_at) VALUES ('finance_accountant_email', $1, NOW()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`, [address]).catch(() => {});
  return { sent: true, to: address };
}

// When the employee finished all five steps he is told where his documents are: a link by WhatsApp,
// and by email when he gave one. No file leaves the system here. Never throws; what failed is logged.
async function sendOnCompletion(e, origin) {
  for (const via of ['whatsapp', ...(e.personal?.email ? ['email'] : [])]) {
    try { await sendDocs(e, { to: 'employee', via, origin }); } catch (err) { console.error(`[EmployeeDocs] completion → ${via}:`, err.message); }
  }
}

module.exports = { form101Pdf, contractPdf, sendDocs, sendOnCompletion, available, BUILD };
module.exports.renderPdf = renderPdf; // exported for tests
