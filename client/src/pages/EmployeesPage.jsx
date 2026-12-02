import { useEffect, useState } from 'react';
import api from '../api';
import { ContractText } from './MyOnboardingPage';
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
function globalSplit(total, hours, h150) {
  if (!(total > 0) || !(hours > 0) || h150 < 0 || h150 > hours) return null;
  const factor = (1.25 * (hours - h150) + 1.5 * h150) / 182;
  const amount = Math.ceil(total - total / (1 + factor));
  const base = Math.round((total - amount) * 100) / 100;
  return { base, amount, hour: base / 182, h125: hours - h150, h150, needTotal: min => Math.ceil(min * (1 + factor)) };
}

// ---- the terms form: a new onboarding, or editing one that was not signed yet ------------------
function TermsModal({ employee, minWage, minMonthly, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    full_name:  employee?.full_name || '',
    phone:      employee?.phone || '',
    role_title: employee?.role_title || '',
    start_date: employee?.start_date || todayIL(),
    pay_type:   employee?.pay_type || 'hourly',
    wage:       employee?.wage != null ? String(employee.wage) : '',
    // Phase 175 — global pay is entered as the total gross; the split is computed (see globalSplit)
    gross_total: employee?.pay_type === 'global' && employee.global_amount != null ? String(Math.round((employee.wage + employee.global_amount) * 100) / 100) : '',
    global_hours_150: employee?.global_hours_150 ? String(employee.global_hours_150) : '',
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
    has_commission:  employee?.commission_rate != null,
    commission_rate: employee?.commission_rate != null ? String(employee.commission_rate) : '',
    trial_months:    employee?.trial_months != null ? String(employee.trial_months) : '3',
    non_compete:     !!employee?.non_compete,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));

  const isGlobal = f.pay_type === 'global';
  const split = isGlobal ? globalSplit(Number(f.gross_total), Number(f.global_hours), Number(f.global_hours_150) || 0) : null;
  const splitLow = !!split && f.over_18 && split.base < minMonthly;
  const wageNum = Number(f.wage);
  const belowMin = f.pay_type === 'hourly' && f.over_18 && f.wage !== '' && wageNum > 0 && wageNum < minWage;

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = {
        ...f, wage: isGlobal ? undefined : wageNum, global_amount: undefined,
        gross_total:      isGlobal ? Number(f.gross_total) : null,
        global_hours:     isGlobal ? Number(f.global_hours) : null,
        global_hours_150: isGlobal ? Number(f.global_hours_150) || 0 : null,
        commission_rate: f.has_commission && f.commission_rate !== '' ? Number(f.commission_rate) : null,
        trial_months: Number(f.trial_months),
      };
      const r = employee ? await api.put(`/employees/${employee.id}`, body) : await api.post('/employees', body);
      onSaved(r.data);
    } catch (err) { setError(err.response?.data?.error || 'השמירה נכשלה'); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center" dir="rtl" onClick={onClose}>
      <form onSubmit={save} className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900">{employee ? 'עריכת פרטי העובד' : 'קליטת עובד חדש'}</h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="w-11 h-11 text-2xl leading-none text-slate-600">&times;</button>
        </div>

        <label className={labelCls}>שם מלא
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
              <input className={inputCls} value={f.gross_total} onChange={e => set('gross_total', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" dir="ltr" required />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className={labelCls}>שעות נוספות בחודש
                <input className={inputCls} value={f.global_hours} onChange={e => set('global_hours', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" dir="ltr" required />
              </label>
              <label className={labelCls}>מתוכן ב-150%
                <input className={inputCls} value={f.global_hours_150} onChange={e => set('global_hours_150', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" dir="ltr" placeholder="0" />
              </label>
            </div>
            <div className="text-sm text-slate-600 leading-relaxed">
              לפי סעיף 16 לחוק שעות עבודה ומנוחה: שתי השעות הנוספות הראשונות בכל יום משולמות ב-125%, ומהשעה הנוספת השלישית באותו יום ב-150%. אם העובד נשאר לפעמים יותר משעתיים נוספות ביום, מזינים כמה מהשעות האלה בחודש.
            </div>
            {split && (
              <div className={`rounded-xl p-3 text-sm flex flex-col gap-1 ${splitLow ? 'bg-red-50 text-red-800' : 'bg-violet-50 text-slate-900'}`} role="status">
                <div className="font-black">כך המערכת מפרקת את השכר</div>
                <div className="flex justify-between"><span>שכר יסוד (משרה מלאה, 182 שעות)</span><span className="font-bold" dir="ltr">{nis(split.base)} ₪</span></div>
                <div className="flex justify-between"><span>ערך שעה רגילה</span><span className="font-bold" dir="ltr">{nis(split.hour)} ₪</span></div>
                {split.h125 > 0 && <div className="flex justify-between"><span>{split.h125} שעות ב-125% ({nis(split.hour * 1.25)} ₪ לשעה)</span><span className="font-bold" dir="ltr">{nis(split.hour * 1.25 * split.h125)} ₪</span></div>}
                {split.h150 > 0 && <div className="flex justify-between"><span>{split.h150} שעות ב-150% ({nis(split.hour * 1.5)} ₪ לשעה)</span><span className="font-bold" dir="ltr">{nis(split.hour * 1.5 * split.h150)} ₪</span></div>}
                <div className="flex justify-between border-t border-slate-300 pt-1"><span>גמול שעות נוספות גלובלי (מעוגל למעלה)</span><span className="font-bold" dir="ltr">{nis(split.amount)} ₪</span></div>
                {splitLow && <div className="font-bold pt-1">שכר היסוד יוצא נמוך משכר המינימום ({nis(minMonthly)} ₪). כדי לכסות את השעות האלה צריך ברוטו כולל של {nis(split.needTotal(minMonthly))} ₪ לפחות, או פחות שעות.</div>}
              </div>
            )}
            <div className="text-sm text-slate-600">שכר היסוד והגמול מופיעים בנפרד בחוזה ובתלוש. שעות מעבר למכסה משולמות בנוסף, ולכן גם עובד גלובלי מחתים נוכחות.</div>
          </>
        )}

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
            <label className={labelCls}>שיעור העמלה (% מסכום העסקה שהתקבל, לפני מע״מ)
              <input className={inputCls} value={f.commission_rate} onChange={e => set('commission_rate', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" dir="ltr" required />
            </label>
            <div className="text-sm text-slate-600">עמלות הן חלק מהשכר: מפרישים עליהן פנסיה ופיצויים, והן נכללות בדמי חופשה ומחלה.</div>
            <label className="flex items-center gap-2.5 text-sm font-bold text-slate-700 min-h-11">
              <input type="checkbox" className="w-5 h-5 accent-violet-600" checked={f.non_compete} onChange={e => set('non_compete', e.target.checked)} />
              להוסיף סעיף: לא לפנות ללקוחות שטיפל בהם, שישה חודשים אחרי סיום העבודה
            </label>
          </>
        )}

        <label className={labelCls}>הערות (לא חובה)
          <textarea className={`${inputCls} py-2`} rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} />
        </label>

        {error && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
        <button type="submit" disabled={busy || belowMin || splitLow}
          className="min-h-12 rounded-2xl bg-violet-600 text-white font-black disabled:opacity-60">
          {busy ? 'שומר…' : employee ? 'שמור' : 'פתח קליטה'}
        </button>
      </form>
    </div>
  );
}

// ---- the contract as it stands for this employee (preview; signing by the employee comes later) ----
function ContractModal({ employee, onClose }) {
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/employees/${employee.id}/contract`).then(r => setC(r.data)).catch(err => setError(err.response?.data?.error || 'טעינת החוזה נכשלה'));
  }, [employee.id]);
  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center" dir="rtl" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900">חוזה העסקה · {employee.full_name}</h2>
          <button onClick={onClose} aria-label="סגירה" className="w-11 h-11 text-2xl leading-none text-slate-600">&times;</button>
        </div>
        {error && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
        {!c && !error && <div className="text-center text-slate-600 py-8">טוען…</div>}
        {c && (
          <>
            {c.signed
              ? <div className="text-sm text-emerald-900 bg-emerald-50 rounded-xl p-3 font-bold">נחתם על ידי {c.signed.name} ב-{dmy(c.signed.at)}. זה הנוסח שעליו חתם.</div>
              : (
                <div className="text-sm text-amber-900 bg-amber-50 rounded-xl p-3">
                  תצוגה מקדימה. העובד עוד לא חתם. הנוסח הוא טיוטה שלא עברה עורך דין.
                  {c.missing.length > 0 && <div className="pt-1.5 font-bold">חסר להשלמה: {c.missing.join(' · ')}</div>}
                </div>
              )}
            <ContractText c={c} />
            {!c.signed && <p className="pt-3 text-sm font-bold">חתימת המעסיק: ____________ · חתימת העובד: ____________ · תאריך: ____________</p>}
          </>
        )}
      </div>
    </div>
  );
}

// ---- Phase 174: "שלח קליטה" — tie the file to the employee's user; he fills it in logged in ----
function SendModal({ employee, onClose, onSent }) {
  const [opt, setOpt] = useState(null);
  const [userId, setUserId] = useState('');
  const [notify, setNotify] = useState(true);
  const [contract, setContract] = useState(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/employees/${employee.id}/contract`).then(r => setContract(r.data)).catch(() => setError('טעינת החוזה נכשלה'));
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
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center" dir="rtl" onClick={onClose}>
      <form onSubmit={send} className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900">שליחת קליטה · {employee.full_name}</h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="w-11 h-11 text-2xl leading-none text-slate-600">&times;</button>
        </div>
        {!opt && !error && <div className="text-center text-slate-600 py-6">טוען…</div>}
        {opt && (
          <>
            {contract && !contract.signed && (
              <>
                <div className="text-sm font-black text-slate-900">זה החוזה שהעובד יקרא ויחתום עליו. עוברים עליו לפני השליחה:</div>
                {contract.missing.filter(m => !m.includes('ימלא בעצמו')).length > 0 && (
                  <div className="text-sm text-amber-900 bg-amber-50 rounded-xl p-3 font-bold">חסר בחוזה: {contract.missing.filter(m => !m.includes('ימלא בעצמו')).join(' · ')}. אפשר להשלים ב"עריכת פרטים".</div>
                )}
                <div className="max-h-[45vh] overflow-y-auto rounded-xl border border-slate-300 p-3" tabIndex={0}><ContractText c={contract} /></div>
                <label className="flex items-start gap-2.5 text-sm font-bold text-slate-800 min-h-11 py-1.5">
                  <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0 accent-violet-600" checked={checked} onChange={e => setChecked(e.target.checked)} />
                  <span>עברתי על החוזה, והפרטים והתנאים נכונים</span>
                </label>
              </>
            )}
            <label className={labelCls}>המשתמש של העובד במערכת
              <select className={inputCls} value={userId} onChange={e => setUserId(e.target.value)} required>
                <option value="">בחירת משתמש</option>
                {opt.users.map(u => <option key={u.id} value={u.id} disabled={!!u.taken_by}>{u.name}{u.taken_by ? ` (מחובר ל${u.taken_by})` : ''}</option>)}
              </select>
            </label>
            <div className="text-sm text-slate-600 leading-relaxed">
              אחרי השליחה, כשהעובד נכנס למערכת עם המשתמש שלו, מופיע לו למעלה "קליטה להשלים". שם הוא ממלא חמישה שלבים: פרטים אישיים וצילום ת"ז, טופס 101, פנסיה, חתימה על החוזה והסכמות. אין לו עדיין משתמש? פותחים אחד במסך ההגדרות, ואפשר בהרשאת "נוכחות בלבד".
            </div>
            <label className="flex items-start gap-2.5 text-sm font-bold text-slate-800 min-h-11 py-1.5">
              <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0 accent-violet-600" checked={notify} onChange={e => setNotify(e.target.checked)} />
              <span>לשלוח לו גם הודעת וואטסאפ ל-<span dir="ltr">{employee.phone}</span></span>
            </label>
            {notify && <div className="text-sm text-slate-800 bg-slate-100 rounded-xl p-3 whitespace-pre-wrap break-words">{opt.message}</div>}
          </>
        )}
        {error && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
        <button type="submit" disabled={busy || !opt || !userId || !contract || (!contract.signed && !checked)} className="min-h-12 rounded-2xl bg-violet-600 text-white font-black disabled:opacity-60">
          {busy ? 'שולח…' : notify ? 'שלח קליטה והודעת וואטסאפ' : 'שלח קליטה'}
        </button>
      </form>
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
                <div className="text-sm text-slate-600">הדפסה על הטופס הרשמי ושליחה לרואה החשבון ייכנסו בגרסה הבאה.</div>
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
  const pay = `${e.wage.toLocaleString('he-IL')} ₪ ${e.pay_type === 'hourly' ? 'לשעה' : e.pay_type === 'global' ? 'יסוד + גלובלי' : 'לחודש'}`;
  const started = e.start_date <= todayIL();

  async function cancel() {
    if (!window.confirm(`לבטל את הקליטה של ${e.full_name}?`)) return;
    setBusy(true); setError('');
    try { await api.post(`/employees/${e.id}/cancel`); onCancelled(); }
    catch (err) { setError(err.response?.data?.error || 'הביטול נכשל'); setBusy(false); }
  }

  return (
    <div className="bg-white rounded-2xl p-3.5 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-black text-slate-900 truncate">{e.full_name}</div>
          <div className="text-sm text-slate-600">{e.role_title} · {started ? 'התחיל/ה' : 'מתחיל/ה'} {dmy(e.start_date)} · {pay}</div>
        </div>
        <span className={`shrink-0 text-xs font-bold px-2.5 py-1 rounded-full ${st.cls}`}>{st.text}</span>
      </div>

      {onboarding && (
        <>
          <div className="flex gap-1" role="img" aria-label={`${e.steps_done} מתוך ${e.steps_total} שלבים הושלמו`}>
            {e.steps_state.map((done, i) => <div key={i} className={`flex-1 h-1.5 rounded-full ${done ? 'bg-violet-600' : 'bg-slate-300'}`} />)}
          </div>
          <div className="text-sm text-slate-700">
            {e.steps_done} מתוך {e.steps_total}{left.length ? ` · נשאר: ${left.join(', ')}` : ' · העובד סיים הכול'}
          </div>
          {!e.contract_signed && (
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

      {e.status === 'draft' && <button onClick={onSend} className="min-h-11 rounded-xl bg-violet-600 text-white font-black">שלח קליטה לעובד</button>}
      {e.status === 'waiting_approval' && <button onClick={onFile} className="min-h-11 rounded-xl bg-violet-600 text-white font-black">מעבר על התיק ואישור</button>}
      <div className="flex gap-2">
        <button onClick={onContract} className={`flex-1 min-h-11 rounded-xl font-black ${['draft', 'waiting_approval'].includes(e.status) ? 'border-2 border-violet-600 text-violet-700' : 'bg-violet-600 text-white'}`}>הצג חוזה</button>
        {e.status !== 'draft' && e.status !== 'waiting_approval' && <button onClick={onFile} className="flex-1 min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-black">תיק עובד</button>}
      </div>
      {(e.status === 'sent' || e.status === 'in_progress') && (
        <button onClick={onSend} className="min-h-11 text-sm font-bold text-violet-700 underline">שליחת תזכורת לעובד</button>
      )}
      {!e.contract_signed && onboarding && (
        <div className="flex gap-2">
          <button onClick={onEdit} className="flex-1 min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-black">עריכת פרטים</button>
          {e.status === 'draft' && (
            <button onClick={cancel} disabled={busy} className="min-h-11 px-4 rounded-xl border-2 border-slate-300 bg-white text-slate-700 font-black disabled:opacity-60">ביטול</button>
          )}
        </div>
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
          onSent={r => { setSendOf(null); load(); setNotice(r.whatsapp === false ? 'הקליטה נשלחה למשתמש, אבל הודעת הוואטסאפ לא יצאה' : r.whatsapp ? 'הקליטה נשלחה, וגם הודעת וואטסאפ' : 'הקליטה נשלחה למשתמש של העובד'); }} />
      )}
      {fileOf && <FileModal employee={fileOf} onClose={() => setFileOf(null)} onApproved={() => { setFileOf(null); setTab('active'); load(); setNotice('הקליטה אושרה, העובד פעיל'); }} />}
      {contractOf && <ContractModal employee={contractOf} onClose={() => setContractOf(null)} />}
      {form && (
        <TermsModal employee={form === 'new' ? null : form} minWage={data?.min_hourly_wage || 0} minMonthly={data?.min_monthly_wage || 0}
          onClose={() => setForm(null)} onSaved={() => { setForm(null); setTab('onboarding'); load(); }} />
      )}
    </div>
  );
}
