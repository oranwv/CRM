// Phase 240 — financial insights for the כספים area.
//
// Built on what the reconciliation already keeps: every bank / CAL / MAX row of every period
// (`finance_period_entries`). Nothing new has to be uploaded for the expense side.
//   - expense breakdown by category / merchant / month
//   - fixed (recurring) charges, the small ones worth a look, and fixed charges that went up
//   - double charges and first-time merchants
//   - income breakdown — ONLY from what the business chose to upload (income reports, or the
//     credits of bank statements when the owner allowed it). Never from the CRM's own payments.
// Every insight has a stable key so a task (ניהול משימות, category כספים) is created once.
const pool = require('../db/pool');

const CATEGORIES = {
  suppliers: 'ספקים ומזון', staff: 'שכר וכוח אדם', rent: 'שכירות, ארנונה ומבנה', utilities: 'חשמל, מים וגז',
  telecom: 'תקשורת', software: 'תוכנות ומנויים', marketing: 'שיווק ופרסום', insurance: 'ביטוח',
  fees: 'עמלות בנק ואשראי', taxes: 'מסים ורשויות', vehicle: 'רכב ונסיעות', equipment: 'ציוד ותחזוקה', other: 'אחר',
};

// The bank row that pays a card company is the sum of rows we already have from the card file.
const CARD_TOTALS = ['מקס איט', 'max it', 'לאומי קארד', 'ישראכרט', 'כאל', 'כא"ל', 'דינרס', 'דיינרס', 'אמריקן אקספרס', 'ויזה'];

// First match wins — order matters ("ביטוח לאומי" is a tax, not insurance).
const RULES = [
  ['taxes', ['ביטוח לאומי', 'מע"מ', 'מעמ', 'מס הכנסה', 'רשות המסים', 'רשות המיסים', 'עיריית', 'עירית', 'אגרה', 'קנס']],
  ['staff', ['משכורת', 'שכר', 'חלק משכר', 'החזר הוצאות', 'פנסיה', 'קרן השתלמות']],
  ['fees', ['עמלה', 'עמלת', 'עמלות', 'דמי ניהול', 'דמי כרטיס', 'ריבית', 'הקצאת אשראי']],
  ['telecom', ['בזק', 'גולן טלקום', 'פרטנר', 'סלקום', 'פלאפון', 'הוט מובייל', 'hot mobile', 'הוט ', 'hot ', '019', '012', 'yes ', 'רמי לוי תקשורת', 'we4g', 'אקספון']],
  ['utilities', ['חברת החשמל', 'חשמל', 'מי אביבים', 'תאגיד מים', 'מים ', 'אמישראגז', 'פזגז', 'סופרגז', 'גז ']],
  ['rent', ['שכירות', 'שכ"ד', 'ארנונה', 'ועד בית', 'דמי שכירות']],
  ['marketing', ['google ads', 'googleads', 'google *ads', 'google*ads', 'facebk', 'facebook', 'meta ', 'instagram', 'tiktok', 'פייסבוק', 'פרסום', 'קולאיוונט', 'call event']],
  ['software', ['google', 'apple.com', 'apple ', 'microsoft', 'openai', 'anthropic', 'claude', 'canva', 'adobe', 'dropbox', 'spotify', 'netflix', 'zoom', 'wix', 'railway', 'supabase', 'twilio', 'green-api', 'greenapi', 'github', 'חשבונית ירוקה', 'icount', 'invoice4u', 'monday']],
  ['insurance', ['ביטוח', 'הראל', 'מגדל', 'הפניקס', 'מנורה', 'כלל ביטוח', 'איילון', 'שומרה', 'aig']],
  ['vehicle', ['דלק', 'פז ', 'סונול', 'דור אלון', 'ten ', 'חניה', 'חניון', 'פנגו', 'סלופארק', 'כביש 6', 'רכבת', 'gett', 'yango', 'מונית']],
];

const round2 = n => Math.round(n * 100) / 100;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return `${HE_MONTHS[m - 1]} ${y}`; };

// One merchant = one key, however the row was printed this month.
function merchantKey(name) {
  return String(name || '').toLowerCase()
    .replace(/בע"?מ|בע''מ|ltd\.?|inc\.?|llc/g, ' ')
    .replace(/[*#]+\s*\d+/g, ' ')          // "PAYPAL *1234"
    .replace(/(?<![\w\u0590-\u05FF])(?=[a-z\u0590-\u05FF]*\d)(?=\d*[a-z\u0590-\u05FF])[a-z\u0590-\u05FF\d]{5,}(?![\w\u0590-\u05FF])/g, ' ') // ids such as "p1a2b3c4" after the name
    .replace(/\d{4,}/g, ' ')               // reference numbers
    .replace(/["'`׳״.,()\-_/\\|:]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function ruleCategory(text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  for (const [cat, words] of RULES) if (words.some(w => t.includes(w.toLowerCase()))) return cat;
  return null;
}

// ── loading ──────────────────────────────────────────────────────────────────
// A charge can sit in two periods when their files overlap; per fingerprint the period with the
// most copies wins (a real same-day double charge inside one file is kept).
async function loadExpenses() {
  const { rows } = await pool.query(
    `SELECT period_id, source, entry_date, name, description, amount, fingerprint, card_last4
     FROM finance_period_entries WHERE entry_date IS NOT NULL`);
  const byFp = new Map();
  for (const r of rows) {
    if (!byFp.has(r.fingerprint)) byFp.set(r.fingerprint, new Map());
    const per = byFp.get(r.fingerprint);
    if (!per.has(r.period_id)) per.set(r.period_id, []);
    per.get(r.period_id).push(r);
  }
  const out = [];
  for (const per of byFp.values()) out.push(...[...per.values()].reduce((a, b) => (b.length > a.length ? b : a)));
  return out.map(r => {
    const d = new Date(r.entry_date);
    const text = `${r.name || ''} ${r.description || ''}`;
    return {
      source: r.source, date: d, month: ym(d), day: `${ym(d)}-${String(d.getDate()).padStart(2, '0')}`,
      name: (r.name || r.description || '').trim() || 'ללא שם', text,
      amount: Number(r.amount), card: r.card_last4 || null, key: merchantKey(r.name || r.description),
    };
  }).filter(e => e.key && e.amount > 0 &&
    !(e.source === 'bank' && CARD_TOTALS.some(w => e.text.toLowerCase().includes(w.toLowerCase()))));
}

async function loadCategoryMap() {
  const { rows } = await pool.query('SELECT merchant_key, category FROM finance_merchant_categories');
  return new Map(rows.map(r => [r.merchant_key, r.category]));
}

// ── AI categorisation of merchants no rule knows (once per merchant, in the background) ──────
let classifying = false;
async function classifyUnknown(merchants) {
  if (classifying || !merchants.length || !process.env.OPENAI_API_KEY) return;
  classifying = true;
  try {
    const { openai } = require('./openaiClient');
    for (let i = 0; i < merchants.length && i < 400; i += 80) {
      const batch = merchants.slice(i, i + 80);
      const r = await openai('finance-insights').chat.completions.create({
        model: 'gpt-4o-mini', max_tokens: 2500, temperature: 0, response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: `אתה מסווג הוצאות של עסק ישראלי (אולם אירועים) לפי שם בית העסק. הקטגוריות: ${Object.entries(CATEGORIES).map(([k, l]) => `${k} = ${l}`).join('; ')}. החזר JSON: {"items":[{"i":<מספר>,"c":"<מפתח קטגוריה>"}]}. כשלא ברור — other.` },
          { role: 'user', content: batch.map((m, j) => `${j}. ${m.name}`).join('\n') },
        ],
      });
      let items = [];
      try { items = JSON.parse(r.choices[0].message.content).items || []; } catch { /* skip the batch */ }
      const keys = [], cats = [];
      for (const it of items) {
        const m = batch[Number(it.i)];
        if (m && CATEGORIES[it.c]) { keys.push(m.key); cats.push(it.c); }
      }
      if (keys.length) {
        await pool.query(
          `INSERT INTO finance_merchant_categories (merchant_key, category, source)
           SELECT u.k, u.c, 'ai' FROM unnest($1::text[], $2::text[]) AS u(k, c)
           ON CONFLICT (merchant_key) DO NOTHING`, [keys, cats]);
      }
    }
  } catch (err) {
    console.error('[FinanceInsights] classify error:', err.message);
  } finally { classifying = false; }
}

// ── the insights ─────────────────────────────────────────────────────────────
function analyse(all, catMap, months) {
  const monthsAll = [...new Set(all.map(e => e.month))].sort();
  if (!monthsAll.length) return { empty: true };
  const range = monthsAll.slice(-months);
  const inRange = new Set(range);
  const lastMonth = monthsAll[monthsAll.length - 1];
  const recent2 = new Set(monthsAll.slice(-2));

  const catOf = (e) => catMap.get(e.key) || ruleCategory(e.text) || 'other';
  const unknown = new Map();
  for (const e of all) { e.category = catOf(e); if (!catMap.has(e.key) && !ruleCategory(e.text)) unknown.set(e.key, { key: e.key, name: e.name }); }

  const cur = all.filter(e => inRange.has(e.month));
  const total = cur.reduce((s, e) => s + e.amount, 0);
  const sumBy = (list, f) => { const m = new Map(); for (const e of list) m.set(f(e), (m.get(f(e)) || 0) + e.amount); return m; };

  const byCategory = [...sumBy(cur, e => e.category)].map(([c, a]) => ({ key: c, label: CATEGORIES[c] || c, amount: round2(a), pct: total ? Math.round((a / total) * 100) : 0 }))
    .sort((a, b) => b.amount - a.amount);
  const names = new Map(); for (const e of all) names.set(e.key, e.name);
  const topMerchants = [...sumBy(cur, e => e.key)].map(([k, a]) => ({ key: k, name: names.get(k), amount: round2(a), pct: total ? Math.round((a / total) * 100) : 0, category: CATEGORIES[catMap.get(k) || ruleCategory(names.get(k)) || 'other'] }))
    .sort((a, b) => b.amount - a.amount).slice(0, 12);
  const SRC = { bank: 'בנק', cal: 'כאל', max: 'מקס' };
  const bySource = [...sumBy(cur, e => e.source)].map(([s, a]) => ({ key: s, label: SRC[s] || s, amount: round2(a), pct: total ? Math.round((a / total) * 100) : 0 }))
    .sort((a, b) => b.amount - a.amount);
  const perMonth = sumBy(cur, e => e.month);
  const byMonth = range.map(m => ({ month: m, label: monthLabel(m), amount: round2(perMonth.get(m) || 0) }));

  // per merchant, per month
  const perMerchant = new Map();
  for (const e of all) {
    if (!perMerchant.has(e.key)) perMerchant.set(e.key, new Map());
    const mm = perMerchant.get(e.key);
    if (!mm.has(e.month)) mm.set(e.month, []);
    mm.get(e.month).push(e);
  }

  const recurring = [], hikes = [];
  for (const [key, mm] of perMerchant) {
    const ms = [...mm.keys()].sort();
    if (ms.length < 3 || !recent2.has(ms[ms.length - 1])) continue;
    const single = ms.filter(m => mm.get(m).length === 1);
    if (single.length / ms.length < 0.75) continue;                       // a supplier, not a fixed charge
    const series = ms.map(m => ({ month: m, amount: mm.get(m).reduce((s, e) => s + e.amount, 0) / mm.get(m).length }));
    const amounts = series.map(s => s.amount);
    const med = median(amounts);
    const near = amounts.filter(a => Math.abs(a - med) <= med * 0.25).length;
    const last = series[series.length - 1];
    const sample = mm.get(last.month)[0];
    const category = sample.category;
    const usage = category === 'utilities' || category === 'marketing';  // electricity / water / ad spend move with use
    if (category === 'staff' || category === 'taxes') continue;           // wages and taxes are not charges to shop around for
    if (near / amounts.length < 0.6 && !usage) continue;
    const item = {
      key, name: sample.name, category: CATEGORIES[category], categoryKey: category, monthly: round2(last.amount), yearly: round2(last.amount * 12),
      months: ms.length, source: SRC[sample.source] || sample.source, card: sample.card, usage,
      history: series.slice(-6).map(s => ({ month: s.month, label: monthLabel(s.month).split(' ')[0], amount: round2(s.amount) })),
    };
    recurring.push(item);

    if (usage) continue;
    // the step up: how long has the last price been charged, and what was paid before it
    let i = series.length - 1;
    while (i > 0 && Math.abs(series[i - 1].amount - last.amount) <= last.amount * 0.01) i--;
    const before = series.slice(Math.max(0, i - 3), i).map(s => s.amount);
    if (!before.length) continue;
    const base = median(before), diff = last.amount - base;
    if (diff >= Math.max(2, base * 0.03) && diff <= base) {
      hikes.push({ ...item, insight: `hike:${key}`, from: round2(base), to: round2(last.amount), diffMonthly: round2(diff), diffYearly: round2(diff * 12), since: series[i].month, sinceLabel: monthLabel(series[i].month) });
    }
  }
  // Second pass (1.99.1): a merchant that failed the test above because it charges several times a
  // month — Google with a few subscriptions, a card company's fees — is split by amount: charges
  // within 12% of each other are one series, and each series is tested on its own.
  const fixedKeys = new Set(recurring.map(r => r.key));
  for (const [key, mm] of perMerchant) {
    if (fixedKeys.has(key)) continue;
    const charges = [...mm.values()].flat().sort((a, b) => a.amount - b.amount);
    const category = charges[0].category;
    if (['staff', 'taxes', 'utilities', 'marketing'].includes(category) || charges.length < 3) continue;
    const groups = [];
    for (const c of charges) {
      const g = groups[groups.length - 1];
      if (g && c.amount <= g[0].amount * 1.12) g.push(c); else groups.push([c]);
    }
    if (groups.length > 12) continue;                                     // amounts all over the place — a supplier
    for (const g of groups) {
      const gm = new Map();
      for (const c of g) { if (!gm.has(c.month)) gm.set(c.month, []); gm.get(c.month).push(c); }
      const ms = [...gm.keys()].sort();
      if (ms.length < 3 || !recent2.has(ms[ms.length - 1])) continue;
      // the same number of charges every month (a fee per card, say) is still a fixed charge
      const counts = ms.map(m => gm.get(m).length);
      const per = counts.slice().sort((x, y) => counts.filter(c => c === y).length - counts.filter(c => c === x).length)[0];
      if (per > 4 || counts.filter(c => c === per).length / ms.length < 0.75) continue;
      const lastC = gm.get(ms[ms.length - 1])[0];
      const amt = lastC.amount * per;
      if (amt > 150) continue;                                            // this pass is for the small ones
      recurring.push({
        key: `${key}|~${Math.round(median(g.map(c => c.amount)))}`, name: lastC.name, category: CATEGORIES[category], categoryKey: category,
        monthly: round2(amt), yearly: round2(amt * 12), months: ms.length, source: SRC[lastC.source] || lastC.source, card: lastC.card, usage: false, partOfMany: true, perMonth: per,
        history: ms.slice(-6).map(m => ({ month: m, label: monthLabel(m).split(' ')[0], amount: round2(gm.get(m).reduce((x, c) => x + c.amount, 0)) })),
      });
    }
  }
  recurring.sort((a, b) => b.monthly - a.monthly);
  hikes.sort((a, b) => b.diffMonthly - a.diffMonthly);
  const hikeKeys = new Set(hikes.map(h => h.key));
  const small = recurring.filter(r => r.monthly <= 100 && !r.usage && !['taxes', 'staff'].includes(r.categoryKey) && !hikeKeys.has(r.key))
    .map(r => ({ ...r, insight: `small:${r.key}` }));

  // double charges — same merchant, same amount, same source, up to 3 days apart, recent months
  const duplicates = [];
  for (const [key, mm] of perMerchant) {
    const monthsCount = mm.size, charges = [...mm.values()].reduce((s, l) => s + l.length, 0);
    if (charges / monthsCount > 3) continue;                             // many charges a month is normal there
    const list = [...mm.entries()].filter(([m]) => recent2.has(m)).flatMap(([, l]) => l).sort((a, b) => a.date - b.date);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (a.amount >= 20 && Math.abs(a.amount - b.amount) < 0.01 && a.source === b.source && (b.date - a.date) <= 3 * 86400000) {
        duplicates.push({ insight: `dup:${key}:${b.day}:${Math.round(b.amount * 100)}`, key, name: b.name, amount: round2(b.amount), date: b.day, firstDate: a.day, source: SRC[b.source] || b.source, card: b.card });
        i++;
      }
    }
  }

  // first-time merchants in the latest month (only when there is history to compare with)
  const newMerchants = [];
  if (monthsAll.length >= 3) {
    for (const [key, mm] of perMerchant) {
      if (mm.size !== 1 || !mm.has(lastMonth)) continue;
      const sum = mm.get(lastMonth).reduce((s, e) => s + e.amount, 0);
      if (sum >= 150) newMerchants.push({ insight: `new:${key}:${lastMonth}`, key, name: mm.get(lastMonth)[0].name, amount: round2(sum), date: mm.get(lastMonth)[0].day, source: SRC[mm.get(lastMonth)[0].source] });
    }
    newMerchants.sort((a, b) => b.amount - a.amount);
    newMerchants.splice(6);
  }

  const smallMonthly = small.reduce((s, r) => s + r.monthly, 0);
  const hikesYearly = hikes.reduce((s, h) => s + h.diffYearly, 0);
  const fees = cur.filter(e => e.category === 'fees').reduce((s, e) => s + e.amount, 0);
  return {
    empty: false, months: range.length, range: { from: range[0], to: range[range.length - 1], fromLabel: monthLabel(range[0]), toLabel: monthLabel(range[range.length - 1]) },
    monthsWithData: monthsAll.length, lastMonth, lastMonthLabel: monthLabel(lastMonth),
    totals: {
      range: round2(total), lastMonth: round2(perMonth.get(lastMonth) || 0),
      recurringMonthly: round2(recurring.filter(r => !r.usage).reduce((s, r) => s + r.monthly, 0)),
      potentialYearly: round2(hikesYearly + smallMonthly * 12), hikesYearly: round2(hikesYearly),
      smallMonthly: round2(smallMonthly), smallYearly: round2(smallMonthly * 12), fees: round2(fees),
    },
    byCategory, topMerchants, bySource, byMonth, recurring: recurring.slice(0, 40), hikes, small, duplicates, newMerchants,
    unknown: [...unknown.values()],
    latestByKey: new Map([...perMerchant].map(([k, mm]) => { const ms = [...mm.keys()].sort(); const l = ms[ms.length - 1]; return [k, { month: l, amount: mm.get(l).reduce((s, e) => s + e.amount, 0) / mm.get(l).length, active: recent2.has(l) }]; })),
  };
}

// ── income (only what was uploaded) ──────────────────────────────────────────
async function incomeSummary(months) {
  const { rows: st } = await pool.query("SELECT key, value FROM settings WHERE key IN ('finance_income_prompt', 'finance_income_from_bank')");
  const s = Object.fromEntries(st.map(r => [r.key, r.value]));
  const { rows } = await pool.query('SELECT entry_date, name, doc_type, amount, source FROM finance_income_entries WHERE entry_date IS NOT NULL');
  const base = { fromBank: s.finance_income_from_bank === '1', dismissed: s.finance_income_prompt === 'dismissed', hasData: rows.length > 0 };
  if (!rows.length) return base;
  const list = rows.map(r => { const d = new Date(r.entry_date); return { month: ym(d), name: (r.name || '').trim() || 'ללא שם', type: r.doc_type || (r.source === 'bank' ? 'זיכוי בבנק' : 'דוח הכנסות'), amount: Number(r.amount), source: r.source }; });
  const monthsAll = [...new Set(list.map(e => e.month))].sort();
  const range = monthsAll.slice(-months), inRange = new Set(range);
  const cur = list.filter(e => inRange.has(e.month));
  const total = cur.reduce((x, e) => x + e.amount, 0);
  const group = (f) => { const m = new Map(); for (const e of cur) m.set(f(e), (m.get(f(e)) || 0) + e.amount); return [...m].map(([k, a]) => ({ label: k, amount: round2(a), pct: total ? Math.round((a / total) * 100) : 0 })).sort((a, b) => b.amount - a.amount); };
  const perMonth = new Map(); for (const e of cur) perMonth.set(e.month, (perMonth.get(e.month) || 0) + e.amount);
  return {
    ...base, total: round2(total), count: cur.length,
    range: { fromLabel: monthLabel(range[0]), toLabel: monthLabel(range[range.length - 1]) },
    byType: group(e => e.type), topCustomers: group(e => e.name).slice(0, 10),
    byMonth: range.map(m => ({ month: m, label: monthLabel(m), amount: round2(perMonth.get(m) || 0) })),
  };
}

// ── tasks created from insights, and what they saved ─────────────────────────
async function loadInsightTasks() {
  const { rows } = await pool.query(
    `SELECT t.insight_key, t.hub_task_id, t.amount_monthly, t.created_at, h.status
     FROM finance_insight_tasks t LEFT JOIN hub_tasks h ON h.id = t.hub_task_id`);
  return new Map(rows.map(r => [r.insight_key, r]));
}

async function getInsights(months = 6) {
  const m = [3, 6, 12].includes(Number(months)) ? Number(months) : 6;
  const [all, catMap, income, tasks] = await Promise.all([loadExpenses(), loadCategoryMap(), incomeSummary(m), loadInsightTasks()]);
  const a = analyse(all, catMap, m);
  if (a.empty) return { empty: true, income, categories: CATEGORIES };
  if (a.unknown.length) classifyUnknown(a.unknown);                      // not awaited
  const taskOf = (k) => { const t = tasks.get(k); return t ? { id: t.hub_task_id, open: t.status === 'open', done: t.status === 'done' } : null; };
  for (const list of [a.hikes, a.small, a.duplicates, a.newMerchants]) for (const it of list) it.task = taskOf(it.insight);
  const smallAll = taskOf('small:all');

  // "נחסך עד היום": a task made from a price rise / small charge was closed and the charge is now lower or gone
  let savedYearly = 0;
  for (const [k, t] of tasks) {
    if (t.status !== 'done' || !t.amount_monthly) continue;
    const mk = k.startsWith('hike:') ? k.slice(5) : k.startsWith('small:') && k !== 'small:all' ? k.slice(6) : null;
    if (!mk || mk.includes('|~')) continue;                               // a series inside a merchant is not followed up
    const now = a.latestByKey.get(mk);
    const cur = now && now.active ? now.amount : 0;
    if (cur < Number(t.amount_monthly) - 0.5) savedYearly += (Number(t.amount_monthly) - cur) * 12;
  }
  const openTasks = [...tasks.values()].filter(t => t.status === 'open').length;
  const { unknown, latestByKey, ...pub } = a;
  return { ...pub, income, categories: CATEGORIES, classifying: unknown.length > 0 && !!process.env.OPENAI_API_KEY, uncategorised: unknown.length, smallAllTask: smallAll, tasks: { open: openTasks, savedYearly: round2(savedYearly) } };
}

module.exports = { getInsights, analyse, merchantKey, ruleCategory, CATEGORIES, loadExpenses, loadCategoryMap, monthLabel, median };
