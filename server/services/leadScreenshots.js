// Leads from screenshots (Phase 198, Oran 3.12.2026): the "ליד חדש" window accepts screenshots —
// an Instagram / WhatsApp / Facebook chat, a lead e-mail — and a vision model reads the lead
// details out of them. Nothing is saved here: the client shows what was found for confirmation
// and then creates the leads through the ordinary POST /api/leads.
const { openai } = require('./openaiClient');
const { biz } = require('./businessProfile');
const { normalizePhone, findLeadByPhone } = require('../utils/phoneUtils');

const MODEL = 'gpt-4o';
const SOURCES = ['instagram', 'facebook', 'whatsapp', 'website_form', 'call_event', 'manual'];

function buildPrompt(count, today) {
  const b = (() => { try { return biz(); } catch { return {}; } })();
  const me = [b.name, b.name_en].filter(Boolean).join(' / ') || 'העסק';
  return `אתה קורא צילומי מסך שמנהל של ${b.kind || 'מקום אירועים'} (${me}) מעלה כדי לפתוח לידים חדשים במערכת ה-CRM.
קיבלת ${count} תמונות, ממוספרות מ-0 לפי הסדר. כל תמונה היא צילום של שיחה (אינסטגרם, וואטסאפ, פייסבוק, SMS) או של אימייל / טופס עם פנייה של לקוח.

החזר JSON בלבד, במבנה:
{"leads":[{"name":string,"phone":string|null,"email":string|null,"event_type":string|null,"event_date":"YYYY-MM-DD"|null,"guest_count":number|null,"source":"instagram"|"facebook"|"whatsapp"|"website_form"|"call_event"|"manual","origin_label":string|null,"notes":string|null,"images":[number]}]}

כללים:
- ליד = הלקוח שפנה. ${me} עצמו, והמנהל שעונה בשיחה, אינם לידים. באימייל של אתר / שירות שמעביר פניות, הליד הוא האדם שפרטיו מופיעים בגוף ההודעה ולא השולח.
- כמה תמונות של אותה שיחה או של אותו אדם (אותו שם משתמש, אותו טלפון) הן ליד אחד. רשום ב-images את כל התמונות שלו.
- טלפון: העתק את הספרות בדיוק כפי שהן מופיעות בתמונה, בלי להשלים ובלי לנחש. אם ספרה לא ברורה — null. אם אותו מספר מופיע פעמיים בכתיב שונה, קח את הגרסה שכתב הלקוח.
- name: השם המלא אם מופיע; אחרת שם התצוגה של החשבון (לא שם המשתמש עם @).
- event_type: כפי שהלקוח כתב (חינה, חתונה, בר מצווה, יום הולדת, אירוע חברה...). אם לא נאמר — null.
- event_date: רק אם מופיע תאריך אירוע מפורש. היום ${today}. אל תהפוך תאריך של הודעה ("Yesterday", "Nov 24") לתאריך אירוע.
- guest_count: מספר המוזמנים אם נאמר (למשל "200 איש" → 200). אחרת null.
- source: לפי האפליקציה שבצילום. אימייל מאתר או משירות חיצוני → "manual", ורשום את שם השירות ב-origin_label (למשל "כלות אורבניות").
- notes: משפט או שניים בעברית על מה שהלקוח ביקש או שאל, ופרטים שאין להם שדה (כשרות, שעות, תקציב). בלי להמציא.
- אם בתמונה אין שום פנייה של לקוח — אל תחזיר עליה ליד.`;
}

const str = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// Model output → clean rows the client can show. Pure (no I/O) so it is unit-testable.
function cleanLeads(raw, imageCount) {
  const list = Array.isArray(raw?.leads) ? raw.leads : [];
  const out = [];
  for (const l of list) {
    if (!l || typeof l !== 'object') continue;
    const digits = String(l.phone ?? '').replace(/[^\d+]/g, '');
    let phone = digits.replace(/^\+972/, '0').replace(/^972(?=\d{8,9}$)/, '0').replace(/\D/g, '');
    if (phone.length < 9 || phone.length > 12) phone = '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(l.event_date || '') && !Number.isNaN(Date.parse(l.event_date)) ? l.event_date : null;
    const guests = Number.isFinite(Number(l.guest_count)) && Number(l.guest_count) > 0 && Number(l.guest_count) < 100000 ? Math.round(Number(l.guest_count)) : null;
    const email = str(l.email, 200);
    const images = [...new Set((Array.isArray(l.images) ? l.images : []).map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < imageCount))];
    const row = {
      name: str(l.name, 120) || '',
      phone,
      email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
      event_type: str(l.event_type, 60),
      event_date: date,
      guest_count: guests,
      source: SOURCES.includes(l.source) ? l.source : 'manual',
      origin_label: str(l.origin_label, 80),
      notes: str(l.notes, 1000),
      images,
    };
    if (!row.name && !row.phone && !row.email) continue; // nothing to open a lead with
    out.push(row);
  }
  // Two rows with the same phone are the same person — merge (the model was told to, this is the net).
  const byPhone = new Map(), merged = [];
  for (const r of out) {
    const k = r.phone;
    if (k && byPhone.has(k)) {
      const a = byPhone.get(k);
      for (const f of ['name', 'email', 'event_type', 'event_date', 'guest_count', 'origin_label']) if (!a[f] && r[f]) a[f] = r[f];
      if (r.notes && r.notes !== a.notes) a.notes = [a.notes, r.notes].filter(Boolean).join(' ');
      a.images = [...new Set([...a.images, ...r.images])];
      continue;
    }
    if (k) byPhone.set(k, r);
    merged.push(r);
  }
  return merged;
}

// images: [{ buffer, mime }] → { leads: [...] }, each with `existing` = { id, name } when the phone
// already belongs to a lead.
async function readLeadScreenshots(images, pool) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const content = [{ type: 'text', text: buildPrompt(images.length, today) }];
  images.forEach((im, i) => {
    content.push({ type: 'text', text: `תמונה ${i}:` });
    content.push({ type: 'image_url', image_url: { url: `data:${im.mime};base64,${im.buffer.toString('base64')}`, detail: 'high' } });
  });
  const completion = await openai('leads-from-screenshots').chat.completions.create({
    model: MODEL, max_tokens: 2000, temperature: 0, response_format: { type: 'json_object' },
    messages: [{ role: 'user', content }],
  });
  let parsed = {};
  try { parsed = JSON.parse(completion.choices[0].message.content || '{}'); } catch { parsed = {}; }
  const leads = cleanLeads(parsed, images.length);
  for (const l of leads) {
    l.existing = null;
    if (!l.phone) continue;
    try {
      const id = await findLeadByPhone(pool, normalizePhone(l.phone));
      if (id) {
        const { rows } = await pool.query('SELECT id, name, stage FROM leads WHERE id = $1', [id]);
        if (rows[0]) l.existing = rows[0];
      }
    } catch (e) { console.error('[LeadScreenshots] duplicate check:', e.message); }
  }
  return { leads };
}

module.exports = { readLeadScreenshots, cleanLeads, buildPrompt, SOURCES };
