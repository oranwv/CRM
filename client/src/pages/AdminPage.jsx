import UserTransferModal from '../components/UserTransferModal';
import BusinessDetailsCard from '../components/BusinessDetailsCard';
import { useState, useEffect, useRef } from 'react';
import CallPromptCard from '../components/CallPromptCard';
import api from '../api';
import { ManagerNotesSettings } from '../components/ManagerNotes';

const ROLE_LABELS = { admin: 'מנהל מערכת', manager: 'מנהל', sales_manager: 'מנהל מכירות', sales: 'מכירות', production_manager: 'מנהל הפקה', production: 'הפקה', suppliers_manager: 'מנהל ספקים', suppliers: 'ספקים', operations_manager: 'מנהל תפעול', operations: 'תפעול', finance_manager: 'מנהל כספים', finance: 'כספים', rsvp: 'אישורי הגעה', attendance: 'נוכחות בלבד' };
const ALL_PERMISSIONS = ['admin','manager','sales_manager','sales','production_manager','production','suppliers_manager','suppliers','operations_manager','operations','finance_manager','finance','rsvp','attendance'];
// Phase 214: a department manager also works in his department — ticking "מנהל הפקה" ticks "הפקה".
const DEPT_OF_MANAGER = { production_manager: 'production', suppliers_manager: 'suppliers', operations_manager: 'operations', finance_manager: 'finance' };

const uid = () => Math.random().toString(36).slice(2, 9);

function FloorplanUpload({ section, label, existing, onSaved }) {
  const [widthM,       setWidthM]       = useState('');
  const [heightM,      setHeightM]      = useState('');
  const [file,         setFile]         = useState(null);
  const [localPreview, setLocalPreview] = useState(null);
  const [uploading,    setUploading]    = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (existing) {
      setWidthM(String(existing.widthM ?? ''));
      setHeightM(String(existing.heightM ?? ''));
    }
  }, [existing]);

  function handleFileChange(e) {
    const f = e.target.files[0];
    if (!f) return;
    setFile(f);
    setLocalPreview(URL.createObjectURL(f));
  }

  async function handleSave() {
    if (!file || !widthM || !heightM) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('widthM',  widthM);
      fd.append('heightM', heightM);
      await api.post(`/admin/settings/floorplan/${section}`, fd);
      onSaved?.(section, { image: localPreview, widthM: parseFloat(widthM), heightM: parseFloat(heightM) });
      setFile(null);
      setLocalPreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally {
      setUploading(false);
    }
  }

  const displayImage = localPreview || existing?.image || null;
  const canSave = file && widthM && heightM && !uploading;

  return (
    <div className="mb-4 p-3 rounded-xl border border-slate-100 bg-slate-50">
      <p className="text-sm font-bold text-slate-700 mb-2">{label}</p>

      {displayImage && (
        <div className="mb-2">
          <img src={displayImage} alt="" className="w-full h-32 object-cover rounded-lg border border-slate-200 mb-1" />
          {!localPreview && existing && (
            <p className="text-xs text-slate-500 text-center">רוחב: {existing.widthM} מ׳ &nbsp;|&nbsp; עומק: {existing.heightM} מ׳</p>
          )}
        </div>
      )}

      <div className="flex gap-2 mb-2">
        <input value={widthM} onChange={e => setWidthM(e.target.value)} type="number" min="1" step="0.5" placeholder="רוחב (מ')"
          className="w-full text-sm border border-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:border-violet-400" />
        <input value={heightM} onChange={e => setHeightM(e.target.value)} type="number" min="1" step="0.5" placeholder="עומק (מ')"
          className="w-full text-sm border border-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:border-violet-400" />
      </div>

      <label className="block w-full py-2 rounded-xl font-bold text-sm text-center cursor-pointer border-2 border-dashed border-violet-300 text-violet-600 hover:bg-violet-50 transition mb-2">
        {file ? file.name : 'בחר תמונה...'}
        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
      </label>

      <button onClick={handleSave} disabled={!canSave}
        className="w-full py-2 rounded-xl font-bold text-sm text-white disabled:opacity-40 transition"
        style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
        {uploading ? 'שומר...' : 'שמור'}
      </button>
    </div>
  );
}
const SEATING_DEFS = [
  { key: 'round_table_4',  label: 'שולחן עגול (4)',    shape: 'circle', wM: 1,   hM: 1,    fill: '#ddd6fe', stroke: '#7c3aed' },
  { key: 'rect_table_10',  label: 'שולחן מלבני (10)',  shape: 'rect',   wM: 0.8, hM: 2.4,  fill: '#ddd6fe', stroke: '#7c3aed' },
  { key: 'rect_table_20',  label: 'שולחן מלבני (20)',  shape: 'rect',   wM: 0.8, hM: 4.8,  fill: '#ddd6fe', stroke: '#7c3aed' },
  { key: 'round_bar',      label: 'בר (עגול)',          shape: 'circle', wM: 1,   hM: 1,    fill: '#fed7aa', stroke: '#ea580c' },
  { key: 'chavit',         label: 'חבית',               shape: 'circle', wM: 1,   hM: 1,    fill: '#d1fae5', stroke: '#059669' },
  { key: 'bama',           label: 'במה',                shape: 'rect',   wM: 3,   hM: 2.4,  fill: '#fce7f3', stroke: '#db2777' },
  { key: 'dj_stand',       label: 'DJ',                 shape: 'rect',   wM: 1,   hM: 0.3,  fill: '#e0e7ff', stroke: '#4f46e5' },
  { key: 'coffee_corner',  label: 'פינת קפה',           shape: 'rect',   wM: 1.5, hM: 0.3,  fill: '#fef3c7', stroke: '#d97706' },
  { key: 'butcher_large',  label: "בוצ'ר גדול",         shape: 'rect',   wM: 1.8, hM: 1,    fill: '#dcfce7', stroke: '#16a34a' },
  { key: 'butcher_small',  label: "בוצ'ר קטן",          shape: 'rect',   wM: 1.3, hM: 0.5,  fill: '#dcfce7', stroke: '#16a34a' },
  { key: 'kasefet',        label: 'כספת',               shape: 'rect',   wM: 0.4, hM: 0.4,  fill: '#f1f5f9', stroke: '#64748b' },
  { key: 'sofa',           label: 'ספה',                shape: 'rect',   wM: 1.8, hM: 0.3,  fill: '#fdf4ff', stroke: '#a21caf' },
  { key: 'butcher_cart',   label: "בוצ'ר עגלה",         shape: 'rect',   wM: 1,   hM: 0.3,  fill: '#dcfce7', stroke: '#16a34a' },
  { key: 'couch',          label: 'ספת ישיבה',          shape: 'rect',   wM: 0.4, hM: 0.3,  fill: '#fef9c3', stroke: '#ca8a04' },
  { key: 'bar_arc',        label: 'בר (קשתי)',          shape: 'arc',    wM: 2.5, hM: 1.25, fill: '#fed7aa', stroke: '#ea580c' },
];

function DimInputs({ v, itemKey, setFn }) {
  const cls = 'w-full mt-0.5 text-sm border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-violet-400';
  if (v.shape === 'circle') {
    return (
      <label className="text-xs text-slate-500 col-span-2">
        רדיוס (מ')
        <input type="number" min="0.1" step="0.1" value={+(v.wM / 2).toFixed(2)}
          onChange={e => { const r = parseFloat(e.target.value) || 0.5; setFn(itemKey, 'wM', r * 2); setFn(itemKey, 'hM', r * 2); }}
          className={cls} />
      </label>
    );
  }
  return (
    <>
      <label className="text-xs text-slate-500">
        רוחב (מ')
        <input type="number" min="0.1" step="0.1" value={v.wM}
          onChange={e => setFn(itemKey, 'wM', parseFloat(e.target.value) || v.wM)}
          className={cls} />
      </label>
      <label className="text-xs text-slate-500">
        עומק (מ')
        <input type="number" min="0.1" step="0.1" value={v.hM}
          onChange={e => setFn(itemKey, 'hM', parseFloat(e.target.value) || v.hM)}
          className={cls} />
      </label>
    </>
  );
}

function ItemEditorModal({ overrides, customItems, onSave, onClose }) {
  const [local, setLocal] = useState(() => {
    const init = {};
    SEATING_DEFS.forEach(d => {
      const ov = overrides[d.key] || {};
      init[d.key] = { label: ov.label ?? d.label, wM: ov.wM ?? d.wM, hM: ov.hM ?? d.hM,
                      shape: ov.shape ?? d.shape, fill: ov.fill ?? d.fill,
                      stroke: ov.stroke ?? d.stroke, image: ov.image ?? null };
    });
    return init;
  });
  const [customs, setCustoms] = useState(customItems ?? []);
  const [saving, setSaving] = useState(false);

  function set(key, field, val) {
    setLocal(p => ({ ...p, [key]: { ...p[key], [field]: val } }));
  }

  function setCustom(id, field, val) {
    setCustoms(p => p.map(c => c.id === id ? { ...c, [field]: val } : c));
  }

  function handleImage(key, e, isCustom) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => isCustom ? setCustom(key, 'image', ev.target.result) : set(key, 'image', ev.target.result);
    reader.readAsDataURL(file);
  }

  function addCustomItem() {
    setCustoms(p => [...p, { id: uid(), type: 'custom', label: 'פריט חדש', shape: 'rect', wM: 1, hM: 1, fill: '#e2e8f0', stroke: '#64748b', image: null }]);
  }

  async function handleSave() {
    setSaving(true);
    try {
      await api.put('/admin/seating/element-overrides', { overrides: local });
      await api.put('/admin/seating/custom-items', { items: customs });
      onSave(local, customs);
      onClose();
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally { setSaving(false); }
  }

  const cardCls = 'p-3 rounded-xl border border-slate-100 bg-slate-50 space-y-2';
  const inputCls = 'w-full mt-0.5 text-sm border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-violet-400';
  const colorCls = 'mt-0.5 w-full h-8 rounded cursor-pointer border border-slate-200';

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 overflow-auto py-6 px-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl" onClick={e => e.stopPropagation()} dir="rtl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="font-black text-slate-800 text-base">עריכת פריטי סקיצה</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-2xl leading-none">&times;</button>
        </div>
        <div className="overflow-y-auto max-h-[70vh] p-4 space-y-2">
          {SEATING_DEFS.map(d => {
            const v = local[d.key];
            return (
              <div key={d.key} className={cardCls}>
                <input type="text" value={v.label} onChange={e => set(d.key, 'label', e.target.value)}
                  className="font-bold text-sm border border-slate-200 rounded-lg px-2 py-0.5 w-full focus:outline-none focus:border-violet-400" />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <DimInputs v={v} itemKey={d.key} setFn={set} />
                  <label className="text-xs text-slate-500">
                    צורה
                    <select value={v.shape} onChange={e => set(d.key, 'shape', e.target.value)} className={inputCls}>
                      <option value="rect">מלבן</option>
                      <option value="circle">עיגול</option>
                      <option value="arc">קשת</option>
                    </select>
                  </label>
                  <div className="flex gap-2">
                    <label className="text-xs text-slate-500">
                      רקע
                      <input type="color" value={v.fill} onChange={e => set(d.key, 'fill', e.target.value)} className={colorCls} />
                    </label>
                    <label className="text-xs text-slate-500">
                      מסגרת
                      <input type="color" value={v.stroke} onChange={e => set(d.key, 'stroke', e.target.value)} className={colorCls} />
                    </label>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {v.image
                    ? <div className="flex items-center gap-2">
                        <img src={v.image} alt="" className="h-10 w-10 object-contain rounded border border-slate-200" />
                        <button onClick={() => set(d.key, 'image', null)} className="text-xs text-red-500 hover:underline">הסר תמונה</button>
                      </div>
                    : <label className="text-xs px-3 py-1.5 rounded-lg border border-dashed border-violet-300 text-violet-600 cursor-pointer hover:bg-violet-50">
                        העלה תמונה
                        <input type="file" accept="image/*" className="hidden" onChange={e => handleImage(d.key, e, false)} />
                      </label>
                  }
                </div>
              </div>
            );
          })}

          {customs.length > 0 && (
            <p className="text-xs font-bold text-slate-500 pt-2 pb-1">פריטים מותאמים אישית</p>
          )}
          {customs.map(c => (
            <div key={c.id} className={cardCls}>
              <div className="flex items-center gap-2">
                <input type="text" value={c.label} onChange={e => setCustom(c.id, 'label', e.target.value)}
                  className="font-bold text-sm border border-slate-200 rounded-lg px-2 py-0.5 flex-1 focus:outline-none focus:border-violet-400" />
                <button onClick={() => setCustoms(p => p.filter(x => x.id !== c.id))}
                  className="text-slate-400 hover:text-red-500 text-lg leading-none px-1">&times;</button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <DimInputs v={c} itemKey={c.id} setFn={setCustom} />
                <label className="text-xs text-slate-500">
                  צורה
                  <select value={c.shape} onChange={e => setCustom(c.id, 'shape', e.target.value)} className={inputCls}>
                    <option value="rect">מלבן</option>
                    <option value="circle">עיגול</option>
                    <option value="arc">קשת</option>
                  </select>
                </label>
                <div className="flex gap-2">
                  <label className="text-xs text-slate-500">
                    רקע
                    <input type="color" value={c.fill} onChange={e => setCustom(c.id, 'fill', e.target.value)} className={colorCls} />
                  </label>
                  <label className="text-xs text-slate-500">
                    מסגרת
                    <input type="color" value={c.stroke} onChange={e => setCustom(c.id, 'stroke', e.target.value)} className={colorCls} />
                  </label>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {c.image
                  ? <div className="flex items-center gap-2">
                      <img src={c.image} alt="" className="h-10 w-10 object-contain rounded border border-slate-200" />
                      <button onClick={() => setCustom(c.id, 'image', null)} className="text-xs text-red-500 hover:underline">הסר תמונה</button>
                    </div>
                  : <label className="text-xs px-3 py-1.5 rounded-lg border border-dashed border-violet-300 text-violet-600 cursor-pointer hover:bg-violet-50">
                      העלה תמונה
                      <input type="file" accept="image/*" className="hidden" onChange={e => handleImage(c.id, e, true)} />
                    </label>
                }
              </div>
            </div>
          ))}

          <button onClick={addCustomItem}
            className="w-full py-2.5 rounded-xl font-bold text-sm border-2 border-dashed border-violet-300 text-violet-600 hover:bg-violet-50 transition">
            + הוסף פריט חדש
          </button>
        </div>
        <div className="px-5 py-4 border-t border-slate-100">
          <button onClick={handleSave} disabled={saving}
            className="w-full py-2.5 rounded-xl font-bold text-white disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {saving ? 'שומר...' : 'שמור שינויים'}
          </button>
        </div>
      </div>
    </div>
  );
}

const ROLE_COLORS = { admin: 'bg-violet-100 text-violet-700', manager: 'bg-purple-100 text-purple-700', sales_manager: 'bg-fuchsia-100 text-fuchsia-700', sales: 'bg-indigo-100 text-indigo-700', production_manager: 'bg-fuchsia-100 text-fuchsia-700', suppliers_manager: 'bg-fuchsia-100 text-fuchsia-700', operations_manager: 'bg-fuchsia-100 text-fuchsia-700', finance_manager: 'bg-fuchsia-100 text-fuchsia-700', production: 'bg-slate-100 text-slate-600', suppliers: 'bg-emerald-100 text-emerald-700', rsvp: 'bg-pink-100 text-pink-700', operations: 'bg-orange-100 text-orange-700', finance: 'bg-amber-100 text-amber-700', attendance: 'bg-teal-100 text-teal-700' };

const DEFAULT_CHATBOT_GREETING = `היי תודה שפנית לשרביה
נשמח לעזור לך לתכנן אירוע מיוחד ובלתי נשכח באווירה הייחודית של יפו העתיקה.
כדי שנוכל לסייע לכם בצורה הטובה ביותר נשמח להכיר קצת יותר את האירוע שאתם חולמים עליו

שם מלא
סוג האירוע (חברה\\ חתונה\\ מסיבה וכו')
מחפשים עם אוכל ובר או רק השכרה?
מה התאריך המבוקש?
מספר האורחים המשוער?`;

const DEFAULT_CHATBOT_FOLLOWUP = `תודה רבה! ניצור אתכם קשר בהקדם`;
const emptyUser = { username: '', display_name: '', email: '', phone: '', roles: ['sales'], blocked: false, shabbat_mode: false, password: '' };

// Phase 224 — "דברים שהעוזר למד": the rules managers taught the assistant (from a correction in the
// chat, or typed here). Every rule is part of the assistant's instructions for all users.
function AssistantLessons() {
  const [items, setItems]   = useState(null);
  const [draft, setDraft]   = useState('');
  const [editId, setEditId] = useState(null);
  const [editText, setEditText] = useState('');
  const [error, setError]   = useState('');
  const load = () => api.get('/chat/lessons').then(r => setItems(r.data)).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  const fail = (e) => setError(e.response?.data?.error || 'שגיאה');
  async function add() {
    if (draft.trim().length < 8) return setError('הכלל קצר מדי');
    setError('');
    try { await api.post('/chat/lessons', { text: draft }); setDraft(''); load(); } catch (e) { fail(e); }
  }
  async function save(id) {
    setError('');
    try { await api.put(`/chat/lessons/${id}`, { text: editText }); setEditId(null); load(); } catch (e) { fail(e); }
  }
  async function remove(id) {
    if (!window.confirm('למחוק את הכלל? העוזר יפסיק לפעול לפיו.')) return;
    try { await api.delete(`/chat/lessons/${id}`); load(); } catch (e) { fail(e); }
  }
  return (
    <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm" dir="rtl">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-lg">📌</span>
        <h2 className="font-black text-base text-slate-800">דברים שהעוזר למד</h2>
      </div>
      <p className="text-xs mb-3 text-slate-400">
        כללים שהעוזר (כפתור AI) פועל לפיהם אצל כל המשתמשים. כלל נוסף כשמנהל מתקן את העוזר בצ'אט ומאשר את הכרטיס "לזכור מעכשיו?", או כאן ידנית.
      </p>
      <div className="flex gap-2 mb-3">
        <input value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()}
          placeholder='למשל: "אישור ניהול חשבון" הוא מסמך מהבנק, לא אישור ניכוי מס'
          className="flex-1 min-w-0 border-2 border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400" />
        <button onClick={add} className="shrink-0 px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-bold">+ הוסף</button>
      </div>
      {error && <div className="text-sm font-bold text-red-600 mb-2">{error}</div>}
      {items === null ? <div className="text-sm text-slate-400">טוען…</div>
        : !items.length ? <div className="text-sm text-slate-400">עדיין אין כללים.</div>
        : (
          <div className="space-y-2">
            {items.map(l => (
              <div key={l.id} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                {editId === l.id ? (
                  <div>
                    <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={3}
                      className="w-full border-2 border-slate-200 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:border-violet-400" />
                    <div className="flex gap-2 mt-1">
                      <button onClick={() => save(l.id)} className="px-3 py-1 rounded-lg bg-violet-600 text-white text-xs font-bold">שמור</button>
                      <button onClick={() => setEditId(null)} className="px-3 py-1 rounded-lg border border-slate-300 text-xs font-bold text-slate-600">ביטול</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-slate-800 whitespace-pre-wrap wrap-anywhere">{l.text}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {l.created_by_name || '—'} · {new Date(l.created_at).toLocaleDateString('he-IL')}
                      </div>
                    </div>
                    <button onClick={() => { setEditId(l.id); setEditText(l.text); setError(''); }} title="ערוך" className="shrink-0 text-base">✏️</button>
                    <button onClick={() => remove(l.id)} title="מחק" className="shrink-0 text-red-400 hover:text-red-600 font-bold">✕</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

export default function AdminPage() {
  const [aiInstructions, setAiInstructions] = useState('');
  const [saved,   setSaved]   = useState(false);
  const [saving,  setSaving]  = useState(false);
  const [loading, setLoading] = useState(true);
  const [staffSig, setStaffSig]         = useState('');
  const [sigUploading, setSigUploading] = useState(false);
  const [syncing,  setSyncing]  = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [waStatus, setWaStatus] = useState(null);
  const [waChecking, setWaChecking] = useState(false);
  const [users, setUsers] = useState([]);
  const [transferUser, setTransferUser] = useState(null); // Phase 92: blocked user's leads/tasks hand-over
  const [editingUser, setEditingUser] = useState(null); // null=closed, emptyUser=new, {id,...}=edit
  const [userSaving, setUserSaving] = useState(false);
  const [userError, setUserError] = useState('');
  const [driveFolders, setDriveFolders] = useState([]);
  const [driveNewFolder, setDriveNewFolder] = useState({ id: '', name: '' });
  const [driveSaving, setDriveSaving] = useState(false);
  const [calAcl, setCalAcl] = useState([]);
  const [calAclLoading, setCalAclLoading] = useState(false);
  const [calAclNewEmail, setCalAclNewEmail] = useState('');
  const [calAclAdding, setCalAclAdding] = useState(false);
  const [calAclError, setCalAclError] = useState('');
  const [contractEmailBody, setContractEmailBody] = useState('');
  const [contractEmailBank, setContractEmailBank] = useState('');
  const [contractEmailSaving, setContractEmailSaving] = useState(false);
  const [contractEmailSaved, setContractEmailSaved] = useState(false);
  const [googleReviewLink,    setGoogleReviewLink]    = useState('');
  const [googleReviewMessage, setGoogleReviewMessage] = useState('');
  const [reviewSaving,        setReviewSaving]        = useState(false);
  const [reviewSaved,         setReviewSaved]         = useState(false);
  const [googleToken, setGoogleToken]           = useState('');
  const [savingToken, setSavingToken]           = useState(false);
  const [tokenSaveResult, setTokenSaveResult]   = useState('');
  const [fpData, setFpData] = useState({ inside: null, outside: null });
  const [showItemEditor, setShowItemEditor]   = useState(false);
  const [elemOverrides,  setElemOverrides]    = useState({});
  const [customItems,    setCustomItems]      = useState([]);
  const [aiKnowledge,    setAiKnowledge]      = useState('');
  const [knowledgeFiles, setKnowledgeFiles]   = useState([]);
  const [kbSaving,       setKbSaving]         = useState(false);
  const [kbSaved,        setKbSaved]          = useState(false);
  const [kbUploading,    setKbUploading]      = useState(false);
  const kbFileRef = useRef(null);
  const [knowledgeMedia, setKnowledgeMedia]   = useState([]);
  const [invoiceDriveLink, setInvoiceDriveLink] = useState('');
  const [invoiceDriveSaving, setInvoiceDriveSaving] = useState(false);
  const [invoiceDriveSaved,  setInvoiceDriveSaved]  = useState(false);
  const [mediaTitle,     setMediaTitle]       = useState('');
  const [mediaDesc,      setMediaDesc]        = useState('');
  const [mediaUrl,       setMediaUrl]         = useState('');
  const [mediaUploading, setMediaUploading]   = useState(false);
  const mediaFileRef = useRef(null);
  const [chatbotEnabled,  setChatbotEnabled]  = useState(false);
  const [chatbotGreeting, setChatbotGreeting] = useState('');
  const [chatbotFollowup, setChatbotFollowup] = useState('');
  const [chatbotSaving,   setChatbotSaving]   = useState(false);
  const [chatbotSaved,    setChatbotSaved]    = useState(false);

  useEffect(() => {
    api.get('/admin/settings')
      .then(r => {
        setAiInstructions(r.data.ai_instructions || '');
        setAiKnowledge(r.data.ai_knowledge_text || '');
        setStaffSig(r.data.staff_signature || '');
        setDriveFolders(r.data.drive_folders ? JSON.parse(r.data.drive_folders) : []);
        setContractEmailBody(r.data.contract_email_body || '');
        setContractEmailBank(r.data.contract_email_bank || '');
        setGoogleReviewLink(r.data.google_review_link || '');
        setGoogleReviewMessage(r.data.google_review_message || '');
        try { setElemOverrides(r.data.seating_element_overrides ? JSON.parse(r.data.seating_element_overrides) : {}); } catch {}
        try { setCustomItems(r.data.seating_custom_items ? JSON.parse(r.data.seating_custom_items) : []); } catch {}
        setInvoiceDriveLink(r.data.finance_drive_root_link || '');
        setChatbotEnabled(r.data.wa_chatbot_enabled === 'true');
        setChatbotGreeting(r.data.wa_chatbot_greeting || DEFAULT_CHATBOT_GREETING);
        setChatbotFollowup(r.data.wa_chatbot_followup || DEFAULT_CHATBOT_FOLLOWUP);
        setLoading(false);
      })
      .catch(() => setLoading(false));
    // Fetch floorplan URLs from dedicated endpoints (handles both old base64 and new Supabase records)
    Promise.all(['inside', 'outside'].map(async sec => {
      try {
        const r = await api.get(`/admin/settings/floorplan/${sec}/url`);
        return [sec, { image: r.data.url, widthM: r.data.widthM, heightM: r.data.heightM }];
      } catch {
        return [sec, null];
      }
    })).then(results => {
      const fp = { inside: null, outside: null };
      results.forEach(([sec, val]) => { fp[sec] = val; });
      setFpData(fp);
    });
    checkWaStatus();
    loadUsers();
    loadCalAcl();
    loadKnowledgeFiles();
    loadKnowledgeMedia();
  }, []);

  async function loadUsers() {
    try { const { data } = await api.get('/admin/users'); setUsers(data); } catch {}
  }

  async function checkWaStatus() {
    setWaChecking(true);
    try { const { data } = await api.get('/admin/whatsapp-status'); setWaStatus(data); }
    catch (err) { setWaStatus({ state: 'error', error: err.message }); }
    finally { setWaChecking(false); }
  }

  async function handleSyncAll() {
    setSyncing(true); setSyncResult(null);
    try { const { data } = await api.post('/calendar/sync-all'); setSyncResult(data); }
    catch (err) { setSyncResult({ error: err.response?.data?.error || err.message }); }
    finally { setSyncing(false); }
  }

  async function handleSigUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    setSigUploading(true);
    try {
      const fd = new FormData();
      fd.append('signature', file);
      const { data } = await api.post('/admin/settings/staff-signature', fd);
      setStaffSig(data.dataUrl);
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally {
      setSigUploading(false);
      e.target.value = '';
    }
  }

  async function handleSigDelete() {
    if (!window.confirm('למחוק את חתימת הספק?')) return;
    try {
      await api.delete('/admin/settings/staff-signature');
      setStaffSig('');
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    }
  }

  async function handleChatbotSave() {
    setChatbotSaving(true); setChatbotSaved(false);
    try {
      await Promise.all([
        api.put('/admin/settings/wa_chatbot_enabled',  { value: chatbotEnabled ? 'true' : 'false' }),
        api.put('/admin/settings/wa_chatbot_greeting', { value: chatbotGreeting }),
        api.put('/admin/settings/wa_chatbot_followup', { value: chatbotFollowup }),
      ]);
      setChatbotSaved(true);
      setTimeout(() => setChatbotSaved(false), 3000);
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally {
      setChatbotSaving(false);
    }
  }

  async function handleSave() {
    setSaving(true); setSaved(false);
    try { await api.put('/admin/settings/ai_instructions', { value: aiInstructions }); setSaved(true); setTimeout(() => setSaved(false), 3000); }
    finally { setSaving(false); }
  }

  async function handleReviewSave() {
    setReviewSaving(true); setReviewSaved(false);
    try {
      await Promise.all([
        api.put('/admin/settings/google_review_link', { value: googleReviewLink }),
        api.put('/admin/settings/google_review_message', { value: googleReviewMessage }),
      ]);
      setReviewSaved(true);
      setTimeout(() => setReviewSaved(false), 3000);
    } finally {
      setReviewSaving(false);
    }
  }

  async function handleContractEmailSave() {
    setContractEmailSaving(true); setContractEmailSaved(false);
    try {
      await Promise.all([
        api.put('/admin/settings/contract_email_body', { value: contractEmailBody }),
        api.put('/admin/settings/contract_email_bank', { value: contractEmailBank }),
      ]);
      setContractEmailSaved(true);
      setTimeout(() => setContractEmailSaved(false), 3000);
    } finally {
      setContractEmailSaving(false);
    }
  }

  async function handleUserSave() {
    setUserSaving(true); setUserError('');
    try {
      if (editingUser.id) {
        await api.put(`/admin/users/${editingUser.id}`, editingUser);
      } else {
        await api.post('/admin/users', editingUser);
      }
      await loadUsers();
      setEditingUser(null);
    } catch (err) {
      setUserError(err.response?.data?.error || err.message);
    } finally {
      setUserSaving(false);
    }
  }

  async function handleUserDelete(id) {
    if (!window.confirm('למחוק את המשתמש?')) return;
    try { await api.delete(`/admin/users/${id}`); await loadUsers(); }
    catch (err) { alert(err.response?.data?.error || err.message); }
  }

  // Accepts a full Google Drive folder link (…/folders/<id>?usp=…, …?id=<id>) or a bare ID
  function extractDriveFolderId(input) {
    const s = String(input || '').trim();
    const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) || s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{10,}$/.test(s) ? s : null;
  }

  async function handleDriveFolderAdd() {
    if (!driveNewFolder.id.trim() || !driveNewFolder.name.trim()) return;
    const folderId = extractDriveFolderId(driveNewFolder.id);
    if (!folderId) { alert('הקישור לא נראה כמו קישור לתיקייה ב-Google Drive. פתחו את התיקייה ב-Drive והעתיקו את הקישור שלה.'); return; }
    const updated = [...driveFolders, { id: folderId, name: driveNewFolder.name.trim() }];
    setDriveFolders(updated);
    setDriveNewFolder({ id: '', name: '' });
    await saveDriveFolders(updated);
  }

  async function handleDriveFolderRemove(idx) {
    const updated = driveFolders.filter((_, i) => i !== idx);
    setDriveFolders(updated);
    await saveDriveFolders(updated);
  }

  async function loadCalAcl() {
    setCalAclLoading(true);
    try { const { data } = await api.get('/calendar/acl'); setCalAcl(data); }
    catch {}
    finally { setCalAclLoading(false); }
  }

  async function loadKnowledgeFiles() {
    try { const { data } = await api.get('/admin/knowledge-files'); setKnowledgeFiles(data); } catch {}
  }

  async function handleKbSave() {
    setKbSaving(true); setKbSaved(false);
    try {
      await api.put('/admin/settings/ai_knowledge_text', { value: aiKnowledge });
      setKbSaved(true); setTimeout(() => setKbSaved(false), 3000);
    } finally { setKbSaving(false); }
  }

  async function handleKbFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    setKbUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await api.post('/admin/knowledge-files', fd);
      setKnowledgeFiles(prev => [data, ...prev]);
    } catch (err) {
      alert(err.response?.data?.error || 'שגיאה בהעלאת הקובץ');
    } finally {
      setKbUploading(false);
      if (kbFileRef.current) kbFileRef.current.value = '';
    }
  }

  async function handleKbFileDelete(id) {
    if (!confirm('למחוק את הקובץ?')) return;
    try {
      await api.delete(`/admin/knowledge-files/${id}`);
      setKnowledgeFiles(prev => prev.filter(f => f.id !== id));
    } catch (err) {
      alert(err.response?.data?.error || 'שגיאה');
    }
  }

  // Extract a Drive folder ID from a pasted link (or accept a bare ID).
  function parseDriveFolderId(link) {
    const s = (link || '').trim();
    if (!s) return '';
    const m = s.match(/folders\/([\w-]+)/) || s.match(/[?&]id=([\w-]+)/);
    if (m) return m[1];
    if (/^[\w-]{15,}$/.test(s)) return s; // bare folder ID
    return null;
  }

  async function handleInvoiceDriveSave() {
    const id = parseDriveFolderId(invoiceDriveLink);
    if (id === null) { alert('הקישור לא נראה כמו קישור לתיקיית דרייב'); return; }
    setInvoiceDriveSaving(true); setInvoiceDriveSaved(false);
    try {
      await Promise.all([
        api.put('/admin/settings/finance_drive_root_link', { value: invoiceDriveLink.trim() }),
        api.put('/admin/settings/finance_drive_root_id',   { value: id }),
      ]);
      setInvoiceDriveSaved(true); setTimeout(() => setInvoiceDriveSaved(false), 3000);
    } catch (err) {
      alert(err.response?.data?.error || 'שגיאה בשמירה');
    } finally { setInvoiceDriveSaving(false); }
  }

  async function loadKnowledgeMedia() {
    try { const { data } = await api.get('/admin/knowledge-media'); setKnowledgeMedia(data); } catch {}
  }

  // Submit either an uploaded file (from the picker) or the pasted external URL.
  async function submitMedia(file) {
    if (!mediaTitle.trim()) { alert('נא להזין כותרת'); return; }
    if (!file && !mediaUrl.trim()) { alert('נא להעלות קובץ או להזין קישור'); return; }
    setMediaUploading(true);
    try {
      const fd = new FormData();
      fd.append('title', mediaTitle.trim());
      fd.append('description', mediaDesc.trim());
      if (file) fd.append('file', file);
      else { fd.append('url', mediaUrl.trim()); fd.append('mediaType', 'video'); }
      const { data } = await api.post('/admin/knowledge-media', fd);
      setKnowledgeMedia(prev => [data, ...prev]);
      setMediaTitle(''); setMediaDesc(''); setMediaUrl('');
    } catch (err) {
      alert(err.response?.data?.error || 'שגיאה בהעלאת המדיה');
    } finally {
      setMediaUploading(false);
      if (mediaFileRef.current) mediaFileRef.current.value = '';
    }
  }

  async function handleMediaDelete(id) {
    if (!confirm('למחוק את המדיה?')) return;
    try {
      await api.delete(`/admin/knowledge-media/${id}`);
      setKnowledgeMedia(prev => prev.filter(m => m.id !== id));
    } catch (err) {
      alert(err.response?.data?.error || 'שגיאה');
    }
  }

  async function handleCalAclAdd() {
    const email = calAclNewEmail.trim();
    if (!email) return;
    setCalAclAdding(true); setCalAclError('');
    try {
      const { data } = await api.post('/calendar/acl', { email });
      setCalAcl(prev => [...prev, data]);
      setCalAclNewEmail('');
    } catch (err) {
      setCalAclError(err.response?.data?.error || err.message);
    } finally {
      setCalAclAdding(false);
    }
  }

  async function handleCalAclRemove(ruleId) {
    try {
      await api.delete(`/calendar/acl/${encodeURIComponent(ruleId)}`);
      setCalAcl(prev => prev.filter(r => r.id !== ruleId));
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    }
  }

  async function saveGoogleToken() {
    setSavingToken(true);
    setTokenSaveResult('');
    try {
      await api.post('/admin/google-token', { token: googleToken.trim() });
      setTokenSaveResult('ok');
      setGoogleToken('');
    } catch (e) {
      setTokenSaveResult(e.response?.data?.error || 'שגיאה');
    } finally {
      setSavingToken(false);
    }
  }

  async function saveDriveFolders(folders) {
    setDriveSaving(true);
    try { await api.put('/admin/settings/drive_folders', { value: JSON.stringify(folders) }); }
    catch (err) { alert(err.response?.data?.error || err.message); }
    finally { setDriveSaving(false); }
  }

  const inputCls = 'w-full rounded-xl px-3 py-2 text-sm border border-violet-200 focus:border-violet-400 focus:outline-none text-slate-700';

  return (
    <div className="min-h-screen pb-20 bg-gradient-to-br from-violet-50 to-indigo-50 overflow-x-hidden" dir="rtl">
      <div className="sticky top-0 z-20 px-4 pt-5 pb-3 bg-white border-b border-violet-100 shadow-sm">
        <h1 className="text-xl font-black text-violet-700">הגדרות מערכת</h1>
      </div>

      <div className="px-4 pt-4 space-y-4">

        {/* ── User Management ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="text-lg">👥</span>
              <h2 className="font-black text-base text-slate-800">ניהול משתמשים</h2>
            </div>
            <button
              onClick={() => { setEditingUser(emptyUser); setUserError(''); }}
              className="text-xs font-bold text-white px-3 py-1.5 rounded-lg"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}
            >+ הוסף משתמש</button>
          </div>

          <div className="space-y-2">
            {users.map(u => (
              <div key={u.id} className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-y-1.5 rounded-xl border border-violet-50 bg-violet-50/40 px-3 py-2">
                <div className="min-w-0 flex-1 basis-24 sm:basis-auto sm:flex-initial">
                  <p className="text-sm font-bold text-slate-800 truncate">{u.display_name || u.username}</p>
                  <p className="text-xs text-slate-400 truncate">
                    {u.phone && <a href={`tel:${u.phone}`} className="text-violet-500">{u.phone}</a>}
                    {u.phone && u.email && ' · '}
                    {u.email}
                  </p>
                  {/* Login details, labelled: the bare username used to sit unlabelled before the phone */}
                  <p className="text-xs text-slate-400 mt-0.5">שם משתמש: <span dir="ltr" className="font-mono font-bold text-slate-700 select-all">{u.username}</span></p>
                  <PasswordPeek userId={u.id} />
                </div>
                <div className="flex items-center gap-1.5 shrink sm:shrink-0 min-w-0 max-w-full mr-2 flex-wrap justify-end">
                  {u.blocked && (
                    <span className="text-xs font-black px-2 py-0.5 rounded-full bg-red-100 text-red-600">חסום</span>
                  )}
                  {u.shabbat_mode && (
                    <span className="text-xs font-black px-2 py-0.5 rounded-full bg-sky-100 text-sky-700">שומר שבת</span>
                  )}
                  {u.app_registered_at && (
                    <span className="text-xs font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700"
                      title={`אפליקציית שיחות ${u.app_platform || ''} ${u.app_version || ''} · נרשם ${new Date(u.app_registered_at).toLocaleDateString('he-IL')}`}>
                      📱 אפליקציה
                    </span>
                  )}
                  {(u.roles?.length ? u.roles : [u.role]).map(r => (
                    <span key={r} className={`text-xs font-bold px-2 py-0.5 rounded-full ${ROLE_COLORS[r] || 'bg-slate-100 text-slate-600'}`}>
                      {ROLE_LABELS[r] || r}
                    </span>
                  ))}
                  <button onClick={() => { setEditingUser({ ...u, roles: u.roles?.length ? u.roles : [u.role], blocked: u.blocked || false, shabbat_mode: u.shabbat_mode || false, password: '' }); setUserError(''); }} className="text-slate-400 hover:text-violet-600 text-sm">✏️</button>
                  {(u.blocked || u.has_open_transfer) && (
                    <button onClick={() => setTransferUser(u)} title="העברת לידים ומשימות למשתמש אחר / השבה"
                      className="text-xs font-bold px-2 py-0.5 rounded-full border border-violet-200 text-violet-700 bg-white hover:bg-violet-50">
                      🔁 {u.blocked ? 'העברת לידים ומשימות' : 'השבת לידים ומשימות'}
                    </button>
                  )}
                  <button onClick={() => handleUserDelete(u.id)} className="text-slate-400 hover:text-red-500 text-sm">🗑</button>
                </div>
              </div>
            ))}
            {users.length === 0 && <p className="text-xs text-slate-400 text-center py-2">אין משתמשים</p>}
            {transferUser && <UserTransferModal user={transferUser} users={users} onClose={() => setTransferUser(null)} onChanged={loadUsers} />}
          </div>
        </div>

        {/* ── הערות מנהל: personal PIN + delete all (Phase 119) ── */}
        <ManagerNotesSettings />

        {/* ── AI Instructions ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">🤖</span>
            <h2 className="font-black text-base text-slate-800">הוראות לבינה מלאכותית</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">
            כתוב כאן כללים, סגנון ודוגמאות שישפיעו על כל תגובה שה-AI יציע ("הצע תשובה" ו"שפר"). ניתן לכתוב כמה כללים שרוצים.
          </p>
          {loading ? (
            <div className="text-xs animate-pulse text-slate-400">טוען...</div>
          ) : (
            <>
              <textarea
                value={aiInstructions}
                onChange={e => setAiInstructions(e.target.value)}
                rows={12}
                placeholder={`לדוגמה:\n- כתוב בגובה העיניים, בשפה יומיומית ולא פורמלית\n- הימנע ממילים כמו "בהחלט", "כמובן", "בוודאי"\n- משפטים קצרים, מקסימום 2-3 משפטים בתגובה\n- תמיד סיים עם שאלה שמקדמת את השיחה\n- אל תשתמש באמוג'ים`}
                className="w-full rounded-xl px-3 py-2.5 text-sm resize-none focus:outline-none border border-violet-200 focus:border-violet-400 text-slate-700"
                style={{ fontFamily: 'inherit', lineHeight: '1.6' }}
              />
              <button onClick={handleSave} disabled={saving}
                className="mt-3 w-full py-2.5 rounded-xl font-black text-sm transition disabled:opacity-50 text-white"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                {saving ? 'שומר...' : saved ? '✅ נשמר' : 'שמור הוראות'}
              </button>
            </>
          )}
        </div>

        {/* ── Call summary guidelines ── */}
        <CallPromptCard />

        {/* ── AI Knowledge Base ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">📚</span>
            <h2 className="font-black text-base text-slate-800">בסיס ידע לעוזר AI</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400" dir="rtl">
            מידע שה-AI יקרא תמיד — קודי גישה, מיקומים, נהלים, פרטי ציוד וכו'. ניתן לכתוב טקסט חופשי ולהעלות קבצי .txt או .pdf.
          </p>

          <textarea
            value={aiKnowledge}
            onChange={e => setAiKnowledge(e.target.value)}
            rows={8}
            dir="rtl"
            placeholder={`לדוגמה:\nקוד כספת: 1234\nקוד טלפון מוזיקה: 5678\nהטלפון של המוזיקה נמצא בארון הסגור בצד ימין של הבמה`}
            className="w-full rounded-xl px-3 py-2.5 text-sm resize-none focus:outline-none border border-violet-200 focus:border-violet-400 text-slate-700 mb-3"
            style={{ fontFamily: 'inherit', lineHeight: '1.6' }}
          />
          <button onClick={handleKbSave} disabled={kbSaving}
            className="w-full py-2.5 rounded-xl font-black text-sm transition disabled:opacity-50 text-white mb-4"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {kbSaving ? 'שומר...' : kbSaved ? '✅ נשמר' : 'שמור טקסט'}
          </button>

          <div className="border-t border-slate-100 pt-3">
            <p className="text-xs font-bold text-slate-600 mb-2">קבצים מצורפים (.txt / .pdf)</p>
            <label className={`block w-full py-2 rounded-xl font-bold text-sm text-center cursor-pointer border-2 border-dashed border-violet-300 text-violet-600 hover:bg-violet-50 transition mb-3 ${kbUploading ? 'opacity-50 cursor-not-allowed' : ''}`}>
              {kbUploading ? 'מעלה...' : '+ העלה קובץ'}
              <input ref={kbFileRef} type="file" accept=".txt,.pdf" className="hidden" onChange={handleKbFileUpload} disabled={kbUploading} />
            </label>
            {knowledgeFiles.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-2">אין קבצים עדיין</p>
            ) : (
              <div className="space-y-1.5">
                {knowledgeFiles.map(f => (
                  <div key={f.id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-100" dir="rtl">
                    <div>
                      {f.stored_name ? (
                        <button
                          onClick={async () => {
                            try {
                              const { data } = await api.get(`/admin/knowledge-files/${f.id}/url`);
                              window.open(data.url, '_blank');
                            } catch { alert('שגיאה בפתיחת הקובץ'); }
                          }}
                          className="text-sm font-medium text-violet-700 underline underline-offset-2 hover:text-violet-900 text-right"
                        >
                          {f.filename}
                        </button>
                      ) : (
                        <p className="text-sm font-medium text-slate-700">
                          {f.filename}
                          <span className="text-xs text-slate-400 font-normal mr-2">(הקובץ המקורי לא נשמר — העלה מחדש לצפייה)</span>
                        </p>
                      )}
                      <p className="text-xs text-slate-400">{new Date(f.created_at).toLocaleDateString('he-IL')}</p>
                    </div>
                    <button onClick={() => handleKbFileDelete(f.id)} className="text-red-400 hover:text-red-600 text-lg leading-none transition px-1">×</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Media the assistant can show (images / videos) ── */}
          <div className="border-t border-slate-100 pt-3 mt-3">
            <p className="text-xs font-bold text-slate-600 mb-1">מדיה שהעוזר יכול להציג (תמונות / סרטונים)</p>
            <p className="text-[11px] text-slate-400 mb-2">העוזר יציג את המדיה כשהיא רלוונטית לשאלה, לפי הכותרת ותיאור "מתי להציג".</p>
            <input value={mediaTitle} onChange={e => setMediaTitle(e.target.value)} dir="rtl"
              placeholder="כותרת (למשל: הפעלת מערכת סאונד)"
              className="w-full rounded-xl px-3 py-2 text-sm border border-violet-200 focus:outline-none focus:border-violet-400 text-slate-700 mb-2" />
            <input value={mediaDesc} onChange={e => setMediaDesc(e.target.value)} dir="rtl"
              placeholder='מתי להציג (למשל: כששואלים איך מפעילים סאונד/מגברים)'
              className="w-full rounded-xl px-3 py-2 text-sm border border-violet-200 focus:outline-none focus:border-violet-400 text-slate-700 mb-2" />
            <div className="flex gap-2 mb-2">
              <input value={mediaUrl} onChange={e => setMediaUrl(e.target.value)} dir="ltr"
                placeholder="קישור YouTube / Drive / וידאו"
                className="flex-1 min-w-0 rounded-xl px-3 py-2 text-sm border border-violet-200 focus:outline-none focus:border-violet-400 text-slate-700" />
              <button onClick={() => submitMedia(null)} disabled={mediaUploading}
                className="px-3 py-2 rounded-xl bg-violet-100 text-violet-700 text-sm font-bold whitespace-nowrap disabled:opacity-50">הוסף קישור</button>
            </div>
            <label className={`block w-full py-2 rounded-xl font-bold text-sm text-center cursor-pointer border-2 border-dashed border-violet-300 text-violet-600 hover:bg-violet-50 transition mb-3 ${mediaUploading ? 'opacity-50 cursor-not-allowed' : ''}`}>
              {mediaUploading ? 'מעלה...' : '+ העלה תמונה / סרטון'}
              <input ref={mediaFileRef} type="file" accept="image/*,video/*" className="hidden"
                onChange={e => { const f = e.target.files[0]; if (f) submitMedia(f); }} disabled={mediaUploading} />
            </label>
            {knowledgeMedia.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-2">אין מדיה עדיין</p>
            ) : (
              <div className="space-y-1.5">
                {knowledgeMedia.map(m => (
                  <div key={m.id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-100" dir="rtl">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-700 truncate">{m.media_type === 'image' ? '🖼️' : '🎬'} {m.title}</p>
                      {m.description && <p className="text-xs text-slate-400 truncate">{m.description}</p>}
                    </div>
                    <button onClick={() => handleMediaDelete(m.id)} className="text-red-400 hover:text-red-600 text-lg leading-none transition px-1 shrink-0">×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <AssistantLessons />

        {/* ── Finance: invoices Drive folder ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <h2 className="font-black text-base text-slate-800 mb-1">💰 תיקיית חשבוניות בדרייב</h2>
          <p className="text-xs text-slate-400 mb-3">
            הדבק קישור לתיקייה בגוגל דרייב שבה סריקת החשבוניות תשמור את הקבצים (בתוכה ייווצרו תיקיות חודשיות כמו 07-2026).
            אם לא מוגדר — תיווצר אוטומטית תיקייה בשם "חשבוניות".
          </p>
          <input value={invoiceDriveLink} onChange={e => setInvoiceDriveLink(e.target.value)} dir="ltr"
            placeholder="https://drive.google.com/drive/folders/..."
            className="w-full rounded-xl px-3 py-2.5 text-sm border border-violet-200 focus:outline-none focus:border-violet-400 text-slate-700 mb-2" />
          <button onClick={handleInvoiceDriveSave} disabled={invoiceDriveSaving}
            className="w-full py-2.5 rounded-xl font-black text-sm transition disabled:opacity-50 text-white"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {invoiceDriveSaving ? 'שומר...' : invoiceDriveSaved ? '✅ נשמר' : 'שמור תיקייה'}
          </button>
        </div>

        {/* ── Staff signature ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">✍️</span>
            <h2 className="font-black text-base text-slate-800">חתימת הספק לחוזה</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">תמונה זו תופיע בצד הספק בחוזה החתום שנשלח ללקוח.</p>
          {staffSig ? (
            <div className="flex items-center gap-3 mb-3">
              <img src={staffSig} alt="חתימת הספק" className="h-16 object-contain border border-slate-200 rounded-xl p-1 bg-white" />
              <button onClick={handleSigDelete} className="text-xs text-red-500 hover:underline">מחק חתימה</button>
            </div>
          ) : (
            <p className="text-xs text-slate-400 mb-3">לא הועלתה חתימה</p>
          )}
          <label className={`block w-full py-2.5 rounded-xl font-black text-sm text-white text-center cursor-pointer ${sigUploading ? 'opacity-50 pointer-events-none' : ''}`}
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {sigUploading ? 'מעלה...' : staffSig ? 'החלף חתימה' : 'העלה חתימה'}
            <input type="file" accept="image/*" className="hidden" onChange={handleSigUpload} disabled={sigUploading} />
          </label>
        </div>

        {/* ── Contract email content ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">📧</span>
            <h2 className="font-black text-base text-slate-800">תוכן אימייל חוזה חתום</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">הטקסט כאן יופיע באימייל שנשלח ללקוח לאחר החתימה על החוזה.</p>
          <label className="block text-xs font-bold text-slate-600 mb-1">הודעה אישית ללקוח</label>
          <textarea
            value={contractEmailBody}
            onChange={e => setContractEmailBody(e.target.value)}
            rows={4}
            placeholder="לדוגמה: מצפים לאירוע שלכם! לכל שאלה אנחנו זמינים."
            className="w-full rounded-xl px-3 py-2.5 text-sm resize-none focus:outline-none border border-violet-200 focus:border-violet-400 text-slate-700 mb-3"
            style={{ fontFamily: 'inherit', lineHeight: '1.6' }}
          />
          <label className="block text-xs font-bold text-slate-600 mb-1">פרטי תשלום / חשבון בנק</label>
          <textarea
            value={contractEmailBank}
            onChange={e => setContractEmailBank(e.target.value)}
            rows={4}
            placeholder="לדוגמה: בנק הפועלים, סניף 123, חשבון 456789, על שם שרביה בע&quot;מ"
            className="w-full rounded-xl px-3 py-2.5 text-sm resize-none focus:outline-none border border-violet-200 focus:border-violet-400 text-slate-700 mb-3"
            style={{ fontFamily: 'inherit', lineHeight: '1.6' }}
          />
          <button onClick={handleContractEmailSave} disabled={contractEmailSaving}
            className="w-full py-2.5 rounded-xl font-black text-sm transition disabled:opacity-50 text-white"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {contractEmailSaving ? 'שומר...' : contractEmailSaved ? 'נשמר' : 'שמור'}
          </button>
        </div>

        {/* ── Business details: id number, deductions file, phone (Phase 193) ── */}
        <BusinessDetailsCard />

        {/* ── Google review link ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">⭐</span>
            <h2 className="font-black text-base text-slate-800">ביקורות Google</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">קישור וטקסט ברירת מחדל לשליחת בקשת ביקורת ללקוחות אחרי האירוע.</p>
          <label className="block text-xs font-bold text-slate-600 mb-1">קישור לדף הביקורות</label>
          <input
            type="url"
            value={googleReviewLink}
            onChange={e => setGoogleReviewLink(e.target.value)}
            placeholder="https://g.page/r/..."
            dir="ltr"
            className="w-full rounded-xl px-3 py-2 text-sm focus:outline-none border border-violet-200 focus:border-violet-400 text-slate-700 mb-3"
          />
          <label className="block text-xs font-bold text-slate-600 mb-1">הודעה ברירת מחדל</label>
          <textarea
            value={googleReviewMessage}
            onChange={e => setGoogleReviewMessage(e.target.value)}
            rows={4}
            placeholder="לדוגמה: שלום! נשמח אם תשאירו לנו ביקורת קצרה: https://g.page/r/..."
            className="w-full rounded-xl px-3 py-2.5 text-sm resize-none focus:outline-none border border-violet-200 focus:border-violet-400 text-slate-700 mb-3"
            style={{ fontFamily: 'inherit', lineHeight: '1.6' }}
          />
          <button onClick={handleReviewSave} disabled={reviewSaving}
            className="w-full py-2.5 rounded-xl font-black text-sm transition disabled:opacity-50 text-white"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {reviewSaving ? 'שומר...' : reviewSaved ? 'נשמר' : 'שמור'}
          </button>
        </div>

        {/* ── WhatsApp status ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">💬</span>
            <h2 className="font-black text-base text-slate-800">WhatsApp — סטטוס חיבור</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">בדוק אם חיבור ה-WhatsApp (Green API) פעיל. אם לא מחובר — יש להיכנס ל-Green API ולסרוק מחדש.</p>
          {waChecking ? (
            <p className="text-xs animate-pulse text-slate-400">בודק סטטוס...</p>
          ) : waStatus ? (
            <div className={`text-xs rounded-lg px-3 py-2 border ${waStatus.state === 'authorized' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
              {waStatus.state === 'authorized' ? (
                <p>✅ WhatsApp מחובר{waStatus.accountInfo?.wid ? ` — ${waStatus.accountInfo.wid}` : ''}</p>
              ) : waStatus.state === 'notConfigured' ? (
                <p>⚙️ Green API לא מוגדר (חסרים ENV variables)</p>
              ) : (
                <>
                  <p>❌ WhatsApp לא מחובר — סטטוס: {waStatus.state || 'שגיאה'}</p>
                  {waStatus.error && <p className="mt-0.5 opacity-80">{waStatus.error}</p>}
                  <p className="mt-1">יש להיכנס ל-Green API ולסרוק מחדש את קוד ה-QR.</p>
                </>
              )}
            </div>
          ) : null}
          <button onClick={checkWaStatus} disabled={waChecking}
            className="mt-3 w-full py-2 rounded-xl font-bold text-sm transition disabled:opacity-50 text-white"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {waChecking ? '⏳ בודק...' : 'רענן סטטוס'}
          </button>
        </div>

        {/* ── WhatsApp chatbot ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">🤖</span>
            <h2 className="font-black text-base text-slate-800">בוט WhatsApp — תשובה אוטומטית</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">כשליד חדש שולח הודעה ראשונה, הבוט שולח הודעת פתיחה. כשהוא עונה (הודעה 2), הבוט שולח הודעת סגירה.</p>
          <label className="flex items-center gap-2 cursor-pointer mb-4">
            <div
              onClick={() => setChatbotEnabled(v => !v)}
              className={`relative w-10 h-6 rounded-full transition-colors cursor-pointer ${chatbotEnabled ? 'bg-violet-600' : 'bg-slate-200'}`}>
              <span className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${chatbotEnabled ? 'right-1' : 'right-5'}`} />
            </div>
            <span className="text-sm font-bold text-slate-700">{chatbotEnabled ? 'פעיל' : 'כבוי'}</span>
          </label>
          <div className="space-y-3">
            <div>
              <p className="text-xs font-bold text-slate-600 mb-1">הודעה ראשונה (שאלות)</p>
              <textarea
                value={chatbotGreeting}
                onChange={e => setChatbotGreeting(e.target.value)}
                rows={10}
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-violet-400 resize-none"
                dir="rtl"
              />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-600 mb-1">הודעה שנייה (תודה)</p>
              <textarea
                value={chatbotFollowup}
                onChange={e => setChatbotFollowup(e.target.value)}
                rows={3}
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-violet-400 resize-none"
                dir="rtl"
              />
            </div>
          </div>
          <button onClick={handleChatbotSave} disabled={chatbotSaving}
            className="mt-3 w-full py-2.5 rounded-xl font-black text-sm transition disabled:opacity-50 text-white"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {chatbotSaving ? 'שומר...' : chatbotSaved ? 'נשמר' : 'שמור'}
          </button>
        </div>

        {/* ── Google Calendar sync ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">📅</span>
            <h2 className="font-black text-base text-slate-800">Google Calendar — סנכרון כולל</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">שלח את כל הלידים עם תאריך אירוע ל-Google Calendar. אירועים קיימים יעודכנו, חסרים ייווצרו.</p>
          <button onClick={handleSyncAll} disabled={syncing}
            className="w-full py-2.5 rounded-xl font-black text-sm transition disabled:opacity-50 text-white"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {syncing ? '⏳ מסנכרן...' : 'סנכרן כל האירועים'}
          </button>
          {syncResult && !syncResult.error && (
            <div className="mt-2 text-xs rounded-lg px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-700">
              ✅ סונכרנו {syncResult.synced} אירועים בהצלחה{syncResult.failed > 0 ? `, נכשלו ${syncResult.failed}` : ''}
              {syncResult.errors?.length > 0 && <p className="mt-1 text-amber-600">{syncResult.errors[0]}</p>}
            </div>
          )}
          {syncResult?.error && (
            <p className="mt-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{syncResult.error}</p>
          )}
        </div>

        {/* ── Google Token Re-auth ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">🔑</span>
            <h2 className="font-black text-base text-slate-800">Google API — חידוש הרשאה</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">
            כאשר Gmail ו-Calendar מפסיקים לעבוד (שגיאת "invalid grant"), יש להריץ את הפקודה{' '}
            <code className="bg-slate-100 px-1 rounded">node server/scripts/googleAuth.js</code>{' '}
            מקומית ולהדביק את תוכן הקובץ <code className="bg-slate-100 px-1 rounded">server/google_token.json</code> כאן.
          </p>
          <textarea
            value={googleToken}
            onChange={e => setGoogleToken(e.target.value)}
            rows={4}
            className="w-full border border-slate-200 rounded-xl p-3 text-xs font-mono mb-3 resize-none focus:outline-none focus:ring-2 focus:ring-violet-300"
            placeholder='{"access_token":"...","refresh_token":"...","expiry_date":...}'
            dir="ltr"
          />
          <button
            onClick={saveGoogleToken}
            disabled={!googleToken.trim() || savingToken}
            className="px-5 py-2 rounded-xl font-bold text-sm text-white disabled:opacity-40"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {savingToken ? 'שומר...' : 'עדכן טוקן'}
          </button>
          {tokenSaveResult && (
            <p className={`text-xs mt-2 ${tokenSaveResult === 'ok' ? 'text-green-600' : 'text-red-500'}`}>
              {tokenSaveResult === 'ok' ? 'הטוקן עודכן בהצלחה' : tokenSaveResult}
            </p>
          )}
        </div>

        {/* ── Calendar Access ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">🔐</span>
            <h2 className="font-black text-base text-slate-800">גישה ליומן Google</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">הוסף כתובת Gmail של משתמש כדי שיוכל לראות את היומן באפליקציה. ניתן להסיר גישה בכל עת.</p>

          <div className="space-y-2 mb-3">
            {calAclLoading && <p className="text-xs text-slate-400 text-center py-2 animate-pulse">טוען...</p>}
            {!calAclLoading && calAcl.filter(r => r.scope?.type === 'user').map(r => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-violet-50 bg-violet-50/40 px-3 py-2 gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800 truncate">{r.scope.value}</p>
                  <p className="text-xs text-slate-400">{r.role === 'owner' ? 'בעלים' : r.role === 'writer' ? 'עריכה' : 'צפייה'}</p>
                </div>
                {r.role !== 'owner' && (
                  <button onClick={() => handleCalAclRemove(r.id)} className="shrink-0 text-slate-400 hover:text-red-500 text-sm">🗑</button>
                )}
              </div>
            ))}
            {!calAclLoading && calAcl.filter(r => r.scope?.type === 'user').length === 0 && (
              <p className="text-xs text-slate-400 text-center py-2">אין משתמשים עם גישה</p>
            )}
          </div>

          <div className="flex gap-2">
            <input
              className="flex-1 min-w-0 rounded-xl px-3 py-2 text-sm border border-violet-200 focus:border-violet-400 focus:outline-none text-slate-700"
              placeholder="כתובת Gmail"
              value={calAclNewEmail}
              onChange={e => { setCalAclNewEmail(e.target.value); setCalAclError(''); }}
              onKeyDown={e => e.key === 'Enter' && handleCalAclAdd()}
              dir="ltr"
            />
            <button
              onClick={handleCalAclAdd}
              disabled={calAclAdding || !calAclNewEmail.trim()}
              className="shrink-0 px-4 py-2 rounded-xl font-black text-sm text-white disabled:opacity-40"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}
            >{calAclAdding ? '...' : 'הוסף'}</button>
          </div>
          {calAclError && <p className="text-xs text-red-600 mt-2">{calAclError}</p>}
        </div>

        {/* ── Google Drive folders ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">📂</span>
            <h2 className="font-black text-base text-slate-800">Google Drive — תיקיות</h2>
          </div>
          <p className="text-xs mb-3 text-slate-400">הגדר תיקיות Google Drive שמהן ניתן לצרף קבצים בשליחת הודעות ומסמכים. הדביקו את הקישור לתיקייה מ-Google Drive.</p>

          <div className="space-y-2 mb-3">
            {driveFolders.map((f, i) => (
              <div key={i} className="flex items-center justify-between rounded-xl border border-violet-50 bg-violet-50/40 px-3 py-2 gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800 truncate">{f.name}</p>
                  <p className="text-xs text-slate-400 truncate font-mono">{f.id}</p>
                </div>
                <button onClick={() => handleDriveFolderRemove(i)} className="shrink-0 text-slate-400 hover:text-red-500 text-sm">🗑</button>
              </div>
            ))}
            {driveFolders.length === 0 && <p className="text-xs text-slate-400 text-center py-2">אין תיקיות מוגדרות</p>}
          </div>

          <div className="flex gap-2">
            <input
              className="flex-1 min-w-0 rounded-xl px-3 py-2 text-sm border border-violet-200 focus:border-violet-400 focus:outline-none text-slate-700"
              placeholder="שם התיקיה"
              value={driveNewFolder.name}
              onChange={e => setDriveNewFolder(f => ({ ...f, name: e.target.value }))}
              onKeyDown={e => e.key === 'Enter' && handleDriveFolderAdd()}
            />
            <input
              className="flex-1 min-w-0 rounded-xl px-3 py-2 text-sm border border-violet-200 focus:border-violet-400 focus:outline-none text-slate-700 font-mono"
              placeholder="קישור לתיקייה ב-Drive"
              dir="ltr"
              value={driveNewFolder.id}
              onChange={e => setDriveNewFolder(f => ({ ...f, id: e.target.value }))}
              onKeyDown={e => e.key === 'Enter' && handleDriveFolderAdd()}
            />
            <button
              onClick={handleDriveFolderAdd}
              disabled={driveSaving || !driveNewFolder.id.trim() || !driveNewFolder.name.trim()}
              className="shrink-0 px-4 py-2 rounded-xl font-black text-sm text-white disabled:opacity-40"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}
            >+</button>
          </div>
          {driveSaving && <p className="text-xs text-slate-400 mt-2 text-center">שומר...</p>}
        </div>

        {/* ── Venue floor plan images ── */}
        <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">🗺️</span>
            <h2 className="font-black text-base text-slate-800">סקיצת פריסה — תמונות רקע</h2>
          </div>
          <p className="text-xs mb-4 text-slate-400">העלה תמונת בסיס (תוכנית אולם) לכל קטע. הזן את המידות האמיתיות כדי שהפריטים יוצגו בקנה מידה נכון.</p>
          {[['inside', 'פנים'], ['outside', 'חוץ']].map(([sec, lbl]) => (
            <FloorplanUpload key={sec} section={sec} label={lbl}
              existing={fpData[sec]}
              onSaved={(s, data) => setFpData(prev => ({ ...prev, [s]: data }))}
            />
          ))}
          <button onClick={() => setShowItemEditor(true)}
            className="mt-2 w-full py-2.5 rounded-xl font-bold text-sm border-2 border-dashed border-violet-300 text-violet-600 hover:bg-violet-50 transition">
            ערוך פריטים
          </button>
        </div>

        <VersionFooter />
      </div>

      {showItemEditor && (
        <ItemEditorModal
          overrides={elemOverrides}
          customItems={customItems}
          onSave={(newOv, newCustoms) => { setElemOverrides(newOv); setCustomItems(newCustoms); }}
          onClose={() => setShowItemEditor(false)}
        />
      )}

      {/* ── User edit/add modal ── */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={() => setEditingUser(null)}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-sm space-y-3" onClick={e => e.stopPropagation()} dir="rtl">
            <h3 className="font-black text-slate-800 text-base">{editingUser.id ? 'עריכת משתמש' : 'משתמש חדש'}</h3>

            <input className={inputCls} placeholder="שם תצוגה" value={editingUser.display_name}
              onChange={e => setEditingUser(u => ({ ...u, display_name: e.target.value }))} />
            <input className={inputCls} placeholder="שם משתמש *" value={editingUser.username}
              onChange={e => setEditingUser(u => ({ ...u, username: e.target.value }))} />
            <input className={inputCls} placeholder="אימייל" value={editingUser.email}
              onChange={e => setEditingUser(u => ({ ...u, email: e.target.value }))} />
            <input className={inputCls} placeholder="טלפון" value={editingUser.phone}
              onChange={e => setEditingUser(u => ({ ...u, phone: e.target.value }))} />
            <div className="border border-slate-200 rounded-xl p-3 space-y-2">
              <p className="text-xs font-black text-slate-500 mb-1">הרשאות</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                {ALL_PERMISSIONS.map(perm => (
                  <label key={perm} className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-violet-600"
                      checked={(editingUser.roles || []).includes(perm)}
                      onChange={e => setEditingUser(u => {
                        const cur = u.roles || [];
                        if (!e.target.checked) return { ...u, roles: cur.filter(r => r !== perm) };
                        const dept = DEPT_OF_MANAGER[perm];
                        return { ...u, roles: [...new Set([...cur, perm, ...(dept ? [dept] : [])])] };
                      })}
                    />
                    <span className="text-sm text-slate-700">{ROLE_LABELS[perm]}</span>
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-3 cursor-pointer select-none px-1">
              <div
                className={`relative w-10 h-5 rounded-full transition-colors ${editingUser.blocked ? 'bg-red-500' : 'bg-slate-200'}`}
                onClick={() => setEditingUser(u => ({ ...u, blocked: !u.blocked }))}
              >
                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${editingUser.blocked ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </div>
              <span className={`text-sm font-bold ${editingUser.blocked ? 'text-red-600' : 'text-slate-500'}`}>
                {editingUser.blocked ? 'חסום — לא יכול להיכנס למערכת' : 'פעיל'}
              </span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer select-none px-1">
              <div
                className={`relative w-10 h-5 rounded-full transition-colors ${editingUser.shabbat_mode ? 'bg-sky-500' : 'bg-slate-200'}`}
                onClick={() => setEditingUser(u => ({ ...u, shabbat_mode: !u.shabbat_mode }))}
              >
                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${editingUser.shabbat_mode ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </div>
              <span className={`text-sm font-bold ${editingUser.shabbat_mode ? 'text-sky-700' : 'text-slate-500'}`}>
                {editingUser.shabbat_mode ? 'שומר שבת — לא נשלחות הודעות בשישי ובשבת' : 'שומר שבת'}
              </span>
            </label>
            <input className={inputCls} placeholder={editingUser.id ? 'סיסמה חדשה (השאר ריק לשמירה)' : 'סיסמה *'}
              type="password" value={editingUser.password}
              onChange={e => setEditingUser(u => ({ ...u, password: e.target.value }))} />

            {userError && <p className="text-xs text-red-600">{userError}</p>}

            <div className="flex gap-2 pt-1">
              <button onClick={handleUserSave} disabled={userSaving}
                className="flex-1 py-2.5 rounded-xl font-black text-sm text-white disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                {userSaving ? 'שומר...' : 'שמור'}
              </button>
              <button onClick={() => setEditingUser(null)}
                className="flex-1 py-2.5 rounded-xl font-bold text-sm border border-slate-200 text-slate-600 hover:bg-slate-50">
                ביטול
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Running version line at the bottom of הגדרות (from /api/version).
function VersionFooter() {
  const [v, setV] = useState(null);
  useEffect(() => { api.get('/version').then(r => setV(r.data)).catch(() => {}); }, []);
  if (!v) return null;
  const built = v.buildTime ? new Date(v.buildTime).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <p className="text-center text-[11px] text-slate-400 pt-2" dir="rtl">
      ProEvent CRM · גרסה {v.version}{built ? ` · נבנה ${built}` : ''}{v.commit ? ` · ${v.commit}` : ''}
    </p>
  );
}

// "סיסמה: •••••• 👁" under a user in ניהול משתמשים. The password is fetched only when the eye is
// pressed (GET /admin/users/:id/password) and hidden again on the next press.
function PasswordPeek({ userId }) {
  const [state, setState] = useState({ shown: false, loading: false, password: undefined });
  async function toggle() {
    if (state.shown) { setState({ shown: false, loading: false, password: undefined }); return; }
    setState(s => ({ ...s, loading: true }));
    try {
      const { data } = await api.get(`/admin/users/${userId}/password`);
      setState({ shown: true, loading: false, password: data.password });
    } catch {
      setState({ shown: true, loading: false, password: undefined });
    }
  }
  return (
    <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
      <span>סיסמה:</span>
      {!state.shown
        ? <span className="tracking-widest">••••••</span>
        : state.password
          ? <span dir="ltr" className="font-mono font-bold text-slate-700 select-all">{state.password}</span>
          : <span>{state.password === null ? 'עוד לא ידועה — תופיע אחרי הכניסה הבאה של העובד, או אחרי שתגדיר סיסמה חדשה' : 'שגיאה בטעינה'}</span>}
      <button type="button" onClick={toggle} disabled={state.loading} title={state.shown ? 'הסתר סיסמה' : 'הצג סיסמה'}
        aria-label={state.shown ? 'הסתר סיסמה' : 'הצג סיסמה'} className="shrink-0 text-slate-400 hover:text-violet-600 disabled:opacity-50">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {state.shown && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </p>
  );
}
