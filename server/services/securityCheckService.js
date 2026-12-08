// Security cheque (צ'ק ביטחון) reminder before an event — Phase 219.
//
// Flow (Oran, 6–7.12.2026):
//   1. From 7 days before the event, whoever is responsible for it (the production manager; without
//      one, the lead's owner; without either, the managers) gets a popup in the CRM + one WhatsApp:
//      "send the customer the security-cheque reminder". The popup shows the amount from the signed
//      contract; they may change it, edit the text, and press "שלח ללקוח". Nothing goes to the
//      customer without that press.
//   2. "התקבל צ'ק ביטחון" in the production checklist (or "הצ'ק כבר התקבל" in the popup) ends it.
//   3. Two days before the event, when no reminder was sent AND the cheque is not marked as received,
//      every manager gets a red popup + one WhatsApp.
//
// State lives in security_check_reminders (one row per lead). The row is tied to the event date it
// was written for: when the event moves to another date the row no longer counts and the flow
// starts over.
const pool = require('../db/pool');
const { biz } = require('./businessProfile');
const { israelToday } = require('./eventReadiness');
const { normalizePhone } = require('../utils/phoneUtils');

const CHECKLIST_KEY = 'security_check_received';
const STAGES        = ['contract_signed', 'deposit', 'production'];
const PRODUCER_DAYS = 7;   // popup for the responsible person from this many days before
const MANAGER_DAYS  = 2;   // managers' alert from this many days before
const IL = 'Asia/Jerusalem';

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS security_check_reminders (
    lead_id              INT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
    event_date           DATE,
    amount               NUMERIC,
    message              TEXT,
    sent_at              TIMESTAMPTZ,
    sent_by              INT REFERENCES users(id) ON DELETE SET NULL,
    sent_to              TEXT,
    producer_notified_at TIMESTAMPTZ,
    manager_alert_at     TIMESTAMPTZ
  );
`;

const baseUrl   = () => process.env.SERVER_URL || 'http://localhost:3001';
const rolesOf   = u => (u?.roles?.length ? u.roles : (u?.role ? [u.role] : []));
const isManager = u => rolesOf(u).some(r => r === 'admin' || r === 'manager');

// leads.event_date is a DATE; pg hands it back as a Date at server-local midnight.
function dateStr(d) {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
function daysBetween(fromStr, toStr) {
  return Math.round((new Date(`${toStr}T00:00:00Z`) - new Date(`${fromStr}T00:00:00Z`)) / 86400000);
}
function ilHour() {
  return parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: IL, hour: '2-digit', hour12: false }).format(new Date()), 10) % 24;
}
function fmtEventDay(ds) {
  const dt = new Date(`${ds}T12:00:00Z`);
  const day = dt.toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'UTC' });
  return `${day} ${ds.slice(8, 10)}/${ds.slice(5, 7)}`;
}
const money = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const firstName = name => (name || '').trim().split(/\s+/)[0] || '';

// "12,500 ₪" / "12500" → 12500; anything without a number → null
function parseAmount(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  const m = String(v).replace(/,/g, '').match(/\d+(\.\d+)?/);
  const n = m ? Number(m[0]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

// The security-cheque amount: clause 4 of the latest signed contract (the amount typed over it, or
// the calculated balance). No signed contract in the system → the full-payment amount on the card.
async function contractAmount(leadId, fullPaymentAmount) {
  const { rows } = await pool.query(
    `SELECT contract_data FROM contracts WHERE lead_id = $1 AND status = 'signed' ORDER BY signed_at DESC NULLS LAST, id DESC LIMIT 1`, [leadId]);
  const cd = rows[0]?.contract_data;
  if (cd) {
    const a = parseAmount(cd.texts?.remainderAmtLabel) ?? parseAmount(cd.calculated?.remainingBalance);
    if (a) return { amount: a, source: 'contract' };
  }
  const b = parseAmount(fullPaymentAmount);
  return b ? { amount: b, source: 'lead' } : { amount: null, source: null };
}

function defaultMessage(lead, amount) {
  const hi = firstName(lead.name);
  const ds = dateStr(lead.event_date);
  return [
    `היי${hi ? ` ${hi}` : ''} 🙂`,
    `לקראת האירוע ב${fmtEventDay(ds)}, תזכורת להביא צ'ק ביטחון${amount ? ` על סך ${amount === '{amount}' ? amount : money(amount)} ₪ כולל מע"מ` : ''}, לתאריך האירוע.`,
    `את הצ'ק מוסרים עד 3 ימי עסקים לפני האירוע.`,
    `תודה! צוות ${biz().name}`,
  ].join('\n');
}

// Every upcoming event the flow still applies to (not received yet), with its state.
async function listOpen({ leadId = null, withinDays = PRODUCER_DAYS } = {}) {
  const today = israelToday();
  const { rows } = await pool.query(`
    SELECT l.id, l.name, l.event_name, l.event_type, l.event_date, l.phone, l.stage, l.full_payment_amount,
           l.production_manager_id, l.assigned_to,
           pm.display_name AS pm_name, pm.phone AS pm_phone, COALESCE(pm.blocked, false) AS pm_blocked,
           ow.display_name AS owner_name, ow.phone AS owner_phone, COALESCE(ow.blocked, false) AS owner_blocked,
           r.event_date AS r_event_date, r.amount AS r_amount, r.sent_at, r.sent_to, r.producer_notified_at, r.manager_alert_at,
           sb.display_name AS sent_by_name,
           (SELECT pc.checked_at FROM production_checklist pc WHERE pc.lead_id = l.id AND pc.item_key = $1) AS received_at
    FROM leads l
    LEFT JOIN users pm ON pm.id = l.production_manager_id
    LEFT JOIN users ow ON ow.id = l.assigned_to
    LEFT JOIN security_check_reminders r ON r.lead_id = l.id
    LEFT JOIN users sb ON sb.id = r.sent_by
    WHERE l.event_date IS NOT NULL
      AND ( ($2::int IS NOT NULL AND l.id = $2)
         OR ($2::int IS NULL AND l.stage = ANY($3::text[]) AND l.event_date BETWEEN $4::date AND ($4::date + $5::int)) )
    ORDER BY l.event_date ASC`, [CHECKLIST_KEY, leadId, STAGES, today, withinDays]);

  return rows.map(r => {
    const ds = dateStr(r.event_date);
    const current = r.r_event_date && dateStr(r.r_event_date) === ds; // state written for this event date
    const responsible = r.production_manager_id && !r.pm_blocked
      ? { id: r.production_manager_id, name: r.pm_name, phone: r.pm_phone, role: 'אחראי הפקה' }
      : r.assigned_to && !r.owner_blocked
        ? { id: r.assigned_to, name: r.owner_name, phone: r.owner_phone, role: 'אחראי על הליד' }
        : null;
    return {
      lead_id: r.id, name: r.name, event_name: r.event_name, event_type: r.event_type, phone: r.phone,
      event_date: ds, days_until: daysBetween(today, ds), full_payment_amount: r.full_payment_amount,
      responsible,
      received_at: r.received_at || null,
      sent_at: current ? r.sent_at : null,
      sent_amount: current && r.sent_at && r.r_amount != null ? Number(r.r_amount) : null,
      sent_to: current ? r.sent_to : null,
      sent_by_name: current ? r.sent_by_name : null,
      producer_notified_at: current ? r.producer_notified_at : null,
      manager_alert_at: current ? r.manager_alert_at : null,
    };
  });
}

// What should pop up for this user right now.
//   kind 'producer' — I am responsible for the event (or nobody is and I am a manager): 7 days before.
//   kind 'manager'  — 2 days before, nothing was sent and the cheque is not marked as received.
async function dueFor(user) {
  const mgr = isManager(user);
  const out = [];
  for (const e of await listOpen()) {
    if (e.received_at || e.sent_at || e.days_until < 0) continue;
    const mine = e.responsible ? Number(e.responsible.id) === Number(user.id) : mgr;
    const escalated = mgr && e.days_until <= MANAGER_DAYS;
    if (!mine && !escalated) continue;
    out.push({ ...(await withDefaults(e)), kind: escalated ? 'manager' : 'producer' });
  }
  return out;
}

// Adds the amount + default text + the customer's phones — what the send window needs.
async function withDefaults(e) {
  const { amount, source } = await contractAmount(e.lead_id, e.full_payment_amount);
  const { rows } = await pool.query(`SELECT value FROM lead_contacts WHERE lead_id = $1 AND type = 'phone' ORDER BY id`, [e.lead_id]);
  const phones = [...new Set([...(e.phone || '').split(','), ...rows.map(r => r.value)].map(p => String(p).trim()).filter(Boolean))];
  return {
    ...e, amount, amount_source: source, phones,
    message: defaultMessage({ name: e.name, event_date: e.event_date }, amount),
    message_template: defaultMessage({ name: e.name, event_date: e.event_date }, '{amount}'),
  };
}

// State of one event, for the production card and for opening the send window by hand.
async function getState(leadId) {
  const [e] = await listOpen({ leadId });
  return e ? withDefaults(e) : null;
}

async function upsert(leadId, eventDate, fields) {
  const keys = Object.keys(fields);
  const vals = keys.map(k => fields[k]);
  // A row written for another event date is stale → replace it whole
  await pool.query(`DELETE FROM security_check_reminders WHERE lead_id = $1 AND event_date IS DISTINCT FROM $2::date`, [leadId, eventDate]);
  await pool.query(
    `INSERT INTO security_check_reminders (lead_id, event_date, ${keys.join(', ')})
     VALUES ($1, $2::date, ${keys.map((_, i) => `$${i + 3}`).join(', ')})
     ON CONFLICT (lead_id) DO UPDATE SET ${keys.map(k => `${k} = EXCLUDED.${k}`).join(', ')}`,
    [leadId, eventDate, ...vals]);
}

// The responsible person pressed "שלח ללקוח".
async function send({ leadId, amount, message, phone, user }) {
  const [e] = await listOpen({ leadId });
  if (!e) { const err = new Error('האירוע לא נמצא'); err.status = 404; throw err; }
  const text = String(message || '').trim();
  if (!text) { const err = new Error('ההודעה ריקה'); err.status = 400; throw err; }
  const raw = Array.isArray(phone) ? phone : String(phone || e.phone || '').split(',');
  const phones = [...new Set(raw.map(p => normalizePhone(String(p).trim())).filter(Boolean))];
  if (!phones.length) { const err = new Error('ללקוח אין מספר טלפון'); err.status = 400; throw err; }

  const { sendTextToPhones } = require('./waOutbound');
  const sent = await sendTextToPhones(phones, text);
  if (!sent.length) { const err = new Error('שליחת הוואטסאפ ללקוח נכשלה'); err.status = 502; throw err; }

  const amt = parseAmount(amount);
  await upsert(leadId, e.event_date, { amount: amt, message: text, sent_at: new Date(), sent_by: user?.id || null, sent_to: sent.join(',') });
  for (const to of sent) {
    await pool.query(
      `INSERT INTO messages (lead_id, channel, direction, body, timestamp, is_read, contact_value, sent_by) VALUES ($1,'whatsapp','outbound',$2,NOW(),true,$3,$4)`,
      [leadId, text, to, user?.id || null]).catch(err => console.error('[SecurityCheck] log message failed:', err.message));
  }
  await pool.query(
    `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, source) VALUES ($1,'note','outbound',$2,$3,'security_check')`,
    [leadId, `🧾 נשלחה ללקוח תזכורת להביא צ'ק ביטחון${amt ? ` על סך ${money(amt)} ₪` : ''}`, user?.id || null]
  ).catch(err => console.error('[SecurityCheck] log note failed:', err.message));
  return { ok: true, sent_to: sent };
}

// "הצ'ק כבר התקבל" — ticks the production-checklist item (same row the checklist itself toggles).
async function markReceived(leadId, user) {
  await pool.query(
    `INSERT INTO production_checklist (lead_id, item_key, checked_at, checked_by) VALUES ($1, $2, NOW(), $3)
     ON CONFLICT (lead_id, item_key) DO UPDATE SET checked_at = NOW(), checked_by = EXCLUDED.checked_by`,
    [leadId, CHECKLIST_KEY, user?.id || null]);
  await pool.query(
    `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, source) VALUES ($1,'note','inbound',$2,$3,'security_check')`,
    [leadId, `✅ התקבל צ'ק ביטחון`, user?.id || null]
  ).catch(err => console.error('[SecurityCheck] log note failed:', err.message));
  return { ok: true };
}

// WhatsApp side of the two alerts. Each goes out once per event; daytime only.
async function runSecurityCheckTick() {
  const h = ilHour();
  if (h < 9 || h >= 20) return;
  const { sendWhatsApp } = require('./reminderService');
  let events;
  try { events = await listOpen(); } catch (err) { return console.error('[SecurityCheck] tick error:', err.message); }

  for (const e of events) {
    if (e.received_at || e.sent_at || e.days_until < 0) continue;
    const title = e.event_name || e.name || 'אירוע';
    const when = `${fmtEventDay(e.event_date)} (${e.days_until === 0 ? 'היום' : e.days_until === 1 ? 'מחר' : `בעוד ${e.days_until} ימים`})`;
    const link = `${baseUrl()}/?lead=${e.lead_id}&src=wa`;
    try {
      // 1. The responsible person — once
      if (!e.producer_notified_at) {
        let targets = e.responsible?.phone ? [e.responsible.phone] : [];
        // Nobody is responsible → the managers stand in; when the managers' alert below is about
        // to go out anyway, they get that one only.
        if (!e.responsible) targets = (e.days_until <= MANAGER_DAYS && !e.manager_alert_at) ? [] : await managerPhones();
        await upsert(e.lead_id, e.event_date, { producer_notified_at: new Date() });
        for (const p of targets) {
          await sendWhatsApp(p, `🧾 צ'ק ביטחון — ${title}\nהאירוע ב${when}.\nצריך לשלוח ללקוח תזכורת להביא צ'ק ביטחון. במערכת מחכה לך חלון עם הסכום מהחוזה — מאשרים את הסכום ולוחצים "שלח ללקוח".\n🔗 ${link}`).catch(() => {});
        }
      }
      // 2. Managers — 2 days before, nothing sent, not received
      if (e.days_until <= MANAGER_DAYS && !e.manager_alert_at) {
        await upsert(e.lead_id, e.event_date, { manager_alert_at: new Date() });
        for (const p of await managerPhones()) {
          await sendWhatsApp(p, `🚨 צ'ק ביטחון לא טופל — ${title}\nהאירוע ב${when}.\nעדיין לא נשלחה ללקוח תזכורת על צ'ק הביטחון, ולא סומן שהצ'ק התקבל.${e.responsible ? `\nאחראי: ${e.responsible.name}` : '\nלאירוע אין אחראי.'}\n🔗 ${link}`).catch(() => {});
        }
      }
    } catch (err) { console.error(`[SecurityCheck] tick failed for lead ${e.lead_id}:`, err.message); }
  }
}
async function managerPhones() {
  const { rows } = await pool.query(
    `SELECT DISTINCT phone FROM users
      WHERE NOT COALESCE(blocked, false) AND phone IS NOT NULL AND phone <> ''
        AND (roles && ARRAY['admin','manager']::text[] OR role = 'admin')`);
  return rows.map(r => r.phone);
}

module.exports = {
  MIGRATION, CHECKLIST_KEY, PRODUCER_DAYS, MANAGER_DAYS,
  dueFor, getState, send, markReceived, runSecurityCheckTick,
  defaultMessage, parseAmount, contractAmount, isManager,
};
