import { useState } from 'react';
import api from '../api';
import useBackGuard, { DIRTY_MSG } from '../hooks/useBackGuard';

// Phase 139 — the deal closed with one supplier for ONE event: how much he is owed, free-text
// terms for this event, and a "paid" mark. Managers only (the server enforces it). Opens on top
// of the lead card / the event brief; "לכרטיס הספק המלא" opens the supplier's own card.

export default function SupplierDealModal({ leadId, supplier, eventLabel, onClose, onSaved, onOpenSupplier }) {
  const initial = {
    amount: supplier.deal_amount === null || supplier.deal_amount === undefined ? '' : String(Number(supplier.deal_amount)),
    notes:  supplier.deal_notes || '',
    paid:   !!supplier.deal_paid,
  };
  const [amount, setAmount] = useState(initial.amount);
  const [notes,  setNotes]  = useState(initial.notes);
  const [paid,   setPaid]   = useState(initial.paid);
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState('');

  const dirty = amount !== initial.amount || notes !== initial.notes || paid !== initial.paid;
  useBackGuard(true, onClose, { isDirty: dirty });

  function close() {
    if (dirty && !window.confirm(DIRTY_MSG)) return;
    onClose();
  }

  async function save() {
    setSaving(true); setError('');
    try {
      const { data } = await api.put(`/leads/${leadId}/suppliers/${supplier.id}/deal`, { amount, notes, paid });
      onSaved({ ...supplier, ...data });
    } catch (err) {
      setError(err.response?.data?.error || 'השמירה נכשלה');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[72] flex items-center justify-center bg-black/50 px-4" dir="rtl" onClick={close}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-4 py-3 text-white" style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
          <div className="font-black text-base leading-tight">{supplier.name}</div>
          <div className="text-xs opacity-85 mt-0.5">הדיל לאירוע{eventLabel ? `: ${eventLabel}` : ' הזה'}</div>
        </div>

        <div className="p-4 space-y-3">
          <label className="block">
            <span className="text-xs font-bold text-slate-600 block mb-1">כמה צריך לשלם לו (₪)</span>
            <input value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
              inputMode="decimal" dir="ltr" placeholder="0"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm text-right focus:outline-none focus:border-violet-400" />
          </label>

          <label className="block">
            <span className="text-xs font-bold text-slate-600 block mb-1">פרטי הדיל לאירוע הזה</span>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4}
              placeholder="מה סוכם: שעות, מה כלול, תוספות..."
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm resize-none focus:outline-none focus:border-violet-400" />
          </label>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)}
              className="w-4 h-4 accent-emerald-600" />
            <span className="text-sm font-bold text-slate-700">שולם לספק</span>
          </label>

          {error && <p className="text-xs font-bold text-rose-600">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button onClick={save} disabled={saving}
              className="flex-1 py-2 rounded-xl font-bold text-white text-sm disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
              {saving ? 'שומר...' : 'שמור'}
            </button>
            <button onClick={close}
              className="flex-1 py-2 rounded-xl font-bold text-slate-600 text-sm border border-slate-200 hover:bg-slate-50 transition">
              ביטול
            </button>
          </div>

          {onOpenSupplier && (
            <button onClick={() => { if (dirty && !window.confirm(DIRTY_MSG)) return; onOpenSupplier(supplier.id); }}
              className="block w-full text-center text-xs font-bold text-violet-600 underline underline-offset-2 hover:text-violet-800 pt-1">
              לכרטיס הספק המלא ←
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
