// Phase 198 — the employee's documents as a plain link the browser can open or download by itself.
//
// Oran: "את ההסכם תעשה שיהיה אפשר להוריד וגם את ה-101". Until now the PDF was fetched by the page with
// the login token and handed to the browser from memory, and on phones that download did not always
// happen. Here the file has a real address: GET /api/employee-file/<which>?t=<ticket>[&dl=1]. The
// ticket is what protects it — it is issued only to a logged-in user who may see the document (the
// employee after typing his password, POST /my-onboarding/file-link; a manager, POST
// /employees/:id/file-link), names one employee and one document, and dies after five minutes. The
// route itself sits outside the login wall, because a browser following a link sends no token.
const router = require('express').Router();
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');

const TICKET_MIN = 5;
const ticket = (employeeId, which, draft = false) =>
  jwt.sign({ eid: employeeId, which, draft, scope: 'employee-file' }, process.env.JWT_SECRET, { expiresIn: `${TICKET_MIN}m` });
const linkFor = (employeeId, which, draft) => `/api/employee-file/${which}?t=${encodeURIComponent(ticket(employeeId, which, draft))}`;

router.get('/:which', async (req, res) => {
  let t;
  try { t = jwt.verify(String(req.query.t || ''), process.env.JWT_SECRET); } catch { t = null; }
  if (!t || t.scope !== 'employee-file' || t.which !== req.params.which) {
    return res.status(403).type('html').send('<!doctype html><html dir="rtl" lang="he"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Arial,sans-serif;padding:24px">הקישור כבר לא בתוקף. חוזרים למערכת ולוחצים שוב על "הצגה" או "הורדה".</body></html>');
  }
  try {
    const docs = require('../services/employeeDocs');
    const { rows: [e] } = await pool.query(`SELECT * FROM employees WHERE id = $1 AND status <> 'cancelled'`, [t.eid]);
    if (!e || !docs.BUILD[t.which]) return res.status(404).send('המסמך לא נמצא');
    const d = await docs.BUILD[t.which](e, { allowDraft: !!t.draft });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${req.query.dl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(d.name)}`,
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    }).send(d.buffer);
  } catch (err) { console.error('[EmployeeFile]', err.message); res.status(500).send('יצירת הקובץ נכשלה. נסו שוב.'); }
});

module.exports = router;
module.exports.linkFor = linkFor;
