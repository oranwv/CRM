import { openFileViewer, leadFileRef } from '../files/fileBox';

// Phase 151 — two lines every "בקשה לחשבונית" shows, in the lead card banner and in the
// managers' list: the payment proof, and where the customer's invoice details stand.
export function InvoiceDetailsStatus({ sig }) {
  const complete = sig.invoice_name && sig.invoice_tax_id;
  if (complete) return <span><b className="text-emerald-700">מלאים</b> · {sig.invoice_name} · {sig.invoice_tax_id}</span>;
  const missing = [!sig.invoice_name && 'שם לחשבונית', !sig.invoice_tax_id && 'ח.פ / ע.מ / ת.ז'].filter(Boolean).join(', ');
  if (!sig.details_sent_at) return <span><b className="text-amber-700">חסרים</b> · {missing}</span>;
  if (sig.details_gave_up) return <span><b className="text-red-600">הלקוח לא מילא</b> · {missing}</span>;
  const sent = new Date(sig.details_sent_at).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  return <span><b className="text-amber-700">ממתין ללקוח</b> · חסר {missing} · הטופס נשלח {sent}{sig.details_reminders ? ` · ${sig.details_reminders} תזכורות נשלחו` : ''}</span>;
}
export function ProofLine({ sig }) {
  if (sig.no_proof) return <span><b className="text-violet-700">ללא אסמכתא</b>{sig.no_proof_reason ? ` · "${sig.no_proof_reason}"` : ''}</span>;
  const files = sig.proof_files || [];
  if (!files.length) return <span className="text-slate-400">—</span>;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {files.map((f, i) => (
        <button key={f.id} type="button" onClick={e => { e.stopPropagation(); openFileViewer(leadFileRef(f.id), { filename: f.filename, mime: f.file_type }); }}
          className="underline text-violet-700 font-semibold">קובץ {i + 1}</button>
      ))}
    </span>
  );
}
