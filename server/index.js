require('dotenv').config();
// Env values pasted into Railway sometimes carry stray whitespace; a leading
// space in SERVER_URL made Google reject the OAuth redirect_uri (invalid_request).
for (const k of ['SERVER_URL', 'GOOGLE_WEB_CLIENT_ID', 'GOOGLE_WEB_CLIENT_SECRET']) {
  if (typeof process.env[k] === 'string') process.env[k] = process.env[k].trim();
}
if (process.env.SERVER_URL) process.env.SERVER_URL = process.env.SERVER_URL.replace(/\/+$/, '');
const express = require('express');

// A single failing async task (e.g. a stream error during a long Gmail/Drive
// scan) must not take down the whole server — log and keep serving.
process.on('unhandledRejection', (err) => console.error('[Process] Unhandled rejection:', err?.message || err));
process.on('uncaughtException', (err) => console.error('[Process] Uncaught exception:', err?.message || err));
const cors    = require('cors');
const path    = require('path');
const fs      = require('fs');

// On Railway: reconstruct Google credential files from base64 env vars
if (process.env.GOOGLE_CREDENTIALS_B64) {
  fs.writeFileSync(
    path.join(__dirname, 'credentials.json'),
    Buffer.from(process.env.GOOGLE_CREDENTIALS_B64, 'base64').toString('utf-8')
  );
}
if (process.env.GOOGLE_TOKEN_B64) {
  fs.writeFileSync(
    path.join(__dirname, 'google_token.json'),
    Buffer.from(process.env.GOOGLE_TOKEN_B64, 'base64').toString('utf-8')
  );
}
// Alternative: build token file from plain GOOGLE_REFRESH_TOKEN env var (simpler, no encoding)
if (process.env.GOOGLE_REFRESH_TOKEN && !process.env.GOOGLE_TOKEN_B64) {
  fs.writeFileSync(
    path.join(__dirname, 'google_token.json'),
    JSON.stringify({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN, token_type: 'Bearer' })
  );
}

const requireAuth           = require('./middleware/auth');
const authRoutes            = require('./routes/auth');
const leadsRoutes           = require('./routes/leads');
const usersRoutes           = require('./routes/users');
const whatsappRoutes        = require('./routes/whatsapp');
const filesRoutes           = require('./routes/files');
const fileDownloadRoutes    = require('./routes/fileDownload');
const analyticsRoutes       = require('./routes/analytics');
const calendarRoutes        = require('./routes/calendar');
const aiRoutes              = require('./routes/ai');
const adminRoutes           = require('./routes/admin');
const priceOfferRoutes      = require('./routes/priceOffer');
const { contractLeadRouter, contractPublicRouter } = require('./routes/contracts');
const driveRoutes               = require('./routes/drive');
const { debugHandler: driveDebugHandler } = require('./routes/drive');
const productionChecklistRoutes = require('./routes/productionChecklist');
const eventBriefRoutes          = require('./routes/eventBrief');
const rsvpRoutes                = require('./routes/rsvp');
const operationsRoutes          = require('./routes/operations');
const chatRoutes                = require('./routes/chat');

const pool = require('./db/pool');

// Boot-time schema checks run one after another on a single connection. They used to be
// fired in parallel (~25 statements at once), which together with the previous instance
// still running during a Railway deploy pushed Supabase over its client limit
// ("max clients reached"). `migrate()` keeps the same fire-and-forget shape.
let migrationChain = Promise.resolve();
const failedMigrations = [];
function migrate(sql, params) {
  const run = migrationChain.then(() => pool.query(sql, params));
  migrationChain = run.catch(() => { failedMigrations.push({ sql, params }); });   // one failure never blocks the next statement
  return run;                             // callers keep their own .catch() logging
}

// Phase 137: a brand-new (empty) database builds itself. The base tables come first; a step that
// failed only because a later step creates the table it needs is run again once the chain is done.
migrate(require('./db/baseSchema')).catch(err => console.error('[DB] base schema error:', err.message));
setImmediate(async () => {
  await migrationChain;
  for (let pass = 1; pass <= 2 && failedMigrations.length; pass++) {
    const again = failedMigrations.splice(0);
    for (const m of again) {
      try { await pool.query(m.sql, m.params); }
      catch (err) { failedMigrations.push(m); if (pass === 2) console.error('[DB] migration step still failing after retries:', err.message); }
    }
    console.log(`[DB] migration retry pass ${pass}: ${again.length - failedMigrations.length} of ${again.length} steps completed`);
  }
  await require('./services/instanceGuard').run();
});

// Ensure runtime tables exist (safe to run every boot)
migrate(`
  CREATE TABLE IF NOT EXISTS messages (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    channel VARCHAR(20) NOT NULL,
    direction VARCHAR(10) NOT NULL,
    body TEXT,
    external_id TEXT,
    timestamp TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS processed_emails (
    gmail_id TEXT PRIMARY KEY,
    processed_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT TRUE;
  ALTER TABLE lead_interactions ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT TRUE;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS result TEXT;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS remind_sent_at TIMESTAMPTZ;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(500);
  -- Phase 96: WhatsApp profile pictures in the וואטסאפ tab. The picture links expire, so they are
  -- re-fetched every few days (avatar_checked_at); TEXT because the links can be long.
  ALTER TABLE leads ALTER COLUMN avatar_url TYPE TEXT;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS avatar_checked_at TIMESTAMPTZ;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS meeting_event_id TEXT;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS meeting_rsvp_status VARCHAR(20);
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS deposit_amount NUMERIC;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS deposit_date DATE;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS deposit_confirmed BOOLEAN DEFAULT FALSE;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS production_notes TEXT;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS lost_reason VARCHAR(50);
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS lost_reason_text TEXT;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS event_time TEXT;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS event_end_time TEXT;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS event_date_text TEXT;
  ALTER TABLE leads ALTER COLUMN event_time TYPE TEXT;
  ALTER TABLE leads ALTER COLUMN event_end_time TYPE TEXT;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS priority VARCHAR(20) DEFAULT 'normal';
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS assigned_to INT REFERENCES users(id);
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id);
  ALTER TABLE lead_interactions ADD COLUMN IF NOT EXISTS direction VARCHAR(10) DEFAULT 'outbound';
  ALTER TABLE lead_interactions ADD COLUMN IF NOT EXISTS source VARCHAR(20);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS roles TEXT[] DEFAULT '{}';
  ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked BOOLEAN DEFAULT FALSE;
  UPDATE users SET roles = ARRAY[role]::TEXT[] WHERE array_length(roles, 1) IS NULL;
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS notes TEXT;
  ALTER TABLE op_faults ADD COLUMN IF NOT EXISTS notes TEXT;
  CREATE TABLE IF NOT EXISTS op_maintenance_history (
    id SERIAL PRIMARY KEY,
    maintenance_id INT REFERENCES op_maintenance(id) ON DELETE CASCADE,
    done_date DATE DEFAULT CURRENT_DATE,
    notes TEXT,
    done_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assigned_to INT REFERENCES users(id);
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id);
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS remind_via VARCHAR(20) DEFAULT 'app';
  ALTER TABLE files ADD COLUMN IF NOT EXISTS stored_name TEXT;
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );
  INSERT INTO settings (key, value) VALUES ('ai_instructions', '')
    ON CONFLICT (key) DO NOTHING;
  CREATE TABLE IF NOT EXISTS lead_contacts (
    id SERIAL PRIMARY KEY,
    lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('phone', 'email')),
    value TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE messages ADD COLUMN IF NOT EXISTS contact_value TEXT;
  ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS html_link TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(255);
  CREATE TABLE IF NOT EXISTS meetings (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    google_event_id TEXT,
    title TEXT,
    start_time TIMESTAMPTZ,
    end_time TIMESTAMPTZ,
    location TEXT DEFAULT 'שרביה, פנחס בן יאיר 3, תל אביב',
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS confirm_token TEXT;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS host_user_id INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS host_reminder_sent_at TIMESTAMPTZ;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS customer_status TEXT;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS customer_status_at TIMESTAMPTZ;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS customer_status_source TEXT;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS dayof_reminder_sent_at TIMESTAMPTZ;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS host_nudge_sent_at TIMESTAMPTZ;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS booking_msg_sent_at TIMESTAMPTZ;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS date_confirmed_at TIMESTAMPTZ;
  ALTER TABLE meetings ADD COLUMN IF NOT EXISTS booked_by INT REFERENCES users(id) ON DELETE SET NULL;
  -- Meetings booked before booked_by existed: the booker defaulted to the host
  UPDATE meetings SET booked_by = host_user_id WHERE booked_by IS NULL AND host_user_id IS NOT NULL;
  ALTER TABLE messages ADD COLUMN IF NOT EXISTS sent_by INT REFERENCES users(id) ON DELETE SET NULL;
  -- 2026-10-16 WhatsApp duplicates. (a) CRM-sent rows had no external_id, so the 30-min Green API
  -- sync re-inserted them; (b) a webhook delivered twice could race past the SELECT-then-INSERT check.
  -- One-time cleanup, then a unique index so neither can happen again.
  DELETE FROM messages s USING messages o
    WHERE s.channel = 'whatsapp' AND s.direction = 'outbound' AND s.external_id IS NOT NULL AND s.sent_by IS NULL
      AND o.channel = 'whatsapp' AND o.direction = 'outbound' AND o.external_id IS NULL
      AND o.lead_id = s.lead_id AND o.body = s.body
      AND o.timestamp BETWEEN s.timestamp - INTERVAL '10 minutes' AND s.timestamp + INTERVAL '10 minutes';
  DELETE FROM messages a USING messages b
    WHERE a.external_id IS NOT NULL AND a.external_id = b.external_id AND a.id > b.id;
  CREATE UNIQUE INDEX IF NOT EXISTS messages_external_id_uniq ON messages (external_id) WHERE external_id IS NOT NULL;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS event_name VARCHAR(255);
  UPDATE leads SET event_name = name WHERE event_name IS NULL;
  CREATE TABLE IF NOT EXISTS price_offers (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    fields JSONB NOT NULL,
    rows JSONB NOT NULL,
    offer_type TEXT NOT NULL DEFAULT 'regular',
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS contracts (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    contract_data JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    signed_at TIMESTAMPTZ,
    signer_name TEXT,
    signer_id_number TEXT,
    signature_image TEXT,
    signed_pdf_url TEXT
  );
  ALTER TABLE price_offers ADD COLUMN IF NOT EXISTS includes JSONB DEFAULT '[]'::jsonb;
  INSERT INTO settings (key, value) VALUES ('staff_signature', '')
    ON CONFLICT (key) DO NOTHING;
`).catch(err => console.error('[DB] Table check error:', err.message));

migrate(`
  ALTER TABLE contracts ADD COLUMN IF NOT EXISTS sent_via TEXT;
  ALTER TABLE contracts ADD COLUMN IF NOT EXISTS whatsapp_phone TEXT;
`).catch(err => console.error('[DB] contracts sent_via migration error:', err.message));
migrate(`ALTER TABLE contracts ADD COLUMN IF NOT EXISTS orderer_name TEXT`)
  .catch(err => console.error('[DB] orderer_name migration error:', err.message));

// Phase 51 (2026-10-19): stage history (every stage change, by whom and from where) and the
// author of each price offer — both feed the per-employee lead activity in ניהול.
migrate(`
  CREATE TABLE IF NOT EXISTS lead_stage_history (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    from_stage VARCHAR(30),
    to_stage VARCHAR(30) NOT NULL,
    changed_by INT REFERENCES users(id) ON DELETE SET NULL,
    source VARCHAR(20) DEFAULT 'manual',   -- manual | meeting | gmail
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_lead_stage_history_lead ON lead_stage_history(lead_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_lead_stage_history_user ON lead_stage_history(changed_by, created_at DESC);
  ALTER TABLE price_offers ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id) ON DELETE SET NULL;
`).catch(err => console.error('[DB] lead_stage_history migration error:', err.message));

// Phase 55 (2026-10-20): postponements, nudges and "לא רלוונטי" on lead tasks and תפעול tasks.
migrate(`
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS postpone_count INT DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS postpone_reason TEXT;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS nudge_level INT DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS nudge_sent_at TIMESTAMPTZ;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS postpone_count INT DEFAULT 0;
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS postpone_reason TEXT;
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS nudge_level INT DEFAULT 0;
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS nudge_sent_at TIMESTAMPTZ;
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ;
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
`).catch(err => console.error('[DB] task nudges migration error:', err.message));

migrate(`ALTER TABLE lead_contacts ADD COLUMN IF NOT EXISTS label TEXT`)
  .catch(err => console.error('[DB] lead_contacts label migration error:', err.message));

// Reclassify historical Instagram Click-to-WhatsApp leads that were stored as
// 'whatsapp'. The first inbound message is saved in notes as "הודעה ראשונה: <body>";
// the Instagram CTA template contains "אפשר לקבל מידע נוסף על זה". Idempotent:
// after the first run no 'whatsapp' rows still match, so it self-noops.
migrate(`
  UPDATE leads SET source = 'instagram'
  WHERE source = 'whatsapp'
    AND notes LIKE 'הודעה ראשונה:%אפשר לקבל מידע נוסף על זה%'
`).catch(err => console.error('[DB] instagram source backfill error:', err.message));

migrate(`
  CREATE TABLE IF NOT EXISTS production_checklist (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    item_key VARCHAR(100) NOT NULL,
    checked_at TIMESTAMPTZ,
    checked_by INT REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE(lead_id, item_key)
  );
  CREATE TABLE IF NOT EXISTS event_briefs (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    data JSONB NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    updated_by INT REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE(lead_id)
  );
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS remaining_balance_override NUMERIC;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS remaining_balance_override_by INT REFERENCES users(id);
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS remaining_balance_override_at TIMESTAMPTZ;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS full_payment_amount NUMERIC;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS full_payment_date DATE;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS full_payment_confirmed BOOLEAN DEFAULT FALSE;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS production_manager_id INT REFERENCES users(id) ON DELETE SET NULL;
  -- Guest range ("100-120"): guest_count stays the lower number, this is the upper one (Phase 89)
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS guest_count_max INT;
`).catch(err => console.error('[DB] production tables migration error:', err.message));

migrate(`
  CREATE TABLE IF NOT EXISTS seating_layouts (
    id         SERIAL PRIMARY KEY,
    lead_id    INT REFERENCES leads(id) ON DELETE CASCADE,
    section    VARCHAR(20) NOT NULL,
    elements   JSONB DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(lead_id, section)
  );
`).catch(err => console.error('[DB] seating_layouts migration error:', err.message));

migrate(`
  ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_stage_check;
  ALTER TABLE leads ADD CONSTRAINT leads_stage_check
    CHECK (stage IN ('new','new_no_answer','contacted','meeting_scheduled','meeting',
                     'offer_sent','negotiation','contract_sent','contract_signed','process_no_answer',
                     'deposit','production','completed','lost'));
`).catch(err => console.error('[DB] stage constraint migration error:', err.message));

// Phase 125: stage 'contract_signed' (נחתם חוזה). One-time: leads that were waiting at "נשלח חוזה"
// with a contract already signed in the system move to the new stage. Guarded by a marker row so
// a later boot never re-moves a lead someone deliberately put back to "נשלח חוזה".
migrate(`
  -- the stage rule is repeated here so this block never depends on the order of the migrate() calls
  ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_stage_check;
  ALTER TABLE leads ADD CONSTRAINT leads_stage_check
    CHECK (stage IN ('new','new_no_answer','contacted','meeting_scheduled','meeting',
                     'offer_sent','negotiation','contract_sent','contract_signed','process_no_answer',
                     'deposit','production','completed','lost'));
  CREATE TABLE IF NOT EXISTS crm_one_time (key TEXT PRIMARY KEY, done_at TIMESTAMPTZ DEFAULT NOW());
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM crm_one_time WHERE key = 'contract_signed_backfill') THEN
      WITH moved AS (
        UPDATE leads l SET stage = 'contract_signed'
         WHERE l.stage = 'contract_sent'
           AND EXISTS (SELECT 1 FROM contracts c WHERE c.lead_id = l.id AND c.status = 'signed')
        RETURNING l.id
      )
      INSERT INTO lead_stage_history (lead_id, from_stage, to_stage, changed_by, source)
      SELECT id, 'contract_sent', 'contract_signed', NULL, 'backfill' FROM moved;
      INSERT INTO crm_one_time (key) VALUES ('contract_signed_backfill');
    END IF;
  END $$;
`).catch(err => console.error('[DB] contract_signed backfill error:', err.message));

// Phase 156: per-job brief (free text) and files, shown above the job's candidates.
migrate(`
  ALTER TABLE jobs ADD COLUMN IF NOT EXISTS brief TEXT;
  ALTER TABLE jobs ADD COLUMN IF NOT EXISTS brief_updated_at TIMESTAMPTZ;
  CREATE TABLE IF NOT EXISTS job_files (
    id SERIAL PRIMARY KEY,
    job_id INT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    file_type TEXT,
    uploaded_by INT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS job_files_job_idx ON job_files (job_id);
`).catch(err => console.error('[DB] job brief migration error:', err.message));

// Phase 158: a hub task can belong to a candidate (משימות במועמדים). Own migrate() call, after the
// hub_tasks table above; the candidate's deletion keeps the task (candidate_id → NULL).
migrate(`
  ALTER TABLE hub_tasks ADD COLUMN IF NOT EXISTS candidate_id INT REFERENCES candidates(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS hub_tasks_candidate_idx ON hub_tasks (candidate_id) WHERE candidate_id IS NOT NULL;
`).catch(err => console.error('[DB] hub_tasks.candidate_id migration error:', err.message));

// Phase 224 — things the general assistant was taught by a manager ("לא, זה לא אישור ניהול חשבון").
// Each row is one short rule that goes into the assistant's prompt for every user.
migrate(`
  CREATE TABLE IF NOT EXISTS assistant_lessons (
    id          SERIAL PRIMARY KEY,
    text        TEXT NOT NULL,
    created_by  INT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`).catch(err => console.error('[DB] assistant_lessons migration error:', err.message));

// Phase 240 — reminders to an event's suppliers, sent from the brief
migrate(require('./services/supplierReminders').MIGRATION).catch(err => console.error('[DB] supplier_reminders migration error:', err.message));

// Allow the 'cold' priority (snowflake) alongside hot/urgent.
migrate(`
  ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_priority_check;
  ALTER TABLE leads ADD CONSTRAINT leads_priority_check
    CHECK (priority IN ('normal','hot','urgent','cold'));
`).catch(err => console.error('[DB] priority constraint migration error:', err.message));

// Allow logging a dial attempt ('call_attempt') as an interaction type.
migrate(`
  ALTER TABLE lead_interactions DROP CONSTRAINT IF EXISTS lead_interactions_type_check;
  ALTER TABLE lead_interactions ADD CONSTRAINT lead_interactions_type_check
    CHECK (type IN ('call','call_attempt','meeting','note','email','whatsapp','facebook','instagram'));
`).catch(err => console.error('[DB] interaction type constraint migration error:', err.message));

// Presence sessions for "connected hours" tracking (heartbeat pings).
migrate(`
  CREATE TABLE IF NOT EXISTS user_sessions (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_ping_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_user_sessions_user_time ON user_sessions(user_id, last_ping_at);
`).catch(err => console.error('[DB] user_sessions migration error:', err.message));

migrate(`
  ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_source_check;
  ALTER TABLE leads ADD CONSTRAINT leads_source_check
    CHECK (source IN ('website_popup','website_form','call_event','telekol','vonage','whatsapp','facebook','instagram','manual','landing','phone_call','email'));
`).catch(err => console.error('[DB] source constraint migration error:', err.message));

// Phase 164: every automatic arrival of a lead. The lead list reads it for the "הגיע גם מ-…"
// chip, so the table must exist on every installation (also one without a connected mailbox).
migrate(require('./services/leadArrivals').MIGRATION).catch(err => console.error('[DB] lead_arrivals migration error:', err.message));

// In-app calling (Twilio Voice) — call log + per-user routing prefs
migrate(`
  CREATE TABLE IF NOT EXISTS calls (
    id SERIAL PRIMARY KEY,
    call_sid TEXT UNIQUE,
    direction VARCHAR(10) NOT NULL,            -- inbound | outbound
    mode VARCHAR(10),                          -- browser | bridge | inbound
    lead_id INT REFERENCES leads(id) ON DELETE SET NULL,
    user_id INT REFERENCES users(id) ON DELETE SET NULL,      -- who started the outbound call
    answered_by INT REFERENCES users(id) ON DELETE SET NULL,  -- who picked up the inbound call
    from_number TEXT,
    to_number TEXT,
    status TEXT DEFAULT 'initiated',           -- initiated|ringing|in-progress|completed|missed|voicemail|no-answer|busy|failed|canceled
    ring_plan JSONB,
    ring_step INT DEFAULT 0,
    notified BOOLEAN DEFAULT FALSE,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    duration_sec INT,
    recording_sid TEXT,
    recording_file_id INT REFERENCES files(id) ON DELETE SET NULL,
    summary TEXT,
    analysis JSONB,
    interaction_id INT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_calls_lead ON calls(lead_id, started_at DESC);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS abroad_mode BOOLEAN DEFAULT FALSE;
  -- שומר שבת: no automated WhatsApp briefings on Friday/Saturday (Asia/Jerusalem)
  ALTER TABLE users ADD COLUMN IF NOT EXISTS shabbat_mode BOOLEAN DEFAULT FALSE;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS call_queue_order INT;
  ALTER TABLE calls ADD COLUMN IF NOT EXISTS transcript TEXT;
  ALTER TABLE calls ADD COLUMN IF NOT EXISTS recording_attempts INT DEFAULT 0;
  ALTER TABLE calls ADD COLUMN IF NOT EXISTS recording_error TEXT;
  ALTER TABLE calls ADD COLUMN IF NOT EXISTS recording_deleted_at TIMESTAMPTZ;
  ALTER TABLE files ADD COLUMN IF NOT EXISTS is_recording BOOLEAN DEFAULT FALSE;
  -- Dialer app: which users have the mobile app registered (for the admin users screen)
  ALTER TABLE users ADD COLUMN IF NOT EXISTS app_platform VARCHAR(10);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS app_registered_at TIMESTAMPTZ;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS app_version VARCHAR(20);
  -- Recordings made before the policy change (2026-09-29): detach from the lead's files list and
  -- switch the timeline marker to [[REC:callId]] so only the manager-only player renders them.
  UPDATE files f SET is_recording = TRUE, lead_id = NULL FROM calls c WHERE c.recording_file_id = f.id AND f.is_recording = FALSE;
  UPDATE lead_interactions i SET body = regexp_replace(i.body, '\\[\\[FILE:' || c.recording_file_id || '\\|[^\\]]*\\]\\]', '[[REC:' || c.id || ']]')
    FROM calls c WHERE c.interaction_id = i.id AND c.recording_file_id IS NOT NULL AND i.body LIKE '%[[FILE:' || c.recording_file_id || '|%';
  -- Metered AI usage (every OpenAI call goes through services/openaiClient.js)
  CREATE TABLE IF NOT EXISTS ai_usage (
    id SERIAL PRIMARY KEY,
    provider VARCHAR(20) NOT NULL,
    feature VARCHAR(40),
    model VARCHAR(60),
    input_tokens INT DEFAULT 0,
    output_tokens INT DEFAULT 0,
    audio_seconds INT DEFAULT 0,
    cost_usd NUMERIC(10,6),
    meta JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_ai_usage_time ON ai_usage(created_at);
  -- Fixed monthly subscriptions shown in the costs panel (edited in ניהול)
  CREATE TABLE IF NOT EXISTS cost_subscriptions (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    amount NUMERIC(10,2) NOT NULL,
    currency VARCHAR(3) DEFAULT 'USD',
    note TEXT,
    active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
`).catch(err => console.error('[DB] calls migration error:', err.message));

// Phase 104: encrypted, admin-readable copy of each user's password (utils/passwordVault.js).
migrate(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_view TEXT;`)
  .catch(err => console.error('[DB] users.password_view migration error:', err.message));

// Phase 112: when a lead's card was first opened by anyone (drives the "לידים" tab badge and the
// blue dot in the list). The column is added and back-filled in one step, once: every lead that
// exists at that moment counts as opened, so the count starts from zero. Later boots skip it.
migrate(`
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = current_schema() AND table_name = 'leads' AND column_name = 'first_opened_at') THEN
      ALTER TABLE leads ADD COLUMN first_opened_at TIMESTAMPTZ;
      UPDATE leads SET first_opened_at = NOW();
    END IF;
  END $$;
`).catch(err => console.error('[DB] leads.first_opened_at migration error:', err.message));

// Own migrate() call: a multi-statement block is all-or-nothing, and this one must not be able to hold back the block above.
migrate(`
  -- Phase 95: the unsigned contract PDF saved in a lead's files points at its contract, so the
  -- files list can show whether the customer opened that contract's signing page.
  ALTER TABLE files ADD COLUMN IF NOT EXISTS contract_id INT REFERENCES contracts(id) ON DELETE SET NULL;
  -- Backfill PDFs saved before the column existed: the unsigned PDF is written seconds after its
  -- contract row, so link each one to the lead's contract created at most 15 minutes before it.
  UPDATE files f SET contract_id = (
    SELECT c.id FROM contracts c
     WHERE c.lead_id = f.lead_id AND c.created_at <= f.created_at AND c.created_at > f.created_at - INTERVAL '15 minutes'
     ORDER BY c.created_at DESC LIMIT 1)
   WHERE f.file_type = 'contract' AND f.contract_id IS NULL AND f.filename NOT LIKE 'חוזה חתום%';
`).catch(err => console.error('[DB] files.contract_id migration error:', err.message));

migrate(`
  CREATE TABLE IF NOT EXISTS google_calendar_cache (
    google_event_id TEXT PRIMARY KEY,
    title TEXT,
    description TEXT,
    start_time TIMESTAMPTZ,
    end_time TIMESTAMPTZ,
    all_day BOOLEAN DEFAULT FALSE,
    color_id TEXT,
    html_link TEXT,
    fetched_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE google_calendar_cache ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'google';
`).catch(err => console.error('[DB] google_calendar_cache migration error:', err.message));

migrate(`
  CREATE TABLE IF NOT EXISTS supplier_categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    sort_order INT DEFAULT 0
  );
  INSERT INTO supplier_categories (name, sort_order) VALUES
    ('קייטרינג/שף', 0), ('צלמים', 1), ('מלצרים', 2), ('ברמנים', 3),
    ('שומרים', 4), ('נקיון', 5), ('כללי', 6), ('מפיקים', 7), ('מארחות', 8)
  ON CONFLICT (name) DO NOTHING;
  CREATE TABLE IF NOT EXISTS suppliers (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(50),
    email VARCHAR(255),
    description TEXT,
    category VARCHAR(100) NOT NULL DEFAULT 'כללי',
    created_by INT REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS lead_suppliers (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    supplier_id INT REFERENCES suppliers(id) ON DELETE CASCADE,
    UNIQUE(lead_id, supplier_id)
  );
  CREATE TABLE IF NOT EXISTS supplier_files (
    id SERIAL PRIMARY KEY,
    supplier_id INT REFERENCES suppliers(id) ON DELETE CASCADE,
    filename VARCHAR(255) NOT NULL,
    stored_name VARCHAR(255) NOT NULL,
    file_type VARCHAR(100),
    uploaded_by INT REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS supplier_interactions (
    id SERIAL PRIMARY KEY,
    supplier_id INT REFERENCES suppliers(id) ON DELETE CASCADE,
    type VARCHAR(30) NOT NULL,
    direction VARCHAR(10) DEFAULT 'outbound',
    body TEXT,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )
`).catch(err => console.error('[DB] suppliers migration error:', err.message));

migrate(`
  ALTER TABLE supplier_interactions ADD COLUMN IF NOT EXISTS file_id INT REFERENCES supplier_files(id) ON DELETE SET NULL;
  ALTER TABLE supplier_files ADD COLUMN IF NOT EXISTS source VARCHAR(50)
`).catch(err => console.error('[DB] supplier interactions/files column migration error:', err.message));

migrate(`
  ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS sug VARCHAR(255);
  ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS payment VARCHAR(255)
`).catch(err => console.error('[DB] suppliers sug/payment column migration error:', err.message));

migrate(`
  CREATE TABLE IF NOT EXISTS op_tasks (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    assigned_to INT REFERENCES users(id) ON DELETE SET NULL,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    priority TEXT DEFAULT 'normal',
    status TEXT DEFAULT 'open',
    due_date DATE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ
  );
  CREATE TABLE IF NOT EXISTS op_checklists (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    items JSONB NOT NULL DEFAULT '[]',
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE op_checklists ADD COLUMN IF NOT EXISTS item_notes JSONB DEFAULT '{}';
  ALTER TABLE op_checklists ADD COLUMN IF NOT EXISTS kind TEXT; -- 'drinks' = the one list the photo count works in (Phase 207)
  CREATE TABLE IF NOT EXISTS op_checklist_runs (
    id SERIAL PRIMARY KEY,
    checklist_id INT REFERENCES op_checklists(id) ON DELETE CASCADE,
    run_date DATE NOT NULL DEFAULT CURRENT_DATE,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    items_state JSONB NOT NULL DEFAULT '[]',
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE op_checklist_runs ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]';
  CREATE TABLE IF NOT EXISTS op_maintenance (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    interval_days INT NOT NULL,
    last_done DATE,
    next_due DATE,
    assignee_id INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS op_faults (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    reported_by INT REFERENCES users(id) ON DELETE SET NULL,
    assignee_id INT REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
  );
`).catch(err => console.error('[DB] operations tables migration error:', err.message));

// One-time (Phase 211): Oran did not want two drinks lists in the inventory. He chose to keep the
// system list "מלאי משקאות" (kind = 'drinks', the photo count) and to drop his old hand-made list
// "משקאות" with its counts (runs go with it, ON DELETE CASCADE). Runs once; a list with that name
// created later is left alone.
migrate(`
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM crm_one_time WHERE key = 'drop_old_drinks_list') THEN
      DELETE FROM op_checklists WHERE btrim(name) = 'משקאות' AND kind IS DISTINCT FROM 'drinks';
      INSERT INTO crm_one_time (key) VALUES ('drop_old_drinks_list');
    END IF;
  END $$;
`).catch(err => console.error('[DB] drop old drinks list error:', err.message));

migrate(`ALTER TABLE op_maintenance ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'open'`)
  .catch(err => console.error('[DB] op_maintenance status migration error:', err.message));

migrate(`
  CREATE TABLE IF NOT EXISTS op_activity_log (
    id SERIAL PRIMARY KEY,
    entity_type VARCHAR(20) NOT NULL,
    entity_id INT NOT NULL,
    type VARCHAR(30) NOT NULL DEFAULT 'note',
    body TEXT,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS op_reminders (
    id SERIAL PRIMARY KEY,
    entity_type VARCHAR(20) NOT NULL,
    entity_id INT NOT NULL,
    title TEXT NOT NULL,
    due_date DATE,
    assigned_to INT REFERENCES users(id) ON DELETE SET NULL,
    done BOOLEAN DEFAULT FALSE,
    done_at TIMESTAMPTZ,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
`).catch(err => console.error('[DB] op_activity_log/reminders migration error:', err.message));

migrate(`
  CREATE TABLE IF NOT EXISTS rsvp_campaigns (
    id SERIAL PRIMARY KEY,
    event_id INT REFERENCES leads(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    host_name TEXT,
    event_date DATE,
    event_time TEXT,
    venue_address TEXT,
    template_name TEXT DEFAULT 'rsvp_invitation',
    reminder_template_name TEXT DEFAULT 'rsvp_reminder',
    status TEXT DEFAULT 'draft' CHECK (status IN ('draft','active','closed')),
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS rsvp_guests (
    id SERIAL PRIMARY KEY,
    campaign_id INT REFERENCES rsvp_campaigns(id) ON DELETE CASCADE,
    name TEXT,
    phone TEXT NOT NULL,
    state TEXT DEFAULT 'not_sent' CHECK (state IN ('not_sent','invited','awaiting_count','confirmed','declined')),
    guest_count INT,
    invited_at TIMESTAMPTZ,
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(campaign_id, phone)
  );
  CREATE TABLE IF NOT EXISTS rsvp_messages (
    id SERIAL PRIMARY KEY,
    campaign_id INT REFERENCES rsvp_campaigns(id) ON DELETE CASCADE,
    guest_id INT REFERENCES rsvp_guests(id) ON DELETE SET NULL,
    direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
    body TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
`).catch(err => console.error('[DB] RSVP tables migration error:', err.message));

migrate(`
  ALTER TABLE op_reminders ADD COLUMN IF NOT EXISTS due_time TEXT;
  ALTER TABLE op_reminders ADD COLUMN IF NOT EXISTS remind_sent_at TIMESTAMPTZ;
`).catch(err => console.error('[DB] op_reminders migration error:', err.message));

// מועמדים (candidate tracker, merged from the standalone app — Oct 2026). Managers only.
// The CRM and the old candidate-tracker share one database (Oran, 14.10), so the tracker's own
// tables — jobs / candidates / interactions — ARE the data. We only add what the CRM needs.
migrate(`
  CREATE TABLE IF NOT EXISTS jobs (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS candidates (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255),
    phone VARCHAR(50),
    email VARCHAR(255),
    address TEXT,
    ai_summary TEXT,
    resume_path TEXT,
    gmail_message_id TEXT UNIQUE,
    status VARCHAR(50) DEFAULT 'חדש',
    arrival_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS interactions (
    id SERIAL PRIMARY KEY,
    candidate_id INT REFERENCES candidates(id) ON DELETE CASCADE,
    type VARCHAR(20) NOT NULL,
    date_time TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE jobs ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
  ALTER TABLE candidates ADD COLUMN IF NOT EXISTS job_id INT REFERENCES jobs(id) ON DELETE SET NULL;
  ALTER TABLE candidates ADD COLUMN IF NOT EXISTS status_reason TEXT;
  ALTER TABLE candidates ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ;
  ALTER TABLE candidates ADD COLUMN IF NOT EXISTS calendar_event_id VARCHAR;
  ALTER TABLE candidates ADD COLUMN IF NOT EXISTS meeting_rsvp_status VARCHAR DEFAULT 'none';
  ALTER TABLE candidates ADD COLUMN IF NOT EXISTS meeting_start TIMESTAMPTZ;
  ALTER TABLE candidates ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE candidates ALTER COLUMN status SET DEFAULT 'חדש';
  ALTER TABLE interactions ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE interactions ALTER COLUMN date_time DROP NOT NULL;
  ALTER TABLE interactions DROP CONSTRAINT IF EXISTS interactions_type_check;
  ALTER TABLE interactions ADD CONSTRAINT interactions_type_check CHECK (type IN ('call', 'meeting', 'note'));
  CREATE INDEX IF NOT EXISTS candidates_job_id_idx ON candidates(job_id);
  CREATE INDEX IF NOT EXISTS interactions_candidate_id_idx ON interactions(candidate_id);
`).catch(err => console.error('[DB] candidates migration error:', err.message));

// One-time merge (Phase 44, 2026-10-14): Phase 43 briefly used its own candidate_jobs /
// candidate_interactions tables next to the tracker's. Fold anything created there into the
// tracker's tables, put every existing candidate under the "מכירות" job (Oran's instruction),
// then drop the duplicates. Guarded by a settings key so it runs exactly once.
migrate(`
  DO $$
  DECLARE sales_job INT;
  BEGIN
    IF EXISTS (SELECT 1 FROM settings WHERE key = 'candidates_jobs_merge_done') THEN RETURN; END IF;
    IF to_regclass('candidate_jobs') IS NOT NULL THEN
      INSERT INTO jobs (title, created_at)
        SELECT cj.title, cj.created_at FROM candidate_jobs cj
        WHERE NOT EXISTS (SELECT 1 FROM jobs j WHERE j.title = cj.title);
    END IF;
    IF to_regclass('candidate_interactions') IS NOT NULL THEN
      INSERT INTO interactions (candidate_id, type, date_time, notes, created_by, created_at)
        SELECT ci.candidate_id, ci.type, ci.date_time, ci.notes, ci.created_by, ci.created_at
        FROM candidate_interactions ci WHERE EXISTS (SELECT 1 FROM candidates c WHERE c.id = ci.candidate_id);
    END IF;
    INSERT INTO jobs (title) SELECT 'מכירות' WHERE NOT EXISTS (SELECT 1 FROM jobs WHERE title = 'מכירות');
    SELECT id INTO sales_job FROM jobs WHERE title = 'מכירות' ORDER BY id LIMIT 1;
    UPDATE candidates SET job_id = sales_job;
    UPDATE candidates SET status = 'חדש' WHERE status IS NULL OR status = 'New';
    DROP TABLE IF EXISTS candidate_interactions;
    DROP TABLE IF EXISTS candidate_jobs;
    INSERT INTO settings (key, value) VALUES ('candidates_jobs_merge_done', NOW()::text);
  END $$;
`).catch(err => console.error('[DB] candidates one-time merge error:', err.message));

migrate(`
  CREATE TABLE IF NOT EXISTS ai_knowledge_files (
    id SERIAL PRIMARY KEY,
    filename VARCHAR(255) NOT NULL,
    content_text TEXT NOT NULL,
    uploaded_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE ai_knowledge_files ADD COLUMN IF NOT EXISTS stored_name TEXT;
  CREATE TABLE IF NOT EXISTS event_costs (
    id SERIAL PRIMARY KEY,
    lead_id INT UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
    lines JSONB DEFAULT '[]',
    ai_generated_at TIMESTAMPTZ,
    updated_by INT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS lead_ai_advice (
    lead_id INT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
    data JSONB NOT NULL,
    generated_at TIMESTAMPTZ DEFAULT NOW(),
    updated_by INT REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS lead_open_asks (
    lead_id INT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
    items JSONB NOT NULL DEFAULT '[]',
    generated_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS sales_briefing_log (
    id SERIAL PRIMARY KEY,
    kind TEXT NOT NULL,
    recipient INT REFERENCES users(id) ON DELETE CASCADE,
    sent_on DATE NOT NULL,
    UNIQUE (kind, recipient, sent_on)
  );
  -- 2026-09-13: opens of the public signing page (deal-advisor signal "החוזה נפתח N פעמים")
  CREATE TABLE IF NOT EXISTS contract_views (
    id SERIAL PRIMARY KEY,
    contract_id INT REFERENCES contracts(id) ON DELETE CASCADE,
    viewed_at TIMESTAMPTZ DEFAULT NOW(),
    user_agent TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_contract_views_contract ON contract_views(contract_id, viewed_at);
  -- 2026-09-13/14: an employee marked a deposit / full payment as received, and no receipt followed
  CREATE TABLE IF NOT EXISTS payment_signals (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    message_id INT REFERENCES messages(id) ON DELETE CASCADE,
    interaction_id INT REFERENCES lead_interactions(id) ON DELETE CASCADE,
    detected_at TIMESTAMPTZ DEFAULT NOW(),
    said_at TIMESTAMPTZ,
    amount NUMERIC,
    method TEXT,
    snippet TEXT,
    status TEXT NOT NULL DEFAULT 'open',      -- open | done | dismissed
    resolved_at TIMESTAMPTZ,
    resolved_by INT REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE (message_id), UNIQUE (interaction_id)
  );
  CREATE INDEX IF NOT EXISTS idx_payment_signals_open ON payment_signals(status, lead_id);
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS kind TEXT;          -- deposit | full_payment
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS marked_by INT REFERENCES users(id) ON DELETE SET NULL;
  -- Phase 151: "בקשה לחשבונית" — payment proof (אסמכתא) + invoice details asked from the customer
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS method_code INT;               -- GreenInvoice payment type
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS proof_file_ids INT[] DEFAULT '{}';
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS no_proof BOOLEAN DEFAULT FALSE;
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS no_proof_reason TEXT;
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS details_token TEXT;            -- customer form /i/:token
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS details_sent_at TIMESTAMPTZ;
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS details_reminders INT DEFAULT 0;
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS details_last_reminder_at TIMESTAMPTZ;
  ALTER TABLE payment_signals ADD COLUMN IF NOT EXISTS details_filled_at TIMESTAMPTZ;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_signals_token ON payment_signals(details_token) WHERE details_token IS NOT NULL;
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS invoice_name TEXT;      -- name on the invoice (customer form)
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS invoice_tax_id TEXT;    -- ח.פ / ע.מ / ת.ז
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS invoice_entity TEXT;    -- private | company
  -- the "תשלום ללא מסמך" signals that were open before Phase 151 become requests marked "ללא אסמכתא"
  UPDATE payment_signals SET no_proof = TRUE, no_proof_reason = 'סומן לפני שנוספה דרישת האסמכתא'
   WHERE status = 'open' AND no_proof IS NOT TRUE AND COALESCE(array_length(proof_file_ids, 1), 0) = 0;
  CREATE TABLE IF NOT EXISTS finance_missing_expenses (
    id SERIAL PRIMARY KEY,
    fingerprint TEXT UNIQUE NOT NULL,
    entry_date DATE,
    name TEXT,
    description TEXT,
    amount NUMERIC NOT NULL,
    source VARCHAR(10) NOT NULL,
    status TEXT,
    status_updated_at TIMESTAMPTZ,
    resolved BOOLEAN DEFAULT FALSE,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS finance_expense_notes (
    id SERIAL PRIMARY KEY,
    expense_id INT REFERENCES finance_missing_expenses(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS finance_periods (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE finance_missing_expenses ADD COLUMN IF NOT EXISTS period_id INT REFERENCES finance_periods(id) ON DELETE CASCADE;
  ALTER TABLE finance_missing_expenses ADD COLUMN IF NOT EXISTS deferred_from_period_id INT REFERENCES finance_periods(id) ON DELETE SET NULL;
  CREATE TABLE IF NOT EXISTS finance_period_entries (
    id SERIAL PRIMARY KEY,
    period_id INT REFERENCES finance_periods(id) ON DELETE CASCADE,
    source VARCHAR(10) NOT NULL,
    entry_date DATE,
    name TEXT,
    description TEXT,
    amount NUMERIC NOT NULL,
    fingerprint TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS finance_period_entries_period ON finance_period_entries (period_id);
  -- 2026-10-02: the karteset rows of a period, so expense files can be compared later
  -- without re-uploading the accountant's file
  CREATE TABLE IF NOT EXISTS finance_period_karteset (
    id SERIAL PRIMARY KEY,
    period_id INT REFERENCES finance_periods(id) ON DELETE CASCADE,
    amount_rounded INT NOT NULL,
    entry_date DATE,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS finance_period_karteset_period ON finance_period_karteset (period_id);
  ALTER TABLE finance_missing_expenses DROP CONSTRAINT IF EXISTS finance_missing_expenses_fingerprint_key;
  CREATE UNIQUE INDEX IF NOT EXISTS finance_missing_period_fp ON finance_missing_expenses (period_id, fingerprint);
  ALTER TABLE finance_missing_expenses ADD COLUMN IF NOT EXISTS match_hint TEXT; -- 2026-10-04: where the same-amount karteset rows were assigned
  -- 2026-11-18: last 4 digits of the credit card a charge came from (shown beside the כאל / מקס badge)
  ALTER TABLE finance_missing_expenses ADD COLUMN IF NOT EXISTS card_last4 VARCHAR(4);
  ALTER TABLE finance_period_entries   ADD COLUMN IF NOT EXISTS card_last4 VARCHAR(4);
  DO $$
  DECLARE pid INT;
  BEGIN
    IF EXISTS (SELECT 1 FROM finance_missing_expenses WHERE period_id IS NULL) THEN
      SELECT id INTO pid FROM finance_periods WHERE name = 'היסטוריה' LIMIT 1;
      IF pid IS NULL THEN
        INSERT INTO finance_periods (name) VALUES ('היסטוריה') RETURNING id INTO pid;
      END IF;
      UPDATE finance_missing_expenses SET period_id = pid WHERE period_id IS NULL;
    END IF;
  END $$;
  -- 2026-09-17: "שלח לרואה חשבון" — log of invoice batches emailed to the accountant
  CREATE TABLE IF NOT EXISTS finance_accountant_sends (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    months TEXT[] NOT NULL,
    files_count INT NOT NULL DEFAULT 0,
    emails_sent INT NOT NULL DEFAULT 0,
    note TEXT,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ALTER TABLE finance_accountant_sends ADD COLUMN IF NOT EXISTS mailboxes TEXT[]; -- NULL = all mailboxes
  -- 2026-09-24: first-page JPEG previews of invoice files (viewer + list thumbnails)
  CREATE TABLE IF NOT EXISTS finance_invoice_previews (
    drive_file_id TEXT PRIMARY KEY,
    image BYTEA NOT NULL,
    thumb BYTEA NOT NULL,
    width INT,
    height INT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  -- 2026-09-24: invoice review trash (files moved to Drive "פח"/MM-YYYY/<mailbox>, restorable)
  CREATE TABLE IF NOT EXISTS finance_invoice_trash (
    id SERIAL PRIMARY KEY,
    drive_file_id TEXT NOT NULL,
    name TEXT NOT NULL,
    month VARCHAR(7) NOT NULL,
    mailbox VARCHAR(255) NOT NULL,
    original_folder_id TEXT NOT NULL,
    size BIGINT DEFAULT 0,
    email_subject TEXT,
    email_from TEXT,
    email_date TIMESTAMPTZ,
    gmail_message_id TEXT,
    trashed_by INT REFERENCES users(id) ON DELETE SET NULL,
    trashed_at TIMESTAMPTZ DEFAULT NOW(),
    restored_at TIMESTAMPTZ
  );
  CREATE TABLE IF NOT EXISTS finance_gmail_accounts (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    token_json TEXT NOT NULL,
    active BOOLEAN DEFAULT TRUE,
    last_scan_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS finance_scanned_emails (
    gmail_id TEXT PRIMARY KEY,
    account_email VARCHAR(255),
    is_invoice BOOLEAN DEFAULT FALSE,
    scanned_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS finance_invoice_files (
    id SERIAL PRIMARY KEY,
    gmail_message_id TEXT NOT NULL,
    account_email VARCHAR(255),
    email_subject TEXT,
    email_from TEXT,
    email_date TIMESTAMPTZ,
    filename TEXT NOT NULL,
    source_kind VARCHAR(12),
    status VARCHAR(10) NOT NULL,
    error TEXT,
    drive_file_id TEXT,
    drive_link TEXT,
    drive_folder VARCHAR(20),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (gmail_message_id, filename)
  );
  ALTER TABLE finance_scanned_emails ADD COLUMN IF NOT EXISTS classifier_version INT DEFAULT 1; -- 2026-11-18: re-examine old rejections when rules change
  -- 2026-09-22: drive_folder now holds "MM-YYYY/<mailbox address>" — VARCHAR(20) truncation
  -- made every recordFile() fail ("value too long") right after the upload succeeded.
  ALTER TABLE finance_invoice_files ALTER COLUMN drive_folder TYPE TEXT;
  CREATE TABLE IF NOT EXISTS ai_knowledge_media (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    url VARCHAR(1000) NOT NULL,
    media_type VARCHAR(20) NOT NULL DEFAULT 'video',
    source VARCHAR(20) NOT NULL DEFAULT 'upload',
    stored_name TEXT,
    uploaded_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
`).catch(err => console.error('[DB] ai_knowledge_files migration error:', err.message));

// Phase 82 (2026-11-14): several assignees per task. The first stays in assigned_to / assignee_id,
// the others in extra_assignees.
migrate(`
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS extra_assignees INT[] NOT NULL DEFAULT '{}';
  ALTER TABLE op_tasks ADD COLUMN IF NOT EXISTS extra_assignees INT[] NOT NULL DEFAULT '{}';
  ALTER TABLE op_maintenance ADD COLUMN IF NOT EXISTS extra_assignees INT[] NOT NULL DEFAULT '{}';
  ALTER TABLE op_faults ADD COLUMN IF NOT EXISTS extra_assignees INT[] NOT NULL DEFAULT '{}';
`).catch(err => console.error('[DB] extra_assignees migration error:', err.message));

// Phase 134 (2026-11-26): ניהול משימות — "בטיפול עכשיו" marks (up to 3 per user) on any task kind.
migrate(`
  CREATE TABLE IF NOT EXISTS task_focus (
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL,
    task_id INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, kind, task_id)
  );
`).catch(err => console.error('[DB] task_focus migration error:', err.message));

// Phase 135 (2026-11-27): hub tasks (personal + given to others) and the "מנהל ישיר" of each user.
migrate(`
  CREATE TABLE IF NOT EXISTS hub_tasks (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    notes TEXT,
    category VARCHAR(20) NOT NULL DEFAULT 'general',
    is_private BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_to INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_by INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lead_id INT REFERENCES leads(id) ON DELETE SET NULL,
    due_date DATE,
    requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'open',
    result TEXT,
    completed_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    cancel_reason TEXT,
    postpone_count INT NOT NULL DEFAULT 0,
    postpone_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_hub_tasks_assigned ON hub_tasks(assigned_to, status);
  CREATE INDEX IF NOT EXISTS idx_hub_tasks_created ON hub_tasks(created_by, status);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS manager_id INT REFERENCES users(id) ON DELETE SET NULL;
`).catch(err => console.error('[DB] hub_tasks migration error:', err.message));
// Phase 159 (2026-12-01): an hour on a hub task + the WhatsApp reminder that goes out at that hour.
migrate(`
  ALTER TABLE hub_tasks ADD COLUMN IF NOT EXISTS due_time TIME;
  ALTER TABLE hub_tasks ADD COLUMN IF NOT EXISTS remind_sent_at TIMESTAMPTZ;
`).catch(err => console.error('[DB] hub_tasks due_time migration error:', err.message));

// Phase 240 (2026-12-08): financial insights — merchant categories, uploaded income, tasks made from insights.
migrate(`
  CREATE TABLE IF NOT EXISTS finance_merchant_categories (
    merchant_key TEXT PRIMARY KEY,
    category VARCHAR(20) NOT NULL,
    source VARCHAR(10) NOT NULL DEFAULT 'ai',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS finance_income_entries (
    id SERIAL PRIMARY KEY,
    entry_date DATE,
    name TEXT,
    doc_type TEXT,
    amount NUMERIC NOT NULL,
    source VARCHAR(10) NOT NULL,
    fingerprint TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS finance_insight_tasks (
    insight_key TEXT PRIMARY KEY,
    hub_task_id INT REFERENCES hub_tasks(id) ON DELETE SET NULL,
    amount_monthly NUMERIC,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`).catch(err => console.error('[DB] finance insights migration error:', err.message));

// Phase 92 (2026-11-18): handing a blocked user's leads / tasks to someone else, restorable.
migrate(`
  CREATE TABLE IF NOT EXISTS user_transfers (
    id SERIAL PRIMARY KEY,
    from_user INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_user   INT REFERENCES users(id) ON DELETE SET NULL,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    counts JSONB,
    restored_at TIMESTAMPTZ,
    restored_by INT REFERENCES users(id) ON DELETE SET NULL,
    restored_counts JSONB
  );
  CREATE TABLE IF NOT EXISTS user_transfer_items (
    transfer_id INT NOT NULL REFERENCES user_transfers(id) ON DELETE CASCADE,
    entity TEXT NOT NULL,
    op TEXT NOT NULL,
    entity_id INT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS user_transfer_items_tid ON user_transfer_items(transfer_id);
`).catch(err => console.error('[DB] user_transfers migration error:', err.message));

// Phase 119 (2026-11-23): הערות מנהל — code-locked private notes per event (encrypted; see services/managerNotes.js)
migrate(require('./services/managerNotes').MIGRATION).catch(err => console.error('[DB] manager_notes migration error:', err.message));

// Phase 142 (2026-11-29): "שתף לפני שליחה" — a contract / offer draft handed to another user before sending
migrate(require('./routes/docReviews').MIGRATION).catch(err => console.error('[DB] doc_reviews migration error:', err.message));
migrate(require('./routes/docDrafts').MIGRATION).catch(err => console.error('[DB] doc_drafts migration error:', err.message));

// Phase 160 (2026-12-01): meeting recordings — a meeting and its uploaded audio parts
migrate(`
  CREATE TABLE IF NOT EXISTS meeting_recordings (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL DEFAULT 'sales',
    status VARCHAR(20) NOT NULL DEFAULT 'recording',
    source VARCHAR(20) DEFAULT 'web',
    started_by INT REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    seconds INT,
    transcript TEXT,
    summary JSONB,
    error TEXT,
    interaction_id INT,
    brief_noted_at TIMESTAMPTZ,
    audio_deleted_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS meeting_recordings_lead_idx ON meeting_recordings(lead_id);
  CREATE TABLE IF NOT EXISTS meeting_recording_chunks (
    id SERIAL PRIMARY KEY,
    recording_id INT REFERENCES meeting_recordings(id) ON DELETE CASCADE,
    seq INT NOT NULL,
    stored_name TEXT,
    mime VARCHAR(100),
    seconds INT,
    bytes INT,
    transcript TEXT,
    transcribed_at TIMESTAMPTZ,
    error TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(recording_id, seq)
  );
`).catch(err => console.error('[DB] meeting recordings migration error:', err.message));

// Phase 154 (2026-11-30): production screen — AI highlights from the sales conversations (one row per
// lead) and the checklist for the production call (its own table, so the 8-item production checklist
// and every count built on it stay as they are)
migrate(`
  CREATE TABLE IF NOT EXISTS production_highlights (
    lead_id INT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
    data JSONB NOT NULL DEFAULT '{}',
    source_count INT DEFAULT 0,
    source_hash TEXT,
    generated_at TIMESTAMPTZ DEFAULT NOW(),
    generated_by INT REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS production_call_checklist (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    item_key VARCHAR(100) NOT NULL,
    checked_at TIMESTAMPTZ,
    checked_by INT REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE(lead_id, item_key)
  );
`).catch(err => console.error('[DB] production screen migration error:', err.message));

// Phase 166 (2026-12-02): dated gpt-4o-mini / gpt-4.1-mini calls were priced as gpt-4o / gpt-4.1 in ai_usage
// (see priceFor in services/openaiClient.js). Recomputed from the stored tokens; running it again changes nothing.
migrate(`
  UPDATE ai_usage SET cost_usd = ROUND(((input_tokens / 1e6) * 0.15 + (output_tokens / 1e6) * 0.60)::numeric, 6)
   WHERE provider = 'openai' AND model LIKE 'gpt-4o-mini-20%';
  UPDATE ai_usage SET cost_usd = ROUND(((input_tokens / 1e6) * 0.40 + (output_tokens / 1e6) * 1.60)::numeric, 6)
   WHERE provider = 'openai' AND model LIKE 'gpt-4.1-mini-20%';
`).catch(err => console.error('[DB] ai_usage mini repricing error:', err.message));

// Phase 101 (2026-11-18): "שיחה חוזרת" — a lead task of kind 'callback' (customer asked to be called at a set time)
migrate(`
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS kind TEXT;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS callback_escalated_at TIMESTAMPTZ;
  -- Phase 246: users who said "לא שלי – אל תזכיר לי שוב" on somebody else's callback
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS callback_muted_by INT[] NOT NULL DEFAULT '{}';
  CREATE INDEX IF NOT EXISTS tasks_callback_open ON tasks(due_at) WHERE kind = 'callback' AND completed_at IS NULL;
`).catch(err => console.error('[DB] tasks.kind migration error:', err.message));

// One-time cleanup (2026-08-06): nightly scans that ran with the old
// Drive-readonly token errored at folder creation and wrongly stamped invoice
// emails as is_invoice=false with no file records — permanently skipping them.
// Clear those stamps once so the next scan re-evaluates them.
(async () => {
  try {
    const { rows } = await pool.query("SELECT 1 FROM settings WHERE key = 'finance_scan_reset_20260806'");
    if (!rows.length) {
      const { rowCount } = await pool.query(
        `DELETE FROM finance_scanned_emails s
         WHERE s.is_invoice = FALSE
           AND NOT EXISTS (SELECT 1 FROM finance_invoice_files f WHERE f.gmail_message_id = s.gmail_id)`);
      await pool.query("INSERT INTO settings (key, value) VALUES ('finance_scan_reset_20260806', 'done') ON CONFLICT (key) DO NOTHING");
      console.log(`[FinanceScan] one-time reset: cleared ${rowCount} scanned-email stamps`);
    }
  } catch (err) {
    console.error('[FinanceScan] one-time reset error:', err.message);
  }
})();

require('./services/financeInvoiceScanner').startDailyInvoiceScan();

const { pollGoogleCalendar, importHolidays } = require('./services/calendarPollService');
importHolidays();
pollGoogleCalendar();
setInterval(pollGoogleCalendar, 5 * 60 * 1000);
// Call recordings whose download/upload failed are retried while Twilio still has them
setTimeout(() => require('./services/callAnalysis').retryFailedRecordings(), 90 * 1000);
setInterval(() => require('./services/callAnalysis').retryFailedRecordings(), 10 * 60 * 1000);
// Recording retention: audio of lost leads after 1 month / completed events after 2 months is
// deleted, transcripts stay (services/recordingRetention.js)
setTimeout(() => require('./services/recordingRetention').runRecordingRetention(), 10 * 60 * 1000);
setInterval(() => require('./services/recordingRetention').runRecordingRetention(), 24 * 60 * 60 * 1000);
// Meeting recordings (Phase 160): a recording whose recorder disappeared is summarised from what
// arrived; the audio follows the same retention rule as call recordings
setInterval(() => require('./services/meetingRecordings').sweep(), 5 * 60 * 1000);
// Phase 223: incoming WhatsApp files that could not be fetched when they arrived — try again
// two minutes after boot and then every hour (last 14 days).
setTimeout(() => require('./services/waInboundMedia').sweep().catch(() => {}), 2 * 60 * 1000);
setInterval(() => require('./services/waInboundMedia').sweep().catch(() => {}), 60 * 60 * 1000);
setTimeout(() => require('./services/meetingRecordings').runRetention(), 12 * 60 * 1000);
setInterval(() => require('./services/meetingRecordings').runRetention(), 24 * 60 * 60 * 1000);

const app = express();
app.use(cors());
// Phase 226: the default 100 KB cut off long documents sent to the assistants (a contract with all
// its texts plus the conversation) — the request was refused before it reached the route.
app.use(express.json({ limit: '5mb' }));
app.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'הבקשה גדולה מדי לשרת. נסה שוב עם פחות טקסט.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'בקשה לא תקינה' });
  next(err);
});

// PHASE108-START
// API responses must never be kept by the browser. Express adds an ETag to every res.json(), and
// with no Cache-Control Chrome stored the response — headers included — and answered the next
// request for the same URL from that copy. One of those headers is X-Refresh-Token: on a shared
// PC the next user who logged in was handed the PREVIOUS user's session token from the cache
// (Emili's laptop, 22.11: thrown out as "blocked" because the cached token belonged to a blocked
// user). Routes that really want caching (images) set their own Cache-Control afterwards.
app.set('etag', false);
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
// PHASE108-END

// Public
app.use('/api/auth',      authRoutes);
app.use('/api/whatsapp',  whatsappRoutes);
app.use('/api/rsvp',      rsvpRoutes);  // webhook endpoints inside are public; auth applied per-route
// Phase 227: event guest check-in by NFC — POST / and GET /info are PUBLIC, the staff lists need a login
const checkinRoutes = require('./routes/checkin');
migrate(checkinRoutes.SCHEMA_SQL).catch(err => console.error('[Checkin] migration error:', err.message));
app.use('/api/checkin',   checkinRoutes);
app.use('/api/tasks',     require('./routes/tasks'));       // global task list (auth per-route)
app.use('/api/tasks',     require('./routes/taskPostpone')); // public postpone links (WhatsApp)
app.use('/api/my-tasks',  requireAuth, require('./routes/myTasks')); // Phase 55: my tasks + overdue gate
app.use('/api/task-hub',  requireAuth, require('./routes/taskHub')); // Phase 134: ניהול משימות (היום שלי + לוח הפקה)

// Protected
app.use('/api/files',               requireAuth, fileDownloadRoutes);
app.use('/api/filebox',             requireAuth, require('./routes/filebox')); // Phase 62: download / view / send any file
app.use('/api/leads/:id/price-offer', requireAuth, priceOfferRoutes);
app.use('/api/leads/:id/contracts',   requireAuth, contractLeadRouter);
app.use('/api/leads/:id/doc-reviews', requireAuth, require('./routes/docReviews').router); // Phase 142: "שתף לפני שליחה"
app.use('/api/leads/:id/doc-drafts',  requireAuth, require('./routes/docDrafts').router);  // Phase 248: "שמור טיוטה"
app.use('/api/contracts',             contractPublicRouter);
app.use('/api/leads/:id/production-checklist', requireAuth, productionChecklistRoutes);
app.use('/api/leads/:id/event-brief',          requireAuth, eventBriefRoutes);
app.use('/api/leads/:id/supplier-reminders',   requireAuth, require('./routes/supplierReminders')); // Phase 240
app.use('/api/meetings',                       requireAuth, require('./routes/meetings')); // Phase 160: הקלטת פגישות
app.use('/api/leads/:id/production',           requireAuth, require('./routes/productionScreen')); // Phase 154: מסך הפקה
app.use('/api/leads',               requireAuth, leadsRoutes);
app.use('/api/leads/:leadId/files', requireAuth, filesRoutes);
app.get('/api/version', (req, res) => {
  const { versionInfo, readChangelog } = require('./utils/version');
  res.json({ ...versionInfo(), changelog: readChangelog(10) });
});
app.use('/api/admin',               requireAuth, adminRoutes);
app.get('/api/drive/debug',         requireAuth, driveDebugHandler); // Phase 136: was open to anyone
app.use('/api/drive',               requireAuth, driveRoutes);
app.use('/api/users',               requireAuth, usersRoutes);
app.use('/api/analytics',           requireAuth, analyticsRoutes);
app.use('/api/sales',               requireAuth, require('./routes/sales'));
app.use('/api/presence',            requireAuth, require('./routes/presence'));
app.use('/api/suppliers',           requireAuth, require('./routes/suppliers'));
app.use('/api/operations',          requireAuth, operationsRoutes);
app.use('/api/production',          requireAuth, require('./routes/production'));
app.use('/api/greeninvoice',        requireAuth, require('./routes/greeninvoice'));
app.use('/api/candidates',          requireAuth, require('./routes/candidates')); // managers only (checked inside)
// Public OAuth callback for connecting extra finance mailboxes (Google redirects
// the browser here; access is validated via the signed `state` param).
app.get('/api/finance/gmail/oauth/callback', require('./services/financeInvoiceScanner').oauthCallbackHandler);
app.get('/api/finance/invoice-preview/:driveId', require('./routes/finance').previewHandler); // token in query, see route
app.use('/api/finance',             requireAuth, require('./routes/finance'));
app.use('/api/ai',                  requireAuth, aiRoutes);
app.use('/api/chat',               chatRoutes);  // auth applied inside route
app.use('/api/payment-signals',    requireAuth, require('./routes/paymentSignals'));
app.use('/api/public',             require('./routes/public'));      // landing-page form, no auth
const { callsApiRouter, callsHooksRouter } = require('./routes/calls');
app.use('/api/calls', callsHooksRouter);                              // Twilio webhooks (signature-validated)
app.use('/api/calls', callsApiRouter);                                // browser API (JWT)
app.use('/api/costs',              requireAuth, require('./routes/costs')); // costs panel (managers)
// Phase 84: נוכחות — NFC clock-in/out, vacation and sick days (tables created here, on the migration chain)
const attendanceRoutes = require('./routes/attendance');
// Phase 139: the deal closed with a supplier for ONE event (amount, free-text terms, paid mark)
// lives on the lead↔supplier link. Suppliers picked in an event brief are linked to the event too
// (one-time backfill for briefs saved before this phase, guarded by a settings flag).
migrate(`
  ALTER TABLE lead_suppliers ADD COLUMN IF NOT EXISTS amount NUMERIC(12,2);
  ALTER TABLE lead_suppliers ADD COLUMN IF NOT EXISTS deal_notes TEXT;
  ALTER TABLE lead_suppliers ADD COLUMN IF NOT EXISTS paid BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE lead_suppliers ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
  ALTER TABLE lead_suppliers ADD COLUMN IF NOT EXISTS deal_updated_at TIMESTAMPTZ;
  ALTER TABLE lead_suppliers ADD COLUMN IF NOT EXISTS deal_updated_by INT REFERENCES users(id) ON DELETE SET NULL;
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM settings WHERE key = 'brief_suppliers_linked') THEN
      INSERT INTO lead_suppliers (lead_id, supplier_id)
      SELECT DISTINCT b.lead_id, (e->>'id')::int
        FROM event_briefs b
        CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(b.data->'categorySuppliers') = 'object'
                                           THEN b.data->'categorySuppliers' ELSE '{}'::jsonb END) c
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.value) = 'array'
                                                     THEN c.value ELSE '[]'::jsonb END) e
       WHERE (e->>'id') ~ '^[0-9]{1,9}$'
         AND EXISTS (SELECT 1 FROM suppliers s WHERE s.id = (e->>'id')::int)
      ON CONFLICT DO NOTHING;
      INSERT INTO settings (key, value) VALUES ('brief_suppliers_linked', '1') ON CONFLICT (key) DO NOTHING;
    END IF;
  END $$
`).catch(err => console.error('[DB] supplier deals migration error:', err.message));

migrate(attendanceRoutes.SCHEMA_SQL).catch(err => console.error('[Attendance] migration error:', err.message));
app.use('/api/attendance',         requireAuth, attendanceRoutes);
app.use('/api/attendance-guest',   require('./routes/attendanceGuest')); // Phase 204: PUBLIC — clock-in without a CRM user (name + phone)
// Phase 172: עובדים — employee files, starting with the onboarding a manager opens
const employeesRoutes = require('./routes/employees');
migrate(employeesRoutes.SCHEMA_SQL).catch(err => console.error('[Employees] migration error:', err.message));
app.use('/api/employees',          requireAuth, employeesRoutes);
app.use('/api/my-onboarding',      requireAuth, require('./routes/myOnboarding')); // Phase 174: the employee's own side
app.use('/api/employee-file',      require('./routes/employeeFile')); // Phase 233: a document by a five-minute ticket (no login header on a followed link)
app.use('/api/callbacks',          requireAuth, require('./routes/callbacks')); // Phase 101: שיחה חוזרת
app.use('/api/manager-notes',      requireAuth, require('./routes/managerNotes')); // Phase 119: הערות מנהל (code-locked)
// Phase 144: סידור עבודה — shift slots per event, WhatsApp offers to the suppliers (waiters /
// bartenders) in waves by rank, first to answer gets the slot. Worker links are public.
migrate(require('./services/shiftService').MIGRATION).catch(err => console.error('[DB] shifts migration error:', err.message));
app.use('/api/shifts', require('./routes/shifts').pub);   // /api/shifts/o/:token — public worker links
app.use('/api/shifts', require('./routes/shifts').api);   // everything else — login inside
// Phase 219: צ'ק ביטחון — reminder to the customer through whoever is responsible for the event
migrate(require('./services/securityCheckService').MIGRATION).catch(err => console.error('[DB] security check migration error:', err.message));
app.use('/api/security-check', requireAuth, require('./routes/securityCheck'));
app.use('/api/calendar', (req, res, next) => {
  // ICS download and lead confirmation are public — no auth required
  if (/^\/meetings\/[^/]+\/(ics|confirm|confirm-date|decline)$/.test(req.path)) return next();
  requireAuth(req, res, next);
}, calendarRoutes);

// Serve uploaded files — 404 handler prevents missing files falling through to React SPA
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
app.use('/uploads', (req, res) => res.status(404).send('File not found'));

// Public landing page (2026-09-14) — server/landing/. The root URL shows the marketing
// page to visitors; anyone who has logged in on this browser carries the `crm_app`
// cookie (set by LoginPage, cleared on logout) and keeps getting the app at `/`.
// Deep links with a query string (/?lead=ID, /?pendingDocs=1) always go to the app.
const landingDir  = path.join(__dirname, 'landing');
let landingHtml = '';
try {
  landingHtml = fs.readFileSync(path.join(landingDir, 'index.html'), 'utf8');
  const ga = process.env.GA_MEASUREMENT_ID || 'G-GJS5B65VR9'; // GA4 property "ProEvent" (2026-10-30); env var overrides
  if (ga) {
    landingHtml = landingHtml.replace('<!--GA-->',
      `<script async src="https://www.googletagmanager.com/gtag/js?id=${ga}"></script>\n<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${ga}');</script>`);
  }
} catch (e) { console.error('[Landing] index.html missing:', e.message); }
app.use('/site', express.static(landingDir, { maxAge: '1d' }));
app.get('/robots.txt',  (req, res) => res.sendFile(path.join(landingDir, 'robots.txt')));
// Blog + content pages and the dynamic sitemap (2026-10-21) — server/landing/pages.js
try { require('./landing/pages').mount(app); }
catch (e) { console.error('[Landing] pages module failed:', e.message); app.get('/sitemap.xml', (req, res) => res.sendFile(path.join(landingDir, 'sitemap.xml'))); }
app.get('/', (req, res, next) => {
  const hasApp = /(^|;\s*)crm_app=1/.test(req.headers.cookie || '');
  if (hasApp || Object.keys(req.query).length || !landingHtml) return next();
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(landingHtml);
});

// Serve React build
const clientBuild = path.join(__dirname, '../client/dist');
app.use(express.static(clientBuild));
app.get('/{*splat}', (req, res) => res.sendFile(path.join(clientBuild, 'index.html')));

const PORT = process.env.PORT || 3001;
const server = app.listen(PORT, async () => {
  console.log(`CRM server running on port ${PORT}`);
  try {
    const { rows } = await pool.query("SELECT value FROM settings WHERE key='google_token'");
    if (rows[0]?.value) fs.writeFileSync(path.join(__dirname, 'google_token.json'), rows[0].value);
  } catch {}
  startCronJobs();
  // Twilio: create the API key / TwiML app once and point the number's webhooks at us
  require('./services/twilioService').ensureSetup().catch(err => console.error('[Twilio] setup error:', err.message));
});

// Railway sends SIGTERM to the old instance when a new deploy goes live. Close the HTTP server
// and hand the DB connections back right away, so the two instances don't together exceed
// Supabase's client limit ("max clients reached").
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Process] ${signal} received, shutting down`);
  server.close();
  pool.end().catch(() => {}).finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

function startCronJobs() {
  // Phase 84: mark shifts left open past the limit as "חסרה יציאה" and tell the employee + managers
  setInterval(() => attendanceRoutes.runOpenShiftCheck(), 30 * 60 * 1000);
  setTimeout(() => attendanceRoutes.runOpenShiftCheck(), 60 * 1000);

  // Phase 144: סידור עבודה — next wave (A → B after 5h, B → C after 8h, not at night) + day-before reminders
  const { runShiftTick } = require('./services/shiftService');
  setInterval(runShiftTick, 5 * 60 * 1000);
  setTimeout(runShiftTick, 75 * 1000);

  const tokenPath = path.join(__dirname, 'google_token.json');
  const hasGoogle = fs.existsSync(tokenPath);

  // Poll Gmail every 10 minutes
  if (hasGoogle) {
    const { pollGmail } = require('./services/gmailService');
    pollGmail(); // run immediately on start
    setInterval(pollGmail, 10 * 60 * 1000);
    console.log('[Cron] Gmail polling started');

    // Phase 163: once a day an AI pass over the mailbox finds inquiries that are not in the CRM
    // (free-text emails included); on its first boot it also restores the Call Event inquiries
    // of November 2026 that were swallowed into unrelated leads.
    require('./services/emailLeadCheck').start();

    // Sync Drive folders every 5 minutes
    const { syncDriveFolders } = require('./services/driveService');
    syncDriveFolders().catch(err => console.error('[Drive sync] initial run error:', err.message));
    setInterval(() => syncDriveFolders().catch(e => console.error('[Drive sync]', e.message)), 5 * 60 * 1000);
    console.log('[Cron] Drive folder sync started');
  } else {
    console.log('[Cron] Gmail skipped — no google_token.json');
  }

  // WhatsApp: use webhook when SERVER_URL is set (production), otherwise long-poll (local dev)
  if (process.env.SERVER_URL) {
    const axios = require('axios');
    const base  = `${process.env.GREEN_API_URL}/waInstance${process.env.GREEN_API_INSTANCE}`;
    const token = process.env.GREEN_API_TOKEN;
    axios.post(`${base}/setSettings/${token}`, {
      webhookUrl: `${process.env.SERVER_URL}/api/whatsapp/webhook`,
      incomingWebhook: 'yes',
      outgoingWebhook: 'no',
      outgoingMessageWebhook: 'yes',
      stateWebhook: 'no',
      sendFromUTC: 'yes',
    }).then(() => console.log('[WhatsApp] Webhook registered:', process.env.SERVER_URL))
      .catch(err => console.error('[WhatsApp] Webhook registration failed:', err.message));
  } else {
    const { pollWhatsApp } = require('./services/whatsappPoller');
    pollWhatsApp();
    console.log('[Cron] WhatsApp polling started (local)');
  }

  // Run reminders every 30 minutes (2min delay on start to avoid re-firing on server restart)
  const { runReminders } = require('./services/reminderService');
  setTimeout(() => {
    runReminders();
    setInterval(runReminders, 2 * 60 * 1000);
  }, 30 * 1000);
  console.log('[Cron] Reminder service started');

  // Phase 55: daily task nudges (09:30 Israel, one digest per person, sent one by one)
  // Phase 153: WhatsApp for "שיחה חוזרת" — 10 min after the time, to the other sales users, if still open
  const { runCallbackReminders } = require('./routes/callbacks');
  setTimeout(() => { runCallbackReminders(); setInterval(runCallbackReminders, 60 * 1000); }, 45 * 1000);
  // Phase 159: a hub task with an hour — WhatsApp to the assignee at that hour
  const remindDueHubTasks = require('./routes/taskHub').remindDue;
  setTimeout(() => { remindDueHubTasks(); setInterval(remindDueHubTasks, 60 * 1000); }, 50 * 1000);
  const { runTaskNudges } = require('./services/taskNudgeService');
  setTimeout(() => { runTaskNudges(); setInterval(runTaskNudges, 10 * 60 * 1000); }, 60 * 1000);

  // AI sales briefings — check hourly; each fires once/day at its configured Israel hour
  const { runSalesBriefings } = require('./services/salesBriefingService');
  setTimeout(() => {
    runSalesBriefings();
    setInterval(runSalesBriefings, 15 * 60 * 1000);
  }, 60 * 1000);
  console.log('[Cron] Sales briefing service started');

  // Production briefing (8:00) + "event ended, close it" reminders (10:00) — same 15-min tick
  const { runProductionBriefings } = require('./services/productionBriefingService');
  setTimeout(() => {
    runProductionBriefings();
    setInterval(runProductionBriefings, 15 * 60 * 1000);
  }, 90 * 1000);
  console.log('[Cron] Production briefing service started');

  // WhatsApp message recovery — scan last 24h every 30 minutes, import anything the webhook missed
  const { syncWhatsAppMessages } = require('./services/waSyncService');
  setTimeout(() => {
    syncWhatsAppMessages();
    setInterval(syncWhatsAppMessages, 30 * 60 * 1000);
  }, 2 * 60 * 1000); // 2-minute startup delay
  console.log('[Cron] WhatsApp sync service started');

  // Phase 151 — "בקשות לחשבונית": reminders to customers who have not filled the invoice-details
  // form (one a day at the hour of the first message, at most 2). Requests are opened in
  // PATCH /api/leads/:id and closed when a חשבונית מס קבלה is issued.
  const { runDetailReminders } = require('./services/paymentSignals');
  setTimeout(() => {
    runDetailReminders();
    setInterval(runDetailReminders, 5 * 60 * 1000);
  }, 3 * 60 * 1000);
  console.log('[Cron] Invoice-request reminders started');

  // Meeting reminders + customer RSVP — day-before (10:00) and day-of (09:00) customer reminders,
  // host reminder + nudge. Checked every 15 minutes (meetingRsvpService).
  const { runMeetingReminderTick } = require('./services/meetingRsvpService');
  setTimeout(() => {
    runMeetingReminderTick();
    setInterval(runMeetingReminderTick, 15 * 60 * 1000);
  }, 2 * 60 * 1000);
  console.log('[Cron] Meeting reminder service started');

  // Security cheque (Phase 219): WhatsApp to the responsible person 7 days before the event, and to
  // the managers 2 days before when nothing was sent / received. Once per event, 09:00–20:00.
  const { runSecurityCheckTick } = require('./services/securityCheckService');
  setTimeout(() => { runSecurityCheckTick(); setInterval(runSecurityCheckTick, 30 * 60 * 1000); }, 3 * 60 * 1000);
}
