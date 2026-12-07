import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { openLead } from '../utils/openLead';

// Phase 219 — צ'ק ביטחון. Pops up for whoever is responsible for an event from 7 days before it:
// the amount from the signed contract (editable), the message to the customer (editable), and
// "שלח ללקוח". Two days before, when nothing was sent and the cheque is not marked as received,
// every manager gets the same window in red. "אחר כך" hides it until tomorrow (per browser).
// Also opened by hand: window.dispatchEvent(new CustomEvent('security-check:open', { detail: { leadId } })).
const POLL_MS = 5 * 60_000;
const AMOUNT_PART = (a) => ` על סך ${a} ₪ כולל מע"מ`;
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('sv', { timeZone: 'Asia/Jerusalem' });
const snoozed = (id) => { try { return localStorage.getItem(`sc_snooze_${id}`) === today(); } catch { return false; } };
const snooze  = (id) => { try { localStorage.setItem(`sc_snooze_${id}`, today()); } catch { /* private mode */ } };

function buildMessage(template, amount) {
  const n = Number(amount);
  return template.replace(AMOUNT_PART('{amount}'), n > 0 ? AMOUNT_PART(fmt(n)) : '');
}
function daysText(d) { return d === 0 ? 'היום' : d === 1 ? 'מחר' : `בעוד ${d} ימים`; }
function dayText(ds) {
  const dt = new Date(`${ds}T12:00:00Z`);
  return `${dt.toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'UTC' })} ${ds.slice(8, 10)}/${ds.slice(5, 7)}`;
}

export default function SecurityCheckPopup() {
  const navigate = useNavigate();
  const [items, setItems]   = useState([]);
  const [manual, setManual] = useState(null);   // opened by hand from the production card
  const [amount, setAmount] = useState('');
  const [text, setText]     = useState('');
  const [phone, setPhone]   = useState('');
  const [busy, setBusy]     = useState(false);
  const [error, setError]   = useState('');
  const [, force]           = useState(0);
  const loadedFor = useRef(null);

  const load = useCallback(() => {
    if (!localStorage.getItem('crm_token')) return;
    api.get('/security-check/due').then(r => setItems(r.data.items || [])).catch(() => {});
  }, []);
  useEffect(() => { load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    const open = (e) => {
      const id = e.detail?.leadId; if (!id) return;
      api.get(`/security-check/lead/${id}`).then(r => setManual({ ...r.data, kind: 'manual' })).catch(() => {});
    };
    window.addEventListener('security-check:open', open);
    return () => window.removeEventListener('security-check:open', open);
  }, []);

  const queue = items.filter(i => !snoozed(i.lead_id));
  const cur = manual || queue[0] || null;

  // Fill the form when the event on screen changes
  useEffect(() => {
    if (!cur || loadedFor.current === cur.lead_id) { if (!cur) loadedFor.current = null; return; }
    loadedFor.current = cur.lead_id;
    setAmount(cur.amount ? String(cur.amount) : '');
    setText(buildMessage(cur.message_template, cur.amount));
    setPhone(cur.phones?.[0] || '');
    setError('');
  }, [cur]);

  if (!cur) return null;
  const red = cur.kind === 'manager';
  const title = cur.event_name || cur.name || 'אירוע';

  function onAmount(v) {
    const clean = v.replace(/[^\d.]/g, '');
    // Keep the text in step with the amount: swap the old figure for the new one where it still
    // appears; if the sentence was rewritten by hand, leave the text alone.
    const oldPart = Number(amount) > 0 ? AMOUNT_PART(fmt(amount)) : null;
    const newPart = Number(clean) > 0 ? AMOUNT_PART(fmt(clean)) : '';
    setText(t => (oldPart && t.includes(oldPart)) ? t.replace(oldPart, newPart)
      : (!oldPart && t === buildMessage(cur.message_template, null)) ? buildMessage(cur.message_template, clean) : t);
    setAmount(clean);
  }
  function close(changed) {
    if (manual) setManual(null);
    setItems(list => changed ? list.filter(i => i.lead_id !== cur.lead_id) : list);
    loadedFor.current = null;
    if (changed) window.dispatchEvent(new CustomEvent('security-check:changed', { detail: { leadId: cur.lead_id } }));
  }
  async function send() {
    if (busy) return;
    if (!text.trim()) return setError('ההודעה ריקה');
    if (!phone) return setError('ללקוח אין מספר טלפון בכרטיס');
    setBusy(true); setError('');
    try {
      await api.post(`/security-check/lead/${cur.lead_id}/send`, { amount: amount || null, message: text, phone });
      close(true);
    } catch (e) { setError(e.response?.data?.error || 'השליחה נכשלה'); }
    setBusy(false);
  }
  async function received() {
    if (busy) return;
    setBusy(true); setError('');
    try { await api.post(`/security-check/lead/${cur.lead_id}/received`); close(true); }
    catch (e) { setError(e.response?.data?.error || 'שגיאה'); }
    setBusy(false);
  }
  function later() {
    if (manual) return close(false);
    snooze(cur.lead_id); loadedFor.current = null; force(n => n + 1);
  }

  const tone = red
    ? { box: 'border-red-400 bg-red-50', head: 'text-red-700', sub: 'text-red-800', main: 'bg-red-600 hover:bg-red-700', ghost: 'text-red-700 border-red-300' }
    : { box: 'border-violet-300 bg-white', head: 'text-violet-700', sub: 'text-slate-600', main: 'bg-violet-600 hover:bg-violet-700', ghost: 'text-slate-600 border-slate-300' };

  return (
    <div className="fixed bottom-4 inset-x-4 sm:left-auto sm:right-4 sm:w-[26rem] z-[80]" dir="rtl">
      <div className={`rounded-2xl border-2 shadow-2xl p-4 max-h-[85vh] overflow-y-auto ${tone.box}`}>
        <div className="flex items-start gap-2">
          <div className={`text-base font-black flex-1 min-w-0 ${tone.head}`}>{red ? '🚨' : '🔔'} צ'ק ביטחון — {title}</div>
          {/* ✕ closes the window like "אחר כך": hidden until tomorrow (Oran, 7.12.2026) */}
          <button onClick={later} disabled={busy} aria-label="סגור" title={manual ? 'סגור' : 'סגור (יופיע שוב מחר)'}
            className={`shrink-0 -mt-1 -ml-1 w-9 h-9 rounded-full text-xl font-bold leading-none hover:bg-black/10 disabled:opacity-50 ${tone.head}`}>✕</button>
        </div>
        <div className={`text-sm mt-1 leading-relaxed ${tone.sub}`}>
          האירוע ב{dayText(cur.event_date)} ({daysText(cur.days_until)}).
          {red && <span className="block font-bold">עדיין לא נשלחה ללקוח תזכורת ולא סומן שהצ'ק התקבל.{cur.responsible ? ` אחראי: ${cur.responsible.name}.` : ' לאירוע אין אחראי.'}</span>}
          {cur.sent_at && <span className="block font-bold">כבר נשלחה תזכורת ב-{new Date(cur.sent_at).toLocaleDateString('he-IL')}{cur.sent_by_name ? ` ע״י ${cur.sent_by_name}` : ''}.</span>}
        </div>

        <label className="block text-xs font-bold text-slate-500 mt-3 mb-1">
          סכום הצ'ק (₪)
          <span className="font-normal text-slate-400">
            {cur.amount_source === 'contract' ? ' — מהחוזה החתום' : cur.amount_source === 'lead' ? ' — מסכום התשלום המלא בכרטיס (אין חוזה חתום במערכת)' : ' — לא נמצא סכום, יש להקליד'}
          </span>
        </label>
        <input inputMode="decimal" value={amount} onChange={e => onAmount(e.target.value)} placeholder="סכום"
          className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base font-bold bg-white focus:outline-none focus:border-violet-400" />

        <label className="block text-xs font-bold text-slate-500 mt-3 mb-1">ההודעה שתישלח ללקוח בוואטסאפ</label>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={6}
          className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm bg-white leading-relaxed focus:outline-none focus:border-violet-400" />

        {cur.phones?.length > 1 ? (
          <select value={phone} onChange={e => setPhone(e.target.value)}
            className="w-full mt-2 border-2 border-slate-200 rounded-xl px-3 py-2 text-sm bg-white">
            {cur.phones.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        ) : (
          <div className="text-xs text-slate-400 mt-1">{phone ? `יישלח ל-${phone}` : 'ללקוח אין מספר טלפון בכרטיס'}</div>
        )}

        {error && <div className="text-sm font-bold text-red-600 mt-2">{error}</div>}

        <div className="flex gap-2 mt-3 flex-wrap items-center">
          <button onClick={send} disabled={busy}
            className={`px-3 py-1.5 rounded-lg text-sm font-black text-white disabled:opacity-50 ${tone.main}`}>{busy ? '...' : 'שלח ללקוח'}</button>
          <button onClick={received} disabled={busy}
            className={`px-3 py-1.5 rounded-lg text-sm font-bold border bg-white disabled:opacity-50 ${tone.ghost}`}>הצ'ק כבר התקבל</button>
          <button onClick={later} disabled={busy}
            className={`px-3 py-1.5 rounded-lg text-sm font-bold border bg-white disabled:opacity-50 ${tone.ghost}`}>{manual ? 'סגור' : 'אחר כך'}</button>
          <button onClick={() => openLead(navigate, cur.lead_id)} className="text-xs text-violet-600 underline mr-auto">פתח את האירוע</button>
        </div>
        {!manual && queue.length > 1 && <div className="text-xs text-slate-400 mt-2">ועוד {queue.length - 1} אירועים</div>}
      </div>
    </div>
  );
}
