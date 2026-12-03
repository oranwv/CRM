// Phase 193 — "פרטי העסק" in the settings screen: the business's own numbers that the employee
// documents need — the id number (עוסק / ח.פ.) for the parties line of every employment contract, and
// the deductions file number (תיק ניכויים) and phone for part א of tax form 101. Kept in settings
// (biz_company_id, biz_deductions_file, biz_phone); the contract and the 101 read them from there.
import { useEffect, useState } from 'react';
import api from '../api';

const FIELDS = [
  { key: 'biz_company_id',      label: 'מספר עוסק או ח.פ.',  hint: 'מופיע בשורת הצדדים של כל חוזה העסקה', digits: 9 },
  { key: 'biz_deductions_file', label: 'מספר תיק ניכויים',   hint: 'מופיע בחלק א של טופס 101', digits: 9 },
  { key: 'biz_phone',           label: 'טלפון של העסק',      hint: 'מופיע בחלק א של טופס 101' },
];

export default function BusinessDetailsCard() {
  const [v, setV] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/admin/settings').then(r => setV(Object.fromEntries(FIELDS.map(f => [f.key, r.data[f.key] || ''])))).catch(() => setError('טעינת הפרטים נכשלה'));
  }, []);

  async function save() {
    for (const f of FIELDS) if (f.digits && v[f.key] && v[f.key].length < 8) { setError(`${f.label}: 9 ספרות`); return; }
    setSaving(true); setSaved(false); setError('');
    try {
      await Promise.all(FIELDS.map(f => api.put(`/admin/settings/${f.key}`, { value: v[f.key].trim() })));
      setSaved(true); setTimeout(() => setSaved(false), 3000);
    } catch { setError('השמירה נכשלה'); }
    finally { setSaving(false); }
  }

  return (
    <div className="rounded-2xl p-4 bg-white border border-violet-100 shadow-sm">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-lg">🏢</span>
        <h2 className="font-black text-base text-slate-800">פרטי העסק</h2>
      </div>
      <p className="text-xs mb-3 text-slate-400">המספרים של העסק שנכנסים לחוזי ההעסקה ולטופס 101 של העובדים.</p>
      {v && FIELDS.map(f => (
        <div key={f.key}>
          <label className="block text-xs font-bold text-slate-600 mb-1" htmlFor={f.key}>{f.label} <span className="font-normal text-slate-400">· {f.hint}</span></label>
          <input id={f.key} value={v[f.key]} dir="ltr" inputMode={f.digits ? 'numeric' : 'tel'} maxLength={f.digits || 12}
            onChange={e => setV(x => ({ ...x, [f.key]: e.target.value.replace(f.digits ? /\D/g : /[^\d-]/g, '') }))}
            className="w-full rounded-xl px-3 py-2 text-sm focus:outline-none border border-violet-200 focus:border-violet-400 text-slate-700 mb-3" />
        </div>
      ))}
      {error && <p className="text-xs font-bold text-red-600 mb-2" role="alert">{error}</p>}
      <button onClick={save} disabled={saving || !v}
        className="w-full py-2.5 rounded-xl font-black text-sm transition disabled:opacity-50 text-white"
        style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
        {saving ? 'שומר...' : saved ? 'נשמר' : 'שמור'}
      </button>
    </div>
  );
}
