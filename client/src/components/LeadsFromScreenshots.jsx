// "הוסף לידים מצילומי מסך" inside the ליד חדש window (Phase 198, Oran 3.12.2026).
// Pick screenshots → the server reads them (POST /leads/read-screenshots) → a confirmation list
// where every field can be fixed → the checked leads are created through the ordinary POST /leads
// and each one's screenshots are attached to its files.
import { useRef, useState } from 'react';
import api from '../api';

const SOURCE_LABEL = { instagram: 'אינסטגרם', facebook: 'פייסבוק', whatsapp: 'וואטסאפ', website_form: 'אתר (טופס)', call_event: 'Call Event', manual: 'ידני' };
const isoToIL = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
function ilToIso(str) {
  const m = (str || '').trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (!m) return null;
  let [, d, mo, y] = m.map(Number);
  if (y < 100) y += 2000;
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const inCls = 'w-full border border-violet-200 bg-white rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-violet-400 transition';

export default function LeadsFromScreenshots({ assignedTo, onCancel, onDone }) {
  const fileRef = useRef(null);
  const [files, setFiles]   = useState([]);
  const [rows, setRows]     = useState(null);   // null = nothing read yet
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState('');
  const [error, setError]   = useState('');

  async function pick(e) {
    const picked = [...(e.target.files || [])].filter(f => f.type.startsWith('image/')).slice(0, 12);
    e.target.value = '';
    if (!picked.length) return;
    setFiles(picked); setRows(null); setError(''); setReading(true);
    try {
      const fd = new FormData();
      picked.forEach(f => fd.append('images', f));
      const { data } = await api.post('/leads/read-screenshots', fd, { timeout: 120000 });
      setRows((data.leads || []).map(l => ({
        ...l, event_date_il: isoToIL(l.event_date), guest_count: l.guest_count ?? '', email: l.email || '', event_type: l.event_type || '',
        notes: [l.origin_label ? `מקור הפנייה: ${l.origin_label}` : '', l.notes || ''].filter(Boolean).join('\n'),
        checked: !l.existing && !!l.name && !!l.phone,
      })));
    } catch (err) {
      setError(err.response?.data?.error || 'קריאת התמונות נכשלה, נסה שוב');
    }
    setReading(false);
  }

  const upd = (i, patch) => setRows(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const chosen = (rows || []).filter(r => r.checked);
  const missing = chosen.some(r => !r.name.trim() || !r.phone.trim());

  async function addAll() {
    setError('');
    const created = [], failed = [];
    for (let n = 0; n < chosen.length; n++) {
      const r = chosen[n];
      setSaving(`מוסיף ${n + 1} מתוך ${chosen.length}...`);
      try {
        const iso = ilToIso(r.event_date_il);
        const payload = {
          name: r.name.trim(), phone: r.phone.trim(), email: r.email.trim() || '', event_name: '',
          event_date: iso, event_date_text: r.event_date_il.trim() || null, event_type: r.event_type.trim() || '',
          source: r.source, priority: 'normal', notes: r.notes.trim(),
        };
        if (String(r.guest_count).trim()) payload.guest_count = String(r.guest_count).trim();
        if (assignedTo) payload.assigned_to = assignedTo;
        const { data: lead } = await api.post('/leads', payload);
        created.push(lead);
        // The screenshots stay with the lead, so the original conversation can be opened later.
        for (const idx of r.images || []) {
          const f = files[idx];
          if (!f) continue;
          try { const fd = new FormData(); fd.append('file', f); await api.post(`/leads/${lead.id}/files`, fd); } catch { /* the lead itself is saved */ }
        }
      } catch (err) {
        failed.push(`${r.name || r.phone}: ${err.response?.data?.error || 'שגיאה בשמירה'}`);
      }
    }
    setSaving('');
    if (failed.length) {
      setError(`לא נוספו: ${failed.join(' · ')}`);
      // keep only what failed on screen
      const okPhones = new Set(created.map(c => c.phone));
      setRows(rs => rs.filter(r => !(r.checked && okPhones.has(r.phone.trim()))));
      if (created.length) onDone(created, { keepOpen: true });
      return;
    }
    onDone(created, {});
  }

  return (
    <div className="px-5 py-4 space-y-3" dir="rtl">
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={pick} />

      {rows === null && !reading && (
        <>
          <p className="text-sm text-slate-600 leading-relaxed">
            בחר צילומי מסך של פניות — שיחה באינסטגרם, וואטסאפ או פייסבוק, או אימייל עם פרטי לקוח. אפשר כמה תמונות יחד, גם של כמה לקוחות.
            המערכת תקרא את הפרטים ותציג אותם לאישור לפני שמשהו נשמר.
          </p>
          <button type="button" onClick={() => fileRef.current?.click()}
            className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-bold py-3 rounded-2xl">📷 בחר תמונות</button>
        </>
      )}

      {reading && <p className="text-sm text-violet-700 font-semibold py-6 text-center">קורא {files.length} תמונות... זה לוקח כמה שניות</p>}

      {rows !== null && !reading && (
        <>
          <p className="font-bold text-slate-800">
            {rows.length ? `${rows.length === 1 ? 'נמצא ליד אחד' : `נמצאו ${rows.length} לידים`} ${files.length === 1 ? 'בתמונה אחת' : `ב-${files.length} תמונות`}` : 'לא נמצאו פרטי לקוח בתמונות'}
          </p>
          {rows.map((r, i) => (
            <div key={i} className={`rounded-2xl border-2 p-3 space-y-2 ${r.checked ? 'border-violet-300 bg-violet-50/60' : 'border-slate-200 bg-slate-50'}`}>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={r.checked} onChange={e => upd(i, { checked: e.target.checked })} className="w-5 h-5 accent-violet-600" />
                <span className="font-bold text-slate-800 flex-1 min-w-0 truncate">{r.name || 'ללא שם'}</span>
                <span className="text-xs text-slate-400 shrink-0">{(r.images || []).length === 1 ? 'תמונה אחת' : `${(r.images || []).length} תמונות`}</span>
              </label>
              {r.existing && (
                <p className="text-xs font-semibold text-amber-800 bg-amber-100 border border-amber-200 rounded-lg px-2 py-1.5">
                  ⚠️ הטלפון הזה כבר שייך לליד קיים: {r.existing.name || `#${r.existing.id}`}. סמן רק אם אתה רוצה לפתוח ליד נוסף.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div><span className="text-[11px] font-bold text-slate-400">שם</span>
                  <input value={r.name} onChange={e => upd(i, { name: e.target.value })} className={inCls} /></div>
                <div><span className="text-[11px] font-bold text-slate-400">טלפון</span>
                  <input value={r.phone} onChange={e => upd(i, { phone: e.target.value })} dir="ltr" inputMode="tel"
                    className={`${inCls} ${r.checked && !r.phone.trim() ? 'border-red-400' : ''}`} placeholder="חסר טלפון" /></div>
                <div><span className="text-[11px] font-bold text-slate-400">סוג אירוע</span>
                  <input value={r.event_type} onChange={e => upd(i, { event_type: e.target.value })} className={inCls} /></div>
                <div><span className="text-[11px] font-bold text-slate-400">תאריך אירוע</span>
                  <input value={r.event_date_il} onChange={e => upd(i, { event_date_il: e.target.value })} dir="ltr" placeholder="DD/MM/YYYY" className={inCls} /></div>
                <div><span className="text-[11px] font-bold text-slate-400">מוזמנים</span>
                  <input value={r.guest_count} onChange={e => upd(i, { guest_count: e.target.value })} dir="ltr" inputMode="numeric" className={inCls} /></div>
                <div><span className="text-[11px] font-bold text-slate-400">מקור</span>
                  <select value={r.source} onChange={e => upd(i, { source: e.target.value })} className={inCls}>
                    {Object.entries(SOURCE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select></div>
              </div>
              <div><span className="text-[11px] font-bold text-slate-400">אימייל</span>
                <input value={r.email} onChange={e => upd(i, { email: e.target.value })} dir="ltr" className={inCls} /></div>
              <div><span className="text-[11px] font-bold text-slate-400">הערה</span>
                <textarea value={r.notes} onChange={e => upd(i, { notes: e.target.value })} rows={2} className={`${inCls} resize-none`} /></div>
            </div>
          ))}
          <button type="button" onClick={() => fileRef.current?.click()} className="text-sm font-semibold text-violet-700 hover:underline">בחר תמונות אחרות</button>
        </>
      )}

      {error && <p className="text-sm text-red-600 font-semibold">{error}</p>}
      {rows !== null && !reading && missing && <p className="text-xs text-red-600">לליד מסומן חייבים להיות שם וטלפון.</p>}

      <div className="flex gap-2 pt-1">
        <button type="button" onClick={onCancel} disabled={!!saving}
          className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2.5 rounded-2xl disabled:opacity-50">חזרה לטופס</button>
        {rows !== null && !reading && rows.length > 0 && (
          <button type="button" onClick={addAll} disabled={!chosen.length || missing || !!saving}
            className="flex-1 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-bold py-2.5 rounded-2xl disabled:opacity-40">
            {saving || (chosen.length === 1 ? 'הוסף ליד אחד' : `הוסף ${chosen.length} לידים`)}
          </button>
        )}
      </div>
    </div>
  );
}
