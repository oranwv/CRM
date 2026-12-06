const router = require('express').Router();
const pool   = require('../db/pool');
const A = require('../utils/assignees');
const fs     = require('fs');
const path   = require('path');
const multer = require('multer');

const os = require('os');
const emailUpload = multer({ dest: os.tmpdir() });

const { uploadFile } = require('../services/storageService');
const { normalizePhone } = require('../utils/phoneUtils');
const { ALSO_SOURCES_SQL } = require('../services/leadArrivals');

const hasGoogle = () => fs.existsSync(path.join(__dirname, '../google_token.json'));
function syncCalendar(leadId, type = 'option', userId = null) {
  if (!hasGoogle()) return Promise.resolve();
  const { syncLeadToCalendar } = require('../services/calendarService');
  return syncLeadToCalendar(leadId, type, userId).catch(() => {});
}

const STAGE_TABS = {
  new:           ['new','new_no_answer'],
  in_process:    ['contacted','meeting_scheduled','meeting','offer_sent','negotiation','contract_sent','contract_signed','process_no_answer'],
  active:        ['new','new_no_answer','contacted','meeting_scheduled','meeting','offer_sent','negotiation','contract_sent','contract_signed','process_no_answer'],
  closed:        ['deposit','production','completed'],
  in_production: ['deposit','production'],
  event_done:    ['completed'],
  lost:          ['lost'],
  all_active:    ['new','new_no_answer','contacted','meeting_scheduled','meeting','offer_sent','negotiation','contract_sent','contract_signed','process_no_answer','deposit','production','completed'],
};

// GET /api/leads?tab=new|in_process|closed|lost  (tab omitted = search all stages)
router.get('/', async (req, res) => {
  const { tab, search } = req.query;
  const stages = tab ? (STAGE_TABS[tab] || STAGE_TABS.new) : null;

  const conditions = [];
  const params = [];
  // Relevance score expression, populated for a free-text (non-date) search so the
  // most likely lead floats to the top. 0 otherwise (falls back to date ordering).
  let rankSelect = '0 AS search_rank';
  // Extra SELECT columns / joins used by the amount search (see below)
  let matchSelect = `NULL::text[] AS amount_matches, false AS phone_match`;
  let extraJoins  = '';

  if (stages) {
    const placeholders = stages.map((_, i) => `$${i + 1}`).join(',');
    conditions.push(`l.stage IN (${placeholders})`);
    params.push(...stages);
  }

  if (search) {
    const dateMatch = search.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (dateMatch) {
      const isoDate = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
      params.push(isoDate);
      conditions.push(`l.event_date = $${params.length}`);
    } else {
      // Phase 128 — apostrophes and quotes come in several look-alike characters (ג'ס / ג׳ס / ג’ס,
      // מו"מ / מו״מ) depending on the keyboard. Both the typed text and the stored text are
      // folded to the plain ' and " before comparing, so any of them finds any of them.
      const QUOTE_FROM = '\u05F3\u2019\u2018`\u00B4\u05F4\u201D\u201C';
      const QUOTE_TO   = "'''''" + '"""';
      const foldQuotes = str => String(str).replace(/[\u05F3\u2019\u2018`\u00B4]/g, "'").replace(/[\u05F4\u201D\u201C]/g, '"');
      params.push(QUOTE_FROM); const qFromIdx = params.length;
      params.push(QUOTE_TO);   const qToIdx   = params.length;
      const txt = col => `TRANSLATE(${col}, $${qFromIdx}, $${qToIdx})`;
      params.push(`%${foldQuotes(search)}%`);
      const likeIdx = params.length;
      const normalizedSearch = normalizePhone(search);
      const digitCount = search.replace(/\D/g, '').length;
      // Normalizes a stored phone column to 972-prefixed digits for comparison
      const normExpr = (col) => `
          CASE
            WHEN REGEXP_REPLACE(${col},'[^0-9]','','g') LIKE '972%'
              THEN REGEXP_REPLACE(${col},'[^0-9]','','g')
            WHEN REGEXP_REPLACE(${col},'[^0-9]','','g') LIKE '0%'
              THEN '972' || SUBSTRING(REGEXP_REPLACE(${col},'[^0-9]','','g'), 2)
            ELSE REGEXP_REPLACE(${col},'[^0-9]','','g')
          END`;
      let phoneNormCondition = '';
      let contactNormCondition = '';
      if (normalizedSearch && digitCount >= 5) {
        params.push(`%${normalizedSearch}%`);
        const normIdx = params.length;
        phoneNormCondition   = ` OR (${normExpr('l.phone')} LIKE $${normIdx})`;
        contactNormCondition = ` OR (lc.type = 'phone' AND ${normExpr('lc.value')} LIKE $${normIdx})`;
      }
      // Additional contacts (lead_contacts): match extra phones/emails and the contact-person label
      const contactsMatch = `EXISTS (
        SELECT 1 FROM lead_contacts lc
        WHERE lc.lead_id = l.id
          AND (lc.value ILIKE $${likeIdx} OR ${txt('lc.label')} ILIKE $${likeIdx}${contactNormCondition})
      )`;
      // Amount search: "15000", "15,000", "₪15,000", "15000.5" → match payment amounts (±1 ₪) in the
      // lead's contract (signed, else latest) and in the deposit / full-payment / manual-balance fields.
      // A number that also looks like a phone still goes through the phone match above — both show.
      const amountRaw = search.replace(/[₪\s,]/g, '');
      const amountVal = /^\d{3,7}(\.\d{1,2})?$/.test(amountRaw) ? Number(amountRaw) : null;
      let amountCondition = '';
      let amountRank = '';
      const phoneMatchExpr = `(l.phone ILIKE $${likeIdx}${phoneNormCondition} OR EXISTS (
        SELECT 1 FROM lead_contacts lc WHERE lc.lead_id = l.id AND lc.type = 'phone'
          AND (lc.value ILIKE $${likeIdx}${contactNormCondition})))`;
      if (amountVal != null) {
        params.push(amountVal);
        const amtIdx = params.length;
        const num = (expr) => `NULLIF(REGEXP_REPLACE(COALESCE(${expr}, ''), '[^0-9.]', '', 'g'), '')::numeric`;
        const near = (expr) => `ABS(${num(expr)} - $${amtIdx}) <= 1`;
        const fmt  = (expr) => `TO_CHAR(ROUND(${num(expr)}), 'FM999,999,999')`;
        const AMOUNT_FIELDS = [
          ['deposit_contract',   `ct.contract_data->'calculated'->>'depositAmountVat'`],
          ['deposit_contract',   `ct.contract_data->'calculated'->>'depositAmount'`],
          ['balance_contract',   `ct.contract_data->'calculated'->>'remainingBalance'`],
          ['total_contract',     `ct.contract_data->'calculated'->>'total'`],
          ['total_contract',     `ct.contract_data->'calculated'->>'subtotal'`],
          ['deposit_received',   `l.deposit_amount::text`],
          ['full_payment',       `l.full_payment_amount::text`],
          ['balance_manual',     `l.remaining_balance_override::text`],
        ];
        extraJoins = `
    LEFT JOIN LATERAL (
      SELECT contract_data FROM contracts
      WHERE lead_id = l.id
      ORDER BY (status = 'signed') DESC, created_at DESC LIMIT 1
    ) ct ON TRUE`;
        amountCondition = ' OR ' + AMOUNT_FIELDS.map(([, e]) => `(${near(e)})`).join(' OR ');
        matchSelect = `ARRAY_REMOVE(ARRAY[${AMOUNT_FIELDS.map(([k, e]) => `CASE WHEN ${near(e)} THEN '${k}:' || ${fmt(e)} END`).join(', ')}], NULL) AS amount_matches,
           ${phoneMatchExpr} AS phone_match`;
        amountRank = ` + (CASE WHEN ${AMOUNT_FIELDS.map(([, e]) => `(${near(e)})`).join(' OR ')} THEN 30 ELSE 0 END)`;
      } else {
        matchSelect = `NULL::text[] AS amount_matches, ${phoneMatchExpr} AS phone_match`;
      }
      conditions.push(`(${txt('l.name')} ILIKE $${likeIdx} OR l.phone ILIKE $${likeIdx} OR l.email ILIKE $${likeIdx} OR ${txt('l.event_name')} ILIKE $${likeIdx} OR ${txt('l.event_type')} ILIKE $${likeIdx} OR ${txt('l.notes')} ILIKE $${likeIdx}${phoneNormCondition} OR ${contactsMatch}${amountCondition})`);
      // Rank: a hit on the lead/event name is the most likely intended lead; a hit
      // only in the free-text notes is the least likely. Contact fields sit between.
      rankSelect = `(
        (CASE WHEN ${txt('l.name')}       ILIKE $${likeIdx} THEN 100 ELSE 0 END) +
        (CASE WHEN ${txt('l.event_name')} ILIKE $${likeIdx} THEN 80  ELSE 0 END) +
        (CASE WHEN l.phone      ILIKE $${likeIdx} THEN 60  ELSE 0 END) +
        (CASE WHEN ${contactsMatch}               THEN 55  ELSE 0 END) +
        (CASE WHEN l.email      ILIKE $${likeIdx} THEN 50  ELSE 0 END) +
        (CASE WHEN ${txt('l.event_type')} ILIKE $${likeIdx} THEN 40  ELSE 0 END) +
        (CASE WHEN ${txt('l.notes')}      ILIKE $${likeIdx} THEN 20  ELSE 0 END)${amountRank}
      ) AS search_rank`;
    }
  }

  let query = `
    SELECT l.*, u.display_name AS assigned_name,
           ctrk.contract_views, ctrk.contract_last_viewed_at, ctrk.contract_signed_at,
           (SELECT pmu.display_name FROM users pmu WHERE pmu.id = l.production_manager_id) AS production_manager_name,
           ${ALSO_SOURCES_SQL},
           -- the event day is already behind us (Israel date) — used by the הפקה events list
           (l.event_date IS NOT NULL AND l.event_date < (NOW() AT TIME ZONE 'Asia/Jerusalem')::date) AS event_passed,
           -- "לא ענה": the latest outbound call to this lead was not answered and the customer
           -- has not been in touch since (no inbound message / interaction / answered call after it).
           COALESCE((
             SELECT c.status <> 'completed'
                    AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.lead_id = l.id AND m.direction = 'inbound' AND m.timestamp > c.started_at)
                    AND NOT EXISTS (SELECT 1 FROM lead_interactions i WHERE i.lead_id = l.id AND i.direction = 'inbound' AND i.created_at > c.started_at)
                    AND NOT EXISTS (SELECT 1 FROM calls c2 WHERE c2.lead_id = l.id AND c2.status = 'completed' AND c2.started_at > c.started_at)
             FROM calls c
             WHERE c.lead_id = l.id AND c.direction = 'outbound'
               AND c.status IN ('completed','no-answer','busy','failed','canceled')
             ORDER BY c.started_at DESC LIMIT 1
           ), FALSE) AS last_call_unanswered,
           (SELECT COUNT(*) FROM tasks t WHERE t.lead_id = l.id AND t.completed_at IS NULL) AS open_tasks,
           (SELECT COUNT(*) FROM tasks t WHERE t.lead_id = l.id AND t.completed_at IS NULL AND t.due_at IS NOT NULL AND t.due_at <= NOW()) AS overdue_tasks,
           GREATEST(
             (SELECT MAX(created_at) FROM lead_interactions WHERE lead_id = l.id),
             (SELECT MAX(timestamp)  FROM messages           WHERE lead_id = l.id)
           ) AS last_interaction_at,
           COALESCE(
             LEAST(
               (SELECT MIN(timestamp)  FROM messages           WHERE lead_id = l.id AND direction='inbound'),
               (SELECT MIN(created_at) FROM lead_interactions  WHERE lead_id = l.id AND direction='inbound')
             ),
             l.created_at
           ) AS received_at,
           (SELECT COUNT(*) FROM messages WHERE lead_id = l.id AND direction='inbound' AND is_read=false) +
           (SELECT COUNT(*) FROM lead_interactions WHERE lead_id = l.id AND direction='inbound' AND is_read=false) AS unread_count,
           ${rankSelect},
           ${matchSelect}
    FROM leads l
    LEFT JOIN users u ON u.id = l.assigned_to${extraJoins}
    LEFT JOIN LATERAL (
      -- contract tracking for the "חוזה נשלח" badge: customer opened the signing page / signed.
      -- Follows the LATEST contract sent to the lead only (Phase 95): once a new contract goes out,
      -- the eye / signature of the previous one no longer show. A contract that was only downloaded
      -- (sent_via IS NULL) never replaces a sent one.
      SELECT (SELECT COUNT(*)::int FROM contract_views v WHERE v.contract_id = lc.id) AS contract_views,
             (SELECT MAX(v.viewed_at) FROM contract_views v WHERE v.contract_id = lc.id) AS contract_last_viewed_at,
             CASE WHEN lc.status = 'signed' THEN lc.signed_at END AS contract_signed_at
      FROM (SELECT cc.id, cc.status, cc.signed_at FROM contracts cc WHERE cc.lead_id = l.id
            ORDER BY (cc.sent_via IS NOT NULL) DESC, cc.created_at DESC, cc.id DESC LIMIT 1) lc
    ) ctrk ON TRUE
  `;

  if (conditions.length) query += ' WHERE ' + conditions.join(' AND ');
  query += ' ORDER BY search_rank DESC, received_at DESC';
  try {
    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/read-screenshots (multipart `images`, up to 12) — Phase 198. Reads lead details
// out of screenshots with a vision model and returns them for confirmation; saves nothing.
const shotUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 12 } });
router.post('/read-screenshots', (req, res, next) => shotUpload.array('images', 12)(req, res, err => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'תמונה גדולה מדי (עד 10MB לתמונה)' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'אפשר להעלות עד 12 תמונות בבת אחת' : 'העלאת התמונות נכשלה' });
  next();
}), async (req, res) => {
  const images = (req.files || []).filter(f => /^image\/(png|jpe?g|webp|gif)$/i.test(f.mimetype)).map(f => ({ buffer: f.buffer, mime: f.mimetype }));
  if (!images.length) return res.status(400).json({ error: 'לא נבחרו תמונות (PNG / JPG / WEBP)' });
  try {
    const { readLeadScreenshots } = require('../services/leadScreenshots');
    res.json(await readLeadScreenshots(images, pool));
  } catch (err) {
    console.error('[Leads] read-screenshots error:', err.message);
    res.status(500).json({ error: 'קריאת התמונות נכשלה, נסה שוב', detail: String(err.message || '').slice(0, 200) });
  }
});

// GET /api/leads/unopened-count — new leads whose card nobody has opened yet (Phase 112)
router.get('/unopened-count', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS count FROM leads WHERE first_opened_at IS NULL AND stage = ANY($1)`,
      [STAGE_TABS.new]
    );
    res.json({ count: rows[0].count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT l.*, u.display_name AS assigned_name, c.display_name AS created_by_name,
           -- "לא ענה": the latest outbound call to this lead was not answered and the customer
           -- has not been in touch since (no inbound message / interaction / answered call after it).
           COALESCE((
             SELECT c.status <> 'completed'
                    AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.lead_id = l.id AND m.direction = 'inbound' AND m.timestamp > c.started_at)
                    AND NOT EXISTS (SELECT 1 FROM lead_interactions i WHERE i.lead_id = l.id AND i.direction = 'inbound' AND i.created_at > c.started_at)
                    AND NOT EXISTS (SELECT 1 FROM calls c2 WHERE c2.lead_id = l.id AND c2.status = 'completed' AND c2.started_at > c.started_at)
             FROM calls c
             WHERE c.lead_id = l.id AND c.direction = 'outbound'
               AND c.status IN ('completed','no-answer','busy','failed','canceled')
             ORDER BY c.started_at DESC LIMIT 1
           ), FALSE) AS last_call_unanswered,
              ob.display_name AS remaining_balance_override_name,
              pm.display_name AS production_manager_name,
              ${ALSO_SOURCES_SQL},
              sc.signer_id_number, sc.orderer_name,
              ctrk.contract_views, ctrk.contract_last_viewed_at, ctrk.contract_signed_at,
              -- Phase 125: how far the lead got before it was parked in "בתהליך ונעלם" / "לא סגרו" —
              -- the card ticks the statuses up to here instead of every status.
              (SELECT h.from_stage FROM lead_stage_history h
                WHERE h.lead_id = l.id AND h.to_stage IN ('process_no_answer','lost')
                  AND h.from_stage NOT IN ('process_no_answer','lost')
                ORDER BY h.created_at DESC LIMIT 1) AS progress_stage
       FROM leads l
       LEFT JOIN users u  ON u.id  = l.assigned_to
       LEFT JOIN users c  ON c.id  = l.created_by
       LEFT JOIN users ob ON ob.id = l.remaining_balance_override_by
       LEFT JOIN users pm ON pm.id = l.production_manager_id
       LEFT JOIN LATERAL (
         SELECT signer_id_number, orderer_name FROM contracts
         WHERE lead_id = l.id AND status = 'signed'
         ORDER BY signed_at DESC LIMIT 1
       ) sc ON true
       LEFT JOIN LATERAL (
         -- contract tracking for the "חוזה נשלח" badge — latest sent contract only (see the list query)
         SELECT (SELECT COUNT(*)::int FROM contract_views v WHERE v.contract_id = lc.id) AS contract_views,
                (SELECT MAX(v.viewed_at) FROM contract_views v WHERE v.contract_id = lc.id) AS contract_last_viewed_at,
                CASE WHEN lc.status = 'signed' THEN lc.signed_at END AS contract_signed_at
         FROM (SELECT cc.id, cc.status, cc.signed_at FROM contracts cc WHERE cc.lead_id = l.id
               ORDER BY (cc.sent_via IS NOT NULL) DESC, cc.created_at DESC, cc.id DESC LIMIT 1) lc
       ) ctrk ON TRUE
       WHERE l.id = $1`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads — manual creation
router.post('/', async (req, res) => {
  const { name, phone, email, event_name, event_date, event_date_text, event_time, event_end_time, event_type, guest_count, budget, source = 'manual', notes, assigned_to, priority = 'normal' } = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO leads (name, phone, email, event_name, event_date, event_date_text, event_time, event_end_time, event_type, guest_count, budget, source, notes, assigned_to, priority, created_by, guest_count_max, first_opened_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, NOW()) RETURNING *`,
      [name, phone, email, event_name || name, event_date || null, event_date_text || null, event_time || null, event_end_time || null, event_type, parseGuestRange(guest_count).min, budget, source, notes, assigned_to || null, priority, req.user.id, parseGuestRange(guest_count).max]
    );
    const lead = rows[0];
    // Auto-create Google Calendar event as "option" if event_date set
    if (lead.event_date) syncCalendar(lead.id, 'option', req.user.id);
    res.status(201).json(lead);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "100-120" / "100 – 120" / "100" → { min, max }. guest_count keeps the lower number (costs,
// contract prefill, brief all read it); guest_count_max is set only for a real range (Phase 89).
function parseGuestRange(v) {
  const nums = (String(v ?? '').match(/\d+/g) || []).slice(0, 2).map(Number).filter(n => n > 0 && n < 100000);
  if (!nums.length) return { min: null, max: null };
  const min = Math.min(...nums), max = Math.max(...nums);
  return { min, max: max > min ? max : null };
}

// PATCH /api/leads/:id
router.patch('/:id', async (req, res) => {
  if ('guest_count' in req.body) {
    const g = parseGuestRange(req.body.guest_count);
    req.body.guest_count = g.min; req.body.guest_count_max = g.max;
  } else delete req.body.guest_count_max;
  const allowed = ['name','phone','email','event_name','event_date','event_time','event_end_time','event_date_text','event_type','guest_count','guest_count_max','budget','stage','lost_reason','lost_reason_text','priority','assigned_to','notes','deposit_amount','deposit_date','deposit_confirmed','production_notes','full_payment_amount','full_payment_date','full_payment_confirmed','production_manager_id'];
  const fields = Object.keys(req.body).filter(k => allowed.includes(k));
  if (!fields.length) return res.status(400).json({ error: 'No valid fields' });
  const sets = fields.map((f, i) => `${f} = $${i + 2}`).join(', ');
  // Typed columns reject '' — treat empty strings as NULL for them
  const TYPED = new Set(['deposit_amount', 'deposit_date', 'full_payment_amount', 'full_payment_date', 'event_date', 'guest_count', 'budget', 'assigned_to']);
  const vals = fields.map(f => (TYPED.has(f) && req.body[f] === '') ? null : req.body[f]);
  try {
    // Capture the row before the update: stage for the transition log, payment flags for
    // the "תשלום ללא מסמך" signal
    const { rows: cur } = await pool.query(
      'SELECT stage, deposit_confirmed, full_payment_confirmed, full_payment_amount, full_payment_date FROM leads WHERE id = $1', [req.params.id]
    );
    const prevRow  = cur[0] || null;
    const oldStage = fields.includes('stage') ? (prevRow?.stage || null) : null;

    // "אירוע הסתיים והתקבל תשלום" needs the full payment recorded (amount + date) — Oran, 26.10.
    // The client collects them in a modal; this is the guard that cannot be bypassed.
    if (req.body.stage === 'completed' && prevRow?.stage !== 'completed') {
      const amount = 'full_payment_amount' in req.body ? req.body.full_payment_amount : prevRow?.full_payment_amount;
      const date   = 'full_payment_date'   in req.body ? req.body.full_payment_date   : prevRow?.full_payment_date;
      if (!(Number(amount) > 0) || !date) {
        return res.status(400).json({ error: 'full_payment_required', message: 'יש למלא סכום ותאריך של התשלום המלא לפני סימון האירוע כהסתיים' });
      }
    }

    const { rows } = await pool.query(
      `UPDATE leads SET ${sets}, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [req.params.id, ...vals]
    );
    const lead = rows[0];

    // Deposit / full payment marked as received → open a payment signal unless a receipt exists
    if (prevRow && fields.some(f => ['deposit_confirmed', 'full_payment_confirmed', 'stage'].includes(f))) {
      const { onLeadUpdated } = require('../services/paymentSignals');
      onLeadUpdated(prevRow, lead, req.user?.id).catch(() => {});
    }

    // Re-sync calendar if event date/time/name/type changed (awaited so calStatus is fresh on reload)
    const calendarFields = ['event_date','event_time','event_end_time','event_type','name'];
    if (lead.event_date && fields.some(f => calendarFields.includes(f))) {
      const existing = await pool.query('SELECT type FROM calendar_events WHERE lead_id = $1 LIMIT 1', [lead.id]);
      const currentType = existing.rows[0]?.type || 'option';
      await syncCalendar(lead.id, currentType, req.user.id);
    }

    // Log stage change to timeline
    if (oldStage && lead.stage !== oldStage) {
      const STAGE_NAMES = {
        new:'חדש', new_no_answer:'חדש ולא עונה', contacted:'בוצעה שיחה ראשונית',
        meeting_scheduled:'נקבעה פגישה', meeting:'בוצעה פגישה',
        offer_sent:'נשלחה הצעת מחיר', negotiation:'מו"מ',
        contract_sent:'נשלח חוזה', contract_signed: 'נחתם חוזה', process_no_answer:'בתהליך ונעלם / לא עונה',
        deposit:'התקבלה מקדמה', production:'הפקה', completed:'אירוע הסתיים והתקבל תשלום', lost:'אבוד'
      };
      const from = STAGE_NAMES[oldStage]  || oldStage;
      const to   = STAGE_NAMES[lead.stage] || lead.stage;
      await pool.query(
        `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by)
         VALUES ($1, 'note', 'outbound', $2, $3)`,
        [req.params.id, `🔄 שינוי שלב: ${from} ← ${to}`, req.user.id]
      );
      pool.query(
        `INSERT INTO lead_stage_history (lead_id, from_stage, to_stage, changed_by, source) VALUES ($1, $2, $3, $4, 'manual')`,
        [req.params.id, oldStage, lead.stage, req.user.id]
      ).catch(err => console.error('[Leads] stage history insert failed:', err.message));

      // Auto-clear hot/urgent priority when lead is closed (deposit or production)
      if (lead.stage === 'deposit' || lead.stage === 'production') {
        await pool.query(
          `UPDATE leads SET priority = 'normal' WHERE id = $1 AND priority != 'normal'`,
          [req.params.id]
        );
        lead.priority = 'normal';
      }

      // On transition to lost: delete meetings, calendar events, and open tasks
      if (lead.stage === 'lost' && oldStage !== 'lost') {
        if (hasGoogle()) {
          const { deleteMeeting, removeLeadEventsFromGoogle } = require('../services/calendarService');
          const [mtgRows, calRows] = await Promise.all([
            pool.query('SELECT google_event_id FROM meetings        WHERE lead_id = $1 AND google_event_id IS NOT NULL', [req.params.id]),
            pool.query('SELECT google_event_id FROM calendar_events WHERE lead_id = $1 AND google_event_id IS NOT NULL', [req.params.id]),
          ]);
          for (const r of mtgRows.rows) {
            deleteMeeting(r.google_event_id).catch(() => {});
          }
          // Event-date event: delete by stored id, and also any event of this lead whose stored id went stale
          await removeLeadEventsFromGoogle(lead, calRows.rows[0]?.google_event_id || null);
        }
        await Promise.all([
          pool.query('DELETE FROM meetings        WHERE lead_id = $1', [req.params.id]),
          pool.query('DELETE FROM calendar_events WHERE lead_id = $1', [req.params.id]),
          pool.query('DELETE FROM tasks           WHERE lead_id = $1 AND completed_at IS NULL', [req.params.id]),
          pool.query('UPDATE leads SET meeting_event_id = NULL, meeting_rsvp_status = NULL WHERE id = $1', [req.params.id]),
        ]);
      }
    }

    res.json(lead);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/leads/:id/remaining-balance — override remaining balance
router.patch('/:id/remaining-balance', async (req, res) => {
  // '' clears the override (back to the automatic contract-based value)
  const amount = req.body.amount === '' ? null : req.body.amount;
  try {
    const { rows } = await pool.query(
      `UPDATE leads
       SET remaining_balance_override = $1,
           remaining_balance_override_by = $2,
           remaining_balance_override_at = NOW(),
           updated_at = NOW()
       WHERE id = $3
       RETURNING id, remaining_balance_override, remaining_balance_override_at`,
      [amount, req.user.id, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/opened — the lead's card was opened; only the first time is kept (Phase 112)
router.post('/:id/opened', async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      `UPDATE leads SET first_opened_at = NOW() WHERE id = $1 AND first_opened_at IS NULL`, [req.params.id]);
    res.json({ success: true, first: rowCount > 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/read — mark all inbound messages as read
router.post('/:id/read', async (req, res) => {
  try {
    await pool.query(`UPDATE messages SET is_read=true WHERE lead_id=$1 AND direction='inbound'`, [req.params.id]);
    await pool.query(`UPDATE lead_interactions SET is_read=true WHERE lead_id=$1 AND direction='inbound'`, [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/leads/:id — admin only
router.delete('/:id', async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'אין הרשאה' });
  try {
    await pool.query('DELETE FROM leads WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads/:id/interactions
router.get('/:id/interactions', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT i.*, u.display_name AS created_by_name
       FROM lead_interactions i LEFT JOIN users u ON u.id = i.created_by
       WHERE i.lead_id = $1 ORDER BY i.created_at DESC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/interactions
router.post('/:id/interactions', async (req, res) => {
  const { type, direction = 'outbound', body, source } = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, source)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.params.id, type, direction, body, req.user.id, source || null]
    );
    // First staff activity claims the lead if it has no owner yet (never overwrite an existing owner).
    await pool.query(
      `UPDATE leads SET updated_at = NOW(), assigned_to = COALESCE(assigned_to, $2) WHERE id = $1`,
      [req.params.id, req.user.id]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/leads/:id/interactions/:interactionId — edit body text
router.patch('/:id/interactions/:interactionId', async (req, res) => {
  const { body } = req.body;
  if (!body?.trim()) return res.status(400).json({ error: 'body required' });
  try {
    const { rows } = await pool.query(
      'UPDATE lead_interactions SET body = $1 WHERE id = $2 AND lead_id = $3 RETURNING *',
      [body.trim(), req.params.interactionId, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads/:id/tasks
router.get('/:id/tasks', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.*, ${A.ids('t', 'assigned_to')} AS assignee_ids, ${A.names('t', 'assigned_to')} AS assigned_name
       FROM tasks t
       WHERE t.lead_id = $1 ORDER BY t.due_at ASC NULLS LAST`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/tasks
router.post('/:id/tasks', async (req, res) => {
  const { title, due_at, remind_via = 'app' } = req.body;
  const who = A.fromBody(req.body, 'assigned_to');
  try {
    const { rows } = await pool.query(
      `INSERT INTO tasks (lead_id, title, due_at, remind_via, assigned_to, created_by, extra_assignees)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.params.id, title, due_at || null, remind_via, who.primary || req.user.id, req.user.id, who.extras || []]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/leads/:id/tasks/:taskId/complete
router.patch('/:id/tasks/:taskId/complete', async (req, res) => {
  const { result } = req.body;
  try {
    const { rows } = await pool.query(
      'UPDATE tasks SET completed_at = NOW(), result = $3 WHERE id = $1 AND lead_id = $2 RETURNING *',
      [req.params.taskId, req.params.id, result || null]
    );
    const task = rows[0];
    if (task) require('../services/taskDoneNotice').notifyGiverDone('lead', task.id, req.user, result);   // Phase 213: tell whoever gave the task
    // Log result as interaction if provided
    if (result) {
      await pool.query(
        `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by)
         VALUES ($1, 'note', 'outbound', $2, $3)`,
        [req.params.id, `✅ משימה הושלמה: ${task.title}\nתוצאה: ${result}`, req.user.id]
      );
      await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [req.params.id]);
    }
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/leads/:id/tasks/:taskId/reschedule
router.patch('/:id/tasks/:taskId/reschedule', async (req, res) => {
  const { due_at, note } = req.body;
  try {
    const { rows } = await pool.query(
      'UPDATE tasks SET due_at = $3 WHERE id = $1 AND lead_id = $2 RETURNING *',
      [req.params.taskId, req.params.id, due_at || null]
    );
    const task = rows[0];
    if (note) {
      await pool.query(
        `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by)
         VALUES ($1, 'note', 'outbound', $2, $3)`,
        [req.params.id, `🔁 משימה נדחתה: ${task.title}\n${note}`, req.user.id]
      );
      await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [req.params.id]);
    }
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/email/send
router.post('/:id/email/send', emailUpload.array('files', 10), async (req, res) => {
  const { to: toRaw, subject, body, driveFileIds } = req.body;
  // A lead can have several contact people — `to` may be an array or a
  // comma-separated list; RFC 5322 allows all of them in one To: header.
  const to = (Array.isArray(toRaw) ? toRaw : String(toRaw || '').split(','))
    .map(x => String(x).trim()).filter(Boolean).join(', ');
  if (!to || !body) return res.status(400).json({ error: 'to and body are required' });
  try {
    const { sendEmail } = require('../services/gmailService');
    const { downloadFile } = require('../services/driveService');

    const attachments = [];
    const fileMarkers = [];

    // local uploaded files
    for (const f of (req.files || [])) {
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
      const buffer = fs.readFileSync(f.path);
      const mime = f.mimetype;
      const { storedName } = await uploadFile(f.path, name, mime);
      fs.unlinkSync(f.path);
      const { rows: fileRows } = await pool.query(
        `INSERT INTO files (lead_id, filename, url, stored_name, file_type, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [req.params.id, name, '', storedName, mime, req.user.id]
      );
      attachments.push({ buffer, name, mime });
      fileMarkers.push(`[[FILE:${fileRows[0].id}|${name}]]`);
    }

    // drive files
    const driveIds = driveFileIds ? JSON.parse(driveFileIds) : [];
    for (const fileId of driveIds) {
      const { buffer, name, mimeType } = await downloadFile(fileId);
      attachments.push({ buffer, name, mime: mimeType });
      fileMarkers.push(`[Drive: ${name}]`);
    }

    await sendEmail({ to, subject: subject || '(ללא נושא)', body, attachments });

    const markerStr = fileMarkers.length ? '\n' + fileMarkers.join('\n') : '';
    const interactionBody = `נשלח ל: ${to} | נושא: ${subject || ''}\n${body}${markerStr}`;
    await pool.query(
      `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by)
       VALUES ($1, 'email', 'outbound', $2, $3)`,
      [req.params.id, interactionBody, req.user.id]
    );
    await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    for (const f of (req.files || [])) try { fs.unlinkSync(f.path); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads/:id/messages
router.get('/:id/messages', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.*, u.display_name AS sent_by_name
       FROM messages m LEFT JOIN users u ON u.id = m.sent_by
       WHERE m.lead_id = $1 ORDER BY m.timestamp ASC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads/:id/contacts
router.get('/:id/contacts', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM lead_contacts WHERE lead_id = $1 ORDER BY created_at',
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/contacts
router.post('/:id/contacts', async (req, res) => {
  try {
    const { type, value } = req.body;
    // A label is a short tag ("אמא של הכלה"), never a paragraph — one pasted page of text here
    // once broke the recipient pickers. Cap it and keep it to one line.
    const label = String(req.body.label || '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
    if (!type || !value) return res.status(400).json({ error: 'type and value required' });
    const { rows } = await pool.query(
      'INSERT INTO lead_contacts (lead_id, type, value, label) VALUES ($1, $2, $3, $4) RETURNING *',
      [req.params.id, type, value.trim(), label?.trim() || null]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/leads/:id/contacts/:cid
router.delete('/:id/contacts/:cid', async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM lead_contacts WHERE id = $1 AND lead_id = $2',
      [req.params.cid, req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads/:id/seating
router.get('/:id/seating', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT section, elements FROM seating_layouts WHERE lead_id = $1',
      [req.params.id]
    );
    const result = { inside: [], outside: [] };
    rows.forEach(r => { result[r.section] = r.elements; });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/leads/:id/seating
router.put('/:id/seating', async (req, res) => {
  try {
    const { section, elements } = req.body;
    await pool.query(
      `INSERT INTO seating_layouts (lead_id, section, elements, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (lead_id, section)
       DO UPDATE SET elements = $3::jsonb, updated_at = NOW()`,
      [req.params.id, section, JSON.stringify(elements)]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Phase 139: what was closed with the supplier for THIS event (amount, terms, paid) is for
// managers only (admin / manager) — everyone else gets the plain supplier rows, as before.
function canSeeSupplierDeals(req) {
  const roles = req.user?.roles?.length ? req.user.roles : [req.user?.role];
  return roles.includes('admin') || roles.includes('manager');
}

// GET /api/leads/:id/suppliers
router.get('/:id/suppliers', async (req, res) => {
  try {
    const deal = canSeeSupplierDeals(req)
      ? ', ls.amount AS deal_amount, ls.deal_notes, ls.paid AS deal_paid, ls.paid_at AS deal_paid_at'
      : '';
    const { rows } = await pool.query(
      `SELECT s.*${deal} FROM lead_suppliers ls JOIN suppliers s ON s.id = ls.supplier_id WHERE ls.lead_id = $1 ORDER BY s.name`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/suppliers
router.post('/:id/suppliers', async (req, res) => {
  try {
    const { supplierId } = req.body;
    await pool.query(
      `INSERT INTO lead_suppliers (lead_id, supplier_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [req.params.id, supplierId]
    );
    res.status(201).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/leads/:id/suppliers/:supplierId/deal — managers only. Saves the deal for this event
// and links the supplier to the event if he was not linked yet (e.g. picked only in the brief).
router.put('/:id/suppliers/:supplierId/deal', async (req, res) => {
  try {
    if (!canSeeSupplierDeals(req)) return res.status(403).json({ error: 'אין הרשאה' });
    const raw = req.body?.amount;
    let amount = null;
    if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
      amount = Number(String(raw).replace(/[,\s₪]/g, ''));
      if (!Number.isFinite(amount) || amount < 0 || amount >= 1e10) return res.status(400).json({ error: 'סכום לא תקין' });
    }
    const notes = String(req.body?.notes ?? '').trim().slice(0, 5000) || null;
    const paid  = !!req.body?.paid;
    const { rows } = await pool.query(
      `INSERT INTO lead_suppliers (lead_id, supplier_id, amount, deal_notes, paid, paid_at, deal_updated_at, deal_updated_by)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 THEN NOW() END, NOW(), $6)
       ON CONFLICT (lead_id, supplier_id) DO UPDATE SET
         amount = EXCLUDED.amount, deal_notes = EXCLUDED.deal_notes, paid = EXCLUDED.paid,
         paid_at = CASE WHEN NOT EXCLUDED.paid THEN NULL
                        WHEN lead_suppliers.paid THEN lead_suppliers.paid_at ELSE NOW() END,
         deal_updated_at = NOW(), deal_updated_by = EXCLUDED.deal_updated_by
       RETURNING amount AS deal_amount, deal_notes, paid AS deal_paid, paid_at AS deal_paid_at`,
      [req.params.id, req.params.supplierId, amount, notes, paid, req.user?.id || null]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/leads/:id/suppliers/:supplierId
router.delete('/:id/suppliers/:supplierId', async (req, res) => {
  try {
    await pool.query('DELETE FROM lead_suppliers WHERE lead_id = $1 AND supplier_id = $2', [req.params.id, req.params.supplierId]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/send-review
router.post('/:id/send-review', async (req, res) => {
  const { channel, message } = req.body;
  if (!channel || !message?.trim()) return res.status(400).json({ error: 'channel ו-message נדרשים' });
  try {
    const { rows } = await pool.query('SELECT email, phone FROM leads WHERE id = $1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'ליד לא נמצא' });
    const lead = rows[0];

    if (channel === 'whatsapp') {
      const phone = normalizePhone(lead.phone);
      if (!phone) return res.status(400).json({ error: 'אין מספר טלפון לליד' });
      const axios = require('axios');
      const url = `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}/sendMessage/${process.env.GREEN_API_TOKEN}`;
      await axios.post(url, { chatId: `${phone}@c.us`, message: message.trim() });
      await pool.query(
        `INSERT INTO messages (lead_id, channel, direction, body, timestamp, contact_value, sent_by)
         VALUES ($1, 'whatsapp', 'outbound', $2, NOW(), $3, $4)`,
        [req.params.id, message.trim(), phone, req.user?.id || null]
      );
    } else if (channel === 'email') {
      if (!lead.email) return res.status(400).json({ error: 'אין אימייל לליד' });
      const { sendEmail } = require('../services/gmailService');
      await sendEmail({ to: lead.email, subject: 'נשמח לביקורת שלכם', body: message.trim() });
      await pool.query(
        `INSERT INTO messages (lead_id, channel, direction, body, timestamp, contact_value, sent_by)
         VALUES ($1, 'email', 'outbound', $2, NOW(), $3, $4)`,
        [req.params.id, message.trim(), lead.email, req.user?.id || null]
      );
    } else {
      return res.status(400).json({ error: 'channel חייב להיות whatsapp או email' });
    }

    await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
