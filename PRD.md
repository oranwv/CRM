# Sharabiya CRM — Product Requirements Document

> **Last updated:** 2026-10-21
> **Live at:** https://www.proevent.co.il
> **Hosting:** Railway (auto-deploy from GitHub `main` branch)
> **DB + Storage:** Supabase (PostgreSQL + Storage bucket `crm-files`)

---

## Product Overview

A custom CRM for Sharabiya, an event venue at פנחס בן יאיר 3, תל אביב. Manages the full lifecycle from first lead inquiry through signed contract and event production. Mobile-first, Hebrew RTL, multi-user, with automatic lead capture from all channels and AI assistance for messaging.

It has since grown well past a lead pipeline. The app is organized into eight **modes**
(see "App Modes"), each aimed at a different job: מכירות (leads, AI worklist, analytics),
הפקה (events, brief, seating), תפעול (maintenance, faults, checklists), ספקים (suppliers),
אישורי הגעה (guest RSVP), ניהול (employee activity), כספים (bank reconciliation + invoice
filing) and רווחים (profit per event). Along the way it also issues **price offers**,
**contracts** with a public signing page, and **financial documents** through GreenInvoice.

---

## Users & Roles

- Multiple staff members (sales + production + operations + finance)
- All leads visible to everyone
- Each lead has an assigned owner
- Every action attributed to the logged-in user (name shown on all entries)
- Admin can delete leads; all roles can create and interact

### Roles

`users.role` (single, legacy — `CHECK (role IN ('admin','manager','sales','production'))`) plus
`users.roles TEXT[]` (the current, multi-role field). Code reads
`user.roles?.length ? user.roles : [user.role]`, so a user with an empty array
still works off the legacy column. `users.blocked BOOLEAN` disables login without
deleting the account.

| Role | Grants |
|---|---|
| `admin` | Everything, including `/admin`, user management, lead deletion |
| `manager` | Everything except admin-only settings; approves financial documents |
| `sales_manager` | Sales manager (מנהל מכירות): Sales + profit modes, and sees **every rep's leads** in the AI worklist, the WhatsApp briefing and the AI chat — like a manager, but without ניהול/כספים/approvals. Lives only in `roles[]`, never in the legacy `role` column |
| `sales` | Sales mode: leads, AI worklist, calendar, analytics, tasks, profit |
| `production` | Production mode: events, tasks, calendar, event brief, seating |
| `operations` | Operations mode (תפעול): op tasks, maintenance, faults, checklists |
| `suppliers` | Suppliers mode |
| `rsvp` | RSVP mode (אישורי הגעה) |
| `finance` | Finance mode (כספים): reconciliation + invoice scan |

`admin` and `manager` implicitly get every mode.

### App Modes (`client/src/context/AppModeContext.jsx`)

The app is not a single flat navigation. The top bar switches a **mode**, and the
mode decides which bottom tabs exist. The chosen mode is stored in
`localStorage.crm_mode`; on load, a mode the user is not permitted is discarded and
the first permitted mode is used instead.

| Mode | Bottom tabs |
|---|---|
| מכירות | 👥 לידים `/` · 💡 AI מכירות `/sales-worklist` · 📅 לוח שנה · 📊 אנליטיקס · ✅ משימות |
| הפקה | 🎉 אירועים `/events` · ✅ משימות · 📅 לוח שנה |
| תפעול | 🔧 תפעול `/operations` · 📅 לוח שנה |
| ספקים | 🏢 ספקים `/suppliers` |
| אישורי הגעה | 📋 אישורי הגעה `/rsvps` |
| ניהול | 📈 ניהול `/management` · 💡 AI מכירות |
| כספים | 💰 כספים `/finance` |
| רווחים | 💰 רווחים `/sales-performance` |

Row 2 of the nav (admin only) holds ⚙️ הגדרות `/admin`.

---

## Infrastructure & Environment Variables

### Railway Environment Variables (required)
| Variable | Description |
|---|---|
| `DATABASE_URL` | Supabase PostgreSQL connection string |
| `JWT_SECRET` | Secret for JWT auth tokens + task action tokens |
| `GREEN_API_URL` | Green API base URL (e.g. https://api.green-api.com) |
| `GREEN_API_INSTANCE` | Green API instance ID |
| `GREEN_API_TOKEN` | Green API token |
| `SERVER_URL` | Public URL of the server (e.g. https://www.proevent.co.il) — triggers webhook mode |
| `GOOGLE_CREDENTIALS_B64` | Base64-encoded `credentials.json` (Google OAuth app credentials) |
| `GOOGLE_TOKEN_B64` | Base64-encoded `google_token.json` (Google OAuth refresh token) |
| `OPENAI_API_KEY` | OpenAI key — **every** AI feature runs on it (chat, reply/improve/translate, Whisper transcription, cost generation, invoice classification, deal advisor) |
| `SUPABASE_URL` | Supabase project URL (e.g. https://xxx.supabase.co) |
| `SUPABASE_SERVICE_KEY` | Supabase service_role key — used server-side only for storage operations |
| `GREENINVOICE_API_KEY` | GreenInvoice API key (financial documents) |
| `GREENINVOICE_SECRET` | GreenInvoice API secret |
| `META_RSVP_ACCESS_TOKEN` | Meta WhatsApp Cloud API token — RSVP campaigns |
| `META_RSVP_PHONE_NUMBER_ID` | Meta WhatsApp sender ID for RSVP |
| `META_RSVP_INVITATION_TEMPLATE` | Approved Meta template name for the invitation |
| `META_RSVP_REMINDER_TEMPLATE` | Approved Meta template name for the reminder |
| `META_RSVP_WEBHOOK_VERIFY_TOKEN` | Verify token for the Meta RSVP webhook |
| `PUPPETEER_EXECUTABLE_PATH` | Chromium path for contract/offer PDF rendering (`puppeteer-core`) |
| `GOOGLE_REFRESH_TOKEN` | Alternative to `GOOGLE_TOKEN_B64` — plain refresh token, token file built from it |
| `PORT` | HTTP port (Railway sets it) |
| `TWILIO_ACCOUNT_SID` | Twilio account — in-app calling (Phase 33). With the two below, enables calling |
| `TWILIO_AUTH_TOKEN` | Twilio auth token — REST + webhook signature validation |
| `TWILIO_PHONE_NUMBER` | The venue's Israeli number in E.164 (`+97233823777`). API key + TwiML app are self-created on boot and stored in `settings` |

> **`ANTHROPIC_API_KEY` is no longer used.** The AI layer moved to OpenAI
> (2026-06 onward). `@anthropic-ai/sdk` is still in `package.json` but nothing in
> `server/` references Anthropic. See "AI Features" below.

### Google Credential Reconstruction
On every server boot, `server/index.js` reconstructs `credentials.json` and `google_token.json` from the base64 env vars so the Google APIs (Gmail, Calendar) work on Railway's ephemeral filesystem.

---

## Lead Sources

| Source | Channel | Auto/Manual |
|---|---|---|
| Website popup form | Email — subject "הודעה חדשה פופאפ" | Auto |
| Website contact form | Email — subject "פנייה חדשה מאתר שרביה" | Auto |
| Call Event supplier | Email from info@hafakot.co.il | Auto |
| Telekol voicemail | Email from telekol@telekol.co.il | Auto |
| WhatsApp | Green API webhook (production) / long-poll (local dev) | Auto |
| Facebook Messenger | Meta Graph API webhook | Planned |
| Instagram DM | Meta Graph API webhook | Planned |
| Manual entry | CRM form | Manual |
| ProEvent landing page demo form | `POST /api/public/demo-request` (no auth) | Auto — source `landing`, stage new, priority hot, event_type "דמו ProEvent"; existing phone → note on the existing lead; admins get a WhatsApp |

Allowed `leads.source` values: `website_popup`, `website_form`, `call_event`, `telekol`,
`vonage`, `whatsapp`, `facebook`, `instagram`, `manual`, `landing`.

**Instagram** is not a webhook. Click-to-WhatsApp leads coming from Instagram are
identified by the CTA text of the first inbound message (stored in `notes` as
"הודעה ראשונה: …", the template containing "אפשר לקבל מידע נוסף על זה") and reclassified
to `source = 'instagram'` — once historically by an idempotent boot backfill, and going
forward in `server/utils/leadSource.js`.

**Match rule:** Normalize phone to E.164 Israeli format (remove non-digits, replace leading 0 with 972). If phone matches existing lead → attach as interaction. If unknown → create new lead at stage `new`.

**Deduplication:** All incoming WhatsApp messages checked against `messages.external_id` before insert.

---

## Email Parsing (`server/services/gmailService.js`)

Gmail is polled every 10 minutes. Each email is parsed, a lead is created or matched, and an inbound `lead_interactions` row is inserted with the real Gmail `internalDate`.

### Poll query — three bugs fixed 2026-08-08 (`45bcb62`, `0d1ce93`)
Call Event leads were intermittently never entering the CRM. Three separate causes:

1. The query used `is:unread`, so any email a human opened before the 10-minute poll was
   never fetched. It now scans **all** mail in a rolling **7-day window**
   (`q: after:<ts>`) with pagination — `processed_emails` is what dedups, not the read flag.
2. The catch block marked an email as processed **even when processing threw**, which
   dropped it permanently and silently. It no longer marks on error, so the next poll retries.
3. A new inquiry from a lead already marked `lost` was invisible. Such a lead is now
   **reopened** `lost → new` with a note.

⚠ Two example emails (אלמוג 849, נורית 883) are still stuck in `processed_emails` from the
old error-marking bug; both leads already exist.

### Call Event (info@hafakot.co.il — subject contains "CALL EVENT")
- Name: line after `להלן פרטי הליד:` before `מתעניין`
- Phone: `טלפון: {value}`
- Email: `מייל: {value}`
- Guest count: `כמות מוזמנים: {value}`
- Event type: `סוג האירוע: {value}`

### New Sharviya website — FormSubmit (from `submissions@formsubmit.co`, added 2026-09-14)
The rebuilt site delivers both forms through FormSubmit. Checked **before** the old-site
rules (same subjects). Subject containing "פופאפ" → `website_popup`; "פנייה חדשה" →
`website_form`. `parseFormSubmit()` reads "label:" / value pairs (value on the same line or
the next one; a label has no digits and is followed by a space, so "6:00 am" and
"https://…" are values): שם / שם מלא → name, טלפון → phone, פרטי הפנייה → notes,
תאריך ("ספטמבר 14, 2026", Hebrew or English month names) → `event_date`, זמן → `event_time`
(also appended to notes as "שעה: …"). Unknown labels are ignored. Old-site rules below still
apply to non-FormSubmit senders.

### Website Popup — old site (subject contains "הודעה חדשה פופאפ")
- Uses line-position parsing: finds "אני" line, name = next line, phone = line after
- Fallback: first two valid lines before "---" separator

### Website Contact Form — old site (subject contains "פנייה חדשה מאתר שרביה")
- Name: `שם מלא: {value}`
- Phone: `טלפון: {value}`
- Notes: `פרטי הפנייה: {value}`

### Telekol (subject contains "טלקול")
- Phone: regex `/מספר טלפון לחזרה\s*(\d[\d\-]+)/`
- Name: `שם הפונה : {value}`
- Event type: `סוג אירוע: {value}`

---

## Pipeline Stages

| # | Key | Hebrew (UI label) | Auto-advance |
|---|---|---|---|
| 1 | new | חדש | Advance out of `new` is **manual** (see commit `f92f2fc`) |
| 2 | new_no_answer | חדש ולא עונה | Manual |
| 3 | contacted | בוצעה שיחה ראשונית | Manual |
| 4 | meeting_scheduled | נקבעה פגישה | Manual |
| 5 | meeting | בוצעה פגישה | Manual |
| 6 | offer_sent | נשלחה הצעת מחיר | Manual |
| 7 | negotiation | מו"מ | Manual |
| 8 | contract_sent | נשלח חוזה | Manual |
| 9 | process_no_answer | בתהליך ונעלם / לא עונה | Manual — side status, shown last (Phase 125) |
| 8b | contract_signed | נחתם חוזה | Auto on digital signature / manual with question (Phase 125) |
| 10 | deposit | התקבלה מקדמה | Manual |
| 11 | production | הפקה | Manual |
| 12 | completed | אירוע הסתיים והתקבל תשלום | Manual |
| — | lost | לא סגרו | Manual — requires reason |

**Tab grouping** (`LeadsPage.jsx`): active = `new … process_no_answer`;
closed = `deposit`, `production`, `completed`; lost = `lost`.

**"Closed" for reporting** = stage IN (`deposit`,`production`,`completed`).
There is no stage-history table — the analytics funnel derives dates from the
`price_offers` / `contracts` tables, and the close month from
`MIN(contracts.signed_at)` with a fallback to the `'… ← התקבלה מקדמה'` stage note.

**Priority** (`leads.priority`): `normal` | `hot` | `urgent` | `cold`.

### Stage Change Audit Trail
Every manual stage change via `PATCH /api/leads/:id` is logged as a `note` interaction in the timeline:
`🔄 שינוי שלב: {from} ← {to}` with `created_by = req.user.id`

Auto-advances (new→contacted) are NOT logged — they are system-triggered, not user-initiated.

### Lost Reasons
`מחיר/תקציב` | `תאריך תפוס` | `בחר מתחרה` | `נעלם` | `שינוי תוכניות` | `אחר` + free-text field

---

## Data Model

### leads
```
id SERIAL PRIMARY KEY
name VARCHAR(255)
phone VARCHAR(50)
email VARCHAR(255)
event_date DATE
event_date_text TEXT         -- free-text date when the customer has not fixed one ("סוף אוגוסט")
event_time TEXT
event_end_time TEXT
event_type VARCHAR(100)
event_name VARCHAR(255)      -- display name of the event; seeded from leads.name
guest_count VARCHAR(50)
budget VARCHAR(100)
source VARCHAR(50)           -- website_popup | website_form | call_event | telekol | whatsapp | facebook | instagram | manual
stage VARCHAR(30)            -- see pipeline above
lost_reason VARCHAR(50)
lost_reason_text TEXT
priority VARCHAR(20)         -- normal | hot | urgent
assigned_to INT → users.id
notes TEXT
avatar_url VARCHAR(500)
deposit_amount NUMERIC
deposit_date DATE
deposit_confirmed BOOLEAN DEFAULT FALSE
production_notes TEXT
remaining_balance_override NUMERIC        -- manual override of the computed balance
remaining_balance_override_by INT → users.id
remaining_balance_override_at TIMESTAMPTZ
meeting_event_id TEXT        -- Google Calendar event ID for scheduled meeting
meeting_rsvp_status VARCHAR(20) -- needsAction | accepted | declined | tentative
created_by INT → users.id
created_at TIMESTAMPTZ
updated_at TIMESTAMPTZ
```

### lead_interactions
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
type VARCHAR(30)             -- call | meeting | note | email | whatsapp | facebook | instagram
direction VARCHAR(10)        -- inbound | outbound
body TEXT
is_read BOOLEAN DEFAULT TRUE
source VARCHAR(20)
created_by INT → users.id    -- NULL for system/auto entries
created_at TIMESTAMPTZ
```
Allowed `type`: `call` | `call_attempt` | `meeting` | `note` | `email` | `whatsapp` | `facebook` | `instagram`

### messages
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
channel VARCHAR(20)          -- whatsapp
direction VARCHAR(10)        -- inbound | outbound
body TEXT                    -- plain text, or [[FILE:id|name]] for media
external_id TEXT             -- Green API message ID (dedup key)
contact_value TEXT           -- which phone/email this row was sent to (multi-recipient sends)
is_read BOOLEAN DEFAULT TRUE
timestamp TIMESTAMPTZ
sent_by INT → users.id       -- NULL for inbound / system; set for CRM-initiated outbound sends
```

### meetings
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
google_event_id TEXT
title TEXT
start_time TIMESTAMPTZ
end_time TIMESTAMPTZ
location TEXT DEFAULT 'שרביה, פנחס בן יאיר 3, תל אביב'
confirm_token TEXT           -- UUID for lead self-confirmation link
reminder_sent_at TIMESTAMPTZ
confirmed_at TIMESTAMPTZ
created_at TIMESTAMPTZ
```

### tasks
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
title TEXT
due_at TIMESTAMPTZ
remind_via VARCHAR(20)       -- app | whatsapp
remind_sent_at TIMESTAMPTZ   -- set atomically when reminder fires; NULL = not yet sent
result TEXT
completed_at TIMESTAMPTZ
assigned_to INT → users.id
created_by INT → users.id
created_at TIMESTAMPTZ
```

### files
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
filename VARCHAR(500)
url VARCHAR(500)             -- empty string (legacy field; access via signed URL endpoint)
stored_name TEXT             -- Supabase Storage object key (e.g. "1745123456789-847291.pdf")
file_type VARCHAR(100)
uploaded_by INT → users.id   -- NULL for files auto-created from inbound WA media
created_at TIMESTAMPTZ
```

### calendar_events
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
google_event_id TEXT
type VARCHAR(20)             -- option | confirmed
event_date DATE
created_by INT → users.id
created_at TIMESTAMPTZ
```

### users
```
id SERIAL PRIMARY KEY
username VARCHAR(100) UNIQUE
display_name VARCHAR(200)
password_hash TEXT
role VARCHAR(20)             -- admin | manager | sales | production (legacy single role)
roles TEXT[] DEFAULT '{}'    -- current multi-role field: admin|manager|sales_manager|sales|production|operations|suppliers|rsvp|finance
blocked BOOLEAN DEFAULT FALSE
shabbat_mode BOOLEAN DEFAULT FALSE  -- שומר שבת: no sales briefings on Friday/Saturday
phone VARCHAR(50)
email VARCHAR(255)
created_at TIMESTAMPTZ
```

### processed_emails
```
gmail_id TEXT PRIMARY KEY
processed_at TIMESTAMPTZ
```

---

## Data Model — modules added after the first release

> The nine tables above are the original core. The live schema has **48 tables**.
> The rest are grouped by module below. All are created with
> `CREATE TABLE IF NOT EXISTS` at boot (see "Runtime DB Migrations").

### lead_contacts
Extra contact people on a lead (a couple booking a wedding, a client plus their producer).
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
type TEXT CHECK (type IN ('phone','email'))
value TEXT
label TEXT                   -- "החתן", "המפיקה" …
created_at TIMESTAMPTZ
```

### price_offers
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
fields JSONB                 -- customer + event fields
rows JSONB                   -- priced rows
includes JSONB DEFAULT '[]'  -- the "המחיר כולל" bullet list
offer_type TEXT DEFAULT 'regular'   -- regular | package
created_by INT → users.id ON DELETE SET NULL   -- Phase 51; NULL for offers made before 2026-10-19
created_at TIMESTAMPTZ
```

### contracts
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
token TEXT UNIQUE            -- public signing link /sign/:token
contract_data JSONB          -- { fields, rows, includes, texts, calculated, language }
status TEXT DEFAULT 'pending'   -- pending | signed
sent_via TEXT                -- email | whatsapp
whatsapp_phone TEXT          -- comma-separated list of recipients
orderer_name TEXT
created_by INT → users.id
created_at TIMESTAMPTZ
signed_at TIMESTAMPTZ
signer_name TEXT
signer_id_number TEXT
signature_image TEXT         -- data URL of the drawn signature
signed_pdf_url TEXT
```

### pending_documents (`server/routes/greeninvoice.js`)
Financial documents submitted by a non-manager, waiting for approval.
```
id SERIAL PRIMARY KEY
lead_id INT → leads.id ON DELETE CASCADE
created_by INT → users.id
status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected'))
rejection_comment TEXT
reviewed_by INT → users.id
reviewed_at TIMESTAMPTZ
creator_seen BOOLEAN DEFAULT FALSE   -- drives the "your document was approved" banner
payload JSONB                -- the whole GreenInvoice request as submitted
doc_id TEXT
doc_url TEXT
filename TEXT
created_at TIMESTAMPTZ
```

### event_briefs / production_checklist / seating_layouts
```
event_briefs:        id, lead_id UNIQUE → leads.id, data JSONB, updated_at, updated_by
production_checklist: id, lead_id → leads.id, item_key VARCHAR(100), checked_at,
                      checked_by, UNIQUE(lead_id, item_key)
seating_layouts:     id, lead_id → leads.id, section VARCHAR(20),
                      elements JSONB DEFAULT '[]', updated_at, UNIQUE(lead_id, section)
```

### suppliers / supplier_categories / lead_suppliers / supplier_files / supplier_interactions
```
supplier_categories:  id, name UNIQUE, sort_order
                      seeded: קייטרינג/שף, צלמים, מלצרים, ברמנים, שומרים, נקיון, כללי, מפיקים, מארחות
suppliers:            id, name, phone, email, description, category DEFAULT 'כללי',
                      sug VARCHAR(255), payment VARCHAR(255), created_by, created_at, updated_at
lead_suppliers:       id, lead_id, supplier_id, UNIQUE(lead_id, supplier_id)
supplier_files:       id, supplier_id, filename, stored_name, file_type, source, uploaded_by, created_at
supplier_interactions: id, supplier_id, type, direction, body, file_id → supplier_files.id,
                      created_by, created_at
```

### Operations module (תפעול)
```
op_tasks:             id, title, description, assigned_to, created_by, priority DEFAULT 'normal',
                      status DEFAULT 'open', due_date, notes, created_at, completed_at
op_checklists:        id, name, items JSONB, item_notes JSONB DEFAULT '{}', created_by, created_at
op_checklist_runs:    id, checklist_id, run_date, created_by, items_state JSONB, completed_at, created_at
op_maintenance:       id, name, interval_days, last_done, next_due, assignee_id,
                      status DEFAULT 'open', created_at
op_maintenance_history: history rows per completed maintenance cycle
op_faults:            id, title, description, notes, reported_by, assignee_id,
                      status DEFAULT 'open', created_at, resolved_at
op_activity_log:      id, entity_type, entity_id, type DEFAULT 'note', body, created_by, created_at
op_reminders:         id, entity_type, entity_id, title, due_date, due_time, assigned_to,
                      done, done_at, remind_sent_at, created_by, created_at
```
`op_activity_log` and `op_reminders` are polymorphic — `entity_type` is `task` | `maintenance` | `fault`.

### RSVP (אישורי הגעה)
```
rsvp_campaigns: id, event_id → leads.id, name, host_name, event_date, event_time,
                venue_address, template_name DEFAULT 'rsvp_invitation',
                reminder_template_name DEFAULT 'rsvp_reminder',
                status CHECK (status IN ('draft','active','closed')), created_by, created_at
rsvp_guests:    id, campaign_id, name, phone, guest_count,
                state CHECK (state IN ('not_sent','invited','awaiting_count','confirmed','declined')),
                invited_at, responded_at, created_at, UNIQUE(campaign_id, phone)
rsvp_messages:  id, campaign_id, guest_id, direction CHECK (direction IN ('inbound','outbound')),
                body, created_at
```

### AI knowledge base + sales AI
```
ai_knowledge_files: id, filename, stored_name, content_text, uploaded_by, created_at
ai_knowledge_media: id, title, description, url, media_type DEFAULT 'video',
                    source DEFAULT 'upload', stored_name, uploaded_by, created_at
lead_ai_advice:     lead_id PRIMARY KEY → leads.id, data JSONB, generated_at, updated_by
sales_briefing_log: id, kind, recipient → users.id, sent_on DATE,
                    UNIQUE (kind, recipient, sent_on)   -- one briefing per kind per rep per day
event_costs:        id, lead_id UNIQUE → leads.id, lines JSONB DEFAULT '[]',
                    ai_generated_at, updated_by, updated_at
```
`event_costs.lines` = `[{ id, label, basis, qty, unit_price, amount }]`. The **server**
multiplies `qty × unit_price` (`normalizeLine`) for both AI-generated and hand-edited
lines — the model is never trusted to do arithmetic.

### Deal-advisor signals + payment signals (2026-09-13)
```
contract_views:   id, contract_id → contracts.id, viewed_at, user_agent
                  -- one row per open of the public signing page (GET /api/contracts/:token)
payment_signals:  id, lead_id → leads.id, kind ('deposit'|'full_payment'), detected_at,
                  said_at (the payment date entered), amount NUMERIC, snippet, marked_by → users.id,
                  status ('open'|'done'|'dismissed'), resolved_at, resolved_by → users.id
                  -- message_id / interaction_id / method exist from the first version, unused
```
`settings` key added: `sales_loss_lessons` (latest loss-insight patterns/recommendations,
fed to the advisor).

### Finance module (כספים)
```
finance_periods:          id, name, created_at            -- one reconciliation round
finance_period_entries:   id, period_id, source, entry_date, name, description,
                          amount, fingerprint, created_at  -- snapshot of the uploaded expenses
finance_missing_expenses: id, period_id, fingerprint, entry_date, name, description, amount,
                          source VARCHAR(10), status, status_updated_at, resolved, resolved_at,
                          deferred_from_period_id, created_at
                          UNIQUE INDEX (period_id, fingerprint)
finance_expense_notes:    id, expense_id, body, created_by, created_at
finance_accountant_sends: id, email, months TEXT[], mailboxes TEXT[] (NULL = all), files_count, emails_sent, note, created_by, created_at
finance_invoice_trash:    id, drive_file_id, name, month, mailbox, original_folder_id, size, email_subject, email_from, email_date, gmail_message_id, trashed_by, trashed_at, restored_at
finance_invoice_previews: drive_file_id PK, image BYTEA (1000px JPEG), thumb BYTEA (200px), width, height, created_at
finance_period_karteset:  id, period_id, amount_rounded, entry_date, created_at
finance_gmail_accounts:   id, email UNIQUE, token_json, active, last_scan_at, created_at
finance_scanned_emails:   gmail_id PRIMARY KEY, account_email, is_invoice, scanned_at
finance_invoice_files:    id, gmail_message_id, account_email, email_subject, email_from,
                          email_date, filename, source_kind, status, error,
                          drive_file_id, drive_link, drive_folder, created_at
                          UNIQUE (gmail_message_id, filename)
```
`source` is `בנק` / `כאל` / `מקס`. An item's **fingerprint can change between runs**
(a bank transfer gains a payee name from the transfers-list enrichment), so a new run
adopts the matching open item by source/date/amount instead of creating a duplicate —
this is what preserves the user's status and notes.

### Infrastructure tables
```
google_calendar_cache: google_event_id PRIMARY KEY, title, description, start_time, end_time,
                       all_day, color_id, html_link, source DEFAULT 'google', fetched_at
drive_cached_files:    id, folder_id, folder_name, drive_file_id UNIQUE, name, mime_type,
                       size, drive_modified_time, stored_name, public_url, synced_at
user_sessions:         id, user_id, started_at, last_ping_at  (presence / ניהול dashboard)
settings:              key TEXT PRIMARY KEY, value TEXT, updated_at
```

### `settings` keys in use
| Key | Used by |
|---|---|
| `ai_instructions` | tone/style rules injected into every AI reply/improve prompt |
| `ai_knowledge_text` | free-text knowledge appended to the AI chat system prompt |
| `staff_signature` | signature image printed on contracts |
| `contract_email_body` / `contract_email_bank` | default contract email text + bank details; the bank block is headed "פרטי חשבון לביצוע העברה:" in the signed-contract email/WhatsApp (renamed from "פרטי תשלום" 2026-09-17) |
| `wa_chatbot_enabled` / `wa_chatbot_greeting` / `wa_chatbot_followup` | WhatsApp auto-reply bot |
| `sales_briefing_enabled` / `sales_briefing_morning_hour` / `sales_briefing_evening_hour` | AI sales briefings (default 8 / 18, Asia/Jerusalem) |
| `finance_exclusions` | rows never counted as missing expenses |
| `finance_drive_root_id` / `finance_drive_root_link` | Drive folder invoices are filed into |
| `finance_last_auto_scan` | timestamp of the last nightly invoice scan |
| `seating_custom_items` / `seating_element_overrides` / `seating_templates` | seating-chart editor |
| `drive_folders` | Drive folders synced into `drive_cached_files` |
| `google_token` | Google OAuth token stored in DB (survives redeploys) |

---

## Data Persistence Requirements

All data is stored permanently. Railway's filesystem is ephemeral (lost on redeploy) — all persistent data goes to Supabase.

| Data type | Storage location | Notes |
|---|---|---|
| Lead info | `leads` table (Supabase PostgreSQL) | Never on filesystem |
| WhatsApp text messages | `messages` table | Inbound + outbound |
| WhatsApp media (images/docs/audio/video) | `messages` table + `files` table + Supabase Storage | Downloaded from Green API, uploaded to `crm-files` bucket |
| Email conversations | `lead_interactions` table | Inbound via Gmail poll, outbound via send route |
| Call/meeting/note logs | `lead_interactions` table | Created via interactions POST |
| Stage changes | `lead_interactions` table | Auto-logged on every manual stage change |
| Task completions + results | `tasks` table + `lead_interactions` (result note) | |
| Task reschedules | `tasks` table + `lead_interactions` (reschedule note) | |
| Deposit / מקדמה info | `leads` table (deposit_amount, deposit_date, deposit_confirmed) | |
| Production notes | `leads` table (production_notes) | |
| Uploaded files | `files` table + Supabase Storage (`crm-files` bucket) | Private bucket, served via signed URLs |
| Email attachments | `files` table + Supabase Storage | Uploaded when email is sent with attachment |

---

## File Storage (`server/services/storageService.js`)

All files stored in **Supabase Storage, private bucket `crm-files`**. Files are never stored on Railway's filesystem.

### Security model
- Bucket is **private** — no public access to any file URL
- `SUPABASE_SERVICE_KEY` (server-side only) used for all upload/delete/sign operations
- To open a file, the frontend calls an authenticated CRM endpoint which generates a **60-second signed URL**
- Without a valid CRM login, no signed URL can be obtained

### Functions (`storageService.js`)
- `uploadFile(filePath, originalName, mimetype)` → `{ url, storedName }` — uploads buffer to Supabase, returns `storedName` (storage object key)
- `deleteFile(url)` — removes object from bucket
- `getSignedUrl(storedName, expiresIn=60)` → signed URL string

### File access endpoints
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/files/:fileId/url` | Bearer token | Returns 60-second signed URL for any file by ID |
| GET | `/api/leads/:leadId/files/:fileId/url` | Bearer token | Same, scoped to lead |

### `[[FILE:id|name]]` marker syntax
Files embedded in interaction/message bodies use this format where `id` is the `files.id` integer. The frontend's `BodyWithFile` component parses this and calls `openFile(id)` which fetches the signed URL then opens it.

---

## API Routes

### Auth (`/api/auth`)
| Method | Path | Description |
|---|---|---|
| POST | `/login` | Returns JWT token |

### Leads (`/api/leads`) — all require auth
| Method | Path | Description |
|---|---|---|
| GET | `/` | List leads by tab (new/in_process/closed/lost) + search |
| GET | `/:id` | Single lead with assigned_name, created_by_name |
| POST | `/` | Create lead manually |
| PATCH | `/:id` | Update any allowed field. Logs stage change to timeline if stage changes |
| DELETE | `/:id` | Admin only |
| POST | `/:id/read` | Mark all inbound messages + interactions as read |
| GET | `/:id/interactions` | Interaction timeline |
| POST | `/:id/interactions` | Log interaction (auto-advances new→contacted if outbound) |
| GET | `/:id/tasks` | List tasks |
| POST | `/:id/tasks` | Create task |
| PATCH | `/:id/tasks/:taskId/complete` | Complete task + log result as note |
| PATCH | `/:id/tasks/:taskId/reschedule` | Reschedule task |
| POST | `/:id/email/send` | Send email via Gmail API + upload attachment to Supabase. `to` accepts an array or a comma-separated list → one RFC 5322 `To:` header |
| GET | `/:id/messages` | WhatsApp messages |
| PATCH | `/:id/remaining-balance` | Manual override of the computed balance (`remaining_balance_override*`) |
| PATCH | `/:id/interactions/:interactionId` | Edit a logged interaction |
| GET/POST | `/:id/contacts` | Extra contact people (`lead_contacts`) |
| DELETE | `/:id/contacts/:cid` | Remove a contact person |
| GET/PUT | `/:id/seating` | Seating layout per section (`seating_layouts`) |
| GET/POST | `/:id/suppliers` | Suppliers attached to the event (`lead_suppliers`) |
| DELETE | `/:id/suppliers/:supplierId` | Detach a supplier |
| POST | `/:id/send-review` | Send the customer a review request |

### WhatsApp (`/api/whatsapp`) — webhook is public, send requires auth
| Method | Path | Description |
|---|---|---|
| POST | `/webhook` | Receives Green API webhook. Handles text + media (imageMessage, documentMessage, audioMessage, videoMessage). Media downloaded and uploaded to Supabase. |
| POST | `/send` | Send text message (auto-advances new→contacted). `phone` accepts one number, a comma-separated list, or an array — one send + one `messages` row per recipient |
| POST | `/send-file` | Send file: upload to Green API → Supabase → insert into files table → embed [[FILE:id\|name]] in message. `phone` accepts several recipients (file uploaded once, sent to each) |
| GET | `/status` | ✅ auth. `{ state, connected }` — Green API instance state for the וואטסאפ tab (Phase 246) |
| POST | `/sync-now` | ✅ auth. Runs the missed-messages sync now; `{ ok, state, recovered }` (Phase 246) |
| GET | `/unread-count` | ✅ auth. `{ count }` — unread inbound WhatsApp messages, leads in stage `lost` excluded, for the nav badge (Phase 88, 96) |
| GET | `/inbox` | ✅ auth. Conversation list for the וואטסאפ tab: per lead — last message, `unread`, `waiting_since`, `awaiting` (customer wrote last, bot replies ignored, last 14 days), `avatar_url`; leads in stage `lost` are excluded; starts the background profile-picture refresh (Phase 88, 96) |

### Files (`/api/leads/:leadId/files`) — require auth
| Method | Path | Description |
|---|---|---|
| GET | `/` | List files for lead |
| POST | `/` | Upload file to Supabase Storage, save stored_name to DB |
| DELETE | `/:fileId` | Delete file from DB + Supabase Storage |
| GET | `/:fileId/url` | Return 60-second signed URL |

### File Download (`/api/files`) — require auth
| Method | Path | Description |
|---|---|---|
| GET | `/:fileId/url` | Return 60-second signed URL (general — used by timeline [[FILE:]] markers) |

### Tasks — global list (require auth) — `server/routes/tasks.js`
| Method | Path | Description |
|---|---|---|
| GET | `/api/tasks` | All tasks across all leads. Params: `?assigned_to`, `?status` (pending/overdue/completed), `?search`. Returns tasks with `sort_bucket` (1=overdue, 2=today, 3=upcoming, 4=no date, 5=completed), `lead_name`, `assigned_name`. |
| GET | `/api/tasks/overdue-count` | Returns `{ count }` of pending overdue tasks. Used for nav badge. |
| GET | `/api/tasks/users` | Returns all users for the filter dropdown. |

> **Route order in `index.js`:** `routes/tasks.js` is mounted before `routes/taskPostpone.js`. The global routes use exact paths (`/`, `/overdue-count`, `/users`) so they don't conflict with taskPostpone's `/:taskId/something` pattern.

### Tasks — public (token-validated JWT) — `server/routes/taskPostpone.js`
| Method | Path | Description |
|---|---|---|
| GET | `/api/tasks/:taskId/postpone-info?token=` | Returns task title + lead name for action page |
| POST | `/api/tasks/:taskId/postpone` | Reschedule task: `{ token, minutes }` or `{ token, dueAt }`. Resets `remind_sent_at`. |
| POST | `/api/tasks/:taskId/complete` | Complete task: `{ token, result? }`. Logs result to timeline. |
| POST | `/api/tasks/:taskId/create-followup` | Create follow-up task: `{ token, title, dueAt? }`. Inherits lead_id, assigned_to, remind_via. |

### Production (`/api/production`) — auth required, production role or admin/manager
| Method | Path | Description |
|---|---|---|
| GET | `/unready-events?days=7` | `{ count, events[] }` — deposit/production leads with an event in the next N days and something open (`missing[]`: brief / checklist / deposit / production_manager) |
| GET | `/briefing-preview?kind=morning\|close` | The production WhatsApp text as it would be sent (nothing sent) |

### Calendar (`/api/calendar`) — auth required except ICS + confirm
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/leads` | ✅ | All leads with event dates + calendar status |
| POST | `/leads/:leadId/mark` | ✅ | Mark event as option or confirmed |
| POST | `/leads/:leadId/unmark` | ✅ | Take the lead off the calendar: deletes the Google event (stored id + any event of the lead found by `crmLeadId`/`ליד #` marker), deletes the `calendar_events` row, logs `🗓️ האירוע הוסר מיומן Google` |
| GET | `/leads/:leadId/status` | ✅ | Get calendar_events row. Also verifies the linked Google event still exists; if it was deleted on Google, re-syncs (relink or recreate) before answering |
| POST | `/leads/:leadId/meeting` | ✅ | Create Google Calendar meeting. Logs `meeting` interaction to timeline. Body: `{ title, start, end, guestEmail, guestName }` |
| GET | `/meetings/:eventId/details` | ✅ | Fetch meeting row (title, start_time, end_time) |
| DELETE | `/meetings/:eventId` | ✅ | Cancel meeting: delete GCal event, clear `leads.meeting_event_id`, log cancellation with reason to timeline. Body: `{ reason }` |
| PATCH | `/meetings/:eventId/reschedule` | ✅ | Postpone meeting: update GCal event, update DB, log to timeline. Body: `{ newStart, newEnd, reason }` — ISO strings built on frontend (Jerusalem TZ) |
| GET | `/meetings/:eventId/ics` | public | ICS download — lead clicks from phone |
| GET | `/meetings/:token/decline` | Public | Customer "לא מגיע/ה" link → customer_status=declined, host notified |
| GET | `/meetings/:token/confirm` | public | Lead self-confirmation link → updates confirmed_at + patches GCal description |
| POST | `/meetings/:eventId/remind` | ✅ | Send WhatsApp reminder to lead |
| POST | `/meetings/:eventId/notify` | ✅ | Send Google Calendar email invite to attendees |
| GET | `/meetings/:eventId/status` | ✅ | Check attendee RSVP, update lead.meeting_rsvp_status |
| POST | `/sync-all` | ✅ | Bulk-sync all leads with event dates to Google Calendar |

### AI (`/api/ai`) — all require auth
| Method | Path | Description |
|---|---|---|
| POST | `/transcribe` | multipart audio (≤25MB) → `{ text }` — OpenAI Whisper (`whisper-1`, `language: 'he'`). Powers the voice-note button in the activity composer |
| POST | `/translate` | `{ text, to: 'he'\|'en' }` → `{ result }` |
| POST | `/reply` | `{ leadId }` → reads full conversation + `ai_instructions` from settings → `{ result }` |
| POST | `/improve` | `{ text }` → `{ result }` + `ai_instructions` from settings |

### Admin (`/api/admin`) — require auth + admin role
| Method | Path | Description |
|---|---|---|
| GET | `/settings` | Returns all settings as `{ key: value }` object |
| PUT | `/settings/:key` | Upserts a setting value |
| GET | `/whatsapp-status` | Green API instance health |
| GET/POST | `/users` | List / create users (roles array, phone, email) |
| PUT/DELETE | `/users/:id` | Update (incl. `blocked`) / delete a user |
| POST/DELETE | `/settings/staff-signature` | Upload / remove the signature image printed on contracts |
| POST | `/settings/floorplan/:section` | Upload a floor-plan background for a seating section |
| GET | `/settings/floorplan/:section/url` | Signed URL for that background |
| PUT | `/seating/custom-items` | Custom draggable items for the seating editor |
| PUT | `/seating/element-overrides` | Per-element visual overrides |
| GET/POST | `/seating/templates` | Seating templates gallery |
| DELETE | `/seating/templates/:id` | Delete a template |
| POST | `/google-token` | Store a fresh Google OAuth token in `settings` |
| GET/POST | `/knowledge-files` | AI knowledge base: list / upload (text extracted + original stored) |
| GET | `/knowledge-files/:id/url` | Signed URL for the stored original |
| DELETE | `/knowledge-files/:id` | Remove file + stored object |
| GET/POST | `/knowledge-media` | AI knowledge images/videos the assistant can show |
| DELETE | `/knowledge-media/:id` | Remove media + stored object |

### Users (`/api/users`) — require auth
| Method | Path | Description |
|---|---|---|
| GET | `/` | List all users |
| POST | `/` | Create user (admin only) |
| PATCH | `/:id` | Update user |

### Analytics (`/api/analytics`) — require auth
| Method | Path | Description |
|---|---|---|
| GET | `/overview` | Period KPIs + sales-activity funnel + source breakdown + 6-month bars (see "Analytics") |
| GET | `/employee-activity` | Per-employee activity metrics for the ניהול dashboard |
| GET | `/my-activity` | Phase 52 — the signed-in user's own activity row (totals + days), any role |
| GET | `/my-activity/leads` | Phase 52 — the signed-in user's own customer lines (same shape as `/employee-activity/:uid/leads`) |
| GET | `/employee-activity/:uid/leads` | Phase 51 — one employee's customer activity in the range: per day (newest first) → per lead: answered calls + minutes, unanswered attempts, action chips, stage transition, current stage |

### Calendar — additional endpoints
| Method | Path | Auth | Description |
|---|---|---|---|
| GET/POST | `/acl` | ✅ | Google Calendar sharing rules |
| DELETE | `/acl/:ruleId` | ✅ | Remove a sharing rule |
| GET | `/google-events` | ✅ | Events from `google_calendar_cache` (polled every 5 min) + Israeli holidays |
| POST | `/events` | ✅ | Create a manual Google Calendar event (`crmManual` extendedProperty, rendered brown) |
| DELETE | `/events/:eventId` | ✅ | Delete a manual event |

### Price Offers (`/api/leads/:id/price-offer`) — require auth
| Method | Path | Description |
|---|---|---|
| GET | `/latest` | Most recent offer for the lead (used by "import from previous document") |
| POST | `/` | Create + render the offer, save to `price_offers`, optionally send by email/WhatsApp |

### Contracts
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/leads/:id/contracts/latest` | ✅ | Latest contract for the lead |
| POST | `/api/leads/:id/contracts` | ✅ | Create contract, render PDF, send by email or WhatsApp. `download: true` streams the PDF back inline instead of sending (and does not advance the stage) |
| GET | `/api/contracts/:token` | public | Contract payload for the customer signing page |
| POST | `/api/contracts/:token/sign` | public | Sign: stores signer name / ID / signature image, renders the signed PDF, files it to the lead and sends it back to every recipient the contract was sent to |

### GreenInvoice — financial documents (`/api/greeninvoice`) — require auth
| Method | Path | Description |
|---|---|---|
| POST | `/document` | Issue a financial document. **Manager/admin → issued immediately**; anyone else → saved to `pending_documents` and managers get a WhatsApp with a `/?pendingDocs=1` deep link |
| GET | `/pending` · `/pending/count` | Manager/admin: the approvals queue + nav badge |
| POST | `/pending/:id/approve` · `/pending/:id/reject` | Approve (issues the document) / reject with a comment |
| GET | `/reviewed-for-me` | Creator's banner: documents of mine that were approved/rejected |
| POST | `/reviewed-for-me/seen` | Dismiss that banner (`creator_seen`) |

**Gotcha:** `taxId` must be **digits only** — a formatted ח.פ/ת.ז makes GreenInvoice
return error `1111`. Stripped server-side (commit `77d184b`).
The issued PDF is downloaded from the pre-signed URL and saved to the lead's files.

### Sales / AI sales agent (`/api/sales`) — admin, manager, sales_manager or sales
| Method | Path | Description |
|---|---|---|
| GET | `/closed-events` | Closed events for a month — the רווחים page feed |
| PUT | `/costs/:leadId` | Save cost lines (server recomputes `qty × unit_price`) |
| POST | `/costs/:leadId/generate` | AI-generate cost lines from the cost-model KB doc + contract |
| POST | `/costs/generate-missing?year&month` | Backfill months closed before the auto-generation hook existed |
| GET | `/worklist` | Ranked call list. `sales` → own assigned leads; admin/manager/sales_manager → all, rep-tagged |
| GET | `/briefing-preview?kind=morning\|evening` | The WhatsApp briefing text exactly as the calling user would receive it (role scope). Preview only, nothing is sent — for checking the format against real data |
| GET/POST | `/leads/:leadId/advice` | Cached per-lead deal advice (`lead_ai_advice`) / regenerate |
| GET | `/loss-insights` | Aggregated reasons deals were lost |

### Finance (`/api/finance`) — admin, manager or finance
| Method | Path | Description |
|---|---|---|
| GET/PUT | `/exclusions` | Rows never counted as a missing expense |
| POST | `/reconcile` | Upload karteset files + expense files (bank / CAL / MAX) → compare, upsert missing items, snapshot the entries |
| POST | `/rekarteset` | Upload **only** the accountant's updated karteset → re-compare against the stored entries; newly covered items auto-resolve with a timestamped status |
| GET | `/missing` | The open items of a period |
| PATCH | `/missing/:id` | Update status / resolve |
| POST | `/missing/:id/move` | Defer an item to another period (`deferred_from_period_id`) |
| GET/POST | `/missing/:id/notes` | Notes thread on an item |
| GET/POST | `/periods` · DELETE `/periods/:id` | Reconciliation rounds (the chips bar) |
| POST | `/scan` · GET `/scan/status` | Invoice email scan — runs in the background with live progress |
| GET | `/invoices` | Scanned invoice files and where they landed in Drive |
| GET | `/gmail/accounts` · `/gmail/connect-url` · DELETE `/gmail/accounts/:id` | Extra OAuth-connected mailboxes to scan |
| GET/POST | `/review/months` · `/review/files?month=` · `/review/file/:driveId` · `/review/trash` (POST = trash, GET = list) · `/review/restore/:id` | Review month files one by one, trash / restore |
| GET/POST | `/accountant/months` · `/accountant/send` · `/accountant/status` · `/accountant/history` | Email the Drive month folders' files to the accountant (background) |
| GET | `/api/finance/gmail/oauth/callback` | Public OAuth callback (mounted outside the auth guard) |

### Operations (`/api/operations`) — require auth
| Method | Path | Description |
|---|---|---|
| GET | `/summary` · `/users` | Dashboard counters; assignable users |
| GET/POST | `/tasks` · PUT/DELETE `/tasks/:id` | Operations tasks |
| GET/POST | `/checklists` · GET/PUT/DELETE `/checklists/:id` | Inventory checklists (`items` JSONB) |
| POST | `/checklists/:id/item-notes/:itemIndex` | Permanent per-item note (author + timestamp) |
| DELETE | `/checklists/:id/item-notes/:itemIndex/:noteIndex` | Delete one note |
| POST/PUT | `/checklist-runs` · `/checklist-runs/:id` | A filled-in run of a checklist ("filled-by" stamp) |
| GET/POST | `/maintenance` · GET/PUT/DELETE `/maintenance/:id` | Recurring maintenance (`interval_days` → `next_due`) |
| PUT | `/maintenance/:id/complete` | Close a cycle, write `op_maintenance_history`, roll `next_due` |
| GET/POST | `/faults` · GET/PUT/DELETE `/faults/:id` | Fault reports |
| GET/POST | `/activity/:entityType/:entityId` | Activity thread on a task / maintenance / fault |
| POST | `/activity/:entityType/:entityId/file` | Attach a file to that thread |
| GET/POST | `/reminders/:entityType/:entityId` · PUT/DELETE `/reminders/:id` | Reminders, delivered by WhatsApp |

### Suppliers (`/api/suppliers`) — require auth
| Method | Path | Description |
|---|---|---|
| GET/POST | `/categories` · DELETE `/categories/:id` | Supplier categories |
| GET/POST | `/` · GET/PUT/DELETE `/:id` | Supplier CRUD |
| GET | `/:id/events` | Events this supplier worked (`lead_suppliers`) |
| GET/POST | `/:id/interactions` · DELETE `/:id/interactions/:intId` | Interaction log |
| GET/POST | `/:id/files` · GET `/:id/files/:fileId/url` · DELETE `/:id/files/:fileId` | Supplier files (signed URLs) |
| POST | `/:id/whatsapp-file` | Send a supplier file over WhatsApp |

### RSVP (`/api/rsvp`) — webhook public, rest require auth
| Method | Path | Description |
|---|---|---|
| GET/POST | `/webhook` | Meta WhatsApp Cloud API webhook — verification + guest replies |
| GET/POST | `/campaigns` · GET/PUT `/campaigns/:id` | Campaign CRUD |
| GET/POST | `/campaigns/:id/guests` · DELETE `/campaigns/:id/guests/:guestId` | Guest list |
| POST | `/campaigns/:id/guests/import` | Bulk import (xlsx/csv) |
| POST | `/campaigns/:id/send` · `/campaigns/:id/remind` | Send the approved template to guests / send reminders |
| GET | `/campaigns/:id/messages` · `/campaigns/:id/export` | Message log / export the results |

**Guest state machine:** `not_sent` → `invited` → `awaiting_count` (guest said yes,
bot asks how many) → `confirmed`, or → `declined`.

### Event brief & production checklist — require auth
| Method | Path | Description |
|---|---|---|
| GET/PUT | `/api/leads/:id/event-brief` | The event brief (`event_briefs.data` JSONB). Auto-fills from the signed contract; supplier rows are stored as snapshots in `data.categorySuppliers` |
| GET | `/api/leads/:id/event-brief/pdf` | The brief as a PDF file, "כלי הפקה" (Phase 149) |
| POST | `/api/leads/:id/event-brief/ai-fill` | `{ notes, data }` → proposed brief changes from the production-meeting notes; saves nothing (Phase 149) |
| POST | `/api/leads/:id/event-brief/assistant` | `{ message?, data }` → proposed brief changes + open questions, from the user's message, the meeting notes, the sales highlights and the card notes; saves nothing (Phase 154) |
| GET | `/api/leads/:id/production/overview` | Production screen: header numbers, menus + notes, brief status, AI highlights, call checklist (Phase 154) |
| POST | `/api/leads/:id/production/highlights` | (Re)build the AI highlights from all the conversations (Phase 154) |
| POST | `/api/leads/:id/production/call-checklist/:item` | Toggle one item of the production-call checklist (Phase 154) |
| PATCH | `/api/leads/:id/production/menu-notes` | `{ chef_menu_notes?, bar_menu_notes? }` merged into the brief (Phase 154) |
| POST | `/api/leads/:id/production/menu-file` | `{ drive_file_id, kind }` → copy a Drive menu into the lead's files as the food / bar menu (Phase 155) |
| POST | `/api/leads/:id/production/menu-file/:fileId/kind` | `{ kind: chef \| bar \| none }` — what a file is (Phase 155) |
| GET | `/api/meetings?lead_id=` | The lead's recorded meetings (Phase 160) |
| POST | `/api/meetings` | `{ lead_id, kind: sales \| production, source? }` → a meeting recording starts (Phase 160) |
| POST | `/api/meetings/:id/chunks` | multipart `audio`, `seq`, `seconds` — one part of the recording; stored and transcribed on arrival; the same `seq` twice is ignored (Phase 160) |
| POST | `/api/meetings/:id/finish` | `{ seconds }` — join, summarise, write the timeline entry (background); also "try again" (Phase 160) |
| GET | `/api/meetings/:id` | Status, parts, summary, transcript (Phase 160) |
| GET | `/api/meetings/:id/audio/:seq` | Short-lived link to one part's audio; `?download=1` for managers (Phase 160) |
| GET | `/api/leads/:id/production-checklist` | Checklist state |
| POST | `/api/leads/:id/production-checklist/:item` | Toggle one item (who + when) |

### AI Chat (`/api/chat`) — auth inside the route
| Method | Path | Description |
|---|---|---|
| POST | `/` | The assistant. SSE streaming, OpenAI tool calling, tools filtered by the user's roles. SSE events: `text`, `tool_call`, `action` (a proposal card — see below), `done`, `error` |
| GET | `/media` | Signed URL for a knowledge-base image/video the assistant referenced (`[[media:ID]]`) |
| GET | `/files` | Knowledge files with a stored original (`ai_knowledge_files.stored_name`), signed 6h — rendered as `[[file:ID]]` chips |
| POST | `/send` | Send a knowledge file / media item over WhatsApp: `{ kind: 'file'|'media', id, leadId? \| phone? \| toSelf? }`. Downloads from the private bucket, uploads once to Green API, `sendFileByUrl`; an external media URL (YouTube/Drive) goes as text. Logged on the lead's timeline when a lead is the recipient (`services/waOutbound.js`) |
| POST | `/actions` | Execute a proposal the user confirmed: `{ kind: 'task'|'note'|'fault', …fields }` → `tasks` / `lead_interactions` (type note, `source='assistant'`) / `op_faults` (+ activity log "נפתח דרך העוזר"). Role-gated like the matching `propose_*` tool |

### Public (`/api/public`) — no auth
| Method | Path | Description |
|---|---|---|
| POST | `/demo-request` | Landing-page form `{ name, phone, business, website (honeypot), page, ref }`. Israeli phone required; 5 requests / IP / hour; creates or annotates a lead (`source='landing'`) and WhatsApps every admin a link to it |

### Payment signals (`/api/payment-signals`) — require auth
| Method | Path | Description |
|---|---|---|
| GET | `/count` | Open "תשלום ללא מסמך" count — admin/manager/finance (others get 0) |
| GET | `/` | Open list with lead name/event — admin/manager/finance |
| GET | `/lead/:leadId` | Open signals of one lead (feeds the lead-card banner) |
| POST | `/:id/dismiss` · `/:id/done` | "לא רלוונטי" / closed by hand |

### Drive (`/api/drive`) + Presence (`/api/presence`) — require auth
| Method | Path | Description |
|---|---|---|
| GET | `/drive/folders` · `/drive/folders/:folderId/files` | Browse the configured Drive folders |
| GET | `/drive/files/:fileId/meta` · `/drive/files/:fileId/content` | File metadata / contents (attach to a lead) |
| POST | `/presence/ping` | Heartbeat → `user_sessions` (drives "who is online" in ניהול) |

---

## Frontend Pages & Components

### `LeadsPage.jsx`
- 4-tab view: חדשים / בתהליך / סגרו עסקה / לא סגרו
- Search by name, phone, email
- Mobile-responsive table with `min-w-[900px]` + `overflow-x-auto`
- Columns: # | שם | סטטוס | פעילות אחרונה | התקבל ב | טלפון | תאריך אירוע | סוג אירוע | מוזמנים | מקור | אחראי | משימות
- Unread indicator (green pulse dot)
- Priority icons: 🔥 hot / ⚡ urgent
- Auto-refresh every 30 seconds

### `LeadCard.jsx` (full-screen modal)

**Tabs:** פרטים ופעילות | משימות | וואטסאפ ואימייל
(plus, once the lead reaches `deposit` / `production` / `completed`: **בריף אירוע**
and **סידור הושבה**, opened as overlays.)

#### Info Tab sections:

**סטטוס** — stage pills, "לא סגרו" button, "📅 קבע פגישה", "+ משימה", RSVP badge

**יומן Google**
- 🟡 אופציה / ✅ סגור toggle for event date calendar marking
- Clicking the already-active button (סגור when confirmed / אופציה when option) opens a confirm popup "להסיר את האירוע מהיומן?" → `POST /unmark` removes the event from Google and the CRM ("לא מסומן ביומן"). Moving a lead to לא סגרו does the same removal (robust to a stale stored id).
- The Google event carries `extendedProperties.private.crmLeadId`. If the stored `google_event_id` no longer exists on Google (404/410), the sync looks for another event of the same lead around the event date (by `crmLeadId`, then by the `ליד #<id>` text in the description), relinks to it and recolours it; otherwise it creates a new event. Same recovery runs when the lead card loads (see `/status`), so "פתח ביומן Google" never points at a deleted event.
- When `lead.meeting_event_id` is set: shows "נקבעה פגישה ל-[DD/MM/YYYY HH:MM]" block
- Button "בטל\דחה פגישה" opens `MeetingActionModal`:
  - **בטל פגישה**: enter reason → deletes GCal event, clears `meeting_event_id`, logs `❌ פגישה בוטלה` to activity
  - **דחה פגישה**: enter reason + new date (calendar picker) + start/end time (time picker) + delivery channel (WhatsApp/Email) → updates GCal event, sends updated invite, logs `🔄 פגישה נדחתה` to activity

**פרטי ליד** — all lead fields, inline notes editor. Event date/time are picked with the calendar + clock pickers (`PickerDateInput` / `PickerTimeInput`); saving writes both `event_date` (DATE) and `event_date_text` (DD/MM/YYYY) plus `event_time` / `event_end_time`, so the calendar re-syncs server-side. The info row shows "date · 18:00–23:00" when an end time exists (2026-09-25).

**תשלומים / הפקה** — אחראי הפקה dropdown, deposit amount + date + confirmed, full payment amount + date + confirmed (both amounts auto-filled from the signed contract incl. VAT when empty), יתרה לתשלום, production notes (stages deposit/production/completed)

**קבצים**
- Upload via button or drag-and-drop
- Each file shows 🗑️ delete button (with confirmation)
- Clicking a file calls `openFile(id)` → fetches signed URL → opens in new tab
- Files never accessed via direct Supabase URL (always through CRM auth)

**תיעוד שיחה** — in the log-interaction form (lead card and the task-outcome form), when the type is a call the direction buttons read "תיעוד שיחה יוצאת ↗" / "תיעוד שיחה נכנסת ↙" (2026-09-16); meeting/note keep "יוצא ↗" / "נכנס ↙".

**פעילות (Timeline)**
- Combined feed of `lead_interactions` + `messages`, newest-first
- Every entry shows: timestamp, author name (who performed the action), direction badge, type badge
- Quick-log: 📞 שיחה | 🤝 פגישה | 📝 הערה | 📱 שלח וואטסאפ | ✉️ שלח אימייל
- Sending WhatsApp: shows confirmation popup "האם אתה בטוח שאתה רוצה לשלוח את הודעת הוואטסאפ?" before sending
- Inbound items: 🌐 תרגם לעברית button
- Compose forms: AI buttons (🌐 תרגם לאנגלית / 🤖 הצע תשובה / ✨ שפר)
- `[[FILE:id|name]]` markers rendered as clickable file badges (open via signed URL)
- Stage change notes shown as `🔄 שינוי שלב: X ← Y`
- Auto-logged events (all include acting user name):
  - Meeting scheduled: `📅 פגישה נקבעה: [title] | [date] [start]–[end]`
  - Meeting cancelled: `❌ פגישה בוטלה | תאריך שהיה: [date time] | סיבה: [reason]`
  - Meeting postponed: `🔄 פגישה נדחתה | תאריך חדש: [date] [start]–[end] | סיבה: [reason]`
  - Stage change: `🔄 שינוי שלב: [from] ← [to]`

### `TasksPage.jsx` (`/tasks`) ✅ Built 2026-04-26

Global view of **all tasks across all leads** in one place.

**Ordering (top → bottom):**
1. 🔴 **באיחור** — overdue, oldest first
2. 🟡 **היום** — due today
3. 🟣 **קרוב** — upcoming, sorted by due_at ASC
4. ⚪ **ללא תאריך** — no due date, sorted by created_at ASC
5. ✅ **הושלמו** — hidden by default, "הצג הושלמות (N)" toggle reveals them

**Filters:**
- Search input (debounced 300ms) — by task title or lead name
- Assigned-to dropdown — all users
- Status select — ממתינות / באיחור / הכל
- "שלי" quick toggle — filters to current logged-in user's tasks only

**Task row shows:** ✓ complete button, task title, lead name link (click → opens LeadCard overlay), due date (color-coded by urgency), assigned user pill.

**Inline complete:** ✓ button → bottom sheet → optional result text → `PATCH /api/leads/:leadId/tasks/:taskId/complete`.

**Overdue badge:** Red bubble on the משימות tab icon in the bottom nav. Polled every 60s from `GET /api/tasks/overdue-count`.

### Bottom Navigation (2-row fixed bar)

The nav bar has two rows rendered in `AppShellNav` inside `App.jsx`.

**Row 1 is mode-dependent** — the tabs change with the mode selected in the top bar.
The original list (👥 לידים | 📅 לוח שנה | 📊 אנליטיקס | ✅ משימות) is what the מכירות
mode shows, now with 💡 AI מכירות added. See the full table under "App Modes".

**Row 2 (admin only, darker tint below row 1):** ⚙️ הגדרות

Active tab: white top-border indicator + full white text. Overdue count badge on the
משימות tab icon — the count is **scoped to the current mode**
(`GET /api/tasks/overdue-count?mode=…`).

### Lead deep links — `/?lead=ID` (fixed 2026-09-08)

Every link to a lead anywhere in the system is `{baseUrl}/?lead={leadId}`: Google
Calendar event descriptions (`calendarService.js`), WhatsApp/email notifications
(`whatsapp.js`, `gmailService.js`, `reminderService.js`, `salesBriefingService.js`),
the AI chat's markdown links (`chat.js`) and in-app navigation
(`SalesWorklistPage.jsx`). **Contract: that link always opens the lead's card.**

How it resolves: `/` renders `RootRedirect` → `LeadsPage`. `LeadsPage` reads the
`lead` param, opens `LeadCard` for it and strips the param from the URL.

**The bug that was fixed:** `RootRedirect` also bounces `/` to the last-used
mode's page (`crm_mode` in localStorage → `/sales-performance`, `/events`,
`/suppliers`, …) — and it did so without looking at the query string, so any
lead link opened while the last mode was not מכירות landed on that mode's page
instead of the lead. Now, when `?lead=` is present, `RootRedirect` does not
redirect at all and switches the mode to מכירות so the header and bottom nav
match the page being shown. Without `?lead=` the mode redirect is unchanged.

**Rule for any new page-level redirect:** check `location.search` first — a deep
link must survive it.

### Phone-width layout rules (learned 2026-09-07/08)

The app is used mostly from phones, but most screens were laid out for desktop
width. Four bugs in two days had the same shape; the rules that fix them:

1. **Every `text-*` is 12.5% bigger than its name** — `index.css` sets `html {
   font-size: 18px }`, so `text-2xl` is 27px, not 24px. Size KPI text with
   `clamp()` or give it fewer columns on a phone (`SalesPerformancePage`).
2. **A non-wrapping flex row must not hold more than fits at 360px.** Use
   `flex-wrap sm:flex-nowrap` and let secondary items (badges, role pills) drop to
   their own line; give the primary text `flex-1 min-w-0` (LeadCard header,
   AdminPage user rows).
3. **Unbroken strings need a break rule.** Emails, ICS/JWT URLs and camera file
   names have no spaces; without `wrap-anywhere` / `wrap-break-word` (+ `min-w-0`
   on the flex child) they widen their container and the whole scroll body
   scrolls sideways. Put `overflow-x-hidden` on every `overflow-y-auto` body as a
   backstop (LeadCard body, WhatsApp tab).
4. **`<input>` and `<button>` do not behave like `<div>` in flex.** An input keeps
   its intrinsic width unless it has `min-w-0`; a button does not stretch to its
   parent even as `display:block`, so `truncate` on a button needs `w-full`
   (AdminPage inputs, LeadCard `FilesSection`).

Every fix is a bare phone rule overridden at `sm:` so desktop stays byte-identical;
verify by rendering the built bundle headless at 360/390/430 and asserting no
element's box leaves the viewport and no scroll container has `scrollWidth >
clientWidth` (the harness lives in bedrock notes for 2026-09-08).

### `AdminPage.jsx` (`/admin`) — admin only
- ⚙️ tab visible in row 2 of bottom nav, admin only
- **AI Instructions** textarea: free-text rules for how the AI should write replies (tone, phrases to avoid, style). Saved to `settings` table, injected into every `/reply` and `/improve` system prompt.
- Built to grow — additional settings sections added below over time.

### `PostponePage.jsx` (`/postpone/:taskId?token=`)
Legacy standalone postpone page. Still accessible from old reminder links.

### `TaskActionPage.jsx` (`/task-action/:taskId?token=`)
Mobile-friendly action hub linked from WhatsApp task reminders. Three collapsible action cards:
1. **✅ סמן כהושלם** — optional result textarea → marks task done, logs result to timeline
2. **🔁 קבע מחדש (לא ענה)** — preset buttons (15min / 30min / שעה / יום) + custom datetime → resets remind_sent_at
3. **➕ צור משימת המשך** — title input + datetime-local → creates new task inheriting lead/assigned_to/remind_via

Token is validated server-side (JWT, 48h expiry). No CRM login required.

### `SalesPerformancePage.jsx` (`/sales-performance`) — "רווחים" mode
Per-month profit view: a month navigator, three summary cards (events closed /
revenue before VAT / total profit), the amber backfill banner for months closed
before costs were computed automatically, and one expandable card per closed
event (amount, costs, profit → `CostEditor`).

**Summary-card layout (fixed 2026-09-07).** Three cards to a row leaves each one
about 100px wide on a 360px phone, and a six-figure sum at `text-2xl` (27px —
`html` is 18px, so `text-2xl` is 27px, not 24px) spilled outside its card. Now:
`grid-cols-2 sm:grid-cols-3`, with the count card `col-span-2 sm:col-span-1`, so
a phone gets the count on its own row and the two money cards sharing the next
(~160px each) while `sm:` and up keep the original 3-across row untouched. The
amounts use `text-[clamp(1rem,5.7vw,1.5rem)]` + `whitespace-nowrap`, and each
card is `overflow-hidden` as a last resort. Verified by rendering at 360/390/430
with seven-figure sums — nothing clips, and from ~470px up the size is exactly
`text-2xl` as before. **Keep this in mind for any new KPI-card row:** a Hebrew
RTL card that is one third of a phone screen fits roughly 5-6 digits at most.


### `SalesWorklistPage.jsx` (`/sales-worklist`) — "AI מכירות" ✅ Built 2026-08-27

The prioritized call list. Ranking is **rule-based, not per-lead AI**:

- tier 1 — contract sent, not signed
- tier 2 — offer sent
- tier 3 — urgent / hot
- inside a tier (since 2026-09-13): a near event (next 45 days) first, then the advisor's
  temperature (hot > warm > unknown > cold), then the deal value (latest contract total, else
  latest offer total — `offerTotal` / `contractTotal` in `salesAdvisor.js`), then freshness

Each row shows the temperature pill and the deal value. `sales` sees their own assigned
leads; admin/manager/sales_manager see everything, tagged by rep. A second tab shows
**loss insights** — aggregated reasons deals were lost; the latest patterns +
recommendations are also saved to `settings.sales_loss_lessons` so the per-lead advisor
can apply them.

**DealAdvisor** (in the lead's info tab, "יועץ עסקה") is the per-lead AI part
(`gpt-4o-mini`, JSON, cached in `lead_ai_advice`). Since 2026-09-13 the model sees the
**whole deal**: offer amount + lines, contract status / age / how many times the signing
page was opened (`contract_views`), meetings, open tasks, who spoke last and the customer's
average reply time, the sales playbook (`ai_instructions` + `ai_knowledge_text`) and the
loss lessons. Response: `{ temperature, headline, summary, evidence[], next_action,
suggested_task { title, due_in_days }, suggest_meeting, draft_message, deal_value }`.
The card renders evidence bullets and turns the recommendation into buttons: **"צור
משימה: …"** opens `AddTaskModal` prefilled (title + date, 10:00, `initial` prop),
**"קבע פגישה"** opens `ScheduleMeetingModal`, "השתמש בטיוטה" pushes `draft_message` into
the WhatsApp composer via the `draftSeed` prop. **Draft-only — nothing is ever auto-sent
to a customer.**

### `FinancePage.jsx` (`/finance`) — "כספים" mode

Two independent tools:

**1. Reconciliation.** Each round is a **period** (`finance_periods`) shown as a chips
bar; items are scoped per `(period_id, fingerprint)`. Separate upload slots for the
accountant's karteset (multi-month, merged) and for the expense exports, with per-source
tabs בנק / כאל / מקס. Bank PDF parsers handle both the transfers list ("רשימת ההעברות")
and the checking-account statement ("יתרה ותנועות בעו״ש", signed amounts, expenses =
negatives only). When both bank reports are uploaded, checking rows are **enriched** with
the payee name from the transfers list (amount + ±4 days match, deduped). Re-uploading the
accountant's updated karteset auto-resolves everything it now covers.

- Some bank exports are **image-based** (≈32KB, no text layer) → explicit warning; the
  user must download the full report. Debug: `node server/scripts/debugBankPdf.js <pdf>`.
- CAL/MAX summary rows are skipped; card-charge rows are in `DEFAULT_EXCLUSIONS`;
  `dd-mm-yyyy` dates supported.

**2. Invoice email scan** (`financeInvoiceScanner.js`). Scans the business Gmail plus any
extra OAuth-connected mailboxes: keyword prefilter → `gpt-4o-mini` JSON mode confirms it is
a supplier invoice → downloads attachments and follows body links (including invoice landing
pages) to the real PDF → files into Drive by **email date**, under the folder configured in
AdminPage ("תיקיית חשבוניות בדרייב") with `MM-YYYY` subfolders and a sub-folder per mailbox
address inside each month (since 2026-09-22). Runs nightly at 20:00 server
time, or manually with presets. Runs in the background with a live progress indicator.
Extra mailboxes: "+ חבר תיבת מייל" on the Finance page opens Google OAuth (gmail.readonly);
the token is stored in `finance_gmail_accounts` and every scan covers all active mailboxes
(files always land in the business account's Drive). The OAuth window is opened
synchronously in the click handler (browsers block `window.open` after an `await`); if it
is still blocked the flow runs in the same tab and the callback page returns to `/finance`.
`credentials.json` is a *Desktop* OAuth client (localhost redirects only), so this flow uses
a separate *Web application* client via env `GOOGLE_WEB_CLIENT_ID` / `GOOGLE_WEB_CLIENT_SECRET`
whose authorized redirect URI is `${SERVER_URL}/api/finance/gmail/oauth/callback`; the token
refresh for extra mailboxes goes through the same web client. Without these env vars the
button returns a clear error. The Google account must be a test user while the OAuth app is
in Testing mode.

**Attachment-level filtering (2026-09-24).** An invoice email often carries other PDFs
(inspection report, safety certificate, appendix); previously every PDF in an invoice email
was saved. Now each PDF's text is extracted (`pdf-parse`) and `classifyAttachment()` decides
per document: keyword rules first (חשבונית/קבלה/invoice/receipt vs דו"ח בדיקה/אישור/תעודה/
נספח/הסכם/פוליסה/הצעת מחיר), `gpt-4o-mini` only when ambiguous; image-only PDFs are kept.
If nothing in the email survives and nothing failed, the email is marked *not an invoice*.
The Gmail query also excludes `in:sent` / `in:drafts` — the accountant batches the business
mailbox itself sent were being scanned back in as "invoices" with all 35 attachments.

**2b. Invoice review + trash** (`invoiceReviewService.js`, added 2026-09-24). Card between
the scan and the accountant send: "סקור חשבוניות" lists the month folders; picking one loads
every file in it (root + per-mailbox sub-folders, manual uploads included) joined with
`finance_invoice_files` for subject / sender / email link. The user pages through them one at a
time — the file is streamed through `GET /finance/review/file/:driveId` and shown in an
`<iframe>` (PDF) or `<img>` via a blob URL, because Drive links need Drive permissions — and
"מחק" moves the file in Drive to `חשבוניות / פח / MM-YYYY / <mailbox>` and inserts a
`finance_invoice_trash` row (original folder id kept); the matching `finance_invoice_files`
row becomes `status = 'trashed'`, which the scanner treats as handled so a rescan never
re-uploads it. The "פח" view groups trashed items by month; "שחזר" moves the file back
(recreating the month/mailbox folder if it was deleted) and sets `restored_at`. The trash
folder is not an `MM-YYYY` folder, so the accountant send never includes it. Motivation:
private purchases and Sharviya's own outgoing invoices (copied to the business mailbox) get
classified as supplier invoices.

**2c. Invoice previews** (`invoicePreviewService.js`, 2026-09-24). Phones cannot render a PDF
inside the page (Chrome/Android and Safari offer "Open" → download), so every invoice file
gets its **first page rendered to JPEG** — `pdf-parse` `getScreenshot()` (pdfjs +
`@napi-rs/canvas`, now an explicit dependency so `npm ci` installs the Alpine musl binding)
→ two sizes, 1000px (viewer) and 200px (list thumbnail) — stored in Postgres
`finance_invoice_previews` (BYTEA, ~100–200 KB per invoice). Rendered inline by the scanner
right after the Drive upload (`storePreviewSafe`, never fails the scan); files that predate
previews are rendered lazily on first request and stored. Served by
`GET /api/finance/invoice-preview/:driveId?size=full|thumb&t=<token>` — mounted **without**
`requireAuth` because an `<img>` can't send headers; `t` is a 12h JWT with
`purpose: 'invoice-preview'` issued by `GET /finance/review/preview-token`; response is
`Cache-Control: private, max-age=86400`. The review screen shows the image (and pre-warms the
next two via `new Image()`), "פתח את הקובץ המלא" opens Drive for multi-page invoices; the
saved-invoices list shows a 40px thumbnail per row. On touch devices the preview box
supports horizontal swipe (≥60px, mostly horizontal; `touch-action: pan-y` keeps vertical
scrolling): swipe left = next, right = previous. "⛶ הגדל" opens a fullscreen viewer (fixed
overlay, black background, image at full width, vertical scroll for tall pages) with
translucent floating controls: ✕ top-left, counter top-right, הקודם / מחק / הבא at the bottom;
swipe and ←/→ keys page, Esc closes; page scroll is locked behind it.

**3. Send to accountant** (`accountantSendService.js`, added 2026-09-17). Card under the
invoice-scan card: "שלח לרואה חשבון" opens a panel listing the `MM-YYYY` folders under the
Drive invoices root (`GET /finance/accountant/months`, with file count + size per month and
the last accountant email from `settings.finance_accountant_email`). The user picks months,
enters the accountant's email (+ optional note) and confirms; `POST /finance/accountant/send`
runs in the background (`GET /finance/accountant/status` polled): every file in the chosen
folders is downloaded from Drive and emailed **from the business Gmail** as attachments,
packed into as many emails as needed (~18 MB of files each, "חלק i מתוך n" in the subject).
Attachment names are prefixed with the month (`06-2026 - <file>`). Each send is logged in
`finance_accountant_sends` (email, months[], files_count, emails_sent, note, created_by) and
shown as "שליחות קודמות". Manually uploaded files in the Drive folders are included too —
the source of truth is the folder, not `finance_invoice_files`.
**Per-mailbox folders (2026-09-22):** the scanner now files each invoice under
`חשבוניות / MM-YYYY / <mailbox address> /` (the business mailbox's real address is resolved
via `users.getProfile` and cached in `settings.finance_primary_email`; `drive_folder` stores
`MM-YYYY/<address>`; the column was widened from VARCHAR(20) to TEXT after the first
per-mailbox scan failed every `recordFile()` with "value too long" — the Drive uploads had
already succeeded, so `uploadToDrive()` is now idempotent: a same-named file already in the
target folder is reused, never duplicated). Scan failures carry `gmailId` / `account` /
`emailDate`; the UI links each failure to the email ("פתח מייל", Gmail `?authuser=` + `#all/<id>`)
and can expand the full failure list; failed rows in the saved-invoices list link to the email
too. Files that sit directly in a month folder (older layout) count as the
business mailbox. `/accountant/months` returns `mailboxes[]` per month; on send, when the
chosen months hold more than one mailbox the client asks "לשלוח מכל תיבות המייל?" (cancel =
business mailbox only) and posts `mailboxes: 'all' | [addresses]`; the choice is logged in
`finance_accountant_sends.mailboxes` (NULL = all) and the email body lists counts per mailbox.

**Matching algorithm (2026-10-04).** `findMissing()` no longer matches greedily in file
order. It builds every (expense, karteset row) pair with the same rounded amount inside the
60-day window, sorts the pairs by date distance and assigns closest-first (undated rows last),
so a charge dated the same day as its karteset row can no longer lose that row to an
unrelated earlier charge of the same amount (the איסקנדר ₪200 case). Each missing item gets a
`match_hint` ("₪200 בכרטסת שויכו: כרטסת 26.7 → X (10/07/2026) · …") stored on
`finance_missing_expenses.match_hint` (refreshed on every run, also on adopted rows) and shown
in the expanded row as an amber info line, so the user can see where the same-amount rows went.
Karteset rows carry only amount + date, so name-based tie-breaking is not possible without
changing the karteset parsers.

**Stored karteset per period (2026-10-02).** Every full comparison (and every "העלה כרטסת
מעודכנת") now snapshots the parsed karteset rows into `finance_period_karteset`
(`amount_rounded`, `entry_date`). `POST /reconcile` therefore accepts **expense files only**:
when no karteset file is uploaded it loads the period's stored rows
(`reconcile(files, { storedKarteset })`, response carries `kartesetFromStore`); with neither
it returns "אין כרטסת שמורה לתקופה הזו". `GET /periods` adds `karteset_count` /
`karteset_saved_at`; the UI shows "✓ לתקופה הזו כבר שמורה כרטסת (N רשומות, הועלתה …)" under
the karteset dropzone and enables the compare button with expense files alone. Periods
created before this change have no stored karteset until it is uploaded once more.

### `OperationsPage.jsx` (`/operations`) — "תפעול" mode
Tasks / maintenance / faults, each with a status lifecycle and a dedicated detail view
(`components/ops/TaskDetail`-style: `ChecklistDetail.jsx`, `FaultDetail.jsx`,
`MaintenanceDetail.jsx`). Inventory checklists support add/edit of items, a "filled-by"
stamp per run, and permanent per-item notes with author and timestamp. Reminders on any
entity go out over WhatsApp. In ops mode the calendar shows an event info card plus the
seating chart.

### `SuppliersPage.jsx` (`/suppliers`) + `SupplierCard.jsx`
Supplier directory by category, with an interaction log, files (signed URLs, sendable
over WhatsApp) and the list of events each supplier worked. The supplier **chip** in a
lead card or an event brief opens the full `SupplierCard` as an overlay (X returns to
where you were); the phone is a `tel:` link.

### `RSVPsPage.jsx` / `RSVPDetailPage.jsx` (`/rsvps`) — "אישורי הגעה" mode
Campaign list and detail: guest import, sending the approved Meta template, reminders,
live counts by state, and export. Replies arrive on the Meta webhook and move the guest
through the state machine.

### `EventsPage.jsx` (`/events`) — "הפקה" mode
Two tabs: **בהפקה** (stages `deposit` / `production`) and **אירועים שהסתיימו**
(`completed`), each row opening the lead card.
In the **בהפקה** tab (2026-10-15, Oran): the card shows **אחראי הפקה: <name>** (`production_manager_id`,
"לא נבחר" when empty) instead of the lead owner; and an event whose day has passed (Israel date,
`event_passed` from `GET /api/leads`) with the full payment not confirmed gets a red border and a red
line **"אירוע הסתיים ולא התקבל תשלום"**. The אירועים שהסתיימו tab is unchanged. `GET /api/leads` now
also returns `production_manager_name` and `event_passed`.

### `ManagementPage.jsx` (`/management`) — "ניהול" mode
Employee-activity dashboard for admin/manager. Columns: calls made / calls documented,
meetings done / meetings documented, notes, WhatsApp sent, tasks created / completed,
leads created, files uploaded — over a chosen date range, plus first and last activity
per employee. Fed by `GET /api/analytics/employee-activity` and `user_sessions`.

### `MyActivityPage.jsx` (`/my-activity`) — "הפעילות שלי" (Phase 52)
The signed-in user's own version of ניהול: range picker, summary strip, days newest first with
the customer lines. Reached from the 👤 button in the bottom nav; every role.
Clicking an employee opens the daily rows and, under each day, one line per customer handled
that day (Phase 51): name (link to the lead) → talk minutes → action chips → stage. Blocked
users are not listed.

### `AnalyticsPage.jsx` (`/analytics`) — reworked 2026-08-13
- **KPI cards:** total received / closed / not-closed / still-active (= total − closed −
  lost) / close % / drop %.
- **פעילות card** — a distinct-lead sales funnel: offers sent (`price_offers.created_at`)
  → contracts sent (`contracts.created_at`) → contracts signed (`status='signed'` +
  `signed_at`), each range-filtered on its own table's date, with conversion %.
- **byMonth** — fixed 6 months, purple bars = closings **by close date** (a
  `generate_series` spine), with a hover tooltip.
- **bySource** — kept as a *cohort* view on purpose (it measures source quality, not
  monthly output) and returns closed / offers / contracts per source. Instagram is split
  out of WhatsApp by CTA detection.
- ⚠ Since 2026-08-13 Analytics "closed" is **event-based** — it equals the רווחים page
  count for the same window, instead of the old cohort count.

### `AIChat.jsx` — the assistant
Floating button, SSE streaming, OpenAI tool calling. Tools are filtered by the user's
roles:

| Tool | Roles | What |
|---|---|---|
| `get_my_tasks` | all | open tasks / overdue |
| `get_today_schedule`, `get_schedule`, `get_leads`, `get_lead_details` | admin/manager/sales_manager/sales/production | schedule + leads (own vs all by role) |
| `get_lead_documents` | same | offers (date, total), contracts (status, total, signing-page opens), financial docs (pending + issued), files |
| `get_urgent_leads`, `get_sales_worklist`, `get_analytics_kpis` | admin/manager/sales_manager/sales | leads without contact, the ranked AI worklist, period KPIs + sources |
| `get_op_tasks`, `get_maintenance`, `get_event_brief` | admin/manager/operations/production | ops + the event brief (contract chef/bar/guests, brief data, suppliers, checklist, seating) |
| `get_suppliers` / `get_rsvp_summary` | suppliers / rsvp roles | |
| `get_finance_summary` | admin/manager/finance | pending approvals, open reconciliation items, invoices scanned (30d), payments without a document |
| `get_employee_activity` | admin/manager | per-employee counts (calls, meetings, notes, WA, tasks, leads, contracts sent/signed) + tracked hours |
| `propose_task` (all), `propose_note` (lead roles), `propose_fault` (ops roles) | | **proposals only** |

**Actions with confirmation (2026-09-13).** The assistant never writes by itself: a
`propose_*` tool returns a proposal, the route emits an SSE `action` event, and the chat
renders an `ActionCard` (editable title / date / text, "אשר" / "בטל"). Only "אשר" calls
`POST /api/chat/actions`, attributed to the confirming user. The tool result tells the
model to describe the proposal and not to claim it was done.

**Knowledge base.** The admin-managed knowledge base (`ai_knowledge_files` +
`ai_knowledge_text`) is injected into the system prompt; the assistant can show
knowledge media with a `[[media:ID]]` tag and — since 2026-09-13 — hand over a knowledge
file with a `[[file:ID]]` tag, rendered as a chip (name, open via signed URL). Both media
and file chips carry **"שלח בוואטסאפ"** (`SendSheet`): to the lead the user is looking at,
to the user's own phone, or to any number (`POST /api/chat/send`). The system prompt
lists the sendable files (only rows with `stored_name`; older uploads must be re-uploaded).

> **KB media and the private bucket:** `crm-files` is private, so `getPublicUrl` output
> 404s ("Bucket not found"). Every read — `GET /api/chat/media` and the admin
> knowledge-media routes — signs the URL at read time (`storageService.getSignedUrl`,
> 6h). Never store or serve a public URL from this bucket.

### `SignaturePage.jsx` (`/sign/:token`) — customer contract signing
Public page: reads the contract by token, renders it, takes the signer's name, ID number
and drawn signature, then produces the signed PDF. Fully **bilingual** — every scaffolding
and form string branches on `contract_data.language === 'en'`, mirroring `buildContractHtml`.

### Contracts & price offers — the shared rules
- **Deposit** is calculated from the **pre-VAT subtotal**. `depositAmt` / `depositPct` /
  `depositAmtVat` label overrides are honored in the preview, the signing page and the PDF.
- Hierarchical clause numbering 1–6 with 3.x / 5.x / 6.x, in Hebrew and English.
- Per-price VAT incl/excl entry (rows and extra-guest), free-text lines in the event and
  costs sections, and a גמר חשבון payment-terms block (security + reserve cheques, all editable).
- "Import from a previous document" is the **first** step of both flows. Importing from an
  English document keeps the Hebrew default texts and reverts row labels via the
  `DEFAULT_ROWS` map — only the data is imported; English is applied at preview as designed.
- **Chef/bar menu popup texts** (`fields.chefMenu` / `barMenu`) are anchored to their
  "המחיר כולל" bullet by **content match** (`/תפריט שף|chef menu/i`) — never by array
  index, because the includes list is editable and is imported from offers with a different
  layout. The same logic lives in **5 render sites**: `contracts.js`, `priceOffer.js`,
  LeadCard's contract preview, LeadCard's offer preview, `SignaturePage.jsx`. Keep them in sync.
- The postponement date in the cancellation section is computed (event + 6 months) but
  overridable via `texts.cancellationDateLabel` (the same `*Label` pattern as `remainderAmtLabel`).
- PDFs are rendered with `puppeteer-core` (`PUPPETEER_EXECUTABLE_PATH`).

### Seating charts — `SeatingChart.jsx`, `SeatingTemplateGallery.jsx`
Drag-and-drop canvas per section, saved to `seating_layouts`, with AI assist, per-element
guests and image, a floor-plan background per section and an admin-managed template gallery.

### Pending financial documents — `PendingDocsModal.jsx` / `PendingDocDetail.jsx`
Managers open the approvals queue from the nav badge or from the WhatsApp deep link
`/?pendingDocs=1`, which auto-opens the modal. The document's creator sees a banner with
the approve/reject result until they dismiss it (`creator_seen`).

---

## Background Services (`server/index.js → startCronJobs()`)

| Service | Interval | Notes |
|---|---|---|
| Gmail poll | 10 minutes | `pollGmail()` runs immediately on start. Skipped if no `google_token.json` |
| WhatsApp webhook | On start | Registers `SERVER_URL/api/whatsapp/webhook` with Green API if `SERVER_URL` is set. Includes `incomingWebhook: 'yes'` + `outgoingMessageWebhook: 'yes'` to prevent settings reset on Railway restart. |
| WhatsApp long-poll | Continuous | Used locally when `SERVER_URL` is not set — does not affect webhook registration |
| Task reminders | Every 2 min | 30s delay on boot. Due-task look-ahead: `NOW() + INTERVAL '2 minutes'`. Postpone endpoint also schedules exact-time `setTimeout` so reminder fires at precisely the new due time. |
| Google Calendar poll | Every 5 min | `calendarPollService.pollGoogleCalendar()` → `google_calendar_cache` |
| Israeli holidays import | On start | `importHolidays()` reads `server/data/holidays.json` (2025–2031, Jewish/Israeli only, Hebrew names, built from the user's ICS export). Fetching Google's public holiday calendar did **not** work in production — do not go back to it |
| Drive folder sync | Every 5 min | `driveService.syncDriveFolders()` → `drive_cached_files` |
| Sales briefings | Every 15 min | `salesBriefingService.runSalesBriefings()` — fires the morning/evening WhatsApp briefing when the configured hour arrives |
| Production briefings | Every 15 min | `productionBriefingService.runProductionBriefings()` — production morning briefing at the sales morning hour; "event ended, close it" reminders at `event_close_reminder_hour` (default 10) |
| WhatsApp history sync | Every 30 min | `waSyncService.syncWhatsAppMessages()` — backfills messages Green API delivered while the server was down |
| Meeting reminders | Every 60 min | `meetingReminderService.sendMeetingReminders()` |
| Invoice scan | Daily 20:00 | `financeInvoiceScanner.startDailyInvoiceScan()` |
| Payment-signal close scan | Every 15 min | `paymentSignals.closeDocumentedPaymentSignals()` — closes "תשלום ללא מסמך" signals once their receipt exists (signals are opened synchronously in `PATCH /api/leads/:id`, see below) |

### Payment signals — "תשלום ללא מסמך" (`server/services/paymentSignals.js`) ✅ Built 2026-09-13, reworked 2026-09-14
An employee marks in the lead card that money was received, and no receipt follows.
**Trigger = the employee's marking, not customer messages** (Oran, 2026-09-14):
- `PATCH /api/leads/:id` compares the row before/after: `deposit_confirmed` false→true
  **or** stage → `deposit` ("התקבלה מקדמה") opens a `deposit` signal (amount =
  `deposit_amount`, date = `deposit_date`); `full_payment_confirmed` false→true opens a
  `full_payment` signal. One open signal per (lead, kind).
- Not opened / auto-closed when the lead already has enough **receipt-type documents**:
  files named `קבלה-*` / `חשבונית-מס-קבלה-*` or `pending_documents` of type 400/320 (not
  rejected). A deposit needs 1, a full payment needs 2 when a deposit was marked (else 1).
  The 15-min cron `closeDocumentedPaymentSignals()` closes signals whose receipt appeared;
  the receipt made from the banner calls `/done` explicitly.
- Rows in `payment_signals` (`kind`, `amount`, `said_at` = the payment date entered,
  `snippet` = "מקדמה סומנה כהתקבלה על ידי <עובד>", `marked_by`, `status` open | done |
  dismissed). The `message_id` / `interaction_id` columns are unused since the rework.
- UI: amber **banner at the top of the lead card** ("מקדמה של ₪8,000 סומנה כהתקבלה (10.9)
  — ועדיין לא הופקה קבלה") with **"הפק קבלה ←"** — opens `InvoiceModal` prefilled
  (`initial` prop: type 400 קבלה, amount, item "מקדמה על חשבון האירוע" / "תשלום מלא עבור
  האירוע", payment date = the entered date) — and **"לא רלוונטי"**. Header badge
  **"🧾 N תשלומים בלי קבלה"** for admin/manager/finance → `PaymentSignalsModal` (kind pill,
  row opens the lead; dismiss inline). Also surfaced by the assistant's `get_finance_summary`.

### Reminder Service (`server/services/reminderService.js`)

Runs every 30 minutes. Four reminder types:

1. **No contact in 24h** — lead at stage `new` with no interactions → WhatsApp to assigned user
2. **Offer stale 3 days** — lead at `offer_sent` with no activity in 3 days → WhatsApp to assigned user
3. **Contract stale 5 days** — lead at `contract_sent` with no activity in 5 days → WhatsApp to assigned user
4. **Due tasks** — tasks with `remind_via = 'whatsapp'` due within window, `remind_sent_at IS NULL`:
   - **Duplicate prevention:** atomic `UPDATE tasks SET remind_sent_at = NOW() WHERE id = $1 AND remind_sent_at IS NULL RETURNING id` — only one server instance wins
   - **Message format:**
     ```
     ⏰ תזכורת משימה: "{title}" עבור הליד "{lead}" - עכשיו!
     🔗 לפתיחת הליד: {baseUrl}/?lead={leadId}
     👇 פעולות (הושלם / דחייה / המשך): {baseUrl}/task-action/{taskId}?token={jwt}
     ```
   - Token: `jwt.sign({ taskId, type: 'postpone' }, JWT_SECRET, { expiresIn: '48h' })`
   - `baseUrl` = `process.env.SERVER_URL || 'https://crm-production-c3df.up.railway.app'`

---

## Google Calendar Integration

### Event Date Marking
- `syncLeadToCalendar(leadId, type)` — creates/patches Google Calendar event
- Type `option` → yellow (colorId: 5), `confirmed` → green (colorId: 2)
- Title: `{lead name} - {event type}`, time: `event_date T event_time` (2-hour block, Israel timezone)

### Meeting Scheduling
- `createMeeting({ leadId, title, start, end, guestEmail, guestName })` — creates GCal event with guest attendee, `sendUpdates: 'none'`; stores row in `meetings` table; logs `meeting` interaction to timeline
- `sendMeetingInvite(eventId)` — patches with `sendUpdates: 'all'` (sends email invite)
- `getMeetingRsvpStatus(eventId, guestEmail)` — returns attendee `responseStatus`
- `deleteMeeting(googleEventId)` — deletes GCal event
- `updateMeetingTime(googleEventId, start, end)` — patches GCal event start/end times
- `patchEventDescription(eventId, prependText)` — prepends text to event description (used by lead self-confirmation)
- Location: `שרביה, פנחס בן יאיר 3, תל אביב`
- **ISO string timezone rule:** start/end ISO strings are always built on the **frontend** (browser in Jerusalem TZ via `new Date(...).toISOString()`) — never on the server — to avoid UTC offset errors

### WhatsApp Meeting Messages
- New meeting: `שלום! קישור לפגישה שנקבעה לך ל-[DD/MM/YYYY] בשעה [HH:MM] בשרביה:\n[ICS URL]`
- Rescheduled: `שלום! הפגישה שלך נדחתה לתאריך [DD/MM/YYYY] בשעה [HH:MM]–[HH:MM].\nהנה הקישור המעודכן:\n[ICS URL]`

---

## WhatsApp Integration (Green API)

- **Webhook mode** (production): Green API POSTs to `/api/whatsapp/webhook`
- **Long-poll mode** (local): `whatsappPoller.js`
- Group messages filtered out by `@g.us` suffix

### Inbound message types handled
| typeMessage | Handling |
|---|---|
| textMessage | Text stored in `messages.body` |
| extendedTextMessage | Text stored in `messages.body` |
| imageMessage | Downloaded from `imageMessageData.downloadUrl`, uploaded to Supabase, stored in `files` table, `[[FILE:id\|name]]` in body |
| documentMessage | Same, uses `fileMessageData.downloadUrl` + `fileName` |
| audioMessage / extendedAudioMessage | Same |
| videoMessage | Same |
| All others | Ignored (group messages, stickers, location, etc.) |

Media download failures degrade gracefully: caption or `[typeMessage]` stored as text body.

### Outbound file send
Upload to Green API storage → get `urlFile` → upload to Supabase → insert into `files` table → send via `sendFileByUrl` → embed `[[FILE:id|name]]` in message body.

### Multiple recipients (contact people) ✅ Built 2026-09-05
A lead can have several contact people — `leads.phone`/`leads.email` plus the
extra `lead_contacts` rows (a couple booking a wedding, a client plus their
event producer). Every send flow can now target more than one of them.

- **Client** — `ContactCheckList` in `LeadCard.jsx` replaced the radio buttons
  and `<select>`s in all six send flows (ContractModal, PriceOfferModal,
  WhatsAppTab, TaskActionModal, MeetingActionModal, ScheduleMeetingModal), for
  phones **and** emails. It keeps the existing state shape: the value stays a
  **comma-separated string** (`waPhone`, `emailTo`), so no send code changed.
  It only renders when the lead has more than one contact of that type, and
  shows "יישלח ל-N נמענים" once two or more are ticked.
- **Server (WhatsApp)** — `parsePhoneList()` in `routes/whatsapp.js` splits on
  commas **before** `normalizePhone()` (which strips non-digits, so a raw comma
  list would collapse into one bogus number), then de-duplicates. `/send` and
  `/send-file` loop over the list. A file is uploaded to Green API **once** and
  `sendFileByUrl` is called per recipient. Each recipient gets its own
  `messages` row (`contact_value` = that number), so the timeline shows who
  received what. One recipient failing (e.g. a number not on WhatsApp) is
  logged and skipped — the others still go out; only an all-fail returns 500.
- **Server (email)** — `POST /api/leads/:id/email/send` accepts an array or a
  comma-separated `to` and joins it into one RFC 5322 `To:` header.
- **Contracts** — `contracts.whatsapp_phone` now stores a comma-separated list,
  and the extra email recipients are kept in
  `contract_data.fields.clientEmailExtra` (the first address stays
  `fields.clientEmail`, which is what gets printed on the contract itself).
  On signing, the signed PDF goes back to **every** recipient the contract was
  sent to, on the channel it was sent through.

### WhatsApp auto-reply chatbot

Driven by three `settings` keys: `wa_chatbot_enabled` (`'true'` to arm it),
`wa_chatbot_greeting`, `wa_chatbot_followup`.

- On the lead's **1st** inbound message → send the greeting.
- On the **2nd** → send the follow-up, then run `extractLeadDetails(text)`
  (`gpt-4o-mini`) and fill in `name`, `event_type`, `event_date_text`, `guest_count`
  — **only fields that are still empty** are written.
- **Stage guard** (`e53c089`): the bot replies only while the lead's stage is
  `new` or `new_no_answer` — i.e. while it is still in the "new leads" tab.

### Meta WhatsApp (`server/services/metaWhatsapp.js`)
The Graph API channel, used for RSVP campaign templates and by the AI chat's
`sendText`. Separate credentials from Green API (`META_RSVP_*`).

### Green API outage playbook
`waSyncService.syncWhatsAppMessages()` (every 30 min) backfills messages that arrived
while the server was down. For gaps longer than 24h use
`server/scripts/bulkImport.js` — verified during a real Green API outage.

---

## AI Features

**All AI runs on OpenAI.** The client is created lazily per request, so a missing
`OPENAI_API_KEY` degrades the feature instead of breaking boot.

| Feature | Where | Model |
|---|---|---|
| Voice note → text | `routes/ai.js` `/transcribe` — mic button in the activity composer | `whisper-1` (Hebrew) |
| Translate (he ⇄ en) | `routes/ai.js` `/translate` — per-message button + compose form | `gpt-4o-mini` |
| Suggest reply | `routes/ai.js` `/reply` — reads the full conversation + `ai_instructions` | `gpt-4o` |
| Improve draft | `routes/ai.js` `/improve` + `ai_instructions` | `gpt-4o-mini` |
| Chat assistant | `routes/chat.js` — SSE streaming, role-scoped tool calling | `gpt-4o-mini` |
| Lead extraction from WhatsApp | `routes/whatsapp.js` chatbot | `gpt-4o-mini` |
| Event cost lines | `services/eventCostService.js` — JSON mode over the cost-model KB doc | `gpt-4o-mini` |
| Invoice classification | `services/financeInvoiceScanner.js` — JSON mode | `gpt-4o-mini` |
| Deal advisor + loss insights | `services/salesAdvisor.js` — JSON mode, cached | `gpt-4o-mini` |
| Reminder text | `services/reminderService.js` | `gpt-4o-mini` |

`ai_instructions` (admin-editable free text) is injected into every reply/improve
system prompt. The AI chat additionally gets `ai_knowledge_text` and the extracted
text of every `ai_knowledge_files` row.

> **When touching anything model-related, check the current model names — do not
> answer model questions from memory.**

### AI sales briefings (WhatsApp) ✅ Built 2026-08-27, reworked 2026-09-08
A morning day-opener and an evening summary, sent over WhatsApp: reps get their own
leads, users who see everyone's leads (admin / manager / sales_manager) get **one
aggregate** briefing — even when they also hold the `sales` role (before 2026-09-08 the
rep loop ran first and such users, e.g. Gili, got only their own leads). Fired at most
once per kind per person per day (`sales_briefing_log` UNIQUE `(kind, recipient,
sent_on)`); hours come from `sales_briefing_morning_hour` /
`sales_briefing_evening_hour` (default 8 / 18, Asia/Jerusalem) and the whole thing is
gated on `sales_briefing_enabled`. The cron runs every 15 minutes and checks whether
the hour has arrived.

**Who is skipped (2026-09-19).** Both recipient queries require
`NOT COALESCE(blocked, false)`, so a user blocked in the admin panel gets no briefing.
A user with `users.shabbat_mode` (שומר שבת, the toggle next to "חסום" in ניהול →
משתמשים) is skipped on **Friday and Saturday** Israel time — the weekday comes from
`Intl.DateTimeFormat(..., { timeZone: 'Asia/Jerusalem', weekday: 'short' })`, so DST
never shifts it. Such a skip deliberately does **not** write to `sales_briefing_log`:
nothing is owed for that day, and Sunday's briefing goes out normally. The flag covers
only these two sales briefings — production briefings, task and operations reminders are
unaffected (Oran, 2026-09-19).

**Format (2026-09-08) — no AI text at all.** The gpt-4o-mini "motivating opener" was
removed; the message is fully deterministic (`buildBriefingText`):

```
☀️ פתיחת יום — שרביה · יום שלישי 8.9
כל הנציגים                      ← or "הלידים של <rep>"
📝 14 חוזים ממתינים לחתימה
💰 17 הצעות מחיר פתוחות
🔥 86 דחופים / ללא קשר

📝 *חוזים שנשלחו וטרם נחתמו* (14)

1. *שם הלקוח* · <rep>
   חתונה · אירוע 13.11.2026 [🔴 קרוב] · חוזה נשלח 3.9 (לפני 5 ימים)
   קשר אחרון 5.9 (לפני 3 ימים) · שלחנו ללקוח: "…70 chars…"
   ⏳ הלקוח לא ענה כבר 3 ימים — לעשות פולואפ
   https://www.proevent.co.il/?lead=653
```

Per lead: who the rep is, event type/date, **when the contract / price offer was sent**
(`contracts.created_at` / `price_offers.created_at`, tier 1 / tier 2), **the last real
contact** — date, who did it and what it was (`הלקוח כתב` / `שלחנו ללקוח` /
`התקשרנו` / `ניסינו להתקשר, אין מענה` / `הערה` / `פגישה`, plus a 70-char snippet;
stage-change 🔄 and auto-reminder markers are excluded by `getWorklist`) — and a
**"who has the ball" flag**: `❗ הלקוח פנה אחרון` when the last contact was inbound,
`⏳ הלקוח לא ענה כבר N ימים` when we wrote last and ≥2 days passed, `👉 אין קשר מתועד`
when there is nothing. Max 10 leads per tier, then `… ועוד N` with a link to
`/sales-worklist`. Tier 3 items show `עדיפות דחוף/גבוה` instead of a sent date.

---

## Public landing page (`server/landing/`) ✅ Built 2026-09-14

The marketing site for ProEvent lives in the same Express app. Files: `index.html`
(static render of Oran's Claude-Design package `design_handoff_proevent_landing` — the
`sc-for`/`sc-if` loops expanded, texts verbatim, competitor names shown as designed),
`nocturne.css` (the design tokens), `og.png`, `robots.txt`, `sitemap.xml`.

**Routing rule (`server/index.js`):** `GET /` serves the landing page **unless** the
request carries the `crm_app=1` cookie or any query string. `LoginPage` sets the cookie
on login (1 year, `SameSite=Lax`); logout and the 401 interceptor clear it. So a logged-in
browser keeps landing in the app at `/`, WhatsApp deep links (`/?lead=ID`, `/?pendingDocs=1`)
always reach the app, and visitors / Googlebot get the marketing page. "כניסה למערכת" in the
nav → `/login`. Assets under `/site/*` (1-day cache); `/robots.txt` disallows every app
path and points to `/sitemap.xml`.

SEO baked in: title/description, canonical `https://www.proevent.co.il/`, Open Graph +
Twitter card (`/site/og.png`), JSON-LD `SoftwareApplication` + `FAQPage` (from the FAQ
texts), Inter/Heebo via Google Fonts, Phosphor icons via unpkg. GA4 property "ProEvent" `G-GJS5B65VR9` is the default (2026-10-30); env
`GA_MEASUREMENT_ID` overrides it. The gtag snippet is injected at boot; the demo form fires
`generate_lead` on success. Mobile: the README's "under 900px" rules (one column, static
invoice card, burger nav, 36px h1) live in the page's own `<style>`.

Form → `POST /api/public/demo-request` (see API). Thank-you state swaps in place.

**Brand / logo (2026-09-14).** Oran's logo package lives in `client/public/logo/` (served at
`/logo/*` for both the app and the landing page): `mark-gradient.svg` (bolt, gradient
`#7c5cff → #d946ef`), mono marks (accent / white / black), horizontal logos, `favicon.svg`,
`app-icon.svg` / `app-icon-512.png`, plus its README (wordmark = "proevent" in Manrope 700,
"event" in `#d2cefd`). Used: landing nav (mark + wordmark, per the README snippet) and
footer; `client/public/favicon.svg` replaced; app `index.html` → `<title>ProEvent CRM</title>`,
`lang="he"`, apple-touch-icon, `manifest.webmanifest` (name ProEvent CRM, standalone, the
512 icon) so "add to home screen" shows the icon; `LoginPage` shows the app icon above
"שרביה CRM" with a small "proevent" wordmark; the app top bar shows the white mono mark next
to "שרביה CRM". Contract / offer PDFs keep `client/public/logo.jpg` — that is Sharviya's
logo on customer documents, not the product's.

## Blog + content pages (`server/landing/pages.js`) ✅ Built 2026-10-21

Markdown files under `server/landing/content/blog/*.md` (front matter: `title`, `description`,
`date`, `updated`, `topic`, `author`, `slug`, `draft`) are rendered at boot into the landing
page's Nocturne look (same nav + "מאמרים" link (URL stays /blog), footer, demo form → `/api/public/demo-request`,
GA via `GA_MEASUREMENT_ID`). Routes: `GET /blog` (index, newest first), `GET /blog/:slug`
(BlogPosting + BreadcrumbList JSON-LD, canonical, OG), `GET /sitemap.xml` (now dynamic —
the static `server/landing/sitemap.xml` was removed). Unknown slugs fall through to the SPA.
Tiny built-in Markdown subset (headings, paragraphs, bold/italic, links, lists, `- [ ]`
checklists, blockquotes, rules) — no new dependency. New post = new `.md` file + deploy.
First three posts: `what-is-crm`, `crm-for-event-venues`, `our-story` (founder story, venue
not named). Marketing plan: Claude Project doc `claude/proevent-marketing-plan.md`.

## Runtime DB Migrations (boot)

`server/index.js` runs a long series of `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ...
ADD COLUMN IF NOT EXISTS` statements on every boot (safe to re-run). There is **no
separate migration pipeline** — a new column must be added defensively here, or old
rows and restarts break.

Beyond the original core list below, boot also creates every module table listed in
"Data Model — modules added after the first release", re-applies the `leads` stage /
priority / source CHECK constraints (drop + add, so the allowed values can grow), and
runs a few one-time idempotent data fixes (the Instagram source backfill; the
2026-08-06 finance scanned-email reset).

Original core statements:

```sql
CREATE TABLE IF NOT EXISTS messages (...)
CREATE TABLE IF NOT EXISTS processed_emails (...)
ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT TRUE
ALTER TABLE lead_interactions ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT TRUE
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS result TEXT
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS remind_sent_at TIMESTAMPTZ
ALTER TABLE leads ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(500)
ALTER TABLE leads ADD COLUMN IF NOT EXISTS meeting_event_id TEXT
ALTER TABLE leads ADD COLUMN IF NOT EXISTS meeting_rsvp_status VARCHAR(20)
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deposit_amount NUMERIC
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deposit_date DATE
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deposit_confirmed BOOLEAN DEFAULT FALSE
ALTER TABLE leads ADD COLUMN IF NOT EXISTS production_notes TEXT
ALTER TABLE leads ADD COLUMN IF NOT EXISTS lost_reason VARCHAR(50)
ALTER TABLE leads ADD COLUMN IF NOT EXISTS lost_reason_text TEXT
ALTER TABLE leads ADD COLUMN IF NOT EXISTS event_time VARCHAR(10)
ALTER TABLE leads ADD COLUMN IF NOT EXISTS priority VARCHAR(20) DEFAULT 'normal'
ALTER TABLE leads ADD COLUMN IF NOT EXISTS assigned_to INT REFERENCES users(id)
ALTER TABLE leads ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id)
ALTER TABLE lead_interactions ADD COLUMN IF NOT EXISTS direction VARCHAR(10) DEFAULT 'outbound'
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assigned_to INT REFERENCES users(id)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS remind_via VARCHAR(20) DEFAULT 'app'
ALTER TABLE files ADD COLUMN IF NOT EXISTS stored_name TEXT
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT, updated_at TIMESTAMPTZ DEFAULT NOW())
INSERT INTO settings (key, value) VALUES ('ai_instructions', '') ON CONFLICT (key) DO NOTHING
ALTER TABLE messages ADD COLUMN IF NOT EXISTS sent_by INT REFERENCES users(id) ON DELETE SET NULL
```

---

## Deployment

- **Platform:** Railway (auto-deploy on push to `main`)
- **Domain:** www.proevent.co.il
- **Build:** `npm install --prefix client && npm run build --prefix client` (Vite)
- **Start:** `node server/index.js`
- **Static files:** React build from `client/dist`; `/uploads` path returns 404 (files now in Supabase)

---

## File Structure

```
/
├── PRD.md                          # this document
├── AGENTS.md                       # agent contract for this repo
├── bedrock/                        # project cockpit: Memory / Work / Views
├── client/src/
│   ├── pages/
│   │   ├── LeadsPage.jsx           # sales mode — 4 tabs, search, board
│   │   ├── LeadDetailPage.jsx      # /leads/:id
│   │   ├── EventsPage.jsx          # production mode — בהפקה / הסתיימו
│   │   ├── CalendarPage.jsx
│   │   ├── AnalyticsPage.jsx
│   │   ├── SalesPerformancePage.jsx  # רווחים — profit per closed event
│   │   ├── SalesWorklistPage.jsx     # AI מכירות — worklist + loss insights
│   │   ├── FinancePage.jsx           # כספים — reconciliation + invoice scan
│   │   ├── OperationsPage.jsx        # תפעול — tasks / maintenance / faults
│   │   ├── SuppliersPage.jsx
│   │   ├── ManagementPage.jsx        # ניהול — employee activity
│   │   ├── RSVPs/{RSVPsPage,RSVPDetailPage}.jsx
│   │   ├── SignaturePage.jsx         # public /sign/:token — bilingual
│   │   ├── AdminPage.jsx             # settings, users, KB, seating templates
│   │   ├── TasksPage.jsx
│   │   ├── LoginPage.jsx
│   │   ├── PostponePage.jsx          # legacy standalone postpone page
│   │   └── TaskActionPage.jsx        # complete / postpone / follow-up
│   ├── components/
│   │   ├── LeadCard.jsx              # the big one: info + tasks + WA/email tabs
│   │   ├── AddLeadModal.jsx  AddSupplierModal.jsx  SupplierCard.jsx
│   │   ├── EventBriefModal.jsx  ProductionChecklist.jsx
│   │   ├── SeatingChart.jsx  SeatingTemplateGallery.jsx
│   │   ├── InvoiceModal.jsx  PendingDocsModal.jsx  PendingDocDetail.jsx
│   │   ├── AIChat.jsx  DriveFilePicker.jsx  AppCalendar.jsx  FilterPanel.jsx
│   │   └── ops/{ChecklistDetail,FaultDetail,MaintenanceDetail}.jsx
│   ├── context/AppModeContext.jsx    # the 8 modes + openLeadId
│   ├── utils/{device.js, docTypes.js}
│   ├── api.js                        # axios instance with auth interceptor
│   └── App.jsx                       # routes, RootRedirect, mode-aware bottom nav
├── server/
│   ├── index.js                      # Express app, boot migrations, cron jobs
│   ├── db/{pool.js, migrate.js}
│   ├── middleware/auth.js
│   ├── utils/{phoneUtils.js, leadSource.js}
│   ├── data/holidays.json            # Israeli holidays 2025-2031 (from an ICS export)
│   ├── fonts/                        # Hebrew fonts for PDF rendering
│   ├── scripts/
│   │   ├── googleAuth.js             # re-authorize the Google token (drive.file scope)
│   │   ├── debugBankPdf.js           # inspect a bank PDF the parser choked on
│   │   ├── testReconcile.js          # reconciliation engine vs prototype output
│   │   ├── bulkImport.js             # Green API outage backfill (>24h gaps)
│   │   ├── seedUsers.js  fixGmailDates.js  fixTelekol.js
│   ├── routes/
│   │   ├── auth.js  users.js  leads.js  files.js  fileDownload.js
│   │   ├── whatsapp.js  calendar.js  tasks.js  taskPostpone.js
│   │   ├── contracts.js              # contractLeadRouter + contractPublicRouter
│   │   ├── priceOffer.js  greeninvoice.js
│   │   ├── operations.js  productionChecklist.js  eventBrief.js
│   │   ├── suppliers.js  rsvp.js  drive.js  presence.js
│   │   ├── sales.js  finance.js  analytics.js
│   │   ├── ai.js                     # transcribe / translate / reply / improve
│   │   ├── chat.js                   # AI assistant, SSE + role-scoped tools
│   │   └── admin.js                  # settings, users, KB, seating, floorplans
│   └── services/
│       ├── gmailService.js           # 10-min poll, lead parsing
│       ├── calendarService.js  calendarPollService.js
│       ├── whatsappPoller.js  waSyncService.js  metaWhatsapp.js
│       ├── storageService.js         # Supabase: uploadFile / deleteFile / getSignedUrl
│       ├── reminderService.js  meetingReminderService.js
│       ├── driveService.js
│       ├── eventCostService.js       # AI cost lines, runs on contract signing
│       ├── salesAdvisor.js           # worklist ranking, analyzeLead, lossInsights
│       ├── salesBriefingService.js   # morning / evening WhatsApp briefings
│       ├── financeReconcile.js       # bank/CAL/MAX + karteset parsing and matching
│       └── financeInvoiceScanner.js  # Gmail → AI classify → Drive filing
```

## Known Limitations & Future Work

| Item | Status |
|---|---|
| Facebook Messenger / Instagram DM webhooks | Not started. Instagram leads are currently identified by CTA text on WhatsApp messages, not by the Graph API |
| AI bot (auto-reply to new leads) | ✅ Built — greeting + follow-up + AI field extraction, stage-guarded (see "WhatsApp auto-reply chatbot") |
| Auto-drafted cold follow-ups | Not built (deliberately deferred) |
| AdminPage UI for the briefing hours | Not built — the settings keys exist, but they must be edited directly |
| Analytics dashboard | ✅ Reworked 2026-08-13 — period KPIs, activity funnel, closings by close-date |
| Stage-history table | Does not exist. Close month falls back to parsing the `'… ← התקבלה מקדמה'` stage note — a known fragility |
| Chef/bar menu anchoring | Duplicated across 5 render sites; editing one and not the others reintroduces the wrong-bullet bug. Grep for `chefIdx` |
| Commission automation | Not built — commissions are computed by hand from the רווחים page |
| Meeting RSVP tracking | Only via the Google Calendar email invite; there is no direct WhatsApp confirmation of a meeting (guest **event** RSVP is a separate module — see Phase 19) |
| VAT option for package fields | Deferred by choice |
| Inbound WhatsApp media > 30s download | Times out gracefully, stores caption or type label as fallback |
| Bank exports without a text layer | Image-based PDFs cannot be parsed; the user is warned and must re-download the full report |
| Invoice scan — one-time setup | Google token must be re-authorized with the `drive.file` scope (`node server/scripts/googleAuth.js` → update `GOOGLE_TOKEN_B64`), and the redirect URI `https://www.proevent.co.il/api/finance/gmail/oauth/callback` must be registered in Google Cloud Console |

---

## Build Phases — Status

### Phase 139 — Supplier deal per event: amount, terms, paid ✅ Built 2026-11-29 (1.41.0) — DB queries tested on a local Postgres, screens rendered with sample data; not tried on production data
Oran (29.11): for suppliers closed inside an event's production he wants to write how much to pay
them and the details of the deal for that specific event, by clicking the supplier inside the
event; the same details must show in the supplier's own card for every event he worked.
Decisions (asked 29.11, mock-up shown first): click on a supplier inside the event opens the deal
window (with a link to the full supplier card); works in the lead card's ספקים block AND in the
event brief, on one shared record; **managers only** (admin / manager) see amounts and terms;
a "שולם לספק" mark is included.
- **Data**: on the existing `lead_suppliers` link — `amount NUMERIC(12,2)`, `deal_notes`, `paid`,
  `paid_at`, `deal_updated_at`, `deal_updated_by`. No new table.
- **Server**: `GET /leads/:id/suppliers` and `GET /suppliers/:id/events` add `deal_amount`,
  `deal_notes`, `deal_paid` only for admin/manager. New `PUT /leads/:id/suppliers/:supplierId/deal`
  (403 for others) upserts the link, so a supplier picked only in the brief can get a deal.
- **Brief ↔ event link**: `PUT /leads/:id/event-brief` links every supplier in
  `categorySuppliers` to the event (`lead_suppliers`). One-time backfill at boot for briefs saved
  earlier, guarded by `settings.brief_suppliers_linked`. Removing a supplier from the brief does
  NOT unlink him (a deal may be written). Free-text "ספקים חיצוניים" rows of the brief are not
  touched — they are not suppliers from the list.
- **Client**: new `SupplierDealModal.jsx` + `utils/supplierDeals.js`.
  - Lead card ספקים block, managers: one row per supplier (name, category, terms, amount or
    "לא הוזן סכום", ✓ שולם), click → deal window; footer: סה"כ לספקים / שולם / נותר לשלם.
    Removing a supplier that has a deal asks for confirmation. Non-managers: the chips exactly as
    before (click → supplier card).
  - Event brief, managers: click on a supplier chip → deal window; amount shown on the chip with
    `data-html2canvas-ignore`, so it is not in the exported PDF. Non-managers: unchanged.
  - Supplier card → אירועים tab, managers: amount, ✓ שולם and terms under each event, and a
    summary box (total / paid / left) on top.
- Side effect to know: after the deploy, suppliers that were picked in old briefs appear in those
  events' ספקים block and in the suppliers' אירועים tab (the backfill).
- Not done: amounts are not in the AI assistant's context, not in finance/costs screens, no
  payment date field beyond the automatic `paid_at`.

### Phase 140 — Contract: continue with the assistant after an import ✅ Built 2026-11-29 (1.42.0)
Oran: "גם כשלוקחים מחוזה ישן או מהצעת מחיר פרטים עדיין יהיה אפשר לעשות את זה עם העוזר — היום אין
את האופציה הזו" (an import went straight into the manual wizard).
- `ContractModal`: after "ייבא מחוזה אחרון" / "ייבא מהצעת מחיר" a new step "הפרטים יובאו. איך
  להמשיך?" — "עם העוזר" or "ידנית" (the wizard from its first field, as before; `step` stays 0
  until then and the footer is hidden).
- With the assistant: `seedFromImported()` turns the imported state into a builder spec
  (`imported: true`, template confirmed, `historyCheck: 'no'`, prices on the document's own VAT
  basis, a decision for every imported cost row) and `OfferBuilder` (`seed`) opens the
  conversation by itself with `fromImport`. Server (`contractBuilder.js`): the first turn keeps
  the seed as the spec and the model only summarises what was taken and asks "מה לשנות או
  להוסיף?"; on later turns `keepImported` restores any imported value the model left out, so
  only what the user changes changes. The template lists sent to the builder are the imported
  document's own lists, so a clause that was added to it can be dropped through
  `standardRemove`. `pricesInclVat` is never flipped in such a conversation (new prices are
  converted). An imported custom agreement that already has consideration clauses is not asked
  for one (`template.hasConsideration`). "הכן את החוזה עם מה שיש" treats the imported base as
  settled (`IMPORTED BASE` in `finalizeSpec`).
- Applying the final spec onto the imported state is idempotent for an untouched seed (tested).
Verified with a stubbed model (seed kept, omitted values restored, changes applied, finalize) and
in the real modal in headless Chromium with a stubbed API (import from an offer → assistant →
preview with the changed guest number; manual path after import). Not run against the real model.
Not included: the price-offer window's own import still goes straight to its wizard.

### Phase 141 — Price offer: continue with the assistant after an import ✅ Built 2026-11-29 (1.43.0)
Oran approved doing in the price-offer window what Phase 140 did in the contract window.
`PriceOfferModal`: an import now ends at "הפרטים יובאו. איך להמשיך?" (עם העוזר / ידנית); the
type is held in `pendingType` until the choice so the wizard's first field does not open under
the question. `seedFromImported()` → `OfferBuilder` `seed`; `offerBuilder.js` got the same
`fromImport` first turn and `keepImportedOffer`; the imported document's VAT setting is kept
(`withVat` is not forced on). Verified with a stubbed model and in the real modal in headless
Chromium (import from an offer → assistant → preview with the changed price; manual path).
Not run against the real model.

### Phase 142 — "שתף לפני שליחה": a contract / offer draft reviewed by another user before sending ✅ Built 2026-11-29 (1.44.0)
Oran: a "share before sending" button on the price offer and the contract — e.g. Emili prepares a
contract and wants Oran to go over it first; he can change it and then send it. His answers
(asked before building): the reviewer gets a task in the system + a WhatsApp message; the reviewer
chooses to send to the customer or return it to the author; any user can be picked; it is only a
request — the author is not blocked from sending. Mock-up approved 29.11.
- DB `doc_reviews` (`routes/docReviews.js` `MIGRATION`): lead, kind (contract / offer), `state`
  JSONB = the window's own state as is (fields, rows, texts, type, language, withVat), note,
  author, `reviewers INT[]`, status (pending / returned / sent / replaced), return note,
  `task_ids`. One open review per kind per lead — a new share replaces the previous one.
- API `/api/leads/:id/doc-reviews`: `GET` open reviews; `POST` share (a task of kind
  `doc_review` per reviewer, due in 3 hours; WhatsApp to `users.phone` with a link
  `/leads/:id?review=ID`; a note in the lead history; answers `noPhone` for reviewers without a
  number); `PATCH /:rid` save edits; `POST /:rid/return` (reviewer tasks completed, a task +
  WhatsApp for the author); `POST /sent` (open review of that kind closed, tasks completed, the
  other side told on WhatsApp).
- Client `components/ShareForReview.jsx`: `ReviewActions` in both preview footers — "שתף לפני
  שליחה" (user checklist + note), or for a reviewer of a waiting draft "החזר ל… עם הערה";
  `ReviewNote` above the document; `LeadReviewBanners` in the lead card above the action buttons
  ("חוזה מחכה לבדיקה שלך" / "… החזיר/ה את החוזה" / "מחכה לבדיקה של …") with a button that opens
  the draft; `closeReviewOnSend` after a successful send from either window.
- `ContractModal` / `PriceOfferModal` take `review`: the draft is loaded on mount and the window
  opens on the preview (all editing, the assistant and "בדוק סתירות" work as usual). Edits on a
  shared draft are saved back whenever the window closes on the preview. `LeadCard` loads the
  open reviews with the card and opens `?review=ID` once.
Verified: the routes against a local PostgreSQL 16 with WhatsApp stubbed (share, validation, tasks,
return, replace, sent, notifications); both real windows in headless Chromium with a stubbed API
(share sheet, opening from a draft as reviewer and as author, return, save-on-close, the card
banners). NOT verified: the banners and the `?review=` link inside the full lead card, a real
WhatsApp send, and production data.
Deviation from the mock-up: the task opens the lead card (where the banner opens the draft) —
only the WhatsApp link opens the draft directly.

### Phase 143 — Contract assistant: payment terms reduced to the user's own line ✅ Built 2026-11-29 (1.44.1)
Oran: asked the assistant to leave only one line in the payment-terms section ("כלל התשלום יתבצע
עד ה-31.12") and it could not. Cause: the standard lines of section 4 (deposit line, final
settlement, security + reserve cheques, cheque usage, the "חשוב לציין" note) are fixed texts that
the assistant may only reword, never delete — so there was no valid operation for the request.
- New op `{"op":"standard_payment","show":false|true}` (`contractAssistant.js` prompt + `checkOp`,
  `contractOps.js`): hides / restores those lines as one block via `texts.paymentStandardOff`;
  the wording itself is kept so a restore brings it back. The prompt tells the model to answer
  "leave only one line" with this op + an `add` to `paymentExtras` (+ deletes of unwanted extras).
- All three renderers skip the block when the flag is on (modal preview, `SignaturePage`,
  `buildContractHtml`). The preview shows a non-printing note with "החזר אותן".
- With the block hidden the contract states no deposit, so `calculated` is saved with null
  deposit / balance (as for a custom agreement) and nothing is auto-recorded after signing.
Verified with a stubbed model (proposal validated, applied, restored, stale guard) and the
server PDF HTML. Not run against the real model; the signing page and the preview note were
only built, not opened.

### Phase 155 — The event's menu files in the brief and in the production screen ✅ Built 2026-11-30 (1.53.0)
Oran (30.11, after trying 1.52.0 on "רועי חיון"): the menus in the brief should be pickable from the Drive
menus "like in sending contracts"; a menu that is in the card's files should be put in the brief and be
clickable there (his card had one and the brief did not show it); with more than one, take the latest;
and mark whether it is a food menu or a bar menu.
- `services/eventMenus.js`: a menu is a file of the lead (not `file_type = 'contract'`) whose name has
  "תפריט" / "menu". Kind by name: bar when it has בר / bar as a word, אלכוהול, קוקטייל, משקאות, שתייה,
  יינות, drinks, wine… — after "בר מצווה" / "בת מצווה" is taken out of the name; otherwise food.
  `event_briefs.data.menu_kinds` (`{ "<file id>": "chef" | "bar" | "none" }`) is the user's word and wins.
  One file per kind is shown: the newest (`created_at`), with `count` of that kind.
- `GET /event-brief` → `auto.menu_files = { chef, bar }`; the production overview's `menus[].file`.
- `MenuFile.jsx` (brief sections 7 and 8, and the menu cards of the production screen): kind tag + file
  name (opens the file viewer), "יש N קבצי תפריט – מוצג האחרון", החלף / בחר מהדרייב (`DriveFilePicker`, the
  same one as in sending a contract), "זה בעצם תפריט בר / אוכל", "זה לא התפריט של האירוע".
- Drive pick: `downloadFile` → storage → a `files` row on the lead → `menu_kinds[id] = kind` (jsonb merge,
  nothing else in the brief is touched). Being the newest it is the one shown; the older files stay.
- PDF: "קובץ התפריט: <name>" in the food and bar sections.
Checked: 17 checks on a scratch Postgres with stubbed Drive / storage (newest per kind, the bar-mitzvah
name, relabel, none, another lead's file, Drive pick with and without a brief row, PDF) + the 37 of
Phase 154; client build. Not run against the real Drive, and the new block was not looked at in a browser.

### Phase 156 — משרות: job brief (text + files) above the candidates ✅ Built 2026-11-30 (1.54.0)
Owner: a place above the candidates to write things and add files that open inside the app —
summaries of the job and material to talk through with candidates. Mock-up approved 30.11
(upload from the device only, box open by default).
- DB: `jobs.brief`, `jobs.brief_updated_at`; table `job_files` (job_id → jobs ON DELETE CASCADE,
  filename, stored_name, file_type, uploaded_by).
- API (`routes/candidates.js`, managers only): `GET/PUT /candidates/jobs/:id/brief`,
  `POST /candidates/jobs/:id/files` (multipart `file`, 15MB), `DELETE …/files/:fileId` (also
  removes the stored object).
- File box: new ref kind `job:<fileId>` (`services/fileBox.js`); `routes/filebox.js` answers 403 on
  a job file to non-managers.
- Client: `components/candidates/JobBrief.jsx`, rendered in `CandidateListPage` for scope `job`.
  Auto-growing text box with an explicit שמור, file list (click → in-app viewer, 🗑 with confirm),
  several files per pick; fold state remembered in `localStorage.crm_job_brief_open`.
Verified: real routes on a local Postgres (incl. Hebrew file name, per-job separation, 403/404);
screen in headless Chromium, phone + desktop. Not run against production (real Supabase upload
not exercised).

### Phase 157 — מועמדים: record and transcribe into notes / calls / meetings ✅ Built 2026-11-30 (1.55.0)
Owner: "שבהערות שיחות וכו' עם המועמדים אני אוכל להקליט וזה יתמלל".
`components/candidates/VoiceNoteButton.jsx` — a "🎙 הקלט ותמלל" button built on the shared
`useVoiceToText` hook (`POST /api/ai/transcribe`, context `dictation`), placed under the text box of
`AddInteractionForm` (note / call / meeting) and of `InteractionCard` in edit mode. The transcript
is appended on a new line after what is already written; שמור is disabled while recording or
transcribing. Audio is not stored. Limit is the transcribe route's 25MB upload (~50 minutes at the
64kbps the recorder uses). No server change.
Verified in headless Chromium with a simulated microphone and a stubbed transcribe endpoint; the
real transcription was not run from here.

### Phase 158 — מועמדים: tasks on a candidate ✅ Built 2026-12-01 (1.56.0)
Owner: "אפשרות לשים משימות במועמדים". Mock-up approved 1.12 (with the list marker; finished tasks
stay in the card).
- A candidate task is a **hub task** (`hub_tasks`, Phase 135) with the new column
  `candidate_id` (→ candidates, ON DELETE SET NULL). `POST /api/task-hub/tasks` accepts
  `candidate_id`: managers only, and the assignee must be a manager/admin.
- `HUB_TASK_SQL` returns `who` = the candidate's name and `candidate_id`, so the task shows in
  ניהול משימות with a link to the candidate (`/candidates/all?candidate=ID`).
- `GET /api/my-tasks/overdue` now also returns the caller's late candidate tasks (other hub tasks
  are still not part of that window). `TaskItems` sends the actions of `kind: 'hub'` rows to
  `/api/task-hub/tasks/:id/*`.
- `GET /api/candidates/:id/tasks`, `GET /api/candidates/task-users`; the candidates list returns
  `open_tasks` and `tasks_overdue`.
- Client: `components/candidates/CandidateTasks.jsx` in `CandidateDetail` above the interactions;
  "☑ n" marker in `CandidateListPage` (red when one is late).
Not included: candidate tasks do not appear in "המשימות שלי" (that screen has no hub tasks at
all — only ניהול משימות does).
Verified: real routes on a local Postgres (permissions, assignee rule, list flags, overdue query,
candidate deletion); card, marker and overdue window in headless Chromium. Not run against
production.

### Phase 163 — PDFs open inside the app on phones (pdf.js instead of Google's viewer) ✅ Built 2026-12-01 (1.60.1) — not tried on a real phone

Reported by Oran 2026-12-01 (Android): opening a PDF from the lead card's WhatsApp tab left the
viewer blank with Chrome's "Download file again? viewer" prompt.

- **Cause:** on a phone the in-app viewer (`FileBoxHost.jsx`, Phase 62) put PDFs in an iframe of
  `docs.google.com/viewer?embedded=true&url=<signed url>`. On Android that request came back as
  a file download named "viewer" instead of a page, so nothing was shown.
- **Fix:** a PDF on a phone is drawn by the app itself — `client/src/files/PdfPages.jsx`
  (`pdfjs-dist` 4, legacy build): the bytes come from our own `GET /api/filebox/download`
  (authenticated, same origin), each page is rendered to a canvas at the screen's width.
  Loaded with `React.lazy`, so pdf.js (~110 KB gzip + worker) is fetched only when a PDF is
  opened on a phone. Worker imported with `?worker` (a plain .js chunk). Fonts: the 14 standard
  fonts are served from `client/public/pdfjs/standard_fonts/`; `useSystemFonts: false` +
  `disableFontFace: true` (glyphs drawn as shapes — browser-loaded fonts gave badly spaced text).
  If drawing fails the viewer says so and points to ⋮ → הורד / פתח בדפדפן.
- **Unchanged:** desktop (browser's own PDF iframe), images, audio, HTML documents, the ⋮ menu,
  and non-PDF documents on phones (Word / Excel still go through Google's viewer).
- Verified: client build + headless Chromium in phone emulation with a 2-page PDF (both pages
  drawn, no request to Google). NOT verified on a real Android / iPhone or with the real file.

### Phase 164 — Contract clause 5.1: the date no longer shows twice ✅ Fixed 2026-12-02 (1.60.2)
Oran (screenshot while editing a contract): in clause 5.1 the date appeared twice. Cause: 5.1 is
always followed by the free-cancellation date (`cancellationDateLabel ?? cancellationDate`),
and the assistant had reworded 5.1 with that date inside the sentence ("… תיעשה עד לתאריך
27.7.2027. למען הסר ספק …"), so it was printed in the text and again at the end.
Fix: `textHasDate` (`client/src/utils/clauseDate.js`, same function in `routes/contracts.js`) —
when the text of 5.1 already states the date (any of 27.7.2027 / 27/07/2027 / 27.07.27), the
automatic one is left out, in the modal preview, `SignaturePage` and the PDF. The assistant's
outline now says how to word 5.1 so the automatic date completes the sentence.
Note: a date written inside the clause text does not follow a later change of the event date —
the automatic one then appears again next to the old one, which makes the mismatch visible.
Verified: the helper on the reported sentence and formats; the server PDF HTML. The preview and
the signing page were built, not opened.

### Phase 165 — Contract assistant: amounts on the right VAT basis ✅ Fixed 2026-12-02 (1.60.3)
Oran (screenshot): package 46,000 before VAT (54,280 incl.), deposit 20% — the assistant wrote
the balance as "43,424 ש"ח לפני מע"מ (50,944 ש"ח כולל מע"מ)". 43,424 is the balance INCLUDING
VAT (54,280 − 10,856); before VAT it is 36,800. Cause: the outline's COMPUTED line gave
"balance 43,424" with no basis next to it, so the model took it as before VAT and added VAT again.
- `amountFacts` + the outline: total, deposit and balance are each given "before VAT = including
  VAT" (the balance before VAT = subtotal − deposit). The prompt says to copy them with their
  basis and never recompute.
- `checkAmounts`: every amount (≥ 1,000, dates skipped) in a drafted clause is compared with
  the contract's figures. A contract figure written with the wrong basis, or a figure that
  appears nowhere in the contract or in what the user wrote, triggers one retry that states the
  exact figures; if a problem remains the proposal carries a warning note before approval.
  Contracts only (not price offers, not custom agreements).
Verified with a stubbed model on the reported numbers (caught, retried, corrected; warning when
still wrong; clean drafts need no extra call). Not run against the real model.

### Phase 166 — GPT-6.2 Sol for the gpt-4.1 / gpt-4o features; assistant no longer drags a pending proposal; usage pricing fix ✅ Built 2026-12-02 (1.60.4)
Oran: the contract assistant "feels too dumb", and when he asked it a question ("how do these
amounts make sense?") it also changed another clause. He chose GPT-6.2 Sol (prices read from
OpenAI's pricing page 2.12.2026: $2 / $10 per 1M tokens; gpt-4.1 was $2 / $8) and asked to move
all assistants.
- `openaiClient.js` `createWithUpgrade`: callers keep the model they name; `UPGRADES` swaps
  `gpt-4.1` and `gpt-4o` → `gpt-6.2-sol` for every chat completion (contract / offer assistant
  and builders, event brief, production highlights, meeting summaries, call analysis, …). A
  parameter the new model refuses (temperature, max_tokens → max_completion_tokens ×4, …) is
  dropped / converted and remembered; if the model refuses the call (400 / 403 / 404) the call
  runs on the caller's model and the upgrade is skipped for 10 minutes. `OPENAI_MODEL_UPGRADES=off`
  disables it; `FEATURE_UPGRADES` can move a single feature. GPT-6.2 is a reasoning model: its
  thinking is billed as output tokens and answers are slower.
- NOT moved (owner's decision pending, they run on gpt-4o-mini): the general assistant
  (`assistant-chat`), lead summaries / briefings, open asks, invoice classifier, WhatsApp bot.
  November usage of the general assistant: 26 calls, ~196K input tokens = $0.03; on Sol ≈ $0.45.
  Oran's idea — route by difficulty (simple requests on the cheap model, complex on Sol) — open.
- Contract assistant, pending proposals: rule 2 of the prompt rewritten (approve / adjust /
  decline / NEW request / QUESTION). The answer carries `replaces_pending`; operations that only
  repeat a pending one are dropped server-side; the client keeps the earlier items in the card
  marked "מבקשה קודמת" unless the new proposal touches the same piece.
- `priceFor` bug: dated ids such as `gpt-4o-mini-2024-07-18` matched the first prefix (`gpt-4o`)
  and were priced ~17× too high (November: lead-summary, open-asks, invoice-classifier,
  event-cost shown as ≈ $5.8 instead of ≈ $0.35). Longest match now; stored `ai_usage` rows of
  dated mini models are repriced by an idempotent boot migration.
Verified with stubs: the upgrade wrapper (swap, refused parameters, fallback, 429 passed on,
metering), the pending-proposal rules, the pricing function. NOT verified against the real
OpenAI API — the first real call after deploy is the test; Railway logs show `[openai] … refused
the call` if the fallback kicked in.

### Phase 197 — עובדים: the login is enough to enter the onboarding; it also lives on the employee's own screen ✅ Built 2026-12-03 (1.72.8) — routes pass node --check, client builds, eslint clean on the new files; not seen in a browser
Oran, on Phase 196: "לא, אם הוא מחובר אז זה בסדר שזה יכניס אותו - רק שלא יכניס עובד אחר - אני לא רוצה שהוא
יצטרך להקיש סיסמה פעמיים - ואני גם רוצה שזה יופיע לו באזור האישי".
- The page-wide gate of Phase 196 is removed (server `router.use`, client `Gate`). What keeps another
  employee out is what was there from Phase 174: every `/my-onboarding` route works only on the file of
  the logged-in user, and the page is a `PrivateRoute`.
- The password is asked again only when a document is opened (`GET /pdf/:which` → 423 without the pass;
  Phase 195, which he approved for documents). The pass holds 30 minutes. If he prefers no second
  password there either, it is one line to remove.
- **Personal area**: `MyOnboardingCard.jsx` at the top of "השעות שלי" (`MyHoursPage.jsx`, the screen every
  employee has, clock-only users included) — "קליטה לעבודה: יש שלבים להשלים · 2 מתוך 5" while open,
  "המסמכים שלי" afterwards (until now a finished onboarding could be reached only from the link).
  `/status` returns `exists`. The separate bar above "השעות שלי" for clock-only users is replaced by the
  card; the header badge for regular users stays.

### Phase 198 — New leads from screenshots ✅ Built 2026-12-03 (1.73.0)
Owner sent three screenshots (two of one Instagram chat, one lead e-mail from כלות אורבניות) and
asked that uploading such images opens the leads by image processing. Mock-up approved 3.12 —
he chose to keep the confirmation screen (not fully automatic).
- `services/leadScreenshots.js`: `readLeadScreenshots(images, pool)` sends the images to the
  vision model (`gpt-4o`, JSON answer, metered as `leads-from-screenshots`) with rules: the customer
  is the lead (not the venue / the forwarding service), several images of one chat = one lead,
  phone digits copied exactly or null, message dates are not event dates. `cleanLeads()` normalises
  the answer (phone → 05…, date / guests / source validation, merge rows with the same phone) and
  each lead gets `existing` when its phone already belongs to a lead (`findLeadByPhone`).
- `POST /api/leads/read-screenshots` (multipart `images`, ≤12, ≤10MB each) — reads only, saves nothing.
- Client: `LeadsFromScreenshots.jsx` inside `AddLeadModal` (button above the manual form). Confirmation
  cards with editable name / phone / event type / date / guests / source / e-mail / note; an existing
  phone is warned about and left unticked; a ticked lead needs name + phone. Adding goes through the
  ordinary `POST /api/leads` (so all the usual side effects) and then uploads each lead's screenshots
  to `POST /api/leads/:id/files`. One lead → its card opens; several → back to the list.
- An origin that is not one of the fixed lead sources (e.g. "כלות אורבניות") is saved as source
  `manual` with "מקור הפנייה: …" at the top of the note.
Verified: clean-up rules and the route with a stand-in model; the whole screen in headless Chromium
with the owner's three screenshots. NOT verified: the real model's reading of real screenshots (no
API key in the build environment) — first real use is the test.

### Phase 199 — Payment proof already in the lead's files ✅ Built 2026-12-03 (1.74.0)
Owner: the deposit window only offered "צרף אסמכתא"; he wants to mark that the proof was already
uploaded — choose it from the existing files, have the payment date read out of it and put into
the invoice request. Extends Phase 151.
- `PaymentProofModal.jsx`: checkbox "האסמכתא כבר בקבצים של הליד" → the lead's files → choosing one
  calls `POST /api/payment-signals/read-proof` and fills תאריך התשלום (always) and סכום / אמצעי
  תשלום (only when still empty), with a note to check the date; an unreadable file says so and
  leaves the date. Several files may be chosen; upload and "אין אסמכתא" work as before.
- `services/paymentProofReader.js`: image → vision model, PDF → its text → model (`gpt-4o`, JSON,
  metered as `payment-proof-read`); `cleanProof()` drops future dates, dates older than two years,
  unknown methods. Other file types are not read.
- `POST /api/payment-signals/mark` accepts `existingFileIds` (must belong to the lead); they become
  the request's `proof_file_ids` — no copy, no rename.
Verified: reader rules and both routes with a stand-in model; the window in headless Chromium.
NOT verified: the real model's reading of a real proof (no API key in the build environment).

### Phase 200 — Inventory count by photo (alcohol first) 📐 Spec, 2026-12-01 — built in Phase 203; — nothing built, accuracy not measured yet
Oran (1.12, in chat, with 13 photos of the storeroom, the soft-drink shelves and the bar fridge): wants the
תפעול inventory count done by photographing the shelves; start with alcohol. Today the count is typed by
hand into an inventory checklist (`op_checklists.items` with `expected_qty`, a run in
`op_checklist_runs.items_state` with `actual_qty` / `missing_qty`, `ChecklistDetail.jsx`).

**What Oran decided**
- Closed bottles only. Open / partly-used bottles are not counted.
- Storeroom (the wooden shelves, where most of the alcohol is): bottles stand in columns front-to-back.
  The front bottle is the product; a full column holds **4** bottles.
- Where the picture is not clear, the system says how many it counted and asks whether that is right.
- There are several locations (storeroom, soft-drink shelves, bar fridge).

**Counting rule for column shelves**
count = full columns × depth + bottles in the last, partly-filled column. The model's job is therefore
(1) which product stands at the front of each column, (2) how many columns side by side, (3) whether the
last column looks full. Depth is a property of the shelf location (storeroom = 4), not something the model
guesses. Shelves photographed from above (bar fridge) are counted by caps instead.

**Reference counts Oran gave for his photos of 1.12 (use as the first test set)**
| Product | Real count | Columns |
|---|---|---|
| Bombay Sapphire | 12 | 3 full |
| Gordon's | 11 | 2 full + 3 |
| Martini Bianco | 12 | 3 full |
| Martini Rosso | 4 | 1 full |

**Flow (proposed, not approved as a screen yet — a mock-up goes to Oran before any UI is built)**
1. In an inventory checklist: "ספירה בצילום" → pick the location → photograph one shelf per picture.
2. Server sends the picture + the list of products of that checklist + the location's depth to a vision
   model, which returns per product: columns, last-column count, confidence, and a reason when unsure.
3. Result screen per product: clear → the number, editable; unclear → a question ("ספרתי 9 בומביי, הטור
   האחורי מוסתר — נכון?") with confirm / + / −; not countable (bags, dark picture) → retake or type.
4. On confirm the numbers are written into the run's `items_state` exactly as a manual count is today
   (`actual_qty`, `missing_qty`, filled-by), so חוסרים and the rest of the screen keep working unchanged.
   The pictures are kept with the run so a manager can check later.

**When the system asks (rules in code, not only the model's own confidence — a model can be sure and wrong)**
- the model reports a hidden column or an unreadable label;
- the number is far from the previous count of that product;
- a product that was on this shelf in the previous count was not found;
- dark / opaque bottle where full and open cannot be told apart (Jack Daniel's, Hendrick's).

**Seen in the photos of 1.12 — limits to design for**
- Side-on photos at eye level hide the back of the column; the column rule above is what makes them usable.
- Columns are not always one product (ouzo and arak in front of the rosé, Tanqueray next to Gordon's,
  glasses and Patrón boxes between bottles).
- Half-empty and empty bottles stand on the same shelves (Aperol, Campari, arak).
- Bags on the floor and torn six-packs cannot be counted; closed cartons and six-packs can (carton label
  "12 bottles", six-pack = 6).
- The red-lit shelf picture is too dark; flash needed.

**Soft drinks at the bar — counted as a range (Oran, 1.12)**
The bar fridge is harder than the storeroom: bottles of several kinds stand mixed and deep. Oran's rule:
count the caps, estimate which drink each one is, and record the result in the inventory as an estimate
between a minimum and a maximum, with the breakdown shown — his example: "לימונדה — 30–40 (3 ארגזים מלאים
והערכה של 4 בקבוקים בבר)". So a counted item can be exact (closed cartons / six-packs, storeroom columns)
plus an estimated part (loose bottles in the fridge), and the run stores min, max and the breakdown text,
not only one `actual_qty`. The kind is identified from the bottle itself — label, cap colour, liquid colour
(Coke red cap / Zero black cap; orange vs lemonade by the liquid). The handwritten labels on the fridge
shelf edge are **not** to be used: Oran says they do not reliably match what stands there.
Decided (Oran): when the count is a range, חוסרים is calculated from the **minimum**.

**Mock-up (1.12)** — three phone screens shown to Oran: start of a count inside the existing inventory
checklist, the storeroom result with the two questions, the bar-fridge range. Waiting for his word on three
points: where the "ספירה בצילום" card sits (top of the checklist), the list of locations (מחסן / בר / מקרר
שתייה), and the "לא יודע, להשאיר כהערכה" option for caps that were not identified.

**Open before building**
- Accuracy test: Oran re-shoots 3–4 shelves (one shelf per photo, flash) with the real counts; run them
  through the model and compare, starting with the four reference counts above.
- Which model: the server uses OpenAI today (`gpt-4o` for images in `routes/ai.js`); to be chosen by the
  accuracy test, not assumed.
- Data model: locations with a depth, and which checklist items live on which shelf — proposal needed.
- Depth of the soft-drink shelves and of the bar shelves (only the storeroom's 4 is known).

### Phase 201 — Email leads: placeholder-email match fixed, November Call Event restore, daily AI mail check ✅ Built 2026-12-01 (1.75.0) — logic run on a scratch Postgres with a stubbed Gmail / model; first real run is on production
Oran (1.12.2026): many Call Event leads never show up in the CRM. Found against production data:
`gmailService.upsertLead` matched an incoming email to an existing lead by phone **or email**, and Call
Event's agents type one letter in the email field when the customer gave none ("l", "מ", "ק"). Every new
inquiry with "מ" was attached as an interaction to the first lead ever saved with "מ" — 76 inquiries since
April 2026 (11 since 1.11) sat inside 13 unrelated leads. His decisions: restore only November's; an inquiry
whose phone already belongs to a lead is a duplicate and must **not** be opened again; run the daily AI pass
over the mailbox (some leads write a free-text email).
- **Matching** (`gmailService.js`): `cleanEmail()` keeps only a real address (stored and matched); the phone is
  matched through `phoneUtils.findLeadByPhone` (normalized, open lead first) instead of `phone = $1`.
  `parseCallEvent` reads a value from the label's own line only (an empty "הערות:" used to become "---").
  The source if-chain moved to `parseKnownSource()` so the poll and the daily check share it.
- **Restore** (`emailLeadCheck.restoreSwallowedCallEvent`, once, guarded by settings key
  `callevent_restore_nov2026` which then holds the JSON result): every hafakot email since 1.11.2026, oldest
  first; phone already on a lead → skipped; otherwise a `call_event` lead with `created_at` = the email's time,
  the mis-attached interaction moved over from the host lead (host = a lead whose email has no "@"), and a
  "♻️ הליד שוחזר" note.
- **Daily check** (`emailLeadCheck.js`, table `email_ai_checks`, settings key `email_ai_check_last_day`): tick
  every 15 min, runs once a day from 07:00 Israel time over the last 48h (first run ever: 30 days). Each email
  once: sent / own address / reply (`In-Reply-To`) → skipped; a known source whose lead is missing → opened by
  the usual parser; anything else → `gpt-4o-mini` (feature `email-lead-check`, body cut at 3,500 chars) returns
  is_lead + details; confidence ≥ 0.7 and a phone or the sender's own address, and no lead with that phone /
  email → new lead, source **`email`** ("מייל" — added to `leads_source_check` and the client's source labels).
  Verdicts: lead_created / lead_exists / not_lead / no_contact / skipped.
- Not built (waiting for Oran's OK on the design): marking a lead that arrived from more than one channel, and
  the Call Event "already had this lead" report for the billing argument.

### Phase 202 — A lead that arrived from two channels + the Call Event report ✅ Built 2026-12-01 (1.76.0) — logic run on a scratch Postgres with a stubbed Gmail; UI built, not seen with production data
Oran pays Call Event per lead; a lead he already had from another channel is a payment for nothing. He
approved the mock-up (dashed chip next to the source + three tiles in ניתוח) and set the window: a Call
Event inquiry is a duplicate only if the customer was already known in the **60 days** before it.
Duplicates are never opened as a second lead.
- **`lead_arrivals`** (`services/leadArrivals.js`): one row per automatic arrival (gmail_id unique, source,
  arrived_at, name, normalized phone, email, lead_id) plus what was known just before it — `prior_source /
  prior_at / prior_lead_id` (NULL = really new). Prior = a lead with that phone / email created more than
  5 minutes before the email, or an earlier arrival; inside the window another channel is preferred over a
  repeat of the same one. Written by `gmailService.upsertLead` (every known source) and by the daily mail
  check (source `email`). The table is created in the boot migrations of every installation.
- **Backfill** (once, settings key `lead_arrivals_backfill_callevent`): the hafakot emails since 1.4.2026,
  oldest first, after the November restore. Reads Gmail, writes only `lead_arrivals`.
- **Chip**: `GET /api/leads` and `GET /api/leads/:id` return `also_sources` (first arrival per channel other
  than the lead's own source); `LeadsPage` shows "הגיע גם מ-X · d.m" under the source chip, `LeadCard` in
  the header line.
- **Report**: `GET /api/analytics/call-event-report?month=YYYY-MM` → received / fresh / duplicates + the
  duplicates list; `components/CallEventReport.jsx` at the bottom of ניתוח (month picker, "העתק רשימה").
- Limits: WhatsApp / phone-call contact with an existing lead is not an "arrival" (every lead is contacted
  there), so the chip only appears for the email-borne channels. An inquiry swallowed before November and
  never restored counts as received + new, with no lead behind it.

### Phase 204 — נוכחות: clock-in without a CRM user (name + phone) ✅ Built 2026-12-05 (1.78.0)
Oran tapped with a phone that has no user and got the login screen: "לעובדים שאין שם משתמש אני פשוט
רוצה שיהיה כפתור — אין משתמש (זה רק במידה ומגיעים לקישור) — ואז הם יוכלו להכניס שם ומספר טלפון וזה
יספור להם את המשמרת."
- Login screen: when it was reached from the NFC link (`/nfc`, `/clock`, or a session that expired
  on those pages) it shows "אין לי משתמש" under the form; the plain `/login` does not. The button
  opens name + mobile number → `POST /api/attendance-guest/enter` (PUBLIC) → the phone is signed in
  and sent to `/nfc`, which punches. From then on the same phone just taps.
- A guest is a `users` row: `roles = ['attendance']` (clock-only session — 403 on every API except
  attendance / my-onboarding), `attendance_enabled`, new column `attendance_guest = TRUE`, user
  name `guest_<phone>`, a random password nobody knows, and **`blocked = TRUE`**. Blocked on purpose:
  every user list in the CRM already leaves blocked users out, so guests never appear as assignees,
  in reminders, hand-overs etc. `requireAuth` (both the per-request state check and the token
  refresh) and the attendance queries let a blocked *guest* through; a blocked regular user is
  still thrown out. הגדרות → משתמשים hides guests (`GET /admin/users`).
- Same phone again (new phone, cleared browser, expired session) → the same record, the first name
  is kept. A number that belongs to a regular user → 409 "מתחברים עם שם המשתמש והסיסמה". Israeli
  mobile numbers only (05XXXXXXXX, +972 accepted). 8 attempts per IP per 15 minutes.
- Managers: WhatsApp note when a new guest registers; נוכחות → הגדרות → "מי מחתים נוכחות" shows him
  with "בלי משתמש · <phone>"; switching off "מחתים נוכחות" stops him (`not_enabled`). His shifts are
  in the month summary like anyone's. The registered-phone check still applies: the same number
  typed on a different phone gives a punch flagged "מכשיר חדש" for a manager.
- Known limit, accepted: anyone who reaches the link can register a name and clock. The guards are
  the manager's view of who registered, the device flag, and the location switch when it is on.
- Files: `server/routes/attendanceGuest.js` (new), `server/middleware/auth.js`, `server/routes/attendance.js`,
  `server/routes/admin.js`, `server/index.js`, `client/src/pages/LoginPage.jsx`, `AttendancePage.jsx`.
- Verified: 15 checks against a scratch Postgres (validation, 409 for a regular user's number,
  guest row, 403 outside attendance, punch, same-phone re-entry, manager list, switch-off, blocked
  regular user still rejected, rate limit) and the tap → "אין לי משתמש" → punch flow in headless
  Chromium with simulated answers. NOT verified: a real phone, and the WhatsApp note to managers.

### Phase 203 — Inventory count by photo: first build ✅ Built 2026-12-05 (1.77.0) — logic and screens run with a stubbed model; the real model has not counted a single photo yet
Builds the Phase 200 spec after Oran approved the mock-up (5.12) and gave real counts for a second set of
photos shot from above.

- **Where:** `ChecklistDetail.jsx` gets a "ספירה בצילום" card above the items (`components/ops/PhotoCount.jsx`):
  location chips (מחסן / בר / מקרר שתייה), shooting tips, "צלם מדף" (camera) and "מהגלריה". The photo is
  shrunk to 2000 px in the browser and sent to `POST /api/operations/checklist-runs/:id/photo-count`.
- **Model vs code** (`services/inventoryPhotoCount.js`, feature `inventory-photo-count`, written for `gpt-4o`
  → runs on the upgraded model): the model reports only what it sees per product — columns, closed bottles
  seen, whether the end of a column is hidden, open bottles, dark bottles whose fill cannot be seen, closed
  cartons (+ the number printed on them), gift boxes, and bottles it cannot identify with the products they
  could be. `resolveCounts()` turns that into numbers: hidden column end → range `seen … columns × per_column`;
  boxes, unclear fill, unsure product, more bottles than the columns hold, a carton without a printed size,
  and a count more than 1.5× the previous one (and ≥ 3 more) each become a question. Shelf-edge labels are
  excluded in the prompt (Oran: not reliable).
- **Depth is per item, not per location** — Oran's counts showed the rosé stands 5 deep. New optional item
  field `per_column` (edit form: "כמה בטור מלא"), default 4.
- **Result screen** (`PhotoCountResult`): clear rows with a tap-to-fix number, one question card per unclear
  product, a card per group of unidentified bottles (pick the product, or "לא יודע, להשאיר כהערכה" → widens
  the maximum of every candidate), products seen but not on the list, a banner when the photo is dark /
  blurry / shows several shelves. Nothing is saved before "אשר ושמור".
- **Saving:** per item `photo_parts[{loc,min,max,detail,at,photo_id}]`; `actual_qty` = sum of minimums
  (so חוסרים is calculated from the minimum — Oran), `actual_max` = sum of maximums when it is a range
  ("הערכה: 28 עד 35" in the row). Parts of the same count add up across locations; parts older than 18 h
  are a previous count — they are replaced and that number is kept as `prev_qty`. Typing a number by hand
  clears the photo parts. Each part has an × to remove it (the same shelf photographed twice).
- **Photos kept:** new column `op_checklist_runs.photos` (JSONB) + `GET /checklist-runs/:id/photos`
  (signed links, "תמונות הספירה" in the card).
- **Reference counts (photos of 5.12, Oran):** Bombay 12, Gordon's 11, Martini Bianco 12, Martini Rosso 4,
  Jameson 4, Johnnie Walker Black 4, Jack Daniel's 8, Aperol 5 (one full column + 1), rosé 31 (5 per column).
- **Checked:** `resolveCounts` on hand-written model answers; the route with stubbed DB / storage / model;
  the card, result screen and saved state in headless Chromium at phone width. **Not checked:** what the real
  model returns for a shelf photo — first test is Oran uploading the 11 photos of 5.12 and comparing with the
  reference counts; the prompt (and if needed the model) is tuned from that.
- **Not built:** "a product that was on this shelf last time was not found" (the system does not know which
  product lives on which shelf); a separate cap-counting mode for the bar fridge (the location only changes
  the prompt wording today).

### Phase 205 — Inventory count by photo: several photos from the gallery at once ✅ Built 2026-12-05 (1.79.0) — run in headless Chromium with a stubbed server
Oran (5.12, first use): the gallery button let him pick only one photo. The gallery input is now
`multiple` (up to 12). `PhotoCountCard.send()` counts them one after the other and hands each finished
count to `ChecklistDetail`, which keeps a queue (`photoQueue`) and shows the oldest: the worker confirms
"תמונה 1 מתוך 4" while the next ones are being counted. The checklist stays mounted (hidden) under the
result so the card keeps counting. "דלג על התמונה" drops a result without saving; a photo that fails does
not stop the rest and is reported at the end ("1 מתוך 4 תמונות לא נספרו"). The camera button still takes
one photo. All photos of one pick use the location chosen in the card.

### Phase 206 — Inventory count by photo: one summary, ranges instead of questions, unidentified bottles framed on the photo ✅ Built 2026-12-05 (1.80.0) — run in headless Chromium with a stubbed model
Oran's first real use (5.12, on a list of napkins / pens — no drinks on it) and what he asked for:
1. *"I don't want it to walk me through every photo. At the end it should say: in total I identified A, B,
   C, D; where it is not sure, a range — Jack Daniel's between 5 and 8."* → `PhotoCountResult` (one screen
   per photo, a question card per unclear product) is replaced by `PhotoCountSummary`: shown once, after
   the last photo of the pick. `mergeResults()` adds the photos up per drink; `lo` = what is certain (dark
   bottles whose fill cannot be seen and closed gift boxes left out), `hi` = the most it can be (hidden
   column counted as full). A sure line shows a number, an unsure one "בין lo ל-hi" with the reason under
   it. Tapping the number sets an exact count. This supersedes the question cards of Phase 203 and the
   photo-by-photo queue of Phase 205.
2. *The list it offered for an unidentified bottle was the whole inventory list (napkins…).* → the choices
   are the drinks identified in these photos, plus free typing. Nothing has to be answered.
3. *"It has to show the photo with the bottles it did not identify — how will we know which?"* → the model
   returns a `box` ([x1,y1,x2,y2] as fractions of the photo) per unidentified group; `cleanBox()` validates
   it and the summary draws a red frame on that photo. How accurately the real model places the frame is
   not known yet.
- **Drinks that are not on the list** are now counted like listed ones (`resolveCounts` → `unlisted` holds
  full rows, 4 per column) and appear in the summary as "לא ברשימה — יתווסף כפריט חדש"; on save
  `applyPhotoCount` adds them to the list (or joins an item with the same name). × leaves one out. A typed
  name for an unidentified bottle is added the same way.
- Saving: one `photo_parts` entry per drink for the whole pick (no `photo_id`).
- Not changed: the card, the photo limit (12), the per-item `per_column`, חוסרים from the minimum.

### Phase 207 — A separate drinks inventory list for the photo count ✅ Built 2026-12-05 (1.81.0) — route run with a stubbed DB / model
Oran (5.12): "if it is for drinks, things like napkins should not appear there" — he had run the count
inside a list of napkins and pens, and Phase 206 would have added the drinks to it. He chose: one separate
list, created by the system. New column `op_checklists.kind`; `ensureDrinksList()` (on `GET
/operations/checklists`) creates "מלאי משקאות" with `kind = 'drinks'` when none exists (also after it is
deleted). The "ספירה בצילום" card shows only in that list, and `POST …/photo-count` refuses any other
list. The list starts empty — the empty-list refusal is gone; with no items every drink comes back as
"not on the list" and is added on save. Other inventory lists are unchanged apart from losing the card
(it had been in every list since 1.77.0). Drinks already saved into another list by an earlier count are
not moved.

### Phase 208 — Inventory count by photo: photos counted in parallel ✅ Built 2026-12-05 (1.81.1) — timing measured only against a stubbed server
Oran (5.12, 12 photos picked): "is it reasonable that counting takes this long?" — the photos were sent one
after the other, about half a minute each. `PhotoCountCard.send()` now runs `PARALLEL = 4` workers; the
button shows "נספרו 3 מתוך 12…" (finished, not "counting number 3"). The limit per pick went from 12 to 24,
and the over-the-limit notice is grey text, not the red error line. `ChecklistDetail` sorts the batch back
into the order picked before the summary. Per-photo time is the model's and is unchanged.

### Phase 209 — Operations screen redesign: "four doors" home ✅ Built 2026-12-06 (1.82.0) — seen in headless Chromium with stubbed data only, not on the live system
Oran: "כל העיצוב של מסך תפעול לא עובד לי... צריך להבין באיזשהו דרך שצריך ללחוץ על מלאי או על אחד מהדברים שם
כדי להיכנס אליו". Three directions were offered; he chose direction 1 after seeing a design canvas, and left
the desktop layout to us ("במחשב תעשה את המבנה שאתה חושב שיתאים יותר למסך מחשב").
- `client/src/pages/OperationsPage.jsx` only; no server change. Home = four door cards (משימות / מלאי /
  תחזוקה / תקלות), each with icon, chevron and two count lines, then "דורש טיפול עכשיו": late tasks, late
  maintenance, open faults, inventory lists with shortages; toggle כולם / שלי; first 6 + "הצג עוד".
- Each area has its own header with an add button (opens the existing creation modal). Tasks: status tabs
  with counts, search, groups באיחור / השבוע / בהמשך / ללא תאריך. Inventory: a card per list with
  התחל / המשך ספירה (opens the existing `ChecklistDetail`). Maintenance and faults: cards opening the
  existing detail views. The per-employee select sits beside the כולם / שלי toggle inside areas.
- Phone: home → area with a "תפעול" back button; `useBackGuard(!wide && !!section, …)` so the phone's back
  button returns to home. Desktop (≥1024px): doors in one row, selected area (tasks by default) in two
  thirds, attention column in one third.
- Removed: the floating + button, the category filter chips, the two-column layout. Existing modals, detail
  views and creation forms are unchanged.
- Checked: 18 Playwright checks on phone and desktop sizes (doors, attention list, שלי toggle, inventory
  cards, task groups/tabs/search, back button, add button, no page errors).

### Phase 209 — Inventory count by photo: the server counts in the background ✅ Built 2026-12-05 (1.82.1) — jobs and screen run with a stubbed model; cause of the slow run not confirmed on production
Oran's first full run (5.12, 12 photos): 3 photos counted at 21:15, 6 at 21:31 — over five minutes a
photo, although one request can last at most two minutes. He was writing in another app in between, so
the likely cause is that the browser stops the page's work while the app is in the background; this was
not confirmed from server logs. Fix for that either way: the count no longer lives in the phone's
request. `POST …/photo-count` with `background=1` stores the photo as a job and answers at once with
`job_id`; `pumpPhotoJobs()` counts up to 4 jobs at a time on the server (`countRunPhoto`, the old route
body); the phone asks `GET …/photo-count/jobs?ids=` every 3 s and builds the same summary. A poll that
fails (no network for a moment) is simply repeated. Jobs are in memory — a server restart loses the ones
in flight and the phone reports them as not counted; closing or reloading the page also loses the pick
(the photos already counted are still kept with the run). The model call got a 150 s timeout and one
retry instead of the SDK's 10 minutes. Without `background` the route answers as before.
Cost (asked 5.12, estimate only): about 2,000 input tokens a photo plus the model's output and thinking
on `gpt-6.2-sol` ($2 / $10 per 1M) — roughly 1–10 US cents a photo depending on how much it thinks; the
real figure is in the costs panel under `inventory-photo-count`.

### Phase 210 — Inventory count by photo: all the photos in ONE model call ✅ Built 2026-12-05 (1.83.0) — run with a stubbed model only; the new prompt has not met the real model
First real result (Oran, 5.12, 12 storeroom photos, screenshots in the chat) — unusable: 42 "drinks", almost
every line a range starting at 0, 47 unidentified bottles. Three causes, read off his screenshots:
1. **Overlapping photos were added up.** Each photo was counted on its own and the lines summed; his photos
   show the shelf above / below too, so Gordon's came out 28–36 (real: 11), Bombay 12–20 (12), Binyamina 48–96.
2. **One drink under several names** ("Jack Daniel's Old No. 7" / "…Tennessee Whiskey", "Arak Galilee" /
   "ערק גליל – Arak Galilee", Hebrew and English labels of the same wine) — the per-photo calls could not
   agree on a name and the list was empty, so nothing tied them together.
3. **The range logic trusted two weak signals.** The model flagged nearly every bottle "dark, cannot see if
   full" and `lo` left those out (→ "בין 0 ל-4"); closed gift boxes were left out the same way.
Changes:
- `countShelfPhotos(images[])` sends all the photos (≤ 24, numbered) in one call. The prompt says the photos
  overlap, each physical bottle is counted once, pick the best photo per product (`photo`), one row and one
  short stable name per product, and check the other photos before calling a bottle unidentified.
- `fill_unclear` is gone (a sealed bottle counts as full); a closed gift box counts as a bottle. A line is a
  range only for a hidden column end. `nameKey()` (case, punctuation, accents, vintage year) merges rows and
  finds a listed item by name when the model leaves `item:null`.
- Route: `POST …/photo-count` takes `photos[]`; one background job per pick (2 jobs at a time); result has
  `photo_ids[]`, rows / unlisted with `photo` (0-based), unidentified with `photo` + `box`, `problems[]`.
  Each kept photo records the drinks counted from it; each saved `photo_parts` entry has the `photo_id`.
- Client: one upload request, one poll; `PhotoCountSummary` takes the single result. Per-photo progress is
  gone ("סופר 12 תמונות…"). Supersedes the per-photo parallel counting of Phases 208–209.
- 1.83.1 (Oran: "why doesn't it count the same shelf from several angles?"): the prompt now tells the model to
  use every angle of a shelf together for one count — take a hidden bottle or column end from another angle
  and check the number across angles — instead of only choosing the best photo.
- Unknown: time and cost of one call with 12–24 high-detail photos on gpt-6.2-sol (timeout 8 min, no retry),
  and whether the model really de-duplicates across photos. Reference counts: PRD Phase 203.


### Phase 212 — Work hours: a pause of up to 1h20 stays inside the stretch ✅ Built 2026-12-06 (1.84.0)
Oran, looking at ניהול (16:38 "hours" for a week of 231 actions): "תעשה שרצף של שעה ועשרים דק׳ זה רצף".
The work-session gap goes from 30 minutes to **80 minutes** everywhere hours are computed:
- `SESSION_GAP_SEC = 80 * 60` in `routes/analytics.js` — the estimate from action timestamps (days
  before 2026-11-11, shown with ≈).
- `routes/presence.js` — a heartbeat within 80 minutes of the last one extends the open session.
- Measured sessions recorded since 2026-11-11 were stored split at 30 minutes; they are now joined at
  read time (same user and day, pause ≤ 80 min → one stretch, pause included), so the new rule
  applies to past days as well. Nothing in the database is rewritten.
- Effect: hours in ניהול, הפעילות שלי and the daily report go up for every user and date.
  Tooltip text updated. Logic checked by code + a unit run of the merge — not on production data.

### Phase 211 — One drinks list in the inventory ✅ Built 2026-12-05 (1.83.2) — SQL run on a throwaway local Postgres only
Oran: "אני לא רוצה שיהיה פעמיים רשימת משקאות ומשקאות". Asked which to keep, he chose "מלאי משקאות" (the
system list of the photo count). A one-time boot migration in `server/index.js` (key
`drop_old_drinks_list` in `crm_one_time`) deletes the hand-made list named exactly "משקאות" that is not
`kind = 'drinks'`, with its runs (cascade). Not reversible. Lists with other names ("משקאות קלים") and a
list named "משקאות" created later are untouched. Checked locally: only that list and its runs go; a second
boot deletes nothing.

### Phase 196 — עובדים: the whole onboarding is behind the employee's password, even when logged in ✅ Built 2026-12-03 (1.72.7) — routes pass node --check, client builds, eslint clean; not seen in a browser
Oran: "אני רוצה שגם לפתיחת הלינק בוואטסאפ - שמי שהוא לא אותו העובד לא יוכל לפתוח את המילוי פרטים וחתימה על
החוזה וכו' - כלומר יהיה צריך להקיש שם משתמש וסיסמה".
- Server (`routes/myOnboarding.js`): a `router.use` gate — every route except `/status` (the badge) and
  `/unlock` answers 423 without a valid pass (`x-doc-pass`, the JWT of Phase 195). One pass now covers
  the page and the documents and holds 30 minutes; five wrong tries still wait ten minutes.
- Client: `docPass.js` keeps the pass in memory, attaches it to every `/my-onboarding` request and
  raises 'crm-onboarding-locked' on a 423. `MyOnboardingPage` shows `Gate` (user name + password)
  before anything is loaded, and again as an overlay when the pass runs out — the step being filled
  stays mounted, so nothing typed is lost. `EmployeeDocButtons` (self) no longer has its own form.
- What it protects against: the link opened by someone else, a device where the employee is still
  signed in. Not against someone who knows his password.

### Phase 195 — עובדים: the employee's documents open only after he types his user name and password again ✅ Built 2026-12-03 (1.72.6) — routes pass node --check, client builds, eslint clean; not seen in a browser
Oran: "כן גם למי שמחובר - שיכניס את שם המשתמש והסיסמה", and that the employee should still be able to
show the file from the link and press download.
- `POST /api/my-onboarding/unlock {username, password}` checks them against the logged-in user (bcrypt,
  the user name must be his own) and returns a pass — a JWT with scope 'employee-docs', ten minutes.
  `GET /api/my-onboarding/pdf/:which` answers 423 without a valid `x-doc-pass` header. Five wrong tries
  → 429 for ten minutes (in memory, per server instance).
- `EmployeeDocButtons.jsx`: self mode shows "פתיחת המסמך (נדרשת סיסמה)" → the two fields → the PDF is
  fetched into memory → two real links, הצגה (new tab) and הורדה. The pass lives only in the page's
  memory. The manager's side has no password step but uses the same two-link pattern (a click made
  after an awaited request was being blocked as a pop-up on phones).
- The file still reaches the employee's own device when he downloads it — what changed in 193 / 194 is
  that it is never pushed to him in a message.

### Phase 194 — עובדים: the employee gets a link, never the files ✅ Built 2026-12-03 (1.72.5) — routes pass node --check, client builds, eslint clean; sending was not run
Oran: "אל תשלח את החוזה החתום והטופס 101 בוואטסאפ כי לעוד אנשים יש גישה אליו - תעשה לינק שבשביל להוריד
את החוזה או ה-101 העובד צריך להזין את שם המשתמש והסיסמה ורק אז זה יורד. אותו הדבר בשביל כניסה לתהליך
הקליטה - רק אותו העובד".
- `sendDocs` to the employee (WhatsApp or email) now sends a text with a link to `/my-onboarding` and
  no attachment; `sendOnCompletion` does the same and no longer mails a copy to the business mailbox
  (shared too). The accountant / another address still gets the PDFs attached, by email only.
- The documents and the onboarding itself were already behind the login: `/api/my-onboarding/*` needs
  the token and every route works only on the caller's own file; `/my-onboarding` is a `PrivateRoute`,
  and the login page returns to the link after signing in (`state.from`). Another user who opens the
  link while logged in sees "אין תהליך קליטה פתוח למשתמש שלך".
- Screen: the employee's own cards keep only הצגה / הורדה; the manager's buttons read "קישור לעובד
  בוואטסאפ / במייל" with a line that says the employee gets a link and logs in to download.
- Not built: asking for the password again at the moment of download when the employee is already
  logged in on the device (a session stays open for a long time).

### Phase 193 — הגדרות: "פרטי העסק" (business id number, deductions file, phone) ✅ Built 2026-12-03 (1.72.4) — client builds, eslint clean; not seen in a browser
Oran asked whether the settings screen has a place for the business number; it had none, and he said:
"כן תוסיף במסך הגדרות ותיקח את זה משם". `BusinessDetailsCard.jsx` is a new card in `AdminPage.jsx`
(before "ביקורות Google", same card style; the page itself is otherwise untouched): `biz_company_id`,
`biz_deductions_file`, `biz_phone`, saved through the existing `PUT /api/admin/settings/:key`. The
contract and form 101 already read these keys. The inline forms of Phases 189 / 191 (in the employee
file and in the contract window) were replaced by a line that points to settings; the route
`PUT /api/employees/business/form101` stays but no screen calls it. Settings are admin-only, so a
manager who is not an admin sees the pointer but cannot enter the numbers himself.

### Phase 192 — עובדים: the business id number is entered from the contract window ✅ Built 2026-12-03 (1.72.3) — client builds, eslint clean; not seen in a browser
Oran: "איפה אני מכניס את המס עוסק שלנו?" — there was no place: the contract read settings key
`biz_company_id`, which nothing wrote. `CompanyIdForm` now appears in the contract window whenever the
contract lists the number as missing, and `PUT /api/employees/business/form101` saves `company_id` (it
now saves only the fields it is sent, so the 101 details and this one do not overwrite each other).

### Phase 190 — עובדים: the signed contract PDF is laid out like the customer's contract ✅ Built 2026-12-03 (1.72.1) — rendered with Chromium on a sample and looked at
Oran, on the sample PDF: the signature sat under its line, the closing sentence "העובד חתם … באופן
דיגיטלי" should go, and the date belongs at the top "כמו בחוזה הרגיל שלנו": "שנערך ונחתם ביום" with the
value on an underline, and the name and id number underlined too. `contractPdf` in `employeeDocs.js`
now follows `buildContractHtml` of `routes/contracts.js`: the `ul()` filled-blank span, the date line
under the title, the employee's name and id underlined inside the parties line, and a two-cell
signature table (image above the line, "העובד" / "המעסיק" under it). The signing time, IP and browser
stay in `contract_snapshot.signed`, not on the page.

### Phase 191 — WhatsApp file send: documented upload form + real failure reasons ✅ Built 2026-12-03 (1.72.2)
Owner: sending a .docx from the lead card answered only "שגיאה בשליחת הוואטסאפ". The cause could
not be read from here (no access to the production log, and the route answered a bare
"Failed to send file").
- `services/waOutbound.js` → `uploadToGreen({ buffer | path }, fileName, mime)`: Green API's
  `uploadFile` is documented as the raw file in the request body with its Content-Type; all our
  callers posted a multipart form. Raw goes first, multipart stays as fallback; `realMime()`
  derives the type from the extension when it arrives as octet-stream. Used by
  `POST /whatsapp/send-file` (device / Drive / lead file), `sendFileToPhones` and the supplier
  file send.
- `POST /whatsapp/send-file` answers `{ error, detail }`: "העלאת הקובץ לוואטסאפ נכשלה" /
  "שמירת הקובץ במערכת נכשלה" / "וואטסאפ לא קיבל את הקובץ" + the provider's own answer.
- Client (`utils/waSendError.js`, LeadCard + WhatsAppPage): the alert names the file, says whether
  the text went out, shows the reason; what was already sent is removed from the box so a retry
  does not send it twice.
Verified against a local stand-in for Green API (raw body byte-identical, fallback, error texts,
Hebrew file name through the real route). NOT verified against the real Green API — whether this
fixes the owner's failure is unknown until he retries; the new alert will show the reason if not.

### Phase 189 — עובדים: form 101 on the official form, the signed contract as PDF, viewing and sending ✅ Built 2026-12-03 (1.72.0) — the layout was checked by drawing sample answers over the form's pages; routes pass node --check, client builds, eslint clean; **the PDF rendering (Chromium), WhatsApp and email were not run** — first real run is on production
Oran: form 101 should be shown to the employee after he fills it and to the employer who goes over the
file, downloadable and sendable by WhatsApp or email; the 101 and the signed contract should be sent to
the employee; and "תיקח את המודולים של החתימה ממה שכבר עשינו בחוזה הדיגיטלי שנשלח ללקוח".
- **`services/form101Layout.js`** — the map of form 0101/130 (11.2025): `layout(data)` → per page a list
  of texts, one-character cells, check marks and the signature, in PDF points. Read from the form's own
  text positions (pdftotext -bbox) and cell ticks, then verified by overlaying a full sample on the page
  images. Covers parts א–ו, ח (incl. the child counts of items 7 / 8 by age, computed from part ג), ט, י.
  Part ז (changes during the year) is not filled. The page images are `server/assets/form101/p{1,2}.png`.
- **`services/employeeDocs.js`** — `form101Pdf(e)` and `contractPdf(e)` (HTML → headless Chromium → PDF,
  as `routes/contracts.js` does; the employer signs with settings `staff_signature`), `sendDocs(e, {to,
  via, which, email})` (employee by WhatsApp / email, accountant or any address by email; the
  accountant's address is kept in `finance_accountant_email`), `sendOnCompletion(e)`. Nothing is stored
  as PDF: rendered on demand from the answers / the frozen contract snapshot + the stored signatures.
- **Routes** — manager: `GET /:id/pdf/:which`, `POST /:id/send-docs`, `PUT /business/form101` (settings
  `biz_deductions_file`, `biz_phone`); employee: `GET /my-onboarding/pdf/:which`, `POST /send-me`.
  `finishStep` fires `sendOnCompletion` with the last step. Step 2 now requires step 1.
- **Screens** — `EmployeeDocButtons.jsx` (הצגה / הורדה / וואטסאפ / מייל / רואה החשבון) on the employee's
  step cards and in the manager's "תיק עובד"; `EmployerFor101` asks once for the deductions file number.
- **Known limits**: the "kibbutz member: yes" box that is ticked is the one that says the income is not
  passed to the kibbutz; the street and house number are written together in the street box; a 101
  filled this way is not the Tax Authority's approved electronic 101 — the accountant has to agree to it.

### Phase 188 — עובדים: the automatic overtime hours stop at 30 a month ✅ Built 2026-12-03 (1.71.6) — client only; builds
Oran: "60 נשמע יותר מדי - אולי נעשה שהמקס הוא 30 שעות נוספות?". `AUTO_MAX_HOURS = 30` in
`EmployeesPage.jsx` (was 60): about an hour and a half a day, all of it inside the 125% band. Only the
automatic fill is capped; a number typed by hand is still accepted up to the server's 60.

### Phase 187 — עובדים: the global-pay clause opens with the total gross ✅ Built 2026-12-03 (1.71.5)
Oran: "אני רוצה שיופיע בחוזה שהשכר הכולל הוא סה"כ הסכום שכתבתי והוא מורכב משני הסעיפים הבאים". Clause
7.1 for global pay: "שכרו הכולל של העובד הוא X ₪ ברוטו לחודש. השכר הכולל מורכב משני הרכיבים הבאים,
שיופיעו בנפרד גם בתלוש השכר:" followed by the base salary and the overtime component as before
(total = wage + global_amount). The two components stay separate lines — that separation is what the
arrangement rests on. A file whose 7.1 was edited by hand shows the "stale" warning after this change.

### Phase 186 — עובדים: a real upload button for the id photo ✅ Built 2026-12-03 (1.71.4) — client only; builds, eslint clean; not seen in a browser
Oran: "בהעלאת תמונה של תעודת הזהות צריך שיהיה כפתור העלה קובץ - זה לא ברור שם שצריך ללחוץ על משהו".
`FileButton` in `MyOnboardingPage.jsx` replaces the two bare `<input type="file">`: a violet button with
the action as its label, the chosen file's name with ✓ underneath, "החלפת הקובץ" afterwards, and a note
when a photo was already uploaded. The input is visually hidden (sr-only), so "missing photo" is now
checked in `save()` with a message that says which button to press.

### Phase 185 — עובדים: dates in the employee's onboarding are typed as dd/mm/yyyy ✅ Built 2026-12-03 (1.71.3) — client only; builds, eslint clean; not seen in a browser
Oran: "בבחירת תאריך ביום הולדת בקליטה תשנה את זה ל-dd/mm/yyyy". `<input type="date">` follows the
device's language, so it showed mm/dd/yyyy on an English phone. `DateField` in `MyOnboardingPage.jsx`:
a numeric text box with the slashes added while typing, ISO in and out, a date that does not exist is
flagged and not accepted. Used for all the dates the employee fills in (birth date, spouse, children,
aliya, the dates inside the credit requests). The manager's form (start date) is unchanged.

### Phase 184 — עובדים: global pay — the overtime hours fill in by themselves ✅ Built 2026-12-03 (1.71.2) — client only; builds, eslint clean; not seen in a browser
Oran (screenshot of the empty "כמה שעות נוספות" field blocking the save): "רציתי שבגלובלי אתה תמלא
אוטומטית". `autoGlobalHours(total, minMonthly, max125)` in `EmployeesPage.jsx`: the largest whole number
of hours the gross covers with the base at the monthly minimum (125% up to 43 hours, then 150%), capped
at 60 (the server's limit). It follows the gross until the manager types a number himself. An amber note
says what was filled and why to lower it when the employee does not really work that many hours — a
global component for hours that are not worked can be treated as regular wage (pension, severance); a
gross at or under the minimum shows that there is no room for a component. The server is unchanged.

### Phase 183 — עובדים: remove a trial / mistaken employee file at any stage ✅ Built 2026-12-03 (1.71.1) — client builds; route change is one WHERE clause
Oran wants to run the whole onboarding himself as a test employee. `POST /:id/cancel` now accepts every
status except 'ended' (was: 'draft' only); the card shows "הסרה מהרשימה (עובד ניסיון או טעות)" with a
confirmation. Soft: the row becomes 'cancelled', nothing is deleted, the user can get a new onboarding.

### Phase 182 — עובדים: add a clause, remove a whole section, and the AI assistant on the employment contract ✅ Built 2026-12-03 (1.71.0) — routes run on pg-mem with the model mocked, client builds, eslint clean; the real model was not called, not seen in a browser
Oran: "אני רוצה גם אפשרות להוספת סעיף חדש לגמרי, וגם את העוזר ai שקיים בחוזה ללידים", and a bug report:
"ניסיתי למחוק סעיף שלם בחוזה וזה לא מחק אותו".
- **The bug**: Phase 181 could remove one clause at a time; emptying a section *heading* was refused
  (400 "אי אפשר למחוק את הכותרת") and the message was drawn at the top of the window, out of view. Now a
  heading with empty text ('h|s8' → '') removes the whole section, there is a "הסר את כל הסעיף" button
  under every section, and the save / error line is sticky at the top of the contract.
- **New clause**: `contract_edits['add|<section>|<id>'] = { text, added: true }`; `withEdits` appends it
  to its section and numbers it on from the section's last clause (appendix ב: next group, 9.1…);
  'add|s15' opens "15. תנאים נוספים" at the end. A number typed at the start of an added clause is
  dropped — the system numbers it. Numbers are never shifted when something is removed (gaps), so
  references between clauses stay true.
- **`editOne(edits, auto, key, text)`** in `employmentContract.js` is the single rule set for a change;
  used by `PUT /:id/contract-text` and by the assistant's approved proposals.
- **Assistant** (`services/employmentContractAssistant.js`, feature 'employment-contract', model
  `EMPLOYMENT_CONTRACT_MODEL` / gpt-4.1): sees the contract as key → text, returns `{reply, ops, notes}`
  (replace / delete / delete_section / add); ops that name nothing real are dropped before the screen.
  `POST /:id/contract-assistant` proposes (changes nothing), `POST /:id/contract-ops` applies all or
  nothing and returns the edits from before, `PUT /:id/contract-edits` restores them (undo).
  Prompt rules: only what was asked, never invent a number, name the law instead of "לפי החוק", warn
  (naming the law) when a change looks below the legal minimum, nothing about tips unless asked.
- **Screen**: `EmploymentContractAssistant.jsx` under the contract — request box with voice, proposal
  cards (הוספה / שינוי נוסח / מחיקה, before and after, "הסר מההצעה"), "אשר ובצע" / "לא",
  "חזור לפני השינוי" (cleared by a manual edit, so it cannot undo the manager's own change), "בדוק סתירות".
- Built in a cloud checkout (the Mac was not connected to the session) and handed over as a patch file.

### Phase 181 — עובדים: every text of the contract is editable; the event-halls extension order is out of the wording ✅ Built 2026-12-02 (1.70.0) — routes run on pg-mem, client builds, eslint clean; not seen in a browser
Oran: "תוריד את עניין ההרחבות של אולם אירועים בחוזה", and "אני רוצה שיהיה ניתן לערוך כל טקסט בחוזה כמו
שאפשר לעשות בחוזה שאנחנו שולחים ללידים".
- **Wording** (`employmentContract.js`): no clause cites צו ההרחבה בענף אולמות וגני אירועים any more.
  2.2 names only the general extension orders; 6.5 holidays = weekly-rest rules (s.17); 8.1 travel order
  only (no double travel / ride home); 11.1 annual leave by the law only; 11.2 sick pay 1.5 days a month;
  11.3 holiday pay and convalescence by the general orders (5 / 6 / 7 days); 11.4 mourning days only
  (framework agreement); 12.3 without work clothes. **Removing the citation does not decide whether the
  order applies to the business** — that is still the first question for the labour lawyer; if it does
  apply, its terms bind regardless of the contract (2.2 keeps "whatever favours the employee applies").
  The amounts in 11.3 / 11.4 were written from memory and are on the lawyer list.
- **Editing** — `withEdits(contract, edits)`: every text has a key ('title', 'party|0', 'recital|2',
  'h|s6', 's6|6.5', 's7|#1', 'apB|2.1'); `employees.contract_edits` (JSONB) holds `{ text, base, by, at }`
  per key. `PUT /:id/contract-text {key, text}` — '' removes a clause, null restores; refused once
  signed. The contract object gains `keys` per section and `edited`, `stale` (automatic wording changed
  after the manual edit — e.g. the wage was changed), `removed`. The employee's copy carries none of them.
- **Screen**: click any text → text box, saved on leaving it (as `EditableCell` in the customer
  contract); amber = edited by hand, violet = worded from free text; red warning for stale edits with
  "החזר לנוסח האוטומטי"; list of removed clauses with "החזר"; "ביטול כל העריכות שלי".
- Not built: adding a brand-new clause by hand (use the free text boxes) and the AI contract assistant
  chat on the employment contract.

### Phase 180 — עובדים: free text per topic, worded into contract clauses by the AI (commission tiers) ✅ Built 2026-12-02 (1.69.0) — routes run on pg-mem with the model mocked, client builds, eslint clean; the real model was not called, not seen in a browser
Oran: "לגבי העמלות אני רוצה להכניס מדרגות לאשת מכירות - אני רוצה באופן כללי שיהיה ניתן להכניס טקסט חופשי
בכל חלון", and "שמשם AI ייקח את זה ויעשה את זה בחוזה".
- **Form**: a "טקסט חופשי לחוזה" box in each part — pay, hours, commission, general. Commission: the
  fixed rate is optional when the free text is filled (tiers are written there). "הערות" is now labelled
  as internal (not in the contract).
- **Data**: `employees.extra` (JSONB: the manager's text per topic, part of the terms) and
  `extra_clauses` (JSONB: `{ clauses: {topic: [..]}, notes: [..], failed, for }`).
- **`services/employmentClausesAI.js`** (`EMPLOYMENT_CONTRACT_MODEL`, default gpt-4.1, feature
  'employment-contract'): words only what the notes say, never adds a term or changes a number; what it
  would have to guess returns as a Hebrew question in `notes`; a term below the legal minimum is drafted
  with a note naming the law. Called from `wordExtra` after a full save, only when the text changed (not
  on a draft save). On failure the text enters the contract as typed (`failed: true`), retried next save.
- **Contract** (`employmentContract.js`): clauses are appended and numbered on in sections 6 and 7, as
  2.x in appendix ב (shown also without a fixed rate), and 'general' becomes "15. תנאים נוספים".
  The contract object carries `custom`, `ai_notes`, `ai_failed` for the manager's preview (violet marks
  and the AI's questions above the contract); the employee's copy and the signed snapshot do not.
- Not built: structured tiers (numbers the system could later compute commissions from) — the tiers
  live in the contract text only; editing a clause's wording directly (change the text and save again).

### Phase 179 — עובדים: an onboarding is opened for a user from the list ✅ Built 2026-12-02 (1.68.0) — routes run on pg-mem, client builds, eslint clean; not seen in a browser
Oran: "בהתחל קליטה לעובד אני רוצה שזה יהיה מרשימת העובדים במערכת - אחרת איך זה ידע למי להציג את זה?".
- `GET /api/employees/users?for=<id>` — the non-blocked users with name, phone and `taken_by` (tied to
  another open file). The form's first field is this list; picking a user fills name and phone.
- `user_id` is part of the terms (`TERM_COLS`): required for a full save, optional in a draft, checked by
  `checkUser` (exists, not tied elsewhere) on create and update; fixed once the file left 'draft'.
- `POST /:id/send` uses the file's `user_id` (a body value still works for files opened before this);
  the end of the contract shows "הקליטה תופיע למשתמש: …" instead of a select. The list returns `user_name`.
- The employee still sees nothing until the manager approves the contract and sends (status 'sent').

### Phase 178 — עובדים: "שמור טיוטה" for the onboarding form ✅ Built 2026-12-02 (1.67.3) — routes run on pg-mem, client builds, eslint clean; not seen in a browser
Oran: "אני רוצה שגם יהיה שמור טיוטא לחוזה ולמה שכתבתי כבר". The contract has no text of its own — it is
built from the terms — so the draft is a draft of the terms.
- `POST /api/employees` and `PUT /:id` accept `draft: true` (PUT: only while the file is still 'draft'):
  `readTerms(body, { draft: true })` needs only a name and keeps whatever else was typed; a value that
  cannot be stored as typed is left empty. `phone`, `role_title`, `start_date`, `wage` are now nullable.
- `present()` adds `terms_error` for a draft: the stored row put through the full checks (`termsError`) →
  the first thing missing, or null. `GET /:id/contract` and `POST /:id/send` refuse (409) while it is set.
- Screen: second button in the form "שמור טיוטה והמשך אחר כך"; the card shows "טיוטה, חסרים פרטים", what
  is missing, and "המשך מילוי הפרטים". Cards are null-safe for a missing date / wage.
- Not built: saving the form by itself while typing (closing the window without pressing a save button
  still loses what was typed).

### Phase 177 — עובדים: the contract is the way to send (details → "הצג חוזה" → "אשר חוזה ושלח") ✅ Built 2026-12-02 (1.67.2) — client builds, eslint clean; not seen in a browser
Oran: "זה מבלבל שלח קליטה לעובד, אני רוצה שאחרי שאני ממלא את הפרטים יהיה כתוב הצג חוזה ואז בסוף התהליך
אשר חוזה ושלח לעובד את תהליך הקליטה". Client only (`EmployeesPage.jsx`); the server routes are unchanged.
- The terms form saves with "שמור והצג חוזה" and opens the contract straight away (for a file not sent yet).
- `ContractModal` for a draft ends with "משהו לא נכון? חזרה לעריכת הפרטים" and `SendSection` (the
  employee's user, optional WhatsApp with its text) whose button is "אשר חוזה ושלח לעובד את תהליך הקליטה".
- The separate "שלח קליטה לעובד" button and the tick box of Phase 175 are gone; the draft card's button
  reads "הצג חוזה ושלח לעובד". `SendModal` remains only for "שליחת תזכורת לעובד".

### Phase 176 — עובדים: the 125% / 150% split of global pay is derived, not asked ✅ Built 2026-12-02 (1.67.1) — routes run on pg-mem, client builds
Oran: "אם אני שם סכום מסויים לברוטו תשים את המקס שעות של 125 ואז אם נכנס עוד תעלה ל150". The
"מתוכן ב-150%" field of Phase 175 is removed. `hoursAt150(hours) = max(0, hours − 43)`: 125% covers the
first two overtime hours of a day, so at most 2 × 21.67 working days = 43 hours a month (5-day week);
only hours above that are computed at 150%. This is the lowest lawful value of the hours and assumes
no more than two overtime hours a day — said on the screen; a longer day is paid the difference on top.
`global_hours_150` is now always computed on the server; a value in the request is ignored.

### Phase 175 — עובדים: global pay computed from the total gross; the contract is shown before sending ✅ Built 2026-12-02 (1.67.0) — routes run on pg-mem, client builds, eslint clean; not seen in a browser
Oran, 2.12.2026: "את השעות הנוספות תעשה את החישוב אוטומטי כשאני מזין שכר ברוטו שאני רוצה לתת", and
"אתה מראה לי את החוזה לפני שאני שולח נכון? צריך לוודא את הפרטים". He also asked to check online when
125% and 150% are paid: first two overtime hours of a day 125%, from the third 150% (חוק שעות עבודה
ומנוחה, s.16); overtime is counted per day first (private sector, 5-day week: beyond 8.6 hours, 7.6 on
the short day; 6-day week: beyond 8, 7 on Friday) and then beyond 42 regular hours a week (kolzchut).
- **Form** (`TermsModal`): for global pay the manager enters the total gross, the overtime hours a
  month, and optionally how many of them are at 150%. `globalSplit` shows the breakdown live: base,
  hour value (base / 182), hours × rate, component. Saving is blocked when the base falls under the
  monthly minimum, with the total gross that would be needed.
- **Server** (`readTerms`): `gross_total` → `splitGlobal(total, hours, h150)`: component =
  ceil(total − total / (1 + (1.25·h125 + 1.5·h150) / 182)), base = total − component, so the component
  is never worth less than its hours. New column `global_hours_150`. The older body (wage +
  global_amount) is still accepted, and its floor now uses the same 125/150 split.
- **Contract** 7.1 states the split ("מתוכן 10 שעות לפי 125% ו-10 שעות לפי 150%").
- **Send window**: the full contract and what is missing in it are shown inside "שלח קליטה לעובד"; the
  send button opens only after "עברתי על החוזה, והפרטים והתנאים נכונים".
- Not covered: work on the weekly rest day / holidays (150% from the first hour) is outside the global
  component and is paid separately (contract 6.5).

### Phase 174 — עובדים: the onboarding goes to the employee's own user (five steps, signing, approval) ✅ Built 2026-12-02 (1.66.0) — routes run on pg-mem end to end, client builds, eslint clean; not seen in a browser, not run on production Postgres / Supabase storage / Green API
Oran, 2.12.2026 19:21: "אני הולך לעשות את זה לעובדים עם משתמש" — the onboarding is for employees who have
a user in the system. So there is no public link and no token: "sending" ties the employee file to a user,
and that user fills everything in while logged in. He also asked that it "appears at the top" for him.
- **Sending** (`routes/employees.js`): `GET /:id/send-options` (users, who is already tied to another open
  file, and the WhatsApp text), `POST /:id/send {user_id, notify}` → `user_id`, draft → `sent`. One open
  file per user. The WhatsApp message (`waOutbound.sendTextToPhones`) is optional and shown on screen
  before it goes out. Sending again = a reminder.
- **The employee's side** (`routes/myOnboarding.js`, mounted at `/api/my-onboarding`): every route works
  only on the caller's own file (`employees.user_id = req.user.id`), never on an id from the request.
  `GET /status` (for the badge), `GET /` (first open: `sent` → `in_progress`), and one POST per step:
  `details` (multipart: personal details, bank account, photo of the id card and its appendix; Israeli id
  check digit), `form101` (the answers of form 0101/130 as data + signature on the declaration),
  `pension` (active fund yes / no / unsure), `contract` (read + finger signature; refused before step 1 and
  after it was signed once), `consents` (location at the punch only — a real choice; harassment policy —
  required). The last step moves the file to `waiting_approval`, after which it is read-only for him.
- **What is frozen at signing:** `contract_snapshot` = the contract exactly as built at that moment (now
  with his id number and address from step 1) + `signed {at, user_id, name, ip, ua}`. The manager's
  "הצג חוזה" shows the snapshot once it exists. Terms cannot be edited after signing (already so in 173).
- **Manager** (`EmployeesPage.jsx`): "שלח קליטה לעובד" (SendModal), "שליחת תזכורת", "תיק עובד" (FileModal:
  everything he filled in, signed links to the photos and signatures, the pension rule that applies) and
  "עברתי על הפרטים, אשר קליטה" → `POST /:id/approve` → `active`. The list never carries the personal
  answers (id number, bank account); they are loaded one employee at a time (`GET /:id/file`).
- **"למעלה":** `useOnboardingStatus` + a "🪪 קליטה להשלים · 2/5" button in the header's badge row
  (`GlobalHeader`), route `/my-onboarding` (`MyOnboardingPage.jsx`, built after the mock-up he approved).
  Clock-only users (roles = ['attendance']): `middleware/auth.js` now lets them reach `/api/my-onboarding`
  as well as `/api/attendance`; they get the page and a bar above "השעות שלי".
- **Schema:** `employees` + `personal`, `form101`, `pension`, `consents`, `contract_snapshot` (JSONB),
  `contract_signed_at`, `files` (JSONB of stored names: id_front, id_appendix, sig101, sig_contract),
  `opened_at`. Files go to the private bucket through `storageService.uploadBuffer`.
- **Not in this phase:** printing the 101 answers onto the official PDF and "שלח לרואה החשבון" (next —
  needs the deductions file number, תיק ניכויים); a PDF copy of the signed contract; a way for the manager
  to send one step back for correction; the full text of a harassment policy (the step shows a short
  statement and "פונים למנהל/ת העסק"); "סיום העסקה". Tips stay out of the module.

### Phase 173 — עובדים: the employment contract, built from the employee's terms ✅ Built 2026-12-02 (1.65.0) — routes run on pg-mem, client builds; not seen in a browser; wording is a draft no lawyer has reviewed
Oran asked for the contract "by a standard employment contract", to see commission clauses and a global
contract with overtime, and gave a writing rule: wherever the text said "לפי החוק" it must name the law or
the extension order and say what the employee gets. Then: "תכניס את הכל ותדחוף".
- **`services/employmentContract.js`** — `buildContract(employee, business)` returns title, parties,
  recitals, 14 sections and the appendices, plus `missing` (what is still blank). Structure compared on
  2.12.2026 with three published samples (an accountants' model agreement, a law firm's field-sales
  sample, the Hebrew University's notice to hourly staff). Variants: hourly by shifts / monthly / global.
  Appendix ב (commissions) only when `commission_rate` is set; clause 12.4 (no approaching customers for
  six months) only when `non_compete`.
- **Assumption in the text (clause 2.2):** the 2008 extension order for event halls and gardens applies to
  the business — vacation table, sick accrual of 2 days/month after two years, 9 holidays after three
  months, convalescence 5/7/10 days, double travel on a split day, a ride home after public transport
  hours, work clothes once a year, special leave (wedding, child's wedding, mourning). Under that order
  tips from guests are not wages; tips are not mentioned (his decision). **Not in the text yet, amounts not
  verified:** the order's seniority and family supplements and the 0.25% study/training fund.
- **New terms** on `employees` (columns added with IF NOT EXISTS): job_description, supervisor, rest_day,
  work_days, work_hours, global_amount, global_hours, commission_rate, trial_months (0–6, default 3),
  non_compete; pay_type gains 'global'. Rules: global base ≥ monthly minimum wage (6,443.85 from
  1.4.2026); the global component ≥ hours × base/182 × 1.25.
- **API**: `GET /api/employees/:id/contract`; business id number from settings key `biz_company_id`.
- **Client**: the terms form (three pay types, contract details, commissions), "הצג חוזה" on every card.
- **Open for a labour lawyer** (list kept in the contract document in the claude.ai Project): does the
  event-halls order apply; weekly rest day and weekend work; section 14 wording and rate; global pay for
  which roles; commissions in the overtime base; offsetting a commission on a cancelled deal; whether a
  finger signature on the phone is enough. Sections 16/17 of the hours law and the monthly-employee notice
  rule were written from memory, not checked against a source.
- **Not built:** sending the onboarding to the employee, his signing page, form 101, approval, סיום העסקה.

### Phase 172 — עובדים: employee files, stage 1 (the manager opens an onboarding) ✅ Built 2026-12-02 (1.64.0) — routes run on pg-mem, client builds; not seen in a browser, not run on production Postgres
Oran's problem: employees change often, nobody signs a contract, hours / vacation / sick days are not
recorded, and a worker who leaves can claim more than he is owed with nothing to answer him. The law puts
the burden of proof on the employer who has no records (written terms within 30 days, hours register,
vacation register). He approved the four mock-up screens (עובדים, new onboarding, the employee's phone
flow, סיום העסקה) and asked to start with the עובדים screen: "החל תהליך קליטה לעובד חדש — ואז אני מוסיף
את הפרטים". His decisions: the screen is its own entry "עובדים" in the top dropdown (the ניהול screen is not
touched); he opens the onboarding and types the terms himself; travel is paid in the payslip (a fixed
line, not a question); **tips do not appear anywhere in this module**.
- **`employees`** (`routes/employees.js`, created in the boot migrations): full_name, phone, role_title,
  start_date, pay_type (hourly / monthly), wage, scope (shifts / fixed), over_18, travel ('payslip'),
  notes, status (draft → sent → in_progress → waiting_approval → active → ended; cancelled), `steps` JSONB
  for the five onboarding steps (details, form101, pension, contract, consents), plus the columns the
  later stages need (onboarding_token, sent_at, approved_*, end_date, end_reason, user_id).
- **API** (admin / manager only, 403 otherwise): `GET /api/employees` (rows + counts + min wage),
  `POST /` (opens the onboarding; one open file per phone), `PUT /:id` (terms, refused once the contract
  is signed), `POST /:id/cancel` (draft only; status 'cancelled', never deleted).
- **Rules in code**: hourly wage of an adult under `MIN_HOURLY_WAGE` (35.40, from 1.4.2026 — update every
  April) is refused; `contract_due` = start + 30 days with days left on the card.
- **Client**: `pages/EmployeesPage.jsx` — the button, tabs בקליטה / פעילים / סיימו, a card per employee with
  status chip and the five-step bar, the terms form. Mode "עובדים" in `App.jsx` + `AppModeContext`.
- **Not built yet**: the link the employee fills in on his phone, the contract template + assistant, form
  101 (the system fills the official form and the employee signs; an "electronic 101" proper needs the Tax
  Authority's approval), the manager's approval, סיום העסקה (hearing, notice, final account), linking the
  file to attendance and to the supplier card. The contract's fixed clauses need a labour lawyer once.
- Built on branch `employees-onboarding` (numbered 166 / 1.63.0 there), re-applied on top of origin/main as
  `employees-ready` with these numbers after main moved on to Phase 170 / 1.63.0.

### Phase 170 — נוכחות: the manager chooses whether punches depend on location ✅ Built 2026-12-02 (1.63.0)
Oran, minutes after Phase 168: "אני לא רוצה שזה יהיה מחוייב במסך. אני רוצה שבמסך ניהול תהיה לי אפשרות
להכנסת מיקום — אני רוצה שבמסך ניהול אני אבחר אם זה עובד עם המיקום או לא."
- New setting `att_require_location` ('1' / '0', **off by default**) — switch "החתמה רק במיקום העסק"
  in נוכחות → הגדרות → מיקום. This replaces Phase 168's always-mandatory location.
  - Off: punches are accepted from anywhere; the page does not ask the phone for a position and
    none is stored.
  - On: as Phase 168 — a position inside the venue radius is required (`no_location`, `too_far`,
    `venue_not_set` refusals; a manager can still save the venue from the clock screen).
  - The switch cannot be turned on before a venue position is saved (400 from `PUT /settings`).
- Two-step punch so nobody is prompted for location while the switch is off: the page posts
  without a position; the server answers `need_location` (400) only when the switch is on; the page
  then asks the phone and posts again with `pos_tried: true`.
- Entering the venue in the management screen: address search (`GET /attendance/geocode?q=`,
  managers only — OpenStreetMap Nominatim, Israel, 5 results; typed "lat, lng" is accepted as is),
  pick a result to save; or "אני עכשיו בעסק". The saved position shows a "בדיקה במפה" link
  (Google Maps) so the manager can confirm the pin.
- Verified: server syntax, client build, and the settings + clock flow in headless Chromium with
  simulated server answers (refused toggle without a venue, address pick, toggle on, two-step
  punch). NOT verified: the Nominatim search itself (not reachable from the build sandbox), the
  server against a database, and a real phone.

### Phase 171 — Leads list: "התקבל ב" sorts by arrival date only ✅ Built 2026-12-02 (1.63.1)
Owner: clicking "התקבל ב" should list the leads by the day they arrived, not urgent/hot first.
`LeadsPage.jsx`: a `dateOnlySort` flag, set when the "התקבל ב" header is clicked, skips the
priority-first comparison; first click = newest first, second = oldest first. Clicking another
sortable header (פעילות אחרונה, תאריך אירוע) clears the flag — those, and the list as it opens,
keep urgent → hot → the rest (unchanged; owner asked only about this column). Not persisted:
re-entering the page starts with the default order. Verified in headless Chromium, phone + desktop.

### Phase 168 — נוכחות: clock screen redesign + punch only at the venue ✅ Built 2026-12-02 (1.61.0)
Oran: "אני רוצה לשפר את הנראות של הכניסה יציאה… בהשראת הצבעים והלוגו שלנו… גם הפונטים משהו יפה יותר".
Shown two mock-ups (dark / light, entry and exit each); he chose: "הכהה טוב יותר תעשה אותו. ותכניס גם
את עניין המיקום — אני רוצה שיהיה אפשר לעשות כניסה ויציאה רק כשנמצאים במיקום."
- `ClockPage.jsx` rewritten in the dark design: background `#120c2b`, the proevent lockup (bolt in
  the logo gradient `#7c5cff → #d946ef` + Manrope wordmark), status circle filled with that gradient
  for an entry and an outline ring with an exit icon for an exit, time in Manrope 800, Hebrew in
  Rubik, chips for "המיקום אומת" etc., "ביטול" as an outline button and "השעות שלי" as a full button.
  All five states use it (working, done, undone, error, idle). The two typefaces are loaded from
  Google Fonts by this page only; no other screen changed.
- Location is now mandatory (`POST /attendance/punch`): no venue position saved → `venue_not_set`
  (400); the phone sent no position → `no_location` (400); outside the radius → `too_far` (as
  before). Before this, the first two were accepted (the second flagged for a manager). The GPS
  accuracy slack (up to 200 m) is unchanged. The `no_location` flag is no longer produced; old
  flagged rows keep working in the manager screen.
- `venue_not_set` carries `can_set` for admin / manager: the screen then offers "אני בעסק עכשיו –
  שמירת המיקום והחתמה" (saves the current position through `PUT /attendance/settings`, then
  punches). Everyone else is told a manager has to set it. נוכחות → הגדרות text updated to match.
- Mock-ups: https://claude.ai/artifact/F2QYZqDAFQ7VgHZ5PEemg3 (page "מסך החתמה").
- Verified: client build; the page opened at phone size in headless Chromium with simulated server
  answers for entry, exit, too far, no position and venue-not-set (real fonts). NOT verified: the
  server change against a database, and the flow on a real phone.

### Phase 169 — General assistant: actions on leads and cards ✅ Built 2026-12-02 (1.62.0)
Oran: the general assistant should "be exposed to everything and be able to do everything" on
leads and their cards — not security, not the settings screen. He approved all three proposed
stages at once. Until now its actions were: task, hub task, note, fault, meeting, new lead.
- `server/services/assistantActions.js`: nine `propose_*` tools. The model names things; the
  server resolves them (lead access as in the other tools, employee / supplier / task / file by
  name, with a question back when the name is ambiguous) and returns a card
  `{ kind: 'api', title, lines, text?, warn?, calls: [{ method, path, body | form }] }`.
  - `propose_lead_update` — stage (lost needs a reason; completed needs the full payment),
    priority, assignee, customer and event details, notes, deposit / full payment (amount, date,
    received). One PATCH `/api/leads/:id`.
  - `propose_contact`, `propose_task_change` (complete / reschedule / edit + reassign; lead tasks
    only), `propose_callback`, `propose_message` (WhatsApp or e-mail to the customer; the full
    text is on the card), `propose_send_file` (a file of the lead, by WhatsApp),
    `propose_supplier` (link + deal; the deal endpoint stays managers-only),
    `propose_checklist`, `propose_open_document` (kind `open`: opens the offer / contract window
    of the lead with the text waiting in the document's assistant — `sessionStorage`
    `crm_open_doc`, `OfferBuilder` `initialText`).
- Execution: `POST /api/chat/actions` `{ kind: 'api', calls }` → `runApiAction` calls the CRM's
  own API on 127.0.0.1 with the confirming user's token. So an assistant action IS the screen's
  action: same validation, side effects (stage log, calendar, payment signals) and permissions.
  `ALLOWED` lists the only reachable paths (lead card, its tasks / contacts / suppliers /
  checklist, callbacks, sending to the customer) and `LEAD_FIELDS` the only lead columns; users,
  auth, admin, settings and DELETE are refused before any call is made.
- Client: `ApiActionCard` in `AIChat.jsx` (lines, the message text, a warning on sends, אשר /
  בטל); an open lead card reloads on `crm:lead-changed`.
- Tools by role: lead actions for `LEAD_SET`; open document for `SALES_SET`; supplier for
  suppliers / ops roles. Prompt: every action is a card; never message a customer or mark a
  payment unless asked; what is out of reach.
Not included: editing the event brief's content (it has its own assistant), sharing a draft for
review from the chat (needs a draft — done in the document window), general (hub) task changes.
Verified: 39 checks against a local PostgreSQL + a recording HTTP server (every card's calls,
access rules, questions on ambiguity, the allowlist incl. traversal / users / settings / DELETE,
token forwarding, multipart). NOT verified: the real endpoints end to end, the real model's use
of the tools, the cards in a browser.

### Phase 167 — General assistant on GPT-6.2 Sol ✅ Built 2026-12-02 (1.60.5)
Oran approved after seeing the numbers: `FEATURE_UPGRADES['assistant-chat'] = 'gpt-6.2-sol'`
in `openaiClient.js` (same safety net as Phase 166: refused parameters adjusted, fallback to
gpt-4o-mini). The background jobs on gpt-4o-mini (lead summaries, open asks, invoice classifier,
event cost, WhatsApp bot) stay there by decision — on Sol they would cost ≈ 15–20× with no
visible gain.
Cost check done the same day against OpenAI's own billing for November: billed $30.89
(whisper 24.95, gpt-4o 5.00, gpt-4.1 0.54, gpt-4o-mini 0.40) vs metered $31.64 after the
Phase 166 pricing fix — no usage outside the CRM, the meter runs ≈ 2.5% high (cached input).
Estimate on Sol at November volume: the gpt-4o + gpt-4.1 features $5–10 (were $5.54), the
general assistant $0.4–0.6 (was $0.03); the range is the unknown share of reasoning tokens.
Re-check against the bill after a week.
OPEN (Oran, 2.12): widen what the general assistant can see and do on leads and cards (not
security, not settings) — proposal sent to him, nothing built yet.

### Phase 213 — WhatsApp to the giver when his task is done ✅ Built 2026-12-06 (1.85.0) — not tried on production
Oran: the moment a task he gave someone is done, he wants a WhatsApp saying so.
- `services/taskDoneNotice.js` → `notifyGiverDone(kind, id, actor, result)` for `lead` and `op` tasks: one
  `queueNudge` to `created_by` — "✅ <who> סיים/ה: "<title>" (<lead>) — <result>". Not sent when the giver
  closed it himself, when there is no giver, or when the task was cancelled (לא רלוונטי keeps its own notice).
  Closed from the WhatsApp link (no login): the assignees are named, and a giver who is one of the assignees
  is not told.
- Called from every place that closes a task: `myTasks` complete (lead, op), `leads` PATCH
  `/:id/tasks/:taskId/complete` (lead card, /tasks page), `taskPostpone` complete (WhatsApp link),
  `callbacks` done + `closeAfterCall`, `operations` PUT `/tasks/:id` when the status becomes done.
  Not from `docReviews` (system-closed review tasks). Hub tasks already notified (Phase 135); periodic
  maintenance and faults have no giver notice.
- Tested: the service against pglite (who is told / not told). Not on production.
- Open with Oran: a way to see completed tasks, kept small (his idea: last week only) — proposal sent, not built.


### Phase 214 — Department managers + who sees supplier ratings ✅ Built 2026-12-06 (1.86.0) — route run with a stubbed DB, client builds; not seen in a browser
Oran (6.12): "נועם לא רואה את הדירוגים" (ratings were managers-only, Phase 148). His decision: every area
gets a manager who can set and see ratings ("אלה כרגע היכולות אקסטרה של מנהל במחלקה"), and everyone in
הפקה sees the ratings.
- New roles: `production_manager`, `suppliers_manager`, `operations_manager`, `finance_manager` (beside the
  existing `sales_manager`). `AdminPage` permissions list shows them; ticking one ticks its department, and
  `routes/admin.js` `withDeptRoles()` stores the department role too, so every existing department check
  works unchanged. For now the only extra ability is the supplier rating.
- Rating: set + see = admin, manager and the five department managers; see only = `production`.
  Helpers `canSetSupplierRanks` / `canSeeSupplierRanks` in `client/src/utils/supplierRank.js`, used in
  `SuppliersPage` (buttons disabled for view-only), `ShiftProfile`, `AddSupplierModal`, the event-brief
  supplier picker.
- `PUT /suppliers/:id/shift-profile`: department managers change the rating only — a wage they send is
  ignored, the stored wage stays and is not returned. Hourly wage and deals stay admin / manager only.
- Roles live in the login token: a user whose roles changed must log out and in.
- Checked: the route with each role (admin/manager write wage; department managers rank only; production
  and suppliers get 403). Not checked: the screens in a browser, production.

### Phase 215 — Suppliers screen as a list ✅ Built 2026-12-06 (1.86.1) — seen in headless Chromium with sample data only
Oran: "לגבי התצוגה תשנה את זה מריבועים לתור שכולם אחד מתחת לשני". `SuppliersPage.jsx`: the grid of square
cards (2 / 3 columns) became one row per supplier — name + category chip, phone, email, one-line
description on the right; rating buttons on the left; delete ✕ on hover as before. Same on phone and
desktop. Nothing else on the screen changed. Checked: 8 Playwright checks (each supplier on its own row,
no sideways scroll, no page errors) on phone and desktop sizes.

### Phase 216 — Permission changes apply without a new login ✅ Built 2026-12-06 (1.86.2) — middleware + rating route run with a stubbed DB; not seen on production
Oran: "נועם מנסה לדרג - שמתי אותו מנהל הפקה והוא עדיין לא מצליח". Cause: roles lived only in the login
token (and in `crm_user`), and the daily refresh re-signed the old roles — a permission change never
reached a logged-in user.
- `server/middleware/auth.js`: the per-user lookup (cached 60 s, shared by concurrent requests) now also
  reads `role, roles`. When they differ from the token, the request runs with the current roles and the
  response carries `X-Refresh-Token` (new token) + `X-User-Roles`. `forgetUser(id)` clears the cache;
  `PUT /admin/users/:id` calls it, so the change applies on the user's next request.
- `client/src/api.js`: on that header it updates `crm_user` and reloads once (not while a field is
  focused — then the screens follow on the next load).
- Checked (8 cases): old token + new role saves a rating with no login; new token carries the roles;
  removing the role blocks again; a blocked user is still cut off; concurrent requests share one lookup.

### Phase 217 — General assistant explains the system from a user guide, and says when it does not know ✅ Built 2026-12-06 (1.87.0) — flow run with a stubbed model only; the real model's answers not seen
Oran (6.12, with a screenshot): asked the assistant "איך רואים אם מישהו אישר פגישה?" and got an invented
"מסך הפגישות"; on "אין מסך כזה" it invented again. "אני רוצה שהוא ידע להסביר לי כל דבר לגבי המערכת ולא
יחרטט לי אם הוא לא יודע… להדריך אותי איך אני עושה כל דבר ואיפה אני יכול לראות כל דבר". Direction agreed
on 2.12: a separate user guide written for the assistant (not the PRD).
- **The guide** — `server/guide/user-guide.md`, Hebrew, 21 topics, each `# [id] title | audience | summary`:
  overview, leads, lead-card, meetings, tasks, calls-whatsapp, offers-contracts, payments, production,
  suppliers, operations, calendar, sales-tools, management, attendance, employees, candidates, rsvp,
  finance, settings, assistant. Screen and button names were taken from the client code.
- **`server/services/systemGuide.js`** — parses the file; audience → roles (managers see everything);
  `indexText(roles)` for the prompt, `read(ids, roles)` (≤ 4 topics), `toolDef(roles)`, `isHowTo(message)`.
- **`routes/chat.js`** — new tool `get_system_guide` for every user; the system prompt lists the topics the
  user may see and the rules: open the guide before any how / where / what-is answer, answer only from it
  with the names as written, never invent a screen or button, say "אני לא יודע איך עושים את זה במערכת"
  when the guide has no answer, and on "that does not exist" re-read instead of guessing. A message that
  looks like a how-to question (`isHowTo`) forces the guide tool on the first model turn (a forced tool
  call finishes with `stop`, so the loop now runs tool calls whenever there are any).
- **Maintenance rule:** a change to a screen or a feature updates its topic in `user-guide.md` in the same
  commit. What is not in the guide, the assistant does not know.
- Checked (8 cases, stubbed model): the forced first turn, topic list by role, the meetings page reaching
  the model with the real labels, a managers-only topic withheld from a sales user, data questions not
  forced. Not checked: answers of the real model, production. (Correction 7.12: the assistant runs on `gpt-6.2-sol` since Phase 167 — `FEATURE_UPGRADES` in `openaiClient.js`; the `gpt-4o-mini` in `chat.js` is only the fallback.)

### Phase 218 — Customer confirms the meeting already at booking ✅ Built 2026-12-06 (1.88.0) — message texts and button handling run with stubbed Green API + DB; not seen on a real phone
Oran (6.12): "אולי נעשה עוד משהו שהלקוח מאשר את הפגישה גם כשהוא מקבל את הוואצאפ, ואז את השניה ביום
לפני שגם הוא לוחץ, ואז באותו יום רק את התזכורת". Approved design + three decisions.

- **Booking message** — `meetingRsvpService.sendBookingMessage({ meetingId, phone, sentBy })`, called by
  `POST /calendar/meetings/:eventId/send-booking` (lead card, replaces the client-built text sent through
  `/whatsapp/send`) and by `chat.js bookMeetingForLead`. Text: "נקבעה לך פגישה…" + ICS link + buttons
  `meetbk_<id>_yes` "✅ מאשר/ת" / `meetbk_<id>_no` "❌ לא מתאים לי"; buttons call fails → two links
  (`/meetings/:token/confirm-date`, `/decline`). Sets `meetings.booking_msg_sent_at`.
- **Two separate states.** "מאשר/ת" sets only `meetings.date_confirmed_at` (timeline note "✅ הלקוח אישר את
  מועד הפגישה"); `customer_status` stays the arrival RSVP from the day-before message, so that message is
  still sent, the Google ✅ appears only then, and the host's 09:00 nudge still fires when the day-before
  message is unanswered (decision 2). "לא מתאים לי" = `customer_status='declined'` (host pinged at once);
  tick 1 no longer sends the day-before reminder to a meeting that is already declined.
- **Short notice** (decision 1): when the day-before reminder is already due at booking, one combined
  message (details + ICS + address / maps / parking) with the arrival buttons `meet_<id>_yes|no`; it claims
  `reminder_sent_at`. Callers pass `customerMessageFollows` to `bookLeadMeeting` so the reminder is not sent
  twice; if the follow-up send never happens the 15-minute tick still sends it.
- **No answer to the booking message** (decision 3): nothing more until the day before.
- Plain-text answers: with no reminder awaiting an answer, a short yes/no within 2 days of the booking
  message counts as date-confirm / decline.
- Lead card chip: ממתין לאישור המועד → אישר את המועד → (יום לפני) לא ענה לתזכורת → אישר הגעה / ביטל.
  Host day-before reminder says "אישר את המועד, עדיין לא אישר הגעה" where relevant.
- Reschedule resets both new columns. The postpone message ("הפגישה שלך נדחתה…") is unchanged — no buttons.
- Fix found on the way: the public-route regex in `index.js` let through only `ics|confirm`, so the
  `/decline` fallback link asked customers to log in. Now `ics|confirm|confirm-date|decline`.
- Email invites unchanged.
- **1.88.1 (7.12) fix.** Oran sent a photo: booking with two recipients ticked failed with "שליחת הוואטסאפ
  ללקוח נכשלה". The window passes the numbers comma-separated; `send-booking` normalised them into one
  long number. `sendBookingMessage` now takes `phones[]` and sends to each (3s apart; fails only when none
  went out). The lead card no longer leaves the window open when the send fails after the meeting was
  already created (a second press booked a duplicate meeting).

### Phase 219 — Security cheque (צ'ק ביטחון) reminder ✅ Built 2026-12-07 (1.89.0) — service run against a local Postgres with sample events (WhatsApp stubbed); popup seen in headless Chromium with mocked API; not seen on production
Oran (6.12): nothing reminded anyone about the security cheque (contract clause 4; the brief's "תיזכור
על צ'ק ביטחון" is a text field only). His spec: first a popup + reminder to whoever is responsible for the
event that a reminder is about to go to the event owner with the amount from the contract; the producer
approves / changes the amount and presses send; and a popup to the managers two days before the event when
no such message was sent and the cheque was not marked as received. Approved the mock-up on 7.12
("נשמע טוב תדחוף") without answering the three open questions, so the defaults went in: popup from **7 days**
before; **security cheque only** (no reserve cheque in the message); managers alerted only when **nothing was
sent** and not received (his original wording).

- `services/securityCheckService.js` + `routes/securityCheck.js` (`/api/security-check`: `GET /due`,
  `GET /lead/:id`, `POST /lead/:id/send`, `POST /lead/:id/received`). State: `security_check_reminders`
  (one row per lead, tied to the event date — a moved event starts over).
- Events: stage `contract_signed | deposit | production`, event date within 7 days, checklist item
  `security_check_received` not ticked, nothing sent yet.
- Responsible = `production_manager_id` → else `assigned_to` → else the managers (blocked users skipped).
- Amount = clause 4 of the latest **signed** contract (`texts.remainderAmtLabel`, else
  `calculated.remainingBalance`); no signed contract → `leads.full_payment_amount`; else empty.
- `SecurityCheckPopup.jsx` (on `<body>`, like the shift alert): amount input, editable text (follows the
  amount while the sentence is intact), phone picker when the lead has several, "שלח ללקוח" / "הצ'ק כבר
  התקבל" / "אחר כך" (hidden until tomorrow, per browser). Red variant for managers at ≤ 2 days.
- Send = WhatsApp through `waOutbound`, `messages` row, timeline note with the amount.
- New production-checklist item "התקבל צ'ק ביטחון" (before full payment); under it the sent line and
  "שלח תזכורת ללקוח" / "שלח שוב" (opens the same window by hand). Side effect: `eventReadiness` counts the
  item, so upcoming events show "צ'קליסט הפקה לא הושלם" until it is ticked.
- WhatsApp to staff (`runSecurityCheckTick`, every 30 min, 09:00–20:00, once per event): 🧾 to the
  responsible person at 7 days; 🚨 to every manager at 2 days.
- Open: reserve cheque (10%) in the message? alert managers also when a reminder was sent but the cheque
  never arrived?

### Phase 220 — ✕ on the security-cheque window ✅ Built 2026-12-07 (1.89.1) — seen in headless Chromium with a stubbed item
Oran (screenshot of the red window): "צריך שיהיה כפתור איקס להוריד את זה". `SecurityCheckPopup.jsx`: a ✕
button in the header corner. It does what "אחר כך" does — hides the window until tomorrow in this browser
(a window opened by hand simply closes); nothing is marked as sent or received. Guide updated.
Checked (6 Playwright checks): shown, tappable, closes, stays closed after a reload the same day.

### Phase 221 — The assistant hands over the business's documents from the knowledge base ✅ Built 2026-12-07 (1.89.2) — run with a stubbed model only
Oran (two screenshots): asked the assistant "תשלח לי את הרשיון עסק שלנו" → "לא יכול לשלוח את הרשיון העסק",
although "רשיון עסק" (with "כשמבקשים רשיון עסק") is an image in בסיס ידע לעוזר AI. Cause: the prompt
introduced the media list as illustrations to show "when it helps the answer (how to operate…)"; the
"send me a document" instruction existed only for uploaded files.
- `routes/chat.js`: the media section now says the list also holds photographed business documents, that the
  text after the colon says when to hand each over, and that a matching item must not be refused.
- Safety net — `server/services/assistantAttachments.js` `requestedAttachments(message, items)`: when the
  message asks to get / see / send something and names a knowledge item (all words of a 1–2 word title, or
  two words of a longer one; spelling folded: no י / ו, leading ה / ב / ל…), and the final answer carries
  no `[[media:]]` / `[[file:]]` tag, the server appends the tag itself.
- Checked: 10 phrasing cases of the matcher (licence in both spellings, insurance, kashrut, bank details,
  tax approval; four that must not match) and 4 route cases with a model that refuses. Not checked: the
  real model, production.

### Phase 222 — The assistant does not hand over a look-alike document ✅ Built 2026-12-07 (1.89.3) — matcher cases only; real model not seen
Oran (screenshot): asked "תשלח לי אישור ניהול חשבון" and got "הנה אישור ניהול חשבון:" with the item
"אישור ניכוי מס במקור ו…" (the tax-withholding certificate) — a different paper under the requested name.
- `routes/chat.js` media + files instructions: hand over an item only when it is the document asked for,
  not one with a similar name (bank-account confirmation ≠ bookkeeping approval ≠ withholding certificate);
  when it is not in the list say it is not in the knowledge base, optionally name the nearest item and ask;
  call the item by its own title.
- `assistantAttachments.js` (the Phase 221 safety net) tightened: generic words (אישור, תעודת, פרטי…) never
  decide a match on their own, and a request that continues a title word with a word the title does not
  have ("ניהול חשבון" vs "ניהול ספרים") is not matched.
- Checked: 13 phrasing cases. Not checked: the real model, production. The full title of his item was cut
  in the screenshot — if it reads "…ואישור ניהול חשבון", the item itself holds one image under a
  two-document title and has to be split in the knowledge base.

### Phase 223 — Incoming WhatsApp files that were stored as a bare name are fetched again ✅ Built 2026-12-07 (1.89.4)
Oran (screenshot of a lead's activity): an incoming WhatsApp message shows "📎 הערות להסכם.docx" as plain
text — "נשלחים קבצים מהוואצ אפ ואין לי אפשרות להוריד אותם". Cause: when the file could not be fetched at
the moment the message arrived (Green API had no download URL yet after 3 quick tries, or the download /
storage upload failed), `saveInboundMedia` stored only the file's name and never tried again.
- `server/services/waInboundMedia.js`: `fetchAndStore` asks Green `downloadFile` for the message again,
  saves the file on the lead (`files`) and rewrites the message body to the usual `[[FILE:id|name]]`
  marker, which the timeline and the WhatsApp screens already show with open / download / send. If the
  storage refuses the content type the bytes are stored as `application/octet-stream`.
- `retryLater` — called from both inbound paths (`routes/whatsapp.js` webhook, `whatsappPoller.js`) when the
  first fetch fails: 20 s, 2 min, 10 min. `sweep` — 2 min after boot and every hour: inbound messages of
  the last 14 days that are still a bare "📎 name".
- Checked (7 cases, Green / storage / DB stubbed): fixed message, right chat + message id, docx type,
  octet-stream fallback, a file Green no longer has is left alone, no double fetch.
- Not checked: real Green API — how long it keeps an incoming file is unknown from here, so old messages
  may stay without a file; why the first fetch of this docx failed is also unknown.

### Phase 224 — The assistant learns from a manager's corrections ✅ Built 2026-12-07 (1.90.0)
Oran (7.12): "הוא יכול ללמוד גם מדברים? כלומר אם אני אומר לא זה לא אישור ניהול חשבון אפשר שהוא ילמד
מדברים כאלה?" — until now the assistant kept nothing between conversations. He accepted both proposals:
only managers teach it, and nothing is saved without a confirmation card.
- Table `assistant_lessons` (text, created_by, created_at). Up to 80 rules, 400 characters each; the newest
  80 go into the assistant's prompt for every user as "דברים שלמדת מהמנהלים (כללים מחייבים)".
- Tool `propose_lesson` — offered only to admin / manager. The prompt tells the assistant: when the user
  corrects it or says "תזכור ש…", answer correctly first, then propose a short general rule. The tool
  returns a card "📌 לזכור מעכשיו?" with the rule; "אשר" runs `POST /api/chat/lessons` (added to the
  assistant's allow-list). Nothing is stored before that. Other users have no tool and are told that only
  a manager can teach permanent rules.
- Routes (managers only): `GET / POST /api/chat/lessons`, `PUT / DELETE /api/chat/lessons/:id`. The same
  rule twice is stored once.
- Settings → new block "📌 דברים שהעוזר למד" (`AssistantLessons` in `AdminPage.jsx`), under the knowledge
  base: list with who taught it and when, add by hand, edit, delete.
- Not built: an "edit" button on the card itself — a rule is edited in settings, or the card is cancelled
  and the rule rephrased.
- Checked: 11 server cases with a stubbed model (card shown and nothing saved; confirm saves; duplicate;
  employee gets 403; rule reaches another user's prompt; edit; delete) and 4 browser checks of the settings
  block. Not checked: whether the real model proposes a rule on a correction, production.

### Phase 225 — Contract: continue from the last contract straight in the preview ✅ Built 2026-12-07 (1.91.0)
Oran (7.12): "כשאני לוחץ על חוזה אני רוצה גם את האפשרות להמשיך מהחוזה האחרון - הכפתור יקרא - המשך מחוזה
אחרון בתצוגה מקדימה - כשבלחיצה עליו זה יקח אותי לחלק של התצוגה המקדימה עם העוזר האישי מהחוזה האחרון
שנשלח - רק במידה והיה כזה".
- `ContractModal` (LeadCard.jsx), first screen ("לייבא פרטים ממסמך קודם?"): a new button "המשך מחוזה אחרון
  בתצוגה מקדימה", shown only when the lead has a saved contract (`GET /leads/:id/contracts/latest`). The
  three existing buttons are unchanged.
- `continueFromLastContract()` loads the contract exactly as saved — fields, cost rows, every edited text,
  type, language (an English contract stays English) — and jumps to the preview step, where the contract
  assistant is. No import / language / "how to prepare" questions. Sending from there creates a new
  contract; the old one is not touched.
- "Last contract" = the lead's most recent saved contract, sent for signature or downloaded without
  sending — the table does not tell the two apart.
- Checked (7 Playwright checks, phone size, stubbed data): button shown with a previous contract and
  hidden without one; click lands on the preview with that contract's details; no questions on the way.

### Phase 226 — Assistant errors say why they failed ✅ Built 2026-12-07 (1.91.1)
Oran (screenshot, 19:14): the contract assistant answered a request with "העוזר לא זמין כרגע, נסה שוב" —
"מה זה?". That sentence was the answer to every failure, so the cause could not be told. The most likely
cause here: version 1.91.0 was pushed a few minutes earlier and the server was restarting for the deploy
when the request arrived (not confirmed — production logs are not visible from here).
- `server/utils/aiError.js` `aiError(err)` → a message that names the cause: OpenAI quota used up, rate
  limit, no answer in time, bad key, OpenAI down, document + conversation too long, or "error (status)".
  Used by the contract and price-offer assistants and builders (`routes/contracts.js`, `routes/priceOffer.js`).
- Client (`ContractAssistant.jsx`, `OfferBuilder.jsx`): no response from the server at all → "אין תשובה
  מהשרת. בדוק את החיבור לאינטרנט ונסה שוב"; a response without a message → the status code is shown.
- `express.json` limit raised from the default 100 KB to 5 MB, with a JSON 413 answer — a long document
  with its conversation could be refused before reaching the route. (A default contract is ~10 KB, so this
  was probably not the cause here.)
- Checked: the seven error kinds map to the right sentence; client builds. Not checked: production.

### Phase 227 — Event guest check-in by NFC ✅ Built 2026-12-07 (1.92.0)
Oran: "אני רוצה לעשות פיצ'ר לאישורי הגעה שהמשתמשים סורקים את ה-NFC ואז זה לוקח למסך שאומר להכניס שם מלא
ומספר טלפון. אם יש רשימת מוזמנים שהועלתה לאירוע אז זה בודק בה, ואם אין הוא פשוט כותב את האדם ומכניס
לסיכום של התאריך הזה באישורי הגעה את רשימת האנשים עם הטלפונים שלהם. ושזה ייקח אותם למסך יפה בסטייל
של הנוכחות." He saw screenshots of the guest screen and of the summary and approved ("תדחוף").
- One link for every sticker: `https://www.proevent.co.il/checkin` — a PUBLIC page (`CheckinPage.jsx`), dark
  brand look of the clock screen (Phase 168). Full name + phone → "הגעתי" → a confirmation screen.
- `server/routes/checkin.js`; table `rsvp_checkins` (event_day, name, phone, campaign_id, guest_id,
  list_existed; UNIQUE(event_day, phone)); `rsvp_guests.arrived_at`.
- Event day = today's date in Israel minus 6 hours (arrivals until 06:00 belong to the evening before).
  The campaigns whose `event_date` is that day are "tonight's event":
  - the phone is on one of their guest lists → `arrived_at` set on the guest, check-in linked → "מצאנו אתכם ברשימת המוזמנים";
  - lists exist but the phone is not on them → recorded anyway, the guest is told to see the staff;
  - no list that day → recorded.
  A second tap by the same phone on the same day adds nothing. The greeting uses the name the guest
  typed, never a name taken from the list (so a phone number cannot be used to look names up).
- Public endpoints: `GET /api/checkin/info` (the event's name, only when exactly one campaign is dated
  today), `POST /api/checkin`. Limit 400 posts per IP per 15 minutes (a whole event shares the venue Wi-Fi).
- Staff (login required): `GET /api/checkin/days`, `GET /api/checkin/day/:day`. In אישורי הגעה a new card
  "צ'ק-אין בכניסה" (`CheckinSummary.jsx`): the sticker link with a copy button, one row per event day,
  a day opens the people with phones, arrival time, "ברשימה / לא ברשימה" and a CSV download. In a
  campaign, a guest who checked in shows "הגיע/ה <time>".
- Checked: the server against a scratch database (no list / on list in both phone formats / not on list /
  repeat / bad input / staff lists refuse without login) and headless phone-size screenshots of the
  flows. NOT checked: a real phone with a real sticker, production.
- Known limits: with two events on the same day and no guest lists, check-ins are filed under the date
  only; anyone holding the link can register (same as a paper list at the door).

### Phase 228 — Manager notes shown on the production screen again ✅ Built 2026-12-08 (1.92.1)
Oran (8.12): "בהפקה נעלם המודול של הערות מנהל או שאני לא יודע איפה הוא נמצא". Nothing was deleted: since
the production screen became the card's first tab in הפקה (Phase 154), `ManagerNotes` stayed only under the
"פרטים ופעילות" tab, so it was no longer seen where events are produced.
- `ProductionScreen.jsx` got a `managerNotesSlot`, rendered between "בריף אירוע" and "קבצים"; `LeadCard.jsx`
  passes `<ManagerNotes leadId />` there. The window under "פרטים ופעילות" stays as it was. Same rules as
  before: phones only, PIN / 8-hour code.
- Guide updated. Checked (3 Playwright checks, phone size, stubbed data): the card opens on the production
  screen and "הערות מנהל" is on it. Not checked: production.

### Phase 229 — Task boards on a computer: clear sideways and up/down scrolling ✅ Built 2026-12-08 (1.93.0)
Oran (8.12): "כשנכנסים למשימות שלי במחשב אני רוצה שתהיה אפשרות לגלילה ימינה שמאלה ולמעלה למטה בצורה מובנת
מבחינת הui". On a computer the board ("הלוח שלי") was a row of columns as tall as their content: the
sideways scrollbar sat below the longest column, out of view, and nothing showed that more columns exist.
- `TaskHubPage.jsx`, ≥ 1024 px only (`useWide`): `BoardRow` takes the height left between the tabs and the
  bottom bar, so the page itself no longer scrolls; the sideways scrollbar is always in view (thin, violet);
  round arrow buttons appear on an edge while there are more columns to that side and scroll ~70 % of the
  board. `Column`: the header stays, the tasks scroll up / down inside the column, and "▾ עוד למטה" shows at
  its bottom while tasks are hidden below (click scrolls it).
- The same components serve "לוח הפקה", so it behaves the same on a computer. Phone: unchanged.
- Checked (11 Playwright checks, 1280×800 + phone, stubbed data): page does not scroll, scrollbar above the
  bottom bar, arrows appear / disappear at the ends, a long column scrolls inside itself with its header in
  place, phone as before. Not checked: production, other screen sizes.

### Phase 230 — The AI mail check runs every hour ✅ Built 2026-12-08 (1.93.1)
Oran: a free-text inquiry (StageOne, 8.12 11:58) was not in the leads — the check (Phase 201) ran once a
day at 07:00 and the email came after it. He asked what hourly would cost (the same: each email goes to
the model once, `email_ai_checks`) and said to make it hourly. `emailLeadCheck.tick`: the claim is per
clock hour (`email_ai_check_last_day` now holds "YYYY-MM-DD HH"), no 07:00 gate, an in-process `running`
flag so a long run is not joined by the next hour's. Lookback stays 48h. Not tried against production
before the push — the first run after the deploy is the check.

### Phase 231 — Leads filter: unopened new leads and unread messages ✅ Built 2026-12-08 (1.94.0)
Oran (8.12): "אני רוצה שבלידים יהיה אפשר לסנן גם לפי לידים חדשים שעוד לא פתחנו והודעות חדשות שעוד לא פתחנו".
- `FilterPanel.jsx`: a new first group "מחכים לטיפול" with two toggles — "לידים חדשים שלא נפתחו" (shown in
  the new / in-process section only) and "הודעות חדשות שלא נקראו". `LeadsPage.jsx`: filter state gained
  `unopened` / `unread`; unopened = the blue-dot rule (`!first_opened_at` and stage new / new_no_answer),
  unread = `unread_count > 0` (the red number). Both chosen → a lead that is either; with the other filters
  (assignee, status, event date) it is "and". Each has its own chip with ✕.
- As with every filter in that section, choosing one shows new and in-process leads together, so unread
  messages of leads already in process are found too.
- The panel grew, and on a phone its "סנן" button ran under the bottom bar: the panel now scrolls inside
  itself (max 58 % of the screen height) with the button fixed at its bottom.
- Checked (5 Playwright checks, phone size, stubbed leads): each filter alone, both together, panel button
  reachable. Not checked: production.

### Phase 232 — Leads filter panel always ends above the bottom bar ✅ Built 2026-12-08 (1.94.1)
Follow-up to Phase 231, found in my own screenshot before Oran saw it: with the fixed 58 % height the
panel's "סנן" button still ended under the bottom bar on a phone. `FilterPanel.jsx` now measures the space
left between its top and the bottom bar and uses that as its height (re-measured on resize / scroll).
Checked: the button's bottom is above the bar without scrolling the page (692 ≤ 721 px on a Pixel 7 size),
and the five filter checks still pass.

### Phase 233 — עובדים: the documents download from a real link ✅ Built 2026-12-03, on main 2026-12-08 (1.95.0; was 1.72.9 / Phase 198 on the branch) — the ticket route was run with Chromium on a sample (inline and attachment); client builds, eslint clean; not seen on a phone
Oran, after trying 1.72.8: "את ההסכם תעשה שיהיה אפשר להוריד וגם את ה-101". The PDF was fetched with the
login token and given to the browser as an in-memory blob; on phones the download from such a link is
unreliable, and the buttons appeared only after a first "פתיחת המסמך".
- `routes/employeeFile.js`, mounted at `/api/employee-file` outside the login wall: `GET /:which?t=<ticket>
  [&dl=1]` → the PDF, `inline` or `attachment`. The ticket is a JWT (scope 'employee-file', one employee,
  one document, 5 minutes), issued by `POST /api/my-onboarding/file-link` (needs the password pass) and
  `POST /api/employees/:id/file-link` (managers). An expired ticket shows a short Hebrew page.
- `EmployeeDocButtons.jsx`: הצגה and הורדה are shown from the start. Download = `location.assign(link&dl=1)`;
  view = a tab opened at the click and then pointed at the link. Self mode: the first click asks for the
  password and then carries on with the same action. The older `GET …/pdf/:which` routes stay but the
  screens no longer call them.
- The manager can download the contract from the contract window too — before the signature as an
  unsigned draft (`contractPdf(e, { allowDraft: true })`: built from the current terms and edits, empty
  date and signature lines, file name says "טיוטה לא חתומה").
- Trade-off, stated: for five minutes the link works without a login for whoever holds it.

### Phase 162 — The pencil on every task ✅ Built 2026-12-01 (1.60.0)
Oran, after Phase 161: "כן שיהיה על כל משימה". The same `TaskEditBox` (GET/PUT `/api/my-tasks/:kind/:id`) now
opens from: `HubCard` in ניהול משימות (modes mine / given — הלוח שלי, היום שלי, לוח הפקה; not on "לאישור שלי"
or a manager's read-only look), `TaskRow` in הפעילות שלי (`editable`), and the open rows of
`candidates/CandidateTasks.jsx`. Not touched: `/tasks` (TasksPage) and the lead card already have their own
edit; faults are edited in תפעול. Client only — build checked, not tried in the real UI.

### Phase 161 — Pencil in the overdue-tasks window: edit every field of a task ✅ Built 2026-12-01 (1.59.0) — not tried on production data
Oran: the tasks that pop up at the top should also have a pencil button that lets him edit all the task's
parameters. Read as the "משימות באיחור" window (`OverdueTasksModal`, opened by itself and from the red
header badge).
- **Server** (`routes/myTasks.js`): `GET /api/my-tasks/:kind/:id` returns the edit form's fields and
  `PUT /api/my-tasks/:kind/:id` saves them — kinds `lead | op | maintenance | hub` (hub goes to
  `taskHub.readHubForEdit / editHub`). Same permission as the other actions (assignee, giver, manager; a
  personal hub task only its owner).
  - lead: title, due_at, assignee_ids, remind_via. op: title, description, priority, due_date, assignee_ids.
    maintenance: name, interval_days, next_due, assignee_ids. hub: title, notes, category, due_date,
    due_time, holder, requires_approval (the giver only).
  - A changed date re-arms the reminder / nudge. A date moved **later** adds 1 to `postpone_count` (and, on a
    lead task, the ⏭ timeline note) — so the pencil is not a way around the postponement count. An edit that
    does not move the date later counts nothing.
  - A hub task handed to someone else by the edit → WhatsApp to the new holder. A personal task stays its
    owner's and `personal`.
- **Client**: `TaskEditBox` + an `editable` prop on `TaskRow` (`components/TaskItems.jsx`); only
  `OverdueTasksModal` passes it — הפעילות שלי and the other users of `TaskRow` are unchanged. After a save
  the window reloads; a task that is no longer late leaves it.
- **Tested**: client build; GET/PUT for the four kinds against pglite (permissions, extras, re-arm,
  postponement count, private task). Not on production data.
- Not done (offer to Oran): the same pencil on the cards of ניהול משימות and in הפעילות שלי.

### Phase 159 — Hub tasks: an hour + reminder; tasks by voice through the AI assistant ✅ Built 2026-12-01 (1.57.0) — assistant flow not run against the real model
Oran (screenshot of the "משימה חדשה" window): no way to set an hour. And: add tasks by a voice message to
the AI assistant, taking the idea from wiwi-personal-assistant — for now through the in-app assistant,
WhatsApp is the next step.
- **Hour**: `hub_tasks.due_time TIME` (Israel), `remind_sent_at`. `POST /api/task-hub/tasks` takes
  `due_time` ('HH:MM'); an hour without a date means today. The normalised row gets `due_time` and a real
  `due` instant; `overdue` is true once the hour has passed (before: only the day after). Postpone takes an
  optional `due_time` ('HH:MM' sets, '' clears, absent keeps) and re-arms the reminder.
- **Reminder**: `router.remindDue` (taskHub.js), every minute from `index.js` — one WhatsApp to the assignee
  when the hour arrives ("⏰ תזכורת: … — HH:MM"), claimed by an atomic UPDATE, not for tasks more than 12
  hours past.
- **UI** (`TaskHubPage.jsx`): the add window has תאריך + שעה; the due pill shows the hour; the postpone box
  of a hub task has an hour field.
- **Assistant** (`routes/chat.js`): new tool `propose_hub_task` (title, assign_to_name, category, due_date,
  due_time, is_private, requires_approval, notes) for any task that is not on a lead; `propose_task` stays
  for lead tasks. An unknown or ambiguous name returns the staff list so the model can fix a transcription
  slip or ask. The proposal (`kind: 'hub_task'`) is confirmed in `HubTaskActionCard` (AIChat.jsx) and
  `POST /api/chat/actions` creates it through `taskHub.createHubTask` — the same code as the add window.
  Several tasks in one message = one tool call and one card each.
- **Voice** (`AIChat.jsx`): a mic button beside the input (`useVoiceToText` → `/api/ai/transcribe`); the
  transcript is sent as a normal message.
- **From wiwi**: voice → transcript → the agent's task tool, deadline date vs hour, several tasks in one
  message. **Not taken**: wiwi's act-first-then-undo — the CRM assistant only proposes and the user
  confirms in a card (kept, because a wrongly heard name would send a WhatsApp to the wrong employee).
  Open question for Oran: create own tasks immediately without the card?
- **Tested**: client build; pglite run of the hour logic (create, overdue, reminder once, postpone
  keep/set/clear) and of the chat action path. The tool calling itself was not run against the model.
- **Next**: the same through WhatsApp voice messages.

### Phase 160 — Meeting recordings: record a whole meeting, transcript, the important details ✅ Built 2026-12-01 (1.58.0) — stage 1 of 2
Oran (30.11): in sales and in production he wants to record the meeting, transcribe it and take the
important things from it — dates, prices, specific special offers, number of people. A meeting is about
an hour, about 10 a week. He asked how such a long recording can be made, whether it works with the
screen off, and suggested the dialer app. Answer given and accepted ("תבצע"): the server takes the
recording in parts from any recorder; stage 1 is the server + recording from the CRM in the browser
(screen on); stage 2 is recording from the dialer app (screen off) against the same routes.
- **Why parts.** One hour in one upload does not fit (25 MB limit on our route and at OpenAI), and a
  browser keeps a recording in memory until it is stopped. The recorder restarts `MediaRecorder` every
  4 minutes on the same microphone stream; every part is a complete file (~1 MB at 32 kbps), uploaded
  when ready and retried until it gets through (`context/MeetingRecContext.jsx`). A screen wake lock keeps
  the phone's screen on; leaving the page asks for confirmation. The recorder sits above the routes, so
  moving around the CRM does not stop it; `MeetingRecBar` (fixed, bottom) shows the clock and "סיים".
- **Server** (`services/meetingRecordings.js`, `routes/meetings.js`, tables `meeting_recordings`,
  `meeting_recording_chunks`): a part is stored and transcribed on arrival (`MEETING_TRANSCRIBE_MODEL`,
  default `gpt-transcribe`, falls back to `whisper-1`; Hebrew, with the venue's vocabulary and the end of
  the previous part as the prompt; usage feature `meeting-recording`). `finish` → parts not transcribed
  yet get two more tries from storage → transcripts joined by `seq` → summary (`MEETING_SUMMARY_MODEL` →
  `CONTRACT_ASSISTANT_MODEL` → gpt-4.1, usage `meeting-summary`): summary, dates, guests, prices,
  special_offers, promised, event_details, open_questions, next_steps + `fields` (event_date_text,
  event_time, event_end_time, guest_count, event_type, budget — only when clearly said).
  A `lead_interactions` row of type `meeting` (source `meeting-recording`) carries the summary; a
  production meeting's transcript is also appended once to `event_briefs.data.meeting_notes`.
  `sweep()` every 5 minutes: a recording with no new part for 20 minutes is summarised from what arrived.
- **Screen** (`MeetingsBlock.jsx`): section "הקלטת פגישה" in the lead card's info tab (before פעילות; kind
  = production for deposit / production / completed, else sales) and a card in the production screen.
  A recorded meeting opens full-screen: status, "פרטים לעדכון בכרטיס" (each field written only with its
  own button, through `PATCH /api/leads/:id`; the date is shown, not written), the summary by section, the
  full transcript, and the audio part by part.
- **Retention**: same rule as call recordings — audio deleted 30 days after the lead was lost / 60 days
  after the event was completed, text kept (`runRetention`, daily). Listening for everyone, download for
  managers.
- **Cost** (checked 30.11): `gpt-transcribe` $0.0045 / minute (added to the price table) ≈ $0.27 per
  hour; with the summary about $15 a month for 10 one-hour meetings a week; audio ~14 MB per hour.
Checked: 35 checks on a scratch Postgres with stubbed model and storage (parts on arrival, duplicate part,
join order, summary cleaning, timeline entry, brief notes once, retry from storage, fallback model, nothing
arrived, try again, stale recording, retention, audio links); in headless Chrome with a fake microphone,
three consecutive parts each start with a WebM header (each is a complete file); client build.
Not checked: the real model (whether `gpt-transcribe` is open to this API key — the fallback covers it),
a real one-hour recording on a phone, iPhone Safari, and how the bar looks on the phone.
**Stage 2 (not built):** recording in the dialer app (`oranwv/proevent-dialer`, Expo) with background
recording, against the same routes with `source: 'app'`; needs a new native build (not an OTA update).

### Phase 154 — Production screen + event brief as a document + wider assistant ✅ Built 2026-11-30 (1.52.0)
Oran (30.11): "כל עניין כרטיס ההפקה לא מופיע טוב וגם עניין הבריף" — once a card moves to production it
should open on a production screen with: the uploaded files, an AI summary of all the conversations with
the highlights that matter for the event, the event's menus with notes under each, the production
checklist and a checklist for the production call, and the event brief with an assistant that fills it
from the whole card and the call summaries, can be talked to by voice, and asks what is missing; and a
brief that looks much better, prints, and has no fields that hide long text. He saw a 3-screen mock-up
and said "תבנה הכל יחד". The three questions asked with the mock-up were not answered, so the mock-up's
defaults were built: section order as drawn, 10 call-checklist topics, proposals wait for approval.
- **Production tab** (`ProductionScreen.jsx`, first tab of `LeadCard` for stages deposit / production /
  completed). The card opens on it when the stage is `production`, or in הפקה mode for all three stages
  (once per opened card). The other tabs are unchanged; with the extra tab the tab row scrolls sideways
  for these stages. Blocks: header (days to event, guests, אחראי הפקה, balance), דגשים מהשיחות, תפריטי
  האירוע, צ'ק ליסט הפקה (the existing `ProductionChecklist`), צ'ק ליסט לשיחת ההפקה, בריף אירוע (filled x of
  y, missing sections, open / PDF), קבצים (the existing `FilesSection`), and rows that jump to the info
  tab (סידור עבודה with filled / needed / held places, ספקים, תשלומים, כרטיס המכירה).
- **Highlights** (`services/productionHighlights.js`, table `production_highlights`, one row per lead):
  sources = completed system calls (transcript, else summary), `lead_interactions` of type note / meeting /
  call / email (the automatic call-summary interactions are skipped), WhatsApp `messages` grouped by day
  (last 400), `leads.notes` / `production_notes`; newest kept when over 70k characters. Model
  `HIGHLIGHTS_MODEL` → `BRIEF_ASSISTANT_MODEL` → `CONTRACT_ASSISTANT_MODEL` → gpt-4.1, usage feature
  `production-highlights`. Output: 5 groups (הובטח ללקוח, אוכל ושתייה, מהלך האירוע, חלל ציוד וספקים, לשים לב),
  up to 7 lines each, each line with the label of its source ("שיחה 12/11"). Built by itself the first
  time the screen is opened; `stale` (a count + length fingerprint) shows "נוספו שיחות" until refreshed.
- **Menus**: name from the brief, else the contract. Notes are the brief keys `chef_menu_notes` /
  `bar_menu_notes`, saved with a jsonb merge so an open brief elsewhere is not overwritten; printed in the PDF.
- **Call checklist**: its own table `production_call_checklist` (so the 8-item `production_checklist`
  and every count built on it are untouched). 10 items in `routes/productionScreen.js`; `known` = the brief
  or the card already has something about the topic.
- **Brief as a document** (`EventBriefModal.jsx`): same keys, same 11 sections, same supplier blocks;
  fields are text that grows with its content (`Grow`), label in line or above. No data migration.
- **Assistant** — `POST /event-brief/assistant`; `proposeFill` now takes `message` and `sources`. Runs by
  itself the first time a brief is opened (`data._ai_first_at`). The proposal is kept in `data._ai`
  (`changes`, `summary`, `missing`) and shown under each field until ✓ / ✕; "אשר הכל" skips `replace`
  proposals; "חזור" restores the brief from before the last approval. Voice: `useVoiceToText`, the
  transcript is sent as the message. `_ai` / `_ai_first_at` do not count as a filled brief
  (`eventReadiness`, `taskHub`). The 149 route `ai-fill` is kept.
- **PDF**: two columns, header rule, the payment section on top in a red frame (not numbered), hours
  shown left to right.
Checked: 37 checks on a scratch Postgres with a stubbed model (overview, highlights mapping and staleness,
call checklist, menu-notes merge, assistant sources and modes, readiness expression, PDF route with real
Chromium); the production screen and the brief rendered in headless Chromium at phone width with a mocked
API. Not run against the live DB or the real model — the highlights and the assistant's answers need a
first real try by Oran; voice was not tried.

### Phase 153 — "שיחה חוזרת": header badge + WhatsApp to the other sales users ✅ Built 2026-11-18, merged to main 2026-11-30 (1.51.0)
Oran, right after Phase 101 (18.11): "אני רוצה שזה גם ישלח לוואצאפ וגם שזה יופיע למעלה לפני החלון של המשימות —
כלומר מימין לחלון של המשימות". Built on branch `callback-wa-badge` as "Phase 102 / 1.26.0"; merged 30.11
with only the parts main did not have yet (Oran: "אל תכפיל — תכניס רק את מה שחסר").
- **Header badge** (`CallbackBadge.jsx`, in `App.jsx` before the overdue-tasks badge, i.e. to its
  right): teal "📞 2 שיחות חוזרות" (no time — Oran); turns red and blinks from 5 minutes before a callback
  until it is handled. Click → list of my open callbacks by time (lead name opens the card, התקשר,
  ✓ דיברנו; rendered on `<body>` like the other header windows). Fed by `GET /api/callbacks/mine`,
  refreshed every minute and on every create / move / close (`crm-callbacks` window event).
- **WhatsApp to the assignee — unchanged.** A callback is still created with `remind_via = 'whatsapp'`
  and gets the generic task reminder at its time (`reminderService`). The branch's separate
  "5 minutes before" message and its `remind_via = 'app'` / skip-callbacks change were NOT merged, so
  nothing is sent twice.
- **WhatsApp to the other sales users — new** (`runCallbackReminders` in `routes/callbacks.js`, every
  minute, through the task-nudge queue — one message every few seconds, never to a blocked user):
  10 minutes after the time, if the callback is still open: "📞 X עוד לא חזר/ה ל… מי שפנוי — לחזור
  ללקוח" + note, customer phone, link to the lead. Sent once per time (`tasks.callback_escalated_at`,
  new column); a new time (snooze / שעה אחרת) re-arms it.
- Checked at merge: `node --check` on the server files, client build. The branch's own tests (scratch
  Postgres, 18.11) covered its full version; the reduced WhatsApp part was not re-run against a DB.

### Phase 152 — סידור עבודה: named workers ("one of them is Alef", "security: close Stav") ✅ Built 2026-11-29, merged to main 2026-11-30 (1.50.0) — built as "Phase 149 / 1.48.0" on branch `phase-149-named-workers`
Oran (29.11): wants to name specific people in the free-text request — "I need three waiters, one of them
is Alef; security guard: close Stav" — and if the assistant is not sure who they are, it should ask from
the suppliers and verify.
- `parseRequest`: the model returns `people` (names as written) per slot; `resolveName` matches them
  against the suppliers in code: one match in the role → attached (full name shown in the plan, so it is
  verified before sending); several → `picks` (kind `ambiguous`), the manager chooses; found only in
  another category → `picks` (kind `other`, category shown); not found → warning. A slot with a role/name
  but no hours is kept with empty hours + a warning (approve refuses until filled).
- Editor: name chips under every slot row (× removes), "+ עובד מסוים" picks from the suppliers by hand,
  pick cards for unsure names. The plan's first line lists who gets a personal message; per role it says
  how many places stay open for the waves (or that all places are held).
- `approve`: slot rows carry `people` (supplier ids). Each named worker gets a personal offer at once,
  whatever his rank ("רוצים אותך… שמרנו לך את המקום", buttons מאשר / לא מתאים) and one place in the slot
  is held for him: `shift_offers.reserved_slot_id` (+ wave 'P'). `getSlots` returns `held`; the waves,
  the first-come lock (`take`), "role is full" and the public link page all count held places as taken
  for everyone else. Removing a name from a row releases the hold.
- Named worker says no → `alertManagers` ("<name> לא יכול/ה": red popup + WhatsApp to the managers and the
  production manager), the place opens and goes to the ranks the round already reached.
- Named worker doesn't answer (Oran, 30.11: "put a nudnik there, more nagging as time passes"): the place
  STAYS held; the managers are nagged (`alertManagers` kind `waiting`: popup + WhatsApp) after 5h, again
  after 5h more, then 3h, 2h and every hour (`NAG_GAPS_HOURS`, `shift_offers.nag_count / nag_at`, sent from
  `runShiftTick`, not at night). A new nag replaces the previous popup; it stops when the worker answers
  or a manager releases the place: "שחרר את המקום" in the popup, tapping the ⏳ name on the board, or
  removing the name in the editor (`releaseHold`, `POST /api/shifts/offers/:id/release`) — the place then
  goes to the ranks the round already reached and the worker's own offer stays open as a regular one.
Tested on a local Postgres with a stubbed model (resolve: single / ambiguous / other category / unknown;
held place vs. first-come; text "כן"; decline → alert + reopen) and the screens in headless Chromium.

### Phase 151 — אסמכתא לתשלום + בקשה לחשבונית מס קבלה ✅ Built 2026-11-29 (1.49.0, pushed 2026-11-30) — SQL flow tested on a scratch Postgres; not yet tried live with real WhatsApp
Oran's spec (29.11, in chat; mock-up approved): whenever a deposit or the full payment is marked as received,
ask for a payment proof (אסמכתא) or "אין אסמכתא", record who did it, keep the proof in the lead's files, and
automatically raise a request for a חשבונית מס קבלה to the managers with all the details.
His decisions: all four triggers (stage "התקבלה מקדמה", stage "אירוע הסתיים והתקבל תשלום", the checkboxes
"מקדמה התקבלה" / "תשלום מלא התקבל") · amount, date and payment method are mandatory · several proof files
allowed · "אין אסמכתא" needs a reason · the request goes to ALL managers and admins, in a list/badge and by
WhatsApp, and is created also when there is no proof · it REPLACES the amber "תשלומים בלי קבלה" badge, and the
signals that were open move over marked "ללא אסמכתא" · it closes by itself when a חשבונית מס קבלה is issued from
the CRM · if the lead card / signed contract lacks a name for the invoice or a ח.פ / ע.מ / ת.ז, the customer
gets a WhatsApp at once with a link to a short form; the answers fill the lead card and update the request ·
reminders: after a day, at most 2, at the hour of the first message.
- **Data** (`server/index.js`): `payment_signals` is now the request — new columns `method_code` (GreenInvoice
  payment type), `proof_file_ids INT[]`, `no_proof`, `no_proof_reason`, `details_token`, `details_sent_at`,
  `details_reminders`, `details_last_reminder_at`, `details_filled_at`; new status `draft`.
  `leads.invoice_name`, `invoice_tax_id`, `invoice_entity` (private | company). One-time-safe UPDATE marks the
  pre-147 open signals `no_proof` with the reason "סומן לפני שנוספה דרישת האסמכתא".
- **Flow** (`services/paymentSignals.js`): the card stores the proof first — `POST /api/payment-signals/mark`
  (multipart; files go into the lead's files as `אסמכתא-<מקדמה|תשלום מלא>-<name>`, `uploaded_by` = the user) →
  a `draft` row. Saving the lead (`PATCH /api/leads/:id` → `onLeadUpdated`) turns the draft into an open
  request; a marking with no draft (old cached client, another path) still opens one, marked
  "ללא אסמכתא · סומן בלי חלון האסמכתא". One request per lead and kind (`existingKinds`), so moving the stage and
  later ticking the checkbox asks once. Then `afterOpened`: customer first (if details are missing), managers second.
- **Managers**: WhatsApp to every non-blocked user with role manager / admin (`role` or `roles`): lead, kind,
  amount, date, method, who marked, proof (N files / ללא אסמכתא + reason), invoice details, link `/?lead=ID`.
  Header badge "🧾 N בקשות לחשבונית" (managers + finance) → `PaymentSignalsModal` list with the same details;
  the lead card banner shows them too, proof files open in the viewer, button "הפק חשבונית מס קבלה" opens the
  invoice window prefilled (type 320, amount, payment date, payment method, `signalId`).
- **Closing** (`routes/greeninvoice.js` → `closeForDocument`): when a type-320 document is actually issued
  (directly or on approval of a pending one) — the request it was made from, else the open one with the same
  amount, else the oldest. "לא רלוונטי" still closes by hand. The old 15-minute receipt-count scan was removed.
- **Customer details**: "complete" = (`leads.invoice_name` or the signed contract's orderer name) AND
  (`leads.invoice_tax_id` or the contract's signer ID). Missing → WhatsApp from the business number with
  `/i/<token>` (public page `InvoiceDetailsPage`, API `GET/POST /api/public/invoice-details/:token`): פרטי /
  חברה-עוסק, name, 9-digit number. Submit → the three lead columns, a timeline note, all the lead's requests
  marked filled. One ask per lead per 3 days. Invoice name / tax id now feed `buildDocPayload`, the invoice
  window and the pending-document view ahead of the contract values.
- **Reminders** (`runDetailReminders`, every 5 min): sent+24h and sent+48h (same hour as the first message),
  max 2, at least 20h apart; stops when details exist; after the second + a day the request shows "הלקוח לא מילא".
- **Also fixed**: the old list's row click called itself forever (local `openLead` shadowed the import).
- **Not done / to watch**: no manual editing of the invoice fields in the lead card (they are filled by the
  form or typed in the invoice window); a legacy lead whose deposit was handled before this phase will be asked
  for a proof if its checkbox is ticked now.

### Phase 149 — Event brief v2: sections, production-meeting notes, assistant fill, server PDF ✅ Built 2026-11-30 (1.48.0)
Oran (20.10, approved 30.11 after two mock-ups): the brief's PDF "doesn't look good and is cut" (it was the
form's own HTML printed by the phone browser), and he sent a PDF he wants it to look like ("כלי הפקה").
He asked: keep לו"ז הקמות and לו"ז אירוע apart; a place at the top to write during the production meeting;
keep every existing technical field; delete nothing that is written in existing briefs; and (30.11) record
in the production screen and have the assistant fill the brief, like the contract assistant.
- **No data migration.** `event_briefs.data` keeps every pre-149 key with its content; the screen only
  groups the fields into 11 collapsible sections (`Section` in `EventBriefModal.jsx`) and adds new keys:
  `meeting_notes`, `payment_note`, `setup_rows` / `event_rows` (`[{id,time,text}]`), `team_notes`,
  `space_inner` / `space_outer` / `space_buffet`, `kitchen_notes`, `bar_notes`, `lighting`, `music`,
  `tasks` (`[{id,text,done}]`). The old free-text `setup_schedule` / `event_schedule` stay as a text box
  under the rows; `cocktails` became a text area (same key).
- Sections: 1 פרטי האירוע · 2 גביית תשלום · 3 לו"ז הקמות · 4 לו"ז אירוע · 5 צוות האירוע (the existing
  supplier blocks, unchanged, + `team_notes`) · 6 סקיצה והעמדת החלל · 7 תפריט אוכל · 8 תפריט בר ·
  9 תאורה ומוזיקה · 10 משימות למנהל האירוע (+ הערות על האירוע) · 11 לוגיסטיקה וציוד (+ wedding fields).
- `GET /api/leads/:id/event-brief` `auto` additions: `event_name`, `event_manager` (the אחראי הפקה),
  `balance` (same rule as the lead card's "יתרה לתשלום": `remaining_balance_override`, else contract total −
  deposit) and `full_payment_confirmed`. `auto.event_date` is now `dd/mm/yyyy` (it used to be a cut
  `String(Date)` when the lead had no `event_date_text`). The payment status is read-only in the brief —
  the payment is still marked in the lead card.
- **תיעוד פגישת הפקה** (`meeting_notes`): fixed-height box that scrolls inside, autosaved, never printed.
  "הקלט" (`useVoiceToText`, same transcription as the offer builder) appends the transcript to it.
- **Assistant** — `POST /api/leads/:id/event-brief/ai-fill { notes, data }` →
  `{ changes[], summary, missing[] }` (`services/eventBriefDoc.js` `proposeFill`, model
  `BRIEF_ASSISTANT_MODEL` → `CONTRACT_ASSISTANT_MODEL` → gpt-4.1, usage feature `brief-assistant`).
  Nothing is saved by the server: the screen lists the proposed changes with a checkbox each and applies
  them on "אשר ומלא". `mode`: `set` (empty field), `append` (free text / rows / tasks that already have
  content — only new lines are added, duplicates dropped), `replace` (a one-line field holding a different
  value — unticked by default, shows what is written today). Customer / date / contract fields and the
  supplier pickers are never touched by the assistant (staff mentions go to `team_notes`). "חזור" restores
  the brief as it was before the last fill.
- **PDF** — `GET /api/leads/:id/event-brief/pdf`: `buildBriefHtml` + puppeteer (Alef fonts, A4, 16mm
  margins, page numbers), file "כלי הפקה - <event name>.pdf". Only sections with content are printed and
  numbered; red balance line + "אישור קבלת מלוא התשלום" box while a balance is open; tasks as tick boxes.
  Supplier amounts / deals and the meeting notes are never in it. The button saves the brief first, then
  downloads the file (blob), so the phone no longer opens an `about:blank` print page.
Checked: client build; PDF rendered in headless Chromium from an old-style brief and a full one; the
screen in headless Chromium with a mocked API (propose → approve → saved payload keeps old keys → חזור).
Not checked against the live DB / OpenAI — the assistant's answers need a first real try by Oran.

### Phase 150 — סידור עבודה: day-before reminder wording ✅ Built 2026-11-30 (1.47.1)
Oran (30.11): the reminder buttons should read "מאשר/ת שאני מגיע/ה" / "לא מגיע/ה" (was "מגיע/ה" / "לא אוכל
להגיע"), with a line under the message that not showing up after confirming lowers the worker's credibility.
Text only (`shiftService.runShiftTick` reminder + the public link page); a typed "לא מגיע" now also counts as a
cancellation. The system does not lower the rating by itself — the line is a deterrent; cancellations are
visible in the supplier's "משמרות" tab.

### Phase 148 — Supplier rating everywhere + new supplier from the event brief ✅ Built 2026-11-29 (1.47.0)
Oran (29.11): "there is no way to rate waiters and suppliers" (the Phase 144 rank was only inside the card,
only for shift roles); and in the event brief, when picking suppliers, he wants to add a new one with all
his details (e.g. a new waiter from the waiters list).
- One rating system — `suppliers.shift_ranks` (A / B / C / X = לא רלוונטי), now for EVERY supplier in his
  own category: for waiters / bartenders it still sets the wave order, for anyone else it is a quality
  rating. Managers only (same rule as wages / deals). Helpers in `client/src/utils/supplierRank.js`.
- `SuppliersPage`: A / B / C / ✕ on every supplier card (one tap saves, tap again clears), a rating filter
  row (הכל / A / B / C / ללא דירוג / לא רלוונטי), "not relevant" names struck through; the list refreshes
  after closing a supplier card.
- Supplier card `ShiftProfile` → "דירוג": shown for every category; hourly wage only for shift categories
  (or if one is already set); "+ דירוג בתפקיד נוסף".
- `AddSupplierModal`: managers can set the rating (and the hourly wage for shift categories) while adding.
- Event brief `SupplierPickerModal`: "+ מלצר חדש / ברמן חדש / … / ספק חדש" opens the add-supplier window
  with the row's category; the new supplier is added to the list and ticked. Managers see each supplier's
  rating in the picker and the list is sorted A → B → C → unrated → not relevant.
Checked in headless Chromium on a local DB (rating tap + filter, picker, add window).

### Phase 147 — נוכחות: one link for every NFC sticker ✅ Built 2026-11-29 (1.46.0)
Oran, while writing his first sticker: "לא הבנתי למה זה שם בכלל? אני רוצה שיהיה אחד כזה לכל המקומות
שאעשה — אם המשתמש קיים אז זה יכנס לו לאפליקציה ואם לא אז לא."
- Every sticker carries the same text: `https://www.proevent.co.il/nfc`. The page punches for the
  logged-in user (not logged in → login, then back to the punch). No per-sticker setup, and the
  same sticker works in any place and for any business, because the user decides everything.
- Server: `POST /attendance/punch` accepts token `nfc` (no tag row; `in_tag_id` / `out_tag_id`
  stay NULL). Links of named tags (`/clock?t=<token>`) and the tags API still work; the
  "נקודות החתמה" block in נוכחות → הגדרות was replaced by the single link with a copy button.
- Consequence: the link is not a secret, so the checks that stop a punch from home are the venue
  radius and the registered phone only. Until the venue position is saved, an enabled user can
  punch from anywhere (the setup screen already says so). "מחתים נוכחות" is still required.
- After the punch the address becomes `/clock`, so a reloaded tab does not punch again (as before).
- Verified: server syntax + client build only. Not run against a database or a real sticker.

### Phase 146 — נוכחות in the dropdown for every user ✅ Built 2026-11-29 (1.45.2)
Oran, right after Phase 145: "זה אמור להיות מוצג לעולם גם לעובדים".
- The `נוכחות` dropdown entry is shown to every user. Admin / manager → `/attendance` (team screen)
  as before; anyone else → `/my-hours` (own shifts, balances, vacation / sick report). The mode's
  bottom bar is "נוכחות" for managers and "שעות" for employees.
- `AttendanceGate` on the `/attendance` route sends a non-manager to `/my-hours` (the API was
  already manager-only). An employee who is not marked "מחתים נוכחות" sees the existing notice
  "לא מוגדר להחתמת נוכחות" on his screen — the switch in נוכחות → הגדרות still decides who clocks.
- נוכחות is never picked as a user's automatic first mode; the old fallback is unchanged.
- Verified: client build only.

### Phase 145 — נוכחות as an entry in the top dropdown ✅ Built 2026-11-29 (1.45.1)
Oran (three times): "אני לא רואה בדרופ דאון עמוד של נוכחות". He looks for it in the mode dropdown,
not in the bottom bar of ניהול where Phase 84 put it.
- New mode `נוכחות` (admin / manager) in the dropdown, after מועמדים. Choosing it opens `/attendance`;
  its bottom bar holds "נוכחות" (with the pending badge) and "שעות" when the user himself clocks.
- Nothing removed: the "נוכחות" tab in ניהול's bottom bar and every other mode are unchanged.
- Files: `client/src/App.jsx` (dropdown lists, mode switch, root redirect, tabs), `AppModeContext.jsx` (permitted).
- Verified: client build only (not opened in a browser).

### Phase 144 — סידור עבודה: shift scheduling from the production card ✅ Built 2026-11-29 (1.45.0) — tested on a local DB; not yet live with real WhatsApp
Oran's spec (29.11, in chat; mock-ups approved in the conversation): staff the event in advance from the
production card, offers go out from the venue's WhatsApp, best workers first, "not relevant" never gets one,
the system says what it will do before sending, free text like the contract assistant.
His decisions: first to answer gets the shift · waves A → (5h) B → (8h) C, each wave to EVERY worker of that
rank · workers are the suppliers (categories מלצרים / ברמנים / …) · rank per role · hourly wage on the
supplier card · buttons "מאשר / לא" like the meeting RSVP · a cancellation goes out automatically to all the
other workers and every manager of the event (production manager + admins/managers) gets
"דחוף! המלצר ביטל" (WhatsApp + red popup) · a supplier who answers on WhatsApp stays a supplier, never a lead.
- **Data** (`services/shiftService.js` MIGRATION): `suppliers.shift_ranks` JSONB `{role: A|B|C|X}` (X = not
  relevant; a category member with no rank is sent with wave C), `suppliers.hourly_wage`; `shift_slots`
  (lead, role = supplier category name, start/end HH:MM, needed), `shift_rounds` (one per lead: status
  active/stopped/done, current wave, next_wave_at), `shift_offers` (one per lead+supplier+role: sent /
  accepted / declined / closed / cancelled, slot, token, last free-text reply, reminder/confirm times),
  `shift_alerts` + `shift_alert_seen`.
- **Flow**: production card → "בנה סידור עבודה" → free text → `parseRequest` (gpt-4o-mini, `SHIFT_AI_MODEL`)
  → slots; the arithmetic is checked in code ("7 waiters: 5 + 3" → warning). Editable slot rows; the plan
  (how many A/B/C/X per role, wave times, sample message) is shown; nothing is sent before "אשר ושלח".
  `approve` saves slots and starts the round (wave A) or, if already running, sends new slots to every rank
  already reached. Slots with someone on them can't be deleted or reduced below the filled count.
- **Messages** (Green API, 3 s apart): offer with buttons — one per open slot of the role (max 2) + "❌ לא
  מתאים לי"; more slots or a buttons failure → link page `/api/shifts/o/:token` (public, cancel asks twice).
  First to press gets it (row lock on the slot); a late press hears what is still open, or "התמלא";
  when a role fills, everyone still waiting gets "התמלא, תודה". Accepted → confirmation with "❌ צריך
  לבטל", linked to the event's suppliers with amount = hours × wage (Phase 139 deal, notes "משמרת …"),
  reminder the day before at 12:00 with "✅ מגיע/ה / ❌ לא אוכל להגיע". Plain text replies "כן" / "לא" /
  "מבטל" are understood; anything else is kept as `last_reply` and shown on the board.
- **Cancel by the worker** → slot reopens, offer goes at once to all ranks (not X, not those who said no),
  urgent alert (WhatsApp to every admin/manager + the event's production manager, `ShiftAlertPopup` polls
  `/api/shifts/alerts`). Cancel by a manager (board) → worker is told, slot reopens, no urgent alert.
- Waves wait for 08:00 if they fall 22:00–08:00 (`runShiftTick`, every 5 min, also sends the reminders);
  a cancellation resend does not wait. Production checklist "מלצרים/ברמנים/אבטחה סגורים" ticks itself when
  the role is full and unticks only if the system ticked it.
- **Suppliers stay suppliers**: `phoneUtils.supplierForInboundPhone` — webhook, waSyncService and the local
  poller send a supplier's message to the supplier timeline instead of opening a lead. Exception: the phone
  also belongs to a lead that is really in process (not new / no-answer / lost) → still goes to the lead.
- **Screens**: `ShiftSchedule` in the lead card (deposit/production/completed; admin, manager, production),
  board per slot (filled/needed, names, "+ שבץ ידנית", tap a name to cancel), "מי קיבל הודעה" list with rank,
  status and free-text reply, team cost for managers. Supplier card: `ShiftProfile` (rank per role +
  "+ תפקיד נוסף" + hourly wage, managers only; wage hidden from non-managers in the API) and tab "משמרות".
Tested against a local Postgres with the real migrations (waves, first-come lock, full slot, text "כן"/"לא",
cancel → resend + alert + deal removal + checklist, manual assign, delete guard, supplier routing in the
webhook, public link page, API auth) and the screens in headless Chromium. Not yet run with real Green API
buttons or the real model. Built in the cloud on branch `phase-144-shift-scheduling`; merge to main after Oran approves the real screens.

### Phase 138 — Business profile (server texts) ✅ Built 2026-11-28 (1.40.3) — boots checked in both modes; texts not exercised end to end
Stage 1 of the multi-business plan, server side only (no screen changed).
- `services/businessProfile.js` → `biz()` = `{ name, kind, city, address, location, venueAddress, mapsUrl,
  parkingUrl, email }`. **Without `INSTANCE_ID` (Sharviya) it returns the exact strings that were hard-coded
  and ignores the settings table**, so every message / prompt is unchanged word for word. With
  `INSTANCE_ID` it reads `settings` keys `biz_name` (fallback `business_name`), `biz_kind`, `biz_city`,
  `biz_address`, `biz_email`, `biz_maps_url`, `biz_parking_url`, refreshed every minute.
- `node server/scripts/setBusiness.js name="..." kind="..." city="..." address="..." email="..."`.
- Replaced in: salesAdvisor, openAsksService, financeInvoiceScanner, salesBriefingService, dayPlanService,
  meetingRsvpService (address / maps / parking constants too), calendarService + routes/calendar (meeting
  location), accountantSendService, routes/calls (voicemail greeting), routes/contracts (signed-contract
  email + the copy sent to the business), routes/chat (assistant system prompt), routes/ai, routes/candidates.
- **Still Sharviya-specific** (to do): the legal lines in the contract HTML (`routes/contracts.js` ~114/126),
  `WHISPER_PROMPT` / `DICTATION_PROMPT` vocabulary, `CALENDAR_ID` in calendarService, the FormSubmit subject
  match in gmailService, `meetings.location` column default, `callAnalysisPrompt.md`, and all client screens
  (LeadCard, SignaturePage, FileBoxHost, AdminPage, SendInviteForm, RSVPsPage).
- Also on 28 Nov (no code): Twilio "Monthly invoice receipt" email switched on (invoice PDF + payment
  receipt, to the account owner oranwv@gmail.com); fixed subscriptions entered in ניהול → עלויות
  (Supabase $25, Railway ~$11, Green API $12). OpenAI only emails "account has been funded" notices with
  no invoice attached — the invoices exist only on its billing-history page.

### Phase 137 — New-installation basics: self-building DB, instance guard, first admin ✅ Built 2026-11-28 (1.40.2) — tested on a local empty Postgres, not on Supabase/Railway
Stage 3 of the multi-business plan, pulled forward because Oran wants to start bringing up the ProEvent
installation on 29 Nov.
- **Empty database builds itself.** `server/db/baseSchema.js` (the base tables, moved out of `db/migrate.js`,
  which now requires it) runs first in the boot migration chain; a step that failed is run again after the
  chain (2 passes). Tested: empty DB → first boot creates all 76 tables; two init blocks that run outside
  the chain (`pending_documents`, the holiday import) settle on the next boot — **restart once after the
  first deploy**, a third boot is quiet. On an existing DB nothing changes (all `IF NOT EXISTS`).
- **Instance guard** (`services/instanceGuard.js`): with `INSTANCE_ID` in the env the first boot stamps
  `settings.instance_id`; a later boot whose env id differs from the stamped one logs and `process.exit(1)`
  (protects against a server pointed at another business's `DATABASE_URL`). The same step turns on row
  level security on every public table (Supabase serves tables without RLS through its REST API; the CRM
  connects as table owner so it is unaffected). Without `INSTANCE_ID` (Sharviya today) nothing runs.
  **Sharviya's own tables beyond the first 14 probably have no RLS — to check with Oran and switch on.**
- **`node server/scripts/createAdmin.js <username> "<name>" [email] [phone]`** — first admin with a random
  password printed once.
- Fix found by the empty-DB run: `reminderService` compared `op_reminders.due_time` (TEXT) with a `time`
  → "operator does not exist"; now `NULLIF(due_time::text,'')::time`.
- `server/scripts/seedUsers.js` deleted (default passwords + phone numbers; unused).
- **Bringing up a new installation** (until the provisioning script exists): new Supabase project + private
  bucket `crm-files`; new Railway service on this repo with `DATABASE_URL`, `SUPABASE_URL`,
  `SUPABASE_SERVICE_KEY`, a NEW random `JWT_SECRET`, `SERVER_URL`, `INSTANCE_ID`, `OPENAI_API_KEY`; deploy,
  restart once; run `createAdmin.js`; then the integrations (Green API instance, Google, Twilio).
- Not built yet: business profile (the name "שרביה" is still in ~25 server + 6 client files), module
  switches, stage/field labels per business, the in-app setup checklist, login by email / front door.

### Phase 136 — Multi-business plan + security stage 0, first batch ✅ Built 2026-11-28 (1.40.1) — limiter tested with a stubbed DB, not on production
Oran wants to sell the CRM to other businesses, with no data ever leaking between businesses. Agreed with
him (19–28 Nov): a separate installation per business (own DB, storage, server, secrets) on ONE codebase,
differences by settings / module flags, never a per-customer branch; the first separate business is ProEvent
itself (the CRM for selling the CRM); everyone logs in at `proevent.co.il` with **email** + password and lands
on `<business>.proevent.co.il`; Sharviya's home-screen shortcut must not change for now (Sharviya moves to its
own address last, after a real-phone check); ProEvent's WhatsApp = Green API with a new number as a WhatsApp
Business account on his existing phone; the finance module is part of every customer's onboarding (off in
ProEvent's own installation for now — paid from Sharviya's accounts). The full plan lives in the claude.ai
Project docs: `proevent-build-plan.md` (stages 0–9, the 13 isolation layers), `proevent-onboarding.md`
(the in-app "מסלול ההקמה" setup checklist), `proevent-multi-business-architecture.md`. He approved starting
with stage 0 (security).
- **Login attempt limit** (`routes/auth.js`): failed logins counted in memory per user name + IP (8 in 15 min)
  and per IP (40 in 15 min); over the limit → 429 "יותר מדי ניסיונות כניסה. נסו שוב בעוד N דקות". A successful
  login clears that user's counter. IP from `x-forwarded-for` (Railway proxy). Counters reset on restart.
- **`/api/drive/debug`** now behind `requireAuth` (it answered anyone with the OAuth client-id prefix and token scopes).
- **Stage 0 still open** (need Oran or more checking): rotate the Green API token and untrack
  `greenapi-credentials.txt.txt` (untracking deletes the file from the Mac folder on pull — ask first);
  `server/scripts/seedUsers.js` (default passwords + phones in git); `cors()` open to every origin (check who
  posts cross-origin before closing: the Sharviya site forms, the dialer app); no security headers;
  `/api/whatsapp/webhook` accepts any POST (Green API can send a webhook token — needs the instance setting);
  legacy public file URLs; `users.password_view` (admin-readable passwords, Phase 104) is a decision for
  customer installations; login log.

### Phase 135 — ניהול משימות, stage 2+3: הלוח שלי, personal + given tasks, הצוות שלי ✅ Built 2026-11-27 (1.40.0) — not tried on production data
Oran after stage 1: "build everything"; the tasks did not look good; he still did not understand how to
see **all** his tasks; he wants a kanban board of all his tasks by context — a queue for הפקה, מכירות,
אחזקה, אישי — showing only where there are tasks, and the tasks he gave should be there too.
- **הלוח שלי** (new default tab of `/task-hub`): `MyBoard` groups the `/today` rows by `category` — a column
  per context in the order מכירות · הפקה · תפעול · אחזקה · כספים · כללי · אישי, only non-empty ones, each with
  its late count. Before them "לאישור שלי" (when any), after them "נתתי לאחרים" (sorted by holder). Tabs now:
  הלוח שלי · היום שלי · לוח הפקה · הצוות שלי (the last only with `has_team`).
- **One card everywhere** (`HubCard` in `TaskHubPage.jsx`, replaces the stage-1 chip row + `TaskRow`):
  title, due pill, a meta line (lead link / 🔒 אישי / מאת / אצל / נדחתה N×), text buttons בוצע · דחייה ·
  לא רלוונטי, the focus pin. Modes `mine | given | approve | view`. `TaskRow` (הפעילות שלי, the overdue
  window) is unchanged.
- **Hub tasks** — table `hub_tasks` (title, notes, category, is_private, assigned_to, created_by, lead_id
  (unused yet), due_date, requires_approval, status `open | pending_approval | done | cancelled`, result,
  postpone_count…). They are tasks that belong to no lead. `kind = 'hub'` in the normalised rows.
  - `POST /api/task-hub/tasks` — anyone may give a task to anyone; the receiver gets a WhatsApp (`queueNudge`).
  - **Personal** (`is_private`): always the creator's own, category `personal`. Every read filters them to
    the owner; `loadHub` answers 404 to anyone else, admins included; never in the team view or its counts.
    The screen says "אלה משימות אישיות שלך, אף אחד אחר לא רואה אותן" (board column + add window).
  - **דורש אישור שלי** (`requires_approval`, only when given to someone else): `complete` by the receiver →
    `pending_approval` + WhatsApp to the giver; `approve` closes, `reject { reason }` reopens + WhatsApp.
  - `postpone` (the giver is told from the 3rd time), `cancel` (the other side is told).
  - May act: assignee, creator, or admin/manager on a non-personal task.
- **`/today`** now also returns `approve[]`, `has_team`, `me`; `loadToday(uid, { own })` — `own: false` is a
  manager's look (no personal tasks, no clean-up side effects).
- **הצוות שלי** — `users.manager_id` ("מנהל ישיר"). `GET /team`: an admin gets every active user, anyone else
  the people below him (recursive). Per person: open, overdue, closed in the last 7 days, postponed 3+;
  `exceptions` = tasks 3+ days late and tasks postponed 3+ times. `GET /team/:id` = that person's open
  tasks (read-only cards). `PUT /team/manager` (admins; loops refused) — edited inside the tab under
  "מי מנהל את מי", not in הגדרות.
- **Tested**: client build; every endpoint against pglite with the real migration text (privacy, approval
  flow, postpone notice, focus on hub tasks, manager tree, loop refusal). Not on production data.
- **Not yet**: hub tasks are not in the overdue gate / daily nudge digest / הפעילות שלי / AI assistant;
  near-event exceptions in the team view; one-line or voice add; linking a hub task to an event;
  sales board, תפעול board, free columns; event templates (waiting for Oran's list); WhatsApp ritual.

### Phase 134 — ניהול משימות, stage 1: היום שלי + לוח הפקה ✅ Built 2026-11-26 (1.39.0) — not tried on production data
Oran: tasks get lost and no task app ever worked for him; he wants one convenient screen for all tasks,
personal and shared tasks, categories, managers following the people under them, each event handled on
its own by urgency, and the Trello-like columns of his wiwi-personal-assistant. Research conclusion that
shaped the design: task tools fail when they become a warehouse — so the screen opens on a short "today"
list, everything else is folded, and work in progress is capped.

**Agreed design (whole feature; built in stages, each shipped separately):**
- New screen **beside** the existing משימות tab (not replacing it for now). Tabs: היום שלי · לוחות · הצוות שלי.
- היום שלי: "בטיפול עכשיו" (max 3) → today + late → folded בקרוב / אחר כך / מחכה למישהו. Tasks surface by
  themselves when their time comes. Quick add by one written or spoken line.
- Boards, the columns mean the natural queue of each area: **הפקה** = a column per event, nearest first;
  an ended event moves to "לסגירה" and leaves only when everything is closed; events in the next 60 days,
  the rest in one "רחוק יותר" column. **מכירות** = a column per urgency tier in the morning-briefing order,
  the card is a **lead** with its next task, first column "עכשיו" (callbacks, late, today), each lead once.
  **תפעול/אחזקה** = columns by type. **אישי / משותף / כספים** = free columns like wiwi. In הפקה and מכירות
  the system places the cards (no dragging between columns).
- Personal tasks: only the owner sees them — not managers, not admin, not briefings — with the line
  "אלה משימות אישיות שלך, אף אחד אחר לא רואה אותן".
- Tasks given to someone else: one line ("מאור, לסדר את הרמקול עד חמישי"), WhatsApp to the receiver, no
  accept step, they sit in the giver's "מחכה למישהו"; optional "דורש אישור שלי" (the task returns to the
  giver for approval instead of closing); anyone may give a task to anyone.
- Managers: a "מנהל ישיר" field per user; the manager view shows exceptions first (late, postponed again
  and again, overloaded, near event with open tasks), a person's full list only on click.
- Event task templates per event type, created when the lead reaches deposit, offsets before **and** after
  the event date; Oran still has to give the real list.
- Design preview (4 phone screens) approved by Oran 25/11: claude.ai artifact "ניהול משימות ב-CRM: תצוגה מקדימה".

**Stage 1 — what was built:**
- **Entry**: a ✓ button in the top bar (label "משימות" from `sm` up) and "✅ ניהול משימות" as the first row
  of the mode dropdown (Oran, 26/11). It is a screen, not a mode — the current mode and its bottom tabs stay.
  Route `/task-hub` → `pages/TaskHubPage.jsx`.
- **`server/routes/taskHub.js`** (`/api/task-hub`, auth): reuses the normalised queries of `routes/myTasks.js`
  (exported as `router.SQL`) and the existing actions `/api/my-tasks/:kind/:id/complete|postpone|cancel`.
  - `GET /today` → `{ focus, today, soon, later, waiting, focus_limit }`. today = overdue or due ≤ today
    (Israel); soon = due within 7 days, plus open faults (they have no date); later = the rest; waiting =
    open items the user created for others. Each row carries `category` (מכירות / הפקה / תפעול / אחזקה).
  - `POST /focus { kind, id }`, `DELETE /focus/:kind/:id` — table `task_focus (user_id, kind, task_id)`, max 3;
    marks on closed tasks are removed on read.
  - `GET /board/production` → `{ upcoming[], closing[], far[] }`. Leads in deposit/production with an event
    date, plus completed leads that still have open tasks. Column: countdown, progress = (done tasks +
    checked production-checklist items) / (all tasks + 8), missing labels (same rules as `eventReadiness`,
    plus full payment once the date passed), open lead tasks of every assignee. admin / manager / production /
    operations see all events; others only events they manage or have an open task in.
- **Client**: rows are the existing `TaskRow` with a category chip and the focus toggle; faults get a row
  that sends to תפעול (they have no my-tasks actions). Board columns scroll sideways (one column per swipe
  on a phone); tasks due more than 14 days ahead are folded under "עוד N בהמשך".
- **Tested**: client build; the three endpoints against an in-memory Postgres (pglite) with seeded data.
  Not run against production data or in the real UI.
- **Next stages**: (2) personal + given tasks, quick add, "דורש אישור שלי", free columns; (3) מנהל ישיר +
  manager view; (4) event templates; (5) sales board and תפעול board; then WhatsApp morning/evening ritual.

### Phase 133 — Dial links: fresh and once only (wrong customer was called) ✅ Built 2026-11-25 (1.38.6 + dialer app `f39d1ae`) — not device-tested

Oran (25/11): "I called Jess and it called Shiri — serious". Facts he gave: Shiri is another lead;
he pressed "התקשר" in Jess's lead card; his previous call from the system that day was to Shiri.
The CRM bar showed Jess.
- **Cause (from the code + those facts; not reproduced on a device):** the app reads
  `Linking.getInitialURL()` at JS start and dials it. On Android that is the launch intent of the
  activity, and the system restores it whenever the app's process is restarted (the phone had put
  the app to sleep). The app had been opened earlier by the Shiri link, so the press on Jess
  restarted the app with initial URL = Shiri link **and** delivered the Jess link as a `url`
  event. Both were dialed: the app's state showed the later one (Jess) while the Shiri call rang.
  The bundle on Oran's phone (16/11) has no "one dial at a time" guard.
- **Fix, app (`App.tsx`, OTA):** `claimLink()` — a link is dialed only if its `ts` is within 60 s
  of now, never twice (last dialed link kept in SecureStore), and an initial URL without `ts` is
  never dialed; a `url` event makes a pending initial URL void; no dial while another is in flight
  (`voice.isDialing()`). A rejected link does nothing at all.
- **Fix, CRM:** `tryOpenDialerApp` adds `ts=Date.now()` to `proeventdialer://call?...`.
- **Needs the app update to take effect** — and Oran's Android was still on the 16/11 bundle on
  18/11 (OTA to `preview` not arriving, cause unknown). Until his phone shows a newer bundle
  date the bug can recur; workaround: open the dialer app first, then press "התקשר".

### Phase 132 — Call bar half off-screen after a drag (phones) ✅ Built 2026-11-25 (1.38.5)

Oran's screenshot (25/11): the dialer-call bar sat with its right edge at mid-screen, the rest
off the left edge, and could not be moved.
- Cause: the bar is centred with Tailwind's `left-1/2 -translate-x-1/2`. Tailwind 4 implements
  that with the CSS `translate` property; the dragged-position style cleared only `transform`.
  So once a position was saved (any drag), `left` was set in px and the −50% translate still
  applied → the bar shifted left by half its width. Reproduced with the built CSS in Chromium
  (400 px viewport: left −168 / right 200; with the fix: 16 / 384).
- Fix: `useDraggableBar` style also sets `translate: 'none'` (`CallBar.jsx`). Applies to all
  three bars that share the hook.
- The "dialed Jess, Shiri rang" part of the same report: see Phase 133.

### Phase 124 — הערות מנהל: written text shown blurred, long press reveals ✅ Built 2026-11-23 (1.36.0)
Oran after trying it on the phone: he did not want saved text to vanish behind a separate
"החזק לקריאה" button. He wants what is already written to stay in the window **blurred**, only
the new line being typed readable, and a long press on the blurred text to reveal it.
- The window now shows, top to bottom: the blurred text, the writing field, שמור / סיים ונעל.
- The blur is not the real text: `GET /api/manager-notes/:leadId/entries?outline=1` returns only
  an id and a rough length per entry (from the ciphertext size, nothing is decrypted) and the
  phone draws blurred filler letters of that size. The real entries are still fetched only while
  the finger is down (350 ms long press; moving the finger scrolls and hides) and dropped on release.
- After שמור the outline is reloaded, so the new entry joins the blurred text at once.
- The separate hold button and the fixed-height reading box were removed.
Verified: outline query against an in-memory Postgres, client build. Not checked on a phone.

### Phase 125 — "נחתם חוזה" stage; "בתהליך ונעלם" as a side status ✅ Built 2026-11-24 (1.37.0)
Owner (24.11): (1) "בתהליך ונעלם / לא עונה" must sit one before "לא סגרו", and choosing it or
"לא סגרו" must not tick all the other statuses; (2) a status "נחתם חוזה" after "נשלח חוזה" —
filled automatically on a digital signature, and clickable by hand for a PDF signed outside the
system: the click asks "האם העלית את החוזה החתום לקבצים?" כן / לא; "לא" → the status comes off.
(This replaces the 23.11 idea of an upload button inside the question.)
- New stage key `contract_signed` (DB check constraint, `STAGE_TABS` in_process/active/all_active,
  every label map, the three `stageOrder` arrays in LeadCard, the assistant's stage enum).
- `contracts.js` sign route: stage → `contract_signed` unless already deposit/production/completed;
  logged in `lead_stage_history` (source `signature`).
- One-time backfill (marker row in new table `crm_one_time`): `contract_sent` leads that already
  have a signed contract → `contract_signed`.
- LeadCard: clicking the chip opens the question; כן → PATCH `contract_signed`; לא → nothing, or
  back to `contract_sent` if it was set.
- `process_no_answer` moved to the end of `STAGES`. It and `lost` are side statuses: the chain
  ticks only up to `progress_stage` (new field on `GET /leads/:id`: the stage the lead left when it
  was parked, from `lead_stage_history`); with no history nothing is ticked.
- Advisors: `contract_signed` counts as signed (`dayPlanService`), worklist reason
  "נחתם חוזה — ממתין למקדמה" (`salesAdvisor`). The 5-day "contract sent" reminder stays on
  `contract_sent` only.
Verified: SQL (constraint, backfill once, signature move, progress_stage) on a local Postgres;
chips, dialog and ticks in headless Chromium (phone). Not run against production.

### Phase 126 — Overdue-tasks window closes when a task's lead is opened ✅ Built 2026-11-24 (1.37.1)
Regression from Phase 113 (1.30.1): the window never closed itself on a lead tap — the lead card
simply opened on top and hid it. Once Phase 113 lifted the window above the card it stayed in
front of the card. `TaskRow` got an optional `onOpenLead` callback; `OverdueTasksModal` passes its
`onClose`. The other task lists are unchanged. Verified in headless Chromium (phone).

### Phase 127 — רווחים: manually marked "נחתם חוזה" counts as a closed event ✅ Built 2026-11-25 (1.38.0)
Owner: "כרגע ברווחים מופיעים רק חוזים שנחתמו דיגיטלית... שגם אם השתנה הסטטוס לחוזה חתום אז
זה יופיע שם". `fetchClosedEvents` (`server/routes/sales.js`) got a `manual_signed` CTE: first
`lead_stage_history` row into `contract_signed`, used only while the lead is still in
`contract_signed` / deposit / production / completed (a lead reverted to "נשלח חוזה" drops out).
Close date = digital signature → manual mark → deposit note. Amount still comes from the latest
contract record (none → "אין חוזה"). Verified on a local Postgres through the real route.

### Phase 128 — Leads search ignores which apostrophe / quote character was typed ✅ Built 2026-11-25 (1.38.1)
Owner: searching "ג'ס" did not find an existing lead. The search is an exact `ILIKE`, and the
apostrophe has look-alikes (' U+0027, ׳ U+05F3, ’ U+2019, ` , ´) — likewise " / ״ / ” / “.
`GET /api/leads?search=`: the typed text is folded in JS and the text columns (name, event_name,
event_type, notes, contact label) through `TRANSLATE(col, …)` to the plain ' and ". Phone, email
and amount matching unchanged. Verified on a local Postgres with the route's own constants.
Assumed cause — her record in production was not inspected.

### Phase 129 — Calendar day view: short meetings keep their name ✅ Built 2026-11-25 (1.38.2)
Owner's screenshots: a 14:40–15:10 meeting showed only its hours in the CRM day view while Google
showed the full title. Cause: `DayView` boxes are 1px per minute; in a 32px box the two text lines
do not fit, and the title line (`truncate` → `overflow:hidden` → may shrink to zero in the flex
column) was squeezed away while the hours line kept its height. Fix in `AppCalendar.jsx`: the
title is `shrink-0`, and events shorter than 45 minutes show the title only. Verified in headless
Chromium with the same three events.

### Phase 130 — Whatever is opened inside a lead card closes back to the card ✅ Built 2026-11-25 (1.38.3)
Owner: "פתחתי חוזה מתוך כרטיס ליד ואז סגרתי את החוזה ואז זה יצא מהכרטיס ליד".
Cause (reproduced in Chromium on the old build): the in-app file viewer (`FileBoxHost`, Phase 62)
managed its own history entry. Its `history.back()` on × — and a real back gesture — produced a
popstate that the lead card's `useBackGuard` (topmost on the guard stack) took as "back", closing
the card too. Fix: the viewer uses `useBackGuard` like every other overlay.
Sweep: the card's windows that had no guard (meeting, lost, complete, signed-ask, uncomplete,
add supplier, add task, delete, review, follow-up, meeting action) now have one, so the phone's
back closes the window and not the card.
Rule: an overlay that can sit above a lead card must use `useBackGuard` — never its own
pushState / history.back().
Verified in headless Chromium (phone): file ×, file back, repeated open/close, contract editor,
add-task, lost window; then one back closes the card.

### Phase 131 — "הכן עם מה שיש": only what was settled in the conversation ✅ Built 2026-11-26 (1.38.4)
Oran (contract builder, phone): pressing "הכן את החוזה עם מה שיש" should continue with what was
agreed in the conversation so far and not take something from the card or the history — a detail
from the history he had not approved got into a contract. His choice for the basic details: name,
phone, email, date, hours and guests keep coming from the lead card, as in the manual wizard.
- The button used to hand over the last spec as it was. It now calls the build endpoint with
  `finalize: true` (`finalizeSpec` in `offerBuilder.js`, shared by both builders): the model gets
  only the conversation and the spec so far — no card, no history — and returns the spec with
  every value the user neither stated nor approved removed (basic details stay; unanswered
  questions stay unanswered; clause wording is kept). A template that was proposed but never
  confirmed stands, since the user chose to go on. If the call fails the user sees an error and
  stays in the conversation.
- Contract builder context: the always-present "LEAD HISTORY" block (recent notes and call
  summaries) and the card's free-text notes / budget were removed — the likely way an unapproved
  detail reached the spec. History reaches the model only through step 1b or the card start,
  where it is reported for approval. (The price-offer builder keeps its background notes, per the
  earlier decision that it may read them and must ask before using.)
- `contractSpec.js` / `offerSpec.js`: a per-guest price that was not settled is 0, not the
  template's placeholder (395); guests fall back to the card's number.
Verified with a stubbed model (context no longer carries notes/summaries; finalize sees only the
conversation + spec; cleaned spec applied with empty price). Whether the real model removes
exactly the unapproved items was NOT tested against the real model.

### Phase 123 — הערות מנהל: "נשמר" confirmation next to the save button ✅ Built 2026-11-23 (1.35.3)
Oran (screenshot from the phone): "I wrote something, pressed שמור and it disappeared". The save
worked — the field empties by design so saved text is never on screen — but the "נשמר" line was
drawn at the bottom of the card, below the reading box and off the screen. Now the confirmation
(and any save error) is drawn right under the שמור / סיים ונעל buttons and says the text is
hidden and how to read it. Client build only.

### Phase 121 — הערות מנהל at every stage ✅ Built 2026-11-23 (1.35.1)
Oran did not see the card on an employee's phone: it was shown only for deposit / production /
completed, like ספקים. He asked for it at every stage of the event. The stage condition around
`<ManagerNotes>` in `LeadCard` was removed; in earlier stages it sits right after the lead details.
Nothing else changed. Client build only — not checked on a phone.

### Phase 122 — Calendar in production mode opens the lead card ✅ Built 2026-11-23 (1.35.2)
Owner: "אני לוחץ על פתח ליד מהיומן וזה כותב לי פתח סקיצת פריסה". In הפקה mode `CalendarPage`
showed a small sheet with only "פתח סקיצת פריסה" instead of the card (old behaviour, undocumented).
Owner chose to drop the sheet: the calendar now opens `LeadCard` in every mode; the layout sketch
stays reachable from inside the card. Verified in headless Chromium (phone, both modes).

### Phase 120 — Call summaries: Oran's v2.0 guidelines, CRM background, editable in settings, cost breakdown ✅ Built 2026-11-18, released 2026-11-23 (1.35.0)

_Built on the Mac on 18/11 as "Phase 107 / 1.29.0" and never pushed; both labels were later used by other work, so it was renumbered when Oran released it on 23/11._

Owner request (18/11): "the summary is not good" — he wrote a full guideline document ("מערכת ניתוח
שיחות — גרסה 2.0") and asked to (a) use it, (b) put it in settings so he can replace it himself
("אמחק ואזין חדש"), (c) send the model the CRM background (approved after the cost estimate of
~1–2 agorot per call), (d) show the cost in the costs screen, split by what it is made of.

- **Guidelines:** `server/services/callAnalysisPrompt.md` holds his text verbatim (parts א–ז) and is
  the default. `settings.call_analysis_prompt` overrides it (empty = default).
  `callAnalysisPrompt.js`: `getInstructions()`, `cleanInstructions()`, `systemPrompt()`.
- **Locked parts (not editable, always added by the server):** the output format (JSON field names —
  the CRM reads them by name) and the call's own data. If a pasted prompt contains its own
  "# פורמט הפלט" / "# נתוני השיחה הנוכחית" sections, everything from the first of them is cut.
  The JSON structure is unchanged from before, so stored analyses and the UI keep working.
- **Model call (`callAnalysis.analyze`)**: system = guidelines + locked format; user = call data
  (direction, call date, duration, rep, lead, registered event type, stage in Hebrew) + CRM
  background + transcript. Model `gpt-4o` (env `CALL_ANALYSIS_MODEL` overrides), temp 0.2, JSON mode.
  Transcript limit raised 24,000 → 60,000 characters.
- **CRM background (`loadBackground`)**: registered event name/date/time, guests, budget, source,
  lost reason, lead notes (≤800 chars) + summaries of up to 5 earlier calls on the lead (≤1,500
  chars each), labelled as "not said in this call".
- **Call card text (`renderBody`)**: a multi-line summary gets its own block "📝 סיכום השיחה (N דק'):";
  score line renamed "⭐ מיצוי השיחה"; tips are shown even when the score is 0 (the guidelines also
  use them for "worth finding out"). Old single-line summaries render as before.
- **Settings card (`CallPromptCard.jsx`, in AdminPage after "הוראות לבינה מלאכותית")**: textarea,
  character count, "שחזר ברירת מחדל", save (through the existing `PUT /admin/settings/:key`), and
  "נסה על שיחה קיימת": `POST /api/calls/analysis-prompt/test { callId, prompt }` runs the text in
  the box on a stored transcript and shows the result next to the summary saved today — nothing is
  stored. `GET /api/calls/analysis-prompt` returns the text, the default and the last 20 calls with
  a transcript. Managers only.
- **Costs:** `openaiClient` chat calls accept `usageSplit: { part: characters }`; the input cost is
  divided in that proportion and stored in `ai_usage.meta.usd` (+ `output`). `/api/costs` returns
  `call_summary` per month; CostsPage shows "📞 סיכום שיחות — ממה העלות מורכבת" (Whisper
  transcription / guidelines / CRM background / transcript sent / summary written / old unsplit)
  with the average per call. The split exists only for summaries made from this version on.
- Not built (raised with Oran, no decision): a separate "worth finding out" field (today it shares
  the two `coaching_tips` slots); re-summarising old calls; comparing models.
- Verification: scratch Postgres run of `loadBackground`, `getInstructions`/`cleanInstructions`,
  `renderBody` and the costs SQL; `node --check`; `vite build`. **No real OpenAI call was made** —
  the first real summaries (or the "נסה" button) are the actual test of quality.

### Phase 110 — Leads list: retry before showing "שגיאה בטעינת לידים" ✅ Built 2026-11-22 (1.28.7)
Oran: sometimes the leads page first shows the error and then the leads. `loadLeads`
(`LeadsPage.jsx`) set the error on a single failed `GET /leads` and nothing retried until the
30-second background refresh. Now the first (non-silent) load retries after 0.8s and 2.5s while
"טוען לידים…" stays up; a failed background refresh no longer replaces a list that is on screen; the
error screen says the list reloads by itself and has a "נסה שוב עכשיו" button (the DevTools hint is
gone). Why the first request fails at all is NOT established — likely the server restarting on a
deploy (several a day now) or the 6-connection DB pool being busy on page load (eased in Phase 107);
check the Railway log around such a moment if it keeps happening.
Verified in headless Chromium with a stub server: fails once → list after 1.0s, no error; fails
twice → list after 3.5s, no error; always fails → error after 3 tries, retry button loads the list.

### Phase 111 — New lead opens its card right after saving ✅ Built 2026-11-22 (1.29.0)
Owner: "אחרי שמוסיפים ליד זה יפתח את הכרטיס שלו" — the usual flow is to keep working on the
card right after adding the lead. `AddLeadModal` now returns the created lead to `onSaved`.
Phone: `LeadsPage` opens the in-page card (after `afterBackGuardsSettle`, so the modal's
synthetic `history.back()` does not eat the card's guard entry — one back closes the card).
Desktop: the card opens in its own tab like a list click; the tab is opened blank inside the
submit click (a `window.open` after the save's `await` would be popup-blocked) and pointed at
`/leads/:id` on success, closed on failure. If the tab is blocked, the in-page card is used.
Verified in headless Chromium (phone + desktop, success + failed save) with a stubbed API;
not run against production.

### Phase 112 — Unopened new leads: badge on the לידים tab + blue dot; WhatsApp tab icon ✅ Built 2026-11-22 (1.30.0)
Owner: "שגם על הלידים יופיע מספר שיגיד כמה לידים חדשים יש שעוד לא פתחנו אותם"; approved the
mock-up with a blue (not red) dot; "opened" = anyone on the team opened the card.
- `leads.first_opened_at` — added and back-filled in ONE conditional `DO` block (only when the
  column does not exist), so leads that existed at rollout count as opened and later boots never
  reset new ones.
- `POST /api/leads/:id/opened` (LeadCard calls it on mount; first time only is kept),
  `GET /api/leads/unopened-count` (stages `new`, `new_no_answer`). Manual creation
  (`POST /api/leads`) stores the lead as opened; leads from WhatsApp / forms / calls / Gmail / the
  AI assistant start unopened.
- Client: red count badge on the sales-mode לידים tab (30s poll + instant update through the
  `crm-lead-opened` window event and a `crm_lead_opened` localStorage ping for other tabs); blue
  dot next to the name in the list for unopened leads in the new stages.
- WhatsApp tab icon: 💬 replaced by `components/WhatsAppIcon.jsx` (the glyph already used on the
  "שלח בוואטסאפ" button, white on a green circle).
Verified: migration + endpoints against a local Postgres; badge/dots/icon in headless Chromium
(phone + desktop, incl. cross-tab update). Not run against production.
### Phase 113 — Self-opening windows show above an open lead card ✅ Built 2026-11-23 (1.30.1)
Owner's screenshot: an open lead card with a dimmed bottom bar and a strip of another window
under the card. Cause: `OverdueTasksModal` (Phase 55) and `CallbackPopup` are rendered inside
the top bar, which is `fixed z-40` — a stacking context, so their own z-79 / z-85 never rise
above the card (z-50). Hidden completely until Phase 81 (1.11.0) made the card end above the
bottom bar; since then the window's lower edge and backdrop showed under the card. Fix: both
are rendered through `createPortal(…, document.body)`. Owner chose that the overdue window opens
above the card (not deferred until the card closes). The header's click-opened modals
(payments, unready events, pending docs) are unchanged. Verified in headless Chromium (phone +
desktop): each window is the top element over the card and the bar; × returns to the card.

### Phase 114 — Contract by conversation: template choice, WhatsApp/calls check, custom agreement, contradiction check ✅ Built 2026-11-23 (1.31.0)
Owner: "את מה שעשינו עם העוזר להצעת מחיר לעשות גם לחוזה". The assistant decides which
template fits and asks before continuing ("זה מתאים יותר לחוזה רגיל, להמשיך?"; the user
answers yes / "למה?" / names another template). It must cope with deals like a ticketed party
(ticket + bar revenue to the venue, a sales target, the venue may postpone). Owner decisions:
standard cancellation/postponement clauses are not changed, terms are only added; the assistant
should be "smarter" — say which clauses do not hold together and propose dropping one, the
user decides; a custom agreement keeps "התחייבויות והצהרות הצדדים"; and (23.11) the assistant
asks whether to look in WhatsApp and the call transcripts, shows what it found there and how
it would put it in the contract, and adds nothing without approval.
- `server/services/contractBuilder.js` (`POST /leads/:id/contracts/build`, usage feature
  `contract-builder`): the model returns a spec only; the server decides `ready`.
  Step 1 — template (regular / package / custom) with a reason, then "להמשיך כך?". The server
  accepts `typeConfirmed` only if a template was proposed in an earlier turn or the user named
  one, and appends the question if the model forgot it.
  Step 1b — "לבדוק גם בוואטסאפ ובתמלולי השיחות…?". `historyCheck` is set by the server (only
  once the question could have been asked, or the user raised it). On "yes" the full history
  (`leadHistorySearch.searchLeadHistory`: WhatsApp, call transcripts + summaries, notes) is
  loaded for that ONE turn and the model answers again with it: a numbered list of findings,
  each with its source and the proposed placement, then asks for approval. Later turns do not
  get the history again (the findings stay in the conversation). Empty history → a one-line note.
  Step 2 — only what is missing (VAT basis, guests, price, deposit %, event date, a decision
  per service row); never invents a price. Special terms become full clauses in `paymentAdd` /
  `cancellationAdd` / `obligationsAdd` / `eventAdd` / `costAdd` / `includesAdd`. Clauses that
  cannot both hold are pointed out with a proposed way out; a standard clause is dropped only
  via `standardRemove` (exact template text, never clause 5.1) after the user agreed.
- Third template `offerType: 'custom'` ("הסכם מותאם"): no cost table / package line and no
  deposit + cheque lines — sections 2 and 4 are only `costExtraLines` / `paymentExtras`; the
  includes list (with an optional `includesHeader`), standard cancellation and obligations
  stay. Rendered in all three places (modal preview, `SignaturePage`, `buildContractHtml`).
  `calculated` is saved with total 0 and null deposit/balance, so signing writes nothing into
  the lead's payment amounts. Manual wizard: a third button in "בחר סוג חוזה" → the six
  who/when fields → includes → preview. No builder requirement on guests/price; it needs at
  least one consideration clause.
- `client/src/utils/contractSpec.js` `applyContractSpec` fills the modal state (pure) and
  writes the "כך מילא העוזר" line. `OfferBuilder.jsx` is shared (`endpoint`, `copy`, quick-reply
  chips). `ContractModal`: "איך להכין את החוזה?" step after the language (עם העוזר / ידנית).
- Contradiction check: "בדוק סתירות" under the contract preview sends `review: true` to
  `/contracts/assistant`. `REVIEW_MODE` in `contractAssistant.js` replaces the "touch only what
  was asked" rule for that reply: findings numbered in the reply, one delete/replace op per
  finding; invalid ops are dropped instead of failing the whole proposal. The proposal card
  got "הסר מההצעה" per item (also useful for ordinary multi-item proposals). The preview
  assistant knows the custom type (no rows, no price/deposit fields, hidden payment lines).
Verified: stubbed-model tests for the builder rules, history flow, custom spec and review
mode; the real `ContractModal` in headless Chromium with a stubbed API (builder → custom
preview, review card, dropping one suggestion, apply, saved payload, manual custom path); the
server PDF HTML rendered for the saved custom contract. NOT run against the real model, and
the signing page was only built, not opened. Regular and package rendering re-checked on the
server renderer only.

### Phase 115 — Contract builder: start from the lead card, latest statement wins ✅ Built 2026-11-23 (1.32.0)
Owner: when starting with the assistant it should ask whether to build the contract from what
the lead card already holds (general details, calls, transcripts, WhatsApp), and be smart about
it: the last thing said counts — an earlier call says 400 per person, a later one gives a
discount to 300 → take 300.
- `OfferBuilder` (`cardStart`, contracts only): the first screen is the question "להתחיל את
  החוזה מהנתונים שבכרטיס הליד?" — "כן, להתחיל מהכרטיס" sends `fromCard: true`; "לא, אספר
  בעצמי" shows the usual record / write screen.
- `contractBuilder.js`: on a first turn with `fromCard` the server loads the full history
  (`searchLeadHistory`, oldest first, every source with its date) and the model lists the deal
  as it stands ("זה מה שעולה מהכרטיס:" + source per item), recommends a template and asks
  "זה נכון, ולהמשיך כך?". The details enter the spec only after that approval; the WhatsApp /
  calls question (step 1b) is skipped (`historyCheck: 'yes'`, `historyDone`), and the history
  is not sent again on later turns.
- `RECENCY_RULE` (shared by the card start and the step-1b check): when a detail appears more
  than once the latest statement counts and the earlier value is shown in brackets; a later
  question or an offer that was not accepted does not supersede; when unclear — ask.
- Basic details (owner, same day: "בכל מקרה שיקח את המידע מהתיאור — השם, תאריך, שעות"): name, date,
  hours and guests always go into the spec — from the user's description when stated, else
  from the card; the description wins on a mismatch and the reply says so. The context now
  carries `TODAY` (Israel) so a date without a year resolves to its next occurrence.
Verified with a stubbed model (history reaches the model in time order with dates and the
rule; approval flow; history loaded once) and the new screen in the real modal in headless
Chromium. Whether the model actually picks the later figure was NOT tested against the real
model.

### Phase 116 — Blank offer window after deleting a cost row in the preview ✅ Fixed 2026-11-23 (1.32.1)
Oran (phone screenshot): pressing ✕ on a cost-table row in the price-offer preview left an empty
"הצעת מחיר" window. Cause: the wizard's preview step number is counted after the rows
(`previewStep = ROW_START + rows.length + 1`), and the preview's ✕ removed a row without moving
`step`, so no step matched and nothing rendered (the contract preview's ✕ already did
`setStep(s - 1)`). Fixed there, and the same gap in both assistants' `onApply`: an approved
`add_row` / `delete_row` now shifts `step` by the change in row count (regular types only).
Verified in the real `PriceOfferModal` in headless Chromium with a stubbed API: two ✕ presses and
an assistant-added row, the table stays. Not run against production.

### Phase 117 — Price-offer builder: start from the lead card ✅ Built 2026-11-23 (1.33.0)
Oran opened the price-offer builder and asked why it does not ask whether to take the details
from the card (Phase 115 was contracts only): "שיקח את הפרטים שהוא מבין מהכרטיס ואז ישאל עוד
שאלות אם צריך ויוודא שהכל נכון". The offer modal now passes `cardStart` to `OfferBuilder` (same
question screen). `offerBuilder.js` with `fromCard` on the first turn loads the full history
(`searchLeadHistory`), and the model lists "זה מה שהבנתי מהכרטיס:" with a source per item, asks
about what is missing and ends with "זה נכון?". That turn always returns an empty spec and
`ready: false` (plus a "כן, זה נכון" quick reply); the details enter the spec on the user's
confirmation / corrections. `RECENCY_RULE` moved to `offerBuilder.js` and is shared with the
contract builder. Verified with a stubbed model; not run against the real model.

### Phase 119 — הערות מנהל: code-locked private notes in event production ✅ Built 2026-11-23 (1.34.0)
Oran asked for a "secret window" inside הפקת אירוע for things that must not be seen by everyone:
written by whoever manages that event, meant for the general managers. He chose the ordinary name
"הערות מנהל" and its place — below the production block's הערות, above ספקים.

**How it works (his decisions):**
- Each general manager (roles `admin` / `manager`) has a personal 6-digit PIN, set in הגדרות.
- "ייצר קוד" next to the window: the manager enters his PIN and gets a random 4-digit code, valid
  for that one event for 8 hours. It is shown once. A new code replaces the old one.
- Anyone who holds a valid code can open the window; a general manager can also open it with his PIN.
- Phones only. A desktop browser sees "נפתח רק מהטלפון" (the server refuses too).
- Free-hand writing. Every save is a separate entry with the writer's name and the time.
- While writing, only the text being typed is visible. What is already written is shown only while
  a finger is held on "החזק לקריאה" (fetched on press, dropped on release), with the reader's name
  and the time printed across it.
- The window never stays open: "סיים ונעל", 2 minutes without activity, or leaving the screen /
  tab / app lock it (text typed and not yet saved is saved on the way out).
- "מחק" next to the window (PIN) deletes everything written for the event. "מחק את כל הערות
  המנהל" in הגדרות (typing "מחק" + PIN) deletes it for every event. PINs are kept.

**Security (`server/services/managerNotes.js`, `server/routes/managerNotes.js`):**
- Entries are AES-256-GCM encrypted. The key of an event = server secret (`MANAGER_NOTES_KEY`, or
  `JWT_SECRET`) + a random per-event salt stored outside the database, in Supabase Storage
  (`crm-files/manager-notes-keys/`). Deleting removes the rows and the salt, so a row that survives
  in a database backup cannot be decrypted.
- The code and the PIN are stored only as keyed hashes (HMAC; the PIN also through bcrypt).
- Wrong attempts are counted atomically before comparing: 5 wrong codes cancel the code, 5 wrong
  PINs lock the PIN for 15 minutes.
- An opened window is a 10-minute token bound to the user and the event; a window opened with a
  code dies when the code expires or is replaced.
- A user who is not a general manager cannot learn whether a code exists or whether anything is written.
- Note text, codes and PINs are never logged; the tables are not read by search, export, PDF or the AI.
- A system admin can clear another manager's forgotten PIN (`DELETE /api/manager-notes/pin/:userId`, API only for now).

**Known limits, told to Oran:** a web app cannot block screenshots (neither can it stop a second
phone photographing the screen), and the hold-to-read button does not prevent pressing the
phone's screenshot buttons with the other hand — it is deterrence. A real block needs an installed
app (full on Android, partial on iPhone); he chose to stay with the web app for now. "Phones only"
is a user-agent check, not a security boundary.

**Verified:** server flow end to end against an in-memory Postgres with a stub key store (PIN,
code, per-event binding, expiry, attempt limits, encryption at rest, delete one / delete all, a
restored backup row is unreadable). Client builds. **Not verified:** the screen on a real phone,
and the Supabase Storage key store against the live bucket.

### Phase 118 — Drive file picker: PDF preview on phones ✅ Built 2026-11-23 (1.33.1)
Owner's screenshot: previewing a PDF (a menu) in the Drive picker inside הצעת מחיר on Android
showed only Chrome's "Open" placeholder. `DriveFilePicker` put the PDF's URL straight into an
iframe, and phone browsers do not render PDFs inline. Now, like `FileBoxHost`, a non-desktop
device loads the PDF through Google's viewer; desktop is unchanged. Built only — not tested on
a real phone (the viewer needs the live signed file URL).

### Phase 109 — Assistant states the build time with the hour ✅ Built 2026-11-22 (1.28.6)
Oran: when the assistant says when the version was built it should include the hour. The prompt
carried the raw UTC ISO build time, and the assistant answered with the date only. `utils/version.js`
`buildTimeHe()` formats it in Israel time ("22/11/2026 בשעה 12:55 (שעון ישראל)", DST-aware) and the
"גרסת התוכנה" section tells the assistant to always give date and hour; older versions have a date
only (CHANGELOG). Formatter checked for winter and summer time; not asked through the live assistant.

### Phase 108 — Root cause of the logouts: a previous user's session token served from the browser cache ✅ Built 2026-11-22 (1.28.5)
The amber line from Phase 107 said "החשבון חסום" for Emili, who is not blocked and could log in.
- **Cause.** Express puts an ETag on every `res.json()` and the API sent no `Cache-Control`, so
  Chrome stored API responses — headers included — and replayed them for the same URL. One header is
  `X-Refresh-Token` (the daily sliding-session token, `middleware/auth.js`). `api.js` stored whatever
  token arrived in that header. On a PC shared by two users, the user who logs in today got, with a
  cached response, the refresh token issued weeks ago to the PREVIOUS user of that browser, and from
  then on sent requests as that user. That user being blocked → 401 "blocked" → login screen, every
  time a lead (or any page with a cached URL) was opened.
- **Worse case, same bug.** Had the previous user not been blocked, the new user would have silently
  continued under the previous user's identity (name on actions, permissions). Only shared browsers
  are exposed; nothing leaves the PC.
- **Fix — server (`index.js`).** `app.set('etag', false)` and `Cache-Control: no-store` on every
  `/api` response (routes that want caching set their own header afterwards; the two that do are
  public and never carry a refresh token).
- **Fix — client (`api.js`).** A refresh token is accepted only if it is for the same user id as the
  token the request was sent with, that token is still the stored one, and the new one expires later.
  This also neutralises responses already sitting in a browser's cache, and stops an old cached copy
  of the user's own token from shortening the session.
Verified: reproduced in real Chromium against the real middleware (old user's response cached → new
user's page receives the old user's refresh token); with the server fix the page receives none
(`Cache-Control: no-store`, no ETag); client rules unit-tested (foreign token ignored, own newer
taken, own older ignored, garbage ignored). Not run against production; confirm on Emili's laptop.

### Phase 107 — "The system keeps logging me out": hardening + the reason on the login screen ✅ Built 2026-11-22 (1.28.4) — root cause found and fixed in Phase 108
Oran's screen recording (22.11, Windows laptop): a lead clicked in the list opens in its own tab,
the card renders (so `GET /leads/:id` passed), and a moment later the tab is on the login screen.
The client logs out on ANY 401 from an `api` call (`api.js`). Static review found no endpoint a lead
card calls that answers 401 other than `requireAuth` itself (no token / invalid token / blocked or
missing user), and the recording cannot show which request failed — so the cause is still open.
What was built, so the next occurrence names itself and the avoidable cases stop:
- **Server (`middleware/auth.js`).** Every session failure goes through `authFail()`: header
  `X-Auth-Failed: <reason>` + `auth` in the body, reasons `no_token` / `bad_token` / `expired` /
  `blocked` / `missing`, and a log line `[Auth] 401 <reason> (<detail>) user=… <METHOD> <path>`.
  The blocked-user lookup caches the in-flight promise, so one page load (~25 parallel requests) runs
  ONE `SELECT blocked` instead of ~25 on a 6-connection pool; a failed lookup is not cached.
- **Client (`api.js`).** Logs out only for a marked session failure (or the two legacy messages of an
  older instance during a deploy); any other 401 is that request's error. If the stored token changed
  after the request left (another tab logged in again / daily refresh), the request is retried once
  with the current token instead of logging out. The reason, request and page are kept in
  `sessionStorage.crm_session_expired` and the last 10 in `localStorage.crm_logout_log`.
- **Login page.** Amber notice "נותקת מהמערכת: <סיבה>" with a small technical line
  (reason · request · page · time), shown until the next successful login.
- **`routes/calendar.js`.** The meeting route passed `err.status` through (added in Phase 71); a
  Google API error carries `.status` too (401/403…). Only our own 400 keeps its status now.
Verified: real middleware on a local Postgres 16 (14 checks — each reason marked, a non-session 401
unmarked, 30 parallel requests → 1 lookup, DB error passes and is not cached, sliding refresh);
`api.js` with a fake browser + HTTP server (10 checks incl. token replaced in flight → retried);
login notice rendered in headless Chromium. Not run against production.
**Next:** when it happens again, read the amber line (or Railway log `[Auth] 401`) and fix the cause.

### Phase 106 — Contract: a value deleted in the editor came back in the PDF ✅ Built 2026-11-20 (1.28.3)
Oran (19.11): he deleted the date at the end of clause 5.1 in the contract editor; the downloaded
PDF still printed it. The editor keeps an emptied cell as `''` and reads overrides with `??`
(`contractTexts.cancellationDateLabel ?? cancellationDate`), but the PDF builder
(`routes/contracts.js`) and the signing page (`SignaturePage.jsx`) tested truthiness (`x ? x : calc`
/ `x || calc`), so an empty override fell back to the calculated value. Fixed in both to `!= null`
/ `??` for the three overrides that had this: `cancellationDateLabel`, `remainderAmtLabel` (balance
cheque), `reserveAmtLabel` (10% reserve cheque). The deposit overrides were already correct.
Verified by running the real `buildContractHtml`: untouched → calculated date, deleted → empty,
edited → edited value; the deleted case printed the date before the fix. Contracts already sent keep
the PDF that was generated then — re-download / re-send to get a corrected file.

### Phase 105 — ניהול on phones: table column painted over the sticky toolbar ✅ Built 2026-11-19 (1.28.1)
Oran's screenshot (19.11): after scrolling in ניהול the table's "שם" column covered the date /
range toolbar, and the toolbar's first row was cut off under the top bar. Two causes:
- The toolbar and the table's sticky name cells were both `z-10`; the cells come later in the DOM
  and won. Toolbar → `z-20` (ManagementPage, MyActivityPage, CostsPage).
- The toolbar stuck at `top-11`, the one-row bar height, while on phones with badges the bar is two
  rows. New `.crm-below-header` class (`index.css`) follows the real height and replaces
  `sticky top-11` on all six page toolbars (Management, MyActivity, Costs, Suppliers, Events,
  RSVP detail).
- Found on the way: the bar's heights were written in px (44 / 80) but the root font is 18px, so
  the bar is really 49.5 / 90px (`h-11` / `h-20`). `--crm-header-h`, the phone spacer and the new
  class are now in rem (2.75 / 5) — page content no longer starts 10px under a two-row bar.
Verified in headless Chromium (360px with badges, 1280px) on the scrolled ניהול page: toolbar top =
header bottom, and the toolbar is the element on top where the name column passes under it.

### Phase 104 — Admin can see employees' passwords; files eye only when viewed ✅ Built 2026-11-19 (1.28.0)
Oran (19.11). He was told existing passwords are bcrypt hashes and cannot be shown, and offered a
reset-password button instead of a readable copy (admins and anyone with DB access could read every
password; staff reuse passwords elsewhere; a point business customers check). He chose to see the
passwords, with an eye he presses beside each one.
- **Storage.** `users.password_view` (own boot migration) holds an AES-256-GCM encrypted copy
  (`server/utils/passwordVault.js`; key = sha256 of `PASSWORD_VIEW_KEY`, else `JWT_SECRET` — rotating
  that secret makes stored copies unreadable until each password is set or used again). Login still
  verifies the bcrypt hash only.
- **When the copy is written.** Admin creates a user or sets a password in ✏️ (`routes/admin.js`);
  and on every successful login (`routes/auth.js`) when the stored copy differs — so a password set
  before this phase becomes readable at its owner's next login. Failed logins never write. Users on a
  long "stay logged in" session stay unknown until they log in again or get a new password.
- **Reveal.** `GET /api/admin/users/:id/password` (system admins only — `adminOnly`; not managers),
  one user per request, `Cache-Control: no-store`, each call logged with who looked at whom. The
  users list never carries passwords.
- **UI.** `AdminPage.jsx` `PasswordPeek`: "סיסמה: •••••• 👁" under each user in ניהול משתמשים;
  pressing the eye fetches and shows the password, pressing again hides it; no copy stored yet →
  "עוד לא ידועה — תופיע אחרי הכניסה הבאה של העובד, או אחרי שתגדיר סיסמה חדשה".
- **Username (1.28.2).** Oran asked to see the username too: it is now its own labelled line
  "שם משתמש: …" above the password line (it used to sit unlabelled before the phone number).
- **Files eye (Phase 95 follow-up).** Oran did not want the grey "טרם נצפה" state: `ContractFileEye`
  now renders a single indigo eye only when the contract was viewed (count and last view in the
  tooltip / tap), nothing otherwise.
Verified: integration test of the real auth + admin routers on a local Postgres 16 (18 checks: login
unaffected with and without the column, wrong password not recorded, reveal after login / after
admin set, 403 for non-admin, 401 without token, list has no password fields, DB holds ciphertext);
headless Chromium at 360px and 1280px with stub data. Not run against production.
⚠️ For the multi-business plan: readable passwords should be revisited before other businesses use
the system (per-business key, or reset-only).

### Phase 103 — Reconcile: fast enough not to time out; karteset-only compare from the main button ✅ Built 2026-11-18 (1.26.5)
Oran (18.11): "שגיאה בהשוואה" on ספטמבר אוקטובר with 2 karteset + 3 expense files; and he does not
want to re-upload the expense files each time the accountant's karteset grows.
- Diagnosis (live API): the run had **completed** on the server (karteset snapshot 16:16:05 UTC,
  first new item 16:13:58, 15 rows already carried card digits) — the browser had given up. The DB is
  Supabase (remote), ~0.1–0.2 s per round trip, and a run made several hundred: one INSERT per
  expense row and per karteset row, two queries per missing item. ≈2 min → gateway timeout, an HTML
  error page, and the client's generic fallback text.
- `applyReconcileResults`: one SELECT for all missing fingerprints + one `UPDATE … FROM unnest(...)`
  for the known ones (hint + card); only genuinely new items still go one by one (adopt / insert).
  Duplicate fingerprints within one run count once as new, then as known (same as before).
- `snapshotEntries` / `snapshotKarteset`: a single `INSERT … SELECT … FROM unnest(...)` each.
  Verified on a scratch Postgres 16 (dates, nulls, numeric, Hebrew text, empty arrays, the UPDATE).
- Client: the fallback error names the HTTP status / no answer, says the run may have finished, and
  reloads the list and periods.
- `GET /periods` adds `entries_count`. With karteset files selected and **no** expense files, the main
  button posts to `/rekarteset` against the stored expense rows ("השווה כרטסת מעודכנת מול ההוצאות
  השמורות"); the expense dropzone shows "✓ לתקופה הזו שמורות N הוצאות…". The separate "העלה כרטסת
  מעודכנת" button is unchanged.

### Phase 102e — Drive folders added by link, not by ID ✅ Built 2026-11-18 (1.26.4)
Oran (phone, הגדרות → תיקיות Google Drive) didn't know what "Folder ID" is and asked for the field
to be just the folder link. The second input is now "קישור לתיקייה ב-Drive" (LTR); on add,
`extractDriveFolderId` in `AdminPage.jsx` takes the ID from `/folders/<id>` or `?id=<id>`, or
accepts a bare ID (≥10 chars of `[A-Za-z0-9_-]`); anything else gets an alert and is not saved.
Server side, `normalizeFolderId` (`services/driveService.js`) normalizes every saved entry in the
Drive sync and in `GET /api/drive/folders`, so an entry saved earlier as a full link also works.
Stored format unchanged (`settings.drive_folders` = `[{id, name}]`). Reminder: the folder must be
owned by / shared with the Google account the CRM's Gmail auth uses, or it lists empty.

### Phase 102d — Dictation to the assistants: better and complete transcripts ✅ Built 2026-11-18 (1.26.3)
Oran (18.11): the builder's transcript is worse than call transcripts and it is short — not
everything that was said appears. Findings: the builder used `/api/ai/transcribe` as is —
whisper-1 with no vocabulary prompt (calls pass `WHISPER_PROMPT`; the lead card's voice note
uses the same endpoint as the builder); the recorder asked for one big chunk at stop; the first
text box showed 4 lines and scrolled.
- `/api/ai/transcribe` accepts `context=dictation` (+ `seconds`): `gpt-4o-transcribe` with an
  offer/contract vocabulary prompt; recordings over 5 minutes, an empty result or any error fall
  back to whisper-1 with the same prompt. Usage feature `voice-dictation`. Calls without the
  parameter (lead-card voice notes) behave exactly as before.
- `useVoiceToText`: mono + echo cancellation / noise suppression / auto gain, 64 kbps,
  `MediaRecorder.start(1000)` so audio is collected every second, real duration sent.
- Builder's first box stays a fixed 4-line box that scrolls inside, like the notes / call-summary
  box in the lead card (Oran did not want it to grow over the screen); a new transcript is shown
  from its beginning, and inner scrolling does not drag the modal (`overscroll-behavior`).
- Not verified against real audio from here; if `gpt-4o-transcribe` is not enabled on the OpenAI
  account the fallback keeps it working (server log says so).

### Phase 102c — Cost table readable on a phone in the previews ✅ Built 2026-11-18 (1.26.2)
Oran's screenshot: in the offer preview on a phone the price columns broke one character per
line ("50 / 0 / ש / ח"). Cause: the preview container and `EditableCell` use
`overflow-wrap: anywhere`, which lets the browser shrink a column to a single character.
Fix (CSS only, `index.css`, class `crm-doc-table` on the cost table of both the price-offer and
the contract preview): qty / price / total cells never wrap, name and description wrap between
words, slightly smaller font and padding under 640px. Reproduced before/after at 360px with the
same markup; the server-rendered PDF is untouched.

### Phase 102b — Offer builder: service rows only when the user says so ✅ Built 2026-11-18 (1.26.1)
Oran's first live offer (18.11): it worked, but waiters / bartenders / event manager / lighting &
sound rows were in the offer without being asked for. He wants the assistant to ask about them,
and rows that are not wanted removed. Spec: `rowEdits` → `serviceRows: [{id, include, qty?,
price?}]` — a decision per template row other than the per-guest one. The server lists
undecided rows as missing (so the offer is not "ready" until the user answered), the prompt asks
about all of them in one question with their template prices, and `applyOfferSpec` keeps a
service row only when `include` is true. The check line in the preview names the service rows
that are in. Package offers are not asked.

### Phase 102 — Price offer by conversation + assistant on the offer preview ✅ Built 2026-11-18 (1.26.0)
Oran (18.11): (1) lead-card details do not always reach the offer / contract; (2) he wants to
build a whole offer with the AI: the user first records or types freely what the offer is
("חבילה ל-40 איש עם תפריט צהריים ובר, ומתחם ליוגה"), only then the assistant asks about what is
missing or unclear, fills the template and shows the usual preview, where the chat below and
manual editing still work. His rules: always ask package vs. regular-with-breakdown and
before/after VAT; for things outside the template ask where to put them; no price list — always
ask for prices; the assistant may read the lead's notes/history as context; move to gpt-4.1.
- **Builder** — `services/offerBuilder.js`, `POST /leads/:id/price-offer/build`
  `{messages, spec, template:{rows, includes}}` → `{reply, spec, missing, ready}`. The model only
  returns a structured spec (offerType, pricesInclVat, guests, perGuestPrice / packagePrice,
  extraGuestPrice, menus, notes, includesAdd/Remove, rowEdits, extraRows, extraCostLines); the
  server normalizes it and decides `ready` itself (type, VAT basis, guests, price must be known).
  Context: lead card fields + up to 8 recent notes/call/meeting entries (≤2,500 chars,
  transcripts and file markers stripped); history is background — the prompt tells the model to
  ask before using anything from it. Never invents a price.
- **Client** — flow: import screen → language → **"עם העוזר" / "ידנית"** (Oran, 18.11: the
  choice comes after the language and before the VAT question) → builder, or the wizard as
  before. `components/OfferBuilder.jsx`: known lead facts, big record button, text box, then the
  chat with mic; "מעדיף למלא לבד" drops to the wizard. English offers: the conversation stays
  Hebrew, the model writes the spec's customer-facing texts in English, the English template is
  filled directly and the preview's Hebrew→English swap is skipped.
  `utils/offerSpec.js` (pure) fills the template: rows are stored before VAT (incl. prices →
  /1.18), package prices keep the typed number + incl flag and the same generated lines as the
  wizard, new row ids never reuse a template id. The modal jumps to the preview step and shows a
  "בדוק לפני שליחה" line with what the assistant filled.
- **Preview assistant for offers** — same engine as the contract (`contractAssistant.js` with
  `kind: 'offer'`: offer lists venueDescItems / includes / extras / packageCostLines, offer
  scalars and fields, commercial register instead of legal). New ops for cost rows in both
  documents: `add_row`, `delete_row`. `ContractAssistant.jsx` takes `endpoint` / `noun`; route
  `POST /leads/:id/price-offer/assistant`.
- **Voice** — `hooks/useVoiceToText.js` (MediaRecorder → `/api/ai/transcribe`); mic in the
  builder and in both preview assistants; the transcript lands in the input for correction.
- **Lead → documents**: offer `guests` starts from `lead.guest_count` (was empty); contract
  per-guest row qty starts from it (was 0).
- **Model**: `gpt-4.1` default for both assistants and the builder (`CONTRACT_ASSISTANT_MODEL`
  overrides). Usage features: `offer-builder`, `offer-assistant`.
- Tested with a stubbed model (builder normalize/ready, spec → template for package and regular
  incl./excl. VAT, offer ops, contract regression) and a phone-width run of the builder screens.
  Not run against the real model or inside the real modal — first live use is the test.
- Next: the same builder for contracts (including building from an existing offer).

### Phase 101 — "שיחה חוזרת": the customer asked to be called back at a set time ✅ Built 2026-11-18 (1.25.0)
Oran: a "call him back in two hours / tomorrow at 10:00" task matters more than a normal follow-up —
the customer is only free then — so it must jump up on screen, not just blink, and be created by its
own button, apart from the "משימה נפוצה" list. Agreed design: pop up 5 minutes early, with a sound,
and "if the rep did not deal with it, pop it up for the other reps too".
- **Data**: a lead task with `tasks.kind = 'callback'` (title "לחזור ללקוח — <note>", `remind_via =
  'whatsapp'`, assignee = whoever created it). So it is in every task list and gets the normal WhatsApp
  reminder at its time. Routes in `server/routes/callbacks.js` (`/api/callbacks`).
- **Create** (`CallbackTime.jsx`): button "📞 ביקש שאחזור אליו" beside the call buttons on the lead
  card, and at the top of "+ משימה חדשה". Quick choices: עוד שעה · עוד שעתיים · מחר ב-10:00 · שעה אחרת,
  plus an optional note.
- **Pop-up** (`CallbackPopup.jsx`, mounted in `App.jsx`, polls `GET /api/callbacks/due` every 30 s):
  - the assignee gets it from **5 minutes before** the time, with a short two-tone sound;
  - **10 minutes after** the time, if it is still open, every other sales user (admin / manager /
    sales_manager / sales) gets it too, in red ("שיר עוד לא חזר/ה ל…"), for up to 24 h;
  - actions: התקשר (the normal `CallButtons`) · ✓ דיברנו · פתח ליד · דחה ב-10 דק׳ · שעה אחרת · לא
    רלוונטי (reason required). × only hides it for 5 minutes.
  - an answered outbound system call to the lead closes a callback that is due within 30 minutes
    or late (`closeAfterCall`, called from `calls.js` `finishFromDial`).
- **Lists**: `TaskRow` shows a teal "📞 לחזור ב-HH:MM" tag; הפעילות שלי → tasks gets a first group
  "📞 שיחות חוזרות" (`my-tasks` returns `is_callback` and group `callbacks`).
- Every step writes a note on the lead (📞 ביקש/ה שנחזור · ⏭ נדחתה · ✅ חזרנו ללקוח · 🚫 בוטלה).
- Verified on a scratch Postgres (19 checks: timing windows, escalation, roles, snooze, done by another
  rep, cancel, auto-close) and rendered from the real code — not on production data. The sound and
  the auto-close after a real call can only be confirmed live.

### Phase 100 — Missing credit charges show the card's last 4 digits ✅ Built 2026-11-18 (1.24.3)
Oran: a missing credit charge should show not only "מקס" / "כאל" but which card.
- `financeReconcile`: `parseCreditCal` / `parseCreditMax` set `card` on every entry — from a per-row
  column whose header contains "4 ספרות" / "ספרות אחרונות" / "מספר כרטיס" (numeric cells are
  zero-padded), else a title line above the table, else the file name; the last two look for 4
  digits right after a card word (כרטיס / ויזה / מאסטרקארד / "המסתיים ב-" …), so dates and export
  ids are not picked up. multer's latin1 file names are decoded first.
- Stored in `finance_missing_expenses.card_last4` and `finance_period_entries.card_last4`
  (kept through "העלה כרטסת מעודכנת"); a re-run never blanks an existing value (`COALESCE`).
  The fingerprint is unchanged, so statuses and notes stay attached.
- UI: the source badge reads "כאל · 0353". Rows created before this change get the digits on the
  next comparison that includes the credit files.
- **Not verified on Oran's real exports** (none on the Mac): the column / title / file-name rules
  were written from the file names in his screenshots and the usual CAL / MAX layouts. If a card
  shows no digits after a re-run, get one export file and adjust `cardColumn` / `CARD_AFTER_WORD`.

### Phase 99 — Invoice scan: utility bills always count; old rejections re-examined ✅ Built 2026-11-18 (1.24.2)
Oran: the Bezeq bill of 14.10 (PDF attached, "החשבונית החודשית שלך בבזק כאן") was never filed, while
the 15.11 one was. Checked on the live API: no file in Drive 10-2026, none in the trash. The scan
record itself (`finance_scanned_emails`) is not exposed, so the exact stage is **inferred**: the
per-attachment check sent every Bezeq PDF to the AI because `NON_INVOICE_HINTS` contained the bare
word `תעודת`, which matches "מספר תעודת זהות" in the bill's small print; the bill also says "מסמך זה
אינו מהווה חשבונית מס", so the AI's answer varied month to month. An email whose PDFs are all
rejected is marked *not an invoice* and was then skipped forever.
- `classifyAttachment`: `STRONG_INVOICE` regex (חשבונית מס / חשבון תקופתי / חשבון עסקה / קבלה מספר /
  סה"כ לתשלום / tax invoice / amount due …) accepts without the AI unless a non-invoice hint is also
  present; `תעודת` narrowed to תעודת משלוח / אחריות / ביטוח / כשרות; "חשבון תקופתי" added to the
  keywords. Both AI prompts now say a periodic utility bill is an invoice, also when addressed to
  the owner by name and when it carries the "אינו מהווה חשבונית מס" notice.
- `finance_scanned_emails.classifier_version` (default 1) + `CLASSIFIER_VERSION = 2` in the scanner:
  a *not an invoice* verdict only stands if it was given by the current version, so older
  rejections are re-examined on the next scan that covers their dates. Bump the constant whenever
  the rules change. Saved / trashed files are still never duplicated.
- Tested with simulated document text only (Bezeq bill → accepted; inspection report and safety
  certificate → still rejected). To recover October: run "טווח מותאם" 1.10–31.10.

### Phase 98 — Missing-expense status: visible save ✅ Built 2026-11-18 (1.24.1)
Oran typed a status on a missing expense and looked for a button — the only "הוסף" on the row
belongs to the notes field. The status always saved on Enter / blur, with no feedback.
- `ExpenseRow` (FinancePage): a "שמור" button beside the status input (same style as "הוסף",
  disabled until the text differs from what is saved), "נשמר ✓" for 2.5 s after a save,
  "השמירה נכשלה — נסה שוב" on error (errors were swallowed before). Enter / blur saving unchanged;
  `savedStatus` keeps the button click that follows the blur from sending the value twice.
- Approved by Oran in chat before building (described, no mock-up).

### Phase 97 — AI assistant: search a lead's full history with citations ✅ Built 2026-11-18 (1.24.0)
Oran: with a lead card open, the assistant should find information in the calls and notes —
e.g. "what date was discussed for the event" — list every mention and say where it appears
(which call, where in the call). Before this the assistant only got `get_lead_details`:
the last 5 `lead_interactions`, each cut to 80 chars; no transcripts, no `messages`.

- New tool `search_lead_history { lead_id, question }` (`routes/chat.js`, roles = `LEAD_SET`,
  same lead scope as `get_lead_details`), backed by `services/leadHistorySearch.js`.
- Sources, oldest first, each with a citable header `[מקור N] <type> · <date time IL> · <who>`:
  `lead_interactions` (notes, calls, call attempts, meetings, emails; stage-change 🔄 and
  auto-reminder markers skipped), `calls` (summary + `transcript`, joined through
  `calls.interaction_id`; the `[[TRANSCRIPT]]` tail of the interaction body is not
  duplicated), `messages` (WhatsApp/Facebook/Instagram, both directions), `meetings`,
  plus the lead's `notes` field and `event_date` for cross-checking.
- **Position inside a call is an estimate.** Whisper segment timestamps are not stored
  (`calls.transcript` is plain "נציג: … / לקוח: …" lines), so each line gets `[~mm:ss]` =
  its character offset in the transcript × `duration_sec`. The prompt forces "בערך".
  Exact times would need storing the `lines[].start` that `callTranscript.js` already has.
- Size handling: ≤ 60k chars → the whole history goes to the chat model. Larger → map
  step: 45k-char chunks (max 8, most recent kept) scanned in parallel by gpt-4o-mini
  (`assistant-lead-search` in `ai_usage`) which copies relevant lines verbatim with their
  source headers; only those reach the chat model.
- System-prompt rule: for any "what was said / agreed / where was X mentioned" question call
  the tool, list all mentions with source type, date+time, staff member, approximate minute
  and speaker for calls, a short verbatim quote, flag contradictions, never invent.
- Chat `max_tokens` 1024 → 1500 so multi-citation answers are not cut. Loading label
  "מחפש בשיחות ובהערות של הליד..." in `AIChat.jsx`; no other UI change.
- Verified offline with a mocked pool (rendering, transcript split, time estimate, large
  path with a fake model). Not verified: the live answer quality on a real lead.

### Phase 96 — לשונית וואטסאפ: profile pictures, full attach menu, אחראי filter, no "לא סגרו" leads ✅ Built 2026-11-18 (1.23.0)

Asked by Oran 2026-11-18, preview approved the same day (same canvas as Phase 88:
https://claude.ai/artifact/4xc86jdwZwUxgefAaJ9vNE). Changes to the Phase 88 tab only.

- **Profile pictures** — the list rows and the chat header show the customer's WhatsApp picture
  (`leads.avatar_url`, which the webhook already filled once when a lead was created). The
  links expire, so `GET /api/whatsapp/inbox` now starts a background refresh
  (`refreshAvatars` in `routes/whatsapp.js`): leads whose `avatar_checked_at` is empty or
  older than 3 days, newest chats first, one Green API `getContactInfo` call a second, at most
  20 per run, one run at a time. No picture / hidden by the customer's privacy settings / a
  link that no longer loads → the first letter of the name, as before. Only the link is
  stored, never the image. DB: `leads.avatar_url` → TEXT, new `leads.avatar_checked_at`.
- **Attach menu** — the paperclip opens the same three sources as the lead card's WhatsApp
  form: מהטלפון / מהמחשב, מ-Google Drive (`DriveFilePicker`), מקבצים שנשלחו (the lead's files,
  `GET /api/leads/:id/files`). Files can also be dragged onto the chat on desktop. All of them go
  through the existing `POST /api/whatsapp/send-file` (`file` / `driveFileId` / `leadFileId`).
- **אחראי filter** — replaces the "שלי" chip: כולם / שלי / every user who is אחראי on at least
  one conversation / ללא אחראי; several can be ticked; combines with "לא נענו" (its counter
  follows the filter); remembered per browser (`localStorage.crm_wa_owners`).
- **"לא סגרו" leads are left out** of the tab — the list and the nav badge (`l.stage <> 'lost'`
  in both queries). Their messages stay on the lead card, and the lead-list unread marker is
  unchanged. Note: a lost lead who writes again stays hidden here until its stage changes.
- Verified: both queries on a scratch Postgres (lost lead excluded from list and count),
  client build + headless Chromium (phone + desktop) against mocked API: picture / broken-link
  fallback, filter combinations, lead-file and local-file sends. NOT verified against Green
  API (real pictures), Google Drive, or production data.

### Phase 95 — Contract eye/signature follow the latest contract sent ✅ Built 2026-11-18 (1.22.1); eye in the files list ✅ Built 2026-11-19 (1.27.0)
Oran (17.11): after sending a NEW contract the eye beside "נשלח חוזה" stayed on from the previous
contract. He also wants an eye beside the sent contract in the lead's files (no signature mark
there — the signed PDF itself appears in the files).
- **Tracking = latest sent contract only.** The `ctrk` lateral in both lead queries
  (`routes/leads.js`, list + single lead) used to count views and take `signed_at` across ALL of the
  lead's contracts. It now reads one contract: `ORDER BY (sent_via IS NOT NULL) DESC, created_at
  DESC, id DESC LIMIT 1` — the newest contract that was actually sent; a download-only contract
  (`sent_via IS NULL`) never replaces a sent one. Views / last view / signed come from that row
  only. Same rule in AI מכירות (`dayPlanService` `contract_viewed_at`) and in יועץ עסקה
  (`salesAdvisor` view count). `ContractTrackIcons` is unchanged.
- **Groundwork for the files eye (no UI yet).** `files.contract_id` (own `migrate()` call, with a
  backfill that links each unsigned contract PDF to the lead's contract created ≤15 min before it;
  signed PDFs "חוזה חתום…" and unrelated uploads stay unlinked). The unsigned PDF saved on send now
  stores its contract id. `GET /leads/:id/files` returns `contract_sent`, `contract_views`,
  `contract_last_viewed_at` per file.
- **Eye in the lead's files (1.27.0, approved from a text preview).** `ContractFileEye`
  (`ContractTrackIcons.jsx`) on the file's meta line in `FilesSection`: only for a file with
  `contract_id` whose contract was sent (`contract_sent`); violet eye + view count once opened,
  grey eye + "טרם נצפה" before; tooltip / tap gives the last view time. Each contract PDF shows its
  own contract's views, so earlier contracts stay readable. Signed PDFs and download-only contracts
  show nothing. Checked in headless Chromium (360px, 1280px) with stub files.
Verified on a local Postgres 16 with scenario data (new unviewed contract after a viewed one → 0
views; signed then new contract → signature gone, new views counted; download-only after sent →
sent one still tracked; migration runs twice cleanly; files list query). Not run against production.

### Phase 94 — Outbound call progress: real far-side status + busy tone ✅ Built 2026-11-17 (1.22.0) — not device-tested

Owner request (17/11): the rep could not tell whether a call was dialing, ringing or busy; the app
showed Twilio's "Decline (31603)". Decisions (asked, answered): text before the far phone rings =
**"מתחבר לקו…"**; texts must be accurate, ringback tone stays as it is; busy = busy tone + "תפוס";
no answer / unavailable = text only, no tone.

- **Source of truth = Twilio's status of the dialed leg.** `/twiml/outbound` now dials with
  `<Number statusCallback=/api/calls/progress?callId=… statusCallbackEvent="initiated ringing answered completed">`.
  New signed webhook `POST /api/calls/progress` maps `CallStatus` → `dialing | ringing | answered |
  busy | no-answer | failed | canceled`; `/twiml/outbound/done` pushes the final `DialCallStatus` too.
- `pushProgress(userId, status)` stores it on the user's in-memory app-call slot and delivers it to
  the app as a `progress:<status>` command over the existing long-poll (`/calls/app/poll`).
  `GET /calls/app/state` returns `call.progress` and, for ~6 s after a call that ended busy /
  no-answer / failed, `ended: { status, name, leadId }`. `GET /calls/app/outcome` (30 s validity)
  lets the app ask why a call ended if the last progress message never reached it.
- **Busy tone:** when the dial ends `busy`, the TwiML plays `GET /api/calls/tone/busy.wav` (generated
  in code: 400 Hz, 0.5 s on / 0.5 s off × 3, 8 kHz mono) and hangs up — played inside the call, so
  it is the same in the app and in the browser softphone. Other failures: plain hangup, no tone.
  Side effect: the busy tone "answers" the client leg for ~3 s, so the app treats the call as
  connected during the tone — the busy text overrides the timer in both UIs.
- **CRM bar (`CallBar.jsx`, `CallContext.jsx`):** sub-line shows "מתחבר לקו… / מצלצל… / תפוס / אין מענה /
  לא זמין"; a small non-interactive bar keeps the outcome on screen ~6 s after the call ended.
  Polling is faster while a call is being set up (800 ms; 1.5 s connected; 4 s idle).
- **Dialer app (repo `proevent-dialer`, commit `db47000`, OTA):** `progress:*` handled in
  `applyCommand`; CallScreen text follows it; on disconnect the home-screen line says
  "תפוס · <name>" etc. instead of "Decline (31603)"; an existing native call adopted at JS start is
  recognised as outbound (no caller number / `client:` identity; last outbound call kept in
  SecureStore) instead of "שיחה נכנסת · שיחה פרטית"; adoption is skipped while a dial is in flight;
  the app re-registers for incoming calls after a call ends unregistered.
- Not done / open: no change to native audio (ringback still starts when Twilio's SDK starts it,
  which can be before the far phone really rings — text is accurate, tone is as before). Why one
  dial stayed in the app instead of returning to the CRM (Android) was not determined.
- Verification: `node --check`, `vite build`, `tsc --noEmit` only. No real call was placed.

### Phase 93 — Accountant send: file counts follow the review trash ✅ Built 2026-11-17 (1.21.2)
Oran trashed files in "סקירת חשבוניות" and the accountant card still showed ספטמבר (60) and asked
"לשלוח 84 קבצים". The two cards are separate components; the accountant card loaded the month
counts once, when its panel was opened. The server always listed Drive at send time, so only the
display and the confirm text were stale.
- The review card dispatches a window event `finance-invoices-changed` after every trash / restore;
  the accountant card (while open) reloads `/finance/accountant/months` on it.
- `send()` reloads the months first and builds the mailbox question and the confirm count from
  that fresh list; an empty selection now says "אין קבצים בחודשים שנבחרו".
- Same push merged the Mac's stranded 90b commit (see Phase 90b) — the Mac folder and `main` had
  diverged (local ahead 1, behind 3).

### Phase 92 — Hand a blocked user's leads / tasks to someone else (restorable) + blocked audit ✅ Built 2026-11-18 (1.21.0)
Oran: move a blocked user's tasks and leads to someone else from Settings, with a way to give them
back if someone was blocked by mistake; and check again what else still reaches a blocked user.
- **Settings → משתמשים**: a blocked user's row gets "🔁 העברת לידים ומשימות" (`UserTransferModal.jsx`).
  Rows with counts and checkboxes: לידים פעילים, לידים שנסגרו (deposit/production/completed),
  לידים שלא סגרו (off by default), ניהול הפקה של אירועים (`production_manager_id`), משימות פתוחות
  (lead tasks, תפעול, תחזוקה, תקלות — as main or extra assignee), פגישות עתידיות (`host_user_id`).
  Pick a non-blocked user → confirm → moved in one transaction.
- **Restore**: every transfer is stored item by item (`user_transfers`, `user_transfer_items`). "השב ל…"
  returns only items that still belong to the person they were moved to; anything reassigned by hand
  since is left alone and reported ("N לא הושבו"). A user with an un-restored transfer keeps the
  button after being unblocked ("השבת לידים ומשימות"). Known limit: when the receiver was already an
  extra assignee on a task, restore does not re-add him as extra.
- API (admin only): `GET/POST /api/admin/users/:id/transfer`, `POST /api/admin/transfers/:id/restore`;
  logic in `server/services/userTransfer.js`. Source must be blocked, target must not be.
- No timeline notes are written on the moved leads (the record lives in the transfer tables).
- **Audit of what still reaches a blocked user** (after 1.20.1): every WhatsApp send to staff was
  re-read — reminders, briefings, task digest, attendance notices, meeting/host notices, missed-call
  notices, finance notices, AI-chat manager alerts — all now filter blocked users; the remaining
  sends go to customers / suppliers. Calls and the dialer app were already cut (Phase 84-ish).
  One real gap found and closed: **a blocked user who was already logged in kept working for up to
  24h** (blocked was checked only at the daily token refresh). `requireAuth` now checks on every
  request (cached 60 s per user) and answers 401; a deleted user's token is rejected the same way.
- Verified on a scratch Postgres (19 checks: counts, guards, transfer, restore with manual changes
  in between, double restore, auth for blocked / active / deleted user) and rendered from the real
  AdminPage — not on production data.

### Phase 91 — Blocked users no longer get WhatsApp from the system ✅ Built 2026-11-17 (1.20.1)
Oran: "שיר שעשיתי אותה חסומה עדיין מקבלת הודעות וואצאפ מהמערכת". Blocking stopped login, the
briefings and the task digest, but several per-lead notifications looked only at "has a phone":
- `reminderService`: untreated new lead (24h), stale offer (3d), stale contract (5d), task due
  reminder, תפעול reminders (`op_reminders`).
- `routes/whatsapp.js`: "the customer replied on WhatsApp" notice to the lead owner / recent senders.
- `gmailService`: inbound-email notice to the lead owner.
- `meetingRsvpService.setCustomerStatus`: "customer declined the meeting" notice to the host.
- `greeninvoice`: pending-document notice to managers, approved/rejected notice to the creator.
All now require `NOT COALESCE(blocked, false)`. Nothing is re-routed: a lead that is still assigned
to a blocked user simply notifies nobody — such leads should be reassigned (open question for Oran:
auto-notify managers instead?).

### Phase 90b — Contract assistant: collapsible thread, better drafting ✅ Built 2026-11-17 (released as 1.21.1 — built as 1.20.1 on the Mac, merged after 1.21.0)
Oran's first live use (17.11): (1) after an add the chat covered the contract — he wants to
collapse it to read; (2) the drafting was weak ("במקרה של דחיית האירוע… המזמין יידרש לשלם את
עלות המקדמה שוב") and asking for "more legal" returned the same sentence.
- UI: the thread collapses to one status line after an apply / undo; a "צמצם כדי לקרוא את
  החוזה" bar on top of the thread and a "הצג שיחה" bar when collapsed (turns solid when a
  proposal is waiting). Thread height 32vh.
- Prompt: a "Drafting quality" section (trigger, who owes whom, amount and what it is, timing,
  closing clarification; contract register and formulas; a weak-vs-good example; no new
  substantive terms the user did not ask for; a redraft must differ; dictated words are used as
  given; a new version of an already-added clause is a replace). Temperature 0.2 → 0.4.
- Anti-repeat: the client sends the last clause texts it was offered (`recentTexts`); if the new
  draft is identical or >80% the same words, the server asks once more at 0.7 saying so.
- `CONTRACT_ASSISTANT_MODEL` env var overrides the model (default gpt-4o) without a deploy.

### Phase 90 — Contract assistant: draft / add / reword clauses by chat ✅ Built 2026-11-17 (1.20.0)
Oran (17.11): wants to tell an AI "draft a clause that says X and add it under payment terms"
or "reword clause Y" inside the contract. His requirements: it must work at every stage and
especially in what the customer receives; all manual editing stays; the assistant must not
touch anything he did not ask about; a conversation first (it writes the wording, says where
it will go and asks before doing); a "חזור" button that is always available (not a few-second
undo). Decisions: OpenAI as the rest of the system (gpt-4o, feature `contract-assistant` in the
costs panel); contract only for now (price offer later); drafts in English on English contracts.
- **How it stays safe**: the model never rewrites the contract. `services/contractAssistant.js`
  gives it an outline where every editable piece has an id and it answers
  `{reply, proposal: {ops}, apply_pending}`. Ops: `add` (to one of the 7 line lists, optional
  position), `replace` / `delete` (one target), `set_field`, `set_row`. The server validates
  every op against the contract it was sent (all-or-nothing) and builds the Hebrew description
  (where / before / after) shown in the proposal card. Fixed single texts can be reworded but
  not deleted (an empty value falls back to a default on the signing page); 5.1 cannot be
  deleted or preceded (the date is attached to it).
- **Apply** happens on the client (`utils/contractOps.js`, pure): only the named pieces change;
  each op carries the text it expects, so if the contract was edited by hand since the proposal
  nothing is applied and the user is told. Changing deposit % / package price / row qty or price
  clears hand-edited amount labels so the document recalculates (the card says so).
- **UI** (`components/ContractAssistant.jsx`, in the contract modal footer on the preview step):
  input + collapsible thread, proposal card with אשר ובצע / לא (typing "כן" also approves),
  "↩ חזור לפני השינוי" always visible — a stack of the state before each applied proposal, one
  step back per press (it restores the whole contract state of that moment, so manual edits made
  after that change go back too).
- **Customer side**: nothing new to render — the assistant writes into the same `texts` /
  `fields` / `rows` that the preview, `SignaturePage.jsx` and the PDF already read.
- Tested with a stubbed model (20 checks: only the target changes, bad ops reject the proposal,
  stale detection, ordering of delete+insert) and a phone-width UI run. Not yet run against the
  real model — first live use is the test of the prompt.
### Phase 89 — Guest range ("100-120") + clearer extra-phone row ✅ Built 2026-11-17 (1.19.0)
Oran (17.11), approved from text previews; he chose the LOWER number for calculations.
- **Guest range.** New column `leads.guest_count_max INT` (boot migration in `server/index.js`).
  `guest_count` stays an INT holding the lower number, so everything that already reads it — cost
  estimate (`eventCostService`), contract/price-offer prefill (`LeadCard` `guests`), event brief,
  readiness, RSVP, the assistant — keeps working unchanged. `routes/leads.js` `parseGuestRange()`
  turns "100-120" / "100 – 120" / "120-100" / "100" into {min, max} on POST and PATCH (a PATCH with
  `guest_count` always rewrites `guest_count_max`; one without it never touches it).
  Client: `utils/guests.js` `fmtGuests(lead)` → "100-120"; used in the card's מוזמנים row, the leads
  table, AI מכירות (`dayPlanService` now selects the max) and to pre-fill the edit form. The edit
  form and the new-lead form take free text with the hint "100 או 100-120".
  Not range-aware (lower number only): assistant-created leads and its lead form, WhatsApp/Gmail
  lead parsers.
- **Extra phones in the edit form** (`ExtraPhonesEdit`): the three controls shared one row and the
  phone box collapsed to a dot on a phone screen. Now name 32% / phone the rest (`type=tel`,
  placeholder "מספר טלפון נוסף") and a full-width "+ הוסף טלפון" button on its own row.
Verified: parser unit cases; headless Chromium at 360px and 1280px with stub data (range shown in
card, edit form pre-filled "100-120", PATCH carries the typed range, box widths 95/193px on phone).
The migration and a real save were not run against the production DB from this session.

### Phase 81b — Desktop: nav on the standalone lead tab; "לא סגרו" dialog fits short windows ✅ Built 2026-11-16 (1.18.1)
Oran (16.11, Windows laptop, Edge/Chrome): (1) the "סיבת אי-סגירה" dialog could not be confirmed —
nine reasons + textarea ≈ 620px, centred with no scroll, so on a short viewport (Windows display
scaling) the buttons were below the screen. `LostModal`: `max-h-[calc(100dvh-1.5rem)]` flex column,
only the reasons list scrolls, buttons pinned. Not a Mac/PC browser difference — only window height.
(2) No bottom nav in the lead card on desktop: a lead clicked in the list opens in its own tab at
`/leads/:id` (`LeadDetailPage`), a route that never rendered `AppShellNav` (Phase 81 was checked
through `/?lead=`). The route now renders the nav; calendar opens over the card as elsewhere; any
other tab does `window.location.assign(path)` in that tab (the card's own close would close the
whole browser tab). Verified in headless Chromium at 1280×560 and 1280×900 with stub data.

### Phase 88 — לשונית וואטסאפ: the business WhatsApp inside the CRM ✅ Built 2026-11-16 (1.18.0)

Asked by Oran 2026-11-16; mock-up approved the same day
(https://claude.ai/artifact/4xc86jdwZwUxgefAaJ9vNE).

- **Nav tab** "💬 וואטסאפ" — **sales mode only**, second in the row (after לידים). Red badge =
  **unread** inbound WhatsApp messages (`messages.is_read = false`), polled every 30 s
  (`GET /api/whatsapp/unread-count`) and refreshed at once when a chat is opened
  (`crm-wa-read` window event). With seven or more tabs the labels shrink to 10 px on a phone
  (`compact` in `NavBtn`) and "הפעילות שלי" may wrap to two lines; other modes are unchanged.
- **Page** `/whatsapp` (`client/src/pages/WhatsAppPage.jsx`) — one conversation per lead, newest
  first (`GET /api/whatsapp/inbox`, up to 500). Phone: the list, and a tap opens the chat full
  screen (`?chat=<leadId>`, the back gesture returns to the list). Desktop: list on the right,
  chat beside it.
- **List row**: name (phone when there is no name), last message, time, green count of unread
  messages, event type · stage. Filters: הכל / לא נענו · N / שלי (leads assigned to me); search
  by name or phone.
- **"לא נענו" highlight** (orange row + "מחכה לתשובה <time>"): the customer wrote last and no one
  answered — also when the message was already read ("נקראה, מחכה לתשובה"). Rules:
  the chatbot's automatic greeting / follow-up (`wa_chatbot_greeting` / `wa_chatbot_followup`)
  do **not** count as an answer; the highlight is shown only while the customer's last message
  is at most **14 days** old (`WA_AWAIT_DAYS` in `routes/whatsapp.js`) so old threads that
  ended on the customer's "תודה" do not light up the list.
- **Open chat**: WhatsApp-style bubbles in chronological order (newest at the bottom — unlike
  the lead card tab, which stays newest-first), day separators, files and voice notes through
  the lead card's `WaBubbleBody` (now exported), sender's name on outbound messages.
  Composer: text + file attachments, sent with the existing `POST /api/whatsapp/send` and
  `/send-file` — so every message is saved in `messages` and appears on the lead card. The
  reply goes to the contact who wrote last (`contact_value` of the last inbound message);
  with no inbound message, to the lead's phone. No "are you sure" popup here — the send button
  sends (Enter adds a line).
- **Read state**: opening a chat calls the existing `POST /api/leads/:id/read` (same as opening
  the lead card), again whenever a new customer message arrives while the chat is open.
- "כרטיס ליד" opens the lead with `openLead` (closing the card returns to the chat).
- Not included: groups (still filtered out on receipt), conversations with numbers that are
  not leads (every inbound number already becomes a lead), a manual "handled" mark.
- No DB changes. Verified: both queries on a scratch Postgres (bot reply ignored, read-but-
  unanswered, 14-day cut-off), client build + headless Chromium screenshots (phone + desktop)
  against mocked API. NOT verified against production data or a real send.

### Phase 87 — Recording retention: audio is deleted, the text stays ✅ Built 2026-11-16 (1.17.0)
Oran's rule (16/11, after the Supabase storage quota filled up and blocked all uploads):
- **Lead that did not close** (stage `lost`): the call recordings are deleted **one month** after
  the lead was marked lost. Only the text remains — for improving sales with AI.
- **Event that ended** (stage `completed`): the recordings may be deleted **two months** after the
  event was completed; only the text remains.
- Open leads and events in production keep their recordings. Private calls (no lead) are untouched.

"The text" = the transcript (`calls.transcript` and the `[[TRANSCRIPT]]` part of the timeline
entry), the AI summary and the analysis — all kept permanently.
Implementation: `services/recordingRetention.js`, run 10 minutes after boot and every 24 h.
The clock starts when the lead entered the stage (latest `lead_stage_history` row; fallback
event date / `updated_at`) and the call itself must also be older than the period, so re-opening
a lead protects its recordings. Safety: audio is deleted only when a transcript exists (or the
call was under 15 s and has nothing to transcribe) — a longer call without a transcript is kept.
Deleting = remove the file from the bucket (`deleteStored`, fails loudly), drop the `files` row,
`calls.recording_file_id = NULL` + `recording_deleted_at`, and the `[[REC:id]]` marker in the
timeline becomes "🗑️ ההקלטה נמחקה לפי מדיניות השמירה — המלל נשמר". Deletion is permanent.
Also: Supabase storage ran out on 16/11 (`exceed_storage_size_quota`) — recordings that failed
to save stay at Twilio and are retried; quota failures do not use up the retry budget.

### Phase 86 — Dialer call mirrored in the CRM bar; no double ring on phones; recordings retried ✅ Built 2026-11-16 (1.16.0)
Oran, 16/11 (preview of the bar approved the same day).
**Call bar for app calls.** On a phone with the ProEvent Dialer app the call runs in the app and
the lead stays open in the CRM: `CallBar` shows the same draggable dark bar — name, "בחייגן ·
timer", רמקול / השתק / חייגן (fronts the app via `proeventdialer://open`) / נתק. Transport:
the app posts its call state to `POST /calls/app/state` and long-polls `GET /calls/app/poll`
(25 s); the CRM polls `GET /calls/app/state` (1.5 s during a call, 4 s idle, only when the tab is
visible) and sends `POST /calls/app/command`. State lives in memory (`appCalls`, single web
instance, 70 s TTL). "נתק" also ends the live call at Twilio so it works even if the app is
unreachable. Android: the app re-opens `/?lead=ID` after dialing from a link; iPhone cannot
switch apps by itself (one tap on "◀ ProEvent"). Remote speaker/mute are not device-tested yet.
**Double ring.** A phone whose user has the app no longer registers the browser softphone
(`viaApp` in CallContext) — the incoming call rang twice (Apple banner + CRM prompt).
`<Client>` now also carries `displayName`; the app uses it as the CallKit caller name only when
`CALLKIT_CALLER_NAME=1` (off by default: a Hebrew CallKit handle is untested and outgoing calls
with a name handle were rejected by CallKit).
**Recordings.** Gili's 13-minute call got "(שיחה קצרה — ללא סיכום)" and no recording: the
pipeline failed before our copy was stored. `downloadRecording` now retries (3 tries, 180 s
timeout); a failed pipeline is labelled "⚠️ ההקלטה עוד לא עובדה" and stored on the call
(`recording_attempts`, `recording_error`); `retryFailedRecordings` runs every 10 min (and 90 s
after boot) over the last 14 days while Twilio still holds the recording (we delete Twilio's
copy only after ours is saved), up to 5 attempts — so the lost call is picked up after deploy.
Dialer app the same day: build 9 on TestFlight (the SDK plays a bundled `ringtone.wav` as the
outgoing ringback on iPhone), CallKit handle = number, OTA updates are fetch-only.

### Phase 85 — Dialer app: blocked users locked out, inbound calls ring in the app with a lead link ✅ Built 2026-11-14 (1.15.0)
Oran, 14/11. (1) **Blocked = blocked everywhere**: `/calls/token` and `/calls/config` answer 403
for a blocked user (`BLOCKED_MSG`), blocking a user in the admin screen clears
`app_registered_at`, and the ring plan already skipped blocked users. The dialer app (OTA #1 on
build 8) unregisters its push and returns to the login screen on 401/403, and login itself is
refused for blocked users. (2) **Inbound through the app**: `buildRingPlan` rings a user who has
the app registered as a Voice client only (no PSTN leg to their mobile) — owner first, then the
queue — so a business call is recognisable as such and never mixes with personal calls; if the
app does not answer within its timeout, the same person's mobile rings as a backup before the
next teammate (Oran's choice, same day); users without the app keep mobile + browser. `<Client>` now carries `leadId`; the app shows
"פתח כרטיס ליד ב-CRM" on the ringing screen and during the call (opens `/?lead=ID`).
Build 8 of the app (v1.1.0, expo-updates 57.0.28) shipped the same day: iOS → TestFlight,
Android APK via Expo; from here JS changes go out with `eas update`.

### Phase 84 — נוכחות: NFC clock-in/out + vacation & sick days ✅ Built 2026-11-14 (1.14.0) — approved by Oran and merged to main the same day
(Was written as "Phase 83 / 1.13.0" on the branch; renumbered at merge because "פתיחת יום" took 83 / 1.13.0 meanwhile.)
Oran: "מודול של כניסה ויציאה לעובדים על ידי זה שיצמידו את הטלפון ל-NFC בכניסה לעסק או על הבר…
שיכלול גם חופשים וימי מחלה שהעובדים מזינים… לפי התוכנה הכי טובה שקיימת היום, ממשק ממש פשוט."
Mock-up (4 screens): https://claude.ai/artifact/Wh99AD1SvqxDH9ccTJsAgn

**Oran's decisions (2026-11-14):** (1) the punch happens at once on the tap, no confirm button;
(2) vacation AND sick both need approval; (3) every manager-role user approves (admin / manager);
(4) defaults 150 m radius and 14 h "missing clock-out" are fine.

**As built** (differences from the spec below are listed here; the rest is as specified):
- Files: `server/routes/attendance.js` (schema `SCHEMA_SQL` run on the boot migration chain, API,
  `runOpenShiftCheck` every 30 min), `client/src/pages/attendance/{ClockPage,MyHoursPage,AttendancePage}.jsx`,
  `client/src/utils/attendance.js`; wiring in `server/index.js`, `App.jsx` (routes `/clock`,
  `/my-hours`, `/attendance`; nav tabs "שעות" for clocking users in every mode and "נוכחות" with a
  pending badge in ניהול; both added after the mode's own tabs, which are unchanged).
- Sick days are a request like vacation (pending → approved / rejected); the employee can withdraw
  a pending request. `days` is stored per absence: range length by default, 0.5 for a half day,
  and for a multi-day range the employee types how many work days it is (a manager can change it
  on approval through the API).
- Balances: per employee a `balance_date` + the balances true on that date; from then vacation
  accrues quota/12 per full month, sick 1.5 per full month capped at 90, approved days are deducted.
  Balances show "—" until a manager sets them.
- `/clock` removes the token from the address as soon as it loads, so a tab reloaded by the phone
  never punches again; a second tap within 2 minutes changes nothing; "ביטול" works for 20 s on
  the server (10 s shown).
- Until the venue position is saved (נוכחות → הגדרות → "אני עכשיו בעסק"), punches are accepted from
  anywhere — the setup screen says so. GPS accuracy (up to 200 m) is given as slack so a poor fix
  does not lock out someone who is there.
- Flags are per side (`in_flag` / `out_flag`); approving a "new device" punch registers that phone;
  a manager can reset an employee's registered phone.
- Clock-only users: permission "נוכחות בלבד" (`attendance`) in הגדרות → משתמשים. `requireAuth` answers
  403 to such a user for every API except `/api/attendance`; the client shows them only `/clock`
  and `/my-hours`. The per-user switch "מחתים נוכחות", the balances, the tags and the venue are in
  נוכחות → הגדרות (not in the user form, which is unchanged apart from the new permission).
- Managers are told by WhatsApp (existing task-nudge queue) about a new request, a flagged punch
  and a missing clock-out; the employee is told when a request is decided.
- Excel: month summary and per-employee day list (CSV with BOM, built in the browser).
- Verified on a scratch Postgres only: 47 API checks (permissions, punch in/out, double tap, undo,
  radius, no-location and new-device flags, missing clock-out → fix request → approval with audit
  row, absences and balances, manual add/edit) and the screens in headless Chromium at phone size.
  NOT verified: a real NFC tag on a real phone, GPS behaviour on iPhone Safari, the certificate
  photo upload to Supabase, and the WhatsApp notifications (no Green API in the test).

**Scope (his words):** permanent employees only ("עובדים קבועים"), not every worker. Today only the
office staff have CRM users; a permanent employee without one gets a clock-only user.

**Research — what the leading apps do** (Connecteam, Homebase, Deputy, Jibble, Buddy Punch):
one-tap clock-in with no screens to click through; hours logged automatically into a timesheet the
employee can see; employee asks for a correction, manager approves, every edit is logged; time off
requested in-app with the balance shown and updated automatically; the manager gets alerts (missed
punch, request waiting) instead of hunting; a "who is working now" view. Those are the patterns
copied here — nothing else from those products (no scheduling, no payroll, no selfie/biometrics).

**Hardware:** passive NFC tags (NTAG213/215), anti-metal + PVC/waterproof for the bar. Each tag is
written once (NFC Tools app) with `https://www.proevent.co.il/clock?t=<token>` and locked. No app
install: iPhone and Android open the URL on tap.

**Employee flow**
1. Tap the tag → `/clock?t=…` opens. Not logged in → login, then back to the same URL (sessions
   are 30-day sliding, so this happens about once).
2. The punch happens **on open**, no button: no open shift → clock-in; open shift → clock-out.
   Big confirmation ("נכנסת למשמרת 18:02 · הבר"), with "ביטול" for 10 seconds.
3. A second tap within 2 minutes of the previous punch is ignored (shows the current state) so a
   double tap cannot open-and-close a shift.
4. New tab "שעות" (`/my-hours`): this month's days (in–out, total), month total, vacation balance,
   sick balance, buttons "דיווח חופשה" / "דיווח מחלה", and "בקשת תיקון" on a day with a problem.

**Anti-fraud (the tag URL can be saved and opened from home)**
- Location: the browser's GPS position is taken with the punch and must be within a radius of the
  venue (setting, default 150 m). Outside the radius → refused with a clear message.
- Location refused / unavailable → the punch is saved but flagged "ללא מיקום" and waits for a
  manager's approval.
- Device: the first phone a user punches from is registered; a punch from another phone is saved
  flagged "מכשיר חדש" for manager approval (approving registers the new phone).
- Upgrade path, not in v1: NTAG 424 DNA tags (one-time cryptographic URL per tap).

**Absences (entered by the employee)**
- Types: חופשה, מחלה. From–to dates, optional half day, optional note.
- מחלה: a request like vacation (changed by Oran — see decisions above); the employee is asked to
  attach a photo of the doctor's certificate (stored in `crm-files`, opened by managers through a signed link).
- חופשה: a request — status ממתין → אושר / נדחה by a manager; counts against the balance only
  when approved.
- Balances: sick days accrue 1.5 per full month up to 90 (חוק דמי מחלה); vacation = a yearly quota
  the manager sets per employee (the legal entitlement depends on seniority and work week, so it is
  not computed). Each employee has an opening balance the manager types in once. The system counts
  **days only** — it does not compute sick pay (day 1 unpaid, days 2–3 at 50%) or overtime pay;
  that stays with payroll / the accountant.

**Manager screen** — new tab "נוכחות" in ניהול mode (admin / manager):
- "במשמרת עכשיו": who is clocked in, since when, which tag.
- "ממתין לטיפול": vacation requests, missing clock-outs, correction requests, flagged punches —
  each closed with one tap.
- "סיכום החודש": per employee — hours, vacation days, sick days; tap a row for the day list with
  edit; "הורדה לאקסל" (same CSV-with-BOM approach as the daily report, Phase 78).
- Manual add/edit of a punch: managers only, a reason is required, and the old and new values are
  kept (who, when). Punches are never deleted — a cancelled one is marked void. Attendance records
  must be kept for years (חוק שעות עבודה ומנוחה §25 / חוק הגנת השכר), so nothing is hard-deleted.
- Missing clock-out: a shift open more than 14 hours (setting) is marked "חסרה יציאה" — it is NOT
  closed automatically. The employee proposes the time ("בקשת תיקון"), the manager approves.
- Notifications to managers go by WhatsApp through the existing reminder channel.

**Who clocks:** per-user switch "מחתים נוכחות" in הגדרות → משתמשים. New role `attendance` = sees only
`/clock` and "שעות" (for a permanent employee who is not a CRM user).

**Data model (new tables; existing tables untouched except `users`)**
```
attendance_tags:    id, token (unique, random), label ('כניסה' | 'הבר'), active, created_at
attendance_shifts:  id, user_id, clock_in_at, clock_out_at,
                    in_tag_id, out_tag_id, in_lat, in_lng, in_accuracy_m, out_lat, out_lng, out_accuracy_m,
                    in_device, out_device, flag ('no_location' | 'new_device' | NULL),
                    status ('ok' | 'pending' | 'void'), source ('nfc' | 'manual'), created_at
attendance_edits:   id, shift_id, edited_by, edited_at, reason, old_in, old_out, new_in, new_out
attendance_fix_requests: id, shift_id, user_id, proposed_out, note, status, decided_by, decided_at
attendance_absences: id, user_id, type ('vacation' | 'sick'), from_date, to_date, half_day, note,
                    file_path, status ('pending' | 'approved' | 'rejected'), decided_by, decided_at, created_at
attendance_devices: id, user_id, device_id, label, approved_at
users (+):          attendance_enabled BOOL, employment_start DATE, vacation_quota_days NUMERIC,
                    vacation_opening NUMERIC, sick_opening NUMERIC
settings:           venue lat/lng, radius_m (150), open_shift_alert_h (14)
```
All times stored as TIMESTAMPTZ, displayed in Israel time (`utils/israelTime.js`). A shift belongs
to the calendar day of its clock-in (night shifts that end after midnight stay on one row).

**API (`/api/attendance`, require auth):** `POST /punch` {token, lat, lng, accuracy, device} ·
`POST /punch/:id/undo` · `GET /me?month=` · `POST /absences` · `POST /fix-requests` ·
managers: `GET /now` · `GET /pending` · `POST /pending/:kind/:id/decide` · `GET /month?month=` ·
`GET /user/:id?month=` · `PUT /shifts/:id` · `POST /shifts` · `GET/POST /tags` · `PUT /users/:id/settings`.

**Not touched:** the existing "שעות" estimate in ניהול (heartbeat sessions, Phase 78) stays exactly
as it is. Whether clocked hours should replace it for clocking employees is an open question for
Oran — to be decided only after the module runs for a while.

**Still open for Oran:** should clocked hours replace the ניהול hours estimate for clocking
employees (untouched for now).

**Go-live steps (after merge):** order + write the tags (נוכחות → הגדרות → נקודות החתמה → copy the
link → NFC Tools → lock), save the venue position while standing in the venue, mark who clocks and
type each employee's balances.

### Phase 83.1 — Package offers showed ₪1,950 everywhere ✅ Fixed 2026-11-15 (1.13.1)
`offerTotal()` summed the offer's `rows`, but a "package" offer keeps its price in
`fields.packagePrice` (incl. VAT unless `packagePriceIncl === false` / `withVat === false`) and
its rows are only the untouched template — so every package deal showed the template's ₪1,950
(day plan, morning WhatsApp, deal advisor, assistant). New `offerAmounts(rows, fields, offerType)`
in `services/salesAdvisor.js` returns `{ subtotal, total }` for both kinds; `offerTotal` and
`contractTotal` route through it, every caller passes `offer_type`, and `eventCostService` uses
the package subtotal when costing from an offer.

### Phase 83 — "פתיחת יום": ranked day plan for sales ✅ Built 2026-11-14 (1.13.0)
Oran: the morning WhatsApp did not reflect the most urgent things to do. Reworked around a
ranked plan, defined with him (`services/dayPlanService.js`, one SQL over active leads +
plain-JS scoring):

1. **📝 חוזים שנשלחו וטרם נחתמו** — opened-but-unsigned first (`contract_views`), then oldest
   contract. Cap 10.
2. **📅 אירועים קרובים** — event within 60 days, soonest first. Cap 8.
3. **🤝 הכי בתהליך** — engagement score (`WEIGHTS`): offer sent +30, meeting held +25 (or
   booked +15), +5 per real contact in 14 days (max +25), customer wrote in 7 days +10,
   contact ≤3 days +10, >14 days −15, negotiation +10, AI temperature hot +10 / warm +5 /
   cold −10. Threshold 25, cap 20. A lead with an offer but no meeting ranks lower — never
   excluded (Oran's rule).
4. **⏳ הכדור אצלנו** — every "the ball is with us" signal, sources: last contact inbound and
   unanswered (question mark flagged), task due today/overdue, contract opened ≥1 day ago with
   no outbound since, meeting held but no offer / stage meeting-negotiation without offer,
   "נקבעה פגישה" with no calendar meeting, no contact after a meeting (≤10 days), offer ≥7 days
   with no progress, `calls.analysis.next_steps` of the last call (≤14 days), and AI-extracted
   open asks (below). Ordered by `WAIT_RANK`. Cap 10. **Not deduped** against 1–3 (it is the
   to-do list; marked "גם ב: <section>").
5. **💰 העסקאות הגדולות** — top 5 by expected profit = pre-VAT subtotal (contract, else latest
   offer) − `event_costs` estimate; deals without an estimate rank after, by amount. May repeat.

Leads appear once across 1–3 (first qualifying section); `more[key]` counts real overflow only.
**Extras** for the screen only: new leads with no outbound contact, meetings today/tomorrow,
contract viewed-not-signed, overdue tasks, offers ≥10 days without a contract, no contact
>14 days.

**Open asks (AI).** `services/openAsksService.js` — once a day before the morning briefings
(`prepareMorningData` in `salesBriefingService.js`, also `POST /api/sales/day-plan/refresh` for
managers): for each active lead with activity in the last 7 days whose extraction is older than
that activity, gpt-4o-mini reads WhatsApp both ways + interactions (notes marked "הערה פנימית
של הנציג") + call summaries and returns up to 3 "we still owe this" items → `lead_open_asks`
(`lead_id PK, items JSONB, generated_at`). Max 60 leads per run.

**Expected profit.** `eventCostService.generateEventCosts` now falls back to the latest price
offer when the lead has no contract (same fields: guests, chefMenu, barMenu, pre-VAT subtotal),
so open deals can be costed from the knowledge-base cost model. `estimateCostsForOpenDeals`
(same morning prep) fills up to 15 open deals that have no `event_costs` yet; stops quietly when
no cost model document exists.

**WhatsApp (morning only).** `buildDayOpenerText`: header with counts + link to
`/sales-worklist`, then the five sections, one fact line per lead (type · event date (year
when not this year, 🔴 within 14 days) · what was sent · meeting ✓ · last contact · ₪K) and the
lead link; section 4 shows the top reason (+N במסך). The evening briefing is unchanged
(`buildBriefingText` over `getWorklist`). `GET /api/sales/briefing-preview?kind=morning` renders
the new text.

**Screen.** `/sales-worklist` ("AI מכירות" in the nav) → "☀️ פתיחת יום": `GET /api/sales/day-plan`,
the five sections as collapsible cards with the score breakdown, every waiting reason with its
source tag, פתח ליד / וואטסאפ / שיחה buttons, then the extras collapsed. "תובנות AI" tab
untouched; `/api/sales/worklist` kept. Preview approved from Playwright screenshots (phone +
desktop, sample data); SQL verified on a scratch Postgres 16 with the project's migrations.
### Phase 82 — Several assignees on one task ✅ Built 2026-11-14 (1.12.0)
Oran: "אני רוצה שעל משימה אחת יהיה ניתן לבחור כמה אחראים". His choices: **one shared task** — whoever
marks done / postpones / cancels does it for everyone — and **every task type** (lead tasks, תפעול
tasks, periodic maintenance, faults).
- **DB**: `extra_assignees INT[] NOT NULL DEFAULT '{}'` on `tasks`, `op_tasks`, `op_maintenance`,
  `op_faults`. The first assignee stays in the old column (`assigned_to` / `assignee_id`), so all
  existing data and code paths keep working. Helpers in `server/utils/assignees.js`
  (`has`, `hasNot`, `ids`, `names`, `fromBody`, `setExtras`).
- **API**: create/update accept `assignee_ids` (array, first = main); the old single field still
  works (AI chat, WhatsApp follow-up link). Lists return `assignee_ids` and the name field
  (`assigned_name` / `assigned_to_name` / `assignee_name`) is now all names, "שיר, גילי".
- **Where every assignee counts**: המשימות שלי + the overdue gate/badge (`myTasks.js`), permission
  to act, משימות page filter, תפעול person filter, AI chat "my tasks", production briefing, the
  due-time WhatsApp reminder (one message per assignee, 4 s apart) and the daily overdue digest
  (each assignee gets it; escalation skips a giver who is himself an assignee). "משימות שנתתי" hides
  a task when the giver is one of its assignees.
- **UI**: `AssigneesSelect.jsx` — the same select as before; once someone is chosen a small
  "+ אחראי נוסף" link adds another select (× removes). Used in the lead-card new/edit task, משימות
  edit, and תפעול new/detail for tasks, maintenance and faults.
- Also fixed on the way: toggling a maintenance item's status (`PUT` with only `status`) used to
  wipe its assignee.
- Not changed: "משימות שהושלמו" in ניהול is still credited to the main (first) assignee; the AI
  assistant still creates tasks with a single assignee.
- Verified on a scratch Postgres (37 checks: create/edit/list/filter/complete per type, old-client
  bodies, reminder + digest queries) and rendered from the real code — not on production data.
### Phase 81 — Bottom nav inside the lead card + calendar over the card; readable month view on phones ✅ Built 2026-11-14 (1.11.0)
Oran (14.11), approved from text previews (he rejected a 🤝 icon on meeting chips — colour + name only).

**Nav inside the lead card.** Goal: check the calendar during a call without leaving the card.
- The card no longer covers the bottom nav: `LeadCard` root is `fixed inset-x-0 top-0` with
  `bottom: var(--crm-nav-h)`; `AppShellNav` publishes its own height in that CSS variable
  (ResizeObserver; removed on unmount, so routes without the nav keep a full-screen card).
- `utils/leadCardNav.js` — tiny store: open cards register (name + close). `AppShellNav.go(path)`:
  no card open → plain navigate; "לוח שנה" → `openCalendarOverCard()`; any other tab →
  `closeAllLeadCards()` and navigate once the cards' back-guards have popped their history entries
  (`afterBackGuardsSettle` in `hooks/useBackGuard.js`, ≥220ms so LeadsPage's own return-to-origin
  navigation runs first and the tapped tab wins).
- Calendar over the card: `AppShellNav` renders `<CalendarPage />` in a `fixed z-[56]` layer that also
  ends above the nav, with a sticky bar "× חזרה ל<lead name> · 📅 לוח שנה". The card stays mounted
  underneath (call in progress, half-typed text survive). The phone's back gesture closes the layer
  (`useBackGuard`). A lead tapped inside that calendar opens its own card on top; its × (or tapping
  "לוח שנה" again) returns to the calendar. A card opened from the /calendar page itself: tapping
  "לוח שנה" just closes it.

**Month view on phones** (`AppCalendar.jsx`, `< sm` only — desktop unchanged): grid runs edge to edge
(`CalendarPage` `-mx-4`, no rounded card), cells `p-px` / `min-h-[104px]`, chips 11px, clipped at the
edge instead of "…", up to 5 per day then "+N" (desktop still 3), and `shortTitle()` drops a leading
"פגישה עם/אצל " (keeping a ❌/✅ mark) so the name is what fits. Day sheet and event details keep the
full title.

Verified in headless Chromium at 360px and 1280px against the built client with stubbed API data
(calendar, card + nav, calendar over card, × back to the card, tab → page closes the card). Not
verified on a real iPhone/Android or against production data.

### Phase 80 — Worklist/briefing: "נעלם / לא עונה" no longer counted as "contract sent" ✅ Built 2026-11-14 (1.10.1)
Oran: the WhatsApp briefing listed leads under "חוזים שנשלחו וטרם נחתמו" that never got a
contract. Cause: `classify()` in `services/salesAdvisor.js` put every lead in stage
`process_no_answer` into tier 1, on the assumption that the stage (which sits after
`contract_sent` in the pipeline) implies a contract. It does not — a lead can go quiet at
any point. Fix: tier 1 = an unsigned `contracts` row (and no signed one) **or** stage
`contract_sent`; a `process_no_answer` lead is classified by what was actually sent
(contract → 1, price offer → 2, otherwise 3 with reason "בתהליך ונעלם / לא עונה", shown
as "נעלם / לא עונה" in the WhatsApp item). Affects `/api/sales/worklist`, the AI-sales
screen and both briefings; no UI change.

### Phase 79 — הפעילות שלי: unanswered calls, clickable lists, counter audit ✅ Built 2026-11-11 (1.10.0)
Oran: add unanswered outbound calls to הפעילות שלי; clicking calls / unanswered / meetings booked
opens the list of leads (lead name → card, "התקשר" → call through the app); and check the numbers —
"it feels like there should be more" (e.g. a meeting he booked for someone else).
- **New tile "שיחות שלא נענו"** (`calls_unanswered`, הפעילות שלי only, not a ניהול column): outbound
  system dials that did not end `completed` with a duration (and are not still in progress) + manual
  "לא ענה" attempts (`call_attempt`, source ≠ twilio).
- **Lists**: `GET /api/analytics/my-activity/list?kind=calls|unanswered|meetings_booked&from&to[&user=]`
  (managers may pass `user`). `ActivityListModal.jsx` — lead name opens the card (`openLead`, returns
  to the list: `?list=` is kept in the URL), `CallButtons` (now exported from `LeadCard.jsx`) dials.
  Meetings rows show what was booked (booking-note text) and a "בוטלה" pill when no meeting row exists.
- **Counter audit (by code + scratch DB, not on production data)** — fixes in the shared
  `computeEmployeeActivity` / `computeLeadActivity`, so ניהול numbers change too:
  - *פגישות נקבעו* was counted from `meetings.booked_by`; the row is deleted when a meeting is cancelled
    or the lead moves to לא סגרו, so bookings disappeared. Now counted from the persistent booking note
    (`type='meeting' AND source='calendar'`, `created_by` = the booker) — includes bookings for another host.
  - *דקות שיחה*: unchanged — each call is rounded to a minute on its own (min 1). A sum-of-seconds
    version was proposed and **rejected by Oran** ("תשאיר את העיגול שקיים היום").
  - *הערות* included system-written notes in the user's name (stage change, contract sent, booking…);
    now only human notes (`HUMAN_NOTE`).
  - Customer lines showed "אין מענה ×2" for one unanswered system dial (call row + its auto note);
    attempts now count only manual ones.
  - Unchanged by design: "שיחות שבוצעו" = answered outbound; minutes also include answered inbound;
    "שיחות שתועדו" = manual call logs.

### Phase 78 — Work hours: 30-minute gap; daily report per employee ✅ Built 2026-11-10 (1.9.0)
Oran: ניהול showed 210 hours for Shir last month — not plausible. Cause: a "session" was first
ping → last ping with any gap up to **2 hours** bridged (`routes/presence.js`), so scattered
glances at the CRM through the day (and evening) became one long work day.
- **Gap = 30 minutes** (his choice): `presence.js` extends a session only if the previous ping
  was ≤ 30 min ago; `SESSION_GAP_SEC` in `analytics.js` (the estimate from action timestamps) is
  30 min too, with a 5-minute floor per estimated session.
- **Past days**: `user_sessions` keeps only start/end, so sessions merged under the 2-hour rule
  cannot be split. For days before `TRACKED_FROM_DAY = 2026-11-11` the hours ignore the heartbeat
  sessions and are re-estimated from action timestamps (interactions, WhatsApp, tasks, files,
  contracts… plus call start and end, so talk time is inside) with the 30-minute rule — shown
  with ≈ and a tooltip. It is an approximation (work done without touching the CRM is not seen).
- **Daily report** (`components/DailyReportModal.jsx`, button "📄 דוח יומי" beside the employee's
  name in ניהול): one row per calendar day of the selected range — date, weekday, actions (the
  ניהול total: all metrics except talk minutes), talk minutes — empty days shown as "—",
  Fri/Sat shaded, a totals row with the number of active days, and "הורדה לאקסל" (CSV with BOM,
  built in the browser). New range preset "מתחילת החודש".

### Phase 77 — ניהול: view the work of blocked employees ✅ Built 2026-11-10 (1.8.0)
Oran (10.11): once an employee is blocked their row vanished from ניהול → פעילות עובדים, so
their past work could not be reviewed. Approved from a text preview.
- `GET /analytics/employee-activity?blocked=1` also returns blocked users, each row flagged
  `blocked`. Without the flag the endpoint behaves as before (`computeEmployeeActivity`
  `includeBlocked` option; "הפעילות שלי" is unaffected).
- `ManagementPage.jsx`: toolbar dropdown "עובדים חסומים" — ללא (default, page as before) /
  כל החסומים (n) / one blocked user. Chosen rows are added in grey with a "🚫 חסום" tag, listed
  after the active employees, expandable to days and handled customers like any row. A blocked
  row with no activity is not painted red. The dropdown only appears when blocked users exist.
- Blocking itself is unchanged (login, tasks, briefings, calls).

### Phase 76 — "התקשר" on iPhone goes through the dialer app; button never hidden by a failed config fetch ✅ Built 2026-11-09 (1.7.1)
Gili (iPhone, has the app): the "התקשר" button vanished from a lead card. Two causes fixed:
(1) `CallButtons` returned null whenever `/calls/config` had failed once (weak mobile network),
and the context never retried — now the previous config is kept on error and the fetch retries
after 5s and on returning to the foreground; (2) app routing was Android-only — iPhone users
with the app registered now also dial through the ProEvent Dialer deep link (`CallButtons` and
`/call/:leadId`), and the button is enabled for them even when the browser softphone is not
ready. Desktop and users without the app are unchanged.

### Phase 75 — Meeting shows who booked it ✅ Built 2026-11-08 (1.7.0)
Oran: when he books a meeting for Gili, she should see that he booked it. `meetings.booked_by`
was already stored; now `GET /calendar/meetings/:eventId/details` also returns `booked_by_name`,
and the violet meeting box on the lead card shows "מקיים/ת: גילי · נקבעה ע״י אורן" (the suffix
only when booker ≠ host). The "📅 פגישה נקבעה" interaction line gets "| נקבע ע״י: <name>" under
the same condition. Google event description deliberately unchanged (customers see it).

### Phase 74 — Schedule meeting: end time auto-fills to start + 45 min ✅ Built 2026-11-08 (1.6.0)
Oran (08/11): when booking a meeting and picking the start time, the end should be set
automatically 45 minutes later (pick 19:00 → end 19:45). `ScheduleMeetingModal` (LeadCard.jsx):
`onStartChange` sets end = `addMinutesToTime(start, MEETING_DEFAULT_MINUTES)` (45; wraps past
midnight); default opens as 10:00–10:45 instead of 10:00–11:00. The end field stays editable —
a manual end is kept until the start is changed again. The postpone (דחיית פגישה) modal and
event-brief times are unchanged.
### Phase 73 — Leads list shows the lead name, event name underneath ✅ Built 2026-11-06 (1.5.0)
Oran (29.10 + 6.11): editing a lead's name did not show in the list because the "שם האירוע"
column rendered `event_name || name`, and leads from the voicemail/call parser carry a
short event_name ("נועם"). Approved from a text preview: `LeadsPage.jsx` now renders
`name || event_name` as the main line and, when both exist and differ, a small grey
"🎉 event_name" line under it. All lead lists, desktop and phone.

### Phase 72b — Extra-phone row: delete button pushed off-screen ✅ Built 2026-11-06 (1.4.9)
Follow-up to Phase 72: in ✏️ עריכה → טלפונים נוספים the same long label made the row wider than
the screen, so the 🗑️ button was unreachable and the contact could not be removed.
`ExtraPhonesEdit`: label `min-w-0 max-w-[45%] truncate` (full text in tooltip), value
`min-w-0 truncate`, button `shrink-0`.

### Phase 72 — Recipient picker blown up by a long contact label ✅ Built 2026-11-06 (1.4.8)
Oran + Gili (6.11): choosing "שלח הודעת וואטסאפ" on איריס showed a wall of page text under the
second phone number. The extra contact 0545552607 (`lead_contacts`) has a `label` that holds a
whole page of pasted text, and `ContactCheckList` rendered "label (phone)" unbounded.
`LeadCard.jsx` `ContactCheckList`: phone first (ltr), label after it, truncated to one line
(60 chars, full text in the tooltip). `routes/leads.js` POST contacts: label collapsed to one
line and capped at 60 chars. The bad label on איריס stays until the contact is removed and
re-added (or edited) — the picker now just shows it shortened.

### Phase 71 — Meeting via WhatsApp failed on a bad lead email ✅ Built 2026-11-06 (1.4.7)
Oran (6.11): "קבע פגישה → וואטסאפ" showed "Invalid attendee email". `bookLeadMeeting`
(`routes/calendar.js`) always passed `guestEmail || lead.email` to Google as an attendee; leads
from the call parser can carry junk there, and Google rejects the whole event. Now the address is
validated first: invalid/empty → no attendee (WhatsApp invite works, Google event still created);
when the user chose the email invite with no valid address → 400 with a Hebrew message
("כתובת האימייל של הליד לא תקינה (…)" / "לליד אין כתובת אימייל"), which the dialog already shows.

### Phase 70b — Call bar on phones: vertical-only drag, stays centred ✅ Built 2026-11-02 (1.4.6)
Oran: on the phone a touch threw the bar to the screen edge and it could only move up/down.
Cause: the bar is 92% of the width, leaving ~30px of sideways room, so any wobble snapped it to
an edge. Now, when there is less than 80px of sideways slack (phones), the bar stays centred
horizontally and drags only vertically — which is what frees the calendar; on wider screens it
still moves freely. Double-tap reset unchanged.

### Phase 70 — Duplicate leads: inbound call/WhatsApp lands on the open one; call bar drag fixed on iPhone ✅ Built 2026-11-01 (1.4.5)
**Duplicates.** Oran (28/10): a missed call from a customer who exists twice went into the closed
duplicate instead of the open lead. `findLeadByPhone` (phoneUtils.js — used by inbound calls,
missed-call WhatsApp, app free-dial matching and the WhatsApp pollers) now orders candidates:
open stages before `lost`/`completed`, then most recently updated, then newest id — for the
lead phone and for extra contacts alike. No change when a phone matches a single lead.
**Call bar on iPhone.** Gili: the active-call bar ended up half off the left edge and could not
be dragged. Rewritten: position stored as viewport fractions (`call-bar-pos-v2`, {fx, fy}) and
converted to px on every render with the bar's real size, so it can never be off-screen on any
screen size, orientation or zoom; pointer events with pointer capture instead of touch/mouse
pairs (reliable on iOS Safari); double-tap on the bar body resets to the default spot.

### Phase 69 — Green Invoice auth moved to Morning OAuth ✅ Built 2026-10-29 (1.4.3)
Root cause of Oran's 404: Morning (Green Invoice) retired `POST /api/v1/account/token {id,secret}`
in June 2026 ([help-center/api-updates-26](https://www.greeninvoice.co.il/help-center/api-updates-26/));
it now answers an empty 404. `getToken()` posts to `https://api.morning.co/idp/v1/oauth/token`
with `{grant_type:'client_credentials', client_id, client_secret}` (same env key/secret) and reads
`accessToken`. Resource calls (`/documents`, PDF) stay on `api.greeninvoice.co.il/api/v1`.
`GREENINVOICE_AUTH_BASE` env overrides the auth host (sandbox: `api.sandbox.morning.dev`).

### Phase 68 — Green Invoice errors say what failed ✅ Built 2026-10-29 (1.4.2)
Oran hit "GreenInvoice 404: Request failed with status code 404" on אשר וצור מסמך — the text
came from axios because Green Invoice's body was empty, so nothing said whether the token call
or the document call failed. `greeninvoice.js`: `giStep` tagged on auth / document errors,
`giErrorText()` builds "חשבונית ירוקה — <שלב>: שגיאה <status>: קוד <errorCode> — <errorMessage>",
with a hint on an empty 404 (API key/secret replaced, or GI down). Root cause of Oran's 404 still
to be read from the Railway log (`[GreenInvoice] Auth endpoint FAILED` vs `HTTP 404 — body`).

### Phase 67 — רווחים page wider than the phone screen ✅ Built 2026-10-29 (1.4.1)
Oran's phone (29.10): opening רווחים shifted the whole page right and cut it off. The cost
line "כמות × מחיר ליח' = סכום" overflowed: the `flex-1` amount input (`type=number`) keeps its
intrinsic ~150px minimum, so the row was ~450px on a 360px screen and widened the layout
viewport (same mechanism as Phase 49 on analytics). `SalesPerformancePage.jsx`: `min-w-0` on
the amount input / computed-amount span and on the row; page root `overflow-x-hidden`. Desktop
unchanged.

### Phase 66 — Common-task dropdown in the task dialogs ✅ Built 2026-10-26 (1.4.0)
Oran: when the system prompts for a task after an action, offer a dropdown of the usual tasks
besides free text. `TaskPresetSelect` (LeadCard.jsx) — options: להביא לפגישה · לעשות פולואו אפ ·
לשלוח הצעת מחיר · לשלוח חוזה — sits above the title field in `AddTaskModal` (post-call prompt,
"+ משימה", AI-advisor task) and in the follow-up step of `TaskActionModal`. Picking fills the
title, which stays editable; free text still works as before. Preset list is a constant
(`TASK_PRESETS`) — change there when Oran adds more.

### Phase 65 — Draggable active-call bar ✅ Built 2026-10-26 (1.3.2)
Oran: mid-call the softphone bar sat over the calendar and he could not see the dates. The
active-call bar (`CallBar.jsx`) is now draggable like the AI-assistant button — mouse or touch,
a ⋮⋮ grip at its edge, clamped to the viewport, position persisted in `localStorage`
(`call-bar-pos`) per browser, re-clamped on resize/rotation. Buttons keep their own taps (a drag
never starts from a button). Default spot unchanged (top centre) until the user moves it. The
incoming-call prompt and the error toast are not draggable (short-lived). Preview approved by
Oran before the push, per his rule.

### Phase 64 — "אירוע הסתיים והתקבל תשלום": full payment required + undo ✅ Built 2026-10-26 (1.3.1)
Oran (26.10): leads sometimes got the completed stage by a stray tap and he could not undo it; and
the stage must not be reachable without the full payment recorded.
- `changeStage('completed')` in `LeadCard.jsx`: if the lead is already `completed` → confirm
  dialog "לבטל את הסימון?" → `production`. If `full_payment_amount`/`full_payment_date` are
  missing → `CompleteEventModal` (amount + date, button enabled only when both are filled) →
  PATCH `{stage:'completed', full_payment_amount, full_payment_date, full_payment_confirmed:true}`.
  The הפקה-mode button stays visible on completed leads (outlined, ✓) so it can undo too.
- Server `PATCH /leads/:id`: moving into `completed` without amount>0 and date (from body or
  the row) → 400 `full_payment_required`. `full_payment_amount`/`_date` added to the
  empty-string→NULL set.
### Phase 63 — Back button + "×" returns to where you came from ✅ Built 2026-10-26 (v1.3.0)
Oran (from the phone): opening a lead from הפעילות שלי and pressing × should go back to הפעילות
שלי, and in general × should return to the previous screen; also a back button.
- `utils/openLead.js` — every in-app lead link (TaskItems, UnreadyEventsModal, PaymentSignalsModal,
  ManagementPage, MyActivityPage, SalesWorklistPage, CallBar) calls `openLead(navigate, id)`, which
  navigates to `/?lead=<id>` with router state `{ returnTo, returnMode }` (the current path and
  `crm_mode`). `LeadsPage` keeps that in a ref; its `closeLead` restores the mode and
  `navigate(returnTo, { replace: true })` — after the card's back-guard has popped its own history
  entry (it waits for that popstate, or 150 ms). Links from outside the app (WhatsApp, calendar,
  mail) carry no state, so they behave as before (card closes, leads list stays).
- Header: a "‹ חזרה" button next to the mode dropdown, on every screen — `window.history.back()`,
  so an open card closes first (useBackGuard) and otherwise the previous page is shown.
- Bug fixed in `hooks/useBackGuard.js`: the synthetic `history.back()` issued on a programmatic
  close was consumed by a counter that only a *still-listening* guard decremented; with no other
  guard open it stayed set and swallowed the next real back gesture (the card needed two backs).
  A module-level popstate listener now consumes those synthetic pops.
Verified with a Playwright flow (open from הפעילות שלי → × → back on הפעילות שלי in ניהול mode;
header back from a card and from a page).
- 1.3.1 (same day, Oran: "I was on Shir's activity, yesterday, opened a lead, × took me to my own
  tasks"): `MyActivityPage` keeps user / view / from / to in the URL (`?user=&view=activity&from=&to=`,
  replace-navigation), so `returnTo` carries the full state and the page restores it on mount.

### Phase 62 — Download / send any file + in-app file viewer ✅ Built 2026-10-26 (1.2.0)
Oran (25–26.10): files in the CRM (contracts, price offers, designed HTML menus, uploads)
opened in a Chrome tab with no way to save or send them; he wants download + send
everywhere a file appears, PDF output, and a ⋮ menu when a file is open. Approved mock-up
26.10; added: the send window offers "to the customer" (lead's WhatsApp/email) or
"share on WhatsApp in general" (any contact).
- **Server** — `services/fileBox.js` + `routes/filebox.js` (`/api/filebox`, auth). A file is
  addressed by a ref: `lead:<fileId>` (files table), `supplier:<sid>:<fileId>`
  (supplier_files), `ops:<activityLogId>` (op_activity_log 'file' rows). Routes: `info`
  (name, mime, contacts of the lead/supplier), `url` (10-min signed URL for viewing),
  `download?format=pdf|original`, `send` (via whatsapp|email, to[], message, subject).
- **HTML → PDF**: Puppeteer opens the signed URL at 820px wide, waits for fonts, and prints
  one page sized to the document (background + frame intact, no A4 cuts). Non-HTML files
  are sent/downloaded as stored. `waOutbound.sendFileToPhones` accepts a `buffer` and
  returns `sent.msgIds` (phone → idMessage) so the 30-min sync recognises the rows.
- **History**: lead WhatsApp → `messages` rows with `[[FILE:id|name]]`; lead email →
  `lead_interactions` email row; supplier → `supplier_interactions` (file_id). Production
  files are sent without a history row.
- **Client** — `files/fileBox.js` (refs, `openFileViewer`, `openFileSend`, `downloadFile`,
  `shareFile` via the Web Share API), `components/FileBoxHost.jsx` mounted once in
  `App.jsx`: full-screen viewer (image / HTML iframe / PDF iframe on desktop, Google viewer
  on phones / audio) with ⋮ → הורד (כ-PDF) / שלח / פתח בדפדפן, back button closes it; send
  sheet: ללקוח (chips of the lead's phones + emails → Sharabiya WhatsApp/Gmail) and לכל אחד
  (phone share sheet with the file attached when the browser supports it, else download;
  plus "another number / email" fields). `components/FileActions.jsx` = the two small
  buttons, placed in: lead files list, timeline `[[FILE]]` markers, WhatsApp bubbles,
  supplier files + supplier interactions, production activity log. `openFile` in LeadCard
  and SupplierCard now opens the viewer instead of a new tab.
- Not changed: Finance (Drive/Gmail links), Green Invoice documents, AI chat knowledge files,
  candidate CVs — external links as before.
- Also in this push: root `package.json` was committed empty in 1.1.1 (would have failed the
  Railway build) — restored at 1.2.0.

### Phase 60 — Software versions ✅ Built 2026-10-22
Oran (22.10): wants to ask the assistant "what version is running" and get a real answer.
- `CHANGELOG.md` (Hebrew, newest first) — one entry per push, numbered semver-style
  (fix = x.y.Z, feature = x.Y.0, big change = X.0.0); starts at **1.0.0** = today's state.
  `package.json` `version` is bumped together with it.
- `server/utils/version.js` — version + commit (`RAILWAY_GIT_COMMIT_SHA`) + build time
  (`.build-time`, written by the Dockerfile; git-ignored). `GET /api/version` (public) returns
  these plus the last 10 changelog entries.
- הגדרות: grey footer line "ProEvent CRM · גרסה 1.0.0 · נבנה dd/mm/yy hh:mm · commit".
- Assistant: system prompt gets a "גרסת התוכנה" section (current version + last 5 entries) and
  a rule to answer version questions from it.
Working rule from now on: every push to main = changelog entry + version bump.

### Phase 59 — Inbound WhatsApp files that arrived without a download link ✅ Built 2026-10-22
Oran (22.10): a file a customer sent showed on the timeline as a grey "📎 קובץ" with nothing
to click. Cause: Green API sometimes delivers the notification before the file is ready and
leaves `downloadUrl` empty, so the CRM stored only the placeholder. Both inbound paths
(`whatsappPoller.js`, `routes/whatsapp.js`) now call Green API's `downloadFile` (up to 3 tries,
2s/4s apart) when the URL is missing, then save the file and the `[[FILE:…]]` marker as usual.
Applies to new messages only — files that already arrived as placeholders cannot be recovered.
Contact cards (`contactMessage` / `contactsArrayMessage`) were dropped entirely; approved by
Oran, they are now logged as a text line per contact — "👤 שם · 050-951-3258" (name and phone
parsed from the vCard; Israeli numbers shown in local format).

### Phase 58 — Notes field grows with the text ✅ Built 2026-10-22
Oran (phone, 22.10): the הערות textarea in the lead card was fixed at 3 rows and scrolled
inside itself while typing. Now it auto-grows to fit the text (3 rows minimum, no inner
scroll); the שמור button moves down with it. `LeadCard.jsx` only — same styling.

### Phase 57 — Assistant: new lead from a pasted message, meeting + task cards ✅ Built 2026-10-21
Oran pastes a free-text call summary into the assistant (names, phone, "5 ביוני יום שבת",
"בערך 50 איש", "30,000 לפני מע״מ", who the customer's contact is, kashrut, chef...) and wants
a lead created from it, with the dry facts in their fields and everything else in the timeline.
Rule he set: don't assume — ask.

**Flow (chat only — the WhatsApp bot is untouched):**
1. The assistant first asks, in one message, about anything unclear: whose phone number it is,
   who holds the meeting, whether to add a task (and which). Only then it calls `propose_lead`.
2. **"ליד חדש" card** (`LeadActionCard` in `AIChat.jsx`): every field editable — name (the
   customers' names), phone, event name (= the full first line, e.g. "מאי ועומרי שבת חתן יוני"),
   event date + weekday, time, type (list or אחר + detail, e.g. "שבת חתן"), guests, budget (text,
   "30,000 לפני מע״מ"), email, priority (default רגיל), owner (default the sender). Below it the
   **timeline entry**: the free text in the user's words, with a 📞 שיחה / 📝 הערה switch
   (`call` when the message describes a phone call). "צור ליד" → `POST /api/chat/actions`
   `{kind:'lead'}`: same insert as `POST /api/leads` (source `manual`, `created_by`), calendar
   "option" sync when there is a date, then the interaction (`source='assistant'`).
3. After the lead exists, two **separate cards** appear under the green "ליד נוצר ✓" line:
   - **📅 פגישה ביומן** (`MeetingActionCard`): date (+weekday), start/end, "מקיים את הפגישה"
     picker (staff list), "לשלוח ללקוח בוואטסאפ" → button "קבע פגישה ושלח לזוג". Action
     `{kind:'meeting'}` → `bookLeadMeeting()` (the lead card's own booking path, extracted from
     `POST /calendar/leads/:id/meeting` into a function in `routes/calendar.js` — route behaviour
     unchanged) + the same WhatsApp ICS message the lead card sends, logged in `messages`.
   - **✅ משימה**: the existing task card, now with an **אחראי picker** (applies to every task
     proposal of the assistant, Oran's request).
   Each card is independent (confirm one, cancel the other).
4. New general tool `propose_meeting` (lead_id + date/weekday/time/host) so "קבע פגישה עם X
   ביום שני 12:30" works for any existing lead and shows the same meeting card.

**Dates without a year** are resolved on the server (`resolveDate` in `chat.js`): day+month
(+weekday) → the next future date whose weekday matches (5.6 "שבת" → 5.6.2027); a weekday alone
("יום שני") → the next one. No match in 4 years, or an unknown staff name → the tool returns a
question and the assistant asks instead of guessing. Israel-time conversion for meeting times
lives server-side (`israelToISO`, mirrors the client util).

**Context rule:** when the chat is opened from a lead card (`context.leadId`), a request for a
task/meeting/note that names no lead makes the assistant ask "לליד <name>?" first and use that
`lead_id` after a yes.

Tool gating: `propose_lead` / `propose_meeting` for `LEAD_SET` roles, like `propose_note`.
Model unchanged (gpt-4o-mini). Preview approved from Playwright screenshots (phone 390px, chat
panel width) before the push.

### Phase 55 — My tasks, the overdue gate, and task nudges ✅ Built 2026-10-20
Oran: tasks get lost — one WhatsApp at the due time and then nothing; people don't do them.
Also: הפעילות שלי should start with tasks, split מכירות / הפקה / תפעול / תחזוקה; managers may
pick another user; a separate tab for tasks I gave others with their status.

**Sources → groups** (`routes/myTasks.js`): lead tasks (`tasks`) → מכירות while the lead is in
the pipeline, הפקה once in deposit/production/completed; `op_tasks` → תפעול; `op_maintenance`
due within 7 days + open `op_faults` → תחזוקה. "mine" = assigned to the user; "delegated" =
created by the user and assigned to someone else. Open items always; completed ones inside the
date range ("הצג גם שהושלמו בטווח"). `GET /api/my-tasks[?user=]` (user= managers only — admin,
manager, sales_manager; same on `/analytics/my-activity*`).

**הפעילות שלי** (`MyActivityPage.jsx`): manager user picker ("אני ▾") next to the title; then two
separate views switched by big buttons — "✅ משימות" (default, first) and "📈 פעילות" (the tiles and
customer table) — Oran did not want the tasks stacked above the activity. The tasks view is a
card with two tabs — "המשימות שלי" / "משימות שנתתי" (count + red overdue count) — and the
four group pills in Oran's order; rows via `components/TaskItems.jsx` (`TaskRow`): title, status
pill (באיחור N ימים / היום / פתוחה / הושלמה / לא רלוונטי), customer link, due date, who gave it
(or who holds it, on the delegated tab), "נדחתה N×"; three buttons ✓ ⏭ 🚫 opening an inline box.
Then the summary tiles and the customer table as before.

**Actions** `POST /api/my-tasks/:kind/:id/complete|postpone|cancel` (kind lead|op|maintenance;
assignee, giver or a manager): complete writes result (lead tasks also a ✅ timeline note;
maintenance logs history + next_due); postpone sets the new date, resets the reminder,
`postpone_count`++ and `postpone_reason` (lead tasks: ⏭ timeline note) — from the 3rd
postponement the giver gets a WhatsApp; cancel = "לא רלוונטי" (reason required): lead/op tasks get
`cancelled_at` + `cancel_reason`, closed with result "לא רלוונטי: …", the giver is told; cancelled
tasks are not counted as "משימות הושלמו" in ניהול. Maintenance cannot be cancelled.

**The gate** (`components/OverdueTasksModal.jsx`): for every user (managers included). On app load
`GET /api/my-tasks/overdue` (own lead tasks, תפעול tasks and maintenance past due); if any, the
window opens by itself listing them with the three actions; it closes itself when the list is
empty. × closes it for this visit (sessionStorage remembers the count; it re-opens when the
number grows). The header shows a red "⏰ N משימות באיחור" badge (larger than the other badges, with a pulsing
white glow — `.crm-blink` in index.css) that reopens it.

**Nudges** (`services/taskNudgeService.js`, checked every 10 min, acts once a day at 09:30
Israel, `settings.task_nudge_last_day`): (1) one digest per assignee listing their overdue lead +
תפעול tasks (max 8 lines + "ועוד N") with a link to /my-activity; (2) tasks 3+ days late are
escalated once a week (`escalated_at`) to the giver — or to admins/managers when the giver is
the assignee or unknown — again one digest per recipient. All WhatsApps go through one queue
that sends one message every 6 s (Oran: never in bulk); the postpone/cancel notices use the same
queue. Migration: `postpone_count`, `postpone_reason`, `nudge_level`, `nudge_sent_at`,
`escalated_at`, `cancelled_at`, `cancel_reason` on `tasks` and `op_tasks`.

### Phase 54 — "פגישות שבוצעו" column redefined ✅ Built 2026-10-19
Oran asked why ניהול showed 2 meetings held for Shir while the calendar showed none. Cause: the
`meetings_done` metric counted `lead_interactions` of type meeting with source `calendar` — which
is the "📅 פגישה נקבעה" note written at booking time — so it was really a second count of
bookings. With his OK the column now uses the Phase 53 rule: a `meetings` row hosted by the user
(`host_user_id`), already started, customer not declined, **and** a meeting summary the host
wrote on that lead (type meeting, not the booking note) between 1h before and 3 days after the
start; counted on the meeting day (`start_time`). Numbers for past days changed accordingly.
"פגישות שתועדו" (manual summaries) is unchanged.

### Phase 53 — Meetings held beside the call minutes ✅ Built 2026-10-19
Oran: "we know a meeting really happened if it is on the calendar AND the user entered a
meeting summary." The customer line's second column is now "שיחה / פגישה": `🤝 <duration>` for
meetings that satisfy both, duration from the calendar (`end_time − start_time`, default 1h),
attributed to the host on the meeting day; chip `פגישה בוצעה` in מה נעשה (the manual
`פגישה תועדה` chip is dropped for that lead-day since the summary is what qualified it). Calendar
meetings without a summary show `פגישה ביומן ללא סיכום`. Query branch `meeting_held` in
`computeLeadActivity`; the ניהול summary columns are unchanged. Applies to ניהול and הפעילות שלי.

### Phase 52 — "הפעילות שלי" for every user ✅ Built 2026-10-19
Requested by Oran right after Phase 51: each user should see the same thing about themselves.
His choice: a 👤 "הפעילות שלי" button in the bottom nav (sales, production, operations and
ניהול modes); managers see it too, for their own activity. `pages/MyActivityPage.jsx`
(`/my-activity`): the same range picker as ניהול (plus an "אתמול" preset; default today), a
summary strip (actions, hours, and every metric that is > 0 in the range), then the days newest
first — each with first/last activity, hours and action count — and under each day the Phase 51
customer lines (`LeadActivityHeader` / `LeadActivityLine`, exported from `ManagementPage.jsx`).
Server: `computeEmployeeActivity(from, to, onlyUid)` and `computeLeadActivity(uid, from, to)`
are now shared functions in `routes/analytics.js`; `GET /analytics/my-activity` and
`GET /analytics/my-activity/leads` call them with `req.user.id` (no manager check). The ניהול
endpoints are unchanged.

### Phase 51 — ניהול: per-employee customer activity + stage history + blocked users hidden ✅ Built 2026-10-19
Requested by Oran: in ניהול, clicking an employee (e.g. שיר) should open the customers she handled
in the selected range, newest first, one line per customer — talk minutes first, then a short
status of what was done. The range picker stays as it was; the existing daily rows stay, and the
customer lines appear under each day row.

**Line format** — four aligned columns under each day, with a small sub-header (לקוח / שיחה /
מה נעשה / שלב) printed once per opened employee. Agreed with Oran on 2026-10-19 after three
mock-ups (he chose words over bare chips, with the chip colours kept):
- **לקוח** — name, link to the lead.
- **שיחה / פגישה** — `📞 12 דק'`, `📞 2 שיחות · 19 דק'` over the day's answered calls (`calls`, status
  completed and duration > 0, outbound by `user_id`, inbound by `answered_by`); `📞 —` when none.
  Hover shows the latest AI call summary.
  Then `🤝 45 דק'` / `🤝 1:30 שעה` for **meetings held** (Phase 53, Oran's rule): a `meetings`
  row hosted by the user (`host_user_id`), shown on the meeting day (`start_time`), already
  started, customer did not decline — **and** the user wrote a meeting summary on that lead
  (`lead_interactions.type='meeting'`, from an hour before to 3 days after the start). Duration is
  the calendar's planned length (hover says so), not measured. A calendar meeting with no summary
  is not counted; it shows as an amber `פגישה ביומן ללא סיכום` chip instead.
- **מה נעשה** — the day's actions as coloured word-chips joined by `+`, in order: `שיחת טלפון`
  (dark grey), `אין מענה ×N` (red; unanswered dials + `call_attempt` interactions),
  `קביעת פגישה <d.m>` / `פגישה בוצעה` (calendar + summary) / `פגישה תועדה` (summary without a
  calendar meeting) (blue), `פגישה ביומן ללא סיכום` (amber outline), `הצעת מחיר` (amber,
  `price_offers.created_by`), `שליחת חוזה` + `✓ החוזה נחתם` (green), `הודעת וואטסאפ ×N`,
  `הערה ×N`, `משימה`, `קובץ`, `ליד נוצר` (grey), and last `שינוי סטטוס: <from> ← <to>` (violet;
  red when the new stage is לא סגרו).
- **שלב** — `<from>` (light violet) `←` `<to>` (filled violet, filled red for לא סגרו) when the
  employee changed the stage that day; otherwise one light tag with the current stage. Then the
  time of the last touch. Lines sort by last touch, newest first.
- Automations never appear: reminders, RSVP notes and system messages are written with
  `created_by` / `sent_by` NULL, and the query only takes rows attributed to the user.

**Layout** (`LeadActivityTable` in `ManagementPage.jsx`, shared with הפעילות שלי): a real
bordered table. Phone (< 640px, `useIsPhone` matchMedia): four fixed columns that fit the screen —
לקוח 76px (time under the name) │ שיחה/פגישה 58px │ מה נעשה (chips wrap, no "+") │ שלב 82px
(from ↓ to stacked); 11px text, soft-rounded chips. The column count is rendered, not hidden with
CSS: a hidden fifth column still reserved width under `table-fixed` (the empty gap Oran saw).
Desktop: 150 / 130 / flexible / 260 / 56px (שעה), chips joined by "+", wrapping to a second line
when long, horizontal ←. Oran rejected the first three phone layouts (lines stretched across the
wide metrics table; a two-row grid that mixed columns; the fixed table with the phantom column)
and approved this one from real rendered screenshots (phone 390px + desktop) on 2026-10-19.
Rule from then on: render and show screenshots before deploying UI changes.
iOS Safari (2026-10-19, reported from Oran's iPhone): (a) the sticky שם column vanished while
scrolling sideways — Safari ignores `position: sticky` on cells of a `border-collapse: collapse`
table, so the metrics table is now `border-separate border-spacing-0` with row borders on the
cells; (b) the customer table sat in a sticky cell inside that table and went blank — it now
sits under the employee's day rows in a plain cell, sized `min(100%, 100vw − 2rem)` and moved
with `translateX(scrollLeft)` from the container's `onScroll` so it stays on screen. Oran rejected
the interim "block below the table" placement (he wants it under the employee's name).

**Stage history** — new table `lead_stage_history (lead_id, from_stage, to_stage, changed_by,
source manual|meeting|gmail, created_at)`, written on every stage change: `PATCH /leads/:id`
(manual), the auto-advance to נקבעה פגישה on `POST /calendar/leads/:id/meeting` (meeting), and
the lost → new reopen in `gmailService` (gmail, no user). The timeline note "🔄 שינוי שלב" is
still written as before; for days before the table existed the ניהול line parses that note.
`price_offers.created_by` added so offers are attributed to the employee who produced them.

**Blocked users** (`users.blocked`, the חסום toggle in הגדרות → משתמשים) no longer appear in:
ניהול (`employee-activity`), the lead filter / assign dropdowns (`GET /api/users`), the tasks
filter (`GET /api/tasks/users`), the תפעול assignee pickers (`GET /api/operations/users`) and the
per-rep breakdown in אנליטיקס. The users list in הגדרות still shows them so they can be
unblocked. A lead already assigned to a blocked user keeps that assignment (the list shows the
name from the server); its dropdown just no longer offers that user.
Files: `server/routes/analytics.js`, `server/index.js` (migration), `server/routes/leads.js`,
`calendar.js`, `priceOffer.js`, `users.js`, `tasks.js`, `operations.js`,
`services/gmailService.js`, `client/src/pages/ManagementPage.jsx`.

### Phase 50 — Contract "צפו" / "חתמו" icons beside "חוזה נשלח" ✅ Built 2026-10-19
Requested by Oran: a small eye icon (customer viewed) and a signature icon (customer signed)
to the left of the "חוזה נשלח" badge. His choices: contracts only for now (price offers are
sent as a PDF attachment, so there is no view/sign signal — not changed); an icon appears only
once it happened; hover shows when and how many times; shown in the leads list (next to the
badge when the stage is חוזה נשלח) and in the lead card (next to the "נשלח חוזה" stage pill).
Data: `GET /leads` and `GET /leads/:id` return `contract_views`, `contract_last_viewed_at`,
`contract_signed_at`, aggregated over all of the lead's contracts (views come from the existing
`contract_views` table — every open of the signing page, including by staff testing the link).
UI: `components/ContractTrackIcons.jsx` (inline SVG, `title` tooltip).

### Phase 47 — Meeting reminders with customer RSVP ✅ Built 2026-10-15
`services/meetingRsvpService.js` replaces `meetingReminderService.js` (tick every 15 min).
- **Customer, day before at 10:00 (Israel)**: reminder with address, Google Maps link and the
  parking/directions page on sharabiya.co.il, plus two Green API interactive buttons
  "✅ מגיע/ה" / "❌ לא מגיע/ה" (`sendInteractiveButtonsReply`, beta). If the buttons call fails the
  same text goes out with `/confirm` + `/decline` links. Booked for today, or for tomorrow after
  10:00 → sent immediately at booking (`maybeSendShortNoticeReminder`).
- **Customer, meeting day at 09:00**: short reminder, no buttons; skipped if declined or if the
  first reminder already went out that day. Both messages are logged as outbound in the chat.
- **Answers** — button click (ids `meet_<id>_yes|no`, consumed in the webhook and the poller),
  link, or a plain "מגיע"/"לא אגיע" text within 2 days of the reminder — set
  `meetings.customer_status` (confirmed | declined) + `_at`/`_source`, add a timeline note, reply
  to the customer, update the Google event (✅ title / "❌ בוטל –" + grey, quiet, no customer
  mail; restored on reschedule) and, on decline, WhatsApp the host immediately.
- **Host**: the day-before internal reminder now carries the status; at 09:00 on the meeting
  day, if the customer never answered, "לא אישר – להתקשר" (`host_nudge_sent_at`).
- Lead card badge under the meeting: ✅ אישר הגעה / ❌ ביטל / ⏳ לא ענה לתזכורת / ⏳ תזכורת טרם
  נשלחה. "שלח תזכורת" re-sends the buttons message. Reschedule resets the whole flow.
- Columns: `customer_status`, `customer_status_at`, `customer_status_source`,
  `dayof_reminder_sent_at`, `host_nudge_sent_at` (+ existing `reminder_sent_at`, `confirmed_at`).

### Phase 46 — Meeting host (מי מקיים את הפגישה) ✅ Built 2026-10-15
Use case: Gili talks to a customer and books the meeting for Shir. New internal-only field
`meetings.host_user_id` — a "מי מקיים את הפגישה" dropdown in the schedule-meeting modal
(default: whoever books; anyone can pick anyone). Never sent to Google / the customer; the
invite is unchanged. The lead's `assigned_to` is NOT changed. The host:
- gets a WhatsApp when the meeting is booked for them (not when they book it themselves),
  and when it is rescheduled or cancelled by someone else (`notifyHost` in `routes/calendar.js`);
- gets an internal reminder the day before (`sendHostMeetingReminders`, hourly,
  `meetings.host_reminder_sent_at`; reset on reschedule) — separate from the customer's
  confirmation reminder;
- sees the meeting in the AI chat "today's schedule" / schedule (host first, else lead owner).
Lead card shows "מקיים/ת: <name>" under נקבעה פגישה; the timeline note carries "מקיים: <name>".

### Phase 1 — Core CRM ✅
Project scaffold, DB schema, multi-user auth, lead table, lead card, manual creation, WhatsApp capture, Gmail capture, Railway deploy.

### Phase 2 — Messaging & Calendar ✅
Reply via WhatsApp + Email, auto-advance stage, Google Calendar event marking, meeting scheduling + RSVP.

### Phase 3 — AI Messaging ✅
Translate inbound (Hebrew), translate outgoing (English), AI suggest reply, AI improve draft.
(Originally built on Claude; the whole AI layer moved to OpenAI in mid-2026 — see "AI Features".)

### Phase 4 — Secure File Storage ✅
- Files stored in **Supabase Storage private bucket** (`crm-files`) — permanent, survives redeploys
- Upload: Files tab (drag-and-drop), email attachments, WhatsApp outbound files
- All files inserted into `files` table with `stored_name`
- Access via **signed URLs** (60-second expiry) — requires CRM login to generate
- 🗑️ Delete button on each file (confirmation dialog)
- Inbound WhatsApp media (images, documents, audio, video) downloaded from Green API and stored in Supabase

### Phase 5 — Tasks & Reminders ✅
- Full task system with completion, result logging, reschedule
- Reminder service (every 30 min): WhatsApp to staff
- **Duplicate prevention:** atomic DB claim prevents multiple Railway instances firing same reminder
- **Task action hub** (`/task-action/:taskId?token=`): mobile page with complete / reschedule / follow-up
  - Token-signed links (48h expiry, no login required)
  - Reschedule: 15min / 30min / 1hr / 1day / custom datetime
  - Complete: optional result text, logged to timeline
  - Follow-up: new task inheriting lead + assigned user

### Phase 6 — Production Module ✅
Deposit amount + date + confirmed checkbox + production notes. Data persists via DB columns added in boot migration.
Since grown into the הפקה mode (`EventsPage`), the event brief, the production checklist,
seating charts and the separate תפעול module — see phases 17 and 18.

### Phase 7 — Data Integrity ✅
- All data stored in Supabase PostgreSQL (permanent)
- Stage changes logged to timeline with user attribution
- WhatsApp media messages captured (not silently dropped)
- Boot-time `ALTER TABLE IF NOT EXISTS` ensures all columns exist after any redeploy

### Phase 8 — Admin Section ✅
- `settings` table for key/value config
- Admin page (`/admin`) — ⚙️ nav tab visible to admin role only
- AI instructions: free-text rules injected into all AI reply/improve calls
- LeadCard auto-refreshes data on browser tab focus (`visibilitychange`)

### Phase 9 — Global Tasks Screen ✅ Built 2026-04-26
- Global `/tasks` page showing all tasks across all leads
- Ordered by: overdue → today → upcoming → no date → completed (hidden behind toggle)
- Filters: search (debounced), assigned user, status (ממתינות / באיחור / הכל), "שלי" toggle
- Inline complete: bottom sheet with optional result text
- Lead name link → opens LeadCard overlay without leaving the page
- Red overdue badge on משימות nav tab, polled every 60s
- Bottom nav restructured to 2 rows: tasks added to row 1, הגדרות moves to admin-only row 2
- New backend routes: `GET /api/tasks`, `/api/tasks/overdue-count`, `/api/tasks/users`

### Phase 10 — Meeting Management ✅ Built 2026-05-02

**יומן Google section — meeting status & controls:**
- When a meeting is scheduled (`lead.meeting_event_id` set), shows "נקבעה פגישה ל-[DD/MM/YYYY HH:MM]"
- Button "בטל\דחה פגישה" opens action modal with two flows:
  - **Cancel:** textarea for reason → deletes GCal event, clears `lead.meeting_event_id`, logs cancellation to activity
  - **Postpone:** textarea for reason + date picker (DD/MM/YYYY) + time pickers (start/end) + WhatsApp/Email delivery toggle → updates GCal event, sends updated invite, logs postponement to activity

**Activity log — author attribution:**
- Every log entry shows the name of the user who performed the action
- Fixed root cause: calendar routes were double-mounted (once without auth, once with) — removed the unprotected mount; ICS download and confirm link remain public via path-based exception
- `messages` table now has `sent_by INT → users.id`; set on every CRM-initiated outbound WhatsApp send
- `GET /api/leads/:id/messages` now joins `users` and returns `sent_by_name`

**UI — date/time inputs:**
- All date fields use `react-datepicker` (DD/MM/YYYY, calendar popup, locale-independent)
- All time fields use `<input type="time">` (native time picker, no manual text entry)
- **Rule:** DD/MM/YYYY for all dates, HH:MM for all times, always pickers — never free-text

**WhatsApp improvements:**
- New meeting message includes date and time: `שלום! קישור לפגישה שנקבעה לך ל-[date] בשעה [time] בשרביה`
- Reschedule message includes new date and time range
- Sending WhatsApp from the פעילות compose area now shows a confirmation popup before sending

**New calendarService functions:** `deleteMeeting(googleEventId)`, `updateMeetingTime(googleEventId, start, end)`

**New calendar endpoints:** `GET /meetings/:eventId/details`, `DELETE /meetings/:eventId`, `PATCH /meetings/:eventId/reschedule`

### Phase 11 — Facebook/Instagram 🔲 Not started
Graph API webhooks were never built. Instagram leads are identified after the fact from
the Click-to-WhatsApp CTA text and backfilled into `source = 'instagram'`.

### Phase 12 — AI Bot (auto-qualify new leads) ✅ Built
WhatsApp greeting + follow-up + `gpt-4o-mini` extraction of name / event type / date text /
guest count, writing only empty fields. Guarded to stages `new` and `new_no_answer`
(`e53c089`). Admin-controlled through the `wa_chatbot_*` settings.

### Phase 13 — Full Analytics Dashboard ✅ Reworked 2026-08-13
Period KPIs, distinct-lead sales-activity funnel, source funnel, 6-month bars with
closings counted by close date (`71b8675`, `9c0db2f`, `8434623`).

### Phase 14 — Contracts & price offers ✅
Price offers (packages, extra-guest pricing, VAT toggle, editable preview rows) and
contracts (editable deposit %, VAT, balance; `puppeteer-core` PDF; public
`/sign/:token` signing page with a drawn signature; signed PDF filed to the lead and
sent back on the channel the contract was sent through). Hierarchical clause numbering,
bilingual he/en, import-from-previous-document as the first step, and a
download-without-sending button.

### Phase 15 — Financial documents (GreenInvoice) ✅
Issue documents from the lead card. Non-managers submit to `pending_documents`; managers
get a WhatsApp with a `/?pendingDocs=1` deep link that opens the approvals modal, and the
creator gets a result banner. Issued PDFs are downloaded and saved to the lead's files.
`taxId` is stripped to digits only.

### Phase 16 — Suppliers ✅
Category-based supplier directory with interactions, files (signed URLs, sendable over
WhatsApp) and the events each supplier worked. Supplier chips in the lead card and the
event brief open the full supplier card as an overlay.

### Phase 17 — Event brief, production checklist & seating ✅
`event_briefs` auto-filled from the signed contract, per-category supplier rows picked
from the suppliers DB and stored as snapshots, a production checklist with who/when
stamps, and drag-and-drop seating layouts per section with a template gallery and
floor-plan backgrounds.

### Phase 18 — Operations module (תפעול) ✅
Op tasks, recurring maintenance with history, fault reports, inventory checklists with
per-item permanent notes and run stamps, a polymorphic activity log and WhatsApp
reminders on any entity.

### Phase 19 — RSVP (אישורי הגעה) ✅
Campaigns over the Meta WhatsApp Cloud API with approved templates, guest import,
reminders, a `not_sent → invited → awaiting_count → confirmed / declined` state machine
driven by the inbound webhook, and export.

### Phase 20 — AI chat assistant + knowledge base ✅
Floating assistant with SSE streaming and role-scoped tool calling over leads, schedule,
tasks, operations, suppliers and RSVP. Admin-managed knowledge files and media; media is
served through signed URLs from the private bucket and referenced with `[[media:ID]]`.

### Phase 21 — Management dashboard (ניהול) ✅
Employee activity over a date range — calls and meetings split into done vs documented,
notes, WhatsApp, tasks, leads, files, plus first/last activity per employee and presence
from `user_sessions`.

### Phase 22 — Profit page (רווחים) ✅ Built 2026-08-01
Per-month profit per closed event. Close month = `MIN(contracts.signed_at)`, falling back
to the deposit stage note anchored to the note's **end** (`'%← התקבלה מקדמה'` — an
unanchored LIKE also matched deposit→production moves and misattributed the month).
Amount = the latest signed contract's pre-VAT subtotal; profit = subtotal − Σ cost lines.
Cost lines are AI-generated from the cost-model KB document on contract signing
(`onlyIfEmpty` — hand edits are never overwritten), carry `qty` + `unit_price` with the
**server** doing the multiplication, and have a backfill endpoint plus an amber banner for
months closed before the hook existed. Commissions are computed by hand from this page.

### Phase 23 — Finance module (כספים) ✅ Built July–August 2026
Reconciliation with saved periods, bank/CAL/MAX parsing, payee enrichment and
karteset-driven auto-resolve; plus the invoice email scan that classifies supplier
invoices with AI and files them into Drive by email date. New assignable `finance` role.

### Phase 24 — AI sales agent ✅ Built 2026-08-27 (`729870d`)
Rule-based worklist ranking, per-lead deal advice cached in `lead_ai_advice`, loss
insights, and morning/evening WhatsApp briefings. **Draft-only — never auto-sends to a
customer.**

### Phase 36 — Contract / price-offer number entry + package VAT basis ✅ Built 2026-09-22
Requested by Oran (with the leading-zero screenshot from the contract wizard):
- **Leading zero**: every number field in the contract and price-offer wizards (qty, unit
  price, package price, guests, deposit %, percent rows, new-row inputs) showed `06` when
  typing 6 over a `0` value — the browser keeps "06" because it equals 6. `numVal(e)` strips
  the leading zeros and writes the cleaned string back into the input. Payment fields
  elsewhere in the lead card were left as they were (out of scope).
- **Package contract, costs section**: the two lines ("עלות החבילה עבור X אורחים - …" and
  "כל אורח נוסף מעל …") are now full free-text `EditableCell`s in the preview
  (`texts.packageCostLine` / `packageExtraLine`), generated from the wizard numbers when the
  preview opens and regenerated only when guests / prices / VAT basis change
  (`packageLinesSig`), so manual edits survive going back. The server renders those texts
  when present and falls back to the old fixed lines for contracts saved before this. The
  client-facing signing page (`SignaturePage.jsx`) renders the same edited lines (fix
  2026-09-23 — it still showed "70,000 כולל מע"מ" for an amount typed excl.).
- **VAT basis for package prices**: wizard labels renamed to "מחיר החבילה" and "מחיר אורח
  נוסף", each with a לא כולל / כולל מע"מ toggle (`fields.packageTotalIncl` /
  `packageExtraIncl`, default incl. = previous behaviour). The typed amount is kept as typed;
  when excl. is chosen the calculations use typed × 1.18 and the document line shows both:
  "50,000 ש"ח לא כולל מע"מ (59,000 ש"ח כולל מע"מ)".
- **Price offer (package)**: same rename and toggle (`packagePriceIncl` / `packageExtraIncl`),
  shown only when the offer is with VAT (an offer without VAT keeps "לא כולל מע"מ" as before);
  lines show both amounts when typed excl. Import between contract ↔ price offer carries the
  basis. Also fixed a literal `{cur}` that leaked into the Hebrew package lines.

### Phase 35 — שומר שבת per user ✅ Built 2026-09-19
Requested by Oran: a blocked user must get no sales briefings (already the case — both
recipient queries filter `blocked`), and a new per-user "שומר שבת" toggle that stops the
morning/evening sales briefings on Friday and Saturday. `users.shabbat_mode` + the toggle
in the admin user editor (plus a badge in the user row); the skip lives in
`runSalesBriefings`. Scope limited to the two sales briefings by Oran's explicit choice.

### Phase 37-iOS — ProEvent Dialer on iPhone via TestFlight ✅ Built 2026-10-16
Oran enrolled in the Apple Developer Program (Individual, Team SCX9943B38). App ID
`co.il.proevent.dialer` with Push Notifications; a VoIP Services certificate (CSR/key kept in
`~/Projects/proevent-dialer-keystore/`, outside both repos) became the Twilio APN push credential
→ `TWILIO_IOS_PUSH_CREDENTIAL_SID` in Railway, which `accessToken(userId, 'ios')` already puts
in the Voice grant. Dialer repo: `ios.buildNumber`, `aps-environment: production` entitlement,
`ITSAppUsesNonExemptEncryption: false`, `production` profile with `ios.distribution: store` and a
`submit.production.ios` block. First build shipped with
`npx eas-cli build -p ios --profile production --auto-submit` → App Store Connect app
6823521381, TestFlight group "Team (Expo)". Distribution decision (Oran): **TestFlight internal
testers**, not ad-hoc UDIDs — teammates are added in App Store Connect → Users and Access (role
Developer) → TestFlight → Internal Testing; builds expire after 90 days. Apple 2FA note: Oran
has no iPhone and the Mac code popup is unreliable → pick `sms` in the EAS prompt.
Also in the dialer (same day): the number display now has a blinking caret and a long-press
"הדבק" bubble like the phone's own dialer (replaces the paste button). Android build 6 (v5–v6
code) is still pending on Expo.

### Phase 38e — Android: dial through the app only, no browser race ✅ Built 2026-10-15
Oran tapped "התקשר" on his phone: the app opened but no call was placed and the button stayed
greyed out. The 1.5 s "try the app, otherwise browser" race could start the browser softphone
too and left `busy` on. Now `/calls/config` returns `app_registered` (users.app_registered_at)
and on Android a registered user's "התקשר" (lead card and `/call/:leadId`) just opens the deep
link; everyone else dials from the browser as before. Dialer app v6: deep links are handled as
state (works from cold start and from background) and every call error — including Twilio
refusing a destination (geo permissions) — is shown on the home screen instead of silently.

### Phase 38d — "לא ענה" under the stage ✅ Built 2026-10-15
Oran: when the customer did not answer our call, show "לא ענה" under the stage, next to it,
not instead of it. The leads list and `GET /leads/:id` compute `last_call_unanswered`: the
latest outbound call (browser/app/bridge) ended `no-answer`/`busy`/`failed`/`canceled` **and**
nothing came back since — no inbound message or interaction and no answered call after it. The
badge "📵 לא ענה" (amber) sits under the stage pill in the list and under the stage buttons in
the card, and disappears by itself the moment the customer answers or writes.

### Phase 38c — WhatsApp-style recording player with playback speed ✅ Built 2026-10-15
Oran: fast playback like WhatsApp. `RecordingPlayer` in the timeline is now a custom player
(hidden `<audio>`): round play/pause, draggable progress bar (RTL-aware), elapsed/total time and
a speed pill cycling **1× → 1.2× → 1.5× → 2×**. No native controls, so still no download
control; the managers-only "⬇️ הורד" link is unchanged. The dialer app's recording screen got
the same speed pill (v1.0.0 (5)).

### Phase 38b — Israeli ringback tone ✅ Built 2026-10-13
Oran: the dialing sound in the app "sounds strange" — it was Twilio's default US ringback.
Every `<Dial>` (browser/app outbound, mobile bridge, inbound ring plan) now sets `ringTone="il"`.

### Phase 38 — Calls claim the lead, missed-call WhatsApp v2 ✅ Built 2026-10-09
Requested by Oran:
- **First call claims the lead.** Only manual timeline entries claimed an unowned lead
  (`routes/leads.js`); calls from the system did not, so "the first caller is not always the
  owner". `claimLead()` in `routes/calls.js` now runs on every outbound call (browser / app TwiML,
  "דרך הנייד" bridge) and when a rep answers an inbound call — `assigned_to = COALESCE(assigned_to,
  user)`, never overwriting an existing owner.
- **Missed-call WhatsApp.** Recipients: the lead's owner **plus every `sales_manager`** (they see
  all missed calls); with no owner, the admins as before. The message names the owner
  ("👤 אחראי: …" / "ללא אחראי") and links to **`/call/<leadId>`** instead of the lead page.
- **`/call/:leadId`** (`pages/CallLeadPage.jsx`): dials exactly like the lead card's "התקשר" —
  on Android tries the ProEvent Dialer deep link, otherwise the browser softphone — then lands on
  the lead card. A "התקשר עכשיו" button covers browsers that need a tap before audio. When the
  user is logged out, login now returns to the requested page (`PrivateRoute` passes `from`).
  Note: the raw number in the WhatsApp text is still tappable by WhatsApp itself and would use
  the phone's own dialer; the link line is the system route.

### Phase 37 — "ProEvent Dialer" mobile app (Android first) 🔨 Built, awaiting first build 2026-09-29
Why: the browser softphone is unusable on phones — no speaker/earpiece control, low volume,
mic suspended in the background, no ringing when locked (Phase 33 notes). Oran decided on a
separate, calling-only native app; the CRM itself stays a web app. **Android first** — Apple
enrollment needs SMS/voice 2FA that Oran cannot receive abroad (no trusted Apple device, Mac not
signed in); iPhone later from the same code once he is back in Israel.

**Behaviour Oran specified (approved 2026-09-29, "צא לדרך")**
- The app behaves like the phone's regular dialer: tapping "התקשר" in the CRM on Android opens the
  app's call screen (deep link `proeventdialer://call?to=<E.164>&lead=<id>&name=<name>`), the
  same way `tel:` opens the dialer. If the app is not installed the CRM just dials from the browser
  as before — no prompt (`tryOpenDialerApp` in `LeadCard.jsx`: navigates to the scheme, resolves
  true when the page is hidden, false after 1.5 s, then falls back to `calls.startCall`).
- Call keeps running when switching apps (foreground service via the Twilio SDK); speaker /
  earpiece / Bluetooth picker, mute, hang up, **DTMF keypad** for IVR menus, timer, "פתח ליד ב-CRM".
- Incoming calls ring the app even when the phone is locked or the app is killed (FCM push →
  native incoming-call notification). Users without the app: the ring plan is unchanged —
  `<Client>user_<id>` reaches whatever is registered (browser tab and/or app), so nothing is skipped
  or added per user.
- A cellular call arriving during an app call must not drop the app call — Android holds the
  VoIP audio while the GSM call is active and the SDK resumes it (`MANAGE_OWN_CALLS`); call
  waiting inside the app itself is v2.
- Free dialing: the app has its own keypad, so a user can call any number. The server matches the
  number to a lead (`findLeadByPhone`); if none → **private call**: recorded and logged, no AI
  transcript/summary, visible only to the caller inside the app (`GET /api/calls/mine`), stored in
  the cloud (Supabase, `files.is_recording`), never on the phone. Private recordings can be
  shared/saved from the app (share sheet → WhatsApp, Drive, file) — lead recordings cannot.
- **Recording policy in the CRM changed:** recordings are never downloadable from the CRM.
  `fileDownload` returns 403 for `files.is_recording`; the timeline marker is now `[[REC:<callId>]]`
  and `RecordingPlayer` (managers only) streams via `GET /api/calls/:id/recording` into an
  `<audio>` with download disabled. Existing recordings were migrated (`is_recording=TRUE`,
  `lead_id=NULL`, timeline markers rewritten). Managers only for lead calls; owner only for private calls.

**App (repo `oranwv/proevent-dialer`, `~/Projects/proevent-dialer`)**: Expo SDK 57 (managed,
TypeScript, no Expo Router — four screens with a state machine in `App.tsx`),
`@twilio/voice-react-native-sdk` 1.8 via its config plugin, `expo-secure-store` (JWT),
`expo-linking` (deep link), `expo-audio` (recording player), `expo-file-system` + `expo-sharing`
(share private recordings), `expo-build-properties` (minSdk 24). Screens: Login (CRM
username/password), Home (status + ✈️ abroad toggle + update banner, keypad tab, history tab
from `/calls/mine`), Call (ringing/in-call, dialer-style), Recording (player, share when
`downloadable`). `src/lib/voice.ts` wraps the SDK: register with `GET /calls/token?platform=android`
(re-register every 3 h and on foreground), `Voice.connect(token,{params:{To,LeadId,Platform:'app'}})`,
CallInvite accept/reject, audio devices, `sendDigits`. Package `co.il.proevent.dialer`,
EAS profiles preview/production → APK (internal distribution, no Play Store needed).

**Server (CRM):** `accessToken(userId, platform)` adds `pushCredentialSid`
(`TWILIO_ANDROID_PUSH_CREDENTIAL_SID` / `TWILIO_IOS_PUSH_CREDENTIAL_SID`); `GET /calls/token?platform=`;
`POST /calls/device` (users.app_platform / app_version / app_registered_at → "📱 אפליקציה" badge in
the admin user list); `GET /calls/app-version` (settings `dialer_android_version`,
`dialer_android_min_version`, `dialer_android_apk_url` → update banner in the app);
`GET /calls/mine`; `GET /calls/:id/recording`; outbound TwiML accepts `LeadId` or matches by
phone, `mode='app'` when `Platform=app`. `callAnalysis`: private calls (no lead) get the recording
only.

**Hotfix 2026-09-29 (site down):** the Phase 37 deploy took proevent.co.il down ("Application
failed to respond"). The route was first written as `/:id(\\d+)/recording`; Express 5
(path-to-regexp v8) doesn't allow inline regex params and throws while the routes load, so
`app.listen` never ran. It's now `/:id/recording` and the handler checks that the id is numeric
(404 otherwise). **Rule: no `(regex)` in Express route paths — validate params inside the handler.**

**Oran's side before the first build:** Expo account (expo.dev) → `npx eas-cli login`; Firebase
project with an Android app `co.il.proevent.dialer` → `google-services.json` into the repo root
(git-ignored) → Firebase service-account JSON → Twilio Console → Push Credentials → FCM →
SID into Railway as `TWILIO_ANDROID_PUSH_CREDENTIAL_SID`; then `npx eas-cli build -p android
--profile preview` → APK link → install on the phone → set `dialer_android_apk_url` in settings.
Test list: locked-screen incoming call, speaker/earpiece, switching apps mid-call, outbound from
the CRM lead card, DTMF on an IVR, private call + history + share, abroad toggle.

**Costs:** Expo EAS free tier (limited builds/month) or $19/mo; Firebase free; per-minute Twilio
same as browser calls (app leg $0.004/min + lead leg). iPhone later: Apple $99/year.

**Dates and prices in call summaries (2026-10-05).** Oran: summaries missed the important
things — dates discussed and prices (the couple's budget, prices our team quoted). The analysis
prompt now has two mandatory lists, `dates_mentioned` (each date with its context) and
`prices_mentioned` (each amount with who said it and what it covers), a stated customer budget
also lands in `event_details.budget`, and the summary text must quote them explicitly. Rendered
in the timeline as "📅 תאריכים שדוברו" and "💰 מחירים ותקציב" right under the summary.

**Recording access changed (2026-10-05).** Shir reported she could not see recordings. Oran's
new rule: **everyone can listen, only managers can download.** `GET /api/calls/:id/recording`
now serves any logged-in user for lead calls and returns `downloadable` (managers) plus a second
signed URL with Supabase's `download` option (`downloadUrl`); the `RecordingPlayer` in the
timeline shows the player to all and a "⬇️ הורד" link to managers only. Private calls unchanged
(owner only, downloadable). The generic `/files` routes still refuse recordings (403).

**Boot-time DB connections (2026-09-29).** Railway logs showed "max clients reached" from
Supabase during deploys: `server/index.js` fired ~23 schema-check statements in parallel at
module load (each on its own pooled connection) while the previous instance was still serving.
They now run one after another through a small `migrate()` helper (same fire-and-forget shape,
each statement keeps its own `.catch` logging, one failure never blocks the next). No schema or
behaviour change.

**Follow-up (2026-10-14):** the pool is now capped (`max` = `DB_POOL_MAX`, default 6;
`idleTimeoutMillis` 10s) so the old and new instance together stay under Supabase's 15 clients
during a deploy, and on `SIGTERM`/`SIGINT` the server closes HTTP and calls `pool.end()` so the
old instance gives its connections back at once. No route or query holds a client
(`pool.connect()` isn't used outside `server/scripts/`), so 6 is enough for the app's traffic.

### Phase 34 — Costs panel + AI usage metering ✅ Built 2026-09-16
Oran asked to see what every paid service costs per month, calls included. New tab **עלויות**
in the ניהול mode (`/costs`, `client/src/pages/CostsPage.jsx`; API `routes/costs.js`, admins +
managers). Three sources: **Twilio** — real monthly billed amounts from Twilio Usage Records
(`usage.records.monthly`, cached 1h, category breakdown) with a per-call estimate from the
`calls` table as fallback for the current month (list prices: inbound $0.0107, outbound mobile
$0.0646 / landline $0.0294, browser leg $0.004, recording $0.0025 per minute, number $5.50);
**OpenAI** — every call now goes through `services/openaiClient.js` (`openai(feature)`), a
metered wrapper around the SDK that writes tokens / audio seconds / estimated USD to the new
`ai_usage` table (feature tags: assistant-chat, deal-advisor, call-analysis, voice-note,
whatsapp-bot, lead-summary, event-cost, invoice-classifier, ai-tools; streaming calls get
`stream_options.include_usage`); **fixed subscriptions** — `cost_subscriptions` rows entered by
hand (Railway, Supabase, Green API, GreenInvoice, domain…). USD is the source; ₪ via
`settings.usd_ils_rate` (editable on the page, default 3.70). Usage before 2026-09-16 is not
metered. Also: Twilio's own copy of each recording is deleted once ours is in Supabase.

**Speaker-separated transcript (same day, after the first real test).** The dual-channel Twilio
recording is downloaded as WAV (`RequestedChannels=2`), split into two mono WAVs in pure JS
(`services/callTranscript.js`, no ffmpeg), each channel transcribed with Whisper
`verbose_json` segments, and the segments interleaved by time into `נציג: … / לקוח: …` lines
(channel 0 = the parent call: the rep on outbound/bridge, the customer on inbound). Falls back to
a single mp3 transcript if the WAV path fails. `BodyWithFile` renders the lines with colored
speaker chips. The summary prompt was rewritten to *describe what was actually said* (names,
numbers, dates), including short/technical calls, and to give a sales score + tips only for real
sales conversations (otherwise 0). Softphone bar gained a 🔊 output picker (built-in speakers vs
headset) where the browser supports output selection (Chrome desktop/Android; not iOS Safari);
mute already existed. Twilio's recording copy is deleted only after the transcript is done.

**Token expiry no longer shows red toasts (2026-09-17).** Access tokens now last 4h
(`TOKEN_TTL` in twilioService) instead of 1h; the client refreshes proactively (every 5 min it
checks whether the token is older than 3h, also on `visibilitychange` and before an outbound
call), retries a failed refresh 3 times with backoff, and treats Twilio codes 20101/20103/20104/
31204/31205 as "refresh silently" rather than an error. Device errors are only shown to the user
while a call is live or ringing — otherwise they are logged. Reason: a phone that sleeps misses
the `tokenWillExpire` event and Twilio then raised AccessTokenExpired on a loop.

**Extra phones (2026-09-17).** All of a lead's phones (main + `lead_contacts` type phone) are
listed in the "טלפון" row, each with its own `tel:` link and 📞 call buttons (`CallButtons`
takes a `phone` override; `POST /calls/bridge` accepts `phone` and checks it belongs to the
lead). The edit form gained "טלפונים נוספים" (add with optional label / remove — saved
immediately through the contacts API). The old "📞 טלפונים נוספים" block below the details is
gone; "✉️ אימיילים נוספים" stays.

**Call transcript now kept** (`calls.transcript`) and appended to the call interaction body after
a `[[TRANSCRIPT]]` marker; `BodyWithFile` renders it as a collapsed "תמלול מלא". Whisper gets a
Hebrew domain prompt; the summary prompt is told not to invent content and to score test/unclear
calls 0. Reason: the first real test produced a poor summary and Oran wants to see the raw text.

### Phase 33 — In-app calling (Twilio Voice) ✅ Built 2026-09-16
Oran's ask: call a lead from inside the CRM over the internet showing an Israeli number,
have calls to that number ring the lead's owner (also when the team is abroad), record every
call, and get an AI summary + insights to analyze and improve. Decisions: Twilio; number
**03-382-3777** (`+97233823777`, Local Tel Aviv, no regulatory bundle needed); inbound rings the
owner's mobile first, then the owner's browser, then the rest of the sales team in queue order,
then voicemail; summary + insights only (full transcript not stored).

**Setup is self-service:** `twilioService.ensureSetup()` runs on boot when the three env vars
are set — creates the API key and the TwiML App (SIDs/secret kept in `settings`:
`twilio_api_key_sid/secret`, `twilio_twiml_app_sid`) and points the number's `voiceUrl` /
`statusCallback` at `SERVER_URL`. Nothing to click in the Twilio console after buying the number.

**Outbound.** `CallButtons` next to the phone on the lead card (only when `/calls/config` says
enabled): "📞 התקשר" connects from the browser via `@twilio/voice-sdk` (`CallContext`), Twilio
hits `POST /api/calls/twiml/outbound` (params `To`, `LeadId`, `From=client:user_<id>`) →
`<Dial callerId=venue number record=record-from-answer-dual>`. "📲 דרך הנייד שלי" (`POST
/api/calls/bridge`) makes Twilio ring the rep's own mobile and, when answered, dials the lead
(`/twiml/bridge`). No-answer/busy → a `call_attempt` interaction (source `twilio`).

**Inbound.** `POST /api/calls/twiml/inbound`: caller matched by phone (leads + lead_contacts);
unknown numbers create a lead with source `phone_call` ("שיחה נכנסת <number>"). A ring plan is
built once and stored on `calls.ring_plan`: owner mobile (20s, skipped when the owner has
`abroad_mode`) → owner browser `<Client>user_<id>` (20s) → every other sales/manager/admin user
in `users.call_queue_order` (NULLS LAST, then id), mobile + browser together (18s each) →
Hebrew voicemail (`<Say Google.he-IL-Wavenet-A>` + `<Record maxLength=120>`). Each `<Dial>`
returns to `/twiml/inbound/step?callId&i`; `DialCallStatus=completed` = answered → `answered_by`
set. Reps see the customer's real number as caller ID. Missed/voicemail → `call_attempt`
interaction (inbound, unread) + WhatsApp to the owner (or the admins) with a `/?lead=` link.

**Recording → summary.** `POST /api/calls/recording` → `callAnalysis.processRecording`: mp3
downloaded from Twilio (basic auth) → Supabase `crm-files` + `files` row → Whisper (he) →
`gpt-4o` JSON (summary, customer_needs, objections, agreements, next_steps, sentiment,
sales_score 1-10, coaching_tips, event_details) → one `call` interaction on the lead with the
readable summary and the `[[FILE:id|…mp3]]` player link. Calls under 15s: recording only.
Voicemails: transcribed verbatim onto the missed-call interaction. `calls.analysis` keeps the JSON
for later per-rep analytics.

**Client.** `CallProvider` (App root) registers one Twilio `Device` per logged-in tab and
refreshes its token; `CallBar` shows the incoming prompt (ענה/דחה), the active-call bar (timer,
mute, hang up, lead link) and errors. Header gets an ✈️ toggle (`PATCH /api/calls/me
{abroad_mode}`) with a green/red dot for "softphone registered". Browser ringing works while a
CRM tab is open (desktop, or mobile browser in the foreground) — a native app with push is the
known gap for locked phones.

**Data.** New table `calls` (call_sid, direction, mode browser|bridge|inbound, lead_id, user_id,
answered_by, from/to, status, ring_plan/ring_step, notified, started/ended, duration_sec,
recording_sid, recording_file_id, summary, analysis JSONB, interaction_id); `users.abroad_mode`,
`users.call_queue_order`; `leads.source` gains `phone_call`. Webhooks are validated with
`twilio.validateRequest` against `SERVER_URL + originalUrl` (`TWILIO_SKIP_VALIDATION=1` for local tests).

**Legal note (not legal advice):** recording a call you are party to is lawful in Israel; the
voicemail prompt does not announce recording — add a short "השיחה מוקלטת" `<Say>` if wanted.

### Phase 32 — Public landing page + demo-request leads ✅ Built 2026-09-14
Oran: put the Claude-Design landing page live on the main domain, with a login entry, and
route demo requests into the CRM + WhatsApp to him. See "Public landing page" above.
New: `server/landing/*`, `routes/public.js`, source `landing` (constraint + client labels
in LeadsPage / LeadCard / AnalyticsPage / AddLeadModal), `crm_app` cookie in LoginPage /
LeadsPage logout / api.js 401. Verified locally: `/` anonymous → landing (GA injected when
the env var is set), `/` with cookie → app, `/?lead=5` → app, robots/sitemap/css/og 200,
form → lead + note + admin WhatsApp attempt, honeypot swallowed, bad phone 400, repeat phone
→ note on the existing lead; desktop + 390px screenshots checked, no horizontal scroll.
Later the same day: logo added everywhere (see the Brand paragraph), app title fixed.
Not done: GA/Search Console verification (needs Oran's accounts).

### Phase 31 — Assistant actions + documents, smarter deal advisor, payments without a document ✅ Built 2026-09-13
Source: Oran's Claude-Design landing page for ProEvent (the `design_handoff_proevent_landing`
package). The page described several features as better than they were; he picked what to
build (briefing, staff attendance and the WhatsApp bot were explicitly left untouched):
- **Assistant** (`routes/chat.js`, `AIChat.jsx`): 6 new read tools (lead documents, sales
  worklist, analytics KPIs, finance summary, event brief, employee activity); **proposal
  tools** `propose_task` / `propose_note` / `propose_fault` rendered as confirm cards, executed
  only on "אשר" via `POST /api/chat/actions`; knowledge files handed over as `[[file:ID]]`
  chips; **"שלח בוואטסאפ"** on media and file chips (`POST /api/chat/send`,
  `services/waOutbound.js`). System prompt no longer says "read only"; it says actions are
  proposals. `LEAD_SET` now includes `sales_manager`. `module.exports._executeTool` is
  exposed for scripted tests.
- **Deal advisor** (`services/salesAdvisor.js`): `buildLeadContext` returns offer/contract
  totals, meetings, open tasks, contract opens and reply-speed signals; `analyzeLead` prompt
  carries all of it + playbook + loss lessons; response adds `evidence`, `suggested_task`,
  `suggest_meeting`, `deal_value`. `contract_views` written by the public signing GET.
  Worklist ranking: near event → temperature → deal value → freshness; the page shows both.
  `lossInsights` persists `settings.sales_loss_lessons`. Card buttons: create task
  (prefilled `AddTaskModal`), schedule meeting.
- **Payments without a document** — see "Payment signals" under Background Services.
  First version (13.9) scanned customer WhatsApp messages with an AI classifier; Oran
  corrected the trigger on 14.9: it must be the employee marking "מקדמה התקבלה" /
  "תשלום מלא התקבל" (with the amount) or moving the stage to התקבלה מקדמה. Rebuilt that way.
- Verified in a throwaway Postgres in the Claude cloud container: boot migrations, every new
  tool, `/api/chat/actions` (task/note/fault), payment-signal scan with a mocked classifier
  (mark deposit → signal → no duplicate → receipt file → closed; full payment needs a second receipt), `/api/payment-signals/*`, contract-view
  logging, `vite build`. Not verified: real Green API sends from `/api/chat/send` and the
  live OpenAI prompts — check after deploy.

### Phase 48 — WhatsApp messages no longer duplicated on the timeline ✅ Built 2026-10-16
Oran's screenshot (lead Virginie): every outbound WhatsApp appeared twice (one with the sender's
name, one without) and the inbound reply twice as well. Causes: (a) rows the CRM writes on
`/whatsapp/send` (text, file, lead-file) had no `external_id`, so the 30-minute
`waSyncService` "recovery" pass, which dedups by Green API `idMessage`, re-inserted each one
without `sent_by`; (b) the inbound webhook and sync dedup with SELECT-then-INSERT, so a webhook
delivered twice could slip through. Fix: every CRM send stores Green API's `idMessage` as
`external_id`; partial unique index `messages_external_id_uniq` + `ON CONFLICT … DO NOTHING` on
every WhatsApp insert (webhook, sync, local poller); the sync attaches the id to an existing
CRM row with the same text within ±10 min instead of inserting (covers older rows). One-time boot
cleanup deletes the sync copies of CRM sends and any rows sharing an `external_id`.

### Phase 47 — ניהול: דקות שיחה; call summary opens with the length; booked_by backfill ✅ Built 2026-10-15
- **דקות שיחה** column in ניהול (after שיחות שבוצעו): sum of minutes on answered calls
  (`calls.status='completed'`, `duration_sec>0`, each call rounded, min 1), outbound credited to the
  dialer, inbound to `answered_by`. Not part of the row's activity total. `employee-activity` now
  sums a per-row weight instead of `COUNT(*)`.
- **Call summary** (`callAnalysis.js` `renderBody`): the 📝 line starts with "שיחה של N דק' ·"
  (or "פחות מדקה"). New calls only — old bodies are not rewritten; the header line already carried m:ss.
- **פגישות נקבעו showed nothing for today**: `booked_by` only existed from the Phase 45 deploy,
  so meetings booked earlier that day had NULL. Boot migration backfills
  `booked_by = host_user_id` where NULL (the host defaults to the booker), so earlier meetings count.

### Phase 46 — Israel time everywhere + "שיחות שבוצעו" counts system calls ✅ Built 2026-10-15
**Pickers.** Oran: fix the remaining device-timezone pickers too. Every `datetime-local` now goes
through `utils/israelTime.js` (`israelLocalToISO` / `isoToIsraelLocal`): task edit (LeadCard,
TasksPage), task postpone / follow-up (TasksPage, TaskActionPage, PostponePage), AI-chat task
due date, and the candidates module (interview invite start/end, interaction date add/edit —
these used to send the raw local string, so the server read it in its own zone; the interaction
time is also *displayed* in Israel time now).
**Calls columns in ניהול.** "שיחות שבוצעו" was empty because it counted only `source='dial'`
(the old tel:-link attempt) while the Twilio dialer writes `source='twilio'`; and "שיחות שתועדו"
(= call entries a user wrote by hand on the lead, source NULL) was silently including the Twilio
calls. Oran then saw 38 for one day and asked that only *answered* calls count, not every tap. Final:
שבוצעו = rows of the `calls` table (Twilio) with `direction='outbound'`, `status='completed'`
and `duration_sec > 0`, by the user who dialed and the Israel day of `started_at` — no-answer,
busy, failed, canceled and tel:-link taps are excluded; שתועדו = outbound `call` interactions
with no system source (manual log on the lead).

### Phase 45 — ניהול: "פגישות נקבעו" + pickers always mean Israel time ✅ Built 2026-10-15
**Meetings booked per employee.** The ניהול table had פגישות שבוצעו/שתועדו but not how many meetings
an employee *booked* that day. New `meetings.booked_by` (who clicked קבע פגישה; `host_user_id`
stays the host) filled on `POST /calendar/leads/:id/meeting`; `employee-activity` gets a
`meetings_booked` metric (by `meetings.created_at`, Israel day) and `ManagementPage.jsx` shows it
as "פגישות נקבעו" before "פגישות שבוצעו". Meetings booked before this phase have no `booked_by`
and are not counted.
**Israel time from anywhere.** Meeting pickers (קבע פגישה, reschedule) and the task-due helper
built timestamps with `new Date('YYYY-MM-DDTHH:MM')`, i.e. the *device's* timezone — a 19:00 pick
from Bali became 14:00 in Israel. New `client/src/utils/israelTime.js` (`israelToISO`,
`isoToIsraelParts`) resolves picked date+time as Asia/Jerusalem wall-clock (DST-aware) and is
used by `buildDateTime`, the reschedule modal and `localToISO` in `LeadCard.jsx`. Lead calendar
events (אופציה/סגור) already carried `timeZone: 'Asia/Jerusalem'` server-side — unchanged.

### Phase 44 — Lost reasons for non-leads: אורח מתקשר לבירור / מחפש עבודה / ספק ✅ Built 2026-10-14
Oran asked for three new "לא סגרו" reasons for calls that were never a real lead: a guest of an
event calling to ask about it, a job seeker, and a supplier. Added `guest_inquiry` →
"אורח מתקשר לבירור", `job_seeker` → "מחפש עבודה", `supplier` → "ספק", and (15.10) `late_callback` → "לא חזרנו בזמן" to `LOST_REASONS`
(`LeadCard.jsx`, lost-reason picker + lost badge) and to `LOST_REASON_LABELS` in
`AnalyticsPage.jsx`. `lost_reason` is free text in the DB, no migration.

### Phase 41 — Inbound WhatsApp notifies the owner + recent senders ✅ Built 2026-10-14
Until now an inbound WhatsApp message notified only the lead's owner (`assigned_to`). Oran: when a
rep who is *not* the owner wrote to the customer from the CRM and the customer replies, that rep
must be notified too — but not everyone who ever wrote to the lead, only those who sent a
WhatsApp in the **last 7 days**. `routes/whatsapp.js` webhook: the notify query now selects the
owner plus every user with an outbound `messages` row (`channel='whatsapp'`, `sent_by`,
`timestamp >= NOW() - 7 days`) for that lead; de-duplicated by phone, one notification each.
WhatsApp only — e-mail and calls unchanged.
### Phase 45 — מועמדים by job: jobs screen → job's candidates; shared DB with the old tracker ✅ Built 2026-10-14
Right after Phase 43 Oran saw the old tracker's candidates inside the CRM, sitting under a job
he had just created ("מכירות טלפוני"). Cause: the CRM and the standalone candidate-tracker use
the same Supabase database, so Phase 43's `CREATE TABLE IF NOT EXISTS candidates` was a no-op
and the CRM read the tracker's `candidates` table, whose `job_id` pointed at the tracker's
`jobs` table while the UI listed the CRM's new `candidate_jobs` (ids happened to match).
- Data model now = the tracker's own tables `jobs` / `candidates` / `interactions`, extended at
  boot (`server/index.js`): `jobs.archived_at`; `candidates.status_reason / status_updated_at /
  calendar_event_id / meeting_rsvp_status / meeting_start / created_by`; `interactions.created_by`,
  nullable `date_time`, type check call/meeting/note. The old tracker keeps working on the same
  tables until it is shut down.
- One-time merge, guarded by `settings.candidates_jobs_merge_done`: jobs created in
  `candidate_jobs` are copied into `jobs` by title, `candidate_interactions` rows into
  `interactions`, a "מכירות" job is ensured and **every existing candidate is moved under it**
  (Oran: "מכירות טלפוני" stays, empty), `status = 'New'` → 'חדש', then the two duplicate
  tables are dropped. `importCandidateTracker.js` deleted.
- UI (Oran approved the proposal): mode "מועמדים" opens **משרות** (`pages/candidates/JobsPage.jsx`)
  — one card per open job with counts per status (חדשים / בתהליך / ראיון / התקבלו / נדחו), last
  arrival, rename (✏️) and archive (🗄️); a dashed "ללא משרה" card appears only when unassigned
  active candidates exist; archived jobs are listed under a toggle with restore / delete.
  Clicking a card opens that job's candidates (`pages/candidates/CandidateListPage.jsx`,
  `/candidates/jobs/:id`) with back arrow, פעילים / נדחה tabs, name/phone search, sort by status,
  "+ הוסף מועמד" pre-assigned to the job, and the detail drawer from Phase 43. Bottom nav:
  💼 משרות | 👥 כל המועמדים (`/candidates/all`; `/candidates/unassigned` for the no-job list).
- API additions (`routes/candidates.js`): `GET /jobs` returns per-status counts + `last_arrival`
  and hides archived jobs unless `?archived=1`; `GET /jobs/unassigned-count`; `PATCH /jobs/:id`
  (`title`, `archived`); list accepts `job_id=none`. Calendar deep link is now
  `/candidates/all?candidate=ID&src=cal`.
- Verified: `vite build` passes (built in the cloud container this time); server files
  `node --check`. The boot merge runs on the next Railway deploy — check the log for
  `[DB] candidates one-time merge error` if the jobs screen still looks wrong.

### Phase 43 — מועמדים (candidate tracker) inside the CRM, managers only ✅ Built 2026-10-14
The standalone `candidate-tracker` app (`~/Projects/candidate-tracker`, own Railway service + DB)
is now a mode of the CRM, next to מכירות / הפקה in the top-bar dropdown. Visible and usable only
for `admin` / `manager` (`AppModeContext` permits it for `isAM`, dropdown + routes in `App.jsx`,
server rejects everyone else with 403 in `routes/candidates.js`).
- Tables: initially `candidate_jobs` / `candidates` / `candidate_interactions` — superseded by
  Phase 45 (shared DB with the old tracker; see there). Statuses are free text with presets
  (חדש / בתהליך / ראיון נקבע / התקבל / נדחה / לא רלוונטי); נדחה + לא רלוונטי live on the second tab.
- API `/api/candidates/*` (jobs, list by job/tab, detail, status + reason, job assignment,
  interactions, resume signed URL, delete) and interview meetings: `POST /:id/meeting` creates
  the event on the Sharviya Google Calendar (`calendarService.createCandidateMeeting`, logs a
  meeting interaction), `/meeting/notify` sends Google's invite email, `/meeting/whatsapp` sends a
  plain-text message through the CRM's Green API line (replaces the old 360dialog template),
  `/meeting/status` refreshes the guest's RSVP.
- Resumes go to the CRM's `crm-files` Supabase bucket (private; 5-minute signed URLs), not the
  old `resumes` bucket.
- UI: `pages/CandidatesPage.jsx` (job chips, פעילים / נדחה tabs, sort by status, add modal,
  💼 משרות manager) + `components/candidates/*` (detail drawer with status, job, summary, resume,
  interactions, 📅 הזמן לראיון flow). Calendar deep link `/candidates?candidate=ID` opens the drawer.
- Gmail import of candidate emails was NOT ported (Oran: not for now) — candidates are added
  manually. The old parser (`candidate-tracker/server/services/gmailService.js`) is the
  reference if it is wanted later.
- An import script was written for a separate old DB and removed in Phase 45 once it turned out
  both apps share one database.
- Verified: eslint + import resolution on the Mac VM (vite build can't run there — Mac-native
  rolldown binary); server files `node --check`. Not verified: a real calendar/WhatsApp send.

### Phase 56 — ספקים: search over every text on the supplier card ✅ Built 2026-10-20
Oran's phone (20.10): "די ג'יי" in the suppliers search returned "לא נמצאו ספקים תואמים" although
the די ג'יי tab shows 9 suppliers — the search only matched name / phone / email. Oran then asked
that a word such as "מארחת" should find the supplier wherever it appears on the card.
- Server (`GET /suppliers`): each row now also carries `notes_text` (all interaction bodies joined)
  and `files_text` (file names joined), via two correlated `string_agg` subqueries. No schema change.
- Client (`SuppliersPage.jsx`): the search matches name, category, phone, email, description, סוג,
  תשלום, who added it, notes and file names; apostrophe variants (ג'יי / ג׳יי / ג’יי) and extra
  spaces are ignored; phones are compared digits-only (3+ digits). Nothing else on the page changed.
- Not verified on real data (built in the cloud sandbox); check after the Railway deploy by
  searching a word that exists only in a supplier's note.

### Phase 50 — "שרביה CRM" → "ProEvent CRM" + bolt logo in the leads header ✅ Built 2026-10-19
Oran (19.10): the product name shown in the app is now "ProEvent CRM" in all three places —
top bar (`App.jsx`), leads-page header (`LeadsPage.jsx`) and the login page (`LoginPage.jsx`).
The purple "ש" square next to the leads-page title is replaced by the bolt app icon
(`/logo/app-icon.svg`, same 36px rounded box). Nothing else changed.

### Phase 49 — Analytics page wider than the phone screen ✅ Built 2026-10-17
Oran's phone (17.10): opening אנליטיקס shifted the whole app sideways — the mode button, KPI
cards and bottom nav were cut off. Two elements were wider than the viewport, which on mobile
widens the layout viewport and drags the fixed header/nav with it: the "מ- / עד" date inputs
(two `type=date` inputs do not shrink) and the 6-month bar chart (each column's "MM/YYYY" label
set a minimum width). `AnalyticsPage.jsx`: date row wraps and inputs are `min-w-0 max-w-[10.5rem]`;
chart columns `min-w-0` with `gap-1` and 10px labels on phones (`sm:` unchanged); page root
`overflow-x-hidden` as a safety net. Desktop unchanged.

### Phase 43 — "לא ענה" badge in the leads table ✅ Built 2026-10-15
Oran (phone, 15.10): the amber "📵 לא ענה" badge under the stage badge wrapped onto two lines
and was smaller than the stage badge. `LeadsPage.jsx`: same text size as the stage badge,
`whitespace-nowrap`, phone emoji removed — reads "לא ענה" on one line.

### Phase 42 — Home-screen / app-list icon shows the current logo ✅ Built 2026-10-15
Oran's phone (15.10): the PWA shortcut ("crm" on the home screen, the app list and the splash
screen) still showed the old gradient bolt on white, although `app-icon-512.png` in the repo is
the current white-bolt-on-gradient icon. Android/Chrome keeps the icon it fetched when the
shortcut was installed and only re-fetches when the manifest's icon URLs change, so the fix is
cache-busting plus the missing sizes: `manifest.webmanifest` icons are now `app-icon-192.png?v=2`
and `app-icon-512.png?v=2` (any + maskable); `index.html` links `manifest.webmanifest?v=2`,
`favicon.svg?v=2` and a new opaque `apple-touch-icon-180.png?v=2` for iPhone. Chrome updates an
installed shortcut's icon within ~a day of the next open; if it does not, remove and re-add the
shortcut. Bump `?v=` again whenever the icon file changes. iOS does not refresh an installed
home-screen icon at all — re-add it there.

### Phase 40 — Top bar on phones: no ✈️ toggle, two rows when badges are shown ✅ Built 2026-10-14
Oran's phone screenshots (14.10): the ✈️ "abroad" toggle cluttered the top bar, and the three
badges (ממתינים / אירועים לא מוכנים / תשלומים בלי קבלה) and the mode button ("מכירות ▾") fought
for one 44px row — first the button was pushed off screen, then (round 1 fix) the badges were
clipped under it. Oran chose a second row over compact badges or a single bell.
`App.jsx` `GlobalHeader`: ✈️ toggle no longer rendered (`AbroadToggle` + `/calls/me`
`abroad_mode` stay in the code, no UI for now). On phones (< `sm`), while any badge is shown the
bar is 80px: brand + mode button on the first row, badges on a 32px second row (scrolls sideways
if ever needed); `html.crm-header-tall` is toggled so the 15 route spacers (`.crm-header-spacer`,
`index.css`) grow to 80px and the doc-review toast uses `--crm-header-h`. Desktop: one 44px row,
brand | badges | mode, unchanged.

### Phase 33 — Calendar deep link on iOS ✅ Built 2026-10-14
Opening a lead from Google Calendar on iPhone opened the wrong lead (`?lead=836` → lead 83):
iOS link detection drops the last digit of a URL that ends a Hebrew line. Event descriptions
(`calendarService.js`, lead events + meetings) now put the URL on its own line and end it
with `&src=cal`, so the id is never the last character. Older events pick it up on the next
re-sync (mark/edit, or הגדרות → סנכרון יומן).

### Phase 32 — Stay logged in ✅ Built 2026-09-27
Oran kept landing on the public landing page / login from new tabs and after "back", on
Mac and phone. Causes: the `crm_app` cookie that makes `GET /` serve the app was only ever
written by `LoginPage` (JS) — sessions from before the landing page (2026-09-14) never had
it, and Safari deletes JS-written cookies after 7 days. Fixes (`server/middleware/auth.js`):
- The server sets `crm_app=1` (1 year, SameSite=Lax, Secure on https) on login and on any
  authenticated API call where it is missing — heals existing sessions automatically.
- Sliding expiry: a valid token older than a day is re-issued for 30 days in the
  `X-Refresh-Token` header; `client/src/api.js` stores it. Before re-issuing, the user's
  `blocked` flag is checked, so blocking still cuts a long session off within a day.
- The landing page redirects to `/login` (→ app) when a token is in localStorage.
Not fixed: `proevent.co.il` (no www) has no DNS record; only `www.proevent.co.il` resolves.

### Phase 31 — Search by payment amount ✅ Built 2026-09-25
Typing an amount in the leads search (`15000`, `15,000`, `₪15,000`, 3–7 digits, optional
decimals) also matches leads whose money fields are within ±1 ₪: the contract (signed,
else latest) `calculated.depositAmount` / `depositAmountVat` / `remainingBalance` / `total`
/ `subtotal`, and the card fields `deposit_amount`, `full_payment_amount`,
`remaining_balance_override`. Works in every tab (search already spans all stages). The
same number still matches phones, so both kinds of leads show; each row gets tags under the
name saying why it matched — `📞 טלפון` and/or `💰 <field> · ₪<amount>` (מקדמה בחוזה /
יתרה בחוזה / סה"כ חוזה / מקדמה שהתקבלה / תשלום מלא / יתרה ידנית). Tags appear only when
the search contains ≥3 digits. Ranking: name > phone > amount (+30). Server: `GET
/api/leads?search=` returns `amount_matches text[]` ('key:formatted') and `phone_match`.

### Phase 30 — Production: full payment, אחראי הפקה, production briefing, close reminders, "not ready" badge ✅ Built 2026-09-12
Requested by Oran (2026-09-12):
- **Full payment** next to the deposit in the card's תשלומים section: `full_payment_amount`,
  `full_payment_date`, `full_payment_confirmed` (same shape as the deposit). On customer
  signature (`POST /api/contracts/:token/sign`) the deposit amount and the full-payment
  amount are auto-filled from the contract's calculated values **incl. VAT**
  (`depositAmountVat`, `remainingBalance`) — only where still empty; both stay editable.
  Recording the full payment does NOT move the stage; the אחראי הפקה moves the lead to
  "אירוע הסתיים והתקבל תשלום" by hand.
- **אחראי הפקה** (`leads.production_manager_id`) — dropdown of production/admin/manager users
  at the top of the תשלומים section. `/api/users` now also returns `roles`.
- **Production morning briefing** (`services/productionBriefingService.js`, kind
  `production_morning`, same hour as the sales morning briefing, default 8:00) to every user
  with the production role + admins/managers, everyone's events. Sections: events in the next
  7 days with what's missing; past events not closed; deposits/full payments not confirmed;
  the recipient's open production tasks due today/overdue. Preview:
  `GET /api/production/briefing-preview?kind=morning|close`.
- **Close reminder** (kind `event_close_reminder`, `event_close_reminder_hour` setting,
  default 10:00): each אחראי הפקה gets their events whose date passed but are still in
  deposit/production, every day until closed; managers get one aggregate copy
  (`event_close_reminder_mgr`).
- **Red header badge "N אירועים לא מוכנים"** (production users + managers) next to
  "ממתינים": events in the next 7 days with something open — brief not filled, production
  checklist not complete, deposit not confirmed, no אחראי הפקה. Click → `UnreadyEventsModal`
  (name, in how many days, owner, tags of what's missing); row → opens the lead.
  Data: `GET /api/production/unready-events` via `services/eventReadiness.js`.

### Phase 29 — Remove event from calendar (unmark) ✅ Built 2026-09-12
Lead "איימי ורן חתונה" was cancelled (moved to לא סגרו) but its red event stayed on Google:
the lost-transition delete used a stale `google_event_id` and failed silently. Also, clicking
"סגור" again did nothing visible — Oran expected it to cancel. Now: clicking the active
button again shows a confirmation popup and calls `POST /calendar/leads/:id/unmark`, which
deletes the Google event(s) of the lead (stored id + lookup by `crmLeadId` / `ליד #` marker)
and the `calendar_events` row. The לא סגרו transition uses the same robust removal.
Events created before 2026-09-12 by hand in Google (no CRM marker) cannot be found and must
be deleted in Google manually.

### Phase 39 — WhatsApp voice notes playable ✅ Built 2026-10-12
Reported from Oran's phone (lead "ונסה מפיקה"): an inbound WhatsApp voice note showed in the
WhatsApp tab as raw text `[[FILE:<id>|<uuid>.oga]]`, and in the lead's Files list as a UUID
`.oga` name that the phone could not open. Fix (client only, `LeadCard.jsx`):
- `WaBubbleBody` renders WhatsApp bubbles: text + `[[FILE:]]` markers → file button, or for
  audio (`isAudioFile`: audio/* mime or oga/ogg/opus/mp3/m4a/wav/aac/amr) a `VoiceNotePlayer`
  (▶️ button → `/api/files/:id/url` signed URL → inline `<audio>`).
- Files list: audio files are titled "🎤 הקלטה קולית מתאריך <date>" with an inline "האזן" player
  instead of the UUID name + new-tab open.
- Timeline (`BodyWithFile`): audio markers use the same inline player.
Applies to existing messages too (display-only, no data change).
- Player (same day, Oran's request): custom controls — ▶/❚❚ play-pause button, a slider that
  moves with playback and can be dragged to seek, and `0:12 / 0:45` time. The file is fetched
  once into a blob URL so WhatsApp .oga files (no duration header) get a real duration and seeking.

### Phase 28 — Calendar link self-heal ✅ Built 2026-09-12
Bug: lead "אורי בלוך שבת חתן" was marked סגור in the CRM but stayed yellow in Google
Calendar, and "פתח ביומן Google" opened "Could not find the requested event". Cause: the
`calendar_events` row pointed at a Google event that had been deleted; the patch on
"סגור" failed silently (404) after the DB was already updated. Fix in
`calendarService.js`: on 404/410 the sync relinks to a surviving event of that lead
(found by `crmLeadId` private property or the `ליד #<id>` description marker, ±1 day
around the event date) or creates a new one, and updates `google_event_id`/`html_link`.
`GET /calendar/leads/:id/status` now verifies the event on Google and triggers the same
recovery, so opening the lead card fixes stale links by itself.

### Phase 27 — Briefing rework + sales_manager role ✅ Built 2026-09-08
Reported from Oran's phone: the briefing's AI opener read oddly, and from the list it
was impossible to tell what to do. Rewritten as a deterministic message (see "AI sales
briefings") showing per lead when the contract/offer went out, the last contact (when,
who, what) and who has the ball. Fixed managers who also hold `sales` getting a
rep-scoped briefing. New `sales_manager` role (מנהל מכירות) — sees every rep's leads in
the worklist/briefing/AI chat without manager privileges; selectable in the admin users
screen.

### Phase 25 — Multi-contact sends ✅ Built 2026-09-05 (`49b771e`)
See "Multiple recipients (contact people)".

### Phase 26 — Voice notes ✅ Built (`38860a7`)
Record a voice note in the activity composer; transcribed to Hebrew text with Whisper.

### Phase 234 — עובדים: editing a contract that was already sent — and one that was already signed ✅ Built 2026-12-07, on main 2026-12-08 (1.96.0) — routes run on pg-mem; client builds, eslint clean; not seen in a browser
Oran: "אני רוצה שתהיה לי האפשרות לערוך חוזה של עובד שכבר נשלח ואז אני אוכל ללחוץ שמור לאחר העריכה וזה
יופיע אצל העובד שוב כשהוא יחזור להסתכל על זה".
- **Sent, not signed**: editing was already allowed (text by click, terms by "עריכת פרטים"), each change
  saved as it is made, and the employee always reads the current wording. What was missing is the
  closing step: `SaveForEmployee` at the end of the contract window — "שמור. העובד יראה את החוזה
  המעודכן" → `POST /:id/contract-updated {notify}` (changes nothing in the contract; optional WhatsApp
  with a link to his page). The window also links to "עריכת הפרטים" for such a file.
- **Already signed**: `POST /:id/contract-reopen` — the signed version (snapshot, signature file,
  signing time) is pushed to the new `employees.contract_history` (JSONB array), `contract_snapshot` /
  `contract_signed_at` / `steps.contract` are cleared, and a file that was 'waiting_approval' or
  'active' goes back to 'in_progress'. From there it is an unsigned contract like any other. The button
  "עריכת החוזה החתום" asks for a confirmation that says exactly this. A signed text is never edited in
  place.
- Employee: `contract_reopened` in `GET /my-onboarding`, and an amber line in step 4 — the employer
  updated the contract, the earlier signature no longer holds, read and sign again.
- Not built: a screen to read the versions kept in `contract_history`; a diff of what changed.

### Phase 235 — עובדים: "הורד את החוזה ל-PDF" at the top of the contract window ✅ Built 2026-12-08 (1.96.0) — client builds, eslint clean; not seen in a browser
Oran: "כשאני פותח חוזה אני אוכל להוריד אותו לpdf - שזה יופיע למעלה ויהיה כתוב הורד את החוזה לpdf גם אם
נחתם וגם לפני שנחתם".
- `ContractPdfButton` in `EmployeesPage.jsx`, first thing in `ContractModal` once the contract loaded:
  `POST /employees/:id/file-link {which:'contract'}` → the five-minute link of Phase 233 with `&dl=1`.
  Before the signature (also after a reopen) the file is the current wording with empty signature
  lines; after it, the signed contract. A draft whose terms are not complete answers with the reason.
- The הצגה / הורדה pair lower in the window was left as it is.

### Phase 236 — Check-in day list: its own page, dark look, search ✅ Built 2026-12-08 (1.97.0)
Oran: "תעשה את הנראות של רשימת המוזמנים שנפתחת באירוע שהגרפיקה תהיה בסגנון של אישור ההגעה של האנשים,
וגם שכשנפתחת רשימה זה יהיה בדף נפרד ובפנים תהיה אפשרות של חיפוש לפי שם או טלפון." Read as the list that
opens from a date in "צ'ק-אין בכניסה" (Phase 227); he saw a screenshot and approved ("מאושר"). The guest
list inside a campaign (`RSVPDetailPage`) was not touched.
- `client/src/pages/RSVPs/CheckinDayPage.jsx`, route `/rsvps/checkin/:day` (inside the app shell). Replaces
  the bottom-sheet `DayModal` of `CheckinSummary.jsx`; a date row now navigates to the page.
- Look of the guest check-in screen: dark `#120c2b`, gradient circle with the number of arrivals, panel
  rows, Rubik + Manrope. Row: name, phone (tap to call), arrival time, "ברשימה" / "לא ברשימה".
- Search box filters by part of the name or part of the phone (digits only are compared, local `05…` and
  `972…` forms both match). Counter "N מתוך M"; CSV download kept (always the whole day).
- No server change (`GET /api/checkin/day/:day`).
- Checked with headless phone-size screenshots on stubbed data: open from the card, search by name, by
  phone with a dash, no-result message, back button. NOT checked on a real phone.

### Phase 237 — Lead statuses: instant change, clear going back, press effect on all buttons, guide topic ✅ Built 2026-12-08 (1.98.0)
Oran (8.12): the status buttons are not clear — (a) the assistant should explain what each status click
does and how to go back ("אם לחצתי על סטטוס מתקדם ואני רוצה לחזור… אני צריך ללחוץ על הסטטוס הקודם"); (b) a
press should look like a press, on the buttons of the whole system; (c) going back "איטית מאוד… ולא ברור
שזה חוזר אחורה".
- **Why it was slow:** `changeStage` waited for the save and then for a full reload of the card before the
  chain moved — in both directions; going back was just where it hurt, because nothing showed it worked.
- **`LeadCard.jsx`:** the tapped status becomes current at once (ticks after it drop), the save runs
  behind, the card reloads without blocking; on a failed save the chain returns to what it was with the
  error. A line under the chain says what happened for 5 s: green "✓ הסטטוס עודכן ל…" or amber
  "↩ חזר לסטטוס …". Tapping the current status does nothing (it used to send a no-op save).
- **`index.css` (base layer, `:where()`):** every `button` / `[role=button]` / `summary` shrinks to 95 % and
  darkens while pressed; no grey tap flash; `touch-action: manipulation`. Any utility on a specific button
  still wins; reduced-motion keeps the darkening only.
- **Guide:** new topic `statuses` — how the chain looks, what a tap does, how to go back, which tab each
  status belongs to, and per status: what is automatic (meeting booked from "בוצעה שיחה ראשונית", offer /
  contract sent, digital signature), what asks first (signed contract, payment proof, full payment), what
  drops hot / urgent, and that "לא סגרו" deletes the lead's meetings, calendar event and open tasks.
- Checked (9 Playwright checks, phone size; the save request was held back on purpose): pressed style,
  status shown before the server answers, both notes, saved value kept after reload, rollback on failure.
  Not checked: production; the press effect on every screen (one global rule).

### Phase 238 — Status note floats above the bottom bar ✅ Built 2026-12-08 (1.98.1)
Follow-up to Phase 237, found in my own screenshot: on a phone the note under the status chain ("↩ חזר
לסטטוס …") fell below the fold, behind the bottom bar. It is now a floating pill fixed just above the
bottom bar, seen wherever the chain is scrolled to. Checked: the note's box is on screen and above the bar,
and the other nine checks still pass.

### Phase 239 — Mail check: a long AI answer was cut and the email never became a lead ✅ Built 2026-12-08 (1.98.2; committed on the Mac as 1.94.2 / Phase 233 and never pushed, merged 2026-12-08) — cause inferred, not seen in the logs
Oran: the StageOne inquiry (8.12) still was not a lead after the hourly check (Phase 230) had run. On
production: no lead, no "הגיע גם מ-מייל" chip (so not `lead_exists`), and failures are not written anywhere.
The likely cause: `classify` asked for `max_tokens: 350`; a detailed Hebrew inquiry (six dates, eleven
questions) gives a longer JSON, it is cut, `JSON.parse` throws, the email counts as an error and is tried
again every hour with the same result. Not confirmed — this session cannot read the server log.
- `classify`: 900 tokens, one retry at 2,500 when the answer is not valid JSON; the prompt asks for one
  phone and short fields.
- The last run's summary, with up to five error messages, is saved in settings `email_ai_check_last_run`.
- Admin only, no screen: `GET /api/admin/email-checks?days=3` (verdict per email) and
  `POST /api/admin/email-checks/run` (`recheck_gmail_id` forgets one email's verdict first).
If StageOne still does not come in after the deploy, the verdict list / last-run errors say why.

### Phase 240 — כספים: financial insights (תובנות פיננסיות) ✅ Built 2026-12-08 (1.99.0) — logic run on sample data, page seen in Chromium with mocked API; not run against the real database
Oran: wants insights in כספים on top of what exists — expense breakdown, income breakdown (if there is data),
odd small services that can be dropped, fixed charges that went up on their own (Bezeq / Golan), the yearly
cost, and tasks created automatically under כספים. Later in the same chat: income only from what the customer
uploads (חשבונית ירוקה or any income report; the bank if he allows) — never from the CRM; for every change —
how to contact, what to say, an email draft and the address; design in the look of אישורי הגעה. Approved on a
mock-up (Design artifact "CRM כספים — תובנות פיננסיות").
- **Email check first (his request):** the card statements do not arrive by email. In oranwv@gmail.com MAX
  ("פירוט החיובים לכרטיסי לאומי… מוכנים לצפייה") and CAL ("דף פירוט החיוב החודשי שלך זמין") send only a notice;
  the business mailbox has none at all. So uploading stays, and the notice now opens a task (below).
- **Data:** `finance_period_entries` (every bank / CAL / MAX row of every period) — nothing new to upload. A row
  that sits in two periods counts once; the bank row that pays a card company is dropped (its detail is in the
  card file). Salary rows stay (category שכר) although the reconciliation excludes them.
- **`services/financeInsights.js`:** merchant key (name without ח.פ. suffixes / reference numbers); category by
  keyword rules, else AI once per merchant (`gpt-4o-mini`, feature `finance-insights`, in the background, saved in
  `finance_merchant_categories`; a user's correction wins). Breakdown by category / merchant / source / month.
  Fixed charge = a merchant seen in 3+ months, one charge a month in 75%+ of them, still charged in the last two
  data months, 60%+ of the amounts within 25% of the median; wages and taxes are left out. Price rise = the last
  price against the median of up to three months before it began, at least ₪2 and 3%, at most double; utilities
  are marked "לפי צריכה" and never count as a rise. Small = fixed, up to ₪100 a month. Double charge = same
  merchant, amount and source up to 3 days apart in the last two months (not for merchants charged 3+ times a
  month). New merchant = first ever charge in the latest month, ₪150+, when there are 3+ months of history.
- **`services/financeInsightActions.js`:** "מה עושים" per insight — contact, phone script, email draft, steps —
  from templates (no AI). Contact details only with a source: Golan Telecom from its own contact page (8.12.2026);
  Bezeq's 199 is marked as not taken from the official site. Otherwise the address the supplier's invoices come
  from (`finance_invoice_files`, no-reply senders skipped) or "לא נמצאו פרטי קשר מאומתים".
- **Tasks:** `POST /api/finance/insights/tasks` (`insights: [key]` / `all` / `smallAll`) writes `hub_tasks` with
  category `finance` (the category already existed in ניהול משימות) for whoever pressed, due in 7 days;
  `finance_insight_tasks` keeps one task per insight key (an open task blocks a second one; "all" also skips an
  insight that got a task in the last 60 days). "נחסך עד היום" = closed tasks whose charge is now lower or gone,
  times 12.
- **Income:** `finance_income_entries`, filled only by `POST /api/finance/income/upload` (xlsx / xls / csv with
  a date column and an amount column, found by header; or a bank statement PDF — its credit rows) and, when
  setting `finance_income_from_bank` = 1, by the credits of bank PDFs uploaded to the reconciliation from then
  on. The same file twice adds nothing. An income report as a PDF is not read. `DELETE /api/finance/income` clears.
- **Statement notice → task:** `financeInvoiceScanner.statementNoticeTask` — a subject like "דף הפירוט… מוכן /
  זמין / ממתין", up to 20 days old, opens one hub task (כספים) for the first admin. Works only for a mailbox
  that is connected to the finance scan — whether oranwv@gmail.com is connected was not checked.
- **Client:** `/finance/insights` (`pages/finance/FinanceInsightsPage.jsx`), a second tab "תובנות" in the כספים
  bottom bar. The existing כספים page is untouched.
- **Not built (was in the mock-up or the talk):** yearly-renewal reminder, supplier price creep per event,
  monthly WhatsApp summary, reading the Bezeq invoice to say what changed, automatic download from the card
  sites. The provider contact list has two entries.
- Checked: `analyse` on a made-up half year (Bezeq 189→229, Golan 59→69, a ₪55 subscription, a double charge, a
  new merchant) gives the expected lists; the income reader on a sample sheet; `node --check`; client builds;
  eslint clean on the new page; the page and the "מה עושים" window seen at phone width with a mocked API.

### Phase 241 — Event brief: supplier arrival hours + WhatsApp reminders (plain / with arrival confirmation) ✅ Built 2026-12-09 (1.100.0)
**Request (owner):** in the event brief, write for each supplier the hours he arrives; next to each supplier a "שלח תזכורת" button and a "שלח תזכורת עם אישור הגעה" button; the hours must stay editable also after the suppliers were closed. Mock-up approved ("מאושר") with the defaults: supplier answers with buttons, no "send to all", shift-scheduled staff take their hours from the shift.

**Built:**
- `EventBriefModal.jsx` — in "ספקי האירוע" every supplier is now a row (was a chip): name (opens the supplier as before), phone, ✕, then `SupplierTimes`: "הגעה:" / "עד:" time fields (stored as `arrive` / `leave` on the supplier object inside `categorySuppliers[row]` and on `suppliers[]` items; never locked), the two buttons, and the state of the last reminder (✅ אישר/ה הגעה / ❌ לא מגיע/ה / ⏳ נשלחה תזכורת, עוד לא ענה/תה / ✓ נשלחה תזכורת, with date + hour) plus "השעה שונתה אחרי התזכורת" when the arrival hour differs from the one that was sent. `setRowSuppliers` keeps the hours when the picker rebuilds the list. External suppliers get the same block; buttons appear only once a phone is typed.
- A supplier placed through "סידור עבודה" (accepted offer in `GET /shifts/lead/:id`) shows the shift's hours read-only ("מסידור העבודה") and no reminder buttons — its reminders belong to the shift schedule.
- `ReminderModal` — the message is fetched (`POST /leads/:id/supplier-reminders/preview`), shown in an editable textarea, and goes out only on "שלח בוואטסאפ" (`POST …/send`). Closes on back (`useBackGuard`).
- Server: `services/supplierReminders.js` (table `supplier_reminders`; `compose`, `send`, `listForLead`, `handleButton`, `handleText`) and `routes/supplierReminders.js`. A confirmation reminder is sent with Green API buttons `supr_<id>_yes|no`; when buttons fail it falls back to a plain message asking to answer "מגיע" / "לא מגיע". Answers are caught in `routes/whatsapp.js` and `services/whatsappPoller.js` (button, or text after the shift handler declined it). A decline is WhatsApped at once to whoever sent the reminder. Every reminder is logged in the supplier's timeline (`supplier_interactions`). A failed send records nothing.
- PDF (`eventBriefDoc.js`): hours appear next to each supplier, e.g. "ליז 055… (17:00–23:30)".
- Assistant guide: topic `production` explains hours, both reminders, where the answer shows, and the shift-schedule exception.

**Verified:** service test with stubbed DB + Green (13 checks: message text, edited text sent, buttons ids, fallback, yes/no by button and by text, decline notification, unrelated text ignored, failure records nothing, bad phone refused); Playwright at phone size (12 checks: hours shown/saved, shift supplier read-only, window opens without sending, edited text sent once, ⏳ and "השעה שונתה" states); `vite build`.
**Not verified:** production; real Green API (that the buttons render on a supplier's phone and the button answer comes back).

### Phase 242 — Production events: new tab 'הסתיימו ולא שולמו' ✅ Built 2026-12-09 (1.101.0)
**Request (owner):** in הפקה → אירועים, events that ended without payment go to a new tab; "בהפקה" shows only events that did not happen yet. An event that took place moves to the new tab two days later when no payment was received; when payment was received it moves straight on (to "אירועים שהסתיימו").

**Built (`client/src/pages/EventsPage.jsx`, client only):** three tabs — "בהפקה", "הסתיימו ולא שולמו" (red count next to the name), "אירועים שהסתיימו". The page loads all closed events once (`GET /leads?tab=closed`) and `tabOf(lead)` splits them: stage `completed` → finished; event day passed + full payment confirmed → finished at once; event day passed, no full payment → stays in "בהפקה" for 2 days (red frame as before), then "הסתיימו ולא שולמו"; future / today / no date → "בהפקה". No stage is changed in the database — only where the event is listed. Guide topic `production` updated.

**Verified:** Playwright at phone size with 8 sample events (future, today, yesterday unpaid, 2 days unpaid, a week unpaid, yesterday paid, completed, no date) — each lands in the expected tab; `vite build`. **Not verified:** production data.

### Phase 243 — Insights: small fixed charges were missed ✅ Built 2026-12-08, merged to main 2026-12-09 (1.101.1; committed on the Mac as 1.99.1 / Phase 241 and not pushed) — on sample data only
Oran, looking at the live screen: only four small charges — where are the Google charges and the card fees?
The real rows were not seen (no database access from the session); the rules explain it: a merchant charged
more than once a month failed the "one charge a month" test as a whole, reference ids glued to the name
("GOOGLE *Workspace P1a2b") made a new merchant every month, and the `fees` category was left out of the list.
- Second pass in `analyse`: a merchant that is not a fixed charge as a whole is split into series of amounts
  within 12% of each other; a series seen in 3+ months, the same number of charges (up to 4) in 75%+ of them,
  still charged in the last two data months and up to ₪150 a month, is a fixed charge (`partOfMany`, key
  `<merchant>|~<amount>`). Not for wages, taxes, utilities, marketing, or merchants with more than 12 series.
- `merchantKey` drops id-like tokens (letters and digits mixed, 5+ characters) before the digit runs.
- `fees` rows now appear under "שירותים קטנים לבדיקה". Marketing (ad spend) is "by use": no price-rise flag.
- "נחסך עד היום" ignores series keys (they are not followed month to month).
- Category corrections saved for a merchant whose key changed with the new `merchantKey` no longer apply.


### Phase 244 — Production screen: "+" at the top and financial documents above the files ✅ Built 2026-12-09 (1.102.0) — client builds, eslint unchanged; not seen in a browser

Oran (9.12.2026): issuing a financial document (חשבונית מס etc.) was in the old production screen and
"disappeared"; he wants a "+" at the top of the production screen with it and with a new task. It had not
been removed: it lives in the "+" of the סטטוס block under "פרטים ופעילות", which the production screen
(Phase 154) does not show. He approved a mock-up, asked for the rest of the old "+" actions too, and for
issuing a document also further down, above the files.
- `ProductionScreen`: a 44px violet "+" in the top card next to the days counter, opening a small menu from
  the new `actions` prop: הוצאת מסמך פיננסי, משימה חדשה, קבע פגישה, הצעת מחיר, חוזה, שלח לינק לביקורות.
  Each opens the same window the lead card already has (`InvoiceModal`, `AddTaskModal`, …).
- New card "מסמכים פיננסיים" (`#prod-finance`) above "קבצים": the lead's documents list (`financeDocsSlot`)
  and "+ צור מסמך (חשבונית מס / קבלה / חשבונית עסקה)" (`onCreateInvoice`).
- `LeadCard`: the documents list markup moved into one `pendingDocsList` used by both places (same markup);
  `productionActions` built there. The old "+" and its bottom sheet are unchanged. No server change.

### Phase 246 — וואטסאפ tab: "סרוק עכשיו" + connection state ✅ Built 2026-12-09 (1.103.0) — not tried on production

Asked by Oran 2026-12-09 after the business WhatsApp was logged out of Green API twice (27/11
phone change, ~2/12, 9/12) and inbound messages were missing from the CRM. Placement (the
green header of the וואטסאפ tab) proposed in chat and approved by him.

- **"סרוק עכשיו"** button in the tab's green header → `POST /api/whatsapp/sync-now` runs
  `waSyncService.syncWhatsAppMessages()` at once — the same missed-messages sync the server runs
  every 30 minutes (Green API `lastIncomingMessages` / `lastOutgoingMessages`, last 24 h, rows
  de-duplicated by `external_id`). The service now returns `{ recovered, error }` and runs one
  at a time (a press during the timed run joins it). The page shows "נכנסו N הודעות חדשות" /
  "אין הודעות חדשות" / a failure line for 8 seconds, then reloads the list and the nav badge.
- **Connection state** under the title: "מחובר" (green dot) / "מנותק" (red dot) from
  `GET /api/whatsapp/status` (`getStateInstance`, cached 20 s, polled every 60 s; any logged-in
  user — the existing `/api/admin/whatsapp-status` stays admin-only). Not authorized → a red
  line "הוואטסאפ מנותק… צריך לחבר אותו מחדש באתר Green API" and the scan button is disabled.
  When Green API does not answer the state is `unknown`: nothing is shown and the button works.
- Limits (unchanged): only what Green API itself received — messages sent while the phone was
  logged out are not recovered; 24 hours back; media recovered by the sync is stored as text
  (`📎 name`), not as a file.
- Verified: `node --check`, the service's return value and single-run guard, client build +
  headless Chromium (phone) with mocked API for connected / disconnected / scan result.
  NOT verified against Green API or production.

### Phase 247 — Callback alert: 'לא שלי – אל תזכיר לי שוב' (stop someone else's callback for me only) ✅ Built 2026-12-10 (1.104.0)
**Request (owner):** when a "call back" alert that is not mine pops up, let me end that alert for myself — a button like "לא הליד שלי תפסיק את התזכורות" (asked for a better phrase; chose "לא שלי – אל תזכיר לי שוב").

**Built:**
- `tasks.callback_muted_by INT[]` (boot migration) — the users who asked not to be reminded of this callback.
- `POST /api/callbacks/:id/mute` — adds the caller (once). Refused for the assignee himself (his own callback is handled with snooze / done).
- `GET /api/callbacks/due` — the escalation branch (other people's late callbacks) skips callbacks the user muted; his own callbacks are unaffected.
- `runCallbackReminders` — the WhatsApp to the other sales users also skips whoever muted, including after the callback is moved to a new time.
- `CallbackPopup.jsx` — in a window of somebody else's callback: button "לא שלי – אל תזכיר לי שוב" with the line "ההתראה תיפסק רק אצלך. אצל <הנציג> ושאר הצוות היא ממשיכה." Not shown on one's own callback.
- Guide topic `tasks` updated.

**Verified:** routes against a temporary local Postgres (8 checks: gone for him only, assignee and third user still get it, pressed twice stored once, assignee cannot mute, WhatsApp skips him, stays muted after a new time); Playwright at phone size (button shown only on another user's callback, press closes the window); `vite build`. **Not verified:** production.

### Phase 248 — Contract / price offer: save draft and continue from it ✅ Built 2026-12-10 (1.105.0)
**Request (owner):** in the contract and in the price offer, a "save draft" at the end, to come back to the draft later; and show somewhere that a draft exists to continue from (asked where I think). Mock-up approved ("כן תבנה").

**Built:**
- Server `routes/docDrafts.js` + table `doc_drafts` (PK lead_id + kind, state JSONB, saved_by, saved_at): `GET /api/leads/:id/doc-drafts` (which drafts exist, without the state), `GET|PUT|DELETE …/doc-drafts/:kind`. One draft per lead per kind; a new save replaces it; visible to everyone who can open the lead. `POST …/doc-reviews/sent` (called when a document is sent to the customer) also deletes that kind's draft; a PDF download keeps it.
- Client `components/DocDraft.jsx`: `SaveDraftButton` ("💾 שמור טיוטה" on the preview, above the send buttons, with "✓ הטיוטה נשמרה · time"), `DraftBanner` ("📝 יש טיוטה שמורה · נשמרה ע"י … · time" with "המשך מהטיוטה" / "מחק טיוטה" + confirm) on the first screen of both windows, `useDocDraft`.
- `LeadCard.jsx`: the state saved is the windows' existing `draftState()`; the loader that opened a shared ("שתף לפני שליחה") draft became `loadDraftState(d)` and now also opens the saved draft straight on the preview. A "טיוטה" tag on the "חוזה" / "הצעת מחיר" buttons of the lead card. "המשך מחוזה אחרון בתצוגה מקדימה" unchanged. No auto-save.
- The loader ignores an empty `texts` object (it blanked the preview).
- Guide topic for contracts/offers explains saving, where a draft shows, and when it is deleted.

**Verified:** routes against a temporary local Postgres (save, read by another user, replace, badge list, refusals, removed on send for that kind only, delete); Playwright at phone size on the contract window (tag on the button, banner, continue → preview, save sends the current state, delete with confirm) and the offer window opening unchanged without a draft; `vite build`. **Not verified:** production; the offer window's save / continue in the browser (same components and loader as the contract).

### Phase 245 — Sketch: pinch zoom to the fingers, no jump on drag, bigger rotate handle ✅ Built 2026-12-09 (1.102.1)
**Request (owner):** in the sketch (סקיצת פריסה): (1) finger zoom must zoom into the spot being pinched, not generally; (2) dragging an item suddenly makes the whole sketch jump; (3) make the rotate dot bigger, with a turn arrow, so it is easier to rotate and clear what it does.

**Built (`client/src/components/SeatingChart.jsx`):**
- Pinch zoom keeps the sketch point that is between the two fingers under them: the point is recorded at pinch start and after every zoom step (`useLayoutEffect` on `zoom`) the scroll container is moved accordingly. Also follows the fingers when they move together.
- The jump: the header is a wrapping row, and "מחק פריט" (on touch) and "שומר... / נשמר" (after the drop) appeared and disappeared in it — on a phone the row wrapped to another line and pushed the whole sketch down. Both now keep their place when empty (button `invisible`, status in a fixed-width slot), so the header height never changes. On a phone the header is therefore always the height it had with an item selected.
- Rotate handle: 30px on screen at any zoom (size divided by the zoom; was 14px in sketch units, about 5px when zoomed out), violet circle with a white turn arrow, `touch-action: none`.
- Guide topic `production` explains zoom, rotation and delete in the sketch.

**Verified:** Playwright at phone size with simulated touches — point drift under the fingers ≤0.4px on zoom in / out; the sketch's position is identical before touch, during drag and after save (reproduced a 45px jump before the fix); handle measures 30px and dragging it rotates the item; `vite build`. **Not verified:** a real phone. Known limit: while the zoomed sketch is still smaller than the screen in one direction there is nowhere to scroll in that direction, so the point can drift until it grows past the screen.
