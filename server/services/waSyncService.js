const pool  = require('../db/pool');
const axios = require('axios');
const { normalizePhone, findLeadByPhone, supplierForInboundPhone } = require('../utils/phoneUtils');
const { classifyInboundSource } = require('../utils/leadSource');

async function findOrCreateLead(phone, name, previewText) {
  const clean = normalizePhone(phone);
  if (!clean) return null;
  // Phase 144: a supplier's message never opens a lead (the webhook logs it on the supplier card)
  if (await supplierForInboundPhone(pool, clean)) return null;

  const existing = await findLeadByPhone(pool, clean);
  if (existing) return existing;

  const leadName = name || 'ליד חדש מוואטסאפ';
  const { rows } = await pool.query(
    `INSERT INTO leads (name, phone, source, stage, notes, event_name)
     VALUES ($1, $2, $3, 'new', $4, $5) RETURNING id`,
    [leadName, clean, classifyInboundSource(previewText), `הודעה ראשונה: ${previewText}`, leadName]
  );
  return rows[0].id;
}

function extractText(msg) {
  // lastIncomingMessages / lastOutgoingMessages: text is at top level
  if (msg.textMessage) return msg.textMessage;
  if (msg.extendedTextMessage?.text) return msg.extendedTextMessage.text;
  // webhook / receiveNotification: text is nested
  if (msg.textMessageData?.textMessage) return msg.textMessageData.textMessage;
  if (msg.extendedTextMessageData?.text) return msg.extendedTextMessageData.text;
  if (msg.imageMessageData?.caption) return msg.imageMessageData.caption;
  if (msg.fileMessageData?.caption) return msg.fileMessageData.caption;
  if (msg.fileMessageData?.fileName) return `📎 ${msg.fileMessageData.fileName}`;
  return `[${msg.typeMessage || 'message'}]`;
}

// Phase 246: returns { recovered, error } so the "סרוק עכשיו" button can report the result.
// One run at a time — a press that lands while the 30-minute run is going joins that run.
let running = null;
function syncWhatsAppMessages() {
  if (!running) running = runSync().finally(() => { running = null; });
  return running;
}

async function runSync() {
  const { GREEN_API_URL, GREEN_API_INSTANCE, GREEN_API_TOKEN } = process.env;
  if (!GREEN_API_URL || !GREEN_API_INSTANCE || !GREEN_API_TOKEN) return { recovered: 0, error: 'notConfigured' };

  const base    = `${GREEN_API_URL}/waInstance${GREEN_API_INSTANCE}`;
  const minutes = 1440; // 24 hours
  let recovered = 0;

  try {
    // --- Incoming ---
    const { data: incoming } = await axios.get(
      `${base}/lastIncomingMessages/${GREEN_API_TOKEN}?minutes=${minutes}`,
      { timeout: 15000 }
    );

    for (const msg of incoming || []) {
      if (msg.chatId?.endsWith('@g.us')) continue; // skip groups

      const { rows: dup } = await pool.query(
        'SELECT id FROM messages WHERE external_id = $1', [msg.idMessage]
      );
      if (dup.length) continue;

      const senderPhone = (msg.senderId || msg.chatId || '').replace('@c.us', '');
      const text        = extractText(msg);
      const ts          = msg.timestamp ? new Date(msg.timestamp * 1000) : new Date();

      const leadId = await findOrCreateLead(senderPhone, msg.senderName, text);
      if (!leadId) continue;

      await pool.query(
        `INSERT INTO messages (lead_id, channel, direction, body, external_id, timestamp, is_read, contact_value)
         VALUES ($1, 'whatsapp', 'inbound', $2, $3, $4, false, $5) ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
        [leadId, text, msg.idMessage, ts, senderPhone]
      );
      await pool.query('UPDATE leads SET updated_at = $1 WHERE id = $2', [ts, leadId]);
      recovered++;
    }

    // --- Outgoing ---
    const { data: outgoing } = await axios.get(
      `${base}/lastOutgoingMessages/${GREEN_API_TOKEN}?minutes=${minutes}`,
      { timeout: 15000 }
    );

    for (const msg of outgoing || []) {
      if (msg.chatId?.endsWith('@g.us')) continue;

      const { rows: dup } = await pool.query(
        'SELECT id FROM messages WHERE external_id = $1', [msg.idMessage]
      );
      if (dup.length) continue;

      const recipientPhone = normalizePhone((msg.chatId || '').replace('@c.us', ''));
      if (!recipientPhone) continue;

      // Only attach to existing leads — don't create new ones for outgoing
      const leadId = await findLeadByPhone(pool, recipientPhone);
      if (!leadId) continue;

      const text = extractText(msg);
      const ts   = msg.timestamp ? new Date(msg.timestamp * 1000) : new Date();

      // Rows the CRM wrote before it stored idMessage (or where Green API gave none) have no
      // external_id — if an outbound row with the same text exists on this lead within 10 minutes
      // of this message, it is ours: attach the id instead of inserting a second copy.
      const { rows: own } = await pool.query(
        `SELECT id FROM messages WHERE lead_id = $1 AND channel = 'whatsapp' AND direction = 'outbound'
           AND external_id IS NULL AND body = $2 AND timestamp BETWEEN $3::timestamptz - INTERVAL '10 minutes' AND $3::timestamptz + INTERVAL '10 minutes'
         ORDER BY timestamp DESC LIMIT 1`,
        [leadId, text, ts]
      );
      if (own.length) {
        await pool.query('UPDATE messages SET external_id = $1 WHERE id = $2', [msg.idMessage, own[0].id]);
        continue;
      }
      await pool.query(
        `INSERT INTO messages (lead_id, channel, direction, body, external_id, timestamp, contact_value)
         VALUES ($1, 'whatsapp', 'outbound', $2, $3, $4, $5) ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
        [leadId, text, msg.idMessage, ts, recipientPhone]
      );
      recovered++;
    }

    if (recovered > 0) {
      console.log(`[WaSync] Recovered ${recovered} missed WhatsApp message(s)`);
    }
    return { recovered, error: null };
  } catch (err) {
    console.error('[WaSync] Sync error:', err.message);
    return { recovered, error: err.message };
  }
}

module.exports = { syncWhatsAppMessages };
