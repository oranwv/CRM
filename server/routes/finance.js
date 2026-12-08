const router = require('express').Router();
const pool   = require('../db/pool');
const multer = require('multer');
const { reconcile, parseKartesetAny, findMissing, fingerprint, DEFAULT_EXCLUSIONS, detectFileType } = require('../services/financeReconcile');
const insights = require('../services/financeInsights');
const insightActions = require('../services/financeInsightActions');
const { scanRange, scanStatus, buildConnectUrl } = require('../services/financeInvoiceScanner');
const { listMonths, sendToAccountant, sendStatus } = require('../services/accountantSendService');
const review = require('../services/invoiceReviewService');
const previews = require('../services/invoicePreviewService');

// Unified status for karteset-driven auto-resolves (full compare + rekarteset)
function kartesetResolvedStatus(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('he-IL', {
    timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  return `נפתר בכרטסת שהועלתה ב־${fmt.format(now)}`;
}

const toEntryDate = (dateStr) => {
  const dm = (dateStr || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : null;
};

// Shared post-processing for a comparison run: upsert missing items, then
// auto-resolve what the (updated) karteset now covers.
async function applyReconcileResults(periodId, entries, karteset, missing) {
  let newCount = 0, knownCount = 0, resolvedCount = 0;
  const missingFpsAll = missing.map(m => m.fingerprint);
  // The DB is remote (Supabase): every round trip costs ~0.1–0.2 s, and a
  // run used to make several hundred of them — over two minutes, so the
  // browser got a gateway timeout ("שגיאה בהשוואה") while the server went on
  // and finished. Known items are now read and updated in one query each.
  const { rows: existingRows } = await pool.query(
    'SELECT fingerprint, resolved FROM finance_missing_expenses WHERE period_id = $1 AND fingerprint = ANY($2)',
    [periodId, missingFpsAll]);
  const existingMap = new Map(existingRows.map(r => [r.fingerprint, r.resolved]));
  const known = new Map();
  for (const m of missing) if (existingMap.has(m.fingerprint) && !known.has(m.fingerprint)) known.set(m.fingerprint, m);
  if (known.size) {
    const ks = [...known.values()];
    await pool.query(
      `UPDATE finance_missing_expenses e
       SET match_hint = u.hint, card_last4 = COALESCE(u.card, e.card_last4)
       FROM unnest($2::text[], $3::text[], $4::text[]) AS u(fp, hint, card)
       WHERE e.period_id = $1 AND e.fingerprint = u.fp`,
      [periodId, ks.map(m => m.fingerprint), ks.map(m => m.match_hint || null), ks.map(m => m.card || null)]);
  }
  const seenThisRun = new Set();
  for (const m of missing) {
    if (existingMap.has(m.fingerprint) || seenThisRun.has(m.fingerprint)) {
      if (existingMap.get(m.fingerprint)) resolvedCount++; else knownCount++;
      continue;
    }
    seenThisRun.add(m.fingerprint);
    // An item's fingerprint can change between runs when its NAME changes —
    // e.g. a bank transfer gains a payee via the transfers-list enrichment.
    // Adopt the matching open item (same source/date/amount, old fingerprint
    // no longer produced) so the user's status and notes are preserved.
    // Upgrade-only naming: an unenriched checking row has name = description
    // (generic action type). Never let it overwrite a real payee name that an
    // earlier enriched run attached to the item.
    const { rows: [adopted] } = await pool.query(
      `UPDATE finance_missing_expenses
       SET fingerprint = $1,
           name = CASE WHEN $2 <> $3 OR name = '' OR name = description THEN $2 ELSE name END,
           description = CASE WHEN $2 <> $3 THEN $3 ELSE description END,
           match_hint = $9,
           card_last4 = COALESCE($10, card_last4)
       WHERE id = (
         SELECT id FROM finance_missing_expenses
         WHERE period_id = $4 AND resolved = FALSE AND source = $5
           AND entry_date IS NOT DISTINCT FROM $6 AND ROUND(amount) = $7
           AND NOT (fingerprint = ANY($8))
         LIMIT 1
       ) RETURNING id`,
      [m.fingerprint, m.name || '', m.description || '', periodId, m.source,
       toEntryDate(m.date), Math.round(m.amount), missingFpsAll, m.match_hint || null, m.card || null]
    );
    if (adopted) { knownCount++; continue; }
    await pool.query(
      `INSERT INTO finance_missing_expenses (period_id, fingerprint, entry_date, name, description, amount, source, match_hint, card_last4)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (period_id, fingerprint) DO NOTHING`,
      [periodId, m.fingerprint, toEntryDate(m.date), m.name || '', m.description || '', m.amount, m.source, m.match_hint || null, m.card || null]
    );
    newCount++;
  }

  const autoStatus = kartesetResolvedStatus();

  // Open items of the re-scanned sources that are no longer missing — the
  // updated karteset covers them. Deferred items are excluded (their charge
  // belongs to a previous period and never re-appears in the expense files).
  const runSources = [...new Set(entries.map(e => e.source))];
  const missingFps = missing.map(m => m.fingerprint);
  const { rowCount: genericResolved } = await pool.query(
    `UPDATE finance_missing_expenses
     SET resolved = TRUE, resolved_at = NOW(),
         status = COALESCE(NULLIF(status, ''), $4)
     WHERE period_id = $1 AND resolved = FALSE AND deferred_from_period_id IS NULL
       AND source = ANY($2) AND NOT (fingerprint = ANY($3))`,
    [periodId, runSources, missingFps, autoStatus]
  );

  // Carried-over items close when this period's karteset CONTAINS their amount
  const kartesetAmounts = [...new Set(karteset.map(k => k.amount_rounded))];
  const { rowCount: carriedResolved } = await pool.query(
    `UPDATE finance_missing_expenses
     SET resolved = TRUE, resolved_at = NOW(),
         status = COALESCE(NULLIF(status, ''), $3)
     WHERE period_id = $1 AND resolved = FALSE AND deferred_from_period_id IS NOT NULL
       AND ROUND(amount) = ANY($2)`,
    [periodId, kartesetAmounts, autoStatus]
  );

  return { newCount, knownCount, resolvedCount, autoResolvedCount: genericResolved + carriedResolved };
}

// Snapshot the parsed expense entries for a period (per source) so a later
// karteset-only upload can re-run the exact comparison without the expense files.
async function snapshotEntries(periodId, entries) {
  const sources = [...new Set(entries.map(e => e.source))];
  if (!sources.length) return;
  await pool.query('DELETE FROM finance_period_entries WHERE period_id = $1 AND source = ANY($2)', [periodId, sources]);
  await pool.query(
    `INSERT INTO finance_period_entries (period_id, source, entry_date, name, description, amount, fingerprint, card_last4)
     SELECT $1::int, u.* FROM unnest($2::text[], $3::date[], $4::text[], $5::text[], $6::numeric[], $7::text[], $8::text[]) AS u`,
    [periodId,
     entries.map(e => e.source), entries.map(e => toEntryDate(e.date)), entries.map(e => e.name || ''),
     entries.map(e => e.description || ''), entries.map(e => e.amount), entries.map(e => e.fingerprint || fingerprint(e)),
     entries.map(e => e.card || null)]);
}

// The karteset of a period is kept so later runs (new credit/bank files) can
// compare against it without re-uploading the accountant's file.
async function snapshotKarteset(periodId, items) {
  if (!items.length) return;
  await pool.query('DELETE FROM finance_period_karteset WHERE period_id = $1', [periodId]);
  const ymd = (d) => (d instanceof Date && !isNaN(d)
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);
  await pool.query(
    `INSERT INTO finance_period_karteset (period_id, amount_rounded, entry_date)
     SELECT $1::int, u.* FROM unnest($2::int[], $3::date[]) AS u`,
    [periodId, items.map(k => Math.round(Number(k.amount_rounded))), items.map(k => ymd(k.date))]);
}
async function loadStoredKarteset(periodId) {
  const { rows } = await pool.query(
    'SELECT amount_rounded, entry_date FROM finance_period_karteset WHERE period_id = $1', [periodId]);
  return rows.map(r => ({ amount_rounded: Number(r.amount_rounded), date: r.entry_date ? new Date(r.entry_date) : null }));
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 6 } });

// Access: admins/managers, or users granted the dedicated 'finance' role.
function financeAccess(req, res, next) {
  const roles = req.user.roles || [req.user.role];
  if (['admin', 'manager', 'finance'].some(r => roles.includes(r))) return next();
  return res.status(403).json({ error: 'אין הרשאה' });
}
router.use(financeAccess);

// GET /api/finance/exclusions
router.get('/exclusions', async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT value FROM settings WHERE key = 'finance_exclusions'");
    res.json({ exclusions: rows[0]?.value ? JSON.parse(rows[0].value) : DEFAULT_EXCLUSIONS });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/finance/exclusions
router.put('/exclusions', async (req, res) => {
  const exclusions = Array.isArray(req.body.exclusions) ? req.body.exclusions.filter(e => e && e.trim()) : [];
  try {
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('finance_exclusions', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [JSON.stringify(exclusions)]
    );
    res.json({ exclusions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/finance/reconcile — upload karteset files (one or more months) +
// expense files (bank PDF, CAL/MAX xlsx), run comparison, upsert missing
// expenses (fingerprint dedupe keeps resolved items resolved).
router.post('/reconcile', upload.fields([
  { name: 'kartesetFiles', maxCount: 8 },
  { name: 'expenseFiles',  maxCount: 10 },
  { name: 'files',         maxCount: 10 }, // legacy single-dropzone field
]), async (req, res) => {
  const kartesetFiles = (req.files?.kartesetFiles || []).map(f => ({ ...f, forcedType: 'karteset' }));
  const expenseFiles  = [...(req.files?.expenseFiles || []), ...(req.files?.files || [])];
  if (!kartesetFiles.length && !expenseFiles.length) return res.status(400).json({ error: 'לא הועלו קבצים' });
  const periodId = Number(req.body.periodId);
  if (!periodId) return res.status(400).json({ error: 'נא לבחור תקופה לפני ההשוואה' });
  try {
    const { rows: [period] } = await pool.query('SELECT id FROM finance_periods WHERE id = $1', [periodId]);
    if (!period) return res.status(404).json({ error: 'התקופה לא נמצאה' });

    const { rows: exRows } = await pool.query("SELECT value FROM settings WHERE key = 'finance_exclusions'");
    const exclusions = exRows[0]?.value ? JSON.parse(exRows[0].value) : DEFAULT_EXCLUSIONS;

    // No karteset uploaded this time → use the one saved for the period (if any)
    const storedKarteset = kartesetFiles.length ? [] : await loadStoredKarteset(periodId);
    if (!kartesetFiles.length && !storedKarteset.length) {
      return res.status(400).json({ error: 'אין כרטסת שמורה לתקופה הזו — העלה קובץ כרטסת' });
    }
    const { missing, entries, karteset, sources, warnings, kartesetFromStore } =
      await reconcile([...kartesetFiles, ...expenseFiles], { exclusions, storedKarteset });

    const results = await applyReconcileResults(periodId, entries, karteset, missing);
    await snapshotEntries(periodId, entries); // enables karteset-only re-compare later
    if (!kartesetFromStore) await snapshotKarteset(periodId, karteset); // enables expenses-only compare later

    // Phase 240: when the owner allowed it, the credits (זכות) of the bank statements feed the income insights
    try {
      const { rows: [inc] } = await pool.query("SELECT value FROM settings WHERE key = 'finance_income_from_bank'");
      if (inc?.value === '1') {
        for (const f of expenseFiles) {
          if (detectFileType(f.buffer, f.originalname || '') === 'bank') await insightActions.saveIncome(await insightActions.parseBankCredits(f.buffer), 'bank');
        }
      }
    } catch (e) { console.error('[Finance] bank income error:', e.message); }

    res.json({
      ...results,
      totalEntries: entries.length, kartesetCount: karteset.length, sources, warnings, kartesetFromStore,
    });
  } catch (err) {
    console.error('[Finance] reconcile error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/finance/rekarteset — upload ONLY the accountant's updated karteset
// and re-run the exact comparison against the period's stored expense entries.
// Newly-covered items auto-resolve with a timestamped status.
router.post('/rekarteset', upload.fields([{ name: 'kartesetFiles', maxCount: 8 }]), async (req, res) => {
  const periodId = Number(req.body.periodId);
  if (!periodId) return res.status(400).json({ error: 'נא לבחור תקופה' });
  const kFiles = req.files?.kartesetFiles || [];
  if (!kFiles.length) return res.status(400).json({ error: 'לא הועלה קובץ כרטסת' });
  try {
    const { rows: [period] } = await pool.query('SELECT id FROM finance_periods WHERE id = $1', [periodId]);
    if (!period) return res.status(404).json({ error: 'התקופה לא נמצאה' });

    const kartesetItems = [];
    for (const f of kFiles) kartesetItems.push(...await parseKartesetAny(f.buffer));
    if (!kartesetItems.length) return res.status(400).json({ error: 'לא זוהו שורות בקובץ הכרטסת' });

    const { rows: stored } = await pool.query(
      'SELECT source, entry_date, name, description, amount, fingerprint, card_last4 FROM finance_period_entries WHERE period_id = $1',
      [periodId]);
    if (!stored.length) {
      return res.status(400).json({ error: 'אין נתוני הוצאות שמורים לתקופה — בצע קודם השוואה מלאה אחת (עם קבצי ההוצאות)' });
    }

    // Rebuild entry objects exactly as the engine produced them
    const fmtD = (d) => d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '';
    const entries = stored.map(r => ({
      source: r.source,
      date: r.entry_date ? fmtD(new Date(r.entry_date)) : '',
      name: r.name || '',
      description: r.description || '',
      amount: Number(r.amount),
      amount_rounded: Math.round(Number(r.amount)),
      fingerprint: r.fingerprint,
      card: r.card_last4 || null,
    }));

    const { rows: exRows } = await pool.query("SELECT value FROM settings WHERE key = 'finance_exclusions'");
    const exclusions = exRows[0]?.value ? JSON.parse(exRows[0].value) : DEFAULT_EXCLUSIONS;

    const missing = findMissing(entries, kartesetItems, exclusions);
    const results = await applyReconcileResults(periodId, entries, kartesetItems, missing);
    await snapshotKarteset(periodId, kartesetItems);

    res.json({
      ...results,
      totalEntries: entries.length, kartesetCount: kartesetItems.length,
      uploadedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[Finance] rekarteset error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/finance/missing?periodId=&resolved=true|false — sorted by amount desc
router.get('/missing', async (req, res) => {
  const resolved = req.query.resolved === 'true';
  const periodId = Number(req.query.periodId);
  if (!periodId) return res.status(400).json({ error: 'חסרה תקופה' });
  try {
    const { rows } = await pool.query(
      `SELECT e.*, COUNT(n.id)::int AS note_count, origin.name AS deferred_from_name
       FROM finance_missing_expenses e
       LEFT JOIN finance_expense_notes n ON n.expense_id = e.id
       LEFT JOIN finance_periods origin ON origin.id = e.deferred_from_period_id
       WHERE e.resolved = $1 AND e.period_id = $2
       GROUP BY e.id, origin.name
       ORDER BY e.amount DESC, e.entry_date DESC NULLS LAST`,
      [resolved, periodId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/finance/missing/:id/move { periodId } — defer an item to another
// period (e.g. the invoice was issued in the next reporting period).
router.post('/missing/:id/move', async (req, res) => {
  const targetId = Number(req.body.periodId);
  if (!targetId) return res.status(400).json({ error: 'נא לבחור תקופת יעד' });
  try {
    const { rows: [target] } = await pool.query('SELECT id FROM finance_periods WHERE id = $1', [targetId]);
    if (!target) return res.status(404).json({ error: 'תקופת היעד לא נמצאה' });
    const { rows: [item] } = await pool.query('SELECT * FROM finance_missing_expenses WHERE id = $1', [req.params.id]);
    if (!item) return res.status(404).json({ error: 'הפריט לא נמצא' });
    if (item.period_id === targetId) return res.status(400).json({ error: 'הפריט כבר בתקופה זו' });
    const { rows: dup } = await pool.query(
      'SELECT 1 FROM finance_missing_expenses WHERE period_id = $1 AND fingerprint = $2', [targetId, item.fingerprint]);
    if (dup.length) return res.status(409).json({ error: 'הפריט כבר קיים בתקופת היעד' });
    // Keep the ORIGINAL period on repeat moves
    const { rows: [updated] } = await pool.query(
      `UPDATE finance_missing_expenses
       SET period_id = $1, deferred_from_period_id = COALESCE(deferred_from_period_id, $2)
       WHERE id = $3 RETURNING *`,
      [targetId, item.period_id, req.params.id]
    );
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/finance/missing/:id — { status?, resolved? }
router.patch('/missing/:id', async (req, res) => {
  const { status, resolved } = req.body;
  const sets = [], vals = [];
  let i = 1;
  if (status !== undefined) { sets.push(`status = $${i++}`, `status_updated_at = NOW()`); vals.push(status); }
  if (resolved !== undefined) {
    sets.push(`resolved = $${i++}`, `resolved_at = ${resolved ? 'NOW()' : 'NULL'}`);
    vals.push(!!resolved);
  }
  if (!sets.length) return res.status(400).json({ error: 'אין מה לעדכן' });
  vals.push(req.params.id);
  try {
    const { rows } = await pool.query(
      `UPDATE finance_missing_expenses SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`, vals);
    if (!rows.length) return res.status(404).json({ error: 'לא נמצא' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/finance/missing/:id/notes
router.get('/missing/:id/notes', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT n.*, u.display_name AS author
       FROM finance_expense_notes n LEFT JOIN users u ON u.id = n.created_by
       WHERE n.expense_id = $1 ORDER BY n.created_at DESC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/finance/missing/:id/notes
router.post('/missing/:id/notes', async (req, res) => {
  const body = (req.body.body || '').trim();
  if (!body) return res.status(400).json({ error: 'הערה ריקה' });
  try {
    const { rows: [note] } = await pool.query(
      `INSERT INTO finance_expense_notes (expense_id, body, created_by)
       VALUES ($1, $2, $3) RETURNING *`,
      [req.params.id, body, req.user.id]
    );
    res.json(note);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Reconciliation periods (saved workspaces, e.g. "מאי-יוני 2026") ──────────

// GET /api/finance/periods — with open/resolved counts
router.get('/periods', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.*,
              COUNT(e.id) FILTER (WHERE e.resolved = FALSE)::int AS open_count,
              COUNT(e.id) FILTER (WHERE e.resolved = TRUE)::int  AS resolved_count,
              (SELECT COUNT(*)::int FROM finance_period_karteset k WHERE k.period_id = p.id) AS karteset_count,
              (SELECT COUNT(*)::int FROM finance_period_entries pe WHERE pe.period_id = p.id) AS entries_count,
              (SELECT MAX(created_at) FROM finance_period_karteset k WHERE k.period_id = p.id) AS karteset_saved_at
       FROM finance_periods p
       LEFT JOIN finance_missing_expenses e ON e.period_id = p.id
       GROUP BY p.id ORDER BY p.created_at DESC`);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/finance/periods { name }
router.post('/periods', async (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'נא להזין שם לתקופה' });
  try {
    const { rows: [row] } = await pool.query(
      'INSERT INTO finance_periods (name) VALUES ($1) RETURNING *', [name]);
    res.json({ ...row, open_count: 0, resolved_count: 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/finance/periods/:id — removes the period and all its items
router.delete('/periods/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM finance_periods WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Invoice email scanning ────────────────────────────────────────────────────

// POST /api/finance/scan { from, to } — start a background scan (a long range
// can take many minutes; running it inside the request times out / drops).
// The client polls GET /scan/status for live progress.
router.post('/scan', (req, res) => {
  const { from, to } = req.body;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) {
    return res.status(400).json({ error: 'טווח תאריכים לא תקין' });
  }
  if (scanStatus.running) return res.status(409).json({ error: 'סריקה כבר רצה — המתן לסיומה' });
  scanRange(from, to).catch(err => console.error('[Finance] scan error:', err.message));
  res.json({ started: true });
});

// GET /api/finance/scan/status — live progress of the current/last scan
router.get('/scan/status', (req, res) => res.json(scanStatus));

// GET /api/finance/invoices — recently saved invoice files
router.get('/invoices', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM finance_invoice_files ORDER BY email_date DESC NULLS LAST, created_at DESC LIMIT 100`);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/finance/gmail/accounts
router.get('/gmail/accounts', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, email, active, last_scan_at, created_at FROM finance_gmail_accounts ORDER BY created_at');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/finance/gmail/connect-url — start OAuth for an additional mailbox
router.get('/gmail/connect-url', (req, res) => {
  try {
    res.json({ url: buildConnectUrl(req.user.id) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/finance/gmail/accounts/:id
router.delete('/gmail/accounts/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM finance_gmail_accounts WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── שלח לרואה חשבון ──────────────────────────────────────────────────────────

// GET /api/finance/accountant/months — MM-YYYY folders in Drive with file counts,
// plus the last accountant email used.
router.get('/accountant/months', async (req, res) => {
  try {
    const { months, primaryEmail } = await listMonths();
    const { rows } = await pool.query("SELECT value FROM settings WHERE key = 'finance_accountant_email'");
    res.json({ months, primaryEmail, lastEmail: rows[0]?.value || '' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/finance/accountant/send { months: ['06-2026', ...], email, note }
// Runs in the background (downloads + several emails); poll /accountant/status.
router.post('/accountant/send', (req, res) => {
  const { months, email, note, mailboxes } = req.body || {};
  if (mailboxes !== undefined && mailboxes !== 'all' && !(Array.isArray(mailboxes) && mailboxes.every(m => typeof m === 'string'))) {
    return res.status(400).json({ error: 'בחירת תיבות לא תקינה' });
  }
  if (!Array.isArray(months) || !months.length || !months.every(m => /^\d{2}-\d{4}$/.test(m))) {
    return res.status(400).json({ error: 'יש לבחור לפחות חודש אחד' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')) return res.status(400).json({ error: 'כתובת מייל לא תקינה' });
  if (sendStatus.running) return res.status(409).json({ error: 'שליחה כבר רצה — המתן לסיומה' });
  sendToAccountant({ months, email: email.trim(), note: (note || '').trim(), userId: req.user.id, mailboxes: mailboxes || 'all' })
    .catch(err => console.error('[Finance] accountant send error:', err.message));
  res.json({ started: true });
});

router.get('/accountant/status', (req, res) => res.json(sendStatus));

// GET /api/finance/accountant/history — last sends
router.get('/accountant/history', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.id, s.email, s.months, s.mailboxes, s.files_count, s.emails_sent, s.note, s.created_at, u.name AS created_by_name
       FROM finance_accountant_sends s LEFT JOIN users u ON u.id = s.created_by
       ORDER BY s.created_at DESC LIMIT 20`);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── סקירת חשבוניות (מחיקה לפח / שחזור) ──────────────────────────────────────

router.get('/review/months', async (req, res) => {
  try { const { months, primaryEmail } = await review.listMonths(); res.json({ months, primaryEmail }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/review/files', async (req, res) => {
  try { res.json(await review.listMonthFiles(String(req.query.month || ''))); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// Streams the file so the client can preview it without Drive permissions
router.get('/review/file/:driveId', async (req, res) => {
  try {
    const { stream, name, mimeType } = await review.fileStream(req.params.driveId);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
    stream.on('error', (e) => { console.error('[Finance] preview stream:', e.message); res.end(); });
    stream.pipe(res);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/review/trash', async (req, res) => {
  const { driveFileId, month, mailbox } = req.body || {};
  if (!driveFileId || !/^\d{2}-\d{4}$/.test(month || '') || !mailbox) return res.status(400).json({ error: 'פרטי קובץ חסרים' });
  try { res.json(await review.trashFile({ driveFileId, month, mailbox, userId: req.user.id })); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/review/trash', async (req, res) => {
  try { res.json(await review.listTrash()); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/review/restore/:id', async (req, res) => {
  try { res.json(await review.restoreFile(Number(req.params.id))); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/finance/review/preview-token — short-lived token for <img src> URLs
router.get('/review/preview-token', (req, res) => res.json({ token: previews.issuePreviewToken(req.user.id) }));

// ── Phase 240: financial insights ─────────────────────────────────────────────
const setSetting = (key, value) => pool.query(
  `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
   ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`, [key, value]);

// kind + item of one insight key, out of a computed insights object
function findInsight(data, key) {
  const lists = { hike: data.hikes, small: data.small, dup: data.duplicates, new: data.newMerchants };
  const kind = String(key).split(':')[0];
  const item = (lists[kind] || []).find(i => i.insight === key);
  return item ? { kind, item } : null;
}

// GET /api/finance/insights?months=3|6|12
router.get('/insights', async (req, res) => {
  try { res.json(await insights.getInsights(req.query.months)); }
  catch (err) { console.error('[Finance] insights error:', err.message); res.status(500).json({ error: err.message }); }
});

// PUT /api/finance/insights/category  { merchant_key, category } — the user's correction wins over the AI
router.put('/insights/category', async (req, res) => {
  const key = String(req.body?.merchant_key || '').trim(), cat = String(req.body?.category || '');
  if (!key || !insights.CATEGORIES[cat]) return res.status(400).json({ error: 'קטגוריה לא תקינה' });
  try {
    await pool.query(
      `INSERT INTO finance_merchant_categories (merchant_key, category, source, updated_at) VALUES ($1, $2, 'user', NOW())
       ON CONFLICT (merchant_key) DO UPDATE SET category = $2, source = 'user', updated_at = NOW()`, [key, cat]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/finance/insights/action?insight=<key> — who to contact, what to say, a ready email
router.get('/insights/action', async (req, res) => {
  try {
    const data = await insights.getInsights(12);
    const found = !data.empty && findInsight(data, req.query.insight);
    if (!found) return res.status(404).json({ error: 'התובנה כבר לא קיימת' });
    res.json({ ...(await insightActions.buildAction(found.kind, found.item)), insight: found.item.insight, task: found.item.task });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/finance/insights/tasks  { insights: [key…] } | { all: true } | { smallAll: true }
// Tasks go to ניהול משימות under כספים, to whoever pressed. An insight whose task is still open
// is skipped; "all" also skips an insight that got a task in the last 60 days.
router.post('/insights/tasks', async (req, res) => {
  try {
    const data = await insights.getInsights(12);
    if (data.empty) return res.status(400).json({ error: 'אין נתונים' });
    const b = req.body || {};
    const { rows: existing } = await pool.query(
      `SELECT t.insight_key, t.created_at, h.status FROM finance_insight_tasks t LEFT JOIN hub_tasks h ON h.id = t.hub_task_id`);
    const prev = new Map(existing.map(r => [r.insight_key, r]));
    const blocked = (key, strict) => {
      const p = prev.get(key);
      if (!p) return false;
      if (p.status === 'open' || p.status === 'pending_approval') return true;
      return strict && (Date.now() - new Date(p.created_at).getTime()) < 60 * 86400000;
    };
    const due = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const insert = async (key, title, notes, amountMonthly) => {
      const { rows: [t] } = await pool.query(
        `INSERT INTO hub_tasks (title, notes, category, is_private, assigned_to, created_by, due_date)
         VALUES ($1, $2, 'finance', FALSE, $3, $3, $4) RETURNING id`, [title, notes, req.user.id, due]);
      await pool.query(
        `INSERT INTO finance_insight_tasks (insight_key, hub_task_id, amount_monthly, created_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (insight_key) DO UPDATE SET hub_task_id = $2, amount_monthly = $3, created_by = $4, created_at = NOW()`,
        [key, t.id, amountMonthly, req.user.id]);
    };
    let created = 0, skipped = 0;
    const one = async (kind, item, strict) => {
      if (blocked(item.insight, strict)) { skipped++; return; }
      const t = await insightActions.taskFor(kind, item);
      await insert(item.insight, t.title, t.notes, t.amountMonthly);
      created++;
    };
    const smallAll = async (strict) => {
      const list = data.small.filter(s => !blocked(s.insight, false));
      if (!list.length) return;
      if (blocked('small:all', strict)) { skipped++; return; }
      const sum = list.reduce((x, s) => x + s.monthly, 0);
      const money = (n) => Number(n).toLocaleString('he-IL', { maximumFractionDigits: 2 });
      const notes = `יחד ${money(sum)} ₪ לחודש · ${money(sum * 12)} ₪ בשנה.\n\n${list.map(s => `• ${s.name} – ${money(s.monthly)} ₪ לחודש, ${s.months} חודשים (${s.source}${s.card ? ` ${s.card}` : ''})`).join('\n')}\n\nמה עושים:\n1. לעבור על הרשימה ולסמן מה עדיין בשימוש.\n2. לבטל את מה שלא – באתר או באפליקציה של כל שירות.\n3. חיוב שלא מזהים – לבקש מחברת האשראי פרטים על בית העסק.\n\nנוצר מתוך "תובנות פיננסיות" במסך כספים.`;
      await insert('small:all', `לבדוק ${list.length} חיובים קבועים קטנים (${money(sum)} ₪ לחודש)`, notes, null);
      created++;
    };
    if (b.all) {
      for (const h of data.hikes) await one('hike', h, true);
      await smallAll(true);
      for (const d of data.duplicates) await one('dup', d, true);
      for (const n of data.newMerchants) await one('new', n, true);
    } else if (b.smallAll) {
      await smallAll(false);
    } else {
      for (const key of (Array.isArray(b.insights) ? b.insights : []).slice(0, 50)) {
        const found = findInsight(data, key);
        if (found) await one(found.kind, found.item, false); else skipped++;
      }
    }
    res.json({ ok: true, created, skipped });
  } catch (err) { console.error('[Finance] insight tasks error:', err.message); res.status(500).json({ error: err.message }); }
});

// POST /api/finance/income/upload — income reports (xlsx / xls / csv, e.g. חשבונית ירוקה) or a bank
// statement PDF (its credits). Uploading the same file twice adds nothing.
router.post('/income/upload', upload.array('files', 6), async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'לא הועלו קבצים' });
  const out = { added: 0, read: 0, files: [], errors: [] };
  for (const f of req.files) {
    const fname = Buffer.from(f.originalname || '', 'latin1').toString('utf8');
    try {
      let rows, source = 'upload';
      if (f.buffer.slice(0, 4).toString() === '%PDF') {
        if (detectFileType(f.buffer, fname) !== 'bank') throw new Error(`"${fname}": קובץ PDF נקרא רק כשהוא דף חשבון בנק. דוח הכנסות צריך להיות אקסל או CSV`);
        rows = await insightActions.parseBankCredits(f.buffer); source = 'bank';
      } else rows = insightActions.parseIncomeSheet(f.buffer, fname);
      if (!rows.length) throw new Error(`"${fname}": לא נמצאו שורות הכנסה בקובץ`);
      const added = await insightActions.saveIncome(rows, source);
      out.read += rows.length; out.added += added; out.files.push({ name: fname, rows: rows.length, added, source });
    } catch (err) { out.errors.push(err.message); }
  }
  if (!out.files.length) return res.status(400).json({ error: out.errors.join(' · ') });
  await setSetting('finance_income_prompt', 'answered').catch(() => {});
  res.json(out);
});

// PUT /api/finance/income/settings  { fromBank?: boolean, dismissed?: boolean }
router.put('/income/settings', async (req, res) => {
  try {
    if (typeof req.body?.fromBank === 'boolean') await setSetting('finance_income_from_bank', req.body.fromBank ? '1' : '0');
    if (typeof req.body?.dismissed === 'boolean') await setSetting('finance_income_prompt', req.body.dismissed ? 'dismissed' : 'open');
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/finance/income — clears the uploaded income data (to start over after a wrong file)
router.delete('/income', async (req, res) => {
  try { const { rowCount } = await pool.query('DELETE FROM finance_income_entries'); res.json({ ok: true, deleted: rowCount }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/finance/invoice-preview/:driveId?size=full|thumb&t=<token>
// Mounted in index.js WITHOUT requireAuth (an <img> cannot send headers);
// the query token is verified here. Rendered lazily for files that predate previews.
async function previewHandler(req, res) {
  try {
    previews.verifyPreviewToken(String(req.query.t || ''));
  } catch { return res.status(401).end(); }
  try {
    const img = await previews.getPreview(req.params.driveId, req.query.size === 'thumb' ? 'thumb' : 'full', review.downloadFile);
    if (!img) return res.status(404).end();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.end(img);
  } catch (err) {
    console.error('[Finance] preview error:', err.message);
    res.status(500).end();
  }
}

// GET /api/finance/invoices — add whether a preview exists (for thumbnails)
router.previewHandler = previewHandler;
module.exports = router;
