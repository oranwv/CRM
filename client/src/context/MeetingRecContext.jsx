import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import api from '../api';

// Meeting recorder (Phase 160) — records a whole meeting with a customer from the browser.
// It lives above the pages, so moving around the CRM does not stop a recording.
//
// The recording is cut into parts of PART_MS: every part is a complete audio file that is
// uploaded as soon as it is ready (and retried until it gets through). A one-hour meeting is
// therefore ~15 small uploads instead of one huge one, and a closed tab or a dead battery
// loses at most the last part. When the user ends the meeting the server joins and summarises.
//
// A browser cannot keep the microphone when the phone's screen is off — a screen wake lock keeps
// the screen on while recording. Recording with the screen off is the dialer app's job.
const PART_MS = 4 * 60 * 1000;
const Ctx = createContext(null);
export const useMeetingRec = () => useContext(Ctx);

const pickMime = () => ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
  .find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';

export function MeetingRecProvider({ children }) {
  const [active, setActive]   = useState(null);   // { id, leadId, leadName, kind, phase: 'recording' | 'finishing' }
  const [elapsed, setElapsed] = useState(0);
  const [waiting, setWaiting] = useState(0);      // parts not uploaded yet
  const [error, setError]     = useState('');
  const r = useRef({ stream: null, rec: null, mime: '', seq: 0, queue: [], pumping: false, stopping: false, id: null, startedAt: 0, partAt: 0, partTimer: null, tick: null, wake: null, leadId: null });

  const pump = useCallback(async () => {
    const s = r.current;
    if (s.pumping) return;
    s.pumping = true;
    let delay = 3000;
    while (s.queue.length) {
      const part = s.queue[0];
      try {
        const fd = new FormData();
        fd.append('audio', part.blob, `part-${part.seq}.${s.mime.includes('mp4') ? 'm4a' : s.mime.includes('ogg') ? 'ogg' : 'webm'}`);
        fd.append('seq', String(part.seq));
        fd.append('seconds', String(part.seconds));
        await api.post(`/meetings/${part.id}/chunks`, fd, { timeout: 120000 });
        s.queue.shift(); setWaiting(s.queue.length); setError(''); delay = 3000;
      } catch (e) {
        if (e.response?.status === 404 || e.response?.status === 409 || e.response?.status === 400) { s.queue.shift(); setWaiting(s.queue.length); continue; }
        setError('אין חיבור – ההקלטה ממשיכה, החלקים יעלו כשהחיבור יחזור');
        await new Promise(res => setTimeout(res, delay));
        delay = Math.min(delay * 2, 30000);
      }
    }
    s.pumping = false;
    if (s.stopping && s.id) finish();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function finish() {
    const s = r.current;
    const id = s.id, leadId = s.leadId, seconds = Math.round((Date.now() - s.startedAt) / 1000);
    s.id = null; s.stopping = false;
    try { await api.post(`/meetings/${id}/finish`, { seconds }); } catch { /* the server sweeps it up by itself */ }
    setActive(null); setElapsed(0);
    window.dispatchEvent(new CustomEvent('crm:meeting-changed', { detail: { id, leadId } }));
  }

  function startPart() {
    const s = r.current;
    const rec = new MediaRecorder(s.stream, { ...(s.mime ? { mimeType: s.mime } : {}), audioBitsPerSecond: 32000 });
    const chunks = []; const seq = s.seq++; const id = s.id;
    s.partAt = Date.now();
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const seconds = Math.max(1, Math.round((Date.now() - s.partAt) / 1000));
      const blob = new Blob(chunks, { type: rec.mimeType || s.mime || 'audio/webm' });
      if (blob.size) { s.queue.push({ id, seq, blob, seconds }); setWaiting(s.queue.length); }
      if (s.stopping) { s.stream?.getTracks().forEach(t => t.stop()); s.stream = null; if (!s.queue.length && !s.pumping) finish(); else pump(); }
      else { startPart(); pump(); }
    };
    s.rec = rec;
    rec.start(1000);
    clearTimeout(s.partTimer);
    s.partTimer = setTimeout(() => { try { if (rec.state === 'recording') rec.stop(); } catch { /* noop */ } }, PART_MS);
  }

  const keepAwake = useCallback(async () => {
    try { if ('wakeLock' in navigator && r.current.id && document.visibilityState === 'visible') r.current.wake = await navigator.wakeLock.request('screen'); } catch { /* not supported / refused */ }
  }, []);

  async function start({ leadId, leadName, kind }) {
    if (r.current.id) return false;
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setError('הדפדפן לא תומך בהקלטה'); return false; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) { setError(e.name === 'NotAllowedError' ? 'הגישה למיקרופון נדחתה' : 'שגיאה בפתיחת המיקרופון'); return false; }
    try {
      const { data } = await api.post('/meetings', { lead_id: leadId, kind });
      const s = r.current;
      Object.assign(s, { stream, mime: pickMime(), seq: 0, queue: [], stopping: false, id: data.id, leadId, startedAt: Date.now() });
      setActive({ id: data.id, leadId, leadName, kind, phase: 'recording' });
      setElapsed(0); setWaiting(0);
      clearInterval(s.tick);
      s.tick = setInterval(() => setElapsed(Math.round((Date.now() - s.startedAt) / 1000)), 1000);
      startPart();
      keepAwake();
      window.dispatchEvent(new CustomEvent('crm:meeting-changed', { detail: { id: data.id, leadId } }));
      return true;
    } catch (e) {
      stream.getTracks().forEach(t => t.stop());
      setError(e.response?.data?.error || 'לא הצלחתי להתחיל הקלטה');
      return false;
    }
  }

  function stop() {
    const s = r.current;
    if (!s.id || s.stopping) return;
    s.stopping = true;
    clearTimeout(s.partTimer); clearInterval(s.tick);
    try { s.wake?.release(); } catch { /* noop */ } s.wake = null;
    setActive(a => (a ? { ...a, phase: 'finishing' } : a));
    try { if (s.rec?.state === 'recording') s.rec.stop(); else if (!s.queue.length && !s.pumping) finish(); } catch { finish(); }
  }

  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') keepAwake(); };
    const onLeave = (e) => { if (r.current.id) { e.preventDefault(); e.returnValue = ''; } };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', onLeave);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('beforeunload', onLeave); };
  }, [keepAwake]);

  const mmss = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  return <Ctx.Provider value={{ active, elapsed, mmss, waiting, error, start, stop, clearError: () => setError('') }}>{children}</Ctx.Provider>;
}

// The small bar that stays on screen during a recording, on every page.
export function MeetingRecBar() {
  const m = useMeetingRec();
  if (!m?.active) return null;
  const fin = m.active.phase === 'finishing';
  return (
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[115] w-[min(92vw,26rem)] rounded-2xl shadow-xl border border-rose-300 bg-white px-3 py-2" dir="rtl">
      <div className="flex items-center gap-2">
        <span className={`w-3 h-3 rounded-full shrink-0 ${fin ? 'bg-slate-400' : 'bg-rose-600 animate-pulse'}`} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-black text-slate-800 truncate">{fin ? 'מעלה ומסכם את הפגישה…' : `מקליט פגישה · ${m.mmss}`}</p>
          <p className="text-xs text-slate-600 truncate">{m.active.leadName}{m.waiting > 0 ? ` · ${m.waiting} חלקים מחכים להעלאה` : ''}</p>
        </div>
        {!fin && <button type="button" onClick={m.stop} className="shrink-0 min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm">סיים</button>}
      </div>
      {!fin && <p className="text-[11px] text-slate-500 mt-1">להשאיר את המסך דלוק ואת ה-CRM פתוח. ההקלטה נשמרת כל 4 דקות.</p>}
      {m.error && <p className="text-[11px] font-bold text-rose-700 mt-1">{m.error}</p>}
    </div>
  );
}
