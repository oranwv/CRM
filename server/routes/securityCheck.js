// Security cheque reminder (Phase 219) — /api/security-check. Logic in services/securityCheckService.
const router = require('express').Router();
const svc    = require('../services/securityCheckService');

const fail = (res, err) => {
  if (!err.status) console.error('[SecurityCheck]', err.message);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'שגיאה' });
};

// What should pop up for me now (responsible person: 7 days before; managers: 2 days before)
router.get('/due', async (req, res) => {
  try { res.json({ items: await svc.dueFor(req.user) }); } catch (err) { fail(res, err); }
});

// State of one event — production card line + opening the send window by hand
router.get('/lead/:leadId', async (req, res) => {
  try {
    const st = await svc.getState(Number(req.params.leadId));
    if (!st) return res.status(404).json({ error: 'האירוע לא נמצא' });
    res.json(st);
  } catch (err) { fail(res, err); }
});

// "שלח ללקוח" — body: { amount, message, phone }
router.post('/lead/:leadId/send', async (req, res) => {
  try {
    res.json(await svc.send({ leadId: Number(req.params.leadId), amount: req.body?.amount, message: req.body?.message, phone: req.body?.phone, user: req.user }));
  } catch (err) { fail(res, err); }
});

// "הצ'ק כבר התקבל"
router.post('/lead/:leadId/received', async (req, res) => {
  try { res.json(await svc.markReceived(Number(req.params.leadId), req.user)); } catch (err) { fail(res, err); }
});

module.exports = router;
