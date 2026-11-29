// "שתף לפני שליחה" (Phase 142) — hand a contract / price-offer draft to another user to look
// over before it goes to the customer. Used by both document windows in LeadCard.jsx:
//   <ReviewActions>  the buttons in the preview footer (share, or return to the author)
//   <ReviewNote>     the line above the document when the window was opened from a shared draft
//   <LeadReviewBanners> the lines in the lead card that open a waiting draft
//   closeReviewOnSend() tells the server the document went to the customer
// The draft is the window's own state, saved as is (server/routes/docReviews.js). It is a
// request, not a lock: sending to the customer is never blocked.
import { useEffect, useState } from 'react';
import api from '../api';

const KIND = { contract: { the: 'החוזה', a: 'חוזה' }, offer: { the: 'הצעת המחיר', a: 'הצעת מחיר' } };
const me = () => { try { return JSON.parse(localStorage.getItem('crm_user') || '{}'); } catch { return {}; } };
const names = (list) => list.map(u => u.name).filter(Boolean).join(', ');
const when = (iso) => {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString() ? `היום ${time}` : `${d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' })} ${time}`;
};

export function closeReviewOnSend(leadId, kind) {
  return api.post(`/leads/${leadId}/doc-reviews/sent`, { kind }).catch(() => {});
}

// A small sheet above the document window
function Sheet({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/50 p-3" dir="rtl" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 shrink-0">
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none" aria-label="סגור">✕</button>
          <h3 className="font-black text-slate-800">{title}</h3>
        </div>
        {children}
      </div>
    </div>
  );
}

function ShareSheet({ leadId, kind, getState, onClose, onShared }) {
  const [users, setUsers]   = useState(null);
  const [picked, setPicked] = useState([]);
  const [note, setNote]     = useState('');
  const [busy, setBusy]     = useState(false);
  const [error, setError]   = useState('');
  const [done, setDone]     = useState(null); // server answer after a successful share
  const myId = me().id;

  useEffect(() => {
    let alive = true;
    api.get('/users').then(({ data }) => { if (alive) setUsers((data || []).filter(u => u.id !== myId)); })
      .catch(() => { if (alive) { setUsers([]); setError('לא הצלחתי לטעון את רשימת המשתמשים'); } });
    return () => { alive = false; };
  }, [myId]);

  const toggle = (id) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  async function share() {
    if (!picked.length || busy) return;
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/leads/${leadId}/doc-reviews`, { kind, state: getState(), reviewers: picked, note });
      setDone(data);
    } catch (e) {
      setError(e.response?.data?.error || 'השיתוף נכשל, נסה שוב');
    }
    setBusy(false);
  }

  if (done) {
    return (
      <Sheet title="נשלח לבדיקה" onClose={() => onShared(done)}>
        <div className="p-4 space-y-3 text-sm text-slate-700">
          <p><b>{KIND[kind].the}</b> נשמר/ה כטיוטה ונשלח/ה לבדיקה של <b>{names(done.reviewers)}</b>. ללקוח לא נשלח דבר.</p>
          {done.noPhone?.length > 0 && (
            <p className="text-amber-700 font-bold">ל{done.noPhone.join(', ')} אין מספר טלפון במערכת, אז נפתחה רק משימה בלי הודעת וואטסאפ.</p>
          )}
          <button type="button" onClick={() => onShared(done)} className="w-full py-2.5 rounded-xl font-black text-white"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>סגור</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title="שתף לפני שליחה" onClose={onClose}>
      <div className="p-4 space-y-2 overflow-y-auto">
        <p className="font-bold text-slate-700 text-sm">מי יעבור על {KIND[kind].the}?</p>
        {users === null && <p className="text-sm text-slate-400">טוען…</p>}
        {(users || []).map(u => {
          const on = picked.includes(u.id);
          return (
            <button type="button" key={u.id} onClick={() => toggle(u.id)}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-bold text-right ${on ? 'border-violet-500 bg-violet-50 text-violet-800' : 'border-slate-200 text-slate-700'}`}>
              <span className={`w-5 h-5 rounded-md border-2 grid place-items-center text-xs text-white ${on ? 'bg-violet-600 border-violet-600' : 'border-slate-300'}`}>{on ? '✓' : ''}</span>
              {u.display_name || u.username}
            </button>
          );
        })}
        <p className="font-bold text-slate-700 text-sm pt-2">הערה (לא חובה)</p>
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={1000}
          placeholder="למשל: שיניתי את סעיף הביטול, תסתכל בבקשה"
          className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400 resize-none" />
        {error && <p className="text-sm font-bold text-red-500">{error}</p>}
      </div>
      <div className="p-4 border-t border-slate-100 shrink-0">
        <button type="button" onClick={share} disabled={!picked.length || busy}
          className="w-full py-2.5 rounded-xl font-black text-white disabled:opacity-40"
          style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
          {busy ? 'שולח…' : 'שלח לבדיקה'}
        </button>
        <p className="text-[11px] text-slate-400 text-center mt-1.5">הטיוטה נשמרת במערכת. ללקוח לא נשלח דבר.</p>
      </div>
    </Sheet>
  );
}

function ReturnSheet({ leadId, review, getState, onClose, onReturned }) {
  const [note, setNote]   = useState('');
  const [busy, setBusy]   = useState(false);
  const [error, setError] = useState('');
  async function send() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await api.post(`/leads/${leadId}/doc-reviews/${review.id}/return`, { state: getState(), note });
      onReturned();
    } catch (e) {
      setError(e.response?.data?.error || 'ההחזרה נכשלה, נסה שוב');
      setBusy(false);
    }
  }
  return (
    <Sheet title={`החזר ל${review.created_by_name || 'מי שהכין'}`} onClose={onClose}>
      <div className="p-4 space-y-2">
        <p className="text-sm text-slate-600">{KIND[review.kind].the} יחזור/תחזור עם השינויים שעשית. אפשר להוסיף הערה:</p>
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={1000} autoFocus
          placeholder="למשל: תיקנתי את סעיף 5.2, אפשר לשלוח"
          className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400 resize-none" />
        {error && <p className="text-sm font-bold text-red-500">{error}</p>}
        <button type="button" onClick={send} disabled={busy} className="w-full py-2.5 rounded-xl font-black text-white disabled:opacity-40"
          style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>{busy ? 'מחזיר…' : 'החזר'}</button>
      </div>
    </Sheet>
  );
}

// Buttons for the preview footer. `review` = the shared draft this window was opened from (or null).
// A reviewer of a waiting draft gets "החזר ל… עם הערה"; everyone else gets "שתף לפני שליחה".
export function ReviewActions({ leadId, kind, getState, review, onDone }) {
  const [sheet, setSheet] = useState('');
  const myId = me().id;
  const canReturn = !!review && review.status === 'pending' && review.created_by !== myId;
  return (
    <>
      {canReturn ? (
        <button type="button" onClick={() => setSheet('return')}
          className="w-full py-2 rounded-xl font-black text-sm border-2 border-violet-300 text-violet-700 bg-white hover:bg-violet-50">
          החזר ל{review.created_by_name || 'מי שהכין'} עם הערה
        </button>
      ) : (
        <button type="button" onClick={() => setSheet('share')}
          className="w-full py-2 rounded-xl font-black text-sm border-2 border-violet-300 text-violet-700 bg-white hover:bg-violet-50">
          שתף לפני שליחה
        </button>
      )}
      {sheet === 'share' && <ShareSheet leadId={leadId} kind={kind} getState={getState} onClose={() => setSheet('')} onShared={() => { setSheet(''); onDone(); }} />}
      {sheet === 'return' && <ReturnSheet leadId={leadId} review={review} getState={getState} onClose={() => setSheet('')} onReturned={() => { setSheet(''); onDone(); }} />}
    </>
  );
}

// The line above the document when it was opened from a shared draft
export function ReviewNote({ review }) {
  if (!review) return null;
  const myId = me().id;
  const returned = review.status === 'returned';
  const title = returned
    ? `${review.returned_by_name || 'הבודק'} החזיר/ה את הטיוטה`
    : review.created_by === myId ? `הטיוטה ששיתפת עם ${names(review.reviewers)}` : `טיוטה מ${review.created_by_name || 'משתמש אחר'}`;
  const note = returned ? review.return_note : review.note;
  return (
    <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-slate-700" data-html2canvas-ignore="true">
      <span className="font-black text-amber-700">{title}</span>
      {note ? <span className="wrap-anywhere"> · "{note}"</span> : null}
    </div>
  );
}

// Lines in the lead card: every open shared draft of this lead, with a button that opens it
export function LeadReviewBanners({ reviews, onOpen }) {
  if (!reviews || !reviews.length) return null;
  const myId = me().id;
  return (
    <div className="space-y-2 mb-3">
      {reviews.map(r => {
        const k = KIND[r.kind]; const mine = r.created_by === myId; const forMe = r.reviewers.some(u => u.id === myId);
        let title, sub;
        if (r.status === 'returned') {
          title = `${r.returned_by_name || 'הבודק'} החזיר/ה את ${k.the}${mine ? ' אליך' : ` ל${r.created_by_name}`}`;
          sub = r.return_note ? `"${r.return_note}"` : 'בלי הערה';
        } else if (forMe) {
          title = `${k.a} מחכה לבדיקה שלך`;
          sub = `${r.created_by_name} שיתף/ה לפני שליחה${r.note ? ` · "${r.note}"` : ''}`;
        } else {
          title = `${k.the} מחכה לבדיקה של ${names(r.reviewers)}`;
          sub = mine ? `שיתפת לפני שליחה${r.note ? ` · "${r.note}"` : ''}` : `${r.created_by_name} שיתף/ה לפני שליחה`;
        }
        return (
          <div key={r.id} className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-slate-700">
            <p className="font-black text-amber-700">{title}</p>
            <p className="wrap-anywhere">{sub} · {when(r.updated_at)}</p>
            <button type="button" onClick={() => onOpen(r)}
              className="mt-1.5 text-xs font-black px-3 py-1.5 rounded-lg bg-violet-600 text-white hover:bg-violet-700">
              פתח את {k.the}
            </button>
          </div>
        );
      })}
    </div>
  );
}
