import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../api';
import { canSeeSupplierDeals, fmtDealAmount } from '../utils/supplierDeals';

// סידור עבודה (Phase 144; named workers — Phase 149) — inside the event's production card.
// The manager writes what he needs in free text → the assistant proposes the shifts (role, hours,
// how many) and flags what doesn't add up → the plan is shown (who gets a message in which wave +
// the message text) → only "אשר ושלח" sends. Then the board shows who took which shift.
// Waves and replies run on the server (services/shiftService.js).

const STATUS = {
  sent:      { label: 'נשלח, מחכה',   cls: 'bg-slate-100 text-slate-600' },
  accepted:  { label: 'שובץ',          cls: 'bg-emerald-100 text-emerald-700' },
  declined:  { label: 'לא מתאים לו',   cls: 'bg-rose-50 text-rose-600' },
  closed:    { label: 'התמלא, עודכן',  cls: 'bg-slate-100 text-slate-400' },
  cancelled: { label: 'ביטל',          cls: 'bg-red-100 text-red-700' },
};
const RANK_CLS = { A: 'bg-emerald-100 text-emerald-700', B: 'bg-amber-100 text-amber-700', C: 'bg-slate-100 text-slate-600', X: 'bg-rose-100 text-rose-600' };
const errText = (e, f) => e?.response?.data?.error || f;
const fmtLeft = ms => {
  if (ms <= 0) return 'עכשיו';
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return h ? `${h}:${String(m).padStart(2, '0')} שע'` : `${m} דק'`;
};
const myRoles = () => { try { const u = JSON.parse(localStorage.getItem('crm_user') || '{}'); return u.roles?.length ? u.roles : [u.role]; } catch { return []; } };
export const canUseShifts = () => myRoles().some(r => ['admin', 'manager', 'production'].includes(r));

export default function ShiftSchedule({ leadId, onSuppliersChanged }) {
  const money = canSeeSupplierDeals();
  const [board, setBoard]       = useState(null);
  const [editing, setEditing]   = useState(false);
  const [text, setText]         = useState('');
  const [draft, setDraft]       = useState(null);   // { slots, warnings, questions, summary }
  const [plan, setPlan]         = useState(null);
  const [busy, setBusy]         = useState(false);
  const [err, setErr]           = useState('');
  const [done, setDone]         = useState('');
  const [showPeople, setShowPeople] = useState(false);
  const [assignFor, setAssignFor] = useState(null); // slot id
  const [cancelFor, setCancelFor] = useState(null); // offer id
  const [cats, setCats]         = useState([]);
  const [picks, setPicks]       = useState([]);   // Phase 149: names the assistant is not sure about
  const [allSup, setAllSup]     = useState([]);   // suppliers, for adding a name to a row by hand
  const [addNameFor, setAddNameFor] = useState(null); // draft row index
  const [, setTick]             = useState(0);
  const planTimer = useRef(null);

  const load = useCallback(() => api.get(`/shifts/lead/${leadId}`).then(r => setBoard(r.data)).catch(() => {}), [leadId]);
  useEffect(() => { load(); const t = setInterval(load, 30000); const k = setInterval(() => setTick(n => n + 1), 60000); return () => { clearInterval(t); clearInterval(k); }; }, [load]);
  useEffect(() => { api.get('/suppliers/categories').then(r => setCats((r.data || []).map(c => c.name))).catch(() => {}); }, []);

  const hasSlots = board?.slots?.length > 0;
  const round = board?.round;
  const active = round?.status === 'active';

  function startEdit() {
    setEditing(true); setErr(''); setDone(''); setText(''); setPicks([]); setAddNameFor(null);
    const held = id => (board.offers || []).filter(o => o.reserved_slot_id === id && o.status === 'sent').map(o => ({ id: o.supplier_id, name: o.name }));
    setDraft(hasSlots ? { slots: board.slots.map(s => ({ id: s.id, role: s.role, start_time: s.start_time, end_time: s.end_time, needed: s.needed, filled: s.filled, people: held(s.id) })), warnings: [], questions: [] } : null);
    setPlan(null);
    api.get('/suppliers').then(r => setAllSup((r.data || []).filter(x => x.phone))).catch(() => {});
  }

  async function understand() {
    if (!text.trim()) { setErr('כתוב מה צריך'); return; }
    setBusy(true); setErr('');
    try {
      const r = await api.post(`/shifts/lead/${leadId}/parse`, { text, current: draft?.slots || board?.slots || [] });
      // keep the ids of shifts that already exist (same role + hours) so they are updated, not replaced
      const existing = board?.slots || [];
      const slots = r.data.slots.map(s => {
        const ex = existing.find(e => e.role === s.role && e.start_time === s.start_time && e.end_time === s.end_time);
        return ex ? { ...s, id: ex.id, filled: ex.filled } : s;
      });
      setPicks(r.data.picks || []);
      setDraft({ slots, warnings: r.data.warnings || [], questions: r.data.questions || [], summary: r.data.summary });
      setPlan(r.data.plan);
      setText('');
    } catch (e) { setErr(errText(e, 'לא הצלחתי להבין, נסה לנסח שוב')); }
    finally { setBusy(false); }
  }

  function refreshPlan(slots) {
    clearTimeout(planTimer.current);
    planTimer.current = setTimeout(() => {
      api.post(`/shifts/lead/${leadId}/plan`, { slots }).then(r => setPlan(r.data)).catch(() => {});
    }, 400);
  }
  function editSlot(i, patch) {
    setDraft(d => { const slots = d.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)); refreshPlan(slots); return { ...d, slots }; });
  }
  function removeSlot(i) {
    setPicks(ps => ps.filter(p => p.slot !== i).map(p => (p.slot > i ? { ...p, slot: p.slot - 1 } : p)));
    setDraft(d => { const slots = d.slots.filter((_, j) => j !== i); refreshPlan(slots); return { ...d, slots }; });
  }
  // Phase 149: named workers on a row
  function addPerson(i, person) {
    setDraft(d => {
      const slots = d.slots.map((s, j) => {
        if (j !== i || (s.people || []).some(p => p.id === person.id)) return s;
        const people = [...(s.people || []), { id: person.id, name: person.name }];
        return { ...s, people, needed: Math.max(Number(s.needed) || 0, people.length) };
      });
      refreshPlan(slots); return { ...d, slots };
    });
  }
  function removePerson(i, id) {
    setDraft(d => { const slots = d.slots.map((s, j) => (j === i ? { ...s, people: (s.people || []).filter(p => p.id !== id) } : s)); refreshPlan(slots); return { ...d, slots }; });
  }
  function addSlot() {
    setDraft(d => { const slots = [...(d?.slots || []), { role: cats.includes('מלצרים') ? 'מלצרים' : cats[0] || '', start_time: '17:00', end_time: '00:00', needed: 1 }]; refreshPlan(slots); return { ...(d || { warnings: [], questions: [] }), slots }; });
  }

  async function approve() {
    setBusy(true); setErr('');
    try {
      const r = await api.post(`/shifts/lead/${leadId}/approve`, { slots: draft.slots });
      setEditing(false); setDraft(null); setPlan(null); setPicks([]);
      setDone(r.data.sent ? `נשלח ל-${r.data.sent} עובדים` : 'נשמר. אין כרגע למי לשלוח בדרגה הזו');
      await load();
    } catch (e) { setErr(errText(e, 'השמירה נכשלה')); }
    finally { setBusy(false); }
  }
  async function stop() {
    if (!window.confirm('לעצור את השליחה לגלים הבאים? מה שכבר נשלח נשאר בתוקף.')) return;
    await api.post(`/shifts/lead/${leadId}/stop`).catch(() => {});
    load();
  }
  async function assign(slotId, supplierId) {
    setErr('');
    try { await api.post(`/shifts/lead/${leadId}/assign`, { slotId, supplierId }); setAssignFor(null); await load(); onSuppliersChanged?.(); }
    catch (e) { setErr(errText(e, 'השיבוץ נכשל')); }
  }
  async function releaseHold(o) {
    if (!window.confirm(`${o.name} עוד לא ענה/תה. לשחרר את המקום ששמור לו/ה ולשלוח לשאר העובדים?`)) return;
    setErr('');
    try { await api.post(`/shifts/offers/${o.id}/release`); await load(); }
    catch (e) { setErr(errText(e, 'השחרור נכשל')); }
  }
  async function cancelOffer(id) {
    setErr('');
    try { await api.post(`/shifts/offers/${id}/cancel`); setCancelFor(null); await load(); onSuppliersChanged?.(); }
    catch (e) { setErr(errText(e, 'הביטול נכשל')); }
  }

  const statusLine = useMemo(() => {
    if (!round) return null;
    if (round.status === 'stopped') return 'השליחה נעצרה';
    if (round.status === 'done') return 'האירוע עבר';
    const open = (board?.slots || []).some(s => s.filled < s.needed);
    if (!open) return 'הכול מאויש ✓';
    const waves = { A: 'גל A נשלח', B: 'גלים A+B נשלחו', C: 'נשלח לכולם' };
    let s = waves[round.wave] || '';
    if (round.next_wave_at && round.wave !== 'C') {
      const next = round.wave === 'A' ? 'B' : 'C';
      s += ` · ${next} בעוד ${fmtLeft(new Date(round.next_wave_at) - Date.now())}`;
    }
    return s;
  }, [round, board]);

  if (!board) return null;

  const offers = board.offers || [];
  const accepted = slotId => offers.filter(o => o.slot_id === slotId && o.status === 'accepted');
  const waiting = role => offers.filter(o => o.role === role && o.status === 'sent' && !o.reserved_slot_id).length;
  const roles = [...new Set((board.slots || []).map(s => s.role))];

  return (
    <div>
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="flex items-center gap-2">
          {money && board.cost > 0 && <span className="text-xs font-bold text-slate-500">עלות צוות: {fmtDealAmount(board.cost)}</span>}
        </div>
        <h3 className="text-base font-black text-slate-700">סידור עבודה</h3>
      </div>
      <div className="bg-violet-50/30 rounded-2xl p-3 space-y-3" dir="rtl">

        {statusLine && (
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold text-violet-700 bg-violet-100 rounded-full px-2.5 py-1">{statusLine}</span>
            {active && <button onClick={stop} className="text-xs font-bold text-slate-400 hover:text-rose-600">עצור שליחה</button>}
          </div>
        )}

        {/* Board */}
        {hasSlots && (
          <div className="space-y-1.5">
            {board.slots.map(s => {
              const acc = accepted(s.id);
              const full = s.filled >= s.needed;
              const pool = (board.pools?.[s.role] || []).filter(p => p.rank !== 'X' && !offers.some(o => o.supplier_id === p.id && o.status === 'accepted'));
              return (
                <div key={s.id} className="bg-white border border-violet-100 rounded-xl px-3 py-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black text-slate-700 w-16 shrink-0">{s.role}</span>
                    <span className="text-sm text-slate-500 shrink-0" dir="ltr">{s.start_time}–{s.end_time}</span>
                    <span className={`text-sm font-black shrink-0 ${full ? 'text-emerald-600' : s.filled ? 'text-amber-600' : 'text-rose-600'}`}>{s.filled}/{s.needed}</span>
                    <div className="flex flex-wrap items-center gap-1 w-full order-last empty:hidden">
                      {acc.map(o => (
                        <button key={o.id} onClick={() => setCancelFor(cancelFor === o.id ? null : o.id)}
                          className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {o.name}{o.confirmed_at ? ' ✓' : ''}{o.manual ? ' ·ידני' : ''}
                        </button>
                      ))}
                      {offers.filter(o => o.reserved_slot_id === s.id && o.status === 'sent').map(o => (
                        <button key={o.id} title="הודעה אישית נשלחה, המקום שמור עד שיענה. לחיצה משחררת את המקום" onClick={() => releaseHold(o)}
                          className="text-xs font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 whitespace-nowrap">{o.name} ⏳</button>
                      ))}
                      {!full && waiting(s.role) > 0 && <span className="text-xs text-slate-400">נשלח ל-{waiting(s.role)}, מחכה</span>}
                    </div>
                    {!full && <button onClick={() => setAssignFor(assignFor === s.id ? null : s.id)} className="text-xs font-bold text-violet-600 hover:text-violet-800 shrink-0 mr-auto">+ שבץ ידנית</button>}
                  </div>
                  {acc.some(o => o.id === cancelFor) && (
                    <div className="mt-2 flex items-center gap-2 bg-rose-50 rounded-lg px-2 py-1.5">
                      <span className="text-xs text-rose-700 flex-1">לבטל את {acc.find(o => o.id === cancelFor)?.name}? הוא יקבל הודעה והמשמרת תישלח מחדש</span>
                      <button onClick={() => cancelOffer(cancelFor)} className="text-xs font-bold text-white bg-rose-600 rounded-lg px-2 py-1">בטל שיבוץ</button>
                      <button onClick={() => setCancelFor(null)} className="text-xs font-bold text-slate-500">לא</button>
                    </div>
                  )}
                  {assignFor === s.id && (
                    <div className="mt-2">
                      {pool.length ? (
                        <select defaultValue="" onChange={e => e.target.value && assign(s.id, Number(e.target.value))}
                          className="w-full text-sm border border-slate-200 rounded-lg px-2 py-1.5 bg-white">
                          <option value="">בחר {s.role}…</option>
                          {pool.map(p => <option key={p.id} value={p.id}>{p.name} ({p.rank})</option>)}
                        </select>
                      ) : <p className="text-xs text-slate-400">אין ספקים פנויים בקטגוריה {s.role}</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Who got a message */}
        {offers.length > 0 && (
          <div>
            <button onClick={() => setShowPeople(v => !v)} className="text-xs font-bold text-slate-500 hover:text-violet-700">
              {showPeople ? '▾' : '◂'} מי קיבל הודעה ({offers.length})
            </button>
            {showPeople && (
              <div className="mt-2 space-y-2">
                {roles.map(role => (
                  <div key={role}>
                    <div className="text-[11px] font-bold text-slate-400 mb-1">{role}</div>
                    <div className="space-y-1">
                      {offers.filter(o => o.role === role).map(o => (
                        <div key={o.id} className="flex items-center gap-2 text-xs bg-white rounded-lg px-2 py-1 border border-slate-100">
                          <span className={`font-bold px-1.5 rounded ${RANK_CLS[o.rank] || ''}`}>{o.rank}</span>
                          <span className="font-bold text-slate-700 truncate">{o.name}</span>
                          {o.last_reply && <span className="text-slate-500 italic truncate flex-1">"{o.last_reply}"</span>}
                          <span className={`mr-auto shrink-0 font-bold px-2 py-0.5 rounded-full ${STATUS[o.status]?.cls || ''}`}>{STATUS[o.status]?.label || o.status}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {done && <p className="text-sm font-bold text-emerald-700">{done}</p>}

        {!editing && (
          <button onClick={startEdit} className="text-sm font-bold text-violet-700 bg-white border border-violet-200 hover:border-violet-400 rounded-xl px-3 py-2 w-full">
            ✨ {hasSlots ? 'ערוך / הוסף משמרות' : 'בנה סידור עבודה'}
          </button>
        )}

        {/* Assistant + editor + plan */}
        {editing && (
          <div className="bg-white border border-violet-200 rounded-xl p-3 space-y-3">
            <div className="flex gap-2 items-end">
              <textarea value={text} onChange={e => { setText(e.target.value); setErr(''); }} rows={3}
                placeholder="לדוגמה: 5 מלצרים מ-15 עד 22 ועוד 3 מ-17 עד 00. ברמנים: 2 מ-17 עד 00 ואחד מ-19 עד 00"
                className="flex-1 min-w-0 text-base border border-slate-200 rounded-xl px-3 py-2 resize-none focus:outline-none focus:border-violet-400" />
              <button onClick={understand} disabled={busy}
                className="shrink-0 text-sm font-bold text-white rounded-xl px-3 py-2 disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>{busy ? '...' : draft ? 'תקן' : 'הבן'}</button>
            </div>

            {draft?.warnings?.map((w, i) => (
              <div key={`w${i}`} className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">⚠️ {w}</div>
            ))}
            {draft?.questions?.map((q, i) => (
              <div key={`q${i}`} className="text-sm text-violet-800 bg-violet-50 border border-violet-200 rounded-lg px-3 py-2">❓ {q}</div>
            ))}

            {picks.map((pk, i) => (
              <div key={`p${i}`} className="text-sm bg-violet-50 border border-violet-200 rounded-lg px-3 py-2 space-y-1.5">
                <div className="text-violet-800 font-bold">
                  {pk.kind === 'ambiguous'
                    ? `יש כמה "${pk.name}" ב${pk.role}. למי התכוונת?`
                    : `לא מצאתי "${pk.name}" ב${pk.role}, אבל מצאתי בספקים. זה מי שהתכוונת?`}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {pk.options.map(o => (
                    <button key={o.id} disabled={o.noPhone} title={o.noPhone ? 'אין טלפון בכרטיס הספק' : ''}
                      onClick={() => { addPerson(pk.slot, o); setPicks(ps => ps.filter((_, j) => j !== i)); }}
                      className="text-sm font-bold bg-white border border-violet-300 text-violet-700 rounded-lg px-2.5 py-1 disabled:opacity-40">
                      {o.name}{pk.kind === 'other' || o.category !== pk.role ? ` · ${o.category}` : ''}{o.rank ? ` (${o.rank === 'X' ? 'לא רלוונטי' : o.rank})` : ''}
                    </button>
                  ))}
                  <button onClick={() => setPicks(ps => ps.filter((_, j) => j !== i))} className="text-sm font-bold text-slate-500 px-2 py-1">אף אחד מהם</button>
                </div>
              </div>
            ))}

            {draft && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-500">המשמרות: תפקיד, שעות, כמה אנשים (אפשר לתקן ידנית)</div>
                {draft.slots.map((s, i) => (
                  <div key={i}>
                  <div className="flex items-center gap-1">
                    <select value={s.role} disabled={s.filled > 0} onChange={e => editSlot(i, { role: e.target.value })}
                      className="flex-1 min-w-0 text-sm border border-slate-200 rounded-lg px-1 py-1 bg-white">
                      {[...new Set([s.role, ...cats])].filter(Boolean).map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input value={s.start_time} disabled={s.filled > 0} onChange={e => editSlot(i, { start_time: e.target.value })} dir="ltr"
                      className="w-14 text-sm text-center border border-slate-200 rounded-lg px-0.5 py-1" />
                    <span className="text-slate-400">–</span>
                    <input value={s.end_time} disabled={s.filled > 0} onChange={e => editSlot(i, { end_time: e.target.value })} dir="ltr"
                      className="w-14 text-sm text-center border border-slate-200 rounded-lg px-0.5 py-1" />
                    <input type="number" min={Math.max(1, s.filled || 0)} value={s.needed} onChange={e => editSlot(i, { needed: e.target.value })}
                      className="w-11 text-sm text-center border border-slate-200 rounded-lg px-0.5 py-1" />
                    {s.filled > 0 && <span className="text-xs text-slate-400">({s.filled} שובצו)</span>}
                    {!s.filled && <button onClick={() => removeSlot(i)} className="text-slate-300 hover:text-rose-500 font-black px-1">×</button>}
                  </div>
                  <div className="flex items-center gap-1 flex-wrap mt-1 mb-1.5 pr-1">
                    {(s.people || []).map(p => (
                      <span key={p.id} className="text-xs font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 border border-violet-200">
                        {p.name} <button onClick={() => removePerson(i, p.id)} className="opacity-60 hover:opacity-100 font-black">×</button>
                      </span>
                    ))}
                    {addNameFor === i ? (
                      <select autoFocus defaultValue="" onBlur={() => setAddNameFor(null)}
                        onChange={e => { const su = allSup.find(x => x.id === Number(e.target.value)); if (su) addPerson(i, su); setAddNameFor(null); }}
                        className="text-xs border border-slate-200 rounded-lg px-1.5 py-1 bg-white max-w-[200px]">
                        <option value="">בחר מהספקים…</option>
                        {allSup.filter(x => x.category === s.role).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                        {allSup.some(x => x.category !== s.role) && <option disabled>── קטגוריות אחרות ──</option>}
                        {allSup.filter(x => x.category !== s.role).map(x => <option key={x.id} value={x.id}>{x.name} · {x.category}</option>)}
                      </select>
                    ) : (
                      <button onClick={() => setAddNameFor(i)} className="text-[11px] font-bold text-violet-600">+ עובד מסוים</button>
                    )}
                  </div>
                  </div>
                ))}
                <button onClick={addSlot} className="text-xs font-bold text-violet-600">+ שורה</button>
              </div>
            )}
            {!draft && <button onClick={addSlot} className="text-xs font-bold text-violet-600">או הוסף משמרת ידנית</button>}

            {draft?.slots?.length > 0 && plan && (
              <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                <div className="text-sm font-black text-slate-700">מה אני הולך לעשות:</div>
                <ol className="text-sm text-slate-600 space-y-1 list-decimal pr-4">
                  {(plan.personal || []).some(p => !p.already) && (
                    <li>
                      <b>הודעה אישית מיד, והמקום נשמר להם:</b>{' '}
                      {plan.personal.filter(p => !p.already).map(p => `${p.name} (${p.role}${p.category !== p.role ? `, רשום ב${p.category}` : ''}, ${p.start_time}–${p.end_time})`).join(' · ')}.
                      {' '}אם מישהו מהם עונה "לא", תקבל התראה והמקום נפתח לשאר לפי הדירוג. אם הוא לא עונה, המקום נשאר שמור ואתה מקבל תזכורת אחרי 5 שעות, ואז שוב בהפרשים שמתקצרים, עד שתשחרר את המקום או שיענה.
                    </li>
                  )}
                  {plan.roundActive ? (
                    <li>השליחה כבר פעילה (שלב {plan.currentWave}). משמרות חדשות יישלחו מיד לכל מי שכבר הגיע תורו.</li>
                  ) : (
                    <>
                      {plan.perRole.map(r => (
                        r.named >= r.needed ? (
                        <li key={r.role}>{r.role}: כל המקומות שמורים לעובדים שביקשת. לא נשלח לאחרים, אלא אם אחד מהם יענה "לא".</li>
                        ) : (
                        <li key={r.role}>
                          {r.role} ({r.named ? `${r.needed - r.named} מקומות פתוחים מתוך ${r.needed}` : `צריך ${r.needed}`}): עכשיו ל-{r.A} בדרגה A
                          {', '}אחרי {plan.waveGaps.A} שעות ל-{r.B} בדרגה B
                          {', '}אחרי עוד {plan.waveGaps.B} שעות ל-{r.C} בדרגה C
                          {r.unranked ? ` (מתוכם ${r.unranked} בלי דרגה)` : ''}
                          {r.X ? `. ${r.X} מסומנים "לא רלוונטי" ולא יקבלו` : ''}
                          {r.A + r.B + r.C === 0 ? ' ⚠️ אין אף ספק בקטגוריה הזו' : ''}
                        </li>
                        )
                      ))}
                      <li>גל עובר הלאה רק אם עוד יש מקום, ולא בלילה (22:00–08:00 מחכה לבוקר).</li>
                    </>
                  )}
                  <li>מי שלוחץ ראשון מקבל. כשתפקיד מתמלא, כל מי שעוד לא ענה מקבל "התמלא, תודה".</li>
                  <li>מי ששובץ נכנס לספקים של האירוע{money ? ' עם הסכום לפי שעות × שכר' : ''}, ומקבל תזכורת יום לפני.</li>
                </ol>
                {plan.sample && (
                  <div>
                    <div className="text-xs font-bold text-slate-400 mb-1">ההודעה (דוגמה):</div>
                    <div className="text-sm bg-white border border-slate-200 rounded-lg p-2 whitespace-pre-line">{plan.sample}</div>
                  </div>
                )}
              </div>
            )}

            {err && <p className="text-sm text-rose-600">{err}</p>}
            <div className="flex gap-2">
              {draft?.slots?.length > 0 && (
                <button onClick={approve} disabled={busy}
                  className="text-sm font-bold text-white rounded-xl px-4 py-2 disabled:opacity-50 bg-emerald-600 hover:bg-emerald-700">
                  {busy ? '...' : 'אשר ושלח'}
                </button>
              )}
              <button onClick={() => { setEditing(false); setDraft(null); setPlan(null); setErr(''); }}
                className="text-sm font-bold text-slate-500 border border-slate-200 rounded-xl px-3 py-2">ביטול</button>
            </div>
          </div>
        )}
        {!editing && err && <p className="text-sm text-rose-600">{err}</p>}
      </div>
    </div>
  );
}
