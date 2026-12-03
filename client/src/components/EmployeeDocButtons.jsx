// Phase 189 — one of the employee's documents (form 101 / the signed contract): view, download, send.
// Used on the employee's own onboarding page (base '/my-onboarding') and in the manager's employee
// file (base `/employees/<id>`). The PDF is fetched with the login token and opened from memory, so
// the link itself never works for anyone who is not logged in.
import { useState } from 'react';
import api from '../api';

const btn = 'min-h-11 px-3 rounded-xl text-sm font-black disabled:opacity-60';

export default function EmployeeDocButtons({ base, which, title, self = false, hasEmail = true, accountantEmail }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { ok, text }
  const [acc, setAcc] = useState(accountantEmail || '');
  const [askAcc, setAskAcc] = useState(false);

  async function fetchPdf(download) {
    setBusy(download ? 'download' : 'view'); setMsg(null);
    try {
      const r = await api.get(`${base}/pdf/${which}`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      if (download) a.download = `${title}.pdf`; else { a.target = '_blank'; a.rel = 'noopener'; }
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { setMsg({ ok: false, text: 'יצירת הקובץ נכשלה. נסו שוב.' }); }
    finally { setBusy(''); }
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
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => fetchPdf(false)} disabled={!!busy} className={`${btn} bg-violet-600 text-white`}>{busy === 'view' ? 'פותח…' : 'הצגה'}</button>
        <button type="button" onClick={() => fetchPdf(true)} disabled={!!busy} className={`${btn} border-2 border-violet-600 text-violet-700 bg-white`}>{busy === 'download' ? 'מוריד…' : 'הורדה'}</button>
        {!self && (
          <>
            <button type="button" onClick={() => send('whatsapp', 'employee')} disabled={!!busy} className={`${btn} border-2 border-violet-600 text-violet-700 bg-white`}>
              {busy === 'employee-whatsapp' ? 'שולח…' : 'קישור לעובד בוואטסאפ'}
            </button>
            <button type="button" onClick={() => send('email', 'employee')} disabled={!!busy || !hasEmail} className={`${btn} border-2 border-violet-600 text-violet-700 bg-white`}>
              {busy === 'employee-email' ? 'שולח…' : 'קישור לעובד במייל'}
            </button>
          </>
        )}
      </div>
      {!self && <div className="text-sm text-slate-600 leading-relaxed">העובד מקבל קישור ולא את הקובץ. כדי לראות ולהוריד הוא נכנס עם שם המשתמש והסיסמה שלו.{!hasEmail ? ' הוא לא מסר כתובת מייל.' : ''}</div>}
      {self && <div className="text-sm text-slate-600">המסמך זמין לך כאן בכל פעם שתיכנס עם המשתמש שלך.</div>}
      {!self && accountantEmail !== undefined && (
        askAcc ? (
          <form onSubmit={e => { e.preventDefault(); send('email', 'accountant', acc.trim()); }} className="flex flex-col gap-2">
            <label className="flex flex-col gap-1.5 text-sm font-bold text-slate-700">המייל של רואה החשבון
              <input type="email" dir="ltr" required value={acc} onChange={e => setAcc(e.target.value)} className="w-full min-h-11 rounded-xl border border-slate-400 bg-white px-3 text-base text-slate-900" />
            </label>
            <button type="submit" disabled={!!busy} className={`${btn} bg-slate-900 text-white`}>{busy === 'accountant-email' ? 'שולח…' : 'שלח לרואה החשבון (הקובץ מצורף)'}</button>
          </form>
        ) : <button type="button" onClick={() => setAskAcc(true)} disabled={!!busy} className={`${btn} bg-slate-900 text-white`}>שלח לרואה החשבון</button>
      )}
      {msg && <div className={`text-sm font-bold ${msg.ok ? 'text-emerald-800' : 'text-red-700'}`} role="status">{msg.text}</div>}
    </div>
  );
}
