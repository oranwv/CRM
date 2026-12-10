import { useState, useEffect, useCallback } from 'react';
import api from '../api';

// Phase 248 — "שמור טיוטה" in the contract and price-offer windows: save the document as it is on
// the preview and come back to it later. One draft per lead per kind (see server/routes/docDrafts.js).
const when = (iso) => {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString() ? `היום ${time}` : `${d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' })} ${time}`;
};

// The saved draft of this lead + kind (null when there is none), and a way to drop it.
export function useDocDraft(leadId, kind) {
  const [draft, setDraft] = useState(null);
  useEffect(() => {
    let alive = true;
    api.get(`/leads/${leadId}/doc-drafts/${kind}`).then(r => { if (alive) setDraft(r.data && r.data.state ? r.data : null); }).catch(() => {});
    return () => { alive = false; };
  }, [leadId, kind]);
  const remove = useCallback(async () => { await api.delete(`/leads/${leadId}/doc-drafts/${kind}`); setDraft(null); }, [leadId, kind]);
  return [draft, remove, setDraft];
}

// On the preview, next to the send buttons.
export function SaveDraftButton({ leadId, kind, getState, onSaved }) {
  const [busy, setBusy]   = useState(false);
  const [saved, setSaved] = useState(null);   // { saved_at }
  const [err, setErr]     = useState('');
  async function save() {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const { data } = await api.put(`/leads/${leadId}/doc-drafts/${kind}`, { state: getState() });
      setSaved(data); onSaved?.(data);
    } catch (e) { setErr(e.response?.data?.error || 'הטיוטה לא נשמרה'); }
    finally { setBusy(false); }
  }
  return (
    <div className="mb-2">
      <button type="button" onClick={save} disabled={busy}
        className="w-full py-2 rounded-xl text-sm font-bold border-2 border-slate-300 text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50">
        {busy ? 'שומר…' : '💾 שמור טיוטה'}
      </button>
      {saved && !err && <p role="status" className="text-xs font-bold text-emerald-600 mt-1 text-center">✓ הטיוטה נשמרה · {when(saved.saved_at)}</p>}
      {err && <p className="text-xs font-bold text-red-600 mt-1 text-center">{err}</p>}
    </div>
  );
}

// On the first screen of the window, above everything else.
export function DraftBanner({ draft, onContinue, onDelete }) {
  const [ask, setAsk]   = useState(false);
  const [busy, setBusy] = useState(false);
  if (!draft) return null;
  return (
    <div className="w-full max-w-xs mx-auto mb-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 text-right" dir="rtl">
      <p className="font-black text-sm text-amber-900">📝 יש טיוטה שמורה</p>
      <p className="text-xs text-amber-800 mt-0.5">נשמרה{draft.saved_by_name ? ` ע"י ${draft.saved_by_name}` : ''} · {when(draft.saved_at)}</p>
      {!ask ? (
        <div className="flex gap-2 mt-2">
          <button type="button" onClick={onContinue}
            className="flex-1 py-2 rounded-xl text-sm font-black text-white bg-amber-500 hover:bg-amber-600">המשך מהטיוטה</button>
          <button type="button" onClick={() => setAsk(true)}
            className="px-3 py-2 rounded-xl text-sm font-bold border border-amber-300 text-amber-800 bg-white hover:bg-amber-100">מחק טיוטה</button>
        </div>
      ) : (
        <div className="flex gap-2 mt-2 items-center">
          <span className="text-xs font-bold text-amber-900 flex-1">למחוק את הטיוטה?</span>
          <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onDelete(); } catch {} setBusy(false); setAsk(false); }}
            className="px-3 py-2 rounded-xl text-sm font-black text-white bg-red-500 hover:bg-red-600 disabled:opacity-50">כן, מחק</button>
          <button type="button" onClick={() => setAsk(false)}
            className="px-3 py-2 rounded-xl text-sm font-bold border border-amber-300 text-amber-800 bg-white">לא</button>
        </div>
      )}
    </div>
  );
}
