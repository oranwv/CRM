// Phase 180 — free text → contract clauses.
//
// Oran, 2.12.2026: "אני רוצה באופן כללי שיהיה ניתן להכניס טקסט חופשי בכל חלון, ושמשם AI ייקח את זה
// ויעשה את זה בחוזה" (his first case: commission tiers for a saleswoman). The manager types notes per
// topic in the onboarding form; this turns each topic's notes into formal Hebrew clauses, which
// employmentContract.js adds to the matching section. The model may only word what the notes say —
// it never adds a term — and anything it would have to guess comes back as a question in `notes`,
// which the manager sees above the contract before he sends it. If the call fails, the notes go into
// the contract as they were typed (failed: true), so nothing the manager wrote is ever dropped.
const { openai } = require('./openaiClient');

const MODEL = process.env.EMPLOYMENT_CONTRACT_MODEL || 'gpt-4.1';
const TOPICS = { hours: 'שעות העבודה (סעיף 6)', pay: 'השכר (סעיף 7)', commission: 'תוכנית עמלות המכירה (נספח ב)', general: 'תנאים נוספים (סעיף 15)' };

const SYSTEM = `You draft clauses for an Israeli personal employment agreement (הסכם עבודה אישי) of a small events venue.
The employer typed free-text notes, per topic. Turn each topic's notes into formal Hebrew contract clauses, in the style of the existing clauses you are shown.
Rules:
- Use only what the notes say. Never add a term, amount, date, percentage or condition that is not in the notes. Keep every number exactly as written.
- Call the parties "המעסיק" and "העובד". No clause numbers, no markdown, no headings. One idea per clause.
- Commission tiers: one clause that lists the tiers, each tier on its own line, then separate clauses for anything else the notes say about them.
- If something material is unclear — for example whether a tier's percentage applies to all of the sales or only to the part inside that tier, or over what period sales are counted — do NOT guess. Word the clause only as far as the notes go, and add a short question in Hebrew to "notes".
- If a term seems to give the employee less than Israeli law requires, still draft it, and add a note in Hebrew that names the law.
- Never mention tips.
Return JSON only: {"clauses": {"<topic key>": ["clause", "..."]}, "notes": ["..."]}. Include only the topic keys you were given.`;

const lines = t => String(t).split(/\n+/).map(x => x.trim()).filter(Boolean);

// extra = { hours, pay, commission, general } free text; context = what the model may lean on for style
async function draftClauses(extra, context) {
  const topics = Object.keys(TOPICS).filter(k => extra?.[k]);
  if (!topics.length) return null;
  const fallback = () => ({ clauses: Object.fromEntries(topics.map(k => [k, lines(extra[k])])), notes: [], failed: true, for: extra });
  try {
    const res = await openai('employment-contract').chat.completions.create({
      model: MODEL,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: JSON.stringify({
          employee: context.employee,
          topics: topics.map(k => ({ key: k, title: TOPICS[k], existing_clauses: context.existing?.[k] || [], notes: extra[k] })),
        }) },
      ],
    });
    const out = JSON.parse(res.choices?.[0]?.message?.content || '{}');
    const clauses = {};
    for (const k of topics) {
      const list = Array.isArray(out.clauses?.[k]) ? out.clauses[k].map(c => String(c).trim()).filter(Boolean).slice(0, 12) : [];
      clauses[k] = list.length ? list : lines(extra[k]); // a topic the model skipped keeps the manager's own words
    }
    const notes = Array.isArray(out.notes) ? out.notes.map(n => String(n).trim()).filter(Boolean).slice(0, 8) : [];
    return { clauses, notes, failed: false, for: extra };
  } catch (err) {
    console.error('[EmploymentClausesAI]', err.message);
    return fallback();
  }
}

module.exports = { draftClauses, TOPICS };
