import { useState } from 'react';
import api from '../api';
import DriveFilePicker from './DriveFilePicker';
import { openFileViewer, leadFileRef } from '../files/fileBox';

// The event's menu file (Phase 155) — in the brief and in the production screen.
// Shows the newest food / bar menu found in the lead's files (a tap opens it), lets the user pick
// one from the Drive menus (same picker as in sending a contract), and say that a file is in fact
// the other kind of menu, or not this event's menu.
//   kind: 'chef' | 'bar'   ·   file: { id, filename, mime, count } | null   ·   onChanged(): reload
const NAME  = { chef: 'תפריט אוכל', bar: 'תפריט בר' };
const OTHER = { chef: 'bar', bar: 'chef' };

export default function MenuFile({ leadId, kind, file, onChanged }) {
  const [picking, setPicking] = useState(false);
  const [busy, setBusy]       = useState(false);
  const [error, setError]     = useState('');

  async function run(fn) {
    setBusy(true); setError('');
    try { await fn(); await onChanged?.(); }
    catch (e) { setError(e.response?.data?.error || 'לא הצליח, נסה שוב'); }
    finally { setBusy(false); }
  }
  // several picked → added one after the other; the last one is the newest, so it is the one shown
  const fromDrive = (picks) => run(async () => {
    for (const p of picks) await api.post(`/leads/${leadId}/production/menu-file`, { drive_file_id: p.fileId, kind });
  });
  const setKind = (k) => run(() => api.post(`/leads/${leadId}/production/menu-file/${file.id}/kind`, { kind: k }));

  return (
    <div>
      {file ? (
        <div className="rounded-xl border border-violet-200 bg-violet-50/60 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <span className={`shrink-0 text-[11px] font-black text-white rounded-md px-1.5 py-0.5 ${kind === 'bar' ? 'bg-sky-700' : 'bg-emerald-700'}`}>{NAME[kind]}</span>
            <button type="button" onClick={() => openFileViewer(leadFileRef(file.id), { filename: file.filename, mime: file.mime })}
              className="flex-1 min-w-0 text-right text-sm font-bold text-violet-800 underline underline-offset-2 hover:text-violet-950 break-words">
              {file.filename}
            </button>
          </div>
          {file.count > 1 && <p className="text-[11px] text-slate-600 mt-1">יש {file.count} קבצי {NAME[kind]} בכרטיס – מוצג האחרון.</p>}
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
            <button type="button" disabled={busy} onClick={() => setPicking(true)} className="text-xs font-bold text-violet-800 underline underline-offset-2 disabled:opacity-50">החלף מהדרייב</button>
            <button type="button" disabled={busy} onClick={() => setKind(OTHER[kind])} className="text-xs font-bold text-slate-700 underline underline-offset-2 disabled:opacity-50">זה בעצם {NAME[OTHER[kind]]}</button>
            <button type="button" disabled={busy} onClick={() => setKind('none')} className="text-xs font-bold text-slate-700 underline underline-offset-2 disabled:opacity-50">זה לא התפריט של האירוע</button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => setPicking(true)}
          className="w-full min-h-[44px] rounded-xl border border-dashed border-violet-300 text-violet-800 font-bold text-sm hover:bg-violet-50 transition disabled:opacity-50">
          {busy ? 'מביא מהדרייב…' : `בחר ${NAME[kind]} מהדרייב`}
        </button>
      )}
      {busy && file && <p className="text-xs text-slate-600 mt-1">מעדכן…</p>}
      {error && <p className="text-xs text-rose-600 mt-1">{error}</p>}
      {picking && <DriveFilePicker onSelect={fromDrive} onClose={() => setPicking(false)} />}
    </div>
  );
}
