// Production screen (Phase 154) — what the lead card shows first once an event is in production:
// highlights from the sales conversations, the event's menus with notes, the checklist for the
// production call, and where the event brief stands.
const router = require('express').Router({ mergeParams: true });
const pool   = require('../db/pool');
const H      = require('../services/productionHighlights');
const { briefStatus } = require('../services/eventBriefDoc');
const { loadBrief } = require('./eventBrief');
const M      = require('../services/eventMenus');

const has = (v) => (Array.isArray(v) ? v.some(x => x && (String(x.text || '').trim() || String(x.name || '').trim() || String(x.time || '').trim())) : String(v ?? '').trim() !== '');

// What to go over with the customer in the production call. `known` = the brief (or the lead card)
// already has something about it, so in the call it only has to be confirmed.
const CALL_ITEMS = [
  { key: 'hours',     label: 'שעות האירוע וסיום',                           known: (b, a) => has(b.event_time) || has(a.event_time) },
  { key: 'guests',    label: 'מספר אורחים סופי + ילדים',                    known: (b) => has(b.expected_guests) },
  { key: 'schedule',  label: 'לו"ז האירוע – קבלת פנים, טקס, אוכל, ריקודים', known: (b) => has(b.event_rows) || has(b.event_schedule) },
  { key: 'menu',      label: 'בחירת מנות וצורת הגשה',                       known: (b) => has(b.menu_selection) || has(b.food_service_style) },
  { key: 'allergies', label: 'אלרגיות וצמחונים',                            known: (b) => has(b.allergies) || has(b.kitchen_notes) },
  { key: 'bar',       label: 'בר – קוקטיילים ודגשים',                       known: (b) => has(b.cocktails) || has(b.bar_notes) },
  { key: 'space',     label: 'הושבה והעמדת החלל',                           known: (b) => has(b.seating_arrangement) || has(b.space_inner) || has(b.space_outer) || has(b.space_buffet) },
  { key: 'music',     label: 'מוזיקה, DJ, מקרן ומיקרופון',                  known: (b) => has(b.music) || has(b.lighting) || has(b.projector) || has(b.microphone) || has(b.dj_station) },
  { key: 'suppliers', label: 'ספקים חיצוניים ושעות הגעה להקמה',             known: (b) => has(b.setup_rows) || has(b.setup_schedule) || has(b.suppliers) },
  { key: 'payment',   label: 'יתרת התשלום – מתי ואיך',                      known: (b, a) => has(b.payment_note) || !!a.full_payment_confirmed },
];

async function callChecklist(leadId, brief, auto) {
  const { rows } = await pool.query(
    `SELECT c.item_key, c.checked_at, u.display_name AS checked_by_name
     FROM production_call_checklist c LEFT JOIN users u ON u.id = c.checked_by WHERE c.lead_id = $1`, [leadId]);
  const map = Object.fromEntries(rows.map(r => [r.item_key, r]));
  return CALL_ITEMS.map(i => ({
    key: i.key, label: i.label, known: !!i.known(brief, auto),
    checked_at: map[i.key]?.checked_at || null, checked_by_name: map[i.key]?.checked_by_name || null,
  }));
}

// GET /api/leads/:id/production/overview
router.get('/overview', async (req, res) => {
  try {
    const id = req.params.id;
    const out = await loadBrief(id);
    if (!out) return res.status(404).json({ error: 'Not found' });
    const { brief, auto } = out;
    const [{ rows: [lead] }, highlights, checklist] = await Promise.all([
      pool.query(`SELECT event_date, guest_count, guest_count_max FROM leads WHERE id = $1`, [id]),
      H.load(id),
      callChecklist(id, brief, auto),
    ]);
    // whole days until the event, by the Israeli calendar
    let days = null;
    if (lead?.event_date) {
      const day = (d) => Date.parse(new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }));
      const ev = new Date(lead.event_date);
      const evDay = Date.parse(`${ev.getFullYear()}-${String(ev.getMonth() + 1).padStart(2, '0')}-${String(ev.getDate()).padStart(2, '0')}`);
      days = Math.round((evDay - day(new Date())) / 86400000);
    }
    const v = (k) => (brief[k] !== undefined && brief[k] !== null && brief[k] !== '' ? brief[k] : (auto[k] ?? ''));
    res.json({
      auto,
      days_to_event: days,
      guests: v('expected_guests') || v('contract_guests') || lead?.guest_count || '',
      event_manager: v('event_manager'),
      menus: [
        { key: 'chef', title: 'תפריט אוכל', name: v('chef_menu'), from_contract: !has(brief.chef_menu) && has(auto.chef_menu), notes_key: 'chef_menu_notes', notes: brief.chef_menu_notes || '', file: auto.menu_files?.chef || null },
        { key: 'bar',  title: 'תפריט בר',   name: v('bar_menu'),  from_contract: !has(brief.bar_menu) && has(auto.bar_menu),   notes_key: 'bar_menu_notes',  notes: brief.bar_menu_notes || '', file: auto.menu_files?.bar || null },
      ],
      brief: { ...briefStatus({ brief, auto }), pending: Array.isArray(brief._ai?.changes) ? brief._ai.changes.length : 0 },
      highlights,
      call_checklist: checklist,
    });
  } catch (err) {
    console.error('[Production] overview error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/production/highlights — (re)build the AI highlights from all the conversations
router.post('/highlights', async (req, res) => {
  try {
    res.json(await H.generate(req.params.id, req.user?.id));
  } catch (err) {
    console.error('[Production] highlights error:', err.message);
    res.status(500).json({ error: 'לא הצלחתי להכין את התקציר, נסה שוב' });
  }
});

// POST /api/leads/:id/production/call-checklist/:item — toggle one item (who + when)
router.post('/call-checklist/:item', async (req, res) => {
  const { id, item } = req.params;
  if (!CALL_ITEMS.some(i => i.key === item)) return res.status(400).json({ error: 'Unknown item' });
  try {
    const { rows } = await pool.query(`SELECT checked_at FROM production_call_checklist WHERE lead_id = $1 AND item_key = $2`, [id, item]);
    if (rows[0]?.checked_at) {
      await pool.query(`UPDATE production_call_checklist SET checked_at = NULL, checked_by = NULL WHERE lead_id = $1 AND item_key = $2`, [id, item]);
    } else {
      await pool.query(
        `INSERT INTO production_call_checklist (lead_id, item_key, checked_at, checked_by) VALUES ($1, $2, NOW(), $3)
         ON CONFLICT (lead_id, item_key) DO UPDATE SET checked_at = NOW(), checked_by = EXCLUDED.checked_by`,
        [id, item, req.user?.id || null]);
    }
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PATCH /api/leads/:id/production/menu-notes  { chef_menu_notes?, bar_menu_notes? }
// The notes live in the event brief (same keys), so they are printed with it. Only these two keys are
// touched — the rest of the brief stays exactly as it is, also when the brief is open elsewhere.
router.patch('/menu-notes', async (req, res) => {
  try {
    const patch = {};
    for (const k of ['chef_menu_notes', 'bar_menu_notes']) {
      if (typeof req.body?.[k] === 'string') patch[k] = req.body[k].slice(0, 4000);
    }
    if (!Object.keys(patch).length) return res.status(400).json({ error: 'אין מה לשמור' });
    await pool.query(
      `INSERT INTO event_briefs (lead_id, data, updated_at, updated_by) VALUES ($1, $2::jsonb, NOW(), $3)
       ON CONFLICT (lead_id) DO UPDATE SET data = event_briefs.data || $2::jsonb, updated_at = NOW(), updated_by = $3`,
      [req.params.id, JSON.stringify(patch), req.user?.id || null]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/leads/:id/production/menu-file  { drive_file_id, kind: 'chef' | 'bar' }   (Phase 155)
// A menu picked from the Drive menus (same picker as in sending a contract): the file is copied into
// the lead's files and marked as this event's food / bar menu. Being the newest, it is the one shown.
router.post('/menu-file', async (req, res) => {
  const kind = req.body?.kind;
  const driveId = String(req.body?.drive_file_id || '').trim();
  if (!M.KINDS.includes(kind) || !driveId) return res.status(400).json({ error: 'חסר קובץ או סוג תפריט' });
  try {
    const { rows: [lead] } = await pool.query('SELECT id FROM leads WHERE id = $1', [req.params.id]);
    if (!lead) return res.status(404).json({ error: 'Not found' });
    const { downloadFile } = require('../services/driveService');
    const { uploadBuffer } = require('../services/storageService');
    const { buffer, name, mimeType } = await downloadFile(driveId);
    const { storedName } = await uploadBuffer(buffer, name, mimeType);
    const { rows: [f] } = await pool.query(
      `INSERT INTO files (lead_id, filename, url, stored_name, file_type, uploaded_by)
       VALUES ($1, $2, '', $3, $4, $5) RETURNING id, filename, file_type, created_at`,
      [lead.id, name, storedName, mimeType, req.user?.id || null]);
    await M.setKind(lead.id, f.id, kind, req.user?.id);
    res.status(201).json({ id: f.id, filename: f.filename, mime: f.file_type, created_at: f.created_at });
  } catch (err) {
    console.error('[Production] menu from drive error:', err.message);
    res.status(500).json({ error: 'לא הצלחתי להביא את הקובץ מהדרייב, נסה שוב' });
  }
});

// POST /api/leads/:id/production/menu-file/:fileId/kind  { kind: 'chef' | 'bar' | 'none' }
// The user says what a file is: a food menu, a bar menu, or not this event's menu at all.
router.post('/menu-file/:fileId/kind', async (req, res) => {
  const kind = req.body?.kind;
  if (![...M.KINDS, 'none'].includes(kind)) return res.status(400).json({ error: 'סוג לא תקין' });
  try {
    const { rows: [f] } = await pool.query('SELECT id FROM files WHERE id = $1 AND lead_id = $2', [req.params.fileId, req.params.id]);
    if (!f) return res.status(404).json({ error: 'הקובץ לא נמצא' });
    await M.setKind(req.params.id, f.id, kind, req.user?.id);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
module.exports.CALL_ITEMS = CALL_ITEMS;
