const router = require('express').Router();
const pool = require('../db/pool');
const requireAuth = require('../middleware/auth');
const axios = require('axios');
const { uploadToGreen, greenErrText, realMime } = require('../services/waOutbound');
const multer = require('multer');
const fs = require('fs');
const os = require('os');
const path = require('path');
const FormData = require('form-data');
const { uploadFile } = require('../services/storageService');
const { normalizePhone, findLeadByPhone, supplierForInboundPhone } = require('../utils/phoneUtils');
const { classifyInboundSource } = require('../utils/leadSource');
const OpenAI = require('openai');

const { openai: meteredOpenAI } = require('../services/openaiClient');
const getOAI = () => meteredOpenAI('whatsapp-bot');

async function extractLeadDetails(text) {
  const completion = await getOAI().chat.completions.create({
    model: 'gpt-4o-mini',
    max_tokens: 300,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: 'אתה עוזר שמחלץ פרטי אירוע מהודעות וואטסאפ בעברית. החזר JSON עם: name (שם מלא), event_type (סוג האירוע, לדוגמה: חתונה/מסיבה/חברה/בר מצווה), event_date_text (תאריך כטקסט, לדוגמה: "סוף אוגוסט 2026"), guest_count (מספר אורחים, לדוגמה: "60-80"). השתמש ב-null עבור שדות שלא הוזכרו.'
      },
      { role: 'user', content: text }
    ]
  });
  return JSON.parse(completion.choices[0].message.content);
}

async function updateLeadFromChatbot(leadId, extracted, fullText) {
  const { rows: [lead] } = await pool.query('SELECT * FROM leads WHERE id=$1', [leadId]);
  if (!lead) return;

  const sets = [];
  const vals = [];
  let i = 1;

  if (extracted.name) {
    sets.push(`name=$${i++}`, `event_name=$${i++}`);
    vals.push(extracted.name, extracted.name);
  }
  if (extracted.event_type && !lead.event_type)           { sets.push(`event_type=$${i++}`);       vals.push(extracted.event_type); }
  if (extracted.event_date_text && !lead.event_date_text) { sets.push(`event_date_text=$${i++}`);  vals.push(extracted.event_date_text); }
  if (extracted.guest_count && !lead.guest_count)         { sets.push(`guest_count=$${i++}`);      vals.push(String(extracted.guest_count)); }

  sets.push(`notes=$${i++}`);
  vals.push(fullText);

  vals.push(leadId);
  await pool.query(`UPDATE leads SET ${sets.join(', ')} WHERE id=$${i}`, vals);
  console.log(`[WhatsApp] AI extracted lead ${leadId}:`, extracted);
}

const upload = multer({ dest: os.tmpdir() });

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
        const r = await axios.post(`${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/downloadFile/${process.env.GREEN_API_TOKEN}`, { chatId, idMessage: externalId }, { timeout: 15000 });
        mediaUrl = r.data?.downloadUrl || null;
      } catch (err) {
        console.error('[WhatsApp] downloadFile error:', err.message);
      }
    }
  }
  if (!mediaUrl) {
    // Phase 223: not ready yet — keep trying in the background; the message gets its file then
    if (d.fileName) require('../services/waInboundMedia').retryLater({ externalId, chatId, leadId, fileName: d.fileName, mimeType: d.mimeType, caption: d.caption || '' });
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
    if (d.fileName) require('../services/waInboundMedia').retryLater({ externalId, chatId, leadId, fileName: d.fileName, mimeType: d.mimeType, caption }); // Phase 223
    return { text: d.fileName ? `📎 ${d.fileName}` : (caption || `[${msg.typeMessage}]`) };
  }
}

// Rate limiter: minimum 3 seconds between any two Green API sends
let lastWaSendTime = 0;
async function waitForWaSlot() {
  const gap = 3000 - (Date.now() - lastWaSendTime);
  if (gap > 0) await new Promise(r => setTimeout(r, gap));
  lastWaSendTime = Date.now();
}

async function fetchAvatar(chatId) {
  try {
    const res = await axios.post(
      `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/getContactInfo/${process.env.GREEN_API_TOKEN}`,
      { chatId },
      { timeout: 8000 }
    );
    return res.data?.avatar || res.data?.urlAvatar || null;
  } catch {
    return null;
  }
}

async function findOrCreateLead(phone, name, messageBody, chatId) {
  const clean = normalizePhone(phone);
  if (!clean) return null;

  const existing = await findLeadByPhone(pool, clean);
  if (existing) {
    // Backfill avatar for existing leads that are missing one
    if (chatId) {
      const { rows: cur } = await pool.query('SELECT avatar_url FROM leads WHERE id = $1', [existing]);
      if (!cur[0]?.avatar_url) {
        fetchAvatar(chatId).then(avatar => {
          if (avatar) pool.query('UPDATE leads SET avatar_url = $1 WHERE id = $2', [avatar, existing]).catch(() => {});
        });
      }
    }
    return existing;
  }

  const avatar = chatId ? await fetchAvatar(chatId) : null;
  const leadName = name || 'ליד חדש מוואטסאפ';
  const { rows } = await pool.query(
    `INSERT INTO leads (name, phone, source, stage, notes, event_name, avatar_url)
     VALUES ($1, $2, $3, 'new', $4, $5, $6) RETURNING id`,
    [leadName, clean, classifyInboundSource(messageBody), `הודעה ראשונה: ${messageBody}`, leadName, avatar]
  );
  return rows[0].id;
}

async function sendWhatsAppRaw(phone, message) {
  if (!phone || !message) return;
  const url = `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/sendMessage/${process.env.GREEN_API_TOKEN}`;
  await waitForWaSlot();
  await axios.post(url, { chatId: `${phone}@c.us`, message });
}

// A lead can have several contact people (leads.phone + lead_contacts). The
// client may therefore send one phone, a comma-separated list, or an array —
// normalize each entry separately (normalizePhone strips non-digits, so a raw
// comma list would otherwise collapse into one bogus number) and de-duplicate.
function parsePhoneList(input) {
  const raw = Array.isArray(input) ? input : String(input == null ? '' : input).split(',');
  const out = [];
  for (const entry of raw) {
    const n = normalizePhone(String(entry).trim());
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

// POST /api/whatsapp/webhook — Green API incoming messages (public)
router.post('/webhook', async (req, res) => {
  try {
    const body = req.body;
    if (body.typeWebhook !== 'incomingMessageReceived') return res.sendStatus(200);

    const msg = body.messageData;
    // Meeting RSVP button clicks (Green API interactive buttons) never reach the lead's chat as a
    // normal message — consume them here. Button ids look like meet_<meetingId>_yes|no.
    {
      const bd = msg?.interactiveButtonsReply || msg?.buttonsResponseMessage || msg?.templateButtonReplyMessage || msg?.buttonsResponseMessageData || null;
      const buttonId = bd?.selectedButtonId || bd?.buttonId || bd?.selectedId || null;
      // Phase 144: shift offers / reminders — shf_<offerId>_<slotId|no|cancel|yes>
      if (buttonId && /^shf_\d+_(\d+|no|cancel|yes)$/.test(buttonId)) {
        const senderPhoneS = (body.senderData?.sender || '').replace('@c.us', '');
        await require('../services/shiftService').handleButton(buttonId, senderPhoneS).catch(e => console.error('[Shifts] button error:', e.message));
        return res.sendStatus(200);
      }
      // Phase 240: a supplier's answer to "תזכורת + אישור הגעה" — supr_<reminderId>_yes|no
      if (buttonId && /^supr_\d+_(yes|no)$/.test(buttonId)) {
        await require('../services/supplierReminders').handleButton(buttonId).catch(e => console.error('[SupplierReminder] button error:', e.message));
        return res.sendStatus(200);
      }
      if (buttonId && /^meet(bk)?_\d+_(yes|no)$/.test(buttonId)) {
        const senderPhone0 = (body.senderData?.sender || '').replace('@c.us', '');
        await require('../services/meetingRsvpService').handleInboundReply({ phone: senderPhone0, buttonId });
        return res.sendStatus(200);
      }
    }
    const SUPPORTED = ['textMessage','extendedTextMessage','imageMessage','documentMessage','audioMessage','extendedAudioMessage','videoMessage','contactMessage','contactsArrayMessage'];
    if (!msg || !SUPPORTED.includes(msg.typeMessage)) return res.sendStatus(200);

    const chatId = body.senderData?.chatId || body.senderData?.sender || '';
    if (chatId.endsWith('@g.us')) return res.sendStatus(200); // ignore group messages

    const senderPhone = body.senderData?.sender?.replace('@c.us', '');
    const senderName  = body.senderData?.senderName || null;
    const externalId  = body.idMessage;

    // Extract preview text for lead creation (before media download)
    const previewText = msg.typeMessage === 'textMessage'
      ? (msg.textMessageData?.textMessage || '')
      : msg.typeMessage === 'extendedTextMessage'
        ? (msg.extendedTextMessageData?.text || '')
        : ['contactMessage','contactsArrayMessage'].includes(msg.typeMessage)
        ? contactCardText(msg)
        : ((msg.imageMessageData || msg.fileMessageData || {}).caption || `[${msg.typeMessage}]`);

    const { rows: dup } = await pool.query('SELECT id FROM messages WHERE external_id = $1', [externalId]);
    if (dup.length) return res.sendStatus(200);

    // Phase 144: suppliers stay suppliers — their messages go to the supplier's timeline (and to the
    // shift scheduler, which understands "כן" / "לא" / "מבטל"), never into a new lead.
    {
      const supplierId = await supplierForInboundPhone(pool, normalizePhone(senderPhone));
      if (supplierId) {
        await pool.query(
          `INSERT INTO supplier_interactions (supplier_id, type, direction, body, created_by) VALUES ($1, 'whatsapp', 'inbound', $2, NULL)`,
          [supplierId, previewText]);
        if (['textMessage','extendedTextMessage'].includes(msg.typeMessage)) {
          const shiftTook = await require('../services/shiftService').handleSupplierText(supplierId, previewText).catch(e => { console.error('[Shifts] text reply error:', e.message); return false; });
          // Phase 240: not a shift answer → maybe an answer to a brief reminder ("מגיע" / "לא מגיע")
          if (!shiftTook) await require('../services/supplierReminders').handleText(supplierId, previewText).catch(e => console.error('[SupplierReminder] text error:', e.message));
        }
        console.log(`[WhatsApp] Message from ${senderPhone} → supplier ${supplierId}`);
        return res.sendStatus(200);
      }
    }

    const leadId = await findOrCreateLead(senderPhone, senderName, previewText, chatId);
    if (!leadId) return res.sendStatus(200);

    // Resolve final message body (download media if needed)
    let text = previewText;
    if (!['textMessage','extendedTextMessage','contactMessage','contactsArrayMessage'].includes(msg.typeMessage)) {
      ({ text } = await saveInboundMedia(msg, leadId, externalId, chatId));
    }

    await pool.query(
      `INSERT INTO messages (lead_id, channel, direction, body, external_id, timestamp, is_read, contact_value)
       VALUES ($1, 'whatsapp', 'inbound', $2, $3, NOW(), false, $4) ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
      [leadId, text, externalId, senderPhone]
    );
    await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [leadId]);

    // "מגיע" / "לא אגיע" typed as a reply to the meeting reminder → RSVP (non-blocking)
    if (['textMessage','extendedTextMessage'].includes(msg.typeMessage)) {
      require('../services/meetingRsvpService').handleInboundReply({ phone: senderPhone, text }).catch(() => {});
    }

    // Chatbot auto-reply (non-blocking)
    ;(async () => {
      try {
        const { rows: cfgRows } = await pool.query(
          "SELECT key, value FROM settings WHERE key IN ('wa_chatbot_enabled','wa_chatbot_greeting','wa_chatbot_followup')"
        );
        const cfg = Object.fromEntries(cfgRows.map(r => [r.key, r.value]));
        if (cfg.wa_chatbot_enabled !== 'true') return;
        // Auto-replies only while the lead is still in the "new leads" tab —
        // once moved to in-process (or any other stage), stay silent.
        const { rows: [lead] } = await pool.query('SELECT stage FROM leads WHERE id = $1', [leadId]);
        if (!lead || !['new', 'new_no_answer'].includes(lead.stage)) return;
        const { rows: cntRows } = await pool.query(
          "SELECT COUNT(*) FROM messages WHERE lead_id=$1 AND direction='inbound'",
          [leadId]
        );
        const count = parseInt(cntRows[0].count);
        if (count === 1 && cfg.wa_chatbot_greeting) {
          await sendWhatsAppRaw(senderPhone, cfg.wa_chatbot_greeting);
        } else if (count === 2 && cfg.wa_chatbot_followup) {
          await sendWhatsAppRaw(senderPhone, cfg.wa_chatbot_followup);
          try {
            const extracted = await extractLeadDetails(text);
            await updateLeadFromChatbot(leadId, extracted, text);
          } catch (e) {
            console.error('[WhatsApp] AI extraction error:', e.message);
          }
        }
      } catch (e) {
        console.error('[WhatsApp] chatbot error:', e.message);
      }
    })();

    // Notify about inbound message (non-blocking): the lead owner + anyone who
    // sent this lead a WhatsApp from the CRM in the last 7 days (Phase 41).
    const _notifyText = text;
    const _notifyLeadId = leadId;
    pool.query(
      `SELECT DISTINCT ON (u.id) u.phone, l.name
         FROM leads l
         JOIN users u ON u.phone IS NOT NULL AND NOT COALESCE(u.blocked, false)
          AND (u.id = l.assigned_to
               OR u.id IN (SELECT m.sent_by FROM messages m
                            WHERE m.lead_id = l.id AND m.channel = 'whatsapp'
                              AND m.direction = 'outbound' AND m.sent_by IS NOT NULL
                              AND m.timestamp >= NOW() - INTERVAL '7 days'))
        WHERE l.id = $1`,
      [_notifyLeadId]
    ).then(async ({ rows }) => {
      if (!rows.length) return;
      const { sendWhatsApp } = require('../services/reminderService');
      const baseUrl = process.env.SERVER_URL || 'https://crm-production-c3df.up.railway.app';
      const preview = _notifyText.slice(0, 200);
      const body = `הודעת וואטסאפ חדשה מ${rows[0].name}:\n"${preview}"\nלפתיחת הליד: ${baseUrl}/?lead=${_notifyLeadId}`;
      const seen = new Set();
      for (const r of rows) {
        if (seen.has(r.phone)) continue;
        seen.add(r.phone);
        await sendWhatsApp(r.phone, body).catch(() => {});
      }
    }).catch(() => {});

    console.log(`[WhatsApp] Message from ${senderPhone} → lead ${leadId}`);
    res.sendStatus(200);
  } catch (err) {
    console.error('[WhatsApp] webhook error:', err.message);
    res.sendStatus(200);
  }
});

// POST /api/whatsapp/send — send text message (authenticated)
router.post('/send', requireAuth, async (req, res) => {
  const { leadId, supplierId, message, phone: phoneOverride } = req.body;

  if (supplierId) {
    try {
      const { rows } = await pool.query('SELECT phone FROM suppliers WHERE id = $1', [supplierId]);
      if (!rows.length) return res.status(404).json({ error: 'Supplier not found' });
      const phone = normalizePhone(phoneOverride || rows[0].phone);
      if (!phone) return res.status(400).json({ error: 'No phone number' });
      const url = `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/sendMessage/${process.env.GREEN_API_TOKEN}`;
      await waitForWaSlot();
      await axios.post(url, { chatId: `${phone}@c.us`, message });
      try {
        await pool.query(
          `INSERT INTO supplier_interactions (supplier_id, type, direction, body, created_by) VALUES ($1, 'whatsapp', 'outbound', $2, $3)`,
          [supplierId, message, req.user?.id || null]
        );
      } catch (dbErr) { console.error('[WhatsApp] DB log error:', dbErr.message); }
      return res.json({ success: true });
    } catch (err) {
      console.error('[WhatsApp] send error:', err.response?.data || err.message);
      return res.status(500).json({ error: 'Failed to send message' });
    }
  }

  try {
    const { rows } = await pool.query('SELECT phone FROM leads WHERE id = $1', [leadId]);
    if (!rows.length) return res.status(404).json({ error: 'Lead not found' });

    const phones = parsePhoneList(phoneOverride || rows[0].phone);
    if (!phones.length) return res.status(400).json({ error: 'No phone number' });

    const url = `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/sendMessage/${process.env.GREEN_API_TOKEN}`;
    // Send per recipient, and log each one as soon as it goes out — a second
    // contact that is not on WhatsApp must not undo the send to the first.
    const sentTo = [];
    const failed = [];
    for (const phone of phones) {
      try {
        await waitForWaSlot();
        const { data: sendRes } = await axios.post(url, { chatId: `${phone}@c.us`, message });
        sentTo.push(phone);
        await pool.query(
          `INSERT INTO messages (lead_id, channel, direction, body, timestamp, contact_value, sent_by, external_id)
           VALUES ($1, 'whatsapp', 'outbound', $2, NOW(), $3, $4, $5) ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
          [leadId, message, phone, req.user?.id || null, sendRes?.idMessage || null]
        );
      } catch (err) {
        if (sentTo.includes(phone)) {
          console.error('[WhatsApp] DB log error (message was sent):', err.message);
        } else {
          failed.push(phone);
          console.error('[WhatsApp] send failed for', phone, err.response?.data || err.message);
        }
      }
    }
    if (!sentTo.length) return res.status(500).json({ error: 'Failed to send message' });
    try {
      await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [leadId]);
    } catch (dbErr) {
      console.error('[WhatsApp] DB log error (message was sent):', dbErr.message);
    }

    res.json({ success: true, sentTo, failed });
  } catch (err) {
    console.error('[WhatsApp] send error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

// POST /api/whatsapp/send-file — send message + file (authenticated)
// Accepts multipart `file`, `driveFileId`, or `leadFileId` (existing lead file)
router.post('/send-file', requireAuth, upload.single('file'), async (req, res) => {
  const { leadId, message = '', phone: phoneOverride, driveFileId, leadFileId } = req.body;
  try {
    const { rows } = await pool.query('SELECT phone FROM leads WHERE id = $1', [leadId]);
    if (!rows.length) return res.status(404).json({ error: 'Lead not found' });

    const phones = parsePhoneList(phoneOverride || rows[0].phone);
    if (!phones.length) return res.status(400).json({ error: 'No phone number' });

    const sentPhones = [];
    const sentMsgIds = {}; // phone -> Green API idMessage, so the 30-min sync recognises our own rows
    let fileUrl = null;
    let fileName = null;
    let fileMime = 'application/octet-stream';
    let tmpPath = null;
    let lastSendError = '';

    if (driveFileId && !req.file) {
      // Download from Drive to a temp file
      const { downloadFile } = require('../services/driveService');
      const { buffer, mimeType, name } = await downloadFile(driveFileId);
      fileName = name;
      fileMime = mimeType;
      tmpPath = path.join(os.tmpdir(), `drive_wa_${Date.now()}_${name}`);
      fs.writeFileSync(tmpPath, buffer);
      req.file = { path: tmpPath, originalname: name, mimetype: mimeType };
    }

    if (leadFileId && !req.file && !driveFileId) {
      // Use a file already stored on this lead — download from Supabase and send without creating a duplicate DB row
      const { rows: fRows } = await pool.query(
        'SELECT id, filename, stored_name, file_type FROM files WHERE id = $1 AND lead_id = $2',
        [leadFileId, leadId]
      );
      if (!fRows.length) return res.status(404).json({ error: 'File not found' });
      const { id: existingId, filename: fName, stored_name: sName, file_type: fType } = fRows[0];

      const { getSignedUrl } = require('../services/storageService');
      const signedUrl = await getSignedUrl(sName, 300);
      const fileRes = await axios.get(signedUrl, { responseType: 'arraybuffer' });
      const lTmpPath = path.join(os.tmpdir(), `leadfile_wa_${Date.now()}_${fName}`);
      fs.writeFileSync(lTmpPath, Buffer.from(fileRes.data));

      let urlFile;
      try { urlFile = await uploadToGreen({ path: lTmpPath }, fName, fType); }
      catch (e) { try { fs.unlinkSync(lTmpPath); } catch {} throw e; }

      const sendUrl = `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/sendFileByUrl/${process.env.GREEN_API_TOKEN}`;
      const leadFileSentTo = [];
      const leadFileMsgIds = {};
      for (const phone of phones) {
        try {
          await waitForWaSlot();
          const { data: sendRes } = await axios.post(sendUrl, { chatId: `${phone}@c.us`, urlFile, fileName: fName, caption: message });
          leadFileSentTo.push(phone);
          leadFileMsgIds[phone] = sendRes?.idMessage || null;
        } catch (err) {
          lastSendError = greenErrText(err);
          console.error('[WhatsApp] file send failed for', phone, err.response?.data || err.message);
        }
      }
      fs.unlinkSync(lTmpPath);
      if (!leadFileSentTo.length) return res.status(500).json({ error: 'וואטסאפ לא קיבל את הקובץ', detail: lastSendError });

      const logBody = message ? `${message}\n[[FILE:${existingId}|${fName}]]` : `[[FILE:${existingId}|${fName}]]`;
      try {
        for (const phone of leadFileSentTo) {
          await pool.query(
            `INSERT INTO messages (lead_id, channel, direction, body, timestamp, contact_value, sent_by, external_id)
             VALUES ($1, 'whatsapp', 'outbound', $2, NOW(), $3, $4, $5) ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
            [leadId, logBody, phone, req.user?.id || null, leadFileMsgIds[phone] || null]
          );
        }
        await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [leadId]);
      } catch (dbErr) {
        console.error('[WhatsApp] DB log error (file was sent):', dbErr.message);
      }
      return res.json({ success: true });
    }

    if (req.file) {
      // multer reads filename bytes as latin1; re-encode to utf-8 (skip for Drive files which already have correct name)
      fileName = fileName || Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      fileMime = fileMime !== 'application/octet-stream' ? fileMime : (req.file.mimetype || 'application/octet-stream');

      fileMime = realMime(fileMime, fileName);

      // Step 1: upload file to Green API storage → get public URL
      const urlFile = await uploadToGreen({ path: req.file.path }, fileName, fileMime);

      // Step 2: save to Supabase storage before deleting temp
      let storedName;
      try { ({ storedName } = await uploadFile(req.file.path, fileName, fileMime)); }
      catch (e) { throw Object.assign(new Error('storage upload failed'), { userMessage: 'שמירת הקובץ במערכת נכשלה', detail: e.message }); }

      // Step 3: send via URL
      const sendUrl = `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/sendFileByUrl/${process.env.GREEN_API_TOKEN}`;
      for (const phone of phones) {
        try {
          await waitForWaSlot();
          const { data: sendRes } = await axios.post(sendUrl, {
            chatId: `${phone}@c.us`,
            urlFile,
            fileName,
            caption: message,
          });
          sentPhones.push(phone);
          sentMsgIds[phone] = sendRes?.idMessage || null;
        } catch (err) {
          lastSendError = greenErrText(err);
          console.error('[WhatsApp] file send failed for', phone, err.response?.data || err.message);
        }
      }
      if (!sentPhones.length) throw Object.assign(new Error('Green API rejected every recipient'), { userMessage: 'וואטסאפ לא קיבל את הקובץ', detail: lastSendError });
      fs.unlinkSync(req.file.path);

      // Step 4: insert into files table to get an ID for the timeline marker
      const { rows: fileRows } = await pool.query(
        `INSERT INTO files (lead_id, filename, url, stored_name, file_type, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [leadId, fileName, '', storedName, fileMime, req.user.id]
      );
      fileUrl = fileRows[0].id;
    } else if (message.trim()) {
      const url = `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/sendMessage/${process.env.GREEN_API_TOKEN}`;
      for (const phone of phones) {
        try {
          await waitForWaSlot();
          const { data: sendRes } = await axios.post(url, { chatId: `${phone}@c.us`, message });
          sentPhones.push(phone);
          sentMsgIds[phone] = sendRes?.idMessage || null;
        } catch (err) {
          console.error('[WhatsApp] send failed for', phone, err.response?.data || err.message);
        }
      }
      if (!sentPhones.length) throw new Error('Green API rejected every recipient');
    }

    // Green API succeeded — log to DB (non-fatal)
    const logBody = fileUrl ? `${message}\n[[FILE:${fileUrl}|${fileName}]]` : message;
    try {
      for (const phone of sentPhones) {
        await pool.query(
          `INSERT INTO messages (lead_id, channel, direction, body, timestamp, contact_value, sent_by, external_id)
           VALUES ($1, 'whatsapp', 'outbound', $2, NOW(), $3, $4, $5) ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
          [leadId, logBody, phone, req.user?.id || null, sentMsgIds[phone] || null]
        );
      }
      await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [leadId]);
    } catch (dbErr) {
      console.error('[WhatsApp] DB log error (file was sent):', dbErr.message);
    }

    res.json({ success: true });
  } catch (err) {
    if (req.file) try { fs.unlinkSync(req.file.path); } catch {}
    console.error('[WhatsApp] send-file error:', err.detail || err.response?.data || err.message);
    // Phase 191 — say which step failed and what the provider answered, instead of a bare "failed".
    res.status(500).json({ error: err.userMessage || 'שליחת הקובץ נכשלה', detail: err.detail || greenErrText(err) });
  }
});

// ── Phase 88 — לשונית וואטסאפ (inbox) ─────────────────────────────────────────
// One conversation per lead, built from the `messages` table (the same rows the lead card's
// "וואטסאפ ואימייל" tab shows). Sending from the inbox goes through POST /send and /send-file
// above, so nothing is stored twice.
//   unread   = inbound WhatsApp messages with is_read = false (the red badge on the nav tab)
//   awaiting = the customer wrote last and nobody answered. The chatbot's automatic greeting /
//              follow-up do not count as an answer. Highlighted only while the customer's last
//              message is at most WA_AWAIT_DAYS old, so years of old threads that simply ended
//              on the customer's "תודה" do not light up the whole list.
//   Leads in stage "לא סגרו" (lost) are left out of the tab altogether — list and badge
//   (Oran, 2026-11-18). Their messages stay on the lead card as before.
const WA_AWAIT_DAYS = 14;

// Phase 96 — profile pictures. WhatsApp's picture links expire, so a lead's picture is fetched
// again once it is WA_AVATAR_DAYS old. Runs in the background when the inbox is opened: newest
// chats first, one request a second, at most WA_AVATAR_BATCH per run, one run at a time.
// A customer who hides the picture (or has none) simply has no link, and a link that has
// expired fails to load — in both cases the client shows the first letter of the name.
// Only the link is stored, never the image file.
const WA_AVATAR_DAYS = 3;
const WA_AVATAR_BATCH = 20;
let avatarRefreshRunning = false;
async function refreshAvatars(rows) {
  if (avatarRefreshRunning || !rows.length || !process.env.GREEN_API_INSTANCE) return;
  avatarRefreshRunning = true;
  try {
    for (const r of rows.slice(0, WA_AVATAR_BATCH)) {
      const phone = parsePhoneList(r.phone)[0];
      if (phone) {
        const avatar = await fetchAvatar(`${phone}@c.us`);
        // A failed request returns null too; keep the picture we have and try again next round.
        if (avatar) await pool.query('UPDATE leads SET avatar_url = $1, avatar_checked_at = NOW() WHERE id = $2', [avatar, r.lead_id]);
        else await pool.query('UPDATE leads SET avatar_checked_at = NOW() WHERE id = $1', [r.lead_id]);
        await new Promise(res => setTimeout(res, 1000));
      } else {
        await pool.query('UPDATE leads SET avatar_checked_at = NOW() WHERE id = $1', [r.lead_id]);
      }
    }
  } catch (e) {
    console.error('[WhatsApp] avatar refresh error:', e.message);
  } finally {
    avatarRefreshRunning = false;
  }
}

// GET /api/whatsapp/unread-count — number for the nav badge
router.get('/unread-count', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS count
         FROM messages m JOIN leads l ON l.id = m.lead_id
        WHERE m.channel = 'whatsapp' AND m.direction = 'inbound' AND m.is_read = false
          AND l.stage <> 'lost'`
    );
    res.json({ count: rows[0].count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/whatsapp/inbox — conversation list, newest first
router.get('/inbox', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `WITH bot AS (
         SELECT value FROM settings
          WHERE key IN ('wa_chatbot_greeting','wa_chatbot_followup') AND COALESCE(value, '') <> ''
       ),
       agg AS (
         SELECT m.lead_id,
                MAX(m.timestamp) AS last_at,
                MAX(m.timestamp) FILTER (WHERE m.direction = 'inbound') AS last_in,
                MAX(m.timestamp) FILTER (WHERE m.direction = 'outbound'
                                           AND COALESCE(m.body, '') NOT IN (SELECT value FROM bot)) AS last_out,
                COUNT(*) FILTER (WHERE m.direction = 'inbound' AND m.is_read = false)::int AS unread
           FROM messages m
          WHERE m.channel = 'whatsapp' AND m.lead_id IS NOT NULL
          GROUP BY m.lead_id
       )
       SELECT l.id AS lead_id, l.name, l.phone, l.stage, l.event_type, l.assigned_to,
              u.display_name AS assigned_name,
              a.last_at, a.unread,
              lm.body AS last_body, lm.direction AS last_direction, su.display_name AS last_sent_by_name,
              w.waiting_since, l.avatar_url,
              (l.avatar_checked_at IS NULL OR l.avatar_checked_at < NOW() - INTERVAL '${WA_AVATAR_DAYS} days') AS avatar_stale,
              (w.waiting_since IS NOT NULL AND a.last_in > NOW() - ($1 || ' days')::interval) AS awaiting
         FROM agg a
         JOIN leads l ON l.id = a.lead_id
         LEFT JOIN users u ON u.id = l.assigned_to
         LEFT JOIN LATERAL (
           SELECT m.body, m.direction, m.sent_by FROM messages m
            WHERE m.lead_id = a.lead_id AND m.channel = 'whatsapp'
            ORDER BY m.timestamp DESC, m.id DESC LIMIT 1
         ) lm ON TRUE
         LEFT JOIN users su ON su.id = lm.sent_by
         LEFT JOIN LATERAL (
           SELECT MIN(m.timestamp) AS waiting_since FROM messages m
            WHERE m.lead_id = a.lead_id AND m.channel = 'whatsapp' AND m.direction = 'inbound'
              AND (a.last_out IS NULL OR m.timestamp > a.last_out)
         ) w ON TRUE
        WHERE l.stage <> 'lost'
        ORDER BY a.last_at DESC
        LIMIT 500`,
      [String(WA_AWAIT_DAYS)]
    );
    refreshAvatars(rows.filter(r => r.avatar_stale)); // background, never delays the list
    res.json(rows.map(({ avatar_stale, ...r }) => r));
  } catch (err) {
    console.error('[WhatsApp] inbox error:', err.message);
    res.status(500).json({ error: err.message });
  }
});


// ── Phase 246 — connection state + "סרוק עכשיו" in the וואטסאפ tab ───────────────────────────
// GET /api/whatsapp/status — is the Green API instance linked to the phone? Cached for 20 s so
// several open tabs do not each call Green API. `connected` is true only for "authorized".
let waStateCache = { at: 0, state: null };
async function getWaState() {
  const { GREEN_API_URL, GREEN_API_INSTANCE, GREEN_API_TOKEN } = process.env;
  if (!GREEN_API_URL || !GREEN_API_INSTANCE || !GREEN_API_TOKEN) return 'notConfigured';
  if (Date.now() - waStateCache.at < 20000 && waStateCache.state) return waStateCache.state;
  let state;
  try {
    const { data } = await axios.get(`${GREEN_API_URL}/waInstance${GREEN_API_INSTANCE}/getStateInstance/${GREEN_API_TOKEN}`, { timeout: 8000 });
    state = data?.stateInstance || 'unknown';
  } catch {
    state = 'unknown'; // Green API did not answer — not the same as "disconnected"
  }
  waStateCache = { at: Date.now(), state };
  return state;
}
router.get('/status', requireAuth, async (req, res) => {
  const state = await getWaState();
  res.json({ state, connected: state === 'authorized' });
});

// POST /api/whatsapp/sync-now — run the missed-messages sync (the one that runs every 30 minutes)
// right away. Adds messages Green API holds from the last 24 hours that are not in the CRM yet;
// never changes or deletes anything.
router.post('/sync-now', requireAuth, async (req, res) => {
  try {
    waStateCache.at = 0; // fresh state for this press
    const state = await getWaState();
    if (state !== 'authorized' && state !== 'unknown') return res.json({ ok: false, state, recovered: 0 });
    const { syncWhatsAppMessages } = require('../services/waSyncService');
    const { recovered, error } = await syncWhatsAppMessages();
    res.json({ ok: !error, state, recovered, error: error || undefined });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
