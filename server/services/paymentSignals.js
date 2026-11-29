// "בקשה לחשבונית" (Phase 151, 29.11.2026) — replaces "תשלום ללא מסמך".
//
// An employee marks a deposit / full payment as received (stage "התקבלה מקדמה", stage
// "אירוע הסתיים והתקבל תשלום", or the two checkboxes in ניהול הפקה). The card first collects
// amount + date + method and a payment proof (אסמכתא) — or "אין אסמכתא" with a reason — and
// stores them as a DRAFT row here (POST /api/payment-signals/mark). When the lead itself is then
// saved, onLeadUpdated() turns the draft into an open request for a חשבונית מס קבלה:
//   - every manager / admin gets it in the "בקשות לחשבונית" list and by WhatsApp;
//   - if the lead has no invoice name or no ח.פ / ע.מ / ת.ז (card or signed contract), the customer
//     gets a WhatsApp with a short form (/i/:token), and up to 2 reminders, one a day, at the hour
//     of the first message.
// A marking that arrives with no draft (an old cached client, another code path) still opens a
// request — marked "ללא אסמכתא". The request closes when a חשבונית מס קבלה (320) is issued from
// the CRM (routes/greeninvoice.js → closeForDocument), or by hand ("לא רלוונטי").
const crypto = require('crypto');
const pool   = require('../db/pool');
const { normalizePhone } = require('../utils/phoneUtils');
const { biz } = require('./businessProfile');

const KIND_LABEL = { deposit: 'מקדמה', full_payment: 'תשלום מלא' };
const MAX_REMINDERS = 2;

const baseUrl = () => process.env.SERVER_URL || 'https://www.proevent.co.il';
const money   = n => (n != null && n !== '' ? `₪${Number(n).toLocaleString('he-IL')}` : 'סכום לא צוין');
const dateIL  = d => (d ? new Date(d).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' }) : '');

// Invoice details of a lead: what the lead card holds (filled by the customer form) first,
// then the signed contract. "complete" = a name for the invoice AND a ח.פ / ע.מ / ת.ז.
async function invoiceDetails(leadId) {
  const { rows: [r] } = await pool.query(`
    SELECT l.name AS lead_name, l.phone, l.invoice_name, l.invoice_tax_id, l.invoice_entity,
           c.orderer_name, c.signer_id_number
    FROM leads l
    LEFT JOIN LATERAL (
      SELECT signer_id_number, orderer_name FROM contracts
      WHERE lead_id = l.id AND status = 'signed' ORDER BY signed_at DESC LIMIT 1
    ) c ON true
    WHERE l.id = $1`, [leadId]);
  if (!r) return { complete: false };
  const name  = (r.invoice_name || r.orderer_name || '').trim();
  const taxId = String(r.invoice_tax_id || r.signer_id_number || '').replace(/\D/g, '');
  return { name, taxId, entity: r.invoice_entity || null, complete: !!name && !!taxId, phone: r.phone, leadName: r.lead_name };
}

// The draft the card stored a moment before saving the lead. One draft per lead + kind.
async function createDraft({ leadId, kind, amount, date, methodCode, methodLabel, fileIds, noProof, reason, userId }) {
  await pool.query(`DELETE FROM payment_signals WHERE lead_id = $1 AND kind = $2 AND status = 'draft'`, [leadId, kind]);
  const { rows: [row] } = await pool.query(`
    INSERT INTO payment_signals (lead_id, kind, said_at, amount, method, method_code, proof_file_ids, no_proof, no_proof_reason, marked_by, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7::int[], $8, $9, $10, 'draft') RETURNING id`,
    [leadId, kind, date, amount, methodLabel, methodCode, fileIds || [], !!noProof, noProof ? reason : null, userId || null]);
  return row.id;
}

// Kinds that already have a request on this lead — the card does not ask for a proof twice
// (e.g. the stage moved to "התקבלה מקדמה" and later the checkbox is ticked).
async function existingKinds(leadId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT kind FROM payment_signals WHERE lead_id = $1 AND status IN ('open','done') AND kind IS NOT NULL`, [leadId]);
  return rows.map(r => r.kind);
}

// Called from PATCH /api/leads/:id with the row before and after the update.
async function onLeadUpdated(prev, lead, userId) {
  if (!prev || !lead) return;
  const events = [];
  const depositNow = (lead.deposit_confirmed && !prev.deposit_confirmed) || (lead.stage === 'deposit' && prev.stage !== 'deposit');
  const fullNow    = (lead.full_payment_confirmed && !prev.full_payment_confirmed) || (lead.stage === 'completed' && prev.stage !== 'completed');
  if (depositNow) events.push('deposit');
  if (fullNow)    events.push('full_payment');
  if (!events.length) return;
  const have = await existingKinds(lead.id);
  for (const kind of events) {
    if (have.includes(kind)) continue;
    try {
      const { rows: [draft] } = await pool.query(`
        UPDATE payment_signals SET status = 'open', detected_at = NOW()
        WHERE id = (SELECT id FROM payment_signals WHERE lead_id = $1 AND kind = $2 AND status = 'draft'
                      AND detected_at > NOW() - INTERVAL '1 day' ORDER BY id DESC LIMIT 1)
        RETURNING id`, [lead.id, kind]);
      let id = draft?.id;
      if (!id) {
        const amount = kind === 'deposit' ? lead.deposit_amount : lead.full_payment_amount;
        const date   = kind === 'deposit' ? lead.deposit_date   : lead.full_payment_date;
        const { rows: [row] } = await pool.query(`
          INSERT INTO payment_signals (lead_id, kind, said_at, amount, no_proof, no_proof_reason, marked_by)
          VALUES ($1, $2, $3, $4, TRUE, 'סומן בלי חלון האסמכתא', $5) RETURNING id`,
          [lead.id, kind, date || new Date(), amount != null && amount !== '' ? Number(amount) : null, userId || null]);
        id = row.id;
      }
      await afterOpened(id);
    } catch (err) {
      console.error('[invoiceRequests] onLeadUpdated error:', err.message);
    }
  }
}

async function loadSignal(id) {
  const { rows: [s] } = await pool.query(`
    SELECT s.*, l.name AS lead_name, l.phone AS lead_phone, u.display_name AS marked_by_name
    FROM payment_signals s JOIN leads l ON l.id = s.lead_id LEFT JOIN users u ON u.id = s.marked_by
    WHERE s.id = $1`, [id]);
  return s || null;
}

// A request was just opened: ask the customer for missing details (first, so the managers'
// message can already say "ממתין ללקוח"), then tell the managers.
async function afterOpened(id) {
  const s = await loadSignal(id);
  if (!s) return;
  const det = await invoiceDetails(s.lead_id);
  let asked = false;
  if (!det.complete) asked = await askCustomer(s, det).catch(e => { console.error('[invoiceRequests] customer ask failed:', e.message); return false; });
  await notifyManagers(s, det, asked).catch(e => console.error('[invoiceRequests] manager notify failed:', e.message));
}

function customerText(s, first) {
  const link = `${baseUrl()}/i/${s.details_token}`;
  const firstName = String(s.lead_name || '').trim().split(/\s+/)[0] || '';
  if (!first) return `תזכורת קטנה: עוד חסרים לנו הפרטים לחשבונית 🙂\n${link}`;
  const got = s.kind === 'deposit' ? 'קיבלנו את המקדמה' : 'קיבלנו את התשלום';
  return `היי${firstName ? ' ' + firstName : ''}, ${got}, תודה! 🙏\nכדי שנוציא לכם חשבונית מס קבלה, נשמח שתמלאו כאן את הפרטים (פחות מדקה):\n${link}\nצוות ${biz().name}`;
}

async function sendToCustomer(s, text) {
  const phone = normalizePhone(s.lead_phone || '');
  if (!phone) return false;
  const { sendTextToPhones } = require('./waOutbound');
  const sent = await sendTextToPhones([phone], text);
  if (!sent.length) return false;
  await pool.query(
    `INSERT INTO messages (lead_id, channel, direction, body, timestamp, contact_value, sent_by)
     VALUES ($1, 'whatsapp', 'outbound', $2, NOW(), $3, NULL)`, [s.lead_id, text, phone]).catch(() => {});
  return true;
}

// First message to the customer. Skipped when the same lead was already asked in the last
// 3 days (a deposit and a full payment marked close together) — one form covers the lead.
async function askCustomer(s, det) {
  const { rows: [recent] } = await pool.query(
    `SELECT 1 FROM payment_signals WHERE lead_id = $1 AND id <> $2 AND details_sent_at > NOW() - INTERVAL '3 days' LIMIT 1`,
    [s.lead_id, s.id]);
  if (recent) return true;
  if (!normalizePhone(det.phone || '')) return false;
  s.details_token = crypto.randomBytes(9).toString('base64url');
  await pool.query(`UPDATE payment_signals SET details_token = $2 WHERE id = $1`, [s.id, s.details_token]);
  const ok = await sendToCustomer(s, customerText(s, true));
  if (ok) await pool.query(`UPDATE payment_signals SET details_sent_at = NOW() WHERE id = $1`, [s.id]);
  return ok;
}

async function notifyManagers(s, det, asked) {
  const { rows: mgrs } = await pool.query(`
    SELECT phone FROM users
    WHERE (role IN ('manager','admin') OR roles && ARRAY['manager','admin']::text[])
      AND phone IS NOT NULL AND NOT COALESCE(blocked, false)`);
  const phones = [...new Set(mgrs.map(m => normalizePhone(m.phone)).filter(Boolean))];
  if (!phones.length) return;
  const proof = s.no_proof
    ? `ללא אסמכתא${s.no_proof_reason ? ` ("${s.no_proof_reason}")` : ''}`
    : `${(s.proof_file_ids || []).length} קבצים`;
  const details = det.complete
    ? `${det.name} · ${det.taxId}`
    : (asked ? 'חסרים, נשלח טופס ללקוח' : 'חסרים (ללקוח אין טלפון תקין)');
  const msg = [
    '🧾 בקשה לחשבונית מס קבלה',
    `${s.lead_name} · ${KIND_LABEL[s.kind] || 'תשלום'} ${money(s.amount)}`,
    [dateIL(s.said_at), s.method].filter(Boolean).join(' · '),
    `סומן ע"י ${s.marked_by_name || 'לא ידוע'} · אסמכתא: ${proof}`,
    `פרטי חשבונית: ${details}`,
    `${baseUrl()}/?lead=${s.lead_id}`,
  ].filter(Boolean).join('\n');
  const { sendTextToPhones } = require('./waOutbound');
  await sendTextToPhones(phones, msg);
}

// Cron (every 5 min): reminders to customers who have not filled the form — one a day at the
// hour of the first message, at most MAX_REMINDERS. The 20-hour floor keeps two reminders from
// going out back to back after a server outage.
async function runDetailReminders() {
  try {
    const { rows } = await pool.query(`
      SELECT s.id FROM payment_signals s
      WHERE s.status = 'open' AND s.details_sent_at IS NOT NULL AND s.details_filled_at IS NULL
        AND s.details_token IS NOT NULL AND COALESCE(s.details_reminders, 0) < $1
        AND s.details_sent_at + (COALESCE(s.details_reminders, 0) + 1) * INTERVAL '24 hours' <= NOW()
        AND (s.details_last_reminder_at IS NULL OR s.details_last_reminder_at < NOW() - INTERVAL '20 hours')
      ORDER BY s.id LIMIT 20`, [MAX_REMINDERS]);
    for (const { id } of rows) {
      const s = await loadSignal(id);
      if (!s) continue;
      const det = await invoiceDetails(s.lead_id);
      if (det.complete) {                       // filled some other way (signed contract, by hand)
        await pool.query(`UPDATE payment_signals SET details_filled_at = NOW() WHERE id = $1`, [id]);
        continue;
      }
      // Count the reminder before sending — a failed send must not retry every 5 minutes
      await pool.query(`UPDATE payment_signals SET details_reminders = COALESCE(details_reminders, 0) + 1, details_last_reminder_at = NOW() WHERE id = $1`, [id]);
      await sendToCustomer(s, customerText(s, false)).catch(e => console.error('[invoiceRequests] reminder failed:', e.message));
    }
    await pool.query(`DELETE FROM payment_signals WHERE status = 'draft' AND detected_at < NOW() - INTERVAL '2 days'`);
  } catch (err) {
    console.error('[invoiceRequests] reminder scan error:', err.message);
  }
}

// The customer form (public, by token).
async function formInfo(token) {
  const { rows: [s] } = await pool.query(`
    SELECT s.id, s.lead_id, s.kind, s.amount, s.said_at, s.details_filled_at, l.name AS lead_name
    FROM payment_signals s JOIN leads l ON l.id = s.lead_id WHERE s.details_token = $1`, [token]);
  if (!s) return null;
  const det = await invoiceDetails(s.lead_id);
  return { signal: s, det };
}

async function submitForm(token, { entity, name, taxId }) {
  const info = await formInfo(token);
  if (!info) return null;
  const { signal: s } = info;
  await pool.query(`UPDATE leads SET invoice_name = $2, invoice_tax_id = $3, invoice_entity = $4, updated_at = NOW() WHERE id = $1`,
    [s.lead_id, name, taxId, entity]);
  await pool.query(`UPDATE payment_signals SET details_filled_at = NOW() WHERE lead_id = $1 AND details_filled_at IS NULL`, [s.lead_id]);
  const idLabel = entity === 'company' ? 'ח.פ / ע.מ' : 'ת.ז';
  await pool.query(
    `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by) VALUES ($1, 'note', 'inbound', $2, NULL)`,
    [s.lead_id, `🧾 הלקוח מילא פרטים לחשבונית: ${name} · ${idLabel} ${taxId} (${entity === 'company' ? 'חברה / עוסק' : 'פרטי'})`]).catch(() => {});
  return { ok: true };
}

// A חשבונית מס קבלה was issued for the lead → close its request: the one the document was made
// from, else the open one with the same amount, else the oldest open one.
async function closeForDocument(leadId, { signalId, total, userId } = {}) {
  try {
    const { rows } = await pool.query(
      `SELECT id, amount FROM payment_signals WHERE lead_id = $1 AND status = 'open' ORDER BY id`, [leadId]);
    if (!rows.length) return;
    const pick = rows.find(r => signalId && r.id === Number(signalId))
              || rows.find(r => total && Number(r.amount) === Number(total))
              || rows[0];
    await pool.query(`UPDATE payment_signals SET status = 'done', resolved_at = NOW(), resolved_by = $2 WHERE id = $1`, [pick.id, userId || null]);
  } catch (err) {
    console.error('[invoiceRequests] close error:', err.message);
  }
}

module.exports = { onLeadUpdated, createDraft, existingKinds, invoiceDetails, runDetailReminders, formInfo, submitForm, closeForDocument, KIND_LABEL, MAX_REMINDERS };
