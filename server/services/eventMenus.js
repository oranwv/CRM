// The event's menu files (Phase 155). A menu is a file in the lead's own files — sent with the
// contract, uploaded, received on WhatsApp, or picked from the Drive menus — that is recognised as
// a menu by its name. The brief and the production screen show ONE file per kind (food / bar): the
// newest one. `event_briefs.data.menu_kinds` ({ "<file id>": "chef" | "bar" | "none" }) is the
// user's own word about a file and always wins over the name.
const pool = require('../db/pool');

const KINDS = ['chef', 'bar'];
const TITLE = { chef: 'תפריט אוכל', bar: 'תפריט בר' };

// Is this file a menu, and of which kind — by its name alone. null = not a menu.
function kindByName(filename) {
  const raw = String(filename || '').replace(/\.[a-z0-9]{2,5}$/i, '');
  const name = raw.toLowerCase().replace(/[_\-.()\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/תפריט|menu/.test(name)) return null;
  // "בר מצווה" / "בת מצווה" in the event's name is not a bar
  const n = name.replace(/ב[רת][ \-]?מצוו?ה/g, ' ');
  if (/(^| )בר( |$)|(^| )bar( |$)|אלכוהול|קוקטייל|משקאות|שתי+ה|יינות|cocktail|drinks?|wine|alcohol/.test(n)) return 'bar';
  return 'chef';
}

// → { chef: { id, filename, created_at, count } | null, bar: … }   (count = menus of that kind in the files)
async function menuFiles(leadId, brief) {
  const { rows } = await pool.query(
    `SELECT id, filename, file_type, created_at FROM files
     WHERE lead_id = $1 AND COALESCE(file_type, '') <> 'contract' ORDER BY created_at DESC, id DESC`, [leadId]);
  const said = (brief && typeof brief.menu_kinds === 'object' && brief.menu_kinds) || {};
  const out = { chef: null, bar: null };
  const count = { chef: 0, bar: 0 };
  for (const f of rows) {
    const k = said[f.id] !== undefined ? said[f.id] : kindByName(f.filename);
    if (!KINDS.includes(k)) continue;
    count[k]++;
    if (!out[k]) out[k] = { id: f.id, filename: f.filename, mime: f.file_type, created_at: f.created_at };
  }
  for (const k of KINDS) if (out[k]) out[k].count = count[k];
  return out;
}

// Write the user's word about one file into the brief, touching nothing else in it.
async function setKind(leadId, fileId, kind, userId) {
  await pool.query(
    `INSERT INTO event_briefs (lead_id, data, updated_at, updated_by)
     VALUES ($1, jsonb_build_object('menu_kinds', jsonb_build_object($2::text, $3::text)), NOW(), $4)
     ON CONFLICT (lead_id) DO UPDATE SET
       data = jsonb_set(event_briefs.data, '{menu_kinds}', COALESCE(event_briefs.data->'menu_kinds', '{}'::jsonb) || jsonb_build_object($2::text, $3::text)),
       updated_at = NOW(), updated_by = $4`,
    [leadId, String(fileId), kind, userId || null]);
}

module.exports = { KINDS, TITLE, kindByName, menuFiles, setKind };
