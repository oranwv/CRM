import { createElement, useEffect, useState } from 'react';
import api from '../api';
import SignaturePad from '../components/SignaturePad';
import EmployeeDocButtons from '../components/EmployeeDocButtons';
import { setDocPass, hasDocPass } from '../docPass';
import { GENDER, MARITAL, HEALTH_FUNDS, INCOME, CREDITS, COORDINATION } from './employees/form101';

// Phase 174 — "קליטה להשלים": what an employee sees, logged in with his own user, after a manager
// sent him an onboarding from the עובדים screen. Five steps on one page (the mock-up Oran approved
// on 2.12.2026); each step is saved on its own, so he can stop and come back. See
// server/routes/myOnboarding.js for what every step stores.
const inputCls = 'w-full min-h-11 rounded-xl border border-slate-400 bg-white px-3 text-base text-slate-900';
const labelCls = 'flex flex-col gap-1.5 text-sm font-bold text-slate-700';
const btnCls   = 'min-h-12 rounded-xl bg-slate-900 text-white font-bold disabled:opacity-60';
const noteCls  = 'text-sm text-slate-600 leading-relaxed';
const dmy = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}.${m}.${y}`; };

const STEPS = [
  { key: 'details',  title: 'פרטים אישיים', sub: 'שם, ת"ז, כתובת, חשבון בנק, צילום ת"ז וספח' },
  { key: 'form101',  title: 'טופס 101',     sub: 'מצב משפחתי, הכנסות נוספות, נקודות זיכוי' },
  { key: 'pension',  title: 'פנסיה',        sub: 'האם יש לך כבר קרן פנסיה פעילה' },
  { key: 'contract', title: 'חוזה העסקה',   sub: 'קוראים את החוזה שהמעסיק הכין, מסמנים "קראתי" וחותמים באצבע' },
  { key: 'consents', title: 'הסכמות',       sub: 'שני אישורים נפרדים: רישום מיקום ברגע ההחתמה בלבד, ותקנון למניעת הטרדה מינית' },
];

function Pills({ value, onChange, options }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(o => (
        <button key={String(o.value)} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={`flex-1 min-w-[5.5rem] min-h-11 rounded-xl px-3 text-sm font-bold ${value === o.value ? 'bg-violet-600 text-white' : 'bg-white border border-slate-400 text-slate-800'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
const Check = ({ checked, onChange, children }) => (
  <label className="flex items-start gap-2.5 text-sm font-bold text-slate-800 min-h-11 py-1.5">
    <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0 accent-violet-600" checked={!!checked} onChange={e => onChange(e.target.checked)} />
    <span>{children}</span>
  </label>
);
// Phase 185 — a date typed as dd/mm/yyyy (Oran: the browser's own date picker showed mm/dd/yyyy to
// employees whose phone is set to English). The slashes are added while typing; value / onChange speak
// ISO (yyyy-mm-dd) like the rest of the page, and onChange('') while the date is not complete or real.
const toDmy = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
function DateField({ value, onChange, required }) {
  const [text, setText] = useState(() => toDmy(value));
  function type(raw) {
    const d = raw.replace(/\D/g, '').slice(0, 8);
    const t = [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join('/');
    setText(t);
    const iso = d.length === 8 ? `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}` : '';
    const real = iso && !Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString().slice(0, 10) === iso && Number(d.slice(4, 8)) >= 1900;
    onChange(real ? iso : '');
  }
  const bad = text.length === 10 && !value;
  return (
    <>
      <input className={inputCls} value={text} onChange={e => type(e.target.value)} inputMode="numeric" dir="ltr" placeholder="dd/mm/yyyy"
        maxLength={10} required={required} pattern="\d{2}/\d{2}/\d{4}" aria-invalid={bad} />
      {bad && <span className="text-red-700">התאריך לא קיים</span>}
    </>
  );
}
// Phase 186 — choosing a file is a real button (Oran: with the browser's bare file input it was not
// clear that something has to be pressed). The input itself is hidden; the button says what to upload,
// and after a choice shows the file's name and turns into "החלפת הקובץ".
function FileButton({ label, file, onPick, uploaded }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className={`min-h-12 rounded-xl px-3 flex items-center justify-center gap-2 text-center font-black cursor-pointer ${file ? 'border-2 border-violet-600 text-violet-700 bg-white' : 'bg-violet-600 text-white'}`}>
        <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={e => onPick(e.target.files[0] || null)} />
        <span aria-hidden="true">{file ? '🔄' : '📎'}</span>
        <span>{file ? 'החלפת הקובץ' : label}</span>
      </label>
      {file && <div className="text-sm font-bold text-emerald-800 break-all">✓ נבחר: {file.name}</div>}
      {!file && uploaded && <div className="text-sm text-slate-600">כבר צורף צילום. אפשר להעלות אחר במקומו.</div>}
    </div>
  );
}
const Field = ({ label, children }) => <label className={labelCls}>{label}{children}</label>;
const H = ({ children }) => <div className="text-sm font-black text-slate-900 pt-2 border-t border-slate-200">{children}</div>;
const Err = ({ children }) => (children ? <div className="text-red-700 font-bold text-sm" role="alert">{children}</div> : null);

// One step = one small form with its own save. `send` returns the request; errors come back in Hebrew.
function useSave(onDone) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(send) {
    setBusy(true); setError('');
    try { await send(); onDone(); }
    catch (err) { setError(err.response?.status === 423 ? 'צריך להזין שוב שם משתמש וסיסמה. מה שמילאת נשאר כאן: אחרי הכניסה לוחצים שוב על הכפתור.' : err.response?.data?.error || 'השמירה נכשלה. נסו שוב.'); }
    finally { setBusy(false); }
  }
  return { busy, error, run, setError };
}

// ---- 1 ------------------------------------------------------------------------------------------
function DetailsStep({ d, onDone }) {
  const p = d.personal || {};
  const [first, ...rest] = d.employee.full_name.split(' ');
  const [f, setF] = useState({
    first_name: p.first_name || first || '', last_name: p.last_name || rest.join(' '), id_number: p.id_number || '', birth_date: p.birth_date || '',
    street: p.street || '', city: p.city || '', zip: p.zip || '', email: p.email || '',
    bank_name: p.bank_name || '', bank_branch: p.bank_branch || '', bank_account: p.bank_account || '',
  });
  const [front, setFront] = useState(null);
  const [appendix, setAppendix] = useState(null);
  const { busy, error, run, setError } = useSave(onDone);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const inp = (k, extra = {}) => <input className={inputCls} value={f[k]} onChange={e => set(k, e.target.value)} {...extra} />;
  function save(e) {
    e.preventDefault();
    if (!front && !d.has_id_photo) { setError('חסר צילום של תעודת הזהות. לוחצים על "העלאת צילום של תעודת הזהות" למעלה.'); return; }
    const fd = new FormData();
    fd.append('data', JSON.stringify(f));
    if (front) fd.append('id_front', front);
    if (appendix) fd.append('id_appendix', appendix);
    run(() => api.post('/my-onboarding/details', fd));
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <Field label="שם פרטי">{inp('first_name', { required: true, autoComplete: 'given-name' })}</Field>
        <Field label="שם משפחה">{inp('last_name', { required: true, autoComplete: 'family-name' })}</Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="מספר תעודת זהות">{inp('id_number', { required: true, inputMode: 'numeric', dir: 'ltr', maxLength: 9 })}</Field>
        <Field label="תאריך לידה"><DateField value={f.birth_date} onChange={v => set('birth_date', v)} required /></Field>
      </div>
      <Field label="רחוב ומספר בית">{inp('street', { required: true, autoComplete: 'street-address' })}</Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="עיר / יישוב">{inp('city', { required: true })}</Field>
        <Field label="מיקוד (לא חובה)">{inp('zip', { inputMode: 'numeric', dir: 'ltr', maxLength: 7 })}</Field>
      </div>
      <Field label="מייל (לא חובה)">{inp('email', { type: 'email', dir: 'ltr', autoComplete: 'email' })}</Field>

      <div className="text-sm font-black text-slate-900 pt-1">חשבון הבנק שאליו תועבר המשכורת</div>
      <Field label="שם הבנק">{inp('bank_name', { required: true })}</Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="מספר סניף">{inp('bank_branch', { required: true, inputMode: 'numeric', dir: 'ltr', maxLength: 6 })}</Field>
        <Field label="מספר חשבון">{inp('bank_account', { required: true, inputMode: 'numeric', dir: 'ltr', maxLength: 12 })}</Field>
      </div>

      <div className="text-sm font-black text-slate-900 pt-1">צילום תעודת זהות</div>
      <div className={noteCls}>טופס 101 מחייב לצרף צילום של תעודת הזהות כולל הספח.</div>
      <FileButton label="העלאת צילום של תעודת הזהות" file={front} onPick={setFront} uploaded={d.has_id_photo} />
      <FileButton label="העלאת צילום של הספח (אם הוא בצילום נפרד)" file={appendix} onPick={setAppendix} />
      <div className={noteCls}>אפשר לצלם עכשיו במצלמה או לבחור תמונה או PDF מהמכשיר.</div>
      <Err>{error}</Err>
      <button type="submit" disabled={busy} className={btnCls}>{busy ? 'שומר…' : 'שמירה והמשך'}</button>
    </form>
  );
}

// ---- 2 ------------------------------------------------------------------------------------------
const emptyChild = { name: '', id_number: '', birth_date: '', in_custody: true, gets_allowance: true };
const emptyEmployer = { name: '', address: '', file_number: '', type: '', monthly: '', tax: '' };
function Form101Step({ d, onDone }) {
  const s = d.form101 || {};
  const [a, setA] = useState({
    gender: s.gender || '', marital: s.marital || '', resident: s.resident ?? true, kibbutz: !!s.kibbutz,
    health_fund: s.health_fund || '', aliya_date: s.aliya_date || '', children: s.children || [],
    income_type: s.income_type || '', other_income: s.other_income || '', other_types: s.other_types || [],
    credit_points: s.credit_points || '', no_study_fund: !!s.no_study_fund, no_pension: !!s.no_pension,
    spouse: s.spouse || { first_name: '', last_name: '', id_number: '', birth_date: '', income: 'none' },
    credits: s.credits || {}, coordination: s.coordination || 'none', other_employers: s.other_employers || [],
  });
  const [declare, setDeclare] = useState(false);
  const [signature, setSignature] = useState('');
  const { busy, error, run } = useSave(onDone);
  const set = (k, v) => setA(x => ({ ...x, [k]: v }));
  const setRow = (list, i, k, v) => set(list, a[list].map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const toggleType = v => set('other_types', a.other_types.includes(v) ? a.other_types.filter(x => x !== v) : [...a.other_types, v]);
  const setCredit = (key, v) => set('credits', v === null ? Object.fromEntries(Object.entries(a.credits).filter(([k]) => k !== key)) : { ...a.credits, [key]: v });

  return (
    <form onSubmit={e => { e.preventDefault(); run(() => api.post('/my-onboarding/form101', { answers: a, declare, signature })); }} className="flex flex-col gap-3">
      <div className={noteCls}>אלה השאלות של טופס 101 של רשות המסים ("כרטיס עובד"). לפיהן המעסיק מחשב כמה מס הכנסה לנכות מהשכר. הפרטים האישיים והצילום של תעודת הזהות נלקחים מהשלב הקודם.</div>

      <div className={labelCls}>מין<Pills value={a.gender} onChange={v => set('gender', v)} options={Object.entries(GENDER).map(([value, label]) => ({ value, label }))} /></div>
      <Field label="מצב משפחתי">
        <select className={inputCls} value={a.marital} onChange={e => set('marital', e.target.value)} required>
          <option value="">בחירה</option>
          {Object.entries(MARITAL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
      <div className={labelCls}>תושב/ת ישראל<Pills value={a.resident} onChange={v => set('resident', v)} options={[{ value: true, label: 'כן' }, { value: false, label: 'לא' }]} /></div>
      <div className={labelCls}>חבר/ה בקיבוץ או במושב שיתופי<Pills value={a.kibbutz} onChange={v => set('kibbutz', v)} options={[{ value: false, label: 'לא' }, { value: true, label: 'כן' }]} /></div>
      <Field label="קופת חולים">
        <select className={inputCls} value={a.health_fund} onChange={e => set('health_fund', e.target.value)}>
          <option value="">לא חבר/ה בקופת חולים</option>
          {HEALTH_FUNDS.map(h => <option key={h} value={h}>{h}</option>)}
        </select>
      </Field>
      <Field label="תאריך עלייה (רק אם עלית לישראל)"><DateField value={a.aliya_date} onChange={v => set('aliya_date', v)} /></Field>

      {a.marital === 'married' && (
        <>
          <H>בן / בת הזוג</H>
          <div className="grid grid-cols-2 gap-2">
            <Field label="שם פרטי"><input className={inputCls} value={a.spouse.first_name} onChange={e => set('spouse', { ...a.spouse, first_name: e.target.value })} required /></Field>
            <Field label="שם משפחה"><input className={inputCls} value={a.spouse.last_name} onChange={e => set('spouse', { ...a.spouse, last_name: e.target.value })} /></Field>
            <Field label="מספר זהות"><input className={inputCls} inputMode="numeric" dir="ltr" maxLength={9} value={a.spouse.id_number} onChange={e => set('spouse', { ...a.spouse, id_number: e.target.value })} /></Field>
            <Field label="תאריך לידה"><DateField value={a.spouse.birth_date} onChange={v => set('spouse', { ...a.spouse, birth_date: v })} /></Field>
          </div>
          <div className={labelCls}>הכנסה של בן/בת הזוג
            <Pills value={a.spouse.income} onChange={v => set('spouse', { ...a.spouse, income: v })}
              options={[{ value: 'none', label: 'אין הכנסה' }, { value: 'work', label: 'עבודה / קצבה / עסק' }, { value: 'other', label: 'הכנסה אחרת' }]} />
          </div>
        </>
      )}

      <H>ילדים שטרם מלאו להם 19 בשנת המס</H>
      {a.children.map((c, i) => (
        <div key={i} className="rounded-xl bg-slate-50 p-3 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Field label="שם"><input className={inputCls} value={c.name} onChange={e => setRow('children', i, 'name', e.target.value)} required /></Field>
            <Field label="תאריך לידה"><DateField value={c.birth_date} onChange={v => setRow('children', i, 'birth_date', v)} required /></Field>
          </div>
          <Field label="מספר זהות"><input className={inputCls} inputMode="numeric" dir="ltr" maxLength={9} value={c.id_number} onChange={e => setRow('children', i, 'id_number', e.target.value)} /></Field>
          <Check checked={c.in_custody} onChange={v => setRow('children', i, 'in_custody', v)}>הילד/ה בחזקתי</Check>
          <Check checked={c.gets_allowance} onChange={v => setRow('children', i, 'gets_allowance', v)}>אני מקבל/ת עבורו/ה קצבת ילדים מביטוח לאומי</Check>
          <button type="button" onClick={() => set('children', a.children.filter((_, j) => j !== i))} className="self-start min-h-11 text-sm font-bold text-red-700 underline">הסרה</button>
        </div>
      ))}
      <button type="button" onClick={() => set('children', [...a.children, { ...emptyChild }])} className="min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-bold">הוספת ילד/ה</button>

      <H>ההכנסה מהעבודה הזאת</H>
      <div className="flex flex-col gap-2">
        {INCOME.slice(0, 4).map(o => (
          <button key={o.value} type="button" onClick={() => set('income_type', o.value)} aria-pressed={a.income_type === o.value}
            className={`text-right rounded-xl px-3 py-2.5 ${a.income_type === o.value ? 'bg-violet-600 text-white' : 'bg-white border border-slate-400 text-slate-800'}`}>
            <div className="font-bold text-sm">{o.label}</div>
            <div className={`text-sm ${a.income_type === o.value ? 'text-white' : 'text-slate-600'}`}>{o.hint}</div>
          </button>
        ))}
      </div>

      <H>הכנסות אחרות</H>
      <Pills value={a.other_income} onChange={v => set('other_income', v)} options={[{ value: 'none', label: 'אין לי הכנסות אחרות' }, { value: 'has', label: 'יש לי הכנסות אחרות' }]} />
      <div className={noteCls}>הכוונה למשכורת ממקום אחר, לקצבה או למלגה.</div>
      {a.other_income === 'has' && (
        <>
          <div className="grid grid-cols-2 gap-x-2">
            {INCOME.map(o => <Check key={o.value} checked={a.other_types.includes(o.value)} onChange={() => toggleType(o.value)}>{o.label}</Check>)}
          </div>
          <div className={labelCls}>היכן יתקבלו נקודות הזיכוי ומדרגות המס?
            <div className="flex flex-col gap-2">
              {[{ value: 'here', label: 'כאן. אני לא מקבל/ת אותן בהכנסה האחרת' }, { value: 'elsewhere', label: 'בהכנסה האחרת, ולכן לא כאן' }].map(o => (
                <button key={o.value} type="button" onClick={() => set('credit_points', o.value)} aria-pressed={a.credit_points === o.value}
                  className={`text-right min-h-11 rounded-xl px-3 py-2 text-sm font-bold ${a.credit_points === o.value ? 'bg-violet-600 text-white' : 'bg-white border border-slate-400 text-slate-800'}`}>{o.label}</button>
              ))}
            </div>
          </div>
          <Check checked={a.no_study_fund} onChange={v => set('no_study_fund', v)}>בהכנסה האחרת לא מפרישים עבורי לקרן השתלמות (או שההפרשות מצורפות שם להכנסה)</Check>
          <Check checked={a.no_pension} onChange={v => set('no_pension', v)}>בהכנסה האחרת לא מפרישים עבורי לקצבה, לאובדן כושר עבודה או לפיצויים (או שההפרשות מצורפות שם להכנסה)</Check>
        </>
      )}

      <H>בקשה לפטור או לזיכוי ממס</H>
      <div className={noteCls}>מסמנים רק מה שנכון לגביך. אם שום דבר לא מתאים, ממשיכים הלאה. את האישורים מעבירים למנהל.</div>
      {CREDITS.map(c => (
        <div key={c.key}>
          <Check checked={a.credits[c.key]} onChange={v => setCredit(c.key, v ? {} : null)}>
            {c.label}{c.note && <span className="block font-normal text-slate-600">{c.note}</span>}
          </Check>
          {a.credits[c.key] && c.extra && (
            <div className="grid grid-cols-2 gap-2 pr-7 pb-1">
              {c.extra.map(([k, label, type]) => (
                <Field key={k} label={label}>
                  {type === 'date'
                    ? <DateField value={a.credits[c.key][k] || ''} onChange={v => setCredit(c.key, { ...a.credits[c.key], [k]: v })} />
                    : <input type={type} className={inputCls} value={a.credits[c.key][k] || ''} onChange={e => setCredit(c.key, { ...a.credits[c.key], [k]: e.target.value })} />}
                </Field>
              ))}
            </div>
          )}
        </div>
      ))}

      <H>תיאום מס</H>
      <div className="flex flex-col gap-2">
        {COORDINATION.map(o => (
          <button key={o.value} type="button" onClick={() => set('coordination', o.value)} aria-pressed={a.coordination === o.value}
            className={`text-right min-h-11 rounded-xl px-3 py-2 text-sm font-bold ${a.coordination === o.value ? 'bg-violet-600 text-white' : 'bg-white border border-slate-400 text-slate-800'}`}>{o.label}</button>
        ))}
      </div>
      {a.coordination === 'other' && (
        <>
          {a.other_employers.map((r, i) => (
            <div key={i} className="rounded-xl bg-slate-50 p-3 grid grid-cols-2 gap-2">
              <Field label="המעסיק / המשלם"><input className={inputCls} value={r.name} onChange={e => setRow('other_employers', i, 'name', e.target.value)} required /></Field>
              <Field label="כתובת"><input className={inputCls} value={r.address} onChange={e => setRow('other_employers', i, 'address', e.target.value)} /></Field>
              <Field label="מספר תיק ניכויים"><input className={inputCls} inputMode="numeric" dir="ltr" value={r.file_number} onChange={e => setRow('other_employers', i, 'file_number', e.target.value)} /></Field>
              <Field label="סוג ההכנסה"><input className={inputCls} value={r.type} onChange={e => setRow('other_employers', i, 'type', e.target.value)} placeholder="עבודה / קצבה / מלגה" /></Field>
              <Field label="הכנסה חודשית (₪)"><input className={inputCls} inputMode="decimal" dir="ltr" value={r.monthly} onChange={e => setRow('other_employers', i, 'monthly', e.target.value)} /></Field>
              <Field label="המס שנוכה (₪)"><input className={inputCls} inputMode="decimal" dir="ltr" value={r.tax} onChange={e => setRow('other_employers', i, 'tax', e.target.value)} /></Field>
            </div>
          ))}
          {a.other_employers.length < 3 && (
            <button type="button" onClick={() => set('other_employers', [...a.other_employers, { ...emptyEmployer }])} className="min-h-11 rounded-xl border-2 border-violet-600 text-violet-700 font-bold">הוספת מעסיק נוסף</button>
          )}
        </>
      )}

      <H>הצהרה</H>
      <Check checked={declare} onChange={setDeclare}>
        אני מצהיר/ה שהפרטים שמסרתי מלאים ונכונים. ידוע לי שהשמטה או מסירת פרטים לא נכונים היא עבירה על פקודת מס הכנסה. אני מתחייב/ת להודיע למעסיק על כל שינוי בפרטים בתוך שבוע.
      </Check>
      <div className={labelCls}>חתימה<SignaturePad onChange={setSignature} /></div>
      <Err>{error}</Err>
      <button type="submit" disabled={busy || !declare || !signature} className={btnCls}>{busy ? 'שומר…' : 'חתימה והמשך'}</button>
    </form>
  );
}

// ---- 3 ------------------------------------------------------------------------------------------
function PensionStep({ d, onDone }) {
  const [has, setHas] = useState(d.pension?.has_fund || '');
  const [fund, setFund] = useState(d.pension?.fund_name || '');
  const { busy, error, run } = useSave(onDone);
  return (
    <form onSubmit={e => { e.preventDefault(); run(() => api.post('/my-onboarding/pension', { has_fund: has, fund_name: fund })); }} className="flex flex-col gap-3">
      <div className="text-base text-slate-900">יש לך קרן פנסיה פעילה ממקום עבודה קודם?</div>
      <Pills value={has} onChange={setHas} options={[{ value: 'yes', label: 'כן' }, { value: 'no', label: 'לא' }, { value: 'unsure', label: 'לא יודע/ת' }]} />
      {has === 'yes' && (
        <Field label="באיזו חברה?"><input className={inputCls} value={fund} onChange={e => setFund(e.target.value)} placeholder="שם הקרן שמופיע בתלוש הקודם" /></Field>
      )}
      <div className={noteCls}>
        התשובה קובעת ממתי המעסיק מפריש עבורך, לפי צו ההרחבה לפנסיה חובה: למי שיש קרן פעילה מפרישים מהיום הראשון לעבודה, ולמי שאין מתחילים אחרי שישה חודשי עבודה. אם אין לך קרן, נבקש ממך לבחור אחת בהמשך.
      </div>
      <Err>{error}</Err>
      <button type="submit" disabled={busy || !has} className={btnCls}>{busy ? 'שומר…' : 'המשך'}</button>
    </form>
  );
}

// ---- 4 ------------------------------------------------------------------------------------------
// One text of the contract. With onEdit (the manager's preview) a click turns it into a text box, like
// the customer contracts; leaving the box saves. Otherwise it is plain text.
function EditText({ as = 'p', className = '', text, k, onEdit }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(text);
  if (!onEdit || !k) return createElement(as, { className }, text);
  if (editing) {
    return (
      <textarea autoFocus value={val} onChange={e => setVal(e.target.value)} rows={Math.max(2, Math.ceil(val.length / 45))}
        onBlur={() => { setEditing(false); if (val.trim() !== text) onEdit(k, val); }}
        className="w-full rounded-lg border-2 border-violet-600 bg-white p-2 text-sm text-slate-900" />
    );
  }
  return createElement(as, { className: `${className} cursor-pointer`, onClick: () => { setVal(text); setEditing(true); } }, text);
}

// "הוסף סעיף": a text box that opens under a section (or at the end of the contract)
function AddClause({ label, onAdd }) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState('');
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="min-h-11 px-2 text-sm font-bold text-violet-700 underline text-right">{label}</button>;
  return (
    <div className="flex flex-col gap-2 w-full">
      <textarea autoFocus value={val} onChange={e => setVal(e.target.value)} rows={3} placeholder="כותבים את הסעיף. המספר נוסף לבד."
        className="w-full rounded-lg border-2 border-violet-600 bg-white p-2 text-sm text-slate-900" />
      <div className="flex gap-2">
        <button type="button" disabled={!val.trim()} onClick={() => { onAdd(val.trim()); setVal(''); setOpen(false); }} className="flex-1 min-h-11 rounded-xl bg-violet-600 text-white text-sm font-black disabled:opacity-50">הוסף לחוזה</button>
        <button type="button" onClick={() => { setVal(''); setOpen(false); }} className="min-h-11 px-4 rounded-xl border border-slate-300 text-sm font-bold text-slate-700">ביטול</button>
      </div>
    </div>
  );
}

// mark / edited / onEdit are for the manager's preview only: clauses worded from his free text (violet),
// texts he edited by hand (amber), and click-to-edit.
export function ContractText({ c, mark = [], onEdit }) {
  const isMarked = t => mark.some(m => t.endsWith(m));
  const tone = (k, t) => ((c.edited || []).includes(k) && onEdit ? 'bg-amber-100 rounded-lg px-2 py-1' : isMarked(t) ? 'bg-violet-100 rounded-lg px-2 py-1' : '');
  return (
    <div className="text-slate-900 leading-relaxed flex flex-col gap-2">
      <EditText as="div" className={`text-center text-lg font-black ${tone('title', c.title)}`} text={c.title} k="title" onEdit={onEdit} />
      {c.parties.map((t, i) => <EditText key={`p${i}`} className={`text-sm ${tone(`party|${i}`, t)}`} text={t} k={`party|${i}`} onEdit={onEdit} />)}
      {c.recitals.map((t, i) => <EditText key={`r${i}`} className={`text-sm ${i === c.recitals.length - 1 ? 'font-bold' : ''} ${tone(`recital|${i}`, t)}`} text={t} k={`recital|${i}`} onEdit={onEdit} />)}
      {[...c.sections, ...c.appendices].map((sec, si) => (
        <div key={sec.key || si} className="flex flex-col gap-1.5 pt-2">
          <EditText as="h3" className={`font-black text-slate-900 ${tone(`h|${sec.key}`, sec.heading)}`} text={sec.heading} k={sec.key && `h|${sec.key}`} onEdit={onEdit} />
          {sec.paragraphs.map((t, i) => (
            <EditText key={sec.keys?.[i] || i} className={`text-sm text-slate-800 whitespace-pre-line ${tone(sec.keys?.[i], t)}`} text={t} k={sec.keys?.[i]} onEdit={onEdit} />
          ))}
          {onEdit && sec.key && sec.key !== 'apA' && (
            <div className="flex flex-wrap items-start justify-between gap-x-3">
              <AddClause label="＋ הוסף סעיף כאן" onAdd={t => onEdit(`add|${sec.key}`, t)} />
              <button type="button" className="min-h-11 px-2 text-sm font-bold text-red-700 underline"
                onClick={() => { if (window.confirm(`להסיר מהחוזה את כל הסעיף "${sec.heading}"?`)) onEdit(`h|${sec.key}`, ''); }}>הסר את כל הסעיף</button>
            </div>
          )}
        </div>
      ))}
      {onEdit && <div className="pt-2 border-t border-slate-200"><AddClause label="＋ הוסף סעיף חדש בסוף החוזה" onAdd={t => onEdit('add|s15', t)} /></div>}
    </div>
  );
}
function ContractStep({ d, onDone }) {
  const [read, setRead] = useState(false);
  const [signature, setSignature] = useState('');
  const { busy, error, run } = useSave(onDone);
  if (d.contract_signed_at) {
    return (
      <div className="flex flex-col gap-3">
        <div className="text-sm font-bold text-emerald-800">חתמת על החוזה ב-{dmy(d.contract_signed_at)}. העותק החתום נשאר זמין לך כאן.</div>
        <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-slate-300 p-3"><ContractText c={d.contract} /></div>
      </div>
    );
  }
  if (!d.steps.details) return <div className={noteCls}>קודם ממלאים את הפרטים האישיים (שלב 1), כדי שתעודת הזהות והכתובת יופיעו בחוזה.</div>;
  return (
    <form onSubmit={e => { e.preventDefault(); run(() => api.post('/my-onboarding/contract', { read, signature })); }} className="flex flex-col gap-3">
      <div className={noteCls}>זה ההסכם בינך לבין המעסיק. קרא/י אותו עד הסוף. אם משהו לא ברור או לא תואם את מה שסוכם, לא חותמים ופונים למנהל.</div>
      <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-slate-300 p-3" tabIndex={0}><ContractText c={d.contract} /></div>
      <Check checked={read} onChange={setRead}>קראתי את ההסכם, הבנתי אותו ואני מסכים/ה לתנאיו</Check>
      <div className={labelCls}>חתימה<SignaturePad onChange={setSignature} /></div>
      <Err>{error}</Err>
      <button type="submit" disabled={busy || !read || !signature} className={btnCls}>{busy ? 'חותם…' : 'חתימה על החוזה'}</button>
    </form>
  );
}

// ---- 5 ------------------------------------------------------------------------------------------
function ConsentsStep({ d, onDone }) {
  const [location, setLocation] = useState(d.consents ? d.consents.location : null);
  const [harassment, setHarassment] = useState(!!d.consents?.harassment);
  const { busy, error, run } = useSave(onDone);
  return (
    <form onSubmit={e => { e.preventDefault(); run(() => api.post('/my-onboarding/consents', { location, harassment })); }} className="flex flex-col gap-3">
      <div className="text-sm font-black text-slate-900">רישום מיקום בהחתמת נוכחות</div>
      <div className={noteCls}>כשמחתימים כניסה או יציאה, המערכת יכולה לרשום את המיקום של הטלפון באותו רגע בלבד, כדי לוודא שההחתמה נעשתה במקום העבודה. אין מעקב בשאר הזמן. מותר לא להסכים, ואז המנהל יסכם איתך דרך אחרת לרישום הנוכחות.</div>
      <Pills value={location} onChange={setLocation} options={[{ value: true, label: 'מסכים/ה' }, { value: false, label: 'לא מסכים/ה' }]} />

      <div className="text-sm font-black text-slate-900 pt-2 border-t border-slate-200">מניעת הטרדה מינית</div>
      <div className={noteCls}>לפי החוק למניעת הטרדה מינית, התשנ"ח-1998, הטרדה מינית והתנכלות אסורות במקום העבודה, כלפי עובדים, ספקים ואורחים, והן גם עבירת משמעת. מי שנפגע/ה או ראה/תה מקרה כזה פונה למנהל/ת העסק, והפנייה תטופל בדיסקרטיות.</div>
      <Check checked={harassment} onChange={setHarassment}>קראתי והבנתי, ואני יודע/ת למי לפנות</Check>
      <Err>{error}</Err>
      <button type="submit" disabled={busy || location === null || !harassment} className={btnCls}>{busy ? 'שומר…' : 'סיום'}</button>
    </form>
  );
}

// Phase 195 — the gate: the onboarding opens only after the employee types his user name and password
// again, even when he is already logged in (Oran: someone else who opens the WhatsApp link, or picks
// up a phone that is signed in, must not get to the details, the contract or the signature). It is
// drawn over the page, so when the pass runs out in the middle of a step nothing typed is lost.
function Gate({ first, onOpen }) {
  const [cred, setCred] = useState({ username: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function unlock(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const r = await api.post('/my-onboarding/unlock', cred);
      setDocPass(r.data.pass, r.data.minutes);
      onOpen();
    } catch (err) { setError(err.response?.data?.error || 'הבדיקה נכשלה. נסו שוב.'); setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-[80] bg-[#fdf8f0] flex items-start justify-center overflow-y-auto" dir="rtl">
      <form onSubmit={unlock} className="w-full max-w-sm px-5 py-10 flex flex-col gap-3">
        <h1 className="text-2xl font-black text-slate-900">{first ? 'קליטה לעבודה' : 'צריך להזין סיסמה שוב'}</h1>
        <div className="text-sm text-slate-700 leading-relaxed">
          {first ? 'העמוד הזה אישי. כדי לפתוח אותו מזינים את שם המשתמש והסיסמה שלך במערכת, גם אם כבר נכנסת.' : 'עבר זמן מאז שהזנת את הסיסמה. מה שמילאת נשמר על המסך: מזינים שוב, וממשיכים מאותו מקום.'}
        </div>
        <label className={labelCls}>שם משתמש
          <input className={inputCls} value={cred.username} onChange={e => setCred(c => ({ ...c, username: e.target.value }))} autoComplete="username" autoCapitalize="none" dir="ltr" required />
        </label>
        <label className={labelCls}>סיסמה
          <input className={inputCls} type="password" value={cred.password} onChange={e => setCred(c => ({ ...c, password: e.target.value }))} autoComplete="current-password" dir="ltr" required />
        </label>
        <Err>{error}</Err>
        <button type="submit" disabled={busy} className={btnCls}>{busy ? 'בודק…' : 'כניסה'}</button>
      </form>
    </div>
  );
}

const BODY = { details: DetailsStep, form101: Form101Step, pension: PensionStep, contract: ContractStep, consents: ConsentsStep };

export default function MyOnboardingPage() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [openKey, setOpenKey] = useState(null);
  const [locked, setLocked] = useState(() => !hasDocPass()); // Phase 195: nothing is loaded before the password

  function load(after) {
    api.get('/my-onboarding')
      .then(r => {
        setD(r.data); setError('');
        if (r.data.employee) setOpenKey(after === 'next' || !after ? (STEPS.find(s => !r.data.steps[s.key])?.key || null) : after);
        window.dispatchEvent(new Event('crm-onboarding-changed')); // the "קליטה להשלים" badge at the top
      })
      .catch(err => { if (err.response?.status !== 423) setError('טעינת הקליטה נכשלה'); });
  }
  useEffect(() => {
    if (hasDocPass()) load();
    const lock = () => setLocked(true);
    window.addEventListener('crm-onboarding-locked', lock);
    return () => window.removeEventListener('crm-onboarding-locked', lock);
  }, []);

  const gate = locked ? <Gate first={!d} onOpen={() => { setLocked(false); if (!d) load(); }} /> : null;
  if (gate && !d) return gate;
  if (error) return <div className="max-w-xl mx-auto px-4 py-8 text-center text-red-700 font-bold" role="alert" dir="rtl">{error}</div>;
  if (!d) return <div className="max-w-xl mx-auto px-4 py-8 text-center text-slate-600" dir="rtl">טוען…</div>;
  if (!d.employee) return <div className="max-w-xl mx-auto px-4 py-8 text-center text-slate-700" dir="rtl">אין תהליך קליטה פתוח למשתמש שלך.</div>;

  const doneCount = STEPS.filter(s => d.steps[s.key]).length;
  return (
    <div className="max-w-xl mx-auto px-4 py-6 flex flex-col gap-3.5" dir="rtl">
      {gate}
      <div className="flex flex-col gap-1">
        <div className="text-sm text-slate-600">{d.employee.business}</div>
        <h1 className="text-2xl font-black text-slate-900">שלום {d.employee.full_name.split(' ')[0]}, טוב שהצטרפת</h1>
        <div className="text-sm text-slate-700 leading-relaxed">
          {d.open ? '5 שלבים קצרים, כ-7 דקות. כל שלב נשמר בנפרד, אפשר לעצור ולחזור בכל רגע.'
            : d.employee.status === 'active' ? 'הקליטה שלך הושלמה ואושרה. המסמכים שלך נשארים כאן.' : 'סיימת את כל השלבים. טופס 101 והחוזה החתום שלך זמינים כאן להצגה ולהורדה, בכל פעם שתיכנס עם המשתמש שלך. המנהל יעבור על הפרטים ויאשר.'}
        </div>
      </div>
      <div className="flex gap-1" role="img" aria-label={`${doneCount} מתוך ${STEPS.length} שלבים הושלמו`}>
        {STEPS.map(s => <div key={s.key} className={`flex-1 h-1.5 rounded-full ${d.steps[s.key] ? 'bg-violet-600' : s.key === openKey ? 'bg-violet-300' : 'bg-slate-300'}`} />)}
      </div>

      {STEPS.map((s, i) => {
        const done = d.steps[s.key], isOpen = openKey === s.key;
        const canOpen = d.open || s.key === 'contract' || s.key === 'form101'; // a finished file is read-only; the signed contract stays readable
        const Body = BODY[s.key];
        return (
          <div key={s.key} className={`bg-white rounded-2xl p-3.5 flex flex-col gap-3 ${isOpen ? 'border-2 border-violet-600' : 'border border-slate-200'}`}>
            <button type="button" disabled={!canOpen} onClick={() => setOpenKey(isOpen ? null : s.key)} aria-expanded={isOpen}
              className="flex items-center justify-between gap-2 text-right min-h-11">
              <div>
                <div className="font-black text-slate-900">{i + 1}. {s.title}</div>
                {!isOpen && <div className="text-sm text-slate-600 leading-relaxed">{s.sub}</div>}
              </div>
              {done && <span className="shrink-0 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900">הושלם</span>}
            </button>
            {/* Phase 189: once the step is done, its document can be viewed, downloaded and sent */}
            {s.key === 'form101' && d.docs?.form101 && <EmployeeDocButtons base="/my-onboarding" which="form101" title="טופס 101 שלך" self hasEmail={!!d.personal?.email} />}
            {s.key === 'contract' && d.docs?.contract && <EmployeeDocButtons base="/my-onboarding" which="contract" title="הסכם העבודה החתום שלך" self hasEmail={!!d.personal?.email} />}
            {isOpen && <Body d={d} onDone={() => load('next')} />}
          </div>
        );
      })}

      <div className="text-xs text-slate-600 text-center leading-relaxed">הפרטים שלך נשמרים אצל המעסיק בלבד ומשמשים לצורכי העסקה ושכר.</div>
    </div>
  );
}
