---
note_type: work-now
project: CRM
updated: 2026-12-09
---

# Now

## 2026-12-10 — Phase 248 (1.105.0): contract + price offer — 'שמור טיוטה' on the preview (doc_drafts, one per lead per kind, shared, removed on send), banner 'יש טיוטה שמורה' on the window's first screen, 'טיוטה' tag on the lead-card buttons.

## 2026-12-10 — Phase 247 (1.104.0): callback pop-up of another rep — button 'לא שלי – אל תזכיר לי שוב' mutes that callback (pop-up + WhatsApp escalation) for the pressing user only (tasks.callback_muted_by, POST /callbacks/:id/mute).

## 2026-12-09 — Phase 246 (1.103.0): וואטסאפ tab — "סרוק עכשיו" + מחובר / מנותק

- `POST /api/whatsapp/sync-now`, `GET /api/whatsapp/status`; `waSyncService` returns `{ recovered, error }`. Details: PRD Phase 246.
- Background: the business WhatsApp was logged out of Green API on 27/11 (phone change), ~2/12 and 9/12 — cause not known; Oran was asked for the "Authorization history" from the Green API console.
- NOT verified against Green API / production. Offered, not built: an alert to managers (email / in-app) when the instance becomes not authorized.


## 2026-12-09 — Phase 245 (1.102.1): sketch (SeatingChart) — focal pinch zoom, fixed header height (no jump when an item is touched/saved), 30px rotate handle with a turn arrow. Not verified on a real phone.

## 2026-12-09 — Phase 244 (1.102.0): production screen — "+" at the top (financial document, new task, meeting, price offer, contract, review link) and a "מסמכים פיננסיים" card above the files. Client only; not seen in a browser.

## 2026-12-08 — Phase 243 (1.101.1, was 1.99.1 / Phase 241 unpushed on the Mac): insights find small fixed charges of merchants that charge several times a month (Google, card fees); fees listed

- Open: Oran to say whether the Google / card charges he expected now show; the real rows were never seen from the session.

## 2026-12-09 — Phase 242 (1.101.0): production events list split into three tabs (in production / ended unpaid after 2 days / finished; paid events go straight to finished) — client-side only, no stage change.

## 2026-12-09 — Phase 241 (1.100.0): event brief — supplier arrival hours (always editable) + per-supplier WhatsApp reminder / reminder with arrival confirmation (buttons supr_<id>_yes|no, text fallback), answer shown in the brief, decline alerts the sender, hours in the PDF; shift-scheduled staff read-only. Not verified on real Green API.

## 2026-12-08 — Phase 240 (1.99.0): כספים — financial insights screen (/finance/insights), tasks under כספים, income by upload only, card-statement notice → task

- Not pushed yet when written: local main also holds the merge of origin 1.98.1 with the mail-check fix that sat unpushed on the Mac (now 1.98.2 / Phase 239). Push needs Oran's OK.
- Open: is oranwv@gmail.com connected to the finance mail scan (needed for the statement-notice task); first look at the real numbers (categories by AI, false "fixed charge" hits); more providers in the contact list.

## 2026-12-08 — Phase 239 (1.98.2, was 1.94.2 / Phase 233 unpushed on the Mac): mail check — cut AI answer

- StageOne's detailed inquiry never became a lead: most likely the 350-token limit cut the JSON and the email failed every hour (inferred; no log access). Limit raised + retry; last run summary in settings `email_ai_check_last_run`; admin endpoints `/api/admin/email-checks` and `/email-checks/run`.
- After the deploy: run the check, confirm the StageOne lead (gmail id 1a2551715e177808) exists; if not, read the verdict list.

## 2026-12-08 — Phase 238 (1.98.1): status-change note is a floating pill above the bottom bar

## 2026-12-08 — Phase 237 (1.98.0): status chain answers at once (optimistic save + note), global press effect on buttons, guide topic "statuses"

## 2026-12-08 — Phase 236 (1.97.0): check-in day list is its own page `/rsvps/checkin/:day` in the dark guest look, with search by name or phone

## 2026-12-08 — Phases 234-235 (1.96.0): employment contract — edit after sending / signing, PDF button on top

- "שמור. העובד יראה את החוזה המעודכן" for a sent contract; "עריכת החוזה החתום" reopens a signed one (signed version kept in `contract_history`, employee signs again); "הורד את החוזה ל-PDF" at the top of the contract window, signed or not.
- Not run for real: Chromium PDF on Railway, the WhatsApp note, the screens on a phone. Oran to try on his own user.
- After the push: remove the worktree `~/Projects/CRM-employees` and bring `~/Projects/CRM` in line with main.

## 2026-12-08 — Phase 233 (1.95.0): employees — documents by a real download link, now on main

- Was 1.72.9 / Phase 198 on the branch `employees-ready` since 3.12 and never pushed; merged with main (1.94.1) and renumbered.

## 2026-12-08 — Phase 232 (1.94.1): leads filter panel height fitted to the screen so "סנן" is always reachable on a phone

## 2026-12-08 — Phase 231 (1.94.0): leads filter gained "מחכים לטיפול": unopened new leads / unread messages; filter panel scrolls inside itself on phones

## 2026-12-08 — Phase 230 (1.93.1): AI mail check every hour

- `emailLeadCheck.tick` claims per clock hour instead of once a day at 07:00 (an inquiry of the morning used to wait until the next day — Oran's StageOne email). Cost unchanged: each email is sent to the model once.

## 2026-12-08 — Phase 229 (1.93.0): task-hub boards on desktop — board fits the screen, sideways scrollbar always visible + edge arrows, each column scrolls inside itself

## 2026-12-08 — Phase 228 (1.92.1): manager notes window is back on the production screen (between the brief and the files); it had stayed only under פרטים ופעילות since Phase 154

## 2026-12-07 — Phase 227 (1.92.0): event guest check-in by NFC — public /checkin (name + phone), matched to the day's RSVP guest lists, per-day arrivals card in אישורי הגעה

- Open: Oran to write `https://www.proevent.co.il/checkin` on a sticker and try on a real phone (unverified); QR for the check-in sign if he wants it.

## 2026-12-07 — Phase 226 (1.91.1): assistant error messages now name the cause (aiError); JSON body limit 5 MB. Likely cause of Oran's failure: request during the 1.91.0 deploy restart

## 2026-12-07 — Phase 225 (1.91.0): contract wizard — button "המשך מחוזה אחרון בתצוגה מקדימה" opens the lead's last saved contract on the preview step

## 2026-12-07 — Phase 224 (1.90.0): assistant lessons — managers teach the assistant rules via a confirmation card; list in settings. Real model's behaviour on corrections unverified

## 2026-12-07 — Phase 223 (1.89.4): incoming WhatsApp files stored as a bare "📎 name" are re-fetched (retries + hourly 14-day sweep). Real Green behaviour unverified

## 2026-12-07 — Phase 222 (1.89.3): assistant hands over only the document asked for, not a look-alike

- Open: Oran to check whether a bank-account confirmation exists in the knowledge base as its own item.

## 2026-12-07 — Phase 221 (1.89.2): assistant hands over business documents from the knowledge base (prompt + server safety net)

- Open: Oran to retry "תשלח לי את הרשיון עסק".

## 2026-12-07 — Phase 220 (1.89.1): ✕ button on the security-cheque popup (same as "אחר כך": hidden until tomorrow)

## 2026-12-07 — Phase 219 (1.89.0): security cheque reminder; 1.88.1 fix for booking with two recipients

- `securityCheckService` / `SecurityCheckPopup`; checklist item `security_check_received`. Defaults taken where Oran did not answer: 7 days, security cheque only, managers alerted only when nothing was sent.
- On first deploy every event in the next 7 days triggers the 🧾 WhatsApp to its responsible person, and events ≤ 2 days away the 🚨 to managers.
- Open questions to Oran: reserve cheque in the message? manager alert when sent but not received?
- 1.88.1: `sendBookingMessage` takes `phones[]` (two ticked recipients broke 1.88.0). Possible duplicate meetings for the lead "טלי הפרשת חלה" 08/12 15:30 from the failed attempts — Oran told to check.

## 2026-12-06 — Phase 218 (1.88.0): customer confirms the meeting at booking

- `sendBookingMessage` (buttons `meetbk_<id>_yes|no`) → `date_confirmed_at`; arrival RSVP (`customer_status`) unchanged and still asked the day before. Short notice = one combined message.
- Not seen on a real phone yet: Oran to book a test meeting to his own number and press the buttons. Green API interactive buttons are beta — the links fallback covers a failed call.
- Open question to Oran: should the postpone message ("הפגישה נדחתה") also carry the date-confirm buttons? Left unchanged.

## 2026-12-06 — Phase 217 (1.87.0): the assistant explains the system from `server/guide/user-guide.md`

- 21 topics; `get_system_guide` tool, forced on how-to questions; must say "אני לא יודע" when the guide has no answer.
- RULE from now on: every screen / feature change updates its topic in `server/guide/user-guide.md` in the same commit.
- Open: Oran to try real questions; gaps he finds = missing lines in the guide. The assistant runs on gpt-6.2-sol (Phase 167 upgrade map; gpt-4o-mini in chat.js is only the fallback).

## 2026-12-06 — Phase 216 (1.86.2): permission changes reach a logged-in user on his next request

- Roles are re-read from the DB in `middleware/auth.js` (60 s cache, cleared on user save); client reloads once. Waiting for Oran to confirm Noam can rate.

## 2026-12-06 — Phase 215 (1.86.1): suppliers screen shows a list (one supplier per row) instead of squares

- Only `SuppliersPage.jsx`. Department-manager roles + ratings (Phase 214) confirmed working by Oran.

## 2026-12-06 — Phase 214 (1.86.0): department managers + supplier ratings visible to production

- New roles מנהל הפקה / ספקים / תפעול / כספים; they set and see supplier ratings, everyone in הפקה sees them. Wage and deals stay admin / manager.
- Open: Oran has to give Noam the right role (and Noam must log in again). Not seen in a browser.

## 2026-12-06 — Phase 213 (1.85.0): WhatsApp to the giver when a task he gave is done

- `services/taskDoneNotice.js`, called from every completion path of lead and תפעול tasks (hub tasks already did it).
- Waiting on Oran: the "completed tasks" view — proposed a folded "בוצעו בשבוע האחרון" line in ניהול משימות (mine + ones I gave), 7 days only; build after his OK.

## 2026-12-06 — Phase 212 (1.84.0): work-session gap 30 → 80 minutes (deployed)

- `SESSION_GAP_SEC` in analytics, presence ping window, and read-time joining of stored heartbeat sessions. Oran's explicit choice ("רצף של שעה ועשרים דק׳ זה רצף"). Not checked on production data.

## 2026-12-05 — Phase 211 (1.83.2): old hand-made "משקאות" inventory list dropped, only "מלאי משקאות" stays

- One-time boot migration (`drop_old_drinks_list`). Oran's choice; not seen on production from here.

## 2026-12-05 — Phase 210 (1.83.0): photo count — all photos in one model call

- First real run was unusable (overlapping photos summed, one drink under several names, almost all ranges from 0). Now one call with all photos, best photo per product, one name per product; no fill_unclear; boxes count. Details + causes: PRD Phase 210.
- Open: the real model on the new prompt — Oran re-runs his storeroom photos; compare with the reference counts (PRD Phase 203). If still poor: try gpt-6.2-astra for this feature, or ask for one shelf per photo with no neighbours in frame. Photo viewing (strip in the card + button per item) was proposed with a mock-up, not answered yet.

## 2026-12-05 — Phase 209 (1.82.1): photo count runs as background jobs on the server

- Phone uploads (`background=1`) → in-memory jobs, 4 at a time → phone polls `…/photo-count/jobs`. Reason: Oran's run crawled (6 of 12 after ~16 min), most likely the page paused while he was in another app — not confirmed from logs.
- Open: how long one photo really takes on gpt-6.2-sol and what it costs (check `ai_usage` feature `inventory-photo-count`); if it is slow or expensive, try a lighter model / lower reasoning effort. Accuracy vs his reference counts still unknown.

## 2026-12-06 — Phase 209 (1.82.0): operations screen redesigned as "four doors"

- Home = 4 door cards + "דורש טיפול עכשיו"; each area has its own screen and add button; desktop = doors row + area + attention column. Only `OperationsPage.jsx` changed.
- Seen only in headless Chromium with sample data. Waiting for Oran's reaction on the real screen (phone + desktop).

## 2026-12-05 — Phase 208 (1.81.1): photo count runs 4 photos in parallel, up to 24 per pick

- First real run by Oran: 12 photos, sequential, ~5 minutes. Still waiting for his summary screen vs the reference counts.

## 2026-12-05 — Phase 207 (1.81.0): photo count lives in a separate "מלאי משקאות" list

- `op_checklists.kind = 'drinks'`, auto-created; the card and the route work only there (Oran's choice — drinks and napkins must not share a list). The list starts empty and fills from the first count.
- Open: real-model accuracy on his storeroom photos; whether an earlier count left drinks inside his napkins list (not moved).

## 2026-12-05 — Phase 206 (1.80.0): inventory photo count — one summary with ranges, unidentified bottles framed

- Oran's rules from first use: no photo-by-photo walk-through — one "סך הכל זיהיתי" summary; unsure = a range ("בין 5 ל-8"), not a question; unidentified bottles shown framed on the photo, named from the drinks seen or by typing — never from the whole list. Drinks not on the list are added on save.
- Open: accuracy of the real model (counts and the frame position) — he tested on a non-drinks list, so no comparison with his reference counts yet.

## 2026-12-05 — Phase 205 (1.79.0): inventory photo count — several gallery photos at once

- Gallery input is `multiple` (≤12); counted sequentially, results queued in `ChecklistDetail.photoQueue`, confirmed one by one. Still open from Phase 203: how accurate the real model is on Oran's storeroom photos — waiting for his comparison.

## 2026-12-05 — Phase 204 (1.78.0): clock-in without a CRM user — "אין לי משתמש" (pushed, deploying)

- Login screen reached from the NFC link offers name + phone; creates/finds a guest attendance user (`attendance_guest`, kept `blocked` so no user list shows him; auth lets a blocked guest through). Details: PRD Phase 204.
- Not verified on a real phone. Oran to try with the phone that has no user.

## 2026-12-05 — Phase 203 (1.77.0): inventory count by photo, first build

- "ספירה בצילום" card in an inventory checklist → `POST /operations/checklist-runs/:id/photo-count` → result screen with questions → saved into `items_state` as `photo_parts` (min/max; חוסרים from the minimum). Model reports what it sees, `inventoryPhotoCount.resolveCounts` does the arithmetic and decides what to ask. Item field `per_column` (default 4; rosé 5).
- Open: the real model has never counted a photo — Oran uploads the 11 storeroom photos of 5.12 from the gallery and we compare with his counts (PRD Phase 203), then tune the prompt / model. He needs an inventory checklist that lists those products.
- Not built: missing-from-shelf rule, separate cap mode for the bar fridge.

## 2026-12-03 (built 2026-12-01 on the Mac, merged and pushed 3.12) — Phase 202 (1.76.0): lead from two channels + Call Event report

- `lead_arrivals` records every automatic arrival with what was known before it; chip "הגיע גם מ-…" in the lead list / card; Call Event monthly report in ניתוח (duplicate = known in the 60 days before — Oran's rule). Backfilled from Gmail since April 2026.
- Merged into main and pushed 3.12 as 1.75.0 + 1.76.0. Nothing has run on production before this push: the November restore, the first 30-day mail check and the arrivals backfill all happen on the first boot after it. Check their results then (settings keys `callevent_restore_nov2026`, `lead_arrivals_backfill_callevent`, table `email_ai_checks`).

## 2026-12-03 (built 2026-12-01 on the Mac, merged and pushed 3.12) — Phase 201 (1.75.0): email leads — swallowed Call Event leads, restore, daily AI mail check

- Cause: placeholder email ("l", "מ") matched an old lead with the same letter; 76 Call Event inquiries since April were written into 13 unrelated leads. Fixed in `gmailService.upsertLead` (`cleanEmail`, phone via `findLeadByPhone`).
- One-time restore of November's swallowed inquiries (`callevent_restore_nov2026` in settings holds the result). Duplicates by phone are not reopened (Oran's decision).
- `emailLeadCheck.js`: daily AI pass (07:00 IL, 48h back; first run 30 days), new source `email`.
- Open: Oran asked how to mark a lead that came from two channels (he pays Call Event per lead) — design proposed, UI not built until he approves.

## 2026-12-03 — Phase 200 (spec only, no version): inventory count by photo, alcohol first

- Oran's rules (1.12): closed bottles only; storeroom columns are 4 deep, front bottle = product; where unclear the system states its count and asks; bar soft drinks counted by caps as a min–max range, חוסרים from the minimum; shelf-edge labels not used. Spec + his four reference counts in PRD Phase 200. Nothing built.
- Open: accuracy test on re-shot shelves with real counts; his answer on the mock-up's three points; depth of the non-storeroom shelves; model choice.

## 2026-12-03 — Phase 199 (1.74.0): payment proof picked from the lead's existing files

- `PaymentProofModal` option "האסמכתא כבר בקבצים של הליד" → `POST /payment-signals/read-proof` fills the payment date; `mark` takes `existingFileIds`. Real-model reading unverified.

## 2026-12-03 — Phase 198 (1.73.0): new leads from screenshots

- `POST /leads/read-screenshots` (vision, read-only) + `LeadsFromScreenshots.jsx` in the ליד חדש window: confirmation list → ordinary `POST /leads` + screenshots attached as lead files. Real-model accuracy not yet seen — waiting for the owner's first real use.

## 2026-12-03 — Phase 191 (1.72.2): WhatsApp file send — raw upload + real error reasons

- OPEN: owner's .docx send failed with a bare error; root cause unknown (no prod log access). `uploadToGreen` now posts the raw file (documented form) with multipart fallback, and failures return `{error, detail}` shown in the alert. Waiting for his retry / the detail text.

## 2026-12-03 — Phase 189 (1.72.0, branch `employees-ready`): form 101 on the official form + signed contract PDF, view / download / send

- Layout verified on the page images; Chromium rendering, WhatsApp and email NOT run here — Oran's trial onboarding is the first real test. Deductions file number is asked once in the employee file.
- 1.71.2–1.71.6 (auto overtime hours capped at 30, dd/mm/yyyy dates, upload button, total-gross clause) are on GitHub.
- Still open: full harassment policy text; the text of the section 14 general approval (appendix א says "attached"); "סיום העסקה"; the Mac folders (`~/Projects/CRM` behind origin, worktree `CRM-employees` to remove at the end).

## 2026-12-03 — Phase 182 (1.71.0): add clause, remove whole section, AI assistant on the employment contract

- Built in a cloud checkout because the Mac was not connected; delivered to Oran as `employees-1.71.0.patch` to apply on a fresh clone and push. 1.70.0 is on GitHub main.
- "Could not delete a whole section" = heading removal was refused with an error out of view; now supported, with a button.
- Mac folder state to tidy when the device is back: `~/Projects/CRM` (local main behind origin, another chat's uncommitted edits) and the temporary worktree `~/Projects/CRM-employees` (to remove).

## 2026-12-02 — Phase 181 (1.70.0, branch `employees-ready`): contract text editable; event-halls order removed from the wording

- Click any text of the employment contract to edit / remove / restore it (per-employee overrides, stale warning when the terms change later). The event-halls extension order is no longer cited; clauses fall back to the laws and general orders. Whether the order applies to Sharviya is still open for the lawyer.
- 1.69.0 is on GitHub; 1.70.0 waits for Oran's push.

## 2026-12-02 — Phase 180 (1.69.0, branch `employees-ready`): free text → AI clauses in the employment contract

- Free-text box per topic in the onboarding form (pay, hours, commission incl. tiers, general); on save the AI words it into clauses, marked in the manager's contract preview with the AI's open questions. Model mocked in tests — first real run is on production.
- 1.68.0 is on GitHub; 1.69.0 waits for Oran's push.

## 2026-12-02 — Phase 179 (1.68.0, branch `employees-ready`): onboarding opened from the users list

- The form starts with picking the employee from the system's users (name + phone come along); the send step no longer asks for a user.
- 1.67.2, 1.67.3 and 1.68.0 wait for Oran's push.

## 2026-12-02 — Phase 178 (1.67.3, branch `employees-ready`): save draft

- "שמור טיוטה והמשך אחר כך" in the onboarding form: name only is enough, the card shows what is missing; contract + send open when the terms are complete.
- 1.67.2 and 1.67.3 wait for Oran's push.

## 2026-12-02 — Phase 177 (1.67.2, branch `employees-ready`): send from the contract

- Flow is now: fill details → "שמור והצג חוזה" → read → "אשר חוזה ושלח לעובד את תהליך הקליטה" (user + optional WhatsApp at the end of the contract). The separate send button is gone.
- 1.67.1 and 1.67.2 wait for Oran's push (`cd ~/Projects/CRM && git push origin employees-ready:main`).

## 2026-12-02 — Phase 176 (1.67.1, branch `employees-ready`): 125/150 split derived automatically

- Global pay: no "hours at 150%" field. All overtime hours at 125% up to 43 a month, the rest at 150% (Oran's rule). Screen says the assumption (two overtime hours a day at most).

## 2026-12-02 — Phase 175 (1.67.0, branch `employees-ready`): global pay from the total gross; contract shown before sending

- 1.64.0–1.66.0 are on GitHub main (a621f80, pushed by Oran from `~/Projects/CRM`; the worktree folder cannot push — its .git points at a VM path).
- Global pay: he enters the total gross + overtime hours (optionally how many at 150%), the system splits into base + component and shows the arithmetic; blocked under the monthly minimum. Send window shows the contract and requires a tick.
- Waiting: his push of 1.67.0 (`cd ~/Projects/CRM && git push origin employees-ready:main`). Next: form 101 printed on the official PDF + send to accountant (needs תיק ניכויים).

## 2026-12-02 — Phase 174 (1.66.0, branch `employees-ready`): onboarding sent to the employee's user

- Oran: the onboarding is only for employees who have a user. "שלח קליטה לעובד" ties the file to a user (optional WhatsApp, text shown first); that user sees "קליטה להשלים" in the header badge row and fills five steps at `/my-onboarding` (details + id photo, form 101 answers + signature, pension, read & sign the contract, consents). Signed contract is frozen as a snapshot. Manager: "תיק עובד" + approve → active.
- Verified on pg-mem end to end (send → five steps → waiting_approval → approve; other users see nothing), client build, eslint. Not seen in a browser; storage and WhatsApp were mocked.
- Three commits now wait on `employees-ready` (1.64.0, 1.65.0, 1.66.0). Push is blocked from this session.
- Next: print the 101 answers onto the official form and "שלח לרואה החשבון" (needs תיק ניכויים); then "סיום העסקה".

## 2026-12-02 — Phase 173 (1.65.0, branch `employees-ready`): the employment contract

- "הצג חוזה" on every employee card: `services/employmentContract.js` builds a personal employment agreement from the terms (hourly / monthly / global with a separate overtime component; commissions appendix; optional non-solicitation). Every "by law" names the law or order and the entitlement (Oran's rule). Assumes the event-halls extension order applies. Details and the lawyer's list: PRD Phase 173.
- Two commits wait on `employees-ready` (1.64.0, 1.65.0), not on GitHub: push is blocked from this session and Oran's own push did not arrive (checked with ls-remote).
- Next (his 19:11 message): sending the onboarding to the employee and form 101 filled inside the system for his accountant — he attached the official 101 PDF.

## 2026-12-02 — Phase 172 (1.64.0, branch `employees-ready`): עובדים, stage 1

- New mode "עובדים" (managers): "החל תהליך קליטה לעובד חדש" → terms form → a card per employee with status and the five onboarding steps. Table `employees`, `routes/employees.js`, `pages/EmployeesPage.jsx`. Oran's decisions (no tips, travel in the payslip, he opens the onboarding himself): PRD Phase 172.
- Committed on `employees-ready` (= origin/main + this phase). Oran said to push; push is blocked from this session (device shell and repo attach both refused), so it waits for a push from his terminal or a session that can push.
- Next stages, in his order: the employee's phone flow (details, 101, pension, contract signing, consents) → contract template with the assistant → approval → סיום העסקה. Open: a labour lawyer for the fixed clauses; ask his accountant whether a filled-and-signed official 101 PDF is accepted.
## 2026-12-02 — Phase 171 (1.63.1): leads list — "התקבל ב" sorts by date only

- `dateOnlySort` in `LeadsPage.jsx`; other columns and the default order still put urgent/hot first.

## 2026-12-02 — Phase 170 (1.63.0): location is the manager's choice (pushed, deploying)

- Switch "החתמה רק במיקום העסק" in נוכחות → הגדרות, off by default; venue set by address search or "אני עכשיו בעסק". Replaces Phase 168's mandatory location. The address search (Nominatim) was NOT testable from the sandbox — first real use is Oran's.

## 2026-12-02 — Phase 169 (1.62.0): general assistant acts on leads and cards

- `assistantActions.js` (nine propose_* tools → `kind: 'api'` cards → the CRM's own API with the user's token, allowlisted paths); `ApiActionCard` in `AIChat.jsx`; open offer / contract window from the chat.
- To confirm on production with Oran: one of each — stage change, deposit mark, task done, WhatsApp to a test lead, "תכין חוזה ל…". Not built: event-brief content edits, hub-task changes.
## 2026-12-02 — Phase 168 (1.61.0): clock screen in the dark brand design + punch only at the venue (pushed, deploying)

- `ClockPage.jsx` redesigned (Oran chose the dark mock-up); punch refused without a position inside the radius, and refused altogether until the venue position is saved (a manager can save it from the refusal screen).
- Not verified on a real phone or against a database. Oran still has to save the venue position (first tap as a manager offers it).

## 2026-12-02 — Phase 167 (1.60.5): general assistant on GPT-6.2 Sol

- `FEATURE_UPGRADES['assistant-chat']`. November bill verified against OpenAI ($30.89 billed vs $31.64 metered). Re-check costs after a week on Sol.
- NEXT: Oran wants the general assistant to see and do everything on leads / cards (not security or settings). Proposal sent; waiting for his choice of what to build first.

## 2026-12-02 — Phase 166 (1.60.4): GPT-6.2 Sol for gpt-4.1 / gpt-4o features; pending-proposal rules; mini pricing fix

- `openaiClient.js` `UPGRADES` + `createWithUpgrade` (safe fallback). After deploy check Railway logs for `[openai] … refused the call`.
- OPEN (Oran to decide): general assistant + other gpt-4o-mini features stay cheap for now; his idea of routing by difficulty. Numbers given to him (general assistant ≈ $0.03 → ≈ $0.45 a month on Sol at November volume).
- `ai_usage` costs of dated mini models repriced (were ~17× too high).

## 2026-12-02 — Phase 165 (1.60.3): contract assistant wrote the balance on the wrong VAT basis

- Outline now gives every amount before / including VAT (`amountFacts`); `checkAmounts` verifies drafted amounts, one retry, then a warning note on the proposal.

## 2026-12-02 — Phase 164 (1.60.2): contract 5.1 date shown twice

- `textHasDate` skips the automatic date after 5.1 when the clause text already states it (preview, signing page, PDF); assistant outline tells how to word 5.1.

## 2026-12-01 — Phase 163 (1.60.1): PDFs open inside the app on phones

- Android showed a blank viewer + "Download file again? viewer" for PDFs (Google docs viewer iframe). Now drawn with pdf.js (`client/src/files/PdfPages.jsx`). Details: PRD Phase 163.
- NOT verified on a real phone — Oran to try the same file ("שרבייה חתום.pdf" in the lead's WhatsApp tab).
- Still on Google's viewer on phones: Word / Excel files — same failure is possible there.


## 2026-12-01 — Phase 162 (1.60.0): the pencil on every task

- `TaskEditBox` now also on `HubCard` (task hub), `TaskRow` in הפעילות שלי, and candidate tasks. `/tasks` and the lead card keep their own edit.

## 2026-12-01 — Phase 161 (1.59.0): pencil in the overdue-tasks window

- `TaskRow editable` + `TaskEditBox`; `GET/PUT /api/my-tasks/:kind/:id` for lead / op / maintenance / hub. Moving a date later through the pencil counts as a postponement (my call — told Oran).
- His sentence was "משימות שקופצות במצבה למעלה" — read as the overdue window; confirm with him. Offered the same pencil in ניהול משימות and הפעילות שלי.

## 2026-12-01 — Phase 160 (1.58.0): meeting recordings, stage 1 (server + browser recorder)

- Record a whole meeting from the lead card / production screen: 4-minute parts uploaded as they are ready, transcribed on arrival, joined and summarised at the end (dates, guests, prices, special offers, promised…), timeline entry, production transcript into the brief's meeting notes, per-field "עדכן בכרטיס". Details: PRD Phase 160.
- Open: first real recording on a phone (only stubbed model + fake microphone so far); whether `gpt-transcribe` works on the API key (falls back to whisper-1). **Stage 2 not built:** recording in the dialer app with the screen off — same routes, needs a new native build. Also: whisper-1 / gpt-4o-transcribe shut down 26.2.2027 — the older transcription routes still use them.

## 2026-12-01 — Phase 159 (1.57.0): hub tasks get an hour + reminder; tasks by voice via the AI assistant

- `hub_tasks.due_time` + minute reminder (`taskHub.remindDue`); add window / postpone / pill show the hour.
- Assistant: `propose_hub_task` + `HubTaskActionCard`, mic button in AIChat. Not run against the real model — after deploy try with Oran: "משימה למאור לסדר את הרמקול עד חמישי", a personal one, two tasks in one recording, a name the transcript gets wrong.
- Open with Oran: confirm card for every task (as built) or create own tasks immediately like wiwi. Next step he named: the same through WhatsApp voice messages.

## 2026-12-01 — Phase 158 (1.56.0): tasks on candidates

- `hub_tasks.candidate_id`; created via `POST /task-hub/tasks {candidate_id}` (managers only, manager assignee). Shown in the candidate card (`CandidateTasks.jsx`), the list marker, ניהול משימות and — when late — the overdue window (`kind: 'hub'` rows act through `/task-hub/tasks/:id/*`).
- Hub tasks are still absent from "המשימות שלי" (`GET /my-tasks`).

## 2026-11-30 — Phase 157 (1.55.0): candidates — record + transcribe into notes / calls / meetings

- `VoiceNoteButton.jsx` (on `useVoiceToText`) in `AddInteractionForm` and `InteractionCard` edit; text only, audio not kept.

## 2026-11-30 — Phase 156 (1.54.0): job brief (text + files) above a job's candidates

- `jobs.brief` + `job_files`; routes under `/candidates/jobs/:id/brief|files`; file-box ref `job:<id>` (managers only); `JobBrief.jsx` in `CandidateListPage`.

## 2026-11-30 — Phase 155 (1.53.0): menu files in the brief + production screen, Drive picker

- Newest food / bar menu from the card's files shown and clickable in the brief and the production screen, kind by file name with a user override (`menu_kinds`), pick from the Drive menus. Details: PRD Phase 155.
- Open: not tried with the real Drive; Oran also asked why the production screen shows the event name ("רועי ועדי חתונה") and not the lead name — waiting for his answer whether to show the lead name.

## 2026-11-30 — Phase 154 (1.52.0): production screen + brief as a document + wider assistant

- New first tab "הפקה" in the lead card (highlights from the sales conversations, menus + notes, two checklists, brief status, files); brief modal reads like a document; assistant fills from card + contract + highlights + notes + voice, proposals wait in purple for ✓. Details: PRD Phase 154.
- Built on the mock-up's defaults — Oran did not answer: section order, the 10 call-checklist topics, approve-before-fill. Open: first real run of the highlights and the assistant (only tested with a stubbed model), voice, and how the 6-tab row feels on his phone.

## 2026-11-30 — Phase 153 (1.51.0): callback header badge + WhatsApp to other sales users — merged to main

- From branch `callback-wa-badge` (18.11, built as "Phase 102 / 1.26.0"). Merged: `CallbackBadge.jsx` in the App header, `GET /api/callbacks/mine`, `tasks.callback_escalated_at`, `runCallbackReminders` (other sales users, +10 min, via nudge queue).
- NOT merged on purpose: the branch's own "5 min before" WhatsApp to the assignee and `remind_via = 'app'` — main already reminds the assignee at the time through the generic task reminder. Open for Oran: keep it at the time, or move it to 5 minutes before?

## 2026-11-30 — Phase 152 (1.50.0): named workers in סידור עבודה — merged to main

- Built on branch `phase-149-named-workers` (as "Phase 149 / 1.48.0"); Oran asked to merge it 30.11. Decided 30.11: no time-out, escalating nag to the managers (5h, 5h, 3h, 2h, 1h…) + "שחרר את המקום". Still open: after a named worker says no / is released, send at once to ALL ranks of the role?

## 2026-11-30 — Phase 151 (1.49.0): אסמכתא לתשלום + בקשה לחשבונית מס קבלה

- Marking a deposit / full payment (2 stages + 2 checkboxes) opens a proof window (amount, date, method, files or "אין אסמכתא" + reason) → automatic request for a חשבונית מס קבלה to all managers/admins (badge "בקשות לחשבונית" + WhatsApp), replaces "תשלומים בלי קבלה". Missing invoice details → WhatsApp form to the customer (/i/:token) + 2 daily reminders. Closes when a type-320 document is issued. Details: PRD Phase 151.
- SQL flow tested on a scratch Postgres (drafts, fallback, reminders, form, closing); the client was linted, not run in a browser. NOT yet tried live — watch the first real marking and the first customer form.

## 2026-11-30 — Phase 149 (1.48.0): event brief v2 (sections, meeting notes, assistant fill, server PDF)

- Brief regrouped into 11 collapsible sections, no data migration (old keys kept). New: תיעוד פגישת הפקה at the
  top with recording, "מלא את הבריף מהתיעוד" (propose → approve → חזור), schedule rows, tasks checklist,
  balance from the lead card, server-built PDF "כלי הפקה". Details: PRD Phase 149.
- Verified with a mocked API + headless Chromium only. Open: Oran's first real use of the assistant and of
  the PDF on his phone; payment status in the brief is read-only by choice (marked in the lead card).
- Still parked from 29.9: the "open items" list in the lead card / brief (waiting for Oran's answers).

## 2026-11-29 — Phase 148 (1.47.0): supplier rating + new supplier from the brief

- Rating A/B/C/✕ on every supplier card in the suppliers list (managers), filter by rating, rating + wage in "add supplier", "+ מלצר חדש" etc. inside the event-brief picker. Details: PRD Phase 148.

## 2026-11-29 — Phase 147 (1.46.0): one NFC link for every sticker — `/nfc` (pushed, deploying)

- Oran's decision: no per-sticker tags; one link everywhere, the logged-in user decides. Old `/clock?t=` links still work. Build-verified only.
- Oran is writing his first sticker now; still to do on site: save the venue position (the link is not secret, so radius + registered phone are the only guards).

## 2026-11-29 — Phase 146 (1.45.2): נוכחות dropdown entry for every user (pushed, deploying)

- Managers → `/attendance`, employees → `/my-hours` (AttendanceGate). Build-verified only; Oran to confirm on his phone.

## 2026-11-29 — Phase 145 (1.45.1): נוכחות in the top dropdown (pushed, deploying)

- New dropdown mode `נוכחות` for admin/manager → `/attendance`; ניהול's own נוכחות tab unchanged. Build-verified only.
- Attendance go-live still pending on Oran's side: write the NFC stickers (they arrived), save the venue position on site, mark who clocks.

## 2026-11-29 — Phase 144 (1.45.0): סידור עבודה (shift scheduling)

- Production card → free text → slots → plan → "אשר ושלח"; WhatsApp offers to suppliers by rank waves (A, +5h B, +8h C), first come first served, day-before reminder, cancel → resend to all + urgent alert to managers. Supplier card: rank per role + hourly wage + משמרות tab. Supplier WhatsApp messages no longer open leads. Details: PRD Phase 144.
- Tested on a local Postgres + headless Chromium; NOT yet with real Green API buttons or the real model — first real event should be watched.
- Pushed on branch `phase-144-shift-scheduling`, waiting for Oran's approval of the real screens before merging to main (deploys to Railway).
- Ideas Oran may want later: voice input in the shift assistant (like the contract builder), sending the shift list to the production manager on the event day.

## 2026-11-29 — Phase 143 (1.44.1): contract assistant can leave only the user's line in the payment terms

- `standard_payment` op + `texts.paymentStandardOff` (assistant, `contractOps.js`, three renderers); deposit/balance not recorded for such a contract.

## 2026-11-29 — Phase 142 (1.44.0): "שתף לפני שליחה" — review a contract / offer draft before sending

- `doc_reviews` table + `routes/docReviews.js`; `ShareForReview.jsx`; `review` prop on both document windows; banners in the lead card. Task + WhatsApp to the reviewer, return-with-note to the author, closes on send. To confirm on production: WhatsApp actually arrives (needs `users.phone`), the `?review=` link, banners in the real card.

## 2026-11-29 — Phase 141 (1.43.0): price offer — continue with the assistant after an import

- Same step and seeded builder as Phase 140, in `PriceOfferModal` + `offerBuilder.js` (`keepImportedOffer`).
- (Built in Phase 142) "שתף לפני שליחה" — send a contract / offer draft to another user for review before it goes to the customer. His answers: task in the system + WhatsApp to the reviewer; the reviewer chooses to send to the customer or return it to the author; any user can be picked; it is only a request (the author is not blocked). Mock-up first, then build.

## 2026-11-29 — Phase 140 (1.42.0): contract — continue with the assistant after an import

- New "הפרטים יובאו. איך להמשיך?" step; seeded builder (`seedFromImported`, `OfferBuilder` `seed`, `fromImport` + `keepImported` in `contractBuilder.js`). Price-offer window's import not covered yet. Real-model behaviour to be confirmed by Oran.

## 2026-11-29 — Phase 139 (1.41.0): supplier deal per event (approved by Oran, on main)

- Amount / terms / paid per supplier per event on `lead_suppliers`; deal window from the lead card's ספקים block and from the brief; supplier card אירועים tab shows it per event. Managers only. Brief suppliers are now linked to the event (+ one-time backfill). Details: PRD Phase 139.
- Oran approved the real screenshots on 29.11; merged to main the same day.
- After deploy check with Oran: the backfill made old-brief suppliers show in events; a non-manager user sees no amounts. Not tried on production data.
- Built in the cloud — the Mac folder needs `git pull`.

## 2026-11-28 — Phase 138 (1.40.3): business profile for server texts

- `biz()` replaces the hard-coded "שרביה" in server messages and AI prompts; Sharviya (no INSTANCE_ID) gets the identical strings. New installation: `setBusiness.js`. What is still Sharviya-specific is listed in PRD Phase 138 (contract legal lines, transcription vocabulary, client screens).
- Next: module switches, per-business stage/field labels (needs Oran's preview), setup checklist, email login.
- Twilio costs: ~$164 in Nov (2,412 min at ~6 cents — outbound to Israeli mobiles); Oran finds it expensive — he may want a cheaper telephony route checked. Twilio 2FA phone change waits for him (reset logs him out).

## 2026-11-28 — Phase 137 (1.40.2): a new installation can boot (self-building DB, instance guard, first admin)

- Oran wants to start bringing up the ProEvent installation on 29 Nov. What exists: empty DB builds itself (restart once after first deploy), `INSTANCE_ID` guard + RLS on all tables for new installations, `createAdmin.js`. Steps to bring one up are in PRD Phase 137.
- NOT built yet, so a new installation still looks and talks like Sharviya: business profile, module switches, per-business stage/field labels, the setup checklist, email login / front door. Next in that order; UI parts need his preview.
- Open with Oran: OpenAI + Twilio real costs and why no invoice emails arrive (he must sign in to both in the Claude desktop browser pane — it has its own profile, not his Chrome); RLS on Sharviya's tables; Green API token rotation; webhook token.

## 2026-11-28 — Phase 136 (1.40.1): multi-business plan agreed + security stage 0, first batch

- Plan for selling the CRM to other businesses is agreed in outline (separate installation per business, one codebase, ProEvent itself first, one login at proevent.co.il by email). Docs are in the claude.ai Project (`proevent-build-plan.md`, `proevent-onboarding.md`); summary + decisions in PRD Phase 136.
- Built: login attempt limit (8 per user+IP / 40 per IP in 15 min) and `/api/drive/debug` behind login. Limiter tested with a stubbed DB only.
- Open with Oran: the rest of stage 0 (list in PRD Phase 136 — several items need his action or his OK); preview for stage 1 (business profile, stage names and lead fields for ProEvent) before any build; Google verification route for customers; a real cost breakdown of what Sharviya's installation costs (needs his Gmail / Drive connected, or the Mac with Chrome).
- Built in the cloud from a phone session — the Mac folder needs `git pull`.

## 2026-11-27 — Phase 135 (1.40.0): ניהול משימות — הלוח שלי, personal + given tasks, הצוות שלי

- `/task-hub` opens on "הלוח שלי" (column per context, only non-empty, + לאישור שלי + נתתי לאחרים). New `hub_tasks` (personal / given, "דורש אישור שלי"), `users.manager_id`, team tab. New `HubCard` everywhere in the hub. Details: PRD Phase 135.
- Oran said the stage-1 tasks "did not look good" without saying what exactly — the card was redesigned on a guess; ask him to look and say what still bothers him.
- To do with Oran after deploy: set "מי מנהל את מי" in the team tab; try giving a task with approval.
- Remaining stages: sales board + תפעול board, event templates (still waiting for his list), hub tasks into the overdue gate / daily digest, one-line/voice add, WhatsApp morning/evening ritual.
- Built in the cloud — the Mac folder needs `git pull`.

## 2026-11-26 — Phase 134 (1.39.0): ניהול משימות, stage 1 (היום שלי + לוח הפקה)

- New screen `/task-hub` (top-bar ✓ button + first row of the mode dropdown); `routes/taskHub.js`, table `task_focus`. Existing משימות tab untouched. Full agreed design and the stage list are in PRD Phase 134.
- Not tried on production data — after deploy check with Oran: היום שלי buckets, the 3-task focus limit, the production board columns and the "לסגירה" columns.
- Waiting on Oran: the real list for the event task template (what happens before/after an event and when). Next stage: personal tasks + giving tasks + quick add.
- Built in a cloud session (Mac was offline) — the Mac folder needs `git pull`.

## 2026-11-25 — Phase 133 (1.38.6 + app f39d1ae): wrong customer called — stale Android launch link re-dialed

- App: `claimLink` (ts ≤ 60 s, once only, unstamped initial URL never dialed, url event voids the initial URL, one dial at a time). CRM: `ts` on the dial link. Not device-tested.
- BLOCKER: Oran's Android must actually receive the OTA (was stuck on the 16/11 bundle). Ask for the `eas update` output / the bundle date on the app's home screen; if OTA still does not arrive → new APK build.

## 2026-11-25 — Phase 132 (1.38.5): call bar half off-screen after a drag

- Tailwind 4 `-translate-x-1/2` uses the `translate` property; dragged style cleared only `transform` → fixed in `useDraggableBar` (`translate: 'none'`). Verified with the built CSS in Chromium.
- (Resolved in Phase 133: the wrong-customer call.)

## 2026-11-26 — Phase 131 (1.38.4): "הכן עם מה שיש" builds only from the conversation

- `finalize: true` on `/contracts/build` and `/price-offer/build` → `finalizeSpec` (conversation + spec only, no card/history) strips what the user did not state or approve. Contract builder context lost the background notes/call summaries. Unsettled per-guest price = 0. Real-model behaviour to be confirmed by Oran.

## 2026-11-25 — Phase 130 (1.38.3): closing a file/window inside a lead card no longer closes the card

- `FileBoxHost` viewer moved to `useBackGuard` (its own history.back() was read by the card's guard as a back gesture). All LeadCard windows now guarded. Rule: overlays above a card must use `useBackGuard`.

## 2026-11-25 — Phase 129 (1.38.2): calendar day view keeps the name of short meetings

- `DayView`: title `shrink-0`; events under 45 min show the title only (the hours line does not fit a 32px box).

## 2026-11-25 — Phase 128 (1.38.1): leads search folds apostrophe/quote look-alikes

- `TRANSLATE` on the text columns + JS fold of the term. Cause of the owner's "ג'ס" miss is assumed, not confirmed on production data. The AI assistant's own name searches (chat.js) still use a plain ILIKE.

## 2026-11-25 — Phase 127 (1.38.0): רווחים includes manually marked "נחתם חוזה"

- `fetchClosedEvents`: `manual_signed` CTE from `lead_stage_history`; amount still from the contract record.

## 2026-11-24 — Phase 126 (1.37.1): overdue window closes on lead tap

- Regression of Phase 113 (window now above the card, so it no longer got hidden by it). `TaskRow.onOpenLead` → modal `onClose`.

## 2026-11-24 — Phase 125 (1.37.0): stage `contract_signed` (נחתם חוזה) + side statuses

- New stage after `contract_sent`: auto on digital signature, manual click asks if the signed PDF was uploaded (לא → off). One-time backfill via `crm_one_time`.
- `process_no_answer` shown last (before לא סגרו); it and `lost` no longer tick the whole chain — ticks follow `progress_stage` from `lead_stage_history`.
- Adding a stage touches: DB constraint (index.js + db/migrate.js), `STAGE_TABS`, label maps (8 files), `stageOrder` arrays in LeadCard, chat.js enum.

## 2026-11-23 — Phase 124 (1.36.0): הערות מנהל — saved text shown blurred, long press reveals

- `?outline=1` returns lengths only; the phone blurs filler text. Long press (350 ms) on the blurred box fetches the real entries. Not checked on a phone — long-press vs scroll behaviour on iOS/Android is the thing to watch.

## 2026-11-23 — Phase 123 (1.35.3): הערות מנהל — save confirmation moved under the buttons

- Oran thought his text vanished after שמור; the "נשמר" line was off-screen. First real-phone use of the window: unlock + save worked on Android.

## 2026-11-23 — Phase 122 (1.35.2): calendar opens the lead card in production mode too

- Removed the production-only "פתח סקיצת פריסה" sheet from `CalendarPage` (owner's choice); sketch is reached from the card.

## 2026-11-23 — Phase 121 (1.35.1): הערות מנהל shown at every lead stage

- Stage condition around `<ManagerNotes>` in `LeadCard` removed at Oran's request.

## 2026-11-23 — Phase 120 (1.35.0, built 18/11 as "Phase 107", released 23/11): call summaries by Oran's v2.0 guidelines (NOT run against the real model)

- Guidelines in `callAnalysisPrompt.md` (default) / `settings.call_analysis_prompt` (settings card with restore + "נסה על שיחה קיימת"); output format locked server-side. CRM background (lead fields + 5 earlier call summaries) sent with every summary. Costs panel splits a call summary into its parts (`ai_usage.meta.usd`).
- To verify with Oran after deploy: press "נסה" on a few real calls and compare with the saved summaries; watch that gpt-4o follows the long guidelines (else try `CALL_ANALYSIS_MODEL`).
- Open with Oran: ring-trail on call cards (preview sent, no answer yet); Android dialer app still on the 16/11 bundle (OTA to `preview` not arriving — waiting for his `eas update:list` screenshot); the one inbound call that rang his mobile instead of the app.
- Noticed: `greenapi-credentials.txt.txt` is tracked in git at the repo root — told Oran; not touched.

## 2026-11-23 — Phase 119 (1.34.0): הערות מנהל — code-locked private notes per event

- `ManagerNotes.jsx` in the lead card between `ProductionSection` and ספקים; settings card `ManagerNotesSettings` in `AdminPage`. Server: `routes/managerNotes.js` + `services/managerNotes.js`, tables `manager_note_pins / _codes / _entries`.
- Per-event key salt lives in Supabase Storage (`manager-notes-keys/`), not in the DB — delete = rows + salt. Not yet verified on a real phone or against the live bucket.
- Open: no UI yet for an admin clearing another manager's forgotten PIN (API exists).

## 2026-11-23 — Phase 118 (1.33.1): Drive picker PDF preview on phones

- `DriveFilePicker` iframed the PDF directly (Android shows only "Open"); phones now go through Google's viewer like `FileBoxHost`. Not verified on a real phone.

## 2026-11-23 — Phase 117 (1.33.0): price-offer builder starts from the lead card too

- `cardStart` in the offer modal; `fromCard` in `/price-offer/build`; first turn lists what was understood + missing questions, spec stays empty until the user confirms. `RECENCY_RULE` now lives in `offerBuilder.js`.

## 2026-11-23 — Phase 116 (1.32.1): offer window went blank after ✕ on a cost row

- Preview step number depends on `rows.length`; the offer preview's ✕ and both assistants' `onApply` now move `step` with the row count.

## 2026-11-23 — Phase 115 (1.32.0): contract builder starts from the lead card; latest statement wins

- `cardStart` question screen in `OfferBuilder`; `fromCard` in `/contracts/build` loads the full history on the first turn; `RECENCY_RULE` in `contractBuilder.js`. Details enter the spec only after "זה נכון, ולהמשיך כך?". Real-model behaviour (picking 300 over an earlier 400) still to be confirmed by Oran on a real lead.

## 2026-11-23 — Phase 114 (1.31.0): contract by conversation + custom agreement + contradiction check

- Builder (`contractBuilder.js`, `/contracts/build`): proposes regular / package / custom and asks; asks whether to check WhatsApp + call transcripts and reports findings for approval (history loaded for one turn only); special terms added as clauses; standard clause dropped only after approval (`standardRemove`).
- `offerType: 'custom'` in the modal, `SignaturePage`, `buildContractHtml`; saved with total 0 / null deposit so signing records no amounts.
- "בדוק סתירות" in the preview assistant (`review: true`, `REVIEW_MODE`), per-item "הסר מההצעה".
- **Not tested against the real model.** First real contracts should be tried before sending to a customer; watch the prompts' behaviour on the template question, the history findings and the review.
- Open on the Mac: local unpushed commit `f5ffdaa` (call summaries v2.0, 18.11) keeps `main` diverged; this work is delivered on branch `contract-builder`. Waiting for Oran's decision about that commit.

## 2026-11-23 — Phase 113 (1.30.1): overdue-tasks + callback windows open above the lead card

- They lived inside the `fixed z-40` top bar (stacking context) → under the card (z-50). Now portaled to `<body>`. Lesson: anything rendered inside the top bar cannot rise above a lead card.

## 2026-11-22 — Phase 112 (1.30.0): unopened-leads badge + blue dot, WhatsApp tab icon

- `leads.first_opened_at` (one-time conditional add + backfill), `POST /leads/:id/opened`, `GET /leads/unopened-count`; badge on the לידים tab, blue dot in the list; "opened" = anyone opened the card (owner's choice). WhatsApp tab uses `WhatsAppIcon.jsx`.

## 2026-11-22 — Phase 111 (1.29.0): new lead opens its card after saving

- `AddLeadModal` passes the created lead to `onSaved`; phone → in-page card (after back-guards settle), desktop → own tab opened inside the submit click (popup-blocker safe), closed if the save fails.

## 2026-11-22 — Phase 110 (1.28.7): leads list retries before showing an error

- `loadLeads` retries twice on the first load; silent refresh failures keep the list. Cause of the first failure not established (deploy restarts / busy pool suspected).

## 2026-11-22 — Phase 109 (1.28.6): assistant gives the build time with the hour

- `buildTimeHe()` in `utils/version.js` (Israel time) + an instruction in the version section of the assistant prompt.

## 2026-11-22 — Phase 108 (1.28.5): logouts SOLVED — cached X-Refresh-Token of a previous user

- API responses were cacheable (ETag, no Cache-Control); Chrome replayed an old response with the previous PC user's `X-Refresh-Token`, and the client adopted it → requests ran as that (blocked) user → logout. Fixed: `/api` is `no-store` + no ETag; client takes a refresh token only for the same user id and a later expiry. Oran to confirm on Emili's laptop after 1.28.5.

## 2026-11-22 — Phase 107 (1.28.4): repeated logouts — diagnostics (cause found in Phase 108)

- Oran: system keeps returning to the login screen (video: lead opened in its own tab on a Windows laptop → card renders → login). Not reproduced; no non-session 401 found in the code. Shipped: marked + logged session failures (`[Auth] 401 <reason>` in Railway logs), client logs out only on those and retries when the token changed in flight, login screen shows the reason. **Waiting for the reason line from the next occurrence** (amber box on the login screen / `localStorage.crm_logout_log` / Railway log), then fix the real cause.

## 2026-11-20 — Phase 106 (1.28.3): emptied contract overrides respected in the PDF and signing page

- `cancellationDateLabel` / `remainderAmtLabel` / `reserveAmtLabel`: `!= null` / `??` instead of truthiness. Rule: the three contract renderers (LeadCard preview, `buildContractHtml`, SignaturePage) must read every `*Label` override the same way.

## 2026-11-19 — 1.28.2: username labelled in ניהול משתמשים

- "שם משתמש: …" line above the password line (Phase 104 follow-up).

## 2026-11-19 — Phase 105 (1.28.1): sticky toolbars vs the top bar

- `.crm-below-header` replaces `sticky top-11` (6 pages); header heights in rem (root font is 18px → h-11 = 49.5px, h-20 = 90px). Management toolbar z-20 over the sticky name column.

## 2026-11-19 — Phase 104 (1.28.0): password eye in הגדרות; files eye only when viewed

- `users.password_view` (encrypted, `utils/passwordVault.js`), written on admin set + successful login; `GET /admin/users/:id/password` admins only. Oran chose this over a reset button after hearing the trade-off. Revisit before multi-business rollout.

## 2026-11-19 — Phase 95 part 2 (1.27.0): eye beside sent contracts in the lead's files

- `ContractFileEye` in `FilesSection`. Open request from Oran: see employees' passwords in הגדרות — passwords are bcrypt hashes (cannot be shown); options put to him (reset button vs storing a readable copy), no code until he decides.

## 2026-11-18 — Phase 103 (1.26.5): reconcile timeout + karteset-only from the main button

- "שגיאה בהשוואה" was a gateway timeout: ~2 min of per-row Supabase round trips; the server finished anyway. Batched with unnest (tested on scratch Postgres). Karteset-only compare now from the main button (`entries_count` on periods).
- Not measured on production — after deploy a full ספטמבר אוקטובר run should take seconds. Committed on the Mac; Oran pushes (`cd ~/Projects/CRM && git push`).

## 2026-11-18 — Phase 102e (1.26.4): Drive folder by link

- הגדרות → תיקיות Google Drive takes the folder link; ID extracted client-side, and saved full links are normalized server-side (sync + GET /folders). Pushed from a phone (cloud) session.

## 2026-11-18 — Phase 102d (1.26.3): dictation quality

- `/api/ai/transcribe?context=dictation` → gpt-4o-transcribe + vocabulary prompt, whisper-1 fallback; recorder collects 1s slices; builder text box is fixed-height and scrolls inside (like the notes box). Lead-card voice notes still use plain whisper-1 (offered Oran to switch them too).

## 2026-11-18 — Phase 102b (1.26.1): builder asks about the service rows

- First live offer worked; template service rows were added unasked. Now `serviceRows` decisions are required for a regular offer (server-enforced), undecided/declined rows are dropped.
- 1.26.2: cost table in both previews fixed for phones (`crm-doc-table` CSS).

## 2026-11-18 — Phase 102 (1.26.0): price offer by conversation

- Offer modal opens on `OfferBuilder` (record/type → assistant asks only what is missing → spec → `applyOfferSpec` fills the template → normal preview with a "בדוק לפני שליחה" line). Server decides readiness; no invented prices; lead notes are background only.
- Preview assistant now also on the price offer (`kind: 'offer'`), `add_row` / `delete_row` ops, mic in all three inputs, gpt-4.1.
- Lead guest count now pre-fills the offer and the contract's per-guest row.
- Unverified against the real model and inside the real modal (built in the cloud with stubs + a harness run) — watch Oran's first offers. Next: the same builder for contracts.

## 2026-11-18 — Phase 101 (1.25.0): "שיחה חוזרת" callback tasks (deployed)

- `tasks.kind='callback'`, `routes/callbacks.js`, `CallbackTime.jsx` (button + time picker), `CallbackPopup.jsx` (global pop-up: assignee from −5 min, other sales users from +10 min). Scratch-DB verified; sound + auto-close after a real call need a live check.

## 2026-11-18 — Phase 100 (1.24.3): card last-4 beside the כאל / מקס badge

- Parsers set `entry.card` (row column → title line → file name); stored as `card_last4`; badge shows "כאל · 0353". Unverified against real CAL / MAX exports — first real re-run by Oran is the test.
- Two commits wait on the Mac for Oran's `git push` (1.24.2, 1.24.3).

## 2026-11-18 — Phase 99 (1.24.2): Bezeq bill missed by the invoice scan

- Cause inferred, not observed (no access to `finance_scanned_emails` / Railway logs): bare `תעודת` hint matched "תעודת זהות" → AI decided → sometimes rejected → email skipped forever. Fixed with `STRONG_INVOICE`, narrower hints, prompt lines, and `classifier_version` so old rejections are re-scanned once.
- Committed on the Mac only. This chat cannot push (Mac push blocked by Cowork, no cloud repo access; the one-off push tasks ran but did not push) — Oran pushes with `cd ~/Projects/CRM && git push`.
- After deploy Oran should rescan 1.10–31.10 and confirm the Bezeq bill of 14.10 lands in 10-2026. If it does not, the rejection was at the email-level AI stage — look there next.

## 2026-11-18 — Phase 98 (1.24.1): status field on a missing expense gets a שמור button + "נשמר ✓"

- UI-only (`ExpenseRow` in FinancePage). Not rendered or run here — eslint only; Oran to confirm on the live page after deploy.
- Still waiting for Oran: bulk-trash of the 35 duplicate files in Drive 09-2026 (`2026-09-17 07-2026 - …` / `08-2026 - …`).

## 2026-11-18 — Phase 97 (1.24.0): assistant searches a lead's full history

- New `search_lead_history` tool + `services/leadHistorySearch.js`: transcripts, call
  summaries, notes, meetings, emails, WhatsApp — every source has a citable header; the
  assistant lists all mentions with source/date/who/quote. Before: last 5 interactions × 80 chars.
- Minute-in-call is an ESTIMATE (char offset × duration); transcripts are stored without
  timestamps. Follow-up if Oran wants exact times: persist `lines[].start` from callTranscript.js.
- Open: check answer quality on a real lead after deploy.

## 2026-11-18 — Phase 96 (1.23.0): וואטסאפ tab — profile pictures, full attach menu, אחראי filter, lost leads hidden

- Built in the cloud clone on top of origin 1.22.1 and pushed. Details: PRD Phase 96.
- **Version/phase clash to resolve:** the Mac folder holds an UNPUSHED commit da39583 from another chat ("1.23.0: AI assistant searches a lead's full history", written as Phase 95). Origin already has Phase 95 (1.22.1) and now 1.23.0 / Phase 96 (this entry). That commit must be rebased onto origin and renumbered (next free: 1.24.0 / Phase 97) before it is pushed. It was left untouched on purpose.
- NOT verified on production: real profile pictures from Green API, Google Drive attach, real send.
- Open (ask Oran): a lost lead who writes again stays hidden in the tab until its stage changes — wanted?


## 2026-11-18 — Phase 95 (1.22.1): contract tracking follows the latest sent contract

- `ctrk` lateral, worklist and advisor read only the newest SENT contract. `files.contract_id` + files API fields are in place; the eye in the lead's files list is NOT built yet — preview sent to Oran, waiting for his OK (viewed = indigo eye + count, not yet viewed = grey eye).

## 2026-11-17 — Phase 94 (1.22.0): outbound call progress + busy tone (NOT device-tested)

- Twilio `<Number statusCallback>` → `/api/calls/progress` → `pushProgress` → app (`progress:*` over the long-poll) and CRM bar (`call.progress`, `ended`). Texts: מתחבר לקו… / מצלצל… / תפוס / אין מענה / לא זמין. Busy = `<Play>` of generated `/api/calls/tone/busy.wav`, others silent.
- App commit `db47000` (proevent-dialer) needs `git push` + `eas update` on both branches by Oran; users open the app twice.
- To verify with Oran on real calls: busy tone audible; "מצלצל…" appears when the far phone rings; no "Decline (31603)"; outbound never shown as incoming; Android returns to the lead. Cause of the one dial that stayed in the app: unknown.

## 2026-11-17 — Phase 93 (1.21.2): accountant-send counts follow the review trash + 90b merged

- Accountant card reloads month counts on `finance-invoices-changed` (fired by the review card on trash / restore) and before the send confirm. Display-only bug; the server always sent what is in Drive.
- Merged the Mac's unpushed 90b commit onto 1.21.0 as 1.21.1 (conflicts only in version / changelog / PRD / bedrock). **90b (contract assistant collapse + drafting) goes live only with this push** — it was never deployed before.
- Still open for Oran: 35 duplicate files in Drive 09-2026 named `2026-09-17 07-2026 - …` / `2026-09-17 08-2026 - …` (the accountant email of 17.9 scanned back in) — offered to trash them in bulk, waiting for his OK.
- Untracked `server/services/leadHistorySearch.js` (14.11) in the Mac folder belongs to another session — left untouched.

## 2026-11-18 — Phase 92 (1.21.0): blocked-user hand-over + restore (deployed)

- Settings → users: "העברת לידים ומשימות" for a blocked user (`userTransfer.js`, `UserTransferModal.jsx`, tables `user_transfers` / `user_transfer_items`), restorable. requireAuth now cuts a blocked user's live session (60 s cache). Scratch-DB verified only.
- (Resolved 17.11: the Mac's unpushed 90b commit was merged and renumbered 1.21.1.) Original note: Mac folder has an unpushed local commit from another session (contract assistant 90b, also numbered 1.20.1) — needs merge + renumber when it is pushed.

## 2026-11-17 — Phase 91 (1.20.1): blocked users got WhatsApp notifications (deployed)

- Per-lead/task notifications (reminderService, whatsapp inbound notice, gmail notice, meeting declined, greeninvoice) now skip blocked users. Leads still assigned to a blocked user notify nobody — Oran to decide: reassign / notify managers.

## 2026-11-17 — Phase 90b (released as 1.21.1): contract assistant — collapse + drafting

- Thread collapses after apply/undo (status line + הצג שיחה); drafting-quality prompt section, anti-repeat retry (`recentTexts`), temp 0.4, `CONTRACT_ASSISTANT_MODEL` env override.
- Still unverified against the real model from here — Oran's next try tells whether gpt-4o drafts well enough; if not, try `CONTRACT_ASSISTANT_MODEL=gpt-4.1` on Railway.

## 2026-11-17 — Phase 90 (1.20.0): contract assistant

- Chat under the contract preview: proposes targeted ops (add / replace / delete / set_field / set_row), server-validated, applied client-side only after approval; "חזור לפני השינוי" stack always available. gpt-4o via `openai('contract-assistant')`.
- Contract only; price offer is the next step if Oran is happy. Voice input and inserting a line in the middle of the fixed payment paragraphs are not built.
- Verified with a stubbed model + UI run at 400px; the prompt has not met the real model yet — watch Oran's first uses.
## 2026-11-17 — Phase 89 (1.19.0): guest range + extra-phone row

- `leads.guest_count_max` (new column, boot migration); `guest_count` = lower number, used by all calculations. `fmtGuests()` for display. Extra-phone add row: narrow name, wide phone, button underneath. Oran to confirm a real save of "100-120" after deploy.

## 2026-11-16 — Phase 81b (1.18.1): desktop lead tab nav + "לא סגרו" dialog height

- `/leads/:id` renders AppShellNav; LostModal capped to viewport height with a scrolling list. Other tall centred dialogs in LeadCard may have the same short-window problem — fix when reported.

## 2026-11-16 — 1.18.0 (Phase 88): לשונית וואטסאפ (sales mode) — inbox that looks like WhatsApp

- Nav tab with unread badge; `/whatsapp` list + chat; unanswered chats highlighted (bot replies ignored, 14-day window); sending reuses `/whatsapp/send` + `/send-file`. Details: PRD Phase 88. Mock-up: https://claude.ai/artifact/4xc86jdwZwUxgefAaJ9vNE
- Oran's decisions 2026-11-16: badge = unread messages; unanswered chats highlighted inside the list; sales mode only.
- Verified on scratch Postgres + headless screenshots with mocked API. NOT verified on production data / a real send — check after deploy.
- Open (ask Oran): a manual "handled / no reply needed" mark; the 14-day window; where groups stand.


## 2026-11-16 — 1.17.0 (Phase 87): recording retention (lost +30d, completed +60d → audio deleted, text kept)

- `services/recordingRetention.js`, daily. First run after deploy deletes every matching historic recording (permanent). Supabase plan upgrade is Oran's decision (storage quota exceeded 16/11).


## 2026-11-16 — ROOT CAUSE of the lost recordings: Supabase storage quota exceeded (project restricted)

- The lead card shows "Service for this project is restricted… exceed_storage_size_quota" — every upload (recordings, files, WhatsApp media) fails until Oran upgrades the Supabase plan or frees space. Recordings stay at Twilio meanwhile; quota failures do not consume retry attempts.


## 2026-11-16 — 1.16.0 (Phase 86): app call bar in the CRM, no double ring on phones, recording retries

- Needs device testing: remote speaker/mute from the CRM bar; Android auto-return to the lead. After deploy check that Gili's 13-min call of 16/11 11:55 gets its recording (retry sweep; `calls.recording_error` says why if not).
- Dialer: iOS build 9 on TestFlight (ringback works). App repo commit 0f77829 must be pushed + `eas update` (production + preview) from Oran's terminal. Android APK build 8/9 still not installed on Oran's phone?
- Open: ringback on speaker during ringing (iPhone, native); Twilio routing to 054-555-2606; US number Geo Permissions; call drop on cellular ring.


## 2026-11-14 — 1.15.0 (Phase 85): blocked users locked out of calling; inbound rings in the dialer app with a lead link

- Dialer build 8 shipped (iOS TestFlight, Android APK on Expo). OTA #1 committed in the app repo (24d0247) — **Oran pushes from his own terminal** (Cowork VM can no longer `git push`), then `npx eas-cli update --branch production` and `--branch preview`.
- Open: Twilio routing to 054-555-2606 (carrier "לא ניתן להשלים"); US number +1 917… needs Geo Permissions check; Gili's iPhone call drop on cellular ring (CallKit).


## 2026-11-14 — Phase 84 (1.14.0): נוכחות — approved by Oran, merged to main (deploying)

- NFC tag → `/clock?t=token` → punch at once; GPS radius (150 m) + registered phone; "שעות" tab for clocking users, "נוכחות" tab in ניהול (now / pending / month + Excel / setup). Vacation and sick both need approval by any admin/manager. Clock-only permission `attendance` (403 on every other API). Details: PRD Phase 84 "As built".
- Oran's decisions 2026-11-14: punch on tap, both absence types need approval, every manager approves, defaults 150 m / 14 h.
- Verified on scratch Postgres (47 API checks) + headless Chromium screenshots. NOT verified: real NFC tag + phone, iPhone GPS prompt, certificate upload to Supabase, WhatsApp notifications.
- Go-live steps left for Oran (נוכחות → הגדרות): create the tags and write their links on the stickers, save the venue position while on site (until then punches are accepted from anywhere), mark who clocks + balances.
- How a punch works for the employee: just tap — the phone opens the link by itself; the browser/CRM does not need to be open. First time only: log in once.
- Open: should clocked hours replace the ניהול hours estimate for clocking employees.
- Spec only, nothing built. Branch `attendance-module` (not merged, no version bump yet; target 1.13.0). Full spec: PRD Phase 83. Mock-up: https://claude.ai/artifact/Wh99AD1SvqxDH9ccTJsAgn
- NFC tag → `/clock?t=token` → punch on open; GPS radius + registered device against cheating; employee tab "שעות", manager tab "נוכחות" in ניהול; absences entered by employees (sick = registered at once, vacation = needs approval); days counted only, no pay calculation.
- Scope: permanent employees only (per-user switch + new clock-only role `attendance`). Existing ניהול hours estimate (Phase 78) untouched.
- Waiting on Oran: the 4 open questions in the PRD entry, and OK on the mock-up, before building.
## 2026-11-14 — Phase 83 (1.13.0): "פתיחת יום" ranked day plan (pushed, deploying)

- Morning WhatsApp rebuilt as a 5-section priority list (contracts → near events → engaged
  score → "הכדור אצלנו" → big deals by expected profit); evening unchanged. Screen
  /sales-worklist reworked with reasons + extras. New: `lead_open_asks` (daily AI extraction),
  cost estimates for open deals from the offer. Weights in `dayPlanService.WEIGHTS` — tune with Oran
  after a few mornings.
- Verify after deploy: `/api/sales/briefing-preview?kind=morning` on real data; the first morning run
  does the AI prep (open asks + costs) — watch logs `[OpenAsks]`. Needs a cost-model doc in the
  knowledge base for profit; otherwise big deals rank by amount.

## 2026-11-14 — Phase 82 (1.12.0): several assignees per task (deployed)

- `extra_assignees INT[]` on tasks / op_tasks / op_maintenance / op_faults; first assignee stays in the old column. One shared task — any assignee closes it for all. `AssigneesSelect.jsx` ("+ אחראי נוסף"). Verified on scratch DB only.
- Open question for Oran: credit "משימות שהושלמו" in ניהול to whoever actually completed (today: main assignee).

## 2026-11-14 — Phase 81 (1.11.0): nav inside the lead card, calendar over the card, phone month view

- Lead card ends above the bottom nav (`--crm-nav-h`); "לוח שנה" opens the calendar over the card with × back; other tabs close the card and navigate (`utils/leadCardNav.js`). Phone month grid: edge to edge, 11px clipped chips, 5/day, "פגישה עם" prefix dropped. Checked in headless Chromium with stub data only — Oran to confirm on his phone (esp. during a live call, and iPhone).

## 2026-11-14 — Phase 80 (1.10.1): "נעלם / לא עונה" was counted as "contract sent"

- `classify()` (services/salesAdvisor.js) forced tier 1 for stage `process_no_answer`, so
  leads with no contract appeared under "חוזים שנשלחו וטרם נחתמו" in the WhatsApp briefing
  and the AI-sales worklist. Now classified by what was really sent (contract / offer /
  nothing → tier 3 marked "נעלם / לא עונה"). Stage `contract_sent` without a contract row
  still counts as tier 1 (the rep marked it by hand; shows "חוזה נשלח" with no date).

## 2026-11-11 — Phase 79 (1.10.0): הפעילות שלי lists + counter audit (deployed)

- Unanswered-calls tile; calls / unanswered / meetings-booked tiles open lead lists (card + התקשר). Counter fixes (bookings from booking notes, human notes only; call-minutes rounding left as is — Oran's decision) also change ניהול numbers. Verified on a scratch DB only — not against production data.

## 2026-11-10 — Phase 78 (1.9.0): hours gap 30 min + daily report (deployed)

- Presence session gap 2h → 30 min; days before 2026-11-11 re-estimated from action timestamps (≈). Daily report window per employee in ניהול with CSV download; "מתחילת החודש" preset.

## 2026-11-10 — Phase 77 (1.8.0): blocked employees in ניהול

- Dropdown "עובדים חסומים" (none / all / one) adds their rows in grey; endpoint `?blocked=1`. Not verified against live data (no DB access from the cloud session) — Oran to confirm on the phone.

## 2026-11-09 — 1.7.1 (Phase 76): התקשר on iPhone via the app; config fetch retries

- Open: Twilio cannot route calls to 054-555-2606 (carrier message "לא ניתן להשלים את השיחה"; works from a normal phone) — waiting for Oran's Twilio call-log screenshot (error/SIP code) to open a Twilio ticket / check Geo permissions.
- Dialer app build 8 (EAS Update): Android Gradle build failed on EAS — need the "Run gradlew" log; iOS build 8 not run yet.


## 2026-11-08 — 1.7.0 (Phase 75): meeting box shows who booked it

- `booked_by_name` joined in details endpoint; shown only when booker ≠ host. Oran confirmed end time must stay editable (it is).

## 2026-11-08 — 1.6.0 (Phase 74): meeting end time auto = start + 45 min

- `ScheduleMeetingModal` only (LeadCard.jsx): `onStartChange` → `addMinutesToTime`. Postpone modal untouched — ask Oran whether he wants the same there.
## 2026-11-06 — Phase 73 (1.5.0): leads list name column

- Main line = lead name; small 🎉 event_name under it when different. Closes the open question from 29.10.

## 2026-11-06 — Phase 72 (1.4.8): recipient picker + contact label cap

- Picker shows phone first, label truncated; server caps new labels at 60 chars. 1.4.9: extra-phone row in the edit form truncates the label so 🗑️ is reachable.

## 2026-11-06 — Phase 71 (1.4.7): meeting invite with a bad lead email

- Guest email validated before Google; invalid → dropped (WhatsApp path works), email path → clear 400.

## 2026-11-02 — 1.4.6: call bar on phones drags vertically only (no sideways slack)


## 2026-11-01 — 1.4.5 (Phase 70): duplicate-lead phone match prefers the open lead; call bar drag fixed on iPhone

- `findLeadByPhone`: open before lost/completed, then updated_at DESC. `CallBar.jsx`: fractional position, pointer events, double-tap reset.
- Dialer app build 8 (EAS Update + call-state polish, commit 6b03974): Android Gradle build **failed** on EAS (4d1e14f5) — waiting for the "Run gradlew" log tail from Oran; iOS build 8 not run yet.


## 2026-10-30 — GA4 + Search Console

- GA4 property "ProEvent" created by Oran, ID G-GJS5B65VR9 — now the code default (1.4.4). Search Console: Domain property proevent.co.il, TXT verification record added at Box (hostname empty = apex); first VERIFY failed (DNS not propagated yet) — Oran to retry; then submit sitemap.xml and request indexing for the 3 articles.

## 2026-10-29 — Phase 69 (1.4.3): Green Invoice auth fixed

- Cause of the 404: Morning retired `account/token` (June 2026). Token now from `api.morning.co/idp/v1/oauth/token` (client_credentials). Waiting for Oran to retry the pending חשבונית מס קבלה.

## 2026-10-29 — Phase 68 (1.4.2): Green Invoice error text

- Oran got a bodiless 404 on approve. Error text now names the step + GI errorCode/errorMessage. Open: find the actual cause in Railway logs (auth vs documents) — if auth, the API key/secret in Railway env may have been rotated.

## 2026-10-29 — Phase 67 (1.4.1): רווחים overflow on phones

- Cost-line amount input had an intrinsic min width → page wider than viewport. `min-w-0` + `overflow-x-hidden`. Open question to Oran: leads list "שם האירוע" column shows event_name over name — he asked how the alternative (name + small event line) would look.

## 2026-10-26 — Phase 66: task presets dropdown (1.4.0)

- `TaskPresetSelect` in LeadCard.jsx (AddTaskModal + TaskActionModal follow-up). List in `TASK_PRESETS`.
- Next (approved by Oran): dialing clarity (server `answerOnBridge` + app call states), EAS Update for the dialer app (build 8).


## 2026-10-26 — Phase 65: draggable call bar (1.3.2)

- `CallBar.jsx`: active-call bar draggable (mouse/touch), ⋮⋮ grip, position in localStorage `call-bar-pos`, clamped to viewport. Approved via preview before push.
- Dialer app: Android build 7 (deep-link dial, paste caret, speaker fix, speed) **still not built** on Expo — "Build from GitHub → Android / main / preview". iOS build 7 is on TestFlight.
- Open (Oran, 26/10): task prompt after an action should offer a dropdown of presets (להביא לפגישה / פולואו אפ / הצעת מחיר / חוזה) besides free text; dialing feedback unclear (silence / odd ringback / timer during ring / mute during ring) — see Phase notes when built; auto-update of the dialer app (EAS Update) requested.
- Open from Gili (iPhone): app call drops when a cellular call *rings* — investigate CallKit / audio interruption in the dialer app.


## 2026-10-26 — Phase 64: completed stage needs full payment + undo (1.3.1)

- `CompleteEventModal` collects amount+date when missing; tapping the active completed stage offers to go back to הפקה; server 400 `full_payment_required`. Cloud session, pushed.
## 2026-10-26 — Phase 63 (v1.3.0): back button + × returns to origin screen

- `openLead()` helper carries returnTo/returnMode; LeadsPage returns there on close. Header ‹ חזרה everywhere. useBackGuard stale-suppress bug fixed. Deployed to main.

## 2026-10-26 — Phase 62: download / send any file + in-app viewer (1.2.0)

- `/api/filebox` (info/url/download/send) over refs `lead:<id>` / `supplier:<sid>:<id>` / `ops:<logId>`; HTML menus → one-page PDF that looks like the screen (Puppeteer, 820px, fonts awaited).
- `FileBoxHost` (viewer with ⋮ הורד/שלח/פתח בדפדפן + send sheet: ללקוח via Sharabiya WA/Gmail, לכל אחד via phone share sheet) mounted in App; `FileActions` buttons beside every file (lead files, timeline, WA bubbles, suppliers, production log).
- Restored root `package.json` (committed empty in 1.1.1 → Railway build would fail).
- Built in the cloud without the Mac: client `vite build` passes; fileBox resolver + HTML→PDF exercised against a stub DB. Not yet seen live — verify on the phone after deploy (installed PWA: viewer instead of Chrome tab, share sheet opens WhatsApp with the PDF).
- Still open: contract preview deposit edits revert on the signing page/PDF (18.10); "add line" box that grows + contract assistant (mock approved 22.10, not built).

## 2026-10-25 — Phase 61: מאמרים (content pages) — merged to main, deploying (1.1.0)

- `server/landing/pages.js`: Markdown posts in `server/landing/content/blog/` → `/blog`, `/blog/:slug`, dynamic `/sitemap.xml`. Same nav/footer/demo form as the landing page; "מאמרים" link only on the new pages (landing nav untouched — Oran's call).
- 1.1.1: "מאמרים" link added to the landing nav + footer (Oran approved 2026-10-25).
- Posts: מה זה מערכת CRM · CRM לאולמות אירועים · הסיפור מאחורי ProEvent (venue not named).
- Previewed with Playwright at 1200px / 390px; Oran approved the preview on 2026-10-25 ("let it start ranking"), wants more text edits later. Next: /about, feature pages (RSVP, leads, contracts), pricing — per the marketing plan.
## 2026-10-22 — Phase 60: versions

- CHANGELOG.md + package.json version + /api/version + footer in הגדרות + assistant knows the version. RULE: every push bumps the version and adds a changelog entry.

## 2026-10-22 — Phase 59: inbound WhatsApp files without downloadUrl

- downloadFile fallback (3 tries) in poller + webhook. Contact cards now logged as "👤 name · phone" text lines (approved).

## 2026-10-22 — Phase 58: notes field auto-grows

- Lead-card הערות textarea grows with its content instead of scrolling inside (approved from a text preview).

## 2026-10-21 — Phase 57: assistant creates a lead from a pasted message (pushed, deploying)

- Paste a call summary → assistant asks what's unclear (whose phone, who holds the meeting, task?) →
  "ליד חדש" card (all fields editable + timeline entry as שיחה/הערה) → after creation, separate
  📅 פגישה card (host picker, "קבע פגישה ושלח לזוג") and ✅ משימה card (now with an אחראי picker).
- `propose_meeting` works for any existing lead. Open-lead context: assistant asks "לליד X?" first.
- Dates without a year resolved server-side by weekday (5.6 שבת → 2027). PRD Phase 57.
- Verify after deploy: paste the מאי ועומרי message in the chat; check the questions, the card, the
  meeting WhatsApp to the customer, and the task picker. Model is gpt-4o-mini — if extraction is
  weak on messy Hebrew, consider gpt-4o for the propose_lead turn.

## 2026-10-20 — Phase 56: suppliers search over the whole card (pushed, deploying)

- Search in ספקים now matches every text on the card: name, category, phone, email, description, סוג, תשלום, added-by, notes (interactions) and file names; apostrophe/space-insensitive. Server adds `notes_text`/`files_text` to `GET /suppliers`.
- Verify after deploy: search a word that is only inside a supplier note (e.g. "מארחת").

## 2026-10-20 — Phase 55: my tasks + overdue gate + nudges (deployed)

- הפעילות שלי opens with tasks (mine / ones I gave; מכירות·הפקה·תפעול·תחזוקה), manager user picker, ✓/⏭/🚫 per task.
- Overdue window for everyone on app load (× allowed), red pulsing header badge.
- Daily 09:30 digests: assignee overdue list; giver/managers escalation at 3+ days weekly; postpone ≥3 and cancel notify the giver. Single queue, one WA per 6 s.
- Deployed from main. Tasks and activity are separate views (tasks first, no date picker); header badge blinks red/yellow. First nudge digest goes out tomorrow 09:30 Israel.

## 2026-10-19 — Phase 50: product name in the app

- "שרביה CRM" → "ProEvent CRM" (top bar, leads header, login); leads-header "ש" square → bolt app icon.

## 2026-10-19 — iOS fix + הפעילות שלי tiles (deployed)

- ניהול: customer table now rendered below the metrics table (sticky cell inside the sideways-scrolling table went blank on iOS Safari).
- הפעילות שלי: summary strip → 11 tiles (שיחות, דקות, שיחות שתועדו, פגישות נקבעו/בוצעו/תועדו, הערות, WA, משימות נוצרו/הושלמו, קבצים); hours removed from the page.

## 2026-10-19 — Phase 54: "פגישות שבוצעו" now = calendar meeting + host's summary

- Was counting the booking note (so = פגישות נקבעו). Now the Phase 53 rule, by meeting day. Past numbers changed.

## 2026-10-19 — Rule: preview before deploy

- Oran: show a real preview (rendered screenshot of the actual code, phone + desktop) and get a yes before pushing UI changes. Harness: build `LeadActivityTable` in a throwaway Vite root with sample data, screenshot with Playwright at 390px and 1100px.
- Customer table: phantom 5th column removed (column count now rendered per breakpoint), 11px on phone, chips wrap. Approved from screenshots.

## 2026-10-19 — Phase 53: meetings held in the customer line

- `🤝 45 דק'` beside `📞` when a calendar meeting hosted by the user already started, not declined, **and** the user wrote a meeting summary (−1h…+3d). Planned duration from the calendar. No summary → amber `פגישה ביומן ללא סיכום` chip, not counted.

## 2026-10-19 — Phase 52: "הפעילות שלי" (👤 in the bottom nav, every role incl. managers)

- `/my-activity`: same range picker as ניהול (+ אתמול preset, default today), summary strip, days newest first, Phase 51 customer lines. Server: `/analytics/my-activity` + `/my-activity/leads` reuse the ניהול functions with `req.user.id`.

## 2026-10-19 — Phase 51: ניהול — customers per employee, stage history, blocked users hidden

- Click an employee in ניהול → under each day row, one line per customer in four columns: לקוח (link) · שיחה `📞 N שיחות · M דק'` · מה נעשה = coloured word-chips joined by `+` (שיחת טלפון, אין מענה ×N, קביעת פגישה d.m, הצעת מחיר, שליחת חוזה ✓ נחתם, וואטסאפ ×N, הערה…, and `שינוי סטטוס: from ← to`, red when → לא סגרו) · שלב = `from ← to` tags (filled violet/red) or the current stage. Newest first. Automations excluded (NULL created_by/sent_by). Design agreed over three mock-ups the same morning.
- New `lead_stage_history` table written from PATCH /leads, meeting auto-advance and the Gmail reopen; `price_offers.created_by` added. Older days fall back to the "🔄 שינוי שלב" notes.
- Blocked users dropped from ניהול, lead/task/תפעול user pickers and the analytics per-rep chart (still visible in הגדרות → משתמשים to unblock).
- To verify after the Railway deploy: open ניהול, pick yesterday, click שיר.

## 2026-10-19 — Phase 50: contract viewed/signed icons

- Eye + signature icons beside "חוזה נשלח" (leads list) and the "נשלח חוזה" pill (lead card), shown only once it happened, tooltip = when + how many views. Contracts only (price offers are PDF attachments — no signal). Data aggregated over the lead's contracts from `contract_views` / `signed_at`.
- Still open: deposit-section edits in the contract preview revert to 30% on the client signing page/PDF (reported 2026-10-18) — waiting for Oran's go-ahead.

## 2026-10-17 — Phase 49: analytics page overflow on phones

- Date inputs row + 6-month chart were wider than the phone viewport, dragging the fixed header/nav sideways. Wrapped the date row, let chart columns shrink, `overflow-x-hidden` on the page. Phone-only effect.

## 2026-10-16 — Dialer on iPhone (TestFlight) + Twilio iOS push credential

- `TWILIO_IOS_PUSH_CREDENTIAL_SID` is set in Railway (APN, production, from the VoIP Services cert).
- First iOS build is in App Store Connect (app 6823521381) → TestFlight internal testers; Oran adds
  teammates in Users and Access (Developer) → TestFlight group "Team (Expo)". PRD Phase 37-iOS.
- Dialer Android build 6 still to run on Expo (Build from GitHub, preview). Then set
  `dialer_android_version` / `dialer_android_apk_url`.
- Open: international calling — Twilio Geo permissions (Germany), EU/US numbers decision.


## 2026-10-15 — Phase 43: "לא ענה" badge

- Leads table: badge now same size as the stage badge, one line, no 📵 emoji (Oran's request).

## 2026-10-15 — Events page (הפקה): unpaid-after-event flag + אחראי הפקה

- בהפקה tab: red "אירוע הסתיים ולא התקבל תשלום" on past events without a confirmed full payment;
  the card shows אחראי הפקה instead of the lead owner. API adds `production_manager_name`, `event_passed`.

## 2026-10-15 — Phase 42: PWA icon refresh

- Phone shortcut/app-list/splash showed the old gradient-bolt icon. Cache-busted manifest + icon URLs (`?v=2`), added 192px and an opaque 180px apple-touch-icon. Done from the cloud (Mac link dropped mid-session) — pushed to GitHub, Mac picks it up via the scheduled sync. Oran to confirm the icon changed on his phone after the Railway deploy (may need remove + re-add).

## 2026-10-15 — Meeting reminders + customer RSVP (Phase 47)

Agreed wording/timing with Oran (day-before 10:00 with buttons, meeting-day 09:00 without,
host nudge 09:00 if unanswered, short-notice → send at booking, Google event ✅/❌-grey,
parking = link to sharabiya.co.il/חניה-ודרכי-הגעה). Built in the cloud clone (Mac was
offline), applied to the Mac as a patch. Green API `sendInteractiveButtonsReply` is beta —
the button-click webhook field names are guessed (`interactiveButtonsReply` /
`buttonsResponseMessage` with `selectedButtonId`/`buttonId`); if clicks don't register,
log one raw webhook body and fix the parser in `handleInboundReply` callers
(`routes/whatsapp.js`, `services/whatsappPoller.js`). Text answers are the fallback.

## 2026-10-15 — Android dial-through-app only

- `/calls/config.app_registered`; Android + registered → deep link only. Dialer v6 (state-based deep link, visible errors). Oran got "🟢 מחובר לשיחות נכנסות" — FCM credential is in. To check: Twilio Geo permissions for Germany (lead Berit, +49 mobile = $0.376/min from a non-EEA number).

## 2026-10-15 — Meeting host (Phase 46)

Oran's decisions: do not touch `assigned_to`; the host gets reminders/notes (booked for them,
rescheduled, cancelled, day-before reminder); anyone may book for anyone; host is internal
only — the customer must never see it (so nothing goes into the Google event). Built in
`routes/calendar.js` (hostUserId, notifyHost, details returns host_name),
`services/meetingReminderService.js` (`sendHostMeetingReminders`), `routes/chat.js`
schedule queries, `ScheduleMeetingModal` select + lead-card line. Not run against the DB —
node --check + esbuild parse. After deploy: book a meeting for another user and check their
WhatsApp arrives.

## 2026-10-15 — "לא ענה" badge

- `last_call_unanswered` on leads list + single lead; amber badge under the stage (list + card). Clears when the customer answers/writes.

## 2026-10-15 — Recording player speed (1/1.2/1.5/2×)

- CRM `RecordingPlayer` rewritten WhatsApp-style with a speed pill; app RecordingScreen got the same (v5, not built yet). Dialer v4 built with Firebase config; Oran still has to create the Twilio FCM push credential + `TWILIO_ANDROID_PUSH_CREDENTIAL_SID` in Railway. Apple Developer enrollment ordered 2026-10-14, awaiting activation.

## 2026-10-16 — Phase 48: WhatsApp duplicates fixed

- CRM sends store Green API `idMessage` as `external_id`; unique partial index on `messages.external_id` + ON CONFLICT everywhere; boot cleanup removes existing duplicates. Cloud session, pushed.

## 2026-10-15 — Phase 47: דקות שיחה, summary length, booked_by backfill

- ניהול "דקות שיחה" (sum over answered calls); call summary 📝 line starts with the length; `booked_by` backfilled from `host_user_id` so today's meetings show in פגישות נקבעו. Cloud session, pushed.

## 2026-10-15 — Phase 45: פגישות נקבעו + Israel-time pickers

- `meetings.booked_by` + `meetings_booked` metric → "פגישות נקבעו" column in ניהול (counts from now on).
- `utils/israelTime.js`: ALL datetime pickers (meetings, tasks, postpone, AI chat, candidates) resolve as Israel wall-clock on any device (Phase 46 closed the rest).
- Phase 46: ניהול שיחות שבוצעו = answered outbound Twilio calls only (`calls` table, completed + duration>0); שתועדו = manual call logs only.
- Cloud session, pushed.

## 2026-10-14 — Phase 44: lost reasons for non-leads

- New lost reasons `guest_inquiry` / `job_seeker` / `supplier` / `late_callback` (אורח מתקשר לבירור / מחפש עבודה / ספק / לא חזרנו בזמן) in LeadCard picker + Analytics labels. Cloud session, pushed.

## 2026-10-14 — Phase 42: WhatsApp tab newest-first

- Lead card → וואטסאפ tab lists messages newest on top (client-side reverse). Cloud session, pushed.

## 2026-10-14 — Phase 41: inbound WhatsApp notifies owner + recent senders

- Webhook notification now goes to the lead owner **and** every user who sent this lead a WhatsApp from the CRM in the last 7 days (`messages.sent_by`), de-duplicated by phone. WhatsApp only. Done from a cloud session — pushed to GitHub; Mac picks it up via sync / next `git pull`.
## 2026-10-14 — Phase 43 + 45: מועמדים (candidate tracker) inside the CRM

- New mode "מועמדים", managers/admins only (403 for others). Entry screen = משרות (cards with
  per-status counts, rename, archive); click → that job's candidates; bottom nav משרות | כל המועמדים.
  Interview invites use the CRM's Google Calendar + Green API WhatsApp (360dialog dropped);
  resumes in `crm-files`. No Gmail import (Oran: not now).
- The CRM and the old tracker share one Supabase DB → the tracker's `jobs` / `candidates` /
  `interactions` are the data (columns added at boot). One-time boot merge (guarded by
  `settings.candidates_jobs_merge_done`) moves every existing candidate under "מכירות" and drops
  Phase 43's duplicate tables. Runs on the next deploy — check the Railway log.
- Open: once Oran is happy, stop the old `candidate-tracker` Railway service (same DB, so no data
  move needed). Not verified: a live calendar/WhatsApp send to a candidate.

## 2026-10-14 — DB connections during deploys

- Pool capped (`DB_POOL_MAX`, default 6, idle 10s) + graceful SIGTERM (`server.close()` + `pool.end()`),
  on top of the sequential boot migrations from 2026-09-29. Goal: old + new instance under Supabase's 15.
- Not verified in Railway logs: Railway session in Oran's Chrome was logged out.
- proevent.co.il without www has no A record at box.co.il (only www → Railway CNAME). Needs a
  forward/redirect to www at box.co.il — Oran's side.

## 2026-10-14 — Phase 40: top bar on phones

- ✈️ abroad toggle removed from the top bar (Oran's request; component kept, no UI for it now — ask Oran if it should live in הגדרות). Round 1 (scrolling badge row) clipped the badges under the mode button; Oran chose option 2: on phones the bar is two rows (80px) while badges exist — `html.crm-header-tall` + `.crm-header-spacer` in `index.css`. Desktop unchanged.
## 2026-10-13 — Israeli ringback tone

- All three `<Dial>` verbs now carry `ringTone: 'il'` — the caller (rep in the app/browser, or the customer on inbound) hears the Israeli ring instead of Twilio's US default. Dialer app v4 (speaker fix, pressed states, paste) committed, push + build pending Mac.

## 2026-10-12 — Phase 39: WhatsApp voice notes playable

- Inbound voice notes (.oga) showed as raw `[[FILE:…]]` text in the WhatsApp tab and as a UUID file in Files that the phone couldn't open. Now: inline player in the chat bubble, timeline and Files list; Files titles them "🎤 הקלטה קולית מתאריך …". Client-only, applies to old messages too. Player has play/pause + seek slider + time (file loaded as blob so .oga can seek).
- Done from a cloud session (Mac was offline) — pushed to GitHub; Mac picks it up via the scheduled sync / next `git pull`.

## 2026-10-09 — Phase 38: calls claim leads, missed-call WhatsApp v2

- Outbound/answered calls now claim an unowned lead; missed-call WhatsApp goes to owner + sales managers, names the owner, links to `/call/<lead>` (app deep link → browser fallback). Login returns to the requested page.
- Dialer app: v1.0.0 (2) built with icon + Firebase crash guard; waiting for Oran's test + Firebase `google-services.json`.

## 2026-10-05 — Call summary: dates + prices

- Analysis prompt now extracts `dates_mentioned` / `prices_mentioned` (with context and who said it) and renders them under the summary. Applies to new calls only (old summaries are not re-run).
- Dialer app: first EAS build succeeded (build d19e00d4, APK v1.0.0, keystore in `~/Projects/proevent-dialer-keystore/`). Next: Oran installs + tests; then Firebase for locked-screen ringing.

## 2026-10-05 — Recordings: listen for all, download for managers

- Shir could not see recordings (non-manager). Oran changed the rule: playback for every user, download link managers only. `/calls/:id/recording` + `RecordingPlayer` updated. Transcripts/summaries were verified running (64 Whisper + 32 GPT calls in October) — if Shir still sees none, get a lead name + time.

## 2026-10-04 — Reconcile matching: global nearest-date instead of greedy

Oran pasted another chat's diagnosis (greedy per-expense matching let an earlier ₪200 take
the karteset row of איסקנדר 26.7). Confirmed in code and implemented: pairs sorted by date
distance, assigned closest-first; `match_hint` per missing item (DB column + amber line in
the expanded row). Unit-tested the function in the cloud container (the Mac VM can't load
the module — pdf-parse native binding). Not implemented: name tie-break (karteset items have
no names). Oran should re-run the July–Aug comparison; איסקנדר should drop out of the missing
list and the other ₪200 charge (if really uncovered) appears with a hint.

## 2026-10-02 — Compare credit files against the period's saved karteset

Oran had uploaded the July–Aug karteset in an earlier full run and expected to compare new
credit exports against it; the button was disabled because the karteset was never
persisted (only expense entries were). Added `finance_period_karteset` snapshot on every
reconcile/rekarteset, expenses-only `/reconcile` using the stored rows, `karteset_count` on
periods, UI hint + button states. His existing "יולי אוגוסט 2026" period has no stored
karteset yet → he must upload it once more (told him); from then on expense-only runs work.

## 2026-09-29 — Boot migrations serialized

- "max clients reached" at deploy: the ~23 boot-time `pool.query` schema checks in `server/index.js` now run sequentially via `migrate()`. Verify in the next Railway deploy log that the errors are gone.

## 2026-09-29 — Hotfix: site down after the Phase 37 deploy

- proevent.co.il returned "Application failed to respond". Railway deploy log:
  `Unexpected ( at index 4: /:id(\\d+)/recording` — Express 5 / path-to-regexp v8 rejects inline
  regex params, the throw aborted route loading before `app.listen`.
- Fixed in `server/routes/calls.js` (`/:id/recording` + numeric check in the handler), pushed,
  Railway redeployed, site verified up on www.proevent.co.il.
- Rule: never use `(regex)` in Express route paths.
- Also seen in the same startup log (pre-existing, not fixed): several `[DB] ... migration error:
  EMAXCONNSESSION max clients reached (pool_size 15)` — the startup migrations fire in parallel and
  exhaust the Supabase session pool.
- Next (waiting on Oran's answers): production "open items" list in the lead card + event brief.

## 2026-09-29 — ProEvent Dialer app (Android) + CRM recording policy

- Oran approved the dialer-app plan ("צא לדרך"): app behaves like the phone dialer, Android first
  (Apple 2FA impossible abroad), DTMF keypad, free dialing with private calls (record only, app-only
  history, share from the app), recordings never downloadable from the CRM, managers-only playback.
- CRM side built (PRD Phase 37): `files.is_recording`, `[[REC:id]]` markers + `RecordingPlayer`,
  403 on recording download, `/calls/token?platform`, `/calls/device`, `/calls/app-version`,
  `/calls/mine`, `/calls/:id/recording`, push credential SIDs by platform, Android deep link with
  browser fallback in `LeadCard`, "📱 אפליקציה" badge in admin.
- App repo `oranwv/proevent-dialer` (Expo 57 + Twilio RN SDK 1.8) written, `tsc` clean, never built yet.
- **Open loops (Oran):** Expo account, Firebase project + `google-services.json`, FCM push credential
  in Twilio → `TWILIO_ANDROID_PUSH_CREDENTIAL_SID` in Railway, first `eas build` (APK), device test.
- v2 ideas: call waiting inside the app, auto call-back after a dropped call, iPhone build.

## 2026-09-25 — Amount search + lead edit pickers + call-log button labels

- Leads search: an amount (3–7 digits, commas/₪ allowed) matches contract amounts
  (LATERAL join on the signed/latest contract, JSONB `calculated.*`) and the card's
  deposit / full-payment / manual-balance fields, ±1 ₪. Phone matching unchanged, so a
  number can hit both; `amount_matches` + `phone_match` columns drive `SearchMatchTags`
  under the name in LeadsPage. Verified the generated SQL by stubbing the pool (no DB
  in the Mac VM).
- Lead edit form: `PickerDateInput`/`PickerTimeInput` for date, start, end; save now
  writes `event_date` too (was text-only → the card "didn't update until refresh"
  because the DATE column and the calendar popup still had the old date). Info row
  shows 18:00–23:00.
- Call log buttons: "תיעוד שיחה יוצאת/נכנסת".


## 2026-09-24 (night) — Review viewer hung on "טוען" after מחק

Race: after trash the next file's image was already prefetched; its onLoad fired before the
effect that reset state to 'loading', so the reset won and the viewer hung. Fix: preview
state is keyed by file id ({id,status}); no effect reset; ref checks `img.complete` for
cached images. Loading overlay now also offers "פתח בדרייב".

## 2026-09-24 (evening) — Invoice previews as images (phone couldn't open PDFs)

Oran's phone showed "PDF / Open" instead of the invoice in the review screen. Agreed plan:
first page only, stored in Postgres (not Drive), thumbnails also in the saved list. Built
`invoicePreviewService` (pdf-parse getScreenshot + @napi-rs/canvas → JPEG 1000px + 200px),
`finance_invoice_previews`, unauthenticated preview route with a query JWT, scanner stores
previews at upload, lazy render for old files, `<img>`-based viewer with prefetch. Verified
rendering in the cloud container (linux x64) — the Mac VM has darwin bindings only. Railway
is Alpine (musl): @napi-rs/canvas-linux-x64-musl is in the lockfile as an optional dep.
After deploy verify: review screen shows the image on the phone; first open of an old file
takes ~1–2s (lazy render), second is instant; thumbnails in "חשבוניות שנשמרו". If the
image 500s on Railway, check the server log for "[FinancePreview] render failed" — likely
the musl binding; fallback would be Chromium (already in the image) via puppeteer-core.

## 2026-09-24 (later) — Why non-invoices entered: sibling PDFs + sent mail loop

Oran's screenshots: an electrical inspection report and an ERAN safety certificate. Cause:
all PDFs of an invoice email were saved. Fix: per-attachment text check (pdf-parse +
keyword rules, AI when ambiguous). Also found via the live API that the accountant email
"חשבוניות שרביה — אוגוסט 2026 – יולי 2026" (sent from the business mailbox on 17.9) was
scanned as an invoice email and its 35 attachments re-saved into 09-2026 — a loop. Query now
excludes in:sent/in:drafts. Those 35 duplicates in 09-2026 must be removed by hand (or via
the new review/trash screen) — tell Oran. Tested classifier with simulated texts only.

## 2026-09-24 — Invoice review with a restorable trash

Oran: irrelevant files land in the invoice folders (private purchases, Sharviya's own outgoing
invoices copied to the business mailbox); wants to page through a month's invoices one by one,
delete with a button, and have a per-month trash with restore. Built `invoiceReviewService`
(Drive is the source of truth; trash = Drive folder פח/MM-YYYY/<mailbox> + `finance_invoice_trash`),
preview streamed via the API into an iframe blob, `InvoiceReviewSection` in FinancePage.
Scanner now treats `status='trashed'` as handled. He mentioned screenshots of odd entries but
none arrived in that message — ask again if needed. Not tested against Drive from the VM.
Verify after deploy: pick a month → preview renders → מחק moves the file (check Drive פח) →
פח lists it → שחזר brings it back → a rescan of that day does NOT re-upload the trashed file.

## 2026-09-22 — Decision: dedicated calling app, iPhone first (Phase 36, planned)

Browser calling on phones judged unusable. Plan written to PRD Phase 36: minimal Expo +
Twilio Voice RN SDK app (login, register, native CallKit incoming, call screen with
speaker/mute, outbound only via deep link from the CRM, abroad toggle). Oran has no Apple
Developer account yet — enrolling now (Individual, ~1–2 days). Team 4–10 → TestFlight, App
Store only if ProEvent customers need it. Next: create `~/Projects/proevent-dialer`, server
`pushCredentialSid` support, LeadCard deep link on iOS.


## 2026-09-22 — Contract / price-offer: leading zero, editable package cost lines, VAT basis

Built: `numVal` strips the "06" leading zero on every number input in both wizards; package
contract cost lines are free-text EditableCells (server renders `texts.packageCostLine` /
`packageExtraLine`, falls back to fixed lines for older contracts); package price and
extra-guest price have an excl./incl. VAT toggle in contract + price offer, amounts typed excl.
show both figures in the document. Labels renamed to מחיר החבילה / מחיר אורח נוסף.
Note: editing the number inside the free-text line does not change the totals — the totals
come from the wizard fields (same as the price offer already worked).

## 2026-09-22 (later) — First per-mailbox scan: 90 invoices, 0 saved — fixed

Oran's 1.7–31.8 scan over both mailboxes: 1630 scanned, 90 invoices, 0 saved, 79 failures.
59 were `דרייב: value too long for type character varying(20)` — `drive_folder` VARCHAR(20)
vs the new `MM-YYYY/<address>` value; the upload had succeeded before recordFile threw, so
those files ARE in Drive with no DB row and the emails are not marked scanned. Fix: column →
TEXT; uploadToDrive reuses a same-named file in the folder (no duplicates on rescan). Oran
should rerun the same range after deploy — it will record the existing files and mark the
emails. The other 20: link failures (Canva 403, PayPro, מי אביבים, payplus, morning, Railway
receipts 404/410, Airbnb/Grab) and personal receipts from the oranwv mailbox that the AI
classifies as supplier invoices (Anthropic, Airbnb, Grab, insurance threads, "וייס אורן") —
plus Sharviya's OWN morning invoices (חשבונית מס / קבלה 6068x - שרביה) despite the prompt.
Oran also asked for links to the failed emails → failures now carry gmailId/account and the
UI links "פתח מייל" + "הצג הכול". Still open: classification noise from the personal
mailbox (consider a per-mailbox sender allow/deny list or stricter prompt) — ask Oran.

## 2026-09-22 — Invoices filed per mailbox; accountant send asks which mailboxes

Oran: files from each mailbox go in their own Drive folder named by the address, under the
month folder (MM-YYYY/<address>); and when sending to the accountant with >1 mailbox, ask
whether to send from all mailboxes. Done in financeInvoiceScanner (ensureFolder per mailbox,
primary address resolved via getProfile → settings.finance_primary_email), accountantSendService
(listMonths returns mailboxes per month incl. legacy root files as the business mailbox;
sendToAccountant takes mailboxes 'all' | [addresses]), finance.js, index.js (mailboxes column),
FinancePage (confirm dialog; cancel = business mailbox only). Untested against Drive — after
deploy: run a scan for one day and check the new sub-folder appears; open the send panel.

## 2026-09-19 — שומר שבת per user + blocked users confirmed out of the briefings

Oran: a user blocked in the admin panel must not receive the WhatsApp sales briefings,
and he wants a "שומר שבת" option that stops those briefings on Friday and Saturday.

- **Blocked was already handled** — both recipient queries in `runSalesBriefings` carry
  `NOT COALESCE(blocked, false)` (same in productionBriefingService). Left as is and
  documented. NOTE for later: `services/reminderService.js` (24h lead reminder, task
  reminders, op reminders) does *not* filter blocked — Oran chose to keep the change
  scoped to the two sales briefings, so that stays open.
- **New `users.shabbat_mode`** (migration in server/index.js next to `abroad_mode`),
  carried through the admin GET/POST/PUT user routes, a sky-blue toggle under the
  "חסום" toggle in AdminPage + a "שומר שבת" badge in the user row.
- The skip is inside the two loops, before `alreadySent`, so **nothing is written to
  `sales_briefing_log`** for the skipped day — deliberate: no catch-up is owed and
  Sunday behaves normally. Weekday via `Intl` with `timeZone: 'Asia/Jerusalem'`
  (verified 17-20.9 incl. Friday 23:00 IL, which is still Friday there).
- Scope decision (Oran, explicit): only the sales morning/evening briefings. Production
  briefings, task reminders and operations reminders are untouched.

Verified: node --check on the three server files, esbuild on AdminPage.jsx, weekday
table across Thu-Sun. `vite build` still cannot run in the Claude VM (arm64 vs the Mac
node_modules).

## 2026-09-17 — Signed-contract message: bank block heading

Oran: the post-signature message to the client said "פרטי תשלום:" above the admin-panel bank
text; renamed to "פרטי חשבון לביצוע העברה:" (contracts.js, one line — same body is used for
both the email and the WhatsApp copy). The admin field's own label ("פרטי תשלום / חשבון
בנק") was left as-is; ask before renaming it.

## 2026-09-17 — "שלח לרואה חשבון" + invoice-scan gaps investigated

Built per Oran's spec: button under the invoice-scan card → choose MM-YYYY Drive folders →
enter accountant email → files emailed from the business Gmail as attachments (split into
≤18 MB emails), logged in `finance_accountant_sends`, last email remembered in settings.
Files: `services/accountantSendService.js`, routes in `finance.js`, `AccountantSendSection`
in FinancePage, table in index.js. Not run against Drive/Gmail from the Mac VM (network
blocked) — node --check + eslint only. After deploy verify: months list loads with counts;
a small month sends and arrives with attachments; history row appears.

Invoice-scan gaps (checked via the live API from Oran's Chrome): 25 attachment invoices
saved, 5 link invoices saved (Rivhit/GreenInvoice work), 16 link failures = Canva ×3 (403),
PayPro/Green-API ×2 (login page), מי אביבים ×3 (timeout), payplus (Cloudflare block — also
blocks a real browser), morning.co, + 5 noise rows (Re:/FW: on one Ezyphone invoice,
Paperless notice). Rivhit invoice 50741 of 5.7 is absent entirely — most likely never
scanned (oldest row is 8.7). Proposed, awaiting Oran: (1) "why didn't this invoice enter"
lookup + force-rescan; (2) "needs manual download" list with upload-to-Drive + "not an
invoice" dismiss. He has not yet fixed the SERVER_URL leading space in Railway; no extra
mailbox is connected yet.

## 2026-09-17 — Calling polish from Oran's phone testing

All phones of a lead (main + lead_contacts) now sit in the "טלפון" row with their own call
buttons, and they are added/removed inside the edit form. Mic re-acquire when Android suspends
the tab. AccessTokenExpired toasts fixed (4h tokens + silent refresh + errors only during a
live call).

Established with Oran that a browser cannot control speaker/earpiece or call volume on a phone
(Chrome Android reports no output selection; iOS Safari likewise) and cannot hold the mic in the
background. Decision pending: make "📲 דרך הנייד שלי" the default on phones, and/or build a small
dedicated dialer app (React Native + Twilio Voice SDK + FCM/CallKit push) that only does calls —
the CRM stays a web app. Oran has iPhone users on the team, so an Apple Developer account is the
long pole.

## 2026-09-16 (evening) — Speaker-separated transcripts, honest summaries, speaker button

Second test call: the transcript was fine, the summary called it a "test call" — Oran wants
the summary to describe the conversation as it was, and to know who said what. Done:
dual-channel WAV → two Whisper passes → `נציג:/לקוח:` lines (`services/callTranscript.js`);
summary prompt rewritten (describe, don't judge; score only real sales talk); 🔊 output picker
in the call bar (where the browser allows). Untested on a real call yet — next call will show.

## 2026-09-16 (later) — Costs panel + full transcripts (Phase 34)

First real call worked end-to-end (browser → mobile, recording, summary on the lead) but the
summary was poor. Oran thinks the transcript is fine and the problem is elsewhere — so the
full transcript is now stored (`calls.transcript`) and shown collapsed on the call interaction
for him to judge. Whisper got a domain prompt; the summarizer must not invent and scores
test calls 0. Twilio's recording copy is deleted after upload to Supabase.

Oran also asked for a costs panel for every paid service → ניהול → **עלויות** (`/costs`):
Twilio real billing via Usage Records (+ per-call estimate), OpenAI metered through the new
`services/openaiClient.js` wrapper (`ai_usage` table, per feature/model), hand-entered fixed
subscriptions, ₪ via editable rate. He estimates an average sales call at ~15 min
(≈ $1.15 per outbound browser call, ≈ $0.35 if an inbound call is answered in the browser).
Open: which Supabase plan he is on (storage budget for recordings); Twilio Usage Records
untested against the real account until the deploy runs.

## 2026-09-16 — In-app calling over Twilio (Phase 33)

Oran wanted click-to-call from the lead card over the internet showing an Israeli number,
inbound calls routed to the lead's owner (also abroad), every call recorded, and an AI
summary/insights per call. Decisions: Twilio (not Voicenter); number **03-382-3777** bought
(Local TLV, $5.50/mo, no address/bundle required — the Israeli local inventory showed
"Address Requirement: None"); inbound = owner mobile → owner browser → team queue → Hebrew
voicemail; summary + insights only, no full transcript stored. Account upgraded by Oran
(card + credit); 2FA moved off the Indonesian SIM to an authenticator app.

Built end-to-end (`server/services/twilioService.js`, `callAnalysis.js`, `routes/calls.js`,
`client/src/context/CallContext.jsx`, `components/CallBar.jsx`, `CallButtons` in LeadCard,
✈️ abroad toggle in the header). Setup is self-service on boot (API key + TwiML app + number
webhooks) — Oran only added `TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_PHONE_NUMBER` in
Railway. Handlers dry-run against a mocked DB (ring plan, step fallthrough, voicemail,
missed-call WhatsApp, outbound TwiML) — NOT yet tested with a real call.

Next: first real test after deploy (browser mic permission, inbound ring on mobile + browser,
recording → summary on the lead). Then: `call_queue_order` UI in admin users, per-rep call
analytics from `calls.analysis`, optional "השיחה מוקלטת" announcement.


## 2026-09-14 — ProEvent landing page live on the root domain + marketing kickoff

Oran's choices: root domain = landing page (logged-in browsers keep the app via the
`crm_app` cookie; any query string → app), demo form → lead in the CRM with source
`landing` + WhatsApp to admins, paid budget ₪500/month to start, nothing exists yet
(no Google Ads account, no social pages, no logo). Built `server/landing/` from the
design package (static render, responsive rules added, SEO head, JSON-LD, GA slot via
`GA_MEASUREMENT_ID`), `routes/public.js`, source `landing` everywhere. Marketing plan
written to the claude.ai Project doc `claude/proevent-marketing-plan.md`.

Logo package received the same day and applied (client/public/logo, landing nav/footer,
favicon, login page, top bar, PWA manifest, app title). Next for Oran: create GA4 +
Search Console (verify via the HTML tag — send me the IDs), Google Ads account, review the competitor names in the comparison
table (design default shows "Get Plany" / "iPlan" — his call whether to keep them public).
## 2026-09-14 — New website leads (FormSubmit) + extra-mailbox OAuth finally diagnosed

Oran rebuilt sharabiya.co.il; its forms now arrive from submissions@formsubmit.co with a
label/value body (שם / שם מלא, טלפון, פרטי הפנייה, תאריך "ספטמבר 14, 2026", זמן, קישור
לעמוד). Added `parseFormSubmit()` in gmailService (routed by sender + subject before the
old-site parsers); event_date + event_time now saved on new leads. Tested with simulated
bodies only (Gmail API unreachable from the Mac VM). The two test emails from 14/9 were
already consumed by the OLD popup/form parsers before this change — the resulting test
leads (if any) need deleting by hand; `processed_emails` will not re-parse them.

Extra-mailbox OAuth: after the Web client + proevent.co.il redirect URI were set up, the
remaining "invalid_request" was a LEADING SPACE in Railway's `SERVER_URL` (found by calling
/finance/gmail/connect-url from Oran's Chrome). Server now trims SERVER_URL and the
GOOGLE_WEB_* vars on boot (52a6b92); Oran also asked to fix the variable in Railway.
Production domain is https://www.proevent.co.il (not the railway.app URL).

## 2026-09-14 — Payment signals: trigger is the employee's marking, not customer messages

Oran: "זה לא צריך להיות על הודעה נכנסת 'העברתי מקדמה' — זה צריך להיות כשעובד מסמן
התקבלה מקדמה והסכום או התקבל תשלום והסכום." Rebuilt `services/paymentSignals.js`: no
message scan, no OpenAI. `PATCH /api/leads/:id` diffs `deposit_confirmed` /
`full_payment_confirmed` / stage→deposit and opens a signal (kind, amount, entered date,
"סומנה על ידי <עובד>") unless the lead already has enough receipt-type docs (deposit: 1;
full payment: 2 when a deposit was marked). Cron only closes signals whose receipt
appeared. Columns added: `kind`, `marked_by`. Banner/modal/badge copy now say "סומנה
כהתקבלה … ועדיין לא הופקה קבלה" / "🧾 N תשלומים בלי קבלה"; receipt prefill item text by
kind. Verified locally: mark → signal → no duplicate → receipt → done; full payment → 2nd
signal → 2nd receipt → done; marking when a receipt already exists → nothing.

## 2026-09-13 — Landing-page roadmap: assistant actions, smarter advisor, payments w/o document

Oran designed a ProEvent landing page in Claude Design (package
`design_handoff_proevent_landing`); it described the AI assistant and the deal advisor as
better than the real thing. Gap analysis against the code, then he chose: build the
assistant + advisor items and "payment reported, no document"; **do not touch** the
briefing, staff attendance, the WhatsApp bot, Instagram/Facebook webhooks, or the landing
page itself for now.

Shipped (one commit, details in PRD Phase 31):
- Assistant: 6 read tools (documents, worklist, KPIs, finance, event brief, employee
  activity), propose_task/note/fault → `ActionCard` confirm → `POST /api/chat/actions`;
  `[[file:ID]]` chips + "שלח בוואטסאפ" (`SendSheet`, `POST /api/chat/send`, new
  `services/waOutbound.js`). The old "read-only" prompt rule is gone.
- Advisor: `buildLeadContext` enriched; `contract_views` logged on the public signing GET;
  response adds evidence / suggested_task / suggest_meeting / deal_value; card buttons open
  `AddTaskModal` (new `initial` prop) and `ScheduleMeetingModal`; worklist ranking + pills.
- Payment signals: `services/paymentSignals.js` cron + `routes/paymentSignals.js` +
  `PaymentSignalsModal.jsx` + `PaymentSignalBanner` in LeadCard; `InvoiceModal` got an
  `initial` prop for the prefilled receipt.

Verification: the Claude cloud clone ran a throwaway Postgres 16; the server booted with
the new migrations, every tool/route was exercised (see PRD), scan tested with a mocked
OpenAI. Fresh-DB boot has pre-existing migration deadlocks (pending_documents, suppliers,
RSVP) — irrelevant in production where the tables exist. Not tested live: Green API sends
from the chat, real model output for the new prompts.

After deploy, check: (1) ask the assistant "תשלח לי את תעודת הכשרות" — a chip with a
WhatsApp button (needs a KB file that was uploaded after `stored_name` existed);
(2) "צור לי משימה מחר להתקשר ללוי" → card → אשר → task appears; (3) open a lead with a
sent contract → "נתח את הליד" → evidence bullets + "צור משימה" button; (4) tick "מקדמה
התקבלה" with an amount on a lead without a receipt → banner appears on reload + header badge.

Landing-page items still open (Oran's call, not scheduled): briefing insight line (no
LLM text), clock-in/out attendance, multi-turn bot, Instagram/Facebook Graph webhooks,
building the landing page with the demo form feeding a `landing` lead source.

## 2026-09-12 — Finance: "חבר תיבת מייל" button did nothing

Oran wants extra mailboxes scanned for invoices; the feature already existed end to end
(`buildConnectUrl` / `oauthCallbackHandler` / `finance_gmail_accounts`), but the button
called `window.open` after an `await`, which browsers silently block. Fix in
`FinancePage.connectMailbox`: open the popup synchronously, navigate it once the URL
arrives, fall back to same-tab redirect; callback page closes the popup or returns to
`/finance`; list refreshes on window focus. Pushed as 9fcd473. Not verifiable from the
Mac VM (arm64 node_modules) — after deploy: click the button, finish Google consent, the
new mailbox must appear as a blue chip. Second round: Google returned "Access blocked
… doesn't comply with OAuth 2.0 policy, Error 400 invalid_request" — `credentials.json` is
a Desktop client, which may only redirect to localhost. Added `webOauthClient()` using env
`GOOGLE_WEB_CLIENT_ID` / `GOOGLE_WEB_CLIENT_SECRET` (a Web application client whose
redirect URI is `${SERVER_URL}/api/finance/gmail/oauth/callback`); `authForToken` refreshes
through it. Waiting on Oran to create that client in Google Cloud Console and set the two
vars on Railway.

## 2026-09-12 — Production: full payment, אחראי הפקה, briefing, close reminders, badge

Oran's spec (answers to clarifying questions): full payment = same fields as the
deposit; amounts auto-filled from the signed contract incl. VAT only when empty; no
automatic stage move (the אחראי הפקה moves to "אירוע הסתיים והתקבל תשלום" by hand);
new field אחראי הפקה; close reminder every day from the day after the event until
closed, at 10:00, copy to managers; production briefing at 8:00 to production users +
admin/manager with: events this week + what's missing, past events not closed,
unconfirmed deposits/payments, today's open production tasks; badge "אירועים לא
מוכנים" for production + managers, 7 days, "not ready" = brief empty / checklist
incomplete / deposit unconfirmed / no אחראי הפקה.

Built: `services/eventReadiness.js` (shared queries), `services/productionBriefingService.js`
(reuses `sales_briefing_log` for dedupe, kinds production_morning /
event_close_reminder / event_close_reminder_mgr), `routes/production.js`,
`components/UnreadyEventsModal.jsx`, App.jsx badge, ProductionSection fields,
contracts.js auto-fill, index.js migration (4 lead columns). Could not run against
the DB from the Mac VM — node --check + esbuild parse only. After deploy verify:
(1) open a production lead → אחראי הפקה + full-payment fields save; (2)
`/api/production/briefing-preview?kind=morning` renders; (3) badge appears when an
event in the next 7 days has open items. Oran said more briefing items will follow.

## 2026-09-12 — Unmark (remove from calendar) + robust delete on לא סגרו

"איימי ורן חתונה" cancelled → moved to לא סגרו, but the red Google event stayed:
the lost-transition `deleteMeeting(stored id)` 404'd silently. Oran also expected a
second click on "סגור" to cancel. Added `unmarkEventDate` + `removeLeadEventsFromGoogle`
(delete stored id, then loop `findLeadEventOnGoogle` to catch stale/duplicate events),
`POST /calendar/leads/:id/unmark`, and a confirm popup in `CalendarSection`
(`pendingUnmark`) when the active button is clicked again. leads.js lost-transition
now calls `removeLeadEventsFromGoogle(lead, storedId)`. JSX parsed with esbuild in
the cloud; server files node --check. Events the CRM never created (no crmLeadId /
"ליד #" marker) can't be found — delete by hand in Google.

## 2026-09-12 — Calendar link self-heal (stale google_event_id)

Lead "אורי בלוך שבת חתן": CRM said סגור, Google showed yellow, "פתח ביומן Google"
→ "Could not find the requested event". The `calendar_events` row held a
google_event_id that was deleted on Google; the patch on "סגור" 404'd silently
after the DB row was already updated (DB-first by design).

Fix (`calendarService.js`): events now carry `extendedProperties.private.crmLeadId`.
On patch 404/410 `syncLeadToCalendar` searches ±1 day for a surviving event of the
lead (crmLeadId, then `ליד #<id>` marker in the description — regex with a
digit-boundary so #24 doesn't match #245), relinks + recolours it, else inserts a
new one, and writes the new id/html_link back. New `getLeadCalendarStatusVerified`
does an `events.get` and runs the same recovery; `GET /calendar/leads/:id/status`
uses it, so opening the lead card heals a stale link. Could not test against the
live DB/Google from the Mac VM (no env there) — syntax-checked only; verify on the
lead after Railway deploys (open the card, check colour + link).

## 2026-09-08 — Phone fixes round 2: settings user list + lead-card files

Reported from the phone: (1) הגדרות מערכת → ניהול משתמשים — rows with several
role pills lost the user's name entirely and the pills + ✏️/🗑 ran off the card;
(2) lead card (sales and production alike, same `FilesSection`) — file names sat
on top of the 🗑 button and ran off the screen.

Causes: (1) the name block was `min-w-0` with no basis, the pill group `shrink-0`
— so the pills won every pixel and the name collapsed to 0. (2) the file-name
`<button>` had `truncate block`, but a button never stretches to its parent, so
truncate never applied and the name spilled. Also four `flex-1` inputs in
AdminPage lacked `min-w-0` (an input keeps its intrinsic width) — the media-link
row and the Gmail/Drive rows overflowed too.

Fixes (phone only, `sm:` restores the original): user row `flex-wrap
sm:flex-nowrap`, name `flex-1 basis-24 min-w-0` so a short pill row stays on one
line and a long one wraps beneath the name; pill group `shrink sm:shrink-0
max-w-full`; inputs `min-w-0`; file name `block w-full wrap-break-word
sm:truncate` (break-word, not anywhere — keeps "60689.pdf" whole).

Verified headless at 360/390 on /admin and the card's files section: zero
overflow. Desktop 1280 pixel-identical on /admin; files section identical except
the pathological long name, which now truncates with … instead of overlapping 🗑.
Harness: mock API + Playwright measure script, rebuilt each round in the cloud
clone; the Mac's node_modules are macOS binaries so builds cannot run there.

## 2026-09-08 — Sales briefing rework, manager-scope fix, sales_manager role

Oran sent a phone screenshot of the morning WhatsApp briefing: the gpt-4o-mini opener
read oddly ("הזדמנות מדהימה לסגור 14 חוזים…") and the list ("חוזה נשלח וטרם נחתם" +
link) gave no way to know what to do. He wanted: when the contract / offer was sent,
when the last contact was and what it was.

Shipped (server/services/salesBriefingService.js):
- AI opener removed entirely — the briefing is now deterministic (`buildBriefingText`,
  exported so it can be rendered offline). Header = title · weekday+date · scope line ·
  three counts. No OpenAI import left in the file.
- Per lead: rep, event type/date (🔴 קרוב), sent date + "לפני N ימים", last contact
  (date · who/what · 70-char snippet), and a "who has the ball" flag
  (❗ הלקוח פנה אחרון / ⏳ הלקוח לא ענה כבר N ימים / 👉 אין קשר מתועד). Max 10 per tier,
  then "… ועוד N" linking to /sales-worklist. The data was already in `getWorklist`
  (contract_sent_at / offer_sent_at / last_contact) — the web worklist used it, the
  WhatsApp digest did not.
- **Gili bug:** the rep loop ran before the manager loop, so a user with both `sales`
  and `manager` got her own leads and was marked sent. Now admin/manager/sales_manager
  are handled first (one aggregate briefing) and excluded from the rep loop.
- New role `sales_manager` (מנהל מכירות): all-leads scope in getWorklist, the briefing,
  chat.js lead tools (`ALL_LEADS_SET`), `/api/sales` gate; Sales + Profits modes in the
  client; label/colour/checkbox in AdminPage. Kept OUT of `ROLE_PRIORITY` on purpose so
  it never lands in the legacy `role` column (CHECK constraint) — `roles[]` only.

Not verified: `vite build` cannot run in the Claude VM (arm64 Linux vs the Mac
node_modules); the client diffs are three one-line role checks. Railway builds on push.
PRD.md updated (roles table, briefing section with a sample message, Phase 27).

## 2026-09-08 — PRD brought back in sync with the code

The PRD had effectively stopped at 2026-05-02 and only received three later patches
(multi-recipient sends, the profit page, lead deep links). Everything built June-September
was undocumented. Audited bedrock -> PRD -> the actual source, and rewrote the gaps.

What was missing entirely: contracts + the public signing page, price offers, GreenInvoice
financial documents with the pending/approval flow, the finance module (reconciliation +
invoice email scan), operations (תפעול), suppliers, RSVP, the event brief, seating charts,
the management dashboard, the AI chat assistant + knowledge base, the AI sales agent, the
reworked analytics, voice notes, Drive, Meta WhatsApp and the WhatsApp auto-reply chatbot.

What was documented but **wrong**:
- **AI is OpenAI, not Claude.** The PRD listed `ANTHROPIC_API_KEY` and claude-haiku/sonnet
  models. Nothing in `server/` references Anthropic; it is gpt-4o-mini / gpt-4o / whisper-1
  on `OPENAI_API_KEY`. bedrock's ai-and-integrations.md said Claude too — also fixed.
- Roles: PRD said admin/sales/production; real is `role` (admin/manager/sales/production)
  **plus** `roles TEXT[]` adding operations/suppliers/rsvp/finance, plus `blocked`.
- Pipeline: 8 stages documented, 13 in the CHECK constraint.
- Navigation: documented as one fixed 2-row bar; it is actually 8 modes with per-mode tabs.
- Data model: 9 tables documented, 48 in the schema.
- Env vars: OPENAI_API_KEY, GREENINVOICE_*, META_RSVP_*, PUPPETEER_EXECUTABLE_PATH missing.

PRD.md went 850 -> ~1,610 lines. Every claim was verified against the source, not against
bedrock — bedrock's NOW.md was the map, the code was the truth.

**Note for next time:** the PRD drifts because feature sessions update NOW.md and skip it.
Treat "update PRD.md" as part of shipping, not as a separate documentation task.


## 2026-09-08 — LeadCard: mobile layout fixes

Reported from the phone with screenshots: on the lead card the "מחק ליד" button
sat on top of the title, and scrolling down the details/activity the content ran
off the right edge with a strange sideways scroll.

Root cause, same family as the profit-card bug: the card was built for desktop
width and never given a phone breakpoint. The header packed avatar + three
priority badges + delete/＋/× onto one non-wrapping row, squeezing the title
column to ~76px. Long unbroken strings (emails, the calendar ICS URLs we send in
WhatsApp) had nothing to break on, so they widened their container and the whole
`overflow-y-auto` body scrolled sideways.

Fix (client/src/components/LeadCard.jsx, mobile-only — every change is a bare
phone rule overridden at `sm:`, so desktop is untouched):
- header `flex-wrap sm:flex-nowrap`; the name group is `contents sm:flex` so on a
  phone its children (name, badges, avatar) join the header's own wrap row.
- priority badges become a horizontal row on their own line (`basis-full
  order-last`), the original vertical column from `sm:` up.
- delete button is icon-only on a phone (`🗑`), full "🗑 מחק ליד" from `sm:` up.
- avatar 10×10 on a phone, 12×12 from `sm:`.
- scroll body gets `overflow-x-hidden`; long values/messages get `wrap-anywhere`
  (+ `min-w-0` on flex children); timeline meta pills `flex-wrap`.
- WhatsApp tab bubble: `min-w-0` + `wrap-anywhere` so a long link wraps.

Verified headless against the built bundle at 360/390/430px, info + משימות +
וואטסאפ tabs: zero sideways scrollers, zero elements outside the viewport. Desktop
(1280px) checked before/after — first 400 element boxes identical except the
delete button (now slightly wider from its title/aria attrs) and the taller feed
from wrap-anywhere reflowing long test strings; no layout shift otherwise.

Note: a large unrelated PRD.md rewrite was already sitting uncommitted in the Mac
working tree (roles, modes, env-var docs) — left untouched, not committed here.

## 2026-09-08 — Lead links landed on the wrong page

Reported from the phone: the "פתח ליד ב-CRM" link in a Google Calendar event
(`/?lead=1025`) opened the רווחים page, not the lead. Historically it landed on
"other places" too — always whichever mode was open last.

Cause: `RootRedirect` in client/src/App.jsx bounces `/` to the last-used mode's
page from `crm_mode` in localStorage, ignoring the query string. `LeadsPage`
(which handles `?lead=`) is its child, so the redirect fired and dropped the
param whenever the last mode wasn't מכירות.

Fix: when `?lead=` is present, skip the redirect and switch the mode to מכירות.
Verified headless against the built bundle from רווחים/הפקה/ספקים/מכירות — all
land on `/` with the param consumed and mode = מכירות; the control case (no
`?lead`, mode רווחים) still redirects to /sales-performance as before.

Note: client/node_modules on the Mac holds macOS-arm64 binaries (rolldown), so
`npm run build` cannot run in the Linux VM that reaches the Mac — build checks
run in a throwaway cloud clone; the Mac's files are only edited, never rebuilt.

## 2026-09-07 — Profit page: summary cards overflowed on a phone

Reported from the phone with a screenshot: on the רווחים page the totals bled
outside their cards. Cause — three cards to a row on a 360px screen leaves ~100px
per card, and `text-2xl` is 27px here (index.css sets `html { font-size: 18px }`,
so every `text-*` is 1.125x what the Tailwind name suggests — worth remembering).
₪244,847 needs ~147px at that size.

Fix in client/src/pages/SalesPerformancePage.jsx: `grid-cols-2 sm:grid-cols-3`
with the count card `col-span-2 sm:col-span-1` — phone gets count on its own row,
the two money cards share the next (~160px each); `sm:` and up is byte-identical
to before. Amounts got `text-[clamp(1rem,5.7vw,1.5rem)]` + `whitespace-nowrap`,
cards got `overflow-hidden`. User approved the layout change from a preview.

Verified by rebuilding the client and rendering the card row headless at 360/390/
430px with 6- AND 7-figure sums (scrollWidth == clientWidth everywhere). Worth
reusing that trick: mock the markup against the built Tailwind CSS and measure,
rather than eyeballing. Note Tailwind v4 only emits arbitrary classes it finds in
the real source, so a mock must inline the font-size it wants to test.

Built from the phone with the Mac offline, in a cloud clone, so the fix sat
unpushed and the live site kept showing the old layout — the owner reported it
again the next day. Shipped 2026-09-08: patch applied on the Mac with `git am`,
pushed as 5be5b5b, Railway rebuilt, and the deployed CSS was confirmed to carry
the clamp rule.

**Lesson for cloud sessions:** the work is not done until it is on origin/main.
A cloud container cannot push (the GitHub token is ~/Projects/.claude-git-token
on the Mac) and has no network route to the Railway app, so it cannot verify a
deploy either. When the Mac is offline, say plainly that nothing will change on
the live site until it is back — and pick the work back up as soon as it is.

## 2026-09-05 — Send to several contact people (Cowork session)

First feature session run from Claude Cowork (cloud) against the linked Mac.
A lead can have more than one contact person (leads.phone/email + the extra
lead_contacts rows) — until now every send flow picked exactly ONE of them.

- Client: new `ContactCheckList` component in LeadCard.jsx replaces the radio
  groups and `<select>`s in all 6 send flows (ContractModal, PriceOfferModal,
  WhatsAppTab, TaskActionModal, MeetingActionModal, ScheduleMeetingModal) for
  BOTH phones and emails. Deliberately keeps the old state shape — the value is
  still a comma-separated STRING (`waPhone`, `emailTo`) — so not a single send
  call site needed changing. Renders only when the lead has >1 contact of that
  type; shows "יישלח ל-N נמענים" from two ticks up.
- Server WhatsApp: `parsePhoneList()` splits on commas BEFORE normalizePhone
  (which strips non-digits — a raw comma list would otherwise become one bogus
  number), dedupes; `/send` + `/send-file` loop it. File uploaded to Green API
  ONCE, `sendFileByUrl` per recipient. One `messages` row per recipient, so the
  timeline shows who got what. A single bad number is logged + skipped, the rest
  still send; only all-fail returns 500.
- Server email: `/leads/:id/email/send` accepts array or comma list for `to`,
  joins into one RFC 5322 To: header (Gmail buildRawEmail already handles it).
- Contracts: `whatsapp_phone` now holds a comma-separated list; extra email
  recipients live in `contract_data.fields.clientEmailExtra` (first address
  stays `fields.clientEmail` — that is what is PRINTED on the contract). On
  signing, the signed PDF goes back to ALL of them on the channel used.
- ⚠ Verified by `vite build` only (built in the cloud container — the Mac's
  node_modules hold darwin binaries that the Cowork Linux VM cannot load, so
  builds must run in the container or on the Mac itself). NOT tested against
  real Green API sends — user should send one contract to two contacts and
  check both receive it and two rows appear in the timeline.

## 2026-09-04 — Cowork cloud session linked (infra)

- Claude Cowork (cloud session) is now linked to this Mac with folders CRM,
  sharabiya-website, wiwi-personal-assistant and ~/bedrock connected.
- bedrock vault + agent config (.claude/, .cursor/, AGENTS.md,
  .agent-project.yaml) added to git — docs now sync across devices/sessions.
- Protocol for every session (any device): git pull + read STATUS/PROJECT/NOW
  at start; update Memory/Work + PRD.md, commit + push at end.
- Voice recording feature (38860a7) found already committed+pushed by a local
  session; working tree is clean apart from docs.

## 2026-08-27 — AI sales agent (`729870d`, pushed)

Draft-only AI sales assistant. Files: server/services/salesAdvisor.js (worklist
ranking + analyzeLead + lossInsights), salesBriefingService.js (WhatsApp cron),
sales.js routes, client SalesWorklistPage.jsx + DealAdvisor in LeadCard.
- Worklist ranking is RULE-BASED (no per-lead AI): tier1 contract-sent-unsigned
  > tier2 offer-sent > tier3 urgent/hot; near-event (≤14d) boosted. getWorklist
  scopes sales→own assigned, manager/admin→all (rep-tagged).
- Per-lead advice = gpt-4o-mini JSON (temperature/headline/summary/next_action/
  draft_message), cached in lead_ai_advice; DealAdvisor card in lead info tab;
  "השתמש בטיוטה" pushes draft to WhatsApp composer via draftSeed prop.
- WhatsApp day-opener (morning) + daily-summary (evening) to reps (own) +
  managers (aggregate), once/day via sales_briefing_log; hours from settings
  sales_briefing_morning_hour/evening_hour (default 8/18 Asia/Jerusalem),
  sales_briefing_enabled. Cron every 15min in index.js.
- New tables: lead_ai_advice, sales_briefing_log. 'AI מכירות' tab (💡) in sales
  + management modes → /sales-worklist. loss-insights tab in that page.
- NOT built: auto-drafted cold follow-ups (option 3), AdminPage UI for briefing
  hours. All draft-only — never auto-sends to customers.


## 2026-08-13 — Analytics: closings by close-date (`9c0db2f`, pushed)

overview.closed/lost were cohort (leads created in period, current stage) → a
lead signed in Aug but created earlier showed on Profit page but not Analytics
Aug. Now event-based, mirroring sales.js fetchClosedEvents CLOSED_CTE (signed_at
else '← התקבלה מקדמה' note): closed = close_date in period, lost = '← אבוד'
note date in period, total = created in period, active = period inflow still
open (server-computed field, client reads overview.active directly). byMonth
purple = closings by close_date via generate_series spine. bySource kept cohort
by design (source-quality, not monthly output). ⚠ Analytics "closed" now = the
Profit page count for the same window.

## 2026-08-13 — Analytics rework (`71b8675`, pushed)

server/routes/analytics.js GET /overview + client/src/pages/AnalyticsPage.jsx:
- KPI cards: total received / closed / not-closed / still-active
  (=total−closed−lost) / close% / drop%. Removed new + in-process cards.
- New `activity` object = distinct-lead sales funnel: offers_sent
  (price_offers.created_at), contracts_sent (contracts.created_at),
  contracts_signed (contracts.status='signed' + signed_at) — all range-filtered
  on each table's own date. Client "פעילות" card renders 3-step funnel + conv%.
- byStage query REMOVED; bySource now returns closed/offers/contracts (distinct
  leads via LEFT JOIN DISTINCT lead_id subqueries) instead of progressed/paid.
- byMonth unchanged (fixed 6mo) + hover tooltip (total/closed).
- "closed" everywhere = stage IN (deposit,production,completed); signed≈deposit
  per user. No stage-history table exists — funnel uses price_offers/contracts
  tables, NOT stage parsing.


## 2026-08-08 — Gmail lead-intake fixes (pushed to main)

Diagnosed via prod DB (Railway CLI, project welcoming-fulfillment / service CRM;
DATABASE_URL = Supabase pooler). Call Event leads intermittently missing had
THREE causes in server/services/gmailService.js:
- `is:unread` in the poll query → any email read before the 10-min poll was
  never fetched. Fixed (`45bcb62`): scan all mail in 7-day window + pagination.
- catch block marked emails `processed_emails` even on error → permanent silent
  drop. Fixed (`0d1ce93`): don't mark on error, retry next poll.
- lost-lead inquiries were invisible → now reopen lost→new with a note (`45bcb62`).
⚠ Two example emails (אלמוג 849, נורית 883) are stuck in processed_emails from
the old error-mark bug; both leads already exist. נורית (883) still lost — a
manual reopen was BLOCKED by auto-mode (direct prod mutation); left to user.
Note: Railway CLI works locally; prod DB reachable read-only via saved
DATABASE_URL for diagnosis. Direct prod writes are blocked by auto-mode.


## Latest session (2026-08-01) — all pushed to main

- **Sales profit page** (`bcd8dc2`): /sales-performance ("רווחים" tab in
  sales + management modes; API /api/sales guarded admin/manager/sales —
  all salespeople see ALL closed events per user's choice). Close month =
  MIN(contracts.signed_at) per lead, fallback = deposit stage-change note in
  lead_interactions (no stage-history table exists — flagged gap). Amount =
  latest-signed contract calculated.subtotal (pre-VAT). New event_costs table
  (lead_id UNIQUE, lines JSONB [{id,label,amount}]); PUT /sales/costs/:leadId,
  POST /sales/costs/:leadId/generate = gpt-4o-mini JSON-mode over
  ai_knowledge_files.content_text (cost-model doc) + contract data. Profit =
  subtotal − Σlines. Commissions computed manually from this (no % automation).
- **KB files now viewable** (`bcd8dc2`): ai_knowledge_files.stored_name; POST
  uploads original to crm-files bucket; GET /:id/url signed link; AdminPage
  filename clickable; old rows show "העלה מחדש" hint. ⚠ User must RE-UPLOAD
  the cost-model PDF once (original was never stored before).
- **Profit page refinements** (`d63c1fb`): רווחים is a top-dropdown MODE (not
  bottom tabs); cost lines have editable `basis` ("100 אורחים × 140 ₪");
  generation moved to services/eventCostService.js and runs automatically on
  contract signing with onlyIfEmpty (hand edits never overwritten).
- **Structured cost lines** (`95332cc`): AI arithmetic was wrong (7×500=1500)
  → lines now carry qty + unit_price; SERVER multiplies (normalizeLine, used
  by AI generation AND manual PUT); amount locked/computed in UI when both
  present. POST /sales/costs/generate-missing?year&month + amber banner
  backfills months closed before the signing hook existed.
- **Close-month fix + save hardening** (`157f8a6`, user-verified working):
  deposit fallback LIKE anchored to note END ('%← התקבלה מקדמה') — was also
  matching deposit→production moves, misattributing close month. Cost-save
  endpoint hardened (body validation, full server-side error logging);
  client alerts now include the underlying HTTP error.

## Previous session (2026-07-26..28) — all pushed to main

- **Supplier card from brief/lead chips** (`5da57d8`, `6ed9573`): chip name
  opens SupplierCard overlay (X returns to origin); phone is a tel: link;
  link-styled. SupplierCard self-fetches categories when prop absent.
- **Deposit form fixes** (`827ed1e`): PATCH /leads/:id coerces ''→NULL for
  typed cols; deposit date uses PickerDateInput; event-brief auto values read
  correct contract_data paths (fields.*/calculated.* — chef/bar/guests/balance
  were always empty) + prefer signed contract; production balance = live
  contract_total − received deposit, override still wins.
- **Contract deposit-line + numbering** (`780ff2e`): depositAmt/Pct/AmtVat
  label overrides now honored in PDF+signing page; hierarchical clause
  numbering 1-6 + 3.x/5.x/6.x in preview/signing/PDF, he+en.
- **Hebrew entry on import** (`34deb91`): importing from an English
  contract/offer keeps Hebrew default texts/includes, reverts row labels via
  DEFAULT_ROWS map; only data imported. EN applied at preview as designed.
- **Contract download button** (`8ba136d`): download:true on POST contracts →
  inline PDF streamed back + record/file saved; preview footer הורדה button;
  stage not advanced.

## Previous session (2026-07-25) — all pushed to main

- **WA chatbot stage guard** (`e53c089`): auto-replies (greeting+followup+AI
  extraction) only while lead stage ∈ ('new','new_no_answer').
- **Lead search** (`57e4877`): also matches lead_contacts (extra phones/emails
  + labels, with 972 normalization), ranked ~55.
- **Signed contract via WhatsApp** (`0b985d6`): contracts.sent_via +
  whatsapp_phone persisted at creation; after signing, WA-sent contracts get
  the signed PDF with the full email body (incl. contract_email_bank payment
  details) as caption via Green API sendFileByUrl, logged to messages.
  Pre-existing contracts keep old no-email fallback.
- **Event brief supplier rows** (`e970254`): 'ספקי האירוע' section in
  EventBriefModal — rows מלצרים/ברמנים/קייטרינג(קייטרינג\שף)/מאבטח(שומרים)/
  מארחת(new 'מארחות' category, seeded) + 'הוסף ספק אחר' (all suppliers,
  search+category filter). Multi-select SupplierPickerModal; selections
  stored as snapshots in brief data.categorySuppliers. Free-text section kept.

## Previous session (2026-07-15/16) — bug fixes, all pushed to main

- **AI KB media 404 fixed** (`8b5faea`): private `crm-files` bucket → serve
  knowledge media via signed URLs at read time (chat + admin routes); delete
  now also removes the stored object.
- **Contract/offer fixes** (`271e2b2`): chef/bar menu popup text now anchored
  to its bullet by content match instead of fixed index (5 render sites — was
  landing on אבטחה/צוות נקיון after import-from-offer); postponement date now
  editable in preview (`cancellationDateLabel`); customer signing page now
  fully English for English contracts.
- **Approval deep link** (`7d3c91a`): manager WhatsApp "מסמך פיננסי ממתין
  לאישורך" now includes `/?pendingDocs=1` which auto-opens the approvals modal.
- **Calendar** (`d309019`, `9224026`): Israeli holidays as green chips —
  API fetch of Google's public holiday calendar didn't work in prod, so
  holidays now import at startup from server/data/holidays.json (built from
  user's ICS export, 2025-2031, Jewish/Israeli only, Hebrew names; rebuild
  script pattern: filter by DESCRIPTION 'Public holiday'/'Observance' +
  translate). + button → Google-style add-event dialog, manual events written
  to real GCal with crmManual extendedProperty, rendered brown, deletable;
  month-nav chevrons were bidi-mirrored by RTL → glyphs swapped.
- ⚠ No local Node on this machine — changes reviewed statically only; user
  should verify after Railway deploy: import-from-offer contract → menus on
  right bullets in preview/signing page/signed PDF; edit postpone date;
  package price-offer PDF; English contract signing page.

## Current focus

New **כספים (Finance) module** — built and deployed across July 2026 sessions.
Mode/tab "כספים" (roles: admin/manager + new assignable `finance` role).

1. **Reconciliation** (`server/services/financeReconcile.js`, `/api/finance/*`,
   `FinancePage.jsx`) — as of 2026-07-19 fully verified on the user's REAL files:
   - Bank PDF parsers: transfers list ("רשימת ההעברות", tab rows with ₪ + payee)
     AND checking-account statement ("יתרה ותנועות בעו"ש", signed amounts,
     expenses = negatives only). Some bank exports are IMAGE-based (32KB, no
     text layer) → explicit warning; user must download the full report.
     Debug tool: `server/scripts/debugBankPdf.js <pdf>`.
   - Payee enrichment: when both bank reports uploaded, checking transfers get
     the payee name from the transfers list (amount + ±4d match, deduped).
   - Rows display labeled מוטב/בית עסק; separate upload slots for karteset
     (multi-month, merged) vs expense files; CAL/MAX summary rows skipped;
     dd-mm-yyyy dates supported; card-charge rows in DEFAULT_EXCLUSIONS.
   - **Saved periods** (finance_periods): each reconciliation round is a
     workspace (chips bar, create/delete, per-period item scoping via
     (period_id, fingerprint) unique); per-source tabs (בנק/כאל/מקס); re-upload
     of the accountant's UPDATED karteset auto-resolves items now covered
     (status 'נסגר אוטומטית — נמצא בכרטסת המעודכנת', source-scoped).
   - Node.js now installed on the user's Mac (brew) — local build/tests work:
     `npx vite build`, `node server/scripts/testReconcile.js`.
2. **Invoice email scan** (`server/services/financeInvoiceScanner.js`): scans
   business Gmail + extra OAuth-connected mailboxes; keyword prefilter → OpenAI
   gpt-4o-mini JSON-mode confirms supplier invoices (user chose OpenAI — same
   provider/key as the chat); downloads attachments + body links; files into
   Drive by email date — target folder configurable in AdminPage ("תיקיית
   חשבוניות בדרייב", settings finance_drive_root_link/_id; fallback:
   auto-created "חשבוניות") with MM-YYYY month subfolders; daily auto-scan
   (20:00 server) + manual presets. Tables: finance_gmail_accounts /
   finance_scanned_emails / finance_invoice_files.

## Blockers — one-time user setup for invoice scan (NOT yet done as of 2026-07-13)

1. Re-auth Google token with `drive.file` scope: `node server/scripts/googleAuth.js`
   → update `GOOGLE_TOKEN_B64` on Railway (current token is drive.readonly!).
2. Add redirect URI in Google Cloud Console:
   `https://www.proevent.co.il/api/finance/gmail/oauth/callback`.
   (OPENAI_API_KEY already configured — AI classification works out of the box.)

## Also shipped this period (all deployed)

- Analytics: instagram source split (CTA detection + backfill), date-range +
  progressed/paid quality metrics, label tweaks.
- Contracts: per-price VAT incl/excl entry (rows + extra-guest, contract+offer);
  free-text lines in preview (event + costs sections, all 3 render surfaces);
  payment-terms rewritten to גמר חשבון block (security + reserve cheques, all
  editable); row add/delete step-desync fixes; paymentExtras now in PDF.
- Financial docs: default item "אירוע"; client name/phone/email editable with
  override-through-approval (taxId precedence bug fixed).
- AI KB: media (images/videos) the assistant can show via [[media:ID]] tags.
- WhatsApp: Green API outage playbook verified (bulkImport.js for >24h gaps).

## Next recommended actions

1. User completes the 3 invoice-scan setup steps, then tests a manual scan.
2. Verify reconciliation engine vs prototype output (`node server/scripts/testReconcile.js`).
3. Consider: VAT option for package fields (deferred by choice).

## Context to load first

- Memory/PROJECT.md, server/routes/finance.js, server/services/financeReconcile.js,
  server/services/financeInvoiceScanner.js, client/src/pages/FinancePage.jsx
