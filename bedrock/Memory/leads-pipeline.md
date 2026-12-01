---
note_type: domain
project: CRM
updated: 2026-06-14
---

# Leads Pipeline

The core entity is the **lead** (ליד). All leads are visible to everyone; each
has an assigned owner. Every action is attributed to the logged-in user.

## Lead sources (auto-captured)

- Website popup form + contact form (parsed from Gmail by subject line)
- Call Event supplier (info@hafakot.co.il), Telekol voicemail (email)
- WhatsApp (Green API webhook in prod, long-poll in local dev)
- Manual entry in the CRM
- Daily AI mail check (`emailLeadCheck.js`, source `email`) — free-text inquiries and any known-source email whose lead is missing (Phase 163)
- Planned: Facebook Messenger / Instagram DM (Meta Graph API)

**Match rule:** normalize phone to E.164 Israeli (strip non-digits, leading
`0` → `972`). Match → attach interaction; unknown → new lead at stage `new`.
WhatsApp dedup via `messages.external_id`. See `server/utils/phoneUtils.js`,
`server/services/gmailService.js`.

**Email match (Phase 163):** an email is used for matching only when it is a real address
(`gmailService.cleanEmail`) — lead platforms type one letter as a placeholder and that used to
merge unrelated leads. Phone match goes through `findLeadByPhone`.

**Arrivals (Phase 164):** `lead_arrivals` keeps every automatic arrival (new lead or an existing
one) with the prior channel; it drives the "הגיע גם מ-…" chip and the Call Event report
(duplicate = known ≤ 60 days before). Record new automatic channels through
`leadArrivals.recordArrival`.

## Pipeline stages

Defined in PRD "Pipeline Stages". Stage changes are audit-trailed. Leads have
lost reasons when marked lost. Stage advance from `new` is manual (see commit
`f92f2fc`).

## Data model

Full schema in `PRD.md` "Data Model": `leads`, `lead_interactions`, `messages`,
`meetings`, `tasks`, `files`, `calendar_events`, `users`, `processed_emails`.
Files use `[[FILE:id|name]]` marker syntax inside text. Storage is Supabase with
signed URLs (1h expiry).

Frontend: `LeadsPage.jsx` (list/board), `LeadCard.jsx` (full-screen modal with
Info / activity / files tabs).

## Production follow-through (2026-09-12)
- `leads.production_manager_id` (אחראי הפקה) — who owns the event in production; gets the daily
  close reminder for their past, still-open events. Distinct from `assigned_to` (sales rep).
- Full payment: `full_payment_amount/date/confirmed`, next to the deposit fields. Both amounts
  auto-filled from the signed contract (incl. VAT) only when empty. Stage never moves
  automatically — a person clicks "אירוע הסתיים והתקבל תשלום".
- "Not ready" (badge + briefing) = brief empty, checklist incomplete, deposit unconfirmed, or no
  אחראי הפקה — computed in `services/eventReadiness.js`; keep any new criterion there so the
  badge, the briefing and the reminder stay in sync.

## Guest range (from 2026-11-17, Phase 89)
- `leads.guest_count` (INT) is the lower number and the one every calculation reads; `leads.guest_count_max` (INT, nullable) is the upper number of a range like "100-120". Parse on the server (`parseGuestRange` in `routes/leads.js`), display with `fmtGuests()` (`client/src/utils/guests.js`). Never write a string into `guest_count`.
