import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api';
import { canUseShifts } from './ShiftSchedule';
import MenuFile from './MenuFile';

// Production screen (Phase 154) — the first thing the lead card shows once an event is in production.
// Everything the production manager needs before the event, in one place: highlights from the sales
// conversations, the menus with notes, the two checklists, the event brief and the files.
// The existing blocks of the card (checklist, files) are passed in as slots, so they stay one piece of code.

const fmtShekel = (n) => `₪${Math.round(Number(n)).toLocaleString('he-IL')}`;
const fmtDay = (ts) => {
  if (!ts) return '';
  const d = new Date(ts); const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}`;
};

function Card({ id, title, side, children, strong }) {
  return (
    <section id={id} className={`bg-white rounded-2xl p-4 ${strong ? 'border-2 border-violet-300' : 'border border-slate-200'}`} style={{ scrollMarginTop: 8 }}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="font-black text-slate-800 text-base">{title}</h3>
        {side}
      </div>
      {children}
    </section>
  );
}

// Free text that grows with what is written in it — nothing is ever cut or hidden.
function GrowText({ value, onChange, onBlur, placeholder, className = '' }) {
  const ref = useRef(null);
  // as tall as the text: on every change, once the fonts are in, and when the width changes
  useEffect(() => {
    const fit = () => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
    fit();
    const raf = requestAnimationFrame(fit);
    document.fonts?.ready?.then(fit).catch(() => {});
    window.addEventListener('resize', fit);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', fit); };
  }, [value]);
  return (
    <textarea ref={ref} rows={2} value={value} placeholder={placeholder}
      onChange={e => onChange(e.target.value)} onBlur={onBlur}
      className={`w-full resize-none overflow-hidden rounded-xl px-3 py-2 text-sm leading-relaxed border focus:outline-none focus:border-violet-400 text-slate-800 ${className}`} />
  );
}

function MenuCard({ leadId, menu, onChanged }) {
  const [text, setText] = useState(menu.notes || '');
  const [state, setState] = useState('');           // '' | 'saving' | 'saved' | 'error'
  const saved = useRef(menu.notes || '');
  const timer = useRef(null);
  const save = useCallback(async (v) => {
    if (v === saved.current) return;
    setState('saving');
    try {
      await api.patch(`/leads/${leadId}/production/menu-notes`, { [menu.notes_key]: v });
      saved.current = v; setState('saved'); setTimeout(() => setState(s => (s === 'saved' ? '' : s)), 2000);
    } catch { setState('error'); }
  }, [leadId, menu.notes_key]);
  const change = (v) => { setText(v); clearTimeout(timer.current); timer.current = setTimeout(() => save(v), 900); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="text-xs font-bold text-slate-500">{menu.title}{menu.from_contract ? ' · מהחוזה' : ''}</p>
      <p className={`text-[15px] font-black ${menu.name ? 'text-slate-800' : 'text-slate-400'}`}>{menu.name || 'לא נבחר עדיין'}</p>
      <div className="mt-2"><MenuFile leadId={leadId} kind={menu.key} file={menu.file} onChanged={onChanged} /></div>
      <div className="flex items-center justify-between mt-2 mb-1">
        <label className="text-xs font-bold text-slate-500">הערות ל{menu.title}</label>
        <span className={`text-[11px] font-bold ${state === 'error' ? 'text-rose-600' : 'text-emerald-600'}`}>
          {state === 'saving' ? 'שומר…' : state === 'saved' ? 'נשמר' : state === 'error' ? 'לא נשמר, נסה שוב' : ''}
        </span>
      </div>
      <GrowText value={text} onChange={change} onBlur={() => { clearTimeout(timer.current); save(text); }}
        placeholder="למשל: להחליף מנה, מה יוצא ראשון, בלי אגוזים…"
        className={text.trim() ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-dashed border-slate-300'} />
    </div>
  );
}

export default function ProductionScreen({ leadId, lead, filesCount = 0, filesSlot, checklistSlot, meetingsSlot, managerNotesSlot, actions = [], financeDocsSlot, onCreateInvoice, onOpenBrief, onOpenCard, onFilesChanged, refreshKey }) {
  const [ov, setOv]         = useState(null);
  const [error, setError]   = useState('');
  const [hlBusy, setHlBusy] = useState(false);
  const [hlError, setHlError] = useState('');
  const [toggling, setToggling] = useState(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [board, setBoard]   = useState(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const autoAsked = useRef(false);

  const load = useCallback(() => api.get(`/leads/${leadId}/production/overview`)
    .then(r => { setOv(r.data); setError(''); return r.data; })
    .catch(() => { setError('לא הצלחתי לטעון את מסך ההפקה'); return null; }), [leadId]);

  const buildHighlights = useCallback(async () => {
    setHlBusy(true); setHlError('');
    try {
      const { data } = await api.post(`/leads/${leadId}/production/highlights`);
      setOv(o => (o ? { ...o, highlights: { ...o.highlights, ...data, stale: false } } : o));
    } catch (e) { setHlError(e.response?.data?.error || 'לא הצלחתי להכין את התקציר, נסה שוב'); }
    finally { setHlBusy(false); }
  }, [leadId]);

  useEffect(() => {
    load().then(d => {
      // first time on this event: the highlights are prepared by themselves
      if (d && !d.highlights?.data && d.highlights?.source_count > 0 && !autoAsked.current) { autoAsked.current = true; buildHighlights(); }
    });
  }, [load, buildHighlights, refreshKey]);

  useEffect(() => {
    if (!canUseShifts()) return;
    api.get(`/shifts/lead/${leadId}`).then(r => setBoard(r.data)).catch(() => {});
  }, [leadId, refreshKey]);

  async function toggleCall(key) {
    if (toggling) return;
    setToggling(key);
    try { await api.post(`/leads/${leadId}/production/call-checklist/${key}`); await load(); }
    finally { setToggling(null); }
  }

  async function downloadPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const res = await api.get(`/leads/${leadId}/event-brief/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url; a.download = `כלי הפקה - ${lead.event_name || lead.name || 'אירוע'}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch { alert('לא הצלחתי להכין את ה-PDF, נסה שוב'); }
    finally { setPdfBusy(false); }
  }

  if (!ov) return <div className="max-w-3xl mx-auto p-6 text-center text-sm text-slate-500">{error || 'טוען…'}</div>;

  const a = ov.auto || {};
  const paid = !!a.full_payment_confirmed;
  const balance = a.balance === null || a.balance === undefined ? null : Number(a.balance);
  const owes = !paid && balance !== null && balance > 0;
  const days = ov.days_to_event;
  const hl = ov.highlights || {};
  const groups = hl.data?.groups || [];
  const counts = hl.data?.counts;
  const callDone = ov.call_checklist.filter(i => i.checked_at).length;
  const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const slots = board?.slots || [];
  const need = slots.reduce((n, s) => n + (Number(s.needed) || 0), 0);
  const filled = slots.reduce((n, s) => n + Math.min(Number(s.filled) || 0, Number(s.needed) || 0), 0);
  const heldCount = (board?.offers || []).filter(o => o.reserved_slot_id && o.status === 'sent').length;

  const hours = a.event_time ? `${a.event_time}${a.event_end_time ? `–${a.event_end_time}` : ''}` : '';

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-4 bg-slate-50 min-h-full" dir="rtl">

      {/* Event at a glance */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-violet-700">הפקה</p>
            <h2 className="text-xl font-black text-slate-800 leading-tight break-words">{lead.event_name || [a.event_type, a.client_name].filter(Boolean).join(' – ') || lead.name}</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              {[a.day_of_week ? `יום ${a.day_of_week}` : '', a.event_date].filter(Boolean).join(' · ') || (hours ? '' : 'עוד לא נקבע תאריך')}
              {hours && <> · <span dir="ltr" className="inline-block">{hours}</span></>}
            </p>
          </div>
          <div className="flex items-start gap-2 shrink-0">
          {days !== null && (
            <div className={`rounded-xl px-3 py-1.5 text-center shrink-0 ${days < 0 ? 'bg-slate-100 text-slate-600' : days <= 7 ? 'bg-rose-100 text-rose-700' : 'bg-violet-100 text-violet-800'}`}>
              {days === 0 ? <p className="text-sm font-black py-1">היום</p> : (<>
                <p className="text-xl font-black leading-none">{Math.abs(days)}</p>
                <p className="text-[11px] font-bold">{days > 0 ? 'ימים לאירוע' : 'ימים מאז'}</p>
              </>)}
            </div>
          )}
          {/* "+" — the actions of the event, one tap from the top of the screen (Phase 244) */}
          {actions.length > 0 && (
            <div className="relative shrink-0">
              <button type="button" onClick={() => setPlusOpen(o => !o)} aria-label="פעולות" aria-expanded={plusOpen}
                className="w-11 h-11 rounded-xl text-white text-2xl font-bold leading-none flex items-center justify-center hover:opacity-90 transition"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>+</button>
              {plusOpen && (
                <>
                  <div className="fixed inset-0 z-[59]" onClick={() => setPlusOpen(false)} />
                  <div className="absolute top-12 left-0 z-[60] bg-white rounded-xl shadow-2xl border border-slate-200 py-1 min-w-[200px]" dir="rtl">
                    {actions.map(({ label, action }) => (
                      <button key={label} type="button" onClick={() => { setPlusOpen(false); action(); }}
                        className="w-full text-right px-4 min-h-[44px] text-sm font-bold text-slate-800 hover:bg-violet-50 transition whitespace-nowrap">{label}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 mt-3">
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 min-w-0">
            <p className="text-[11px] font-bold text-slate-500">אורחים</p>
            <p className="text-base font-black text-slate-800 truncate" dir="ltr" style={{ textAlign: 'right' }}>{ov.guests || '—'}</p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 min-w-0">
            <p className="text-[11px] font-bold text-slate-500">אחראי הפקה</p>
            <p className="text-base font-black text-slate-800 truncate">{ov.event_manager || '—'}</p>
          </div>
          <div className={`rounded-xl border px-2.5 py-2 min-w-0 ${owes ? 'bg-red-50 border-red-200' : 'bg-slate-50 border-slate-200'}`}>
            <p className={`text-[11px] font-bold ${owes ? 'text-red-700' : 'text-slate-500'}`}>יתרה לגבייה</p>
            <p className={`text-[15px] font-black whitespace-nowrap ${owes ? 'text-red-700' : 'text-slate-800'}`}>{paid ? 'שולם ✓' : balance !== null ? fmtShekel(balance) : '—'}</p>
          </div>
        </div>
        <div className="flex gap-1.5 mt-3 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
          {[['prod-highlights', 'דגשים'], ['prod-menus', 'תפריטים'], ['prod-checks', "צ'ק ליסט"], ['prod-brief', 'בריף'], ['prod-files', 'קבצים']].map(([id, label]) => (
            <button key={id} type="button" onClick={() => jump(id)}
              className="shrink-0 text-[13px] font-bold px-3 py-2 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-violet-400 hover:text-violet-700 transition">{label}</button>
          ))}
        </div>
      </div>

      {/* Highlights from the sales conversations */}
      <Card id="prod-highlights" title="דגשים מהשיחות"
        side={counts ? <span className="text-[11px] font-bold text-violet-800 bg-violet-100 rounded-md px-2 py-0.5">תקציר AI · {[counts.calls ? `${counts.calls} שיחות` : '', counts.whatsapp_days ? `${counts.whatsapp_days} ימי וואטסאפ` : '', counts.notes ? `${counts.notes} הערות` : ''].filter(Boolean).join(', ')}</span> : null}>
        {hlBusy && !groups.length ? (
          <p className="text-sm text-slate-600 py-3">העוזר קורא את כל השיחות עם הלקוח ומכין תקציר…</p>
        ) : !hl.data && !hl.source_count ? (
          <p className="text-sm text-slate-600">עדיין אין שיחות, הודעות או הערות בכרטיס שאפשר לסכם.</p>
        ) : groups.length === 0 && hl.data ? (
          <p className="text-sm text-slate-600">לא מצאתי בשיחות דגשים שנוגעים לאירוע עצמו.</p>
        ) : (
          <>
            <p className="text-[13px] text-slate-600 mb-2">מה שסוכם עם הלקוח במכירה ונוגע לאירוע עצמו. ליד כל שורה כתוב מאיפה היא הגיעה.</p>
            <div className="space-y-3">
              {groups.map(g => (
                <div key={g.key}>
                  <p className={`text-xs font-black ${g.key === 'attention' ? 'text-amber-700' : 'text-violet-700'}`}>{g.title}</p>
                  <ul className="mt-0.5 space-y-0.5 pr-4 list-disc text-sm text-slate-800">
                    {g.items.map((it, i) => (
                      <li key={i} className="break-words">{it.text}{it.source && <span className="text-xs text-slate-500"> ({it.source})</span>}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}
        {hl.stale && !hlBusy && <p className="text-xs font-bold text-amber-700 mt-2">נוספו שיחות או הודעות מאז התקציר הזה.</p>}
        {hlError && <p className="text-xs text-rose-600 mt-2">{hlError}</p>}
        <div className="flex gap-2 mt-3">
          <button type="button" onClick={() => onOpenCard('info')}
            className="flex-1 min-h-[44px] rounded-xl border border-violet-300 text-violet-800 font-bold text-[13px] hover:bg-violet-50 transition">כל השיחות והתמלולים</button>
          {hl.source_count > 0 && (
            <button type="button" onClick={buildHighlights} disabled={hlBusy}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-700 font-bold text-[13px] hover:bg-slate-50 transition disabled:opacity-50">
              {hlBusy ? 'מכין…' : hl.data ? 'רענן תקציר' : 'הכן תקציר'}
            </button>
          )}
        </div>
        {hl.generated_at && <p className="text-[11px] text-slate-500 mt-1.5">עודכן {fmtDay(hl.generated_at)}</p>}
      </Card>

      {/* Menus + notes */}
      <Card id="prod-menus" title="תפריטי האירוע">
        <div className="space-y-3">
          {ov.menus.map(m => <MenuCard key={m.key} leadId={leadId} menu={m} onChanged={() => { load(); onFilesChanged?.(); }} />)}
        </div>
        <p className="text-[11px] text-slate-500 mt-2">קובץ התפריט נלקח מהקבצים של הכרטיס (האחרון מכל סוג). ההערות נכנסות גם לבריף האירוע ולדף המודפס.</p>
      </Card>

      {/* The two checklists */}
      <div id="prod-checks" style={{ scrollMarginTop: 8 }} className="space-y-4">
        <Card title="צ'ק ליסט הפקה">{checklistSlot}</Card>

        <Card title="צ'ק ליסט לשיחת ההפקה" side={<span className="text-sm font-black text-violet-700">{callDone}/{ov.call_checklist.length}</span>}>
          <p className="text-[13px] text-slate-600 mb-1">מה לעבור עליו עם הלקוח בשיחה. נושא שכבר כתוב עליו משהו בבריף מסומן "ידוע – לוודא".</p>
          <div className="space-y-0.5">
            {ov.call_checklist.map(i => {
              const on = !!i.checked_at;
              return (
                <button key={i.key} type="button" onClick={() => toggleCall(i.key)} disabled={toggling === i.key}
                  className="w-full flex items-center gap-2.5 min-h-[42px] text-right rounded-lg px-1 hover:bg-slate-50 transition disabled:opacity-60">
                  <span className={`w-5 h-5 rounded-md shrink-0 flex items-center justify-center text-white text-xs font-black ${on ? 'bg-violet-600' : 'border-2 border-slate-400'}`}>{on ? '✓' : ''}</span>
                  <span className={`flex-1 text-sm ${on ? 'text-slate-500 line-through' : 'text-slate-800 font-bold'}`}>{i.label}</span>
                  {on
                    ? <span className="text-[11px] text-slate-500 shrink-0">{[i.checked_by_name, fmtDay(i.checked_at)].filter(Boolean).join(' · ')}</span>
                    : i.known && <span className="text-[11px] font-bold text-violet-800 bg-violet-100 rounded-md px-1.5 py-0.5 shrink-0">ידוע – לוודא</span>}
                </button>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Recording of the production meeting (Phase 160) */}
      {meetingsSlot && <Card id="prod-meeting" title="הקלטת פגישת ההפקה">{meetingsSlot}</Card>}

      {/* Event brief */}
      <Card id="prod-brief" title="בריף אירוע" strong
        side={<span className="text-xs font-bold text-slate-600">מולאו {ov.brief.filled} מתוך {ov.brief.total} סעיפים</span>}>
        {ov.brief.pending > 0 && <p className="text-[13px] font-bold text-violet-800 mb-1">העוזר הציע {ov.brief.pending} פרטים למילוי – מחכים לאישור שלך בבריף.</p>}
        <p className="text-[13px] text-slate-600 mb-3">
          {ov.brief.missing.length ? <>חסרים עדיין: {ov.brief.missing.join(', ')}.</> : 'כל הסעיפים מולאו.'}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={onOpenBrief}
            className="flex-1 min-h-[44px] rounded-xl text-white font-bold text-sm" style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>פתח את הבריף</button>
          <button type="button" onClick={downloadPdf} disabled={pdfBusy}
            className="min-h-[44px] px-4 rounded-xl border border-violet-300 text-violet-800 font-bold text-sm hover:bg-violet-50 transition disabled:opacity-50">{pdfBusy ? 'מכין PDF…' : 'הדפסה / PDF'}</button>
        </div>
      </Card>

      {/* Files */}
      {/* הערות מנהל (Phase 119) — since the production screen became the first tab (Phase 154) the window
          was left only under "פרטים ופעילות"; it belongs here, inside the event's production (Oran, 8.12.2026). */}
      {managerNotesSlot}

      {/* Financial documents — issuing one was only in the old production "+" (Phase 244) */}
      {onCreateInvoice && (
        <Card id="prod-finance" title="מסמכים פיננסיים">
          {financeDocsSlot}
          <button type="button" onClick={onCreateInvoice}
            className="w-full border-2 border-dashed border-emerald-200 rounded-xl py-3 text-sm font-semibold text-center text-emerald-600 hover:border-emerald-400 hover:bg-emerald-50 transition">
            + צור מסמך (חשבונית מס / קבלה / חשבונית עסקה)
          </button>
        </Card>
      )}

      <Card id="prod-files" title={`קבצים${filesCount ? ` (${filesCount})` : ''}`}>{filesSlot}</Card>

      {/* The rest of the card — unchanged, one tap away */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 divide-y divide-slate-100">
        {[
          canUseShifts() && ['סידור עבודה', need ? `${filled} מתוך ${need} שובצו${heldCount ? ` · ${heldCount} שמור, מחכה לתשובה` : ''}` : 'עוד לא נבנה'],
          ['ספקים', ''],
          ['תשלומים', paid ? 'התקבל מלוא התשלום' : owes ? `יתרה ${fmtShekel(balance)}` : ''],
          ['פרטי לקוח, פעילות וכרטיס המכירה', ''],
        ].filter(Boolean).map(([label, note]) => (
          <button key={label} type="button" onClick={() => onOpenCard('info')}
            className="w-full flex items-center justify-between gap-2 min-h-[48px] text-right">
            <span className="font-bold text-slate-800 text-sm">{label}</span>
            <span className="text-xs text-slate-500 flex items-center gap-1.5">{note}<span aria-hidden="true">‹</span></span>
          </button>
        ))}
      </div>
    </div>
  );
}
