import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import api from '../api';
import { useMeetingRec } from '../context/MeetingRecContext';

// Recorded meetings of a lead (Phase 160): start a recording, and read what came out of each one —
// the important details, the transcript and the audio. `kind`: 'sales' | 'production' (what a new
// recording started here is); the list shows all of the lead's recordings.
const KIND = { sales: 'פגישת מכירה', production: 'פגישת הפקה' };
const SECTIONS = [
  ['summary', 'סיכום'], ['dates', 'תאריכים ושעות'], ['guests', 'כמות אנשים'], ['prices', 'מחירים ותשלום'],
  ['special_offers', 'הצעות מיוחדות'], ['promised', 'מה הובטח'], ['event_details', 'פרטי האירוע'],
  ['open_questions', 'נשאר פתוח'], ['next_steps', 'הצעדים הבאים'],
];
// details the summary can put into the card, each only with a tap (the date is shown, never written:
// the card keeps a calendar date next to the text, and that is set in the card itself)
const FIELDS = [
  ['guest_count', 'מספר אורחים', l => [l.guest_count, l.guest_count_max].filter(Boolean).join('-')],
  ['event_time', 'שעת התחלה', l => l.event_time], ['event_end_time', 'שעת סיום', l => l.event_end_time],
  ['event_type', 'סוג אירוע', l => l.event_type], ['budget', 'תקציב', l => l.budget],
];
const fmt = (ts) => { const d = new Date(ts); const p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const mins = (s) => `${Math.max(1, Math.round((s || 0) / 60))} דק'`;

function MeetingModal({ id, lead, onClose, onLeadChanged }) {
  const [m, setM] = useState(null);
  const [showText, setShowText] = useState(false);
  const [audio, setAudio] = useState({});      // seq → url
  const [done, setDone] = useState({});        // field → true once written to the card
  const [busy, setBusy] = useState('');
  const load = useCallback(() => api.get(`/meetings/${id}`).then(r => setM(r.data)).catch(() => {}), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!m || !['recording', 'processing'].includes(m.status)) return;
    const t = setInterval(load, 4000); return () => clearInterval(t);
  }, [m, load]);

  async function setField(key, value) {
    setBusy(key);
    try { await api.patch(`/leads/${lead.id}`, { [key]: value }); setDone(d => ({ ...d, [key]: true })); onLeadChanged?.(); }
    catch { alert('העדכון לא הצליח, נסה שוב'); }
    finally { setBusy(''); }
  }
  async function play(seq) {
    try { const { data } = await api.get(`/meetings/${id}/audio/${seq}`); setAudio(a => ({ ...a, [seq]: data.url })); }
    catch (e) { alert(e.response?.data?.error || 'לא הצלחתי לפתוח את ההקלטה'); }
  }
  const retry = async () => { await api.post(`/meetings/${id}/finish`, {}); load(); };

  const s = m?.summary;
  const f = s?.fields || {};
  return createPortal(
    <div className="fixed inset-0 z-[110] bg-white flex flex-col" dir="rtl">
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 text-white" style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
        <div className="min-w-0">
          <p className="font-black text-base truncate">🎙 {m ? KIND[m.kind] : 'פגישה'} מוקלטת</p>
          {m && <p className="text-xs text-white/80">{fmt(m.started_at)} · {mins(m.seconds)}{m.started_by_name ? ` · ${m.started_by_name}` : ''}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="סגור" className="w-10 h-10 rounded-xl bg-white/15 hover:bg-white/25 font-black text-lg">×</button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4 bg-slate-50">
        <div className="max-w-2xl mx-auto space-y-3">
          {!m ? <p className="text-sm text-slate-600 text-center py-6">טוען…</p> : (<>
            {m.status === 'recording' && <p className="text-sm text-slate-700 bg-white rounded-xl border border-slate-200 p-3">ההקלטה עדיין רצה. {m.parts_done} מתוך {m.parts} חלקים כבר תומללו.</p>}
            {m.status === 'processing' && <p className="text-sm text-slate-700 bg-white rounded-xl border border-slate-200 p-3">מתמלל ומסכם… {m.parts_done} מתוך {m.parts} חלקים תומללו. זה לוקח כמה דקות.</p>}
            {m.status === 'failed' && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
                <p className="text-sm font-bold text-rose-800">{m.error || 'העיבוד נכשל'}</p>
                {m.parts > 0 && <button type="button" onClick={retry} className="mt-2 min-h-[44px] px-4 rounded-xl bg-rose-600 text-white font-bold text-sm">נסה שוב</button>}
              </div>
            )}
            {m.status === 'done' && m.error && <p className="text-sm font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">{m.error}{!s && <button type="button" onClick={retry} className="mr-2 underline">נסה שוב</button>}</p>}
            {m.kind === 'production' && m.status === 'done' && <p className="text-[13px] text-violet-900 bg-violet-50 border border-violet-200 rounded-xl p-3">התמלול נכנס ל"תיעוד פגישת הפקה" בבריף. פתח את הבריף ולחץ "מלא את הבריף מהתיעוד" כדי שהעוזר ימלא ממנו.</p>}

            {s && (f.event_date_text || FIELDS.some(([k]) => f[k])) && (
              <div className="bg-white rounded-xl border border-violet-200 p-3">
                <p className="font-black text-slate-800 text-sm mb-2">פרטים לעדכון בכרטיס</p>
                {f.event_date_text && <p className="text-sm text-slate-800 mb-1.5"><b>תאריך שנאמר:</b> {f.event_date_text} <span className="text-xs text-slate-500">(תאריך מעדכנים בכרטיס עצמו)</span></p>}
                <div className="space-y-1.5">
                  {FIELDS.filter(([k]) => f[k]).map(([k, label, cur]) => {
                    const now = String(cur(lead) ?? '').trim();
                    const same = now && now === String(f[k]).trim();
                    return (
                      <div key={k} className="flex items-center gap-2">
                        <p className="flex-1 min-w-0 text-sm text-slate-800"><b>{label}:</b> {f[k]}{now && !same && <span className="text-xs text-slate-500"> (בכרטיס היום: {now})</span>}</p>
                        {same || done[k]
                          ? <span className="text-xs font-bold text-emerald-700 shrink-0">{done[k] ? 'עודכן ✓' : 'כבר בכרטיס'}</span>
                          : <button type="button" disabled={busy === k} onClick={() => setField(k, f[k])} className="shrink-0 min-h-[40px] px-3 rounded-lg border border-violet-300 text-violet-800 font-bold text-xs hover:bg-violet-50 disabled:opacity-50">עדכן בכרטיס</button>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {s && SECTIONS.filter(([k]) => (s[k] || []).length).map(([k, title]) => (
              <div key={k} className="bg-white rounded-xl border border-slate-200 p-3">
                <p className={`font-black text-sm mb-1 ${k === 'open_questions' ? 'text-amber-700' : 'text-violet-700'}`}>{title}</p>
                <ul className="list-disc pr-4 space-y-0.5 text-sm text-slate-800">{s[k].map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>
              </div>
            ))}

            {m.transcript && (
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <button type="button" onClick={() => setShowText(v => !v)} className="w-full flex items-center justify-between font-black text-sm text-slate-800 min-h-[40px]">
                  <span>התמלול המלא</span><span className="text-slate-500 text-xs">{showText ? '▴' : '▾'}</span>
                </button>
                {showText && <p className="text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed mt-1">{m.transcript}</p>}
              </div>
            )}

            {(m.audio || []).length > 0 && (
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <p className="font-black text-sm text-slate-800 mb-1">ההקלטה</p>
                {m.audio_deleted_at && !m.audio.some(a => a.has_audio)
                  ? <p className="text-sm text-slate-600">ההקלטה נמחקה לפי מדיניות השמירה. המלל נשמר.</p>
                  : <div className="space-y-1.5">
                      {m.audio.filter(a => a.has_audio).map(a => (
                        <div key={a.seq}>
                          {audio[a.seq]
                            ? <audio controls autoPlay src={audio[a.seq]} className="w-full" />
                            : <button type="button" onClick={() => play(a.seq)} className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50">▶ חלק {a.seq + 1} · {mins(a.seconds)}</button>}
                        </div>
                      ))}
                    </div>}
              </div>
            )}
          </>)}
        </div>
      </div>
    </div>, document.body);
}

export default function MeetingsBlock({ lead, kind = 'sales', onLeadChanged }) {
  const rec = useMeetingRec();
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const leadId = lead.id;
  const load = useCallback(() => api.get('/meetings', { params: { lead_id: leadId } }).then(r => setList(r.data)).catch(() => {}), [leadId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const on = (e) => { if (!e.detail?.leadId || e.detail.leadId === leadId) load(); };
    window.addEventListener('crm:meeting-changed', on);
    return () => window.removeEventListener('crm:meeting-changed', on);
  }, [leadId, load]);
  useEffect(() => {
    if (!list.some(m => ['recording', 'processing'].includes(m.status))) return;
    const t = setInterval(load, 5000); return () => clearInterval(t);
  }, [list, load]);

  const here = rec?.active?.leadId === leadId;
  const STATUS = { recording: 'מקליט…', processing: 'מתמלל ומסכם…', failed: 'נכשל' };
  return (
    <div>
      {rec?.active ? (
        <p className="text-sm text-slate-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
          {here ? `ההקלטה רצה · ${rec.mmss}. לסיום: "סיים" בסרגל שלמטה.` : `יש הקלטה פעילה בכרטיס אחר (${rec.active.leadName}).`}
        </p>
      ) : (
        <button type="button" onClick={() => rec?.start({ leadId, leadName: lead.event_name || lead.name, kind })}
          className="w-full min-h-[44px] rounded-xl border border-rose-300 text-rose-700 font-bold text-sm hover:bg-rose-50 transition">
          🎙 הקלט {KIND[kind]}
        </button>
      )}
      {!rec?.active && rec?.error && <p className="text-xs font-bold text-rose-700 mt-1">{rec.error}</p>}
      {!rec?.active && <p className="text-[11px] text-slate-500 mt-1">הפגישה מוקלטת, מתומללת, והדברים החשובים (תאריכים, מחירים, הצעות, כמות אנשים) נכנסים לכרטיס. כדאי להגיד ללקוח שמקליטים.</p>}

      {list.length > 0 && (
        <div className="mt-2 divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
          {list.map(m => (
            <button key={m.id} type="button" onClick={() => setOpen(m.id)} className="w-full flex items-center justify-between gap-2 px-3 min-h-[48px] text-right hover:bg-slate-50">
              <span className="text-sm font-bold text-slate-800">{KIND[m.kind]} · {fmt(m.started_at)}</span>
              <span className={`text-xs shrink-0 ${m.status === 'failed' ? 'text-rose-700 font-bold' : m.status === 'done' ? 'text-slate-500' : 'text-violet-700 font-bold'}`}>
                {STATUS[m.status] || mins(m.seconds)} ‹
              </span>
            </button>
          ))}
        </div>
      )}
      {open && <MeetingModal id={open} lead={lead} onClose={() => { setOpen(null); load(); }} onLeadChanged={onLeadChanged} />}
    </div>
  );
}
