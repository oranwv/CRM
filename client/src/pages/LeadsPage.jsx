import { fmtGuests } from '../utils/guests';
import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import api from '../api';
import LeadCard from '../components/LeadCard';
import AddLeadModal from '../components/AddLeadModal';
import FilterPanel from '../components/FilterPanel';
import ContractTrackIcons from '../components/ContractTrackIcons';
import { useAppMode } from '../context/AppModeContext';
import { isDesktop } from '../utils/device';
import { afterBackGuardsSettle } from '../hooks/useBackGuard';

const TABS = [
  { key: 'new',        label: 'חדשים' },
  { key: 'in_process', label: 'בתהליך' },
  { key: 'closed',     label: 'סגרו עסקה' },
  { key: 'lost',       label: 'לא סגרו' },
];

// Stage options available in each filter context
const FILTER_STAGES = {
  active: ['new','new_no_answer','contacted','meeting_scheduled','meeting','offer_sent','negotiation','contract_sent','contract_signed','process_no_answer'],
  closed: ['deposit','production'],
  lost:   ['lost'],
};

// Search results are split into these sections (in order); active on top, closed-deal
// stages grouped below under headers. Empty groups are not rendered.
const SEARCH_GROUPS = [
  { key: 'active',     label: 'פעילים',        stages: FILTER_STAGES.active },
  { key: 'production', label: 'בהפקה',          stages: ['deposit', 'production'] },
  { key: 'completed',  label: 'אירוע שהסתיים',  stages: ['completed'] },
  { key: 'lost',       label: 'לא סגרו',        stages: ['lost'] },
];

const SOURCE_LABELS = {
  website_popup: 'אתר (פופאפ)', website_form: 'אתר (טופס)',
  call_event: 'Call Event', telekol: 'טלקול',
  whatsapp: 'וואטסאפ', facebook: 'פייסבוק',
  instagram: 'אינסטגרם', manual: 'ידני', landing: 'דף נחיתה', phone_call: 'שיחה נכנסת', email: 'מייל',
};

const STAGE_STYLES = {
  new:               { label: 'חדש',                 cls: 'bg-sky-100 text-sky-700 border border-sky-200' },
  new_no_answer:     { label: 'חדש ולא עונה',        cls: 'bg-slate-100 text-slate-600 border border-slate-200' },
  contacted:         { label: 'בוצעה שיחה ראשונית', cls: 'bg-amber-100 text-amber-700 border border-amber-200' },
  meeting_scheduled: { label: 'נקבעה פגישה',        cls: 'bg-fuchsia-100 text-fuchsia-700 border border-fuchsia-200' },
  meeting:           { label: 'בוצעה פגישה',         cls: 'bg-violet-100 text-violet-700 border border-violet-200' },
  offer_sent:        { label: 'נשלחה הצעת מחיר',    cls: 'bg-blue-100 text-blue-700 border border-blue-200' },
  negotiation:       { label: 'מו"מ',                cls: 'bg-orange-100 text-orange-700 border border-orange-200' },
  contract_sent:     { label: 'חוזה נשלח',           cls: 'bg-indigo-100 text-indigo-700 border border-indigo-200' },
  contract_signed:   { label: 'נחתם חוזה',           cls: 'bg-green-100 text-green-700 border border-green-200' },
  process_no_answer: { label: 'בתהליך ונעלם / לא עונה', cls: 'bg-zinc-100 text-zinc-600 border border-zinc-200' },
  deposit:           { label: 'התקבלה מקדמה',        cls: 'bg-emerald-100 text-emerald-700 border border-emerald-200' },
  production:        { label: 'הפקה',                cls: 'bg-teal-100 text-teal-700 border border-teal-200' },
  completed:         { label: 'אירוע הסתיים',        cls: 'bg-slate-200 text-slate-700 border border-slate-300' },
  lost:              { label: 'לא סגרו',             cls: 'bg-red-100 text-red-600 border border-red-200' },
};

const PRIORITY_ICONS = { normal: '', hot: '🔥', urgent: '⚡', cold: '❄️' };
const PRIORITY_ORDER = { urgent: 0, hot: 1, normal: 2, cold: 3 };

const SOURCE_COLORS = {
  website_popup: 'bg-violet-100 text-violet-700',
  website_form:  'bg-purple-100 text-purple-700',
  call_event:    'bg-orange-100 text-orange-700',
  telekol:       'bg-sky-100 text-sky-700',
  whatsapp:      'bg-green-100 text-green-700',
  facebook:      'bg-blue-100 text-blue-700',
  instagram:     'bg-pink-100 text-pink-700',
  manual:        'bg-slate-100 text-slate-600',
  landing:       'bg-indigo-100 text-indigo-700',
  phone_call:    'bg-cyan-100 text-cyan-700',
  email:         'bg-teal-100 text-teal-700',
};

const IL = { timeZone: 'Asia/Jerusalem' };

// Phase 230: unopened = new leads nobody opened yet (the blue dot); unread = leads with incoming
// messages nobody read yet (the red number). Both chosen → a lead that is either.
const EMPTY_FILTER = { persons: [], stages: [], dateRange: null, unopened: false, unread: false };
const isUnopened = l => !l.first_opened_at && (l.stage === 'new' || l.stage === 'new_no_answer');
const hasUnread  = l => Number(l.unread_count) > 0;

function hasFilter(f) {
  return f.persons.length > 0 || f.stages.length > 0 || f.dateRange !== null || !!f.unopened || !!f.unread;
}

function filterCount(f) {
  return f.persons.length + f.stages.length + (f.dateRange ? 1 : 0) + (f.unopened ? 1 : 0) + (f.unread ? 1 : 0);
}

function applyFilter(leads, filter) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return leads.filter(l => {
    if ((filter.unopened || filter.unread) && !((filter.unopened && isUnopened(l)) || (filter.unread && hasUnread(l)))) return false;
    if (filter.persons.length > 0 && !filter.persons.includes(l.assigned_name)) return false;
    if (filter.stages.length  > 0 && !filter.stages.includes(l.stage))          return false;
    if (filter.dateRange) {
      const days = { '30': 30, '60': 60, '90': 90, '180': 180 }[filter.dateRange];
      if (!l.event_date) return false;
      const ev = new Date(l.event_date); ev.setHours(0, 0, 0, 0);
      const limit = new Date(today); limit.setDate(limit.getDate() + days);
      if (ev < today || ev > limit) return false;
    }
    return true;
  });
}

function formatDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', IL);
}

function formatDateTime(d) {
  if (!d) return null;
  const dt = new Date(d);
  return {
    date: dt.toLocaleDateString('en-GB', IL),
    time: dt.toLocaleTimeString('en-GB', { ...IL, hour: '2-digit', minute: '2-digit' }),
  };
}

// "Why did this lead match?" tags shown under the name when the search is a number
// (phone and/or payment amount). amount_matches comes from the server as 'key:amount'.
const AMOUNT_MATCH_LABELS = {
  deposit_contract: 'מקדמה בחוזה',
  balance_contract: 'יתרה בחוזה',
  total_contract:   'סה"כ חוזה',
  deposit_received: 'מקדמה שהתקבלה',
  full_payment:     'תשלום מלא',
  balance_manual:   'יתרה ידנית',
};
function SearchMatchTags({ lead, search }) {
  if ((search || '').replace(/\D/g, '').length < 3) return null;
  const tags = [];
  if (lead.phone_match) tags.push({ key: 'phone', text: '📞 טלפון', cls: 'bg-violet-100 text-violet-700 border-violet-200' });
  const seen = new Set();
  for (const m of lead.amount_matches || []) {
    const [key, amt] = String(m).split(':');
    const label = AMOUNT_MATCH_LABELS[key];
    if (!label || seen.has(key)) continue;
    seen.add(key);
    tags.push({ key, text: `💰 ${label} · ₪${amt}`, cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' });
  }
  if (!tags.length) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {tags.map(t => (
        <span key={t.key} className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${t.cls}`}>{t.text}</span>
      ))}
    </div>
  );
}

function DateTimeCell({ value }) {
  const parts = formatDateTime(value);
  if (!parts) return <span>—</span>;
  return (
    <div>
      <div>{parts.date}</div>
      <div className="text-slate-400 text-xs">{parts.time}</div>
    </div>
  );
}

export default function LeadsPage() {
  const { setOpenLeadId, mode, setMode } = useAppMode();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab]           = useState('new');
  const [leads, setLeads]       = useState([]);
  const [loading, setLoading]   = useState(true);
  const [apiError, setApiError] = useState(false);
  const [search, setSearch]         = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [showAdd, setShowAdd]       = useState(false);
  const [sortCol, setSortCol]   = useState('received_at');
  const [sortDir, setSortDir]   = useState('desc');
  const [users, setUsers]       = useState([]);

  // Three independent filter states — one per section
  const [activeFilter, setActiveFilter] = useState(EMPTY_FILTER);
  const [closedFilter, setClosedFilter] = useState(EMPTY_FILTER);
  const [lostFilter,   setLostFilter]   = useState(EMPTY_FILTER);
  const [filterOpen, setFilterOpen]     = useState(false);

  const filterAreaRef = useRef(null);
  const abortRef      = useRef(null);
  const user = JSON.parse(localStorage.getItem('crm_user') || '{}');
  const [searchParams, setSearchParams] = useSearchParams();

  // Current filter object based on active tab
  const isActiveSection = tab === 'new' || tab === 'in_process';
  const currentFilter   = isActiveSection ? activeFilter : tab === 'closed' ? closedFilter : lostFilter;
  const setCurrentFilter = isActiveSection ? setActiveFilter : tab === 'closed' ? setClosedFilter : setLostFilter;
  const currentFilterCount = filterCount(currentFilter);

  // Stage options shown in the filter panel for the current section
  const stageOptions = isActiveSection ? FILTER_STAGES.active
    : tab === 'closed' ? FILTER_STAGES.closed
    : FILTER_STAGES.lost;

  // Whether we need to fetch the combined 'active' set (both new + in_process)
  const inActiveFilterMode = isActiveSection && hasFilter(activeFilter) && !debouncedSearch;

  // Where to go back to when the card opened from another screen (הפעילות שלי, ניהול, a modal…)
  // — set by utils/openLead.js through router state. Phase 63.
  const returnRef = useRef(null);
  useEffect(() => {
    const leadParam = searchParams.get('lead');
    if (leadParam) {
      const id = Number(leadParam);
      if (location.state?.returnTo) returnRef.current = { to: location.state.returnTo, mode: location.state.returnMode };
      setSelectedId(id);
      setOpenLeadId(id);
      setSearchParams({}, { replace: true, state: location.state });
    }
  }, [searchParams]);

  // Phase 112 — a card was opened (here or in another tab): drop that lead's blue dot at once.
  useEffect(() => {
    const mark = id => { if (id) setLeads(ls => ls.map(l => (l.id === id && !l.first_opened_at) ? { ...l, first_opened_at: new Date().toISOString() } : l)); };
    const onOpened  = e => mark(Number(e.detail?.id));
    const onStorage = e => { if (e.key === 'crm_lead_opened' && e.newValue) mark(Number(e.newValue.split(':')[0])); };
    window.addEventListener('crm-lead-opened', onOpened);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('crm-lead-opened', onOpened); window.removeEventListener('storage', onStorage); };
  }, []);

  function closeLead() {
    setSelectedId(null); setOpenLeadId(null);
    const back = returnRef.current;
    if (!back) return;
    returnRef.current = null;
    // The card's back-guard pops its own history entry right after a programmatic close
    // (history.back() → popstate). Navigate only after that settles, so we replace the
    // leads-list entry and not the entry the guard is about to drop.
    let done = false;
    const go = () => {
      if (done) return; done = true;
      window.removeEventListener('popstate', go);
      if (back.mode && back.mode !== mode) setMode(back.mode);
      navigate(back.to, { replace: true });
    };
    window.addEventListener('popstate', go);
    setTimeout(go, 150);
  }

  // Fetch users for the filter panel
  useEffect(() => {
    api.get('/users').then(r => setUsers(r.data)).catch(() => {});
  }, []);

  // Close filter panel on outside click
  useEffect(() => {
    if (!filterOpen) return;
    function handleClick(e) {
      if (filterAreaRef.current && !filterAreaRef.current.contains(e.target)) {
        setFilterOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [filterOpen]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadLeads = useCallback(async ({ silent = false } = {}) => {
    if (abortRef.current) abortRef.current.abort();
    const ctrl = abortRef.current = new AbortController();
    if (!silent) setLoading(true);
    // When searching: search across ALL stages (incl. lost) — grouped into sections client-side.
    // When activeFilter is set on new/in_process: fetch the combined 'active' group
    const fetchTab = debouncedSearch
      ? undefined
      : inActiveFilterMode ? 'active' : tab;
    // A single failed request used to put "שגיאה בטעינת לידים" on screen until the next 30-second
    // refresh brought the list — a blip (server restarting on a deploy, a busy DB pool, a network
    // hiccup) looked like a fault. The first load now retries twice (after 0.8s and 2.5s) while
    // still showing "טוען לידים…", and a failed background refresh keeps the list that is on screen.
    const WAITS = silent ? [] : [800, 2500];
    for (let attempt = 0; ; attempt++) {
      try {
        const { data } = await api.get('/leads', {
          params: { tab: fetchTab, search: debouncedSearch || undefined },
          signal: ctrl.signal,
        });
        setLeads(data);
        setApiError(false);
        break;
      } catch (err) {
        if (err.code === 'ERR_CANCELED' || ctrl.signal.aborted) return;
        if (attempt < WAITS.length) {
          await new Promise(r => setTimeout(r, WAITS[attempt]));
          if (ctrl.signal.aborted) return;
          continue;
        }
        console.error('Failed to load leads:', err);
        if (!silent) setApiError(true);
        break;
      }
    }
    if (!silent) setLoading(false);
  }, [tab, debouncedSearch, inActiveFilterMode]);

  useEffect(() => {
    loadLeads();
    const interval = setInterval(() => loadLeads({ silent: true }), 30000);
    return () => clearInterval(interval);
  }, [loadLeads]);

  // Phase 171 — clicking "התקבל ב" sorts purely by the day the lead arrived: hot / urgent leads are
  // not pulled to the top any more. The list as it opens, and the other two sortable columns,
  // keep hot → urgent → the rest.
  const [dateOnlySort, setDateOnlySort] = useState(false);
  function handleSort(col) {
    const explicitDate = col === 'received_at';
    if (sortCol === col && dateOnlySort === explicitDate) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortCol(col); setSortDir('desc'); }
    setDateOnlySort(explicitDate);
  }

  // Apply current section's filter client-side
  const filteredLeads = useMemo(() => {
    if (debouncedSearch) return leads; // search mode: no extra filter
    const f = isActiveSection ? activeFilter : tab === 'closed' ? closedFilter : lostFilter;
    return hasFilter(f) ? applyFilter(leads, f) : leads;
  }, [leads, tab, activeFilter, closedFilter, lostFilter, debouncedSearch]);

  const sortedLeads = useMemo(() => {
    // In search mode keep the server's relevance order (most likely match first);
    // don't re-sort by priority/column or the best match could sink down the list.
    if (debouncedSearch) return filteredLeads;
    return [...filteredLeads].sort((a, b) => {
      if (!dateOnlySort) {
        const pa = PRIORITY_ORDER[a.priority] ?? 2;
        const pb = PRIORITY_ORDER[b.priority] ?? 2;
        if (pa !== pb) return pa - pb;
      }
      if (!sortCol) return 0;
      const av = a[sortCol], bv = b[sortCol];
      if (!av && !bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      const cmp = av < bv ? -1 : av > bv ? 1 : 0;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filteredLeads, sortCol, sortDir, debouncedSearch, dateOnlySort]);

  function SortIcon({ col }) {
    if (sortCol !== col) return <span className="opacity-30 ml-0.5">↕</span>;
    return <span className="ml-0.5">{sortDir === 'asc' ? '↑' : '↓'}</span>;
  }

  function handleLogout() {
    localStorage.removeItem('crm_token');
    localStorage.removeItem('crm_user');
    document.cookie = 'crm_app=; path=/; max-age=0';
    window.location.href = '/login';
  }

  // Hide the tab switcher when active filter is set (show combined view instead)
  const showTabs = !debouncedSearch && !inActiveFilterMode;

  return (
    <div className="min-h-screen pb-16">
      {/* Header */}
      <div className="bg-white border-b border-violet-100 px-4 py-3 flex items-center gap-3 shadow-sm sticky top-0 z-20">
        <img src="/logo/app-icon.svg" alt="ProEvent" className="w-9 h-9 rounded-xl shrink-0" />
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-black text-slate-900 leading-tight">ProEvent CRM</h1>
          <p className="text-slate-400 text-xs leading-tight">{user.display_name}</p>
        </div>
        <button onClick={() => setShowAdd(true)}
          className="text-white text-sm font-bold px-4 py-2 rounded-xl transition shrink-0"
          style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)', boxShadow: '0 2px 8px rgba(124,58,237,0.3)' }}>
          + ליד חדש
        </button>
        <button onClick={handleLogout} className="text-slate-400 hover:text-slate-600 text-xs transition shrink-0">
          יציאה
        </button>
      </div>

      {/* Tabs */}
      {showTabs && (
        <div className="px-4 pt-4 pb-2">
          <div className="flex gap-1 bg-violet-100/70 rounded-xl p-1">
            {TABS.map(t => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`flex-1 py-2 rounded-lg text-sm font-bold transition ${
                  tab === t.key
                    ? 'bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active filter mode: show section label instead of tabs */}
      {inActiveFilterMode && (
        <div className="px-4 pt-4 pb-2 flex items-center gap-2" dir="rtl">
          <span className="text-sm font-bold text-violet-700">חדשים + בתהליך</span>
          <span className="text-xs text-slate-400">· כל הלידים הפעילים</span>
        </div>
      )}

      {/* Search */}
      <div className={`px-4 pb-2 ${!debouncedSearch && !inActiveFilterMode ? '' : 'pt-4'}`}>
        <input
          type="text"
          placeholder="חיפוש לפי שם, טלפון, אימייל, הערות בכרטיס או תאריך (DD.MM.YYYY)..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full border border-violet-200 bg-violet-50 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-400/20 transition"
        />
      </div>

      {/* Filter button + panel */}
      {!debouncedSearch && (
        <div className="px-4 pb-3 relative" ref={filterAreaRef} dir="rtl">
          <button
            onClick={() => setFilterOpen(o => !o)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm font-semibold border transition ${
              currentFilterCount > 0
                ? 'bg-violet-600 text-white border-violet-600'
                : 'bg-white text-slate-600 border-slate-200 hover:border-violet-300 hover:text-violet-600'
            }`}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M1 3h14v1.5L10 9v5l-4-2V9L1 4.5V3z"/>
            </svg>
            סינון
            {currentFilterCount > 0 && (
              <span className="bg-white text-violet-700 font-black text-xs w-5 h-5 rounded-full flex items-center justify-center">
                {currentFilterCount}
              </span>
            )}
          </button>

          {/* Active filter chips */}
          {currentFilterCount > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {currentFilter.unopened && (
                <span className="flex items-center gap-1 bg-violet-100 text-violet-700 text-xs px-2 py-1 rounded-full font-semibold">
                  לידים חדשים שלא נפתחו
                  <button onClick={() => setCurrentFilter(f => ({ ...f, unopened: false }))} className="hover:text-violet-900">✕</button>
                </span>
              )}
              {currentFilter.unread && (
                <span className="flex items-center gap-1 bg-violet-100 text-violet-700 text-xs px-2 py-1 rounded-full font-semibold">
                  הודעות חדשות שלא נקראו
                  <button onClick={() => setCurrentFilter(f => ({ ...f, unread: false }))} className="hover:text-violet-900">✕</button>
                </span>
              )}
              {currentFilter.persons.map(p => (
                <span key={p} className="flex items-center gap-1 bg-violet-100 text-violet-700 text-xs px-2 py-1 rounded-full font-semibold">
                  {p}
                  <button onClick={() => setCurrentFilter(f => ({ ...f, persons: f.persons.filter(x => x !== p) }))} className="hover:text-violet-900">✕</button>
                </span>
              ))}
              {currentFilter.stages.map(s => (
                <span key={s} className="flex items-center gap-1 bg-violet-100 text-violet-700 text-xs px-2 py-1 rounded-full font-semibold">
                  {STAGE_STYLES[s]?.label || s}
                  <button onClick={() => setCurrentFilter(f => ({ ...f, stages: f.stages.filter(x => x !== s) }))} className="hover:text-violet-900">✕</button>
                </span>
              ))}
              {currentFilter.dateRange && (
                <span className="flex items-center gap-1 bg-violet-100 text-violet-700 text-xs px-2 py-1 rounded-full font-semibold">
                  {({ '30':'30 יום','60':'60 יום','90':'90 יום','180':'6 חודשים' })[currentFilter.dateRange]}
                  <button onClick={() => setCurrentFilter(f => ({ ...f, dateRange: null }))} className="hover:text-violet-900">✕</button>
                </span>
              )}
            </div>
          )}

          {filterOpen && (
            <FilterPanel
              users={users}
              stageOptions={stageOptions}
              showUnopened={isActiveSection}
              filter={currentFilter}
              onApply={(f) => { setCurrentFilter(f); setFilterOpen(false); }}
            />
          )}
        </div>
      )}

      {/* Table */}
      <div className="px-2 pb-6" dir="rtl">
        {loading ? (
          <div className="text-center py-16 text-stone-400">
            <p className="text-3xl mb-2">⏳</p>
            <p className="text-sm">טוען לידים...</p>
          </div>
        ) : apiError ? (
          <div className="text-center py-16 text-red-400">
            <p className="text-3xl mb-2">⚠️</p>
            <p className="text-sm font-bold">שגיאה בטעינת לידים</p>
            <p className="text-xs mt-1 text-stone-400">הרשימה תיטען מחדש אוטומטית בעוד כמה שניות</p>
            <button type="button" onClick={() => loadLeads()} className="mt-3 text-sm font-bold text-violet-600 underline">נסה שוב עכשיו</button>
          </div>
        ) : sortedLeads.length === 0 ? (
          <div className="text-center py-16 text-stone-400">
            <p className="text-3xl mb-2">{currentFilterCount > 0 ? '🔍' : '📭'}</p>
            <p className="text-sm">{currentFilterCount > 0 ? 'אין לידים התואמים את הסינון' : 'אין לידים בקטגוריה זו'}</p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl shadow-sm border border-violet-100 mt-2 overflow-x-auto">
            <table className="w-full text-xs min-w-[900px]">
              <thead>
                <tr className="bg-violet-50/60 text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-violet-100">
                  <th className="px-2 py-3 text-right">#</th>
                  <th className="px-2 py-3 text-right">שם האירוע</th>
                  <th className="px-2 py-3 text-right">סטטוס</th>
                  <th onClick={() => handleSort('last_interaction_at')} className="px-2 py-3 text-right cursor-pointer select-none hover:text-violet-700">פעילות אחרונה<SortIcon col="last_interaction_at" /></th>
                  <th onClick={() => handleSort('received_at')} className="px-2 py-3 text-right cursor-pointer select-none hover:text-violet-700">התקבל ב<SortIcon col="received_at" /></th>
                  <th className="px-2 py-3 text-right">טלפון</th>
                  <th onClick={() => handleSort('event_date')} className="px-2 py-3 text-right cursor-pointer select-none hover:text-violet-700">תאריך אירוע<SortIcon col="event_date" /></th>
                  <th className="px-2 py-3 text-right">סוג אירוע</th>
                  <th className="px-2 py-3 text-right">מוזמנים</th>
                  <th className="px-2 py-3 text-right">מקור</th>
                  <th className="px-2 py-3 text-right">אחראי</th>
                  <th className="px-2 py-3 text-right">משימות</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-violet-50">
                {(() => {
                  const renderRow = (lead, idx) => (
                  <tr
                    key={lead.id}
                    onClick={() => {
                      // Desktop: open the lead in its own browser tab; mobile: in-page overlay.
                      if (isDesktop()) window.open(`/leads/${lead.id}`, '_blank');
                      else { setSelectedId(lead.id); setOpenLeadId(lead.id); }
                    }}
                    className="hover:bg-violet-50/40 cursor-pointer transition"
                  >
                    <td className="px-2 py-3 text-slate-400 font-medium">{idx + 1}</td>
                    <td className="px-2 py-3 font-semibold text-slate-800">
                      <div className="flex items-center gap-1.5">
                        {PRIORITY_ICONS[lead.priority] && <span>{PRIORITY_ICONS[lead.priority]}</span>}
                        {lead.avatar_url && (
                          <img src={lead.avatar_url} className="w-7 h-7 rounded-full object-cover shrink-0" onError={e => e.target.style.display='none'} />
                        )}
                        {!lead.first_opened_at && (lead.stage === 'new' || lead.stage === 'new_no_answer') && (
                          <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0" title="ליד חדש שעוד לא נפתח" aria-label="ליד חדש שעוד לא נפתח" />
                        )}
                        <span>{lead.name || lead.event_name || '—'}</span>
                      </div>
                      {lead.name && lead.event_name && lead.event_name !== lead.name && (
                        <p className="text-xs font-normal text-slate-400 mt-0.5">🎉 {lead.event_name}</p>
                      )}
                      <SearchMatchTags lead={lead} search={debouncedSearch} />
                    </td>
                    <td className="px-2 py-3">
                      {(() => {
                        const s = STAGE_STYLES[lead.stage];
                        return s ? (
                          <div className="flex flex-col items-start gap-1">
                            <div className="flex items-center gap-1.5">
                              <span className={`font-bold px-2 py-0.5 rounded-full ${s.cls}`}>{s.label}</span>
                              {lead.stage === 'contract_sent' && <ContractTrackIcons lead={lead} />}
                            </div>
                            {lead.last_call_unanswered && (
                              <span className="font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-amber-100 text-amber-700 border border-amber-200" title="השיחה האחרונה אליו לא נענתה">לא ענה</span>
                            )}
                          </div>
                        ) : '—';
                      })()}
                    </td>
                    <td className="px-2 py-3 text-slate-500">
                      <div className="flex items-center gap-1">
                        {lead.unread_count > 0 && (
                          <span className="w-2 h-2 rounded-full bg-green-500 shrink-0 animate-pulse" title="הודעה חדשה שלא נקראה" />
                        )}
                        <DateTimeCell value={lead.last_interaction_at} />
                      </div>
                    </td>
                    <td className="px-2 py-3 text-slate-500"><DateTimeCell value={lead.received_at} /></td>
                    <td className="px-2 py-3 text-slate-600" dir="ltr" style={{ textAlign: 'left' }}>
                      {lead.phone ? (
                        <a href={`tel:${lead.phone}`}
                           onClick={e => {
                             e.stopPropagation();
                             // Log a dial attempt in the lead's activity timeline.
                             api.post(`/leads/${lead.id}/interactions`, { type: 'call_attempt', direction: 'outbound', source: 'dial' }).catch(() => {});
                           }}
                           className="text-violet-700 hover:underline font-medium">
                          {lead.phone}
                        </a>
                      ) : '—'}
                    </td>
                    <td className="px-2 py-3 text-slate-600">{lead.event_date_text || formatDate(lead.event_date)}</td>
                    <td className="px-2 py-3 text-slate-600">{lead.event_type || '—'}</td>
                    <td className="px-2 py-3 text-slate-600" dir="ltr">{fmtGuests(lead) || '—'}</td>
                    <td className="px-2 py-3">
                      <span className={`font-semibold px-2 py-0.5 rounded-full ${SOURCE_COLORS[lead.source] || 'bg-stone-100 text-stone-600'}`}>
                        {SOURCE_LABELS[lead.source] || lead.source}
                      </span>
                      {/* Phase 164: the lead also arrived through another channel */}
                      {(lead.also_sources || []).map(a => (
                        <span key={a.source} className="block w-fit mt-1 font-semibold px-2 py-0.5 rounded-full border border-dashed border-amber-400 bg-amber-50 text-amber-800 whitespace-nowrap">
                          הגיע גם מ-{SOURCE_LABELS[a.source] || a.source} · {new Date(a.at).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', timeZone: 'Asia/Jerusalem' })}
                        </span>
                      ))}
                    </td>
                    <td className="px-2 py-3 text-slate-500">{lead.assigned_name || '—'}</td>
                    <td className="px-2 py-3">
                      {lead.overdue_tasks > 0 ? (
                        <span className="inline-flex items-center gap-1 bg-red-100 text-red-600 font-bold px-2 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse inline-block" />
                          {lead.overdue_tasks}
                        </span>
                      ) : lead.open_tasks > 0 ? (
                        <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-600 font-bold px-2 py-0.5 rounded-full">
                          {lead.open_tasks}
                        </span>
                      ) : '—'}
                    </td>
                  </tr>
                  );
                  if (!debouncedSearch) return sortedLeads.map((lead, idx) => renderRow(lead, idx));
                  // Search mode: split into labeled sections (active on top, closed-deal below).
                  let _n = 0;
                  return SEARCH_GROUPS.map(g => {
                    const gl = sortedLeads.filter(l => g.stages.includes(l.stage));
                    if (!gl.length) return null;
                    return (
                      <Fragment key={g.key}>
                        <tr className="bg-violet-100/70 border-b border-violet-100">
                          <td colSpan={12} className="px-3 py-2 font-black text-slate-600 text-right">{g.label} ({gl.length})</td>
                        </tr>
                        {gl.map(lead => renderRow(lead, _n++))}
                      </Fragment>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedId && (
        <LeadCard leadId={selectedId} onClose={closeLead} onUpdated={loadLeads} />
      )}
      {showAdd && (
        <AddLeadModal onClose={() => setShowAdd(false)} onSaved={(created, info) => {
          setShowAdd(false); loadLeads();
          // Phase 111 — open the new lead's card. Desktop already got it in its own tab; here
          // (phone, or a blocked tab) open it in-page, once the modal's back-guard has settled
          // so its history.back() does not eat the card's own guard entry.
          if (created?.id && !info?.openedInTab) {
            afterBackGuardsSettle(() => { setSelectedId(created.id); setOpenLeadId(created.id); });
          }
        }} />
      )}
    </div>
  );
}
