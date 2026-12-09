// /api/leads/:id/supplier-reminders — reminders to an event's suppliers, from the brief (Phase 240)
const express = require('express');
const router = express.Router({ mergeParams: true });
const svc = require('../services/supplierReminders');

const pick = (b = {}) => ({
  supplier_id: Number(b.supplier_id) || null, ext_key: b.ext_key ? String(b.ext_key).slice(0, 60) : null,
  name: String(b.name || '').slice(0, 120), phone: String(b.phone || '').slice(0, 30),
  arrive: b.arrive, leave: b.leave, kind: b.kind === 'confirm' ? 'confirm' : 'plain',
  message: typeof b.message === 'string' ? b.message.slice(0, 1500) : '',
});

// Latest reminder per supplier of this event
router.get('/', async (req, res) => {
  try { res.json(await svc.listForLead(Number(req.params.id))); }
  catch (err) { console.error('[SupplierReminder] list error:', err.message); res.status(500).json({ error: 'שגיאה' }); }
});
// The text that would be sent — nothing is sent
router.post('/preview', async (req, res) => {
  try {
    const text = await svc.compose(Number(req.params.id), pick(req.body));
    if (!text) return res.status(404).json({ error: 'האירוע לא נמצא' });
    res.json({ message: text });
  } catch (err) { console.error('[SupplierReminder] preview error:', err.message); res.status(500).json({ error: 'שגיאה' }); }
});
router.post('/send', async (req, res) => {
  try {
    const row = await svc.send(Number(req.params.id), req.user?.id, pick(req.body));
    res.status(201).json({ id: row.id, supplier_id: row.supplier_id, ext_key: row.ext_key, kind: row.kind, arrive_time: row.arrive_time, leave_time: row.leave_time, status: row.status, sent_at: row.sent_at });
  } catch (err) {
    if (!err.status) console.error('[SupplierReminder] send error:', err.message);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'שגיאה בשליחה' });
  }
});

module.exports = router;
