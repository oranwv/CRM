const router = require('express').Router({ mergeParams: true });
const fs     = require('fs');
const path   = require('path');
const puppeteer = require('puppeteer-core');
const pool   = require('../db/pool');
const { buildBriefHtml, briefFileName, proposeFill } = require('../services/eventBriefDoc');

const fonts = {
  regular: fs.readFileSync(path.join(__dirname, '../fonts/Alef-Regular.ttf')).toString('base64'),
  bold:    fs.readFileSync(path.join(__dirname, '../fonts/Alef-Bold.ttf')).toString('base64'),
};

const DAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

// The saved brief + everything that fills itself from the lead card and the contract.
// Returns null when the lead does not exist.
async function loadBrief(id) {
  const { rows: leadRows } = await pool.query(
    `SELECT l.name, l.event_name, l.event_date, l.event_time, l.event_end_time,
            l.event_type, l.guest_count, l.event_date_text,
            l.deposit_amount, l.full_payment_confirmed, l.remaining_balance_override,
            pm.display_name AS production_manager_name
     FROM leads l LEFT JOIN users pm ON pm.id = l.production_manager_id
     WHERE l.id = $1`,
    [id]
  );
  if (!leadRows.length) return null;
  const lead = leadRows[0];

  // Prefer the latest signed contract; fall back to the latest created one
  const { rows: contractRows } = await pool.query(
    `SELECT contract_data FROM contracts WHERE lead_id = $1
     ORDER BY (status = 'signed') DESC, created_at DESC LIMIT 1`,
    [id]
  );
  const cd = contractRows[0]?.contract_data || null;

  const { rows: briefRows } = await pool.query(
    `SELECT data FROM event_briefs WHERE lead_id = $1`,
    [id]
  );

  // leads.event_date is a DATE: pg hands it back at server-local midnight, so read it in local time
  let dayOfWeek = '', dateStr = '';
  if (lead.event_date) {
    const d = new Date(lead.event_date);
    dayOfWeek = DAYS_HE[d.getDay()];
    dateStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }

  // Same number as "יתרה לתשלום" in the lead card: the manual value when one was typed,
  // otherwise the contract total minus the deposit received.
  const total = cd?.calculated?.total != null ? Number(cd.calculated.total) : null;
  let balance = null;
  if (lead.remaining_balance_override !== null && lead.remaining_balance_override !== undefined) balance = Number(lead.remaining_balance_override);
  else if (total !== null && Number.isFinite(total)) balance = total - (Number(lead.deposit_amount) || 0);

  // Phase 155: the event's menu files — the newest food menu and the newest bar menu in the lead's files
  const menu_files = await require('../services/eventMenus').menuFiles(id, briefRows[0]?.data || {});

  return {
    brief: briefRows[0]?.data || {},
    auto: {
      menu_files,
      client_name:       lead.name || '',
      event_name:        lead.event_name && lead.event_name !== lead.name ? lead.event_name : '',
      event_date:        lead.event_date_text || dateStr,
      event_time:        lead.event_time || '',
      event_end_time:    lead.event_end_time || '',
      event_type:        lead.event_type || '',
      guest_count:       lead.guest_count || '',
      day_of_week:       dayOfWeek,
      chef_menu:         cd?.fields?.chefMenu || '',
      bar_menu:          cd?.fields?.barMenu || '',
      contract_guests:   cd?.fields?.guests || cd?.fields?.packageGuests || '',
      remaining_balance: cd?.calculated?.remainingBalance != null ? String(cd.calculated.remainingBalance) : '',
      contract_total:    cd?.calculated?.total != null ? String(cd.calculated.total) : '',
      event_manager:     lead.production_manager_name || '',
      balance:           balance !== null && Number.isFinite(balance) ? balance : null,
      full_payment_confirmed: !!lead.full_payment_confirmed,
    },
  };
}

// GET /api/leads/:id/event-brief
router.get('/', async (req, res) => {
  try {
    const out = await loadBrief(req.params.id);
    if (!out) return res.status(404).json({ error: 'Not found' });
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads/:id/event-brief/pdf — the production document ("כלי הפקה") as a PDF file.
// Built on the server like the contract, so it looks the same on every phone and computer.
router.get('/pdf', async (req, res) => {
  let browser;
  try {
    const out = await loadBrief(req.params.id);
    if (!out) return res.status(404).json({ error: 'Not found' });
    const html = buildBriefHtml({ ...out, fonts });
    browser = await Promise.race([
      puppeteer.launch({
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || '/usr/bin/chromium-browser',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        headless: true,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('PDF timeout')), 30000)),
    ]);
    const page = await browser.newPage();
    page.setDefaultTimeout(25000);
    await page.setContent(html, { waitUntil: 'load' });
    const pdf = await page.pdf({
      format: 'A4', printBackground: true,
      margin: { top: '16mm', bottom: '16mm', left: '16mm', right: '16mm' },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;font-size:8px;color:#94a3b8;text-align:center;"><span class="pageNumber"></span>/<span class="totalPages"></span></div>',
    });
    await browser.close();
    browser = null;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(briefFileName(out.brief, out.auto))}`);
    res.send(Buffer.from(pdf));
  } catch (err) {
    if (browser) { try { await browser.close(); } catch {} }
    console.error('[Brief] pdf error:', err.message);
    res.status(500).json({ error: 'לא הצלחתי להכין את ה-PDF, נסה שוב' });
  }
});

// POST /api/leads/:id/event-brief/ai-fill  { notes, data }
// Reads the production-meeting notes and proposes what to fill in the brief. Nothing is saved
// here — the screen shows the proposal and the user approves it.
router.post('/ai-fill', async (req, res) => {
  try {
    const out = await loadBrief(req.params.id);
    if (!out) return res.status(404).json({ error: 'Not found' });
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
    if (!notes.trim()) return res.status(400).json({ error: 'אין עדיין תיעוד לקרוא ממנו' });
    // the screen's current state (it may be a second ahead of the autosave)
    const brief = req.body?.data && typeof req.body.data === 'object' && !Array.isArray(req.body.data) ? req.body.data : out.brief;
    res.json(await proposeFill({ notes, brief, auto: out.auto }));
  } catch (err) {
    console.error('[Brief] ai-fill error:', err.message);
    res.status(500).json({ error: 'העוזר לא זמין כרגע, נסה שוב' });
  }
});

// POST /api/leads/:id/event-brief/assistant  { message?, data }   (Phase 154)
// The brief's assistant. It reads everything there is about the event — what the user says to it now
// (typed or dictated), the production-meeting notes, the highlights from the sales conversations and
// the notes on the card — and proposes what to fill, plus the questions that are still open.
// Nothing is saved here: the screen shows the proposal inside the document and the user approves it.
router.post('/assistant', async (req, res) => {
  try {
    const out = await loadBrief(req.params.id);
    if (!out) return res.status(404).json({ error: 'Not found' });
    const brief = req.body?.data && typeof req.body.data === 'object' && !Array.isArray(req.body.data) ? req.body.data : out.brief;
    const message = typeof req.body?.message === 'string' ? req.body.message : '';
    const H = require('../services/productionHighlights');
    let hl = await H.load(req.params.id);
    // first time on this event: build the highlights, so the assistant knows what was said in the sale
    if (!hl.data && hl.source_count > 0) { try { hl = await H.generate(req.params.id, req.user?.id); } catch (e) { console.error('[Brief] highlights for assistant:', e.message); } }
    const { rows: [lead] } = await pool.query(`SELECT notes, production_notes FROM leads WHERE id = $1`, [req.params.id]);
    const sources = [
      { title: 'Highlights from the sales conversations', text: H.asText(hl.data) },
      { title: 'Lead card notes', text: [lead?.notes, lead?.production_notes].filter(x => x && String(x).trim()).join('\n') },
    ];
    const notes = typeof brief.meeting_notes === 'string' ? brief.meeting_notes : '';
    if (!message.trim() && !notes.trim() && !sources.some(x => x.text && x.text.trim())) {
      return res.json({ changes: [], summary: '', missing: [], nothing: true });
    }
    res.json(await proposeFill({ notes, brief, auto: out.auto, message, sources }));
  } catch (err) {
    console.error('[Brief] assistant error:', err.message);
    res.status(500).json({ error: 'העוזר לא זמין כרגע, נסה שוב' });
  }
});

// PUT /api/leads/:id/event-brief
router.put('/', async (req, res) => {
  try {
    const { data } = req.body;
    await pool.query(
      `INSERT INTO event_briefs (lead_id, data, updated_at, updated_by)
       VALUES ($1, $2, NOW(), $3)
       ON CONFLICT (lead_id)
       DO UPDATE SET data = $2, updated_at = NOW(), updated_by = $3`,
      [req.params.id, JSON.stringify(data), req.user?.id || null]
    );
    // Phase 139: every supplier picked in the brief (from the suppliers list) is linked to the
    // event, so he shows in the event's ספקים block and in his own card's אירועים tab.
    // Removing him from the brief does not unlink him (a deal may already be written on the link).
    try {
      const ids = [...new Set(Object.values(data?.categorySuppliers || {})
        .flatMap(list => Array.isArray(list) ? list : [])
        .map(x => Number(x?.id)).filter(n => Number.isInteger(n) && n > 0 && n < 1e9))];
      if (ids.length) {
        await pool.query(
          `INSERT INTO lead_suppliers (lead_id, supplier_id)
           SELECT $1, s.id FROM suppliers s WHERE s.id = ANY($2::int[])
           ON CONFLICT DO NOTHING`,
          [req.params.id, ids]
        );
      }
    } catch (e) { console.error('[Brief] supplier link error:', e.message); }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.loadBrief = loadBrief;
