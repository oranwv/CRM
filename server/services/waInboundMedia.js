// Incoming WhatsApp files that could not be fetched when the message arrived (Phase 223).
// The message was stored as plain "📎 name" — no file, nothing to open or download (Oran,
// 7.12.2026: "נשלחים קבצים מהוואצ אפ ואין לי אפשרות להוריד אותם"). This fetches the file from
// Green API again — a few times right after the failure, and in a sweep over the last days —
// stores it in the lead's files and turns the message body into the usual [[FILE:id|name]] marker.
const axios = require('axios');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mime = require('mime-types');
const pool = require('../db/pool');
const { uploadFile } = require('./storageService');

const green = (method) => `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/${method}/${process.env.GREEN_API_TOKEN}`;
const configured = () => !!(process.env.GREEN_API_URL && process.env.GREEN_API_INSTANCE && process.env.GREEN_API_TOKEN);
const busy = new Set(); // external ids being fetched right now

function chatIdOf(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (!d) return null;
  return `${d.startsWith('0') ? '972' + d.slice(1) : d}@c.us`;
}

// → true when the message now carries a file
async function fetchAndStore({ externalId, chatId, leadId, fileName, mimeType, caption }) {
  if (!configured() || !externalId || !chatId || !leadId || busy.has(externalId)) return false;
  busy.add(externalId);
  const tmpPath = path.join(os.tmpdir(), `wa_retry_${String(externalId).replace(/[^\w-]/g, '')}`);
  try {
    // Someone (an earlier attempt) already fixed it
    const { rows: cur } = await pool.query('SELECT id, body FROM messages WHERE external_id = $1', [externalId]);
    if (!cur.length || /\[\[FILE:/.test(cur[0].body || '')) return !!cur.length;

    const r = await axios.post(green('downloadFile'), { chatId, idMessage: externalId }, { timeout: 20000 });
    const url = r.data?.downloadUrl;
    if (!url) return false;
    const name = fileName || `file_${externalId}`;
    const type = mimeType || mime.lookup(name) || 'application/octet-stream';
    const { data } = await axios.get(url, { responseType: 'arraybuffer', timeout: 60000 });
    fs.writeFileSync(tmpPath, Buffer.from(data));
    let stored;
    try { stored = await uploadFile(tmpPath, name, type); }
    catch (err) {
      // a storage that refuses this content type still takes the bytes as a plain download
      console.error('[WhatsApp] media store error, retrying as octet-stream:', err.message);
      stored = await uploadFile(tmpPath, name, 'application/octet-stream');
    }
    const { rows } = await pool.query(
      `INSERT INTO files (lead_id, filename, url, stored_name, file_type, uploaded_by)
       VALUES ($1,$2,'',$3,$4,NULL) RETURNING id`, [leadId, name, stored.storedName, type]);
    const marker = `[[FILE:${rows[0].id}|${name}]]`;
    await pool.query('UPDATE messages SET body = $1 WHERE id = $2', [caption ? `${caption}\n${marker}` : marker, cur[0].id]);
    console.log(`[WhatsApp] late file fetched for lead ${leadId}: ${name}`);
    return true;
  } catch (err) {
    console.error('[WhatsApp] late file fetch error:', err.response?.status || '', err.message);
    return false;
  } finally {
    busy.delete(externalId);
    try { fs.unlinkSync(tmpPath); } catch { /* nothing to remove */ }
  }
}

// Called where the first download failed: tries again after 20 s, 2 min and 10 min.
function retryLater(job) {
  if (!configured() || !job?.externalId) return;
  const tryAt = (i) => setTimeout(async () => {
    const ok = await fetchAndStore(job).catch(() => false);
    if (!ok && i + 1 < DELAYS.length) tryAt(i + 1);
  }, DELAYS[i]).unref?.();
  tryAt(0);
}
const DELAYS = [20_000, 120_000, 600_000];

// Sweep: inbound WhatsApp messages of the last 14 days that are still a bare "📎 name".
async function sweep({ days = 14, limit = 40 } = {}) {
  if (!configured()) return { tried: 0, fixed: 0 };
  const { rows } = await pool.query(
    `SELECT m.external_id, m.lead_id, m.body, m.contact_value, l.phone
       FROM messages m JOIN leads l ON l.id = m.lead_id
      WHERE m.channel = 'whatsapp' AND m.direction = 'inbound' AND m.external_id IS NOT NULL
        AND m.body LIKE '📎 %' AND m.body NOT LIKE '%[[FILE:%'
        AND m.timestamp > NOW() - ($1 || ' days')::interval
      ORDER BY m.timestamp DESC LIMIT $2`, [String(days), limit]);
  let fixed = 0;
  for (const m of rows) {
    const fileName = m.body.replace(/^📎\s*/, '').split('\n')[0].trim();
    const ok = await fetchAndStore({ externalId: m.external_id, chatId: chatIdOf(m.contact_value || m.phone), leadId: m.lead_id, fileName });
    if (ok) fixed++;
  }
  if (rows.length) console.log(`[WhatsApp] late files sweep: ${fixed}/${rows.length} fetched`);
  return { tried: rows.length, fixed };
}

module.exports = { fetchAndStore, retryLater, sweep, chatIdOf };
