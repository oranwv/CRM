// Phase 164 — every time a lead arrives through an automatic channel (Call Event, the website
// forms, Telekol, the daily mail check) the arrival is written here, whether it opened a lead or
// landed on one that already existed. Two things read it:
//   • the lead list / card: "הגיע גם מ-Call Event · 22.11" next to the lead's own source
//   • the Call Event report in ניתוח: how many of the inquiries Oran pays for were already his
//     from another channel in the 60 days before (his rule, 1.12.2026).
// `prior_*` is what was known about that phone / email just before the arrival; NULL = nothing,
// i.e. a really new lead. An arrival never opens, changes or re-opens a lead.
const pool = require('../db/pool');
const { normalizePhone: toE164, findLeadByPhone, NORMALIZE_SQL } = require('../utils/phoneUtils');

const DUPLICATE_WINDOW_DAYS = 60;

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS lead_arrivals (
    id            SERIAL PRIMARY KEY,
    gmail_id      TEXT UNIQUE,
    source        TEXT NOT NULL,
    arrived_at    TIMESTAMPTZ NOT NULL,
    name          TEXT,
    phone         TEXT,          -- normalized (9725…)
    email         TEXT,
    lead_id       INT REFERENCES leads(id) ON DELETE SET NULL,
    prior_source  TEXT,
    prior_at      TIMESTAMPTZ,
    prior_lead_id INT,
    created_at    TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_lead_arrivals_lead   ON lead_arrivals(lead_id);
  CREATE INDEX IF NOT EXISTS idx_lead_arrivals_source ON lead_arrivals(source, arrived_at);
  CREATE INDEX IF NOT EXISTS idx_lead_arrivals_phone  ON lead_arrivals(phone);
`;

// One chip per other channel (its first arrival). Used inside "… FROM leads l".
const ALSO_SOURCES_SQL = `
  (SELECT json_agg(json_build_object('source', x.source, 'at', x.arrived_at) ORDER BY x.arrived_at)
     FROM (SELECT DISTINCT ON (a.source) a.source, a.arrived_at
             FROM lead_arrivals a WHERE a.lead_id = l.id AND a.source <> l.source
            ORDER BY a.source, a.arrived_at) x) AS also_sources`;

// What did we already have for this phone / email before `at`? A lead counts only if it existed
// 5 minutes before the email (the lead this very email opened is created a little after it).
async function findPrior({ source, at, phone, email, gmailId }) {
  if (!phone && !email) return null;
  const leadPhone = NORMALIZE_SQL.replace(/{col}/g, 'l.phone');
  const { rows } = await pool.query(
    `SELECT src, at, lead_id FROM (
       SELECT l.source AS src, l.created_at AS at, l.id AS lead_id FROM leads l
        WHERE l.created_at < $1::timestamptz - INTERVAL '5 minutes'
          AND (($2::text IS NOT NULL AND ${leadPhone} = $2) OR ($3::text IS NOT NULL AND LOWER(l.email) = $3))
       UNION ALL
       SELECT a.source, a.arrived_at, a.lead_id FROM lead_arrivals a
        WHERE a.arrived_at < $1::timestamptz AND a.gmail_id IS DISTINCT FROM $4
          AND (($2::text IS NOT NULL AND a.phone = $2) OR ($3::text IS NOT NULL AND a.email = $3))
     ) p ORDER BY at DESC`,
    [at.toISOString(), phone, email, gmailId || null]);
  if (!rows.length) return null;
  // inside the window prefer the other channel — that is the one the report is about
  const windowStart = at.getTime() - DUPLICATE_WINDOW_DAYS * 86400000;
  const other = rows.find(r => r.src !== source && new Date(r.at).getTime() >= windowStart);
  return other || rows[0];
}

async function recordArrival({ gmailId, source, ts, name, phone, email, leadId }) {
  if (!source || !ts) return null;
  const at = new Date(Number(ts));
  const p = phone ? toE164(String(phone)) : null;
  const e = email ? String(email).toLowerCase() : null;
  if (gmailId) {
    const seen = await pool.query('SELECT 1 FROM lead_arrivals WHERE gmail_id = $1', [gmailId]);
    if (seen.rows.length) return null;
  }
  const prior = await findPrior({ source, at, phone: p, email: e, gmailId });
  const { rows } = await pool.query(
    `INSERT INTO lead_arrivals (gmail_id, source, arrived_at, name, phone, email, lead_id, prior_source, prior_at, prior_lead_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (gmail_id) DO NOTHING RETURNING id`,
    [gmailId || null, source, at.toISOString(), name ? String(name).slice(0, 250) : null, p, e, leadId || null,
     prior?.src || null, prior ? new Date(prior.at).toISOString() : null, prior?.lead_id || null]);
  return rows[0] ? { id: rows[0].id, prior } : null;
}

// One time: the Call Event emails since April 2026, oldest first, so the report and the chips
// also cover the months before this feature. Reads Gmail; writes only lead_arrivals.
async function backfillCallEvent() {
  const KEY = 'lead_arrivals_backfill_callevent';
  const claim = await pool.query(`INSERT INTO settings (key, value) VALUES ($1, 'running') ON CONFLICT (key) DO NOTHING RETURNING key`, [KEY]);
  if (!claim.rows.length) return null;
  try {
    const { google } = require('googleapis');
    const gm = require('./gmailService');
    const gmail = google.gmail({ version: 'v1', auth: gm.getAuth() });
    const since = Math.floor(Date.UTC(2026, 2, 31, 21, 0, 0) / 1000);   // 1.4.2026 00:00 Israel time
    const ids = [];
    let pageToken = null;
    do {
      const res = await gmail.users.messages.list({ userId: 'me', q: `from:hafakot.co.il after:${since}`, maxResults: 100, ...(pageToken ? { pageToken } : {}) });
      ids.push(...(res.data.messages || []));
      pageToken = res.data.nextPageToken || null;
    } while (pageToken);
    const mails = [];
    for (const m of ids) mails.push((await gmail.users.messages.get({ userId: 'me', id: m.id, format: 'full' })).data);
    mails.sort((a, b) => Number(a.internalDate) - Number(b.internalDate));

    const out = { emails: mails.length, recorded: 0, unreadable: 0 };
    const hdr = (msg, n) => (msg.payload?.headers || []).find(h => h.name.toLowerCase() === n)?.value || '';
    for (const full of mails) {
      const parsed = gm.parseKnownSource(hdr(full, 'from'), hdr(full, 'subject'), gm.extractBody(full.payload || {}));
      const phone = parsed?.phone ? toE164(parsed.phone) : null;
      const email = gm.cleanEmail(parsed?.email);
      if (!parsed || parsed.source !== 'call_event' || (!phone && !email)) { out.unreadable++; continue; }
      let leadId = phone ? await findLeadByPhone(pool, phone) : null;
      if (!leadId && email) leadId = (await pool.query('SELECT id FROM leads WHERE LOWER(email) = $1 ORDER BY id LIMIT 1', [email])).rows[0]?.id || null;
      const r = await recordArrival({ gmailId: full.id, source: 'call_event', ts: full.internalDate, name: parsed.name, phone, email, leadId });
      if (r) out.recorded++;
    }
    await pool.query('UPDATE settings SET value = $2, updated_at = NOW() WHERE key = $1', [KEY, JSON.stringify(out)]);
    console.log('[Arrivals] Call Event backfill done:', JSON.stringify(out));
    return out;
  } catch (err) {
    console.error('[Arrivals] backfill failed, will retry on the next start:', err.message);
    await pool.query('DELETE FROM settings WHERE key = $1', [KEY]).catch(() => {});
    return null;
  }
}

// The monthly report for one source (month = 'YYYY-MM', Israel time).
async function monthlyReport(source, month) {
  const { rows: months } = await pool.query(
    `SELECT DISTINCT to_char(arrived_at AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM') AS m FROM lead_arrivals WHERE source = $1 ORDER BY m DESC`, [source]);
  const m = /^\d{4}-\d{2}$/.test(month || '') ? month
    : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()).slice(0, 7);
  const { rows } = await pool.query(
    `SELECT a.id, a.name, a.phone, a.arrived_at, a.prior_source, a.prior_at, a.lead_id, l.name AS lead_name,
            (a.prior_at IS NOT NULL AND a.arrived_at - a.prior_at <= ($3 || ' days')::interval) AS duplicate,
            CASE WHEN a.prior_at IS NOT NULL THEN FLOOR(EXTRACT(EPOCH FROM (a.arrived_at - a.prior_at)) / 86400)::int END AS days_before
       FROM lead_arrivals a LEFT JOIN leads l ON l.id = a.lead_id
      WHERE a.source = $1 AND to_char(a.arrived_at AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM') = $2
      ORDER BY a.arrived_at`, [source, m, String(DUPLICATE_WINDOW_DAYS)]);
  const duplicates = rows.filter(r => r.duplicate);
  return { month: m, months: months.map(x => x.m), window_days: DUPLICATE_WINDOW_DAYS,
           received: rows.length, fresh: rows.length - duplicates.length, duplicates: duplicates.length, list: duplicates };
}

module.exports = { MIGRATION, ALSO_SOURCES_SQL, DUPLICATE_WINDOW_DAYS, recordArrival, backfillCallEvent, monthlyReport };
