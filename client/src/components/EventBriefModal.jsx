import { useState, useEffect, useRef, useCallback } from 'react';
import api from '../api';
import SupplierCard from './SupplierCard';
import SupplierDealModal from './SupplierDealModal';
import AddSupplierModal from './AddSupplierModal';
import { rankOf, RANK_ORDER, canSeeSupplierRanks } from '../utils/supplierRank';
import { canSeeSupplierDeals, fmtDealAmount } from '../utils/supplierDeals';
import useVoiceToText from '../hooks/useVoiceToText';
import MenuFile from './MenuFile';
import useBackGuard from '../hooks/useBackGuard';

const SUPPLIER_TYPES = ['עיצוב', 'DJ', 'צלם מגנטים', 'צלם סטילס', 'רב', 'אחר'];

// Dedicated per-category supplier rows — each picks from the real suppliers DB
const CATEGORY_ROWS = [
  { key: 'waiters',    label: 'מלצרים',   category: 'מלצרים' },
  { key: 'bartenders', label: 'ברמנים',   category: 'ברמנים' },
  { key: 'catering',   label: 'קייטרינג', category: 'קייטרינג/שף' },
  { key: 'security',   label: 'מאבטח',    category: 'שומרים' },
  { key: 'hostess',    label: 'מארחת',    category: 'מארחות' },
];

const NEW_LABEL = { 'מלצרים': 'מלצר חדש', 'ברמנים': 'ברמן חדש', 'קייטרינג/שף': 'ספק קייטרינג חדש', 'שומרים': 'מאבטח חדש', 'מארחות': 'מארחת חדשה' };

// ── Phase 240: a supplier of the event as a row — arrival hours + reminders ─────────────────────
const hhmm = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '').trim()); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const fmtWhen = d => { const x = new Date(d); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };

// Hours (always editable — also after the suppliers were closed or a reminder went out), the two
// reminder buttons and the state of the last reminder.
// shift = this supplier was placed through "סידור עבודה": its hours come from there and its
// reminders are the shift schedule's own, so no second reminder is offered here.
function SupplierTimes({ arrive, leave, onChange, phone, reminder, shift, onRemind }) {
  const timeCls = 'border border-slate-300 rounded-lg px-1.5 py-1 text-xs bg-white focus:outline-none focus:border-violet-400 w-[6.6rem]';
  const changed = reminder && !shift && hhmm(arrive) !== (reminder.arrive_time || '');
  return (
    <div className="mt-1.5 space-y-1.5">
      {shift ? (
        <div className="text-xs text-slate-600">
          הגעה: <b dir="ltr">{hhmm(shift.start)}</b>{shift.end ? <> · עד: <b dir="ltr">{hhmm(shift.end)}</b></> : null}
          <span className="text-slate-400"> · מסידור העבודה{shift.confirmed ? ' · ✅ אישר/ה הגעה' : ''}</span>
        </div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600">
          <label className="flex items-center gap-1">הגעה:
            <input type="time" value={hhmm(arrive)} onChange={e => onChange({ arrive: e.target.value })} className={timeCls} aria-label="שעת הגעה" /></label>
          <label className="flex items-center gap-1">עד:
            <input type="time" value={hhmm(leave)} onChange={e => onChange({ leave: e.target.value })} className={timeCls} aria-label="שעת סיום" /></label>
        </div>
      )}
      {!shift && String(phone || '').replace(/\D/g, '').length >= 9 && (
        <div data-html2canvas-ignore="true" className="flex gap-1.5 flex-wrap">
          <button type="button" onClick={() => onRemind('plain')}
            className="text-[11px] px-2.5 py-1 rounded-full border border-violet-300 text-violet-700 bg-white hover:bg-violet-50 font-bold">שלח תזכורת</button>
          <button type="button" onClick={() => onRemind('confirm')}
            className="text-[11px] px-2.5 py-1 rounded-full border border-emerald-300 text-emerald-700 bg-white hover:bg-emerald-50 font-bold">תזכורת + אישור הגעה</button>
        </div>
      )}
      {reminder && !shift && (
        <div data-html2canvas-ignore="true" className="text-[11px] font-semibold">
          {reminder.kind === 'confirm' && reminder.status === 'confirmed' && <span className="text-emerald-700">✅ אישר/ה הגעה · {fmtWhen(reminder.answered_at || reminder.sent_at)}</span>}
          {reminder.kind === 'confirm' && reminder.status === 'declined' && <span className="text-red-600">❌ לא מגיע/ה · {fmtWhen(reminder.answered_at || reminder.sent_at)}</span>}
          {reminder.kind === 'confirm' && reminder.status === 'sent' && <span className="text-amber-700">⏳ נשלחה תזכורת, עוד לא ענה/תה · {fmtWhen(reminder.sent_at)}</span>}
          {reminder.kind !== 'confirm' && <span className="text-slate-500">✓ נשלחה תזכורת · {fmtWhen(reminder.sent_at)}</span>}
          {changed && <span className="text-orange-600"> · השעה שונתה אחרי התזכורת</span>}
        </div>
      )}
    </div>
  );
}

// The message is shown (and may be edited) before anything goes out.
function ReminderModal({ leadId, target, onClose, onSent }) {
  const [text, setText]   = useState(null);
  const [busy, setBusy]   = useState(false);
  const [error, setError] = useState('');
  useBackGuard(true, onClose);
  useEffect(() => {
    api.post(`/leads/${leadId}/supplier-reminders/preview`, target)
      .then(r => setText(r.data.message || ''))
      .catch(e => { setText(''); setError(e.response?.data?.error || 'לא הצלחתי להכין את ההודעה'); });
  }, [leadId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function send() {
    if (busy || !String(text || '').trim()) return;
    setBusy(true); setError('');
    try {
      const r = await api.post(`/leads/${leadId}/supplier-reminders/send`, { ...target, message: text });
      onSent(r.data); onClose();
    } catch (e) { setError(e.response?.data?.error || 'ההודעה לא נשלחה'); setBusy(false); }
  }
  const confirm = target.kind === 'confirm';
  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" dir="rtl" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-4 space-y-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <h3 className="font-black text-base text-slate-800 flex-1">{confirm ? 'תזכורת + אישור הגעה' : 'תזכורת'} — {target.name || 'ספק'}</h3>
          <button onClick={onClose} aria-label="סגור" className="text-slate-400 hover:text-slate-600 text-xl leading-none">✕</button>
        </div>
        <p className="text-xs text-slate-500">
          תישלח בוואטסאפ ל-<span dir="ltr">{target.phone}</span>.
          {confirm ? ' מתחת להודעה יופיעו לספק שני כפתורים: "✅ מגיע/ה" ו"❌ לא מגיע/ה".' : ''}
        </p>
        {text === null ? <div className="text-sm text-slate-400 py-6 text-center">מכין את ההודעה…</div> : (
          <textarea value={text} onChange={e => setText(e.target.value)} rows={7}
            className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400" />
        )}
        {error && <div className="text-sm font-bold text-red-600">{error}</div>}
        <div className="flex gap-2">
          <button onClick={send} disabled={busy || text === null || !String(text).trim()}
            className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm disabled:opacity-50">{busy ? 'שולח…' : 'שלח בוואטסאפ'}</button>
          <button onClick={onClose} className="px-4 py-2.5 rounded-xl border-2 border-slate-200 text-slate-600 font-bold text-sm">ביטול</button>
        </div>
      </div>
    </div>
  );
}

// Multi-select supplier picker. category=null → all suppliers with search + category filter.
function SupplierPickerModal({ title, category, selected, onSave, onClose }) {
  const [suppliers, setSuppliers] = useState(null); // null = loading
  const [checked, setChecked]     = useState(() => new Set((selected || []).map(s => s.id)));
  const [search, setSearch]       = useState('');
  const [catFilter, setCatFilter] = useState('הכל');
  const [categories, setCategories] = useState([]);
  const [adding, setAdding]       = useState(false); // Phase 148: "+ ספק חדש" from inside the picker
  const rated = canSeeSupplierRanks();

  useEffect(() => {
    api.get('/suppliers').then(r => setSuppliers(r.data || [])).catch(() => setSuppliers([]));
    api.get('/suppliers/categories').then(r => setCategories(r.data || [])).catch(() => {});
  }, [category]);

  function onCreated(sup) {
    setSuppliers(prev => [sup, ...(prev || [])]);
    setChecked(prev => new Set(prev).add(sup.id));
    if (!category) setCatFilter('הכל');
    setSearch('');
    setAdding(false);
  }

  const list = (suppliers || []).filter(s => {
    if (category && s.category !== category) return false;
    if (!category && catFilter !== 'הכל' && s.category !== catFilter) return false;
    if (search && !(s.name || '').toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }).sort((a, b) => (rated ? RANK_ORDER[rankOf(a)] - RANK_ORDER[rankOf(b)] : 0) || (a.name || '').localeCompare(b.name || '', 'he'));

  function toggle(id) {
    setChecked(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function save() {
    // Keep previously-selected suppliers that are no longer visible/loaded, by id
    const byId = new Map((selected || []).map(s => [s.id, s]));
    const result = [];
    for (const id of checked) {
      const sup = (suppliers || []).find(s => s.id === id);
      if (sup) result.push({ id: sup.id, name: sup.name, phone: sup.phone || '', category: sup.category || '' });
      else if (byId.has(id)) result.push(byId.get(id));
    }
    onSave(result);
    onClose();
  }

  return (
    <>
    {adding && categories.length > 0 && (
      <AddSupplierModal
        categories={categories}
        initial={{ category: category || (catFilter !== 'הכל' ? catFilter : (categories[0]?.name || 'כללי')) }}
        onCreated={onCreated}
        onClose={() => setAdding(false)}
      />
    )}
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 px-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-4 flex flex-col max-h-[80vh]" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3 shrink-0">
          <h3 className="font-bold text-slate-800 text-base">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none">&times;</button>
        </div>

        <input
          autoFocus
          className={`${inputCls} mb-2 shrink-0`}
          placeholder="חיפוש לפי שם..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        {!category && categories.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2 shrink-0">
            {['הכל', ...categories.map(c => c.name)].map(c => (
              <button
                key={c}
                onClick={() => setCatFilter(c)}
                className={`text-[11px] px-2 py-0.5 rounded-full border font-semibold transition ${
                  catFilter === c ? 'bg-violet-600 border-violet-600 text-white' : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                }`}
              >{c}</button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-1 min-h-[80px]">
          {suppliers === null ? (
            <p className="text-sm text-slate-400 text-center py-4">טוען...</p>
          ) : list.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-4">
              {category ? 'אין ספקים בקטגוריה זו — אפשר להוסיף למטה.' : 'לא נמצאו ספקים.'}
            </p>
          ) : (
            list.map(s => (
              <label key={s.id} className="flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked.has(s.id)}
                  onChange={() => toggle(s.id)}
                  className="w-4 h-4 accent-violet-600 shrink-0"
                />
                <span className="text-sm text-slate-700 font-semibold flex-1 truncate">{s.name}</span>
                {rated && rankOf(s) && (
                  <span className={`text-[10px] font-black px-1.5 py-0.5 rounded shrink-0 ${{ A: 'bg-emerald-100 text-emerald-700', B: 'bg-amber-100 text-amber-700', C: 'bg-slate-100 text-slate-600', X: 'bg-rose-100 text-rose-600' }[rankOf(s)]}`}>{rankOf(s) === 'X' ? 'לא רלוונטי' : rankOf(s)}</span>
                )}
                {s.phone && <span className="text-xs text-slate-400" dir="ltr">{s.phone}</span>}
                {!category && s.category && (
                  <span className="text-[10px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded-full shrink-0">{s.category}</span>
                )}
              </label>
            ))
          )}
        </div>

        <button onClick={() => setAdding(true)}
          className="mt-2 shrink-0 w-full text-sm font-bold text-violet-700 border border-dashed border-violet-300 rounded-xl py-2 hover:bg-violet-50 transition">
          + {NEW_LABEL[category] || 'ספק חדש'}
        </button>
        <div className="flex gap-2 pt-3 shrink-0">
          <button onClick={onClose} className="border-2 border-slate-200 text-slate-500 font-bold py-2 px-4 rounded-xl hover:bg-slate-50 transition text-sm">ביטול</button>
          <button
            onClick={save}
            className="flex-1 text-white font-bold py-2 rounded-xl text-sm"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}
          >
            שמור ({checked.size})
          </button>
        </div>
      </div>
    </div>
    </>
  );
}

function AutoChip() {
  return (
    <span className="text-[10px] bg-slate-100 text-slate-400 px-1.5 py-0.5 rounded font-semibold mr-1">מולא אוטומטית</span>
  );
}

function Field({ label, auto, children }) {
  return (
    <div>
      <label className="flex items-center text-xs font-bold text-slate-500 mb-1">
        {label}
        {auto && <AutoChip />}
      </label>
      {children}
    </div>
  );
}

// ── The brief reads like a document (Phase 154): numbered sections that open and close, and text
// that grows with what is written in it instead of boxes that cut it. ──
function Section({ n, title, note, closed, onToggle, children }) {
  return (
    <div>
      <button type="button" onClick={onToggle} className="w-full flex items-center justify-between gap-2 border-b-2 border-slate-200 pb-1 pt-2 text-right">
        <span className="font-black text-base" style={{ color: '#1e3a5f' }}>{n}. {title}</span>
        <span className="flex items-center gap-2 shrink-0">
          {note}
          <span className="text-slate-500 text-xs">{closed ? '▾' : '▴'}</span>
        </span>
      </button>
      {!closed && <div className="pt-2 pb-2 space-y-2">{children}</div>}
    </div>
  );
}

// Text of the document: looks like plain text, becomes an editing box when touched, and is always
// as tall as its content.
const growCls = 'w-full resize-none overflow-hidden bg-transparent rounded-md border border-transparent hover:border-slate-200 focus:border-violet-400 focus:bg-violet-50/60 focus:outline-none px-1.5 py-0.5 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400';
function Grow({ value, onChange, placeholder, className = '', dir }) {
  const ref = useRef(null);
  // as tall as the text: on every change, once the fonts are in, and when the width changes
  useEffect(() => {
    const fit = () => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
    fit();
    const raf = requestAnimationFrame(fit);
    document.fonts?.ready?.then(fit).catch(() => {});
    window.addEventListener('resize', fit);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', fit); };
  }, [value]);
  return (
    <textarea ref={ref} rows={1} dir={dir} value={value ?? ''} placeholder={placeholder}
      onChange={e => onChange(e.target.value)} className={`${growCls} ${className}`} />
  );
}

let rowSeq = 0;
const newId = () => `${Date.now()}-${++rowSeq}`;

// Schedule rows: time + what happens
function RowsEditor({ rows, onChange, addLabel = '+ שורה' }) {
  const list = Array.isArray(rows) ? rows : [];
  const upd = (id, field, v) => onChange(list.map(r => r.id === id ? { ...r, [field]: v } : r));
  return (
    <div className="space-y-1.5">
      {list.map(r => (
        <div key={r.id} className="flex items-start gap-1.5">
          <input className={`${inputCls} !w-20 shrink-0 text-center`} dir="ltr" placeholder="19:00" value={r.time || ''} onChange={e => upd(r.id, 'time', e.target.value)} />
          <Grow placeholder="מה קורה" value={r.text || ''} onChange={v => upd(r.id, 'text', v)} className="border-slate-200" />
          <button type="button" onClick={() => onChange(list.filter(x => x.id !== r.id))} aria-label="מחק שורה"
            className="text-rose-400 hover:text-rose-600 font-bold text-lg leading-none px-1 shrink-0">&times;</button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...list, { id: newId(), time: '', text: '' }])}
        className="text-[11px] px-2 py-0.5 rounded-full border border-violet-300 text-violet-700 hover:bg-violet-50 transition font-semibold">{addLabel}</button>
    </div>
  );
}

// Checklist for the event manager
function TasksEditor({ tasks, onChange }) {
  const list = Array.isArray(tasks) ? tasks : [];
  const upd = (id, patch) => onChange(list.map(t => t.id === id ? { ...t, ...patch } : t));
  return (
    <div className="space-y-1.5">
      {list.map(t => (
        <div key={t.id} className="flex items-center gap-2">
          <input type="checkbox" checked={!!t.done} onChange={e => upd(t.id, { done: e.target.checked })} className="w-4 h-4 accent-violet-600 shrink-0" />
          <Grow placeholder="משימה" value={t.text || ''} onChange={v => upd(t.id, { text: v })} className={`border-slate-200 ${t.done ? 'line-through text-slate-500' : ''}`} />
          <button type="button" onClick={() => onChange(list.filter(x => x.id !== t.id))} aria-label="מחק משימה"
            className="text-rose-400 hover:text-rose-600 font-bold text-lg leading-none px-1 shrink-0">&times;</button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...list, { id: newId(), text: '', done: false }])}
        className="text-[11px] px-2 py-0.5 rounded-full border border-violet-300 text-violet-700 hover:bg-violet-50 transition font-semibold">+ משימה</button>
    </div>
  );
}

const fmtShekel = (n) => `₪${Math.round(Number(n)).toLocaleString('he-IL')}`;
const MODE_TAG = { set: 'ימולא', append: 'יתווסף', replace: 'יחליף את הקיים' };

const inputCls = 'w-full rounded-xl px-3 py-2 text-sm border border-slate-200 focus:border-violet-400 focus:outline-none text-slate-700';

export default function EventBriefModal({ leadId, onClose }) {
  const [auto, setAuto]     = useState({});
  const [data, setData]     = useState({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved]   = useState(false);
  const saveTimer = useRef(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [closed, setClosed]   = useState({});      // section number → collapsed
  const toggle = (n) => setClosed(c => ({ ...c, [n]: !c[n] }));
  // Assistant (Phase 149, widened in 154): reads the card, the contract, the sales conversations, the
  // meeting notes and what the user tells it, and proposes what to fill. The proposal waits inside the
  // document (data._ai) until the user approves it — nothing enters the brief by itself.
  const [aiBusy, setAiBusy]       = useState(false);
  const [aiError, setAiError]     = useState('');
  const [msg, setMsg]             = useState('');   // what the user writes to the assistant
  const [loaded, setLoaded]       = useState(false);
  const dataRef = useRef({});
  const [undoData, setUndoData]   = useState(null); // the brief as it was before the last fill

  useEffect(() => {
    api.get(`/leads/${leadId}/event-brief`)
      .then(r => {
        setAuto(r.data.auto || {});
        setData(r.data.brief || {});
        setLoaded(true);
      })
      .catch(() => {});
  }, [leadId]);

  // Phase 155: a menu file was picked / re-labelled. The server wrote menu_kinds into the brief, so
  // take that key (and the menu files) from it and leave everything typed here as it is.
  async function reloadMenus() {
    const r = await api.get(`/leads/${leadId}/event-brief`);
    setAuto(r.data.auto || {});
    setData(prev => {
      const next = { ...prev, menu_kinds: r.data.brief?.menu_kinds || prev.menu_kinds };
      scheduleSave(next);
      return next;
    });
  }

  const scheduleSave = useCallback((nextData) => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaving(true);
      try {
        await api.put(`/leads/${leadId}/event-brief`, { data: nextData });
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      } finally {
        setSaving(false);
      }
    }, 800);
  }, [leadId]);

  async function saveNow() {
    clearTimeout(saveTimer.current);
    setSaving(true);
    try {
      await api.put(`/leads/${leadId}/event-brief`, { data });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }

  function set(key, val) {
    const next = { ...data, [key]: val };
    setData(next);
    scheduleSave(next);
  }

  // Returns value for a field: saved override first, then auto-fill, then empty
  function val(key) {
    return data[key] !== undefined ? data[key] : (auto[key] ?? '');
  }

  // Returns true if the field has an auto value and hasn't been manually overridden
  function isAuto(key) {
    return !!auto[key] && data[key] === undefined;
  }

  // key of the category row whose picker is open ('other' = all-suppliers picker)
  const [pickerRow, setPickerRow] = useState(null);
  // supplier whose full card is open on top of the brief (closing returns here)
  const [openSupplierId, setOpenSupplierId] = useState(null);
  const catSuppliers = data.categorySuppliers || {};

  // Phase 139: managers — a click on a supplier picked from the suppliers list opens the deal for
  // this event (same record as in the lead card). Amounts are never part of the exported brief.
  const seeDeals = canSeeSupplierDeals();
  const [deals, setDeals] = useState({});          // supplier id → { deal_amount, deal_notes, deal_paid }
  const [dealSupplier, setDealSupplier] = useState(null);
  useEffect(() => {
    if (!seeDeals) return;
    api.get(`/leads/${leadId}/suppliers`).then(r => {
      const map = {};
      for (const s of (r.data || [])) map[s.id] = s;
      setDeals(map);
    }).catch(() => {});
  }, [leadId, seeDeals]);
  function openSupplier(s) {
    if (seeDeals) setDealSupplier({ ...s, ...(deals[s.id] ? { deal_amount: deals[s.id].deal_amount, deal_notes: deals[s.id].deal_notes, deal_paid: deals[s.id].deal_paid } : {}) });
    else setOpenSupplierId(s.id);
  }
  function dealTag(s) {
    const d = deals[s.id];
    if (!seeDeals || !d || d.deal_amount === null || d.deal_amount === undefined) return null;
    return <span data-html2canvas-ignore="true" className="font-bold text-slate-700">{fmtDealAmount(d.deal_amount)}{d.deal_paid ? ' ✓' : ''}</span>;
  }

  function setRowSuppliers(rowKey, list) {
    // the picker hands back bare supplier rows — keep the hours already written for each one
    const before = new Map((catSuppliers[rowKey] || []).map(x => [x.id, x]));
    set('categorySuppliers', { ...catSuppliers, [rowKey]: list.map(x => ({ ...x, arrive: x.arrive ?? before.get(x.id)?.arrive ?? '', leave: x.leave ?? before.get(x.id)?.leave ?? '' })) });
  }
  function setRowTimes(rowKey, id, patch) {
    set('categorySuppliers', { ...catSuppliers, [rowKey]: (catSuppliers[rowKey] || []).map(x => x.id === id ? { ...x, ...patch } : x) });
  }

  // Phase 240: the last reminder sent to each supplier of this event, and who was placed through
  // "סידור עבודה" (their hours and confirmation come from there).
  const [reminders, setReminders] = useState({});   // 's:<supplierId>' | 'x:<extKey>' → reminder
  const [shiftOf, setShiftOf]     = useState({});   // supplier id → { start, end, confirmed }
  const [remindTarget, setRemindTarget] = useState(null);
  const remKey = r => r.supplier_id ? `s:${r.supplier_id}` : `x:${r.ext_key}`;
  const loadReminders = useCallback(() => {
    api.get(`/leads/${leadId}/supplier-reminders`).then(r => {
      const m = {}; for (const x of r.data || []) m[remKey(x)] = x; setReminders(m);
    }).catch(() => {});
  }, [leadId]);
  useEffect(() => {
    loadReminders();
    const t = setInterval(loadReminders, 30000); // answers arrive from WhatsApp while the brief is open
    api.get(`/shifts/lead/${leadId}`).then(r => {
      const slots = new Map((r.data?.slots || []).map(sl => [sl.id, sl]));
      const m = {};
      for (const o of r.data?.offers || []) {
        const sl = o.status === 'accepted' && slots.get(o.slot_id);
        if (sl) m[o.supplier_id] = { start: sl.start_time, end: sl.end_time, confirmed: !!o.confirmed_at };
      }
      setShiftOf(m);
    }).catch(() => {});
    return () => clearInterval(t);
  }, [leadId, loadReminders]);
  const timesFor = (rowKey, sup) => (
    <SupplierTimes arrive={sup.arrive} leave={sup.leave} phone={sup.phone}
      onChange={patch => setRowTimes(rowKey, sup.id, patch)}
      reminder={reminders[`s:${sup.id}`]} shift={shiftOf[sup.id]}
      onRemind={kind => setRemindTarget({ supplier_id: sup.id, name: sup.name, phone: sup.phone, arrive: sup.arrive, leave: sup.leave, kind })} />
  );

  function removeRowSupplier(rowKey, id) {
    setRowSuppliers(rowKey, (catSuppliers[rowKey] || []).filter(s => s.id !== id));
  }

  function addSupplier(type) {
    const suppliers = [...(data.suppliers || []), { id: Date.now(), supplier_type: type, custom_type: '', name: '', phone: '', price: '' }];
    set('suppliers', suppliers);
  }

  function updateSupplier(id, field, v) {
    const suppliers = (data.suppliers || []).map(s => s.id === id ? { ...s, [field]: v } : s);
    set('suppliers', suppliers);
  }

  function removeSupplier(id) {
    const suppliers = (data.suppliers || []).filter(s => s.id !== id);
    set('suppliers', suppliers);
  }

  // The PDF is built on the server (like the contract), so it looks the same on every device.
  async function exportPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      clearTimeout(saveTimer.current);
      await api.put(`/leads/${leadId}/event-brief`, { data });
      const res = await api.get(`/leads/${leadId}/event-brief/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `כלי הפקה - ${auto.event_name || val('client_name') || 'אירוע'}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch {
      alert('לא הצלחתי להכין את ה-PDF, נסה שוב');
    } finally {
      setPdfBusy(false);
    }
  }

  // Recording → transcript lands at the end of the meeting notes
  const voice = useVoiceToText(text => {
    setData(prev => {
      const cur = (prev.meeting_notes || '').trimEnd();
      const next = { ...prev, meeting_notes: cur ? `${cur}\n${text}` : text };
      scheduleSave(next);
      return next;
    });
  });
  const recording = voice.state === 'recording', transcribing = voice.state === 'transcribing';

  dataRef.current = data;
  const ai = data._ai || null;
  const pending = Array.isArray(ai?.changes) ? ai.changes : [];
  const pendOf = Object.fromEntries(pending.map(c => [c.key, c]));

  async function askAssistant(message = '') {
    if (aiBusy) return;
    setAiBusy(true); setAiError('');
    try {
      const { _ai, ...clean } = dataRef.current;
      const { data: out } = await api.post(`/leads/${leadId}/event-brief/assistant`, { message, data: clean });
      const latest = dataRef.current;
      const fresh = Array.isArray(out.changes) ? out.changes : [];
      // a new proposal for a field replaces the one that was waiting for it
      const kept = (latest._ai?.changes || []).filter(c => !fresh.some(n => n.key === c.key));
      const now = new Date().toISOString();
      const next = {
        ...latest,
        _ai_first_at: latest._ai_first_at || now,
        _ai: { changes: [...kept, ...fresh], summary: out.summary || '', missing: Array.isArray(out.missing) ? out.missing : [], nothing: !!out.nothing, added: fresh.length, at: now },
      };
      setData(next);
      scheduleSave(next);
      if (message) setMsg('');
      if (fresh.length) setClosed({});
    } catch (e) {
      setAiError(e.response?.data?.error || 'העוזר לא זמין כרגע, נסה שוב');
    } finally {
      setAiBusy(false);
    }
  }

  // The first time a brief is opened the assistant fills what is already known, by itself.
  const firstRun = useRef(false);
  useEffect(() => {
    if (!loaded || firstRun.current) return;
    firstRun.current = true;
    if (!dataRef.current._ai_first_at) askAssistant('');
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Talking to the assistant: the recording is transcribed and sent to it as is
  const askVoice = useVoiceToText(text => askAssistant(text));
  const askRecording = askVoice.state === 'recording', askTranscribing = askVoice.state === 'transcribing';

  function applyChange(next, c) {
    if (c.kind === 'rows' || c.kind === 'tasks') {
      next[c.key] = [...(Array.isArray(next[c.key]) ? next[c.key] : []), ...c.value.map(x => ({ id: newId(), ...x }))];
    } else if (c.mode === 'append' || (c.mode === 'set' && c.kind === 'text' && String(next[c.key] || '').trim())) {
      const cur = String(next[c.key] || '').trimEnd();
      next[c.key] = cur ? `${cur}\n${c.value}` : c.value;
    } else {
      next[c.key] = c.value;
    }
  }

  // Approve (apply) or dismiss proposals — one field or all of them
  function resolveAi(keys, apply) {
    const cur = data;
    const list = cur._ai?.changes || [];
    const next = { ...cur };
    if (apply) for (const c of list.filter(x => keys.includes(x.key))) applyChange(next, c);
    next._ai = { ...cur._ai, changes: list.filter(x => !keys.includes(x.key)) };
    if (apply) setUndoData(cur);
    setData(next);
    scheduleSave(next);
  }

  // "חזור" — the brief returns to what it was before the last approval (the notes stay as they are now)
  function undoFill() {
    if (!undoData) return;
    const back = { ...undoData, meeting_notes: data.meeting_notes };
    setData(back);
    scheduleSave(back);
    setUndoData(null);
  }

  // The assistant's proposal for one field, shown right under it until it is approved or dismissed
  function pend(k) {
    const c = pendOf[k];
    if (!c) return null;
    const text = c.kind === 'rows' ? c.value.map(r => [r.time, r.text].filter(Boolean).join(' – ')).join('\n')
      : c.kind === 'tasks' ? c.value.map(t => `☐ ${t.text}`).join('\n') : c.value;
    return (
      <div className="mt-1 rounded-lg bg-violet-50 border border-violet-300 px-2.5 py-1.5">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-bold text-violet-800">הצעת העוזר · {MODE_TAG[c.mode]}</p>
            <p className="text-[15px] leading-relaxed text-slate-900 whitespace-pre-wrap break-words">{text}</p>
            {c.mode === 'replace' && <p className="text-xs text-slate-600 mt-0.5">כתוב היום: {c.current}</p>}
          </div>
          <button type="button" onClick={() => resolveAi([k], true)} aria-label={`אשר: ${c.label}`}
            className="shrink-0 w-10 h-10 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-black text-base">✓</button>
          <button type="button" onClick={() => resolveAi([k], false)} aria-label={`דחה: ${c.label}`}
            className="shrink-0 w-10 h-10 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 font-black text-base">✕</button>
        </div>
      </div>
    );
  }

  // One field of the document. `block`: the label sits above the text (long free text).
  function F(k, label, opts = {}) {
    const empty = !String(val(k) ?? '').trim();
    return (
      <div key={k}>
        <div className={opts.block ? '' : 'flex items-baseline gap-1'}>
          <span className="text-[13px] font-bold text-slate-600 shrink-0 whitespace-nowrap">{label}:{isAuto(k) && <AutoChip />}</span>
          <Grow value={String(val(k) ?? '')} onChange={v => set(k, v)} dir={opts.dir}
            placeholder={opts.placeholder || (opts.block ? 'לחץ כדי לכתוב…' : '—')}
            className={empty && opts.block ? 'border-dashed border-slate-300' : ''} />
        </div>
        {pend(k)}
      </div>
    );
  }

  const balance = auto.balance === null || auto.balance === undefined ? null : Number(auto.balance);
  const paid = !!auto.full_payment_confirmed;
  const owes = !paid && balance !== null && balance > 0;

  const isWedding = (auto.event_type || '').includes('חתונה');

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-white" dir="rtl">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 shrink-0">
        <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-2xl leading-none">&times;</button>
        <h2 className="font-black text-slate-800 text-base">בריף אירוע</h2>
        <div className="flex items-center gap-2">
          {saving && <span className="text-xs text-slate-400">שומר...</span>}
          {saved  && <span className="text-xs text-emerald-600 font-bold">נשמר</span>}
          <button
            onClick={saveNow}
            disabled={saving}
            className="text-xs px-3 py-1.5 rounded-xl font-bold text-white disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}
          >
            שמור
          </button>
          <button
            onClick={exportPdf}
            disabled={pdfBusy}
            className="text-xs px-3 py-1.5 rounded-xl font-bold border border-violet-300 text-violet-700 hover:bg-violet-50 transition disabled:opacity-50"
          >
            {pdfBusy ? 'מכין PDF…' : 'יצוא PDF'}
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 bg-slate-50">
        <div className="space-y-3 max-w-lg mx-auto">

          {/* The assistant */}
          <div className="rounded-2xl border border-violet-300 bg-violet-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-violet-900 text-sm">העוזר</span>
              {undoData && (
                <button type="button" onClick={undoFill}
                  className="text-xs px-3 py-1.5 rounded-xl font-bold border border-slate-300 text-slate-700 bg-white hover:bg-slate-100 transition">חזור למצב שלפני האישור</button>
              )}
            </div>
            {aiBusy ? (
              <p className="text-sm text-slate-800 mt-1">העוזר קורא את הכרטיס, החוזה, השיחות והתיעוד…</p>
            ) : ai ? (
              <>
                {ai.summary && <p className="text-sm text-slate-800 mt-1">{ai.summary}</p>}
                {ai.nothing && <p className="text-sm text-slate-800 mt-1">עדיין אין לי ממה למלא – אין שיחות, הודעות או הערות בכרטיס. אפשר לספר לי על האירוע בקול או בכתב.</p>}
                {!ai.nothing && !ai.summary && !pending.length && <p className="text-sm text-slate-800 mt-1">לא מצאתי משהו חדש להוסיף לבריף.</p>}
              </>
            ) : (
              <p className="text-sm text-slate-800 mt-1">אפשר לספר לי על האירוע בקול או בכתב, ואני אמלא את הבריף.</p>
            )}
            {pending.length > 0 && (
              <div className="mt-2 rounded-xl bg-white border border-violet-200 p-2.5">
                <p className="text-sm font-bold text-violet-900">{pending.length} פרטים מחכים לאישור שלך – מסומנים בסגול בתוך הבריף.</p>
                <div className="flex gap-2 mt-2">
                  <button type="button" onClick={() => resolveAi(pending.filter(c => c.mode !== 'replace').map(c => c.key), true)}
                    disabled={!pending.some(c => c.mode !== 'replace')}
                    className="flex-1 min-h-[44px] rounded-xl text-white font-bold text-sm disabled:opacity-50" style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                    אשר הכל ({pending.filter(c => c.mode !== 'replace').length})
                  </button>
                  <button type="button" onClick={() => resolveAi(pending.map(c => c.key), false)}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 font-bold text-sm hover:bg-slate-50">דחה הכל</button>
                </div>
                {pending.some(c => c.mode === 'replace') && <p className="text-xs text-slate-600 mt-1.5">הצעה שמחליפה משהו שכבר כתוב לא נכללת ב"אשר הכל" – מאשרים אותה ליד השדה.</p>}
              </div>
            )}
            {!aiBusy && (ai?.missing || []).length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-bold text-violet-900 mb-1">שאלות שנשארו פתוחות</p>
                <div className="space-y-1.5">
                  {ai.missing.map((q, i) => (
                    <p key={i} className="text-sm text-slate-900 bg-white border border-violet-200 rounded-lg px-2.5 py-1.5"><b>{i + 1}.</b> {q}</p>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-end gap-2 mt-3">
              <button type="button" onClick={askVoice.toggle} disabled={askTranscribing || aiBusy}
                aria-label={askRecording ? 'סיים הקלטה ושלח לעוזר' : 'דבר עם העוזר'}
                className={`shrink-0 h-12 rounded-full font-bold text-sm text-white disabled:opacity-50 ${askRecording ? 'bg-rose-600 px-4' : 'bg-violet-600 hover:bg-violet-700 w-12'}`}>
                {askRecording ? `${askVoice.mmss} · סיים` : '🎙'}
              </button>
              <div className="flex-1 min-w-0 bg-white rounded-xl border border-violet-300">
                <Grow value={msg} onChange={setMsg} placeholder={askTranscribing ? 'מתמלל…' : 'דבר או כתוב לעוזר…'} className="min-h-[46px] py-2.5" />
              </div>
              <button type="button" onClick={() => askAssistant(msg.trim())} disabled={aiBusy || !msg.trim()}
                className="shrink-0 h-12 px-4 rounded-xl text-white font-bold text-sm disabled:opacity-50" style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>שלח</button>
            </div>
            {askVoice.error && <p className="text-xs text-rose-600 mt-1.5">{askVoice.error}</p>}
            {aiError && <p className="text-xs text-rose-600 mt-1.5">{aiError}</p>}
            {ai && !aiBusy && (
              <button type="button" onClick={() => askAssistant('')} className="text-xs font-bold text-violet-800 underline underline-offset-2 mt-2">בדוק שוב את הכרטיס והשיחות</button>
            )}
          </div>

          {/* Production-meeting notes — free writing during the call; not part of the PDF */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between mb-2 gap-2">
              <span className="font-black text-slate-800 text-sm">תיעוד פגישת הפקה</span>
              <span className="text-[11px] text-slate-500">נשמר תוך כדי כתיבה · לא נכנס ל-PDF</span>
            </div>
            <textarea
              className={`${inputCls} resize-none bg-white h-40 overflow-y-auto leading-relaxed`}
              placeholder="כותבים או מקליטים כאן תוך כדי השיחה עם הלקוח…"
              value={data.meeting_notes || ''}
              onChange={e => set('meeting_notes', e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <button type="button" onClick={voice.toggle} disabled={transcribing}
                className={`text-xs px-3 py-2 rounded-xl font-bold border transition disabled:opacity-50 ${
                  recording ? 'bg-rose-600 border-rose-600 text-white' : 'border-violet-300 text-violet-700 bg-white hover:bg-violet-100'}`}>
                {recording ? `מקליט… ${voice.mmss} · לחץ לסיום` : transcribing ? 'מתמלל את ההקלטה…' : '🎙 הקלט את הפגישה'}
              </button>
              <button type="button" onClick={() => askAssistant('')} disabled={aiBusy || recording || transcribing || !(data.meeting_notes || '').trim()}
                className="text-xs px-3 py-2 rounded-xl font-bold text-white disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                {aiBusy ? 'העוזר קורא…' : 'מלא את הבריף מהתיעוד'}
              </button>
            </div>
            {voice.error && <p className="text-xs text-rose-600 mt-1.5">{voice.error}</p>}
          </div>

          {/* The document */}
          <article className="bg-white rounded-2xl border border-slate-200 px-4 pt-4 pb-3 space-y-1">
            <p className="text-xs font-bold text-slate-500">כלי הפקה</p>
            <h1 className="text-xl font-black leading-tight" style={{ color: '#1e3a5f' }}>{auto.event_name || [val('event_type'), val('client_name')].filter(Boolean).join(' – ') || 'בריף אירוע'}</h1>
            <p className="text-sm text-slate-600 pb-1">{[val('day_of_week') ? `יום ${val('day_of_week')}` : '', val('event_date'), val('event_time')].filter(Boolean).join(' · ')}</p>

          <Section n={1} title="פרטי האירוע" closed={closed[1]} onToggle={() => toggle(1)}>
            {F('client_name', 'שמות הלקוחות')}
            {F('event_type', 'סוג אירוע')}
            {F('event_date', 'תאריך אירוע')}
            {F('day_of_week', 'יום בשבוע')}
            {F('event_time', 'שעות אירוע', { placeholder: 'שעת התחלה – שעת סיום' })}
            {F('contract_guests', 'מספר אורחים בחוזה')}
            {F('expected_guests', 'מספר אורחים שצפוי להגיע')}
            {F('event_manager', 'מנהל אירוע')}
          </Section>

          <Section n={2} title="גביית תשלום" closed={closed[2]} onToggle={() => toggle(2)}
            note={paid ? <span className="text-[11px] font-bold text-emerald-700">שולם ✓</span>
              : owes ? <span className="text-[11px] font-bold text-red-700">{fmtShekel(balance)} פתוח</span> : null}>
            <div className={`rounded-xl border px-3 py-2 ${owes ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
              <p className="text-xs font-bold text-slate-600">יתרה לגבייה <AutoChip /></p>
              <p className={`text-lg font-black ${owes ? 'text-red-700' : 'text-slate-800'}`}>
                {paid ? 'התקבל מלוא התשלום ✓' : balance !== null ? fmtShekel(balance) : '—'}
              </p>
              <p className="text-[11px] text-slate-500">אותו מספר כמו "יתרה לתשלום" בכרטיס הליד. את קבלת התשלום מסמנים בכרטיס.</p>
            </div>
            {F('payment_note', 'הערה לגבייה', { block: true, placeholder: 'למשל: הלקוח ישלם ביום האירוע – לוודא לפני תחילת האירוע' })}
          </Section>

          <Section n={3} title={'לו"ז הקמות'} closed={closed[3]} onToggle={() => toggle(3)}>
            <RowsEditor rows={data.setup_rows} onChange={v => set('setup_rows', v)} />
            {pend('setup_rows')}
            {F('setup_schedule', 'טקסט חופשי', { block: true })}
          </Section>

          <Section n={4} title={'לו"ז אירוע'} closed={closed[4]} onToggle={() => toggle(4)}>
            <RowsEditor rows={data.event_rows} onChange={v => set('event_rows', v)} />
            {pend('event_rows')}
            {F('event_schedule', 'טקסט חופשי', { block: true })}
          </Section>

          <Section n={5} title="צוות האירוע" closed={closed[5]} onToggle={() => toggle(5)}>
            {/* Event suppliers — picked from the suppliers DB, per category */}
            <div>
              <span className="text-xs font-bold text-slate-500 block mb-2">ספקי האירוע</span>
              <div className="space-y-2">
                {CATEGORY_ROWS.map(row => (
                  <div key={row.key} className="bg-slate-50 rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-violet-600">{row.label}</span>
                      <button
                        data-html2canvas-ignore="true"
                        onClick={() => setPickerRow(row.key)}
                        className="text-[11px] px-2 py-0.5 rounded-full border border-violet-300 text-violet-700 hover:bg-violet-50 transition font-semibold"
                      >
                        + הוסף {row.label}
                      </button>
                    </div>
                    {(catSuppliers[row.key] || []).length > 0 && (
                      <div className="mt-2 divide-y divide-slate-200">
                        {(catSuppliers[row.key] || []).map(s => (
                          <div key={s.id} className="py-2 first:pt-0 last:pb-0">
                            <div className="flex items-center gap-2 text-xs">
                              <button onClick={() => openSupplier(s)}
                                className="font-bold text-sm text-violet-700 underline underline-offset-2 hover:text-violet-900">{s.name}</button>
                              {dealTag(s)}
                              {s.phone && (
                                <a href={`tel:${s.phone.replace(/\D/g, '')}`} className="text-sky-600 underline underline-offset-2 hover:text-sky-800" dir="ltr">📞 {s.phone}</a>
                              )}
                              <button onClick={() => removeRowSupplier(row.key, s.id)} data-html2canvas-ignore="true" aria-label={`הסר את ${s.name}`}
                                className="mr-auto text-rose-400 hover:text-rose-600 font-bold text-base leading-none px-1">&times;</button>
                            </div>
                            {timesFor(row.key, s)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {/* Other suppliers — pick from the whole DB */}
                <div className="bg-slate-50 rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-violet-600">ספקים נוספים</span>
                    <button
                      data-html2canvas-ignore="true"
                      onClick={() => setPickerRow('other')}
                      className="text-[11px] px-2 py-0.5 rounded-full border border-violet-300 text-violet-700 hover:bg-violet-50 transition font-semibold"
                    >
                      + הוסף ספק אחר
                    </button>
                  </div>
                  {(catSuppliers.other || []).length > 0 && (
                    <div className="mt-2 divide-y divide-slate-200">
                      {(catSuppliers.other || []).map(s => (
                        <div key={s.id} className="py-2 first:pt-0 last:pb-0">
                          <div className="flex items-center gap-2 text-xs flex-wrap">
                            <button onClick={() => openSupplier(s)}
                              className="font-bold text-sm text-violet-700 underline underline-offset-2 hover:text-violet-900">{s.name}</button>
                            {dealTag(s)}
                            {s.category && <span className="text-slate-400">{s.category}</span>}
                            {s.phone && (
                              <a href={`tel:${s.phone.replace(/\D/g, '')}`} className="text-sky-600 underline underline-offset-2 hover:text-sky-800" dir="ltr">📞 {s.phone}</a>
                            )}
                            <button onClick={() => removeRowSupplier('other', s.id)} data-html2canvas-ignore="true" aria-label={`הסר את ${s.name}`}
                              className="mr-auto text-rose-400 hover:text-rose-600 font-bold text-base leading-none px-1">&times;</button>
                          </div>
                          {timesFor('other', s)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Suppliers */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500">ספקים חיצוניים</span>
                <div className="flex flex-wrap gap-1 justify-end">
                  {SUPPLIER_TYPES.map(t => (
                    <button
                      key={t}
                      onClick={() => addSupplier(t)}
                      className="text-[11px] px-2 py-0.5 rounded-full border border-violet-300 text-violet-700 hover:bg-violet-50 transition font-semibold"
                    >
                      + {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {(data.suppliers || []).map(s => (
                  <div key={s.id} className="bg-slate-50 rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-violet-600">
                        {s.supplier_type === 'אחר' && s.custom_type ? s.custom_type : s.supplier_type}
                      </span>
                      <button onClick={() => removeSupplier(s.id)} className="text-rose-400 hover:text-rose-600 text-sm font-bold leading-none">&times;</button>
                    </div>
                    {s.supplier_type === 'אחר' && (
                      <input
                        className={`${inputCls} mb-2`}
                        placeholder="סוג ספק"
                        value={s.custom_type}
                        onChange={e => updateSupplier(s.id, 'custom_type', e.target.value)}
                      />
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      <input className={inputCls} placeholder="שם" value={s.name} onChange={e => updateSupplier(s.id, 'name', e.target.value)} />
                      <input className={inputCls} placeholder="טלפון" value={s.phone} onChange={e => updateSupplier(s.id, 'phone', e.target.value)} dir="ltr" />
                      <input className={inputCls} placeholder="מחיר" value={s.price} onChange={e => updateSupplier(s.id, 'price', e.target.value)} />
                    </div>
                    <SupplierTimes arrive={s.arrive} leave={s.leave} phone={s.phone}
                      onChange={patch => set('suppliers', (data.suppliers || []).map(x => x.id === s.id ? { ...x, ...patch } : x))}
                      reminder={reminders[`x:${s.id}`]}
                      onRemind={kind => setRemindTarget({ ext_key: String(s.id), name: s.name, phone: s.phone, arrive: s.arrive, leave: s.leave, kind })} />
                  </div>
                ))}
              </div>
            </div>
            {F('team_notes', 'הערות צוות', { block: true, placeholder: 'למשל: 2 מלצרים נוספים – טרם שובצו' })}
          </Section>

          <Section n={6} title="סקיצה והעמדת החלל" closed={closed[6]} onToggle={() => toggle(6)}>
            {F('space_inner', 'חלל פנימי', { block: true })}
            {F('space_outer', 'חלל חיצוני', { block: true })}
            {F('space_buffet', 'אזור בופה', { block: true })}
            {F('seating_arrangement', 'צורת הושבה')}
          </Section>

          <Section n={7} title="תפריט אוכל" closed={closed[7]} onToggle={() => toggle(7)}>
            {F('chef_menu', 'תפריט אוכל')}
            <MenuFile leadId={leadId} kind="chef" file={auto.menu_files?.chef || null} onChanged={reloadMenus} />
            {F('chef_menu_notes', 'הערות לתפריט', { block: true })}
            {F('menu_selection', 'בחירת מנות בתפריט', { block: true })}
            {F('food_service_style', 'צורת הגשת אוכל')}
            {F('allergies', 'אלרגיות של אורחים')}
            {F('kitchen_notes', 'דגשים למטבח', { block: true })}
          </Section>

          <Section n={8} title="תפריט בר" closed={closed[8]} onToggle={() => toggle(8)}>
            {F('bar_menu', 'תפריט בר')}
            <MenuFile leadId={leadId} kind="bar" file={auto.menu_files?.bar || null} onChanged={reloadMenus} />
            {F('bar_menu_notes', 'הערות לתפריט', { block: true })}
            {F('cocktails', 'קוקטיילים', { block: true })}
            {F('bar_notes', 'דגשים לבר', { block: true })}
          </Section>

          <Section n={9} title="תאורה ומוזיקה" closed={closed[9]} onToggle={() => toggle(9)}>
            {F('lighting', 'תאורה', { block: true })}
            {F('music', 'מוזיקה / DJ', { block: true })}
          </Section>

          <Section n={10} title="משימות למנהל האירוע" closed={closed[10]} onToggle={() => toggle(10)}>
            {owes && (
              <p className="text-sm text-slate-800 flex items-center gap-2">
                <span className="w-4 h-4 rounded border border-slate-400 shrink-0" />
                לוודא קבלת {fmtShekel(balance)} לפני תחילת האירוע <AutoChip />
              </p>
            )}
            <TasksEditor tasks={data.tasks} onChange={v => set('tasks', v)} />
            {pend('tasks')}
            {F('event_notes', 'הערות על האירוע', { block: true })}
          </Section>

          <Section n={11} title="לוגיסטיקה וציוד" closed={closed[11]} onToggle={() => toggle(11)}>
            {F('parking', 'חניות')}
            {F('accessibility', 'נגישות')}
            {F('projector', 'מקרן')}
            {F('microphone', 'מיקרופון')}
            {F('dj_station', "עמדת די ג'יי")}
            {F('safe', 'כספת')}
            {F('baby_chairs', 'כיסא תינוק')}
            {F('children_count', 'כמות ילדים')}
            {F('disabled_services', 'שירותי נכים')}
            {F('ekom_paid', 'האם שולם אקו"ם')}
            {F('security_check_reminder', "תיזכור על צ'ק ביטחון")}
            {F('decoration', 'דקורציה לאירוע')}

            {/* Wedding-only fields */}
            {isWedding && (
              <div className="rounded-2xl border border-rose-100 bg-rose-50 p-3 space-y-2">
                <p className="text-xs font-bold text-rose-700">שדות לחתונה</p>
                {F('wedding_type', 'סוג חתונה (הפוכה/קלאסית)')}
                {F('wine_for_ceremony', 'יין לחופה (לבן/אדום)')}
                {F('bridal_suite', 'חדר חתן כלה')}
                {F('ceremony_type', 'חופה', { placeholder: 'מסורתית במבוק / עומדת...' })}
                {F('ceremony_location', 'מיקום החופה')}
              </div>
            )}
          </Section>
          </article>

        </div>
      </div>

      {dealSupplier && (
        <SupplierDealModal
          leadId={leadId} supplier={dealSupplier}
          eventLabel={[val('client_name'), val('event_date')].filter(Boolean).join(' · ')}
          onClose={() => setDealSupplier(null)}
          onSaved={(u) => { setDeals(prev => ({ ...prev, [u.id]: u })); setDealSupplier(null); }}
          onOpenSupplier={(id) => { setDealSupplier(null); setOpenSupplierId(id); }}
        />
      )}

      {remindTarget && (
        <ReminderModal leadId={leadId} target={remindTarget} onClose={() => setRemindTarget(null)}
          onSent={row => setReminders(m => ({ ...m, [remKey(row)]: row }))} />
      )}

      {/* Full supplier card on top of the brief — closing it returns here */}
      {openSupplierId && (
        <SupplierCard supplierId={openSupplierId} onClose={() => setOpenSupplierId(null)} />
      )}

      {/* Supplier picker */}
      {pickerRow && (() => {
        const row = CATEGORY_ROWS.find(r => r.key === pickerRow);
        return (
          <SupplierPickerModal
            title={row ? `בחירת ${row.label}` : 'בחירת ספק'}
            category={row ? row.category : null}
            selected={catSuppliers[pickerRow] || []}
            onSave={list => setRowSuppliers(pickerRow, list)}
            onClose={() => setPickerRow(null)}
          />
        );
      })()}
    </div>
  );
}
