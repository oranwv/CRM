import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';

// Phase 227 — "צ'ק-אין בכניסה" inside אישורי הגעה: the guests who tapped the check-in sticker,
// grouped by event day. A day opens its own page (CheckinDayPage, Phase 236) with the people and
// their phones.
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function dayLabel(day) {
  const [y, m, d] = day.split('-').map(Number);
  return `יום ${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}.${m}.${y}`;
}
export default function CheckinSummary() {
  const [days, setDays] = useState([]);
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/checkin`;
  useEffect(() => { api.get('/checkin/days').then(r => setDays(r.data)).catch(() => {}); }, []);

  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* shown on screen anyway */ }
  }

  return (
    <div className="px-4 pt-4">
      <div className="bg-white rounded-2xl shadow-sm border border-violet-100 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="font-black text-slate-800 text-sm">צ'ק-אין בכניסה</p>
          <button onClick={copy} className="text-xs font-black px-3 py-2 rounded-xl bg-violet-100 text-violet-800">{copied ? 'הקישור הועתק' : 'העתקת הקישור למדבקה'}</button>
        </div>
        <p dir="ltr" className="text-xs text-slate-600 mt-1 text-left break-all">{url}</p>
        <p className="text-xs text-slate-600 mt-1">אורחים מצמידים את הטלפון, כותבים שם וטלפון, ונרשמים כאן לפי תאריך האירוע.</p>
        {days.length === 0
          ? <p className="text-xs text-slate-500 mt-2">עוד אין רישומים.</p>
          : (
            <div className="mt-2 divide-y divide-slate-100">
              {days.map(d => (
                <button key={d.day} onClick={() => navigate(`/rsvps/checkin/${d.day}`)} className="w-full text-right py-2.5 flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-violet-800">{dayLabel(d.day)}</span>
                    {d.events && <span className="block text-xs text-slate-600 truncate">{d.events}</span>}
                  </span>
                  <span className="shrink-0 text-xs font-black px-2.5 py-1 rounded-full bg-violet-100 text-violet-800">{d.total} הגיעו</span>
                </button>
              ))}
            </div>
          )}
      </div>
    </div>
  );
}
