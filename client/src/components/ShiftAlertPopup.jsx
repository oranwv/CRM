import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { openLead } from '../utils/openLead';
import { canUseShifts } from './ShiftSchedule';

// Phase 144 — "דחוף! המלצר ביטל": a worker cancelled a shift. Red window for the managers (and the
// event's production manager) until they press "ראיתי". The same alert goes out on WhatsApp.
const POLL_MS = 60_000;

function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.25, 0.5].forEach(at => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.18);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.2);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1000);
  } catch {}
}

export default function ShiftAlertPopup() {
  const navigate = useNavigate();
  const [alerts, setAlerts] = useState([]);
  const seenRef = useRef(new Set());

  const load = useCallback(() => {
    if (!localStorage.getItem('crm_token') || !canUseShifts()) return;
    api.get('/shifts/alerts').then(r => {
      const list = r.data.alerts || [];
      if (list.some(a => !seenRef.current.has(a.id))) beep();
      list.forEach(a => seenRef.current.add(a.id));
      setAlerts(list);
    }).catch(() => {});
  }, []);
  useEffect(() => { load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);

  const cur = alerts[0];
  if (!cur) return null;
  async function seen() {
    await api.post(`/shifts/alerts/${cur.id}/seen`).catch(() => {});
    setAlerts(a => a.filter(x => x.id !== cur.id));
  }
  return (
    <div className="fixed bottom-4 inset-x-4 sm:left-auto sm:right-4 sm:w-96 z-[80]" dir="rtl">
      <div className="rounded-2xl border-2 border-red-400 bg-red-50 shadow-2xl p-4">
        <div className="text-base font-black text-red-700">🚨 {cur.title}</div>
        <div className="text-sm text-red-800 mt-1 whitespace-pre-line leading-relaxed">{cur.body}</div>
        <div className="flex gap-2 mt-3 flex-wrap">
          <button onClick={() => { seen(); openLead(navigate, cur.lead_id); }}
            className="px-3 py-1.5 rounded-lg text-sm font-black text-white bg-red-600 hover:bg-red-700">פתח את הסידור</button>
          {cur.kind === 'waiting' && cur.offer_id && (
            <button onClick={async () => { await api.post(`/shifts/offers/${cur.offer_id}/release`).catch(() => {}); setAlerts(a => a.filter(x => x.id !== cur.id)); }}
              className="px-3 py-1.5 rounded-lg text-sm font-bold text-red-700 border border-red-300 bg-white">שחרר את המקום</button>
          )}
          <button onClick={seen} className="px-3 py-1.5 rounded-lg text-sm font-bold text-red-700 border border-red-300 bg-white">ראיתי</button>
          {alerts.length > 1 && <span className="text-xs text-red-500 self-center mr-auto">ועוד {alerts.length - 1}</span>}
        </div>
      </div>
    </div>
  );
}
