import { useState, useEffect, useRef, useCallback } from 'react';
import api from '../api';
import SupplierCard from './SupplierCard';
import SupplierDealModal from './SupplierDealModal';
import AddSupplierModal from './AddSupplierModal';
import { rankOf, RANK_ORDER } from '../utils/supplierRank';
import { canSeeSupplierDeals, fmtDealAmount } from '../utils/supplierDeals';
import useVoiceToText from '../hooks/useVoiceToText';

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

// Multi-select supplier picker. category=null → all suppliers with search + category filter.
function SupplierPickerModal({ title, category, selected, onSave, onClose }) {
  const [suppliers, setSuppliers] = useState(null); // null = loading
  const [checked, setChecked]     = useState(() => new Set((selected || []).map(s => s.id)));
  const [search, setSearch]       = useState('');
  const [catFilter, setCatFilter] = useState('הכל');
  const [categories, setCategories] = useState([]);
  const [adding, setAdding]       = useState(false); // Phase 148: "+ ספק חדש" from inside the picker
  const rated = canSeeSupplierDeals();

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

// ── Phase 149: the brief is grouped into numbered sections that open and close ──
function Section({ n, title, note, closed, onToggle, children }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white">
      <button type="button" onClick={onToggle} className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-right">
        <span className="font-black text-slate-800 text-sm">{n}. {title}</span>
        <span className="flex items-center gap-2 shrink-0">
          {note}
          <span className="text-slate-400 text-xs">{closed ? '▾' : '▴'}</span>
        </span>
      </button>
      {!closed && <div className="px-3 pb-3 space-y-3">{children}</div>}
    </div>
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
        <div key={r.id} className="flex items-center gap-1.5">
          <input className={`${inputCls} !w-20 shrink-0 text-center`} dir="ltr" placeholder="19:00" value={r.time || ''} onChange={e => upd(r.id, 'time', e.target.value)} />
          <input className={inputCls} placeholder="מה קורה" value={r.text || ''} onChange={e => upd(r.id, 'text', e.target.value)} />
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
          <input className={`${inputCls} ${t.done ? 'line-through text-slate-400' : ''}`} placeholder="משימה" value={t.text || ''} onChange={e => upd(t.id, { text: e.target.value })} />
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
  // Assistant (Phase 149): reads the production-meeting notes and proposes what to fill
  const [aiBusy, setAiBusy]       = useState(false);
  const [aiError, setAiError]     = useState('');
  const [proposal, setProposal]   = useState(null); // { changes, summary, missing }
  const [picked, setPicked]       = useState({});   // change key → selected
  const [undoData, setUndoData]   = useState(null); // the brief as it was before the last fill

  useEffect(() => {
    api.get(`/leads/${leadId}/event-brief`)
      .then(r => {
        setAuto(r.data.auto || {});
        setData(r.data.brief || {});
      })
      .catch(() => {});
  }, [leadId]);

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
    set('categorySuppliers', { ...catSuppliers, [rowKey]: list });
  }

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

  async function askFill() {
    const notes = (data.meeting_notes || '').trim();
    if (!notes || aiBusy) return;
    setAiBusy(true); setAiError(''); setProposal(null);
    try {
      const { data: out } = await api.post(`/leads/${leadId}/event-brief/ai-fill`, { notes, data });
      setProposal(out);
      // everything is ticked except a one-line field that would replace an existing value
      setPicked(Object.fromEntries((out.changes || []).map(c => [c.key, c.mode !== 'replace'])));
    } catch (e) {
      setAiError(e.response?.data?.error || 'העוזר לא זמין כרגע, נסה שוב');
    } finally {
      setAiBusy(false);
    }
  }

  function applyProposal() {
    const chosen = (proposal?.changes || []).filter(c => picked[c.key]);
    if (!chosen.length) { setProposal(null); return; }
    const next = { ...data };
    for (const c of chosen) {
      if (c.kind === 'rows' || c.kind === 'tasks') {
        next[c.key] = [...(Array.isArray(data[c.key]) ? data[c.key] : []), ...c.value.map(x => ({ id: newId(), ...x }))];
      } else if (c.mode === 'append') {
        const cur = String(data[c.key] || '').trimEnd();
        next[c.key] = cur ? `${cur}\n${c.value}` : c.value;
      } else {
        next[c.key] = c.value;
      }
    }
    setUndoData(data);
    setData(next);
    scheduleSave(next);
    setProposal(null);
    setClosed({});
  }

  // "חזור" — the brief returns to what it was before the last fill (the notes stay as they are now)
  function undoFill() {
    if (!undoData) return;
    const back = { ...undoData, meeting_notes: data.meeting_notes };
    setData(back);
    scheduleSave(back);
    setUndoData(null);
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

          {/* Production-meeting notes — free writing during the call; not part of the PDF */}
          <div className="rounded-2xl border border-violet-200 bg-violet-50 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="font-black text-violet-800 text-sm">תיעוד פגישת הפקה</span>
              <span className="text-[11px] text-violet-500">נשמר תוך כדי כתיבה · לא נכנס ל-PDF</span>
            </div>
            <textarea
              className={`${inputCls} resize-none bg-white h-40 overflow-y-auto leading-relaxed`}
              placeholder="כותבים או מקליטים כאן תוך כדי השיחה עם הלקוח…"
              value={data.meeting_notes || ''}
              onChange={e => set('meeting_notes', e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <button type="button" onClick={voice.toggle} disabled={transcribing}
                className={`text-xs px-3 py-1.5 rounded-xl font-bold border transition disabled:opacity-50 ${
                  recording ? 'bg-rose-600 border-rose-600 text-white' : 'border-violet-300 text-violet-700 bg-white hover:bg-violet-100'}`}>
                {recording ? `מקליט… ${voice.mmss} · לחץ לסיום` : transcribing ? 'מתמלל את ההקלטה…' : '🎙 הקלט'}
              </button>
              <button type="button" onClick={askFill} disabled={aiBusy || recording || transcribing || !(data.meeting_notes || '').trim()}
                className="text-xs px-3 py-1.5 rounded-xl font-bold text-white disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                {aiBusy ? 'העוזר קורא את התיעוד…' : 'מלא את הבריף מהתיעוד'}
              </button>
              {undoData && !proposal && (
                <button type="button" onClick={undoFill}
                  className="text-xs px-3 py-1.5 rounded-xl font-bold border border-slate-300 text-slate-600 bg-white hover:bg-slate-100 transition">
                  חזור
                </button>
              )}
            </div>
            {voice.error && <p className="text-xs text-rose-600 mt-1.5">{voice.error}</p>}
            {aiError && <p className="text-xs text-rose-600 mt-1.5">{aiError}</p>}

            {/* The assistant's proposal — nothing enters the brief before "אשר ומלא" */}
            {proposal && (
              <div className="mt-3 rounded-xl border border-violet-200 bg-white p-3">
                {proposal.summary && <p className="text-sm text-slate-700 mb-2">{proposal.summary}</p>}
                {(proposal.changes || []).length === 0 ? (
                  <p className="text-sm text-slate-500">לא מצאתי בתיעוד משהו חדש להוסיף לבריף.</p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {proposal.changes.map(c => (
                      <label key={c.key} className="flex items-start gap-2 cursor-pointer">
                        <input type="checkbox" checked={!!picked[c.key]} onChange={e => setPicked(p => ({ ...p, [c.key]: e.target.checked }))}
                          className="w-4 h-4 accent-violet-600 shrink-0 mt-0.5" />
                        <span className="flex-1 min-w-0 text-xs">
                          <span className="font-bold text-violet-700">{c.label}</span>
                          <span className={`mr-1.5 text-[10px] px-1.5 py-0.5 rounded font-semibold ${c.mode === 'replace' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>{MODE_TAG[c.mode]}</span>
                          <span className="block text-slate-700 whitespace-pre-wrap break-words mt-0.5">
                            {c.kind === 'rows' ? c.value.map(r => [r.time, r.text].filter(Boolean).join(' – ')).join('\n')
                              : c.kind === 'tasks' ? c.value.map(t => `☐ ${t.text}`).join('\n')
                              : c.value}
                          </span>
                          {c.mode === 'replace' && <span className="block text-slate-400 mt-0.5">כתוב היום: {c.current}</span>}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {(proposal.missing || []).length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-100">
                    <p className="text-[11px] font-bold text-slate-500 mb-0.5">כדאי לברר עם הלקוח</p>
                    {proposal.missing.map((q, i) => <p key={i} className="text-xs text-slate-600">• {q}</p>)}
                  </div>
                )}
                <div className="flex gap-2 mt-3">
                  <button type="button" onClick={() => setProposal(null)}
                    className="border-2 border-slate-200 text-slate-500 font-bold py-1.5 px-4 rounded-xl hover:bg-slate-50 transition text-xs">
                    {(proposal.changes || []).length ? 'בטל' : 'סגור'}
                  </button>
                  {(proposal.changes || []).length > 0 && (
                    <button type="button" onClick={applyProposal}
                      className="flex-1 text-white font-bold py-1.5 rounded-xl text-xs"
                      style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                      אשר ומלא ({proposal.changes.filter(c => picked[c.key]).length})
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <Section n={1} title="פרטי האירוע" closed={closed[1]} onToggle={() => toggle(1)}>
            <Field label="שמות הלקוחות" auto={isAuto('client_name')}>
              <input className={inputCls} value={val('client_name')} onChange={e => set('client_name', e.target.value)} />
            </Field>
            <Field label="סוג אירוע" auto={isAuto('event_type')}>
              <input className={inputCls} value={val('event_type')} onChange={e => set('event_type', e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="תאריך אירוע" auto={isAuto('event_date')}>
                <input className={inputCls} value={val('event_date')} onChange={e => set('event_date', e.target.value)} />
              </Field>
              <Field label="יום בשבוע" auto={isAuto('day_of_week')}>
                <input className={inputCls} value={val('day_of_week')} onChange={e => set('day_of_week', e.target.value)} />
              </Field>
            </div>
            <Field label="שעות אירוע" auto={isAuto('event_time')}>
              <input className={inputCls} value={val('event_time')} onChange={e => set('event_time', e.target.value)} placeholder="שעת התחלה – שעת סיום" />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="מספר אורחים בחוזה" auto={isAuto('contract_guests')}>
                <input className={inputCls} value={val('contract_guests')} onChange={e => set('contract_guests', e.target.value)} />
              </Field>
              <Field label="מספר אורחים שצפוי להגיע">
                <input className={inputCls} value={val('expected_guests')} onChange={e => set('expected_guests', e.target.value)} />
              </Field>
            </div>
            <Field label="מנהל אירוע" auto={isAuto('event_manager')}>
              <input className={inputCls} value={val('event_manager')} onChange={e => set('event_manager', e.target.value)} />
            </Field>
          </Section>

          <Section n={2} title="גביית תשלום" closed={closed[2]} onToggle={() => toggle(2)}
            note={paid ? <span className="text-[11px] font-bold text-emerald-600">שולם ✓</span>
              : owes ? <span className="text-[11px] font-bold text-red-600">{fmtShekel(balance)} פתוח</span> : null}>
            <div className={`rounded-xl border px-3 py-2 ${owes ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
              <p className="text-xs font-bold text-slate-500">יתרה לגבייה <AutoChip /></p>
              <p className={`text-lg font-black ${owes ? 'text-red-600' : 'text-slate-800'}`}>
                {paid ? 'התקבל מלוא התשלום ✓' : balance !== null ? fmtShekel(balance) : '—'}
              </p>
              <p className="text-[11px] text-slate-400">אותו מספר כמו "יתרה לתשלום" בכרטיס הליד. את קבלת התשלום מסמנים בכרטיס.</p>
            </div>
            <Field label="הערה לגבייה">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('payment_note')} onChange={e => set('payment_note', e.target.value)} placeholder="למשל: הלקוח ישלם ביום האירוע – לוודא לפני תחילת האירוע" />
            </Field>
          </Section>

          <Section n={3} title={'לו"ז הקמות'} closed={closed[3]} onToggle={() => toggle(3)}>
            <RowsEditor rows={data.setup_rows} onChange={v => set('setup_rows', v)} />
            <textarea className={`${inputCls} resize-none`} rows={2} placeholder={'טקסט חופשי ללו"ז ההקמות'} value={val('setup_schedule')} onChange={e => set('setup_schedule', e.target.value)} />
          </Section>

          <Section n={4} title={'לו"ז אירוע'} closed={closed[4]} onToggle={() => toggle(4)}>
            <RowsEditor rows={data.event_rows} onChange={v => set('event_rows', v)} />
            <textarea className={`${inputCls} resize-none`} rows={2} placeholder={'טקסט חופשי ללו"ז האירוע'} value={val('event_schedule')} onChange={e => set('event_schedule', e.target.value)} />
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
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {(catSuppliers[row.key] || []).map(s => (
                          <span key={s.id} className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-full px-2.5 py-1 text-xs">
                            <button onClick={() => openSupplier(s)}
                              className="font-semibold text-violet-700 underline underline-offset-2 hover:text-violet-900">{s.name}</button>
                            {dealTag(s)}
                            {s.phone && (
                              <a href={`tel:${s.phone.replace(/\D/g, '')}`} className="text-sky-600 underline underline-offset-2 hover:text-sky-800" dir="ltr">📞 {s.phone}</a>
                            )}
                            <button onClick={() => removeRowSupplier(row.key, s.id)}
                              className="text-rose-400 hover:text-rose-600 font-bold leading-none">&times;</button>
                          </span>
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
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {(catSuppliers.other || []).map(s => (
                        <span key={s.id} className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-full px-2.5 py-1 text-xs">
                          <button onClick={() => openSupplier(s)}
                            className="font-semibold text-violet-700 underline underline-offset-2 hover:text-violet-900">{s.name}</button>
                          {dealTag(s)}
                          {s.category && <span className="text-slate-400">{s.category}</span>}
                          {s.phone && (
                            <a href={`tel:${s.phone.replace(/\D/g, '')}`} className="text-sky-600 underline underline-offset-2 hover:text-sky-800" dir="ltr">📞 {s.phone}</a>
                          )}
                          <button onClick={() => removeRowSupplier('other', s.id)}
                            className="text-rose-400 hover:text-rose-600 font-bold leading-none">&times;</button>
                        </span>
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
                  </div>
                ))}
              </div>
            </div>
            <Field label="הערות צוות">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('team_notes')} onChange={e => set('team_notes', e.target.value)} placeholder="למשל: 2 מלצרים נוספים – טרם שובצו" />
            </Field>
          </Section>

          <Section n={6} title="סקיצה והעמדת החלל" closed={closed[6]} onToggle={() => toggle(6)}>
            <Field label="חלל פנימי">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('space_inner')} onChange={e => set('space_inner', e.target.value)} />
            </Field>
            <Field label="חלל חיצוני">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('space_outer')} onChange={e => set('space_outer', e.target.value)} />
            </Field>
            <Field label="אזור בופה">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('space_buffet')} onChange={e => set('space_buffet', e.target.value)} />
            </Field>
            <Field label="צורת הושבה">
              <input className={inputCls} value={val('seating_arrangement')} onChange={e => set('seating_arrangement', e.target.value)} />
            </Field>
          </Section>

          <Section n={7} title="תפריט אוכל" closed={closed[7]} onToggle={() => toggle(7)}>
            <Field label="תפריט אוכל" auto={isAuto('chef_menu')}>
              <input className={inputCls} value={val('chef_menu')} onChange={e => set('chef_menu', e.target.value)} />
            </Field>
            <Field label="בחירת מנות בתפריט">
              <textarea className={`${inputCls} resize-none`} rows={3} value={val('menu_selection')} onChange={e => set('menu_selection', e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="צורת הגשת אוכל">
                <input className={inputCls} value={val('food_service_style')} onChange={e => set('food_service_style', e.target.value)} />
              </Field>
              <Field label="אלרגיות של אורחים">
                <input className={inputCls} value={val('allergies')} onChange={e => set('allergies', e.target.value)} />
              </Field>
            </div>
            <Field label="דגשים למטבח">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('kitchen_notes')} onChange={e => set('kitchen_notes', e.target.value)} />
            </Field>
          </Section>

          <Section n={8} title="תפריט בר" closed={closed[8]} onToggle={() => toggle(8)}>
            <Field label="תפריט בר" auto={isAuto('bar_menu')}>
              <input className={inputCls} value={val('bar_menu')} onChange={e => set('bar_menu', e.target.value)} />
            </Field>
            <Field label="קוקטיילים">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('cocktails')} onChange={e => set('cocktails', e.target.value)} />
            </Field>
            <Field label="דגשים לבר">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('bar_notes')} onChange={e => set('bar_notes', e.target.value)} />
            </Field>
          </Section>

          <Section n={9} title="תאורה ומוזיקה" closed={closed[9]} onToggle={() => toggle(9)}>
            <Field label="תאורה">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('lighting')} onChange={e => set('lighting', e.target.value)} />
            </Field>
            <Field label="מוזיקה / DJ">
              <textarea className={`${inputCls} resize-none`} rows={2} value={val('music')} onChange={e => set('music', e.target.value)} />
            </Field>
          </Section>

          <Section n={10} title="משימות למנהל האירוע" closed={closed[10]} onToggle={() => toggle(10)}>
            {owes && (
              <p className="text-sm text-slate-700 flex items-center gap-2">
                <span className="w-4 h-4 rounded border border-slate-400 shrink-0" />
                לוודא קבלת {fmtShekel(balance)} לפני תחילת האירוע <AutoChip />
              </p>
            )}
            <TasksEditor tasks={data.tasks} onChange={v => set('tasks', v)} />
            <Field label="הערות על האירוע">
              <textarea className={`${inputCls} resize-none`} rows={4} value={val('event_notes')} onChange={e => set('event_notes', e.target.value)} />
            </Field>
          </Section>

          <Section n={11} title="לוגיסטיקה וציוד" closed={closed[11]} onToggle={() => toggle(11)}>
            <div className="grid grid-cols-2 gap-2">
              <Field label="חניות">
                <input className={inputCls} value={val('parking')} onChange={e => set('parking', e.target.value)} />
              </Field>
              <Field label="נגישות">
                <input className={inputCls} value={val('accessibility')} onChange={e => set('accessibility', e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="מקרן">
                <input className={inputCls} value={val('projector')} onChange={e => set('projector', e.target.value)} />
              </Field>
              <Field label="מיקרופון">
                <input className={inputCls} value={val('microphone')} onChange={e => set('microphone', e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="עמדת די ג'יי">
                <input className={inputCls} value={val('dj_station')} onChange={e => set('dj_station', e.target.value)} />
              </Field>
              <Field label="כספת">
                <input className={inputCls} value={val('safe')} onChange={e => set('safe', e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="כיסא תינוק">
                <input className={inputCls} value={val('baby_chairs')} onChange={e => set('baby_chairs', e.target.value)} />
              </Field>
              <Field label="כמות ילדים">
                <input className={inputCls} value={val('children_count')} onChange={e => set('children_count', e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="שירותי נכים">
                <input className={inputCls} value={val('disabled_services')} onChange={e => set('disabled_services', e.target.value)} />
              </Field>
              <Field label={'האם שולם אקו"ם'}>
                <input className={inputCls} value={val('ekom_paid')} onChange={e => set('ekom_paid', e.target.value)} />
              </Field>
            </div>
            <Field label="תיזכור על צ'ק ביטחון">
              <input className={inputCls} value={val('security_check_reminder')} onChange={e => set('security_check_reminder', e.target.value)} />
            </Field>
            <Field label="דקורציה לאירוע">
              <input className={inputCls} value={val('decoration')} onChange={e => set('decoration', e.target.value)} />
            </Field>

            {/* Wedding-only fields */}
            {isWedding && (
              <div className="rounded-2xl border border-rose-100 bg-rose-50 p-3 space-y-3">
                <p className="text-xs font-bold text-rose-400">שדות לחתונה</p>
                <Field label="סוג חתונה (הפוכה/קלאסית)">
                  <input className={inputCls} value={val('wedding_type')} onChange={e => set('wedding_type', e.target.value)} />
                </Field>
                <Field label="יין לחופה (לבן/אדום)">
                  <input className={inputCls} value={val('wine_for_ceremony')} onChange={e => set('wine_for_ceremony', e.target.value)} />
                </Field>
                <Field label="חדר חתן כלה">
                  <input className={inputCls} value={val('bridal_suite')} onChange={e => set('bridal_suite', e.target.value)} />
                </Field>
                <Field label="חופה">
                  <input className={inputCls} value={val('ceremony_type')} onChange={e => set('ceremony_type', e.target.value)} placeholder="מסורתית במבוק / עומדת..." />
                </Field>
                <Field label="מיקום החופה">
                  <input className={inputCls} value={val('ceremony_location')} onChange={e => set('ceremony_location', e.target.value)} />
                </Field>
              </div>
            )}
          </Section>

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
