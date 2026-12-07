// Phase 227 — event guest check-in by NFC (Oran: "פיצ'ר לאישורי הגעה שהמשתמשים סורקים את ה-NFC ואז
// זה לוקח למסך שאומר להכניס שם מלא ומספר טלפון. אם יש רשימת מוזמנים שהועלתה לאירוע אז זה בודק בה,
// ואם אין הוא פשוט כותב את האדם ומכניס לסיכום של התאריך הזה באישורי הגעה").
//
// One sticker link for every event: https://<site>/checkin (PUBLIC page, no login). The guest
// types a full name and a phone number; the server files him under the EVENT DAY — today's date
// in Israel, where arrivals until 06:00 still belong to the evening before.
//   - an RSVP campaign dated that day has a guest list and his phone is on it → the guest is marked
//     arrived (rsvp_guests.arrived_at) and the check-in is linked to him            → 'on_list'
//   - a list exists that day but the phone is not on it → recorded anyway           → 'not_on_list'
//   - no list that day → recorded                                                   → 'recorded'
// A second tap by the same phone on the same day changes nothing. Staff read it in אישורי הגעה.
const router = require('express').Router();
const pool = require('../db/pool');
const requireAuth = require('../middleware/auth');
const { normalizePhone } = require('../utils/phoneUtils');

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS rsvp_checkins (
    id SERIAL PRIMARY KEY,
    event_day DATE NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    campaign_id INT REFERENCES rsvp_campaigns(id) ON DELETE SET NULL,
    guest_id INT REFERENCES rsvp_guests(id) ON DELETE SET NULL,
    list_existed BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (event_day, phone)
  );
  ALTER TABLE rsvp_guests ADD COLUMN IF NOT EXISTS arrived_at TIMESTAMPTZ;
`;

const EVENT_DAY = `((NOW() AT TIME ZONE 'Asia/Jerusalem') - INTERVAL '6 hours')::date`;
const G_PHONE = `CASE WHEN REGEXP_REPLACE(g.phone,'[^0-9]','','g') LIKE '972%' THEN REGEXP_REPLACE(g.phone,'[^0-9]','','g')
                      WHEN REGEXP_REPLACE(g.phone,'[^0-9]','','g') LIKE '0%' THEN '972' || SUBSTRING(REGEXP_REPLACE(g.phone,'[^0-9]','','g'), 2)
                      ELSE REGEXP_REPLACE(g.phone,'[^0-9]','','g') END`;

// A whole event arrives through one venue Wi-Fi address, so the limit per IP is generous.
const WINDOW = 15 * 60 * 1000, MAX = 400;
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  arr.push(now); hits.set(ip, arr);
  return arr.length > MAX;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < WINDOW)) hits.delete(k); }, 10 * 60 * 1000).unref();
const ipOf = req => (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().split(',')[0].trim() || 'unknown';

// Campaigns of the event day, with how many guests each list holds.
async function todaysCampaigns() {
  const { rows } = await pool.query(
    `SELECT c.id, c.name, c.host_name, (SELECT COUNT(*) FROM rsvp_guests g WHERE g.campaign_id = c.id)::int AS guests
     FROM rsvp_campaigns c WHERE c.event_date = ${EVENT_DAY} ORDER BY c.id`);
  return rows;
}

// ── PUBLIC ────────────────────────────────────────────────────────────────────────────────────

// GET /info — what the form may show before anything is typed: the event's name, only when exactly
// one campaign is dated today.
router.get('/info', async (req, res) => {
  try {
    const camps = await todaysCampaigns();
    res.json({ event: camps.length === 1 ? (camps[0].host_name || camps[0].name) : null });
  } catch (err) {
    console.error('[Checkin] info:', err.message);
    res.json({ event: null });
  }
});

// POST / { name, phone }
router.post('/', async (req, res) => {
  try {
    if (limited(ipOf(req))) return res.status(429).json({ error: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' });
    const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim();
    const phone = normalizePhone(String(req.body?.phone || ''));
    if (name.length < 2 || name.length > 60) return res.status(400).json({ error: 'כותבים שם מלא' });
    if (!phone || phone.length < 9 || phone.length > 15) return res.status(400).json({ error: 'מספר הטלפון לא תקין' });

    const camps = await todaysCampaigns();
    const withList = camps.filter(c => c.guests > 0);
    let guest = null;
    if (withList.length) {
      const { rows } = await pool.query(
        `SELECT g.id, g.campaign_id FROM rsvp_guests g WHERE g.campaign_id = ANY($1::int[]) AND ${G_PHONE} = $2 ORDER BY g.id LIMIT 1`,
        [withList.map(c => c.id), phone]);
      guest = rows[0] || null;
    }
    const campaignId = guest?.campaign_id || (camps.length === 1 ? camps[0].id : null);
    const { rows: [row] } = await pool.query(
      `INSERT INTO rsvp_checkins (event_day, name, phone, campaign_id, guest_id, list_existed)
       VALUES (${EVENT_DAY}, $1, $2, $3, $4, $5)
       ON CONFLICT (event_day, phone) DO NOTHING RETURNING id`,
      [name, phone, campaignId, guest?.id || null, withList.length > 0]);
    if (guest) await pool.query(`UPDATE rsvp_guests SET arrived_at = COALESCE(arrived_at, NOW()) WHERE id = $1`, [guest.id]);
    const event = camps.find(c => c.id === campaignId);
    res.json({
      status: guest ? 'on_list' : withList.length ? 'not_on_list' : 'recorded',
      again: !row,
      name,
      event: event ? (event.host_name || event.name) : null,
    });
  } catch (err) {
    console.error('[Checkin] post:', err.message);
    res.status(500).json({ error: 'הרישום נכשל. נסו שוב.' });
  }
});

// ── STAFF (logged in) ─────────────────────────────────────────────────────────────────────────

// GET /days — one row per event day that has check-ins, newest first
router.get('/days', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT k.event_day::text AS day, COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE k.guest_id IS NOT NULL)::int AS on_list,
              COUNT(*) FILTER (WHERE k.guest_id IS NULL AND k.list_existed)::int AS not_on_list,
              (SELECT STRING_AGG(c.name, ' · ' ORDER BY c.id) FROM rsvp_campaigns c WHERE c.event_date = k.event_day) AS events
       FROM rsvp_checkins k GROUP BY k.event_day ORDER BY k.event_day DESC LIMIT 120`);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /day/:day — the people of one event day, in order of arrival
router.get('/day/:day', requireAuth, async (req, res) => {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.day)) return res.status(400).json({ error: 'תאריך לא תקין' });
    const { rows } = await pool.query(
      `SELECT k.id, k.name, k.phone, k.created_at, k.list_existed, (k.guest_id IS NOT NULL) AS on_list,
              g.name AS list_name, c.name AS event
       FROM rsvp_checkins k LEFT JOIN rsvp_guests g ON g.id = k.guest_id LEFT JOIN rsvp_campaigns c ON c.id = k.campaign_id
       WHERE k.event_day = $1 ORDER BY k.created_at`, [req.params.day]);
    const { rows: lists } = await pool.query(
      `SELECT c.id, c.name, COUNT(g.id)::int AS guests, COUNT(g.id) FILTER (WHERE g.arrived_at IS NOT NULL)::int AS arrived
       FROM rsvp_campaigns c LEFT JOIN rsvp_guests g ON g.campaign_id = c.id WHERE c.event_date = $1 GROUP BY c.id ORDER BY c.id`, [req.params.day]);
    res.json({ day: req.params.day, people: rows, lists });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
module.exports.SCHEMA_SQL = SCHEMA_SQL;
