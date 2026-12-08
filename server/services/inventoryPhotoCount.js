// Inventory count by photo (Phase 203 → 210, Oran 1–5.12.2026). ALL the photos of one count go to a
// vision model in ONE call, together with the drinks list; the model reports what it sees per
// product (columns, bottles seen, whether the end of a column is hidden, cartons…). The numbers
// shown to the worker are worked out HERE, not by the model:
//   - closed bottles only (Oran);
//   - bottles stand in columns front-to-back, the front bottle is the product, a full column holds
//     `per_column` bottles (4 unless the item says otherwise — the rosé stands 5 deep);
//   - where the end of a column is hidden the result is a range (what is seen … full columns);
//   - a range is saved as minimum + maximum, and חוסרים is calculated from the minimum (Oran).
// Why one call (Phase 210): with a call per photo, shelves that showed in several photos were
// counted several times (Gordon's 28–36 instead of 11) and one drink came back under several names
// (42 "drinks" in Oran's storeroom). Seeing all the photos together, the model picks one photo per
// product and gives it one name.
// Nothing is saved here: the client shows the summary, the worker confirms / corrects, and the
// numbers go into the run's items_state through the ordinary PUT /checklist-runs/:id.
const { openai } = require('./openaiClient');

const MODEL = 'gpt-4o';
const DEFAULT_PER_COLUMN = 4;
const MAX_PHOTOS = 24;
const LOCATIONS = { storeroom: 'מחסן', bar: 'בר', fridge: 'מקרר שתייה' };

const int = (v, max = 500) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= max ? n : 0;
};
const perColumnOf = (item) => {
  const n = Math.round(Number(item?.per_column));
  return Number.isFinite(n) && n >= 1 && n <= 24 ? n : DEFAULT_PER_COLUMN;
};
// One key per drink whatever the spelling: lower case, no punctuation, no vintage year.
const nameKey = (name) => String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'`´"״׳.]/g, '').replace(/[,\-–—]/g, ' ').replace(/\b(19|20)\d\d\b/g, ' ').replace(/\s+/g, ' ').trim();

function buildPrompt(items, location, photoCount) {
  const list = items.map((it, i) => `${i}: ${it.name}${it.unit ? ` (${it.unit})` : ''} — עד ${perColumnOf(it)} בטור`).join('\n');
  return `אתה סופר מלאי משקאות ב${LOCATIONS[location] || 'מחסן'} של מקום אירועים. מצורפות ${photoCount === 1 ? 'תמונה אחת' : `${photoCount} תמונות`} של אותו מקום, ממוספרות מ-1.
הבקבוקים עומדים על מדפים בטורים מהחזית לעומק: הבקבוק הקדמי הוא המוצר, ומאחוריו עומדים עוד בקבוקים מאותו מוצר. בטור מלא יש בדרך כלל ${DEFAULT_PER_COLUMN} בקבוקים.

חשוב מאוד — התמונות חופפות. אותו מדף ואותם בקבוקים מופיעים בכמה תמונות (במרכז של תמונה אחת ובקצה של אחרת). כל בקבוק פיזי נספר פעם אחת בלבד:
- עבור קודם על כל התמונות והבן איזה מדפים יש ואיזה תמונה מראה כל מדף הכי טוב.
- כשאותו מדף מצולם מכמה זוויות, השתמש בכל הזוויות יחד כדי להגיע לספירה אחת מדויקת: בקבוק שמוסתר בזווית אחת נראה לעתים בזווית אחרת, וסוף טור שלא רואים מקדימה נראה לעתים מהצד או מלמעלה.
- ספור את המוצר בתמונה שבה רואים אותו הכי טוב (כמה שיותר פקקים, מלמעלה), ואמת את המספר מול הזוויות האחרות. אם שתי זוויות נותנות מספר שונה, קבע לפי הזווית שבה רואים יותר, והשלם ממנה רק בקבוקים שבוודאות אינם נראים בזווית הראשונה. כתוב ב-photo את מספר התמונה הטובה ביותר.
- אל תחבר ספירות של אותם בקבוקים מתמונות שונות. רק אם אותו מוצר עומד בבירור בשני מקומות שונים (שני מדפים שונים, או מדף וארגזים) — חבר את שני המקומות.

רשימת המשקאות שכבר במלאי (מספר: שם — כמה בקבוקים נכנסים בטור מלא):
${list || '(הרשימה ריקה)'}

החזר JSON בלבד, במבנה:
{"photo_problems":[{"photo":number,"problem":"dark"|"blurry"|"no_bottles"}],
 "products":[{"item":number|null,"label":string,"photo":number,"columns":number,"seen":number,"back_hidden":boolean,"open":number,"cartons":number,"per_carton":number|null,"boxes":number,"sure":boolean,"note":string|null}],
 "unidentified":[{"photo":number,"description":string,"count":number,"candidates":[number],"box":[x1,y1,x2,y2]}]}

כללים:
- שורה אחת בלבד לכל מוצר. אותו מוצר לא מופיע פעמיים, גם אם התווית נראית קצת אחרת בתמונות שונות או שהיא בעברית בתמונה אחת ובאנגלית באחרת.
- item = המספר של המוצר ברשימה למעלה, אם הוא שם (גם אם השם ברשימה כתוב קצת אחרת או בשפה אחרת). אם הוא לא ברשימה — item:null.
- label: שם קצר וקבוע של המוצר — מותג וסוג, כמו שכתוב על התווית, בלי שנה, בלי נפח ובלי תיאורים: "Jack Daniel's", "Gordon's Gin", "Martini Bianco", "ערק עלית". בשפה של התווית.
- זיהוי המוצר רק לפי הבקבוק עצמו: תווית, צורה, צבע הפקק וצבע הנוזל. אל תסתמך על שלטים או כתב יד על המדף.
- columns: כמה טורים של המוצר עומדים זה לצד זה.
- seen: כמה בקבוקים סגורים של המוצר רואים בפועל (גוף או פקק) בכל הטורים יחד, בתמונה שבחרת. ספור פקקים אחד אחד. בקבוק עם פקק מקורי סגור נחשב מלא, גם אם הזכוכית כהה.
- back_hidden: true רק אם באמת אי אפשר לראות את סוף הטור (מוסתר לגמרי על ידי בקבוקים שלפניו, המדף שמעליו או קצה התמונה) בכל התמונות. אם רואים את הפקקים עד הקיר — false.
- open: בקבוקים פתוחים בבירור (נוזל נמוך, פקק מזיגה, פקק שאינו המקורי, בקבוק ריק). הם לא נכללים ב-seen.
- cartons: ארגזים סגורים של המוצר. per_carton: כמה בקבוקים בארגז אם כתוב עליו (למשל "12 bottles"), אחרת null.
- boxes: קופסאות מתנה סגורות של בקבוק בודד. הן לא נכללות ב-seen.
- sure: false רק אם אינך בטוח איזה מוצר זה.
- note: משפט קצר בעברית רק אם יש משהו שהסופר צריך לדעת. אחרת null.
- unidentified: רק בקבוקים סגורים ומלאים שבאמת אי אפשר לדעת איזה מוצר הם (רואים רק פקק או גב). לפני שאתה מדווח עליהם, בדוק אם תמונה אחרת מראה את אותם בקבוקים מזווית שבה אפשר לזהות. photo = מספר התמונה, count = כמה, description = מה רואים, candidates = מספרי פריטים מהרשימה שזה יכול להיות, box = המלבן בתמונה שמקיף אותם, כשברים מרוחב וגובה התמונה בין 0 ל-1: [שמאל, למעלה, ימין, למטה].
- כוסות, בקבוקים ריקים, קופסאות ריקות, שתייה קלה בבקבוקי פלסטיק וציוד אחר אינם נספרים ואינם מדווחים.`;
}

// [x1, y1, x2, y2] as fractions of the photo → the same, clamped and ordered; null when unusable.
// Shown to the worker as a frame on the photo, so he sees WHICH bottles were not identified.
function cleanBox(b) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every(n => typeof n === 'number' && Number.isFinite(n))) return null;
  const v = b.map(n => Math.min(1, Math.max(0, n)));
  const [x1, x2] = [Math.min(v[0], v[2]), Math.max(v[0], v[2])];
  const [y1, y2] = [Math.min(v[1], v[3]), Math.max(v[1], v[3])];
  return x2 - x1 < 0.02 || y2 - y1 < 0.02 ? null : [x1, y1, x2, y2].map(n => Math.round(n * 1000) / 1000);
}

// What the model saw → what the worker is shown. Pure (no I/O) so it is unit-testable.
//   items: [{ name, unit, per_column, prev }]  (prev = the count before this session, or null)
//   → { problems: [..], rows: [...], unlisted: [...], unidentified: [...] }
// row: { item, name, label, photo, min, max, reasons: [..], detail, open }   (photo = 0-based index)
// unlisted: the same rows for drinks that are not on the list (item: null, name = the label)
function resolveCounts(raw, items, photoCount = 1) {
  const photoIdx = (n) => { const i = Math.round(Number(n)) - 1; return Number.isInteger(i) && i >= 0 && i < photoCount ? i : null; };
  const out = { problems: [], rows: [], unidentified: [], unlisted: [] };
  for (const p of Array.isArray(raw?.photo_problems) ? raw.photo_problems : []) {
    if (['dark', 'blurry', 'no_bottles'].includes(p?.problem) && !out.problems.includes(p.problem)) out.problems.push(p.problem);
  }
  // A listed item is also found by its name: the model sometimes leaves item:null for a drink
  // that is on the list under a slightly different spelling.
  const itemByName = new Map(items.map((it, i) => [nameKey(it.name), i]));
  const byItem = new Map();
  for (const p of Array.isArray(raw?.products) ? raw.products : []) {
    if (!p || typeof p !== 'object') continue;
    const label = typeof p.label === 'string' ? p.label.trim().slice(0, 80) : '';
    let idx = Number.isInteger(p.item) && p.item >= 0 && p.item < items.length ? p.item : null;
    if (idx === null && label && itemByName.has(nameKey(label))) idx = itemByName.get(nameKey(label));
    const seen = int(p.seen), columns = int(p.columns, 60), cartons = int(p.cartons, 100), boxes = int(p.boxes, 100);
    if (idx === null && !(label && (seen || cartons || boxes))) continue;
    const key = idx === null ? `n:${nameKey(label)}` : idx;
    // Two rows for one drink = two places (the prompt forbids repeating the same bottles) — add up.
    const a = byItem.get(key) || { label, photo: null, columns: 0, seen: 0, back_hidden: false, open: 0, cartons: 0, per_carton: null, boxes: 0, sure: true, notes: [] };
    a.columns += columns; a.seen += seen; a.open += int(p.open); a.cartons += cartons; a.boxes += boxes;
    a.back_hidden = a.back_hidden || p.back_hidden === true;
    a.sure = a.sure && p.sure !== false;
    if (a.photo === null) a.photo = photoIdx(p.photo);
    const pc = Math.round(Number(p.per_carton));
    if (Number.isFinite(pc) && pc >= 1 && pc <= 48) a.per_carton = pc;
    if (typeof p.note === 'string' && p.note.trim()) a.notes.push(p.note.trim().slice(0, 160));
    if (!a.label) a.label = label;
    byItem.set(key, a);
  }

  const listed = (k) => typeof k === 'number';
  for (const [idx, a] of [...byItem.entries()].sort((x, y) => (listed(x[0]) && listed(y[0]) ? x[0] - y[0] : listed(y[0]) - listed(x[0])))) {
    const item = listed(idx) ? items[idx] : { name: a.label, prev: null };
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
    // A closed gift box counts as a bottle (Phase 210 — it used to turn the whole line into "0 to N").
    if (a.boxes) { min += a.boxes; max += a.boxes; parts.push(a.boxes === 1 ? 'קופסה סגורה אחת' : `${a.boxes} קופסאות סגורות`); }
    if (a.cartons) {
      const per = a.per_carton;
      if (per) { min += a.cartons * per; max += a.cartons * per; parts.push(`${a.cartons} ארגזים סגורים × ${per}`); }
      else { parts.push(`${a.cartons} ארגזים סגורים (לא נספרו — לא כתוב כמה בארגז)`); reasons.push('carton_size'); }
    }
    if (!a.sure) reasons.push('unsure_product');
    const prev = Number.isFinite(Number(item.prev)) && item.prev !== null ? Number(item.prev) : null;
    if (prev !== null && min > prev * 1.5 && min - prev >= 3) reasons.push('more_than_before');
    if (min === 0 && max === 0 && !a.cartons) continue; // only open bottles / nothing countable
    (listed(idx) ? out.rows : out.unlisted).push({
      item: listed(idx) ? idx : null, name: item.name, label: a.label, photo: a.photo, min, max,
      reasons, detail: parts.join(' · '), open: a.open, notes: a.notes, prev,
      columns: a.columns, seen: a.seen, per_column: depth, boxes: a.boxes, cartons: a.cartons,
    });
  }

  for (const u of Array.isArray(raw?.unidentified) ? raw.unidentified : []) {
    const count = int(u?.count, 200);
    if (!count) continue;
    const candidates = [...new Set((Array.isArray(u.candidates) ? u.candidates : []).filter(i => Number.isInteger(i) && i >= 0 && i < items.length))];
    const photo = photoIdx(u.photo) ?? (photoCount === 1 ? 0 : null);
    out.unidentified.push({ photo, description: typeof u.description === 'string' ? u.description.trim().slice(0, 120) : '', count, candidates, box: photo === null ? null : cleanBox(u.box) });
  }
  return out;
}

// images: [{ buffer, mime }] (all the photos of one count) → resolveCounts() result + { model }
async function countShelfPhotos(images, items, location) {
  const content = [{ type: 'text', text: buildPrompt(items, location, images.length) }];
  images.forEach((image, i) => {
    content.push({ type: 'text', text: `תמונה ${i + 1}:` });
    content.push({ type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.buffer.toString('base64')}`, detail: 'high' } });
  });
  const completion = await openai('inventory-photo-count').chat.completions.create({
    model: MODEL, max_tokens: 6000, temperature: 0, response_format: { type: 'json_object' },
    messages: [{ role: 'user', content }],
  }, { timeout: 8 * 60 * 1000, maxRetries: 0 }); // many photos in one call take minutes; a stuck call fails instead of waiting the SDK's 10 minutes × retries
  let parsed = {};
  try { parsed = JSON.parse(completion.choices[0].message.content || '{}'); } catch { parsed = {}; }
  return { ...resolveCounts(parsed, items, images.length), model: completion.model || MODEL };
}

module.exports = { countShelfPhotos, resolveCounts, buildPrompt, perColumnOf, nameKey, LOCATIONS, DEFAULT_PER_COLUMN, MAX_PHOTOS };
