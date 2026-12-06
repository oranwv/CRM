// The user guide the general assistant answers "how do I… / where do I see…" from (Phase 217).
// Source: server/guide/user-guide.md — one topic per "# [id] title | audience | summary" heading.
// The assistant gets the list of topics in its prompt and reads the text of the ones it needs
// with the get_system_guide tool; what is not written there it must say it does not know.
const fs = require('fs');
const path = require('path');

// Who a topic is shown to. Managers see every topic.
const AUDIENCES = {
  all:        null,
  lead:       ['sales_manager', 'sales', 'production', 'production_manager'],
  sales:      ['sales_manager', 'sales'],
  production: ['production', 'production_manager', 'operations', 'operations_manager'],
  operations: ['operations', 'operations_manager', 'production', 'production_manager'],
  suppliers:  ['suppliers', 'suppliers_manager', 'production', 'production_manager', 'operations', 'operations_manager'],
  rsvp:       ['rsvp'],
  finance:    ['finance', 'finance_manager'],
  managers:   [],
};

let cache = null;
function load() {
  if (cache) return cache;
  const text = fs.readFileSync(path.join(__dirname, '..', 'guide', 'user-guide.md'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const topics = [];
  for (const block of text.split(/^(?=# \[)/m)) {
    const m = block.match(/^# \[([a-z-]+)\]\s*([^|\n]+)\|\s*([a-z]+)\s*\|\s*([^\n]+)\n([\s\S]*)$/);
    if (!m) continue;
    topics.push({ id: m[1], title: m[2].trim(), audience: AUDIENCES[m[3]] === undefined ? 'managers' : m[3], summary: m[4].trim(), body: m[5].trim() });
  }
  cache = topics;
  return topics;
}

function canSee(topic, roles) {
  if (roles.includes('admin') || roles.includes('manager')) return true;
  const allowed = AUDIENCES[topic.audience];
  return allowed === null || allowed.some(r => roles.includes(r));
}

function topicsFor(roles) { return load().filter(t => canSee(t, roles)); }

// The list that goes into the system prompt.
function indexText(roles) {
  return topicsFor(roles).map(t => `- ${t.id} — ${t.title}: ${t.summary}`).join('\n');
}

// The text of up to four topics, for the tool result.
function read(ids, roles) {
  const mine = topicsFor(roles);
  const wanted = [...new Set((Array.isArray(ids) ? ids : [ids]).map(x => String(x || '').trim()))].slice(0, 4);
  const found = wanted.map(id => mine.find(t => t.id === id)).filter(Boolean);
  if (!found.length) return { found: [], text: '' };
  return { found: found.map(t => t.id), text: found.map(t => `## ${t.title}\n${t.body}`).join('\n\n') };
}

function toolDef(roles) {
  return {
    type: 'function',
    function: {
      name: 'get_system_guide',
      description: 'מחזיר את מדריך המשתמש של המערכת לנושאים שנבחרו. חובה לקרוא לפני כל תשובה על "איך עושים", "איפה רואים", "איפה נמצא", "מה זה" או "האם אפשר" במערכת. בחר את הנושא או הנושאים (עד 4) שהכי קרובים לשאלה מתוך רשימת הנושאים.',
      parameters: {
        type: 'object',
        properties: { topics: { type: 'array', items: { type: 'string', enum: topicsFor(roles).map(t => t.id) }, description: 'מזהי הנושאים מהרשימה' } },
        required: ['topics'],
      },
    },
  };
}

// A question about using the system (not about the business's data): the first model turn is then
// made to open the guide, so the answer cannot be written from the model's imagination.
const HOWTO = /(^|[\s"'(])(איך|כיצד|איפה|היכן|מאיפה|באיזה מסך|באיזו לשונית|מה זה|מה ההבדל|האם אפשר|האם ניתן|אפשר ל|ניתן ל|אין מסך|אין כזה|אין כפתור|לא קיים|לא מוצא|לא מצאתי|לא רואה את|how do|where)/i;
function isHowTo(message) { return HOWTO.test(String(message || '')); }

module.exports = { indexText, read, toolDef, isHowTo, topicsFor };
