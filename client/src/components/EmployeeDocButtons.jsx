// Phase 189 / 194 — one of the employee's documents (form 101 / the signed contract).
// Used on the employee's own onboarding page (self, base '/my-onboarding') and in the manager's
// employee file (base `/employees/<id>`).
//   self:    the first הצגה / הורדה asks for his user name and password (POST /unlock → a 30-minute
//            pass kept in memory by docPass.js). The onboarding page itself needs only the login.
//   manager: no password; can also send the employee a link (never the file) and send the accountant
//            the file by email. onlyFile = just the two buttons (the contract window).
// The file is opened from a real five-minute link (routes/employeeFile.js), so the browser's own
// viewer and download are used — see open() below.
import { useState } from 'react';
import api from '../api';
import { setDocPass } from '../docPass';

const btn = 'min-h-11 px-3 rounded-xl text-sm font-black disabled:opacity-60 flex items-center justify-center text-center';
const input = 'w-full min-h-11 rounded-xl border border-slate-400 bg-white px-3 text-base text-slate-900';

export default function EmployeeDocButtons({ base, which, title, self = false, hasEmail = true, accountantEmail, onlyFile = false }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { ok, text }
  const [ask, setAsk] = useState(null); // 'view' | 'download' while the password is being asked for
  const [cred, setCred] = useState({ username: '', password: '' });
  const [acc, setAcc] = useState(accountantEmail || '');
  const [askAcc, setAskAcc] = useState(false);

  // Phase 233: "הצגה" and "הורדה" are there from the start. A click asks the server for a five-minute
  // link to the file (POST file-link) and hands it to the browser: download = go to the link with
  // &dl=1 (the page stays, the file is saved); view = a new tab, opened at the click itself so the
  // browser does not treat it as a pop-up, then pointed at the link. self: 423 = the password is
  // needed (or its 30 minutes ran out) → the two fields appear, and the same action continues after.
  async function open(kind, tab) {
    const w = tab !== undefined ? tab : kind === 'view' ? window.open('', '_blank') : null;
    setBusy(kind); setMsg(null);
    try {
      const r = await api.post(`${base}/file-link`, { which });
      setAsk(null);
      if (kind === 'download') window.location.assign(`${r.data.url}&dl=1`);
      else if (w) w.location.href = r.data.url;
      else window.location.assign(r.data.url);
      if (kind === 'download') setMsg({ ok: true, text: 'ההורדה התחילה. הקובץ נשמר בתיקיית ההורדות של המכשיר.' });
    } catch (err) {
      if (w) w.close();
      if (err.response?.status === 423) setAsk(kind);
      else setMsg({ ok: false, text: err.response?.data?.error || 'יצירת הקובץ נכשלה. נסו שוב.' });
    } finally { setBusy(''); }
  }
  async function unlock(e) {
    e.preventDefault();
    const kind = ask, w = kind === 'view' ? window.open('', '_blank') : null;
    setBusy('unlock'); setMsg(null);
    try {
      const r = await api.post(`${base}/unlock`, cred);
      setDocPass(r.data.pass, r.data.minutes);
      setCred({ username: '', password: '' });
      await open(kind, w);
    } catch (err) { if (w) w.close(); setMsg({ ok: false, text: err.response?.data?.error || 'הבדיקה נכשלה' }); setBusy(''); }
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

      {ask ? (
        <form onSubmit={unlock} className="flex flex-col gap-2">
          <div className="text-sm text-slate-700">כדי {ask === 'download' ? 'להוריד' : 'לפתוח'} את המסמך מזינים את שם המשתמש והסיסמה שלך.</div>
          <label className="flex flex-col gap-1.5 text-sm font-bold text-slate-700">שם משתמש
            <input className={input} value={cred.username} onChange={e => setCred(c => ({ ...c, username: e.target.value }))} autoComplete="username" autoCapitalize="none" dir="ltr" required />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-bold text-slate-700">סיסמה
            <input className={input} type="password" value={cred.password} onChange={e => setCred(c => ({ ...c, password: e.target.value }))} autoComplete="current-password" dir="ltr" required />
          </label>
          <button type="submit" disabled={!!busy} className={`${btn} bg-violet-600 text-white`}>{busy ? 'בודק…' : ask === 'download' ? 'הורדת המסמך' : 'הצגת המסמך'}</button>
        </form>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => open('view')} disabled={!!busy} className={`${btn} bg-violet-600 text-white`}>{busy === 'view' ? 'פותח…' : 'הצגה'}</button>
          <button type="button" onClick={() => open('download')} disabled={!!busy} className={`${btn} border-2 border-violet-600 text-violet-700 bg-white`}>{busy === 'download' ? 'מכין את הקובץ…' : 'הורדה'}</button>
        </div>
      )}

      {!self && !onlyFile && (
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
