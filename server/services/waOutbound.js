// Shared Green API outbound helpers (text + file by URL) for places that are not
// the lead WhatsApp tab — the AI assistant's "שלח בוואטסאפ", etc.
// Mirrors the send-file flow in routes/whatsapp.js: upload the bytes to Green API
// storage once, then sendFileByUrl per recipient. Never throws on a single bad
// recipient — returns the phones that were actually sent to.
const axios    = require('axios');
const FormData = require('form-data');

function base() {
  const { GREEN_API_URL, GREEN_API_INSTANCE, GREEN_API_TOKEN } = process.env;
  if (!GREEN_API_URL || !GREEN_API_INSTANCE || !GREEN_API_TOKEN) throw new Error('Green API is not configured');
  return `${GREEN_API_URL}/waInstance${GREEN_API_INSTANCE}`;
}
const method = (m) => `${base()}/${m}/${process.env.GREEN_API_TOKEN}`;

// Same 3-second pacing as routes/whatsapp.js (module-local clock — good enough,
// Green API tolerates the occasional overlap).
let lastSend = 0;
async function slot() {
  const gap = 3000 - (Date.now() - lastSend);
  if (gap > 0) await new Promise(r => setTimeout(r, gap));
  lastSend = Date.now();
}

// What the provider answered, short enough to show a person and to log.
function greenErrText(err) {
  const st = err?.response?.status, d = err?.response?.data;
  const body = d == null ? '' : (typeof d === 'string' ? d : JSON.stringify(d));
  return [st ? `HTTP ${st}` : '', body || err?.message || ''].filter(Boolean).join(' ').slice(0, 300);
}

// A browser / Drive sometimes hands over "application/octet-stream"; Green API decides what kind of
// file it is from the Content-Type, so fall back to the file name's extension.
function realMime(mime, fileName) {
  if (mime && mime !== 'application/octet-stream') return mime;
  try { return require('mime-types').lookup(fileName || '') || 'application/octet-stream'; } catch { return 'application/octet-stream'; }
}

// Upload a file's bytes to Green API storage → the urlFile that sendFileByUrl takes.
// Phase 191: the documented form of uploadFile is the raw file as the request body with its
// Content-Type; the code used to post a multipart form. The raw form goes first, the old multipart
// form stays as a fallback, and a failure carries the provider's own answer (err.detail).
async function uploadToGreen({ buffer, path }, fileName, mime) {
  const bytes = buffer || require('fs').readFileSync(path);
  const type = realMime(mime, fileName);
  const opts = { maxBodyLength: Infinity, maxContentLength: Infinity, timeout: 90000 };
  const errors = [];
  try {
    const up = await axios.post(method('uploadFile'), bytes, { ...opts, headers: { 'Content-Type': type } });
    if (up.data?.urlFile) return up.data.urlFile;
    errors.push('raw: no urlFile in the answer');
  } catch (err) { errors.push('raw: ' + greenErrText(err)); }
  try {
    const fd = new FormData();
    fd.append('file', bytes, { filename: fileName, contentType: type });
    const up = await axios.post(method('uploadFile'), fd, { ...opts, headers: fd.getHeaders() });
    if (up.data?.urlFile) return up.data.urlFile;
    errors.push('form: no urlFile in the answer');
  } catch (err) { errors.push('form: ' + greenErrText(err)); }
  const e = new Error('Green API upload failed');
  e.userMessage = 'העלאת הקובץ לוואטסאפ נכשלה';
  e.detail = errors.join(' | ');
  console.error('[waOutbound] uploadFile failed:', fileName, type, `${bytes.length} bytes`, e.detail);
  throw e;
}

async function sendTextToPhones(phones, message) {
  const sent = [];
  for (const phone of phones) {
    try {
      await slot();
      await axios.post(method('sendMessage'), { chatId: `${phone}@c.us`, message });
      sent.push(phone);
    } catch (err) {
      console.error('[waOutbound] text send failed for', phone, err.response?.data || err.message);
    }
  }
  return sent;
}

// { signedUrl | buffer, fileName, mime, caption } → phones that received the file.
// `buffer` skips the download (used for files converted on the fly, e.g. HTML → PDF).
// Resolves to { sent, msgIds } — msgIds maps phone → Green API idMessage so the
// caller can log the row with the external id the 30-min sync will recognise.
async function sendFileToPhones(phones, { signedUrl, buffer, fileName, mime = 'application/octet-stream', caption = '' }) {
  const bytes = buffer || Buffer.from((await axios.get(signedUrl, { responseType: 'arraybuffer', timeout: 30000 })).data);
  const urlFile = await uploadToGreen({ buffer: bytes }, fileName, mime);

  const sent = [];
  sent.msgIds = {}; // phone → idMessage (extra property so existing callers that treat the result as an array keep working)
  for (const phone of phones) {
    try {
      await slot();
      const { data } = await axios.post(method('sendFileByUrl'), { chatId: `${phone}@c.us`, urlFile, fileName, caption });
      sent.push(phone);
      sent.msgIds[phone] = data?.idMessage || null;
    } catch (err) {
      console.error('[waOutbound] file send failed for', phone, err.response?.data || err.message);
    }
  }
  return sent;
}

module.exports = { sendTextToPhones, sendFileToPhones, uploadToGreen, greenErrText, realMime };
