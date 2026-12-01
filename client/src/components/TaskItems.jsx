import { fmtCallbackTime } from './CallbackTime';
import { useState, useEffect } from 'react';
import AssigneesSelect from './AssigneesSelect';
import { israelLocalToISO, isoToIsraelLocal } from '../utils/israelTime';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { openLead } from '../utils/openLead';

// Phase 55 — one task row (lead / תפעול / תחזוקה / תקלה) with the three ways to deal with it:
// בוצע (with a result line), דחייה (new date + optional reason), לא רלוונטי (reason).
// Used by הפעילות שלי and by the overdue-tasks window.

export const GROUP_LABELS = { callbacks: '📞 שיחות חוזרות', sales: 'מכירות', production: 'הפקה', operations: 'תפעול', maintenance: 'תחזוקה' };
export const GROUP_ORDER  = ['callbacks', 'sales', 'production', 'operations', 'maintenance'];
const KIND_LABEL = { lead: 'ליד', op: 'תפעול', maintenance: 'תחזוקה', fault: 'תקלה', hub: 'מועמד' };

export function fmtDue(ds) {
  if (!ds) return 'ללא תאריך';
  const [y, m, d] = ds.split('-');
  return `${Number(d)}.${Number(m)}.${y.slice(2)}`;
}
function daysLate(ds) {
  if (!ds) return 0;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = new Date(ds + 'T00:00:00');
  return Math.round((today - due) / 86400000);
}
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Status pill: באיחור (red) / היום / פתוחה / הושלמה (green) / בוטלה (grey)
export function TaskStatus({ t }) {
  if (t.cancelled) return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-500 whitespace-nowrap">לא רלוונטי</span>;
  if (t.done) return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 whitespace-nowrap">הושלמה</span>;
  if (t.overdue) { const n = daysLate(t.due_date); return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-600 text-white whitespace-nowrap">באיחור {n > 0 ? `${n} ${n === 1 ? 'יום' : 'ימים'}` : ''}</span>; }
  if (t.due_date === todayStr()) return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 whitespace-nowrap">היום</span>;
  return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-violet-50 text-violet-700 whitespace-nowrap">פתוחה</span>;
}

// The action box that opens under a row. onDone(kind) closes it after the server call.
export function TaskActionBox({ t, mode, onClose, onDone }) {
  const [text, setText] = useState('');
  const [date, setDate] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const canCancel = t.kind === 'lead' || t.kind === 'op' || t.kind === 'hub';

  async function submit() {
    setBusy(true); setErr('');
    try {
      // hub tasks (here: tasks on candidates) have their own endpoints, same bodies
      const base = t.kind === 'hub' ? `/task-hub/tasks/${t.id}` : `/my-tasks/${t.kind}/${t.id}`;
      if (mode === 'complete') await api.post(`${base}/complete`, { result: text });
      else if (mode === 'postpone') await api.post(`${base}/postpone`, { due_at: date + 'T09:00:00', reason: text });
      else await api.post(`${base}/cancel`, { reason: text });
      onDone(mode);
    } catch (e) { setErr(e.response?.data?.error || 'שגיאה'); }
    finally { setBusy(false); }
  }
  const label = mode === 'complete' ? 'מה נעשה / תוצאה' : mode === 'postpone' ? 'סיבה לדחייה (לא חובה)' : 'למה לא רלוונטי';
  return (
    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2" dir="rtl">
      {mode === 'postpone' && (
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <span>מועד חדש</span>
          <input type="date" value={date} min={todayStr()} onChange={e => setDate(e.target.value)}
            className="border border-slate-300 rounded-lg px-2 py-1 text-sm bg-white" style={{ direction: 'ltr' }} />
          {t.postpone_count > 0 && <span className="text-slate-400">· נדחתה כבר {t.postpone_count}×</span>}
        </label>
      )}
      {mode === 'cancel' && !canCancel && <p className="text-xs text-red-600">תחזוקה תקופתית אפשר רק לבצע או לדחות.</p>}
      <input value={text} onChange={e => setText(e.target.value)} placeholder={label} autoFocus
        className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-violet-400" />
      {err && <p className="text-xs text-red-600">{err}</p>}
      <div className="flex items-center gap-2 justify-end">
        <button onClick={onClose} className="text-xs text-slate-500 px-3 py-1.5">ביטול</button>
        <button onClick={submit} disabled={busy || (mode === 'cancel' && !canCancel) || (mode === 'cancel' && !text.trim())}
          className={`text-xs font-bold px-3 py-1.5 rounded-lg text-white disabled:opacity-40 ${mode === 'complete' ? 'bg-emerald-600' : mode === 'postpone' ? 'bg-violet-600' : 'bg-slate-600'}`}>
          {mode === 'complete' ? 'סמן כבוצע' : mode === 'postpone' ? 'דחה' : 'סמן לא רלוונטי'}
        </button>
      </div>
    </div>
  );
}

// Phase 161 — the pencil: every field of the task, by kind (lead / תפעול / תחזוקה / hub).
// Loads the task from GET /api/my-tasks/:kind/:id and saves with PUT to the same address.
const HUB_CATS = [['general', 'כללי'], ['sales', 'מכירות'], ['production', 'הפקה'], ['operations', 'תפעול'], ['maintenance', 'אחזקה'], ['finance', 'כספים']];
const PRIORITY_OPTS = [['urgent', 'דחוף'], ['high', 'גבוה'], ['normal', 'רגיל'], ['low', 'נמוך']];
let editUsersCache = null;
export function TaskEditBox({ t, onClose, onSaved }) {
  const [f, setF] = useState(null);
  const [users, setUsers] = useState(editUsersCache || []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  useEffect(() => {
    let alive = true;
    api.get(`/my-tasks/${t.kind}/${t.id}`)
      .then(r => { if (alive) setF({ ...r.data, assignee_ids: (r.data.assignee_ids || []).map(String), due_local: r.data.due_at ? isoToIsraelLocal(r.data.due_at) : '' }); })
      .catch(e => { if (alive) setErr(e.response?.data?.error || 'שגיאה בטעינת המשימה'); });
    if (!editUsersCache) api.get('/users').then(r => { editUsersCache = r.data; if (alive) setUsers(r.data); }).catch(() => {});
    return () => { alive = false; };
  }, [t.kind, t.id]);

  async function save() {
    if (!f.title?.trim()) { setErr('צריך כותרת'); return; }
    setBusy(true); setErr('');
    try {
      const body = { title: f.title, assignee_ids: f.assignee_ids.map(Number) };
      if (t.kind === 'lead') Object.assign(body, { due_at: f.due_local ? israelLocalToISO(f.due_local) : null, remind_via: f.remind_via });
      if (t.kind === 'op') Object.assign(body, { description: f.description, priority: f.priority, due_date: f.due_date || null });
      if (t.kind === 'maintenance') Object.assign(body, { interval_days: f.interval_days, due_date: f.due_date });
      if (t.kind === 'hub') Object.assign(body, { notes: f.notes, category: f.category, due_date: f.due_date || null, due_time: f.due_time || null, requires_approval: !!f.requires_approval });
      await api.put(`/my-tasks/${t.kind}/${t.id}`, body);
      onSaved();
    } catch (e) { setErr(e.response?.data?.error || 'שגיאה בשמירה'); setBusy(false); }
  }

  const inp = 'w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-violet-400';
  const lbl = 'block text-xs font-bold text-slate-600';
  if (!f) return <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500" dir="rtl">{err || 'טוען…'}</div>;
  const single = t.kind === 'hub';   // a hub task has one holder
  return (
    <div className="mt-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3 space-y-2.5" dir="rtl">
      <label className={lbl}>{t.kind === 'maintenance' ? 'שם התחזוקה' : 'מה צריך לעשות'}
        <input value={f.title || ''} onChange={e => set('title', e.target.value)} className={`${inp} mt-1 font-normal`} />
      </label>
      {t.kind === 'op' && (
        <label className={lbl}>תיאור
          <textarea value={f.description || ''} onChange={e => set('description', e.target.value)} rows={2} className={`${inp} mt-1 font-normal`} />
        </label>
      )}
      {t.kind === 'hub' && (
        <label className={lbl}>פרטים
          <textarea value={f.notes || ''} onChange={e => set('notes', e.target.value)} rows={2} className={`${inp} mt-1 font-normal`} />
        </label>
      )}
      {t.kind === 'lead' ? (
        <label className={lbl}>מועד
          <input type="datetime-local" value={f.due_local} onChange={e => set('due_local', e.target.value)} className={`${inp} mt-1 font-normal`} style={{ direction: 'ltr' }} />
        </label>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <label className={`${lbl} ${t.kind === 'op' ? 'col-span-2' : ''}`}>{t.kind === 'maintenance' ? 'היעד הבא' : 'תאריך'}
            <input type="date" value={f.due_date || ''} onChange={e => set('due_date', e.target.value)} className={`${inp} mt-1 font-normal`} style={{ direction: 'ltr' }} />
          </label>
          {t.kind === 'hub' && (
            <label className={lbl}>שעה
              <input type="time" value={f.due_time || ''} onChange={e => set('due_time', e.target.value)} className={`${inp} mt-1 font-normal`} style={{ direction: 'ltr' }} />
            </label>
          )}
          {t.kind === 'maintenance' && (
            <label className={lbl}>כל כמה ימים
              <input type="number" min="1" value={f.interval_days || ''} onChange={e => set('interval_days', e.target.value)} className={`${inp} mt-1 font-normal`} style={{ direction: 'ltr' }} />
            </label>
          )}
        </div>
      )}
      {!f.is_private && (
        <div className={lbl}>{single ? 'אצל מי' : 'אחראי'}
          {single ? (
            <select value={f.assignee_ids[0] || ''} onChange={e => set('assignee_ids', [e.target.value])} className={`${inp} mt-1 font-normal`}>
              {users.map(u => <option key={u.id} value={String(u.id)}>{u.display_name || u.username}</option>)}
            </select>
          ) : (
            <AssigneesSelect ids={f.assignee_ids} onChange={ids => set('assignee_ids', ids)} users={users} selectCls={`${inp} font-normal`} className="mt-1"
              emptyLabel="בחר אחראי" nameOf={u => u.display_name || u.username} />
          )}
        </div>
      )}
      {t.kind === 'lead' && (
        <label className={lbl}>תזכורת
          <select value={f.remind_via} onChange={e => set('remind_via', e.target.value)} className={`${inp} mt-1 font-normal`}>
            <option value="whatsapp">בוואטסאפ</option>
            <option value="app">במערכת בלבד</option>
          </select>
        </label>
      )}
      {t.kind === 'op' && (
        <label className={lbl}>עדיפות
          <select value={f.priority} onChange={e => set('priority', e.target.value)} className={`${inp} mt-1 font-normal`}>
            {PRIORITY_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      )}
      {t.kind === 'hub' && !f.is_private && !f.candidate_id && (
        <label className={lbl}>תחום
          <select value={f.category} onChange={e => set('category', e.target.value)} className={`${inp} mt-1 font-normal`}>
            {HUB_CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      )}
      {t.kind === 'hub' && f.is_giver && !f.is_private && (
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" checked={!!f.requires_approval} onChange={e => set('requires_approval', e.target.checked)} className="w-4 h-4" />
          דורש אישור שלי כשמסמנים "בוצע" (כשהמשימה אצל מישהו אחר)
        </label>
      )}
      {f.is_private && <p className="text-xs text-slate-500">🔒 משימה אישית: רק את/ה רואה אותה.</p>}
      {err && <p className="text-xs text-red-600 font-bold">{err}</p>}
      <div className="flex items-center gap-2 justify-end">
        <button onClick={onClose} className="text-xs text-slate-500 px-3 py-2">ביטול</button>
        <button onClick={save} disabled={busy} className="text-xs font-bold px-4 py-2 rounded-lg text-white bg-violet-700 disabled:opacity-40">שמור</button>
      </div>
    </div>
  );
}

// A row. `showAssignee` for the "משימות שנתתי" list; `actions` false hides the buttons (closed items).
// `editable` adds the pencil (Phase 161: the overdue window).
export function TaskRow({ t, showAssignee, onChanged, onOpenLead, editable }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState(null); // 'complete' | 'postpone' | 'cancel' | 'edit'
  const open = !t.done;
  return (
    <div className={`rounded-xl border px-3 py-2 ${t.overdue && open ? 'border-red-200 bg-red-50/40' : 'border-slate-200 bg-white'}`}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-slate-800 text-sm">{t.title}</span>
            {t.is_callback && t.due && !t.done && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-teal-600 text-white whitespace-nowrap">📞 לחזור ב-{fmtCallbackTime(t.due)}</span>
            )}
            <TaskStatus t={t} />
            <span className="text-[10px] text-slate-400 border border-slate-200 rounded px-1">{KIND_LABEL[t.kind]}</span>
          </div>
          <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-x-3 gap-y-0.5 flex-wrap">
            {t.lead_id && <button onClick={() => { openLead(navigate, t.lead_id); onOpenLead?.(t); }} className="text-violet-700 font-bold hover:underline">{t.who}</button>}
            {t.candidate_id && <button onClick={() => { navigate(`/candidates/all?candidate=${t.candidate_id}`); onOpenLead?.(t); }} className="text-violet-700 font-bold hover:underline">{t.who || 'מועמד'}</button>}
            <span className={`tabular-nums ${t.overdue && open ? 'text-red-600 font-bold' : ''}`}>יעד: {fmtDue(t.due_date)}</span>
            {showAssignee
              ? <span>אצל: <b className="text-slate-700">{t.assigned_name || '—'}</b></span>
              : (t.created_by_name && <span>מאת: {t.created_by_name}</span>)}
            {t.postpone_count > 0 && open && <span className="text-amber-700">נדחתה {t.postpone_count}×</span>}
            {t.done && t.result && <span className="text-emerald-700 truncate max-w-[60vw]" title={t.result}>{t.result}</span>}
          </div>
        </div>
        {open && (
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={() => setMode(m => m === 'complete' ? null : 'complete')} title="בוצע"
              className={`w-8 h-8 rounded-lg font-black text-sm ${mode === 'complete' ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'}`}>✓</button>
            <button onClick={() => setMode(m => m === 'postpone' ? null : 'postpone')} title="דחייה"
              className={`w-8 h-8 rounded-lg font-black text-sm ${mode === 'postpone' ? 'bg-violet-600 text-white' : 'bg-violet-100 text-violet-700 hover:bg-violet-200'}`}>⏭</button>
            {(t.kind === 'lead' || t.kind === 'op') && (
              <button onClick={() => setMode(m => m === 'cancel' ? null : 'cancel')} title="לא רלוונטי"
                className={`w-8 h-8 rounded-lg font-black text-sm ${mode === 'cancel' ? 'bg-slate-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>🚫</button>
            )}
            {editable && t.kind !== 'fault' && (
              <button onClick={() => setMode(m => m === 'edit' ? null : 'edit')} title="עריכת המשימה" aria-label="עריכת המשימה"
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${mode === 'edit' ? 'bg-amber-500 text-white' : 'bg-amber-100 text-amber-800 hover:bg-amber-200'}`}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
              </button>
            )}
          </div>
        )}
      </div>
      {mode === 'edit' && <TaskEditBox t={t} onClose={() => setMode(null)} onSaved={() => { setMode(null); onChanged?.(t, 'edit'); }} />}
      {mode && mode !== 'edit' && <TaskActionBox t={t} mode={mode} onClose={() => setMode(null)} onDone={m => { setMode(null); onChanged?.(t, m); }} />}
    </div>
  );
}
