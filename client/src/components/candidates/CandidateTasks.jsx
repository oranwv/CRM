// ✅ משימות של מועמד (Phase 158, Oran 1.12.2026). The tasks are hub tasks carrying candidate_id, so
// they also show in "ניהול משימות" and, when late, in the "משימות באיחור" window.
// Open tasks first; finished ones stay at the bottom with a ✓.
import { useCallback, useEffect, useState } from 'react';
import api from '../../api';
import { TaskEditBox } from '../TaskItems';

const fmt = d => { if (!d) return ''; const [y, m, dd] = d.split('-'); return `${dd}/${m}`; };
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default function CandidateTasks({ candidateId, onChanged }) {
  const me = (() => { try { return JSON.parse(localStorage.getItem('crm_user') || '{}').id; } catch { return null; } })();
  const [tasks, setTasks]   = useState([]);
  const [editId, setEditId] = useState(null);   // Phase 162: the pencil
  const [users, setUsers]   = useState([]);
  const [adding, setAdding] = useState(false);
  const [title, setTitle]   = useState('');
  const [due, setDue]       = useState(tomorrow);
  const [assignee, setAssignee] = useState(me || '');
  const [busy, setBusy]     = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError]   = useState('');

  const load = useCallback(
    () => api.get(`/candidates/${candidateId}/tasks`).then(r => setTasks(r.data)).catch(() => {}),
    [candidateId]
  );
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get('/candidates/task-users').then(r => setUsers(r.data)).catch(() => {}); }, []);

  async function save(e) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true); setError('');
    try {
      await api.post('/task-hub/tasks', { title: title.trim(), due_date: due || null, assigned_to: assignee || me, candidate_id: candidateId });
      setTitle(''); setDue(tomorrow()); setAssignee(me || ''); setAdding(false);
      await load(); onChanged?.();
    } catch (err) { setError(err.response?.data?.error || 'שגיאה בשמירת המשימה'); }
    setBusy(false);
  }

  async function complete(t) {
    setBusyId(t.id); setError('');
    try { await api.post(`/task-hub/tasks/${t.id}/complete`, {}); await load(); onChanged?.(); }
    catch (err) { setError(err.response?.data?.error || 'שגיאה'); }
    setBusyId(null);
  }

  const open = tasks.filter(t => t.status === 'open');
  const closed = tasks.filter(t => t.status !== 'open');

  return (
    <div>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">✅ משימות{open.length > 0 ? ` (${open.length})` : ''}</label>
        {!adding && (
          <button onClick={() => setAdding(true)} className="text-xs bg-emerald-100 hover:bg-emerald-200 text-emerald-700 px-2.5 py-1 rounded-lg transition font-semibold">+ משימה</button>
        )}
      </div>

      {adding && (
        <form onSubmit={save} className="bg-gradient-to-br from-emerald-50 to-teal-50 border-2 border-emerald-200 rounded-2xl p-4 mb-2 space-y-3 text-sm">
          <div>
            <label className="block text-xs font-bold text-slate-400 mb-1">מה המשימה?</label>
            <input autoFocus value={title} onChange={e => setTitle(e.target.value)} required
              className="border-2 border-slate-200 rounded-xl px-3 py-2 text-sm w-full focus:outline-none focus:border-emerald-400 transition" />
          </div>
          <div className="flex gap-2 flex-wrap">
            <div className="flex-1 min-w-[8rem]">
              <label className="block text-xs font-bold text-slate-400 mb-1">עד תאריך</label>
              <input type="date" value={due} onChange={e => setDue(e.target.value)}
                className="border-2 border-slate-200 rounded-xl px-3 py-2 text-sm w-full focus:outline-none focus:border-emerald-400 transition" />
            </div>
            <div className="flex-1 min-w-[8rem]">
              <label className="block text-xs font-bold text-slate-400 mb-1">אחראי</label>
              <select value={assignee} onChange={e => setAssignee(Number(e.target.value))}
                className="border-2 border-slate-200 rounded-xl px-3 py-2 text-sm w-full bg-white focus:outline-none focus:border-emerald-400 transition">
                {!users.some(u => u.id === me) && me && <option value={me}>אני</option>}
                {users.map(u => <option key={u.id} value={u.id}>{u.display_name}{u.id === me ? ' (אני)' : ''}</option>)}
              </select>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setAdding(false); setError(''); }} className="text-xs text-slate-400 hover:text-slate-600 px-3 py-1.5 rounded-xl transition">ביטול</button>
            <button type="submit" disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-1.5 rounded-xl transition disabled:opacity-50">{busy ? 'שומר...' : 'שמור'}</button>
          </div>
        </form>
      )}

      {error && <p className="text-xs text-red-500 font-semibold mb-2">{error}</p>}

      {tasks.length === 0 && !adding ? (
        <p className="text-slate-400 text-sm">אין משימות למועמד הזה.</p>
      ) : (
        <ul className="space-y-1.5">
          {open.map(t => (
            <li key={t.id} className={`rounded-xl border px-3 py-2 ${t.overdue ? 'border-red-200 bg-red-50/50' : 'border-slate-200 bg-white'}`}>
              <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => complete(t)} disabled={busyId === t.id} title="סמן כבוצע" aria-label={`סמן כבוצע: ${t.title}`}
                className="shrink-0 w-6 h-6 rounded-md border-2 border-slate-300 hover:border-emerald-500 hover:bg-emerald-50 transition disabled:opacity-40" />
              <span className="flex-1 min-w-0 text-sm font-semibold text-slate-800 break-words">{t.title}</span>
              <span className={`shrink-0 text-xs ${t.overdue ? 'text-red-600 font-bold' : 'text-slate-400'}`}>
                {t.due_date ? `עד ${fmt(t.due_date)}` : 'ללא תאריך'}{t.assigned_name ? ` · ${t.assigned_name}` : ''}
              </span>
              <button type="button" onClick={() => setEditId(id => (id === t.id ? null : t.id))} title="עריכת המשימה" aria-label={`עריכת המשימה: ${t.title}`}
                className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center transition ${editId === t.id ? 'bg-amber-500 text-white' : 'bg-amber-100 text-amber-800 hover:bg-amber-200'}`}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
              </button>
              </div>
              {editId === t.id && <TaskEditBox t={{ kind: 'hub', id: t.id }} onClose={() => setEditId(null)} onSaved={async () => { setEditId(null); await load(); onChanged?.(); }} />}
            </li>
          ))}
          {closed.map(t => (
            <li key={t.id} className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
              <span className="shrink-0 w-6 h-6 rounded-md bg-emerald-500 text-white text-sm font-black flex items-center justify-center">✓</span>
              <span className="flex-1 min-w-0 text-sm text-slate-400 line-through break-words">{t.title}</span>
              <span className="shrink-0 text-xs text-slate-400">{t.status === 'pending_approval' ? 'מחכה לאישור' : t.assigned_name || ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
