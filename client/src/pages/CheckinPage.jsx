import { useEffect, useState } from 'react';
import api from '../api';

// Phase 227 — the page the event check-in sticker opens: /checkin. PUBLIC (a guest has no user).
// Full name + phone → the server files the guest under tonight's event (and marks him arrived when
// he is on an uploaded guest list). Same look as the attendance clock screen (Phase 168): dark
// brand background, the proevent lockup, the logo's gradient, Rubik + Manrope.
const C = { bg: '#120c2b', panel: '#1e1640', halo: '#241a52', line: '#5d5294', soft: '#d2cefd' };
const GRADIENT = 'linear-gradient(135deg, #7c5cff, #d946ef)';
const HE = "'Rubik', system-ui, sans-serif";
const LOGO = "'Manrope', 'Rubik', system-ui, sans-serif";
const FONTS = 'https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;700;800&family=Manrope:wght@700;800&display=swap';

const fieldStyle = {
  width: '100%', minHeight: 56, boxSizing: 'border-box', borderRadius: 16, border: `2px solid ${C.line}`, background: C.panel,
  color: '#fff', fontFamily: HE, fontSize: 18, fontWeight: 500, padding: '0 16px', outline: 'none',
};
const labelStyle = { display: 'block', fontSize: 15, fontWeight: 500, color: C.soft, marginBottom: 8 };

export default function CheckinPage() {
  const [event, setEvent] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!document.getElementById('clock-fonts')) {
      const l = document.createElement('link');
      l.id = 'clock-fonts'; l.rel = 'stylesheet'; l.href = FONTS;
      document.head.appendChild(l);
    }
    api.get('/checkin/info').then(r => setEvent(r.data?.event || null)).catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const { data } = await api.post('/checkin', { name, phone });
      setDone(data);
    } catch (err) {
      setError(err.response?.data?.error || 'הרישום נכשל. בודקים את החיבור לאינטרנט ומנסים שוב.');
    } finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen flex flex-col" dir="rtl" style={{ background: C.bg, color: '#fff', fontFamily: HE }}>
      <div className="flex-1 flex flex-col w-full max-w-md mx-auto" style={{ padding: '28px 24px 24px' }}>
        <div dir="ltr" className="flex items-center justify-center gap-2">
          <svg role="img" aria-label="ProEvent" width="30" height="30" viewBox="0 0 64 64" fill="none">
            <defs><linearGradient id="checkin-mark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7c5cff" /><stop offset="1" stopColor="#d946ef" /></linearGradient></defs>
            <path d="M36 4 12 36h18l-4 24 26-34H34l2-22z" fill="url(#checkin-mark)" stroke="url(#checkin-mark)" strokeWidth="2" strokeLinejoin="round" />
          </svg>
          <span style={{ fontFamily: LOGO, fontWeight: 700, fontSize: 25, letterSpacing: '-0.03em' }}>pro<span style={{ color: C.soft }}>event</span></span>
        </div>

        {!done ? (
          <form onSubmit={submit} className="flex-1 flex flex-col" style={{ marginTop: 36 }}>
            <h1 style={{ fontSize: 40, fontWeight: 800, lineHeight: 1.1, margin: 0 }}>ברוכים הבאים</h1>
            <p style={{ fontSize: 18, color: C.soft, margin: '10px 0 0', lineHeight: 1.45 }}>
              {event ? <>לאירוע של <span style={{ color: '#fff', fontWeight: 700 }}>{event}</span>. </> : null}
              כותבים שם וטלפון, וזהו – אתם ברשימת ההגעה.
            </p>
            <div className="flex flex-col" style={{ gap: 18, marginTop: 30 }}>
              <div>
                <label htmlFor="ci-name" style={labelStyle}>שם מלא</label>
                <input id="ci-name" type="text" autoComplete="name" required value={name} onChange={e => setName(e.target.value)} style={fieldStyle} />
              </div>
              <div>
                <label htmlFor="ci-phone" style={labelStyle}>מספר טלפון</label>
                <input id="ci-phone" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" required placeholder="0501234567" value={phone} onChange={e => setPhone(e.target.value)} style={fieldStyle} />
              </div>
            </div>
            {error && <p style={{ color: '#fca5a5', fontWeight: 700, fontSize: 15, margin: '16px 0 0' }}>{error}</p>}
            <div className="flex-1" style={{ minHeight: 24 }} />
            <button type="submit" disabled={busy}
              style={{ minHeight: 60, borderRadius: 18, border: 'none', background: GRADIENT, color: '#fff', fontFamily: HE, fontSize: 20, fontWeight: 800, opacity: busy ? 0.7 : 1 }}>
              {busy ? 'רושם…' : 'הגעתי'}
            </button>
          </form>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center" style={{ gap: 16 }}>
            <div className="flex items-center justify-center rounded-full" style={{ width: 188, height: 188, background: C.halo }}>
              <div className="flex items-center justify-center rounded-full" style={{ width: 152, height: 152, background: GRADIENT }}>
                <svg aria-hidden="true" width="84" height="84" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </div>
            </div>
            <h1 style={{ fontSize: 34, fontWeight: 800, margin: 0, lineHeight: 1.15 }}>שלום {done.name}</h1>
            <p style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>
              {done.status === 'on_list' ? 'מצאנו אתכם ברשימת המוזמנים' : 'נרשמתם ברשימת ההגעה'}
            </p>
            {done.event && <span className="rounded-full" style={{ background: C.panel, color: C.soft, fontSize: 15, fontWeight: 500, padding: '8px 16px' }}>{done.event}</span>}
            <p style={{ fontSize: 17, color: C.soft, margin: 0, lineHeight: 1.5, maxWidth: 300 }}>
              {done.status === 'not_on_list'
                ? 'לא מצאנו את המספר ברשימת המוזמנים. אפשר לגשת לצוות בכניסה.'
                : done.again ? 'כבר נרשמתם קודם. תיהנו!' : 'תיהנו!'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
