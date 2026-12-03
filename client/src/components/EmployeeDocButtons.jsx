// Phase 189 / 194 — one of the employee's documents (form 101 / the signed contract).
// Used on the employee's own onboarding page (self, base '/my-onboarding') and in the manager's
// employee file (base `/employees/<id>`).
//   self:    "פתיחת המסמך" asks for his user name and password again, even though he is logged in
//            (POST /unlock → a ten-minute pass, kept only in this page's memory), then fetches the PDF.
//   manager: fetches the PDF straight away; can also send the employee a link (never the file) and
//            send the accountant the file by email.
// Once the PDF is in memory two real links appear — הצגה (new tab) and הורדה — so the browser treats
// the tap as the user's own and does not block it.
import { useState } from 'react';
import api from '../api';

const btn = 'min-h-11 px-3 rounded-xl text-sm font-black disabled:opacity-60 flex items-center justify-center text-center';
const input = 'w-full min-h-11 rounded-xl border border-slate-400 bg-white px-3 text-base text-slate-900';
let docPass = null; // { pass, until } — shared by the cards on the page, gone on reload

export default function EmployeeDocButtons({ base, which, title, self = false, hasEmail = true, accountantEmail }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { ok, text }
  const [file, setFile] = useState(null); // { url } once the PDF was fetched
  const [ask, setAsk] = useState(false);
  const [cred, setCred] = useState({ username: '', password: '' });
  const [acc, setAcc] = useState(accountantEmail || '');
  const [askAcc, setAskAcc] = useState(false);

  async function fetchPdf() {
    setBusy('open'); setMsg(null);
    try {
      const headers = self && docPass && Date.now() < docPass.until ? { 'x-doc-pass': docPass.pass } : {};
      const r = await api.get(`${base}/pdf/${which}`, { responseType: 'blob', headers });
      setFile({ url: URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' })) });
      setAsk(false);
    } catch (err) {
      if (err.response?.status === 423) { docPass = null; setAsk(true); }
      else setMsg({ ok: false, text: 'יצירת הקובץ נכשלה. נסו שוב.' });
    } finally { setBusy(''); }
  }
  async function unlock(e) {
    e.preventDefault(); setBusy('unlock'); setMsg(null);
    try {
      const r = await api.post(`${base}/unlock`, cred);
      docPass = { pass: r.data.pass, until: Date.now() + (r.data.minutes * 60 - 20) * 1000 };
      setCred({ username: '', password: '' });
      await fetchPdf();
    } catch (err) { setMsg({ ok: false, text: err.response?.data?.error || 'הבדיקה נכשלה' }); setBusy(''); }
  }
  async function send(via, to, email) {
    setBusy(`${to}-${via}`); setMsg(null);
    try {
      const r = await api.post(`${base}/send-docs`, { to, via, which: [which], email });
      setMsg({ ok: true, text: `נשלח אל ${r.data.to}` });
      setAskAcc(false);
    } catch (err) { setMsg({ ok: false, text: err.response?.data?.error || 'השליחה נכשלה' }); }
    finally { setBusy(''); }
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-violet-50 p-3">
      <div className="text-sm font-black text-slate-900">{title}</div>

      {file ? (
        <div className="grid grid-cols-2 gap-2">
          <a href={file.url} target="_blank" rel="noopener noreferrer" className={`${btn} bg-violet-600 text-white`}>הצגה</a>
          <a href={file.url} download={`${title}.pdf`} className={`${btn} border-2 border-violet-600 text-violet-700 bg-white`}>הורדה</a>
        </div>
      ) : ask ? (
        <form onSubmit={unlock} className="flex flex-col gap-2">
          <div className="text-sm text-slate-700">כדי לפתוח את המסמך מזינים שוב את שם המשתמש והסיסמה שלך.</div>
          <label className="flex flex-col gap-1.5 text-sm font-bold text-slate-700">שם משתמש
            <input className={input} value={cred.username} onChange={e => setCred(c => ({ ...c, username: e.target.value }))} autoComplete="username" autoCapitalize="none" dir="ltr" required />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-bold text-slate-700">סיסמה
            <input className={input} type="password" value={cred.password} onChange={e => setCred(c => ({ ...c, password: e.target.value }))} autoComplete="current-password" dir="ltr" required />
          </label>
          <button type="submit" disabled={!!busy} className={`${btn} bg-violet-600 text-white`}>{busy ? 'בודק…' : 'כניסה ופתיחת המסמך'}</button>
        </form>
      ) : (
        <button type="button" onClick={fetchPdf} disabled={!!busy} className={`${btn} bg-violet-600 text-white`}>{busy === 'open' ? 'מכין את הקובץ…' : self ? 'פתיחת המסמך (נדרשת סיסמה)' : 'הכנת הקובץ להצגה ולהורדה'}</button>
      )}
      {self && file && <div className="text-sm text-slate-600">הקובץ מוכן. "הצגה" פותחת אותו, ו"הורדה" שומרת אותו במכשיר.</div>}

      {!self && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => send('whatsapp', 'employee')} disabled={!!busy} className={`${btn} border-2 border-violet-600 text-violet-700 bg-white`}>
              {busy === 'employee-whatsapp' ? 'שולח…' : 'קישור לעובד בוואטסאפ'}
            </button>
            <button type="button" onClick={() => send('email', 'employee')} disabled={!!busy || !hasEmail} className={`${btn} border-2 border-violet-600 text-violet-700 bg-white`}>
              {busy === 'employee-email' ? 'שולח…' : 'קישור לעובד במייל'}
            </button>
          </div>
          <div className="text-sm text-slate-600 leading-relaxed">העובד מקבל קישור ולא את הקובץ. כדי לפתוח ולהוריד הוא מזין את שם המשתמש והסיסמה שלו, גם אם הוא כבר מחובר.{!hasEmail ? ' הוא לא מסר כתובת מייל.' : ''}</div>
          {accountantEmail !== undefined && (askAcc ? (
            <form onSubmit={e => { e.preventDefault(); send('email', 'accountant', acc.trim()); }} className="flex flex-col gap-2">
              <label className="flex flex-col gap-1.5 text-sm font-bold text-slate-700">המייל של רואה החשבון
                <input type="email" dir="ltr" required value={acc} onChange={e => setAcc(e.target.value)} className={input} />
              </label>
              <button type="submit" disabled={!!busy} className={`${btn} bg-slate-900 text-white`}>{busy === 'accountant-email' ? 'שולח…' : 'שלח לרואה החשבון (הקובץ מצורף)'}</button>
            </form>
          ) : <button type="button" onClick={() => setAskAcc(true)} disabled={!!busy} className={`${btn} bg-slate-900 text-white`}>שלח לרואה החשבון</button>)}
        </>
      )}
      {msg && <div className={`text-sm font-bold ${msg.ok ? 'text-emerald-800' : 'text-red-700'}`} role="status">{msg.text}</div>}
    </div>
  );
}
