// סידור עבודה — shift scheduling for an event (Phase 144).
//
// The flow, as Oran specified it (29.11.2026):
//   1. In the event's production card the manager writes in free text what he needs
//      ("5 waiters 15–22, 3 more 17–00, 2 bartenders 17–00 and one 19–00"). The AI turns it into
//      shift slots (role + hours + how many) and flags what doesn't add up. The server then shows
//      the plan — who gets a message in which wave and the message text — and nothing is sent
//      until he approves.
//   2. Workers are the suppliers (category מלצרים / ברמנים / …). Each supplier has a rank PER ROLE
//      (suppliers.shift_ranks: { "מלצרים": "A", "ברמנים": "B" }; "X" = not relevant, never sent)
//      and an hourly wage (suppliers.hourly_wage). A supplier of the role's category with no rank
//      is sent with the last wave (C).
//   3. Waves: every rank-A worker of the role at once; 5 hours later every rank-B worker if slots
//      are still open; 8 hours after that every rank-C worker. A wave that falls in the night
//      (22:00–08:00 Israel) waits for 08:00.
//   4. The message goes from the venue's WhatsApp (Green API) with buttons, one per open slot
//      plus "not for me" (links when buttons fail or there are more than two slots).
//      First to answer gets the slot. When a role fills up, everyone still waiting gets
//      "it's full, thanks".
//   5. The worker who got a slot is linked to the event as a supplier with the amount
//      hours × hourly wage (the Phase 139 supplier deal), gets a confirmation with a cancel
//      button, and a reminder the day before (12:00) with "coming" / "can't come".
//   6. A worker cancels → the slot reopens and the offer goes out AT ONCE to every other worker of
//      the role (all ranks, except "not relevant", those who already said no, and him), and every
//      manager of the event (the event's production manager + all admins/managers) gets
//      "דחוף! המלצר ביטל" on WhatsApp and as a red popup in the CRM.
//   7. Named workers (Phase 152): a slot can name specific suppliers ("3 waiters, one of them Alef",
//      "security: close Stav"). The assistant matches the name against the suppliers and asks when it
//      is not sure. A named worker gets a personal offer at once (whatever his rank) and one place in
//      the slot is held for him (shift_offers.reserved_slot_id) — the waves fill only the other
//      places. If he says no, the managers are told and the place opens to the others.
const crypto = require('crypto');
const axios  = require('axios');
const pool   = require('../db/pool');
const { biz } = require('./businessProfile');
const { normalizePhone } = require('../utils/phoneUtils');

const IL = 'Asia/Jerusalem';
const WAVE_GAP_HOURS = { A: 5, B: 8 };   // A → B after 5h, B → C after 8h
const QUIET_FROM = 22, QUIET_TO = 8;     // no waves at night (Israel time)
const REMINDER_HOUR = 12;                // day-before reminder to the workers
const TIERS = ['A', 'B', 'C'];
// Named worker who doesn't answer (Oran, 30.11): his place stays held and the managers are nagged —
// first after 5h, again after 5h more, then every 3h, 2h, and from there every hour — until he answers
// or a manager releases the place.
const NAG_GAPS_HOURS = [5, 5, 3, 2, 1];
const nagGap = n => NAG_GAPS_HOURS[Math.min(n, NAG_GAPS_HOURS.length - 1)];
const AI_MODEL = process.env.SHIFT_AI_MODEL || 'gpt-4o-mini';

const MIGRATION = `
  ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS shift_ranks JSONB NOT NULL DEFAULT '{}'::jsonb;
  ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS hourly_wage NUMERIC(10,2);
  CREATE TABLE IF NOT EXISTS shift_slots (
    id SERIAL PRIMARY KEY,
    lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    role VARCHAR(100) NOT NULL,
    start_time VARCHAR(5) NOT NULL,
    end_time VARCHAR(5) NOT NULL,
    needed INT NOT NULL CHECK (needed > 0),
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS shift_slots_lead_idx ON shift_slots(lead_id);
  CREATE TABLE IF NOT EXISTS shift_rounds (
    lead_id INT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    wave CHAR(1) NOT NULL DEFAULT 'A',
    wave_sent_at TIMESTAMPTZ,
    next_wave_at TIMESTAMPTZ,
    started_by INT REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS shift_offers (
    id SERIAL PRIMARY KEY,
    lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    supplier_id INT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    role VARCHAR(100) NOT NULL,
    wave VARCHAR(5),
    token VARCHAR(40) NOT NULL UNIQUE,
    status VARCHAR(20) NOT NULL DEFAULT 'sent',
    slot_id INT REFERENCES shift_slots(id) ON DELETE SET NULL,
    manual BOOLEAN NOT NULL DEFAULT false,
    sent_at TIMESTAMPTZ DEFAULT NOW(),
    responded_at TIMESTAMPTZ,
    confirmed_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    reminder_sent_at TIMESTAMPTZ,
    last_reply TEXT,
    UNIQUE (lead_id, supplier_id, role)
  );
  CREATE INDEX IF NOT EXISTS shift_offers_lead_idx ON shift_offers(lead_id);
  CREATE INDEX IF NOT EXISTS shift_offers_supplier_idx ON shift_offers(supplier_id);
  CREATE TABLE IF NOT EXISTS shift_alerts (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    offer_id INT REFERENCES shift_offers(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE shift_offers ADD COLUMN IF NOT EXISTS reserved_slot_id INT REFERENCES shift_slots(id) ON DELETE SET NULL;
  ALTER TABLE shift_offers ADD COLUMN IF NOT EXISTS nag_count INT NOT NULL DEFAULT 0;
  ALTER TABLE shift_offers ADD COLUMN IF NOT EXISTS nag_at TIMESTAMPTZ;
  ALTER TABLE shift_alerts ADD COLUMN IF NOT EXISTS kind VARCHAR(20);
  CREATE TABLE IF NOT EXISTS shift_alert_seen (
    alert_id INT REFERENCES shift_alerts(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    seen_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (alert_id, user_id)
  );
`;

// ---- small helpers -----------------------------------------------------------------------
const baseUrl = () => process.env.SERVER_URL || 'http://localhost:3001';
function ilParts(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: IL, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(d);
  const g = t => p.find(x => x.type === t).value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, hour: parseInt(g('hour'), 10) % 24 };
}
function addDays(dateStr, n) {
  const dt = new Date(`${dateStr}T12:00:00Z`); dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}
// event_date is a DATE column → node-pg gives a local-midnight Date; take its calendar day.
function dateStr(d) {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
const DAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function fmtDay(ds) { return ds ? `יום ${DAYS_HE[new Date(`${ds}T12:00:00Z`).getUTCDay()]} ${ds.slice(8, 10)}.${ds.slice(5, 7)}` : 'במועד שיתואם'; }
function firstName(name) { return (name || '').trim().split(/\s+/)[0] || ''; }
function normTime(t) {
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(String(t || '').trim());
  if (!m) return null;
  let h = parseInt(m[1], 10); const min = m[2] ? parseInt(m[2], 10) : 0;
  if (h === 24) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}
// Hours of a shift; past midnight counts on (17:00–00:00 = 7h, 20:00–02:00 = 6h).
function shiftHours(start, end) {
  const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  let d = toMin(end) - toMin(start);
  if (d <= 0) d += 24 * 60;
  return Math.round((d / 60) * 100) / 100;
}
// LRM on both sides keeps "15:00–22:00" in order inside Hebrew text (WhatsApp, popup); else it shows as 22:00–15:00.
const range = s => `\u200E${s.start_time}–${s.end_time}\u200E`;
const ROLE_WORK = { 'מלצרים': 'מלצרות', 'ברמנים': 'ברמנות', 'מארחות': 'אירוח', 'שומרים': 'אבטחה', 'נקיון': 'ניקיון' };
const ROLE_ONE  = { 'מלצרים': 'המלצר', 'ברמנים': 'הברמן', 'מארחות': 'המארחת', 'שומרים': 'השומר', 'נקיון': 'עובד הניקיון' };
const roleWork = r => ROLE_WORK[r] || r;
const roleOne  = r => ROLE_ONE[r] || 'העובד';
const CHECKLIST_ITEM = { 'מלצרים': 'waiters_closed', 'ברמנים': 'bartenders_closed', 'שומרים': 'security_closed' };
const newToken = () => crypto.randomBytes(16).toString('hex');
const rankOf = (supplier, role) => {
  const r = (supplier.shift_ranks || {})[role];
  return ['A', 'B', 'C', 'X'].includes(r) ? r : 'C';
};

// ---- Green API ---------------------------------------------------------------------------
function gaUrl(method) {
  return `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/${method}/${process.env.GREEN_API_TOKEN}`;
}
function chatIdOf(phone) { return `${normalizePhone(phone)}@c.us`; }
// One queue for every send of this module — at least 3 s between two messages.
let chain = Promise.resolve();
function queued(fn) {
  const run = chain.then(async () => {
    try { return await fn(); }
    finally { await new Promise(r => setTimeout(r, 3000)); }
  });
  chain = run.catch(() => {});
  return run;
}
function sendText(phone, message) {
  if (!process.env.GREEN_API_URL) { console.log(`[Shifts] (no Green API) → ${phone}: ${message}`); return Promise.resolve(true); }
  return queued(async () => {
    await axios.post(gaUrl('sendMessage'), { chatId: chatIdOf(phone), message }, { timeout: 15000 });
    return true;
  });
}
// Buttons (Green API beta, max 3). Falls back to `fallbackText` (with links) when the call fails.
function sendButtons(phone, body, buttons, fallbackText) {
  if (!process.env.GREEN_API_URL) { console.log(`[Shifts] (no Green API) → ${phone}: ${body} ${buttons.map(b => `[${b.text}]`).join(' ')}`); return Promise.resolve('buttons'); }
  return queued(async () => {
    try {
      await axios.post(gaUrl('sendInteractiveButtonsReply'), {
        chatId: chatIdOf(phone), body,
        buttons: buttons.map(b => ({ buttonId: b.id, buttonText: b.text })),
      }, { timeout: 15000 });
      return 'buttons';
    } catch (err) {
      console.error('[Shifts] buttons failed, sending links:', err.response?.data?.message || err.message);
      await axios.post(gaUrl('sendMessage'), { chatId: chatIdOf(phone), message: fallbackText }, { timeout: 15000 });
      return 'links';
    }
  });
}
async function logToSupplier(supplierId, body, direction = 'outbound') {
  try {
    await pool.query(
      `INSERT INTO supplier_interactions (supplier_id, type, direction, body, created_by) VALUES ($1, 'whatsapp', $2, $3, NULL)`,
      [supplierId, direction, body]);
  } catch (e) { console.error('[Shifts] log to supplier failed:', e.message); }
}
async function notifyStaff(phone, text) {
  try { await require('./reminderService').sendWhatsApp(phone, text); } catch {}
}

// ---- reading state -----------------------------------------------------------------------
async function getLead(leadId) {
  const { rows } = await pool.query(
    `SELECT id, name, event_name, event_type, event_date, event_time, production_manager_id FROM leads WHERE id = $1`, [leadId]);
  return rows[0] || null;
}
async function getSlots(leadId, client = pool) {
  const { rows } = await client.query(
    `SELECT s.*, (SELECT COUNT(*)::int FROM shift_offers o WHERE o.slot_id = s.id AND o.status = 'accepted') AS filled,
            (SELECT COUNT(*)::int FROM shift_offers o WHERE o.reserved_slot_id = s.id AND o.status = 'sent') AS held
       FROM shift_slots s WHERE s.lead_id = $1 ORDER BY s.role, s.start_time, s.id`, [leadId]);
  return rows;
}
// Open to a worker: a free place that is not held for a named worker — or the place held for him.
const openSlotsOf = (slots, role, ownSlotId = null) => slots.filter(s => s.role === role &&
  (s.id === ownSlotId ? s.filled < s.needed : s.filled + (s.held || 0) < s.needed));

// The pool of a role: suppliers of that category, or ranked for that role on their card.
async function rolePool(role) {
  const { rows } = await pool.query(
    `SELECT id, name, phone, category, shift_ranks, hourly_wage FROM suppliers
      WHERE (category = $1 OR shift_ranks ? $1) AND phone IS NOT NULL AND phone <> ''
      ORDER BY name`, [role]);
  return rows.map(s => ({ ...s, rank: rankOf(s, role) }));
}

// Who would get a message now for this role from these ranks (no sending).
async function eligibleFor(leadId, role, tiers) {
  const people = await rolePool(role);
  const { rows: offers } = await pool.query(
    `SELECT supplier_id, role, status FROM shift_offers WHERE lead_id = $1`, [leadId]);
  const busy = new Set(offers.filter(o => o.status === 'accepted').map(o => o.supplier_id));
  const blocked = new Set(offers.filter(o => o.role === role && ['sent', 'declined', 'cancelled', 'accepted'].includes(o.status)).map(o => o.supplier_id));
  return people.filter(p => p.rank !== 'X' && tiers.includes(p.rank) && !busy.has(p.id) && !blocked.has(p.id));
}

// ---- messages ----------------------------------------------------------------------------
function offerText(lead, role, open, supplier) {
  const ds = dateStr(lead.event_date);
  const lines = [
    `היי ${firstName(supplier.name)} 🙂`,
    `יש עבודה ב${biz().name} ב${fmtDay(ds)}.`,
    `תפקיד: ${roleWork(role)}`,
  ];
  if (open.length === 1) lines.push(`שעות: ${range(open[0])}`);
  else { lines.push('שעות (לבחירה):'); open.forEach(s => lines.push(`• ${range(s)}`)); }
  lines.push('', 'מי שמאשר ראשון מקבל את המשמרת 👇');
  return lines.join('\n');
}
function offerLinksText(lead, role, open, supplier, token) {
  return offerText(lead, role, open, supplier).replace('מי שמאשר ראשון מקבל את המשמרת 👇',
    `מי שמאשר ראשון מקבל את המשמרת.\nלבחירה: ${baseUrl()}/api/shifts/o/${token}`);
}
function offerButtons(offerId, open) {
  const yes = open.length === 1
    ? [{ id: `shf_${offerId}_${open[0].id}`, text: '✅ מאשר/ת' }]
    : open.map(s => ({ id: `shf_${offerId}_${s.id}`, text: `✅ ${range(s)}` }));
  return [...yes, { id: `shf_${offerId}_no`, text: '❌ לא מתאים לי' }];
}
function confirmText(lead, slot) {
  return [
    `מעולה, שוריין לך ✅`,
    `${roleWork(slot.role)} ב${biz().name}, ${fmtDay(dateStr(lead.event_date))}, ${range(slot)}.`,
    biz().venueAddress ? `📍 ${biz().venueAddress}` : null,
    'נזכיר לך יום לפני. אם משהו משתנה, לחץ על הכפתור למטה.',
  ].filter(Boolean).join('\n');
}

// Send one offer (new row, or a fresh token on a row that was "closed" before).
async function sendOffer(lead, role, supplier, wave) {
  const slots = await getSlots(lead.id);
  const open = openSlotsOf(slots, role);
  if (!open.length) return false;
  const token = newToken();
  const { rows } = await pool.query(
    `INSERT INTO shift_offers (lead_id, supplier_id, role, wave, token, status, sent_at)
     VALUES ($1, $2, $3, $4, $5, 'sent', NOW())
     ON CONFLICT (lead_id, supplier_id, role) DO UPDATE
       SET status = 'sent', wave = EXCLUDED.wave, token = EXCLUDED.token, sent_at = NOW(),
           responded_at = NULL, slot_id = NULL, last_reply = NULL
       WHERE shift_offers.status = 'closed'
     RETURNING id`, [lead.id, supplier.id, role, wave, token]);
  if (!rows.length) return false; // already has a live offer / answered
  const offerId = rows[0].id;
  const body = offerText(lead, role, open, supplier);
  const links = offerLinksText(lead, role, open, supplier, token);
  try {
    const how = open.length <= 2
      ? await sendButtons(supplier.phone, body, offerButtons(offerId, open), links)
      : (await sendText(supplier.phone, links), 'links');
    await logToSupplier(supplier.id, how === 'buttons' ? `${body}\n${offerButtons(offerId, open).map(b => `[${b.text}]`).join(' ')}` : links);
    return true;
  } catch (err) {
    console.error(`[Shifts] offer to ${supplier.name} failed:`, err.message);
    await pool.query(`DELETE FROM shift_offers WHERE id = $1 AND status = 'sent'`, [offerId]);
    return false;
  }
}

// Send a wave: these ranks, these roles (default: every role with open slots). Runs in the
// background — returns how many will get a message.
async function sendWave(leadId, tiers, roles = null, waveLabel = null) {
  const lead = await getLead(leadId);
  if (!lead) return 0;
  const slots = await getSlots(leadId);
  const wantRoles = (roles || [...new Set(slots.map(s => s.role))]).filter(r => openSlotsOf(slots, r).length);
  const jobs = [];
  for (const role of wantRoles) {
    for (const p of await eligibleFor(leadId, role, tiers)) jobs.push({ role, p });
  }
  (async () => {
    for (const j of jobs) await sendOffer(lead, j.role, j.p, waveLabel || j.p.rank);
  })().catch(e => console.error('[Shifts] wave error:', e.message));
  return jobs.length;
}

// Personal offer to a named worker: one place in the slot is held for him until he answers.
// The row is written before returning (so the waves see the held place); the message goes in the background.
async function sendPersonal(lead, slot, supplier) {
  const token = newToken();
  const { rows } = await pool.query(
    `INSERT INTO shift_offers (lead_id, supplier_id, role, wave, token, status, sent_at, reserved_slot_id, nag_count, nag_at)
     VALUES ($1, $2, $3, 'P', $4, 'sent', NOW(), $5, 0, NOW() + INTERVAL '${nagGap(0)} hours')
     ON CONFLICT (lead_id, supplier_id, role) DO UPDATE
       SET status = 'sent', wave = 'P', token = EXCLUDED.token, sent_at = NOW(), responded_at = NULL,
           slot_id = NULL, last_reply = NULL, reserved_slot_id = EXCLUDED.reserved_slot_id,
           nag_count = 0, nag_at = EXCLUDED.nag_at
       WHERE shift_offers.status <> 'accepted'
     RETURNING id`, [lead.id, supplier.id, slot.role, token, slot.id]);
  if (!rows.length) return false;
  const offerId = rows[0].id;
  const body = [
    `היי ${firstName(supplier.name)} 🙂`,
    `רוצים אותך ב${biz().name} ב${fmtDay(dateStr(lead.event_date))}.`,
    `תפקיד: ${roleWork(slot.role)}`,
    `שעות: ${range(slot)}`,
    '', 'שמרנו לך את המקום. מתאים לך? 👇',
  ].join('\n');
  const buttons = [{ id: `shf_${offerId}_${slot.id}`, text: '✅ מאשר/ת' }, { id: `shf_${offerId}_no`, text: '❌ לא מתאים לי' }];
  const links = body.replace('מתאים לך? 👇', `לאישור: ${baseUrl()}/api/shifts/o/${token}`);
  (async () => {
    const how = await sendButtons(supplier.phone, body, buttons, links);
    await logToSupplier(supplier.id, how === 'buttons' ? `${body}\n[✅ מאשר/ת] [❌ לא מתאים לי]` : links);
  })().catch(err => console.error(`[Shifts] personal offer to ${supplier.name} failed:`, err.message));
  return true;
}

// Alert for the event's managers: red popup in the CRM + WhatsApp.
async function alertManagers(lead, offerId, title, body, kind = null) {
  await pool.query('INSERT INTO shift_alerts (lead_id, offer_id, title, body, kind) VALUES ($1, $2, $3, $4, $5)', [lead.id, offerId, title, body, kind]);
  const { rows: managers } = await pool.query(
    `SELECT DISTINCT phone FROM users
      WHERE NOT COALESCE(blocked, false) AND phone IS NOT NULL AND phone <> ''
        AND (roles && ARRAY['admin','manager']::text[] OR role = 'admin' OR id = $1)`, [lead.production_manager_id || 0]);
  const wa = `🚨 ${title}\n${body}\nלסידור: ${baseUrl()}/?lead=${lead.id}`;
  for (const m of managers) await notifyStaff(m.phone, wa);
}

// ---- named workers: match a name the manager wrote against the suppliers -------------------
const normName = v => String(v || '').toLowerCase().replace(/[׳'’‘ʼ`"״]/g, '').replace(/\s+/g, ' ').trim();
async function resolveName(role, name) {
  const q = normName(name);
  if (!q) return { status: 'none' };
  const { rows } = await pool.query('SELECT id, name, phone, category, shift_ranks FROM suppliers ORDER BY name');
  const hit = s => { const n = normName(s.name); return n === q || n.split(' ').includes(q) || n.startsWith(q + ' ') || (q.length >= 3 && n.includes(q)); };
  const opt = s => ({ id: s.id, name: s.name, category: s.category, rank: rankOf(s, role) === 'C' && !(s.shift_ranks || {})[role] ? '' : rankOf(s, role), noPhone: !s.phone });
  const inRole = s => s.category === role || (s.shift_ranks || {})[role];
  const exact = rows.filter(s => normName(s.name) === q);
  if (exact.length === 1) return inRole(exact[0]) ? { status: 'ok', supplier: opt(exact[0]) } : { status: 'other', options: [opt(exact[0])] };
  const all = rows.filter(hit);
  const mine = all.filter(inRole);
  if (mine.length === 1) return { status: 'ok', supplier: opt(mine[0]) };
  if (mine.length > 1) return { status: 'ambiguous', options: mine.map(opt) };
  if (all.length) return { status: 'other', options: all.slice(0, 6).map(opt) };
  return { status: 'none' };
}

// ---- the plan shown before sending --------------------------------------------------------
async function buildPlan(leadId, slots) {
  const lead = await getLead(leadId);
  const roles = [...new Set(slots.map(s => s.role))];
  const { rows: roundRows } = await pool.query('SELECT * FROM shift_rounds WHERE lead_id = $1', [leadId]);
  const round = roundRows[0] && roundRows[0].status === 'active' ? roundRows[0] : null;
  const perRole = [];
  for (const role of roles) {
    const people = await rolePool(role);
    const count = t => people.filter(p => p.rank === t).length;
    const needed = slots.filter(s => s.role === role).reduce((a, s) => a + Number(s.needed || 0), 0);
    const named = slots.filter(s => s.role === role).reduce((a, s) => a + (Array.isArray(s.people) ? s.people.length : 0), 0);
    perRole.push({ role, needed, named, A: count('A'), B: count('B'), C: count('C'), X: count('X'),
      unranked: people.filter(p => !(p.shift_ranks || {})[role]).length });
  }
  const sample = slots.length && lead ? offerText(lead, slots[0].role,
    slots.filter(s => s.role === slots[0].role).map((s, i) => ({ ...s, id: i })), { name: 'דנה' }) : '';
  // Named workers: who gets a personal offer (new ones only — not those already asked or on the shift)
  const personal = [];
  const ids = [...new Set(slots.flatMap(s => (s.people || []).map(p => Number(p.id ?? p))).filter(Boolean))];
  if (ids.length) {
    const { rows: sup } = await pool.query('SELECT id, name, phone, category FROM suppliers WHERE id = ANY($1::int[])', [ids]);
    const { rows: have } = await pool.query(
      `SELECT supplier_id, status, reserved_slot_id FROM shift_offers WHERE lead_id = $1 AND supplier_id = ANY($2::int[])`, [leadId, ids]);
    for (const s of slots) for (const p of s.people || []) {
      const id = Number(p.id ?? p), su = sup.find(x => x.id === id);
      if (!su) continue;
      const h = have.find(x => x.supplier_id === id && (x.status === 'accepted' || (x.status === 'sent' && s.id && x.reserved_slot_id === s.id)));
      personal.push({ id, name: su.name, category: su.category, role: s.role, start_time: s.start_time, end_time: s.end_time,
        already: h ? h.status : null, noPhone: !su.phone });
    }
  }
  return { perRole, personal, sample, waveGaps: WAVE_GAP_HOURS, roundActive: !!round, currentWave: round?.wave || null };
}

// ---- AI: free text → slots ----------------------------------------------------------------
async function parseRequest({ leadId, text, current = [] }) {
  const lead = await getLead(leadId);
  const { rows: cats } = await pool.query('SELECT name FROM supplier_categories ORDER BY sort_order, name');
  const roleNames = cats.map(c => c.name);
  const { openai } = require('./openaiClient');
  const sys = [
    'אתה עוזר לבנות סידור עבודה לאירוע באולם אירועים. המשתמש כותב בשפה חופשית כמה עובדים הוא צריך ובאילו שעות.',
    `התפקידים האפשריים (שם הקטגוריה בדיוק כך): ${roleNames.join(', ')}. "מלצר/מלצרית" = "מלצרים", "ברמן/ברמנית" = "ברמנים".`,
    'החזר JSON בלבד במבנה:',
    '{"slots":[{"role":"<שם קטגוריה>","start":"HH:MM","end":"HH:MM","count":<מספר>,"people":["<שם עובד שהמשתמש ביקש במפורש למשמרת הזו>"]}],"stated_totals":{"<role>":<סה"כ שהמשתמש ציין במפורש לתפקיד, רק אם ציין>},"questions":["<שאלה קצרה על מה שלא ברור>"],"summary":"<משפט קצר בעברית>"}',
    'כללים: "00" או "24" = 00:00 (חצות). שעה בלי דקות = :00. "15 עד 22" = 15:00–22:00.',
    'אם המשתמש מתקן או מוסיף לסידור הקיים — החזר את הסידור המלא אחרי התיקון.',
    'אל תמציא שעות או כמויות. אם חסר משהו — השאר אותו בחוץ ושאל ב-questions.',
    'עובדים בשם: אם המשתמש מבקש אדם מסוים ("אחת מהן אלף", "שומר תסגור את סתיו", "ושדנה תבוא") — כתוב את השם כפי שנכתב ב-people של השורה המתאימה. count הוא סך כל האנשים בשורה, כולל אלה שבשם ("3 מלצרים, אחת מהן אלף" = count 3, people ["אלף"]). אדם בשם בלי כמות = count 1. אל תמציא שמות. אם לא ברור לאיזו משמרת האדם שייך — שאל ב-questions.',
    'אם יש תפקיד וכמות או שם אבל חסרות שעות — החזר את השורה עם start ו-end ריקים ושאל על השעות.',
  ].join('\n');
  const user = [
    lead ? `האירוע: ${lead.event_name || lead.name || ''}, ${dateStr(lead.event_date) || 'תאריך לא ידוע'}${lead.event_time ? `, ${lead.event_time}` : ''}` : '',
    current.length ? `הסידור הנוכחי: ${JSON.stringify(current.map(s => ({ role: s.role, start: s.start_time, end: s.end_time, count: s.needed, people: (s.people || []).map(p => p.name).filter(Boolean) })))}` : '',
    `הבקשה: ${text}`,
  ].filter(Boolean).join('\n');
  const res = await openai('shift-scheduler').chat.completions.create({
    model: AI_MODEL, temperature: 0, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
  });
  let out = {};
  try { out = JSON.parse(res.choices[0].message.content || '{}'); } catch {}
  const warnings = [];
  const slots = [];
  const picks = []; // names the assistant is not sure about — the manager chooses from the suppliers
  for (const s of Array.isArray(out.slots) ? out.slots : []) {
    const role = roleNames.includes(s.role) ? s.role : null;
    const start = normTime(s.start), end = normTime(s.end);
    const names = [...new Set((Array.isArray(s.people) ? s.people : []).map(n => String(n || '').trim()).filter(Boolean))];
    const count = Math.max(parseInt(s.count, 10) || 0, names.length);
    if (!role) { warnings.push(`לא הבנתי איזה תפקיד: "${s.role}"`); continue; }
    if (!(count > 0)) { warnings.push(`חסרה כמות ל${role}`); continue; }
    if (!start || !end) warnings.push(`חסרות שעות ל${role} — מלא אותן בשורה למטה`);
    const slot = { role, start_time: start || '', end_time: end || '', needed: count, people: [] };
    slots.push(slot);
    for (const name of names) {
      const r = await resolveName(role, name);
      if (r.status === 'ok') {
        if (r.supplier.noPhone) warnings.push(`ל${r.supplier.name} אין טלפון בכרטיס הספק, אי אפשר לשלוח לו הודעה`);
        else if (!slot.people.some(p => p.id === r.supplier.id)) slot.people.push({ id: r.supplier.id, name: r.supplier.name });
      } else if (r.status === 'ambiguous') {
        picks.push({ slot: slots.length - 1, name, role, kind: 'ambiguous', options: r.options });
      } else if (r.status === 'other') {
        picks.push({ slot: slots.length - 1, name, role, kind: 'other', options: r.options });
      } else {
        warnings.push(`לא מצאתי "${name}" בספקים. אפשר להוסיף אותו במסך הספקים ואז לבחור אותו בשורה`);
      }
    }
  }
  // The arithmetic is checked here, not trusted to the model: "7 waiters: 5 … and 3 …" → 8.
  for (const [role, total] of Object.entries(out.stated_totals || {})) {
    const sum = slots.filter(s => s.role === role).reduce((a, s) => a + s.needed, 0);
    const t = parseInt(total, 10);
    if (t > 0 && sum && sum !== t) {
      const parts = slots.filter(s => s.role === role).map(s => s.needed).join('+');
      warnings.push(`כתבת ${t} ${role}, אבל ${parts} = ${sum}. כמה צריך בסוף?`);
    }
  }
  return { slots, picks, warnings, questions: Array.isArray(out.questions) ? out.questions.slice(0, 4) : [], summary: out.summary || '' };
}

// ---- approve: save slots + start / extend the round --------------------------------------
async function approve({ leadId, slots, userId }) {
  const clean = [];
  for (const s of slots || []) {
    const start = normTime(s.start_time), end = normTime(s.end_time), needed = parseInt(s.needed, 10);
    if (!s.role || !(needed > 0)) throw new Error('שורה לא תקינה בסידור');
    if (!start || !end) throw new Error(`חסרות שעות ל${s.role}`);
    const people = [...new Set((Array.isArray(s.people) ? s.people : []).map(p => Number(p?.id ?? p)).filter(n => n > 0))];
    if (people.length > needed) throw new Error(`ב${s.role} ${start}–${end} יש יותר שמות (${people.length}) ממקומות (${needed})`);
    clean.push({ id: s.id ? Number(s.id) : null, role: String(s.role), start, end, needed, people });
  }
  if (!clean.length) throw new Error('הסידור ריק');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await getSlots(leadId, client);
    const keep = new Set(clean.filter(s => s.id).map(s => s.id));
    for (const ex of existing) {
      if (keep.has(ex.id)) continue;
      if (ex.filled > 0) throw new Error(`אי אפשר למחוק משמרת ${ex.role} ${range(ex)} — כבר שובצו בה עובדים. בטל קודם את השיבוץ.`);
      await client.query('DELETE FROM shift_slots WHERE id = $1', [ex.id]);
    }
    for (const s of clean) {
      const ex = s.id && existing.find(e => e.id === s.id);
      if (ex) {
        if (s.needed < ex.filled) throw new Error(`במשמרת ${ex.role} ${range(ex)} כבר שובצו ${ex.filled} — אי אפשר להוריד ל-${s.needed}`);
        await client.query('UPDATE shift_slots SET needed = $1, start_time = $2, end_time = $3 WHERE id = $4 AND lead_id = $5',
          [s.needed, ex.filled ? ex.start_time : s.start, ex.filled ? ex.end_time : s.end, s.id, leadId]);
        // a name removed from the row: his place is no longer held (his offer stays, as a regular one)
        await client.query(
          `UPDATE shift_offers SET reserved_slot_id = NULL, nag_at = NULL WHERE reserved_slot_id = $1 AND status = 'sent' AND NOT (supplier_id = ANY($2::int[]))`,
          [s.id, s.people]);
      } else {
        const { rows: [ins] } = await client.query('INSERT INTO shift_slots (lead_id, role, start_time, end_time, needed, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
          [leadId, s.role, s.start, s.end, s.needed, userId || null]);
        s.id = ins.id;
      }
    }
    const { rows: rr } = await client.query('SELECT * FROM shift_rounds WHERE lead_id = $1 FOR UPDATE', [leadId]);
    let tiers;
    if (!rr.length || rr[0].status !== 'active') {
      await client.query(
        `INSERT INTO shift_rounds (lead_id, status, wave, wave_sent_at, next_wave_at, started_by, started_at, updated_at)
         VALUES ($1, 'active', 'A', NOW(), NOW() + INTERVAL '${WAVE_GAP_HOURS.A} hours', $2, NOW(), NOW())
         ON CONFLICT (lead_id) DO UPDATE SET status = 'active', wave = 'A', wave_sent_at = NOW(),
           next_wave_at = NOW() + INTERVAL '${WAVE_GAP_HOURS.A} hours', started_by = $2, started_at = NOW(), updated_at = NOW()`,
        [leadId, userId || null]);
      tiers = ['A'];
    } else {
      tiers = TIERS.slice(0, TIERS.indexOf(rr[0].wave) + 1); // new slots go to everyone already reached
    }
    await client.query('COMMIT');
    // Named workers first (their places must be held before the wave counts what is open)
    let personal = 0;
    const lead = await getLead(leadId);
    for (const s of clean) {
      if (!s.people.length) continue;
      const { rows: sup } = await pool.query(`SELECT id, name, phone FROM suppliers WHERE id = ANY($1::int[]) AND phone IS NOT NULL AND phone <> ''`, [s.people]);
      const { rows: have } = await pool.query(
        `SELECT supplier_id FROM shift_offers WHERE lead_id = $1 AND supplier_id = ANY($2::int[])
            AND (status = 'accepted' OR (status = 'sent' AND reserved_slot_id = $3))`, [leadId, s.people, s.id]);
      const skip = new Set(have.map(h => h.supplier_id));
      const { rows: [slot] } = await pool.query('SELECT * FROM shift_slots WHERE id = $1', [s.id]);
      for (const su of sup) {
        if (skip.has(su.id)) continue;
        if (await sendPersonal(lead, slot, su)) personal++;
      }
    }
    const sent = await sendWave(leadId, tiers);
    await syncChecklist(leadId);
    return { sent: sent + personal, personal, tiers };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

// ---- supplier deal on the event (Phase 139 link) -----------------------------------------
async function linkDeal(offer, slot) {
  const { rows } = await pool.query('SELECT hourly_wage FROM suppliers WHERE id = $1', [offer.supplier_id]);
  const wage = rows[0]?.hourly_wage != null ? Number(rows[0].hourly_wage) : null;
  const hours = shiftHours(slot.start_time, slot.end_time);
  const amount = wage != null ? Math.round(hours * wage * 100) / 100 : null;
  const notes = `משמרת ${roleWork(slot.role)} ${range(slot)} · ${hours} שע'${wage != null ? ` × ₪${wage}` : ''}`;
  await pool.query(
    `INSERT INTO lead_suppliers (lead_id, supplier_id, amount, deal_notes, deal_updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (lead_id, supplier_id) DO UPDATE
       SET amount = EXCLUDED.amount, deal_notes = EXCLUDED.deal_notes, deal_updated_at = NOW()
       WHERE NOT lead_suppliers.paid AND (lead_suppliers.amount IS NULL OR lead_suppliers.deal_notes LIKE 'משמרת %')`,
    [offer.lead_id, offer.supplier_id, amount, notes]);
}
async function unlinkDeal(offer) {
  await pool.query(
    `DELETE FROM lead_suppliers WHERE lead_id = $1 AND supplier_id = $2 AND NOT paid AND deal_notes LIKE 'משמרת %'
       AND NOT EXISTS (SELECT 1 FROM shift_offers o WHERE o.lead_id = $1 AND o.supplier_id = $2 AND o.status = 'accepted')`,
    [offer.lead_id, offer.supplier_id]);
}

// "מלצרים סגורים" etc. in the production checklist follow the board: ticked automatically when the
// role is full, and unticked again only if the system ticked it (checked_by is NULL).
async function syncChecklist(leadId) {
  try {
    const slots = await getSlots(leadId);
    for (const [role, item] of Object.entries(CHECKLIST_ITEM)) {
      const rs = slots.filter(s => s.role === role);
      if (!rs.length) continue;
      const full = rs.every(s => s.filled >= s.needed);
      if (full) {
        await pool.query(
          `INSERT INTO production_checklist (lead_id, item_key, checked_at, checked_by) VALUES ($1, $2, NOW(), NULL)
           ON CONFLICT (lead_id, item_key) DO UPDATE SET checked_at = COALESCE(production_checklist.checked_at, NOW())`,
          [leadId, item]);
      } else {
        await pool.query(
          `UPDATE production_checklist SET checked_at = NULL WHERE lead_id = $1 AND item_key = $2 AND checked_by IS NULL`,
          [leadId, item]);
      }
    }
  } catch (e) { console.error('[Shifts] checklist sync failed:', e.message); }
}

// ---- answers ----------------------------------------------------------------------------
async function getOffer(where, param) {
  const { rows } = await pool.query(
    `SELECT o.*, s.name AS supplier_name, s.phone AS supplier_phone FROM shift_offers o JOIN suppliers s ON s.id = o.supplier_id WHERE ${where}`, [param]);
  return rows[0] || null;
}

// First come, first served. Returns { ok, message } (message = what the worker was told).
async function take(offerId, slotId, source = 'button') {
  const offer = await getOffer('o.id = $1', offerId);
  if (!offer) return { ok: false, message: 'ההצעה לא נמצאה.' };
  const lead = await getLead(offer.lead_id);
  const client = await pool.connect();
  let result, filledRole = false, slot;
  try {
    await client.query('BEGIN');
    const { rows: sl } = await client.query('SELECT * FROM shift_slots WHERE id = $1 AND lead_id = $2 AND role = $3 FOR UPDATE', [slotId, offer.lead_id, offer.role]);
    slot = sl[0];
    const { rows: mine } = await client.query(
      `SELECT o.id, s.start_time, s.end_time, o.role FROM shift_offers o JOIN shift_slots s ON s.id = o.slot_id
        WHERE o.lead_id = $1 AND o.supplier_id = $2 AND o.status = 'accepted'`, [offer.lead_id, offer.supplier_id]);
    if (mine.length) {
      result = { ok: true, already: true, message: `כבר שוריין לך ${roleWork(mine[0].role)} ${range(mine[0])} 🙂` };
    } else if (!slot) {
      result = { ok: false, message: 'המשמרת הזו כבר לא קיימת. תודה!' };
    } else {
      // taken places + places held for OTHER named workers
      const { rows: [{ n }] } = await client.query(
        `SELECT COUNT(*)::int AS n FROM shift_offers
          WHERE (slot_id = $1 AND status = 'accepted') OR (reserved_slot_id = $1 AND status = 'sent' AND id <> $2)`, [slot.id, offer.id]);
      if (n >= slot.needed) {
        result = { ok: false, full: true };
      } else {
        await client.query(
          `UPDATE shift_offers SET status = 'accepted', slot_id = $2, responded_at = NOW(), cancelled_at = NULL, reserved_slot_id = NULL WHERE id = $1`, [offer.id, slot.id]);
        await client.query(`DELETE FROM shift_alerts WHERE offer_id = $1 AND kind = 'waiting'`, [offer.id]);
        result = { ok: true };
        const { rows: openLeft } = await client.query(
          `SELECT 1 FROM shift_slots s WHERE s.lead_id = $1 AND s.role = $2
             AND s.needed > (SELECT COUNT(*) FROM shift_offers o WHERE (o.slot_id = s.id AND o.status = 'accepted')
                                OR (o.reserved_slot_id = s.id AND o.status = 'sent')) LIMIT 1`,
          [offer.lead_id, offer.role]);
        filledRole = !openLeft.length;
      }
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }

  if (result.ok && !result.already) {
    await linkDeal(offer, slot);
    const text = confirmText(lead, slot);
    const fb = `${text}\nלביטול: ${baseUrl()}/api/shifts/o/${offer.token}`;
    await sendButtons(offer.supplier_phone, text, [{ id: `shf_${offer.id}_cancel`, text: '❌ צריך לבטל' }], fb).catch(() => {});
    await logToSupplier(offer.supplier_id, `${text}\n[❌ צריך לבטל]`);
    if (filledRole) await closeRole(offer.lead_id, offer.role);
    await syncChecklist(offer.lead_id);
    return { ok: true, message: `שוריין לך ${range(slot)} ✅` };
  }
  if (result.full) {
    const open = openSlotsOf(await getSlots(offer.lead_id), offer.role, offer.reserved_slot_id);
    if (open.length) {
      const body = `המשמרת ${range(slot)} כבר התמלאה, אבל עדיין פנוי:\n${open.slice(0, 2).map(range).join('\n')}`;
      const fb = `המשמרת ${range(slot)} כבר התמלאה, אבל עדיין פנוי:\n${open.map(range).join('\n')}\nלבחירה: ${baseUrl()}/api/shifts/o/${offer.token}`;
      if (source === 'button' || source === 'text') {
        await sendButtons(offer.supplier_phone, body, offerButtons(offer.id, open.slice(0, 2)), fb).catch(() => {});
        await logToSupplier(offer.supplier_id, fb);
      }
      return { ok: false, message: `${range(slot)} כבר התמלאה. עדיין פנוי: ${open.map(range).join(', ')}` };
    }
    await pool.query(`UPDATE shift_offers SET status = 'closed', responded_at = NOW() WHERE id = $1 AND status = 'sent'`, [offer.id]);
    const msg = 'תודה! המשמרת כבר התמלאה 🙏 נעדכן אותך בפעם הבאה.';
    if (source === 'button' || source === 'text') { await sendText(offer.supplier_phone, msg).catch(() => {}); await logToSupplier(offer.supplier_id, msg); }
    return { ok: false, message: source === 'manual' ? 'המשמרת כבר מלאה' : msg };
  }
  if (result.message && (source === 'button' || source === 'text')) {
    await sendText(offer.supplier_phone, result.message).catch(() => {});
    await logToSupplier(offer.supplier_id, result.message);
  }
  return result;
}

async function decline(offerId, source = 'button') {
  const offer = await getOffer('o.id = $1', offerId);
  if (!offer || !['sent', 'closed'].includes(offer.status)) return { ok: false, message: 'תודה!' };
  await pool.query(`UPDATE shift_offers SET status = 'declined', responded_at = NOW(), reserved_slot_id = NULL WHERE id = $1`, [offer.id]);
  await pool.query(`DELETE FROM shift_alerts WHERE offer_id = $1 AND kind = 'waiting'`, [offer.id]);
  const msg = 'תודה על העדכון 🙏 נעדכן אותך בפעם הבאה.';
  if (source !== 'link') { await sendText(offer.supplier_phone, msg).catch(() => {}); await logToSupplier(offer.supplier_id, msg); }
  // A named worker said no: tell the managers, and open his place to the others (ranks already reached).
  if (offer.reserved_slot_id && offer.status === 'sent') {
    try {
      const lead = await getLead(offer.lead_id);
      const { rows: [slot] } = await pool.query('SELECT * FROM shift_slots WHERE id = $1', [offer.reserved_slot_id]);
      const { rows: [round] } = await pool.query('SELECT wave, status FROM shift_rounds WHERE lead_id = $1', [offer.lead_id]);
      const tiers = round && TIERS.includes(round.wave) ? TIERS.slice(0, TIERS.indexOf(round.wave) + 1) : ['A'];
      const resent = round?.status === 'active' ? await sendWave(offer.lead_id, tiers, [offer.role]) : 0;
      await alertManagers(lead, offer.id, `${offer.supplier_name} לא יכול/ה`, [
        `ביקשת את ${offer.supplier_name} ל${roleWork(offer.role)}${slot ? ` ${range(slot)}` : ''} והתשובה: לא מתאים.`,
        `${lead.event_name || lead.name || 'אירוע'} · ${fmtDay(dateStr(lead.event_date))}`,
        resent ? `המקום נפתח ונשלח ל-${resent} ${offer.role} לפי הדירוג.` : 'המקום נפתח לשאר העובדים לפי הדירוג.',
      ].join('\n'));
    } catch (e) { console.error('[Shifts] named decline follow-up failed:', e.message); }
  }
  return { ok: true, message: msg };
}

async function confirmComing(offerId) {
  const offer = await getOffer('o.id = $1', offerId);
  if (!offer || offer.status !== 'accepted') return { ok: false, message: 'תודה!' };
  await pool.query('UPDATE shift_offers SET confirmed_at = NOW() WHERE id = $1', [offer.id]);
  return { ok: true, message: 'מעולה, נתראה 🙂' };
}

// Everyone still waiting on a role that just filled up hears it's full.
async function closeRole(leadId, role) {
  const { rows } = await pool.query(
    `UPDATE shift_offers o SET status = 'closed' FROM suppliers s
      WHERE o.supplier_id = s.id AND o.lead_id = $1 AND o.role = $2 AND o.status = 'sent' AND o.reserved_slot_id IS NULL
      RETURNING o.supplier_id, s.phone`, [leadId, role]);
  const msg = 'תודה! המשמרת כבר התמלאה 🙏 נעדכן אותך בפעם הבאה.';
  for (const r of rows) { await sendText(r.phone, msg).catch(() => {}); await logToSupplier(r.supplier_id, msg); }
}

// Cancel an accepted shift. by: 'worker' (urgent alert to the managers) | 'manager'.
async function cancel(offerId, { by = 'worker', userId = null, source = 'button' } = {}) {
  const offer = await getOffer('o.id = $1', offerId);
  if (!offer || offer.status !== 'accepted') return { ok: false, message: 'לא נמצא שיבוץ פעיל.' };
  const { rows: sl } = await pool.query('SELECT * FROM shift_slots WHERE id = $1', [offer.slot_id]);
  const slot = sl[0];
  await pool.query(`UPDATE shift_offers SET status = 'cancelled', cancelled_at = NOW() WHERE id = $1`, [offer.id]);
  await unlinkDeal(offer);
  const lead = await getLead(offer.lead_id);

  const toWorker = by === 'worker' ? 'קיבלנו, הביטול נרשם. תודה שעדכנת 🙏'
    : `עדכון: המשמרת שלך ב${biz().name} ב${fmtDay(dateStr(lead.event_date))}${slot ? ` (${range(slot)})` : ''} בוטלה. תודה!`;
  if (source !== 'link' || by !== 'worker') { await sendText(offer.supplier_phone, toWorker).catch(() => {}); }
  await logToSupplier(offer.supplier_id, toWorker);

  // Reopen at once to every other worker of the role — all ranks — unless the event is over.
  const today = ilParts().date;
  const ds = dateStr(lead.event_date);
  let resent = 0;
  if (!ds || ds >= today) {
    await pool.query(`INSERT INTO shift_rounds (lead_id, status, wave) VALUES ($1, 'active', 'C')
                      ON CONFLICT (lead_id) DO UPDATE SET status = 'active', updated_at = NOW()`, [offer.lead_id]);
    resent = await sendWave(offer.lead_id, ['A', 'B', 'C'], [offer.role], 'ALL');
  }
  await syncChecklist(offer.lead_id);

  if (by === 'worker') {
    const slots = await getSlots(offer.lead_id);
    const missing = slots.filter(s => s.role === offer.role).reduce((a, s) => a + Math.max(0, s.needed - s.filled), 0);
    const title = `דחוף! ${roleOne(offer.role)} ביטל`;
    const body = [
      `${offer.supplier_name} ביטל משמרת${slot ? ` ${range(slot)}` : ''}`,
      `${lead.event_name || lead.name || 'אירוע'} · ${fmtDay(ds)}`,
      resent ? `ההודעה כבר נשלחה מחדש ל-${resent} ${offer.role}. חסר עכשיו: ${missing}` : `חסר עכשיו: ${missing}`,
    ].join('\n');
    await pool.query(
      'INSERT INTO shift_alerts (lead_id, offer_id, title, body) VALUES ($1, $2, $3, $4) ', [offer.lead_id, offer.id, title, body]);
    const { rows: managers } = await pool.query(
      `SELECT DISTINCT phone FROM users
        WHERE NOT COALESCE(blocked, false) AND phone IS NOT NULL AND phone <> ''
          AND (roles && ARRAY['admin','manager']::text[] OR role = 'admin' OR id = $1)`, [lead.production_manager_id || 0]);
    const wa = `🚨 ${title}\n${body}\nלסידור: ${baseUrl()}/?lead=${offer.lead_id}`;
    for (const m of managers) await notifyStaff(m.phone, wa);
  }
  return { ok: true, message: toWorker };
}

// Manager gives up waiting for a named worker: the place is no longer held (his offer stays open as a
// regular one) and goes to the ranks the round already reached.
async function releaseHold(offerId) {
  const offer = await getOffer('o.id = $1', offerId);
  if (!offer || offer.status !== 'sent' || !offer.reserved_slot_id) return { ok: false, message: 'אין מקום שמור לשחרר' };
  await pool.query('UPDATE shift_offers SET reserved_slot_id = NULL, nag_at = NULL WHERE id = $1', [offer.id]);
  await pool.query(`DELETE FROM shift_alerts WHERE offer_id = $1 AND kind = 'waiting'`, [offer.id]);
  const { rows: [round] } = await pool.query('SELECT wave, status FROM shift_rounds WHERE lead_id = $1', [offer.lead_id]);
  const tiers = round && TIERS.includes(round.wave) ? TIERS.slice(0, TIERS.indexOf(round.wave) + 1) : ['A'];
  const sent = round?.status === 'active' ? await sendWave(offer.lead_id, tiers, [offer.role]) : 0;
  return { ok: true, sent };
}

// Manager puts someone on a slot by hand (he called them, they agreed).
async function assignManually({ leadId, slotId, supplierId }) {
  const { rows: sl } = await pool.query('SELECT * FROM shift_slots WHERE id = $1 AND lead_id = $2', [slotId, leadId]);
  if (!sl.length) throw new Error('המשמרת לא נמצאה');
  const slot = sl[0];
  const { rows } = await pool.query(
    `INSERT INTO shift_offers (lead_id, supplier_id, role, wave, token, status, manual, sent_at)
     VALUES ($1, $2, $3, 'M', $4, 'sent', true, NOW())
     ON CONFLICT (lead_id, supplier_id, role) DO UPDATE SET status = CASE WHEN shift_offers.status = 'accepted' THEN 'accepted' ELSE 'sent' END, manual = true
     RETURNING id`, [leadId, supplierId, slot.role, newToken()]);
  const r = await take(rows[0].id, slot.id, 'manual');
  if (!r.ok) throw new Error(r.message || 'המשמרת מלאה');
  return r;
}

// Inbound plain text from a supplier (the webhook already logged it on his card).
async function handleSupplierText(supplierId, text) {
  const t = String(text || '').trim();
  if (!t) return false;
  const today = ilParts().date;
  const { rows } = await pool.query(
    `SELECT o.* FROM shift_offers o JOIN leads l ON l.id = o.lead_id
      WHERE o.supplier_id = $1 AND o.status IN ('sent', 'accepted') AND (l.event_date IS NULL OR l.event_date >= $2::date)
      ORDER BY o.sent_at DESC LIMIT 1`, [supplierId, today]);
  const offer = rows[0];
  if (!offer) return false;
  const no = /^(לא|לא יכול|לא יכולה|לא מתאים|לא אוכל|לא מסתדר)(?=$|[\s.,!])/.test(t);
  const yes = /^(כן|מאשר|מאשרת|יכול|יכולה|אני בא|אני באה|סגור|מתאים)(?=$|[\s.,!])/.test(t);
  const cancelWord = /(מבטל|מבטלת|לא מגיע|לא מגיעה|לא אוכל להגיע|לא אגיע|לא אוכל לבוא|צריך לבטל|צריכה לבטל)/.test(t);
  if (offer.status === 'accepted') {
    if (cancelWord) { await cancel(offer.id, { by: 'worker', source: 'text' }); return true; }
    if (yes && offer.reminder_sent_at) { await confirmComing(offer.id); return true; }
  } else if (offer.status === 'sent') {
    if (no) { await decline(offer.id, 'text'); return true; }
    if (yes) {
      if (offer.reserved_slot_id) { await take(offer.id, offer.reserved_slot_id, 'text'); return true; }
      const open = openSlotsOf(await getSlots(offer.lead_id), offer.role);
      if (open.length === 1) { await take(offer.id, open[0].id, 'text'); return true; }
    }
  }
  await pool.query('UPDATE shift_offers SET last_reply = $2 WHERE id = $1', [offer.id, t.slice(0, 500)]);
  return false;
}

// Button ids: shf_<offerId>_<slotId> | shf_<offerId>_no | shf_<offerId>_cancel | shf_<offerId>_yes
async function handleButton(buttonId, senderPhone) {
  const m = /^shf_(\d+)_(\d+|no|cancel|yes)$/.exec(buttonId || '');
  if (!m) return false;
  const offer = await getOffer('o.id = $1', Number(m[1]));
  if (!offer) return true;
  if (normalizePhone(offer.supplier_phone) !== normalizePhone(senderPhone)) {
    console.warn(`[Shifts] button ${buttonId} from ${senderPhone} does not match offer phone — ignored`);
    return true;
  }
  const what = m[2];
  await logToSupplier(offer.supplier_id, `[לחץ: ${what === 'no' ? 'לא מתאים לי' : what === 'cancel' ? 'לא מגיע/ה (ביטול)' : what === 'yes' ? 'מאשר/ת שאני מגיע/ה' : 'מאשר/ת'}]`, 'inbound');
  if (what === 'no') await decline(offer.id, 'button');
  else if (what === 'cancel') await cancel(offer.id, { by: 'worker', source: 'button' });
  else if (what === 'yes') {
    const r = await confirmComing(offer.id);
    await sendText(offer.supplier_phone, r.message).catch(() => {});
  } else await take(offer.id, Number(what), 'button');
  return true;
}

// ---- tick: next waves + day-before reminders ----------------------------------------------
async function runShiftTick() {
  try {
    const { date: today, hour } = ilParts();
    const night = hour >= QUIET_FROM || hour < QUIET_TO;
    const { rows: rounds } = await pool.query(
      `SELECT r.*, l.event_date FROM shift_rounds r JOIN leads l ON l.id = r.lead_id WHERE r.status = 'active'`);
    for (const r of rounds) {
      const ds = dateStr(r.event_date);
      if (ds && ds < today) { await pool.query(`UPDATE shift_rounds SET status = 'done', updated_at = NOW() WHERE lead_id = $1`, [r.lead_id]); continue; }
      if (night || !r.next_wave_at || new Date(r.next_wave_at) > new Date() || r.wave === 'C') continue;
      const slots = await getSlots(r.lead_id);
      if (!slots.some(s => s.filled + s.held < s.needed)) continue; // full — wait, a cancellation may reopen
      const next = r.wave === 'A' ? 'B' : 'C';
      const gap = WAVE_GAP_HOURS[next];
      await pool.query(
        `UPDATE shift_rounds SET wave = $2, wave_sent_at = NOW(), next_wave_at = ${gap ? `NOW() + INTERVAL '${gap} hours'` : 'NULL'}, updated_at = NOW() WHERE lead_id = $1`,
        [r.lead_id, next]);
      const n = await sendWave(r.lead_id, [next]);
      console.log(`[Shifts] lead ${r.lead_id}: wave ${next} → ${n} workers`);
    }

    // Named workers who still haven't answered → nag the managers (gaps get shorter each time).
    if (!night) {
      const { rows: waitingOffers } = await pool.query(
        `SELECT o.*, s.name AS supplier_name, sl.start_time, sl.end_time
           FROM shift_offers o JOIN suppliers s ON s.id = o.supplier_id JOIN shift_slots sl ON sl.id = o.reserved_slot_id
           JOIN leads l ON l.id = o.lead_id
          WHERE o.status = 'sent' AND o.reserved_slot_id IS NOT NULL AND o.nag_at IS NOT NULL AND o.nag_at <= NOW()
            AND (l.event_date IS NULL OR l.event_date >= $1::date)`, [today]);
      for (const o of waitingOffers) {
        const n = o.nag_count + 1;
        const claim = await pool.query(
          `UPDATE shift_offers SET nag_count = $2, nag_at = NOW() + INTERVAL '${nagGap(n)} hours' WHERE id = $1 AND nag_count = $3 RETURNING id`,
          [o.id, n, o.nag_count]);
        if (!claim.rows.length) continue;
        const lead = await getLead(o.lead_id);
        const hrs = Math.max(1, Math.round((Date.now() - new Date(o.sent_at).getTime()) / 3600000));
        await pool.query(`DELETE FROM shift_alerts WHERE offer_id = $1 AND kind = 'waiting'`, [o.id]);
        await alertManagers(lead, o.id, `${o.supplier_name} עדיין לא ענה/תה${n > 1 ? ` (תזכורת ${n})` : ''}`, [
          `ביקשת את ${o.supplier_name} ל${roleWork(o.role)} ${range(o)} ועברו ${hrs} שעות בלי תשובה.`,
          `${lead.event_name || lead.name || 'אירוע'} · ${fmtDay(dateStr(lead.event_date))}`,
          `המקום עדיין שמור. אפשר להתקשר, או לשחרר את המקום לשאר העובדים. תזכורת הבאה בעוד ${nagGap(n)} שע'.`,
        ].join('\n'), 'waiting');
      }
    }

    // Day before at 12:00 (or later that day): reminder with "coming" / "can't come".
    if (hour >= REMINDER_HOUR && !night) {
      const tomorrow = addDays(today, 1);
      const { rows } = await pool.query(
        `SELECT o.*, s.name AS supplier_name, s.phone AS supplier_phone, sl.start_time, sl.end_time, sl.role AS slot_role
           FROM shift_offers o JOIN suppliers s ON s.id = o.supplier_id JOIN shift_slots sl ON sl.id = o.slot_id
           JOIN leads l ON l.id = o.lead_id
          WHERE o.status = 'accepted' AND o.reminder_sent_at IS NULL AND l.event_date = $1::date`, [tomorrow]);
      for (const o of rows) {
        const claim = await pool.query('UPDATE shift_offers SET reminder_sent_at = NOW() WHERE id = $1 AND reminder_sent_at IS NULL RETURNING id', [o.id]);
        if (!claim.rows.length) continue;
        const body = `היי ${firstName(o.supplier_name)} 🙂\nתזכורת: מחר ${roleWork(o.slot_role)} ב${biz().name}, ${range(o)}.${biz().venueAddress ? `\n📍 ${biz().venueAddress}` : ''}\nמאשר/ת הגעה?\n\nחשוב: מי שמאשר ולא מגיע, האמינות שלו אצלנו יורדת וזה משפיע על המשמרות הבאות.`;
        const fb = `${body}\nלאישור או ביטול: ${baseUrl()}/api/shifts/o/${o.token}`;
        await sendButtons(o.supplier_phone, body, [
          { id: `shf_${o.id}_yes`, text: '✅ מאשר/ת שאני מגיע/ה' },
          { id: `shf_${o.id}_cancel`, text: '❌ לא מגיע/ה' },
        ], fb).catch(() => {});
        await logToSupplier(o.supplier_id, `${body}\n[✅ מאשר/ת שאני מגיע/ה] [❌ לא מגיע/ה]`);
      }
    }
  } catch (e) { console.error('[Shifts] tick error:', e.message); }
}

// ---- board for the production card -------------------------------------------------------
async function getBoard(leadId, { withMoney = false } = {}) {
  const slots = await getSlots(leadId);
  const { rows: roundRows } = await pool.query('SELECT * FROM shift_rounds WHERE lead_id = $1', [leadId]);
  const { rows: offers } = await pool.query(
    `SELECT o.id, o.supplier_id, o.role, o.wave, o.status, o.slot_id, o.manual, o.sent_at, o.responded_at,
            o.confirmed_at, o.cancelled_at, o.reminder_sent_at, o.last_reply, o.reserved_slot_id,
            s.name, s.phone, s.shift_ranks${withMoney ? ', s.hourly_wage' : ''}
       FROM shift_offers o JOIN suppliers s ON s.id = o.supplier_id
      WHERE o.lead_id = $1 ORDER BY o.responded_at NULLS LAST, o.sent_at`, [leadId]);
  const out = offers.map(o => ({ ...o, rank: rankOf(o, o.role), shift_ranks: undefined }));
  let cost = null;
  if (withMoney) {
    cost = 0;
    for (const o of out) {
      if (o.status !== 'accepted') continue;
      const sl = slots.find(s => s.id === o.slot_id);
      if (sl && o.hourly_wage != null) cost += shiftHours(sl.start_time, sl.end_time) * Number(o.hourly_wage);
    }
    cost = Math.round(cost);
  }
  const roles = [...new Set(slots.map(s => s.role))];
  const pools = {};
  for (const role of roles) {
    pools[role] = (await rolePool(role)).map(p => ({ id: p.id, name: p.name, rank: p.rank, unranked: !(p.shift_ranks || {})[role] }));
  }
  return { round: roundRows[0] || null, slots: slots.map(s => ({ ...s, hours: shiftHours(s.start_time, s.end_time) })), offers: out, cost, pools, waveGaps: WAVE_GAP_HOURS };
}

module.exports = {
  releaseHold, NAG_GAPS_HOURS,
  MIGRATION, parseRequest, buildPlan, approve, getBoard, take, decline, cancel, confirmComing,
  assignManually, handleButton, handleSupplierText, runShiftTick, shiftHours, normTime, range,
};
