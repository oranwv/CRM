import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';

// Phase 151 — the public form a customer opens from WhatsApp (/i/:token): the name for the
// חשבונית מס קבלה and a ת.ז (private) or ח.פ / ע.מ (company). The answers fill the lead card.
const API = import.meta.env.VITE_API_URL || '/api';
const KIND = { deposit: 'מקדמה', full_payment: 'תשלום' };

export default function InvoiceDetailsPage() {
  const { token } = useParams();
  const [info, setInfo]     = useState(undefined);   // undefined = loading, null = not found
  const [entity, setEntity] = useState('private');
  const [name, setName]     = useState('');
  const [taxId, setTaxId]   = useState('');
  const [busy, setBusy]     = useState(false);
  const [error, setError]   = useState(null);
  const [sent, setSent]     = useState(false);

  useEffect(() => {
    fetch(`${API}/public/invoice-details/${encodeURIComponent(token)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { setInfo(d); if (d) { setName(d.name || ''); setEntity(d.entity === 'company' ? 'company' : 'private'); } })
      .catch(() => setInfo(null));
  }, [token]);

  const digits = taxId.replace(/\D/g, '');
  const ok = name.trim().length >= 2 && digits.length >= 8 && digits.length <= 9;

  async function submit(e) {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await fetch(`${API}/public/invoice-details/${encodeURIComponent(token)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity, name: name.trim(), taxId: digits }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'השליחה נכשלה');
      setSent(true);
    } catch (err) { setError(err.message || 'השליחה נכשלה, נסו שוב'); }
    setBusy(false);
  }

  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 text-base focus:outline-none focus:border-violet-400 bg-white';
  const shell = body => (
    <div className="min-h-[100dvh] bg-slate-100 flex items-start justify-center p-4 pt-10" dir="rtl">
      <div className="bg-white rounded-3xl shadow-xl w-full max-w-sm p-6 space-y-4">{body}</div>
    </div>
  );

  if (info === undefined) return shell(<p className="text-center text-slate-400 py-8">טוען…</p>);
  if (info === null) return shell(<p className="text-center text-slate-600 py-8">הקישור לא נמצא או שכבר אינו בתוקף.</p>);
  if (sent || info.done) return shell(
    <>
      <h1 className="text-center font-black text-violet-700 text-xl">{info.business}</h1>
      <p className="text-center text-4xl">✅</p>
      <p className="text-center text-slate-700 font-semibold">{sent ? 'תודה! קיבלנו את הפרטים.' : 'הפרטים כבר התקבלו, תודה!'}</p>
      <p className="text-center text-slate-400 text-sm">החשבונית תישלח אליכם בהקדם.</p>
    </>
  );

  const amount = info.amount ? `₪${Number(info.amount).toLocaleString('he-IL')}` : '';
  const date = info.date ? new Date(info.date).toLocaleDateString('he-IL') : '';
  return shell(
    <form onSubmit={submit} className="space-y-4">
      <h1 className="text-center font-black text-violet-700 text-xl">{info.business}</h1>
      <p className="text-center text-slate-500 text-sm">
        פרטים לחשבונית מס קבלה<br />
        {[KIND[info.kind], amount, date].filter(Boolean).join(' · ')}
      </p>
      <div className="grid grid-cols-2 border-2 border-slate-200 rounded-xl overflow-hidden">
        {[['private', 'פרטי'], ['company', 'חברה / עוסק']].map(([k, label]) => (
          <button key={k} type="button" onClick={() => setEntity(k)}
            className={`py-2 text-sm font-bold transition ${entity === k ? 'bg-violet-600 text-white' : 'bg-white text-slate-500'}`}>
            {label}
          </button>
        ))}
      </div>
      <div>
        <label className="text-sm text-slate-500 block mb-1">{entity === 'company' ? 'שם החברה / העסק לחשבונית *' : 'שם מלא לחשבונית *'}</label>
        <input value={name} onChange={e => setName(e.target.value)} className={cls} autoComplete="name" />
      </div>
      <div>
        <label className="text-sm text-slate-500 block mb-1">{entity === 'company' ? 'ח.פ / ע.מ *' : 'ת.ז *'}</label>
        <input value={taxId} onChange={e => setTaxId(e.target.value)} className={cls} inputMode="numeric" placeholder="9 ספרות" maxLength={11} dir="ltr" style={{ textAlign: 'right' }} />
      </div>
      {error && <p className="text-sm text-red-600 font-semibold">{error}</p>}
      <button type="submit" disabled={!ok || busy}
        className="w-full bg-violet-600 text-white font-bold py-3 rounded-xl text-base disabled:opacity-50">
        {busy ? 'שולח…' : 'שלח'}
      </button>
    </form>
  );
}
