import AssigneesSelect, { assigneeIdsOf } from '../components/AssigneesSelect';
import { useState, useEffect, useCallback, useRef } from 'react';
import FileActions from '../components/FileActions';
import { openFileViewer, opsFileRef } from '../files/fileBox';
import api from '../api';
import useBackGuard from '../hooks/useBackGuard';
import ChecklistDetail    from '../components/ops/ChecklistDetail';
import FaultDetail        from '../components/ops/FaultDetail';
import MaintenanceDetail  from '../components/ops/MaintenanceDetail';

const PRIORITY_LABEL = { urgent: 'דחוף', high: 'גבוה', normal: 'רגיל', low: 'נמוך' };
const PRIORITY_COLOR = { urgent: 'bg-red-100 text-red-700', high: 'bg-orange-100 text-orange-700', normal: 'bg-violet-100 text-violet-700', low: 'bg-slate-100 text-slate-500' };
const TASK_STATUS    = { open: { label: 'פתוח', color: 'bg-violet-100 text-violet-700' }, in_progress: { label: 'בביצוע', color: 'bg-amber-100 text-amber-700' }, done: { label: 'הושלם', color: 'bg-green-100 text-green-700' } };
const FAULT_STATUS   = { open: { label: 'פתוח', color: 'bg-violet-100 text-violet-700' }, in_progress: { label: 'בטיפול', color: 'bg-amber-100 text-amber-700' }, resolved: { label: 'נפתר', color: 'bg-green-100 text-green-700' } };
function heDay() {
  const d = new Date();
  const days = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const months = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
  return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function formatDate(d) {
  if (!d) return '';
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2,'0')}/${String(dt.getMonth()+1).padStart(2,'0')}`;
}

function isOverdue(d) {
  if (!d) return false;
  return new Date(d) < new Date(new Date().toDateString());
}

function checklistProgress(checklist) {
  const run = checklist.latest_run;
  if (!run || run.completed_at) return { filled: 0, total: (checklist.items || []).length, done: !!run?.completed_at };
  const items = Array.isArray(run.items_state) ? run.items_state : [];
  return { filled: items.filter(i => i.actual_qty !== null).length, total: items.length, done: false };
}

const inputCls = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400';

function fmtTs(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

// ── Shared: Reminders + Activity Log sections ──────────────────────────
function RemindersSection({ entityType, entityId, users }) {
  const [reminders, setReminders] = useState([]);
  const [newTitle, setNewTitle]       = useState('');
  const [newDate,  setNewDate]        = useState('');
  const [newTime,  setNewTime]        = useState('');
  const [newAssignee, setNewAssignee] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    api.get(`/operations/reminders/${entityType}/${entityId}`)
      .then(r => setReminders(r.data)).catch(() => {});
  }, [entityType, entityId]);

  async function add() {
    if (!newTitle.trim()) return;
    setAdding(true);
    try {
      const r = await api.post(`/operations/reminders/${entityType}/${entityId}`, {
        title: newTitle, due_date: newDate || null, due_time: newTime || null, assigned_to: newAssignee || null,
      });
      setReminders(prev => [...prev, r.data]);
      setNewTitle(''); setNewDate(''); setNewTime(''); setNewAssignee('');
    } catch {} finally { setAdding(false); }
  }

  async function toggle(rem) {
    try {
      const r = await api.put(`/operations/reminders/${rem.id}`, { done: !rem.done });
      setReminders(prev => prev.map(x => x.id === rem.id ? r.data : x)
        .sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1)));
    } catch {}
  }

  async function del(id) {
    try {
      await api.delete(`/operations/reminders/${id}`);
      setReminders(prev => prev.filter(x => x.id !== id));
    } catch {}
  }

  const openCount = reminders.filter(r => !r.done).length;

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <p className="text-sm font-black text-slate-700">תזכורות</p>
        {openCount > 0 && (
          <span className="text-[10px] font-black bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded-full">{openCount}</span>
        )}
      </div>
      <div className="space-y-1.5 mb-3">
        {reminders.map(rem => (
          <div key={rem.id} className={`flex items-center gap-2 px-3 py-2 rounded-xl border ${rem.done ? 'bg-slate-50 border-slate-100 opacity-60' : 'bg-white border-slate-200'}`}>
            <button onClick={() => toggle(rem)}
              className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition cursor-pointer ${rem.done ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-300'}`}>
              {rem.done && <span className="text-[10px] leading-none">✓</span>}
            </button>
            <div className="flex-1 min-w-0">
              <p className={`text-xs font-semibold ${rem.done ? 'line-through text-slate-400' : 'text-slate-800'}`}>{rem.title}</p>
              {(rem.due_date || rem.assigned_to_name) && (
                <div className="flex items-center gap-1.5 mt-0.5">
                  {rem.due_date && (
                    <span className={`text-[10px] font-semibold ${isOverdue(rem.due_date) && !rem.done ? 'text-red-500' : 'text-slate-400'}`}>
                      {formatDate(rem.due_date)}{rem.due_time ? ' ' + String(rem.due_time).slice(0,5) : ''}
                    </span>
                  )}
                  {rem.assigned_to_name && (
                    <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full">{rem.assigned_to_name}</span>
                  )}
                </div>
              )}
            </div>
            <button onClick={() => del(rem.id)} className="text-slate-300 hover:text-red-400 transition text-xs px-1 cursor-pointer">✕</button>
          </div>
        ))}
        {reminders.length === 0 && (
          <p className="text-xs text-slate-400 text-center py-2">אין תזכורות</p>
        )}
      </div>
      <div className="flex gap-1.5">
        <input value={newTitle} onChange={e => setNewTitle(e.target.value)}
          placeholder="הוסף תזכורת..." onKeyDown={e => e.key === 'Enter' && add()}
          className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-violet-400" />
        <input type="date" value={newDate} onChange={e => setNewDate(e.target.value)}
          style={{ direction: 'ltr' }}
          className="w-28 border border-slate-200 rounded-xl px-2 py-2 text-xs focus:outline-none focus:border-violet-400" />
        <input type="time" value={newTime} onChange={e => setNewTime(e.target.value)}
          style={{ direction: 'ltr' }}
          className="w-20 border border-slate-200 rounded-xl px-2 py-2 text-xs focus:outline-none focus:border-violet-400" />
        <select value={newAssignee} onChange={e => setNewAssignee(e.target.value)}
          className="w-24 border border-slate-200 rounded-xl px-2 py-2 text-xs focus:outline-none focus:border-violet-400">
          <option value="">אחראי</option>
          {users.map(u => <option key={u.id} value={u.id}>{u.display_name}</option>)}
        </select>
        <button onClick={add} disabled={adding || !newTitle.trim()}
          className="px-3 py-2 rounded-xl bg-violet-600 text-white text-xs font-black disabled:opacity-40 cursor-pointer">
          הוסף
        </button>
      </div>
    </div>
  );
}

function ActivityLogSection({ entityType, entityId, refreshTrigger }) {
  const [log, setLog]           = useState([]);
  const [note, setNote]         = useState('');
  const [adding, setAdding]     = useState(false);
  const [uploading, setUploading] = useState(false);
  const cameraRef = useRef(null);
  const fileRef   = useRef(null);

  const load = useCallback(() => {
    api.get(`/operations/activity/${entityType}/${entityId}`)
      .then(r => setLog(r.data)).catch(() => {});
  }, [entityType, entityId]);

  useEffect(() => { load(); }, [load, refreshTrigger]);

  async function addNote() {
    if (!note.trim()) return;
    setAdding(true);
    try {
      const r = await api.post(`/operations/activity/${entityType}/${entityId}`, { body: note });
      setLog(prev => [r.data, ...prev]);
      setNote('');
    } catch {} finally { setAdding(false); }
  }

  async function uploadAttachment(file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.post(`/operations/activity/${entityType}/${entityId}/file`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setLog(prev => [r.data, ...prev]);
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally { setUploading(false); }
  }

  function renderEntry(entry) {
    if (entry.type === 'file') {
      let meta = {};
      try { meta = JSON.parse(entry.body); } catch {}
      const displayUrl = meta.signed_url || meta.url;
      const isImage = meta.mime_type?.startsWith('image/');
      // Phase 62: open in the in-app viewer (⋮ → הורד / שלח / פתח בדפדפן) + the two buttons
      const ref = opsFileRef(entry.id);
      const hint = { filename: meta.filename, mime: meta.mime_type };
      return (
        <div className="flex items-end gap-2 flex-wrap">
          {isImage ? (
            <button type="button" onClick={() => openFileViewer(ref, hint)} className="block">
              <img src={displayUrl} alt={meta.filename} className="max-h-40 rounded-lg border border-slate-200 mt-1 object-contain" />
            </button>
          ) : (
            <button type="button" onClick={() => openFileViewer(ref, hint)}
              className="inline-flex items-center gap-1.5 text-violet-600 font-semibold hover:underline mt-0.5 text-right">
              <span>📎</span> {meta.filename}
            </button>
          )}
          <FileActions fileRef={ref} filename={meta.filename} mime={meta.mime_type} size="xs" />
        </div>
      );
    }
    return (
      <p className={`text-slate-700 ${entry.type !== 'note' ? 'italic text-slate-500' : ''}`}>{entry.body}</p>
    );
  }

  return (
    <div>
      <p className="text-sm font-black text-slate-700 mb-2">לוג פעילות</p>
      <div className="flex gap-2 mb-2">
        <textarea value={note} onChange={e => setNote(e.target.value)}
          placeholder="הוסף הערה..."
          rows={2}
          className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-violet-400 resize-none" />
        <button onClick={addNote} disabled={adding || !note.trim()}
          className="px-3 rounded-xl bg-violet-600 text-white text-xs font-black disabled:opacity-40 cursor-pointer self-stretch">
          הוסף
        </button>
      </div>
      <div className="flex gap-2 mb-3">
        <input ref={cameraRef} type="file" accept="image/*" capture="environment"
          className="hidden" onChange={e => { uploadAttachment(e.target.files[0]); e.target.value = ''; }} />
        <input ref={fileRef} type="file"
          className="hidden" onChange={e => { uploadAttachment(e.target.files[0]); e.target.value = ''; }} />
        <button onClick={() => cameraRef.current?.click()} disabled={uploading}
          className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer">
          {uploading ? '...' : '📷 צלם'}
        </button>
        <button onClick={() => fileRef.current?.click()} disabled={uploading}
          className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer">
          {uploading ? '...' : '📎 קובץ'}
        </button>
      </div>
      <div className="space-y-1.5">
        {log.length === 0 && (
          <p className="text-xs text-slate-400 text-center py-2">אין פעילות עדיין</p>
        )}
        {log.map(entry => (
          <div key={entry.id} className={`px-3 py-2 rounded-xl text-xs ${entry.type === 'note' || entry.type === 'file' ? 'bg-white border border-slate-200' : 'bg-slate-50 border border-slate-100'}`}>
            <div className="flex items-center gap-1.5 mb-0.5">
              <span className="text-slate-400">{fmtTs(entry.created_at)}</span>
              {entry.created_by_name && <span className="font-bold text-slate-600">{entry.created_by_name}</span>}
              {entry.type !== 'note' && entry.type !== 'file' && (
                <span className="text-[9px] bg-slate-200 text-slate-500 px-1.5 py-0.5 rounded-full font-bold">אוטומטי</span>
              )}
            </div>
            {renderEntry(entry)}
          </div>
        ))}
      </div>
    </div>
  );
}

// Phase 82: a task may have several assignees — the person filter matches any of them
const isAssignee = (item, key, uid) => assigneeIdsOf(item, key).includes(String(uid));

// ── Task Detail (full-screen) ──────────────────────────────────────────
function TaskDetailModal({ task, users, onClose, onSaved, onDeleted }) {
  const [form, setForm]         = useState({ ...task, assignee_ids: assigneeIdsOf(task, 'assigned_to') });
  const [saving, setSaving]     = useState(false);
  const [actRefresh, setActRefresh] = useState(0);

  async function save() {
    setSaving(true);
    try {
      await api.put(`/operations/tasks/${form.id}`, form);
      setActRefresh(n => n + 1);
      onSaved();
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally { setSaving(false); }
  }

  async function del() {
    if (!window.confirm('למחוק משימה זו?')) return;
    try { await api.delete(`/operations/tasks/${form.id}`); onDeleted(); } catch {}
  }

  return (
    <div className="fixed inset-0 z-50 bg-white overflow-y-auto" dir="rtl">
      <div className="sticky top-0 bg-white border-b border-slate-200 flex items-center gap-3 px-4 py-3 z-10">
        <button onClick={onClose} className="text-slate-500 font-bold text-sm cursor-pointer">← חזרה</button>
        <h2 className="font-black text-slate-800 flex-1 text-sm truncate">{form.title}</h2>
        <button onClick={del} className="text-xs text-red-400 font-bold px-2 py-1 rounded-lg hover:bg-red-50 cursor-pointer">מחק</button>
      </div>

      <div className="p-4 pb-32 space-y-5">
        <div className="space-y-3">
          <input className={inputCls} placeholder="כותרת" value={form.title || ''}
            onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />

          <textarea className={`${inputCls} resize-none`} rows={2} placeholder="תיאור (אופציונלי)" value={form.description || ''}
            onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />

          <div className="flex gap-1.5">
            {Object.entries(TASK_STATUS).map(([s, info]) => (
              <button key={s} onClick={() => setForm(f => ({ ...f, status: s }))}
                className={`flex-1 py-2 rounded-xl text-xs font-black transition border cursor-pointer ${form.status === s ? info.color + ' border-current' : 'bg-slate-50 text-slate-400 border-slate-200'}`}>
                {info.label}
              </button>
            ))}
          </div>

          <select className={inputCls} value={form.priority || 'normal'}
            onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
            <option value="urgent">דחוף</option>
            <option value="high">גבוה</option>
            <option value="normal">רגיל</option>
            <option value="low">נמוך</option>
          </select>

          <div className="flex gap-2 items-start">
            <AssigneesSelect className="flex-1 min-w-0" selectCls="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400" emptyLabel="ללא אחראי" users={users}
              ids={form.assignee_ids} onChange={ids => setForm(f => ({ ...f, assignee_ids: ids, assigned_to: ids[0] || null }))} />
            <input type="date" className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400"
              style={{ direction: 'ltr' }} value={form.due_date ? String(form.due_date).slice(0,10) : ''}
              onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} />
          </div>

          <textarea className={`${inputCls} resize-none`} rows={3} placeholder="תיעוד / הערות לאחר ביצוע..." value={form.notes || ''}
            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
        </div>

        <div className="border-t border-slate-100 pt-5">
          <RemindersSection entityType="task" entityId={task.id} users={users} />
        </div>

        <div className="border-t border-slate-100 pt-5">
          <ActivityLogSection entityType="task" entityId={task.id} refreshTrigger={actRefresh} />
        </div>
      </div>

      <div className="fixed bottom-16 left-0 right-0 px-4 pb-4 bg-white border-t border-slate-100 pt-3">
        <button onClick={save} disabled={saving}
          className="w-full py-3 rounded-2xl text-white font-black text-sm disabled:opacity-50 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
          {saving ? 'שומר...' : 'שמור'}
        </button>
      </div>
    </div>
  );
}

// ── Maintenance Detail (full-screen) ──────────────────────────────────
function MaintenanceDetailModal({ item, users, onClose, onSaved }) {
  const [form, setForm]             = useState({ assignee_id: item.assignee_id || '', assignee_ids: assigneeIdsOf(item, 'assignee_id') });
  const [history, setHistory]       = useState([]);
  const [showComplete, setShowComplete] = useState(false);
  const [completeNotes, setCompleteNotes] = useState('');
  const [saving, setSaving]         = useState(false);
  const [actRefresh, setActRefresh] = useState(0);
  const currentUser = JSON.parse(localStorage.getItem('crm_user') || '{}');

  useEffect(() => {
    api.get(`/operations/maintenance/${item.id}`)
      .then(r => setHistory(r.data.history || []))
      .catch(() => {});
  }, [item.id]);

  async function save() {
    setSaving(true);
    try {
      await api.put(`/operations/maintenance/${item.id}`, { ...form });
      onSaved();
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally { setSaving(false); }
  }

  async function markDone() {
    setSaving(true);
    try {
      await api.put(`/operations/maintenance/${item.id}/complete`, {
        notes: completeNotes, done_by: currentUser.id,
      });
      setActRefresh(n => n + 1);
      setShowComplete(false);
      setCompleteNotes('');
      onSaved();
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-white overflow-y-auto" dir="rtl">
      <div className="sticky top-0 bg-white border-b border-slate-200 flex items-center gap-3 px-4 py-3 z-10">
        <button onClick={onClose} className="text-slate-500 font-bold text-sm cursor-pointer">← חזרה</button>
        <h2 className="font-black text-slate-800 flex-1 text-sm truncate">{item.name}</h2>
        {isOverdue(item.next_due) && (
          <span className="text-[10px] font-black bg-red-100 text-red-600 px-2 py-0.5 rounded-full">באיחור</span>
        )}
      </div>

      <div className="p-4 pb-32 space-y-5">
        <div className="space-y-3">
          <div className="text-xs text-slate-500 space-y-0.5 bg-slate-50 rounded-xl px-3 py-2">
            <p>מרווח: כל {item.interval_days} ימים</p>
            {item.next_due && (
              <p className={isOverdue(item.next_due) ? 'text-red-600 font-bold' : ''}>
                מועד הבא: {formatDate(item.next_due)}{isOverdue(item.next_due) ? ' — באיחור!' : ''}
              </p>
            )}
            {item.last_done && <p>בוצע לאחרונה: {formatDate(item.last_done)}</p>}
          </div>

          <AssigneesSelect selectCls={inputCls} emptyLabel="ללא אחראי" users={users}
            ids={form.assignee_ids} onChange={ids => setForm(f => ({ ...f, assignee_ids: ids, assignee_id: ids[0] || null }))} />

          {!showComplete ? (
            <button onClick={() => setShowComplete(true)}
              className="w-full py-2.5 rounded-xl bg-green-50 text-green-700 font-black text-sm border border-green-200 cursor-pointer">
              סמן כבוצע
            </button>
          ) : (
            <div className="space-y-2 border border-green-200 rounded-xl p-3 bg-green-50">
              <p className="text-xs font-bold text-green-700">הערות לביצוע (אופציונלי):</p>
              <textarea value={completeNotes} onChange={e => setCompleteNotes(e.target.value)}
                rows={2} placeholder="מה בוצע..."
                className="w-full border border-green-200 bg-white rounded-lg px-2 py-1.5 text-sm focus:outline-none resize-none" />
              <div className="flex gap-2">
                <button onClick={markDone} disabled={saving}
                  className="flex-1 py-2 rounded-xl bg-green-600 text-white font-black text-sm disabled:opacity-50 cursor-pointer">
                  {saving ? 'שומר...' : 'אשר ביצוע'}
                </button>
                <button onClick={() => setShowComplete(false)}
                  className="flex-1 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm cursor-pointer">
                  ביטול
                </button>
              </div>
            </div>
          )}

          {history.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-black text-slate-500">היסטוריית ביצוע</p>
              {history.map(h => (
                <div key={h.id} className="text-xs bg-slate-50 rounded-xl px-3 py-2">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="font-bold text-slate-700">{formatDate(h.done_date)}</span>
                    {h.done_by_name && <span className="text-slate-500">{h.done_by_name}</span>}
                  </div>
                  {h.notes && <p className="text-slate-500">{h.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-slate-100 pt-5">
          <RemindersSection entityType="maintenance" entityId={item.id} users={users} />
        </div>

        <div className="border-t border-slate-100 pt-5">
          <ActivityLogSection entityType="maintenance" entityId={item.id} refreshTrigger={actRefresh} />
        </div>
      </div>

      <div className="fixed bottom-16 left-0 right-0 px-4 pb-4 bg-white border-t border-slate-100 pt-3">
        <button onClick={save} disabled={saving}
          className="w-full py-3 rounded-2xl text-white font-black text-sm disabled:opacity-50 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
          {saving ? 'שומר...' : 'שמור שינויים'}
        </button>
      </div>
    </div>
  );
}

// ── Fault Detail (full-screen) ─────────────────────────────────────────
function FaultDetailModal({ fault, users, onClose, onSaved, onDeleted }) {
  const [form, setForm]         = useState({ ...fault, assignee_ids: assigneeIdsOf(fault, 'assignee_id') });
  const [saving, setSaving]     = useState(false);
  const [actRefresh, setActRefresh] = useState(0);

  async function save() {
    setSaving(true);
    try {
      await api.put(`/operations/faults/${form.id}`, form);
      setActRefresh(n => n + 1);
      onSaved();
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally { setSaving(false); }
  }

  async function del() {
    if (!window.confirm('למחוק תקלה זו?')) return;
    try { await api.delete(`/operations/faults/${form.id}`); onDeleted(); } catch {}
  }

  return (
    <div className="fixed inset-0 z-50 bg-white overflow-y-auto" dir="rtl">
      <div className="sticky top-0 bg-white border-b border-slate-200 flex items-center gap-3 px-4 py-3 z-10">
        <button onClick={onClose} className="text-slate-500 font-bold text-sm cursor-pointer">← חזרה</button>
        <h2 className="font-black text-slate-800 flex-1 text-sm truncate">{form.title}</h2>
        <button onClick={del} className="text-xs text-red-400 font-bold px-2 py-1 rounded-lg hover:bg-red-50 cursor-pointer">מחק</button>
      </div>

      <div className="p-4 pb-32 space-y-5">
        <div className="space-y-3">
          <input className={inputCls} placeholder="תיאור התקלה" value={form.title || ''}
            onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />

          <textarea className={`${inputCls} resize-none`} rows={2} placeholder="פרטים נוספים" value={form.description || ''}
            onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />

          <div className="flex gap-1.5">
            {Object.entries(FAULT_STATUS).map(([s, info]) => (
              <button key={s} onClick={() => setForm(f => ({ ...f, status: s }))}
                className={`flex-1 py-2 rounded-xl text-xs font-black transition border cursor-pointer ${form.status === s ? info.color + ' border-current' : 'bg-slate-50 text-slate-400 border-slate-200'}`}>
                {info.label}
              </button>
            ))}
          </div>

          <AssigneesSelect selectCls={inputCls} emptyLabel="ללא אחראי" users={users}
            ids={form.assignee_ids} onChange={ids => setForm(f => ({ ...f, assignee_ids: ids, assignee_id: ids[0] || null }))} />

          <textarea className={`${inputCls} resize-none`} rows={3} placeholder="תיעוד / הערות לאחר טיפול..." value={form.notes || ''}
            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />

          {form.reported_by_name && (
            <p className="text-xs text-slate-400">דווח על ידי: {form.reported_by_name}</p>
          )}
        </div>

        <div className="border-t border-slate-100 pt-5">
          <RemindersSection entityType="fault" entityId={fault.id} users={users} />
        </div>

        <div className="border-t border-slate-100 pt-5">
          <ActivityLogSection entityType="fault" entityId={fault.id} refreshTrigger={actRefresh} />
        </div>
      </div>

      <div className="fixed bottom-16 left-0 right-0 px-4 pb-4 bg-white border-t border-slate-100 pt-3">
        <button onClick={save} disabled={saving}
          className="w-full py-3 rounded-2xl text-white font-black text-sm disabled:opacity-50 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
          {saving ? 'שומר...' : 'שמור'}
        </button>
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────
export default function OperationsPage() {
  const [summary,         setSummary]         = useState({ openTasks: 0, pendingMissing: 0, overdueMaintenace: 0, openFaults: 0 });
  const [tasks,           setTasks]           = useState([]);
  const [doneTasks,       setDoneTasks]       = useState([]);
  const [checklists,      setChecklists]      = useState([]);
  const [maintenance,     setMaintenance]     = useState([]);
  const [faults,          setFaults]          = useState([]);
  const [users,           setUsers]           = useState([]);
  const [activeChecklist, setActiveChecklist] = useState(null);
  const [activeView,      setActiveView]      = useState(null);
  const [modal,           setModal]           = useState(null);
  const [loading,         setLoading]         = useState(true);
  const [taskSearch,      setTaskSearch]      = useState('');
  const [tasksTab,        setTasksTab]        = useState('open');
  const [filterPerson,    setFilterPerson]    = useState('');
  // Phase 209 — which area is open (null = home), "שלי" filter, wide-screen layout
  const me = (() => { try { return JSON.parse(localStorage.getItem('crm_user') || '{}'); } catch { return {}; } })();
  const [section, setSection]     = useState(null);
  const [mine, setMine]           = useState(false);
  const [attentionAll, setAttentionAll] = useState(false);
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = e => setWide(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useBackGuard(!wide && !!section, () => setSection(null));   // phone: "back" inside an area returns to the home
  const [taskDetail,      setTaskDetail]      = useState(null);
  const [maintDetail,     setMaintDetail]     = useState(null);
  const [faultDetail,     setFaultDetail]     = useState(null);
  const [form, setForm] = useState({});


  const loadAll = useCallback(async () => {
    try {
      const [sRes, tRes, cRes, uRes, mRes, fRes] = await Promise.all([
        api.get('/operations/summary'),
        api.get('/operations/tasks'),
        api.get('/operations/checklists'),
        api.get('/operations/users'),
        api.get('/operations/maintenance'),
        api.get('/operations/faults'),
      ]);
      setSummary(sRes.data);
      setTasks(tRes.data);
      setChecklists(cRes.data);
      setUsers(uRes.data);
      setMaintenance(mRes.data);
      setFaults(fRes.data);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    if (tasksTab === 'done') {
      api.get('/operations/tasks?done=1').then(r => setDoneTasks(r.data)).catch(() => {});
    }
  }, [tasksTab]);

  async function refreshSummary() {
    try {
      const [sRes, tRes] = await Promise.all([
        api.get('/operations/summary'),
        api.get('/operations/tasks'),
      ]);
      setSummary(sRes.data);
      setTasks(tRes.data);
    } catch {}
  }

  function openModal(type) { setForm({}); setModal(type); }

  async function handleSubmit() {
    try {
      if (modal === 'task') {
        if (!form.title?.trim()) return alert('כותרת חובה');
        await api.post('/operations/tasks', {
          title: form.title, description: form.description,
          assignee_ids: form.assignee_ids || [], priority: form.priority || 'normal',
          due_date: form.due_date || null,
        });
      } else if (modal === 'checklist') {
        if (!form.name?.trim()) return alert('שם חובה');
        const items = (form.items || []).filter(i => i.name?.trim());
        await api.post('/operations/checklists', { name: form.name, items });
      } else if (modal === 'fault') {
        if (!form.title?.trim()) return alert('כותרת חובה');
        await api.post('/operations/faults', {
          title: form.title, description: form.description,
          assignee_ids: form.assignee_ids || [],
        });
      } else if (modal === 'maintenance') {
        if (!form.name?.trim() || !form.interval_days) return alert('שם ומרווח זמן חובה');
        await api.post('/operations/maintenance', {
          name: form.name, interval_days: parseInt(form.interval_days),
          assignee_ids: form.assignee_ids || [],
        });
      }
      setModal(null);
      loadAll();
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    }
  }

  function addChecklistItem() {
    setForm(f => ({ ...f, items: [...(f.items || []), { name: '', unit: '', expected_qty: '' }] }));
  }
  function updateItem(idx, field, val) {
    setForm(f => { const items = [...(f.items || [])]; items[idx] = { ...items[idx], [field]: val }; return { ...f, items }; });
  }
  function removeItem(idx) {
    setForm(f => ({ ...f, items: (f.items || []).filter((_, i) => i !== idx) }));
  }

  if (activeChecklist) {
    return (
      <div className="flex flex-col h-full" dir="rtl">
        <ChecklistDetail checklist={activeChecklist} onBack={() => { setActiveChecklist(null); loadAll(); }} users={users} onSummaryRefresh={refreshSummary} />
      </div>
    );
  }
  if (activeView === 'faults') {
    return (
      <div className="flex flex-col h-full" dir="rtl">
        <FaultDetail onBack={() => { setActiveView(null); loadAll(); }} users={users} onRefresh={refreshSummary} />
      </div>
    );
  }
  if (activeView === 'maintenance') {
    return (
      <div className="flex flex-col h-full" dir="rtl">
        <MaintenanceDetail onBack={() => { setActiveView(null); loadAll(); }} users={users} onRefresh={refreshSummary} />
      </div>
    );
  }

  // ── Phase 209 — the redesigned screen (Oran approved the mock-up 5.12.2026) ────────────────
  // Home = four "doors" (משימות / מלאי / תחזוקה / תקלות) + "דורש טיפול עכשיו"; a door opens that
  // area on its own full-width screen. On a wide screen the doors stay in a row on top, the
  // chosen area is shown under them and "דורש טיפול עכשיו" sits beside it.
  const personId = mine ? String(me.id || '') : filterPerson;
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const dayOf = d => (d ? String(d).slice(0, 10) : null);
  const daysLate = d => Math.max(0, Math.round((Date.parse(today) - Date.parse(dayOf(d))) / 86400000));
  const lateText = d => { const n = daysLate(d); return n <= 1 ? 'איחור של יום' : n === 2 ? 'איחור של יומיים' : `איחור של ${n} ימים`; };
  const names = item => item.assigned_to_name || item.assignee_name || '';

  const myTasks  = tasks.filter(t => !personId || isAssignee(t, 'assigned_to', personId));
  const openTaskList = myTasks.filter(t => t.status !== 'done');
  const lateTasks = openTaskList.filter(t => t.due_date && isOverdue(t.due_date));
  const activeTasks = myTasks.filter(t =>
    (!taskSearch || t.title.toLowerCase().includes(taskSearch.toLowerCase())) && t.status === tasksTab);
  const filteredDone = doneTasks.filter(t =>
    (!taskSearch || t.title.toLowerCase().includes(taskSearch.toLowerCase())) &&
    (!personId || isAssignee(t, 'assigned_to', personId)));
  const filteredMaint = maintenance
    .filter(m => (m.status || 'open') !== 'done')
    .filter(m => !personId || isAssignee(m, 'assignee_id', personId));
  const lateMaint = filteredMaint.filter(m => m.next_due && isOverdue(m.next_due));
  const filteredFaults = faults
    .filter(f => f.status !== 'resolved')
    .filter(f => !personId || isAssignee(f, 'assignee_id', personId));
  const openFaults = filteredFaults.filter(f => f.status === 'open');

  const listState = cl => {
    const run = cl.latest_run;
    const items = run && !run.completed_at && Array.isArray(run.items_state) ? run.items_state : [];
    const { filled, total } = checklistProgress(cl);
    return {
      running: !!run && !run.completed_at, filled, total,
      missing: items.filter(i => (i.missing_qty || 0) > 0).length,
      countedAt: run?.completed_at || null,
    };
  };
  const listsWithMissing = checklists.filter(cl => listState(cl).missing > 0);

  // "דורש טיפול עכשיו": everything late, every fault still open, every count with shortages.
  const attention = [
    ...lateTasks.map(t => ({ key: `t${t.id}`, kind: 'tasks', title: t.title, who: names(t), late: daysLate(t.due_date), sub: lateText(t.due_date), bad: true, open: () => setTaskDetail(t) })),
    ...lateMaint.map(m => ({ key: `m${m.id}`, kind: 'maintenance', title: m.name, who: names(m), late: daysLate(m.next_due), sub: lateText(m.next_due), bad: true, open: () => setMaintDetail(m) })),
    ...openFaults.map(f => ({ key: `f${f.id}`, kind: 'faults', title: f.title, who: names(f), late: 0, sub: 'תקלה פתוחה', bad: false, open: () => setFaultDetail(f) })),
    ...(personId ? [] : listsWithMissing.map(cl => ({ key: `c${cl.id}`, kind: 'inventory', title: cl.name, who: '', late: 0, sub: `${listState(cl).missing} חוסרים בספירה`, bad: false, open: () => setActiveChecklist(cl) }))),
  ].sort((a, b) => b.late - a.late);

  const AREAS = {
    tasks:       { label: 'משימות', add: '+ משימה',       modal: 'task',        text: 'text-violet-800', border: 'border-violet-200', ring: 'ring-violet-500', stroke: '#5b21b6',
                   line1: `${openTaskList.length} פתוחות`, line2: lateTasks.length ? `${lateTasks.length} באיחור` : 'אין איחורים', bad: lateTasks.length > 0 },
    inventory:   { label: 'מלאי',   add: '+ רשימת מלאי',  modal: 'checklist',   text: 'text-amber-800',  border: 'border-amber-200',  ring: 'ring-amber-500',  stroke: '#92400e',
                   line1: `${checklists.length} רשימות`, line2: summary.pendingMissing ? `${summary.pendingMissing} חוסרים` : 'אין חוסרים', warn: summary.pendingMissing > 0 },
    maintenance: { label: 'תחזוקה', add: '+ תחזוקה חוזרת', modal: 'maintenance', text: 'text-teal-800',   border: 'border-teal-200',   ring: 'ring-teal-500',   stroke: '#0f766e',
                   line1: `${filteredMaint.length} פעילות`, line2: lateMaint.length ? `${lateMaint.length} באיחור` : 'אין איחורים', bad: lateMaint.length > 0 },
    faults:      { label: 'תקלות',  add: '+ דווח על תקלה', modal: 'fault',       text: 'text-red-800',    border: 'border-red-200',    ring: 'ring-red-500',    stroke: '#b91c1c',
                   line1: `${openFaults.length} פתוחות`, line2: filteredFaults.length - openFaults.length ? `${filteredFaults.length - openFaults.length} בטיפול` : 'אין בטיפול' },
  };
  const AREA_KEYS = ['tasks', 'inventory', 'maintenance', 'faults'];
  const ICON = {
    tasks:       <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M8 12l3 3 5-6" /></>,
    inventory:   <><path d="M3 8l9-5 9 5v8l-9 5-9-5z" /><path d="M3 8l9 5 9-5M12 13v8" /></>,
    maintenance: <path d="M14.5 6.5a4 4 0 0 0-5.2 5.2L3 18l3 3 6.3-6.3a4 4 0 0 0 5.2-5.2l-2.7 2.7-2.3-.7-.7-2.3z" />,
    faults:      <><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.5" /></>,
  };
  const Icon = ({ kind, size = 22 }) => (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={AREAS[kind].stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{ICON[kind]}</svg>
  );
  const Chevron = ({ color = '#64748b', size = 18 }) => (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M15 6l-6 6 6 6" /></svg>
  );

  const shown = section || (wide ? 'tasks' : null);   // the area on screen (a wide screen always shows one)
  const openArea = k => setSection(k);

  const mineToggle = (
    <div className="flex bg-slate-200 rounded-full p-0.5 shrink-0" role="group" aria-label="סינון לפי אחראי">
      {[[false, 'כולם'], [true, 'שלי']].map(([v, l]) => (
        <button key={l} type="button" onClick={() => { setMine(v); if (v) setFilterPerson(''); }}
          className={`text-sm font-bold px-3 py-1 rounded-full transition cursor-pointer ${mine === v ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}>{l}</button>
      ))}
    </div>
  );
  const personSelect = !mine && (
    <select value={filterPerson} onChange={e => setFilterPerson(e.target.value)} aria-label="סינון לפי עובד"
      className="shrink-0 border border-slate-200 rounded-full px-3 py-1 text-sm bg-white text-slate-600 focus:outline-none focus:border-violet-400">
      <option value="">כל העובדים</option>
      {users.map(u => <option key={u.id} value={u.id}>{u.display_name}</option>)}
    </select>
  );

  const cardCls = 'w-full text-right flex items-center gap-3 bg-white border border-slate-200 rounded-2xl px-3.5 py-3 min-h-[3.5rem] hover:border-violet-300 active:bg-violet-50 transition cursor-pointer';
  const Row = ({ onClick, title, sub, danger, strike }) => (
    <button type="button" onClick={onClick} className={`${cardCls} ${danger ? 'border-red-200' : ''}`}>
      <span className="flex-1 min-w-0">
        <span className={`block text-base font-bold leading-snug ${strike ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{title}</span>
        {sub && <span className="block text-sm text-slate-500 mt-0.5">{sub}</span>}
      </span>
      <Chevron />
    </button>
  );
  const Group = ({ title, danger, children }) => (
    <div className="space-y-2">
      <h3 className={`text-sm font-black ${danger ? 'text-red-700' : 'text-slate-600'}`}>{title}</h3>
      {children}
    </div>
  );
  const Empty = ({ children }) => <p className="text-sm text-slate-400 text-center py-8">{children}</p>;
  const red = t => <span className="text-red-700 font-bold">{t}</span>;
  const dot = parts => parts.filter(Boolean).reduce((acc, p, i) => (i ? [...acc, ' · ', p] : [p]), []).map((p, i) => <span key={i}>{p}</span>);

  // ── area: tasks ──
  const weekEnd = new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10);
  const taskSub = t => dot([
    names(t),
    t.due_date ? (isOverdue(t.due_date) ? red(`היה עד ${formatDate(t.due_date)}`) : `עד ${formatDate(t.due_date)}`) : 'ללא תאריך',
    t.priority === 'urgent' ? red('דחוף') : t.priority === 'high' ? <span className="text-amber-800 font-bold">עדיפות גבוהה</span> : t.priority === 'low' ? 'עדיפות נמוכה' : null,
  ]);
  const tasksArea = () => {
    const late   = activeTasks.filter(t => t.due_date && isOverdue(t.due_date));
    const week   = activeTasks.filter(t => t.due_date && !isOverdue(t.due_date) && dayOf(t.due_date) <= weekEnd);
    const later  = activeTasks.filter(t => t.due_date && dayOf(t.due_date) > weekEnd);
    const noDate = activeTasks.filter(t => !t.due_date);
    const count = k => myTasks.filter(t => t.status === k).length;
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {[['open', `פתוחות ${count('open')}`], ['in_progress', `בתהליך ${count('in_progress')}`], ['done', 'הושלמו']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTasksTab(k)}
              className={`text-sm font-bold px-3.5 py-1.5 rounded-full border transition cursor-pointer ${tasksTab === k ? 'bg-violet-700 border-violet-700 text-white' : 'bg-white border-slate-300 text-slate-600'}`}>{l}</button>
          ))}
          <input type="text" placeholder="חיפוש משימה..." value={taskSearch} onChange={e => setTaskSearch(e.target.value)}
            className="flex-1 min-w-[8rem] border border-slate-200 rounded-full px-3.5 py-1.5 text-sm bg-white focus:outline-none focus:border-violet-400" />
        </div>
        {tasksTab === 'done' ? (
          filteredDone.length === 0 ? <Empty>אין משימות שהושלמו</Empty>
            : <div className="space-y-2">{filteredDone.map(t => (
                <Row key={t.id} onClick={() => setTaskDetail(t)} title={t.title} strike sub={dot([names(t), t.completed_at ? `הושלמה ${formatDate(t.completed_at)}` : null])} />
              ))}</div>
        ) : activeTasks.length === 0 ? (
          <Empty>{tasksTab === 'in_progress' ? 'אין משימות בתהליך' : 'אין משימות פתוחות'}</Empty>
        ) : (
          <>
            {late.length > 0   && <Group title="באיחור" danger>{late.map(t => <Row key={t.id} danger onClick={() => setTaskDetail(t)} title={t.title} sub={taskSub(t)} />)}</Group>}
            {week.length > 0   && <Group title="השבוע">{week.map(t => <Row key={t.id} onClick={() => setTaskDetail(t)} title={t.title} sub={taskSub(t)} />)}</Group>}
            {later.length > 0  && <Group title="בהמשך">{later.map(t => <Row key={t.id} onClick={() => setTaskDetail(t)} title={t.title} sub={taskSub(t)} />)}</Group>}
            {noDate.length > 0 && <Group title="ללא תאריך">{noDate.map(t => <Row key={t.id} onClick={() => setTaskDetail(t)} title={t.title} sub={taskSub(t)} />)}</Group>}
          </>
        )}
      </div>
    );
  };

  // ── area: inventory ──
  const agoText = ts => { const n = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 86400000)); return n === 0 ? 'נספר היום' : n === 1 ? 'נספר אתמול' : `נספר לפני ${n} ימים`; };
  const inventoryArea = () => (
    checklists.length === 0 ? <Empty>אין רשימות מלאי. לחץ על "+ רשימת מלאי" כדי ליצור אחת.</Empty> : (
      <div className="space-y-2.5">
        {checklists.map(cl => {
          const s = listState(cl);
          return (
            <div key={cl.id} className={`bg-white rounded-2xl border p-3.5 ${s.missing ? 'border-2 border-amber-300' : 'border-slate-200'}`}>
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-base font-black text-slate-800">{cl.name}</p>
                    {s.missing > 0 && <span className="text-xs font-bold text-amber-900 bg-amber-100 rounded-full px-2 py-0.5">{s.missing} חוסרים</span>}
                    {s.running && !s.missing && <span className="text-xs font-bold text-violet-800 bg-violet-100 rounded-full px-2 py-0.5">באמצע ספירה</span>}
                  </div>
                  <p className="text-sm text-slate-500 mt-0.5">
                    {s.running ? `נספרו ${s.filled} מתוך ${s.total} פריטים`
                      : s.countedAt ? <><span className="text-green-800 font-bold">{agoText(s.countedAt)}</span> · {s.total} פריטים</>
                      : `עוד לא נספר · ${s.total} פריטים`}
                  </p>
                </div>
                {!s.running && (
                  <button type="button" onClick={() => setActiveChecklist(cl)}
                    className="shrink-0 text-sm font-bold text-violet-800 border-2 border-violet-200 hover:border-violet-400 rounded-xl px-3.5 py-2 transition cursor-pointer">התחל ספירה</button>
                )}
              </div>
              {s.running && (
                <>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden mt-2.5">
                    <div className={`h-full rounded-full ${s.missing ? 'bg-amber-500' : 'bg-violet-500'}`} style={{ width: s.total ? `${(s.filled / s.total) * 100}%` : '0%' }} />
                  </div>
                  <button type="button" onClick={() => setActiveChecklist(cl)}
                    className="w-full mt-2.5 text-sm font-bold text-white bg-violet-700 hover:bg-violet-800 rounded-xl py-2.5 transition cursor-pointer">המשך ספירה</button>
                </>
              )}
            </div>
          );
        })}
      </div>
    )
  );

  // ── areas: maintenance, faults ──
  const fullLink = (view, label) => (
    <button type="button" onClick={() => setActiveView(view)} className="text-sm font-bold text-violet-800 hover:underline cursor-pointer flex items-center gap-1 py-2">
      {label}<Chevron color="#5b21b6" size={16} />
    </button>
  );
  const maintenanceArea = () => (
    <div className="space-y-3">
      {filteredMaint.length === 0 ? <Empty>אין משימות תחזוקה פעילות</Empty> : (
        <>
          {lateMaint.length > 0 && <Group title="באיחור" danger>{lateMaint.map(m => (
            <Row key={m.id} danger onClick={() => setMaintDetail(m)} title={m.name} sub={dot([names(m), red(lateText(m.next_due))])} />))}</Group>}
          {filteredMaint.length > lateMaint.length && <Group title="הבאות בתור">{filteredMaint.filter(m => !(m.next_due && isOverdue(m.next_due))).map(m => (
            <Row key={m.id} onClick={() => setMaintDetail(m)} title={m.name} sub={dot([names(m), m.next_due ? `עד ${formatDate(m.next_due)}` : 'ללא תאריך'])} />))}</Group>}
        </>
      )}
      {fullLink('maintenance', 'כל התחזוקה וההיסטוריה')}
    </div>
  );
  const faultsArea = () => (
    <div className="space-y-3">
      {filteredFaults.length === 0 ? <Empty>אין תקלות פתוחות</Empty> : (
        <>
          {openFaults.length > 0 && <Group title="פתוחות" danger>{openFaults.map(f => (
            <Row key={f.id} danger onClick={() => setFaultDetail(f)} title={f.title} sub={dot([names(f) || 'בלי אחראי'])} />))}</Group>}
          {filteredFaults.length > openFaults.length && <Group title="בטיפול">{filteredFaults.filter(f => f.status !== 'open').map(f => (
            <Row key={f.id} onClick={() => setFaultDetail(f)} title={f.title} sub={dot([names(f), (FAULT_STATUS[f.status] || FAULT_STATUS.open).label])} />))}</Group>}
        </>
      )}
      {fullLink('faults', 'כל התקלות וההיסטוריה')}
    </div>
  );
  const AREA_BODY = { tasks: tasksArea, inventory: inventoryArea, maintenance: maintenanceArea, faults: faultsArea };

  const doors = (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {AREA_KEYS.map(k => {
        const a = AREAS[k];
        return (
          <button key={k} type="button" onClick={() => openArea(k)} aria-current={wide && shown === k ? 'true' : undefined}
            className={`text-right bg-white border-2 ${a.border} rounded-2xl p-3.5 min-h-[6.5rem] flex flex-col gap-1.5 hover:shadow-md active:scale-[0.98] transition cursor-pointer ${wide && shown === k ? `ring-2 ${a.ring} shadow-md` : ''}`}>
            <span className="flex items-center justify-between gap-2">
              <span className={`flex items-center gap-2 text-lg font-black ${a.text}`}><Icon kind={k} />{a.label}</span>
              <Chevron color={a.stroke} size={20} />
            </span>
            <span className="text-[15px] font-medium text-slate-800">{a.line1}</span>
            <span className={`text-sm ${a.bad ? 'text-red-700 font-bold' : a.warn ? 'text-amber-800 font-bold' : 'text-slate-500'}`}>{a.line2}</span>
          </button>
        );
      })}
    </div>
  );

  const attentionBlock = (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[17px] font-black text-slate-800">דורש טיפול עכשיו</h2>
        {mineToggle}
      </div>
      {attention.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-2xl px-4 py-5 text-center">אין כרגע שום דבר באיחור. כל הכבוד.</p>
      ) : attention.slice(0, attentionAll ? 100 : 6).map(it => (
        <button key={it.key} type="button" onClick={it.open} className={cardCls}>
          <Icon kind={it.kind} size={20} />
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-bold text-slate-800 leading-snug">{it.title}</span>
            <span className="block text-[13px] text-slate-500 mt-0.5">{it.who ? `${it.who} · ` : ''}<span className={it.bad ? 'text-red-700 font-bold' : it.kind === 'inventory' ? 'text-amber-800 font-bold' : ''}>{it.sub}</span></span>
          </span>
          <Chevron />
        </button>
      ))}
      {attention.length > 6 && !attentionAll && (
        <button type="button" onClick={() => setAttentionAll(true)} className="w-full text-sm font-bold text-violet-800 py-2 cursor-pointer hover:underline">הצג עוד {attention.length - 6}</button>
      )}
    </div>
  );

  const areaHeader = k => (
    <div className="flex items-center justify-between gap-2 flex-wrap">
      <div className="flex items-center gap-2.5">
        <Icon kind={k} size={26} />
        <h2 className="text-2xl font-black text-slate-800">{AREAS[k].label}</h2>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        {k !== 'inventory' && <>{mineToggle}{personSelect}</>}
        <button type="button" onClick={() => openModal(AREAS[k].modal)}
          className="text-sm font-bold text-white bg-violet-700 hover:bg-violet-800 rounded-xl px-3.5 py-2 transition cursor-pointer">{AREAS[k].add}</button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-slate-100" dir="rtl">
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">טוען...</div>
      ) : wide ? (
        /* ── wide screen: doors on top, the chosen area below, "needs attention" beside it ── */
        <div className="flex-1 overflow-auto">
          <div className="max-w-6xl mx-auto px-6 py-5 space-y-5">
            <div className="flex items-baseline justify-between">
              <h1 className="text-2xl font-black text-slate-800">תפעול</h1>
              <p className="text-sm text-slate-500">{heDay()}</p>
            </div>
            {doors}
            <div className="grid grid-cols-3 gap-6 items-start">
              <div className="col-span-2 space-y-4">{areaHeader(shown)}{AREA_BODY[shown]()}</div>
              <div>{attentionBlock}</div>
            </div>
          </div>
        </div>
      ) : shown ? (
        /* ── phone: inside one area ── */
        <div className="flex-1 overflow-auto">
          <div className="px-4 py-3 space-y-3">
            <button type="button" onClick={() => setSection(null)} className="flex items-center gap-1 text-[15px] font-bold text-violet-800 min-h-[2.75rem] cursor-pointer">
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5b21b6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
              תפעול
            </button>
            {areaHeader(shown)}
            {AREA_BODY[shown]()}
          </div>
        </div>
      ) : (
        /* ── phone: home ── */
        <div className="flex-1 overflow-auto">
          <div className="px-4 py-4 space-y-4">
            <div className="flex items-baseline justify-between">
              <h1 className="text-2xl font-black text-slate-800">תפעול</h1>
              <p className="text-sm text-slate-500">{heDay()}</p>
            </div>
            {doors}
            {attentionBlock}
          </div>
        </div>
      )}

      {/* Creation modals */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" dir="rtl" onClick={() => setModal(null)}>
          <div className="w-full bg-white rounded-t-2xl shadow-2xl p-5 pb-8 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-2" />

            {modal === 'task' && (
              <>
                <h3 className="font-black text-slate-800 text-base">משימה חדשה</h3>
                <input autoFocus placeholder="כותרת המשימה" value={form.title || ''}
                  onChange={e => setForm(f => ({ ...f, title: e.target.value }))} className={inputCls} />
                <input placeholder="תיאור (אופציונלי)" value={form.description || ''}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))} className={inputCls} />
                <div className="flex gap-2 items-start">
                  <AssigneesSelect className="flex-1 min-w-0" selectCls="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400" emptyLabel="הקצה לאחראי..." users={users}
                    ids={form.assignee_ids || []} onChange={ids => setForm(f => ({ ...f, assignee_ids: ids }))} />
                  <select value={form.priority || 'normal'} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}
                    className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400">
                    <option value="urgent">דחוף</option>
                    <option value="high">גבוה</option>
                    <option value="normal">רגיל</option>
                    <option value="low">נמוך</option>
                  </select>
                </div>
                <input type="date" value={form.due_date || ''} onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} className={inputCls} />
              </>
            )}

            {modal === 'checklist' && (
              <>
                <h3 className="font-black text-slate-800 text-base">רשימת מלאי חדשה</h3>
                <input autoFocus placeholder="שם הרשימה (למשל: בר משקאות)" value={form.name || ''}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={inputCls} />
                <div className="space-y-2 max-h-48 overflow-auto">
                  {(form.items || []).map((item, idx) => (
                    <div key={idx} className="flex gap-1.5 items-center">
                      <input placeholder="פריט" value={item.name || ''} onChange={e => updateItem(idx, 'name', e.target.value)}
                        className="flex-1 border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-violet-400" />
                      <input placeholder="יחידה" value={item.unit || ''} onChange={e => updateItem(idx, 'unit', e.target.value)}
                        className="w-20 border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-violet-400" />
                      <input type="number" placeholder="כמות" value={item.expected_qty || ''} onChange={e => updateItem(idx, 'expected_qty', e.target.value)}
                        className="w-16 border border-slate-200 rounded-lg px-2 py-1.5 text-sm text-center focus:outline-none focus:border-violet-400" />
                      <button onClick={() => removeItem(idx)} className="text-red-400 font-bold text-sm px-1 cursor-pointer">✕</button>
                    </div>
                  ))}
                </div>
                <button onClick={addChecklistItem} className="text-xs text-violet-600 font-bold cursor-pointer">+ הוסף פריט</button>
              </>
            )}

            {modal === 'fault' && (
              <>
                <h3 className="font-black text-slate-800 text-base">דיווח תקלה</h3>
                <input autoFocus placeholder="תיאור התקלה" value={form.title || ''}
                  onChange={e => setForm(f => ({ ...f, title: e.target.value }))} className={inputCls} />
                <textarea placeholder="פרטים נוספים (אופציונלי)" value={form.description || ''}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  rows={3} className={`${inputCls} resize-none`} />
                <AssigneesSelect selectCls={inputCls} emptyLabel="הקצה לאחראי לטיפול..." users={users}
                  ids={form.assignee_ids || []} onChange={ids => setForm(f => ({ ...f, assignee_ids: ids }))} />
              </>
            )}

            {modal === 'maintenance' && (
              <>
                <h3 className="font-black text-slate-800 text-base">תחזוקה חוזרת</h3>
                <input autoFocus placeholder="שם המשימה (למשל: בדיקת גנרטור)" value={form.name || ''}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={inputCls} />
                <div className="flex gap-2 items-center">
                  <input type="number" min="1" placeholder="חזרה כל..." value={form.interval_days || ''}
                    onChange={e => setForm(f => ({ ...f, interval_days: e.target.value }))}
                    className="w-32 border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400" />
                  <span className="text-sm text-slate-500">ימים</span>
                </div>
                <AssigneesSelect selectCls={inputCls} emptyLabel="הקצה לאחראי (אופציונלי)" users={users}
                  ids={form.assignee_ids || []} onChange={ids => setForm(f => ({ ...f, assignee_ids: ids }))} />
              </>
            )}

            <button onClick={handleSubmit}
              className="w-full py-3 rounded-2xl text-white font-black text-sm shadow-md transition cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
              שמור
            </button>
          </div>
        </div>
      )}

      {/* Detail views (full-screen) */}
      {taskDetail && (
        <TaskDetailModal
          task={taskDetail}
          users={users}
          onClose={() => { setTaskDetail(null); loadAll(); if (tasksTab === 'done') api.get('/operations/tasks?done=1').then(r => setDoneTasks(r.data)).catch(() => {}); }}
          onSaved={() => { loadAll(); if (tasksTab === 'done') api.get('/operations/tasks?done=1').then(r => setDoneTasks(r.data)).catch(() => {}); }}
          onDeleted={() => { setTaskDetail(null); loadAll(); }}
        />
      )}

      {maintDetail && (
        <MaintenanceDetailModal
          item={maintDetail}
          users={users}
          onClose={() => { setMaintDetail(null); loadAll(); }}
          onSaved={() => { loadAll(); }}
        />
      )}

      {faultDetail && (
        <FaultDetailModal
          fault={faultDetail}
          users={users}
          onClose={() => { setFaultDetail(null); loadAll(); }}
          onSaved={() => { loadAll(); }}
          onDeleted={() => { setFaultDetail(null); loadAll(); }}
        />
      )}
    </div>
  );
}
