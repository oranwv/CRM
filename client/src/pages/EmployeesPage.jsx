import { useEffect, useState } from 'react';
import api from '../api';
import { ContractText } from './MyOnboardingPage';
import EmploymentContractAssistant from '../components/EmploymentContractAssistant';
import EmployeeDocButtons from '../components/EmployeeDocButtons';
import { GENDER, MARITAL, CREDITS, COORDINATION, incomeLabel } from './employees/form101';

// Phase 172 — "עובדים" (admin / manager). Stage 1: the manager opens "תהליך קליטה לעובד חדש" and
// fills in the employee's terms; each employee is a card with his status and the five onboarding
// steps. The employee's own link, the contract, form 101 and "סיום העסקה" are later stages on the
// same file (see server/routes/employees.js).
const inputCls = 'w-full min-h-11 rounded-xl border border-slate-400 bg-white px-3 text-base text-slate-900';
const labelCls = 'flex flex-col gap-1.5 text-sm font-bold text-slate-700';

const ONBOARDING = ['draft', 'sent', 'in_progress', 'waiting_approval'];
const STATUS = {
  draft:            { text: 'טרם נשלח לעובד',    cls: 'bg-slate-200 text-slate-800' },
  sent:             { text: 'נשלח, העובד טרם פתח',    cls: 'bg-slate-200 text-slate-800' },
  in_progress:      { text: 'ממתין לעובד',       cls: 'bg-amber-100 text-amber-900' },
  waiting_approval: { text: 'ממתין לאישור שלך',  cls: 'bg-violet-100 text-violet-900' },
  active:           { text: 'פעיל',              cls: 'bg-emerald-100 text-emerald-900' },
  ended:            { text: 'סיים',              cls: 'bg-slate-200 text-slate-800' },
};
const STEP_NAMES = ['פרטים אישיים', 'טופס 101', 'פנסיה', 'חתימה על החוזה', 'הסכמות'];

const dmy = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}.${m}.${y}`; };
const todayIL = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });

function Pills({ value, onChange, options }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(o => (
        <button key={String(o.value)} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={`min-h-11 rounded-xl px-2 text-sm font-bold ${value === o.value ? 'bg-violet-600 text-white' : 'bg-white border border-slate-400 text-slate-800'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Phase 175 — global pay: total gross → base salary + overtime component. Same arithmetic as the
// server (routes/employees.js, splitGlobal): hour value = base / 182; first two overtime hours of a
// day at 125%, from the third at 150%; the component is rounded up to a whole shekel.
const nis = n => Number(n).toLocaleString('he-IL', { maximumFractionDigits: 2 });
function globalSplit(total, hours, max125) {
  if (!(total > 0) || !(hours > 0) || hours > 60) return null;
  const h150 = Math.max(0, Math.round((hours - max125) * 10) / 10); // only what cannot be at 125%
  const factor = (1.25 * (hours - h150) + 1.5 * h150) / 182;
  const amount = Math.ceil(total - total / (1 + factor));
  const base = Math.round((total - amount) * 100) / 100;
  return { base, amount, hour: base / 182, h125: hours - h150, h150, needTotal: min => Math.ceil(min * (1 + factor)) };
}

// Phase 184 — the overtime hours are filled in for the manager (Oran: "רציתי שבגלובלי אתה תמלא
// אוטומטית"): the largest whole number of hours the total gross can cover while the base salary stays at
// the monthly minimum or above — at 125% up to max125 hours, the rest at 150% — capped at AUTO_MAX_HOURS
// (Phase 188, Oran: 60 was too many; 30 a month is about an hour and a half a day). More can be typed by hand.
const AUTO_MAX_HOURS = 30;
function autoGlobalHours(total, minMonthly, max125) {
  if (!(total > 0) || !(minMonthly > 0) || total <= minMonthly) return '';
  const room = (total / minMonthly - 1) * 182; // hours' worth, in units of a regular hour
  const hours = room <= 1.25 * max125 ? room / 1.25 : max125 + (room - 1.25 * max125) / 1.5;
  return String(Math.min(AUTO_MAX_HOURS, Math.floor(hours + 1e-9)));
}

// ---- the terms form: a new onboarding, or editing one that was not signed yet ------------------
function TermsModal({ employee, minWage, minMonthly, max125, onClose, onSaved }) {
  const [users, setUsers] = useState(null);
  useEffect(() => {
    api.get('/employees/users', { params: { for: employee?.id } }).then(r => setUsers(r.data.users)).catch(() => setUsers([]));
  }, [employee?.id]);
  const [f, setF] = useState(() => ({
    user_id:    employee?.user_id ? String(employee.user_id) : '',
    full_name:  employee?.full_name || '',
    phone:      employee?.phone || '',
    role_title: employee?.role_title || '',
    start_date: employee?.start_date || todayIL(),
    pay_type:   employee?.pay_type || 'hourly',
    wage:       employee?.wage != null ? String(employee.wage) : '',
    // Phase 175 — global pay is entered as the total gross; the split is computed (see globalSplit)
    gross_total: employee?.pay_type === 'global' && employee.wage != null ? String(Math.round((employee.wage + (employee.global_amount || 0)) * 100) / 100) : '',
    scope:      employee?.scope || 'shifts',
    over_18:    employee ? !!employee.over_18 : true,
    notes:      employee?.notes || '',
    // Phase 173 — what the contract needs
    job_description: employee?.job_description || '',
    supervisor:      employee?.supervisor || '',
    rest_day:        employee?.rest_day || '',
    work_days:       employee?.work_days || '',
    work_hours:      employee?.work_hours || '',
    global_amount:   employee?.global_amount != null ? String(employee.global_amount) : '',
    global_hours:    employee?.global_hours != null ? String(employee.global_hours) : '',
    has_commission:  employee?.commission_rate != null || !!employee?.extra?.commission,
    // Phase 180 — free text per topic; the AI words it into contract clauses when the form is saved
    extra: { hours: employee?.extra?.hours || '', pay: employee?.extra?.pay || '', commission: employee?.extra?.commission || '', general: employee?.extra?.general || '' },
    commission_rate: employee?.commission_rate != null ? String(employee.commission_rate) : '',
    trial_months:    employee?.trial_months != null ? String(employee.trial_months) : '3',
    non_compete:     !!employee?.non_compete,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  // Phase 184: until the manager types a number of overtime hours himself, it follows the gross
  const [hoursTyped, setHoursTyped] = useState(!!employee?.global_hours);
  const setGross = v => setF(p => ({ ...p, gross_total: v, global_hours: hoursTyped ? p.global_hours : autoGlobalHours(Number(v), minMonthly, max125) }));
  // Phase 179: the employee is picked from the system's users; his name and phone come along (still editable —
  // the contract needs the full legal name)
  function pickUser(id) {
    const u = (users || []).find(x => String(x.id) === id);
    const prev = (users || []).find(x => String(x.id) === f.user_id);
    setF(p => ({ ...p, user_id: id,
      full_name: u && (!p.full_name.trim() || p.full_name === prev?.name) ? u.name : p.full_name,
      phone: u && (!p.phone.trim() || p.phone === prev?.phone) ? u.phone : p.phone }));
  }

  const free = (k, label, placeholder) => (
    <label className={labelCls}>{label}
      <textarea className={`${inputCls} py-2`} rows={2} value={f.extra[k]} placeholder={placeholder}
        onChange={e => setF(p => ({ ...p, extra: { ...p.extra, [k]: e.target.value } }))} />
    </label>
  );
  const isGlobal = f.pay_type === 'global';
  const split = isGlobal ? globalSplit(Number(f.gross_total), Number(f.global_hours), max125) : null;
  const splitLow = !!split && f.over_18 && split.base < minMonthly;
  const wageNum = Number(f.wage);
  const belowMin = f.pay_type === 'hourly' && f.over_18 && f.wage !== '' && wageNum > 0 && wageNum < minWage;

  // draft = "שמור טיוטה": keeps whatever is typed so far (only a name is needed), no contract yet
  async function save(e, draft = false) {
    e?.preventDefault();
    if (draft && f.full_name.trim().length < 2) { setError('כדי לשמור טיוטה צריך לבחור עובד או לכתוב שם'); return; }
    setBusy(true); setError('');
    try {
      const body = {
        draft,
        ...f, user_id: f.user_id ? Number(f.user_id) : null, wage: isGlobal ? undefined : wageNum, global_amount: undefined,
        gross_total:      isGlobal ? Number(f.gross_total) : null,
        global_hours:     isGlobal ? Number(f.global_hours) : null,
        commission_rate: f.has_commission && f.commission_rate !== '' ? Number(f.commission_rate) : null,
        trial_months: Number(f.trial_months),
        extra: { ...f.extra, commission: f.has_commission ? f.extra.commission : '' },
      };
      const r = employee ? await api.put(`/employees/${employee.id}`, body) : await api.post('/employees', body);
      onSaved(r.data, draft);
    } catch (err) { setError(err.response?.data?.error || 'השמירה נכשלה'); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center" dir="rtl" onClick={onClose}>
      <form onSubmit={save} className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900">{employee ? 'עריכת פרטי העובד' : 'קליטת עובד חדש'}</h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="w-11 h-11 text-2xl leading-none text-slate-600">&times;</button>
        </div>

        <label className={labelCls}>העובד/ת (משתמש במערכת)
          <select className={inputCls} value={f.user_id} onChange={e => pickUser(e.target.value)} required disabled={!users || (employee && employee.status !== 'draft')}>
            <option value="">{users ? 'בחירה מרשימת המשתמשים' : 'טוען…'}</option>
            {(users || []).map(u => <option key={u.id} value={u.id} disabled={!!u.taken_by}>{u.name}{u.taken_by ? ` (כבר בקליטה: ${u.taken_by})` : ''}</option>)}
          </select>
        </label>
        <div className="text-sm text-slate-600">הקליטה תופיע למשתמש הזה כשתאשר את החוזה ותשלח. העובד עוד לא ברשימה? פותחים לו משתמש במסך ההגדרות, ואפשר בהרשאת "נוכחות בלבד".</div>
        <label className={labelCls}>שם מלא (כפי שיופיע בחוזה)
          <input className={inputCls} value={f.full_name} onChange={e => set('full_name', e.target.value)} autoComplete="off" required />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className={labelCls}>טלפון
            <input className={inputCls} value={f.phone} onChange={e => set('phone', e.target.value)} inputMode="tel" dir="ltr" placeholder="05X-XXXXXXX" required />
          </label>
          <label className={labelCls}>תפקיד
            <input className={inputCls} value={f.role_title} onChange={e => set('role_title', e.target.value)} placeholder="מלצר/ית, ברמן/ית…" required />
          </label>
        </div>
        <label className={labelCls}>תחילת עבודה
          <input type="date" className={inputCls} value={f.start_date} onChange={e => set('start_date', e.target.value)} required />
        </label>

        <div className={labelCls}>סוג שכר
          <Pills value={f.pay_type} onChange={v => set('pay_type', v)} options={[{ value: 'hourly', label: 'לפי שעה' }, { value: 'monthly', label: 'חודשי' }, { value: 'global', label: 'גלובלי' }]} />
        </div>
        {!isGlobal && (
          <label className={labelCls}>{f.pay_type === 'hourly' ? 'שכר לשעה (₪)' : 'שכר חודשי ברוטו (₪)'}
            <input className={inputCls} value={f.wage} onChange={e => set('wage', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" dir="ltr" required />
          </label>
        )}
        {f.pay_type === 'hourly' && f.over_18 && (
          <div className={`text-sm font-bold ${belowMin ? 'text-red-700' : 'text-slate-600'}`}>
            {belowMin ? `נמוך משכר המינימום לשעה (${minWage.toFixed(2)} ₪)` : `שכר המינימום לשעה: ${minWage.toFixed(2)} ₪`}
          </div>
        )}

        {isGlobal && (
          <>
            <label className={labelCls}>שכר ברוטו כולל לחודש, כולל השעות הנוספות (₪)
              <input className={inputCls} value={f.gross_total} onChange={e => setGross(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" dir="ltr" required />
            </label>
            <label className={labelCls}>שעות נוספות בחודש שהברוטו מכסה (מתמלא לבד, אפשר לשנות)
              <input className={inputCls} value={f.global_hours} onChange={e => { setHoursTyped(e.target.value !== ''); set('global_hours', e.target.value.replace(/[^\d.]/g, '')); }} inputMode="decimal" dir="ltr" required />
            </label>
            {!hoursTyped && f.global_hours !== '' && (
              <div className="text-sm text-amber-900 bg-amber-50 rounded-xl p-3 leading-relaxed">
                המערכת מילאה את מספר השעות לבד: עד {AUTO_MAX_HOURS} שעות נוספות בחודש (בערך שעה וחצי ביום), או פחות אם הברוטו לא מכסה יותר. כדאי שהמספר יהיה קרוב למה שהעובד עושה בפועל: גמול על שעות שלא נעשות עלול להיחשב שכר רגיל, שמגיעים עליו פנסיה ופיצויים. אפשר לשנות את המספר ביד.
              </div>
            )}
            {!hoursTyped && f.global_hours === '' && Number(f.gross_total) > 0 && (
              <div className="text-sm font-bold text-red-700">הברוטו הזה לא עולה על שכר המינימום החודשי ({nis(minMonthly)} ₪), ולכן אין בו מקום לגמול שעות נוספות.</div>
            )}
            <div className="text-sm text-slate-600 leading-relaxed">
              החישוב אוטומטי, לפי סעיף 16 לחוק שעות עבודה ומנוחה: שתי השעות הנוספות הראשונות בכל יום משולמות ב-125%, ומהשלישית ב-150%. המערכת מחשבת את כל השעות ב-125% עד {max125} שעות בחודש (שעתיים בכל יום עבודה), ורק מה שמעבר לזה ב-150%.
            </div>
            {split && (
              <div className={`rounded-xl p-3 text-sm flex flex-col gap-1 ${splitLow ? 'bg-red-50 text-red-800' : 'bg-violet-50 text-slate-900'}`} role="status">
                <div className="font-black">כך המערכת מפרקת את השכר</div>
                <div className="flex justify-between"><span>שכר יסוד (משרה מלאה, 182 שעות)</span><span className="font-bold" dir="ltr">{nis(split.base)} ₪</span></div>
                <div className="flex justify-between"><span>ערך שעה רגילה</span><span className="font-bold" dir="ltr">{nis(split.hour)} ₪</span></div>
                {split.h125 > 0 && <div className="flex justify-between"><span>{split.h125} שעות ב-125% ({nis(split.hour * 1.25)} ₪ לשעה)</span><span className="font-bold" dir="ltr">{nis(split.hour * 1.25 * split.h125)} ₪</span></div>}
                {split.h150 > 0 && <div className="flex justify-between"><span>{split.h150} שעות ב-150% ({nis(split.hour * 1.5)} ₪ לשעה)</span><span className="font-bold" dir="ltr">{nis(split.hour * 1.5 * split.h150)} ₪</span></div>}
                <div className="flex justify-between border-t border-slate-300 pt-1"><span>גמול שעות נוספות גלובלי (מעוגל למעלה)</span><span className="font-bold" dir="ltr">{nis(split.amount)} ₪</span></div>
                <div className="text-slate-600 pt-1">החישוב מניח עד שעתיים נוספות ביום. יום עם יותר משעתיים נוספות משולם בהפרש, מעבר לגמול.</div>
                {splitLow && <div className="font-bold pt-1">שכר היסוד יוצא נמוך משכר המינימום ({nis(minMonthly)} ₪). כדי לכסות את השעות האלה צריך ברוטו כולל של {nis(split.needTotal(minMonthly))} ₪ לפחות, או פחות שעות.</div>}
              </div>
            )}
            <div className="text-sm text-slate-600">שכר היסוד והגמול מופיעים בנפרד בחוזה ובתלוש. שעות מעבר למכסה משולמות בנוסף, ולכן גם עובד גלובלי מחתים נוכחות.</div>
          </>
        )}

        {free('pay', 'שכר: טקסט חופשי לחוזה (לא חובה)', 'למשל: בונוס של 500 ₪ אחרי שלושה חודשים')}
        <div className="text-sm text-slate-600">בכל תיבת "טקסט חופשי" כותבים בחופשיות, וה-AI מנסח מזה סעיפים בחוזה. בחוזה שתראה לפני השליחה הם מסומנים בסגול.</div>

        {f.pay_type !== 'global' && (
          <div className={labelCls}>היקף העבודה
            <Pills value={f.scope} onChange={v => set('scope', v)} options={[{ value: 'shifts', label: 'לפי משמרות' }, { value: 'fixed', label: 'משרה קבועה' }]} />
          </div>
        )}
        {(f.pay_type === 'global' || f.scope === 'fixed') && (
          <div className="grid grid-cols-2 gap-2">
            <label className={labelCls}>ימי העבודה
              <input className={inputCls} value={f.work_days} onChange={e => set('work_days', e.target.value)} placeholder="א׳ עד ה׳" />
            </label>
            <label className={labelCls}>שעות העבודה
              <input className={inputCls} value={f.work_hours} onChange={e => set('work_hours', e.target.value)} placeholder="09:00 עד 17:30" />
            </label>
          </div>
        )}
        {free('hours', 'שעות ומשמרות: טקסט חופשי לחוזה (לא חובה)', 'למשל: לפחות שתי משמרות סוף שבוע בחודש')}
        <div className={labelCls}>העובד/ת מעל גיל 18?
          <Pills value={f.over_18} onChange={v => set('over_18', v)} options={[{ value: true, label: 'כן' }, { value: false, label: 'לא' }]} />
        </div>
        {!f.over_18 && (
          <div className="text-sm text-amber-900 bg-amber-50 rounded-xl p-3">
            מתחת לגיל 18 אסור לשבץ למשמרות אחרי 22:00, ונדרש אישור רפואי לפני תחילת העבודה.
          </div>
        )}
        <div className="text-sm text-slate-600">נסיעות משולמות בתלוש השכר.</div>

        <h3 className="text-base font-black text-slate-900 pt-2">פרטים לחוזה</h3>
        <label className={labelCls}>עיקרי התפקיד (לא חובה)
          <textarea className={`${inputCls} py-2`} rows={2} value={f.job_description} onChange={e => set('job_description', e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className={labelCls}>הממונה הישיר
            <input className={inputCls} value={f.supervisor} onChange={e => set('supervisor', e.target.value)} placeholder="שם או תפקיד" />
          </label>
          <label className={labelCls}>יום המנוחה השבועי
            <select className={inputCls} value={f.rest_day} onChange={e => set('rest_day', e.target.value)}>
              <option value="">לא נבחר</option>
              {['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'].map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
        <label className={labelCls}>תקופת ניסיון
          <select className={inputCls} value={f.trial_months} onChange={e => set('trial_months', e.target.value)}>
            <option value="0">בלי תקופת ניסיון</option>
            {[1, 2, 3, 4, 5, 6].map(m => <option key={m} value={String(m)}>{m === 1 ? 'חודש' : `${m} חודשים`}</option>)}
          </select>
        </label>
        <div className={labelCls}>זכאי/ת לעמלות מכירה?
          <Pills value={f.has_commission} onChange={v => set('has_commission', v)} options={[{ value: false, label: 'לא' }, { value: true, label: 'כן' }]} />
        </div>
        {f.has_commission && (
          <>
            <label className={labelCls}>אחוז קבוע (% מסכום העסקה שהתקבל, לפני מע״מ). משאירים ריק אם יש מדרגות
              <input className={inputCls} value={f.commission_rate} onChange={e => set('commission_rate', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" dir="ltr" required={!f.extra.commission.trim()} />
            </label>
            {free('commission', 'מדרגות ותנאי עמלה: טקסט חופשי לחוזה', 'למשל: עד 100,000 ₪ מכירות בחודש 2%, מ-100,000 עד 200,000 ₪ 3%, מעל 200,000 ₪ 4%. האחוז חל רק על החלק שבתוך כל מדרגה')}
            <div className="text-sm text-slate-600">במדרגות כדאי לכתוב שני דברים: על איזו תקופה סופרים את המכירות (חודש, רבעון), והאם האחוז של מדרגה חל על כל המכירות או רק על החלק שבתוכה. אם זה לא כתוב, ה-AI ישאל ולא ינחש.</div>
            <div className="text-sm text-slate-600">עמלות הן חלק מהשכר: מפרישים עליהן פנסיה ופיצויים, והן נכללות בדמי חופשה ומחלה.</div>
            <label className="flex items-center gap-2.5 text-sm font-bold text-slate-700 min-h-11">
              <input type="checkbox" className="w-5 h-5 accent-violet-600" checked={f.non_compete} onChange={e => set('non_compete', e.target.checked)} />
              להוסיף סעיף: לא לפנות ללקוחות שטיפל בהם, שישה חודשים אחרי סיום העבודה
            </label>
          </>
        )}

        {free('general', 'תנאים נוספים: טקסט חופשי לחוזה (לא חובה)', 'כל דבר שסיכמתם ואין לו שדה למעלה')}
        <label className={labelCls}>הערות פנימיות (לא נכנסות לחוזה)
          <textarea className={`${inputCls} py-2`} rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} />
        </label>

        {error && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
        <button type="submit" disabled={busy || belowMin || splitLow}
          className="min-h-12 rounded-2xl bg-violet-600 text-white font-black disabled:opacity-60">
          {busy ? (Object.values(f.extra).some(t => t.trim()) ? 'שומר, ה-AI מנסח את הסעיפים…' : 'שומר…') : !employee || employee.status === 'draft' ? 'שמור והצג חוזה' : 'שמור'}
        </button>
        {(!employee || employee.status === 'draft') && (
          <button type="button" onClick={() => save(null, true)} disabled={busy}
            className="min-h-12 rounded-2xl border-2 border-violet-600 text-violet-700 font-black disabled:opacity-60">
            שמור טיוטה והמשך אחר כך
          </button>
        )}
      </form>
    </div>
  );
}

// ---- Phase 177: who the onboarding goes to — the employee's user, and the optional WhatsApp message.
// Used at the end of the contract ("אשר חוזה ושלח…") and on its own for a reminder.
function SendSection({ employee, label, onSent }) {
  const [opt, setOpt] = useState(null);
  const [userId, setUserId] = useState('');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/employees/${employee.id}/send-options`)
      .then(r => { setOpt(r.data); setUserId(r.data.user_id ? String(r.data.user_id) : ''); })
      .catch(err => setError(err.response?.data?.error || 'הטעינה נכשלה'));
  }, [employee.id]);
  async function send(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { const r = await api.post(`/employees/${employee.id}/send`, { user_id: Number(userId), notify }); onSent(r.data); }
    catch (err) { setError(err.response?.data?.error || 'השליחה נכשלה'); setBusy(false); }
  }
  return (
    <form onSubmit={send} className="flex flex-col gap-3">
      {!opt && !error && <div className="text-center text-slate-600 py-4">טוען…</div>}
      {opt && (
        <>
          {opt.user_id
            ? <div className="text-sm font-bold text-slate-900">הקליטה תופיע למשתמש: {opt.users.find(u => u.id === opt.user_id)?.name || employee.full_name}</div>
            : (
              <label className={labelCls}>המשתמש של העובד במערכת
                <select className={inputCls} value={userId} onChange={e => setUserId(e.target.value)} required>
                  <option value="">בחירת משתמש</option>
                  {opt.users.map(u => <option key={u.id} value={u.id} disabled={!!u.taken_by}>{u.name}{u.taken_by ? ` (מחובר ל${u.taken_by})` : ''}</option>)}
                </select>
              </label>
            )}
          <div className="text-sm text-slate-600 leading-relaxed">
            כשהעובד נכנס למערכת עם המשתמש שלו, מופיע לו למעלה "קליטה להשלים": פרטים אישיים וצילום ת"ז, טופס 101, פנסיה, חתימה על החוזה והסכמות.
          </div>
          <label className="flex items-start gap-2.5 text-sm font-bold text-slate-800 min-h-11 py-1.5">
            <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0 accent-violet-600" checked={notify} onChange={e => setNotify(e.target.checked)} />
            <span>לשלוח לו גם הודעת וואטסאפ ל-<span dir="ltr">{employee.phone}</span></span>
          </label>
          {notify && <div className="text-sm text-slate-800 bg-slate-100 rounded-xl p-3 whitespace-pre-wrap break-words">{opt.message}</div>}
        </>
      )}
      {error && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
      <button type="submit" disabled={busy || !opt || !userId} className="min-h-12 rounded-2xl bg-violet-600 text-white font-black px-3 disabled:opacity-60">
        {busy ? 'שולח…' : label}
      </button>
    </form>
  );
}

// ---- the contract for this employee. For an onboarding that was not sent yet this is also where it
// is sent from (Oran, 2.12.2026: fill the details → "הצג חוזה" → at the end "אשר חוזה ושלח לעובד את
// תהליך הקליטה"), so the manager always reads the contract before the employee gets it.
// Phase 234 — "שמור" for a contract the employee already has: the edits themselves are saved as they
// are made, so this only closes the round and (optionally) tells him there is a new version to read.
function SaveForEmployee({ employee, reopened, onSaved }) {
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true); setError('');
    try { const r = await api.post(`/employees/${employee.id}/contract-updated`, { notify }); onSaved(r.data); }
    catch (err) { setError(err.response?.data?.error || 'השמירה נכשלה'); setBusy(false); }
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="text-sm text-slate-700 leading-relaxed">
        {reopened ? 'החוזה פתוח לעריכה. כשתשמור, העובד יראה את הנוסח המעודכן בעמוד הקליטה שלו ויצטרך לחתום עליו שוב.' : 'העובד כבר קיבל את החוזה ועוד לא חתם. כשתשמור, הוא יראה את הנוסח המעודכן בפעם הבאה שייכנס לקרוא ולחתום.'}
      </div>
      <label className="flex items-start gap-2.5 text-sm font-bold text-slate-800 min-h-11 py-1.5">
        <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0 accent-violet-600" checked={notify} onChange={e => setNotify(e.target.checked)} />
        <span>להודיע לו בוואטסאפ שהחוזה עודכן (קישור לעמוד שלו, בלי הקובץ)</span>
      </label>
      {error && <div className="text-red-700 font-bold text-sm" role="alert">{error}</div>}
      <button type="button" onClick={save} disabled={busy} className="min-h-12 rounded-2xl bg-violet-600 text-white font-black px-3 disabled:opacity-60">{busy ? 'שומר…' : 'שמור. העובד יראה את החוזה המעודכן'}</button>
    </div>
  );
}

// Phase 235 — "הורד את החוזה ל-PDF" at the top of the contract window, before and after the signature
// (Oran, 8.12.2026). Same five-minute link as the buttons lower down: before the signature the file is
// the contract as it stands now with empty signature lines, after it the signed contract.
function ContractPdfButton({ employeeId }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }
  async function download() {
    setBusy(true); setMsg(null);
    try {
      const r = await api.post(`/employees/${employeeId}/file-link`, { which: 'contract' });
      window.location.assign(`${r.data.url}&dl=1`);
      setMsg({ ok: true, text: r.data.draft ? 'ההורדה התחילה. זה החוזה כמו שהוא עכשיו, לפני חתימה.' : 'ההורדה התחילה. זה החוזה החתום.' });
    } catch (err) { setMsg({ ok: false, text: err.response?.data?.error || 'יצירת הקובץ נכשלה. נסו שוב.' }); }
    finally { setBusy(false); }
  }
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" onClick={download} disabled={busy} className="min-h-12 rounded-2xl border-2 border-violet-600 text-violet-700 bg-white font-black px-3 disabled:opacity-60">{busy ? 'מכין את הקובץ…' : 'הורד את החוזה ל-PDF'}</button>
      {msg && <div className={`text-sm font-bold text-center ${msg.ok ? 'text-emerald-800' : 'text-red-700'}`} role="status">{msg.text}</div>}
    </div>
  );
}

function ContractModal({ employee, onClose, onSent, onEdit, onChanged, onSavedForEmployee }) {
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const loadContract = () => api.get(`/employees/${employee.id}/contract`).then(r => setC(r.data)).catch(err => setError(err.response?.data?.error || 'טעינת החוזה נכשלה'));
  useEffect(() => { loadContract(); }, [employee.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Phase 181: click any text to edit it (until the employee signs). text '' removes a clause, null restores it.
  const [saving, setSaving] = useState(false);
  const [manualEdits, setManualEdits] = useState(0);
  async function editText(key, text) {
    setSaving(true); setError('');
    try { const r = await api.put(`/employees/${employee.id}/contract-text`, { key, text }); setC(r.data); setManualEdits(n => n + 1); }
    catch (err) { setError(err.response?.data?.error || 'השמירה נכשלה'); }
    finally { setSaving(false); }
  }
  // Phase 234: a signed contract is opened for editing again; the employee will have to sign the new version
  const [reopened, setReopened] = useState(!!employee.contract_reopened);
  const [reopening, setReopening] = useState(false);
  async function reopen() {
    if (!window.confirm(`לפתוח את החוזה של ${employee.full_name} לעריכה?\n\nהחתימה הנוכחית שלו תבוטל, והגרסה החתומה תישמר בהיסטוריה. אחרי העריכה הוא יצטרך לקרוא ולחתום שוב, ועד אז הוא חוזר ל"ממתין לעובד".`)) return;
    setReopening(true); setError('');
    try { await api.post(`/employees/${employee.id}/contract-reopen`); setReopened(true); await loadContract(); onChanged?.(); }
    catch (err) { setError(err.response?.data?.error || 'פתיחת החוזה לעריכה נכשלה'); }
    finally { setReopening(false); }
  }
  const draft = employee.status === 'draft';
  const withEmployee = !draft && c && !c.signed; // he already has it and has not signed (or it was reopened)
  const missing = c ? c.missing.filter(m => !m.includes('ימלא בעצמו')) : [];
  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center" dir="rtl" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900">חוזה העסקה · {employee.full_name}</h2>
          <button onClick={onClose} aria-label="סגירה" className="w-11 h-11 text-2xl leading-none text-slate-600">&times;</button>
        </div>
        {error && !c && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
        {!c && !error && <div className="text-center text-slate-600 py-8">טוען…</div>}
        {c && (
          <>
            <ContractPdfButton employeeId={employee.id} />
            {c.signed
              ? <div className="text-sm text-emerald-900 bg-emerald-50 rounded-xl p-3 font-bold">נחתם על ידי {c.signed.name} ב-{dmy(c.signed.at)}. זה הנוסח שעליו חתם.</div>
              : (
                <div className="text-sm text-amber-900 bg-amber-50 rounded-xl p-3">
                  {draft ? 'זה החוזה שהעובד יקרא ויחתום עליו. עוברים עליו, ובסוף מאשרים ושולחים.' : 'העובד עוד לא חתם.'} הנוסח הוא טיוטה שלא עברה עורך דין. תעודת הזהות והכתובת של העובד ריקות כאן עד שהוא ממלא אותן בעצמו, לפני החתימה.
                  {missing.length > 0 && <div className="pt-1.5 font-bold">חסר להשלמה: {missing.join(' · ')}</div>}
                </div>
              )}
            {!c.signed && missing.some(m => m.includes('ח.פ.')) && (
              <div className="text-sm font-bold text-amber-900 bg-amber-50 rounded-xl p-3">מספר העוסק או הח.פ. של העסק מוזן במסך ההגדרות, תחת "פרטי העסק". אחרי השמירה שם הוא ייכנס לחוזה.</div>
            )}
            {!c.signed && c.custom?.length > 0 && (
              <div className="text-sm text-slate-900 bg-violet-100 rounded-xl p-3">
                {c.ai_failed ? 'ה-AI לא הצליח לנסח את הטקסט החופשי, ולכן הוא נכנס לחוזה כמו שכתבת. שמירה חוזרת של הפרטים תנסה שוב.' : 'הסעיפים המסומנים בסגול נוסחו על ידי ה-AI מהטקסט החופשי שכתבת. קרא אותם בעיון: הם חלק מהחוזה.'}
                {c.ai_notes?.length > 0 && (
                  <div className="pt-1.5"><span className="font-bold">שאלות של ה-AI שכדאי לסגור לפני השליחה:</span>
                    <ul className="list-disc pr-5">{c.ai_notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                  </div>
                )}
              </div>
            )}
            {!c.signed && (
              <div className={`sticky top-0 z-10 text-sm text-center rounded-xl px-3 py-2 ${error ? 'bg-red-100 text-red-800 font-bold' : 'bg-slate-100 text-slate-800'}`} role="status">
                {error || (saving ? 'שומר…' : 'לחץ על כל טקסט כדי לערוך אותו. מתחת לכל סעיף: "הוסף סעיף כאן" ו"הסר את כל הסעיף". מה ששינית מסומן בצהוב.')}
              </div>
            )}
            {!c.signed && c.stale?.length > 0 && (
              <div className="text-sm text-red-800 bg-red-50 rounded-xl p-3 flex flex-col gap-1.5">
                <div className="font-bold">פרטי העובד השתנו אחרי שערכת את הסעיפים האלה ביד, והנוסח שערכת לא התעדכן. בדוק אותם:</div>
                {c.stale.map(k => (
                  <div key={k} className="flex items-center justify-between gap-2">
                    <span>{k.startsWith('h|') ? 'כותרת' : `סעיף ${k.split('|')[1].replace('#', 'שורה ')}`}{k.startsWith('apB') ? ' (נספח ב)' : ''}</span>
                    <button type="button" onClick={() => editText(k, null)} className="min-h-11 px-2 font-bold underline">החזר לנוסח האוטומטי</button>
                  </div>
                ))}
              </div>
            )}
            <EmployeeDocButtons base={`/employees/${employee.id}`} which="contract" title={c.signed ? 'החוזה החתום כקובץ PDF' : 'החוזה כקובץ PDF (טיוטה, לפני חתימה)'} onlyFile />
            <ContractText c={c} mark={c.signed ? [] : c.custom} onEdit={c.signed ? undefined : editText} />
            {!c.signed && <EmploymentContractAssistant employeeId={employee.id} onContract={setC} manualEdits={manualEdits} />}
            {!c.signed && c.edited?.length > 0 && (
              <button type="button" onClick={async () => { for (const k of c.edited) await editText(k, null); }} className="min-h-11 text-sm font-bold text-violet-700 underline">ביטול כל העריכות שלי וחזרה לנוסח האוטומטי</button>
            )}
            {!c.signed && c.removed?.length > 0 && (
              <div className="text-sm bg-slate-100 rounded-xl p-3 flex flex-col gap-1.5">
                <div className="font-bold text-slate-900">סעיפים שהסרת:</div>
                {c.removed.map(r => (
                  <div key={r.key} className="flex items-start justify-between gap-2">
                    <span className="text-slate-700 min-w-0">{r.text.slice(0, 90)}{r.text.length > 90 ? '…' : ''}</span>
                    <button type="button" onClick={() => editText(r.key, null)} className="shrink-0 min-h-11 px-2 font-bold text-violet-700 underline">החזר</button>
                  </div>
                ))}
              </div>
            )}
            {c.signed && employee.status !== 'ended' && (
              <div className="flex flex-col gap-2 pt-3 border-t border-slate-200">
                <div className="text-sm text-slate-700 leading-relaxed">החוזה חתום, ולכן הוא נעול. כדי לשנות בו משהו פותחים אותו לעריכה: החתימה מתבטלת, הגרסה החתומה נשמרת בהיסטוריה, והעובד חותם שוב על הנוסח החדש.</div>
                <button type="button" onClick={reopen} disabled={reopening} className="min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-black disabled:opacity-60">{reopening ? 'פותח…' : 'עריכת החוזה החתום'}</button>
              </div>
            )}
            {withEmployee && (
              <div className="flex flex-col gap-3 pt-3 border-t border-slate-200">
                <button type="button" onClick={onEdit} className="min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-black">שינוי בתנאים (שכר, היקף, תפקיד)? עריכת הפרטים</button>
                <SaveForEmployee employee={employee} reopened={reopened} onSaved={onSavedForEmployee} />
              </div>
            )}
            {draft && (
              <div className="flex flex-col gap-3 pt-3 border-t border-slate-200">
                <button type="button" onClick={onEdit} className="min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-black">משהו לא נכון? חזרה לעריכת הפרטים</button>
                <SendSection employee={employee} label="אשר חוזה ושלח לעובד את תהליך הקליטה" onSent={onSent} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---- a reminder to an employee who already got his onboarding ---------------------------------
function SendModal({ employee, onClose, onSent }) {
  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center" dir="rtl" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900">תזכורת · {employee.full_name}</h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="w-11 h-11 text-2xl leading-none text-slate-600">&times;</button>
        </div>
        <SendSection employee={employee} label="שלח תזכורת" onSent={onSent} />
      </div>
    </div>
  );
}

// ---- Phase 174: the employee's file — what he filled in, for the manager who approves it --------
const Row = ({ k, v }) => (v === undefined || v === null || v === '' ? null : (
  <div className="flex justify-between gap-3 text-sm py-1 border-b border-slate-100"><span className="text-slate-600 shrink-0">{k}</span><span className="text-slate-900 font-bold text-left break-words min-w-0">{v}</span></div>
));
const H = ({ children }) => <h3 className="font-black text-slate-900 pt-3">{children}</h3>;
const Empty = () => <div className="text-sm text-slate-600">העובד עוד לא מילא את השלב הזה</div>;
const yn = b => (b ? 'כן' : 'לא');
const FileLink = ({ url, children }) => (url ? <a href={url} target="_blank" rel="noreferrer" className="min-h-11 inline-flex items-center font-bold text-violet-700 underline">{children}</a> : null);
function FileModal({ employee, onClose, onApproved }) {
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/employees/${employee.id}/file`).then(r => setF(r.data)).catch(err => setError(err.response?.data?.error || 'טעינת התיק נכשלה'));
  }, [employee.id]);
  async function approve() {
    setBusy(true); setError('');
    try { await api.post(`/employees/${employee.id}/approve`); onApproved(); }
    catch (err) { setError(err.response?.data?.error || 'האישור נכשל'); setBusy(false); }
  }
  const p = f?.personal, t = f?.form101;
  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center" dir="rtl" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-1" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900">תיק עובד · {employee.full_name}</h2>
          <button onClick={onClose} aria-label="סגירה" className="w-11 h-11 text-2xl leading-none text-slate-600">&times;</button>
        </div>
        {!f && !error && <div className="text-center text-slate-600 py-8">טוען…</div>}
        {f && (
          <>
            <H>1. פרטים אישיים</H>
            {p ? (
              <>
                <Row k="שם" v={`${p.first_name} ${p.last_name}`} /><Row k="תעודת זהות" v={p.id_number} /><Row k="תאריך לידה" v={dmy(p.birth_date)} />
                <Row k="כתובת" v={[p.street, p.city, p.zip].filter(Boolean).join(', ')} /><Row k="מייל" v={p.email} />
                <Row k="חשבון בנק" v={`${p.bank_name}, סניף ${p.bank_branch}, חשבון ${p.bank_account}`} />
                <div className="flex gap-4"><FileLink url={f.files.id_front}>צילום תעודת הזהות</FileLink><FileLink url={f.files.id_appendix}>צילום הספח</FileLink></div>
              </>
            ) : <Empty />}

            <H>2. טופס 101</H>
            {t ? (
              <>
                <Row k="שנת המס" v={t.tax_year} /><Row k="מין" v={GENDER[t.gender]} /><Row k="מצב משפחתי" v={MARITAL[t.marital]} />
                <Row k="תושב/ת ישראל" v={yn(t.resident)} /><Row k="חבר/ה בקיבוץ או מושב שיתופי" v={yn(t.kibbutz)} />
                <Row k="קופת חולים" v={t.health_fund || 'לא חבר/ה'} /><Row k="תאריך עלייה" v={t.aliya_date && dmy(t.aliya_date)} />
                {t.marital === 'married' && <Row k="בן/בת הזוג" v={`${t.spouse.first_name} ${t.spouse.last_name || ''} · ת"ז ${t.spouse.id_number || 'לא נמסר'} · ${{ none: 'אין הכנסה', work: 'עבודה / קצבה / עסק', other: 'הכנסה אחרת' }[t.spouse.income] || ''}`} />}
                {(t.children || []).map((c, i) => <Row key={i} k={`ילד/ה ${i + 1}`} v={`${c.name} · ${dmy(c.birth_date)}${c.id_number ? ` · ת"ז ${c.id_number}` : ''} · ${c.in_custody ? 'בחזקתו' : 'לא בחזקתו'} · ${c.gets_allowance ? 'מקבל קצבת ילדים' : 'לא מקבל קצבת ילדים'}`} />)}
                <Row k="ההכנסה מהעבודה הזאת" v={incomeLabel(t.income_type)} />
                <Row k="הכנסות אחרות" v={t.other_income === 'has' ? (t.other_types || []).map(incomeLabel).join(', ') || 'יש' : 'אין'} />
                {t.other_income === 'has' && <Row k="נקודות זיכוי ומדרגות מס" v={t.credit_points === 'here' ? 'כאן' : 'בהכנסה האחרת'} />}
                {t.other_income === 'has' && <Row k="בהכנסה האחרת אין הפרשה לקרן השתלמות" v={yn(t.no_study_fund)} />}
                {t.other_income === 'has' && <Row k="בהכנסה האחרת אין הפרשה לקצבה" v={yn(t.no_pension)} />}
                {CREDITS.filter(c => t.credits?.[c.key]).map(c => <Row key={c.key} k={`בקשת זיכוי ${c.key}`} v={`${c.label}${Object.values(t.credits[c.key]).filter(Boolean).length ? ` (${Object.values(t.credits[c.key]).filter(Boolean).join(' · ')})` : ''}`} />)}
                <Row k="תיאום מס" v={COORDINATION.find(c => c.value === t.coordination)?.label} />
                {(t.other_employers || []).map((r, i) => <Row key={i} k={`מעסיק נוסף ${i + 1}`} v={[r.name, r.address, r.file_number && `תיק ${r.file_number}`, r.type, r.monthly && `${r.monthly} ₪ לחודש`, r.tax && `מס ${r.tax} ₪`].filter(Boolean).join(' · ')} />)}
                <Row k="ההצהרה נחתמה" v={dmy(t.signed_at)} />
                <FileLink url={f.files.sig101}>החתימה על טופס 101</FileLink>
                <div className={`text-sm ${f.deductions_file ? 'text-slate-600' : 'font-bold text-amber-900 bg-amber-50 rounded-xl p-3'}`}>
                  {f.deductions_file ? `חלק א של הטופס (המעסיק): תיק ניכויים ${f.deductions_file}. משנים במסך ההגדרות, תחת "פרטי העסק".` : 'חסר מספר תיק הניכויים של העסק, ולכן חלק א בטופס יוצא בלי המספר. מזינים אותו במסך ההגדרות, תחת "פרטי העסק".'}
                </div>
                {f.docs?.form101 && <EmployeeDocButtons base={`/employees/${employee.id}`} which="form101" title="טופס 101 על הטופס הרשמי" hasEmail={!!p?.email} accountantEmail={f.accountant_email || ''} />}
              </>
            ) : <Empty />}

            <H>3. פנסיה</H>
            {f.pension ? <Row k="קרן פנסיה פעילה" v={{ yes: `יש${f.pension.fund_name ? `: ${f.pension.fund_name}` : ''}`, no: 'אין', unsure: 'לא יודע/ת' }[f.pension.has_fund]} /> : <Empty />}
            {f.pension && (
              <div className="text-sm text-slate-600">
                {f.pension.has_fund === 'yes' ? 'לפי צו ההרחבה לפנסיה חובה: הזכאות מהיום הראשון, וההפקדה אחרי 3 חודשי עבודה או בתום שנת המס, המוקדם מביניהם, רטרואקטיבית.'
                  : f.pension.has_fund === 'no' ? 'לפי צו ההרחבה לפנסיה חובה: ההפרשות מתחילות אחרי 6 חודשי עבודה.' : 'כדאי לברר איתו: מי שיש לו קרן פעילה זכאי להפרשות מהיום הראשון.'}
              </div>
            )}

            <H>4. חוזה העסקה</H>
            {f.contract_signed_at ? <><Row k="נחתם" v={dmy(f.contract_signed_at)} /><FileLink url={f.files.sig_contract}>החתימה על החוזה</FileLink></> : <Empty />}
            {f.docs?.contract && <EmployeeDocButtons base={`/employees/${employee.id}`} which="contract" title="הסכם העבודה החתום" hasEmail={!!p?.email} accountantEmail={f.accountant_email || ''} />}

            <H>5. הסכמות</H>
            {f.consents ? <><Row k="רישום מיקום בהחתמה" v={f.consents.location ? 'הסכים/ה' : 'לא הסכים/ה'} /><Row k="מניעת הטרדה מינית" v="קרא/ה ואישר/ה" /></> : <Empty />}
          </>
        )}
        {error && <div className="text-center text-red-700 font-bold text-sm pt-2" role="alert">{error}</div>}
        {employee.status === 'waiting_approval' && f && (
          <button onClick={approve} disabled={busy} className="mt-3 min-h-12 rounded-2xl bg-violet-600 text-white font-black disabled:opacity-60">
            {busy ? 'מאשר…' : 'עברתי על הפרטים, אשר קליטה'}
          </button>
        )}
      </div>
    </div>
  );
}

// ---- one employee -----------------------------------------------------------------------------
function EmployeeCard({ e, onEdit, onContract, onCancelled, onSend, onFile }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const st = STATUS[e.status] || STATUS.draft;
  const onboarding = ONBOARDING.includes(e.status);
  const left = STEP_NAMES.filter((_, i) => !e.steps_state[i]);
  const pay = e.wage == null ? null : `${e.wage.toLocaleString('he-IL')} ₪ ${e.pay_type === 'hourly' ? 'לשעה' : e.pay_type === 'global' ? 'יסוד + גלובלי' : 'לחודש'}`;
  const when = e.start_date ? `${e.start_date <= todayIL() ? 'התחיל/ה' : 'מתחיל/ה'} ${dmy(e.start_date)}` : null;
  const partial = !!e.terms_error; // Phase 178: a saved draft that still lacks details

  async function cancel() {
    if (!window.confirm(e.status === 'draft' ? `לבטל את הקליטה של ${e.full_name}?` : `להסיר את ${e.full_name} מרשימת העובדים? זה מיועד לעובד ניסיון או לקליטה שנפתחה בטעות. הנתונים נשמרים במערכת, והמשתמש שלו מתפנה לקליטה חדשה.`)) return;
    setBusy(true); setError('');
    try { await api.post(`/employees/${e.id}/cancel`); onCancelled(); }
    catch (err) { setError(err.response?.data?.error || 'הביטול נכשל'); setBusy(false); }
  }

  return (
    <div className="bg-white rounded-2xl p-3.5 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-black text-slate-900 truncate">{e.full_name}</div>
          {e.user_name && e.user_name !== e.full_name && <div className="text-sm text-slate-600">משתמש: {e.user_name}</div>}
          <div className="text-sm text-slate-600">{[e.role_title, when, pay].filter(Boolean).join(' · ') || 'עוד לא מולאו פרטים'}</div>
        </div>
        <span className={`shrink-0 text-xs font-bold px-2.5 py-1 rounded-full ${partial ? 'bg-amber-100 text-amber-900' : st.cls}`}>{partial ? 'טיוטה, חסרים פרטים' : st.text}</span>
      </div>

      {partial && <div className="text-sm font-bold text-amber-900">כדי להציג חוזה ולשלוח: {e.terms_error}</div>}
      {onboarding && !partial && (
        <>
          <div className="flex gap-1" role="img" aria-label={`${e.steps_done} מתוך ${e.steps_total} שלבים הושלמו`}>
            {e.steps_state.map((done, i) => <div key={i} className={`flex-1 h-1.5 rounded-full ${done ? 'bg-violet-600' : 'bg-slate-300'}`} />)}
          </div>
          <div className="text-sm text-slate-700">
            {e.steps_done} מתוך {e.steps_total}{left.length ? ` · נשאר: ${left.join(', ')}` : ' · העובד סיים הכול'}
          </div>
          {!e.contract_signed && e.contract_due && (
            <div className={`text-sm font-bold ${e.contract_days_left < 0 ? 'text-red-700' : 'text-amber-900'}`}>
              {e.contract_days_left < 0
                ? `החוזה היה צריך להיחתם עד ${dmy(e.contract_due)}`
                : `החוזה חייב להיחתם עד ${dmy(e.contract_due)} · נשארו ${e.contract_days_left} ימים`}
            </div>
          )}
        </>
      )}

      {!e.over_18 && <div className="text-sm text-amber-900 bg-amber-50 rounded-xl px-3 py-2">מתחת לגיל 18: בלי משמרות אחרי 22:00, נדרש אישור רפואי</div>}
      {e.notes && <div className="text-sm text-slate-600 whitespace-pre-wrap">{e.notes}</div>}
      {error && <div className="text-red-700 font-bold text-sm" role="alert">{error}</div>}

      {e.status === 'waiting_approval' && <button onClick={onFile} className="min-h-11 rounded-xl bg-violet-600 text-white font-black">מעבר על התיק ואישור</button>}
      {partial && <button onClick={onEdit} className="min-h-11 rounded-xl bg-violet-600 text-white font-black">המשך מילוי הפרטים</button>}
      {!partial && <div className="flex gap-2">
        <button onClick={onContract} className={`flex-1 min-h-11 rounded-xl font-black ${e.status === 'waiting_approval' ? 'border-2 border-violet-600 text-violet-700' : 'bg-violet-600 text-white'}`}>{e.status === 'draft' ? 'הצג חוזה ושלח לעובד' : 'הצג חוזה'}</button>
        {e.status !== 'draft' && e.status !== 'waiting_approval' && <button onClick={onFile} className="flex-1 min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-black">תיק עובד</button>}
      </div>}
      {(e.status === 'sent' || e.status === 'in_progress') && (
        <button onClick={onSend} className="min-h-11 text-sm font-bold text-violet-700 underline">שליחת תזכורת לעובד</button>
      )}
      {!e.contract_signed && onboarding && (
        <div className="flex gap-2">
          {!partial && <button onClick={onEdit} className="flex-1 min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-black">עריכת פרטים</button>}
          {e.status === 'draft' && (
            <button onClick={cancel} disabled={busy} className="min-h-11 px-4 rounded-xl border-2 border-slate-300 bg-white text-slate-700 font-black disabled:opacity-60">ביטול</button>
          )}
        </div>
      )}
      {e.status !== 'draft' && e.status !== 'ended' && (
        <button onClick={cancel} disabled={busy} className="min-h-11 text-sm font-bold text-slate-600 underline disabled:opacity-60">הסרה מהרשימה (עובד ניסיון או טעות)</button>
      )}
    </div>
  );
}

export default function EmployeesPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('onboarding');
  const [form, setForm] = useState(null); // null | 'new' | employee row
  const [contractOf, setContractOf] = useState(null);
  const [sendOf, setSendOf] = useState(null);
  const [fileOf, setFileOf] = useState(null);
  const [notice, setNotice] = useState('');

  function load() {
    api.get('/employees')
      .then(r => { setData(r.data); setError(''); })
      .catch(err => setError(err.response?.status === 403 ? 'המסך הזה פתוח למנהלים בלבד' : 'טעינת העובדים נכשלה'));
  }
  useEffect(load, []);
  function afterSend(r) {
    load();
    setNotice(r.whatsapp === false ? 'הקליטה נשלחה למשתמש, אבל הודעת הוואטסאפ לא יצאה' : r.whatsapp ? 'הקליטה נשלחה לעובד, וגם הודעת וואטסאפ' : 'הקליטה נשלחה למשתמש של העובד');
  }

  const tabs = [
    { key: 'onboarding', label: 'בקליטה', match: e => ONBOARDING.includes(e.status) },
    { key: 'active',     label: 'פעילים', match: e => e.status === 'active' },
    { key: 'ended',      label: 'סיימו',  match: e => e.status === 'ended' },
  ];
  const cur = tabs.find(t => t.key === tab);
  const list = (data?.employees || []).filter(cur.match);
  const empty = { onboarding: 'אין עובדים בתהליך קליטה', active: 'אין עדיין עובדים פעילים', ended: 'אין עובדים שסיימו' }[tab];

  return (
    <div className="max-w-2xl mx-auto px-3 py-4 flex flex-col gap-3" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-black text-slate-800">עובדים</h1>
      </div>
      <button onClick={() => setForm('new')} disabled={!data}
        className="min-h-14 rounded-2xl bg-violet-600 text-white text-lg font-black disabled:opacity-60">
        החל תהליך קליטה לעובד חדש
      </button>

      <div className="flex gap-2">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} aria-pressed={tab === t.key}
            className={`min-h-11 px-4 rounded-full text-sm font-bold ${tab === t.key ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'}`}>
            {t.label} · {data?.counts?.[t.key] ?? 0}
          </button>
        ))}
      </div>

      {notice && <div className="text-center text-emerald-800 font-bold text-sm" role="status">{notice}</div>}
      {error && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
      {!data && !error && <div className="text-center text-slate-600 py-8">טוען…</div>}
      {data && list.length === 0 && <div className="bg-white rounded-2xl px-4 py-6 text-center text-slate-600">{empty}</div>}
      {list.map(e => <EmployeeCard key={e.id} e={e} onEdit={() => setForm(e)} onContract={() => setContractOf(e)} onCancelled={load} onSend={() => setSendOf(e)} onFile={() => setFileOf(e)} />)}

      {sendOf && (
        <SendModal employee={sendOf} onClose={() => setSendOf(null)}
          onSent={r => { setSendOf(null); afterSend(r); }} />
      )}
      {fileOf && <FileModal employee={fileOf} onClose={() => setFileOf(null)} onApproved={() => { setFileOf(null); setTab('active'); load(); setNotice('הקליטה אושרה, העובד פעיל'); }} />}
      {contractOf && (
        <ContractModal employee={contractOf} onClose={() => setContractOf(null)}
          onEdit={() => { setForm(contractOf); setContractOf(null); }}
          onSent={r => { setContractOf(null); afterSend(r); }}
          onChanged={load}
          onSavedForEmployee={r => { setContractOf(null); load(); setNotice(r.whatsapp === false ? 'החוזה נשמר, אבל הודעת הוואטסאפ לא יצאה' : r.whatsapp ? 'החוזה נשמר, והעובד קיבל הודעה שיש נוסח מעודכן' : 'החוזה נשמר. העובד יראה את הנוסח המעודכן'); }} />
      )}
      {form && (
        <TermsModal employee={form === 'new' ? null : form} minWage={data?.min_hourly_wage || 0} minMonthly={data?.min_monthly_wage || 0} max125={data?.max_hours_125 || 43}
          onClose={() => setForm(null)} onSaved={(saved, draft) => { setForm(null); setTab('onboarding'); load(); if (draft) setNotice('הטיוטה נשמרה. אפשר להמשיך אותה מהכרטיס של העובד'); else if (saved.status === 'draft') setContractOf(saved); }} />
      )}
    </div>
  );
}
