import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { fmtTime, deviceId, getPosition, FLAG_LABEL } from '../../utils/attendance';

// Phase 84 — the page an NFC tag opens: /nfc (or /clock?t=<token>). The punch happens as soon as
// the page loads (Oran: "ההחתמה מיד בהצמדה"); the screen only confirms it and offers "ביטול" for
// 10 seconds. The address becomes /clock right away, so a reload of this tab (Safari reloads
// background tabs on its own) can never punch a second time.
// Phase 168 — new look chosen by Oran from two mock-ups ("הכהה טוב יותר"): dark brand background,
// the proevent logo, the logo's gradient on the status circle, Rubik for Hebrew and Manrope (the
// logo's typeface) for the time.
// Phase 170 — location is checked only when a manager turned it on (נוכחות → הגדרות).
const UNDO_SECONDS = 10;
const C = { bg: '#120c2b', panel: '#1e1640', halo: '#241a52', line: '#5d5294', soft: '#d2cefd', btn: '#2a1f5c' };
const GRADIENT = 'linear-gradient(135deg, #7c5cff, #d946ef)';
const HE = "'Rubik', system-ui, sans-serif";
const NUM = "'Manrope', 'Rubik', system-ui, sans-serif";
const FONTS = 'https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;700;800&family=Manrope:wght@700;800&display=swap';

function Logo() {
  return (
    <div dir="ltr" className="flex items-center justify-center gap-2">
      <svg role="img" aria-label="ProEvent" width="30" height="30" viewBox="0 0 64 64" fill="none">
        <defs><linearGradient id="clock-mark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7c5cff" /><stop offset="1" stopColor="#d946ef" /></linearGradient></defs>
        <path d="M36 4 12 36h18l-4 24 26-34H34l2-22z" fill="url(#clock-mark)" stroke="url(#clock-mark)" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <span style={{ fontFamily: NUM, fontWeight: 700, fontSize: 25, letterSpacing: '-0.03em', color: '#fff' }}>pro<span style={{ color: C.soft }}>event</span></span>
    </div>
  );
}

// The big circle: filled with the brand gradient for "in" / success, an outline ring otherwise.
function Circle({ filled, children }) {
  return filled ? (
    <div className="flex items-center justify-center rounded-full" style={{ width: 188, height: 188, background: C.halo }}>
      <div className="flex items-center justify-center rounded-full" style={{ width: 152, height: 152, background: GRADIENT }}>{children}</div>
    </div>
  ) : (
    <div className="flex items-center justify-center rounded-full" style={{ width: 188, height: 188, border: `4px solid ${C.line}` }}>{children}</div>
  );
}
const icon = (paths, stroke = '#fff', w = 2.8) => (
  <svg aria-hidden="true" width="84" height="84" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round">{paths}</svg>
);
const CHECK = <path d="M5 12.5l4.5 4.5L19 7.5" />;
const EXIT = <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 8l-4 4 4 4" /><path d="M6 12h9" /></>;
const CROSS = <path d="M7 7l10 10M17 7L7 17" />;
const PIN = <><path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z" /><circle cx="12" cy="10.5" r="2.3" /></>;
const TAP = <><path d="M7 8.5a6 6 0 0 1 0 7" /><path d="M11 6a10 10 0 0 1 0 12" /><path d="M15 3.5a14 14 0 0 1 0 17" /></>;

const Chip = ({ children, warn }) => (
  <span className="rounded-full" style={{ background: warn ? '#4a3a12' : C.panel, color: warn ? '#fde68a' : C.soft, fontSize: 14, fontWeight: 500, padding: '7px 14px' }}>{children}</span>
);
const btnBase = { minHeight: 52, borderRadius: 16, padding: '8px 14px', lineHeight: 1.25, fontFamily: HE, fontWeight: 700, fontSize: 16, width: '100%' };
const GhostBtn = props => <button {...props} style={{ ...btnBase, border: `2px solid ${C.line}`, background: 'transparent', color: '#fff' }} />;
const SolidBtn = props => <button {...props} style={{ ...btnBase, border: 'none', background: C.btn, color: '#fff', fontSize: 17 }} />;
const MainBtn = props => <button {...props} style={{ ...btnBase, border: 'none', background: GRADIENT, color: '#fff', fontSize: 17 }} />;

export default function ClockPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Phase 147: `/nfc` is the one link written on every sticker; `/clock?t=…` (a named tag) still works.
  const tokenRef = useRef(params.get('t') || (window.location.pathname === '/nfc' ? 'nfc' : null));
  const started = useRef(false);
  const [state, setState] = useState(tokenRef.current ? 'working' : 'idle'); // working | done | undone | error | idle
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [undoLeft, setUndoLeft] = useState(0);
  const [savingVenue, setSavingVenue] = useState(false);
  const [locating, setLocating] = useState(false);

  // The two typefaces are loaded for this screen only.
  useEffect(() => {
    if (document.getElementById('clock-fonts')) return;
    const l = document.createElement('link');
    l.id = 'clock-fonts'; l.rel = 'stylesheet'; l.href = FONTS;
    document.head.appendChild(l);
  }, []);

  async function punch() {
    setState('working'); setError(null); setLocating(false);
    // Phase 170: the phone is asked for its position only when the server says the business works
    // with location (`need_location`) — with the switch off, nobody gets a location prompt.
    let pos = null, tried = false;
    for (;;) {
      try {
        const { data } = await api.post('/attendance/punch', { token: tokenRef.current, device: deviceId(), ...(pos || {}), pos_tried: tried });
        setResult(data); setState('done');
        setUndoLeft(data.repeated ? 0 : UNDO_SECONDS);
        return;
      } catch (err) {
        if (err.response?.data?.code === 'need_location' && !tried) {
          tried = true; setLocating(true);
          pos = await getPosition();
          continue;
        }
        setError(err.response?.data || { error: 'ההחתמה נכשלה. בדוק את החיבור לאינטרנט ונסה שוב.' });
        setState('error');
        return;
      }
    }
  }

  useEffect(() => {
    if (!tokenRef.current || started.current) return;
    started.current = true;
    window.history.replaceState(null, '', '/clock');
    punch();
  }, []);

  useEffect(() => {
    if (undoLeft <= 0) return;
    const t = setTimeout(() => setUndoLeft(n => n - 1), 1000);
    return () => clearTimeout(t);
  }, [undoLeft]);

  async function undo() {
    try {
      await api.post('/attendance/punch/undo', { shift_id: result.shift.id, action: result.action });
      setState('undone'); setUndoLeft(0);
    } catch (err) {
      setError(err.response?.data || { error: 'הביטול נכשל' });
    }
  }

  // A manager who taps before the venue position exists: save where he stands now, then punch.
  async function saveVenueAndPunch() {
    setSavingVenue(true);
    const pos = await getPosition(12000);
    if (!pos) {
      setSavingVenue(false);
      return setError({ ...error, error: 'לא התקבל מיקום מהטלפון. מאשרים לדפדפן שיתוף מיקום ומנסים שוב.' });
    }
    try {
      await api.put('/attendance/settings', { lat: pos.lat, lng: pos.lng });
      setSavingVenue(false);
      punch();
    } catch (err) {
      setSavingVenue(false);
      setError({ ...error, error: err.response?.data?.error || 'שמירת המיקום נכשלה' });
    }
  }

  const isIn = result?.action === 'in';
  const time = result ? fmtTime(isIn ? result.shift.clock_in_at : result.shift.clock_out_at) : '';
  const today = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const locationError = ['too_far', 'no_location', 'venue_not_set'].includes(error?.code);
  const canRetry = error?.code !== 'not_enabled' && error?.code !== 'bad_tag';

  return (
    <div className="min-h-screen flex flex-col" dir="rtl" style={{ background: C.bg, color: '#fff', fontFamily: HE }}>
      <div className="flex-1 flex flex-col w-full max-w-md mx-auto" style={{ padding: '28px 24px 24px' }}>
        <Logo />

        {state === 'working' && (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center">
            <div className="rounded-full animate-spin" style={{ width: 72, height: 72, border: `5px solid ${C.halo}`, borderTopColor: '#d946ef' }} />
            <p style={{ fontSize: 24, fontWeight: 800 }}>מחתים…</p>
            {locating && <p style={{ fontSize: 15, color: C.soft }}>בודק מיקום. אם הטלפון שואל – לאשר.</p>}
          </div>
        )}

        {state === 'done' && result && (
          <>
            <div className="text-center" style={{ marginTop: 26 }}>
              <h1 style={{ fontSize: 30, fontWeight: 700, margin: 0 }}>שלום {result.name}</h1>
              <p style={{ fontSize: 16, color: C.soft, margin: '4px 0 0' }}>{today}</p>
            </div>
            <div className="flex flex-col items-center" style={{ marginTop: 26, gap: 14 }}>
              <Circle filled={isIn}>{isIn ? icon(CHECK) : icon(EXIT, C.soft, 2.2)}</Circle>
              <p style={{ fontSize: 28, fontWeight: 800, margin: 0, color: isIn ? '#fff' : C.soft }}>
                {result.repeated ? (isIn ? 'כבר נכנסת למשמרת' : 'כבר יצאת מהמשמרת') : (isIn ? 'נכנסת למשמרת' : 'יצאת מהמשמרת')}
              </p>
              <p dir="ltr" style={{ fontFamily: NUM, fontSize: 88, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.02em', margin: 0, fontVariantNumeric: 'tabular-nums' }}>{time}</p>
              {!isIn && result.shift.minutes !== null && (
                <div className="flex items-baseline" style={{ background: C.panel, borderRadius: 16, padding: '12px 20px', gap: 10 }}>
                  <span style={{ fontSize: 15, color: C.soft }}>משך המשמרת</span>
                  <span dir="ltr" style={{ fontFamily: NUM, fontSize: 22, fontWeight: 800 }}>{Math.floor(result.shift.minutes / 60)}:{String(result.shift.minutes % 60).padStart(2, '0')}</span>
                  <span style={{ fontSize: 15, color: C.soft }}>שעות</span>
                </div>
              )}
              <div className="flex flex-wrap justify-center" style={{ gap: 8 }}>
                {result.location_checked && <Chip>המיקום אומת</Chip>}
                {result.tag && <Chip>נקודת החתמה: {result.tag}</Chip>}
                {isIn && !result.flag && <Chip>בסוף המשמרת מצמידים שוב</Chip>}
                {result.flag && <Chip warn>{FLAG_LABEL[result.flag]} – ממתין לאישור מנהל</Chip>}
              </div>
            </div>
            {error && <p className="text-center" style={{ color: '#fca5a5', fontWeight: 700, fontSize: 14, marginTop: 12 }}>{error.error}</p>}
            <div className="flex-1" style={{ minHeight: 20 }} />
            <div className="flex flex-col" style={{ gap: 12 }}>
              {undoLeft > 0 && <GhostBtn onClick={undo}>טעות? ביטול ({undoLeft})</GhostBtn>}
              <SolidBtn onClick={() => navigate('/my-hours')}>השעות שלי</SolidBtn>
            </div>
          </>
        )}

        {state === 'undone' && (
          <>
            <div className="flex-1 flex flex-col items-center justify-center text-center" style={{ gap: 14 }}>
              <Circle>{icon(CROSS, C.soft, 2.2)}</Circle>
              <p style={{ fontSize: 28, fontWeight: 800, margin: 0 }}>ההחתמה בוטלה</p>
              <p style={{ fontSize: 16, color: C.soft, margin: 0 }}>כדי להחתים – מצמידים שוב את הטלפון.</p>
            </div>
            <SolidBtn onClick={() => navigate('/my-hours')}>השעות שלי</SolidBtn>
          </>
        )}

        {state === 'error' && (
          <>
            <div className="flex-1 flex flex-col items-center justify-center text-center" style={{ gap: 14 }}>
              <Circle>{icon(locationError ? PIN : CROSS, '#fca5a5', 2.2)}</Circle>
              <p style={{ fontSize: 28, fontWeight: 800, margin: 0 }}>לא הוחתם</p>
              <p style={{ fontSize: 17, fontWeight: 500, color: C.soft, margin: 0, lineHeight: 1.5 }}>{error?.error}</p>
              {error?.code === 'venue_not_set' && !error?.can_set && <p style={{ fontSize: 15, color: C.soft, margin: 0 }}>מנהל צריך להגדיר את מיקום העסק.</p>}
            </div>
            <div className="flex flex-col" style={{ gap: 12 }}>
              {error?.code === 'venue_not_set' && error?.can_set
                ? <MainBtn onClick={saveVenueAndPunch} disabled={savingVenue}>{savingVenue ? 'שומר מיקום…' : 'אני בעסק עכשיו – שמירת המיקום והחתמה'}</MainBtn>
                : canRetry && <MainBtn onClick={punch}>נסה שוב</MainBtn>}
              <SolidBtn onClick={() => navigate('/my-hours')}>השעות שלי</SolidBtn>
            </div>
          </>
        )}

        {state === 'idle' && (
          <>
            <div className="flex-1 flex flex-col items-center justify-center text-center" style={{ gap: 14 }}>
              <Circle filled>{icon(TAP, '#fff', 2.2)}</Circle>
              <p style={{ fontSize: 28, fontWeight: 800, margin: 0 }}>להחתמה מצמידים את הטלפון</p>
              <p style={{ fontSize: 16, color: C.soft, margin: 0 }}>לנקודת ההחתמה בכניסה, או סורקים את הקוד שעל השלט.</p>
            </div>
            <SolidBtn onClick={() => navigate('/my-hours')}>השעות שלי</SolidBtn>
          </>
        )}
      </div>
    </div>
  );
}
