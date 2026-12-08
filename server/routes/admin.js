const router = require('express').Router();
const pool   = require('../db/pool');
const axios  = require('axios');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path   = require('path');
const fs     = require('fs');
const os     = require('os');
const { uploadFile, uploadBuffer, getSignedUrl } = require('../services/storageService');
const { encryptPassword, decryptPassword } = require('../utils/passwordVault');

const { PDFParse } = require('pdf-parse'); // v2 API: class, not a callable default

const sigUpload   = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });
const kbUpload    = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const mediaUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } }); // KB media (images/videos)

const ROLE_PRIORITY = ['admin','sales','production'];
// Phase 214: a department manager (מנהל הפקה / ספקים / תפעול / כספים) always holds his department's
// own role too, so every existing check for that department keeps working unchanged.
const DEPT_OF_MANAGER = { production_manager: 'production', suppliers_manager: 'suppliers', operations_manager: 'operations', finance_manager: 'finance' };
function withDeptRoles(roles) {
  return [...new Set([...roles, ...roles.map(r => DEPT_OF_MANAGER[r]).filter(Boolean)])];
}
function deriveRole(roles) {
  return ROLE_PRIORITY.find(r => roles.includes(r)) || 'sales';
}

function adminOnly(req, res, next) {
  const isAdmin = req.user.roles?.includes('admin') || req.user.role === 'admin';
  if (!isAdmin) return res.status(403).json({ error: 'אין הרשאה' });
  next();
}

// Phase 233 — what the mail check for leads decided about each email of the last days, and a
// button-less way to run it now / look at one email again (no screen; used to find out why an
// email did not become a lead).
router.get('/email-checks', adminOnly, async (req, res) => {
  try {
    res.json(await require('../services/emailLeadCheck').recentChecks(req.query.days));
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/email-checks/run', adminOnly, async (req, res) => {
  try {
    const summary = await require('../services/emailLeadCheck').runNow(req.body?.recheck_gmail_id || null);
    res.json(summary || { busy: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/admin/settings
router.get('/settings', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT key, value FROM settings ORDER BY key');
    const result = {};
    rows.forEach(r => { result[r.key] = r.value; });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/settings/:key
router.put('/settings/:key', adminOnly, async (req, res) => {
  const { value } = req.body;
  try {
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
      [req.params.key, value ?? '']
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/whatsapp-status
router.get('/whatsapp-status', adminOnly, async (req, res) => {
  const { GREEN_API_URL, GREEN_API_INSTANCE, GREEN_API_TOKEN } = process.env;
  if (!GREEN_API_URL || !GREEN_API_INSTANCE || !GREEN_API_TOKEN) {
    return res.json({ state: 'notConfigured' });
  }
  try {
    const url = `${GREEN_API_URL}/waInstance${GREEN_API_INSTANCE}/getStateInstance/${GREEN_API_TOKEN}`;
    const { data } = await axios.get(url, { timeout: 8000 });
    res.json({ state: data.stateInstance, accountInfo: data.accountInfo || null });
  } catch (err) {
    res.json({ state: 'error', error: err.message });
  }
});

// GET /api/admin/users
router.get('/users', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, username, display_name, email, phone, role, roles, blocked, shabbat_mode, created_at, app_platform, app_version, app_registered_at,
              EXISTS (SELECT 1 FROM user_transfers x WHERE x.from_user = users.id AND x.restored_at IS NULL) AS has_open_transfer
       FROM users WHERE NOT COALESCE(attendance_guest, false) ORDER BY display_name`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/users/:id/password — the "eye" beside a user in הגדרות (admins only).
// Returns the readable copy of the password, or null when none is stored yet (a password set
// before Phase 104 becomes readable the next time that user logs in, or when it is set again).
// Never part of the users list — fetched one user at a time, on click, and logged.
router.get('/users/:id/password', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT username, password_view FROM users WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'משתמש לא נמצא' });
    console.log(`[Admin] password viewed: user "${rows[0].username}" by ${req.user.username}`);
    res.set('Cache-Control', 'no-store');
    res.json({ password: decryptPassword(rows[0].password_view) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/users
router.post('/users', adminOnly, async (req, res) => {
  const { username, display_name, email, phone, roles, blocked, shabbat_mode, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'שם משתמש וסיסמה הם שדות חובה' });
  const rolesArr = withDeptRoles(Array.isArray(roles) && roles.length ? roles : ['sales']);
  const primaryRole = deriveRole(rolesArr);
  try {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      `INSERT INTO users (username, display_name, email, phone, role, roles, blocked, shabbat_mode, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, username, display_name, email, phone, role, roles, blocked, shabbat_mode, created_at`,
      [username, display_name || null, email || null, phone || null, primaryRole, rolesArr, blocked || false, shabbat_mode || false, hash]
    );
    await pool.query('UPDATE users SET password_view = $1 WHERE id = $2', [encryptPassword(password), rows[0].id]).catch(() => {});
    res.json(rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'שם משתמש כבר קיים' });
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/users/:id
router.put('/users/:id', adminOnly, async (req, res) => {
  const { username, display_name, email, phone, roles, blocked, shabbat_mode, password } = req.body;
  const rolesArr = withDeptRoles(Array.isArray(roles) && roles.length ? roles : ['sales']);
  const primaryRole = deriveRole(rolesArr);
  try {
    if (password && password.trim()) {
      const hash = await bcrypt.hash(password, 10);
      await pool.query(
        `UPDATE users SET username=$1, display_name=$2, email=$3, phone=$4, role=$5, roles=$6, blocked=$7, shabbat_mode=$8, password_hash=$9 WHERE id=$10`,
        [username, display_name || null, email || null, phone || null, primaryRole, rolesArr, blocked || false, shabbat_mode || false, hash, req.params.id]
      );
      await pool.query('UPDATE users SET password_view = $1 WHERE id = $2', [encryptPassword(password), req.params.id]).catch(() => {});
    } else {
      await pool.query(
        `UPDATE users SET username=$1, display_name=$2, email=$3, phone=$4, role=$5, roles=$6, blocked=$7, shabbat_mode=$8 WHERE id=$9`,
        [username, display_name || null, email || null, phone || null, primaryRole, rolesArr, blocked || false, shabbat_mode || false, req.params.id]
      );
    }
    if (blocked) await pool.query('UPDATE users SET app_registered_at = NULL WHERE id = $1', [req.params.id]);
    try { require('../middleware/auth').forgetUser(req.params.id); } catch {} // Phase 216: new roles apply on his next request
    const { rows } = await pool.query(
      'SELECT id, username, display_name, email, phone, role, roles, blocked, shabbat_mode, created_at FROM users WHERE id=$1',
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'שם משתמש כבר קיים' });
    res.status(500).json({ error: err.message });
  }
});

// Phase 92 — hand a blocked user's leads / tasks / meetings to someone else, and take them back
const userTransfer = require('../services/userTransfer');
router.get('/users/:id/transfer', adminOnly, async (req, res) => {
  try {
    const [counts, history] = await Promise.all([userTransfer.counts(req.params.id), userTransfer.history(req.params.id)]);
    res.json({ counts, history });
  } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
router.post('/users/:id/transfer', adminOnly, async (req, res) => {
  try {
    res.json(await userTransfer.transfer({ fromUser: req.params.id, toUser: req.body.to_user, parts: req.body.parts, actorId: req.user.id }));
  } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
router.post('/transfers/:id/restore', adminOnly, async (req, res) => {
  try {
    res.json(await userTransfer.restore({ transferId: req.params.id, actorId: req.user.id }));
  } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});

// DELETE /api/admin/users/:id
router.delete('/users/:id', adminOnly, async (req, res) => {
  if (String(req.user.id) === String(req.params.id))
    return res.status(400).json({ error: 'לא ניתן למחוק את המשתמש שלך' });
  try {
    await pool.query('DELETE FROM users WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/settings/staff-signature  — upload signature image
router.post('/settings/staff-signature', adminOnly, sigUpload.single('signature'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'לא נשלח קובץ' });
  const dataUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  try {
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('staff_signature',$1,NOW())
       ON CONFLICT (key) DO UPDATE SET value=$1, updated_at=NOW()`,
      [dataUrl]
    );
    res.json({ success: true, dataUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/admin/settings/staff-signature
router.delete('/settings/staff-signature', adminOnly, async (req, res) => {
  try {
    await pool.query(`UPDATE settings SET value='', updated_at=NOW() WHERE key='staff_signature'`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/settings/floorplan/:section — upload venue floor plan image
const fpUpload = multer({ dest: os.tmpdir(), limits: { fileSize: 10 * 1024 * 1024 } });
router.post('/settings/floorplan/:section', adminOnly, fpUpload.single('file'), async (req, res) => {
  const sec = req.params.section;
  if (!['inside', 'outside'].includes(sec)) return res.status(400).json({ error: 'Invalid section' });
  if (!req.file) return res.status(400).json({ error: 'No file' });
  const { widthM, heightM } = req.body;
  const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  try {
    // Delete previous file from Supabase if exists
    const { rows: existing } = await pool.query("SELECT value FROM settings WHERE key = $1", [`floorplan_${sec}`]);
    if (existing.length) {
      try {
        const old = JSON.parse(existing[0].value);
        if (old.storedName) {
          const { createClient } = require('@supabase/supabase-js');
          const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
          await supabase.storage.from('crm-files').remove([old.storedName]);
        }
      } catch {}
    }
    // Upload new file to Supabase storage
    const { storedName } = await uploadFile(req.file.path, originalName, req.file.mimetype);
    fs.unlinkSync(req.file.path);
    const value = JSON.stringify({ storedName, widthM: parseFloat(widthM) || 20, heightM: parseFloat(heightM) || 15 });
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
      [`floorplan_${sec}`, value]
    );
    res.json({ success: true, storedName });
  } catch (err) {
    if (req.file) try { fs.unlinkSync(req.file.path); } catch {}
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/settings/floorplan/:section/url — get signed URL for floor plan image
router.get('/settings/floorplan/:section/url', async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT value FROM settings WHERE key = $1", [`floorplan_${req.params.section}`]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const fp = JSON.parse(rows[0].value);
    if (fp.image) return res.json({ url: fp.image, widthM: fp.widthM, heightM: fp.heightM });
    if (!fp.storedName) return res.status(404).json({ error: 'No stored file' });
    const url = await getSignedUrl(fp.storedName, 3600);
    res.json({ url, widthM: fp.widthM, heightM: fp.heightM });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/seating/custom-items — save global custom palette items
router.put('/seating/custom-items', adminOnly, async (req, res) => {
  try {
    const { items } = req.body;
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('seating_custom_items', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [JSON.stringify(items || [])]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/seating/element-overrides — save built-in element overrides
router.put('/seating/element-overrides', adminOnly, async (req, res) => {
  try {
    const { overrides } = req.body;
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('seating_element_overrides', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [JSON.stringify(overrides || {})]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/seating/templates — list all saved sketch templates
router.get('/seating/templates', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT value FROM settings WHERE key = 'seating_templates'`);
    const templates = rows[0] ? JSON.parse(rows[0].value) : [];
    res.json(templates);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/seating/templates — save new sketch template
router.post('/seating/templates', adminOnly, async (req, res) => {
  try {
    const { name, section, elements, thumbnail } = req.body;
    const { rows } = await pool.query(`SELECT value FROM settings WHERE key = 'seating_templates'`);
    const templates = rows[0] ? JSON.parse(rows[0].value) : [];
    const tpl = {
      id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: (name || '').trim() || 'סקיצה ללא שם',
      section: section || 'inside',
      elements: elements || [],
      thumbnail: thumbnail || null,
    };
    templates.push(tpl);
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('seating_templates', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [JSON.stringify(templates)]
    );
    res.json(tpl);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/admin/seating/templates/:id — delete a sketch template
router.delete('/seating/templates/:id', adminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(`SELECT value FROM settings WHERE key = 'seating_templates'`);
    const templates = rows[0] ? JSON.parse(rows[0].value) : [];
    const updated = templates.filter(t => t.id !== id);
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('seating_templates', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [JSON.stringify(updated)]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/google-token — update stored Google OAuth token
router.post('/google-token', adminOnly, async (req, res) => {
  try {
    const { token } = req.body;
    const parsed = JSON.parse(token);
    if (!parsed.refresh_token) return res.status(400).json({ error: 'Missing refresh_token' });
    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('google_token', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [token]
    );
    fs.writeFileSync(path.join(__dirname, '../google_token.json'), token);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: 'Invalid token JSON' });
  }
});

// GET /api/admin/knowledge-files
router.get('/knowledge-files', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, filename, stored_name, created_at FROM ai_knowledge_files ORDER BY created_at DESC'
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/knowledge-files — upload + extract text
router.post('/knowledge-files', adminOnly, kbUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'קובץ חסר' });

  const ext = path.extname(req.file.originalname).toLowerCase();
  let contentText = '';

  try {
    if (ext === '.txt') {
      contentText = req.file.buffer.toString('utf-8');
    } else if (ext === '.pdf') {
      const parser = new PDFParse({ data: req.file.buffer });
      try {
        const result = await parser.getText();
        contentText = result.text || '';
      } finally {
        await parser.destroy(); // free pdfjs resources
      }
    } else {
      return res.status(400).json({ error: 'סוג קובץ לא נתמך. העלה .txt או .pdf' });
    }

    if (!contentText.trim()) {
      return res.status(400).json({ error: 'לא ניתן לחלץ טקסט מהקובץ' });
    }

    // Keep the original file so it can be viewed later (private bucket, signed reads)
    let storedName = null;
    try {
      const mime = ext === '.pdf' ? 'application/pdf' : 'text/plain';
      ({ storedName } = await uploadBuffer(req.file.buffer, req.file.originalname, mime));
    } catch (upErr) {
      console.error('[Admin] KB file storage upload failed:', upErr.message);
    }

    const { rows: [row] } = await pool.query(
      `INSERT INTO ai_knowledge_files (filename, content_text, uploaded_by, stored_name)
       VALUES ($1, $2, $3, $4) RETURNING id, filename, stored_name, created_at`,
      [req.file.originalname, contentText, req.user.id, storedName]
    );
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/knowledge-files/:id/url — signed URL for viewing the original file
router.get('/knowledge-files/:id/url', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT stored_name FROM ai_knowledge_files WHERE id = $1', [req.params.id]);
    if (!rows.length || !rows[0].stored_name) {
      return res.status(404).json({ error: 'הקובץ המקורי לא נשמר — העלה אותו מחדש כדי לאפשר צפייה' });
    }
    const url = await getSignedUrl(rows[0].stored_name, 3600);
    res.json({ url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/admin/knowledge-files/:id
router.delete('/knowledge-files/:id', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'DELETE FROM ai_knowledge_files WHERE id = $1 RETURNING stored_name', [req.params.id]
    );
    if (rows[0]?.stored_name) {
      const { createClient } = require('@supabase/supabase-js');
      const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
      await supabase.storage.from('crm-files').remove([rows[0].stored_name]).catch(() => {});
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── AI knowledge media (images/videos the assistant can show) ──

// GET /api/admin/knowledge-media
router.get('/knowledge-media', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, title, description, url, media_type, source, stored_name, created_at FROM ai_knowledge_media ORDER BY created_at DESC'
    );
    // Uploaded files live in a private bucket — the stored public URL 404s, so sign at read time.
    const items = await Promise.all(rows.map(async ({ stored_name, ...item }) => {
      if (stored_name) {
        try { item.url = await getSignedUrl(stored_name, 6 * 60 * 60); }
        catch (err) { console.error('[Admin] media sign error:', err.message); }
      }
      return item;
    }));
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/knowledge-media — upload a file OR provide an external url (YouTube/Drive/direct)
router.post('/knowledge-media', adminOnly, mediaUpload.single('file'), async (req, res) => {
  const { title, description, url: extUrl, mediaType } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: 'נא להזין כותרת' });
  try {
    let url, media_type, source, stored_name = null;
    if (req.file) {
      const mime = req.file.mimetype || '';
      media_type = mime.startsWith('image/') ? 'image' : 'video';
      source = 'upload';
      const up = await uploadBuffer(req.file.buffer, req.file.originalname, mime || 'application/octet-stream');
      url = up.url;
      stored_name = up.storedName;
    } else if (extUrl && extUrl.trim()) {
      url = extUrl.trim();
      source = 'external';
      media_type = mediaType === 'image' ? 'image' : 'video';
    } else {
      return res.status(400).json({ error: 'נא להעלות קובץ או להזין קישור' });
    }
    const { rows: [row] } = await pool.query(
      `INSERT INTO ai_knowledge_media (title, description, url, media_type, source, stored_name, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, title, description, url, media_type, source, created_at`,
      [title.trim(), description?.trim() || null, url, media_type, source, stored_name, req.user.id]
    );
    if (stored_name) {
      try { row.url = await getSignedUrl(stored_name, 6 * 60 * 60); } catch {}
    }
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/admin/knowledge-media/:id
router.delete('/knowledge-media/:id', adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'DELETE FROM ai_knowledge_media WHERE id = $1 RETURNING stored_name', [req.params.id]
    );
    if (rows[0]?.stored_name) {
      const { createClient } = require('@supabase/supabase-js');
      const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
      await supabase.storage.from('crm-files').remove([rows[0].stored_name]).catch(() => {});
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
