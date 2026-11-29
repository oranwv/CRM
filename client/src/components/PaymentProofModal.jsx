import { useState, useRef } from 'react';
import api from '../api';
import useBackGuard from '../hooks/useBackGuard';

// Phase 151 — the step before a deposit / full payment is marked as received: amount, date,
// payment method, and the payment proof (אסמכתא; several files) — or "אין אסמכתא" with a reason.
// The same window opens from all four places: the stages "התקבלה מקדמה" and "אירוע הסתיים והתקבל
// תשלום", and the checkboxes "מקדמה התקבלה" / "תשלום מלא התקבל" in ניהול הפקה.
// It stores the proof (POST /payment-signals/mark) and hands amount + date back to the caller,
// which saves the lead; saving the lead is what opens the "בקשה לחשבונית" for the managers.
const TITLES = { deposit: 'התקבלה מקדמה', full_payment: 'התקבל תשלום מלא' };
// code = GreenInvoice payment type (the invoice window is prefilled with it)
const METHODS = [
  { label: 'העברה בנקאית', code: 4 },
  { label: 'ביט',          code: 10 },
  { label: 'פייבוקס',      code: 10 },
  { label: 'מזומן',        code: 1 },
  { label: "צ'ק",          code: 2 },
  { label: 'אשראי',        code: 3 },
];
const todayStr = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export default function PaymentProofModal({ lead, kind, defaultAmount = '', defaultDate = '', confirmLabel, onClose, onDone }) {
  const [amount, setAmount]   = useState(defaultAmount || '');
  const [date, setDate]       = useState(defaultDate || todayStr());
  const [method, setMethod]   = useState(null);
  const [files, setFiles]     = useState([]);
  const [noProof, setNoProof] = useState(false);
  const [reason, setReason]   = useState('');
  const [busy, setBusy]       = useState(false);
  const [error, setError]     = useState(null);
  const inputRef = useRef(null);
  const dirty = !!method || files.length > 0 || noProof;
  useBackGuard(true, onClose, { isDirty: dirty });

  const me = (() => { try { return JSON.parse(localStorage.getItem('crm_user') || '{}'); } catch { return {}; } })();
  const proofOk = noProof ? reason.trim().length >= 2 : files.length > 0;
  const ok = Number(amount) > 0 && !!date && !!method && proofOk;

  function addFiles(list) {
    const picked = Array.from(list || []);
    if (!picked.length) return;
    setFiles(prev => [...prev, ...picked].slice(0, 10));
    setNoProof(false);
  }

  async function submit() {
    if (!ok || busy) return;
    setBusy(true); setError(null);
    try {
      const fd = new FormData();
      fd.append('leadId', lead.id);
      fd.append('kind', kind);
      fd.append('amount', amount);
      fd.append('date', date);
      fd.append('methodCode', method.code);
      fd.append('methodLabel', method.label);
      fd.append('noProof', noProof ? 'true' : 'false');
      if (noProof) fd.append('reason', reason.trim());
      else files.forEach(f => fd.append('files', f));
      await api.post('/payment-signals/mark', fd);
      await onDone({ amount, date });
    } catch (err) {
      setError(err.response?.data?.error || 'השמירה נכשלה, נסו שוב');
      setBusy(false);
    }
  }

  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 bg-white';
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3" dir="rtl">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col max-h-[calc(100dvh-1.5rem)]">
        <div className="px-5 pt-4 pb-2 shrink-0">
          <h3 className="font-black text-slate-800 text-lg">{TITLES[kind]} · {lead?.name}</h3>
        </div>
        <div className="px-5 pb-3 space-y-3 overflow-y-auto min-h-0">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-sm text-slate-500 block mb-1">סכום (₪) *</label>
              <input type="number" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className={cls} placeholder="0" />
            </div>
            <div>
              <label className="text-sm text-slate-500 block mb-1">תאריך התשלום *</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} className={cls} />
            </div>
          </div>

          <div>
            <label className="text-sm text-slate-500 block mb-1">אמצעי תשלום *</label>
            <div className="flex flex-wrap gap-1.5">
              {METHODS.map(m => (
                <button key={m.label} type="button" onClick={() => setMethod(m)}
                  className={`text-sm font-bold rounded-lg px-2.5 py-1 border transition ${method?.label === m.label
                    ? 'bg-violet-600 border-violet-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-violet-300'}`}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className={`rounded-xl border-2 border-dashed p-3 space-y-2 transition ${noProof ? 'border-slate-200 bg-slate-50 opacity-50' : 'border-violet-400 bg-violet-50'}`}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
            <button type="button" onClick={() => inputRef.current?.click()} disabled={noProof}
              className="w-full text-sm font-bold text-violet-700 text-center py-1">
              + צרף אסמכתא (צילום מסך, תמונה או PDF, אפשר כמה)
            </button>
            <input ref={inputRef} type="file" multiple accept="image/*,application/pdf" hidden
              onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
            {files.length > 0 && (
              <ul className="space-y-1">
                {files.map((f, i) => (
                  <li key={i} className="flex items-center gap-2 bg-white rounded-lg border border-slate-200 px-2 py-1 text-sm">
                    <span className="flex-1 min-w-0 truncate text-slate-700">{f.name}</span>
                    <button type="button" onClick={() => setFiles(prev => prev.filter((_, j) => j !== i))}
                      className="text-slate-400 hover:text-red-500 text-lg leading-none" aria-label="הסר קובץ">&times;</button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center gap-3 text-slate-400 text-xs">
            <span className="flex-1 h-px bg-slate-200" />או<span className="flex-1 h-px bg-slate-200" />
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={noProof}
              onChange={e => { setNoProof(e.target.checked); if (e.target.checked) setFiles([]); }}
              className="w-4 h-4 accent-violet-600" />
            <span className="text-base font-semibold text-slate-700">אין אסמכתא</span>
          </label>
          {noProof && (
            <div>
              <label className="text-sm text-slate-500 block mb-1">סיבה *</label>
              <input value={reason} onChange={e => setReason(e.target.value)} className={cls} autoFocus />
            </div>
          )}

          <p className="text-xs text-slate-400">
            יירשם על שם {me.display_name || 'המשתמש המחובר'}{!noProof && files.length > 0 ? ' · הקבצים נשמרים בקבצי הליד' : ''}
          </p>
          {error && <p className="text-sm text-red-600 font-semibold">{error}</p>}
        </div>
        <div className="flex gap-2 px-5 py-3 border-t border-slate-100 shrink-0">
          <button onClick={onClose} disabled={busy} className="border-2 border-slate-200 text-slate-500 font-bold py-2 px-4 rounded-xl text-base">ביטול</button>
          <button onClick={submit} disabled={!ok || busy}
            className="flex-1 bg-violet-600 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
            {busy ? 'שומר…' : (confirmLabel || 'שמור ושלח בקשה לחשבונית')}
          </button>
        </div>
      </div>
    </div>
  );
}
