// סידור עבודה (Phase 144) — API for the production card + the public links the workers open.
const express = require('express');
const pool    = require('../db/pool');
const svc     = require('../services/shiftService');
const requireAuth = require('../middleware/auth');

const rolesOf   = u => (u?.roles?.length ? u.roles : (u?.role ? [u.role] : []));
const isManager = u => rolesOf(u).some(r => r === 'admin' || r === 'manager');
const canSee    = u => isManager(u) || rolesOf(u).includes('production');

// ---------------------------------------------------------------------------------------
// Authenticated: /api/shifts/...
// ---------------------------------------------------------------------------------------
const api = express.Router();
api.use(requireAuth);
api.use((req, res, next) => (canSee(req.user) ? next() : res.status(403).json({ error: 'אין הרשאה' })));

// Urgent "worker cancelled" alerts not yet seen by me (managers + the event's production manager).
api.get('/alerts', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.id, a.lead_id, a.title, a.body, a.created_at, a.kind, a.offer_id
         FROM shift_alerts a JOIN leads l ON l.id = a.lead_id
        WHERE a.created_at > NOW() - INTERVAL '3 days'
          AND NOT EXISTS (SELECT 1 FROM shift_alert_seen s WHERE s.alert_id = a.id AND s.user_id = $1)
          AND ($2::boolean OR l.production_manager_id = $1)
        ORDER BY a.created_at DESC LIMIT 10`, [req.user.id, isManager(req.user)]);
    res.json({ alerts: rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
api.post('/alerts/:id/seen', async (req, res) => {
  try {
    await pool.query('INSERT INTO shift_alert_seen (alert_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Board: slots, who was sent / accepted / declined, cost (managers only).
api.get('/lead/:leadId', async (req, res) => {
  try { res.json(await svc.getBoard(Number(req.params.leadId), { withMoney: isManager(req.user) })); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// Free text → proposed slots + the plan. Nothing is saved or sent.
api.post('/lead/:leadId/parse', async (req, res) => {
  try {
    const leadId = Number(req.params.leadId);
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'כתוב מה צריך' });
    const current = Array.isArray(req.body?.current) ? req.body.current : [];
    const parsed = await svc.parseRequest({ leadId, text, current });
    const plan = parsed.slots.length ? await svc.buildPlan(leadId, parsed.slots) : null;
    res.json({ ...parsed, plan });
  } catch (err) {
    console.error('[Shifts] parse error:', err.message);
    res.status(500).json({ error: 'לא הצלחתי להבין, נסה לנסח שוב' });
  }
});

// Plan for slots edited by hand (before approving).
api.post('/lead/:leadId/plan', async (req, res) => {
  try { res.json(await svc.buildPlan(Number(req.params.leadId), Array.isArray(req.body?.slots) ? req.body.slots : [])); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// Approve → save slots, start (or extend) the round, send.
api.post('/lead/:leadId/approve', async (req, res) => {
  try {
    const r = await svc.approve({ leadId: Number(req.params.leadId), slots: req.body?.slots, userId: req.user.id });
    res.json({ ok: true, ...r });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Stop sending further waves (what was sent stays valid).
api.post('/lead/:leadId/stop', async (req, res) => {
  try {
    await pool.query(`UPDATE shift_rounds SET status = 'stopped', updated_at = NOW() WHERE lead_id = $1`, [req.params.leadId]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Put a worker on a slot by hand.
api.post('/lead/:leadId/assign', async (req, res) => {
  try {
    const r = await svc.assignManually({ leadId: Number(req.params.leadId), slotId: Number(req.body?.slotId), supplierId: Number(req.body?.supplierId) });
    res.json({ ok: true, ...r });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Stop holding a place for a named worker who doesn't answer — it goes to the other workers.
api.post('/offers/:id/release', async (req, res) => {
  try {
    const r = await svc.releaseHold(Number(req.params.id));
    if (!r.ok) return res.status(400).json({ error: r.message });
    res.json(r);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Manager cancels a worker's shift (worker is told, the slot reopens and goes out again).
api.post('/offers/:id/cancel', async (req, res) => {
  try {
    const r = await svc.cancel(Number(req.params.id), { by: 'manager', userId: req.user.id });
    if (!r.ok) return res.status(400).json({ error: r.message });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ---------------------------------------------------------------------------------------
// Public links (sent in WhatsApp when buttons fail / more than two slots): /api/shifts/o/:token
// ---------------------------------------------------------------------------------------
const pub = express.Router();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function page(title, body, buttons = '') {
  return `<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f5f3ff}
.c{text-align:center;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 4px 24px rgba(0,0,0,.1);max-width:360px;width:90%}
h2{color:#7c3aed;margin:0 0 .5rem}p{color:#555;white-space:pre-line}a.b{display:block;margin:.6rem 0;padding:.8rem;border-radius:.8rem;text-decoration:none;font-weight:bold;background:#7c3aed;color:#fff}
a.n{background:#fff;color:#e11d48;border:1px solid #fecdd3}</style></head><body><div class="c"><h2>${esc(title)}</h2><p>${esc(body)}</p>${buttons}</div></body></html>`;
}
async function offerByToken(token) {
  const { rows } = await pool.query(
    `SELECT o.*, l.event_date, l.name AS lead_name FROM shift_offers o JOIN leads l ON l.id = o.lead_id WHERE o.token = $1`, [token]);
  return rows[0] || null;
}

pub.get('/o/:token', async (req, res) => {
  try {
    const o = await offerByToken(req.params.token);
    if (!o) return res.send(page('הקישור לא תקין', 'לא מצאנו את ההצעה.'));
    const base = `/api/shifts/o/${encodeURIComponent(req.params.token)}`;
    if (o.status === 'accepted') {
      const { rows } = await pool.query('SELECT * FROM shift_slots WHERE id = $1', [o.slot_id]);
      const s = rows[0];
      return res.send(page('המשמרת שלך ✅', s ? `${s.role} · ${svc.range(s)}` : '',
        `<a class="b" href="${base}/yes">✅ מאשר/ת שאני מגיע/ה</a><a class="b n" href="${base}/cancel">❌ לא מגיע/ה</a><p style="font-size:.85rem">מי שמאשר ולא מגיע, האמינות שלו אצלנו יורדת וזה משפיע על המשמרות הבאות.</p>`));
    }
    if (o.status === 'cancelled') return res.send(page('המשמרת בוטלה', 'תודה שעדכנת.'));
    const { rows: slots } = await pool.query(
      `SELECT s.* FROM shift_slots s WHERE s.lead_id = $1 AND s.role = $2
         AND s.needed > (SELECT COUNT(*) FROM shift_offers x WHERE (x.slot_id = s.id AND x.status = 'accepted')
                            OR (x.reserved_slot_id = s.id AND x.status = 'sent' AND x.id <> $3))
       ORDER BY s.start_time`, [o.lead_id, o.role, o.id]);
    if (!slots.length) return res.send(page('המשמרת התמלאה 🙏', 'תודה! נעדכן אותך בפעם הבאה.'));
    res.send(page('בחר/י משמרת', `${o.role}`,
      slots.map(s => `<a class="b" href="${base}/take/${s.id}">✅ ${esc(svc.range(s))}</a>`).join('') +
      `<a class="b n" href="${base}/no">❌ לא מתאים לי</a>`));
  } catch (err) { res.status(500).send('שגיאה'); }
});
pub.get('/o/:token/take/:slotId', async (req, res) => {
  try {
    const o = await offerByToken(req.params.token);
    if (!o) return res.send(page('הקישור לא תקין', ''));
    const r = await svc.take(o.id, Number(req.params.slotId), 'link');
    res.send(page(r.ok ? 'שוריין לך ✅' : 'אופס', r.message || ''));
  } catch (err) { res.status(500).send('שגיאה'); }
});
pub.get('/o/:token/no', async (req, res) => {
  try {
    const o = await offerByToken(req.params.token);
    if (!o) return res.send(page('הקישור לא תקין', ''));
    const r = await svc.decline(o.id, 'link');
    res.send(page('תודה 🙏', r.message || ''));
  } catch (err) { res.status(500).send('שגיאה'); }
});
pub.get('/o/:token/yes', async (req, res) => {
  try {
    const o = await offerByToken(req.params.token);
    if (!o) return res.send(page('הקישור לא תקין', ''));
    const r = await svc.confirmComing(o.id);
    res.send(page('תודה!', r.message || ''));
  } catch (err) { res.status(500).send('שגיאה'); }
});
pub.get('/o/:token/cancel', async (req, res) => {
  try {
    const o = await offerByToken(req.params.token);
    if (!o) return res.send(page('הקישור לא תקין', ''));
    if (req.query.sure !== '1') {
      return res.send(page('לבטל את המשמרת?', 'אם תבטל/י, המשמרת תישלח לעובדים אחרים.',
        `<a class="b n" href="/api/shifts/o/${encodeURIComponent(req.params.token)}/cancel?sure=1">כן, לבטל</a>`));
    }
    const r = await svc.cancel(o.id, { by: 'worker', source: 'link' });
    res.send(page(r.ok ? 'הביטול נרשם' : 'אופס', r.message || ''));
  } catch (err) { res.status(500).send('שגיאה'); }
});

module.exports = { api, pub };
