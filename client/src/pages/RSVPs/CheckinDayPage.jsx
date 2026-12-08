import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../../api';

// Phase 233 — the arrivals of one event day as a page of its own (/rsvps/checkin/:day), in the dark
// look of the guest check-in screen (Phase 227), with a search by name or phone. Oran: "שהגרפיקה
// תהיה בסגנון של האישור הגעה של האנשים, שכשנפתחת רשימה זה יהיה בדף נפרד ובפנים תהיה אפשרות של
// חיפוש לפי שם או טלפון".
const C = { bg: '#120c2b', panel: '#1e1640', halo: '#241a52', line: '#5d5294', soft: '#d2cefd' };
const GRADIENT = 'linear-gradient(135deg, #7c5cff, #d946ef)';
const HE = "'Rubik', system-ui, sans-serif";
const NUM = "'Manrope', 'Rubik', system-ui, sans-serif";
const FONTS = 'https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;700;800&family=Manrope:wght@700;800&display=swap';

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function dayLabel(day) {
  const [y, m, d] = day.split('-').map(Number);
  return `יום ${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}.${m}.${y}`;
}
const localPhone = p => (p && p.startsWith('972') ? '0' + p.slice(3) : p);
const time = iso => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
const digits = s => String(s || '').replace(/\D/g, '');

export default function CheckinDayPage() {
  const { day } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!document.getElementById('clock-fonts')) {
      const l = document.createElement('link');
      l.id = 'clock-fonts'; l.rel = 'stylesheet'; l.href = FONTS;
      document.head.appendChild(l);
    }
    api.get(`/checkin/day/${day}`).then(r => setData(r.data)).catch(() => setData({ people: [], lists: [] }));
  }, [day]);

  const people = data?.people || [];
  const shown = useMemo(() => {
    const text = q.trim().toLowerCase();
    if (!text) return people;
    const num = digits(text);
    return people.filter(p =>
      p.name.toLowerCase().includes(text) ||
      (num && (digits(localPhone(p.phone)).includes(num) || digits(p.phone).includes(num))));
  }, [people, q]);

  function exportCsv() {
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['שם', 'טלפון', 'שעת הגעה', 'ברשימת המוזמנים', 'אירוע']];
    people.forEach(p => rows.push([p.name, localPhone(p.phone), time(p.created_at), p.on_list ? 'כן' : (p.list_existed ? 'לא' : ''), p.event || '']));
    const blob = new Blob(['﻿' + rows.map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `צק-אין-${day}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const lists = (data?.lists || []).filter(l => l.guests > 0);
  const chip = { background: C.panel, color: C.soft, fontSize: 14, fontWeight: 500, padding: '7px 14px', borderRadius: 999 };

  return (
    <div dir="rtl" style={{ background: C.bg, color: '#fff', fontFamily: HE, minHeight: 'calc(100vh - 44px)' }}>
      <div className="w-full max-w-lg mx-auto" style={{ padding: '18px 18px 150px' }}>
        <button onClick={() => navigate('/rsvps')} style={{ minHeight: 44, background: 'none', border: 'none', color: C.soft, fontFamily: HE, fontSize: 16, fontWeight: 500, padding: 0 }}>
          → חזרה לאישורי הגעה
        </button>

        <div className="flex items-center" style={{ gap: 16, marginTop: 10 }}>
          <div className="flex items-center justify-center rounded-full shrink-0" style={{ width: 92, height: 92, background: C.halo }}>
            <div className="flex items-center justify-center rounded-full" style={{ width: 74, height: 74, background: GRADIENT, fontFamily: NUM, fontWeight: 800, fontSize: people.length > 999 ? 22 : 28 }}>
              {data ? people.length : '…'}
            </div>
          </div>
          <div className="min-w-0">
            <h1 style={{ fontSize: 26, fontWeight: 800, margin: 0, lineHeight: 1.15 }}>{dayLabel(day)}</h1>
            <p style={{ fontSize: 16, color: C.soft, margin: '4px 0 0' }}>הגיעו ונרשמו בכניסה</p>
          </div>
        </div>

        {lists.length > 0 && (
          <div className="flex flex-wrap" style={{ gap: 8, marginTop: 16 }}>
            {lists.map(l => <span key={l.id} style={chip}>{l.name}: <span style={{ color: '#fff', fontWeight: 700 }}>{l.arrived} מתוך {l.guests}</span> ברשימה</span>)}
          </div>
        )}

        <div style={{ marginTop: 18 }}>
          <label htmlFor="ci-search" className="sr-only">חיפוש לפי שם או טלפון</label>
          <input id="ci-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="חיפוש לפי שם או טלפון"
            style={{ width: '100%', minHeight: 54, boxSizing: 'border-box', borderRadius: 16, border: `2px solid ${C.line}`, background: C.panel, color: '#fff', fontFamily: HE, fontSize: 17, fontWeight: 500, padding: '0 16px', outline: 'none' }} />
        </div>

        <div className="flex items-center justify-between" style={{ marginTop: 12, gap: 8 }}>
          <span style={{ fontSize: 14, color: C.soft }}>{q.trim() ? `${shown.length} מתוך ${people.length}` : `${people.length} אנשים`}</span>
          <button onClick={exportCsv} disabled={!people.length}
            style={{ minHeight: 44, borderRadius: 14, border: `2px solid ${C.line}`, background: 'transparent', color: '#fff', fontFamily: HE, fontSize: 15, fontWeight: 700, padding: '0 16px', opacity: people.length ? 1 : 0.4 }}>
            הורדה לאקסל
          </button>
        </div>

        <div className="flex flex-col" style={{ gap: 10, marginTop: 12 }}>
          {!data && <p style={{ textAlign: 'center', color: C.soft, padding: '32px 0' }}>טוען…</p>}
          {data && people.length === 0 && <p style={{ textAlign: 'center', color: C.soft, padding: '32px 0' }}>אין רישומים ביום הזה</p>}
          {data && people.length > 0 && shown.length === 0 && <p style={{ textAlign: 'center', color: C.soft, padding: '32px 0' }}>לא נמצא אף אחד בשם או בטלפון הזה</p>}
          {shown.map(p => (
            <div key={p.id} className="flex items-center justify-between" style={{ background: C.panel, borderRadius: 18, padding: '14px 16px', gap: 10 }}>
              <div className="min-w-0">
                <p className="truncate" style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{p.name}</p>
                <a href={`tel:${localPhone(p.phone)}`} dir="ltr" style={{ display: 'block', textAlign: 'right', fontFamily: NUM, fontSize: 15, fontWeight: 700, color: C.soft, marginTop: 2 }}>{localPhone(p.phone)}</a>
              </div>
              <div className="flex flex-col items-end shrink-0" style={{ gap: 6 }}>
                <span style={{ fontFamily: NUM, fontSize: 16, fontWeight: 800 }}>{time(p.created_at)}</span>
                {p.on_list && <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: GRADIENT, color: '#fff' }}>ברשימה</span>}
                {!p.on_list && p.list_existed && <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: '#fde68a', color: '#422006' }}>לא ברשימה</span>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
