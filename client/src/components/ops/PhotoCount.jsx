// Inventory count by photo (Phase 203). Two pieces used by ChecklistDetail:
//   <PhotoCountCard>   — the "ספירה בצילום" card at the top of an inventory checklist: pick the
//                        location, photograph one shelf (or pick a photo), the server counts it.
//   <PhotoCountSummary> — ONE summary for all the photos of a count (Phase 206, Oran 5.12: "don't
//                        walk me through every photo"): everything that was identified with its
//                        total, a range ("בין 5 ל-8") where the system is not sure, and at the end
//                        the bottles it could not identify, framed on their photo.
// The numbers are a proposal — nothing reaches the inventory until the worker confirms.
import { useState, useRef, useEffect } from 'react';
import api from '../../api';
import { PHOTO_LOCATIONS, locationLabel } from './photoCountShared';

const MAX_PHOTOS = 24; // picked from the gallery in one go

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

export function PhotoCountCard({ run, onResult, onDone }) {
  const [location, setLocation] = useState('storeroom');
  const [busy,     setBusy]     = useState(false);
  const [progress, setProgress] = useState(null); // { at, of } while photos are being counted
  const [error,    setError]    = useState('');
  const [notice,   setNotice]   = useState('');
  const [photos,   setPhotos]   = useState(null); // null = closed
  const cameraRef  = useRef(null);
  const galleryRef = useRef(null);

  // One photo from the camera, or several picked from the gallery (Phase 205). They are counted
  // one after the other; every finished count is handed to onResult and onDone is called after the
  // last one — ChecklistDetail then shows one summary for all of them (Phase 206).
  async function send(files) {
    const list = [...(files || [])].filter(f => /^image\//.test(f.type || '')).slice(0, MAX_PHOTOS);
    if (!list.length || !run) return;
    setBusy(true); setError('');
    setNotice(files.length > MAX_PHOTOS ? `נבחרו ${files.length} תמונות — נספרות ${MAX_PHOTOS} הראשונות (עד ${MAX_PHOTOS} בבת אחת).` : '');
    let failed = 0, lastError = '';
    const fail = (msg) => { failed++; lastError = msg || 'הספירה מהתמונה נכשלה, נסה שוב'; };
    // Phase 209: the photos are uploaded and the SERVER counts them in the background (4 at a time),
    // so the count goes on when the worker leaves the app; this screen only asks where it stands.
    const pending = new Map(); // job id → { blob, seq }
    for (let i = 0; i < list.length; i++) {
      setProgress({ stage: 'upload', at: i + 1, of: list.length });
      try {
        const blob = await shrink(list[i]);
        const fd = new FormData();
        fd.append('photo', blob, 'shelf.jpg');
        fd.append('location', location);
        fd.append('background', '1');
        const { data } = await api.post(`/operations/checklist-runs/${run.id}/photo-count`, fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
        pending.set(data.job_id, { blob, seq: i + 1 });
      } catch (err) {
        fail(err.response?.data?.error || 'העלאת התמונה נכשלה');
      }
    }
    const total = pending.size;
    let done = 0, misses = 0;
    while (pending.size) {
      setProgress({ stage: 'count', at: done, of: total });
      await new Promise(r => setTimeout(r, 3000));
      let jobs;
      try {
        ({ data: jobs } = await api.get(`/operations/checklist-runs/${run.id}/photo-count/jobs`, { params: { ids: [...pending.keys()].join(',') }, timeout: 20000 }));
        misses = 0;
      } catch {
        // no network for a moment (the phone was in a pocket) — the server is still counting
        if (++misses > 100) { for (let k = pending.size; k > 0; k--) fail('אין חיבור לשרת'); break; }
        continue;
      }
      for (const j of jobs) {
        const p = pending.get(j.id);
        if (!p || j.status === 'queued' || j.status === 'running') continue;
        pending.delete(j.id); done++;
        if (j.status === 'done') onResult({ ...j.result, previewUrl: URL.createObjectURL(p.blob), seq: p.seq, of: list.length });
        else fail(j.status === 'lost' ? 'השרת הופעל מחדש באמצע הספירה' : j.error);
      }
    }
    if (failed) setError(list.length === 1 ? lastError : `${failed} מתוך ${list.length} תמונות לא נספרו — ${lastError}`);
    setProgress(null);
    setBusy(false);
    onDone?.();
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
          <CameraIcon /> {busy ? (progress?.stage === 'upload' && progress.of > 1 ? `מעלה ${progress.at} מתוך ${progress.of}…` : progress?.of > 1 ? `נספרו ${progress.at} מתוך ${progress.of}…` : 'סופר…') : 'צלם מדף'}
        </button>
        <button onClick={() => galleryRef.current?.click()} disabled={busy}
          className="flex-1 border border-slate-300 text-slate-600 rounded-lg min-h-[48px] text-sm font-bold disabled:opacity-60">
          מהגלריה
        </button>
      </div>
      <p className="text-xs text-slate-500">
        {busy ? (progress?.stage === 'upload' ? 'מעלה את התמונות. אל תסגור את המסך עד שההעלאה מסתיימת.' : 'הספירה רצה בשרת, אפשר לעבור לאפליקציה אחרת ולחזור. הסיכום ייפתח כאן כשהיא תסתיים.') : `מהגלריה אפשר לבחור כמה תמונות יחד (עד ${MAX_PHOTOS}) — מדף אחד בכל תמונה.`}
      </p>
      {notice && <p className="text-xs text-slate-500">{notice}</p>}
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

const REASONS = {
  hidden:           'סוף הטור מוסתר',
  fill_unclear:     'בקבוק כהה — לא רואים אם הוא מלא',
  boxes:            'קופסאות סגורות — לא רואים אם הן מלאות',
  unsure_product:   'לא בטוח בזיהוי',
  over_capacity:    'נספרו יותר בקבוקים ממה שנכנס בטורים',
  carton_size:      'ארגזים סגורים לא נספרו — לא כתוב כמה בארגז',
  more_than_before: 'יותר מהספירה הקודמת',
};
const norm = (name) => String(name || '').trim().toLowerCase().replace(/[’'`´"״׳.]/g, '').replace(/\s+/g, ' ');

// All the photos of one count → one line per drink. Where the system is not sure the line is a
// range: lo = what is certain (dark bottles whose fill cannot be seen and closed gift boxes are
// left out), hi = the most it can be (a hidden column counted as full).
function mergeResults(results) {
  const by = new Map();
  const line = (key, base) => { if (!by.has(key)) by.set(key, { key, lo: 0, hi: 0, reasons: [], details: [], open: 0, exact: null, include: true, editing: false, ...base }); return by.get(key); };
  for (const res of results) {
    for (const r of [...res.rows, ...res.unlisted]) {
      const isNew = r.item === null;
      if (isNew && !r.max) continue; // only closed cartons / nothing countable
      const l = line(isNew ? `n${norm(r.name)}` : `i${r.item}`, { item: r.item, name: r.name, isNew });
      l.lo += Math.max(0, r.min - (r.fill_unclear || 0) - (r.boxes || 0));
      l.hi += r.max;
      l.open += r.open || 0;
      for (const x of r.reasons) if (!l.reasons.includes(x)) l.reasons.push(x);
      if (r.detail) l.details.push(r.detail);
    }
  }
  return [...by.values()];
}

export function PhotoCountSummary({ results, onCancel, onSave }) {
  const [lines, setLines] = useState(() => mergeResults(results));
  // unidentified: choice = line key | { name } (typed) | 'unknown' | null (not answered)
  const [unknowns, setUnknowns] = useState(() => results.flatMap((res, p) => res.unidentified.map(u => ({ ...u, photo: p, choice: null, typed: '' }))));
  useEffect(() => () => { for (const r of results) if (r.previewUrl) URL.revokeObjectURL(r.previewUrl); }, [results]);

  const patch = (key, p) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...p } : l)));
  const setChoice = (i, p) => setUnknowns(us => us.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const btnPrimary   = 'flex-1 bg-violet-600 text-white border border-violet-600 rounded-lg min-h-[44px] text-sm font-bold';
  const btnSecondary = 'flex-1 bg-white text-slate-600 border border-slate-300 rounded-lg min-h-[44px] text-sm font-bold';

  // Unidentified bottles the worker assigned are added to that drink; ones left open widen the
  // maximum of every list item the model said they could be.
  const extra = (l) => {
    let lo = 0, hi = 0;
    for (const u of unknowns) {
      if (u.choice === l.key) { lo += u.count; hi += u.count; }
      else if ((u.choice === null || u.choice === 'unknown') && l.item !== null && u.candidates.includes(l.item)) hi += u.count;
    }
    return { lo, hi };
  };
  const total = (l) => {
    const e = extra(l);
    return l.exact !== null ? { lo: l.exact + e.lo, hi: l.exact + e.hi } : { lo: l.lo + e.lo, hi: l.hi + e.hi };
  };
  const typedLines = unknowns.filter(u => u.choice && u.choice.name?.trim());
  const shown = lines.filter(l => l.include);
  const location = results[0]?.location;
  const problems = [...new Set(results.map(r => r.photo_problem).filter(Boolean))];

  function save() {
    const out = [];
    for (const l of shown) {
      const t = total(l);
      const notes = [...l.details];
      if (l.exact !== null) notes.push(`תוקן ל-${l.exact}`);
      else for (const x of l.reasons) notes.push(REASONS[x]);
      const assigned = unknowns.filter(u => u.choice === l.key).reduce((a, u) => a + u.count, 0);
      if (assigned) notes.push(`${assigned} זוהו ידנית`);
      out.push({ ...(l.isNew ? { newName: l.name } : { item: l.item }), min: t.lo, max: t.hi, detail: notes.join(' · ') });
    }
    for (const u of typedLines) out.push({ newName: u.choice.name.trim(), min: u.count, max: u.count, detail: `${u.count} זוהו ידנית` });
    onSave(out, { location });
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-slate-50" dir="rtl">
      <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-slate-100">
        <button onClick={onCancel} className="text-violet-600 font-bold text-sm flex items-center gap-1 min-h-[44px]">
          <span>→</span> חזרה
        </button>
        <div className="text-center">
          <p className="font-black text-slate-800 text-base">{locationLabel(location)} · סיכום ספירה</p>
          <p className="text-[11px] text-slate-500">{results.length === 1 ? 'תמונה אחת' : `${results.length} תמונות`}</p>
        </div>
        <div className="w-16" />
      </div>

      <div className="flex-1 overflow-auto pb-3">
        <div className="flex gap-2 overflow-x-auto px-4 pt-3">
          {results.map((r, i) => r.previewUrl && (
            <img key={i} src={r.previewUrl} alt={`תמונה ${i + 1}`} className="h-20 w-20 flex-none object-cover rounded-lg bg-slate-200" />
          ))}
        </div>
        {problems.map(p => (
          <p key={p} className="mx-4 mt-3 px-3 py-2 bg-amber-50 border border-amber-300 rounded-lg text-[13px] font-semibold text-amber-900">{PROBLEMS[p]}</p>
        ))}

        <p className="mx-4 mt-3 mb-2 text-[13px] font-bold text-slate-800">
          {shown.length === 0 ? 'לא זוהו משקאות בתמונות.' : `סך הכל זיהיתי ${shown.length} ${shown.length === 1 ? 'משקה' : 'משקאות'}:`}
        </p>
        {shown.length > 0 && (
          <div className="border-t border-slate-100">
            {shown.map(l => {
              const t = total(l);
              const range = t.hi > t.lo;
              const why = l.exact === null ? l.reasons.map(x => REASONS[x]) : [];
              return (
                <div key={l.key} className={`flex items-center gap-3 px-4 py-2.5 border-b border-slate-100 ${range ? 'bg-amber-50' : 'bg-white'}`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-800">{l.name}</p>
                    {l.isNew && <p className="text-xs font-semibold text-violet-700">לא ברשימה — יתווסף כפריט חדש</p>}
                    {why.length > 0 && <p className="text-xs text-amber-800">{why.join(' · ')}</p>}
                    {l.open > 0 && <p className="text-xs text-slate-500">{l.open === 1 ? 'בקבוק פתוח אחד לא נספר' : `${l.open} בקבוקים פתוחים לא נספרו`}</p>}
                  </div>
                  {l.editing
                    ? <Stepper value={l.exact ?? t.lo} onChange={v => patch(l.key, { exact: v })} />
                    : <button aria-label={`תיקון הכמות של ${l.name}`} onClick={() => patch(l.key, { editing: true, exact: l.exact ?? l.lo })}
                        className={`min-w-[56px] min-h-[44px] px-2 border rounded-lg bg-white text-base font-bold ${range ? 'border-amber-300 text-amber-900' : 'border-slate-200 text-slate-800'}`}>
                        {range ? `בין ${t.lo} ל-${t.hi}` : t.lo}
                      </button>}
                  {l.isNew && (
                    <button aria-label={`לא להוסיף את ${l.name}`} onClick={() => patch(l.key, { include: false })}
                      className="text-slate-300 hover:text-red-500 text-xl leading-none px-1 min-h-[44px]">×</button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {shown.some(l => total(l).hi > total(l).lo) && (
          <p className="mx-4 mt-2 text-xs text-slate-500">שורה עם "בין … ל-…" נשמרת כהערכה, והחוסרים מחושבים לפי המספר הנמוך. לחיצה על המספר מאפשרת לקבוע כמות מדויקת.</p>
        )}

        {unknowns.length > 0 && (
          <p className="mx-4 mt-4 text-[13px] font-bold text-slate-800">
            לא זיהיתי {unknowns.reduce((a, u) => a + u.count, 0)} בקבוקים. אפשר להגיד לי מה הם, או להשאיר:
          </p>
        )}
        {unknowns.map((u, i) => {
          const url = results[u.photo]?.previewUrl;
          return (
            <div key={`u${i}`} className="mx-4 mt-2.5 p-3 bg-white border border-slate-200 rounded-xl space-y-2">
              <p className="text-sm font-bold text-slate-800">{u.count === 1 ? 'בקבוק אחד' : `${u.count} בקבוקים`}{u.description ? ` — ${u.description}` : ''}</p>
              {url && (
                <div className="relative rounded-lg overflow-hidden bg-slate-200">
                  <img src={url} alt="התמונה, עם סימון הבקבוקים שלא זוהו" className="block w-full" />
                  {u.box && (
                    <div aria-hidden="true" className="absolute border-[3px] border-red-500 rounded-md"
                      style={{ left: `${u.box[0] * 100}%`, top: `${u.box[1] * 100}%`, width: `${(u.box[2] - u.box[0]) * 100}%`, height: `${(u.box[3] - u.box[1]) * 100}%`, boxShadow: '0 0 0 2px #ffffff' }} />
                  )}
                </div>
              )}
              {u.box && <p className="text-xs text-slate-500">הבקבוקים מסומנים במסגרת האדומה.</p>}
              {shown.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {shown.map(l => (
                    <button key={l.key} onClick={() => setChoice(i, { choice: l.key, typed: '' })}
                      className={`${u.choice === l.key ? btnPrimary : btnSecondary} px-3 flex-none`}>{l.name}</button>
                  ))}
                </div>
              )}
              <input value={u.typed} placeholder={shown.length > 0 ? 'או הקלד את שם המשקה' : 'הקלד את שם המשקה'} aria-label="שם המשקה"
                onChange={e => setChoice(i, { typed: e.target.value, choice: e.target.value.trim() ? { name: e.target.value } : null })}
                className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 text-sm bg-white" />
            </div>
          );
        })}
      </div>

      <div className="flex gap-2 px-4 py-3 bg-white border-t border-slate-100">
        <button className={btnSecondary} onClick={onCancel}>בטל</button>
        <button className={`${btnPrimary} flex-[2] disabled:opacity-50`} disabled={shown.length === 0 && typedLines.length === 0} onClick={save}>אשר ושמור</button>
      </div>
    </div>
  );
}
