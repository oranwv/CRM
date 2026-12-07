import { useEffect, useState } from 'react';
import api from '../../api';

// Phase 227 — "צ'ק-אין בכניסה" inside אישורי הגעה: the guests who tapped the check-in sticker,
// grouped by event day. A day opens the list of people with their phones (Oran: "מכניס לסיכום של
// התאריך הזה באישורי הגעה את רשימת האנשים עם הטלפונים שלהם").
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function dayLabel(day) {
  const [y, m, d] = day.split('-').map(Number);
  return `יום ${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}.${m}.${y}`;
}
const localPhone = p => (p && p.startsWith('972') ? '0' + p.slice(3) : p);
const time = iso => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

function DayModal({ day, onClose }) {
  const [data, setData] = useState(null);
  useEffect(() => { api.get(`/checkin/day/${day}`).then(r => setData(r.data)).catch(() => setData({ people: [], lists: [] })); }, [day]);

  function exportCsv() {
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['שם', 'טלפון', 'שעת הגעה', 'ברשימת המוזמנים', 'אירוע']];
    data.people.forEach(p => rows.push([p.name, localPhone(p.phone), time(p.created_at), p.on_list ? 'כן' : (p.list_existed ? 'לא' : ''), p.event || '']));
    const blob = new Blob(['﻿' + rows.map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `צק-אין-${day}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-lg bg-white rounded-t-3xl p-5 pb-8 max-h-[88vh] overflow-y-auto" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-black text-slate-800">{dayLabel(day)}</h2>
          <button onClick={onClose} aria-label="סגירה" className="w-11 h-11 text-2xl leading-none text-slate-500">&times;</button>
        </div>
        {!data ? <p className="text-center text-slate-400 text-sm py-8">טוען...</p> : (
          <>
            <div className="flex flex-wrap gap-2 mb-3">
              <span className="text-xs font-black px-3 py-1.5 rounded-full bg-violet-100 text-violet-800">{data.people.length} הגיעו</span>
              {data.lists.filter(l => l.guests > 0).map(l => (
                <span key={l.id} className="text-xs font-bold px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800">{l.name}: {l.arrived} מתוך {l.guests} ברשימה</span>
              ))}
            </div>
            <button onClick={exportCsv} disabled={!data.people.length} className="w-full min-h-11 rounded-xl border-2 border-violet-600 text-violet-800 text-sm font-black mb-3 disabled:opacity-40">הורדה לאקסל</button>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
              {data.people.length === 0 && <p className="text-center text-slate-400 text-sm py-6">אין רישומים ביום הזה</p>}
              {data.people.map(p => (
                <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 text-sm truncate">{p.name}</p>
                    <a href={`tel:${localPhone(p.phone)}`} dir="ltr" className="text-xs text-slate-600 block text-right">{localPhone(p.phone)}</a>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-xs font-bold text-slate-600 tabular-nums">{time(p.created_at)}</span>
                    {p.on_list && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">ברשימה</span>}
                    {!p.on_list && p.list_existed && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">לא ברשימה</span>}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function CheckinSummary() {
  const [days, setDays] = useState([]);
  const [open, setOpen] = useState(null);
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
                <button key={d.day} onClick={() => setOpen(d.day)} className="w-full text-right py-2.5 flex items-center justify-between gap-2">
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
      {open && <DayModal day={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
