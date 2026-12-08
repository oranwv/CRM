// Reads a payment proof that is already in the lead's files (Phase 199, Oran 3.12.2026): a
// screenshot of a bank transfer / Bit / PayBox, or a PDF confirmation. Returns what it could read —
// { date: 'YYYY-MM-DD'|null, amount: number|null, method: string|null } — so the "התקבלה מקדמה"
// window can fill the payment date (which then goes into the invoice request). Reads only.
const axios = require('axios');
const { openai } = require('./openaiClient');
const { getSignedUrl, storedNameFromUrl } = require('./storageService');

const METHODS = ['העברה בנקאית', 'ביט', 'פייבוקס', 'מזומן', "צ'ק", 'אשראי'];

function prompt(today) {
  return `לפניך אסמכתא לתשלום שלקוח שלח למקום אירועים: צילום מסך של העברה בנקאית, ביט, פייבוקס, אישור תשלום באשראי, צילום צ'ק או מסמך דומה.
החזר JSON בלבד: {"date":"YYYY-MM-DD"|null,"amount":number|null,"method":"העברה בנקאית"|"ביט"|"פייבוקס"|"מזומן"|"צ'ק"|"אשראי"|null}
- date: התאריך שבו התשלום בוצע (תאריך ההעברה / ביצוע הפעולה / תאריך הערך), כפי שכתוב באסמכתא. תאריכים בישראל כתובים יום/חודש/שנה. היום ${today}. אם כתובה רק שעה, "היום" או "אתמול" בלי תאריך — null. אל תנחש.
- amount: הסכום ששולם בשקלים, כמספר בלי פסיקים. אם לא ברור — null.
- method: רק אם ברור מהמסמך.
אם זה בכלל לא אסמכתא לתשלום, החזר null בכל השדות.`;
}

// Model output → safe values. Pure, unit-testable.
function cleanProof(raw, today) {
  const o = raw && typeof raw === 'object' ? raw : {};
  let date = typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) && !Number.isNaN(Date.parse(o.date)) ? o.date : null;
  // a payment cannot be in the future, and a proof from years ago is a misread year
  if (date && (date > today || date < `${Number(today.slice(0, 4)) - 2}-01-01`)) date = null;
  const amt = typeof o.amount === 'string' ? Number(o.amount.replace(/[^\d.]/g, '')) : Number(o.amount);
  const amount = Number.isFinite(amt) && amt > 0 && amt < 10000000 ? Math.round(amt * 100) / 100 : null;
  const method = METHODS.includes(o.method) ? o.method : null;
  return { date, amount, method };
}

async function pdfText(buffer) {
  let parser;
  try {
    const { PDFParse } = require('pdf-parse');
    parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    const text = (result.pages && result.pages.length) ? result.pages.map(p => p.text || '').join('\n') : String(result.text || '');
    return text.replace(/[ \t]+/g, ' ').trim().slice(0, 4000);
  } catch { return ''; }
  finally { try { await parser?.destroy(); } catch { /* ignore */ } }
}

// file = a `files` row: { filename, stored_name, url, file_type }
async function readPaymentProof(file) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const stored = file.stored_name || storedNameFromUrl(file.url);
  if (!stored) return { date: null, amount: null, method: null, unreadable: 'no-file' };
  const type = String(file.file_type || '').toLowerCase();
  const name = String(file.filename || '').toLowerCase();
  const isImage = type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(name);
  const isPdf = type === 'application/pdf' || name.endsWith('.pdf');
  if (!isImage && !isPdf) return { date: null, amount: null, method: null, unreadable: 'type' };

  const url = await getSignedUrl(stored, 300);
  let content;
  if (isImage) {
    content = [{ type: 'text', text: prompt(today) }, { type: 'image_url', image_url: { url, detail: 'high' } }];
  } else {
    const { data } = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000, maxContentLength: 25 * 1024 * 1024 });
    const text = await pdfText(Buffer.from(data));
    if (!text) return { date: null, amount: null, method: null, unreadable: 'scanned-pdf' };
    content = [{ type: 'text', text: `${prompt(today)}\n\nתוכן המסמך:\n${text}` }];
  }
  const completion = await openai('payment-proof-read').chat.completions.create({
    model: 'gpt-4o', max_tokens: 200, temperature: 0, response_format: { type: 'json_object' },
    messages: [{ role: 'user', content }],
  });
  let parsed = {};
  try { parsed = JSON.parse(completion.choices[0].message.content || '{}'); } catch { parsed = {}; }
  return cleanProof(parsed, today);
}

module.exports = { readPaymentProof, cleanProof, METHODS };
