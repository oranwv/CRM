import { useEffect, useState } from 'react';
import api from '../api';

// Phase 171 — "עובדים" (admin / manager). Stage 1: the manager opens "תהליך קליטה לעובד חדש" and
// fills in the employee's terms; each employee is a card with his status and the five onboarding
// steps. The employee's own link, the contract, form 101 and "סיום העסקה" are later stages on the
// same file (see server/routes/employees.js).
const inputCls = 'w-full min-h-11 rounded-xl border border-slate-400 bg-white px-3 text-base text-slate-900';
const labelCls = 'flex flex-col gap-1.5 text-sm font-bold text-slate-700';

const ONBOARDING = ['draft', 'sent', 'in_progress', 'waiting_approval'];
const STATUS = {
  draft:            { text: 'טרם נשלח לעובד',    cls: 'bg-slate-200 text-slate-800' },
  sent:             { text: 'נשלח, טרם נפתח',    cls: 'bg-slate-200 text-slate-800' },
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
    <div className="grid grid-cols-2 gap-2">
      {options.map(o => (
        <button key={String(o.value)} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={`min-h-11 rounded-xl px-2 text-sm font-bold ${value === o.value ? 'bg-violet-600 text-white' : 'bg-white border border-slate-400 text-slate-800'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---- the terms form: a new onboarding, or editing one that was not signed yet ------------------
function TermsModal({ employee, minWage, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    full_name:  employee?.full_name || '',
    phone:      employee?.phone || '',
    role_title: employee?.role_title || '',
    start_date: employee?.start_date || todayIL(),
    pay_type:   employee?.pay_type || 'hourly',
    wage:       employee?.wage != null ? String(employee.wage) : '',
    scope:      employee?.scope || 'shifts',
    over_18:    employee ? !!employee.over_18 : true,
    notes:      employee?.notes || '',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));

  const wageNum = Number(f.wage);
  const belowMin = f.pay_type === 'hourly' && f.over_18 && f.wage !== '' && wageNum > 0 && wageNum < minWage;

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { ...f, wage: wageNum };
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
          <Pills value={f.pay_type} onChange={v => set('pay_type', v)} options={[{ value: 'hourly', label: 'לפי שעה' }, { value: 'monthly', label: 'חודשי' }]} />
        </div>
        <label className={labelCls}>{f.pay_type === 'hourly' ? 'שכר לשעה (₪)' : 'שכר חודשי ברוטו (₪)'}
          <input className={inputCls} value={f.wage} onChange={e => set('wage', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" dir="ltr" required />
        </label>
        {f.pay_type === 'hourly' && f.over_18 && (
          <div className={`text-sm font-bold ${belowMin ? 'text-red-700' : 'text-slate-600'}`}>
            {belowMin ? `נמוך משכר המינימום לשעה (${minWage.toFixed(2)} ₪)` : `שכר המינימום לשעה: ${minWage.toFixed(2)} ₪`}
          </div>
        )}

        <div className={labelCls}>היקף העבודה
          <Pills value={f.scope} onChange={v => set('scope', v)} options={[{ value: 'shifts', label: 'לפי משמרות' }, { value: 'fixed', label: 'משרה קבועה' }]} />
        </div>
        <div className={labelCls}>העובד/ת מעל גיל 18?
          <Pills value={f.over_18} onChange={v => set('over_18', v)} options={[{ value: true, label: 'כן' }, { value: false, label: 'לא' }]} />
        </div>
        {!f.over_18 && (
          <div className="text-sm text-amber-900 bg-amber-50 rounded-xl p-3">
            מתחת לגיל 18 אסור לשבץ למשמרות אחרי 22:00, ונדרש אישור רפואי לפני תחילת העבודה.
          </div>
        )}
        <div className="text-sm text-slate-600">נסיעות משולמות בתלוש השכר.</div>

        <label className={labelCls}>הערות (לא חובה)
          <textarea className={`${inputCls} py-2`} rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} />
        </label>

        {error && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
        <button type="submit" disabled={busy || belowMin}
          className="min-h-12 rounded-2xl bg-violet-600 text-white font-black disabled:opacity-60">
          {busy ? 'שומר…' : employee ? 'שמור' : 'פתח קליטה'}
        </button>
      </form>
    </div>
  );
}

// ---- one employee -----------------------------------------------------------------------------
function EmployeeCard({ e, onEdit, onCancelled }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const st = STATUS[e.status] || STATUS.draft;
  const onboarding = ONBOARDING.includes(e.status);
  const left = STEP_NAMES.filter((_, i) => !e.steps_state[i]);
  const pay = `${e.wage.toLocaleString('he-IL')} ₪ ${e.pay_type === 'hourly' ? 'לשעה' : 'לחודש'}`;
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

      {error && <div className="text-center text-red-700 font-bold text-sm" role="alert">{error}</div>}
      {!data && !error && <div className="text-center text-slate-600 py-8">טוען…</div>}
      {data && list.length === 0 && <div className="bg-white rounded-2xl px-4 py-6 text-center text-slate-600">{empty}</div>}
      {list.map(e => <EmployeeCard key={e.id} e={e} onEdit={() => setForm(e)} onCancelled={load} />)}

      {form && (
        <TermsModal employee={form === 'new' ? null : form} minWage={data?.min_hourly_wage || 0}
          onClose={() => setForm(null)} onSaved={() => { setForm(null); setTab('onboarding'); load(); }} />
      )}
    </div>
  );
}
