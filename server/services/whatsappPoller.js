const axios = require('axios');
const fs    = require('fs');
const os    = require('os');
const path  = require('path');
const pool  = require('../db/pool');
const { uploadFile } = require('./storageService');
const { normalizePhone, findLeadByPhone, supplierForInboundPhone } = require('../utils/phoneUtils');
const { classifyInboundSource } = require('../utils/leadSource');

function mediaMimeToExt(mime) {
  const map = { 'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','audio/ogg':'ogg','audio/mpeg':'mp3','application/pdf':'pdf' };
  return map[mime] || 'bin';
}

// Contact cards (vCard) shared in WhatsApp → one text line per contact: "👤 name · phone".
function contactCardText(msg) {
  const list = msg.typeMessage === 'contactsArrayMessage'
    ? (msg.contactsArrayMessageData?.contacts || msg.contactsArrayMessage?.contacts || [])
    : [msg.contactMessageData || msg.contactMessage || {}];
  const lines = list.map(c => {
    const vcard = c.vcard || '';
    const name = (c.displayName || (vcard.match(/^FN:(.+)$/m) || [])[1] || '').trim();
    let phone = ((vcard.match(/waid=(\d+)/) || [])[1] || (vcard.match(/^TEL[^:]*:(.+)$/m) || [])[1] || '').replace(/[^\d+]/g, '');
    if (/^972\d{8,9}$/.test(phone)) phone = '0' + phone.slice(3);
    if (/^0\d{9}$/.test(phone)) phone = phone.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
    return `👤 ${[name, phone].filter(Boolean).join(' · ')}`.trim();
  }).filter(l => l.length > 2);
  return lines.length ? lines.join('\n') : '👤 איש קשר';
}

async function saveInboundMedia(msg, leadId, externalId, chatId) {
  const d = msg.imageMessageData || msg.fileMessageData || {};
  let mediaUrl = d.downloadUrl || d.url || null;
  // Green API sometimes delivers the notification before the file is ready and leaves
  // downloadUrl empty; its downloadFile method returns the URL once it exists.
  if (!mediaUrl && chatId && externalId) {
    for (let attempt = 0; attempt < 3 && !mediaUrl; attempt++) {
      if (attempt) await new Promise(r => setTimeout(r, 2000 * attempt));
      try {
        const r = await axios.post(`${BASE()}/downloadFile/${TOKEN()}`, { chatId, idMessage: externalId }, { timeout: 15000 });
        mediaUrl = r.data?.downloadUrl || null;
      } catch (err) {
        console.error('[WhatsApp] downloadFile error:', err.message);
      }
    }
  }
  if (!mediaUrl) {
    // Phase 223: not ready yet — keep trying in the background; the message gets its file then
    if (d.fileName) require('./waInboundMedia').retryLater({ externalId, chatId, leadId, fileName: d.fileName, mimeType: d.mimeType, caption: d.caption || '' });
    return { text: d.fileName ? `📎 ${d.fileName}` : (d.caption || `[${msg.typeMessage}]`) };
  }

  const caption  = d.caption || '';
  const mime     = d.mimeType || 'application/octet-stream';
  const fileName = d.fileName || `media_${externalId}.${mediaMimeToExt(mime)}`;
  const tmpPath  = path.join(os.tmpdir(), `wa_in_${externalId}`);

  try {
    const { data } = await axios.get(mediaUrl, { responseType: 'arraybuffer', timeout: 30000 });
    fs.writeFileSync(tmpPath, Buffer.from(data));
    const { storedName } = await uploadFile(tmpPath, fileName, mime);
    fs.unlinkSync(tmpPath);
    const { rows } = await pool.query(
      `INSERT INTO files (lead_id, filename, url, stored_name, file_type, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,NULL) RETURNING id`,
      [leadId, fileName, '', storedName, mime]
    );
    const marker = `[[FILE:${rows[0].id}|${fileName}]]`;
    return { text: caption ? `${caption}\n${marker}` : marker };
  } catch (err) {
    console.error('[WhatsApp] media download error:', err.message);
    try { fs.unlinkSync(tmpPath); } catch {}
    if (d.fileName) require('./waInboundMedia').retryLater({ externalId, chatId, leadId, fileName: d.fileName, mimeType: d.mimeType, caption }); // Phase 223
    return { text: d.fileName ? `📎 ${d.fileName}` : (caption || `[${msg.typeMessage}]`) };
  }
}

const BASE  = () => `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}`;
const TOKEN = () => process.env.GREEN_API_TOKEN;

async function fetchContactInfo(chatId) {
  try {
    const res = await axios.post(
      `${BASE()}/getContactInfo/${TOKEN()}`,
      { chatId },
      { timeout: 8000 }
    );
    const d = res.data || {};
    const name   = (d.name || d.pushname || '').replace(/@c\.us$/, '').trim() || null;
    const avatar = d.avatar || d.urlAvatar || null;
    return { name, avatar };
  } catch {
    return { name: null, avatar: null };
  }
}

async function findOrCreateLead(phone, senderName, messageBody, chatId) {
  const clean = normalizePhone(phone);
  if (!clean) return null;
  // Phase 144: a supplier's message never opens a lead (the webhook logs it on the supplier card)
  if (await supplierForInboundPhone(pool, clean)) return null;

  // Check leads + lead_contacts with full format normalization
  const existingId = await findLeadByPhone(pool, clean);
  if (existingId) {
    // Backfill avatar if missing
    if (chatId) {
      const { rows: cur } = await pool.query('SELECT avatar_url FROM leads WHERE id=$1', [existingId]);
      if (!cur[0]?.avatar_url) {
        fetchContactInfo(chatId).then(({ avatar }) => {
          if (avatar) pool.query('UPDATE leads SET avatar_url=$1 WHERE id=$2', [avatar, existingId]).catch(() => {});
        });
      }
    }
    return existingId;
  }

  // New lead — fetch WhatsApp profile
  const { name: profileName, avatar } = chatId ? await fetchContactInfo(chatId) : {};
  const displayName = profileName || senderName || 'ליד וואטסאפ';
  const { rows: newRows } = await pool.query(
    `INSERT INTO leads (name, phone, source, stage, notes, avatar_url, event_name) VALUES ($1,$2,$3,'new',$4,$5,$6) RETURNING id`,
    [displayName, clean, classifyInboundSource(messageBody), `הודעה ראשונה: ${messageBody}`, avatar || null, displayName]
  );
  return newRows[0].id;
}

async function processNotification(notification) {
  const body = notification.body;
  if (!body || body.typeWebhook !== 'incomingMessageReceived') return;

  const msg = body.messageData;
  if (!msg) return;

  // Meeting RSVP button clicks (Green API interactive buttons) never reach the lead's chat as a
  // normal message — consume them here. Button ids look like meet_<meetingId>_yes|no.
  {
    const bd = msg?.interactiveButtonsReply || msg?.buttonsResponseMessage || msg?.templateButtonReplyMessage || msg?.buttonsResponseMessageData || null;
    const buttonId = bd?.selectedButtonId || bd?.buttonId || bd?.selectedId || null;
    if (buttonId && /^supr_\d+_(yes|no)$/.test(buttonId)) { // Phase 240
      await require('./supplierReminders').handleButton(buttonId).catch(e => console.error('[SupplierReminder] button error:', e.message));
      return;
    }
    if (buttonId && /^meet(bk)?_\d+_(yes|no)$/.test(buttonId)) {
      const senderPhone0 = (body.senderData?.sender || '').replace('@c.us', '');
      await require('./meetingRsvpService').handleInboundReply({ phone: senderPhone0, buttonId });
      return;
    }
  }
  const SUPPORTED = ['textMessage','extendedTextMessage','imageMessage','documentMessage','audioMessage','extendedAudioMessage','videoMessage','contactMessage','contactsArrayMessage'];
  if (!SUPPORTED.includes(msg.typeMessage)) return;

  const chatId      = body.senderData?.chatId || body.senderData?.sender || '';
  if (chatId.endsWith('@g.us')) return; // ignore group messages

  const senderPhone = body.senderData?.sender?.replace('@c.us', '');
  const senderName  = body.senderData?.senderName || null;
  const externalId  = body.idMessage;

  // Extract preview text for lead creation
  const previewText = msg.typeMessage === 'textMessage'
    ? (msg.textMessageData?.textMessage || '')
    : msg.typeMessage === 'extendedTextMessage'
      ? (msg.extendedTextMessageData?.text || '')
      : ['contactMessage','contactsArrayMessage'].includes(msg.typeMessage)
        ? contactCardText(msg)
        : ((msg.imageMessageData || msg.fileMessageData || {}).caption || `[${msg.typeMessage}]`);

  const { rows: dup } = await pool.query('SELECT id FROM messages WHERE external_id = $1', [externalId]);
  if (dup.length) return;

  const leadId = await findOrCreateLead(senderPhone, senderName, previewText, chatId);
  if (!leadId) return;

  // Resolve final message body (download media if needed)
  let text = previewText;
  if (!['textMessage','extendedTextMessage','contactMessage','contactsArrayMessage'].includes(msg.typeMessage)) {
    ({ text } = await saveInboundMedia(msg, leadId, externalId, chatId));
  }

  await pool.query(
    `INSERT INTO messages (lead_id, channel, direction, body, external_id, timestamp, is_read)
     VALUES ($1,'whatsapp','inbound',$2,$3,NOW(),false) ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
    [leadId, text, externalId]
  );
  await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [leadId]);
  if (['textMessage','extendedTextMessage'].includes(msg.typeMessage)) {
    require('./meetingRsvpService').handleInboundReply({ phone: senderPhone, text }).catch(() => {});
  }
  console.log(`[WhatsApp] Inbound from ${senderPhone} → lead ${leadId}: ${text.slice(0, 50)}`);
}

async function pollWhatsApp() {
  while (true) {
    try {
      const res = await axios.get(`${BASE()}/receiveNotification/${TOKEN()}`, { timeout: 25000 });
      const notification = res.data;
      if (!notification || !notification.receiptId) continue; // null = no queued messages, long-poll again

      try {
        await processNotification(notification);
      } catch (err) {
        console.error('[WhatsApp] processNotification error:', err.message);
      }

      await axios.delete(`${BASE()}/deleteNotification/${TOKEN()}/${notification.receiptId}`);
    } catch (err) {
      if (err.code !== 'ECONNABORTED') {
        console.error('[WhatsApp] poll error:', err.message);
      }
      await new Promise(r => setTimeout(r, 2000)); // brief pause before retrying on error
    }
  }
}

module.exports = { pollWhatsApp };
