// Inventory count by photo (Phase 203, Oran 1–5.12.2026). A shelf photo goes to a vision model
// together with the checklist's items; the model reports WHAT IT SEES per product (columns, bottles
// visible, whether the back of a column is hidden, cartons…). The numbers shown to the worker are
// worked out HERE, not by the model:
//   - closed bottles only (Oran);
//   - bottles stand in columns front-to-back, the front bottle is the product, a full column holds
//     `per_column` bottles (4 unless the item says otherwise — the rosé stands 5 deep);
//   - where the back of a column is hidden the result is a range (what is seen … full columns) and
//     the worker is asked; every other doubt becomes a question too — the model's own confidence is
//     not trusted alone;
//   - a range is saved as minimum + maximum, and חוסרים is calculated from the minimum (Oran).
// Nothing is saved here: the client shows the result, the worker confirms / corrects, and the
// numbers go into the run's items_state through the ordinary PUT /checklist-runs/:id.
const { openai } = require('./openaiClient');

const MODEL = 'gpt-4o';
const DEFAULT_PER_COLUMN = 4;
const LOCATIONS = { storeroom: 'מחסן', bar: 'בר', fridge: 'מקרר שתייה' };

const int = (v, max = 500) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= max ? n : 0;
};
const perColumnOf = (item) => {
  const n = Math.round(Number(item?.per_column));
  return Number.isFinite(n) && n >= 1 && n <= 24 ? n : DEFAULT_PER_COLUMN;
};

function buildPrompt(items, location) {
  const list = items.map((it, i) => `${i}: ${it.name}${it.unit ? ` (${it.unit})` : ''} — עד ${perColumnOf(it)} בטור`).join('\n');
  return `אתה סופר מלאי משקאות מתמונה של מדף אחד ב${LOCATIONS[location] || 'מחסן'} של מקום אירועים.
הבקבוקים עומדים בטורים מהחזית לעומק: הבקבוק הקדמי הוא המוצר, ומאחוריו עומדים עוד בקבוקים מאותו מוצר.

רשימת הפריטים של המלאי (מספר: שם — כמה בקבוקים נכנסים בטור מלא):
${list}

דווח רק מה שאתה רואה בפועל. אל תשלים ואל תנחש מספרים — את החישוב עושה המערכת.
החזר JSON בלבד, במבנה:
{"photo_problem":null|"dark"|"blurry"|"several_shelves"|"no_bottles",
 "products":[{"item":number|null,"label":string,"columns":number,"seen":number,"back_hidden":boolean,"open":number,"fill_unclear":number,"cartons":number,"per_carton":number|null,"boxes":number,"sure":boolean,"note":string|null}],
 "unidentified":[{"description":string,"count":number,"candidates":[number]}]}

כללים:
- שורה אחת לכל מוצר שמופיע בתמונה. item = המספר שלו ברשימה; אם המוצר לא ברשימה — item:null ושם המוצר ב-label.
- label: מה שקראת על התווית (מותג וסוג), בקצרה.
- זיהוי המוצר רק לפי הבקבוק עצמו: תווית, צורה, צבע הפקק וצבע הנוזל. אל תסתמך על שלטים או כתב יד על המדף.
- ספור רק את המדף שבמרכז התמונה. בקבוקים שנראים בקצה מדף אחר (מעל או מתחת) אינם נספרים.
- columns: כמה טורים של המוצר עומדים זה לצד זה.
- seen: כמה בקבוקים סגורים ומלאים של המוצר נראים בפועל (גוף או פקק), בכל הטורים יחד.
- back_hidden: true אם יש טור שאי אפשר לראות מה עומד בסופו (מוסתר על ידי בקבוקים, מדף, עמוד או קצה התמונה).
- open: בקבוקים פתוחים או חסרים (נוזל נמוך מהצוואר, פקק מזיגה, פקק שונה מהמקורי). הם לא נכללים ב-seen.
- fill_unclear: בקבוקים כהים או אטומים שנספרו ב-seen אבל אי אפשר לראות אם הם מלאים.
- cartons: ארגזים סגורים של המוצר. per_carton: כמה בקבוקים בארגז אם כתוב עליו (למשל "12 bottles"), אחרת null.
- boxes: קופסאות מתנה / קרטון של בקבוק בודד, סגורות. הן לא נכללות ב-seen.
- sure: false אם אינך בטוח בזיהוי המוצר.
- note: משפט קצר בעברית רק אם יש משהו שהסופר צריך לדעת (למשל "פקק כחול, נראה פתוח"). אחרת null.
- unidentified: בקבוקים שרואים מהם רק פקק או חלק ואי אפשר לדעת איזה מוצר הם. count = כמה, description = מה רואים (למשל "פקק ירוק בשורה האחורית"), candidates = מספרי הפריטים מהרשימה שזה יכול להיות.
- כוסות, קופסאות ריקות וציוד אחר אינם נספרים.`;
}

// What the model saw → what the worker is shown. Pure (no I/O) so it is unit-testable.
//   items: [{ name, unit, per_column, prev }]  (prev = the count before this session, or null)
//   → { photo_problem, rows: [...], unidentified: [...], unlisted: [...] }
// row: { item, name, label, min, max, suggested, status: 'clear'|'ask', reasons: [..], detail, open }
function resolveCounts(raw, items) {
  const problems = ['dark', 'blurry', 'several_shelves', 'no_bottles'];
  const out = { photo_problem: problems.includes(raw?.photo_problem) ? raw.photo_problem : null, rows: [], unidentified: [], unlisted: [] };
  const byItem = new Map();
  for (const p of Array.isArray(raw?.products) ? raw.products : []) {
    if (!p || typeof p !== 'object') continue;
    const idx = Number.isInteger(p.item) && p.item >= 0 && p.item < items.length ? p.item : null;
    const label = typeof p.label === 'string' ? p.label.trim().slice(0, 80) : '';
    const seen = int(p.seen), columns = int(p.columns, 60), cartons = int(p.cartons, 100), boxes = int(p.boxes, 100);
    if (idx === null) {
      if (label && (seen || cartons || boxes)) out.unlisted.push({ label, count: seen + boxes, cartons });
      continue;
    }
    // The model sometimes returns one product twice (front row / back row) — add them up.
    const a = byItem.get(idx) || { label, columns: 0, seen: 0, back_hidden: false, open: 0, fill_unclear: 0, cartons: 0, per_carton: null, boxes: 0, sure: true, notes: [] };
    a.columns += columns; a.seen += seen; a.open += int(p.open); a.fill_unclear += int(p.fill_unclear);
    a.cartons += cartons; a.boxes += boxes;
    a.back_hidden = a.back_hidden || p.back_hidden === true;
    a.sure = a.sure && p.sure !== false;
    const pc = Math.round(Number(p.per_carton));
    if (Number.isFinite(pc) && pc >= 1 && pc <= 48) a.per_carton = pc;
    if (typeof p.note === 'string' && p.note.trim()) a.notes.push(p.note.trim().slice(0, 160));
    if (!a.label) a.label = label;
    byItem.set(idx, a);
  }

  for (const [idx, a] of [...byItem.entries()].sort((x, y) => x[0] - y[0])) {
    const item = items[idx];
    const depth = perColumnOf(item);
    const capacity = a.columns * depth;
    const reasons = [];
    let min = a.seen, max = a.seen;
    // A column whose end is hidden may be full: the count lies between what is seen and full columns.
    if (a.back_hidden && capacity > a.seen) { max = capacity; reasons.push('hidden'); }
    // More bottles than the columns can hold — the model miscounted columns or bottles.
    if (a.columns > 0 && a.seen > capacity) reasons.push('over_capacity');
    const parts = [];
    if (a.columns > 0 || a.seen > 0) {
      const full = Math.floor(a.seen / depth), rest = a.seen % depth;
      parts.push(a.columns > 0 && !reasons.includes('over_capacity') && a.columns === Math.ceil(a.seen / depth)
        ? (rest ? `${full ? `${full} ${full === 1 ? 'טור מלא' : 'טורים מלאים'} ועוד ` : ''}${full ? `${rest} בטור האחרון` : rest === 1 ? 'בקבוק אחד' : `${rest} בקבוקים`}` : `${full} ${full === 1 ? 'טור מלא' : 'טורים מלאים'}`)
        : `${a.seen} נראים${a.columns ? ` ב-${a.columns} טורים` : ''}`);
    }
    if (a.boxes) { min += a.boxes; max += a.boxes; parts.push(`${a.boxes} קופסאות סגורות`); reasons.push('boxes'); }
    if (a.cartons) {
      const per = a.per_carton;
      if (per) { min += a.cartons * per; max += a.cartons * per; parts.push(`${a.cartons} ארגזים סגורים × ${per}`); }
      else { parts.push(`${a.cartons} ארגזים סגורים (לא נספרו — לא כתוב כמה בארגז)`); reasons.push('carton_size'); }
    }
    if (a.fill_unclear) reasons.push('fill_unclear');
    if (!a.sure) reasons.push('unsure_product');
    const prev = Number.isFinite(Number(item.prev)) && item.prev !== null ? Number(item.prev) : null;
    if (prev !== null && min > prev * 1.5 && min - prev >= 3) reasons.push('more_than_before');
    if (min === 0 && max === 0 && !a.cartons) continue; // only open bottles / nothing countable
    out.rows.push({
      item: idx, name: item.name, label: a.label, min, max, suggested: min,
      status: reasons.length ? 'ask' : 'clear', reasons, detail: parts.join(' · '),
      open: a.open, fill_unclear: a.fill_unclear, notes: a.notes, prev,
      columns: a.columns, seen: a.seen, per_column: depth,
    });
  }

  for (const u of Array.isArray(raw?.unidentified) ? raw.unidentified : []) {
    const count = int(u?.count, 200);
    if (!count) continue;
    const candidates = [...new Set((Array.isArray(u.candidates) ? u.candidates : []).filter(i => Number.isInteger(i) && i >= 0 && i < items.length))];
    out.unidentified.push({ description: typeof u.description === 'string' ? u.description.trim().slice(0, 120) : '', count, candidates });
  }
  return out;
}

// image: { buffer, mime } → resolveCounts() result + { model }
async function countShelfPhoto(image, items, location) {
  const content = [
    { type: 'text', text: buildPrompt(items, location) },
    { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.buffer.toString('base64')}`, detail: 'high' } },
  ];
  const completion = await openai('inventory-photo-count').chat.completions.create({
    model: MODEL, max_tokens: 2500, temperature: 0, response_format: { type: 'json_object' },
    messages: [{ role: 'user', content }],
  });
  let parsed = {};
  try { parsed = JSON.parse(completion.choices[0].message.content || '{}'); } catch { parsed = {}; }
  return { ...resolveCounts(parsed, items), model: completion.model || MODEL };
}

module.exports = { countShelfPhoto, resolveCounts, buildPrompt, perColumnOf, LOCATIONS, DEFAULT_PER_COLUMN };
