// Event brief (Phase 149): the production document ("כלי הפקה") as a real PDF, and the
// assistant that fills the brief from the production-meeting notes.
//
// The brief is one JSONB object (event_briefs.data). Every key that existed before Phase 149
// keeps its name and its content — the new screen only groups the fields into sections and adds
// new keys next to them, so nothing written in an older brief is lost or moved.
const { biz } = require('./businessProfile');
const { openai } = require('./openaiClient');

const MODEL = process.env.BRIEF_ASSISTANT_MODEL || process.env.CONTRACT_ASSISTANT_MODEL || 'gpt-4.1';

// Fields the assistant may fill. kind: line (one-line input) | text (free text) | rows (time + text) | tasks.
const FIELDS = [
  { key: 'expected_guests',  label: 'מספר אורחים שצפוי להגיע', kind: 'line' },
  { key: 'payment_note',     label: 'הערה לגביית התשלום', kind: 'text' },
  { key: 'setup_rows',       label: 'לו"ז הקמות', kind: 'rows', hint: 'what happens before the event starts: staff arrival, deliveries, setting up, sound check' },
  { key: 'event_rows',       label: 'לו"ז אירוע', kind: 'rows', hint: 'the run of the event itself, from the reception to the end' },
  { key: 'team_notes',       label: 'הערות צוות', kind: 'text', hint: 'staffing: how many waiters / bartenders, who is still missing, names of staff that were mentioned' },
  { key: 'space_inner',      label: 'חלל פנימי', kind: 'text', hint: 'tables, dance floor, stage — inside' },
  { key: 'space_outer',      label: 'חלל חיצוני', kind: 'text' },
  { key: 'space_buffet',     label: 'אזור בופה', kind: 'text' },
  { key: 'seating_arrangement', label: 'צורת הושבה', kind: 'line' },
  { key: 'menu_selection',   label: 'בחירת מנות בתפריט', kind: 'text', hint: 'the dishes, one per line' },
  { key: 'food_service_style', label: 'צורת הגשת אוכל', kind: 'line' },
  { key: 'allergies',        label: 'אלרגיות של אורחים', kind: 'line' },
  { key: 'kitchen_notes',    label: 'דגשים למטבח', kind: 'text' },
  { key: 'cocktails',        label: 'קוקטיילים', kind: 'text' },
  { key: 'bar_notes',        label: 'דגשים לבר', kind: 'text' },
  { key: 'lighting',         label: 'תאורה', kind: 'text' },
  { key: 'music',            label: 'מוזיקה / DJ', kind: 'text' },
  { key: 'tasks',            label: 'משימות למנהל האירוע', kind: 'tasks', hint: 'things someone still has to do or check before / during the event' },
  { key: 'event_notes',      label: 'הערות על האירוע', kind: 'text' },
  { key: 'parking',          label: 'חניות', kind: 'line' },
  { key: 'accessibility',    label: 'נגישות', kind: 'line' },
  { key: 'projector',        label: 'מקרן', kind: 'line' },
  { key: 'microphone',       label: 'מיקרופון', kind: 'line' },
  { key: 'dj_station',       label: 'עמדת די ג\'יי', kind: 'line' },
  { key: 'safe',             label: 'כספת', kind: 'line' },
  { key: 'baby_chairs',      label: 'כיסא תינוק', kind: 'line' },
  { key: 'children_count',   label: 'כמות ילדים', kind: 'line' },
  { key: 'disabled_services', label: 'שירותי נכים', kind: 'line' },
  { key: 'ekom_paid',        label: 'האם שולם אקו"ם', kind: 'line' },
  { key: 'security_check_reminder', label: 'תיזכור על צ\'ק ביטחון', kind: 'line' },
  { key: 'decoration',       label: 'דקורציה לאירוע', kind: 'line' },
  { key: 'wedding_type',     label: 'סוג חתונה (הפוכה/קלאסית)', kind: 'line', wedding: true },
  { key: 'wine_for_ceremony', label: 'יין לחופה', kind: 'line', wedding: true },
  { key: 'bridal_suite',     label: 'חדר חתן כלה', kind: 'line', wedding: true },
  { key: 'ceremony_type',    label: 'חופה', kind: 'line', wedding: true },
  { key: 'ceremony_location', label: 'מיקום החופה', kind: 'line', wedding: true },
];
const FIELD_BY_KEY = Object.fromEntries(FIELDS.map(f => [f.key, f]));

const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const str = (v) => (v === null || v === undefined ? '' : String(v)).trim();
const cleanRows = (v) => (Array.isArray(v) ? v : [])
  .map(r => ({ time: str(r && r.time).slice(0, 20), text: str(r && r.text).slice(0, 500) }))
  .filter(r => r.time || r.text);
const cleanTasks = (v) => (Array.isArray(v) ? v : [])
  .map(t => ({ text: str(typeof t === 'string' ? t : t && t.text).slice(0, 500), done: !!(t && t.done) }))
  .filter(t => t.text);

// Saved value first, then the automatic one (lead card / contract).
function merged(brief, auto) {
  const d = brief || {}, a = auto || {};
  const v = (k) => (d[k] !== undefined && d[k] !== null ? d[k] : (a[k] ?? ''));
  return { d, a, v };
}

function fmtMoney(n) {
  const x = Number(n);
  return Number.isFinite(x) ? `${Math.round(x).toLocaleString('he-IL')} ₪` : '';
}

/* ───────────────────────── PDF ───────────────────────── */

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
const lines = (s) => str(s).split(/\r?\n/).map(x => x.trim()).filter(Boolean);
// Free text → paragraphs; lines the user started with -, • or * become bullets.
function textBlock(s) {
  const ls = lines(s);
  if (!ls.length) return '';
  let html = '', inList = false;
  for (const l of ls) {
    const m = l.match(/^[-•*]\s*(.+)$/);
    if (m) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${esc(m[1])}</li>`; }
    else { if (inList) { html += '</ul>'; inList = false; } html += `<p>${esc(l)}</p>`; }
  }
  return html + (inList ? '</ul>' : '');
}
const kv = (label, value) => (str(value) ? `<p><b>${esc(label)}:</b> ${esc(str(value))}</p>` : '');
// A short one-line answer sits next to its label; longer text gets a small heading above it.
const sub = (label, value) => {
  if (!str(value)) return '';
  const ls = lines(value);
  return ls.length === 1 && ls[0].length <= 60 && !/^[-•*]\s/.test(ls[0]) ? kv(label, ls[0]) : `<h4>${esc(label)}:</h4>${textBlock(value)}`;
};
const rowsBlock = (rows) => cleanRows(rows).map(r => `<p>${r.time ? `<span class="t">${esc(r.time)}</span> – ` : ''}${esc(r.text)}</p>`).join('');

function buildBriefHtml({ brief, auto, fonts }) {
  const { d, v } = merged(brief, auto);
  const cat = d.categorySuppliers || {};
  const names = (list) => (Array.isArray(list) ? list : []).map(s => [s.name, s.phone].filter(Boolean).join(' ')).filter(Boolean).join(', ');
  const isWedding = str(v('event_type')).includes('חתונה');

  const eventTitle = str(auto.event_name) || [str(v('event_type')), str(v('client_name'))].filter(Boolean).join(' – ') || 'אירוע';
  // the lead card keeps start and end apart; a value typed in the brief is used as written
  const hours = d.event_time === undefined && str(auto.event_time) && str(auto.event_end_time)
    ? `${str(auto.event_time)}–${str(auto.event_end_time)}` : str(v('event_time'));
  const dateLine = [str(v('day_of_week')) ? `יום ${str(v('day_of_week'))}` : '', str(v('event_date'))].filter(Boolean).join(', ');

  const sections = [];
  const add = (title, body) => { if (str(body)) sections.push({ title, body }); };

  // 1. פרטי האירוע
  add('פרטי האירוע', [
    kv('אירוע', auto.event_name),
    kv('לקוח', v('client_name')),
    kv('סוג אירוע', v('event_type')),
    (dateLine || hours) ? `<p>${dateLine ? `<b>תאריך:</b> ${esc(dateLine)}` : ''}${dateLine && hours ? ' | ' : ''}${hours ? `<b>שעות:</b> ${esc(hours)}` : ''}</p>` : '',
    kv('אורחים בחוזה', v('contract_guests')),
    kv('צפי אורחים', v('expected_guests')),
    kv('מנהל אירוע', v('event_manager')),
  ].join(''));

  // 2. גביית תשלום
  const paid = !!auto.full_payment_confirmed;
  const balance = Number(auto.balance);
  const hasBalance = !paid && Number.isFinite(balance) && balance > 0;
  add('דגש למנהל האירוע – גביית תשלום', [
    paid ? '<p><b>התקבל מלוא התשלום ✓</b></p>' : '',
    hasBalance ? `<p class="red">יתרת תשלום לגבייה: ${esc(fmtMoney(balance))}</p>` : '',
    textBlock(d.payment_note),
    hasBalance ? '<p class="red">באחריות מנהל האירוע לוודא שהתשלום התקבל במלואו לפני תחילת האירוע.</p><p><span class="cb"></span>אישור קבלת מלוא התשלום</p>' : '',
  ].join(''));

  // 3–4. לוחות זמנים
  add('לו"ז הקמות', rowsBlock(d.setup_rows) + textBlock(d.setup_schedule));
  add('לו"ז אירוע', rowsBlock(d.event_rows) + textBlock(d.event_schedule));

  // 5. צוות האירוע
  const external = (Array.isArray(d.suppliers) ? d.suppliers : [])
    .map(s => {
      const type = s.supplier_type === 'אחר' && str(s.custom_type) ? s.custom_type : s.supplier_type;
      const who = [str(s.name), str(s.phone)].filter(Boolean).join(' | ');
      return who ? kv(type || 'ספק', who) : '';
    }).join('');
  add('צוות האירוע', [
    kv('ברמנים', names(cat.bartenders)),
    kv('מלצרים', names(cat.waiters)),
    kv('קייטרינג', names(cat.catering)),
    kv('מאבטח', names(cat.security)),
    kv('מארחת', names(cat.hostess)),
    kv('ספקים נוספים', names(cat.other)),
    external,
    textBlock(d.team_notes),
  ].join(''));

  // 6. סקיצה והעמדת החלל
  add('סקיצה והעמדת החלל', [
    sub('חלל פנימי', d.space_inner), sub('חלל חיצוני', d.space_outer), sub('אזור בופה', d.space_buffet),
    kv('צורת הושבה', d.seating_arrangement),
  ].join(''));

  // 7. תפריט אוכל
  add('תפריט אוכל', [
    kv('תפריט', v('chef_menu')),
    textBlock(d.menu_selection),
    kv('צורת הגשה', d.food_service_style),
    kv('אלרגיות', d.allergies),
    sub('דגשים למטבח', d.kitchen_notes),
  ].join(''));

  // 8. תפריט בר
  add('תפריט בר', [
    kv('תפריט', v('bar_menu')),
    sub('קוקטיילים', d.cocktails),
    sub('דגשים לבר', d.bar_notes),
  ].join(''));

  // 9. תאורה ומוזיקה
  add('תאורה ומוזיקה', [sub('תאורה', d.lighting), sub('מוזיקה / DJ', d.music)].join(''));

  // 10. לוגיסטיקה וציוד
  add('לוגיסטיקה וציוד', FIELDS
    .filter(f => ['parking', 'accessibility', 'projector', 'microphone', 'dj_station', 'safe', 'baby_chairs', 'children_count',
      'disabled_services', 'ekom_paid', 'security_check_reminder', 'decoration'].includes(f.key) || (f.wedding && isWedding))
    .map(f => kv(f.label, d[f.key])).join(''));

  // 11. משימות למנהל האירוע (last, like a checklist to tick on paper)
  const tasks = cleanTasks(d.tasks);
  add('רשימת משימות למנהל האירוע', [
    hasBalance ? `<p><span class="cb"></span>לוודא קבלת ${esc(fmtMoney(balance))} לפני תחילת האירוע.</p>` : '',
    tasks.map(t => `<p><span class="cb${t.done ? ' on' : ''}">${t.done ? '✓' : ''}</span>${esc(t.text)}</p>`).join(''),
    sub('הערות על האירוע', d.event_notes),
  ].join(''));

  const body = sections.map((s, i) => `<section><h3>${i + 1}. ${esc(s.title)}</h3>${s.body}</section>`).join('');

  return `<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>כלי הפקה</title><style>
@font-face { font-family:'Alef'; src:url('data:font/truetype;base64,${fonts.regular}') format('truetype'); font-weight:normal; }
@font-face { font-family:'Alef'; src:url('data:font/truetype;base64,${fonts.bold}') format('truetype'); font-weight:bold; }
* { box-sizing:border-box; }
body { font-family:'Alef',Arial,sans-serif; font-size:11pt; color:#1f2937; direction:rtl; line-height:1.65; margin:0; }
h1 { font-size:19pt; color:#1e3a5f; margin:0 0 2pt; }
.subtitle { color:#475569; font-size:10.5pt; margin:0 0 12pt; }
section { margin:0 0 12pt; }
h3 { font-size:13pt; color:#1e3a5f; margin:0 0 4pt; break-after:avoid; }
h4 { font-size:11pt; color:#1e3a5f; margin:6pt 0 1pt; break-after:avoid; }
p { margin:0 0 2pt; white-space:pre-wrap; overflow-wrap:anywhere; }
ul { margin:0 0 2pt; padding:0 18pt 0 0; }
li { margin:0 0 1pt; overflow-wrap:anywhere; }
.red { color:#b91c1c; font-weight:bold; }
.t { font-weight:bold; unicode-bidi:plaintext; }
.cb { display:inline-block; width:10pt; height:10pt; border:1pt solid #475569; border-radius:2pt; margin-left:6pt; vertical-align:-1pt; font-size:8pt; line-height:8pt; text-align:center; }
</style></head><body>
<h1>כלי הפקה – ${esc(eventTitle)}</h1>
<p class="subtitle">${esc([biz().name, dateLine].filter(Boolean).join(' | '))}</p>
${body || '<p>הבריף עדיין ריק.</p>'}
</body></html>`;
}

function briefFileName(brief, auto) {
  const { v } = merged(brief, auto);
  const name = str(auto.event_name) || str(v('client_name')) || 'אירוע';
  return `כלי הפקה - ${name.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80)}.pdf`;
}

/* ───────────────────────── Assistant ───────────────────────── */

const SYSTEM = `You fill an event-production brief ("בריף אירוע") for an events venue from the notes or the
transcript of a production meeting with the customer. Everything you write is in Hebrew.

Rules:
- Use ONLY what the notes say. Never invent a detail, a time, a name, a number or a dish. If the notes
  do not cover a field, leave the field out.
- Put each detail in the single field it belongs to. Do not repeat the same detail in two fields.
- Keep the customer's own words and facts; write short, clear lines a shift manager can act on.
  In free-text fields put separate points on separate lines.
- Rows fields (schedules): one row per time, {"time":"19:00","text":"קבלת פנים"}. A time range goes in
  "time" as "20:00–23:00". Before-the-event preparations belong to setup_rows, the run of the event to event_rows.
- tasks: only real to-dos that someone still has to do or verify, each a short imperative line
  ("לשבץ שני מלצרים נוספים"). Not a summary of the event.
- One-line fields ("line") get a short answer (for example "כן, 2" or "לא").
- The CURRENT BRIEF shows what is already filled. Do not return a field whose content is already there.
  For a free-text or rows field that already has content, return ONLY the new lines to add.
  For a one-line field that already has a value, return it only if the notes clearly say something different.
- Prices and payment: a note about how / when the customer pays goes to payment_note. Never state a balance amount unless the notes say it.

Return JSON: {"fields": {"<key>": <value>, ...}, "summary": "<one short Hebrew sentence: what you found>", "missing": ["<short Hebrew question about an important thing the notes leave open>", ...]}
"missing" has at most 4 items and may be empty.`;

function fieldGuide(isWedding) {
  return FIELDS.filter(f => !f.wedding || isWedding)
    .map(f => `- ${f.key} (${f.kind}) — ${f.label}${f.hint ? ` — ${f.hint}` : ''}`).join('\n');
}

function currentState(brief, isWedding) {
  const out = {};
  for (const f of FIELDS) {
    if (f.wedding && !isWedding) continue;
    const val = brief[f.key];
    if (f.kind === 'rows') { const r = cleanRows(val); if (r.length) out[f.key] = r; }
    else if (f.kind === 'tasks') { const t = cleanTasks(val); if (t.length) out[f.key] = t.map(x => x.text); }
    else if (isStr(val)) out[f.key] = String(val).slice(0, 1500);
  }
  // the old free-text schedules sit next to the rows — the model should know they exist
  if (isStr(brief.setup_schedule)) out.setup_schedule_free_text = String(brief.setup_schedule).slice(0, 1500);
  if (isStr(brief.event_schedule)) out.event_schedule_free_text = String(brief.event_schedule).slice(0, 1500);
  return out;
}

const norm = (s) => str(s).replace(/[\s.,;:!?'"\-–—]+/g, ' ').trim();

// Turn the model's answer into a list of proposed changes. Nothing is applied here — the screen
// shows the list and the user approves it.
//   mode 'set'     — the field is empty, the value fills it
//   mode 'append'  — the field has content, the value is added under it
//   mode 'replace' — a one-line field that already holds a different value (unchecked by default)
function toChanges(fields, brief, isWedding) {
  const changes = [];
  for (const f of FIELDS) {
    if (f.wedding && !isWedding) continue;
    const raw = fields ? fields[f.key] : undefined;
    if (raw === undefined || raw === null) continue;
    const cur = brief[f.key];
    if (f.kind === 'rows') {
      const have = cleanRows(cur);
      const seen = new Set(have.map(r => norm(`${r.time} ${r.text}`)));
      const rows = cleanRows(raw).filter(r => !seen.has(norm(`${r.time} ${r.text}`)));
      if (rows.length) changes.push({ key: f.key, label: f.label, kind: 'rows', mode: have.length ? 'append' : 'set', value: rows });
    } else if (f.kind === 'tasks') {
      const have = cleanTasks(cur);
      const seen = new Set(have.map(t => norm(t.text)));
      const tasks = cleanTasks(raw).map(t => ({ text: t.text, done: false })).filter(t => !seen.has(norm(t.text)));
      if (tasks.length) changes.push({ key: f.key, label: f.label, kind: 'tasks', mode: have.length ? 'append' : 'set', value: tasks });
    } else {
      const value = (Array.isArray(raw) ? raw.map(str).filter(Boolean).join('\n') : str(raw)).slice(0, 3000);
      if (!value) continue;
      const existing = str(cur);
      if (!existing) { changes.push({ key: f.key, label: f.label, kind: f.kind, mode: 'set', value }); continue; }
      if (norm(existing) === norm(value) || norm(existing).includes(norm(value))) continue;
      if (f.kind === 'text') changes.push({ key: f.key, label: f.label, kind: 'text', mode: 'append', value, current: existing });
      else changes.push({ key: f.key, label: f.label, kind: 'line', mode: 'replace', value, current: existing });
    }
  }
  return changes;
}

async function proposeFill({ notes, brief, auto }) {
  const text = str(notes).slice(0, 24000);
  if (!text) throw new Error('אין טקסט לקרוא ממנו');
  const { v } = merged(brief, auto);
  const isWedding = str(v('event_type')).includes('חתונה');
  const context = [
    `EVENT: ${[str(auto.event_name), str(v('client_name')), str(v('event_type')), str(v('event_date')), str(v('event_time'))].filter(Boolean).join(' · ') || 'unknown'}`,
    `FIELDS YOU MAY FILL (key (kind) — Hebrew label — what belongs there):\n${fieldGuide(isWedding)}`,
    `CURRENT BRIEF (already filled):\n${JSON.stringify(currentState(brief || {}, isWedding))}`,
  ].join('\n\n');
  const res = await openai('brief-assistant').chat.completions.create({
    model: MODEL,
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'system', content: context },
      { role: 'user', content: `PRODUCTION MEETING NOTES:\n${text}` },
    ],
  });
  let out = {};
  try { out = JSON.parse(res.choices?.[0]?.message?.content || '{}'); } catch { out = {}; }
  const changes = toChanges(out.fields && typeof out.fields === 'object' ? out.fields : {}, brief || {}, isWedding);
  return {
    changes,
    summary: isStr(out.summary) ? out.summary.trim().slice(0, 400) : '',
    missing: (Array.isArray(out.missing) ? out.missing : []).filter(isStr).map(s => s.trim().slice(0, 200)).slice(0, 4),
  };
}

module.exports = { FIELDS, FIELD_BY_KEY, buildBriefHtml, briefFileName, proposeFill, toChanges, cleanRows, cleanTasks, fmtMoney };
