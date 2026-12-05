// Inventory count by photo (Phase 203). Two pieces used by ChecklistDetail:
//   <PhotoCountCard>   — the "ספירה בצילום" card at the top of an inventory checklist: pick the
//                        location, photograph one shelf (or pick a photo), the server counts it.
//   <PhotoCountResult> — what was counted: clear rows, questions where the photo is not clear,
//                        bottles that were not identified; "אשר ושמור" hands the numbers back.
// The numbers are a proposal — nothing reaches the inventory until the worker confirms.
import { useState, useRef, useEffect } from 'react';
import api from '../../api';
import { PHOTO_LOCATIONS, locationLabel } from './photoCountShared';

const MAX_PHOTOS = 12; // picked from the gallery in one go

const PROBLEMS = {
  dark:            'התמונה חשוכה — כדאי לצלם שוב עם פלאש.',
  blurry:          'התמונה מטושטשת — כדאי לצלם שוב.',
  several_shelves: 'בתמונה יש כמה מדפים. נספר המדף שבמרכז; עדיף מדף אחד בכל תמונה.',
  no_bottles:      'לא זוהו בקבוקים בתמונה.',
};

// Phone photos are 4–12MB; 2000px on the long side is plenty for reading labels and caps.
async function shrink(file, maxSide = 2000) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob || file;
  } catch {
    return file; // a browser that cannot decode it here — the server takes the original
  }
}

function CameraIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

export function PhotoCountCard({ run, onResult }) {
  const [location, setLocation] = useState('storeroom');
  const [busy,     setBusy]     = useState(false);
  const [progress, setProgress] = useState(null); // { at, of } while photos are being counted
  const [error,    setError]    = useState('');
  const [photos,   setPhotos]   = useState(null); // null = closed
  const cameraRef  = useRef(null);
  const galleryRef = useRef(null);

  // One photo from the camera, or several picked from the gallery (Phase 205). They are counted
  // one after the other; every finished count is handed to onResult, which queues it — the worker
  // confirms the first result while the next photos are still being counted.
  async function send(files) {
    const list = [...(files || [])].filter(f => /^image\//.test(f.type || '')).slice(0, MAX_PHOTOS);
    if (!list.length || !run) return;
    setBusy(true); setError(files.length > MAX_PHOTOS ? `נספרות ${MAX_PHOTOS} התמונות הראשונות (עד ${MAX_PHOTOS} בבת אחת).` : '');
    let failed = 0, lastError = '';
    for (let i = 0; i < list.length; i++) {
      setProgress({ at: i + 1, of: list.length });
      try {
        const blob = await shrink(list[i]);
        const fd = new FormData();
        fd.append('photo', blob, 'shelf.jpg');
        fd.append('location', location);
        const { data } = await api.post(`/operations/checklist-runs/${run.id}/photo-count`, fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
        onResult({ ...data, previewUrl: URL.createObjectURL(blob), seq: i + 1, of: list.length });
      } catch (err) {
        failed++;
        lastError = err.response?.data?.error || 'הספירה מהתמונה נכשלה, נסה שוב';
      }
    }
    if (failed) setError(list.length === 1 ? lastError : `${failed} מתוך ${list.length} תמונות לא נספרו — ${lastError}`);
    setProgress(null);
    setBusy(false);
  }

  async function togglePhotos() {
    if (photos) { setPhotos(null); return; }
    try {
      const { data } = await api.get(`/operations/checklist-runs/${run.id}/photos`);
      setPhotos(data);
    } catch { setPhotos([]); }
  }

  const pick = (e) => { const files = [...(e.target.files || [])]; e.target.value = ''; send(files); };

  return (
    <div className="mx-4 mt-3 p-3.5 bg-white border border-violet-200 rounded-xl space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-black text-slate-800">ספירה בצילום</p>
        <button onClick={togglePhotos} className="text-[11px] text-violet-600 font-semibold py-1">
          {photos ? 'סגור תמונות' : 'תמונות הספירה'}
        </button>
      </div>

      {photos && (
        <div className="bg-slate-50 rounded-lg px-3 py-2 space-y-1">
          {photos.length === 0 && <p className="text-xs text-slate-500">עדיין לא צולמו תמונות בספירה הזו.</p>}
          {photos.map(p => (
            <a key={p.id} href={p.url || undefined} target="_blank" rel="noreferrer"
              className="block text-xs text-violet-700 font-semibold py-1">
              {locationLabel(p.location)} · {new Date(p.at).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
              {p.by_name ? ` · ${p.by_name}` : ''}
              <span className="font-normal text-slate-500"> — {p.counted.map(c => `${c.name} ${c.min === c.max ? c.min : `${c.min} עד ${c.max}`}`).join(', ') || 'לא נספר דבר'}</span>
            </a>
          ))}
        </div>
      )}

      <p className="text-[13px] text-slate-600">איפה סופרים?</p>
      <div className="flex flex-wrap gap-2">
        {PHOTO_LOCATIONS.map(l => (
          <button key={l.key} onClick={() => setLocation(l.key)}
            className={`px-4 min-h-[44px] rounded-full text-sm font-bold border transition ${
              location === l.key ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-slate-600 border-slate-200'}`}>
            {l.label}
          </button>
        ))}
      </div>

      <div className="bg-slate-50 rounded-lg px-3 py-2 text-[13px] text-slate-600 leading-relaxed">
        <p className="font-bold text-slate-800">איך לצלם</p>
        <p>מדף אחד בכל תמונה</p>
        <p>עם פלאש</p>
        <p>מלמעלה באלכסון, כשאפשר</p>
      </div>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
      <input ref={galleryRef} type="file" accept="image/*" multiple className="hidden" onChange={pick} />
      <div className="flex gap-2">
        <button onClick={() => cameraRef.current?.click()} disabled={busy}
          className="flex-[2] flex items-center justify-center gap-2 bg-violet-600 text-white rounded-lg min-h-[48px] text-[15px] font-bold disabled:opacity-60">
          <CameraIcon /> {busy ? (progress?.of > 1 ? `סופר ${progress.at} מתוך ${progress.of}…` : 'סופר…') : 'צלם מדף'}
        </button>
        <button onClick={() => galleryRef.current?.click()} disabled={busy}
          className="flex-1 border border-slate-300 text-slate-600 rounded-lg min-h-[48px] text-sm font-bold disabled:opacity-60">
          מהגלריה
        </button>
      </div>
      <p className="text-xs text-slate-500">
        {busy ? 'הספירה לוקחת עד חצי דקה לכל תמונה.' : `מהגלריה אפשר לבחור כמה תמונות יחד (עד ${MAX_PHOTOS}) — מדף אחד בכל תמונה.`}
      </p>
      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}

function Stepper({ value, onChange, tone = 'slate' }) {
  const btn = 'w-11 min-h-[44px] border border-slate-300 rounded-lg bg-white text-lg font-bold text-slate-800';
  return (
    <div className="flex items-center gap-2">
      <button aria-label="פחות" onClick={() => onChange(Math.max(0, value - 1))} className={btn}>−</button>
      <span className={`min-w-[28px] text-center text-base font-bold ${tone === 'amber' ? 'text-amber-900' : 'text-slate-800'}`}>{value}</span>
      <button aria-label="יותר" onClick={() => onChange(value + 1)} className={btn}>+</button>
    </div>
  );
}

// One question per row: the reason that matters most decides how it is asked.
function questionFor(row) {
  const r = row.reasons;
  if (r.includes('hidden')) return { kind: 'range', text: `רואים ${row.min}, וסוף הטור מוסתר. אם הטורים מלאים יש ${row.max}. כמה יש?` };
  if (r.includes('fill_unclear') && row.fill_unclear > 0) return { kind: 'fill', text: row.fill_unclear === 1
    ? 'בקבוק אחד כהה ולא רואים אם הוא מלא. לספור אותו?' : `${row.fill_unclear} בקבוקים כהים ולא רואים אם הם מלאים. לספור אותם?` };
  if (r.includes('over_capacity')) return { kind: 'confirm', text: `ספרתי ${row.seen} בקבוקים ב-${row.columns} טורים של ${row.per_column} — יותר ממה שנכנס. כמה יש?` };
  if (r.includes('carton_size')) return { kind: 'confirm', text: 'יש ארגזים סגורים ולא כתוב כמה בקבוקים בארגז. הם לא נספרו — הוסף אותם ידנית.' };
  if (r.includes('boxes')) return { kind: 'confirm', text: 'יש קופסאות סגורות ואי אפשר לראות אם הן מלאות. נכון?' };
  if (r.includes('unsure_product')) return { kind: 'confirm', text: `לא בטוח שזה ${row.name}${row.label ? ` (על התווית: ${row.label})` : ''}. נכון?` };
  if (r.includes('more_than_before')) return { kind: 'confirm', text: `יותר מהספירה הקודמת (${row.prev}). נכון?` };
  return { kind: 'confirm', text: 'נכון?' };
}

export function PhotoCountResult({ result, items, waiting = 0, onCancel, onSave }) {
  // rows: value = what will be saved as the count; keepRange = save min–max as an estimate
  const [rows, setRows] = useState(() => result.rows.map(r => ({ ...r, value: r.suggested, keepRange: r.max > r.min, answered: r.status === 'clear', editing: false })));
  // unidentified: choice = item index | 'unknown' | null (not answered → treated as unknown)
  const [unknowns, setUnknowns] = useState(() => result.unidentified.map(u => ({ ...u, choice: null })));
  useEffect(() => () => { if (result.previewUrl) URL.revokeObjectURL(result.previewUrl); }, [result.previewUrl]);

  const patch = (i, p) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const clear = rows.filter(r => r.status === 'clear');
  const asks  = rows.filter(r => r.status === 'ask');
  const btnPrimary   = 'flex-1 bg-violet-600 text-white border border-violet-600 rounded-lg min-h-[44px] text-sm font-bold';
  const btnSecondary = 'flex-1 bg-white text-slate-600 border border-slate-300 rounded-lg min-h-[44px] text-sm font-bold';

  function save() {
    // Per item: { item, min, max, detail }. Unidentified bottles the worker assigned are added to
    // that item; ones left as an estimate widen the maximum of every product they could be.
    const by = new Map();
    const add = (item, min, max, detail) => {
      const a = by.get(item) || { item, min: 0, max: 0, details: [] };
      a.min += min; a.max += max; if (detail) a.details.push(detail);
      by.set(item, a);
    };
    for (const r of rows) {
      const range = r.keepRange && r.max > r.min;
      add(r.item, range ? r.min : r.value, range ? r.max : r.value,
        range ? `${r.detail} (סוף הטור מוסתר)` : r.value !== r.suggested ? `${r.detail} (תוקן ל-${r.value})` : r.detail);
    }
    for (const u of unknowns) {
      if (Number.isInteger(u.choice)) add(u.choice, u.count, u.count, `${u.count} זוהו ידנית`);
      else for (const c of u.candidates) add(c, 0, u.count, `עד ${u.count} לא מזוהים (${u.description || 'רואים רק פקק'})`);
    }
    onSave([...by.values()].map(a => ({ item: a.item, min: a.min, max: a.max, detail: a.details.join(' · ') })), result);
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-slate-50" dir="rtl">
      <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-slate-100">
        <button onClick={onCancel} className="text-violet-600 font-bold text-sm flex items-center gap-1 min-h-[44px]">
          <span>→</span> חזרה
        </button>
        <div className="text-center">
          <p className="font-black text-slate-800 text-base">{locationLabel(result.location)} · תוצאת ספירה</p>
          {result.of > 1 && <p className="text-[11px] text-slate-500">תמונה {result.seq} מתוך {result.of}</p>}
        </div>
        <div className="w-16" />
      </div>

      <div className="flex-1 overflow-auto pb-3">
        {result.previewUrl && (
          <img src={result.previewUrl} alt="התמונה שצולמה" className="mx-4 mt-3 w-[calc(100%-2rem)] max-h-44 object-cover rounded-xl bg-slate-200" />
        )}
        {result.photo_problem && (
          <p className="mx-4 mt-3 px-3 py-2 bg-amber-50 border border-amber-300 rounded-lg text-[13px] font-semibold text-amber-900">{PROBLEMS[result.photo_problem]}</p>
        )}
        <p className="mx-4 mt-2.5 mb-2 text-[13px] text-slate-600">
          {rows.length === 0 && unknowns.length === 0
            ? 'לא זוהה בתמונה אף פריט מהרשימה.'
            : `זוהו ${rows.length} מוצרים · ${clear.length} ברורים · ${asks.length + unknowns.length} שאלות`}
        </p>

        {clear.length > 0 && (
          <div className="border-t border-slate-100">
            {rows.map((r, i) => r.status !== 'clear' ? null : (
              <div key={r.item} className="flex items-center gap-3 px-4 py-2.5 bg-white border-b border-slate-100">
                <svg role="img" aria-label="ברור" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#15803d" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-800">{r.name}</p>
                  <p className="text-xs text-slate-500">{r.detail}{r.open > 0 ? ` · ${r.open} פתוחים לא נספרו` : ''}</p>
                </div>
                {r.editing
                  ? <Stepper value={r.value} onChange={v => patch(i, { value: v })} />
                  : <button aria-label={`תיקון הכמות של ${r.name}`} onClick={() => patch(i, { editing: true })}
                      className="min-w-[56px] min-h-[44px] border border-slate-200 rounded-lg bg-white text-base font-bold text-slate-800">{r.value}</button>}
              </div>
            ))}
          </div>
        )}

        {rows.map((r, i) => {
          if (r.status !== 'ask') return null;
          const q = questionFor(r);
          const range = r.keepRange && r.max > r.min;
          return (
            <div key={r.item} className="mx-4 mt-2.5 p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2">
              <p className="text-sm font-bold text-amber-900">
                {r.name} — {range ? `בין ${r.min} ל-${r.max}` : `ספרתי ${r.value}`}{r.answered ? ' ✓' : ''}
              </p>
              {r.detail && <p className="text-xs text-amber-800">{r.detail}{r.open > 0 ? ` · ${r.open} פתוחים לא נספרו` : ''}</p>}
              <p className="text-[13px] text-amber-800">{q.text}</p>
              {r.notes?.map((n, k) => <p key={k} className="text-xs text-amber-800">{n}</p>)}
              {q.kind === 'fill' ? (
                <div className="flex gap-2">
                  <button className={btnPrimary} onClick={() => patch(i, { value: r.suggested, answered: true })}>כן, סגור</button>
                  <button className={btnSecondary} onClick={() => patch(i, { value: Math.max(0, r.suggested - r.fill_unclear), answered: true })}>לא, פתוח</button>
                </div>
              ) : q.kind === 'range' ? (
                <>
                  <div className="flex gap-2 items-center">
                    <button className={btnSecondary} onClick={() => patch(i, { value: r.min, keepRange: false, answered: true })}>{r.min}</button>
                    <button className={btnSecondary} onClick={() => patch(i, { value: r.max, keepRange: false, answered: true })}>{r.max}</button>
                    <Stepper tone="amber" value={r.value} onChange={v => patch(i, { value: v, keepRange: false, answered: true })} />
                  </div>
                  <button className={`${btnSecondary} w-full`} onClick={() => patch(i, { keepRange: true, answered: true })}>
                    לא יודע, להשאיר כהערכה: {r.min} עד {r.max}
                  </button>
                </>
              ) : (
                <div className="flex gap-2 items-center">
                  <button className={btnPrimary} onClick={() => patch(i, { answered: true })}>נכון</button>
                  <Stepper tone="amber" value={r.value} onChange={v => patch(i, { value: v, answered: true })} />
                </div>
              )}
            </div>
          );
        })}

        {unknowns.map((u, i) => (
          <div key={`u${i}`} className="mx-4 mt-2.5 p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2">
            <p className="text-sm font-bold text-amber-900">{u.count} בקבוקים שלא זוהו{u.choice !== null ? ' ✓' : ''}</p>
            <p className="text-[13px] text-amber-800">{u.description ? `${u.description}. ` : ''}איזה משקה זה?</p>
            {u.candidates.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {u.candidates.map(c => (
                  <button key={c} onClick={() => setUnknowns(us => us.map((x, j) => (j === i ? { ...x, choice: c } : x)))}
                    className={`${u.choice === c ? btnPrimary : btnSecondary} px-3`}>{items[c]?.name}</button>
                ))}
              </div>
            ) : (
              <select value={Number.isInteger(u.choice) ? u.choice : ''} onChange={e => setUnknowns(us => us.map((x, j) => (j === i ? { ...x, choice: e.target.value === '' ? null : parseInt(e.target.value) } : x)))}
                className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2 text-sm bg-white">
                <option value="">בחר פריט מהרשימה…</option>
                {items.map((it, c) => <option key={c} value={c}>{it.name}</option>)}
              </select>
            )}
            <button onClick={() => setUnknowns(us => us.map((x, j) => (j === i ? { ...x, choice: 'unknown' } : x)))}
              className={`${u.choice === 'unknown' ? btnPrimary : btnSecondary} w-full`}>
              {u.candidates.length > 0 ? 'לא יודע, להשאיר כהערכה' : 'לא יודע, לא לספור'}
            </button>
          </div>
        ))}

        {result.unlisted.length > 0 && (
          <p className="mx-4 mt-3 text-xs text-slate-500">
            בתמונה ולא ברשימה: {result.unlisted.map(u => `${u.label}${u.count ? ` (${u.count})` : ''}`).join(', ')}
          </p>
        )}
      </div>

      <div className="flex gap-2 px-4 py-3 bg-white border-t border-slate-100">
        <button className={btnSecondary} onClick={onCancel}>{result.of > 1 ? 'דלג על התמונה' : 'צלם שוב'}</button>
        <button className={`${btnPrimary} flex-[2] disabled:opacity-50`} disabled={rows.length === 0 && unknowns.every(u => !Number.isInteger(u.choice) && u.candidates.length === 0)} onClick={save}>{waiting > 0 || (result.of > 1 && result.seq < result.of) ? 'אשר והמשך לתמונה הבאה' : 'אשר ושמור'}</button>
      </div>
    </div>
  );
}
