import { useState, useEffect } from 'react';
import api from '../api';
import AddSupplierModal from '../components/AddSupplierModal';
import SupplierCard from '../components/SupplierCard';
import { RANKS, rankOf, saveRank, canSeeSupplierRanks, canSetSupplierRanks } from '../utils/supplierRank';

const CATEGORY_COLORS = {
  'קייטרינג/שף': { bg: '#fed7aa', text: '#9a3412', border: '#fdba74' },
  'צלמים':       { bg: '#ddd6fe', text: '#5b21b6', border: '#c4b5fd' },
  'מלצרים':      { bg: '#bfdbfe', text: '#1e40af', border: '#93c5fd' },
  'ברמנים':      { bg: '#fde68a', text: '#92400e', border: '#fcd34d' },
  'שומרים':      { bg: '#e2e8f0', text: '#374151', border: '#cbd5e1' },
  'נקיון':       { bg: '#ccfbf1', text: '#134e4a', border: '#99f6e4' },
  'כללי':        { bg: '#f3f4f6', text: '#374151', border: '#d1d5db' },
  'מפיקים':      { bg: '#fce7f3', text: '#9d174d', border: '#fbcfe8' },
};

function fmtPhone(p) {
  if (!p) return p;
  const d = p.replace(/\D/g, '');
  return d.startsWith('972') ? '0' + d.slice(3) : p;
}

function categoryColor(cat) {
  return CATEGORY_COLORS[cat] || { bg: '#f3f4f6', text: '#374151', border: '#d1d5db' };
}

export default function SuppliersPage() {
  const [categories,       setCategories]       = useState([]);
  const [suppliers,        setSuppliers]        = useState([]);
  const [activeCategory,   setActiveCategory]   = useState('הכל');
  const [search,           setSearch]           = useState('');
  const [showAdd,          setShowAdd]          = useState(false);
  const [openSupplier,     setOpenSupplier]     = useState(null);
  const [showCatManager,   setShowCatManager]   = useState(false);
  const [newCatName,       setNewCatName]       = useState('');
  const [loading,          setLoading]          = useState(true);
  // Phase 148: rating — managers see it on every card, change it with one tap and filter by it
  const canRate = canSeeSupplierRanks();   // Phase 214: sees the rating (and the filter)
  const canSetRank = canSetSupplierRanks(); // … and may change it
  const [rankFilter,       setRankFilter]       = useState('all'); // all | A | B | C | none | X
  const [rankErr,          setRankErr]          = useState('');

  function load() {
    setLoading(true);
    Promise.all([
      api.get('/suppliers/categories'),
      api.get('/suppliers'),
    ]).then(([cRes, sRes]) => {
      setCategories(cRes.data);
      setSuppliers(sRes.data);
    }).catch(() => {}).finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, []);

  const allCats = ['הכל', ...categories.map(c => c.name)];

  // Phase 56: the search looks at every text on the supplier's card — name, category, phone,
  // email, description, סוג, תשלום, who added it, notes/interactions and file names — and
  // ignores apostrophe variants (ג'יי / ג׳יי / ג’יי) and extra spaces, so "מארחת" finds a
  // supplier even when the word is only in the description or in a note.
  const norm = v => (v == null ? '' : String(v)).toLowerCase().replace(/[׳'’‘ʼ`]/g, '').replace(/\s+/g, ' ').trim();
  const q = norm(search);
  const qDigits = q.replace(/\D/g, '');
  const SEARCH_FIELDS = ['name', 'category', 'phone', 'email', 'description', 'sug', 'payment', 'created_by_name', 'notes_text', 'files_text'];
  const filtered = suppliers.filter(s => {
    const matchCat = activeCategory === 'הכל' || s.category === activeCategory;
    const matchSearch = !q
      || SEARCH_FIELDS.some(f => norm(s[f]).includes(q))
      || (qDigits.length >= 3 && (s.phone || '').replace(/\D/g, '').includes(qDigits));
    const r = rankOf(s);
    const matchRank = !canRate || rankFilter === 'all' || (rankFilter === 'none' ? !r : r === rankFilter);
    return matchCat && matchSearch && matchRank;
  });

  async function setRank(s, v) {
    setRankErr('');
    try {
      const u = await saveRank(s, v);
      setSuppliers(prev => prev.map(x => (x.id === u.id ? { ...x, shift_ranks: u.shift_ranks } : x)));
    } catch (e) { setRankErr(e.response?.data?.error || 'הדירוג לא נשמר'); }
  }

  async function addCategory() {
    if (!newCatName.trim()) return;
    await api.post('/suppliers/categories', { name: newCatName.trim() }).catch(() => {});
    setNewCatName('');
    load();
  }

  async function deleteCategory(id, name) {
    if (!window.confirm(`למחוק את הקטגוריה "${name}"?`)) return;
    await api.delete(`/suppliers/categories/${id}`).catch(() => {});
    if (activeCategory === name) setActiveCategory('הכל');
    load();
  }

  function onSupplierCreated(s) {
    setSuppliers(prev => [s, ...prev]);
    setShowAdd(false);
  }

  async function deleteSupplier(id) {
    if (!window.confirm('למחוק ספק זה?')) return;
    await api.delete(`/suppliers/${id}`).catch(() => {});
    setSuppliers(prev => prev.filter(s => s.id !== id));
  }

  return (
    <div className="min-h-screen bg-slate-50" dir="rtl">
      {/* Top bar */}
      <div className="bg-white border-b border-slate-200 px-4 py-3 sticky crm-below-header z-10">
        <div className="flex items-center gap-2 flex-wrap">
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="חיפוש ספק..."
            className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-1.5 text-sm focus:outline-none focus:border-violet-400" />
          <button onClick={() => setShowAdd(true)}
            className="px-3 py-1.5 rounded-xl font-bold text-white text-xs shrink-0"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            + הוסף ספק
          </button>
          <button onClick={() => setShowCatManager(p => !p)}
            className="px-3 py-1.5 rounded-xl font-bold text-slate-600 text-xs border border-slate-200 hover:bg-slate-50 transition shrink-0">
            קטגוריות
          </button>
        </div>

        {/* Category manager */}
        {showCatManager && (
          <div className="mt-3 p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
            <div className="flex gap-2">
              <input value={newCatName} onChange={e => setNewCatName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addCategory()}
                placeholder="שם קטגוריה חדשה"
                className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-violet-400" />
              <button onClick={addCategory} disabled={!newCatName.trim()}
                className="px-3 py-1 rounded-lg text-xs font-bold text-white disabled:opacity-40"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                הוסף
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map(c => (
                <div key={c.id} className="flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full"
                  style={{ background: categoryColor(c.name).bg, color: categoryColor(c.name).text, border: `1px solid ${categoryColor(c.name).border}` }}>
                  {c.name}
                  <button onClick={() => deleteCategory(c.id, c.name)} className="opacity-60 hover:opacity-100 font-black leading-none">×</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Category tabs */}
        <div className="flex gap-1 mt-3 overflow-x-auto pb-0.5 scrollbar-hide">
          {allCats.map(cat => (
            <button key={cat} onClick={() => setActiveCategory(cat)}
              className={`shrink-0 px-3 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                activeCategory === cat ? 'bg-violet-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}>
              {cat}
              <span className="mr-1 text-[10px] opacity-70">
                ({cat === 'הכל' ? suppliers.length : suppliers.filter(s => s.category === cat).length})
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Supplier grid */}
      <div className="p-4">
        {canRate && (
          <div className="flex items-center gap-1 flex-wrap mb-3">
            <span className="text-xs text-slate-500 ml-1">דירוג:</span>
            {[['all', 'הכל'], ['A', 'A'], ['B', 'B'], ['C', 'C'], ['none', 'ללא דירוג'], ['X', 'לא רלוונטי']].map(([k, lbl]) => (
              <button key={k} onClick={() => setRankFilter(k)}
                className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border transition ${rankFilter === k ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
                {lbl}
              </button>
            ))}
            {rankErr && <span className="text-xs text-red-500 mr-2">{rankErr}</span>}
          </div>
        )}
        {loading && <p className="text-center text-slate-400 text-sm mt-8">טוען...</p>}
        {!loading && filtered.length === 0 && (
          <p className="text-center text-slate-400 text-sm mt-8">
            {search ? 'לא נמצאו ספקים תואמים' : 'אין ספקים בקטגוריה זו'}
          </p>
        )}
        {/* Phase 215: one supplier per row, one under the other (was a grid of squares) */}
        <div className="space-y-2">
          {filtered.map(s => {
            const col = categoryColor(s.category);
            return (
              <div key={s.id}
                onClick={() => setOpenSupplier(s.id)}
                className="bg-white border border-slate-200 rounded-2xl px-3 py-2.5 shadow-sm hover:shadow-md cursor-pointer transition group flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className={`font-black text-sm leading-tight truncate ${canRate && rankOf(s) === 'X' ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{s.name}</h3>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0"
                      style={{ background: col.bg, color: col.text, border: `1px solid ${col.border}` }}>
                      {s.category}
                    </span>
                  </div>
                  <div className="flex items-center gap-x-3 flex-wrap mt-1">
                    {s.phone && (
                      <a href={`tel:${s.phone}`} onClick={e => e.stopPropagation()}
                        className="text-xs text-violet-600 underline hover:text-violet-800" dir="ltr">
                        {fmtPhone(s.phone)}
                      </a>
                    )}
                    {s.email && <span className="text-xs text-slate-400 truncate" dir="ltr">{s.email}</span>}
                  </div>
                  {s.description && <p className="text-[11px] text-slate-400 mt-0.5 truncate">{s.description}</p>}
                </div>
                {canRate && (
                  <div className="flex gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                    {RANKS.map(r => (
                      <button key={r.v} title={r.title || `דירוג ${r.label}`} disabled={!canSetRank} onClick={() => setRank(s, r.v)}
                        className={`w-7 text-[11px] font-black py-1 rounded-md border transition ${rankOf(s) === r.v ? r.on : `bg-white text-slate-300 border-slate-100 ${canSetRank ? 'hover:text-slate-500' : ''}`}`}>
                        {r.label}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  onClick={e => { e.stopPropagation(); deleteSupplier(s.id); }}
                  className="hidden group-hover:block text-red-400 hover:text-red-600 text-sm font-bold leading-none shrink-0">
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {showAdd && (
        <AddSupplierModal
          categories={categories}
          onCreated={onSupplierCreated}
          onClose={() => setShowAdd(false)}
        />
      )}

      {openSupplier && (
        <SupplierCard
          supplierId={openSupplier}
          categories={categories}
          onClose={() => { setOpenSupplier(null); api.get('/suppliers').then(r => setSuppliers(r.data)).catch(() => {}); }}
        />
      )}
    </div>
  );
}
