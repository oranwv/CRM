// תקציר המשרה — free text + files for one job, shown above its candidates (Phase 156, Oran 30.11.2026):
// notes to himself about the job and files to talk through with candidates. Files open in the
// in-app viewer (FileBoxHost) through the ref `job:<fileId>`. Managers only, like the whole module.
import { useEffect, useRef, useState } from 'react';
import api from '../../api';
import { openFileViewer } from '../../files/fileBox';

const OPEN_KEY = 'crm_job_brief_open';

export default function JobBrief({ jobId }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY) !== '0'; } catch { return true; } });
  const [text, setText]       = useState('');
  const [saved, setSaved]     = useState('');
  const [files, setFiles]     = useState([]);
  const [loaded, setLoaded]   = useState(false);
  const [saving, setSaving]   = useState(false);
  const [uploading, setUploading] = useState(0);
  const [error, setError]     = useState('');
  const taRef   = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    let alive = true;
    setLoaded(false); setError('');
    api.get(`/candidates/jobs/${jobId}/brief`)
      .then(r => { if (!alive) return; setText(r.data.brief || ''); setSaved(r.data.brief || ''); setFiles(r.data.files || []); setLoaded(true); })
      .catch(() => { if (alive) { setError('לא ניתן לטעון את התקציר'); setLoaded(true); } });
    return () => { alive = false; };
  }, [jobId]);

  // The text box grows with its content
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.max(ta.scrollHeight, 72) + 'px';
  }, [text, open, loaded]);

  function toggle() {
    setOpen(o => { const n = !o; try { localStorage.setItem(OPEN_KEY, n ? '1' : '0'); } catch {} return n; });
  }

  async function save() {
    setSaving(true); setError('');
    try {
      const { data } = await api.put(`/candidates/jobs/${jobId}/brief`, { brief: text });
      setSaved(data.brief || '');
    } catch { setError('שגיאה בשמירת התקציר'); }
    setSaving(false);
  }

  async function addFiles(e) {
    const picked = [...(e.target.files || [])];
    e.target.value = '';
    if (!picked.length) return;
    setError(''); setUploading(picked.length);
    for (const f of picked) {
      try {
        const fd = new FormData();
        fd.append('file', f);
        const { data } = await api.post(`/candidates/jobs/${jobId}/files`, fd);
        setFiles(list => [...list, data]);
      } catch (err) {
        setError(err.response?.data?.error || `העלאת "${f.name}" נכשלה`);
      }
      setUploading(n => n - 1);
    }
  }

  async function removeFile(f) {
    if (!confirm(`למחוק את הקובץ "${f.filename}"?`)) return;
    try {
      await api.delete(`/candidates/jobs/${jobId}/files/${f.id}`);
      setFiles(list => list.filter(x => x.id !== f.id));
    } catch { setError('מחיקת הקובץ נכשלה'); }
  }

  const dirty = text !== saved;

  return (
    <div className="mx-4 sm:mx-6 mb-3 bg-white border border-slate-200 rounded-2xl" dir="rtl">
      <button type="button" onClick={toggle} className="w-full flex items-center justify-between gap-2 px-4 py-3 text-right">
        <span className="font-bold text-slate-800">
          📝 תקציר המשרה
          {!open && (files.length > 0 || saved) && (
            <span className="font-normal text-xs text-slate-400 mr-2">
              {[saved ? 'יש תקציר' : '', files.length ? `${files.length} קבצים` : ''].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
        <span className="text-slate-400 text-sm">{open ? '▾' : '◂'}</span>
      </button>

      {open && (
        <div className="px-4 pb-4">
          {!loaded ? (
            <p className="text-sm text-slate-400 py-2">טוען...</p>
          ) : (
            <>
              <textarea
                ref={taRef}
                value={text}
                onChange={e => setText(e.target.value)}
                placeholder="מה חשוב לדעת על המשרה: שכר, שעות, דרישות, מה לומר למועמדים..."
                className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm leading-relaxed focus:outline-none focus:border-violet-400 transition resize-none overflow-hidden"
              />
              <div className="flex items-center justify-between gap-2 mt-1.5">
                <span className="text-xs text-amber-600">{dirty ? 'יש שינויים שלא נשמרו' : ''}</span>
                <button type="button" onClick={save} disabled={!dirty || saving}
                  className="text-sm font-bold text-white bg-violet-600 hover:bg-violet-700 px-4 py-1.5 rounded-xl transition disabled:opacity-40">
                  {saving ? 'שומר...' : 'שמור'}
                </button>
              </div>

              <p className="font-bold text-slate-700 text-sm mt-4 mb-1.5">📎 קבצים</p>
              {files.length > 0 && (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl mb-2">
                  {files.map(f => (
                    <li key={f.id} className="flex items-center gap-2 px-3 py-2">
                      <button type="button" onClick={() => openFileViewer(`job:${f.id}`, { filename: f.filename, mime: f.file_type })}
                        className="flex-1 min-w-0 text-right text-sm font-semibold text-violet-700 hover:underline truncate">
                        📄 {f.filename}
                      </button>
                      <button type="button" onClick={() => removeFile(f)} className="shrink-0 text-slate-300 hover:text-red-500 transition" title="מחק קובץ" aria-label={`מחק את ${f.filename}`}>🗑</button>
                    </li>
                  ))}
                </ul>
              )}
              <input ref={fileRef} type="file" multiple className="hidden" onChange={addFiles} />
              <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading > 0}
                className="text-sm font-bold text-violet-700 border-2 border-violet-200 hover:border-violet-400 px-3 py-1.5 rounded-xl transition disabled:opacity-60">
                {uploading > 0 ? `מעלה... (${uploading})` : '+ הוסף קובץ'}
              </button>
              {error && <p className="text-sm text-red-500 font-semibold mt-2">{error}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
