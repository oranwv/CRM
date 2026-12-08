import { useState, useRef, useLayoutEffect } from 'react';

const STAGE_LABELS = {
  new: 'חדש', new_no_answer: 'חדש ולא עונה', contacted: 'בוצעה שיחה ראשונית',
  meeting_scheduled: 'נקבעה פגישה', meeting: 'בוצעה פגישה',
  offer_sent: 'נשלחה הצעת מחיר', negotiation: 'מו"מ',
  contract_sent: 'חוזה נשלח', contract_signed: 'נחתם חוזה', process_no_answer: 'בתהליך ונעלם / לא עונה',
  deposit: 'התקבלה מקדמה',
  production: 'הפקה', lost: 'לא סגרו',
};

const DATE_OPTIONS = [
  { value: '30',  label: '30 יום' },
  { value: '60',  label: '60 יום' },
  { value: '90',  label: '90 יום' },
  { value: '180', label: '6 חודשים' },
];

const EMPTY_FILTER = { persons: [], stages: [], dateRange: null, unopened: false, unread: false };

export default function FilterPanel({ users, stageOptions, filter, onApply, showUnopened = false }) {
  const [pending, setPending] = useState(filter);

  // The panel ends above the bottom bar: its height is what is left on the screen below its top
  // (it scrolls inside itself, the "סנן" button stays at its bottom). Phase 231.
  const box = useRef(null);
  const [maxH, setMaxH] = useState(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = box.current; if (!el) return;
      const nav = document.querySelector('nav.fixed.bottom-0');
      setMaxH(Math.max(220, window.innerHeight - el.getBoundingClientRect().top - (nav?.offsetHeight || 0) - 10));
    };
    fit();
    window.addEventListener('resize', fit); window.addEventListener('scroll', fit, true);
    return () => { window.removeEventListener('resize', fit); window.removeEventListener('scroll', fit, true); };
  }, []);

  const hasAny = pending.persons.length > 0 || pending.stages.length > 0 || pending.dateRange !== null || !!pending.unopened || !!pending.unread;

  function togglePerson(name) {
    const persons = pending.persons.includes(name)
      ? pending.persons.filter(p => p !== name)
      : [...pending.persons, name];
    setPending({ ...pending, persons });
  }

  function toggleStage(key) {
    const stages = pending.stages.includes(key)
      ? pending.stages.filter(s => s !== key)
      : [...pending.stages, key];
    setPending({ ...pending, stages });
  }

  function toggleDate(val) {
    setPending({ ...pending, dateRange: pending.dateRange === val ? null : val });
  }

  return (
    <div
      ref={box} style={maxH ? { maxHeight: maxH } : undefined}
      className="absolute right-4 left-4 z-30 mt-1 bg-white rounded-2xl shadow-xl border border-violet-100 p-4 pb-0 space-y-4 max-h-[58vh] overflow-y-auto"
      dir="rtl"
    >
      {/* Header row */}
      <div className="flex items-center justify-between">
        <span className="font-bold text-slate-700 text-sm">סינון</span>
        {hasAny && (
          <button
            onClick={() => onApply(EMPTY_FILTER)}
            className="text-xs text-rose-500 hover:text-rose-700 font-semibold transition"
          >
            נקה הכל
          </button>
        )}
      </div>

      {/* מחכים לטיפול (Phase 230) — new leads nobody opened, incoming messages nobody read */}
      <div>
        <p className="text-xs font-bold text-slate-400 mb-2">מחכים לטיפול</p>
        <div className="flex flex-wrap gap-2">
          {[...(showUnopened ? [['unopened', 'לידים חדשים שלא נפתחו']] : []), ['unread', 'הודעות חדשות שלא נקראו']].map(([key, label]) => (
            <button key={key} onClick={() => setPending({ ...pending, [key]: !pending[key] })}
              className={`text-xs px-3 py-1.5 rounded-full font-semibold border transition ${
                pending[key]
                  ? 'bg-violet-600 text-white border-violet-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-violet-300 hover:text-violet-600'
              }`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* אחראי */}
      {users.length > 0 && (
        <div>
          <p className="text-xs font-bold text-slate-400 mb-2">אחראי</p>
          <div className="flex flex-wrap gap-2">
            {users.map(u => {
              const active = pending.persons.includes(u.display_name);
              return (
                <button
                  key={u.id}
                  onClick={() => togglePerson(u.display_name)}
                  className={`text-xs px-3 py-1.5 rounded-full font-semibold border transition ${
                    active
                      ? 'bg-violet-600 text-white border-violet-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-violet-300 hover:text-violet-600'
                  }`}
                >
                  {u.display_name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* סטטוס */}
      {stageOptions.length > 1 && (
        <div>
          <p className="text-xs font-bold text-slate-400 mb-2">סטטוס</p>
          <div className="flex flex-wrap gap-2">
            {stageOptions.map(key => {
              const active = pending.stages.includes(key);
              return (
                <button
                  key={key}
                  onClick={() => toggleStage(key)}
                  className={`text-xs px-3 py-1.5 rounded-full font-semibold border transition ${
                    active
                      ? 'bg-violet-600 text-white border-violet-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-violet-300 hover:text-violet-600'
                  }`}
                >
                  {STAGE_LABELS[key] || key}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* תאריך אירוע */}
      <div>
        <p className="text-xs font-bold text-slate-400 mb-2">תאריך אירוע (הבאים)</p>
        <div className="flex flex-wrap gap-2">
          {DATE_OPTIONS.map(opt => (
            <button
              key={opt.value}
              onClick={() => toggleDate(opt.value)}
              className={`text-xs px-3 py-1.5 rounded-full font-semibold border transition ${
                pending.dateRange === opt.value
                  ? 'bg-violet-600 text-white border-violet-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-violet-300 hover:text-violet-600'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Apply button — stays in view at the bottom of the panel; the panel scrolls inside itself so
          it never runs under the bottom bar on a phone (Phase 230) */}
      <div className="sticky bottom-0 bg-white pt-2 pb-4">
        <button
          onClick={() => onApply(pending)}
          className="w-full py-2 rounded-xl bg-violet-600 text-white text-sm font-bold hover:bg-violet-700 transition"
        >
          סנן
        </button>
      </div>
    </div>
  );
}
