// General assistant — actions on leads and cards (Phase 168).
//
// Oran, 2.12.2026: the assistant should be able to do everything that concerns leads and their
// cards (not security, not the settings screen). Until now it could create a task, a note, a
// fault, a meeting and a lead. This module adds the rest as PROPOSALS: the model calls a
// propose_* tool, the server resolves names to ids and returns a card { kind: 'api', title,
// lines, calls }, and nothing happens until the user confirms the card in the chat.
//
// A confirmed card is executed by calling the CRM's own API with the confirming user's token
// (runApiAction). So an action through the assistant is exactly the action of the matching
// screen — same validation, same side effects (stage log, calendar sync, payment signals), same
// permissions — and is recorded under that user. The calls are limited to ALLOWED paths: lead
// cards, their tasks / contacts / suppliers / checklist, callbacks and sending to the customer.
// Users, permissions, passwords, settings and deleting a lead are not reachable from here.
const pool = require('../db/pool');

const STAGES = {
  new: 'חדש', contacted: 'בוצעה שיחה ראשונית', meeting_scheduled: 'נקבעה פגישה', meeting: 'בוצעה פגישה',
  offer_sent: 'נשלחה הצעת מחיר', negotiation: 'משא ומתן', contract_sent: 'נשלח חוזה', contract_signed: 'נחתם חוזה',
  deposit: 'התקבלה מקדמה', production: 'הפקה', completed: 'אירוע הסתיים והתקבל תשלום', lost: 'לא סגרו',
};
const PRIORITY = { normal: 'רגיל', hot: 'חם', urgent: 'דחוף', cold: 'קר' };
const CHECKLIST_HE = { deposit_received: 'התקבלה מקדמה', production_meeting_set: 'נקבעה פגישת הפקה', production_meeting_done: 'בוצעה פגישת הפקה', waiters_closed: 'מלצרים נסגרו',
  bartenders_closed: 'ברמנים נסגרו', security_closed: 'אבטחה נסגרה', catering_closed: 'קייטרינג נסגר', security_check_received: 'התקבל צ\'ק ביטחון', full_payment_received: 'התקבל תשלום מלא' };
const CHECKLIST_FALLBACK = Object.keys(CHECKLIST_HE);
const LOST_REASONS = { price: 'מחיר/תקציב', date: 'תאריך תפוס', competitor: 'בחר מתחרה', ghosted: 'נעלם', plans_changed: 'שינוי תוכניות', guest_inquiry: 'אורח מתקשר לבירור',
  job_seeker: 'מחפש עבודה', supplier: 'ספק', late_callback: 'לא חזרנו בזמן', other: 'אחר' };

const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const heDate = (d) => (isDate(d) ? d.split('-').reverse().join('.') : d);
const money = (n) => `₪${Number(n).toLocaleString('he-IL')}`;
function heDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

// ── Tool definitions (OpenAI function tools) ──────────────────────────────────────────────────
const fn = (name, description, properties, required) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const LEAD_ID = { type: 'number', description: 'מזהה הליד (חפש עם get_leads אם צריך)' };

const TOOL_DEFS = {
  propose_lead_update: fn('propose_lead_update',
    'מציע לעדכן את כרטיס הליד: שלב, חום/דחיפות, אחראי, פרטי לקוח ואירוע, "לא סגרו" עם סיבה, וסימון מקדמה / תשלום מלא. המשתמש מאשר בכרטיס בצ\'אט. שלח רק את השדות שמשתנים.',
    {
      lead_id: LEAD_ID,
      stage: { type: 'string', enum: Object.keys(STAGES), description: Object.entries(STAGES).map(([k, v]) => `${k}=${v}`).join(', ') },
      lost_reason: { type: 'string', enum: Object.keys(LOST_REASONS), description: 'הסיבה כשמעבירים ל"לא סגרו" (stage=lost): ' + Object.entries(LOST_REASONS).map(([k, v]) => `${k}=${v}`).join(', ') },
      lost_reason_text: { type: 'string', description: 'פירוט חופשי של הסיבה (לא חובה)' },
      priority: { type: 'string', enum: Object.keys(PRIORITY), description: 'normal=רגיל, hot=חם, urgent=דחוף, cold=קר' },
      assign_to_name: { type: 'string', description: 'שם העובד שיהיה אחראי על הליד' },
      name: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' },
      event_name: { type: 'string' }, event_type: { type: 'string' },
      event_date: { type: 'string', description: 'YYYY-MM-DD' },
      event_time: { type: 'string', description: 'שעת התחלה HH:MM' }, event_end_time: { type: 'string', description: 'שעת סיום HH:MM' },
      guest_count: { type: 'string', description: 'מספר אורחים, או טווח "100-120"' },
      budget: { type: 'number' },
      notes: { type: 'string', description: 'הערות הכרטיס (מחליף את ההערות הקיימות — להוספת הערה חדשה השתמש ב-propose_note)' },
      deposit_received: { type: 'boolean', description: 'לסמן שהמקדמה התקבלה (true) או לבטל את הסימון (false)' },
      deposit_amount: { type: 'number' }, deposit_date: { type: 'string', description: 'YYYY-MM-DD' },
      full_payment_received: { type: 'boolean', description: 'לסמן שהתשלום המלא התקבל' },
      full_payment_amount: { type: 'number' }, full_payment_date: { type: 'string', description: 'YYYY-MM-DD' },
    }, ['lead_id']),

  propose_contact: fn('propose_contact',
    'מציע להוסיף לליד איש קשר נוסף: טלפון או מייל, עם תווית קצרה ("אמא של הכלה").',
    { lead_id: LEAD_ID, type: { type: 'string', enum: ['phone', 'email'] }, value: { type: 'string', description: 'מספר הטלפון או כתובת המייל' }, label: { type: 'string', description: 'תווית קצרה, עד 60 תווים' } },
    ['lead_id', 'type', 'value']),

  propose_task_change: fn('propose_task_change',
    'מציע לשנות משימה קיימת של ליד: לסמן כבוצעה, לדחות למועד חדש, לשנות כותרת, או להעביר לעובד אחר. זהה את המשימה לפי task_id (מ-get_my_tasks / get_lead_details) או לפי lead_id + חלק מהכותרת.',
    {
      task_id: { type: 'number' }, lead_id: LEAD_ID, title_contains: { type: 'string', description: 'חלק מכותרת המשימה, כשאין task_id' },
      action: { type: 'string', enum: ['complete', 'reschedule', 'edit'], description: 'complete=בוצע, reschedule=דחייה למועד חדש, edit=שינוי כותרת / אחראי' },
      result: { type: 'string', description: 'מה היה התוצאה (ל-complete, לא חובה)' },
      new_due_at: { type: 'string', description: 'מועד חדש ISO 8601 עם אזור זמן, למשל 2026-12-05T10:00:00+02:00 (ל-reschedule)' },
      new_title: { type: 'string' }, assign_to_name: { type: 'string', description: 'שם העובד החדש (ל-edit)' },
    }, ['action']),

  propose_callback: fn('propose_callback',
    'מציע לקבוע "שיחה חוזרת" — הלקוח ביקש שיחזרו אליו בשעה מסוימת. קופץ על המסך בזמן.',
    { lead_id: LEAD_ID, due_at: { type: 'string', description: 'ISO 8601 עם אזור זמן, בעתיד' }, note: { type: 'string', description: 'על מה לדבר, עד 200 תווים' } },
    ['lead_id', 'due_at']),

  propose_message: fn('propose_message',
    'מציע לשלוח הודעה ללקוח של ליד — וואטסאפ או מייל. נסח את ההודעה במלואה כפי שתישלח; המשתמש רואה אותה בכרטיס ומאשר לפני השליחה. לעולם אל תשלח בלי שהמשתמש ביקש לשלוח הודעה.',
    {
      lead_id: LEAD_ID, channel: { type: 'string', enum: ['whatsapp', 'email'] },
      text: { type: 'string', description: 'נוסח ההודעה המלא' }, subject: { type: 'string', description: 'נושא (למייל)' },
    }, ['lead_id', 'channel', 'text']),

  propose_send_file: fn('propose_send_file',
    'מציע לשלוח ללקוח בוואטסאפ קובץ מתיק הליד (הצעת מחיר, חוזה, תפריט...). זהה את הקובץ לפי file_id (מ-get_lead_documents) או לפי חלק משם הקובץ.',
    { lead_id: LEAD_ID, file_id: { type: 'number' }, file_name_contains: { type: 'string' }, message: { type: 'string', description: 'טקסט שיישלח עם הקובץ (לא חובה)' } },
    ['lead_id']),

  propose_supplier: fn('propose_supplier',
    'מציע לשייך ספק לאירוע של ליד, ואם ניתנו — לעדכן את הדיל איתו: סכום, תנאים, שולם. עדכון דיל מותר למנהלים בלבד.',
    {
      lead_id: LEAD_ID, supplier_name: { type: 'string', description: 'שם הספק (או חלק ממנו)' },
      amount: { type: 'number', description: 'סכום הדיל' }, deal_notes: { type: 'string', description: 'תנאי הדיל' }, paid: { type: 'boolean', description: 'שולם לספק' },
    }, ['lead_id', 'supplier_name']),

  propose_checklist: fn('propose_checklist',
    'מציע לסמן (או לבטל סימון של) פריט בצ\'ק ליסט ההפקה של אירוע.',
    { lead_id: LEAD_ID, item: { type: 'string', enum: CHECKLIST_FALLBACK, description: Object.entries(CHECKLIST_HE).map(([k, v]) => `${k}=${v}`).join(', ') } },
    ['lead_id', 'item']),

  propose_open_document: fn('propose_open_document',
    'פותח למשתמש את חלון הצעת המחיר או החוזה של ליד, עם העוזר של המסמך וטקסט התחלתי שתנסח (מה סוכם: כמות, מחיר, מע"מ, מקדמה, תנאים). השתמש כשמבקשים "תכין חוזה / הצעת מחיר ל...". את המסמך עצמו בונים ושולחים בחלון שנפתח.',
    { lead_id: LEAD_ID, kind: { type: 'string', enum: ['offer', 'contract'] }, brief: { type: 'string', description: 'תיאור העסקה כפי שהמשתמש מסר, בעברית. אל תמציא מחירים.' } },
    ['lead_id', 'kind']),
};

// ── Resolving what the model named ────────────────────────────────────────────────────────────
async function leadFor(leadId, user, isAM) {
  const id = Number(leadId);
  if (!Number.isInteger(id)) return null;
  const { rows } = await pool.query('SELECT * FROM leads WHERE id = $1 AND ($2 = true OR assigned_to = $3)', [id, !!isAM, user.id]);
  return rows[0] || null;
}
async function userByName(name) {
  const q = str(name, 80);
  if (!q) return { none: true };
  const { rows } = await pool.query(
    `SELECT id, COALESCE(NULLIF(display_name, ''), username) AS name FROM users
     WHERE NOT COALESCE(blocked, false) AND (display_name ILIKE $1 OR username ILIKE $1) ORDER BY display_name LIMIT 3`, [`%${q}%`]);
  if (rows.length === 1) return { user: rows[0] };
  const { rows: all } = await pool.query(`SELECT COALESCE(NULLIF(display_name, ''), username) AS name FROM users WHERE NOT COALESCE(blocked, false) ORDER BY 1`);
  return { question: `${rows.length ? 'יש יותר מעובד אחד' : 'לא נמצא עובד'} בשם "${q}". העובדים: ${all.map(u => u.name).join(', ')}.` };
}
const card = (p) => ({ proposal: { kind: 'api', ...p } });

// name: propose_* tool, args: the model's arguments → { proposal } | { error } | { question }
async function buildProposal(name, args, user, { isAM }) {
  const a = args || {};
  const lead = a.lead_id != null ? await leadFor(a.lead_id, user, isAM) : null;
  if (a.lead_id != null && !lead) return { error: 'ליד לא נמצא (או שאין לך גישה אליו)' };
  const base = lead ? { lead_id: lead.id, lead_name: lead.name } : {};

  switch (name) {
    case 'propose_lead_update': {
      const body = {}, lines = [];
      const set = (key, value, label, shown) => { body[key] = value; lines.push(`${label}: ${shown ?? value}`); };
      if (a.stage != null) {
        if (!STAGES[a.stage]) return { error: `שלב לא מוכר: ${a.stage}` };
        if (a.stage !== lead.stage) set('stage', a.stage, 'שלב', `${STAGES[lead.stage] || lead.stage || '—'} ← ${STAGES[a.stage]}`);
        if (a.stage === 'lost') {
          const why = str(a.lost_reason_text, 500);
          if (!LOST_REASONS[a.lost_reason] && !why) return { question: `מה הסיבה שהלקוח לא סגר? האפשרויות: ${Object.values(LOST_REASONS).join(', ')}.` };
          set('lost_reason', LOST_REASONS[a.lost_reason] ? a.lost_reason : 'other', 'סיבה', LOST_REASONS[a.lost_reason] || 'אחר');
          if (why) set('lost_reason_text', why, 'פירוט');
        }
        if (a.stage === 'completed' && !(Number(a.full_payment_amount ?? lead.full_payment_amount) > 0 && (a.full_payment_date || lead.full_payment_date)))
          return { question: 'כדי לסמן "אירוע הסתיים והתקבל תשלום" צריך את סכום התשלום המלא ואת תאריך התשלום. מה הם?' };
      }
      if (a.priority != null) { if (!PRIORITY[a.priority]) return { error: 'דחיפות לא מוכרת' }; if (a.priority !== lead.priority) set('priority', a.priority, 'חום', PRIORITY[a.priority]); }
      if (a.assign_to_name) { const r = await userByName(a.assign_to_name); if (!r.user) return { question: r.question || 'למי להעביר?' }; if (r.user.id !== lead.assigned_to) set('assigned_to', r.user.id, 'אחראי', r.user.name); }
      for (const [k, label, max] of [['name', 'שם', 255], ['phone', 'טלפון', 50], ['email', 'מייל', 255], ['event_name', 'שם האירוע', 255], ['event_type', 'סוג אירוע', 100]]) {
        const v = str(a[k], max); if (v && v !== String(lead[k] || '')) set(k, v, label);
      }
      if (a.event_date != null) { if (!isDate(a.event_date)) return { error: 'תאריך האירוע לא תקין (YYYY-MM-DD)' }; body.event_date_text = ''; set('event_date', a.event_date, 'תאריך האירוע', heDate(a.event_date)); }
      for (const [k, label] of [['event_time', 'שעת התחלה'], ['event_end_time', 'שעת סיום']]) {
        if (a[k] != null) { if (!isTime(a[k])) return { error: `${label} לא תקינה (HH:MM)` }; if (a[k] !== String(lead[k] || '').slice(0, 5)) set(k, a[k], label); }
      }
      if (a.guest_count != null && str(String(a.guest_count), 20)) set('guest_count', str(String(a.guest_count), 20), 'מספר אורחים');
      if (a.budget != null) { const n = Number(a.budget); if (!Number.isFinite(n) || n < 0) return { error: 'תקציב לא תקין' }; set('budget', n, 'תקציב', money(n)); }
      if (a.notes != null && str(a.notes, 5000)) set('notes', str(a.notes, 5000), 'הערות הכרטיס (מחליף את הקיים)');
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
      for (const [flag, amount, date, label] of [['deposit', 'deposit_amount', 'deposit_date', 'מקדמה'], ['full_payment', 'full_payment_amount', 'full_payment_date', 'תשלום מלא']]) {
        const rec = a[`${flag}_received`];
        if (a[amount] != null) { const n = Number(a[amount]); if (!Number.isFinite(n) || n < 0) return { error: `סכום ${label} לא תקין` }; set(amount, n, `סכום ${label}`, money(n)); }
        if (a[date] != null) { if (!isDate(a[date])) return { error: `תאריך ${label} לא תקין` }; set(date, a[date], `תאריך ${label}`, heDate(a[date])); }
        if (rec === true) {
          set(`${flag}_confirmed`, true, label, 'התקבל ✓');
          if (!body[date] && !lead[date]) { body[date] = today; lines.push(`תאריך ${label}: ${heDate(today)} (היום)`); }
        } else if (rec === false) set(`${flag}_confirmed`, false, label, 'ביטול הסימון');
      }
      if (!lines.length) return { error: 'אין שינוי — הערכים שביקשת כבר רשומים בכרטיס' };
      return card({ ...base, icon: '✏️', title: 'עדכון כרטיס הליד', confirm: 'עדכן', lines, calls: [{ method: 'PATCH', path: `/api/leads/${lead.id}`, body }] });
    }

    case 'propose_contact': {
      const type = a.type === 'email' ? 'email' : 'phone';
      const value = str(a.value, 255);
      if (!lead || !value) return { error: 'חסר ליד או ערך' };
      const label = str(a.label, 60).replace(/\s+/g, ' ');
      return card({ ...base, icon: '👤', title: 'איש קשר נוסף', confirm: 'הוסף', lines: [`${type === 'email' ? 'מייל' : 'טלפון'}: ${value}`, ...(label ? [`תווית: ${label}`] : [])],
        calls: [{ method: 'POST', path: `/api/leads/${lead.id}/contacts`, body: { type, value, label } }] });
    }

    case 'propose_task_change': {
      let task = null;
      if (a.task_id != null) {
        const { rows } = await pool.query(`SELECT t.*, l.name AS lead_name FROM tasks t LEFT JOIN leads l ON l.id = t.lead_id WHERE t.id = $1`, [Number(a.task_id)]);
        task = rows[0] || null;
      } else if (lead) {
        const { rows } = await pool.query(
          `SELECT t.*, $2::text AS lead_name FROM tasks t WHERE t.lead_id = $1 AND t.completed_at IS NULL AND t.cancelled_at IS NULL AND t.title ILIKE $3 ORDER BY t.due_at NULLS LAST LIMIT 6`,
          [lead.id, lead.name, `%${str(a.title_contains, 100)}%`]);
        if (rows.length > 1) return { question: `יש כמה משימות פתוחות על ${lead.name}: ${rows.map(t => `"${t.title}"`).join(', ')}. לאיזו הכוונה?` };
        task = rows[0] || null;
      }
      if (!task) return { error: 'המשימה לא נמצאה' };
      if (!task.lead_id) return { error: 'זו משימה כללית (לא של ליד) — אותה מעדכנים במסך ניהול המשימות' };
      if (!(isAM || task.assigned_to === user.id || (task.extra_assignees || []).includes(user.id) || task.created_by === user.id)) return { error: 'אין לך גישה למשימה הזו' };
      if (task.completed_at) return { error: 'המשימה כבר סומנה כבוצעה' };
      const tb = { lead_id: task.lead_id, lead_name: task.lead_name };
      if (a.action === 'complete') {
        const result = str(a.result, 1000);
        return card({ ...tb, icon: '✅', title: 'סימון משימה כבוצעה', confirm: 'סמן כבוצע', lines: [`משימה: ${task.title}`, ...(result ? [`תוצאה: ${result}`] : [])],
          calls: [{ method: 'PATCH', path: `/api/leads/${task.lead_id}/tasks/${task.id}/complete`, body: { result } }] });
      }
      if (a.action === 'reschedule') {
        const d = new Date(a.new_due_at);
        if (Number.isNaN(d.getTime())) return { question: 'לאיזה מועד לדחות את המשימה?' };
        return card({ ...tb, icon: '⏭', title: 'דחיית משימה', confirm: 'דחה', lines: [`משימה: ${task.title}`, `מועד חדש: ${heDateTime(d)}`],
          calls: [{ method: 'PATCH', path: `/api/leads/${task.lead_id}/tasks/${task.id}/reschedule`, body: { due_at: d.toISOString() } }] });
      }
      if (a.action === 'edit') {
        const lines = [`משימה: ${task.title}`];
        // PATCH /api/tasks/:id writes due_at and assigned_to as given, so the current values are sent along
        const body = { title: task.title, due_at: task.due_at, assigned_to: task.assigned_to };
        const nt = str(a.new_title, 300);
        if (nt && nt !== task.title) { body.title = nt; lines.push(`כותרת חדשה: ${nt}`); }
        if (a.assign_to_name) { const r = await userByName(a.assign_to_name); if (!r.user) return { question: r.question }; if (r.user.id !== task.assigned_to) { body.assigned_to = r.user.id; body.assignee_ids = [r.user.id]; lines.push(`אחראי חדש: ${r.user.name}`); } }
        if (a.new_due_at) { const d = new Date(a.new_due_at); if (!Number.isNaN(d.getTime())) { body.due_at = d.toISOString(); lines.push(`מועד חדש: ${heDateTime(d)}`); } }
        if (lines.length === 1) return { error: 'אין שינוי במשימה' };
        return card({ ...tb, icon: '✏️', title: 'עריכת משימה', confirm: 'עדכן', lines, calls: [{ method: 'PATCH', path: `/api/tasks/${task.id}`, body }] });
      }
      return { error: 'פעולה לא מוכרת על משימה' };
    }

    case 'propose_callback': {
      const d = new Date(a.due_at);
      if (!lead || Number.isNaN(d.getTime())) return { question: 'לאיזה יום ושעה לקבוע את השיחה החוזרת?' };
      if (d.getTime() < Date.now()) return { question: 'השעה שציינת כבר עברה. לאיזה מועד לקבוע?' };
      const note = str(a.note, 200);
      return card({ ...base, icon: '📞', title: 'שיחה חוזרת', confirm: 'קבע', lines: [`מתי: ${heDateTime(d)}`, ...(note ? [`על מה: ${note}`] : [])],
        calls: [{ method: 'POST', path: '/api/callbacks', body: { lead_id: lead.id, due_at: d.toISOString(), note } }] });
    }

    case 'propose_message': {
      const text = str(a.text, 4000);
      if (!lead || !text) return { error: 'חסר ליד או נוסח הודעה' };
      if (a.channel === 'email') {
        if (!lead.email) return { error: `ל${lead.name} אין כתובת מייל בכרטיס` };
        const subject = str(a.subject, 200) || 'בהמשך לשיחתנו';
        return card({ ...base, icon: '✉️', title: 'מייל ללקוח', confirm: 'שלח מייל', warn: 'ההודעה תישלח ללקוח מיד אחרי האישור.',
          lines: [`אל: ${lead.email}`, `נושא: ${subject}`], text,
          calls: [{ method: 'POST', path: `/api/leads/${lead.id}/email/send`, form: { to: lead.email, subject, body: text } }] });
      }
      if (!lead.phone) return { error: `ל${lead.name} אין מספר טלפון בכרטיס` };
      return card({ ...base, icon: '💬', title: 'וואטסאפ ללקוח', confirm: 'שלח וואטסאפ', warn: 'ההודעה תישלח ללקוח מיד אחרי האישור.',
        lines: [`אל: ${lead.phone}`], text,
        calls: [{ method: 'POST', path: '/api/whatsapp/send', body: { leadId: lead.id, message: text } }] });
    }

    case 'propose_send_file': {
      if (!lead) return { error: 'חסר ליד' };
      if (!lead.phone) return { error: `ל${lead.name} אין מספר טלפון בכרטיס` };
      let file = null;
      if (a.file_id != null) {
        const { rows } = await pool.query('SELECT id, filename FROM files WHERE id = $1 AND lead_id = $2', [Number(a.file_id), lead.id]);
        file = rows[0] || null;
      } else {
        const { rows } = await pool.query('SELECT id, filename FROM files WHERE lead_id = $1 AND filename ILIKE $2 ORDER BY created_at DESC LIMIT 6', [lead.id, `%${str(a.file_name_contains, 100)}%`]);
        if (rows.length > 1 && !str(a.file_name_contains)) return { question: `איזה קובץ לשלוח? בתיק של ${lead.name}: ${rows.map(f => `"${f.filename}"`).join(', ')}.` };
        file = rows[0] || null;
      }
      if (!file) return { error: 'הקובץ לא נמצא בתיק הליד' };
      const message = str(a.message, 1000);
      return card({ ...base, icon: '📎', title: 'שליחת קובץ ללקוח בוואטסאפ', confirm: 'שלח', warn: 'הקובץ יישלח ללקוח מיד אחרי האישור.',
        lines: [`קובץ: ${file.filename}`, `אל: ${lead.phone}`], ...(message ? { text: message } : {}),
        calls: [{ method: 'POST', path: '/api/whatsapp/send-file', form: { leadId: String(lead.id), leadFileId: String(file.id), message } }] });
    }

    case 'propose_supplier': {
      if (!lead) return { error: 'חסר ליד' };
      const q = str(a.supplier_name, 100);
      const { rows } = await pool.query('SELECT id, name FROM suppliers WHERE name ILIKE $1 ORDER BY name LIMIT 6', [`%${q}%`]);
      if (!rows.length) return { error: `לא נמצא ספק בשם "${q}"` };
      if (rows.length > 1) return { question: `יש כמה ספקים שמתאימים ל"${q}": ${rows.map(s => s.name).join(', ')}. לאיזה הכוונה?` };
      const sup = rows[0];
      const hasDeal = a.amount != null || a.deal_notes != null || a.paid != null;
      if (!hasDeal) return card({ ...base, icon: '🤝', title: 'שיוך ספק לאירוע', confirm: 'שייך', lines: [`ספק: ${sup.name}`],
        calls: [{ method: 'POST', path: `/api/leads/${lead.id}/suppliers`, body: { supplierId: sup.id } }] });
      // the deal endpoint replaces the whole deal, so what was not given keeps its current value
      const { rows: [cur] } = await pool.query('SELECT amount, deal_notes, paid FROM lead_suppliers WHERE lead_id = $1 AND supplier_id = $2', [lead.id, sup.id]);
      const amount = a.amount != null ? Number(a.amount) : (cur?.amount ?? null);
      if (a.amount != null && (!Number.isFinite(amount) || amount < 0)) return { error: 'סכום לא תקין' };
      const notes = a.deal_notes != null ? str(a.deal_notes, 5000) : (cur?.deal_notes || '');
      const paid = a.paid != null ? !!a.paid : !!cur?.paid;
      const lines = [`ספק: ${sup.name}`];
      if (a.amount != null) lines.push(`סכום: ${money(amount)}`);
      if (a.deal_notes != null) lines.push(`תנאים: ${notes}`);
      if (a.paid != null) lines.push(paid ? 'שולם לספק ✓' : 'לא שולם');
      return card({ ...base, icon: '🤝', title: 'דיל ספק לאירוע', confirm: 'שמור', lines,
        calls: [{ method: 'PUT', path: `/api/leads/${lead.id}/suppliers/${sup.id}/deal`, body: { amount, notes, paid } }] });
    }

    case 'propose_checklist': {
      if (!lead) return { error: 'חסר ליד' };
      let items = CHECKLIST_FALLBACK;
      try { items = require('../routes/productionChecklist').ITEMS || items; } catch { /* keep the fallback */ }
      const item = str(a.item, 60);
      if (!items.includes(item)) return { question: `פריט לא מוכר. הפריטים בצ'ק ליסט: ${items.map(k => `${k}=${CHECKLIST_HE[k] || k}`).join(', ')}. קרא לכלי שוב עם המפתח המתאים.` };
      const { rows } = await pool.query('SELECT checked_at FROM production_checklist WHERE lead_id = $1 AND item_key = $2', [lead.id, item]);
      const on = !!rows[0]?.checked_at;
      return card({ ...base, icon: '☑️', title: "צ'ק ליסט הפקה", confirm: on ? 'בטל סימון' : 'סמן', lines: [`פריט: ${CHECKLIST_HE[item] || item}`, on ? 'כרגע מסומן — האישור יבטל את הסימון' : 'כרגע לא מסומן — האישור יסמן אותו'],
        calls: [{ method: 'POST', path: `/api/leads/${lead.id}/production-checklist/${item}`, body: {} }] });
    }

    case 'propose_open_document': {
      if (!lead) return { error: 'חסר ליד' };
      const kind = a.kind === 'offer' ? 'offer' : 'contract';
      const brief = str(a.brief, 4000);
      return { proposal: { kind: 'open', ...base, icon: '📄', title: kind === 'offer' ? 'הצעת מחיר עם העוזר' : 'חוזה עם העוזר', confirm: 'פתח',
        lines: ['נפתח חלון המסמך בכרטיס הליד, עם העוזר של המסמך.', ...(brief ? ['הטקסט שלמטה ימתין שם בתיבה — אפשר לתקן אותו לפני שממשיכים.'] : [])],
        ...(brief ? { text: brief } : {}), doc: kind, url: `/?lead=${lead.id}&doc=${kind}` } };
    }
  }
  return { error: 'פעולה לא מוכרת' };
}

// ── Executing a confirmed card ────────────────────────────────────────────────────────────────
// Only lead-card paths. Anything about users, auth, admin or settings is not here on purpose.
const ALLOWED = [
  ['PATCH', /^\/api\/leads\/\d+$/],
  ['POST',  /^\/api\/leads\/\d+\/contacts$/],
  ['PATCH', /^\/api\/leads\/\d+\/tasks\/\d+\/(complete|reschedule)$/],
  ['PATCH', /^\/api\/tasks\/\d+$/],
  ['POST',  /^\/api\/callbacks$/],
  ['POST',  /^\/api\/whatsapp\/send$/],
  ['POST',  /^\/api\/whatsapp\/send-file$/],
  ['POST',  /^\/api\/leads\/\d+\/email\/send$/],
  ['POST',  /^\/api\/leads\/\d+\/suppliers$/],
  ['PUT',   /^\/api\/leads\/\d+\/suppliers\/\d+\/deal$/],
  ['POST',  /^\/api\/leads\/\d+\/production-checklist\/[a-z_]+$/],
  ['POST',  /^\/api\/chat\/lessons$/], // Phase 224: a rule a manager taught the assistant (the route itself is managers-only)
];
// Fields a lead PATCH coming from the assistant may carry (no production manager, no free keys)
const LEAD_FIELDS = new Set(['name', 'phone', 'email', 'event_name', 'event_date', 'event_date_text', 'event_time', 'event_end_time', 'event_type', 'guest_count', 'budget',
  'stage', 'lost_reason', 'lost_reason_text', 'priority', 'assigned_to', 'notes', 'deposit_amount', 'deposit_date', 'deposit_confirmed', 'full_payment_amount', 'full_payment_date', 'full_payment_confirmed']);

function checkCall(c) {
  if (!c || typeof c !== 'object') return 'פעולה לא תקינה';
  const method = String(c.method || '').toUpperCase(), path = String(c.path || '');
  if (!ALLOWED.some(([m, re]) => m === method && re.test(path))) return 'הפעולה הזו לא זמינה דרך העוזר';
  if (method === 'PATCH' && /^\/api\/leads\/\d+$/.test(path)) {
    const bad = Object.keys(c.body || {}).filter(k => !LEAD_FIELDS.has(k));
    if (bad.length) return `שדה שאי אפשר לעדכן דרך העוזר: ${bad.join(', ')}`;
  }
  return null;
}

// calls: [{ method, path, body | form }] — run in order with the confirming user's own token.
async function runApiAction(req, calls, { port = process.env.PORT || 3001, fetchImpl = fetch } = {}) {
  const list = Array.isArray(calls) ? calls.slice(0, 4) : [];
  if (!list.length) return { status: 400, error: 'אין מה לבצע' };
  for (const c of list) { const bad = checkCall(c); if (bad) return { status: 403, error: bad }; }
  const auth = req.headers?.authorization || '';
  const done = [];
  for (const c of list) {
    const headers = { Authorization: auth };
    let body;
    if (c.form && typeof c.form === 'object') {
      body = new FormData();
      for (const [k, v] of Object.entries(c.form)) if (v != null && v !== '') body.append(k, String(v));
    } else { headers['Content-Type'] = 'application/json'; body = JSON.stringify(c.body || {}); }
    const r = await fetchImpl(`http://127.0.0.1:${port}${c.path}`, { method: String(c.method).toUpperCase(), headers, body });
    let data = null;
    try { data = await r.json(); } catch { /* no JSON body */ }
    if (!r.ok) return { status: r.status, error: data?.message || data?.error || `הפעולה נכשלה (${r.status})`, done };
    done.push(c.path);
  }
  return { ok: true, done };
}

module.exports = { TOOL_DEFS, buildProposal, runApiAction, checkCall, STAGES, PRIORITY };
