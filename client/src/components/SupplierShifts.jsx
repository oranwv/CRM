import { useEffect, useState } from 'react';
import api from '../api';
import { canSeeSupplierDeals } from '../utils/supplierDeals';
import { canSeeSupplierRanks, canSetSupplierRanks } from '../utils/supplierRank';

// Phase 144 (סידור עבודה) — on the supplier card.
// ShiftProfile: rank per role (A / B / C / לא רלוונטי) + hourly wage. Managers only.
// Rank decides the order of the WhatsApp waves; "לא רלוונטי" = never gets a shift offer.
// ShiftHistory: every shift offer this supplier got and what happened with it.

const RANKS = [
  { v: 'A', label: 'A', on: 'bg-emerald-100 text-emerald-700 border-emerald-300' },
  { v: 'B', label: 'B', on: 'bg-amber-100 text-amber-700 border-amber-300' },
  { v: 'C', label: 'C', on: 'bg-slate-200 text-slate-700 border-slate-300' },
  { v: 'X', label: 'לא רלוונטי', on: 'bg-rose-100 text-rose-700 border-rose-300' },
];
const SHIFT_CATEGORIES = ['מלצרים', 'ברמנים', 'מארחות', 'שומרים', 'נקיון'];

export function ShiftProfile({ supplier, categories, onSaved }) {
  // Phase 214: department managers set the rating, everyone in הפקה sees it; the wage is managers only
  const canSee = canSeeSupplierRanks();
  const canEdit = canSetSupplierRanks();
  const canWage = canSeeSupplierDeals();
  const [ranks, setRanks] = useState(supplier.shift_ranks || {});
  const [wage, setWage]   = useState(supplier.hourly_wage ?? '');
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved]   = useState(false);
  const [err, setErr]       = useState('');
  useEffect(() => { setRanks(supplier.shift_ranks || {}); setWage(supplier.hourly_wage ?? ''); }, [supplier.id, supplier.shift_ranks, supplier.hourly_wage]);

  if (!canSee) return null;
  // Phase 148: every supplier is rated in his own category (for a photographer or a caterer it is
  // simply a quality rating); waiters / bartenders can also be rated in a second role.
  const roles = [...new Set([supplier.category, ...Object.keys(ranks)].filter(Boolean))];
  const showWage = canWage && (roles.some(r => SHIFT_CATEGORIES.includes(r)) || (wage !== '' && wage !== null));
  const otherCats = (categories || []).map(c => c.name).filter(n => !roles.includes(n));

  async function save(nextRanks = ranks, nextWage = wage) {
    setSaving(true); setErr('');
    try {
      const r = await api.put(`/suppliers/${supplier.id}/shift-profile`, { shift_ranks: nextRanks, hourly_wage: nextWage });
      onSaved?.(r.data);
      setSaved(true); setTimeout(() => setSaved(false), 1500);
    } catch (e) { setErr(e?.response?.data?.error || 'השמירה נכשלה'); }
    finally { setSaving(false); }
  }
  function pick(role, v) {
    const next = { ...ranks };
    if (next[role] === v) delete next[role]; else next[role] = v;
    setRanks(next); save(next, wage);
  }

  return (
    <div className="mt-2 rounded-xl border border-violet-100 bg-violet-50/40 px-3 py-2 space-y-2">
      <div className="text-xs font-black text-slate-600">דירוג</div>
      {roles.map(role => (
        <div key={role} className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold text-slate-500 w-14">{role}</span>
          {RANKS.map(r => (
            <button key={r.v} disabled={!canEdit} onClick={() => pick(role, r.v)}
              className={`text-xs font-bold px-2.5 py-0.5 rounded-lg border ${ranks[role] === r.v ? r.on : 'bg-white text-slate-400 border-slate-200'}`}>
              {r.label}
            </button>
          ))}
          {!ranks[role] && SHIFT_CATEGORIES.includes(role) && <span className="text-[10px] text-slate-400">ללא דירוג = נשלח אחרון</span>}
        </div>
      ))}
      {!canEdit ? null : adding ? (
        <select defaultValue="" onChange={e => { if (e.target.value) { pick(e.target.value, 'B'); setAdding(false); } }}
          className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white">
          <option value="">בחר תפקיד…</option>
          {otherCats.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      ) : (
        <button onClick={() => setAdding(true)} className="text-[11px] font-bold text-violet-600">+ דירוג בתפקיד נוסף</button>
      )}
      {showWage && <div className="flex items-center gap-2">
        <span className="text-xs font-bold text-slate-500">שכר לשעה ₪</span>
        <input value={wage} onChange={e => setWage(e.target.value.replace(/[^\d.]/g, ''))} onBlur={() => save()} inputMode="decimal" dir="ltr"
          className="w-20 text-sm border border-slate-200 rounded-lg px-2 py-0.5 text-center bg-white" />
        {saving && <span className="text-[10px] text-slate-400">שומר…</span>}
        {saved && <span className="text-[10px] text-emerald-600">✓ נשמר</span>}
      </div>}
      {err && <p className="text-xs text-rose-600">{err}</p>}
    </div>
  );
}

const STATUS_HE = { sent: 'נשלח, לא ענה', accepted: 'שובץ', declined: 'לא מתאים לו', closed: 'התמלא לפני שענה', cancelled: 'ביטל' };
const STATUS_CLS = { sent: 'text-slate-500', accepted: 'text-emerald-600', declined: 'text-slate-400', closed: 'text-slate-400', cancelled: 'text-rose-600' };
const fmtDate = d => (d ? new Date(d).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '');

export function ShiftHistory({ supplierId, onOpenLead }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get(`/suppliers/${supplierId}/shifts`).then(r => setRows(r.data)).catch(() => setRows([])); }, [supplierId]);
  if (!rows) return <p className="text-sm text-slate-400">טוען…</p>;
  if (!rows.length) return <p className="text-sm text-slate-400 text-center py-6">עוד לא נשלחו לו משמרות</p>;
  const counts = rows.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] || 0) + 1 }), {});
  return (
    <div className="space-y-2">
      <div className="flex gap-3 text-xs text-slate-500 flex-wrap">
        <span>שובץ: <b className="text-emerald-600">{counts.accepted || 0}</b></span>
        <span>לא מתאים: <b>{counts.declined || 0}</b></span>
        <span>ביטל: <b className="text-rose-600">{counts.cancelled || 0}</b></span>
        <span>לא ענה: <b>{counts.sent || 0}</b></span>
      </div>
      {rows.map(r => (
        <div key={r.id} onClick={() => onOpenLead?.(r.lead_id)}
          className={`flex items-center gap-2 bg-white border border-slate-100 rounded-xl px-3 py-2 text-sm ${onOpenLead ? 'cursor-pointer hover:border-violet-300' : ''}`}>
          <div className="min-w-0 flex-1">
            <div className="font-bold text-slate-700 truncate">{r.event_name || 'אירוע'}</div>
            <div className="text-xs text-slate-400">{fmtDate(r.event_date)} · {r.role}{r.start_time ? ` · ${r.start_time}–${r.end_time}` : ''}{r.manual ? ' · ידני' : ''}</div>
          </div>
          <span className={`text-xs font-bold shrink-0 ${STATUS_CLS[r.status] || ''}`}>{STATUS_HE[r.status] || r.status}</span>
        </div>
      ))}
    </div>
  );
}
