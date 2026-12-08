// Finance invoice scanner — scans Gmail accounts for supplier invoices and files
// them into Google Drive, one folder per month ("MM-YYYY") under a "חשבוניות" root,
// with a sub-folder per mailbox address inside each month (since 2026-09-22;
// older files sit directly in the month folder and count as the business mailbox).
//
// Pipeline per email: cheap keyword/attachment prefilter → AI confirmation
// (Claude, structured JSON) → download the invoice (attachment or link) →
// upload to the month folder in Drive → record in finance_invoice_files.
// De-dupe: finance_scanned_emails tracks every scanned gmail message id.
const fs     = require('fs');
const { biz } = require('./businessProfile');
const path   = require('path');
const stream = require('stream');
const axios  = require('axios');
const jwt    = require('jsonwebtoken');
const { google } = require('googleapis');
const { OpenAI } = require('openai');
const pool = require('../db/pool');

const CREDENTIALS_PATH = path.join(__dirname, '../credentials.json');
const TOKEN_PATH       = path.join(__dirname, '../google_token.json');
const ROOT_FOLDER_NAME = 'חשבוניות';
const KEYWORDS = ['חשבונית', 'קבלה', 'invoice', 'receipt', 'חשבונית מס'];

// ── OAuth helpers ─────────────────────────────────────────────────────────────

function oauthClient(redirectUri = 'http://localhost:3333/callback') {
  const creds = JSON.parse(fs.readFileSync(CREDENTIALS_PATH));
  const { client_id, client_secret } = creds.installed || creds.web || creds;
  return new google.auth.OAuth2(client_id, client_secret, redirectUri);
}

function primaryAuth() {
  const auth = oauthClient();
  auth.setCredentials(JSON.parse(fs.readFileSync(TOKEN_PATH)));
  return auth;
}

function authForToken(tokenJson) {
  // Extra mailboxes were authorized through the web client — refresh through it too
  const auth = process.env.GOOGLE_WEB_CLIENT_ID ? webOauthClient() : oauthClient();
  auth.setCredentials(typeof tokenJson === 'string' ? JSON.parse(tokenJson) : tokenJson);
  return auth;
}

// Connect-URL + callback for ADDITIONAL mailboxes (gmail.readonly only).
// Redirect URI: `${SERVER_URL}/api/finance/gmail/oauth/callback` — must be
// registered in the Google Cloud Console OAuth client.
function connectRedirectUri() {
  return `${process.env.SERVER_URL || 'http://localhost:3000'}/api/finance/gmail/oauth/callback`;
}

// credentials.json is a *Desktop* OAuth client, which Google only allows to
// redirect to localhost — using it with the Railway callback URL fails with
// "Access blocked: doesn't comply with OAuth 2.0 policy (invalid_request)".
// Connecting extra mailboxes therefore uses a separate *Web application*
// client from env (GOOGLE_WEB_CLIENT_ID / GOOGLE_WEB_CLIENT_SECRET) whose
// authorized redirect URI is connectRedirectUri(). Tokens obtained through it
// must also be refreshed through it, hence authForToken() uses the same client.
function webOauthClient() {
  const { GOOGLE_WEB_CLIENT_ID, GOOGLE_WEB_CLIENT_SECRET } = process.env;
  if (!GOOGLE_WEB_CLIENT_ID || !GOOGLE_WEB_CLIENT_SECRET) {
    throw new Error('חיבור תיבות נוספות דורש GOOGLE_WEB_CLIENT_ID ו-GOOGLE_WEB_CLIENT_SECRET (OAuth client מסוג Web application) במשתני הסביבה');
  }
  return new google.auth.OAuth2(GOOGLE_WEB_CLIENT_ID, GOOGLE_WEB_CLIENT_SECRET, connectRedirectUri());
}

function buildConnectUrl(userId) {
  const auth = webOauthClient();
  const state = jwt.sign({ uid: userId, purpose: 'finance-gmail' }, process.env.JWT_SECRET, { expiresIn: '15m' });
  return auth.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: ['https://www.googleapis.com/auth/gmail.readonly'],
    state,
  });
}

// Public endpoint (Google redirects the browser here). Validates the signed state.
async function oauthCallbackHandler(req, res) {
  const { code, state, error } = req.query;
  // Opened as a popup → close it; opened in the same tab (popup blocked) → go back to the finance page.
  const html = (msg) => res.send(`<html dir="rtl"><body style="font-family:sans-serif;text-align:center;padding-top:80px"><h3>${msg}</h3><p>אפשר לסגור את החלון.</p><script>setTimeout(()=>{ if (window.opener) window.close(); else window.location.replace('/finance'); },2500)</script></body></html>`);
  try {
    if (error) return html('החיבור בוטל');
    jwt.verify(state, process.env.JWT_SECRET); // throws if forged/expired
    const auth = webOauthClient();
    const { tokens } = await auth.getToken(code);
    auth.setCredentials(tokens);
    const gmail = google.gmail({ version: 'v1', auth });
    const { data: profile } = await gmail.users.getProfile({ userId: 'me' });
    await pool.query(
      `INSERT INTO finance_gmail_accounts (email, token_json)
       VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET token_json = $2, active = TRUE`,
      [profile.emailAddress, JSON.stringify(tokens)]
    );
    console.log('[FinanceScan] Connected mailbox:', profile.emailAddress);
    return html(`התיבה ${profile.emailAddress} חוברה בהצלחה ✓`);
  } catch (err) {
    console.error('[FinanceScan] OAuth callback error:', err.message);
    return html('שגיאה בחיבור התיבה');
  }
}

// ── Drive: root + monthly folders ─────────────────────────────────────────────

async function ensureFolder(drive, name, parentId = null) {
  const q = [
    `name = '${name.replace(/'/g, "\\'")}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
    parentId ? `'${parentId}' in parents` : null,
  ].filter(Boolean).join(' and ');
  const { data } = await drive.files.list({ q, fields: 'files(id)', pageSize: 1 });
  if (data.files?.length) return data.files[0].id;
  const { data: created } = await drive.files.create({
    requestBody: { name, mimeType: 'application/vnd.google-apps.folder', ...(parentId ? { parents: [parentId] } : {}) },
    fields: 'id',
  });
  return created.id;
}

async function getRootFolderId(drive) {
  const { rows } = await pool.query(
    "SELECT key, value FROM settings WHERE key IN ('finance_drive_root_id', 'finance_drive_root_link')");
  const settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
  if (settings.finance_drive_root_id) {
    try {
      await drive.files.get({ fileId: settings.finance_drive_root_id, fields: 'id', supportsAllDrives: true });
      return settings.finance_drive_root_id;
    } catch {
      // Admin explicitly configured a folder (link saved) — fail loudly rather
      // than silently filing into a new auto-created folder.
      if (settings.finance_drive_root_link) {
        throw new Error('תיקיית הדרייב שהוגדרה בפאנל הניהול אינה נגישה — בדוק את הקישור וההרשאות');
      }
      /* auto-created folder was deleted — recreate below */
    }
  }
  const id = await ensureFolder(drive, ROOT_FOLDER_NAME);
  await pool.query(
    `INSERT INTO settings (key, value, updated_at) VALUES ('finance_drive_root_id', $1, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`, [id]);
  return id;
}

async function uploadToDrive(drive, folderId, filename, buffer, mimeType) {
  // Idempotent: a file with this name already in the folder (e.g. uploaded by
  // a run whose DB record failed afterwards) is reused instead of duplicated.
  const { data: existing } = await drive.files.list({
    q: `'${folderId}' in parents and name = '${filename.replace(/'/g, "\\'")}' and trashed = false`,
    fields: 'files(id, webViewLink)', pageSize: 1,
  });
  if (existing.files?.length) return existing.files[0];
  const body = new stream.PassThrough();
  body.end(buffer);
  const { data } = await drive.files.create({
    requestBody: { name: filename, parents: [folderId] },
    media: { mimeType: mimeType || 'application/pdf', body },
    fields: 'id, webViewLink',
  });
  return data; // { id, webViewLink }
}

// ── Gmail message parsing ─────────────────────────────────────────────────────

const b64urlDecode = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function walkParts(payload, out) {
  if (!payload) return;
  if (payload.filename && payload.body?.attachmentId) {
    out.attachments.push({ filename: payload.filename, attachmentId: payload.body.attachmentId, mimeType: payload.mimeType });
  }
  if (payload.mimeType === 'text/plain' && payload.body?.data) out.text += b64urlDecode(payload.body.data).toString('utf-8') + '\n';
  if (payload.mimeType === 'text/html' && payload.body?.data) out.html += b64urlDecode(payload.body.data).toString('utf-8') + '\n';
  (payload.parts || []).forEach(p => walkParts(p, out));
}

function extractLinks(text, html) {
  const links = new Set();
  const re = /https?:\/\/[^\s"'<>)\]]+/g;
  for (const m of (text.match(re) || [])) links.add(m);
  for (const m of (html.match(re) || [])) links.add(m);
  return [...links].slice(0, 30);
}

// ── AI classification (OpenAI, JSON mode — same provider as the chat) ─────────

async function classifyEmail({ subject, from, snippet, attachments, links }) {
  if (!process.env.OPENAI_API_KEY) return null; // caller falls back to keyword-only
  const openai = require('./openaiClient').openai('invoice-classifier');
  const prompt = `אתה מסווג מיילים עבור עסק אירועים בשם "${biz().name}". קבע האם המייל הבא הוא חשבונית/קבלה שספק שלח לעסק (הוצאה של העסק).

חשוב: חשבוניות שהעסק עצמו הוציא ללקוחות שלו (למשל דרך GreenInvoice של ${biz().name}, או מיילים שנשלחו על ידי ${biz().name}) הן לא חשבוניות ספק — סווג אותן כ-false. מיילים שיווקיים שמזכירים "חשבונית" הם false. חשבון חודשי/תקופתי של ספק שירות (בזק, חברת חשמל, מים, סלולר, אינטרנט, ארנונה, ביטוח) עם קובץ מצורף או קישור לצפייה הוא true — גם כשהוא פונה לבעל העסק בשמו הפרטי.

מאת: ${from}
נושא: ${subject}
תקציר: ${snippet}
קבצים מצורפים: ${attachments.map(a => a.filename).join(', ') || 'אין'}
קישורים בגוף: ${links.join('\n') || 'אין'}

אם זו חשבונית ספק שמגיעה כקישור (ולא כקובץ מצורף) — החזר ב-invoice_links את הקישור/ים שכנראה מובילים להורדת החשבונית עצמה (לא קישורי הרשמה/שיווק). אם החשבונית מצורפת כקובץ, החזר invoice_links ריק.

השב JSON בלבד במבנה: {"is_supplier_invoice": boolean, "invoice_links": string[], "reason": string}`;

  try {
    const resp = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      max_tokens: 500,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    });
    const parsed = JSON.parse(resp.choices[0]?.message?.content || '{}');
    return {
      is_supplier_invoice: !!parsed.is_supplier_invoice,
      invoice_links: Array.isArray(parsed.invoice_links) ? parsed.invoice_links : [],
      reason: parsed.reason || '',
    };
  } catch (err) {
    console.error('[FinanceScan] AI classify error:', err.message);
    return null; // fall back to keyword-only
  }
}

// ── Per-attachment confirmation ───────────────────────────────────────────────
// An invoice email often carries other PDFs too (inspection reports, safety
// certificates, appendices). The email-level verdict says "this email has an
// invoice"; this decides, per PDF, whether the document itself is one.
async function pdfText(buffer, maxChars = 2500) {
  let parser;
  try {
    const { PDFParse } = require('pdf-parse');
    parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    const text = (result.pages && result.pages.length) ? result.pages.map(p => p.text || '').join('\n') : String(result.text || '');
    return text.replace(/\s+/g, ' ').trim().slice(0, maxChars);
  } catch { return ''; }
  finally { try { await parser?.destroy(); } catch { /* ignore */ } }
}

// Bump when the classification rules change: emails that an OLDER version
// marked "not an invoice" are looked at again on the next scan of their dates
// (a rejected invoice was otherwise skipped forever).
const CLASSIFIER_VERSION = 2;

const DOC_KEYWORDS = ['חשבונית', 'קבלה', 'invoice', 'receipt', 'חשבון עסקה', 'חשבון תקופתי', 'tax invoice', 'זיכוי'];
// 'תעודת' alone matched "מספר תעודת זהות" on every Bezeq bill and pushed it to
// the AI, which sometimes read "מסמך זה אינו מהווה חשבונית מס" as "not an invoice".
const NON_INVOICE_HINTS = ['דו"ח בדיקה', 'דוח בדיקה', 'אישור יועץ', 'אישור בטיחות', 'תעודת משלוח', 'תעודת אחריות', 'תעודת ביטוח', 'תעודת כשרות', 'נספח', 'הסכם', 'חוזה', 'פוליסה', 'פרוטוקול', 'הצעת מחיר'];
// A document carrying one of these is a bill / invoice whatever else it says —
// including periodic utility bills ("חשבון תקופתי … מסמך זה יהווה קבלה עם תשלומו").
const STRONG_INVOICE = /חשבונית מס|חשבונית עסקה|חשבון עסקה|חשבון תקופתי|חשבונית זיכוי|קבלה מספר|סה"כ לתשלום|סה״כ לתשלום|tax invoice|invoice (?:no|number|#)|amount due|total due/i;

async function classifyAttachment({ filename, text, subject, from }) {
  const t = (text || '').toLowerCase();
  if (!t) return true; // scanned / image-only PDF — can't tell, keep it (the review screen exists for that)
  const kw = DOC_KEYWORDS.some(k => t.includes(k.toLowerCase()));
  const nonInv = NON_INVOICE_HINTS.some(k => t.includes(k.toLowerCase()));
  if (STRONG_INVOICE.test(text) && !nonInv) return true; // bill / invoice wording
  if (kw && !nonInv) return true;   // clearly an invoice
  if (!kw && nonInv) return false;  // clearly something else
  if (!process.env.OPENAI_API_KEY) return kw;
  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const resp = await openai.chat.completions.create({
      model: 'gpt-4o-mini', max_tokens: 120, response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: `המסמך הבא הגיע כקובץ מצורף במייל (מאת: ${from}, נושא: ${subject}, שם קובץ: ${filename}). קבע האם המסמך עצמו הוא חשבונית / קבלה / חשבון עסקה / חשבונית זיכוי (מסמך כספי שספק הוציא). דו"ח בדיקה, אישור, תעודה, נספח, הסכם, פוליסה או הצעת מחיר אינם חשבונית. חשבון תקופתי של ספק שירות (בזק, חשמל, מים, סלולר, ארנונה) הוא כן חשבונית לצורך זה — גם אם כתוב בו "מסמך זה אינו מהווה חשבונית מס" או "יהווה קבלה עם תשלומו".

תחילת המסמך:
${text}

השב JSON בלבד: {"is_invoice": boolean, "reason": string}` }],
    });
    const parsed = JSON.parse(resp.choices[0]?.message?.content || '{}');
    return !!parsed.is_invoice;
  } catch (err) {
    console.error('[FinanceScan] attachment classify error:', err.message);
    return kw;
  }
}

// ── Invoice download (links) ──────────────────────────────────────────────────

const isPdfBuffer = (buf) => buf && buf.length > 4 && buf.slice(0, 5).toString('latin1') === '%PDF-';
const AXIOS_OPTS = {
  responseType: 'arraybuffer', timeout: 25000, maxRedirects: 5,
  headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36' },
  validateStatus: (s) => s >= 200 && s < 400,
};

// Resolve a possibly-relative URL against the page it was found on.
function absUrl(href, base) {
  try { return new URL(href, base).href; } catch { return null; }
}

async function tryFetchPdf(url) {
  const r = await axios.get(url, AXIOS_OPTS);
  const buf = Buffer.from(r.data);
  const type = (r.headers['content-type'] || '').toLowerCase();
  const disp = (r.headers['content-disposition'] || '').toLowerCase();
  if (type.includes('pdf') || disp.includes('.pdf') || isPdfBuffer(buf)) {
    return { buffer: buf, mimeType: 'application/pdf' };
  }
  return null; // not a PDF (html/json/etc.)
}

// Supplier invoice links usually land on a page (PayPlus/EZcount/GreenInvoice)
// with a "הורדת מקור" button. Follow the page and try the real download links —
// they don't necessarily end in .pdf, so we probe candidates by keyword and by
// verifying each response is actually a PDF (content-type OR %PDF magic bytes).
async function downloadFromLink(url) {
  const direct = await tryFetchPdf(url);
  if (direct) return direct;

  // Landing page — collect candidate links and rank download-looking ones first
  const resp = await axios.get(url, AXIOS_OPTS);
  const type = (resp.headers['content-type'] || '').toLowerCase();
  if (!type.includes('html')) throw new Error(`לא נמצא PDF בקישור (content-type: ${type})`);
  const html = Buffer.from(resp.data).toString('utf-8');
  const base = resp.request?.res?.responseUrl || url;

  const candidates = new Set();
  // hrefs / src / data-* attributes and bare URLs in scripts
  for (const m of html.matchAll(/(?:href|src|data-[\w-]*(?:url|href|link|file))\s*=\s*["']([^"']+)["']/gi)) {
    const abs = absUrl(m[1], base); if (abs) candidates.add(abs);
  }
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>)\\]+/gi)) candidates.add(m[1] || m[0]);

  const DL_HINTS = ['download', 'pdf', 'source', 'מקור', 'origin', 'getfile', 'document', 'invoice', 'attachment', 'export', 'print'];
  const ranked = [...candidates].sort((a, b) => {
    const score = (u) => DL_HINTS.reduce((s, h) => s + (u.toLowerCase().includes(h) ? 1 : 0), 0);
    return score(b) - score(a);
  }).slice(0, 8);

  for (const l of ranked) {
    try { const pdf = await tryFetchPdf(l); if (pdf) return pdf; } catch { /* next */ }
  }
  throw new Error('לא נמצא קובץ PDF בדף ההורדה (ייתכן שנדרשת התחברות)');
}

// ── Main scan ─────────────────────────────────────────────────────────────────

// Phase 240 — MAX / CAL only announce by email that the monthly statement is ready on their site;
// the file itself never arrives. The notice opens a task (ניהול משימות, כספים) for the first admin,
// once per email, and only for a fresh notice so a first scan of old mail does not open a pile.
const STATEMENT_NOTICE = /(פירוט החיובים|דף פירוט|דף הפירוט).{0,80}(מוכנ|זמין|ממתין)/;
async function statementNoticeTask({ gmailId, subject, date }) {
  if (!STATEMENT_NOTICE.test(subject || '')) return;
  if (!(date instanceof Date) || isNaN(date) || Date.now() - date.getTime() > 20 * 86400000) return;
  const key = `statement:${gmailId}`;
  const { rowCount } = await pool.query('SELECT 1 FROM finance_insight_tasks WHERE insight_key = $1', [key]);
  if (rowCount) return;
  const { rows: [u] } = await pool.query(
    `SELECT id FROM users WHERE (role = 'admin' OR roles @> ARRAY['admin']::text[]) AND NOT COALESCE(blocked, false) ORDER BY id LIMIT 1`);
  if (!u) return;
  const day = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
  const due = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const { rows: [t] } = await pool.query(
    `INSERT INTO hub_tasks (title, notes, category, is_private, assigned_to, created_by, due_date)
     VALUES ($1, $2, 'finance', FALSE, $3, $3, $4) RETURNING id`,
    ['להוריד ולהעלות את דף הפירוט של האשראי',
     `הגיעה הודעה במייל ב-${day}: "${String(subject).slice(0, 140)}".\nלהיכנס לאתר חברת האשראי, להוריד את דף הפירוט ולהעלות אותו במסך כספים.\n\nנוצר אוטומטית מסריקת המייל.`,
     u.id, due]);
  await pool.query(
    'INSERT INTO finance_insight_tasks (insight_key, hub_task_id, created_by) VALUES ($1, $2, $3) ON CONFLICT (insight_key) DO NOTHING', [key, t.id, u.id]);
}

async function listScanAccounts() {
  const accounts = [{ email: 'primary', auth: primaryAuth() }];
  const { rows } = await pool.query('SELECT email, token_json FROM finance_gmail_accounts WHERE active = TRUE');
  for (const r of rows) accounts.push({ email: r.email, auth: authForToken(r.token_json) });
  return accounts;
}

// Live status — the route starts scanRange in the background and the client
// polls this object; `summary` is the same object scanRange mutates, so the
// counters update live during the scan.
const scanStatus = { running: false, from: null, to: null, startedAt: null, finishedAt: null, summary: null, error: null };

// from/to: 'YYYY-MM-DD' inclusive. Returns a summary.
async function scanRange(from, to) {
  if (scanStatus.running) throw new Error('סריקה כבר רצה — המתן לסיומה');
  const afterEpoch  = Math.floor(new Date(`${from}T00:00:00`).getTime() / 1000);
  const beforeEpoch = Math.floor(new Date(`${to}T00:00:00`).getTime() / 1000) + 86400;

  const summary = { scanned: 0, candidates: 0, invoices: 0, filesSaved: 0, failures: [], aiUsed: !!process.env.OPENAI_API_KEY, accounts: [] };
  Object.assign(scanStatus, { running: true, from, to, startedAt: new Date().toISOString(), finishedAt: null, summary, error: null });
  try {
  const primaryDriveAuth = primaryAuth(); // Drive uploads always go to the business account
  const drive = google.drive({ version: 'v3', auth: primaryDriveAuth });
  const rootId = await getRootFolderId(drive);
  const monthFolders = {};

  for (const account of await listScanAccounts()) {
    const gmail = google.gmail({ version: 'v1', auth: account.auth });
    // Files are filed per mailbox: חשבוניות / MM-YYYY / <mailbox address> / file.
    // The primary account is labelled 'primary' internally — resolve its real address.
    let mailboxName = account.email;
    if (mailboxName === 'primary') {
      try { mailboxName = (await gmail.users.getProfile({ userId: 'me' })).data.emailAddress || 'primary'; } catch { /* keep label */ }
      await pool.query(
        `INSERT INTO settings (key, value, updated_at) VALUES ('finance_primary_email', $1, NOW())
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`, [mailboxName]).catch(() => {});
    }
    summary.accounts.push(account.email);
    let pageToken;
    do {
      let list;
      try {
        ({ data: list } = await gmail.users.messages.list({
          userId: 'me', q: `after:${afterEpoch} before:${beforeEpoch} -in:sent -in:drafts`, maxResults: 100, pageToken,
        }));
      } catch (err) {
        summary.failures.push({ account: mailboxName, error: `Gmail: ${err.message}` });
        break;
      }
      pageToken = list.nextPageToken;

      for (const m of list.messages || []) {
        // Skip only fully-handled emails. An email marked as an invoice whose
        // files never saved (or partially failed — e.g. scans run with the old
        // Drive-readonly token) is reprocessed.
        const { rows: seen } = await pool.query(
          `SELECT s.is_invoice, COALESCE(s.classifier_version, 1) AS classifier_version,
                  COUNT(f.*) FILTER (WHERE f.status IN ('saved', 'trashed'))::int  AS saved_count,
                  COUNT(f.*) FILTER (WHERE f.status = 'failed')::int AS failed_count
           FROM finance_scanned_emails s
           LEFT JOIN finance_invoice_files f ON f.gmail_message_id = s.gmail_id
           WHERE s.gmail_id = $1
           GROUP BY s.gmail_id, s.is_invoice, s.classifier_version`, [m.id]);
        if (seen.length) {
          const s = seen[0];
          // "Not an invoice" stands only if the current rules said so
          const rejectedByCurrentRules = !s.is_invoice && s.classifier_version >= CLASSIFIER_VERSION;
          const fullyHandled = rejectedByCurrentRules || (s.is_invoice && s.saved_count > 0 && s.failed_count === 0);
          if (fullyHandled) continue;
        }
        summary.scanned++;

        let isInvoice = false;
        try {
          const { data: msg } = await gmail.users.messages.get({ userId: 'me', id: m.id, format: 'full' });
          const headers = Object.fromEntries((msg.payload?.headers || []).map(h => [h.name.toLowerCase(), h.value]));
          const subject = headers.subject || '';
          const fromH   = headers.from || '';
          const emailDate = new Date(Number(msg.internalDate));
          const parts = { attachments: [], text: '', html: '' };
          walkParts(msg.payload, parts);
          const pdfAttachments = parts.attachments.filter(a => /\.pdf$/i.test(a.filename) || (a.mimeType || '').includes('pdf'));
          const links = extractLinks(parts.text, parts.html);

          // Phase 240: a card company's "דף הפירוט מוכן" notice becomes a task to download and upload it
          await statementNoticeTask({ gmailId: m.id, subject, date: emailDate }).catch(e => console.error('[InvoiceScan] statement notice:', e.message));

          // Stage 1 — cheap prefilter
          const haystack = `${subject} ${msg.snippet || ''} ${parts.text.slice(0, 2000)}`.toLowerCase();
          const keywordHit = KEYWORDS.some(k => haystack.includes(k.toLowerCase()));
          if (!keywordHit && !pdfAttachments.length) {
            await markScanned(m.id, account.email, false);
            continue;
          }
          summary.candidates++;

          // Stage 2 — AI confirmation (falls back to keyword-only when unavailable)
          const verdict = await classifyEmail({
            subject, from: fromH, snippet: (msg.snippet || '') + '\n' + parts.text.slice(0, 1500),
            attachments: pdfAttachments, links,
          });
          isInvoice = verdict ? verdict.is_supplier_invoice : keywordHit;
          const invoiceLinks = verdict?.invoice_links || [];

          if (isInvoice) {
            summary.invoices++;
            const monthKey = `${String(emailDate.getMonth() + 1).padStart(2, '0')}-${emailDate.getFullYear()}`;
            if (!monthFolders[monthKey]) monthFolders[monthKey] = await ensureFolder(drive, monthKey, rootId);
            const boxKey = `${monthKey}/${mailboxName}`;
            if (!monthFolders[boxKey]) monthFolders[boxKey] = await ensureFolder(drive, mailboxName, monthFolders[monthKey]);
            const folderId = monthFolders[boxKey];
            const datePrefix = emailDate.toISOString().slice(0, 10);
            const files = [];
            let failedHere = false;

            for (const att of pdfAttachments) {
              try {
                const { data: attData } = await gmail.users.messages.attachments.get({ userId: 'me', messageId: m.id, id: att.attachmentId });
                const buffer = b64urlDecode(attData.data);
                // Only the PDFs that are themselves invoices — not the report /
                // certificate / appendix that came along in the same email.
                const text = await pdfText(buffer);
                const ok = await classifyAttachment({ filename: att.filename, text, subject, from: fromH });
                if (!ok) { summary.skippedAttachments = (summary.skippedAttachments || 0) + 1; console.log(`[FinanceScan] skipped non-invoice attachment: ${att.filename} (${subject})`); continue; }
                files.push({ name: `${datePrefix} ${att.filename}`, buffer, mimeType: att.mimeType || 'application/pdf', kind: 'attachment' });
              } catch (err) {
                failedHere = true;
                summary.failures.push({ subject, error: `צרופה: ${err.message}`, gmailId: m.id, account: mailboxName, emailDate });
              }
            }
            for (const link of invoiceLinks.slice(0, 3)) {
              try {
                const dl = await downloadFromLink(link);
                files.push({ name: `${datePrefix} ${sanitize(subject) || 'חשבונית'}.pdf`, buffer: dl.buffer, mimeType: dl.mimeType, kind: 'link' });
              } catch (err) {
                failedHere = true;
                summary.failures.push({ subject, error: `קישור: ${err.message}`, gmailId: m.id, account: mailboxName, emailDate });
                await recordFile(m.id, account.email, { subject, from: fromH, emailDate, filename: link, kind: 'link', status: 'failed', error: err.message });
              }
            }

            // Every PDF turned out to be a report/certificate and no invoice link
            // was found: treat the email as "not an invoice" so it is not retried forever.
            if (!files.length && !failedHere) isInvoice = false;

            for (const f of files) {
              // Already saved in a previous (partial) run — don't duplicate in Drive
              const { rows: alreadySaved } = await pool.query(
                "SELECT 1 FROM finance_invoice_files WHERE gmail_message_id = $1 AND filename = $2 AND status IN ('saved', 'trashed')",
                [m.id, f.name]);
              if (alreadySaved.length) continue;
              try {
                const uploaded = await uploadToDrive(drive, folderId, f.name, f.buffer, f.mimeType);
                await require('./invoicePreviewService').storePreviewSafe(uploaded.id, f.buffer, f.mimeType);
                await recordFile(m.id, account.email, {
                  subject, from: fromH, emailDate, filename: f.name, kind: f.kind,
                  status: 'saved', driveFileId: uploaded.id, driveLink: uploaded.webViewLink, driveFolder: boxKey,
                });
                summary.filesSaved++;
              } catch (err) {
                summary.failures.push({ subject, error: `דרייב: ${err.message}`, gmailId: m.id, account: mailboxName, emailDate });
                await recordFile(m.id, account.email, { subject, from: fromH, emailDate, filename: f.name, kind: f.kind, status: 'failed', error: err.message });
              }
            }
          }
          await markScanned(m.id, account.email, isInvoice);
        } catch (err) {
          // Do NOT mark as scanned — a transient failure (Drive/OpenAI/network)
          // must not permanently consume the email; it will retry on the next scan.
          summary.failures.push({ account: mailboxName, error: err.message, gmailId: m.id });
        }
      }
    } while (pageToken);
    await pool.query('UPDATE finance_gmail_accounts SET last_scan_at = NOW() WHERE email = $1', [account.email]).catch(() => {});
  }
  console.log(`[FinanceScan] ${from}..${to}: scanned ${summary.scanned}, invoices ${summary.invoices}, saved ${summary.filesSaved}, failures ${summary.failures.length}`);
  return summary;
  } catch (err) {
    scanStatus.error = err.message;
    throw err;
  } finally {
    scanStatus.running = false;
    scanStatus.finishedAt = new Date().toISOString();
  }
}

const sanitize = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80);

async function markScanned(gmailId, account, isInvoice) {
  await pool.query(
    `INSERT INTO finance_scanned_emails (gmail_id, account_email, is_invoice, classifier_version) VALUES ($1, $2, $3, $4)
     ON CONFLICT (gmail_id) DO UPDATE SET is_invoice = EXCLUDED.is_invoice, classifier_version = EXCLUDED.classifier_version, scanned_at = NOW()`,
    [gmailId, account, isInvoice, CLASSIFIER_VERSION]);
}

async function recordFile(gmailId, account, f) {
  await pool.query(
    `INSERT INTO finance_invoice_files
       (gmail_message_id, account_email, email_subject, email_from, email_date, filename, source_kind, status, error, drive_file_id, drive_link, drive_folder)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (gmail_message_id, filename) DO UPDATE SET
       status = EXCLUDED.status, error = EXCLUDED.error, drive_file_id = EXCLUDED.drive_file_id,
       drive_link = EXCLUDED.drive_link, drive_folder = EXCLUDED.drive_folder`,
    [gmailId, account, f.subject || '', f.from || '', f.emailDate || null, f.filename, f.kind, f.status, f.error || null,
     f.driveFileId || null, f.driveLink || null, f.driveFolder || null]);
}

// ── Daily automatic scan (today's emails), runs once a day at ~20:00 ─────────
function startDailyInvoiceScan() {
  setInterval(async () => {
    try {
      if (new Date().getHours() !== 20) return;
      const today = new Date().toISOString().slice(0, 10);
      const { rows } = await pool.query("SELECT value FROM settings WHERE key = 'finance_last_auto_scan'");
      if (rows[0]?.value === today) return;
      await pool.query(
        `INSERT INTO settings (key, value, updated_at) VALUES ('finance_last_auto_scan', $1, NOW())
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`, [today]);
      console.log('[FinanceScan] Daily auto-scan starting');
      await scanRange(today, today);
    } catch (err) {
      console.error('[FinanceScan] Daily scan error:', err.message);
    }
  }, 60 * 60 * 1000);
}

module.exports = { classifyAttachment, pdfText, scanRange, scanStatus, startDailyInvoiceScan, buildConnectUrl, oauthCallbackHandler, primaryAuth, getRootFolderId, ensureFolder };
