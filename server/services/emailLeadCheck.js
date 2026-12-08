// Phase 163 — the daily AI pass over the mailbox + the one-time Call Event restore.
//
// The 10-minute poll (gmailService.pollGmail) only knows fixed formats: Call Event, the website
// forms, Telekol, Vonage. Once an hour (Phase 230; it was once a day at 07:00, so an inquiry of
// the morning waited until the next day) this service goes over every incoming email of the last
// two days and asks: is there a customer inquiry here that is not in the CRM?
//   • an email of a known source whose lead is missing  → opened with the usual parser (no AI)
//   • any other email → gpt-4o-mini decides whether it is a new inquiry (free text included) and
//     pulls the details; a lead is opened only when no lead has that phone / email already.
// Every email is checked once (email_ai_checks), so the cost follows the number of emails, not
// the number of runs: a day costs a fraction of a cent.
//
// A lead that already exists is never opened again and is not touched.
const { google } = require('googleapis');
const pool = require('../db/pool');
const { openai } = require('./openaiClient');
const { biz } = require('./businessProfile');
const { normalizePhone: toE164, findLeadByPhone } = require('../utils/phoneUtils');
const gm = require('./gmailService');
const arrivals = require('./leadArrivals');

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS email_ai_checks (
    gmail_id   TEXT PRIMARY KEY,
    checked_at TIMESTAMPTZ DEFAULT NOW(),
    email_at   TIMESTAMPTZ,
    from_addr  TEXT,
    subject    TEXT,
    verdict    TEXT,   -- lead_created | lead_exists | not_lead | no_contact | skipped | error
    lead_id    INT REFERENCES leads(id) ON DELETE SET NULL,
    result     JSONB
  );
  CREATE INDEX IF NOT EXISTS idx_email_ai_checks_time ON email_ai_checks(checked_at DESC);
`;

const LAST_DAY_KEY = 'email_ai_check_last_day';
const RESTORE_KEY  = 'callevent_restore_nov2026';
const MIN_CONFIDENCE = 0.7;
const FIRST_RUN_DAYS = 30;          // the first run ever looks a month back
const DAILY_LOOKBACK_HOURS = 48;    // overlaps yesterday's run; each email is still checked once

const israelDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const israelHour = () => parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hour12: false })
  .formatToParts(new Date()).find(p => p.type === 'hour').value, 10) % 24;

const header = (msg, name) => (msg.payload?.headers || []).find(h => h.name.toLowerCase() === name.toLowerCase())?.value || '';
const addressOf = (from) => gm.cleanEmail((String(from).match(/<([^>]+)>/) || [])[1] || from);

// An Israeli phone as the CRM keeps it (05x…), or null when what the AI returned is not a phone.
function cleanPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 13) return null;
  if (digits.startsWith('972') && digits.length === 12) return '0' + digits.slice(3);
  return digits;
}

async function listMessages(gmail, q) {
  const out = [];
  let pageToken = null;
  do {
    const res = await gmail.users.messages.list({ userId: 'me', q, maxResults: 100, ...(pageToken ? { pageToken } : {}) });
    out.push(...(res.data.messages || []));
    pageToken = res.data.nextPageToken || null;
  } while (pageToken);
  return out;
}

async function findExistingLead(phone, email) {
  if (phone) {
    const id = await findLeadByPhone(pool, toE164(phone));
    if (id) return id;
  }
  if (email) {
    const { rows } = await pool.query('SELECT id FROM leads WHERE LOWER(email) = $1 ORDER BY id LIMIT 1', [email]);
    if (rows[0]) return rows[0].id;
    const c = await pool.query(`SELECT lead_id FROM lead_contacts WHERE type = 'email' AND LOWER(value) = $1 ORDER BY id LIMIT 1`, [email])
      .catch(() => ({ rows: [] }));
    if (c.rows[0]) return c.rows[0].lead_id;
  }
  return null;
}

async function classify({ from, subject, date, body }, maxTokens = 900) {
  const b = biz();
  const completion = await openai('email-lead-check').chat.completions.create({
    model: 'gpt-4o-mini',
    max_tokens: maxTokens,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content:
`אתה עובר על תיבת המייל של "${b.name}" (${b.kind}). לכל מייל החלט אם זו פנייה חדשה של לקוח פוטנציאלי: מישהו שמתעניין בקיום אירוע, מבקש הצעת מחיר, שואל על תאריך פנוי, על מחירים או על סיור במקום. גם אם נכתב בשפה חופשית, בכל שפה, וגם אם הפנייה הועברה דרך אתר או פלטפורמת לידים.
לא ליד: ספק או נותן שירות שמציע את עצמו, פרסומת או ניוזלטר, חשבונית / קבלה / הודעת תשלום, התראה אוטומטית של מערכת, מועמד לעבודה, הודעה של לקוח קיים על אירוע שכבר נסגר, ספאם, מייל שנשלח מהעסק עצמו.
החזר JSON בלבד:
{"is_lead": boolean, "confidence": מספר בין 0 ל-1, "reason": "נימוק קצר", "sender_is_customer": boolean (האם כתובת השולח היא של הלקוח עצמו, ולא של מערכת / אתר / פלטפורמה), "name": שם הלקוח, "phone": טלפון, "email": המייל של הלקוח אם מופיע בגוף המייל, "event_type": סוג האירוע, "event_date": "YYYY-MM-DD" רק אם נכתב תאריך מלא, "event_date_text": התאריך כפי שנכתב, "guest_count": כמות מוזמנים כטקסט, "budget": תקציב כטקסט, "summary": "משפט או שניים בעברית: מה הלקוח מבקש"}
טלפון אחד בלבד (עדיף נייד). כל שדה קצר: event_date_text עד 60 תווים, summary עד 30 מילים. null לכל שדה שלא הופיע. אל תמציא פרטים. התאריך היום: ${israelDay()}.` },
      { role: 'user', content: `מאת: ${from}\nנושא: ${subject}\nתאריך: ${date}\n\n${body}` },
    ],
  });
  // Phase 233: a detailed inquiry (many dates, long request) gave an answer longer than the old
  // 350-token limit; the JSON was cut, could not be read, and the email failed again every hour.
  try {
    return JSON.parse(completion.choices[0].message.content || '{}');
  } catch (err) {
    if (maxTokens >= 2500) throw new Error(`AI answer is not valid JSON (${completion.choices[0].finish_reason})`);
    return classify({ from, subject, date, body }, 2500);
  }
}

async function record(msgId, emailTs, from, subject, verdict, leadId, result) {
  await pool.query(
    `INSERT INTO email_ai_checks (gmail_id, email_at, from_addr, subject, verdict, lead_id, result)
     VALUES ($1, ${emailTs ? `to_timestamp(${Math.floor(emailTs / 1000)})` : 'NULL'}, $2, $3, $4, $5, $6)
     ON CONFLICT (gmail_id) DO NOTHING`,
    [msgId, String(from).slice(0, 300), String(subject).slice(0, 300), verdict, leadId || null, result ? JSON.stringify(result) : null]
  );
}

// One email → a verdict. Exported for tests.
async function checkMessage(full, ownAddress) {
  const emailTs = full.internalDate ? Number(full.internalDate) : null;
  const from = header(full, 'From');
  const subject = header(full, 'Subject');
  const labels = full.labelIds || [];
  const fromAddr = addressOf(from);
  const done = (verdict, leadId, result) => record(full.id, emailTs, from, subject, verdict, leadId, result).then(() => ({ verdict, leadId: leadId || null }));

  if (labels.includes('SENT') || labels.includes('DRAFT') || labels.includes('SPAM') || labels.includes('TRASH')) return done('skipped', null, { why: 'not incoming' });
  if (fromAddr && ownAddress && fromAddr === ownAddress) return done('skipped', null, { why: 'own address' });

  const body = gm.extractBody(full.payload || {}).replace(/[​-‏ ]+/g, ' ').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  // 1. A known source: the poll should have opened it. If its lead is missing, open it the usual way.
  const known = gm.parseKnownSource(from, subject, body);
  if (known) {
    const phone = known.phone ? gm.normalizePhone(known.phone) : null;
    const email = gm.cleanEmail(known.email);
    if (!phone && !email) return done('no_contact', null, { source: known.source });
    const existing = await findExistingLead(phone, email);
    if (existing) {
      // already recorded by the poll when it handled this email; this covers older emails
      await arrivals.recordArrival({ gmailId: full.id, source: known.source, ts: emailTs, name: known.name, phone, email, leadId: existing })
        .catch(err => console.error('[Arrivals] record failed:', err.message));
      return done('lead_exists', existing, { source: known.source });
    }
    const r = await gm.upsertLead(known, full.id, emailTs);
    return done(r?.created ? 'lead_created' : 'lead_exists', r?.leadId, { source: known.source, by: 'parser' });
  }

  // 2. A reply inside a conversation is not a first inquiry.
  if (header(full, 'In-Reply-To')) return done('skipped', null, { why: 'reply in a thread' });
  if (!body && !subject) return done('skipped', null, { why: 'empty' });

  // 3. Everything else: the AI decides.
  const ai = await classify({ from, subject, date: emailTs ? new Date(emailTs).toISOString() : '', body: body.slice(0, 3500) });
  const confidence = Number(ai.confidence) || 0;
  if (!ai.is_lead || confidence < MIN_CONFIDENCE) return done('not_lead', null, ai);

  const phone = cleanPhone(ai.phone);
  const email = gm.cleanEmail(ai.email) || (ai.sender_is_customer ? fromAddr : null);
  if (!phone && !email) return done('no_contact', null, ai);

  const existing = await findExistingLead(phone, email);
  const arrived = (leadId) => arrivals.recordArrival({ gmailId: full.id, source: 'email', ts: emailTs, name: ai.name, phone, email, leadId })
    .catch(err => console.error('[Arrivals] record failed:', err.message));
  if (existing) { await arrived(existing); return done('lead_exists', existing, ai); }

  const str = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
  const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(ai.event_date || '') && !isNaN(Date.parse(ai.event_date)) ? ai.event_date : null;
  const tsExpr = emailTs ? `to_timestamp(${Math.floor(emailTs / 1000)})` : 'NOW()';
  const name = str(ai.name, 250) || (fromAddr ? fromAddr.split('@')[0] : 'פנייה במייל');
  const { rows } = await pool.query(
    `INSERT INTO leads (source, stage, name, event_name, phone, email, event_date, event_date_text, event_type, guest_count, budget, notes, created_at)
     VALUES ('email', 'new', $1, $1, $2, $3, $4, $5, $6, $7, $8, $9, ${tsExpr}) RETURNING id`,
    [name, phone, email, eventDate, str(ai.event_date_text, 200), str(ai.event_type, 100), str(ai.guest_count, 50), str(ai.budget, 100), str(ai.summary, 2000)]
  );
  const leadId = rows[0].id;
  await pool.query(
    `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, is_read, created_at)
     VALUES ($1, 'email', 'inbound', $2, NULL, false, ${tsExpr})`,
    [leadId, `[נמצא בבדיקת המייל] ${subject ? `נושא: ${subject}\n` : ''}${body.slice(0, 2000)}`]
  );
  await arrived(leadId);
  return done('lead_created', leadId, ai);
}

async function runEmailLeadCheck({ lookbackHours = DAILY_LOOKBACK_HOURS, max = 800 } = {}) {
  const gmail = google.gmail({ version: 'v1', auth: gm.getAuth() });
  const own = gm.cleanEmail((await gmail.users.getProfile({ userId: 'me' })).data.emailAddress);
  const since = Math.floor((Date.now() - lookbackHours * 3600 * 1000) / 1000);
  const messages = (await listMessages(gmail, `after:${since} -in:sent -in:drafts -in:chats`)).slice(0, max);
  const summary = { scanned: 0, lead_created: 0, lead_exists: 0, not_lead: 0, no_contact: 0, skipped: 0, error: 0, errors: [] };

  for (const msg of messages) {
    try {
      const seen = await pool.query('SELECT 1 FROM email_ai_checks WHERE gmail_id = $1', [msg.id]);
      if (seen.rows.length) continue;
      const full = await gmail.users.messages.get({ userId: 'me', id: msg.id, format: 'full' });
      const r = await checkMessage(full.data, own);
      summary.scanned++;
      summary[r.verdict] = (summary[r.verdict] || 0) + 1;
    } catch (err) {
      summary.error++;   // not recorded: the email is tried again on the next run
      if (summary.errors.length < 5) summary.errors.push({ gmail_id: msg.id, error: String(err.message).slice(0, 200) });
      console.error(`[EmailCheck] message ${msg.id}:`, err.message);
    }
  }
  console.log('[EmailCheck] done:', JSON.stringify(summary));
  // the last run's result is kept where an admin can read it (GET /api/admin/settings)
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ('email_ai_check_last_run', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [JSON.stringify({ at: new Date().toISOString(), ...summary })]).catch(() => {});
  return summary;
}

// Every 15 minutes: the first time ever, and then once in every clock hour (Israel time). The
// settings key keeps its old name; its value is now "YYYY-MM-DD HH" (a value of the daily
// version, a bare date, simply differs from the current hour, so the first tick after the update runs).
let running = false;   // a long run (the first, month-back one) is never joined by the next hour's
async function tick() {
  if (running) return;
  running = true;
  try {
    const day = `${israelDay()} ${String(israelHour()).padStart(2, '0')}`;
    const { rows } = await pool.query('SELECT value FROM settings WHERE key = $1', [LAST_DAY_KEY]);
    const first = !rows.length;
    if (!first && rows[0].value === day) return;
    // claim the hour before running, so two processes never run it together
    const claim = await pool.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW() WHERE settings.value IS DISTINCT FROM EXCLUDED.value
       RETURNING key`, [LAST_DAY_KEY, day]);
    if (!claim.rows.length) return;
    try {
      await runEmailLeadCheck({ lookbackHours: first ? FIRST_RUN_DAYS * 24 : DAILY_LOOKBACK_HOURS });
    } catch (err) {
      console.error('[EmailCheck] run failed:', err.message);
      if (first) await pool.query('DELETE FROM settings WHERE key = $1', [LAST_DAY_KEY]).catch(() => {});   // the month-back run starts over
    }
  } catch (err) {
    console.error('[EmailCheck] tick error:', err.message);
  } finally {
    running = false;
  }
}

// One time (Oran, 1.12.2026): Call Event inquiries since 1.11.2026 that were swallowed into an
// unrelated lead (the placeholder-email match) become leads of their own. An inquiry whose phone
// already belongs to a lead is a duplicate and is left alone.
async function restoreSwallowedCallEvent() {
  const claim = await pool.query(
    `INSERT INTO settings (key, value) VALUES ($1, 'running') ON CONFLICT (key) DO NOTHING RETURNING key`, [RESTORE_KEY]);
  if (!claim.rows.length) return null;
  try {
    const gmail = google.gmail({ version: 'v1', auth: gm.getAuth() });
    const since = Math.floor(Date.UTC(2026, 9, 31, 22, 0, 0) / 1000);   // 1.11.2026 00:00 Israel time
    const ids = await listMessages(gmail, `from:hafakot.co.il after:${since}`);
    const mails = [];
    for (const m of ids) mails.push((await gmail.users.messages.get({ userId: 'me', id: m.id, format: 'full' })).data);
    mails.sort((a, b) => Number(a.internalDate) - Number(b.internalDate));

    const out = { emails: mails.length, restored: [], duplicates: 0, unreadable: 0 };
    for (const full of mails) {
      const body = gm.extractBody(full.payload || {});
      const parsed = gm.parseKnownSource(header(full, 'From'), header(full, 'Subject'), body);
      const phone = parsed?.phone ? gm.normalizePhone(parsed.phone) : null;
      if (!parsed || parsed.source !== 'call_event' || !phone || !toE164(phone)) { out.unreadable++; continue; }
      if (await findLeadByPhone(pool, toE164(phone))) { out.duplicates++; continue; }

      const sec = Math.floor(Number(full.internalDate) / 1000);
      const { rows } = await pool.query(
        `INSERT INTO leads (source, stage, name, event_name, phone, email, event_date, event_type, guest_count, budget, notes, created_at)
         VALUES ('call_event', 'new', $1, $1, $2, $3, $4, $5, $6, $7, $8, to_timestamp($9::double precision)) RETURNING id, event_date`,
        [parsed.name, phone, gm.cleanEmail(parsed.email), parsed.event_date || null, parsed.event_type, parsed.guest_count, parsed.budget, parsed.notes, sec]
      );
      const leadId = rows[0].id;
      // the line that was written into the wrong lead moves to its own lead
      const moved = await pool.query(
        `UPDATE lead_interactions SET lead_id = $1, is_read = false
         WHERE id = (SELECT li.id FROM lead_interactions li JOIN leads h ON h.id = li.lead_id
                     WHERE li.type = 'email' AND li.direction = 'inbound' AND li.body LIKE '[אימייל אוטומטי - call_event]%'
                       AND li.created_at = to_timestamp($2::double precision) AND li.lead_id <> $1
                       AND h.email IS NOT NULL AND h.email NOT LIKE '%@%'
                     ORDER BY li.id LIMIT 1)`, [leadId, sec]);
      if (!moved.rowCount) {
        await pool.query(
          `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, is_read, created_at)
           VALUES ($1, 'email', 'inbound', $2, NULL, false, to_timestamp($3::double precision))`,
          [leadId, `[אימייל אוטומטי - call_event] ${parsed.notes || ''}`, sec]);
      }
      await pool.query(
        `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, is_read)
         VALUES ($1, 'note', 'outbound', $2, NULL, true)`,
        [leadId, '♻️ הליד שוחזר: הפנייה הגיעה מ-Call Event אבל נרשמה בטעות בתוך ליד אחר, ולכן לא הופיעה כליד.']);
      if (rows[0].event_date) {
        try { require('./calendarService').syncLeadToCalendar(leadId, 'option', null).catch(() => {}); } catch {}
      }
      out.restored.push({ id: leadId, name: parsed.name, phone, at: new Date(sec * 1000).toISOString().slice(0, 10) });
    }
    await pool.query('UPDATE settings SET value = $2, updated_at = NOW() WHERE key = $1', [RESTORE_KEY, JSON.stringify(out)]);
    console.log('[CallEvent restore] done:', JSON.stringify(out));
    return out;
  } catch (err) {
    console.error('[CallEvent restore] failed, will retry on the next start:', err.message);
    await pool.query('DELETE FROM settings WHERE key = $1', [RESTORE_KEY]).catch(() => {});
    return null;
  }
}

// Run the check now (admin). `recheckGmailId` forgets what was decided about one email first, so
// it is looked at again. Returns null when a run is already going.
async function runNow(recheckGmailId) {
  if (running) return null;
  running = true;
  try {
    if (recheckGmailId) await pool.query('DELETE FROM email_ai_checks WHERE gmail_id = $1', [recheckGmailId]);
    return await runEmailLeadCheck();
  } finally {
    running = false;
  }
}

async function recentChecks(days = 3) {
  const { rows } = await pool.query(
    `SELECT gmail_id, checked_at, email_at, from_addr, subject, verdict, lead_id,
            result->>'reason' AS reason, result->>'confidence' AS confidence, result->>'why' AS why
       FROM email_ai_checks WHERE checked_at > NOW() - ($1 || ' days')::interval ORDER BY email_at DESC NULLS LAST LIMIT 500`,
    [String(Math.min(Math.max(parseInt(days, 10) || 3, 1), 60))]);
  return rows;
}

function start() {
  // after the boot migrations (table + the 'email' source) have gone through
  setTimeout(async () => {
    await pool.query(MIGRATION).catch(err => console.error('[EmailCheck] migration error:', err.message));
    await pool.query(arrivals.MIGRATION).catch(err => console.error('[Arrivals] migration error:', err.message));
    await restoreSwallowedCallEvent();
    await arrivals.backfillCallEvent();   // after the restore, so restored leads are linked
    await tick();
    setInterval(tick, 15 * 60 * 1000);
  }, 90 * 1000);
  console.log('[Cron] Daily email lead check started');
}

module.exports = { start, tick, runNow, recentChecks, runEmailLeadCheck, checkMessage, restoreSwallowedCallEvent, MIGRATION };
