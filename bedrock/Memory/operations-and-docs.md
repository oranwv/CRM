---
note_type: domain
project: CRM
updated: 2026-07-16
---

# Operations & Documents

Covers the post-booking side: event production, sales documents, and guest RSVP.

## Operations / Production module (תפעול)
- `OperationsPage.jsx`, components in `client/src/components/ops`,
  route `server/routes/operations.js`, `productionChecklist.js`.
- Tasks / maintenance / faults with a status lifecycle and dedicated detail views.
- Inventory checklists: add/edit items, "filled-by" stamp, permanent per-item
  notes with author + timestamp.
- Op reminders via WhatsApp (`meetingReminderService.js`, `reminderService.js`).
- "ops mode" calendar shows an event info card + seating chart.

## Sales documents
- **Contracts** (`contracts.js`) — editable deposit %, VAT, balance; deposit
  calculated from **pre-VAT subtotal**. PDF preview + signature page
  (`SignaturePage.jsx`). PDF generated with `puppeteer-core`.
- **Price offers** (`priceOffer.js`) — packages, extra-guest pricing, VAT
  toggle, editable preview rows.
- **Financial docs** — issued via GreenInvoice, see [[ai-and-integrations]].
  Non-manager submissions go to `pending_documents`; managers get a WhatsApp
  with a `/?pendingDocs=1` deep link that auto-opens the approvals modal.
- Multi-email selector when sending contract / price offer.
- **Chef/bar menu popup texts** (`fields.chefMenu`/`barMenu`) are anchored to
  their "המחיר כולל" bullet by **content match** (`/תפריט שף|chef menu/i`),
  never by array index — the includes list is editable and gets imported from
  price offers with a different layout. Same logic in 5 render sites:
  contracts.js, priceOffer.js, LeadCard contract + offer previews,
  SignaturePage. Keep them in sync.
- Postponement date in the cancellation section: computed (event + 6 months)
  but overridable via `texts.cancellationDateLabel` (same `*Label` pattern as
  remainderAmtLabel).
- `SignaturePage.jsx` is bilingual: all scaffolding/form strings branch on
  `contract_data.language === 'en'`, mirroring buildContractHtml.

## Seating charts
- `SeatingChart.jsx`, `SeatingTemplateGallery.jsx` — drag-and-drop canvas, AI
  assist, per-element guests + image.

## RSVP
- `client/src/pages/RSVPs`, route `server/routes/rsvp.js` — guest RSVP flow.

## Management dashboard (ניהול)
- `ManagementPage.jsx` — employee activity dashboard for admin/manager: calls /
  meetings split into done vs documented, first/last activity per employee.
- App "mode" switching via `client/src/context/AppModeContext.jsx`.

## Contract overrides — three renderers (from 2026-11-20, Phase 106)
- A contract is rendered in three places: the editor preview (`LeadCard.jsx`), the PDF (`buildContractHtml` in `routes/contracts.js`) and the signing page (`SignaturePage.jsx`). Edited values live in `texts.*Label`; `null`/missing = use the calculated value, `''` = the user deleted it. All three must use `?? ` / `!= null`, never truthiness.

**Inventory count by photo (Phase 203):** an inventory checklist has a "ספירה בצילום" card. A shelf
photo goes to `inventoryPhotoCount.js`; the model only reports what it sees, `resolveCounts` computes
the numbers and decides what to ask (hidden column end → range, dark bottle, boxes, unidentified caps).
Owner rules: closed bottles only; bottles stand in columns, `per_column` per item (default 4); a range is
saved as min + max and חוסרים uses the minimum; shelf-edge labels are never used to identify a product.
Confirmed counts live in the item's `photo_parts` inside `items_state`; photos in `op_checklist_runs.photos`.
From Phase 206: one summary for all photos of a pick (no per-photo review), unsure = a range, not a
question; unidentified bottles are framed on the photo and named from the drinks seen or by typing; drinks
not on the list are added to it on save.
From Phase 207 the photo count works only in the system-created drinks list (`op_checklists.kind = 'drinks'`,
"מלאי משקאות") — owner rule: drinks and other supplies (napkins…) never share a list.

## Finance insights (Phase 240, 2026-12-08)
- `/finance/insights` reads `finance_period_entries` only; income comes only from uploads (`finance_income_entries`) — by the owner's decision never from CRM payments.
- Card statements (MAX / CAL) do not arrive by email, only a "ready on the site" notice (seen in oranwv@gmail.com); the notice opens a hub task, the file is still uploaded by hand.
- Tasks from insights are `hub_tasks` with category `finance`, one per insight key (`finance_insight_tasks`).
- Provider contact details are added to `financeInsightActions.PROVIDERS` only with a named source.

