const express = require('express');
const { biz } = require('../services/businessProfile');
const router  = express.Router();
const crypto  = require('crypto');
const axios   = require('axios');
const { markEventDate, unmarkEventDate, getLeadCalendarStatus, getLeadCalendarStatusVerified, syncLeadToCalendar, createMeeting, createManualEvent, deleteManualEvent, sendMeetingInvite, getMeetingRsvpStatus, patchEventDescription, deleteMeeting, updateMeetingTime, listCalendarAcl, addCalendarViewer, removeCalendarAcl } = require('../services/calendarService');
const pool = require('../db/pool');
const { sendWhatsApp } = require('../services/reminderService');
const rsvp = require('../services/meetingRsvpService');

const IL = 'Asia/Jerusalem';
function fmtWhen(start, end) {
  const s = new Date(start), e = end ? new Date(end) : null;
  const day  = s.toLocaleDateString('he-IL', { weekday: 'long', timeZone: IL });
  const date = s.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: IL });
  const t1   = s.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: IL, hour12: false });
  const t2   = e ? e.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: IL, hour12: false }) : '';
  return `${day} ${date} בשעה ${t1}${t2 ? `–${t2}` : ''}`;
}
// Internal WhatsApp to the staff member who holds the meeting (host). Skipped when the host is the
// person acting (they already know) or has no phone. The customer never sees the host anywhere.
async function notifyHost(hostUserId, actorUserId, text) {
  if (!hostUserId || Number(hostUserId) === Number(actorUserId)) return;
  try {
    const { rows } = await pool.query('SELECT phone FROM users WHERE id = $1 AND phone IS NOT NULL AND NOT COALESCE(blocked, false)', [hostUserId]);
    if (rows[0]?.phone) await sendWhatsApp(rows[0].phone, text);
  } catch (e) { console.error('[Calendar] notifyHost failed:', e.message); }
}
async function hostName(hostUserId) {
  if (!hostUserId) return null;
  const { rows } = await pool.query('SELECT display_name FROM users WHERE id = $1', [hostUserId]);
  return rows[0]?.display_name || null;
}

// GET /api/calendar/leads — all leads with event dates (for calendar view)
router.get('/leads', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT l.id, l.name, l.event_date, l.event_type, l.stage,
             ce.type AS calendar_type, ce.google_event_id
      FROM leads l
      LEFT JOIN calendar_events ce ON ce.lead_id = l.id
      WHERE l.event_date IS NOT NULL
      ORDER BY l.event_date ASC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/calendar/leads/:leadId/mark
router.post('/leads/:leadId/mark', async (req, res) => {
  const { type } = req.body; // 'option' or 'confirmed'
  try {
    const { rows } = await pool.query('SELECT * FROM leads WHERE id = $1', [req.params.leadId]);
    const lead = rows[0];
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!lead.event_date) return res.status(400).json({ error: 'No event date set' });

    const { googleEventId, htmlLink, calendarSynced, syncError } = await markEventDate({
      leadId: lead.id,
      type,
      userId: req.user.id,
    });

    res.json({ ok: true, googleEventId, htmlLink, calendarSynced, syncError });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/calendar/leads/:leadId/unmark — remove the lead's event from Google Calendar + CRM
router.post('/leads/:leadId/unmark', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT id FROM leads WHERE id = $1', [req.params.leadId]);
    if (!rows[0]) return res.status(404).json({ error: 'Lead not found' });
    const { removedFromGoogle } = await unmarkEventDate(req.params.leadId);
    await pool.query(
      `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, source)
       VALUES ($1, 'note', 'outbound', $2, $3, 'calendar')`,
      [req.params.leadId, '🗓️ האירוע הוסר מיומן Google', req.user?.id || null]
    );
    res.json({ ok: true, removedFromGoogle });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/calendar/leads/:leadId/status
router.get('/leads/:leadId/status', async (req, res) => {
  try {
    const status = await getLeadCalendarStatusVerified(req.params.leadId);
    res.json(status || { type: null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Books a meeting for a lead: Google event + meetings row + timeline line + host notification +
// stage auto-advance. Shared by POST /leads/:leadId/meeting and the assistant's "ליד חדש" card
// (routes/chat.js). `actor` = the staff user doing the booking (req.user).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
async function bookLeadMeeting({ lead, title, start, end, guestEmail, guestName, sendInvite, hostUserId, actor, customerMessageFollows = false }) {
    // Only a real address goes to Google as an attendee. Leads from the call parser / voicemail
    // sometimes carry junk in `email` ("לא ידוע", a phone number…) and Google then rejects the
    // whole event with "Invalid attendee email". A WhatsApp invite does not need the email at all.
    const rawEmail = (guestEmail || lead.email || '').trim();
    const validEmail = EMAIL_RE.test(rawEmail) ? rawEmail : null;
    if (sendInvite && !validEmail) {
      const e = new Error(rawEmail ? `כתובת האימייל של הליד לא תקינה (${rawEmail}) — תקן אותה בכרטיס או שלח דרך וואטסאפ` : 'לליד אין כתובת אימייל — הוסף אימייל בכרטיס או שלח דרך וואטסאפ');
      e.status = 400; throw e;
    }
    const { eventId, eventLink } = await createMeeting({
      leadId: lead.id,
      title,
      start,
      end,
      guestEmail: validEmail,
      guestName:  guestName  || lead.name  || null,
      sendInvite: !!sendInvite,
    });

    await pool.query(
      `UPDATE leads SET meeting_event_id = $1, meeting_rsvp_status = 'needsAction', updated_at = NOW() WHERE id = $2`,
      [eventId, lead.id]
    );

    const confirmToken = crypto.randomUUID();
    await pool.query(
      `INSERT INTO meetings (lead_id, google_event_id, title, start_time, end_time, confirm_token, host_user_id, booked_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [lead.id, eventId, title, start, end, confirmToken, hostUserId, actor?.id || null]
    );
    const host = await hostName(hostUserId);
    // Who booked it — shown only when it is not the host themself (Phase 75)
    const bookedBy = actor?.id && Number(actor.id) !== Number(hostUserId) ? (actor.display_name || actor.username || null) : null;

    const startDt = new Date(start);
    const endDt   = new Date(end);
    const fmtDate = startDt.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Jerusalem' });
    const fmtStart = startDt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem', hour12: false });
    const fmtEnd   = endDt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem', hour12: false });
    await pool.query(
      `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, source)
       VALUES ($1, 'meeting', 'outbound', $2, $3, 'calendar')`,
      [lead.id, `📅 פגישה נקבעה: ${title} | ${fmtDate} ${fmtStart}–${fmtEnd}${host ? ` | מקיים: ${host}` : ''}${bookedBy ? ` | נקבע ע״י: ${bookedBy}` : ''}`, actor?.id || null]
    );

    // Booked for someone else → tell them
    {
      const baseUrl0 = process.env.SERVER_URL || 'http://localhost:3001';
      const who = actor?.display_name || 'מישהו מהצוות';
      await notifyHost(hostUserId, actor?.id,
        `📅 ${who} קבע/ה לך פגישה עם ${lead.name || 'לקוח'}${lead.event_type ? ` (${lead.event_type})` : ''}\n${fmtWhen(start, end)} ב${biz().name}\n🔗 ${baseUrl0}/?lead=${lead.id}&src=wa`);
    }

    // Auto-advance stage to meeting_scheduled when a meeting is booked (only from 'contacted', not 'new')
    const { rowCount: advanced } = await pool.query(
      `UPDATE leads SET stage = 'meeting_scheduled', updated_at = NOW()
       WHERE id = $1 AND stage = 'contacted'`,
      [lead.id]
    );
    if (advanced) {
      pool.query(
        `INSERT INTO lead_stage_history (lead_id, from_stage, to_stage, changed_by, source) VALUES ($1, 'contacted', 'meeting_scheduled', $2, 'meeting')`,
        [lead.id, actor?.id || null]
      ).catch(err => console.error('[Calendar] stage history insert failed:', err.message));
    }

    const baseUrl = process.env.SERVER_URL || 'http://localhost:3001';
    const icsUrl    = `${baseUrl}/api/calendar/meetings/${eventId}/ics`;
    const confirmUrl = `${baseUrl}/api/calendar/meetings/${confirmToken}/confirm`;

    // Booked for today / tomorrow after 10:00 → the customer's reminder goes out now
    const { rows: mrow } = await pool.query('SELECT id FROM meetings WHERE google_event_id = $1', [eventId]);
    // customerMessageFollows (Phase 218): the caller sends the WhatsApp booking message right after —
    // on short notice that message IS the reminder, so it is not sent twice. If the caller's send
    // never happens, the 15-minute tick still picks the reminder up.
    if (mrow[0] && !customerMessageFollows) rsvp.maybeSendShortNoticeReminder(mrow[0].id).catch(e => console.error('[Calendar] short-notice reminder:', e.message));

    return { eventId, eventLink, icsUrl, confirmUrl, meetingId: mrow[0]?.id || null };
}
router.bookLeadMeeting = bookLeadMeeting;

// POST /api/calendar/leads/:leadId/meeting — create a meeting event for a lead
router.post('/leads/:leadId/meeting', async (req, res) => {
  const { title, start, end, guestEmail, guestName, sendInvite, customerMessageFollows } = req.body;
  // Who holds the meeting (staff). Defaults to the person booking it. Internal only — not sent to Google.
  const hostUserId = req.body.hostUserId ? Number(req.body.hostUserId) : (req.user?.id || null);
  try {
    const { rows } = await pool.query('SELECT * FROM leads WHERE id = $1', [req.params.leadId]);
    const lead = rows[0];
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    const out = await bookLeadMeeting({ lead, title, start, end, guestEmail, guestName, sendInvite, hostUserId, actor: req.user, customerMessageFollows: !!customerMessageFollows });
    res.json(out);
  } catch (err) {
    console.error('[Calendar] createMeeting error:', err.message);
    // Only our own validation error (status 400, set in bookLeadMeeting) keeps its status. A Google
    // API error also carries `.status` (401 / 403 / 404…) and must not reach the browser as-is.
    res.status(err.status === 400 ? 400 : 500).json({ error: err.message });
  }
});

// GET /api/calendar/meetings/:eventId/ics — public ICS download for leads
router.get('/meetings/:eventId/ics', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM meetings WHERE google_event_id = $1',
      [req.params.eventId]
    );
    const meeting = rows[0];
    if (!meeting) return res.status(404).send('Meeting not found');

    const fmt = (dt) => new Date(dt).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const uid = `${req.params.eventId}@proevent`;
    const location = meeting.location || biz().location;

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ProEvent CRM//EN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${fmt(new Date())}`,
      `DTSTART:${fmt(meeting.start_time)}`,
      `DTEND:${fmt(meeting.end_time)}`,
      `SUMMARY:${meeting.title || 'פגישה'}`,
      `LOCATION:${location}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="meeting.ics"`);
    res.send(ics);
  } catch (err) {
    res.status(500).send('Error generating ICS');
  }
});

// GET /api/calendar/meetings/:token/confirm — public confirmation link for leads
router.get('/meetings/:token/confirm', async (req, res) => {
  const htmlPage = (title, body, color = '#7c3aed') => `<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f5f3ff}div{text-align:center;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 4px 24px rgba(0,0,0,.1);max-width:360px}h2{color:${color};margin-bottom:.5rem}p{color:#555}</style></head><body><div><h2>${title}</h2><p>${body}</p></div></body></html>`;

  try {
    const { rows } = await pool.query(
      'SELECT * FROM meetings WHERE confirm_token = $1',
      [req.params.token]
    );
    const meeting = rows[0];
    if (!meeting) return res.send(htmlPage('לא נמצאה פגישה', 'הקישור אינו תקין.', '#ef4444'));
    if (meeting.customer_status === 'confirmed') return res.send(htmlPage('✅ כבר אישרת', 'אישרת את הגעתך לפגישה. נתראה!'));

    await rsvp.setCustomerStatus(meeting.id, 'confirmed', 'link');
    res.send(htmlPage('תודה! ✅', 'אישרת את הגעתך לפגישה. נתראה!'));
  } catch (err) {
    res.status(500).send('שגיאה');
  }
});

// GET /api/calendar/meetings/:token/confirm-date — public "the date suits me" link (booking message, Phase 218)
router.get('/meetings/:token/confirm-date', async (req, res) => {
  const htmlPage = (title, body, color = '#7c3aed') => `<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f5f3ff}div{text-align:center;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 4px 24px rgba(0,0,0,.1);max-width:360px}h2{color:${color};margin-bottom:.5rem}p{color:#555}</style></head><body><div><h2>${title}</h2><p>${body}</p></div></body></html>`;
  try {
    const { rows } = await pool.query('SELECT * FROM meetings WHERE confirm_token = $1', [req.params.token]);
    const meeting = rows[0];
    if (!meeting) return res.send(htmlPage('לא נמצאה פגישה', 'הקישור אינו תקין.', '#ef4444'));
    await rsvp.setDateConfirmed(meeting.id, 'link');
    res.send(htmlPage('תודה! ✅', 'המועד אושר. נשלח תזכורת יום לפני הפגישה.'));
  } catch (err) {
    res.status(500).send('שגיאה');
  }
});

// POST /api/calendar/meetings/:eventId/send-booking — WhatsApp the booking message (date + calendar
// link + "is the date OK" buttons) to the customer. body.phone = the number picked in the window.
router.post('/meetings/:eventId/send-booking', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT id FROM meetings WHERE google_event_id = $1', [req.params.eventId]);
    if (!rows[0]) return res.status(404).json({ error: 'Meeting not found' });
    const { normalizePhone } = require('../utils/phoneUtils');
    // body.phone: one number, or several separated by commas (two recipients ticked in the window)
    const raw = Array.isArray(req.body?.phone) ? req.body.phone : String(req.body?.phone || '').split(',');
    const phones = [...new Set(raw.map(x => normalizePhone(String(x).trim())).filter(Boolean))];
    if (req.body?.phone && !phones.length) return res.status(400).json({ error: 'מספר הטלפון לא תקין' });
    const kind = await rsvp.sendBookingMessage({ meetingId: rows[0].id, phones, sentBy: req.user?.id || null });
    res.json({ ok: true, kind });
  } catch (err) {
    console.error('[Calendar] send-booking error:', err.response?.data || err.message);
    res.status(500).json({ error: 'שליחת הוואטסאפ ללקוח נכשלה' });
  }
});

// GET /api/calendar/meetings/:token/decline — public "לא מגיע/ה" link
router.get('/meetings/:token/decline', async (req, res) => {
  const htmlPage = (title, body, color = '#7c3aed') => `<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f5f3ff}div{text-align:center;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 4px 24px rgba(0,0,0,.1);max-width:360px}h2{color:${color};margin-bottom:.5rem}p{color:#555}</style></head><body><div><h2>${title}</h2><p>${body}</p></div></body></html>`;
  try {
    const { rows } = await pool.query('SELECT * FROM meetings WHERE confirm_token = $1', [req.params.token]);
    const meeting = rows[0];
    if (!meeting) return res.send(htmlPage('לא נמצאה פגישה', 'הקישור אינו תקין.', '#ef4444'));
    await rsvp.setCustomerStatus(meeting.id, 'declined', 'link');
    res.send(htmlPage('חבל 🙁', 'קיבלנו. נחזור אליכם לתיאום מועד חדש.', '#ef4444'));
  } catch (err) {
    res.status(500).send('שגיאה');
  }
});

// POST /api/calendar/meetings/:eventId/remind — (re)send the customer reminder with the RSVP buttons now
router.post('/meetings/:eventId/remind', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.id, l.phone FROM meetings m JOIN leads l ON l.id = m.lead_id WHERE m.google_event_id = $1`,
      [req.params.eventId]
    );
    const meeting = rows[0];
    if (!meeting) return res.status(404).json({ error: 'Meeting not found' });
    if (!meeting.phone) return res.status(400).json({ error: 'Lead has no phone' });
    await pool.query('UPDATE meetings SET reminder_sent_at = NULL WHERE id = $1', [meeting.id]);
    const ok = await rsvp.sendCustomerReminder(meeting.id);
    if (!ok) return res.status(500).json({ error: 'השליחה נכשלה' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[Calendar] remind error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/calendar/meetings/:eventId/notify — send email invite to attendees
router.post('/meetings/:eventId/notify', async (req, res) => {
  try {
    await sendMeetingInvite(req.params.eventId);
    res.json({ ok: true });
  } catch (err) {
    console.error('[Calendar] sendMeetingInvite error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/calendar/meetings/:eventId/status?leadId=&guestEmail= — check RSVP status
router.get('/meetings/:eventId/status', async (req, res) => {
  const { leadId, guestEmail } = req.query;
  try {
    const status = await getMeetingRsvpStatus(req.params.eventId, guestEmail);
    if (leadId) {
      await pool.query(
        `UPDATE leads SET meeting_rsvp_status = $1, updated_at = NOW() WHERE id = $2`,
        [status, leadId]
      );
    }
    res.json({ status });
  } catch (err) {
    console.error('[Calendar] getMeetingRsvpStatus error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/calendar/meetings/:eventId/details — fetch meeting details
router.get('/meetings/:eventId/details', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.*, u.display_name AS host_name, b.display_name AS booked_by_name FROM meetings m
       LEFT JOIN users u ON u.id = m.host_user_id
       LEFT JOIN users b ON b.id = m.booked_by
       WHERE m.google_event_id = $1`,
      [req.params.eventId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Meeting not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/calendar/meetings/:eventId — cancel a meeting
router.delete('/meetings/:eventId', async (req, res) => {
  const { reason } = req.body;
  try {
    const { rows } = await pool.query(
      'SELECT * FROM meetings WHERE google_event_id = $1',
      [req.params.eventId]
    );
    const meeting = rows[0];
    if (!meeting) return res.status(404).json({ error: 'Meeting not found' });

    try { await deleteMeeting(req.params.eventId); } catch (e) {
      console.error('[Calendar] deleteMeeting GCal error:', e.message);
    }

    await pool.query(
      `UPDATE leads SET meeting_event_id = NULL, meeting_rsvp_status = NULL, updated_at = NOW()
       WHERE meeting_event_id = $1`,
      [req.params.eventId]
    );
    await pool.query('DELETE FROM meetings WHERE google_event_id = $1', [req.params.eventId]);

    const startDt  = new Date(meeting.start_time);
    const fmtDate  = startDt.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Jerusalem' });
    const fmtTime  = startDt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem', hour12: false });
    const body     = `❌ פגישה בוטלה | תאריך שהיה: ${fmtDate} ${fmtTime}${reason ? ` | סיבה: ${reason}` : ''}`;
    await pool.query(
      `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by)
       VALUES ($1, 'note', 'outbound', $2, $3)`,
      [meeting.lead_id, body, req.user?.id || null]
    );
    {
      const { rows: lr } = await pool.query('SELECT name FROM leads WHERE id = $1', [meeting.lead_id]);
      await notifyHost(meeting.host_user_id, req.user?.id,
        `❌ הפגישה שלך עם ${lr[0]?.name || 'לקוח'} (${fmtDate} ${fmtTime}) בוטלה${reason ? `\nסיבה: ${reason}` : ''}\nבוטלה ע"י ${req.user?.display_name || 'הצוות'}`);
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('[Calendar] cancelMeeting error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/calendar/meetings/:eventId/reschedule — postpone a meeting
router.patch('/meetings/:eventId/reschedule', async (req, res) => {
  const { newStart, newEnd, reason } = req.body;
  if (!newStart || !newEnd) return res.status(400).json({ error: 'newStart and newEnd required' });
  try {
    const { rows } = await pool.query(
      'SELECT * FROM meetings WHERE google_event_id = $1',
      [req.params.eventId]
    );
    const meeting = rows[0];
    if (!meeting) return res.status(404).json({ error: 'Meeting not found' });

    try { await updateMeetingTime(req.params.eventId, newStart, newEnd); } catch (e) {
      console.error('[Calendar] updateMeetingTime GCal error:', e.message);
    }

    await pool.query(
      'UPDATE meetings SET start_time = $1, end_time = $2 WHERE google_event_id = $3',
      [newStart, newEnd, req.params.eventId]
    );

    const startDt  = new Date(newStart);
    const fmtDate  = startDt.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Jerusalem' });
    const fmtStart = startDt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem', hour12: false });
    const endDt2   = new Date(newEnd);
    const fmtEnd   = endDt2.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem', hour12: false });
    const body     = `🔄 פגישה נדחתה | תאריך חדש: ${fmtDate} ${fmtStart}–${fmtEnd}${reason ? ` | סיבה: ${reason}` : ''}`;
    await pool.query(
      `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by)
       VALUES ($1, 'note', 'outbound', $2, $3)`,
      [meeting.lead_id, body, req.user?.id || null]
    );
    // The whole reminder/RSVP flow starts over for the new time (customer + host)
    await rsvp.resetForReschedule(req.params.eventId);
    rsvp.maybeSendShortNoticeReminder(meeting.id).catch(e => console.error('[Calendar] short-notice reminder:', e.message));
    {
      const { rows: lr } = await pool.query('SELECT id, name FROM leads WHERE id = $1', [meeting.lead_id]);
      const baseUrl0 = process.env.SERVER_URL || 'http://localhost:3001';
      await notifyHost(meeting.host_user_id, req.user?.id,
        `🔄 הפגישה שלך עם ${lr[0]?.name || 'לקוח'} נדחתה\nמועד חדש: ${fmtWhen(newStart, newEnd)}${reason ? `\nסיבה: ${reason}` : ''}\n🔗 ${baseUrl0}/?lead=${meeting.lead_id}&src=wa`);
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('[Calendar] rescheduleMeeting error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/calendar/sync-all — bulk-sync all leads with event dates to Google Calendar
router.post('/sync-all', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT l.id, COALESCE(ce.type, 'option') AS cal_type
      FROM leads l
      LEFT JOIN calendar_events ce ON ce.lead_id = l.id
      WHERE l.event_date IS NOT NULL
      ORDER BY l.event_date
    `);
    let synced = 0, failed = 0;
    const errors = [];
    for (const row of rows) {
      const r = await syncLeadToCalendar(row.id, row.cal_type, req.user.id);
      if (r?.calendarSynced) {
        synced++;
      } else {
        failed++;
        if (r?.syncError) errors.push(`Lead ${row.id}: ${r.syncError}`);
      }
    }
    res.json({ synced, failed, errors });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin-only ACL endpoints for managing calendar viewer access
function calendarAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}

// GET /api/calendar/acl — list who has access to the calendar
router.get('/acl', calendarAdmin, async (req, res) => {
  try {
    const items = await listCalendarAcl();
    res.json(items);
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

// POST /api/calendar/acl — add a viewer by email
router.post('/acl', calendarAdmin, async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'email required' });
  try {
    const rule = await addCalendarViewer(email);
    res.json(rule);
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

// DELETE /api/calendar/acl/:ruleId — remove access
router.delete('/acl/:ruleId', calendarAdmin, async (req, res) => {
  try {
    await removeCalendarAcl(decodeURIComponent(req.params.ruleId));
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

// GET /api/calendar/google-events?year=YYYY&month=M
router.get('/google-events', async (req, res) => {
  try {
    const year  = parseInt(req.query.year)  || new Date().getFullYear();
    const month = parseInt(req.query.month) || new Date().getMonth() + 1;
    // Include ~1 week buffer on each side to cover grid padding cells
    const rangeStart = new Date(year, month - 2, 24);
    const rangeEnd   = new Date(year, month, 8);
    const { rows } = await pool.query(`
      SELECT google_event_id, title, description, start_time, end_time, all_day, color_id, html_link, source
      FROM google_calendar_cache
      WHERE start_time >= $1 AND start_time < $2
      ORDER BY start_time ASC
    `, [rangeStart.toISOString(), rangeEnd.toISOString()]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/calendar/events — manually add a free-form event (also created on Google Calendar)
router.post('/events', async (req, res) => {
  const { title, description, date, startTime, endTime, allDay } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: 'נא להזין כותרת' });
  if (!date)                   return res.status(400).json({ error: 'נא לבחור תאריך' });
  if (!allDay && !startTime)   return res.status(400).json({ error: 'נא לבחור שעת התחלה' });
  try {
    const ev = await createManualEvent({ title: title.trim(), description, date, startTime, endTime, allDay: !!allDay });
    // Upsert into the cache immediately so the event shows up without waiting for the poller
    const isAllDay = !ev.start?.dateTime;
    const startRaw = ev.start?.dateTime || ev.start?.date;
    const endRaw   = ev.end?.dateTime   || ev.end?.date;
    const { rows: [row] } = await pool.query(`
      INSERT INTO google_calendar_cache
        (google_event_id, title, description, start_time, end_time, all_day, color_id, html_link, source, fetched_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'manual',NOW())
      ON CONFLICT (google_event_id) DO UPDATE SET
        title=$2, description=$3, start_time=$4, end_time=$5,
        all_day=$6, color_id=$7, html_link=$8, source='manual', fetched_at=NOW()
      RETURNING google_event_id, title, description, start_time, end_time, all_day, color_id, html_link, source
    `, [ev.id, ev.summary || '', ev.description || '', startRaw, endRaw, isAllDay, ev.colorId || null, ev.htmlLink || null]);
    res.json(row);
  } catch (err) {
    console.error('[Calendar] manual event create error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/calendar/events/:eventId — delete a manually added event (CRM + Google Calendar)
router.delete('/events/:eventId', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT source FROM google_calendar_cache WHERE google_event_id = $1`, [req.params.eventId]
    );
    if (!rows.length || rows[0].source !== 'manual') {
      return res.status(404).json({ error: 'ניתן למחוק רק אירועים שנוספו ידנית' });
    }
    await deleteManualEvent(req.params.eventId).catch(err => {
      // Already gone from Google — still remove from the cache
      if (err?.code !== 404 && err?.response?.status !== 404 && err?.response?.status !== 410) throw err;
    });
    await pool.query(`DELETE FROM google_calendar_cache WHERE google_event_id = $1`, [req.params.eventId]);
    res.json({ success: true });
  } catch (err) {
    console.error('[Calendar] manual event delete error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
