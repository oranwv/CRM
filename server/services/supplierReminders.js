// Supplier reminders from the event brief (Phase 240). Oran, 9.12.2026: next to every supplier in
// the brief — the hours he arrives, "שלח תזכורת" and "תזכורת + אישור הגעה".
//   · plain   — WhatsApp with the event, the date, the arrival hour and the address.
//   · confirm — the same with two buttons (✅ מגיע/ה / ❌ לא מגיע/ה, ids supr_<id>_yes|no). When the
//     buttons call fails the text goes out with "ענו מגיע / לא מגיע"; a text answer is read too.
// Nothing is sent on its own: every reminder is one click by a user on a text he saw first.
const axios = require('axios');
const pool = require('../db/pool');
const { biz } = require('./businessProfile');

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS supplier_reminders (
    id           SERIAL PRIMARY KEY,
    lead_id      INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    supplier_id  INT REFERENCES suppliers(id) ON DELETE SET NULL,
    ext_key      TEXT,                 -- a hand-typed supplier of the brief (no supplier row)
    name         TEXT,
    phone        TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'plain',   -- plain | confirm
    arrive_time  TEXT,
    leave_time   TEXT,
    message      TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'sent',    -- sent | confirmed | declined
    sent_by      INT REFERENCES users(id) ON DELETE SET NULL,
    sent_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    answered_at  TIMESTAMPTZ,
    answer_source TEXT
  );
  CREATE INDEX IF NOT EXISTS supplier_reminders_lead_idx ON supplier_reminders (lead_id, sent_at DESC);
  CREATE INDEX IF NOT EXISTS supplier_reminders_supplier_idx ON supplier_reminders (supplier_id, sent_at DESC);
`;

const gaUrl = (m) => `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/${m}/${process.env.GREEN_API_TOKEN}`;
const configured = () => !!(process.env.GREEN_API_URL && process.env.GREEN_API_INSTANCE && process.env.GREEN_API_TOKEN);
const digits = (p) => String(p || '').replace(/\D/g, '');
const chatIdOf = (p) => digits(p).replace(/^0/, '972') + '@c.us';
const local = (p) => digits(p).replace(/^972/, '0');
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const cleanTime = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '').trim()); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const ASK = 'נשמח לאישור הגעה 🙏';

async function leadEvent(leadId) {
  const { rows } = await pool.query('SELECT id, name, event_name, event_date, event_type FROM leads WHERE id = $1', [leadId]);
  return rows[0] || null;
}
// leads.event_date is a DATE: pg hands it back at server-local midnight, so read it in local time
function dayText(d) {
  if (!d) return '';
  const dt = new Date(d);
  const day = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][dt.getDay()];
  return `ביום ${day} ${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

// The text shown to the user before sending (he may edit it).
async function compose(leadId, { name, arrive, leave, kind }) {
  const lead = await leadEvent(leadId);
  if (!lead) return null;
  const b = biz() || {};
  const a = cleanTime(arrive), l = cleanTime(leave);
  const what = lead.event_name || lead.event_type || '';
  const lines = [
    `היי ${firstName(name)} 🙂`.replace('היי  ', 'היי '),
    `תזכורת לאירוע${what ? ` "${what}"` : ''}${b.name ? ` ב${b.name}` : ''}${lead.event_date ? ` ${dayText(lead.event_date)}` : ''}.`,
  ];
  if (a) lines.push(`שעת הגעה: ${a}${l ? ` (עד ${l})` : ''}.`);
  if (b.venueAddress) lines.push(`📍 ${b.venueAddress}`);
  if (kind === 'confirm') lines.push(ASK);
  return lines.join('\n');
}

async function send(leadId, userId, { supplier_id = null, ext_key = null, name = '', phone, arrive, leave, kind = 'plain', message }) {
  if (!configured()) throw Object.assign(new Error('וואטסאפ לא מחובר במערכת'), { status: 503 });
  const to = digits(phone);
  if (to.length < 9) throw Object.assign(new Error('אין לספק מספר טלפון תקין'), { status: 400 });
  const text = String(message || '').trim() || await compose(leadId, { name, arrive, leave, kind });
  if (!text) throw Object.assign(new Error('האירוע לא נמצא'), { status: 404 });
  const k = kind === 'confirm' ? 'confirm' : 'plain';
  const { rows: [row] } = await pool.query(
    `INSERT INTO supplier_reminders (lead_id, supplier_id, ext_key, name, phone, kind, arrive_time, leave_time, message, sent_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [leadId, supplier_id || null, supplier_id ? null : (ext_key || null), name || null, local(to), k, cleanTime(arrive) || null, cleanTime(leave) || null, text, userId || null]);
  try {
    let withButtons = false;
    if (k === 'confirm') {
      try {
        await axios.post(gaUrl('sendInteractiveButtonsReply'), {
          chatId: chatIdOf(to), body: text,
          buttons: [{ buttonId: `supr_${row.id}_yes`, buttonText: '✅ מגיע/ה' }, { buttonId: `supr_${row.id}_no`, buttonText: '❌ לא מגיע/ה' }],
        }, { timeout: 15000 });
        withButtons = true;
      } catch (err) {
        console.error('[SupplierReminder] buttons failed, sending text:', err.response?.data?.message || err.message);
      }
    }
    if (!withButtons) {
      const body = k === 'confirm' ? `${text}\nאפשר לענות כאן: "מגיע" או "לא מגיע".` : text;
      await axios.post(gaUrl('sendMessage'), { chatId: chatIdOf(to), message: body }, { timeout: 15000 });
    }
    if (row.supplier_id) {
      await pool.query(
        `INSERT INTO supplier_interactions (supplier_id, type, direction, body, created_by) VALUES ($1, 'whatsapp', 'outbound', $2, $3)`,
        [row.supplier_id, withButtons ? `${text}\n[✅ מגיע/ה] [❌ לא מגיע/ה]` : text, userId || null]).catch(() => {});
    }
    return row;
  } catch (err) {
    await pool.query('DELETE FROM supplier_reminders WHERE id = $1', [row.id]).catch(() => {});
    throw Object.assign(new Error(`ההודעה לא נשלחה: ${err.response?.data?.message || err.message}`), { status: 502 });
  }
}

// Latest reminder per supplier of the event (what the brief shows on each row).
async function listForLead(leadId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT ON (COALESCE(supplier_id::text, 'x:' || ext_key))
            id, supplier_id, ext_key, kind, arrive_time, leave_time, status, sent_at, answered_at
       FROM supplier_reminders WHERE lead_id = $1
      ORDER BY COALESCE(supplier_id::text, 'x:' || ext_key), sent_at DESC`, [leadId]);
  return rows;
}

async function setAnswer(id, status, source) {
  const { rows } = await pool.query(
    `UPDATE supplier_reminders SET status = $2, answered_at = NOW(), answer_source = $3
      WHERE id = $1 AND kind = 'confirm' RETURNING *`, [id, status, source]);
  const r = rows[0];
  if (!r) return null;
  if (!configured()) return r;
  const say = (phone, message) => axios.post(gaUrl('sendMessage'), { chatId: chatIdOf(phone), message }, { timeout: 15000 }).catch(() => {});
  await say(r.phone, status === 'confirmed' ? 'מעולה, תודה! נתראה 🙂' : 'תודה שעדכנת 🙏 ניצור קשר.');
  // A decline is urgent — tell whoever sent the reminder
  if (status === 'declined' && r.sent_by) {
    const { rows: u } = await pool.query('SELECT phone FROM users WHERE id = $1', [r.sent_by]).catch(() => ({ rows: [] }));
    const lead = await leadEvent(r.lead_id);
    if (u[0]?.phone) {
      await say(u[0].phone, `❌ ${r.name || 'ספק'} עדכן/ה שלא מגיע/ה לאירוע ${lead?.event_name || lead?.name || ''}${lead?.event_date ? ` ${dayText(lead.event_date)}` : ''}.${r.phone ? `\n📞 ${r.phone}` : ''}`);
    }
  }
  return r;
}

// supr_<reminderId>_yes|no from the webhook
async function handleButton(buttonId) {
  const m = /^supr_(\d+)_(yes|no)$/.exec(String(buttonId || ''));
  if (!m) return false;
  await setAnswer(Number(m[1]), m[2] === 'yes' ? 'confirmed' : 'declined', 'button');
  return true;
}

// A text answer from a known supplier: only for a confirm-reminder of the last 4 days that is
// still unanswered, and only a short, clear yes / no.
async function handleText(supplierId, text) {
  const t = String(text || '').trim();
  if (!supplierId || !t || t.length > 40) return false;
  const no  = /(^|\s)(לא\s*(מגיע|מגיעה|אגיע|אוכל|יכול|יכולה|מסתדר)|מבטל|מבטלת)/.test(t) || /^לא[\s.!]*$/.test(t);
  const yes = !no && /^(✅|👍)?\s*(כן|מגיע|מגיעה|אגיע|מאשר|מאשרת|בטח|סבבה|אוקיי?|ok|yes)(?=$|[\s.,!])/i.test(t);
  if (!yes && !no) return false;
  const { rows } = await pool.query(
    `SELECT id FROM supplier_reminders
      WHERE supplier_id = $1 AND kind = 'confirm' AND status = 'sent' AND sent_at > NOW() - INTERVAL '4 days'
      ORDER BY sent_at DESC LIMIT 1`, [supplierId]);
  if (!rows.length) return false;
  await setAnswer(rows[0].id, yes ? 'confirmed' : 'declined', 'text');
  return true;
}

module.exports = { MIGRATION, compose, send, listForLead, handleButton, handleText, cleanTime };
