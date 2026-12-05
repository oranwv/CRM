// Phase 204 — clock-in for an employee who has no CRM user (Oran: "לעובדים שאין שם משתמש אני פשוט
// רוצה שיהיה כפתור — אין משתמש — ואז הם יוכלו להכניס שם ומספר טלפון וזה יספור להם את המשמרת").
//
// PUBLIC route (no login): the login screen shows "אין לי משתמש" only when it was reached from the
// NFC link. Name + phone create — or find again, by phone — a "guest" attendance user and return
// a normal session token for him, so the same phone just taps from then on.
//
// A guest is a row in `users` with roles = ['attendance'] (the clock-only permission: the session
// can reach /api/attendance and nothing else), attendance_enabled, `attendance_guest = TRUE` and
// `blocked = TRUE`. Blocked on purpose: every list of users in the CRM (assignees, reminders,
// hand-overs…) already leaves blocked users out, so guests never show up there; the session check
// and the attendance queries let a blocked *guest* through. A manager stops a guest by switching
// off "מחתים נוכחות" in נוכחות → הגדרות.
const router = require('express').Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool   = require('../db/pool');
const { signToken, appCookie } = require('../middleware/auth');
const { queueNudge } = require('../services/taskNudgeService');

// At most 8 attempts per IP per 15 minutes (in memory, like the login limiter).
const WINDOW = 15 * 60 * 1000, MAX = 8;
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  arr.push(now); hits.set(ip, arr);
  return arr.length > MAX;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < WINDOW)) hits.delete(k); }, 10 * 60 * 1000).unref();

// '+972 50-123 4567' / '0501234567' → '0501234567'; anything that is not an Israeli mobile → null
function normPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('972')) d = '0' + d.slice(3);
  return /^05\d{8}$/.test(d) ? d : null;
}
const PHONE_SQL = `regexp_replace(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), '^972', '0')`;

router.post('/enter', async (req, res) => {
  try {
    const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().split(',')[0].trim() || 'unknown';
    if (limited(ip)) return res.status(429).json({ error: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' });
    const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim();
    const phone = normPhone(req.body?.phone);
    if (name.length < 2 || name.length > 40) return res.status(400).json({ error: 'כותבים שם מלא' });
    if (!phone) return res.status(400).json({ error: 'מספר הטלפון לא תקין. כותבים מספר נייד, למשל 0501234567' });

    const { rows: found } = await pool.query(
      `SELECT id, username, display_name, COALESCE(attendance_guest, false) AS guest FROM users WHERE ${PHONE_SQL} = $1 ORDER BY COALESCE(attendance_guest, false) DESC, id`, [phone]);
    let u = found.find(r => r.guest);
    if (!u && found.length) {
      // the number belongs to a regular user — he signs in with his user, a guest is not created over him
      return res.status(409).json({ error: 'למספר הזה כבר יש משתמש במערכת. מתחברים עם שם המשתמש והסיסמה.' });
    }
    if (!u) {
      const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10); // nobody logs in with it
      const { rows: [created] } = await pool.query(
        `INSERT INTO users (username, display_name, phone, role, roles, blocked, password_hash, attendance_enabled, attendance_guest)
         VALUES ($1, $2, $3, 'sales', ARRAY['attendance']::text[], TRUE, $4, TRUE, TRUE)
         ON CONFLICT (username) DO UPDATE SET attendance_guest = TRUE
         RETURNING id, username, display_name`,
        [`guest_${phone}`, name, phone, hash]);
      u = created;
      // tell the managers a new name started clocking
      try {
        const { rows: mgrs } = await pool.query(
          `SELECT id FROM users WHERE NOT COALESCE(blocked, false) AND (roles && ARRAY['admin','manager']::text[] OR role = 'admin')`);
        const base = process.env.SERVER_URL || 'https://www.proevent.co.il';
        mgrs.forEach(m => queueNudge(m.id, `🕒 נוכחות: ${name} (${phone}) נרשם/ה להחתמה בלי משתמש.\n${base}/attendance`));
      } catch (err) { console.error('[AttendanceGuest] notify:', err.message); }
    }
    const user = { id: u.id, username: u.username, display_name: u.display_name, role: 'sales', roles: ['attendance'] };
    res.append('Set-Cookie', appCookie(req));
    res.json({ token: signToken(user), user });
  } catch (err) {
    console.error('[AttendanceGuest] enter:', err.message);
    res.status(500).json({ error: 'הרישום נכשל. נסו שוב.' });
  }
});

module.exports = router;
module.exports._normPhone = normPhone;
