// Phase 240 — תובנות פיננסיות (כספים). Look taken from אישורי הגעה: violet banner with three
// number tiles, white rounded cards, violet→green progress bars, bottom-sheet windows.
import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';

const GRAD = { background: 'linear-gradient(135deg,#7c3aed,#4f46e5)' };
const BAR = { background: 'linear-gradient(90deg,#7c3aed,#10b981)' };
const card = 'bg-white rounded-2xl shadow-sm border border-violet-100 px-4 py-3.5';
const btnGhost = 'flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold disabled:opacity-50';
const btnMain = 'flex-1 py-2.5 rounded-xl text-white text-sm font-black disabled:opacity-50';
const nis = (n) => `${Number(n || 0).toLocaleString('he-IL', { maximumFractionDigits: Math.abs(Number(n)) < 100 && Number(n) % 1 ? 2 : 0 })} ₪`;

function Bars({ rows, render }) {
  const max = Math.max(1, ...rows.map(r => r.amount));
  return (
    <div className="space-y-2.5">
      {rows.map((r, i) => (
        <div key={r.key || r.label || i}>
          <div className="flex justify-between gap-2 text-xs font-bold mb-1">
            <span className="text-slate-800 truncate">{r.label || r.name}</span>
            <span className="text-slate-500 shrink-0">{r.pct != null ? `${r.pct}% · ` : ''}{nis(r.amount)}</span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.amount / max) * 100)}%`, ...BAR }} />
          </div>
          {render && render(r)}
        </div>
      ))}
    </div>
  );
}

function TaskBadge({ task }) {
  if (!task) return null;
  return <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${task.open ? 'bg-violet-100 text-violet-700' : 'bg-emerald-100 text-emerald-700'}`}>{task.open ? 'יש משימה פתוחה' : task.done ? 'המשימה בוצעה' : 'נוצרה משימה'}</span>;
}

// "מה עושים" — who to contact, what to say, a ready email
function ActionSheet({ insight, onClose, onTask }) {
  const [a, setA] = useState(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/finance/insights/action', { params: { insight } }).then(r => setA(r.data)).catch(e => setErr(e.response?.data?.error || 'שגיאה בטעינה'));
  }, [insight]);
  const copy = (what, text) => { navigator.clipboard?.writeText(text).then(() => { setCopied(what); setTimeout(() => setCopied(''), 1800); }).catch(() => {}); };
  const mail = a?.email ? `mailto:${encodeURIComponent(a.email.to || '')}?subject=${encodeURIComponent(a.email.subject)}&body=${encodeURIComponent(a.email.body)}` : null;
  const c = a?.contact;
  return (
    <div className="fixed inset-0 bg-black/50 z-[70] flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-lg bg-white rounded-t-3xl p-6 pb-10 max-h-[92vh] overflow-y-auto" dir="rtl" onClick={e => e.stopPropagation()}>
        {!a && !err && <p className="text-center text-slate-400 text-sm py-10">טוען...</p>}
        {err && <p className="text-center text-red-500 text-sm py-10">{err}</p>}
        {a && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-800">{a.title}</h2>
                <p className="text-xs font-semibold text-amber-700 mt-0.5">{a.summary}</p>
              </div>
              <button onClick={onClose} className="text-slate-400 text-sm font-bold px-2 py-1">סגור</button>
            </div>

            {a.history?.length > 0 && (
              <div className="grid grid-cols-4 gap-2">
                {a.history.slice(-4).map((h, i, arr) => {
                  const up = i > 0 && h.amount > arr[0].amount * 1.01;
                  return (
                    <div key={h.month} className={`rounded-xl text-center py-2 ${up ? 'bg-amber-100' : 'bg-slate-50'}`}>
                      <p className={`text-sm font-black ${up ? 'text-amber-800' : 'text-slate-800'}`}>{nis(h.amount)}</p>
                      <p className={`text-[10px] font-semibold ${up ? 'text-amber-800' : 'text-slate-500'}`}>{h.label}</p>
                    </div>
                  );
                })}
              </div>
            )}

            {c && (
              <div>
                <p className="text-xs font-bold text-slate-500 mb-1">איך יוצרים קשר</p>
                <div className="border border-slate-200 rounded-xl text-sm divide-y divide-slate-100">
                  {c.phone && <div className="flex justify-between gap-3 px-3 py-2.5"><span className="font-bold">טלפון</span><span className="text-slate-600" dir="ltr">{c.phone}</span></div>}
                  {c.email && <div className="flex justify-between gap-3 px-3 py-2.5"><span className="font-bold">מייל</span><a className="text-violet-700 font-semibold break-all" href={`mailto:${c.email}`} dir="ltr">{c.email}</a></div>}
                  {c.site && <div className="flex justify-between gap-3 px-3 py-2.5"><span className="font-bold">אתר</span><a className="text-violet-700 font-semibold break-all" href={c.site} target="_blank" rel="noreferrer" dir="ltr">{c.site.replace('https://', '')}</a></div>}
                  {c.invoiceSender && <div className="flex justify-between gap-3 px-3 py-2.5"><span className="font-bold">החשבוניות מגיעות מ־</span><span className="text-slate-600 break-all" dir="ltr">{c.invoiceSender}</span></div>}
                  {c.note && !c.invoiceSender && <p className="px-3 py-2.5 text-slate-500 text-xs">{c.note}</p>}
                </div>
                {c.source && <p className={`text-[11px] mt-1 ${c.verified ? 'text-slate-400' : 'text-amber-700 font-semibold'}`}>{c.source}</p>}
              </div>
            )}

            {a.steps && (
              <div>
                <p className="text-xs font-bold text-slate-500 mb-1">מה עושים</p>
                <ol className="list-decimal pr-5 space-y-1 text-sm text-slate-700">{a.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              </div>
            )}

            {a.script && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <p className="text-xs font-bold text-slate-500">מה להגיד בטלפון</p>
                  <button onClick={() => copy('script', a.script)} className="text-violet-600 text-xs font-black px-2 py-1">{copied === 'script' ? 'הועתק ✓' : 'העתק'}</button>
                </div>
                <p className="bg-violet-50 rounded-xl p-3 text-sm leading-relaxed text-slate-700">{a.script}</p>
              </div>
            )}

            {a.email && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <p className="text-xs font-bold text-slate-500">ניסוח מייל מוכן</p>
                  <button onClick={() => copy('email', `נושא: ${a.email.subject}\n\n${a.email.body}`)} className="text-violet-600 text-xs font-black px-2 py-1">{copied === 'email' ? 'הועתק ✓' : 'העתק'}</button>
                </div>
                <div className="border border-slate-200 rounded-xl p-3 text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                  <p className="font-bold">נושא: {a.email.subject}</p>
                  {a.email.to ? <p className="text-xs text-slate-500 mb-2" dir="rtl">אל: <span dir="ltr">{a.email.to}</span></p> : <p className="text-xs text-amber-700 font-semibold mb-2">לא נמצאה כתובת מאומתת – צריך להוסיף את הכתובת ידנית.</p>}
                  {a.email.body}
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              {mail && <a href={mail} className={`${btnGhost} text-center`}>פתח במייל</a>}
              <button disabled={busy || a.task?.open} onClick={async () => { setBusy(true); await onTask([a.insight]); setBusy(false); onClose(); }} className={btnMain} style={GRAD}>
                {a.task?.open ? 'יש משימה פתוחה' : busy ? 'יוצר...' : 'צור משימה'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function IncomeCard({ income, onChanged }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const upload = async (files) => {
    if (!files?.length) return;
    setBusy(true); setMsg(null);
    const fd = new FormData();
    [...files].forEach(f => fd.append('files', f));
    try {
      const { data } = await api.post('/finance/income/upload', fd);
      setMsg({ ok: true, text: `נקראו ${data.read} שורות, נוספו ${data.added} חדשות.${data.errors?.length ? ` ${data.errors.join(' · ')}` : ''}` });
      onChanged();
    } catch (e) { setMsg({ ok: false, text: e.response?.data?.error || 'שגיאה בהעלאה' }); }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
  };
  const setting = async (body) => { await api.put('/finance/income/settings', body).catch(() => {}); onChanged(); };
  const clear = async () => {
    if (!window.confirm('למחוק את כל נתוני ההכנסות שהועלו? אי אפשר לשחזר, אבל אפשר להעלות שוב.')) return;
    await api.delete('/finance/income').catch(() => {}); onChanged();
  };
  const input = <input ref={fileRef} type="file" multiple accept=".xlsx,.xls,.csv,.pdf" className="hidden" onChange={e => upload(e.target.files)} />;
  const note = msg && <p className={`text-xs mt-2 font-semibold ${msg.ok ? 'text-emerald-600' : 'text-red-500'}`}>{msg.text}</p>;
  const bankToggle = (
    <label className="flex items-start gap-2 text-xs text-slate-600 mt-3 cursor-pointer">
      <input type="checkbox" className="mt-0.5 accent-violet-600" checked={!!income.fromBank} onChange={e => setting({ fromBank: e.target.checked })} />
      <span>לקחת הכנסות גם מדפי הבנק שאני מעלה בהתאמת החשבוניות (השורות בזכות). חל על דפים שיועלו מעכשיו.</span>
    </label>
  );

  if (!income.hasData) {
    if (income.dismissed) {
      return (
        <div className={`${card} flex items-center justify-between gap-3`}>
          {input}
          <p className="text-xs text-slate-500">תובנות על הכנסות כבויות.</p>
          <button onClick={() => setting({ dismissed: false })} className="text-violet-600 text-xs font-black px-2 py-2">להפעיל</button>
        </div>
      );
    }
    return (
      <div className={card}>
        {input}
        <p className="font-black text-slate-800 text-sm mb-1">התפלגות הכנסות</p>
        <p className="text-xs text-slate-500 leading-relaxed mb-3">רוצה להעלות נתוני הכנסות כדי לקבל תובנות? אפשר דוח מחשבונית ירוקה או מכל מערכת אחרת (אקסל או CSV), או דף חשבון בנק (PDF).</p>
        <div className="space-y-2">
          <button disabled={busy} onClick={() => fileRef.current?.click()} className={`${btnMain} w-full`} style={GRAD}>{busy ? 'מעלה...' : 'העלאת דוח הכנסות'}</button>
          <button onClick={() => setting({ dismissed: true })} className={`${btnGhost} w-full`}>לא עכשיו</button>
        </div>
        {bankToggle}
        {note}
      </div>
    );
  }
  return (
    <div className={card}>
      {input}
      <div className="flex justify-between items-baseline mb-1">
        <p className="font-black text-slate-800 text-sm">התפלגות הכנסות</p>
        <p className="text-xs font-semibold text-violet-600">{income.range.fromLabel === income.range.toLabel ? income.range.toLabel : `${income.range.fromLabel} – ${income.range.toLabel}`}</p>
      </div>
      <p className="text-xs text-slate-500 mb-3">סה"כ {nis(income.total)} · {income.count} שורות. מבוסס רק על מה שהועלה.</p>
      {income.byType.length > 1 && (<><p className="text-xs font-bold text-slate-500 mb-2">לפי סוג מסמך</p><Bars rows={income.byType} /><div className="h-3" /></>)}
      <p className="text-xs font-bold text-slate-500 mb-2">הלקוחות הגדולים</p>
      <Bars rows={income.topCustomers} />
      {income.byMonth.length > 1 && (<><p className="text-xs font-bold text-slate-500 mt-4 mb-2">לפי חודש</p><Bars rows={income.byMonth} /></>)}
      {income.byType.length > 1 && <p className="text-[11px] text-amber-700 font-semibold mt-3">שים לב: אם הדוח כולל גם חשבונית וגם קבלה על אותה עסקה, הסכום נספר פעמיים. עדיף להעלות דוח של סוג מסמך אחד.</p>}
      <div className="flex gap-2 mt-3">
        <button disabled={busy} onClick={() => fileRef.current?.click()} className={btnGhost}>{busy ? 'מעלה...' : 'העלאת דוח נוסף'}</button>
        <button onClick={clear} className={btnGhost}>מחיקת הנתונים</button>
      </div>
      {bankToggle}
      {note}
    </div>
  );
}

export default function FinanceInsightsPage() {
  const navigate = useNavigate();
  const [months, setMonths] = useState(6);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState('category');
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState('');
  const [busyAll, setBusyAll] = useState(false);
  const [showRecurring, setShowRecurring] = useState(false);
  const retry = useRef(0);

  const load = useCallback((m = months) => api.get('/finance/insights', { params: { months: m } })
    .then(r => { setData(r.data); setError(''); return r.data; })
    .catch(e => { setError(e.response?.data?.error || 'שגיאה בטעינת התובנות'); return null; }), [months]);

  useEffect(() => { retry.current = 0; load(months); }, [months, load]);
  // the AI sorts new merchants into categories in the background — look again a few times
  useEffect(() => {
    if (!data?.classifying || retry.current >= 4) return undefined;
    const t = setTimeout(() => { retry.current++; load(months); }, 6000);
    return () => clearTimeout(t);
  }, [data, load, months]);

  const say = (t) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const makeTasks = async (body) => {
    try {
      const { data: r } = await api.post('/finance/insights/tasks', body);
      say(r.created ? `נוצרו ${r.created} משימות בניהול משימות, תחת כספים` : 'לא נוצרו משימות חדשות – כבר יש משימות לתובנות האלה');
      await load(months);
    } catch (e) { say(e.response?.data?.error || 'שגיאה ביצירת המשימות'); }
  };
  const setCategory = async (merchantKey, category) => {
    await api.put('/finance/insights/category', { merchant_key: merchantKey, category }).catch(() => {});
    load(months);
  };

  const t = data?.totals;
  const tiles = data && !data.empty
    ? [{ label: `הוצאות ב${data.lastMonthLabel.split(' ')[0]}`, value: nis(t.lastMonth) }, { label: 'חיובים קבועים בחודש', value: nis(t.recurringMonthly) }, { label: 'אפשר לחסוך בשנה', value: nis(t.potentialYearly) }]
    : [{ label: 'הוצאות החודש', value: '–' }, { label: 'חיובים קבועים', value: '–' }, { label: 'אפשר לחסוך בשנה', value: '–' }];
  const openCount = data && !data.empty
    ? data.hikes.filter(h => !h.task?.open).length + data.duplicates.filter(h => !h.task?.open).length + data.newMerchants.filter(h => !h.task?.open).length + (data.small.length && !data.smallAllTask?.open ? 1 : 0)
    : 0;
  const breakdown = !data || data.empty ? [] : view === 'category' ? data.byCategory : view === 'merchant' ? data.topMerchants : data.bySource;

  return (
    <div className="min-h-screen bg-slate-50" dir="rtl">
      <div className="px-4 pt-4 pb-5" style={GRAD}>
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-white font-black text-lg">תובנות פיננסיות</h1>
          <button onClick={() => navigate('/finance')} className="text-xs font-black px-4 py-2 rounded-xl text-white" style={{ background: 'rgba(255,255,255,0.2)' }}>העלאת דפי פירוט</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {tiles.map(s => (
            <div key={s.label} className="rounded-2xl text-center py-2.5 px-1" style={{ background: 'rgba(255,255,255,0.15)' }}>
              <p className="text-white font-black text-lg leading-none">{s.value}</p>
              <p className="text-white/80 text-[10px] mt-1 font-semibold">{s.label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="px-4 py-4 space-y-3 max-w-3xl mx-auto">
        {!data && !error && <p className="text-center text-slate-400 text-sm py-10">טוען...</p>}
        {error && <p className="text-center text-red-500 text-sm py-6">{error}</p>}

        {data?.empty && (
          <div className="text-center py-10">
            <p className="text-slate-500 text-sm">עוד אין נתונים לתובנות.</p>
            <p className="text-slate-400 text-xs mt-1">התובנות נבנות מדפי הבנק והאשראי שמעלים בהתאמת החשבוניות.</p>
            <button onClick={() => navigate('/finance')} className="mt-3 text-violet-600 font-black text-sm">למסך כספים</button>
          </div>
        )}
        {data?.empty && <IncomeCard income={data.income} onChanged={() => load(months)} />}

        {data && !data.empty && (
          <>
            <div className="flex gap-2 items-center">
              {[3, 6, 12].map(m => (
                <button key={m} onClick={() => setMonths(m)} className={`px-3 py-2.5 rounded-xl text-xs border whitespace-nowrap ${months === m ? 'bg-violet-700 text-white border-violet-700 font-black' : 'bg-white text-slate-600 border-slate-200 font-bold'}`}>{m === 12 ? 'שנה' : `${m} חודשים`}</button>
              ))}
              <span className="text-[11px] text-slate-400 mr-auto">{data.range.fromLabel === data.range.toLabel ? data.range.toLabel : `${data.range.fromLabel} – ${data.range.toLabel}`}</span>
            </div>
            {data.monthsWithData < 3 && <p className="text-[11px] text-amber-700 font-semibold">יש נתונים של {data.monthsWithData} חודשים בלבד. חיובים קבועים והתייקרויות מזוהים רק אחרי 3 חודשים.</p>}

            {(data.tasks.open > 0 || data.tasks.savedYearly > 0) && (
              <button onClick={() => navigate('/task-hub')} className={`${card} w-full text-right flex items-center justify-between gap-3 hover:border-violet-300 transition`}>
                <span className="text-sm font-bold text-slate-700">{data.tasks.open} משימות כספים פתוחות{data.tasks.savedYearly > 0 ? ` · נחסך עד היום ${nis(data.tasks.savedYearly)} בשנה` : ''}</span>
                <span className="text-violet-600 text-xs font-black shrink-0">לניהול משימות</span>
              </button>
            )}

            <div className={card}>
              <div className="flex justify-between items-center gap-2 mb-3">
                <p className="font-black text-slate-800 text-sm">התפלגות הוצאות</p>
                <div className="flex gap-1">
                  {[['category', 'קטגוריה'], ['merchant', 'בית עסק'], ['source', 'מקור']].map(([k, l]) => (
                    <button key={k} onClick={() => setView(k)} className={`px-2.5 py-1.5 rounded-lg text-[11px] ${view === k ? 'bg-violet-100 text-violet-700 font-black' : 'text-slate-500 font-bold'}`}>{l}</button>
                  ))}
                </div>
              </div>
              <Bars rows={breakdown} render={view !== 'merchant' ? null : (r) => (
                <select value={Object.keys(data.categories).find(k => data.categories[k] === r.category) || 'other'} onChange={e => setCategory(r.key, e.target.value)}
                  className="mt-1 text-[11px] text-slate-500 bg-transparent border border-slate-200 rounded-lg px-1.5 py-1">
                  {Object.entries(data.categories).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              )} />
              <p className="text-[11px] text-slate-400 mt-3">סה"כ {nis(t.range)} בתקופה.{data.classifying ? ' ה-AI עדיין מסווג בתי עסק חדשים – המספרים יתעדכנו בעוד רגע.' : ''}{view === 'merchant' ? ' אפשר לתקן קטגוריה של בית עסק, והתיקון נשמר.' : ''}</p>
            </div>

            {data.byMonth.length > 1 && (
              <div className={card}>
                <p className="font-black text-slate-800 text-sm mb-3">הוצאות לפי חודש</p>
                <Bars rows={data.byMonth} />
              </div>
            )}

            <IncomeCard income={data.income} onChanged={() => load(months)} />

            <div className={card}>
              <div className="flex justify-between items-center gap-2 mb-3">
                <p className="font-black text-slate-800 text-sm">התייקרויות בחיובים קבועים</p>
                {data.hikes.length > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">+{nis(t.hikesYearly)} בשנה</span>}
              </div>
              {!data.hikes.length && <p className="text-xs text-slate-400">לא נמצאו חיובים קבועים שעלו.</p>}
              <div className="divide-y divide-slate-100">
                {data.hikes.map(h => (
                  <div key={h.insight} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex justify-between items-baseline gap-2">
                      <p className="font-black text-slate-800 text-sm truncate">{h.name}</p>
                      <p className="text-xs font-bold text-slate-500 shrink-0">{nis(h.from)} ← {nis(h.to)}</p>
                    </div>
                    <div className="flex justify-between items-center gap-2 mt-0.5 mb-2.5">
                      <p className="text-xs font-semibold text-amber-700">עלה ב-{nis(h.diffMonthly)} לחודש מ{h.sinceLabel.split(' ')[0]} · {nis(h.diffYearly)} בשנה</p>
                      <TaskBadge task={h.task} />
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => setSheet(h.insight)} className={btnGhost}>מה עושים</button>
                      <button disabled={h.task?.open} onClick={() => makeTasks({ insights: [h.insight] })} className={btnMain} style={GRAD}>צור משימה</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className={card}>
              <div className="flex justify-between items-center gap-2 mb-1">
                <p className="font-black text-slate-800 text-sm">שירותים קטנים לבדיקה</p>
                {data.small.length > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 shrink-0">{data.small.length} חיובים</span>}
              </div>
              {!data.small.length ? <p className="text-xs text-slate-400 mt-2">לא נמצאו חיובים קבועים קטנים (עד 100 ₪ לחודש).</p> : (
                <>
                  <p className="text-xs text-slate-500 mb-2">יחד {nis(t.smallMonthly)} לחודש · {nis(t.smallYearly)} בשנה</p>
                  <div className="divide-y divide-slate-100">
                    {data.small.map(s => (
                      <button key={s.insight} onClick={() => setSheet(s.insight)} className="w-full text-right flex justify-between items-center gap-3 py-2.5">
                        <span className="min-w-0">
                          <span className="block text-[13px] font-bold text-slate-800 truncate">{s.name}</span>
                          <span className="block text-[11px] text-slate-500">כל חודש, {s.months} חודשים{s.perMonth > 1 ? ` · ${s.perMonth} חיובים בחודש` : ''} · {s.source}{s.card ? ` ${s.card}` : ''}</span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0"><TaskBadge task={s.task} /><span className="text-[13px] font-black text-slate-800">{nis(s.monthly)}</span></span>
                      </button>
                    ))}
                  </div>
                  <button disabled={data.smallAllTask?.open} onClick={() => makeTasks({ smallAll: true })} className={`${btnGhost} w-full mt-1.5`}>{data.smallAllTask?.open ? 'יש משימת בדיקה פתוחה' : 'צור משימת בדיקה לכולם'}</button>
                </>
              )}
            </div>

            {(data.duplicates.length > 0 || data.newMerchants.length > 0 || t.fees > 0) && (
              <div className={card}>
                <p className="font-black text-slate-800 text-sm mb-2">עוד דברים ששווה לבדוק</p>
                <div className="space-y-1">
                  {data.duplicates.map(d => (
                    <button key={d.insight} onClick={() => setSheet(d.insight)} className="w-full text-right text-xs leading-relaxed text-slate-700 py-1.5 flex justify-between gap-2 items-center">
                      <span><span className="font-black text-red-700">חיוב כפול: </span>{d.name}, {nis(d.amount)} פעמיים</span><TaskBadge task={d.task} />
                    </button>
                  ))}
                  {data.newMerchants.map(n => (
                    <button key={n.insight} onClick={() => setSheet(n.insight)} className="w-full text-right text-xs leading-relaxed text-slate-700 py-1.5 flex justify-between gap-2 items-center">
                      <span><span className="font-black text-violet-700">בית עסק חדש: </span>{n.name}, {nis(n.amount)}</span><TaskBadge task={n.task} />
                    </button>
                  ))}
                  {t.fees > 0 && <p className="text-xs leading-relaxed text-slate-700 py-1.5"><span className="font-black text-emerald-700">עמלות בנק ואשראי: </span>{nis(t.fees)} בתקופה</p>}
                </div>
              </div>
            )}

            {data.recurring.length > 0 && (
              <div className={card}>
                <button onClick={() => setShowRecurring(v => !v)} className="w-full flex justify-between items-center py-1">
                  <span className="font-black text-slate-800 text-sm">כל החיובים הקבועים ({data.recurring.length})</span>
                  <span className="text-violet-600 text-xs font-black">{showRecurring ? 'הסתר' : 'הצג'}</span>
                </button>
                {showRecurring && (
                  <div className="divide-y divide-slate-100 mt-2">
                    {data.recurring.map(r => (
                      <div key={r.key} className="flex justify-between items-center gap-3 py-2">
                        <span className="min-w-0">
                          <span className="block text-[13px] font-bold text-slate-800 truncate">{r.name}</span>
                          <span className="block text-[11px] text-slate-500">{r.category} · {r.months} חודשים{r.usage ? ' · משתנה לפי צריכה' : ''}</span>
                        </span>
                        <span className="text-left shrink-0"><span className="block text-[13px] font-black text-slate-800">{nis(r.monthly)}</span><span className="block text-[10px] text-slate-400">{nis(r.yearly)} בשנה</span></span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {openCount > 0 && (
              <button disabled={busyAll} onClick={async () => { setBusyAll(true); await makeTasks({ all: true }); setBusyAll(false); }} className="w-full py-3 rounded-xl text-white text-sm font-black disabled:opacity-50" style={GRAD}>
                {busyAll ? 'יוצר משימות...' : `צור משימות מכל התובנות (${openCount})`}
              </button>
            )}
          </>
        )}
      </div>

      {sheet && <ActionSheet insight={sheet} onClose={() => setSheet(null)} onTask={(keys) => makeTasks({ insights: keys })} />}
      {toast && <div className="fixed bottom-24 inset-x-0 z-50 flex justify-center px-4 pointer-events-none"><div className="bg-slate-900 text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-lg">{toast}</div></div>}
    </div>
  );
}
