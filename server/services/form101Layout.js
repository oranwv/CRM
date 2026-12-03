// Phase 189 — tax form 101 (0101/130, updated 11.2025): where every answer goes on the official form.
//
// The form the Tax Authority publishes has no fillable fields, so the answers are printed over an
// image of its two pages (assets/form101/p1.png, p2.png — the PDF Oran supplied, at 150 dpi). This
// file is only the map: layout(data) → for each page a list of things to draw, in PDF points (the
// page is 595.275 × 841.89 pt, origin top-left). services/employeeDocs.js turns the list into HTML.
// Coordinates were read from the form's own text positions (pdftotext -bbox) and its cell ticks.
//   { k: 'text', x, y, s, align: 'r'|'l'|'c', size? }   x = right edge / left edge / centre, y = baseline
//   { k: 'cells', x, y, step, s }                        one character per cell, x = centre of the first
//   { k: 'check', x, y }                                 a mark centred on a checkbox
//   { k: 'img', x, y, w, h, src }                        the signature
const CELL = 11.37;
const digits = v => String(v || '').replace(/\D/g, '');
const dmy8 = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4) : '');
const dmy = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

const MARITAL = { single: [494, 284], married: [434, 284], divorced: [367, 284], widowed: [494, 297], separated: [447, 297] };
const INCOME_D = { monthly: 363, additional: 375, partial: 387, daily: 399, pension: 411, grant: 423 };          // part ד, x = 242
const INCOME_E = { monthly: [241, 496], additional: [241, 507], partial: [241, 518], daily: [123, 496], pension: [123, 507], grant: [123, 518] };
const CREDIT_Y = { 1: 47, '2a': 62, '2b': 84, 3: 102, 4: 129, 5: 168, 6: 191, 7: 214, 8: 273, 9: 322, 10: 340, 11: 365, 12: 388, 13: 404, 14: 419, 15: 443, 16: 457 };
// children by age group, for items 7 and 8 of part ח: [checkbox x, checkbox y, number x]
const KIDS7 = { born: [503, 235, 378], y1_2: [503, 247, 291], y3: [503, 259, 335], y4_5: [260, 237, 54], y6_17: [260, 247, 50], y18: [260, 258, 90] };
const KIDS8 = { born: [503, 283, 378], y1_2: [503, 295, 291], y3: [503, 306, 335], y4_5: [260, 285, 54], y6_17: [260, 295, 50] };

function ageGroups(children, year) {
  const g = { born: 0, y1_2: 0, y3: 0, y4_5: 0, y6_17: 0, y18: 0 };
  for (const c of children) {
    const age = year - Number(String(c.birth_date || '').slice(0, 4));
    if (age === 0) g.born++; else if (age <= 2) g.y1_2++; else if (age === 3) g.y3++; else if (age <= 5) g.y4_5++; else if (age <= 17) g.y6_17++; else if (age === 18) g.y18++;
  }
  return g;
}

// data: { year, employer: {name, address, phone, file}, emp: {first, last, id, birth, street, city, zip, phone, email},
//         start_date, a: the stored answers (employees.form101), signature: data URL | null }
function layout(data) {
  const p1 = [], p2 = [];
  const a = data.a || {}, emp = data.emp || {}, er = data.employer || {};
  const text = (p, x, y, s, align = 'r', size) => { if (s !== undefined && s !== null && String(s) !== '') p.push({ k: 'text', x, y, s: String(s), align, size }); };
  const cells = (p, x, y, s, step = CELL) => { if (s) p.push({ k: 'cells', x, y, step, s: String(s) }); };
  const check = (p, x, y) => p.push({ k: 'check', x, y });

  // ---- page 1 ------------------------------------------------------------------------------
  cells(p1, 228.7, 95, String(data.year || ''), 16.4);
  // א. the employer
  text(p1, 540, 180, er.name); text(p1, 410, 180, er.address, 'r', 8); text(p1, 170, 180, er.phone, 'c');
  cells(p1, 45.1, 180, digits(er.file).replace(/^9(?=\d{8}$)/, ''), 11.3);
  // ב. the employee
  cells(p1, 444.5, 231, digits(emp.id).padStart(9, '0'));
  text(p1, 434, 231, emp.last); text(p1, 311, 231, emp.first);
  cells(p1, 124.8, 231, dmy8(emp.birth)); cells(p1, 35.5, 231, dmy8(a.aliya_date));
  text(p1, 389, 255, emp.street, 'r', 8); text(p1, 203, 255, emp.city, 'r', 8); cells(p1, 34.6, 255, digits(emp.zip), 11.3);
  if (a.gender === 'male') check(p1, 533, 285); if (a.gender === 'female') check(p1, 533, 298);
  if (MARITAL[a.marital]) check(p1, ...MARITAL[a.marital]);
  check(p1, 314, a.resident === false ? 298 : 285);
  check(p1, 274, a.kibbutz ? 297 : 284); // "כן" = the second line (income is not passed on to the kibbutz); the employer corrects by hand if it is
  if (a.health_fund) { check(p1, 127, 296); text(p1, 72, 299, a.health_fund, 'r', 7); } else check(p1, 127, 283);
  text(p1, 372, 319, emp.email, 'l', 8);
  const ph = digits(emp.phone).replace(/^972/, '0');
  if (ph) { text(p1, 70, 319, ph.slice(0, 3), 'r'); text(p1, 82, 319, ph.slice(3), 'l'); }
  // ג. children (up to 12 rows)
  (a.children || []).slice(0, 12).forEach((c, i) => {
    const y = 397 + 21.6 * i;
    text(p1, 516, y, c.name, 'r', 8);
    cells(p1, 352.3, y, digits(c.id_number).padStart(9, '0').replace(/^0{9}$/, ''));
    cells(p1, 262.5, y, dmy8(c.birth_date), 11.2);
    if (c.in_custody) check(p1, 536.6, y - 3); if (c.gets_allowance) check(p1, 524.6, y - 3);
  });
  // ד. income from this employer
  if (INCOME_D[a.income_type]) check(p1, 242, INCOME_D[a.income_type]);
  cells(p1, 36.5, 390, dmy8(data.start_date), 11.2);
  // ה. other income
  if (a.other_income === 'none') check(p1, 241, 460);
  if (a.other_income === 'has') {
    check(p1, 241, 484);
    for (const t of a.other_types || []) if (INCOME_E[t]) check(p1, ...INCOME_E[t]);
    if (a.credit_points === 'here') check(p1, 240, 541); if (a.credit_points === 'elsewhere') check(p1, 240, 565);
    if (a.no_study_fund) check(p1, 240, 589); if (a.no_pension) check(p1, 240, 623);
  }
  // ו. the spouse
  if (a.marital === 'married' && a.spouse) {
    const sp = a.spouse;
    cells(p1, 444.5, 706, digits(sp.id_number)); text(p1, 434, 706, sp.last_name); text(p1, 311, 706, sp.first_name);
    cells(p1, 124.8, 706, dmy8(sp.birth_date));
    if (sp.income === 'none') check(p1, 414, 722);
    if (sp.income === 'work' || sp.income === 'other') { check(p1, 287, 722); check(p1, sp.income === 'work' ? 164 : 85, 722); }
  }

  // ---- page 2 ------------------------------------------------------------------------------
  text(p2, 134, 25, digits(emp.id).padStart(9, '0'), 'c');
  // ח. exemption / credit requests
  const cr = a.credits || {};
  if (a.resident !== false) check(p2, 516, CREDIT_Y[1]);
  for (const key of Object.keys(cr)) if (CREDIT_Y[key]) check(p2, key === '4' ? 517 : 516, CREDIT_Y[key]);
  if (cr[3]) { text(p2, 292, 104, dmy(cr[3].from), 'c', 8); text(p2, 436, 117, cr[3].settlement, 'r', 8); }
  if (cr[4]) text(p2, 368, 131, dmy(cr[4].from), 'c', 8);
  if (cr[14]) { text(p2, 220, 421, dmy(cr[14].from), 'c', 8); text(p2, 88, 421, dmy(cr[14].to), 'c', 8); }
  if (cr[16]) text(p2, 354, 459, cr[16].days, 'c', 8);
  const kids = ageGroups(a.children || [], Number(data.year));
  for (const [item, map] of [['7', KIDS7], ['8', KIDS8]]) {
    if (!cr[item]) continue;
    for (const [g, [bx, by, nx]] of Object.entries(map)) if (kids[g]) { check(p2, bx, by); text(p2, nx, by + 3, kids[g], 'c', 8); }
  }
  // ט. tax coordination
  if (a.coordination === 'no_income') check(p2, 518, 487);
  if (a.coordination === 'approved') check(p2, 518, 596);
  if (a.coordination === 'other') {
    check(p2, 518, 516);
    (a.other_employers || []).slice(0, 3).forEach((r, i) => {
      const y = 556 + 13.6 * i;
      text(p2, 536, y, r.name, 'r', 8); text(p2, 440, y, r.address, 'r', 8);
      text(p2, 243, y, digits(r.file_number).replace(/^9(?=\d{8}$)/, ''), 'l', 8);
      text(p2, 203, y, r.type, 'c', 7); text(p2, 137, y, r.monthly, 'c', 8); text(p2, 65, y, r.tax, 'c', 8);
    });
  }
  // י. the declaration
  text(p2, 183, 652, dmy(String(a.signed_at || '').slice(0, 10)), 'c');
  if (data.signature) p2.push({ k: 'img', x: 38, y: 637, w: 80, h: 17, src: data.signature });
  return [p1, p2];
}

module.exports = { layout, PAGE: { w: 595.275, h: 841.89 } };
