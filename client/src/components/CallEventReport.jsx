import { useState, useEffect } from 'react';
import api from '../api';

// Phase 164 — the Call Event inquiries of one month: received / really new / already known from
// another channel in the 60 days before. The list is what goes to Call Event when asking for a credit.
const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const monthLabel = m => `${HE_MONTHS[parseInt(m.slice(5), 10) - 1]} ${m.slice(0, 4)}`;
const day = d => new Date(d).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', timeZone: 'Asia/Jerusalem' });
const localPhone = p => (p && p.startsWith('972') ? '0' + p.slice(3) : p || '');

export default function CallEventReport({ sourceLabels = {} }) {
  const [month, setMonth] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setError(false);
    api.get(`/analytics/call-event-report${month ? `?month=${month}` : ''}`)
      .then(r => setData(r.data))
      .catch(() => setError(true));
  }, [month]);

  const src = s => (s === 'call_event' ? 'Call Event (פנייה קודמת)' : sourceLabels[s] || s);

  function copyList() {
    const lines = [['שם', 'טלפון', 'הגיע מ-Call Event', 'כבר היה אצלנו מ-', 'בתאריך', 'ימים לפני'].join('\t')]
      .concat(data.list.map(r => [r.name || r.lead_name || '', localPhone(r.phone), day(r.arrived_at), src(r.prior_source), day(r.prior_at), r.days_before].join('\t')));
    navigator.clipboard?.writeText(lines.join('\n')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  }

  const months = data ? Array.from(new Set([data.month, ...data.months])).sort().reverse() : [];

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-violet-100 p-4" dir="rtl">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-sm font-black text-slate-700">דוח Call Event</h3>
        {data && (
          <select value={data.month} onChange={e => setMonth(e.target.value)}
                  className="text-sm border border-violet-200 rounded-lg px-2 py-1 bg-white text-slate-700">
            {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        )}
      </div>

      {error && <p className="text-sm text-red-600 mt-3">הדוח לא נטען. נסו לרענן.</p>}
      {!data && !error && <p className="text-sm text-slate-400 mt-3">טוען…</p>}

      {data && (
        <>
          <div className="grid grid-cols-3 gap-3 mt-3">
            <div className="bg-slate-50 rounded-xl p-3 text-right">
              <p className="text-2xl font-black text-slate-700">{data.received}</p>
              <p className="text-xs text-slate-500 mt-0.5">פניות שהתקבלו</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 text-right">
              <p className="text-2xl font-black text-slate-700">{data.fresh}</p>
              <p className="text-xs text-slate-500 mt-0.5">לידים חדשים</p>
            </div>
            <div className="bg-amber-50 rounded-xl p-3 text-right">
              <p className="text-2xl font-black text-amber-800">{data.duplicates}</p>
              <p className="text-xs text-amber-800 mt-0.5">כבר היו אצלי</p>
            </div>
          </div>
          <p className="text-xs text-slate-400 mt-2">
            "כבר היו אצלי": הלקוח הגיע מערוץ אחר (או בפנייה קודמת) עד {data.window_days} יום לפני הפנייה מ-Call Event.
          </p>

          {data.list.length > 0 && (
            <>
              <div className="flex items-center justify-between mt-4 mb-1">
                <p className="text-xs font-bold text-slate-600">הפניות שכבר היו אצלי</p>
                <button onClick={copyList} className="text-xs font-bold text-violet-700 hover:text-violet-900">
                  {copied ? 'הועתק' : 'העתק רשימה'}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-100">
                      <th className="py-1.5 px-1 font-semibold">שם</th>
                      <th className="py-1.5 px-1 font-semibold">טלפון</th>
                      <th className="py-1.5 px-1 font-semibold">הגיע מ-Call Event</th>
                      <th className="py-1.5 px-1 font-semibold">כבר היה אצלנו מ-</th>
                      <th className="py-1.5 px-1 font-semibold">בתאריך</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.list.map(r => (
                      <tr key={r.id} className="border-b border-slate-50">
                        <td className="py-1.5 px-1 font-bold text-slate-700">{r.name || r.lead_name || '—'}</td>
                        <td className="py-1.5 px-1 text-slate-600" dir="ltr">{localPhone(r.phone)}</td>
                        <td className="py-1.5 px-1 text-slate-600">{day(r.arrived_at)}</td>
                        <td className="py-1.5 px-1 text-slate-600">{src(r.prior_source)}</td>
                        <td className="py-1.5 px-1 text-slate-600">{day(r.prior_at)} · {r.days_before} ימים לפני</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
