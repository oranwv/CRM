// Phase 182 — the assistant under the employment contract (עובדים → הצג חוזה). Same behaviour as the
// customer contracts' assistant (ContractAssistant.jsx): the manager asks for a clause to be added,
// reworded or removed; the assistant answers with a proposal — the exact text and where it goes — and
// nothing changes until "אשר ובצע". "חזור לפני השינוי" puts the contract back as it was before the
// assistant's last change; a change made by hand in between clears it (manualEdits), so going back can
// never throw away the manager's own edit.
import { useEffect, useRef, useState } from 'react';
import api from '../api';
import useVoiceToText from '../hooks/useVoiceToText';

const KIND = {
  add:     { label: 'הוספה',      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  replace: { label: 'שינוי נוסח', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  delete:  { label: 'מחיקה',      cls: 'bg-red-50 text-red-600 border-red-200' },
};
const REVIEW_TEXT = 'בדוק אם יש בחוזה סעיפים שלא מסתדרים אחד עם השני, ותציע מה להוריד או לשנות.';

export default function EmploymentContractAssistant({ employeeId, onContract, manualEdits = 0 }) {
  const [messages, setMessages] = useState([]);   // { role: 'user'|'assistant'|'system', content }
  const [pending, setPending]   = useState(null); // { ops, items, notes }
  const [input, setInput]       = useState('');
  const [busy, setBusy]         = useState(false);
  const [open, setOpen]         = useState(false);
  const [undo, setUndo]         = useState([]);   // edits maps from before each applied proposal
  const scrollRef = useRef(null);
  const inputRef  = useRef(null);

  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }, [messages, pending, busy, open]);
  useEffect(() => { setUndo([]); }, [manualEdits]); // eslint-disable-line react-hooks/set-state-in-effect

  const say = (role, content) => setMessages(m => [...m, { role, content }]);
  const voice = useVoiceToText(text => { setInput(v => (v ? v + ' ' : '') + text); setOpen(true); inputRef.current?.focus(); });

  async function send(review) {
    const text = review === true ? REVIEW_TEXT : input.trim();
    if (!text || busy) return;
    const history = messages.filter(m => m.role !== 'system');
    say('user', text); setInput(''); setPending(null); setBusy(true); setOpen(true);
    try {
      const { data } = await api.post(`/employees/${employeeId}/contract-assistant`, { message: text, history });
      say('assistant', data.reply);
      if (data.ops?.length) setPending({ ops: data.ops, items: data.items, notes: data.notes });
      else if (data.notes?.length) say('system', data.notes.join('\n'));
    } catch (err) { say('system', err.response?.data?.error || 'העוזר לא זמין כרגע.'); }
    finally { setBusy(false); }
  }

  async function apply() {
    if (!pending || busy) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/employees/${employeeId}/contract-ops`, { ops: pending.ops });
      setUndo(u => [...u, data.before]);
      onContract(data.contract);
      setPending(null);
      say('system', 'בוצע. השינוי מופיע בחוזה, מסומן בצהוב, ואפשר להמשיך לערוך אותו ביד.');
      setOpen(false);
    } catch (err) { say('system', err.response?.data?.error || 'הביצוע נכשל, החוזה לא השתנה.'); }
    finally { setBusy(false); }
  }

  async function goBack() {
    if (!undo.length || busy) return;
    setBusy(true);
    try {
      const { data } = await api.put(`/employees/${employeeId}/contract-edits`, { edits: undo[undo.length - 1] });
      setUndo(u => u.slice(0, -1));
      onContract(data);
      say('system', 'החוזה חזר למצב שלפני השינוי האחרון של העוזר.');
    } catch (err) { say('system', err.response?.data?.error || 'השחזור נכשל.'); }
    finally { setBusy(false); }
  }

  const hasThread = messages.length > 0 || !!pending;
  return (
    <div className="rounded-2xl border border-violet-200 bg-white p-3" dir="rtl">
      <div className="text-sm font-black text-slate-900 pb-2">✦ עוזר החוזה</div>
      {hasThread && open && (
        <div ref={scrollRef} className="max-h-80 overflow-y-auto flex flex-col gap-2 pb-2">
          {messages.map((m, i) => (
            <p key={i} className={`text-sm whitespace-pre-wrap break-words rounded-xl px-3 py-2 ${m.role === 'user' ? 'bg-violet-600 text-white self-start' : m.role === 'assistant' ? 'bg-slate-100 text-slate-900 self-end' : 'text-slate-600 text-center'}`}>{m.content}</p>
          ))}
          {pending && (
            <div className="rounded-xl border border-violet-200 p-2.5 flex flex-col gap-2">
              <p className="text-sm font-black text-slate-900">ההצעה. שום דבר לא משתנה עד שתאשר:</p>
              {pending.items.map((it, i) => {
                const k = KIND[it.kind] || KIND.replace;
                return (
                  <div key={i} className="flex flex-col gap-1">
                    <div className="flex items-start gap-1.5 flex-wrap">
                      <span className={`text-xs font-bold px-1.5 py-0.5 rounded-full border ${k.cls}`}>{k.label}</span>
                      <span className="text-sm font-bold text-slate-700 flex-1 min-w-0">{it.where}</span>
                      {pending.items.length > 1 && (
                        <button type="button" disabled={busy}
                          onClick={() => setPending(p => ({ ...p, ops: p.ops.filter((_, j) => j !== i), items: p.items.filter((_, j) => j !== i) }))}
                          className="text-xs font-bold text-slate-600 underline shrink-0 min-h-11 px-1">הסר מההצעה</button>
                      )}
                    </div>
                    {it.before != null && <p className="text-sm text-slate-500 line-through whitespace-pre-wrap break-words bg-slate-50 rounded-lg px-2 py-1">{it.before}</p>}
                    {it.after != null && <p className="text-sm text-slate-900 whitespace-pre-wrap break-words bg-violet-50 rounded-lg px-2 py-1">{it.after}</p>}
                  </div>
                );
              })}
              {(pending.notes || []).map((n, i) => <p key={i} className="text-sm text-amber-800 font-bold">{n}</p>)}
              <p className="text-xs text-slate-600">שום דבר אחר בחוזה לא משתנה.</p>
              <div className="flex gap-2">
                <button type="button" onClick={apply} disabled={busy} className="flex-1 min-h-11 rounded-xl font-black text-sm text-white bg-violet-600 disabled:opacity-50">אשר ובצע</button>
                <button type="button" onClick={() => { setPending(null); say('system', 'ההצעה בוטלה, החוזה לא השתנה.'); }} disabled={busy}
                  className="min-h-11 px-4 rounded-xl font-bold text-sm border border-slate-300 text-slate-700">לא</button>
              </div>
            </div>
          )}
          {busy && <p className="text-sm text-slate-600 text-center">העוזר כותב…</p>}
        </div>
      )}
      {hasThread && !open && (
        <button type="button" onClick={() => setOpen(true)}
          className={`w-full mb-2 min-h-11 flex items-center justify-between gap-2 rounded-xl px-3 text-sm font-bold border ${pending ? 'bg-violet-600 text-white border-violet-600' : 'bg-violet-50 text-violet-800 border-violet-100'}`}>
          <span className="truncate">{pending ? 'יש הצעה שמחכה לאישור שלך' : 'שיחה עם העוזר'}</span>
          <span className="shrink-0">הצג שיחה ▴</span>
        </button>
      )}

      <div className="flex items-end gap-1 rounded-xl border-2 border-violet-300 focus-within:border-violet-600 bg-white px-2 py-1">
        <textarea ref={inputRef} rows={2} value={input} onChange={e => setInput(e.target.value)} onFocus={() => setOpen(true)} aria-label="בקשה מעוזר החוזה"
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder={voice.state === 'recording' ? `מקליט… ${voice.mmss}` : voice.state === 'transcribing' ? 'מתמלל…' : 'למשל: תוסיף סעיף על רכב צמוד, או: תמחק את סעיף 12.4'}
          className="flex-1 min-w-0 resize-none bg-transparent text-base py-1.5 focus:outline-none placeholder:text-slate-500" />
        <button type="button" onClick={voice.toggle} disabled={busy || voice.state === 'transcribing'} aria-label="הקלטת בקשה"
          className={`w-11 h-11 shrink-0 rounded-full grid place-items-center disabled:opacity-40 ${voice.state === 'recording' ? 'bg-red-600 text-white animate-pulse' : 'bg-rose-50 text-rose-700'}`}>
          {voice.state === 'recording'
            ? <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
            : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
        </button>
        <button type="button" onClick={() => send()} disabled={busy || !input.trim()} aria-label="שלח לעוזר"
          className="w-11 h-11 shrink-0 rounded-full bg-violet-600 text-white grid place-items-center disabled:opacity-40">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
        </button>
      </div>
      {voice.error && <p className="text-sm font-bold text-red-700 mt-1">{voice.error}</p>}
      <div className="flex items-center justify-between gap-2 mt-2">
        <button type="button" onClick={goBack} disabled={!undo.length || busy}
          className="min-h-11 text-sm font-bold px-3 rounded-lg border border-slate-300 text-slate-700 disabled:opacity-40">
          ↩ חזור לפני השינוי{undo.length > 1 ? ` (${undo.length})` : ''}
        </button>
        <button type="button" onClick={() => send(true)} disabled={busy}
          className="min-h-11 text-sm font-bold px-3 rounded-lg border border-violet-300 text-violet-800 disabled:opacity-40">בדוק סתירות</button>
      </div>
    </div>
  );
}
