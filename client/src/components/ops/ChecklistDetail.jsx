import { useState, useEffect, useRef, useCallback } from 'react';
import api from '../../api';
import { PhotoCountCard, PhotoCountSummary } from './PhotoCount';
import { locationLabel, PHOTO_SESSION_MS } from './photoCountShared';

function fmtFilledAt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const day   = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const hour  = String(d.getHours()).padStart(2, '0');
  const min   = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month} ${hour}:${min}`;
}

const inputCls = 'border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-violet-400';

export default function ChecklistDetail({ checklist, onBack, users, onSummaryRefresh }) {
  const [run,        setRun]        = useState(null);
  const [items,      setItems]      = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [saving,     setSaving]     = useState(false);
  const [editingIdx,    setEditingIdx]    = useState(null);
  const [editForm,      setEditForm]      = useState({ name: '', unit: '', expected_qty: '', per_column: '' });
  const [addingItem,    setAddingItem]    = useState(false);
  const [addForm,       setAddForm]       = useState({ name: '', unit: '', expected_qty: '', per_column: '' });
  const [itemNotes,     setItemNotes]     = useState({});
  const [expandedNotes, setExpandedNotes] = useState({});
  const [noteInputs,    setNoteInputs]    = useState({});
  const [savingNote,    setSavingNote]    = useState(null);
  // Phase 203/205/206: the counted shelf photos of one pick; when the last one is counted they are
  // shown together in one summary (photoSummary) and saved together.
  const photoBatch = useRef([]);
  const [photoSummary,  setPhotoSummary]  = useState(null);
  const closePhotoSummary = () => setPhotoSummary(null);
  const showPhotoSummary = () => {
    const batch = [...photoBatch.current].sort((x, y) => x.seq - y.seq); // counted in parallel — back in the order picked
    photoBatch.current = [];
    if (batch.length) setPhotoSummary(batch);
  };
  const saveTimer = useRef(null);

  const currentUser = (() => { try { return JSON.parse(localStorage.getItem('crm_user') || '{}'); } catch { return {}; } })();

  useEffect(() => { load(); }, [checklist.id]);

  async function createRun() {
    const { data } = await api.post('/operations/checklist-runs', { checklist_id: checklist.id });
    setRun(data);
    setItems(Array.isArray(data.items_state) ? data.items_state : []);
  }

  async function load() {
    setLoading(true);
    try {
      const { data } = await api.get(`/operations/checklists/${checklist.id}`);
      setItemNotes(data.item_notes || {});
      const r = data.latest_run;
      if (r && !r.completed_at) {
        setRun(r);
        setItems(Array.isArray(r.items_state) ? r.items_state : []);
      } else {
        await createRun();
      }
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    }
    setLoading(false);
  }

  const scheduleSave = useCallback((newItems) => {
    if (!run) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaving(true);
      try {
        await api.put(`/operations/checklist-runs/${run.id}`, { items_state: newItems });
        if (onSummaryRefresh) onSummaryRefresh();
      } catch {}
      setSaving(false);
    }, 600);
  }, [run]);

  function handleQtyChange(idx, val) {
    const parsed = val === '' ? null : parseInt(val);
    const updated = items.map((item, i) => {
      if (i !== idx) return item;
      const missing = parsed !== null && parsed < (item.expected_qty || 0)
        ? (item.expected_qty || 0) - parsed : 0;
      return {
        ...item,
        actual_qty:  parsed,
        missing_qty: missing,
        assigned_to: missing > 0 ? item.assigned_to : null,
        filled_by:   parsed !== null ? (currentUser.id || null) : null,
        filled_at:   parsed !== null ? new Date().toISOString() : null,
        actual_max:  null,   // a typed number replaces a photo count
        photo_parts: [],
      };
    });
    setItems(updated);
    scheduleSave(updated);
  }

  // Phase 203 — an item's count from its photo parts: actual = sum of minimums (חוסרים is
  // calculated from the minimum — Oran), actual_max = sum of maximums when the count is a range.
  function withPhotoParts(item, parts) {
    if (!parts.length) {
      return { ...item, photo_parts: [], actual_max: null, actual_qty: null, missing_qty: 0, assigned_to: null, filled_by: null, filled_at: null };
    }
    const min = parts.reduce((a, p) => a + p.min, 0);
    const max = parts.reduce((a, p) => a + p.max, 0);
    const missing = min < (item.expected_qty || 0) ? (item.expected_qty || 0) - min : 0;
    return {
      ...item, photo_parts: parts, actual_qty: min, actual_max: max > min ? max : null,
      missing_qty: missing, assigned_to: missing > 0 ? item.assigned_to : null,
      filled_by: currentUser.id || null, filled_at: new Date().toISOString(),
    };
  }

  // Confirmed result of one shelf photo → into the items. Photo parts of the same count add up
  // (the same product in the storeroom and at the bar); parts older than PHOTO_SESSION_MS belong
  // to a previous count and are replaced, and that previous number is kept as prev_qty.
  function applyPhotoCount(decisions, result) {
    const now = Date.now();
    // Phase 206: a drink that is not on the list (seen in the photo, or typed for an unidentified
    // bottle) joins an item with the same name, otherwise it is added to the list as a new item.
    const list = [...items];
    const byIndex = new Map();
    for (const d of decisions) {
      let idx = d.item;
      if (d.newName) {
        const name = d.newName.trim();
        idx = list.findIndex(it => (it.name || '').trim().toLowerCase() === name.toLowerCase());
        if (idx < 0) {
          list.push({ name, unit: '', expected_qty: 0, per_column: null, actual_qty: null, missing_qty: 0, assigned_to: null });
          idx = list.length - 1;
        }
      }
      const a = byIndex.get(idx);
      byIndex.set(idx, a ? { ...a, min: a.min + d.min, max: a.max + d.max, detail: [a.detail, d.detail].filter(Boolean).join(' · ') } : d);
    }
    const updated = list.map((item, idx) => {
      const d = byIndex.get(idx);
      if (!d) return item;
      const old = Array.isArray(item.photo_parts) ? item.photo_parts : [];
      const fresh = old.filter(p => now - Date.parse(p.at) < PHOTO_SESSION_MS);
      const base = fresh.length ? item : { ...item, prev_qty: item.actual_qty ?? item.prev_qty ?? null };
      const part = { loc: result.location, min: d.min, max: d.max, detail: d.detail, at: new Date(now).toISOString(), photo_id: result.photo_id || null };
      return withPhotoParts(base, [...fresh, part]);
    });
    setItems(updated);
    scheduleSave(updated);
    closePhotoSummary();
  }

  function removePhotoPart(idx, partIdx) {
    const updated = items.map((item, i) => (i === idx ? withPhotoParts(item, (item.photo_parts || []).filter((_, j) => j !== partIdx)) : item));
    setItems(updated);
    scheduleSave(updated);
  }

  function handleAssign(idx, userId) {
    const updated = items.map((item, i) =>
      i === idx ? { ...item, assigned_to: userId ? parseInt(userId) : null } : item
    );
    setItems(updated);
    scheduleSave(updated);
  }

  function openEdit(idx) {
    setEditingIdx(idx);
    setEditForm({
      name:         items[idx].name || '',
      unit:         items[idx].unit || '',
      expected_qty: String(items[idx].expected_qty ?? ''),
      per_column:   String(items[idx].per_column ?? ''),
    });
    setAddingItem(false);
  }

  function saveEdit() {
    if (!editForm.name.trim()) return;
    const updated = items.map((item, i) => {
      if (i !== editingIdx) return item;
      const newExpected = parseInt(editForm.expected_qty) || 0;
      const missing = item.actual_qty !== null && item.actual_qty < newExpected
        ? newExpected - item.actual_qty : 0;
      const perColumn = parseInt(editForm.per_column);
      return { ...item, name: editForm.name.trim(), unit: editForm.unit.trim(), expected_qty: newExpected, missing_qty: missing,
        per_column: perColumn > 0 ? perColumn : null };
    });
    setItems(updated);
    scheduleSave(updated);
    setEditingIdx(null);
  }

  function confirmAddItem() {
    if (!addForm.name.trim()) return;
    const newItem = {
      name:         addForm.name.trim(),
      unit:         addForm.unit.trim(),
      expected_qty: parseInt(addForm.expected_qty) || 0,
      per_column:   parseInt(addForm.per_column) > 0 ? parseInt(addForm.per_column) : null,
      actual_qty:   null,
      missing_qty:  0,
      assigned_to:  null,
      filled_by:    null,
      filled_at:    null,
    };
    const updated = [...items, newItem];
    setItems(updated);
    scheduleSave(updated);
    setAddForm({ name: '', unit: '', expected_qty: '', per_column: '' });
    setAddingItem(false);
  }

  async function addNote(itemIndex) {
    const text = noteInputs[itemIndex]?.trim();
    if (!text) return;
    setSavingNote(itemIndex);
    try {
      const { data } = await api.post(`/operations/checklists/${checklist.id}/item-notes/${itemIndex}`, { body: text });
      setItemNotes(p => {
        const next = { ...p };
        if (!next[itemIndex]) next[itemIndex] = [];
        next[itemIndex] = [...next[itemIndex], data];
        return next;
      });
      setNoteInputs(p => ({ ...p, [itemIndex]: '' }));
    } catch {}
    setSavingNote(null);
  }

  async function deleteNote(itemIndex, noteIndex) {
    await api.delete(`/operations/checklists/${checklist.id}/item-notes/${itemIndex}/${noteIndex}`).catch(() => {});
    setItemNotes(p => {
      const next = { ...p };
      next[itemIndex] = (next[itemIndex] || []).filter((_, j) => j !== noteIndex);
      return next;
    });
  }

  const filled  = items.filter(i => i.actual_qty !== null).length;
  const missing = items.filter(i => (i.missing_qty || 0) > 0);

  if (loading) return (
    <div className="flex-1 flex items-center justify-center py-16 text-slate-400 text-sm">טוען...</div>
  );

  // The list stays mounted (hidden) under the summary of a photo count.
  return (
    <>
    {photoSummary && (
      <PhotoCountSummary results={photoSummary} onCancel={closePhotoSummary} onSave={applyPhotoCount} />
    )}
    <div className={`flex-1 flex-col overflow-hidden ${photoSummary ? 'hidden' : 'flex'}`} dir="rtl">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-slate-100">
        <button onClick={onBack} className="text-violet-600 font-bold text-sm flex items-center gap-1">
          <span>→</span> חזרה
        </button>
        <p className="font-black text-slate-800 text-base">{checklist.name}</p>
        <div className="w-16" />
      </div>

      <div className="flex-1 overflow-auto">
        {/* Progress bar */}
        <div className="px-4 py-2 bg-violet-50 border-b border-violet-100">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs text-violet-700 font-semibold">מילוי: {filled}/{items.length}</p>
            {saving && <p className="text-xs text-slate-400">שומר...</p>}
          </div>
          <div className="h-1.5 bg-violet-100 rounded-full overflow-hidden">
            <div className="h-full bg-violet-500 rounded-full transition-all"
              style={{ width: items.length ? `${(filled / items.length) * 100}%` : '0%' }} />
          </div>
        </div>

        {/* Phase 203 — count by photo */}
        {run && checklist.kind === 'drinks' && <PhotoCountCard run={run} onResult={r => { photoBatch.current.push(r); }} onDone={showPhotoSummary} />}

        {/* Items */}
        <div className="divide-y divide-slate-100 mt-3 border-t border-slate-100">
          {items.map((item, idx) => {
            const isMissing = (item.missing_qty || 0) > 0;
            const isEditing = editingIdx === idx;
            const filledByName = item.filled_by
              ? (users.find(u => u.id === item.filled_by)?.display_name || currentUser.display_name || '')
              : '';

            return (
              <div key={idx} className={`px-4 py-3 ${isMissing ? 'bg-red-50' : 'bg-white'}`}>
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                        placeholder="שם פריט" className={`flex-1 ${inputCls}`} />
                      <input value={editForm.unit} onChange={e => setEditForm(f => ({ ...f, unit: e.target.value }))}
                        placeholder="יחידה" className={`w-20 ${inputCls}`} />
                      <input type="number" min="0" value={editForm.expected_qty}
                        onChange={e => setEditForm(f => ({ ...f, expected_qty: e.target.value }))}
                        placeholder="כמות" className={`w-16 ${inputCls} text-center`} />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-500">
                      כמה בטור מלא (לספירה בצילום):
                      <input type="number" min="1" value={editForm.per_column}
                        onChange={e => setEditForm(f => ({ ...f, per_column: e.target.value }))}
                        placeholder="4" className={`w-16 ${inputCls} text-center`} />
                    </label>
                    <div className="flex gap-2">
                      <button onClick={saveEdit}
                        className="flex-1 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-bold">שמור</button>
                      <button onClick={() => setEditingIdx(null)}
                        className="flex-1 py-1.5 rounded-lg border border-slate-200 text-slate-500 text-xs font-bold">ביטול</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-3 mb-1">
                      <div className="flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-bold text-slate-800">{item.name}</p>
                          {item.unit && <span className="text-xs text-slate-400">{item.unit}</span>}
                          <button onClick={() => openEdit(idx)}
                            className="text-slate-300 hover:text-violet-500 transition text-xs px-1">✏️</button>
                        </div>
                        <p className="text-xs text-slate-400">צפוי: {item.expected_qty || 0}</p>
                        {item.actual_max > item.actual_qty && (
                          <p className="text-xs font-bold text-amber-700">הערכה: {item.actual_qty} עד {item.actual_max}</p>
                        )}
                        {item.actual_qty !== null && (filledByName || item.filled_at) && (
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {filledByName}{filledByName && item.filled_at ? ' · ' : ''}{fmtFilledAt(item.filled_at)}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <label className="text-xs text-slate-500">בפועל:</label>
                        <input type="number" min="0" value={item.actual_qty ?? ''}
                          onChange={e => handleQtyChange(idx, e.target.value)}
                          className={`w-16 border rounded-lg px-2 py-1 text-sm text-center font-bold focus:outline-none focus:ring-2 ${
                            isMissing
                              ? 'border-red-300 text-red-700 focus:ring-red-200'
                              : 'border-slate-200 text-slate-800 focus:ring-violet-200'
                          }`} />
                      </div>
                    </div>

                    {(item.photo_parts || []).length > 0 && (
                      <div className="mt-1 space-y-0.5">
                        {item.photo_parts.map((p, j) => (
                          <div key={j} className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span className="flex-1">
                              {locationLabel(p.loc)}: {p.min === p.max ? p.min : `${p.min} עד ${p.max}`}{p.detail ? ` — ${p.detail}` : ''}
                            </span>
                            <button aria-label="הסר את הספירה הזו" onClick={() => removePhotoPart(idx, j)}
                              className="text-slate-300 hover:text-red-500 text-base leading-none px-2 py-1">×</button>
                          </div>
                        ))}
                      </div>
                    )}

                    {isMissing && (
                      <div className="flex items-center gap-2 mt-2 pr-1">
                        <span className="text-xs font-bold text-red-600">חסרים {item.missing_qty}</span>
                        <span className="text-xs text-slate-400">—</span>
                        <select value={item.assigned_to ?? ''} onChange={e => handleAssign(idx, e.target.value)}
                          className="flex-1 text-xs border border-red-200 rounded-lg px-2 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-red-200 text-slate-700">
                          <option value="">הקצה לאחראי...</option>
                          {users.map(u => (
                            <option key={u.id} value={u.id}>{u.display_name || u.id}</option>
                          ))}
                        </select>
                        {item.assigned_to && (
                          <span className="text-xs bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded-full whitespace-nowrap">
                            {users.find(u => u.id === item.assigned_to)?.display_name || '?'}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Notes */}
                    <div className="mt-2">
                      <button
                        onClick={() => setExpandedNotes(p => ({ ...p, [idx]: !p[idx] }))}
                        className="text-[11px] text-violet-500 hover:text-violet-700 font-semibold transition">
                        {(itemNotes[idx]?.length || 0) > 0
                          ? `הערות (${itemNotes[idx].length}) ${expandedNotes[idx] ? '▲' : '▼'}`
                          : '+ הערה'}
                      </button>
                      {expandedNotes[idx] && (
                        <div className="mt-1.5 space-y-1.5">
                          {(itemNotes[idx] || []).map((n, j) => (
                            <div key={j} className="flex items-start gap-2 bg-violet-50 rounded-lg px-2.5 py-1.5">
                              <div className="flex-1">
                                <p className="text-xs text-slate-800">{n.text}</p>
                                <p className="text-[10px] text-slate-400 mt-0.5">{n.author} · {fmtFilledAt(n.created_at)}</p>
                              </div>
                              <button onClick={() => deleteNote(idx, j)}
                                className="text-slate-300 hover:text-red-500 text-sm leading-none transition flex-shrink-0 mt-0.5">×</button>
                            </div>
                          ))}
                          <div className="flex gap-1.5">
                            <input
                              value={noteInputs[idx] || ''}
                              onChange={e => setNoteInputs(p => ({ ...p, [idx]: e.target.value }))}
                              onKeyDown={e => e.key === 'Enter' && addNote(idx)}
                              placeholder="כתוב הערה..."
                              className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-violet-400"
                            />
                            <button
                              onClick={() => addNote(idx)}
                              disabled={savingNote === idx || !noteInputs[idx]?.trim()}
                              className="text-xs px-2.5 py-1.5 rounded-lg font-bold text-white disabled:opacity-40 transition"
                              style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                              שמור
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Add item */}
        <div className="px-4 py-3 border-t border-slate-100">
          {addingItem ? (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input autoFocus value={addForm.name} onChange={e => setAddForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="שם פריט" className={`flex-1 ${inputCls}`} />
                <input value={addForm.unit} onChange={e => setAddForm(f => ({ ...f, unit: e.target.value }))}
                  placeholder="יחידה" className={`w-20 ${inputCls}`} />
                <input type="number" min="0" value={addForm.expected_qty}
                  onChange={e => setAddForm(f => ({ ...f, expected_qty: e.target.value }))}
                  placeholder="כמות" className={`w-16 ${inputCls} text-center`} />
              </div>
              <div className="flex gap-2">
                <button onClick={confirmAddItem}
                  className="flex-1 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-bold">הוסף</button>
                <button onClick={() => { setAddingItem(false); setAddForm({ name: '', unit: '', expected_qty: '', per_column: '' }); }}
                  className="flex-1 py-1.5 rounded-lg border border-slate-200 text-slate-500 text-xs font-bold">ביטול</button>
              </div>
            </div>
          ) : (
            <button onClick={() => { setAddingItem(true); setEditingIdx(null); }}
              className="w-full py-2 rounded-xl border-2 border-dashed border-violet-200 text-violet-600 text-xs font-bold hover:border-violet-400 hover:bg-violet-50 transition">
              + הוסף פריט
            </button>
          )}
        </div>

        {/* Missing summary */}
        {missing.length > 0 && (
          <div className="mx-4 mb-3 p-3 bg-red-50 border border-red-200 rounded-xl">
            <p className="text-xs font-black text-red-700 mb-1">סיכום חוסרים ({missing.length})</p>
            {missing.map((item, i) => {
              const assignee = users.find(u => u.id === item.assigned_to);
              return (
                <p key={i} className="text-xs text-red-600">
                  {item.name}: חסרים {item.missing_qty}
                  {assignee ? ` — ${assignee.display_name}` : ' — לא הוקצה'}
                </p>
              );
            })}
          </div>
        )}
      </div>
    </div>
    </>
  );
}
