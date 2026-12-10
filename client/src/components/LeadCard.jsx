import { CallbackButton } from './CallbackTime';
import { useState, useEffect, useCallback, useRef } from 'react';
import AssigneesSelect, { assigneeIdsOf } from './AssigneesSelect';
import api from '../api';
import { waSendErrorText } from '../utils/waSendError';
import useBackGuard, { DIRTY_MSG } from '../hooks/useBackGuard';
import DriveFilePicker from './DriveFilePicker';
import { useAppMode } from '../context/AppModeContext';
import ProductionChecklist from './ProductionChecklist';
import ProductionScreen from './ProductionScreen';
import MeetingsBlock from './MeetingsBlock';
import ManagerNotes from './ManagerNotes';
import ShiftSchedule, { canUseShifts } from './ShiftSchedule';
import EventBriefModal from './EventBriefModal';
import SeatingChart from './SeatingChart';
import InvoiceModal from './InvoiceModal';
import PaymentProofModal from './PaymentProofModal';
import { InvoiceDetailsStatus, ProofLine } from './InvoiceRequestBits';
import PendingDocDetail from './PendingDocDetail';
import AddSupplierModal from './AddSupplierModal';
import SupplierCard from './SupplierCard';
import SupplierDealModal from './SupplierDealModal';
import { canSeeSupplierDeals, fmtDealAmount } from '../utils/supplierDeals';
import FileActions from './FileActions';
import ContractAssistant from './ContractAssistant';
import OfferBuilder, { CONTRACT_COPY } from './OfferBuilder';
import { applyContractSpec } from '../utils/contractSpec';
import { textHasDate } from '../utils/clauseDate';
import { ReviewActions, ReviewNote, LeadReviewBanners, closeReviewOnSend } from './ShareForReview';
import { useDocDraft, SaveDraftButton, DraftBanner } from './DocDraft';
import { applyOfferSpec } from '../utils/offerSpec';
import { openFileViewer, leadFileRef } from '../files/fileBox';
import ContractTrackIcons, { ContractFileEye } from './ContractTrackIcons';
import { docTypeLabel } from '../utils/docTypes';
import { israelToISO, israelLocalToISO, isoToIsraelLocal } from '../utils/israelTime';
import { useCalls } from '../context/CallContext';
import { registerLeadCard, setLeadCardName } from '../utils/leadCardNav';
import { fmtGuests } from '../utils/guests';

const STAGES = [
  { key: 'new',               label: 'חדש',                 active: 'bg-sky-500 text-white border-sky-500',          past: 'bg-sky-100 text-sky-600 border-sky-200',            future: 'bg-white text-slate-400 border-slate-200 hover:border-sky-300 hover:text-sky-500' },
  { key: 'new_no_answer',     label: 'חדש ולא עונה',        active: 'bg-slate-500 text-white border-slate-500',      past: 'bg-slate-100 text-slate-600 border-slate-200',      future: 'bg-white text-slate-400 border-slate-200 hover:border-slate-400 hover:text-slate-600' },
  { key: 'contacted',         label: 'בוצעה שיחה ראשונית', active: 'bg-amber-500 text-white border-amber-500',      past: 'bg-amber-100 text-amber-600 border-amber-200',      future: 'bg-white text-slate-400 border-slate-200 hover:border-amber-300 hover:text-amber-500' },
  { key: 'meeting_scheduled', label: 'נקבעה פגישה',        active: 'bg-fuchsia-500 text-white border-fuchsia-500',  past: 'bg-fuchsia-100 text-fuchsia-600 border-fuchsia-200', future: 'bg-white text-slate-400 border-slate-200 hover:border-fuchsia-300 hover:text-fuchsia-500' },
  { key: 'meeting',           label: 'בוצעה פגישה',        active: 'bg-violet-500 text-white border-violet-500',    past: 'bg-violet-100 text-violet-600 border-violet-200',   future: 'bg-white text-slate-400 border-slate-200 hover:border-violet-300 hover:text-violet-500' },
  { key: 'offer_sent',        label: 'נשלחה הצעת מחיר',    active: 'bg-blue-500 text-white border-blue-500',        past: 'bg-blue-100 text-blue-600 border-blue-200',         future: 'bg-white text-slate-400 border-slate-200 hover:border-blue-300 hover:text-blue-500' },
  { key: 'negotiation',       label: 'מו"מ',               active: 'bg-orange-500 text-white border-orange-500',    past: 'bg-orange-100 text-orange-600 border-orange-200',   future: 'bg-white text-slate-400 border-slate-200 hover:border-orange-300 hover:text-orange-500' },
  { key: 'contract_sent',     label: 'נשלח חוזה',           active: 'bg-indigo-500 text-white border-indigo-500',    past: 'bg-indigo-100 text-indigo-600 border-indigo-200',   future: 'bg-white text-slate-400 border-slate-200 hover:border-indigo-300 hover:text-indigo-500' },
  { key: 'contract_signed',   label: 'נחתם חוזה',           active: 'bg-green-600 text-white border-green-600',      past: 'bg-green-100 text-green-700 border-green-200',      future: 'bg-white text-slate-400 border-slate-200 hover:border-indigo-300 hover:text-indigo-500' },
  { key: 'deposit',           label: 'התקבלה מקדמה',       active: 'bg-emerald-500 text-white border-emerald-500',  past: 'bg-emerald-100 text-emerald-600 border-emerald-200', future: 'bg-white text-slate-400 border-slate-200 hover:border-amber-300 hover:text-emerald-500' },
  { key: 'production',        label: 'הפקה',               active: 'bg-teal-500 text-white border-teal-500',        past: 'bg-teal-100 text-teal-600 border-teal-200',         future: 'bg-white text-slate-400 border-slate-200 hover:border-teal-300 hover:text-teal-500' },
  { key: 'completed',         label: 'אירוע הסתיים והתקבל תשלום', active: 'bg-slate-700 text-white border-slate-700', past: 'bg-slate-100 text-slate-600 border-slate-200',      future: 'bg-white text-slate-400 border-slate-200 hover:border-slate-400 hover:text-slate-600' },
  // Last on purpose (owner, 24.11): "בתהליך ונעלם" sits right before "לא סגרו" and, like it, is a
  // side status — choosing it does not tick the statuses before it (see `reachedIndex`).
  { key: 'process_no_answer', label: 'בתהליך ונעלם / לא עונה', active: 'bg-zinc-500 text-white border-zinc-500',    past: 'bg-zinc-100 text-zinc-600 border-zinc-200',         future: 'bg-white text-slate-400 border-slate-200 hover:border-zinc-400 hover:text-zinc-600' },
];

const LOST_REASONS = [
  { value: 'price',         label: 'מחיר/תקציב' },
  { value: 'date',          label: 'תאריך תפוס' },
  { value: 'competitor',    label: 'בחר מתחרה' },
  { value: 'ghosted',       label: 'נעלם' },
  { value: 'plans_changed', label: 'שינוי תוכניות' },
  { value: 'guest_inquiry', label: 'אורח מתקשר לבירור' },
  { value: 'job_seeker',    label: 'מחפש עבודה' },
  { value: 'supplier',      label: 'ספק' },
  { value: 'late_callback', label: 'לא חזרנו בזמן' },
  { value: 'other',         label: 'אחר' },
];

const SOURCE_LABELS = {
  website_popup: 'אתר (פופאפ)', website_form: 'אתר (טופס)',
  call_event: 'Call Event', telekol: 'טלקול', vonage: 'מענה קולי',
  whatsapp: 'וואטסאפ', facebook: 'פייסבוק',
  instagram: 'אינסטגרם', manual: 'ידני', landing: 'דף נחיתה', phone_call: 'שיחה נכנסת', email: 'מייל',
};

const TYPE_META = {
  call:         { icon: '📞', label: 'שיחה',       bg: 'bg-blue-100',    text: 'text-blue-700' },
  call_attempt: { icon: '📲', label: 'ניסיון חיוג', bg: 'bg-cyan-100',    text: 'text-cyan-700' },
  meeting:   { icon: '🤝', label: 'פגישה',     bg: 'bg-purple-100',  text: 'text-purple-700' },
  note:      { icon: '📝', label: 'הערה',      bg: 'bg-amber-100',   text: 'text-amber-700' },
  email:     { icon: '✉️', label: 'אימייל',    bg: 'bg-sky-100',     text: 'text-sky-700' },
  whatsapp:  { icon: '💬', label: 'וואטסאפ',  bg: 'bg-green-100',   text: 'text-green-700' },
  facebook:  { icon: '📘', label: 'פייסבוק',  bg: 'bg-blue-100',    text: 'text-blue-700' },
  instagram: { icon: '📸', label: 'אינסטגרם', bg: 'bg-pink-100',    text: 'text-pink-700' },
};

const EVENT_TYPES = ['חתונה', 'בר/בת מצווה', 'אירוסין', 'יום הולדת', 'כנס', 'אירוע חברה', 'חינה', 'אחר'];

const IL = { timeZone: 'Asia/Jerusalem' };

function formatDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', IL);
}
function formatFull(d) {
  if (!d) return '';
  return new Date(d).toLocaleString('en-GB', { ...IL, day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}
// Returns ISO string from separate date (yyyy-mm-dd) + time (hh:mm) inputs, treating as Israel time
function localToISO(date, time) {
  return israelToISO(date, time); // Israel wall-clock regardless of the device's timezone
}
// Parses free-text date (day first) → 'YYYY-MM-DD' or null
function parseDateIL(str) {
  if (!str || !str.trim()) return null;
  const m = str.trim().match(/^(\d{1,2})[\/\.\-](\d{1,2})[\/\.\-](\d{2,4})$/);
  if (!m) return null;
  let [, d, mo, y] = m.map(Number);
  if (y < 100) y += 2000;
  if (d < 1 || d > 31 || mo < 1 || mo > 12 || y < 2020) return null;
  return `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
// Parses free-text time → 'HH:MM' or null
function parseTimeIL(str) {
  if (!str || !str.trim()) return null;
  const s = str.trim();
  let m = s.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) {
    const d4 = s.match(/^(\d{3,4})$/);
    if (d4) m = [null, d4[1].slice(0, -2) || '0', d4[1].slice(-2)];
  }
  if (!m) return null;
  const h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2,'0')}:${String(mi).padStart(2,'0')}`;
}
// Calendar + clock pickers — for task/meeting modals where exact datetime is required
function PickerDateInput({ value, onChange, className }) {
  const ref = useRef(null);
  const display = value ? value.split('-').reverse().join('/') : '';
  return (
    <div className={`${className} relative flex items-center cursor-pointer`}
         onClick={() => ref.current?.showPicker?.()}>
      <span className={`flex-1 select-none ${display ? '' : 'text-slate-400'}`}>{display || 'DD/MM/YYYY'}</span>
      <span className="text-slate-400 text-xs ml-1">📅</span>
      <input ref={ref} type="date" value={value || ''} onChange={e => onChange(e.target.value)}
        className="absolute inset-0 opacity-0 w-full h-full cursor-pointer" />
    </div>
  );
}
function PickerTimeInput({ value, onChange, className }) {
  const ref = useRef(null);
  return (
    <div className={`${className} relative flex items-center cursor-pointer`}
         onClick={() => ref.current?.showPicker?.()}>
      <span className={`flex-1 select-none ${value ? '' : 'text-slate-400'}`}>{value || 'HH:MM'}</span>
      <span className="text-slate-400 text-xs ml-1">🕐</span>
      <input ref={ref} type="time" value={value || ''} onChange={e => onChange(e.target.value)}
        className="absolute inset-0 opacity-0 w-full h-full cursor-pointer" />
    </div>
  );
}

function fileIcon(mime = '') {
  if (mime.startsWith('image/')) return '🖼️';
  if (mime.includes('pdf')) return '📄';
  if (mime.includes('word') || mime.includes('document')) return '📝';
  if (mime.includes('sheet') || mime.includes('excel')) return '📊';
  return '📎';
}
function fileIconByExt(name = '') {
  const ext = name.split('.').pop().toLowerCase();
  if (['jpg','jpeg','png','gif','webp','svg'].includes(ext)) return '🖼️';
  if (ext === 'pdf') return '📄';
  if (['doc','docx'].includes(ext)) return '📝';
  if (['xls','xlsx','csv'].includes(ext)) return '📊';
  return '📎';
}

// A lead can have more than one contact person (leads.phone/email plus the
// extra lead_contacts rows), and documents often need to reach both of them.
// Every send flow uses this list: the value stays a comma-separated string, and
// the server splits it into one send + one timeline row per recipient.
function ContactCheckList({ title, options, labels = {}, value, onChange }) {
  if (!options?.length) return null;
  const selected = String(value || '').split(',').map(x => x.trim()).filter(Boolean);
  const toggle = v => {
    const next = selected.includes(v) ? selected.filter(x => x !== v) : [...selected, v];
    onChange(next.join(','));
  };
  return (
    <div className="space-y-1">
      {title && <label className="text-xs font-bold text-slate-500 block">{title}</label>}
      {options.map(v => (
        <label key={v} className="flex items-center gap-2 cursor-pointer text-sm text-slate-700 min-w-0">
          <input type="checkbox" checked={selected.includes(v)} onChange={() => toggle(v)} className="shrink-0" />
          <span className="shrink-0" dir="ltr">{v}</span>
          {labels?.[v] && <span className="min-w-0 truncate text-slate-500" title={labels[v]}>— {String(labels[v]).slice(0, 60)}</span>}
        </label>
      ))}
      {selected.length > 1 && (
        <p className="text-[11px] font-bold text-violet-600">יישלח ל-{selected.length} נמענים</p>
      )}
    </div>
  );
}

export default function LeadCard({ leadId, onClose, onUpdated = () => {} }) {
  const currentUser = JSON.parse(localStorage.getItem('crm_user') || '{}');
  const isManager   = ['admin', 'manager'].includes(currentUser.role);
  const [lead, setLead]                 = useState(null);
  const [interactions, setInteractions] = useState([]);
  const [messages, setMessages]         = useState([]);
  const [files, setFiles]               = useState([]);
  const [tasks, setTasks]               = useState([]);
  const [users, setUsers]               = useState([]);
  const [calStatus, setCalStatus]       = useState(null);
  const [contacts, setContacts]         = useState([]);
  const [loading, setLoading]           = useState(true);
  const [activeTab, setActiveTab]       = useState('info');
  const [draftSeed, setDraftSeed]       = useState(null); // {text, ts} pushed from the AI advisor into the composer
  const [savingStage, setSavingStage]   = useState(false);
  const [stageNote, setStageNote]       = useState(null); // { back, text } — what the last status tap did (Phase 233)
  const stageNoteTimer = useRef(null);
  const [showLostModal, setShowLostModal]       = useState(false);
  const [showDeleteModal, setShowDeleteModal]   = useState(false);
  const [showAddTask, setShowAddTask]           = useState(false);
  const [taskDefaultAssignee, setTaskDefaultAssignee] = useState(null);
  const [taskPrefill, setTaskPrefill] = useState(null);              // { title, due_date, due_time } from the AI advisor
  const [paymentSignals, setPaymentSignals] = useState([]);          // "תשלום ללא מסמך" banners
  const [invoicePrefill, setInvoicePrefill] = useState(null);        // receipt prefilled from a payment signal
  const [proofKinds, setProofKinds] = useState([]);                  // Phase 151: kinds that already have a "בקשה לחשבונית"
  const [proofAsk, setProofAsk] = useState(null);                    // { kind, stage } — the payment-proof window
  const [taskAction, setTaskAction]             = useState(null); // { task, mode: 'complete'|'reschedule'|'followup' }
  const [editing, setEditing]           = useState(false);
  const [editForm, setEditForm]         = useState({});
  const [avatarZoom, setAvatarZoom]     = useState(false);
  const [editingName, setEditingName]     = useState(false);
  const [nameDraft, setNameDraft]         = useState('');
  const [showMeetingModal, setShowMeetingModal] = useState(false);
  const [showPriceOffer, setShowPriceOffer]     = useState(false);
  const [showContract, setShowContract]         = useState(false);
  // Phase 142 — "שתף לפני שליחה": drafts of this lead that wait for a review / were returned
  const [docReviews, setDocReviews]   = useState([]);
  const [docDrafts, setDocDrafts]     = useState({});   // Phase 248: { contract, offer } — a saved draft waits there
  const refreshDocDrafts = () => api.get(`/leads/${leadId}/doc-drafts`).then(({ data }) => setDocDrafts(data || {})).catch(() => {});
  const [reviewDraft, setReviewDraft] = useState(null); // the shared draft the open document window was opened from
  const reviewLinkDone = useRef(false);
  // Phase 168 — the general assistant can open the offer / contract window of this lead with a
  // text waiting in the document's own assistant (sessionStorage 'crm_open_doc', set by its card).
  const [docBrief, setDocBrief] = useState('');
  const consumeOpenDoc = useCallback(() => {
    try {
      const raw = sessionStorage.getItem('crm_open_doc');
      if (!raw) return;
      const d = JSON.parse(raw);
      if (Number(d.leadId) !== Number(leadId) || Date.now() - Number(d.ts) > 2 * 60 * 1000) return;
      sessionStorage.removeItem('crm_open_doc');
      setDocBrief(String(d.brief || ''));
      if (d.kind === 'offer') setShowPriceOffer(true); else setShowContract(true);
    } catch { /* nothing to open */ }
  }, [leadId]);
  function openReviewDraft(r) { setReviewDraft(r); if (r.kind === 'contract') setShowContract(true); else setShowPriceOffer(true); }
  const [showBrief,    setShowBrief]    = useState(false);
  const [showSeating,  setShowSeating]  = useState(false);
  const [hasSketch,    setHasSketch]    = useState(false);
  const [showInvoice,    setShowInvoice]    = useState(false);
  const [pendingDocs,    setPendingDocs]    = useState([]);
  const [selectedDoc,    setSelectedDoc]    = useState(null);
  const [leadSuppliers,      setLeadSuppliers]      = useState([]);
  const [allSuppliers,       setAllSuppliers]       = useState([]);
  const [showSupplierPicker, setShowSupplierPicker] = useState(false);
  const [supplierSearch,     setSupplierSearch]     = useState('');
  const [openSupplierCardId, setOpenSupplierCardId] = useState(null);
  // Phase 139: managers see what was closed with each supplier for this event; a click on a
  // supplier opens the deal window (everyone else keeps the plain chips → supplier card).
  const seeDeals = canSeeSupplierDeals();
  const [dealSupplier,       setDealSupplier]       = useState(null);
  const [showPlusMenu,       setShowPlusMenu]       = useState(false);
  const [showAddSupplier,    setShowAddSupplier]    = useState(false);
  const [supplierCategories, setSupplierCategories] = useState([]);
  const [addSupplierMsg,     setAddSupplierMsg]     = useState('');
  const [showActionMenu,     setShowActionMenu]     = useState(false);
  const [showReviewModal,    setShowReviewModal]    = useState(false);
  const [reviewSettings,     setReviewSettings]    = useState(null);
  const [reviewMsg,          setReviewMsg]         = useState('');
  const [reviewSending,      setReviewSending]     = useState(false);
  const { mode } = useAppMode();
  // Phase 154: an event in production opens on the production screen first (once per card; the
  // other tabs stay one tap away). In הפקה mode this also covers events that only paid a deposit.
  const [prodRefresh, setProdRefresh] = useState(0);
  const prodTabFor = useRef(null);
  const inProductionStages = ['deposit', 'production', 'completed'].includes(lead?.stage);
  useEffect(() => {
    if (!lead || prodTabFor.current === leadId) return;
    prodTabFor.current = leadId;
    if (lead.stage === 'production' || (mode === 'הפקה' && ['deposit', 'production', 'completed'].includes(lead.stage))) setActiveTab('production');
  }, [lead, leadId, mode]);

  // Back gesture (Windows back / trackpad swipe) closes the topmost overlay
  // instead of navigating away; editors warn before discarding unsaved work.
  useBackGuard(true, onClose, { isDirty: editing || editingName });

  // Phase 81: tell the bottom nav a card is open (see utils/leadCardNav.js).
  const navEntryRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const entry = { name: '', close: () => onCloseRef.current() };
    navEntryRef.current = entry;
    return registerLeadCard(entry);
  }, []);
  useEffect(() => { if (navEntryRef.current && lead?.name) setLeadCardName(navEntryRef.current, lead.name); }, [lead?.name]);
  useBackGuard(showContract,   () => setShowContract(false),   { isDirty: true });
  useBackGuard(showPriceOffer, () => setShowPriceOffer(false), { isDirty: true });
  useBackGuard(showInvoice,    () => setShowInvoice(false),    { isDirty: true });
  useBackGuard(showBrief,      () => setShowBrief(false),      { isDirty: true });
  useBackGuard(showSeating,    () => setShowSeating(false),    { isDirty: true });

  const load = useCallback(async (signal) => {
    try {
      const [leadRes, intRes, msgRes, fileRes, taskRes, userRes, calRes, contactsRes] = await Promise.all([
        api.get(`/leads/${leadId}`, { signal }),
        api.get(`/leads/${leadId}/interactions`, { signal }),
        api.get(`/leads/${leadId}/messages`, { signal }),
        api.get(`/leads/${leadId}/files`, { signal }),
        api.get(`/leads/${leadId}/tasks`, { signal }),
        api.get('/users', { signal }),
        api.get(`/calendar/leads/${leadId}/status`, { signal }).catch(() => ({ data: { type: null } })),
        api.get(`/leads/${leadId}/contacts`, { signal }),
      ]);
      setLead(leadRes.data);
      const _d = leadRes.data;
      const _displayDate = _d.event_date_text || (_d.event_date ? _d.event_date.split('T')[0].split('-').reverse().join('/') : '');
      setEditForm({ ..._d, event_date_text: _displayDate, guest_count: fmtGuests(_d) }); // a range is edited as "100-120"
      setCalStatus(calRes.data);
      setInteractions(intRes.data);
      setMessages(msgRes.data);
      setFiles(fileRes.data);
      setTasks(taskRes.data);
      setUsers(userRes.data);
      setContacts(contactsRes.data);
      consumeOpenDoc();
      // shared drafts (own request: a failure here must never break the card)
      api.get(`/leads/${leadId}/doc-drafts`, { signal }).then(({ data }) => setDocDrafts(data || {})).catch(() => {});
      api.get(`/leads/${leadId}/doc-reviews`, { signal }).then(({ data }) => {
        const list = Array.isArray(data) ? data : [];
        setDocReviews(list);
        // a link from the WhatsApp message (/leads/:id?review=ID) opens that draft once
        const want = Number(new URLSearchParams(window.location.search).get('review'));
        if (want && !reviewLinkDone.current) { reviewLinkDone.current = true; const r = list.find(x => x.id === want); if (r) openReviewDraft(r); }
      }).catch(() => {});
    } catch (err) {
      if (err?.code === 'ERR_CANCELED') return; // ignore aborts on unmount
    }
    api.get(`/greeninvoice/pending?leadId=${leadId}`, { signal }).then(r => setPendingDocs(r.data)).catch(() => {});
    api.get(`/payment-signals/lead/${leadId}`, { signal }).then(r => setPaymentSignals(r.data || [])).catch(() => {});
    api.get(`/payment-signals/lead/${leadId}/kinds`, { signal }).then(r => setProofKinds(r.data?.kinds || [])).catch(() => {});
    setLoading(false);
  }, [leadId]);

  // Phase 168: the general assistant changed this lead, or asks to open its offer / contract window
  useEffect(() => {
    const onChanged = (e) => { if (Number(e.detail?.leadId) === Number(leadId)) load(); };
    const onOpenDoc = () => consumeOpenDoc();
    window.addEventListener('crm:lead-changed', onChanged);
    window.addEventListener('crm:open-doc', onOpenDoc);
    return () => { window.removeEventListener('crm:lead-changed', onChanged); window.removeEventListener('crm:open-doc', onOpenDoc); };
  }, [leadId, load, consumeOpenDoc]);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    api.post(`/leads/${leadId}/read`).catch(() => {});
    // Phase 112 — the card was opened: the lead leaves the "לידים" badge and loses its blue dot,
    // in this tab (event) and in the other open tabs (storage event).
    api.post(`/leads/${leadId}/opened`).then(() => {
      window.dispatchEvent(new CustomEvent('crm-lead-opened', { detail: { id: Number(leadId) } }));
      try { localStorage.setItem('crm_lead_opened', `${leadId}:${Date.now()}`); } catch {}
    }).catch(() => {});
    const onVisible = () => { if (document.visibilityState === 'visible') load(ctrl.signal); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      ctrl.abort();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, leadId]);

  useEffect(() => {
    if (!lead || !['deposit', 'production', 'completed'].includes(lead.stage)) return;
    api.get(`/leads/${leadId}/suppliers`).then(r => setLeadSuppliers(r.data)).catch(() => {});
    api.get('/suppliers').then(r => setAllSuppliers(r.data)).catch(() => {});
  }, [lead?.stage, leadId]);

  useEffect(() => {
    if (!lead || ['deposit', 'production', 'completed'].includes(lead.stage)) return;
    api.get(`/leads/${leadId}/seating`)
      .then(r => {
        const d = r.data || {};
        setHasSketch((d.inside?.length || 0) + (d.outside?.length || 0) > 0);
      })
      .catch(() => {});
  }, [lead?.stage, leadId]);

  function refreshPendingDocs() {
    api.get(`/greeninvoice/pending?leadId=${leadId}`).then(r => setPendingDocs(r.data)).catch(() => {});
  }

  async function linkSupplier(supplierId) {
    await api.post(`/leads/${leadId}/suppliers`, { supplierId }).catch(() => {});
    const s = allSuppliers.find(x => x.id === supplierId);
    if (s) setLeadSuppliers(prev => [...prev.filter(x => x.id !== supplierId), s]);
    setShowSupplierPicker(false);
    setSupplierSearch('');
  }

  async function unlinkSupplier(supplierId) {
    // Phase 139: removing the supplier also deletes what was written about his deal for this event
    const cur = leadSuppliers.find(x => x.id === supplierId);
    if (cur && (cur.deal_amount != null || cur.deal_notes) && !window.confirm('להסיר את הספק מהאירוע? הסכום ופרטי הדיל שנכתבו לאירוע הזה יימחקו.')) return;
    await api.delete(`/leads/${leadId}/suppliers/${supplierId}`).catch(() => {});
    setLeadSuppliers(prev => prev.filter(s => s.id !== supplierId));
  }

  // "+" header action: add this lead (e.g. a producer who messaged) to the suppliers
  // list. Loads categories on demand, then opens the create-supplier modal prefilled.
  async function openAddToSuppliers() {
    setShowPlusMenu(false);
    try {
      const { data } = await api.get('/suppliers/categories');
      setSupplierCategories(data || []);
    } catch { setSupplierCategories([]); }
    setShowAddSupplier(true);
  }

  async function openReviewModal() {
    if (!reviewSettings) {
      const res = await api.get('/admin/settings');
      const s = res.data;
      const settings = { link: s.google_review_link || '', message: s.google_review_message || '' };
      setReviewSettings(settings);
      setReviewMsg(settings.message);
    } else {
      setReviewMsg(reviewSettings.message);
    }
    setShowReviewModal(true);
  }

  async function sendReviewLink(channel) {
    if (!reviewMsg.trim()) return;
    setReviewSending(channel);
    try {
      await api.post(`/leads/${leadId}/send-review`, { channel, message: reviewMsg });
      setShowReviewModal(false);
      setReviewMsg('');
      load();
    } catch {
      alert('שגיאה בשליחה');
    } finally {
      setReviewSending(false);
    }
  }

  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [showUncompleteConfirm, setShowUncompleteConfirm] = useState(false);
  const [showSignedAsk, setShowSignedAsk] = useState(false);
  // Phase 130 — every window the card opens is on the back-guard stack, so the phone's "back"
  // closes that window and stays in the card (before, "back" on these closed the whole card).
  useBackGuard(showMeetingModal,      () => setShowMeetingModal(false));
  useBackGuard(showLostModal,         () => setShowLostModal(false));
  useBackGuard(showCompleteModal,     () => setShowCompleteModal(false));
  useBackGuard(showSignedAsk,         () => setShowSignedAsk(false));
  useBackGuard(showUncompleteConfirm, () => setShowUncompleteConfirm(false));
  useBackGuard(showAddSupplier,       () => setShowAddSupplier(false));
  useBackGuard(showAddTask,           () => setShowAddTask(false));
  useBackGuard(showDeleteModal,       () => setShowDeleteModal(false));
  useBackGuard(showReviewModal,       () => setShowReviewModal(false));
  const fullPaymentRecorded = Number(lead?.full_payment_amount) > 0 && !!lead?.full_payment_date;

  async function changeStage(stageKey, extra = {}) {
    if (stageKey === 'lost') { setShowLostModal(true); return; }
    // "נחתם חוזה" by hand (a PDF signed outside the system): first ask whether the signed
    // contract was uploaded to the lead's files. כן → the status is set; לא → it is not (and if it
    // was set, it comes off — back to "נשלח חוזה"). A digital signature sets it on the server.
    if (stageKey === 'contract_signed' && !extra.confirmed) { setShowSignedAsk(true); return; }
    delete extra.confirmed;
    // "אירוע הסתיים והתקבל תשלום" (26.10): tapping it while it is the current stage offers to
    // undo (back to הפקה); moving into it requires the full payment (amount + date) — collected
    // in a modal when missing. The server enforces the same rule.
    if (stageKey === 'completed' && lead?.stage === 'completed') { setShowUncompleteConfirm(true); return; }
    // Phase 151: marking a deposit / the full payment as received first asks for the payment
    // proof (amount, date, method, אסמכתא) — once per lead and kind.
    const proofDone = extra.proofDone; delete extra.proofDone;
    if (!proofDone && stageKey === 'deposit' && lead?.stage !== 'deposit' && !proofKinds.includes('deposit')) { setProofAsk({ kind: 'deposit', stage: 'deposit' }); return; }
    if (!proofDone && stageKey === 'completed' && !proofKinds.includes('full_payment')) { setProofAsk({ kind: 'full_payment', stage: 'completed' }); return; }
    if (stageKey === 'completed' && !fullPaymentRecorded && !extra.full_payment_amount) { setShowCompleteModal(true); return; }
    if (stageKey === lead?.stage) return;
    // Phase 233: the chain answers the tap at once. The new status is shown immediately (it used
    // to wait for the save AND a full reload of the card — seconds in which nothing moved, most
    // confusing when going back), a line under the chain says what happened, and the save runs
    // behind. If the save fails the chain goes back to what it was.
    const before = lead;
    const from = STAGES.findIndex(x => x.key === before?.stage), to = STAGES.findIndex(x => x.key === stageKey);
    const side = k => k === 'process_no_answer' || k === 'lost';
    const label = STAGES[to]?.label || stageKey;
    const back = !side(stageKey) && !side(before?.stage) && from >= 0 && to >= 0 && to < from;
    setLead(l => l && ({ ...l, stage: stageKey, ...(stageKey === 'process_no_answer' && !side(l.stage) ? { progress_stage: l.stage } : {}) }));
    setStageNote({ back, text: back ? `חזר לסטטוס "${label}"` : `הסטטוס עודכן ל"${label}"` });
    clearTimeout(stageNoteTimer.current);
    stageNoteTimer.current = setTimeout(() => setStageNote(null), 5000);
    setSavingStage(true);
    try {
      await api.patch(`/leads/${leadId}`, { stage: stageKey, ...extra });
      setSavingStage(false);
      load(); onUpdated();
    } catch (e) {
      setLead(before);
      setStageNote(null);
      setSavingStage(false);
      alert(e?.response?.data?.message || 'שינוי השלב נכשל');
    }
  }

  async function markLost(reason, reasonText) {
    await api.patch(`/leads/${leadId}`, { stage: 'lost', lost_reason: reason, lost_reason_text: reasonText });
    setShowLostModal(false);
    await load(); onUpdated();
  }

  async function saveEdit() {
    const payload = { ...editForm };
    // The DATE column follows the date picked in the form (DD/MM/YYYY text → YYYY-MM-DD).
    // An unparseable/empty text leaves the stored date untouched.
    const iso = parseDateIL(payload.event_date_text || '');
    if (iso) payload.event_date = iso; else delete payload.event_date;
    if (payload.event_time)     payload.event_time     = parseTimeIL(payload.event_time)     || payload.event_time;
    if (payload.event_end_time) payload.event_end_time = parseTimeIL(payload.event_end_time) || payload.event_end_time;
    await api.patch(`/leads/${leadId}`, payload);
    setEditing(false);
    await load(); onUpdated();
  }

  async function deleteLead() {
    await api.delete(`/leads/${leadId}`);
    onUpdated();
    onClose();
  }

  async function completeTask(taskId, result) {
    await api.patch(`/leads/${leadId}/tasks/${taskId}/complete`, { result });
    await load(); onUpdated();
  }

  if (loading) {
    return (
      <div className="fixed inset-x-0 top-0 z-50 bg-white flex items-center justify-center" style={{ bottom: 'var(--crm-nav-h, 0px)' }}>
        <p className="text-slate-400">טוען...</p>
      </div>
    );
  }
  if (!lead) return null;

  const stageIndex = STAGES.findIndex(s => s.key === lead.stage);
  const isLost     = lead.stage === 'lost';
  // Phase 125 — "בתהליך ונעלם" and "לא סגרו" are side statuses: while the lead is in one of them
  // the chain shows ticks only up to the status it had reached before (progress_stage, from the
  // stage history) — not on every status.
  const isSideStage  = lead.stage === 'process_no_answer' || isLost;
  const reachedIndex = isSideStage ? STAGES.findIndex(s => s.key === lead.progress_stage && s.key !== 'process_no_answer') : -1;
  const chipState = (s, i) => {
    if (s.key === 'process_no_answer') return lead.stage === s.key ? 'active' : 'future';
    if (isSideStage) return i <= reachedIndex ? 'past' : 'future';
    return i === stageIndex ? 'active' : i < stageIndex ? 'past' : 'future';
  };
  const openTasks  = tasks.filter(t => !t.completed_at).length;
  const allPhones  = [lead.phone, ...contacts.filter(c => c.type === 'phone').map(c => c.value)].filter(Boolean);
  const allEmails  = [lead.email, ...contacts.filter(c => c.type === 'email').map(c => c.value)].filter(Boolean);
  const allPhoneLabels = Object.fromEntries(
    contacts.filter(c => c.type === 'phone' && c.label).map(c => [c.value, c.label])
  );
  const allEmailLabels = Object.fromEntries(
    contacts.filter(c => c.type === 'email' && c.label).map(c => [c.value, c.label])
  );

  const timeline = [
    ...interactions.map(i => ({
      id: `i-${i.id}`, _time: i.created_at,
      type: i.type, direction: i.direction,
      body: i.body, author: i.created_by_name,
    })),
    ...messages.map(m => ({
      id: `m-${m.id}`, _time: m.timestamp,
      type: m.channel, direction: m.direction,
      body: m.body, author: m.sent_by_name || null,
      contact_value: m.contact_value || null,
    })),
  ].sort((a, b) => new Date(b._time) - new Date(a._time)); // newest first

  const lastActivity = timeline.length > 0 ? timeline[0]._time : null;

  // The lead's financial documents (waiting / approved / rejected) — one list, shown under
  // "פרטים ופעילות" and on the production screen (Phase 244).
  const pendingDocsList = pendingDocs.length > 0 && (
      <div className="space-y-2 mb-3">
        {pendingDocs.map(doc => (
          <button key={doc.id} onClick={() => setSelectedDoc(doc)}
            className="w-full text-right border border-slate-200 rounded-xl p-3 text-xs space-y-1.5 hover:border-violet-300 hover:bg-violet-50 transition">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-700">{docTypeLabel(doc.payload?.type)}</span>
              {doc.status === 'pending' && (
                <span className="bg-amber-100 text-amber-700 font-bold px-2 py-0.5 rounded-full">ממתין לאישור</span>
              )}
              {doc.status === 'approved' && (
                <span className="bg-emerald-100 text-emerald-700 font-bold px-2 py-0.5 rounded-full">אושר</span>
              )}
              {doc.status === 'rejected' && (
                <span className="bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded-full">נדחה</span>
              )}
            </div>
            <p className="text-slate-500">יצר: {doc.creator_name || 'לא ידוע'} · {new Date(doc.created_at).toLocaleDateString('he-IL')}</p>
            {doc.status === 'rejected' && doc.rejection_comment && (
              <p className="text-red-600">סיבה: {doc.rejection_comment}</p>
            )}
            {doc.status === 'pending' && isManager && (
              <p className="text-violet-600 font-bold pt-0.5">לחץ לצפייה ואישור ←</p>
            )}
          </button>
        ))}
      </div>
  );

  // The "+" of the production screen (Phase 244): the actions of the old production "+" and a new task.
  const productionActions = [
    { label: 'הוצאת מסמך פיננסי',  action: () => setShowInvoice(true) },
    { label: 'משימה חדשה',         action: () => setShowAddTask(true) },
    { label: 'קבע פגישה',          action: () => setShowMeetingModal(true) },
    { label: 'הצעת מחיר',          action: () => setShowPriceOffer(true) },
    { label: 'חוזה',               action: () => setShowContract(true) },
    { label: 'שלח לינק לביקורות',  action: openReviewModal },
  ];

  return (
    <div className="fixed inset-x-0 top-0 z-50 bg-white flex flex-col overflow-hidden" style={{ bottom: 'var(--crm-nav-h, 0px)' }}>
      {/* Header */}
      <div className="px-4 py-3 flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 shrink-0" style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
        <button onClick={onClose} className="text-white/80 hover:text-white text-2xl leading-none">&times;</button>
        <div className="relative">
          <button onClick={() => setShowPlusMenu(p => !p)} title="הוספה"
            className="text-white/90 hover:text-white text-2xl leading-none w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/15 transition">+</button>
          {showPlusMenu && (
            <>
              <div className="fixed inset-0 z-[59]" onClick={() => setShowPlusMenu(false)} />
              <div className="absolute top-9 left-0 z-[60] bg-white rounded-xl shadow-2xl border border-slate-100 py-1 min-w-[150px]" dir="rtl">
                <button onClick={openAddToSuppliers}
                  className="w-full text-right px-4 py-2 text-sm font-bold text-slate-700 hover:bg-violet-50 transition whitespace-nowrap">
                  הוסף לספקים
                </button>
              </div>
            </>
          )}
        </div>
        {currentUser.role === 'admin' && (
          <button onClick={() => setShowDeleteModal(true)} className="text-sm font-bold px-2 py-1 rounded-lg bg-red-600/40 hover:bg-red-600 text-red-200 hover:text-white transition whitespace-nowrap shrink-0" title="מחק ליד" aria-label="מחק ליד">
            🗑<span className="hidden sm:inline"> מחק ליד</span>
          </button>
        )}
        <div className="contents sm:flex items-center gap-3 flex-1 justify-end">
          <div className="text-right flex-1 sm:flex-initial min-w-0">
            {editingName ? (
              <form onSubmit={async e => { e.preventDefault(); await api.patch(`/leads/${leadId}`, { name: nameDraft }); setEditingName(false); await load(); onUpdated(); }}
                className="flex gap-1 justify-end">
                <input autoFocus value={nameDraft} onChange={e => setNameDraft(e.target.value)}
                  className="bg-white/20 text-white placeholder-white/50 border border-white/40 rounded-lg px-2 py-0.5 text-base font-bold focus:outline-none w-44" />
                <button type="submit" className="text-sm bg-white/20 hover:bg-white/30 text-white px-2 py-0.5 rounded-lg">✓</button>
                <button type="button" onClick={() => setEditingName(false)} className="text-sm text-white/60 hover:text-white px-1">✕</button>
              </form>
            ) : (
              <h2 className="text-white font-black text-lg leading-tight cursor-pointer hover:text-violet-200 transition group"
                  onClick={() => { setNameDraft(lead.name || ''); setEditingName(true); }}>
                {lead.priority === 'hot' && '🔥 '}
                {lead.priority === 'urgent' && '⚡ '}
                {lead.priority === 'cold' && '❄️ '}
                {lead.name}
                <span className="text-sm font-normal text-white/40 group-hover:text-white/70 mr-1">✏️</span>
              </h2>
            )}
            <p className="text-white/60 text-xs sm:text-sm">
              {SOURCE_LABELS[lead.source] || lead.source}
              {(lead.also_sources || []).map(a => (
                <span key={a.source} className="mx-1 px-1.5 py-0.5 rounded-full border border-dashed border-amber-300 text-amber-200 whitespace-nowrap">
                  הגיע גם מ-{SOURCE_LABELS[a.source] || a.source} · {new Date(a.at).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', timeZone: 'Asia/Jerusalem' })}
                </span>
              ))}
              {' · '}התקבל {formatFull(lead.created_at)}
              {lastActivity && ` · פעילות אחרונה ${formatFull(lastActivity)}`}
            </p>
          </div>
          <div className="flex flex-row sm:flex-col gap-1 shrink-0 basis-full sm:basis-auto order-last sm:order-none">
            <button
              onClick={async () => {
                const next = lead.priority === 'hot' ? 'normal' : 'hot';
                const { data } = await api.patch(`/leads/${leadId}`, { priority: next });
                setLead(data);
              }}
              title="ליד חם"
              className={`text-xs font-bold px-2 py-1 rounded-lg transition ${
                lead.priority === 'hot' ? 'bg-orange-500 text-white' : 'bg-white/15 text-white/80 hover:bg-white/25'
              }`}
            >
              🔥 חם{lead.priority === 'hot' ? ' ✓' : ''}
            </button>
            <button
              onClick={async () => {
                const next = lead.priority === 'urgent' ? 'normal' : 'urgent';
                const { data } = await api.patch(`/leads/${leadId}`, { priority: next });
                setLead(data);
              }}
              title="ליד דחוף"
              className={`text-xs font-bold px-2 py-1 rounded-lg transition ${
                lead.priority === 'urgent' ? 'bg-red-500 text-white' : 'bg-white/15 text-white/80 hover:bg-white/25'
              }`}
            >
              ⚡ דחוף{lead.priority === 'urgent' ? ' ✓' : ''}
            </button>
            <button
              onClick={async () => {
                const next = lead.priority === 'cold' ? 'normal' : 'cold';
                const { data } = await api.patch(`/leads/${leadId}`, { priority: next });
                setLead(data);
              }}
              title="ליד קר"
              className={`text-xs font-bold px-2 py-1 rounded-lg transition ${
                lead.priority === 'cold' ? 'bg-sky-500 text-white' : 'bg-white/15 text-white/80 hover:bg-white/25'
              }`}
            >
              ❄️ קר{lead.priority === 'cold' ? ' ✓' : ''}
            </button>
          </div>
          {lead.avatar_url
            ? <img src={lead.avatar_url} onClick={() => setAvatarZoom(true)}
                className="w-10 h-10 sm:w-12 sm:h-12 rounded-full object-cover border-2 border-white/30 shrink-0 cursor-pointer hover:scale-105 transition-transform"
                onError={e => e.target.style.display='none'} />
            : <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/20 flex items-center justify-center text-xl font-black text-white shrink-0">
                {(lead.name || '?')[0]}
              </div>
          }
        </div>
      </div>

      {/* Tabs */}
      <div className={`flex border-b border-slate-100 bg-white shrink-0 text-sm font-bold ${inProductionStages ? 'overflow-x-auto whitespace-nowrap' : ''}`} style={inProductionStages ? { scrollbarWidth: 'none' } : undefined}>
        {[
          ...(inProductionStages ? [{ key: 'production', label: 'הפקה' }] : []),
          { key: 'info',     label: 'פרטים ופעילות' },
          { key: 'tasks',    label: `משימות${openTasks ? ` (${openTasks})` : ''}` },
          { key: 'whatsapp', label: 'וואטסאפ ואימייל' },
        ].map(t => (
          <button key={t.key} onClick={() => setActiveTab(t.key)}
            className={`flex-1 py-3 transition border-b-2 ${inProductionStages ? 'px-3' : ''} ${
              activeTab === t.key ? 'border-violet-600 text-violet-700' : 'border-transparent text-slate-400 hover:text-slate-600'
            }`}>
            {t.label}
          </button>
        ))}
        {['deposit', 'production', 'completed'].includes(lead.stage) && (
          <>
            <button
              onClick={() => setShowBrief(true)}
              className="flex-1 py-3 px-3 transition border-b-2 border-transparent text-violet-500 hover:text-violet-700 font-bold"
            >
              בריף אירוע
            </button>
            <button
              onClick={() => setShowSeating(true)}
              className="flex-1 py-3 px-3 transition border-b-2 border-transparent text-violet-500 hover:text-violet-700 font-bold"
            >
              סקיצה
            </button>
          </>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">

        {/* ── PRODUCTION SCREEN (Phase 154) ── */}
        {activeTab === 'production' && inProductionStages && (
          <ProductionScreen leadId={leadId} lead={lead} refreshKey={prodRefresh}
            filesCount={files.length}
            filesSlot={<FilesSection leadId={leadId} files={files} onChanged={load} isAdmin={currentUser.role === 'admin'} />}
            checklistSlot={<ProductionChecklist leadId={leadId} />}
            meetingsSlot={<MeetingsBlock lead={lead} kind="production" onLeadChanged={load} />}
            managerNotesSlot={<ManagerNotes leadId={leadId} />}
            actions={productionActions}
            financeDocsSlot={pendingDocsList}
            onCreateInvoice={() => setShowInvoice(true)}
            onOpenBrief={() => setShowBrief(true)}
            onFilesChanged={load}
            onOpenCard={tab => setActiveTab(tab)} />
        )}

        {/* ── INFO + TIMELINE + FILES TAB ── */}
        {activeTab === 'info' && (
          <div className="max-w-3xl mx-auto p-4 space-y-6">

            {/* AI deal advisor */}
            {paymentSignals.map(sig => (
              <PaymentSignalBanner key={sig.id} signal={sig}
                onMakeReceipt={() => { setInvoicePrefill(sig); setShowInvoice(true); }}
                onResolved={() => setPaymentSignals(prev => prev.filter(x => x.id !== sig.id))} />
            ))}

            <DealAdvisor leadId={leadId}
              onUseDraft={text => { setDraftSeed({ text, ts: Date.now() }); setActiveTab('whatsapp'); }}
              onCreateTask={(title, dueInDays) => {
                const d = new Date(); d.setDate(d.getDate() + (Number(dueInDays) || 0));
                const pad = n => String(n).padStart(2, '0');
                setTaskPrefill({ title, due_date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, due_time: '10:00' });
                setShowAddTask(true);
              }}
              onScheduleMeeting={() => setShowMeetingModal(true)} />

            {/* Status */}
            <Section title="סטטוס"
              action={
                <div>
                  {lead.event_name && (
                    <p className="text-sm font-bold text-slate-700 mb-2">🎉 {lead.event_name}</p>
                  )}
                  <LeadReviewBanners reviews={docReviews} onOpen={openReviewDraft} />
                  <div className="flex gap-2 flex-wrap">
                    {mode !== 'הפקה' && <button onClick={() => setShowMeetingModal(true)} className="text-sm font-bold px-2.5 py-1 rounded-xl bg-violet-600 text-white hover:bg-violet-700 transition">📅 קבע פגישה</button>}
                    {lead.meeting_event_id && <SendReminderButton eventId={lead.meeting_event_id} />}
                    <button onClick={() => setShowAddTask(true)} className="text-sm font-bold px-2.5 py-1 rounded-xl bg-violet-600 text-white hover:bg-violet-700 transition">+ משימה</button>
                    {mode !== 'הפקה' && <button onClick={() => setShowPriceOffer(true)} className="text-sm font-bold px-2.5 py-1 rounded-xl bg-amber-500 text-white hover:bg-amber-600 transition">הצעת מחיר{docDrafts.offer && <span className="mr-1.5 px-1.5 py-0.5 rounded-md bg-white text-amber-700 text-[11px] font-black">טיוטה</span>}</button>}
                    {mode === 'הפקה' && (lead.stage === 'deposit' || lead.stage === 'production' || lead.stage === 'completed') && (
                      <button
                        onClick={() => !savingStage && changeStage('completed')}
                        disabled={savingStage}
                        title={lead.stage === 'completed' ? 'לחץ כדי לבטל את הסימון' : undefined}
                        className={`text-sm font-bold px-2.5 py-1 rounded-xl transition ${lead.stage === 'completed' ? 'bg-slate-100 text-slate-700 border border-slate-300 hover:border-red-300' : 'bg-slate-700 text-white hover:bg-slate-800'}`}
                      >
                        {lead.stage === 'completed' ? '✓ אירוע הסתיים והתקבל תשלום' : 'אירוע הסתיים והתקבל תשלום'}
                      </button>
                    )}
                    {mode !== 'הפקה' && <button onClick={() => setShowContract(true)} className="text-sm font-bold px-2.5 py-1 rounded-xl bg-violet-700 text-white hover:bg-violet-800 transition">חוזה{docDrafts.contract && <span className="mr-1.5 px-1.5 py-0.5 rounded-md bg-white text-violet-700 text-[11px] font-black">טיוטה</span>}</button>}
                    {mode === 'הפקה' && (
                      <button
                        onClick={() => setShowActionMenu(true)}
                        className="text-sm font-bold px-2.5 py-1 rounded-xl text-white hover:opacity-90 transition"
                        style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}
                      >
                        +
                      </button>
                    )}
                  </div>
                </div>
              }>
              {isLost && (
                <span className="text-sm font-bold px-3 py-1.5 rounded-full bg-red-100 text-red-600 border border-red-200 mb-2 inline-block">
                  ✕ לא סגרו — {LOST_REASONS.find(r => r.value === lead.lost_reason)?.label || lead.lost_reason}
                  {lead.lost_reason_text && <span className="font-normal"> · {lead.lost_reason_text}</span>}
                </span>
              )}
              {mode === 'הפקה' && (lead.stage === 'deposit' || lead.stage === 'production' || lead.stage === 'completed') ? (
                <ProductionChecklist leadId={leadId} />
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {STAGES.map((s, i) => (
                    <span key={s.key} className="inline-flex items-center gap-1">
                      <button onClick={() => !savingStage && changeStage(s.key)}
                        disabled={savingStage}
                        className={`text-sm px-3 py-1.5 rounded-full font-bold transition border ${s[chipState(s, i)]}`}>
                        {chipState(s, i) === 'past' && '✓ '}{s.label}
                      </button>
                      {s.key === 'contract_sent' && <ContractTrackIcons lead={lead} />}
                    </span>
                  ))}
                  {!isLost && (
                    <button onClick={() => setShowLostModal(true)} disabled={savingStage}
                      className="text-sm px-3 py-1.5 rounded-full font-bold bg-white text-slate-400 border border-slate-200 hover:border-red-300 hover:text-red-500 transition">
                      לא סגרו
                    </button>
                  )}
                  {/* What the tap did — floats above the bottom bar so it is seen wherever the chain is
                      scrolled to (under the chain it fell below the fold on a phone) */}
                  {stageNote && (
                    <div role="status" style={{ bottom: 'calc(var(--crm-nav-h, 0px) + 14px)' }}
                      className={`fixed inset-x-0 mx-auto w-fit max-w-[88vw] z-[60] text-sm font-black rounded-full px-4 py-2 shadow-xl border-2 ${stageNote.back ? 'bg-amber-100 text-amber-900 border-amber-400' : 'bg-emerald-100 text-emerald-900 border-emerald-400'}`}>
                      {stageNote.back ? '↩ ' : '✓ '}{stageNote.text}
                    </div>
                  )}
                </div>
              )}
              {lead.last_call_unanswered && (
                <div className="mt-2">
                  <span className="text-sm font-bold px-3 py-1 rounded-full bg-amber-100 text-amber-700 border border-amber-200" title="השיחה האחרונה אליו לא נענתה">📵 לא ענה</span>
                </div>
              )}
              {lead.meeting_rsvp_status && lead.meeting_rsvp_status !== 'needsAction' && (
                <div className="mt-2 flex justify-end">
                  {{
                    accepted:  <span className="text-sm font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">✅ הליד אישר את הפגישה</span>,
                    declined:  <span className="text-sm font-bold px-3 py-1 rounded-full bg-red-100 text-red-600 border border-red-200">❌ הליד דחה את הפגישה</span>,
                    tentative: <span className="text-sm font-bold px-3 py-1 rounded-full bg-amber-100 text-amber-700 border border-amber-200">❓ הליד אולי יגיע</span>,
                  }[lead.meeting_rsvp_status] || null}
                </div>
              )}
            </Section>

            {/* Calendar */}
            <CalendarSection lead={lead} leadId={leadId} editForm={editForm} calStatus={calStatus} onUpdated={load} allPhones={allPhones} allPhoneLabels={allPhoneLabels} />

            {/* Event brief button — visible on closed leads */}
            {(lead.stage === 'deposit' || lead.stage === 'production' || lead.stage === 'completed') && (
              <div className="flex gap-2">
                <button
                  onClick={() => setShowBrief(true)}
                  className="flex-1 py-2.5 rounded-2xl font-bold text-sm border-2 border-violet-300 text-violet-700 hover:bg-violet-50 transition"
                >
                  בריף אירוע
                </button>
                <button
                  onClick={() => setShowSeating(true)}
                  className="flex-1 py-2.5 rounded-2xl font-bold text-sm border-2 border-violet-300 text-violet-700 hover:bg-violet-50 transition"
                >
                  סקיצת פריסה
                </button>
              </div>
            )}

            {/* Details */}
            <Section title="פרטי לקוח"
              action={!editing && <button onClick={() => setEditing(true)} className="text-sm text-violet-600 hover:underline font-semibold">✏️ עריכה</button>}>
              {editing ? (
                <EditForm form={editForm} setForm={setEditForm} users={users} onSave={saveEdit} onCancel={() => setEditing(false)}
                  leadId={leadId} contacts={contacts}
                  onContactsChanged={() => api.get(`/leads/${leadId}/contacts`).then(r => setContacts(r.data)).catch(() => {})} />
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <InfoRow label="טלפון">
                      {lead.phone || contacts.some(c => c.type === 'phone') ? (
                        <div className="space-y-1.5">
                          {[
                            ...(lead.phone ? [{ id: 'main', value: lead.phone, label: null }] : []),
                            ...contacts.filter(c => c.type === 'phone'),
                          ].map((p, pi) => (
                            <div key={p.id} className="flex items-center gap-2 flex-wrap">
                              {p.label && <span className="text-sm font-semibold text-slate-500 shrink-0">{p.label}</span>}
                              <a
                                href={`tel:${p.value}`}
                                className="text-violet-700 hover:underline font-medium"
                                dir="ltr"
                                onClick={() => api.post(`/leads/${lead.id}/interactions`, { type: 'call_attempt', direction: 'outbound', body: '', source: 'dial' }).then(load)}
                              >{p.value}</a>
                              <CallButtons lead={lead} phone={p.value} />
                              {pi === 0 && <CallbackButton lead={lead} onSaved={load} />}
                            </div>
                          ))}
                        </div>
                      ) : '—'}
                    </InfoRow>
                    <InfoRow label="אימייל">{lead.email || '—'}</InfoRow>
                    <InfoRow label="תאריך אירוע">{lead.event_date_text || formatDate(lead.event_date)}{lead.event_time ? ` · ${lead.event_time}${lead.event_end_time ? `–${lead.event_end_time}` : ''}` : ''}</InfoRow>
                    <InfoRow label="סוג אירוע">{lead.event_type || '—'}</InfoRow>
                    <InfoRow label="מוזמנים"><span dir="ltr">{fmtGuests(lead) || '—'}</span></InfoRow>
                    <InfoRow label="תקציב">{lead.budget || '—'}</InfoRow>
                    <InfoRow label="אחראי">{lead.assigned_name || '—'}</InfoRow>
                    <InfoRow label="עדיפות">{lead.priority === 'hot' ? '🔥 חם' : lead.priority === 'urgent' ? '⚡ דחוף' : lead.priority === 'cold' ? '❄️ קר' : 'רגיל'}</InfoRow>
                    <InfoRow label="התקבל ב">{formatFull(lead.created_at)}</InfoRow>
                    <InfoRow label="פעילות אחרונה">{lastActivity ? formatFull(lastActivity) : '—'}</InfoRow>
                  </div>
                  <NotesInlineEdit leadId={leadId} value={lead.notes} onSaved={load} />
                  <AdditionalContacts leadId={leadId} contacts={contacts} onChanged={load} />
                </>
              )}
            </Section>

            {/* Production module — only for deposit/production/completed stage */}
            {(lead.stage === 'deposit' || lead.stage === 'production' || lead.stage === 'completed') && (
              <ProductionSection leadId={leadId} lead={lead} onUpdated={load} users={users} proofKinds={proofKinds} />
            )}

            {/* הערות מנהל (Phase 119) — code-locked private notes, between the production block and the suppliers.
                Shown at every stage of the event (Phase 121), not only from the deposit on. */}
            <ManagerNotes leadId={leadId} />

            {/* סידור עבודה (Phase 144) — shifts for the event, WhatsApp offers to waiters / bartenders by rank */}
            {(lead.stage === 'deposit' || lead.stage === 'production' || lead.stage === 'completed') && canUseShifts() && (
              <ShiftSchedule leadId={leadId}
                onSuppliersChanged={() => api.get(`/leads/${leadId}/suppliers`).then(r => setLeadSuppliers(r.data)).catch(() => {})} />
            )}

            {/* Suppliers — visible on deposit/production/completed */}
            {(lead.stage === 'deposit' || lead.stage === 'production' || lead.stage === 'completed') && (
              <Section title={`ספקים${leadSuppliers.length ? ` (${leadSuppliers.length})` : ''}`}>
                <div className="space-y-2">
                  {seeDeals ? (
                    <div className="space-y-1.5">
                      {leadSuppliers.map(s => {
                        const hasAmount = s.deal_amount !== null && s.deal_amount !== undefined;
                        return (
                          <div key={s.id} onClick={() => setDealSupplier(s)}
                            className="flex items-center gap-2 bg-white border border-violet-200 rounded-xl px-3 py-2 cursor-pointer hover:border-violet-400 transition">
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-bold text-violet-700 truncate">{s.name}</div>
                              {s.category && <div className="text-[10px] text-slate-400">{s.category}</div>}
                              {s.deal_notes && <div className="text-xs text-slate-500 mt-0.5 line-clamp-2 whitespace-pre-line">{s.deal_notes}</div>}
                            </div>
                            <div className="shrink-0 text-left">
                              {hasAmount
                                ? <div className="text-sm font-black text-slate-800">{fmtDealAmount(s.deal_amount)}</div>
                                : <div className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">לא הוזן סכום</div>}
                              {s.deal_paid && <div className="text-[10px] font-bold text-emerald-600 mt-0.5">✓ שולם</div>}
                            </div>
                            <button onClick={e => { e.stopPropagation(); unlinkSupplier(s.id); }}
                              className="shrink-0 text-slate-300 hover:text-rose-500 font-black leading-none px-1">×</button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {leadSuppliers.map(s => (
                        <span key={s.id} className="flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-violet-100 text-violet-700 border border-violet-200">
                          <button onClick={() => setOpenSupplierCardId(s.id)} className="underline underline-offset-2 hover:text-violet-900">{s.name}</button>
                          <button onClick={() => unlinkSupplier(s.id)} className="opacity-50 hover:opacity-100 font-black leading-none">×</button>
                        </span>
                      ))}
                    </div>
                  )}
                  <button onClick={() => setShowSupplierPicker(p => !p)}
                    className="text-xs text-violet-600 font-bold hover:text-violet-800 transition">
                    + הוסף ספק
                  </button>
                  {showSupplierPicker && (
                    <div className="bg-white border border-slate-200 rounded-xl p-2 space-y-1 max-h-44 overflow-y-auto shadow-lg">
                      <input value={supplierSearch} onChange={e => setSupplierSearch(e.target.value)}
                        placeholder="חיפוש ספק..." autoFocus
                        className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-violet-400 mb-1" />
                      {allSuppliers
                        .filter(s => !leadSuppliers.find(ls => ls.id === s.id) && (!supplierSearch || s.name.toLowerCase().includes(supplierSearch.toLowerCase())))
                        .map(s => (
                          <button key={s.id} onClick={() => linkSupplier(s.id)}
                            className="w-full text-right text-xs px-2 py-1.5 hover:bg-violet-50 rounded-lg flex items-center gap-2 transition">
                            <span className="font-bold text-slate-800">{s.name}</span>
                            <span className="text-slate-400 text-[10px]">{s.category}</span>
                          </button>
                        ))
                      }
                    </div>
                  )}
                  {seeDeals && leadSuppliers.some(s => s.deal_amount !== null && s.deal_amount !== undefined) && (() => {
                    const total = leadSuppliers.reduce((sum, s) => sum + (Number(s.deal_amount) || 0), 0);
                    const paid  = leadSuppliers.reduce((sum, s) => sum + (s.deal_paid ? (Number(s.deal_amount) || 0) : 0), 0);
                    return (
                      <div className="border-t border-dashed border-violet-200 pt-2 space-y-0.5 text-xs font-bold text-slate-700">
                        <div className="flex justify-between"><span>סה"כ לספקים</span><span>{fmtDealAmount(total)}</span></div>
                        {paid > 0 && <div className="flex justify-between text-emerald-600"><span>שולם</span><span>{fmtDealAmount(paid)}</span></div>}
                        {paid > 0 && <div className="flex justify-between"><span>נותר לשלם</span><span>{fmtDealAmount(total - paid)}</span></div>}
                      </div>
                    );
                  })()}
                </div>
              </Section>
            )}

            {/* Files */}
            <Section title={`קבצים${files.length ? ` (${files.length})` : ''}`}>
              <FilesSection leadId={leadId} files={files} onChanged={load} isAdmin={currentUser.role === 'admin'} />
              {!['deposit', 'production', 'completed'].includes(lead.stage) && (
                <button
                  onClick={() => setShowSeating(true)}
                  className="w-full mt-1 border-2 border-dashed border-violet-200 rounded-xl py-3 text-sm font-semibold text-center text-violet-500 hover:border-violet-400 hover:text-violet-700 hover:bg-violet-50 transition">
                  {hasSketch ? 'ערוך סקיצה' : '+ צור סקיצה'}
                </button>
              )}
            </Section>

            {/* Financial Documents */}
            <Section title="מסמכים פיננסיים">
              {pendingDocsList}
              {mode !== 'הפקה' && (
                <button onClick={() => setShowInvoice(true)}
                  className="w-full border-2 border-dashed border-emerald-200 rounded-xl py-3 text-sm font-semibold text-center text-emerald-600 hover:border-emerald-400 hover:bg-emerald-50 transition">
                  + צור מסמך (חשבונית מס / קבלה / חשבונית עסקה)
                </button>
              )}
            </Section>

            {/* Recorded meetings (Phase 160) */}
            <Section title="הקלטת פגישה">
              <MeetingsBlock lead={lead} kind={inProductionStages ? 'production' : 'sales'} onLeadChanged={load} />
            </Section>

            {/* Interactions */}
            <Section title={`פעילות${timeline.length ? ` (${timeline.length})` : ''}`}>
              <TimelineSection leadId={leadId} lead={lead} timeline={timeline} allPhones={allPhones} allEmails={allEmails} allPhoneLabels={allPhoneLabels} leadFiles={files} onAdded={load} onAddTask={(defaultAssigneeId) => { setTaskDefaultAssignee(defaultAssigneeId || null); setShowAddTask(true); }} />
            </Section>

          </div>
        )}

        {/* ── TASKS TAB ── */}
        {activeTab === 'tasks' && (
          <TasksTab leadId={leadId} tasks={tasks} users={users} onUpdated={load} completeTask={completeTask}
            onTaskAction={setTaskAction} onAddTask={() => setShowAddTask(true)} />
        )}

        {/* ── WHATSAPP TAB ── */}
        {activeTab === 'whatsapp' && (
          <WhatsAppTab leadId={leadId} allPhones={allPhones} allPhoneLabels={allPhoneLabels} allEmails={allEmails} leadFiles={files} messages={messages} onSent={load} initialDraft={draftSeed} />
        )}
      </div>

      {/* ── Action bottom sheet ── */}
      {showActionMenu && mode === 'הפקה' && (
        <div className="fixed inset-0 z-[67] flex items-end bg-black/40" dir="rtl"
          onClick={() => setShowActionMenu(false)}>
          <div className="w-full bg-white rounded-t-2xl shadow-2xl p-4 pb-8 space-y-1"
            onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-4" />
            {[
              { label: '📅 קבע פגישה',          action: () => setShowMeetingModal(true) },
              { label: 'הצעת מחיר',             action: () => setShowPriceOffer(true) },
              { label: 'חוזה',                  action: () => setShowContract(true) },
              { label: '+ צור מסמך פיננסי',     action: () => setShowInvoice(true) },
              { label: 'שלח לינק לביקורות',     action: openReviewModal },
            ].map(({ label, action }) => (
              <button key={label}
                onClick={() => { setShowActionMenu(false); action(); }}
                className="w-full text-right px-4 py-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100 transition">
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Review link modal ── */}
      {showReviewModal && (
        <div className="fixed inset-0 z-[68] flex items-end bg-black/40" dir="rtl"
          onClick={() => setShowReviewModal(false)}>
          <div className="w-full bg-white rounded-t-2xl shadow-2xl p-5 pb-8 space-y-4"
            onClick={e => e.stopPropagation()}>
            <h3 className="font-black text-slate-800 text-base">שלח לינק לביקורת</h3>
            <textarea
              value={reviewMsg}
              onChange={e => setReviewMsg(e.target.value)}
              rows={5}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-violet-400 resize-none"
            />
            <div className="flex gap-3">
              <button onClick={() => sendReviewLink('whatsapp')}
                disabled={!reviewMsg.trim() || !!reviewSending || !lead.phone}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-green-600 hover:bg-green-700 disabled:opacity-40 transition">
                {reviewSending === 'whatsapp' ? '...' : 'שלח ב-WhatsApp'}
              </button>
              <button onClick={() => sendReviewLink('email')}
                disabled={!reviewMsg.trim() || !!reviewSending || !lead.email}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-40 transition">
                {reviewSending === 'email' ? '...' : 'שלח במייל'}
              </button>
            </div>
            {!lead.phone && <p className="text-xs text-red-400 text-center">אין מספר טלפון בליד</p>}
            {!lead.email && <p className="text-xs text-slate-400 text-center">אין אימייל בליד — לא ניתן לשלוח מייל</p>}
          </div>
        </div>
      )}

      {showMeetingModal && (
        <ScheduleMeetingModal
          lead={lead}
          leadId={leadId}
          users={users}
          allPhones={allPhones}
          allPhoneLabels={allPhoneLabels}
          onClose={() => setShowMeetingModal(false)}
          onDone={() => { setShowMeetingModal(false); load(); onUpdated(); }}
        />
      )}

      {showPriceOffer && (
        <PriceOfferModal
          lead={lead}
          allEmails={allEmails}
          allPhones={allPhones}
          allPhoneLabels={allPhoneLabels}
          allEmailLabels={allEmailLabels}
          review={reviewDraft && reviewDraft.kind === 'offer' ? reviewDraft : null}
          builderText={docBrief}
          onClose={() => { setShowPriceOffer(false); setReviewDraft(null); setDocBrief(''); refreshDocDrafts(); }}
          onSaved={() => { setShowPriceOffer(false); setReviewDraft(null); setDocBrief(''); load(); }}
        />
      )}

      {showContract && (
        <ContractModal
          lead={lead}
          allEmails={allEmails}
          allPhones={allPhones}
          allPhoneLabels={allPhoneLabels}
          allEmailLabels={allEmailLabels}
          review={reviewDraft && reviewDraft.kind === 'contract' ? reviewDraft : null}
          builderText={docBrief}
          onClose={() => { setShowContract(false); setReviewDraft(null); setDocBrief(''); refreshDocDrafts(); }}
          onSaved={() => { setShowContract(false); setReviewDraft(null); setDocBrief(''); load(); }}
        />
      )}

      {showLostModal && <LostModal onClose={() => setShowLostModal(false)} onConfirm={markLost} />}
      {showCompleteModal && (
        <CompleteEventModal lead={lead} onClose={() => setShowCompleteModal(false)}
          onConfirm={async (amount, date) => {
            setShowCompleteModal(false);
            await changeStage('completed', { full_payment_amount: amount, full_payment_date: date, full_payment_confirmed: true });
          }} />
      )}
      {proofAsk && lead && (
        <PaymentProofModal lead={lead} kind={proofAsk.kind}
          defaultAmount={proofAsk.kind === 'deposit' ? lead.deposit_amount : lead.full_payment_amount}
          defaultDate={String((proofAsk.kind === 'deposit' ? lead.deposit_date : lead.full_payment_date) || '').split('T')[0]}
          onClose={() => setProofAsk(null)}
          onDone={async ({ amount, date }) => {
            const stage = proofAsk.stage;
            setProofAsk(null);
            await changeStage(stage, proofAsk.kind === 'deposit'
              ? { deposit_amount: amount, deposit_date: date, deposit_confirmed: true, proofDone: true }
              : { full_payment_amount: amount, full_payment_date: date, full_payment_confirmed: true, proofDone: true });
          }} />
      )}
      {showSignedAsk && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={() => setShowSignedAsk(false)}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-80 mx-4" dir="rtl" onClick={e => e.stopPropagation()}>
            <h3 className="font-black text-slate-800 text-lg text-right mb-4">האם העלית את החוזה החתום לקבצים?</h3>
            <div className="flex gap-2">
              <button onClick={async () => { setShowSignedAsk(false); await changeStage('contract_signed', { confirmed: true }); }}
                className="flex-1 bg-green-600 text-white font-bold py-2 rounded-xl text-base">כן</button>
              <button onClick={async () => { setShowSignedAsk(false); if (lead?.stage === 'contract_signed') await changeStage('contract_sent'); }}
                className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">לא</button>
            </div>
          </div>
        </div>
      )}

      {showUncompleteConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={() => setShowUncompleteConfirm(false)}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-80 mx-4" onClick={e => e.stopPropagation()}>
            <h3 className="font-black text-slate-800 text-lg text-right mb-2">לבטל את הסימון?</h3>
            <p className="text-base text-slate-600 text-right mb-4">הליד יחזור לשלב "הפקה". פרטי התשלום שנשמרו לא נמחקים.</p>
            <div className="flex gap-2">
              <button onClick={() => setShowUncompleteConfirm(false)} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">לא</button>
              <button onClick={async () => { setShowUncompleteConfirm(false); await changeStage('production'); }}
                className="flex-1 bg-slate-700 text-white font-bold py-2 rounded-xl text-base">כן, החזר להפקה</button>
            </div>
          </div>
        </div>
      )}

      {showAddSupplier && (
        <AddSupplierModal
          categories={supplierCategories}
          initial={{ name: lead?.name || '', phone: lead?.phone || '', email: allEmails[0] || lead?.email || '' }}
          onClose={() => setShowAddSupplier(false)}
          onCreated={(s) => { setShowAddSupplier(false); setAddSupplierMsg(`"${s?.name || ''}" נוסף לרשימת הספקים`); }}
        />
      )}

      {addSupplierMsg && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4" dir="rtl"
          onClick={() => setAddSupplierMsg('')}>
          <div className="bg-white rounded-2xl shadow-2xl px-6 py-5 max-w-xs text-center" onClick={e => e.stopPropagation()}>
            <div className="text-3xl mb-2">✅</div>
            <p className="text-sm font-bold text-slate-700 mb-4">{addSupplierMsg}</p>
            <button onClick={() => setAddSupplierMsg('')}
              className="w-full py-2 rounded-xl font-bold text-white text-sm"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>סגור</button>
          </div>
        </div>
      )}

      {dealSupplier && (
        <SupplierDealModal
          leadId={leadId} supplier={dealSupplier}
          eventLabel={[lead?.name, lead?.event_date ? new Date(lead.event_date).toLocaleDateString('he-IL') : ''].filter(Boolean).join(' · ')}
          onClose={() => setDealSupplier(null)}
          onSaved={(u) => { setLeadSuppliers(prev => prev.map(x => x.id === u.id ? u : x)); setDealSupplier(null); }}
          onOpenSupplier={(id) => { setDealSupplier(null); setOpenSupplierCardId(id); }}
        />
      )}

      {/* Full supplier card on top of the lead card — closing it returns here */}
      {openSupplierCardId && (
        <SupplierCard supplierId={openSupplierCardId} onClose={() => setOpenSupplierCardId(null)} />
      )}

      {showBrief && (
        <EventBriefModal leadId={leadId} onClose={() => { setShowBrief(false); setProdRefresh(n => n + 1); load(); api.get(`/leads/${leadId}/suppliers`).then(r => setLeadSuppliers(r.data)).catch(() => {}); }} />
      )}

      {showSeating && (
        <SeatingChart leadId={leadId} onClose={() => setShowSeating(false)} />
      )}

      {showInvoice && lead && (
        <InvoiceModal
          lead={lead}
          allPhones={allPhones}
          allPhoneLabels={allPhoneLabels}
          initial={invoicePrefill ? {
            docType: 320,
            signalId: invoicePrefill.id,
            paymentMethod: invoicePrefill.method_code || undefined,
            amount: invoicePrefill.amount || '',
            description: invoicePrefill.kind === 'full_payment' ? 'תשלום מלא עבור האירוע' : 'מקדמה על חשבון האירוע',
            paymentDate: invoicePrefill.said_at ? String(invoicePrefill.said_at).slice(0, 10) : undefined,
          } : null}
          onClose={() => { setShowInvoice(false); setInvoicePrefill(null); }}
          onCreated={() => {
            load(); refreshPendingDocs();
            // the request closes on the server once a חשבונית מס קבלה is actually issued (load() refreshes it)
            if (invoicePrefill) setInvoicePrefill(null);
          }}
        />
      )}

      {selectedDoc && (
        <PendingDocDetail
          doc={selectedDoc}
          isManager={isManager}
          onClose={() => setSelectedDoc(null)}
          onActionDone={refreshPendingDocs}
        />
      )}

      {showAddTask && (
        <AddTaskModal
          leadId={leadId} users={users}
          defaultAssignedTo={taskDefaultAssignee}
          initial={taskPrefill}
          onClose={() => { setShowAddTask(false); setTaskDefaultAssignee(null); setTaskPrefill(null); }}
          onSaved={() => { setShowAddTask(false); setTaskDefaultAssignee(null); setTaskPrefill(null); load(); onUpdated(); }}
        />
      )}

      {taskAction && (
        <TaskActionModal
          task={taskAction}
          leadId={leadId}
          lead={lead}
          users={users}
          allPhones={allPhones}
          allPhoneLabels={allPhoneLabels}
          allEmails={allEmails}
          onClose={() => setTaskAction(null)}
          onDone={() => { setTaskAction(null); load(); onUpdated(); }}
          completeTask={completeTask}
        />
      )}
      {avatarZoom && lead.avatar_url && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70" onClick={() => setAvatarZoom(false)}>
          <img src={lead.avatar_url} className="max-w-xs max-h-[80vh] rounded-2xl shadow-2xl object-cover" />
        </div>
      )}

      {showDeleteModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={() => setShowDeleteModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-80 mx-4" onClick={e => e.stopPropagation()}>
            <div className="text-center mb-4">
              <div className="text-4xl mb-2">🗑️</div>
              <h3 className="font-black text-slate-800 text-lg">האם אתה בטוח?</h3>
              <p className="text-base text-slate-500 mt-1">
                אתה עומד למחוק את הליד של <span className="font-bold text-slate-700">{lead?.name}</span>.
                <br />פעולה זו אינה ניתנת לביטול.
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowDeleteModal(false)}
                className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">
                ביטול
              </button>
              <button onClick={deleteLead}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-2 rounded-xl text-base transition">
                כן, מחק
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── NOTES INLINE EDIT ── */
function NotesInlineEdit({ leadId, value, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(value || '');

  // While editing the note, a back gesture should confirm/cancel the note edit
  // instead of silently closing the whole lead card and losing the draft.
  useBackGuard(editing, () => setEditing(false), { isDirty: draft !== (value || '') });

  async function save() {
    await api.patch(`/leads/${leadId}`, { notes: draft });
    await onSaved();
    setEditing(false);
  }

  if (editing) return (
    <div className="mt-2">
      <textarea
        autoFocus
        value={draft}
        onChange={e => setDraft(e.target.value)}
        className="w-full border border-violet-200 bg-violet-50 rounded-xl px-3 py-2 text-base focus:outline-none resize-none"
        rows={4}
      />
      <div className="flex gap-2 mt-1.5">
        <button onClick={() => setEditing(false)} className="flex-1 border-2 border-slate-200 text-slate-500 text-sm font-bold py-1.5 rounded-xl">ביטול</button>
        <button onClick={save} className="flex-1 bg-violet-600 text-white text-sm font-bold py-1.5 rounded-xl">שמור</button>
      </div>
    </div>
  );

  return (
    <div className="mt-2 bg-violet-50 border border-violet-100 rounded-xl px-3 py-2 text-base text-slate-700 cursor-pointer group"
         onClick={() => { setDraft(value || ''); setEditing(true); }}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-sm text-violet-400 opacity-0 group-hover:opacity-100 transition">✏️ לחץ לעריכה</span>
        <span className="text-sm font-bold text-violet-600">תיאור</span>
      </div>
      {value ? value : <span className="text-slate-400 text-sm">אין תיאור — לחץ להוספה</span>}
    </div>
  );
}

/* ── SECTION WRAPPER ── */
function Section({ title, action, children }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div>{action}</div>
        <h3 className="text-base font-black text-slate-700">{title}</h3>
      </div>
      <div className="bg-violet-50/30 rounded-2xl p-3">
        {children}
      </div>
    </div>
  );
}

/* ── OPEN FILE — in-app viewer with its own ⋮ menu (הורד / שלח / פתח בדפדפן), Phase 62.
   Used to send the browser to a Supabase signed URL, which on the installed app
   opened a Chrome tab with no way to save or send the file. ── */
function openFile(fileId, hint) {
  openFileViewer(leadFileRef(fileId), hint);
}

/* ── VOICE NOTES (WhatsApp audio) ── */
const AUDIO_EXTS = ['oga','ogg','opus','mp3','m4a','wav','aac','amr'];
function isAudioFile(name = '', mime = '') {
  if ((mime || '').startsWith('audio/')) return true;
  return AUDIO_EXTS.includes((name || '').split('.').pop().toLowerCase());
}
// Plays a stored audio file inline (WhatsApp voice notes come as .oga — opening them in a new tab
// just downloads a file most phones can't open).
function fmtSec(t) {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60), sec = Math.floor(t % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}
function VoiceNotePlayer({ fileId, label = '🎤 הקלטה קולית', className = '' }) {
  const [url, setUrl] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const audioRef = useRef(null);
  const blobRef = useRef(null);
  useEffect(() => () => { if (blobRef.current) URL.revokeObjectURL(blobRef.current); }, []);

  async function load(e) {
    e.stopPropagation();
    setLoading(true);
    try {
      const r = await api.get(`/files/${fileId}/url`);
      // Load the whole file into memory: WhatsApp .oga files often carry no duration, so a
      // streamed <audio> can't seek. A local blob gives a real duration + free seeking.
      try {
        const res = await fetch(r.data.url);
        if (!res.ok) throw new Error();
        const b = URL.createObjectURL(await res.blob());
        blobRef.current = b; setUrl(b);
      } catch { setUrl(r.data.url); }
    } catch (x) { setErr(x.response?.data?.error || 'לא ניתן לטעון את ההקלטה'); }
    setLoading(false);
  }

  function onMeta() {
    const a = audioRef.current; if (!a) return;
    if (isFinite(a.duration) && a.duration > 0) { setDur(a.duration); }
    else {
      // Chrome reports Infinity for some Ogg files until it scans to the end
      const fix = () => { a.removeEventListener('timeupdate', fix); setDur(a.duration); a.currentTime = 0; };
      a.addEventListener('timeupdate', fix);
      a.currentTime = 1e7;
    }
    a.play().catch(() => {});
  }
  function toggle(e) {
    e.stopPropagation();
    const a = audioRef.current; if (!a) return;
    if (a.paused) a.play().catch(() => {}); else a.pause();
  }
  function seek(e) {
    e.stopPropagation();
    const a = audioRef.current; if (!a) return;
    const t = Number(e.target.value);
    a.currentTime = t; setCur(t);
  }

  if (err) return <p className="text-xs text-red-500 mt-1.5">{err}</p>;
  if (!url) {
    return (
      <button onClick={load} disabled={loading}
        className={`inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-violet-50 border border-slate-200 hover:border-violet-300 text-sm font-semibold text-slate-700 hover:text-violet-700 transition disabled:opacity-60 ${className}`}>
        {loading ? '⏳ טוען…' : <>▶️ {label}</>}
      </button>
    );
  }
  return (
    <div className="mt-1.5 flex items-center gap-2 w-full max-w-sm bg-slate-100 border border-slate-200 rounded-xl px-2 py-1.5 text-slate-700"
      dir="ltr" onClick={e => e.stopPropagation()}>
      <audio ref={audioRef} src={url} preload="auto" onLoadedMetadata={onMeta}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCur(0); if (audioRef.current) audioRef.current.currentTime = 0; }}
        onTimeUpdate={e => setCur(e.target.currentTime)}
        onDurationChange={e => { if (isFinite(e.target.duration)) setDur(e.target.duration); }} />
      <button onClick={toggle} aria-label={playing ? 'השהה' : 'נגן'}
        className="shrink-0 w-9 h-9 rounded-full bg-violet-600 hover:bg-violet-700 text-white flex items-center justify-center text-base font-black">
        {playing ? '❚❚' : '▶'}
      </button>
      <input type="range" min={0} max={dur || 0} step={0.1} value={Math.min(cur, dur || 0)}
        onChange={seek} onClick={e => e.stopPropagation()}
        className="flex-1 min-w-0 h-2 accent-violet-600 cursor-pointer" />
      <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-500">{fmtSec(cur)} / {fmtSec(dur)}</span>
    </div>
  );
}

/* ── FILES SECTION ── */
function FilesSection({ leadId, files, onChanged, isAdmin }) {
  const inputRef = useRef();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging]   = useState(false);

  async function uploadFile(file) {
    if (!file) return;
    setUploading(true);
    const fd = new FormData();
    fd.append('file', file);
    try {
      await api.post(`/leads/${leadId}/files`, fd);
      await onChanged();
    } catch {
      alert('שגיאה בהעלאת הקובץ');
    }
    setUploading(false);
  }

  function onDrop(e) {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) uploadFile(file);
  }

  async function deleteFile(fileId) {
    if (!confirm('למחוק קובץ זה?')) return;
    await api.delete(`/leads/${leadId}/files/${fileId}`);
    await onChanged();
  }

  return (
    <div className="space-y-2">
      {files.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-2">אין קבצים מצורפים</p>
      ) : (
        files.map(f => (
          <div key={f.id} className="flex items-center gap-2 bg-white rounded-xl px-3 py-2 border border-slate-100">
            <span className="text-lg shrink-0">{fileIcon(f.file_type)}</span>
            <div className="flex-1 min-w-0 text-right">
              {isAudioFile(f.filename, f.file_type) ? (
                <>
                  <p className="text-base font-semibold text-violet-700">🎤 הקלטה קולית מתאריך {formatFull(f.created_at)}</p>
                  <VoiceNotePlayer fileId={f.id} label="האזן" />
                </>
              ) : (
                <>
                  <button
                    onClick={e => { e.stopPropagation(); openFile(f.id, { filename: f.filename, mime: f.file_type }); }}
                    className="text-base font-semibold text-violet-700 hover:underline block w-full max-w-full text-right wrap-break-word sm:truncate">
                    {f.filename}
                  </button>
                  <p className="text-sm text-slate-400">{f.uploaded_by_name || ''} · {formatFull(f.created_at)}{f.contract_id && f.contract_sent && Number(f.contract_views) > 0 ? ' · ' : ''}<ContractFileEye file={f} /></p>
                </>
              )}
            </div>
            {!isAudioFile(f.filename, f.file_type) && (
              <FileActions fileRef={leadFileRef(f.id)} filename={f.filename} mime={f.file_type} />
            )}
            {(isAdmin || f.file_type !== 'contract') && (
              <button onClick={() => deleteFile(f.id)}
                className="shrink-0 text-slate-400 hover:text-red-500 transition text-sm font-medium px-2 py-1 rounded-lg hover:bg-red-50 border border-transparent hover:border-red-200">
                🗑️
              </button>
            )}
          </div>
        ))
      )}
      <input ref={inputRef} type="file" className="hidden" onChange={e => { uploadFile(e.target.files[0]); e.target.value = ''; }} />
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragEnter={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current.click()}
        className={`w-full border-2 border-dashed rounded-xl py-3 text-sm font-semibold text-center cursor-pointer transition ${
          dragging ? 'border-violet-400 bg-violet-50 text-violet-600' : 'border-slate-200 text-slate-400 hover:border-violet-300 hover:text-violet-600'
        } ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
        {uploading ? 'מעלה...' : dragging ? 'שחרר להעלאה' : '+ העלה קובץ או גרור לכאן'}
      </div>
    </div>
  );
}

/* ── BODY WITH FILE ATTACHMENT ── */
/* ── IN-APP CALL BUTTONS (Twilio) ── */
// Resolves true if the phone switched to the dialer app (the page lost visibility), false if
// nothing happened within 1.5s (app not installed) so the caller can dial from the browser.
export function tryOpenDialerApp(lead) {
  return new Promise(resolve => {
    // ts = the moment of this press. The app dials a link only while it is fresh and only once:
    // Android hands the app its old launch link again whenever the app restarts, and without the
    // stamp an earlier lead's link was re-dialed (wrong customer rang — Oran, 2026-11-25).
    const params = new URLSearchParams({ to: lead.phone || '', lead: String(lead.id || ''), name: lead.name || '', ts: String(Date.now()) });
    let done = false;
    const finish = (v) => { if (done) return; done = true; document.removeEventListener('visibilitychange', onHide); clearTimeout(t); resolve(v); };
    const onHide = () => { if (document.visibilityState === 'hidden') finish(true); };
    document.addEventListener('visibilitychange', onHide);
    const t = setTimeout(() => finish(false), 1500);
    window.location.href = `proeventdialer://call?${params.toString()}`;
  });
}

// "התקשר" dials from the browser and shows the venue's Israeli number to the customer;
// "דרך הנייד" makes Twilio ring the rep's own mobile first, then bridges to the lead.
// Both are recorded and summarized onto the lead timeline by the server.
export function CallButtons({ lead, phone }) {
  const calls = useCalls();
  const target = { ...lead, phone: phone || lead.phone };
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState('');
  // On phones the "ProEvent Dialer" app gives a real dialer (speaker, background, locked-screen
  // ringing). When this user has the app registered we hand the call to it — Android and iPhone
  // alike — and never dial from the browser as well (the old "try the app, else browser after
  // 1.5s" race could start both and left the button stuck). Users without the app dial from the
  // browser softphone. The button shows as soon as either path is available, so a failed
  // /calls/config fetch (flaky mobile network) cannot hide it for an app user.
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const useApp = isPhone && !!calls.config?.app_registered;
  if (!calls.enabled && !useApp) return null;
  async function browserCall() {
    setMenu(false);
    if (useApp) { tryOpenDialerApp(target); return; }
    setBusy(true);
    try {
      await calls.startCall(target);
    }
    catch (err) { setNote(err.message || 'לא ניתן להתקשר'); setTimeout(() => setNote(''), 4000); }
    finally { setBusy(false); }
  }
  async function mobileCall() {
    setMenu(false); setBusy(true);
    try { await calls.bridgeCall(target); setNote('📲 הנייד שלך מצלצל — ענה וניחבר אותך ללקוח'); setTimeout(() => setNote(''), 8000); }
    catch (err) { setNote(err.response?.data?.error || err.message || 'לא ניתן להתקשר'); setTimeout(() => setNote(''), 4000); }
    finally { setBusy(false); }
  }

  return (
    <span className="relative inline-flex items-center gap-1">
      <button
        onClick={browserCall}
        disabled={busy || !!calls.active || !(useApp || calls.ready)}
        title={useApp ? 'התקשר דרך אפליקציית החייגן' : calls.ready ? 'התקשר מהמערכת (מוקלט, מוצג המספר של שרביה)' : 'הטלפון עוד לא מחובר'}
        className="px-2.5 py-1 rounded-lg text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 transition"
      >📞 התקשר</button>
      <button
        onClick={() => setMenu(m => !m)}
        disabled={busy || !!calls.active}
        className="px-1.5 py-1 rounded-lg text-xs font-black text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-40"
        title="אפשרויות חיוג"
      >▾</button>
      {menu && (
        <div className="absolute right-0 top-full mt-1 z-30 bg-white rounded-xl shadow-xl border border-slate-100 overflow-hidden min-w-[190px]">
          <button onClick={mobileCall} className="block w-full text-right px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
            📲 דרך הנייד שלי
            <span className="block text-[11px] font-normal text-slate-400">המערכת מתקשרת אליך ואז ללקוח</span>
          </button>
        </div>
      )}
      {note && <span className="text-xs text-slate-500 font-semibold">{note}</span>}
    </span>
  );
}

// Call recording on the timeline. Policy (2026-09-29): playback inside the CRM only, managers
// only, no download. The URL is a 60-second signed link fetched when the manager presses play;
// non-managers see nothing (the server refuses them anyway).
// WhatsApp-style voice player: play/pause, draggable progress, elapsed/total time and a
// speed pill that cycles 1x → 1.2x → 1.5x → 2x (Oran, 2026-10-15). The <audio> element is
// hidden so there is no native download control; the manager-only download link stays.
const SPEEDS = [1, 1.2, 1.5, 2];
function fmtClock(sec) { sec = Math.max(0, Math.floor(sec || 0)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }

function RecordingPlayer({ callId }) {
  // Everyone may listen; the download link comes back only for managers (server decides).
  const [rec, setRec] = useState(null);
  const [err, setErr] = useState('');
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [speed, setSpeed] = useState(1);
  const audioRef = useRef(null);
  const barRef = useRef(null);

  async function load(e) {
    e.stopPropagation();
    try { const r = await api.get(`/calls/${callId}/recording`); setRec(r.data); }
    catch (x) { setErr(x.response?.data?.error || 'לא ניתן לטעון את ההקלטה'); }
  }
  useEffect(() => { if (audioRef.current) audioRef.current.playbackRate = speed; }, [speed, rec]);

  function toggle() {
    const a = audioRef.current; if (!a) return;
    if (a.paused) { a.playbackRate = speed; a.play().catch(() => {}); } else a.pause();
  }
  function seekFromEvent(e) {
    const a = audioRef.current, bar = barRef.current; if (!a || !bar || !dur) return;
    const rect = bar.getBoundingClientRect();
    const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
    // RTL page: the bar fills from the right, so measure from the right edge
    const frac = Math.min(1, Math.max(0, (rect.width - x) / rect.width));
    a.currentTime = frac * dur; setCur(a.currentTime);
  }
  function cycleSpeed() { setSpeed(s => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length]); }

  if (err) return <p className="text-xs text-red-500 mt-1.5">{err}</p>;
  if (!rec) {
    return (
      <button onClick={load}
        className="inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-violet-50 border border-slate-200 hover:border-violet-300 text-sm font-semibold text-slate-700 hover:text-violet-700 transition">
        ▶️ האזן להקלטה
      </button>
    );
  }
  const pct = dur ? Math.min(100, (cur / dur) * 100) : 0;
  return (
    <div className="mt-1.5 flex items-center gap-2 flex-wrap" onClick={e => e.stopPropagation()}>
      <audio ref={audioRef} src={rec.url} autoPlay preload="metadata" className="hidden"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setCur(0); }}
        onTimeUpdate={e => setCur(e.target.currentTime)} onLoadedMetadata={e => setDur(e.target.duration || 0)}
        onDurationChange={e => setDur(isFinite(e.target.duration) ? e.target.duration : 0)} />
      <div dir="rtl" className="flex items-center gap-2 w-full max-w-sm bg-slate-100 border border-slate-200 rounded-full px-2 py-1.5">
        <button onClick={toggle} aria-label={playing ? 'השהה' : 'נגן'}
          className="w-9 h-9 rounded-full bg-violet-600 hover:bg-violet-700 text-white flex items-center justify-center text-base shrink-0">
          {playing ? '❚❚' : '▶'}
        </button>
        <div ref={barRef} onClick={seekFromEvent} onTouchStart={seekFromEvent}
          className="relative flex-1 h-6 flex items-center cursor-pointer select-none">
          <div className="w-full h-1.5 rounded-full bg-slate-300 overflow-hidden">
            <div className="h-full bg-violet-600 rounded-full" style={{ width: `${pct}%` }} />
          </div>
          <div className="absolute w-3.5 h-3.5 rounded-full bg-violet-600 shadow -mr-1.5" style={{ right: `${pct}%` }} />
        </div>
        <span className="text-[11px] text-slate-600 tabular-nums shrink-0" dir="ltr">{fmtClock(cur)} / {fmtClock(dur)}</span>
        <button onClick={cycleSpeed} title="מהירות השמעה"
          className="px-2 h-7 rounded-full bg-slate-300 hover:bg-slate-400 text-slate-800 text-xs font-bold shrink-0 min-w-[2.6rem]" dir="ltr">
          {speed}×
        </button>
      </div>
      {rec.downloadable && rec.downloadUrl && (
        <a href={rec.downloadUrl} download={rec.filename}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-violet-50 border border-slate-200 hover:border-violet-300 text-xs font-semibold text-slate-700 hover:text-violet-700 transition">
          ⬇️ הורד <span className="text-[10px] text-slate-400 font-normal">מנהלים בלבד</span>
        </a>
      )}
    </div>
  );
}

function BodyWithFile({ body: rawBody }) {
  const [showTranscript, setShowTranscript] = useState(false);
  if (!rawBody) return null;
  // Call interactions carry the full transcript after a [[TRANSCRIPT]] marker — shown collapsed
  const tIdx = rawBody.indexOf('[[TRANSCRIPT]]');
  const body = tIdx === -1 ? rawBody : rawBody.slice(0, tIdx);
  const transcript = tIdx === -1 ? null : rawBody.slice(tIdx + '[[TRANSCRIPT]]'.length).trim();
  const REC_RE = /\[\[REC:(\d+)\]\]/g;
  const recIds = [...body.matchAll(REC_RE)].map(m => m[1]);
  const FILE_RE = /\[\[FILE:([^\|]+)\|([^\]]+)\]\]/g;
  const text = body.replace(FILE_RE, '').replace(REC_RE, '').trim();
  const files = [...body.matchAll(/\[\[FILE:([^\|]+)\|([^\]]+)\]\]/g)]
    .map(m => ({ id: m[1], name: m[2] }));
  const isMediaPlaceholder = /^\[.+Message\]$/.test(text);
  return (
    <div>
      {text.trim() && !isMediaPlaceholder && <p className="text-base text-slate-700 whitespace-pre-wrap wrap-anywhere">{text.trim()}</p>}
      {isMediaPlaceholder && !files.length && <span className="text-sm text-slate-400 italic">📎 קובץ</span>}
      {files.map((f, i) => isAudioFile(f.name) ? (
        <VoiceNotePlayer key={i} fileId={f.id} />
      ) : (
        <span key={i} className="inline-flex items-center gap-1 mt-1.5 max-w-full">
          <button
            onClick={e => { e.stopPropagation(); openFile(f.id, { filename: f.name }); }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-violet-50 border border-slate-200 hover:border-violet-300 text-sm font-semibold text-slate-700 hover:text-violet-700 transition min-w-0 wrap-anywhere">
            {fileIconByExt(f.name)} {f.name}
          </button>
          <FileActions fileRef={leadFileRef(f.id)} filename={f.name} size="xs" />
        </span>
      ))}
      {recIds.map(id => <RecordingPlayer key={id} callId={id} />)}
      {transcript && (
        <div className="mt-2">
          <button onClick={e => { e.stopPropagation(); setShowTranscript(v => !v); }}
            className="text-xs font-bold text-violet-600 hover:underline">
            {showTranscript ? '▴ הסתר תמלול' : '▾ תמלול מלא'}
          </button>
          {showTranscript && (
            <div className="mt-1 text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 space-y-1.5">
              {transcript.split('\n').filter(Boolean).map((line, i) => {
                const m = /^(נציג|לקוח):\s*(.*)$/.exec(line);
                if (!m) return <p key={i} className="text-slate-600 whitespace-pre-wrap wrap-anywhere">{line}</p>;
                const rep = m[1] === 'נציג';
                return (
                  <div key={i} className="flex gap-2">
                    <span className={`shrink-0 text-[11px] font-black px-1.5 py-0.5 rounded-md self-start ${rep ? 'bg-violet-100 text-violet-700' : 'bg-emerald-100 text-emerald-700'}`}>{m[1]}</span>
                    <p className="flex-1 text-slate-700 whitespace-pre-wrap wrap-anywhere">{m[2]}</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── PRICE OFFER MODAL ── */
// VAT (18%) entry helpers. Prices are stored pre-VAT (net); package fields are
// stored VAT-inclusive (gross). These convert a typed amount between the two.
const toNet   = (v) => Math.round((Number(v) || 0) / 1.18);
const toGross = (v) => Math.round((Number(v) || 0) * 1.18);
// Number inputs: a controlled value of 0 plus a typed digit yields "06" — the
// browser keeps that string because 06 == 6. Strip leading zeros and push the
// cleaned string back into the DOM so the field shows "6".
const numVal = (e) => {
  const v = e.target.value;
  const c = v.replace(/^(-?)0+(?=\d)/, '$1');
  if (c !== v) e.target.value = c;
  return c;
};

// Segmented "לא כולל מע"מ / כולל מע"מ" toggle + live conversion hint.
// mode 'net'  → default excl; picking incl means the typed amount is VAT-inclusive
//               and will be stored as its pre-VAT value (typed / 1.18).
// mode 'gross' → the amount is kept as typed; when excl is picked the hint shows
//               the VAT-inclusive equivalent (typed * 1.18).
function VatToggle({ incl, onChange, amount, cur, mode = 'net' }) {
  const n = Number(amount) || 0;
  return (
    <div className="space-y-1">
      <div className="flex gap-1 p-1 rounded-xl bg-slate-100">
        <button type="button" onClick={() => onChange(false)}
          className={`flex-1 py-1.5 rounded-lg font-bold text-xs transition ${!incl ? 'bg-violet-600 text-white' : 'text-slate-500 hover:text-slate-700'}`}>לא כולל מע"מ</button>
        <button type="button" onClick={() => onChange(true)}
          className={`flex-1 py-1.5 rounded-lg font-bold text-xs transition ${incl ? 'bg-violet-600 text-white' : 'text-slate-500 hover:text-slate-700'}`}>כולל מע"מ</button>
      </div>
      {mode === 'net' && incl && n > 0 && (
        <p className="text-xs text-slate-400">= {toNet(n).toLocaleString()} {cur} לפני מע"מ</p>
      )}
      {mode === 'gross' && !incl && n > 0 && (
        <p className="text-xs text-slate-400">= {toGross(n).toLocaleString()} {cur} כולל מע"מ</p>
      )}
    </div>
  );
}

function EditableCell({ value, onChange, multiline, dir: cellDir }) {
  const [editing, setEditing] = useState(false);
  const commit = () => setEditing(false);
  const style = { cursor: 'pointer', padding: '1px 2px', display: 'inline', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
  const inputStyle = { border: '1px solid #6366f1', borderRadius: 4, padding: '2px 6px', fontSize: 'inherit', fontFamily: 'inherit', width: '100%', direction: cellDir || 'rtl' };
  if (editing) {
    if (multiline) return <textarea autoFocus value={value} onChange={e => onChange(e.target.value)} onBlur={commit}
      style={{ ...inputStyle, resize: 'none', minHeight: 40 }} rows={2} />;
    return <input autoFocus value={value} onChange={e => onChange(e.target.value)}
      onBlur={commit} onKeyDown={e => e.key === 'Enter' && commit()} style={inputStyle} />;
  }
  const _v = value || ' ';
  return <span dir={cellDir || 'rtl'} onClick={() => setEditing(true)} style={style}>{cellDir !== 'ltr' && value ? '‫' + _v + '‬' : _v}</span>;
}


// English contract defaults. Legal clauses are curated PLACEHOLDERS — replace the
// covered ones with the owner's official English wording (editable in the preview).
const CONTRACT_TEXTS_EN = {
  title: 'Event Booking Agreement',
  whereas1: 'Whereas: the Vendor is the exclusive holder and operator of the "Sharabiya" events venue located in Tel Aviv–Yafo (hereinafter: "the events hall");',
  whereas2: 'And whereas: the Orderer wishes to order from the Vendor its services, all as detailed in this agreement;',
  therefore: 'Therefore it has been agreed between the parties as follows:',
  preamble: 'The preamble to this agreement and all appendices, whether attached at the time of signing this agreement or attached to it in the future, form an integral part hereof.',
  includesHeader: 'The price includes:',
  extraGuestPre: 'Each guest above',
  extraGuestMid: 'guests at a cost of',
  extraGuestSuffix: 'excl. VAT',
  eventExtraLines: [],
  costExtraLines: [],
  includes: [
    'Setup crew', 'Operations crew', 'Event manager and accompaniment throughout the process',
    'Waiters', 'Bartenders + bar manager',
    'Chef menu', 'Bar menu',
    'Security', 'Cleaning crew',
    'Projector for wall projection (computer and HDMI cable not included)',
    'Stage and DJ booth setup', 'Microphone',
    'Sound and lighting system including operation throughout the event',
    'Venue styling — knights’ tables with white tablecloths, decorative vases, alternative seating areas including sofas, high bar tables, low tables, antique wine barrels',
  ],
  paymentHeader: 'Payment terms:',
  depositLine: 'Upon signing this agreement, a deposit shall be paid in the amount of',
  depositAmtLabel: null, depositPctLabel: null,
  depositSuffix: 'excl. VAT. Total incl. VAT',
  depositAmtVatLabel: null,
  finalSettlementIntro: 'The Orderer undertakes to arrive at the venue offices at least 3 business days before the event date (the "Final Settlement Date"), to settle the payments and provide the securities detailed below:',
  securityCheckPre: '1. Security cheque: a cheque in the amount of',
  remainderAmtLabel: null,
  securityCheckSuf: 'incl. VAT, dated the event date, which shall serve as security for the fulfilment of all the Orderer\'s obligations under this agreement.',
  reserveCheckPre: '2. Reserve cheque: a cheque in the amount of',
  reserveAmtLabel: null,
  reserveCheckSuf: '(10% of the event\'s minimum commitment). This cheque shall cover additional portions, exceptional services or additions ordered during the event itself.',
  checksUsageNote: 'The venue undertakes not to use the above cheques except in the event of non-compliance with the agreement or to cover debts incurred during the event and not settled at its end. Cheques not used shall be returned to the Orderer or destroyed after the event and the final settlement.',
  paymentNote: 'Please note that without the above, the event manager will not begin or hold the event!',
  cancellationHeader: 'Event cancellation:',
  cancellationDateLabel: null,
  cancellationItems: [
    'In the event of a Home Front Command / force majeure prohibition that prevents holding the event — the parties agreed to postpone the event to another date no later than',
    'In case of cancellation less than two months before the event date — the Orderer will be charged a cancellation fee of 50% of the total amount.',
    'In case of cancellation less than one month and up to one week before the event date — the Orderer will be charged a cancellation fee of 75% of the total amount.',
    'In case of cancellation less than one week before the event date — the Orderer will be charged the full cancellation fee.',
  ],
  obligationsHeader: 'Obligations and declarations of the parties:',
  obligations: [
    'The hall and its parts shall serve the client for holding the event. The Vendor undertakes to allow the Orderer to hold the event at the hall on the date detailed above.',
    'The Vendor shall provide the hall to the Orderer clean and tidy.',
    'The Orderer declares that the event hours have been brought to their knowledge and agrees that the event will be held only within the activity hours detailed above.',
    'The Orderer declares that they are solely responsible for their actions and/or the actions of service providers ordered by them, except for service providers on the Vendor’s recommended list.',
    'In addition, the Orderer is responsible by law for the actions of their guests and shall compensate the Vendor, following a final judgment, for any damage caused by an act or omission of any of the above.',
    'It is hereby clarified that the Vendor is not responsible for any equipment and/or personal belongings left by anyone on the Orderer’s behalf on the hall premises.',
    'The Orderer is aware that fireworks of any kind may not be used anywhere on the site, including parking, and that scattering decorations such as confetti may not be used.',
    'The volume of the music played at the event shall not exceed what is permitted by law.',
    'The Orderer knows, agrees, confirms and understands that the events hall has an unequivocal instruction prohibiting smoking inside it under the law prohibiting smoking in public places, and that there are designated smoking areas.',
    'It is the client’s responsibility to pay ACUM at the venue.',
  ],
  legalParagraphs: [
    'For the avoidance of doubt, if the Orderer fails to appear for settlement as stated in this section, the Vendor may act by all means available to it under the law to collect the event amount.',
    'The Orderer has reviewed and examined all the terms specified in this agreement and agreed to all its sections. Any change, addition or deletion from this agreement shall have no force or effect unless made in writing and signed by both parties to this agreement.',
    'The parties expressly declare that this agreement does not create between the parties any agency and/or mandate and/or partnership relationship of any kind.',
    'No waiver, discount, failure to act in time, or grant of extension shall be deemed a waiver by any party to this agreement of any of its rights.',
  ],
  paymentExtras: [],
};
const CONTRACT_ROWS_EN = [
  { id: 1, label: 'Per-guest price', desc: 'Includes venue rental, catering menu, bar menu', qty: 0, price: 395 },
  { id: 2, label: 'Waiter service', desc: '', qty: 1, price: 500 },
  { id: 3, label: 'Bartender service', desc: '', qty: 1, price: 550 },
  { id: 4, label: 'Event manager / catering service', desc: 'service', qty: 1, price: 900 },
  { id: 5, label: 'Lighting & sound + operation throughout the event', desc: '', qty: 1, price: 0 },
];

function ContractModal({ lead, allEmails, allPhones, allPhoneLabels, allEmailLabels = {}, onClose, onSaved, review = null, builderText = '' }) {
  const fmtNum = n => Number(n || 0).toLocaleString('he-IL');

  const FIELD_DEFS = [
    { key: 'clientName',      label: 'לכבוד',                     type: 'text'   },
    { key: 'clientEmail',     label: 'מייל',                       type: 'email'  },
    { key: 'clientPhone',     label: 'טלפון',                      type: 'tel'    },
    { key: 'eventDate',       label: 'תאריך האירוע',               type: 'date'   },
    { key: 'startTime',       label: 'שעת כניסה',                  type: 'time'   },
    { key: 'endTime',         label: 'שעת סיום האירוע',            type: 'time'   },
    { key: 'guests',          label: 'מינימום אורחים',             type: 'number' },
    { key: 'extraGuestPrice', label: 'מחיר לאורח נוסף (אופציונלי)', type: 'number' },
    { key: 'chefMenu',        label: 'תפריט שף',                   type: 'text'   },
    { key: 'barMenu',         label: 'תפריט בר',                   type: 'text'   },
    { key: 'depositPercent',  label: 'אחוז מקדמה (%)',             type: 'number' },
  ];
  const FIELD_STEPS = FIELD_DEFS.length; // 11
  const ROW_START   = 12;

  const PKG_FIELD_DEFS = [
    { key: 'clientName',             label: 'לכבוד',                          type: 'text'   },
    { key: 'clientEmail',            label: 'מייל',                           type: 'email'  },
    { key: 'clientPhone',            label: 'טלפון',                          type: 'tel'    },
    { key: 'eventDate',              label: 'תאריך האירוע',                   type: 'date'   },
    { key: 'startTime',              label: 'שעת כניסה',                      type: 'time'   },
    { key: 'endTime',                label: 'שעת סיום האירוע',                type: 'time'   },
    { key: 'packageGuests',          label: 'מינימום אורחים בחבילה',          type: 'number' },
    { key: 'packageTotal',           label: 'מחיר החבילה',                    type: 'number' },
    { key: 'packageExtraGuestPrice', label: 'מחיר אורח נוסף',                 type: 'number' },
    { key: 'chefMenu',               label: 'תפריט שף',                       type: 'text'   },
    { key: 'barMenu',                label: 'תפריט בר',                       type: 'text'   },
    { key: 'depositPercent',         label: 'אחוז מקדמה (%)',                 type: 'number' },
  ];

  const DEFAULT_ROWS = [
    { id: 1, label: 'מחיר אורח',                             desc: 'כולל שכירות המקום, תפריט קייטרינג, תפריט בר', qty: 0, price: 395 },
    { id: 2, label: 'שירות מלצרים',                          desc: '',        qty: 1, price: 500 },
    { id: 3, label: 'שירות ברמנים',                          desc: '',        qty: 1, price: 550 },
    { id: 4, label: 'מנהל אירוע / קייטרינג שירות',           desc: 'שירות',   qty: 1, price: 900 },
    { id: 5, label: 'תאורה והגברה + תפעול לאורך האירוע',     desc: '',        qty: 1, price: 0   },
  ];

  const [step, setStep]               = useState(0);
  const [fields, setFields]           = useState({
    clientName:      lead.name  || '',
    clientEmail:     allEmails[0] || '',
    clientPhone:     lead.phone || '',
    eventDate:       lead.event_date ? lead.event_date.slice(0, 10) : '',
    startTime:       lead.event_time || '',
    endTime:         lead.event_end_time || '',
    guests:                 lead.guest_count || '',
    extraGuestPrice:        '',
    chefMenu:               '',
    barMenu:                '',
    depositPercent:         '30',
    packageGuests:          '',
    packageTotal:           '',
    packageExtraGuestPrice: '',
    packageTotalIncl:       true,  // package price typed VAT-inclusive (false → excl., gross = typed * 1.18)
    packageExtraIncl:       true,  // extra-guest price typed VAT-inclusive
  });
  const [contractType, setContractType] = useState(null); // null | 'regular' | 'package' | 'custom'
  const [language, setLanguage]               = useState('he'); // 'he' | 'en'
  const [languageSelected, setLanguageSelected] = useState(false);
  const [translating, setTranslating]         = useState(false);
  const translatedRef = useRef(false);
  const [newInclude, setNewInclude]       = useState('');
  const [newCancellation, setNewCancellation] = useState('');
  const [newObligation, setNewObligation]     = useState('');
  const [newPaymentExtra, setNewPaymentExtra] = useState('');
  const [newEventLine, setNewEventLine]       = useState('');
  const [newCostLine, setNewCostLine]         = useState('');
  const [rows, setRows]               = useState(() => DEFAULT_ROWS.map(r => (r.id === 1 ? { ...r, qty: parseInt(lead.guest_count) || 0 } : r))); // per-guest row starts with the lead's guest count
  const [loadingImport, setLoadingImport] = useState(true);
  const [importDone, setImportDone]       = useState(false); // import is the first screen, before language/type
  const [latestContract,   setLatestContract]   = useState(undefined);
  const [latestPriceOffer, setLatestPriceOffer] = useState(undefined);
  const [newRow, setNewRow]           = useState({ label: '', desc: '', qty: 1, price: 0, isPct: false, pct: 0, inclVat: false });
  const [entryIncl, setEntryIncl]     = useState(false); // VAT basis for the current field-step price entry (default excl)
  useEffect(() => { setEntryIncl(false); }, [step]);

  // Fetch importable sources up front — the import screen is the FIRST step now,
  // before language/type. Latest contract is fetched without a type filter so we
  // can offer it regardless of the (not-yet-chosen) new contract's type.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [cRes, oRes] = await Promise.allSettled([
        api.get(`/leads/${lead.id}/contracts/latest`),
        api.get(`/leads/${lead.id}/price-offer/latest`),
      ]);
      if (!alive) return;
      setLatestContract(cRes.status === 'fulfilled' ? cRes.value.data : null);
      setLatestPriceOffer(oRes.status === 'fulfilled' ? oRes.value.data : null);
      setLoadingImport(false);
    })();
    return () => { alive = false; };
  }, [lead.id]);

  const [sending, setSending]         = useState('');
  const [sent, setSent]               = useState(false);
  const [signingUrl, setSigningUrl]   = useState('');
  const [sentChannel, setSentChannel] = useState('');
  const [contractExtraFiles, setContractExtraFiles] = useState([]);
  const [contractSendStep, setContractSendStep] = useState(null); // null | 'wa' | 'email'
  const [contractDrivePicker, setContractDrivePicker] = useState(false);
  const [waPhone, setWaPhone] = useState(allPhones?.[0] || lead?.phone || '');
  // Comma-separated; the first one stays the address printed on the contract.
  const [contractEmailTo, setContractEmailTo] = useState('');
  const contractFileRef = useRef(null);

  const [contractTexts, setContractTexts] = useState({
    title: 'הסכם הזמנת אירוע',
    whereas1: 'הואיל: והספק הינו המחזיק הבלעדי והמפעיל של מתחם אירועים "שרביה" הנמצא בישוב תל אביב- יפו (להלן: "אולם אירועים");',
    whereas2: 'והואיל: וברצון המזמין להזמין מאת הספק שירותיו והכל כפי שיפורט בהסכם זה;',
    therefore: 'לפיכך הוסכם והותנה בין הצדדים:',
    preamble: 'המבוא להסכם זה וכל הנספחים, בין המצורפים במועד חתימת הסכם זה ובין שיצורפו אליו בעתיד, מהווים חלק בלתי נפרד הימנו.',
    includesHeader: 'המחיר כולל בתוכו:',
    packageCostLine: '',   // package contract, costs section — full editable text; regenerated when the numbers change
    packageExtraLine: '',
    packageLinesSig: '',
    extraGuestPre: 'כל אורח מעל',
    extraGuestMid: 'אורחים בעלות של',
    extraGuestSuffix: 'לא כולל מע"מ',
    includes: [
      'צוות הקמה', 'צוות תפעול', 'מנהל אירוע וליווי לאורך התהליך',
      'מלצרים', 'ברמנים + מנהל בר',
      'תפריט שף', 'תפריט בר',
      'אבטחה', 'צוות ניקיון',
      'מקרן להקרנה על הקיר (לא כולל מחשב וכבל HDMI)',
      "במה והקמת עמדת די ג'י", 'מיקרופון',
      'מערכת הגברה ותאורה כולל תפעול לאורך כל האירוע',
      'עיצוב המקום - שולחנות אבירים עם מפות לבנות, כדי נוי דקורטיבים, פינות ישיבה אלטרנטיביות כולל ספות, שולחנות בר גבוהים, שולחנות נמוכים, חביות יין עתיקות',
    ],
    paymentHeader: 'תנאי תשלום:',
    depositLine: 'במעמד חתימת הסכם זה תינתן מקדמה על-סך',
    depositAmtLabel:    null,
    depositPctLabel:    null,
    depositSuffix: 'לא כולל מע"מ. סה"כ כולל מע"מ',
    depositAmtVatLabel: null,
    finalSettlementIntro: 'המזמין מתחייב להגיע למשרדי אולם האירועים 3 ימי עסקים לפחות לפני מועד האירוע (להלן: "מועד גמר החשבון"), לשם הסדרת התשלומים ומסירת הבטחונות כמפורט להלן:',
    securityCheckPre: "1. המחאת ביטחון: צ'ק על סך",
    remainderAmtLabel:  null,
    securityCheckSuf: 'כולל מע"מ למועד האירוע, אשר ישמש כביטחון לקיומן של כלל התחייבויות המזמין על פי חוזה זה.',
    reserveCheckPre: "2. המחאת רזרבה: צ'ק על סך",
    reserveAmtLabel: null,
    reserveCheckSuf: '(10% מגובה סך ההתחייבות המינימלית של האירוע). המחאה זו תשמש לכיסוי מנות נוספות, שירותים חריגים או תוספות שיוזמנו במהלך האירוע עצמו.',
    checksUsageNote: 'אולם האירועים מתחייב כי לא יעשה כל שימוש בהמחאות הנ"ל, אלא במקרה של אי-עמידה בתנאי החוזה או לשם כיסוי חובות שנוצרו במהלך האירוע ולא הוסדרו בסיומו. המחאות שלא ייעשה בהן שימוש יוחזרו למזמין או יושמדו בתום האירוע ולאחר גמר החשבון הסופי.',
    paymentNote: 'חשוב לציין כי ללא הנ"ל מנהל האירוע לא יתחיל ויקיים את האירוע!',
    cancellationHeader: 'ביטול האירוע:',
    cancellationDateLabel: null,
    cancellationItems: [
      'במקרה של אי אישור לעריכת אירועים של פיקוד העורף/כוח עליון שאינו מאפשר לקיים את האירוע — הסכימו הצדדים על דחיית מועד האירוע למועד אחר עד לתאריך',
      'במקרה של ביטול תוך פחות מחודשיים ממועד האירוע – יחויב המזמין בדמי ביטול של 50% מהסכום הכולל.',
      'במקרה של ביטול תוך פחות מחודש ועד שבוע ממועד האירוע – יחויב המזמין בדמי ביטול של 75% מהסכום הכולל.',
      'במקרה של ביטול תוך פחות משבוע ממועד האירוע – יחויב המזמין בדמי ביטול מלאים.',
    ],
    obligationsHeader: 'ההתחייבויות והצהרות הצדדים:',
    obligations: [
      'האולם על חלקיו ישמש ללקוח לקיום האירוע. הספק מתחייב לאפשר למזמין עריכת האירוע באולם ובמועד כפי שפורטו לעיל.',
      'הספק יעמיד את האולם לרשות המזמין כשהוא נקי, ומסודר.',
      'המזמין מצהיר כי הובאו לידיעתו שעות בהן מתקיימים האירועים והוא מסכים לכך, כי האירוע יתקיים בין שעות הפעילות המפורטות לעיל בלבד.',
      'המזמין מצהיר כי הינו אחראי הבלעדי למעשיו ו/או למעשי נותני השירות שהוזמנו על ידו, למעט נותני השירות המפורטים ברשימת המומלצים של הספק.',
      'בנוסף המזמין אחראי על פי דין למעשי אורחיו וכי הוא יפצה את הספק לאחר פסק דין חלוט בגין כל נזק שיגרם ממעשה ו/או ממחדל של כל אחד מהנ"ל.',
      'מובהר בזאת, כי הספק אינו אחראי על שום ציוד ו/או חפצים אישיים, אשר נשכחו על ידי מי מטעם המזמין במתחם האולם.',
      'ידוע למזמין כי לא ניתן להשתמש בזיקוקים מכל סוג שהוא בכל שטח האתר, לרבות בחניה וכן לא ניתן להשתמש בקישוטים מתפזרים כדוגמת קונפטי וכדומה.',
      'עוצמת המוזיקה המתנגנת באירוע לא תעלה על המותר בחוק.',
      'המזמין יודע, מסכים, מאשר ומבין כי באולם האירועים יש הוראה חד משמעית כי אסור לעשן בתוכו בהתאם לחוק איסור עישון במקומות ציבוריים וכי יש בגן פינות עישון מיועדת לכך.',
      'באחריות הלקוח לשלם לאקו"ם באתר הבית.',
    ],
    legalParagraphs: [
      'למען הסר ספק, אם לא התייצב המזמין לביצוע התחשבנות כאמור בסעיף זה, יהא רשאי הספק לפעול בכל הדרכים הנתונות לו על פי החוק והדין לשם גביית סכום האירוע.',
      'המזמין עיין ובדק את מלוא התנאים המצוינים בהסכם זה והוא הסכים לכל סעיפיו. כל שינוי, תוספת או גריעה מהסכם זה, לא יהיה להם כל תוקף או נפקות, אלא אם כן נעשו בכתב ונחתמו ע"י שני הצדדים להסכם זה.',
      'הצדדים מצהירים במפורש כי אין בהסכם זה כדי ליצור בין הצדדים יחסי סוכנות ו/או שליחות ו/או שותפות מכל מין וסוג שהוא.',
      'שום ויתור, הנחה, היימנעות מפעולה בזמנה, או מתן ארכה, לא יחשבו כוויתור של צד מהצדדים להסכם זה על זכות מזכויותיו.',
    ],
    paymentExtras: [],
    eventExtraLines: [],
    costExtraLines: [],
  });
  const setTxt = (key, val) => setContractTexts(t => ({ ...t, [key]: val }));
  const setEventLine = (i, val) => setContractTexts(t => ({ ...t, eventExtraLines: t.eventExtraLines.map((v,j) => j===i ? val : v) }));
  const setCostLine  = (i, val) => setContractTexts(t => ({ ...t, costExtraLines: t.costExtraLines.map((v,j) => j===i ? val : v) }));
  const removeEventLine = (i) => setContractTexts(t => ({ ...t, eventExtraLines: t.eventExtraLines.filter((_, j) => j !== i) }));
  const removeCostLine  = (i) => setContractTexts(t => ({ ...t, costExtraLines: t.costExtraLines.filter((_, j) => j !== i) }));
  function addEventLine() {
    if (!newEventLine.trim()) return;
    setContractTexts(t => ({ ...t, eventExtraLines: [...t.eventExtraLines, newEventLine.trim()] }));
    setNewEventLine('');
  }
  function addCostLine() {
    if (!newCostLine.trim()) return;
    setContractTexts(t => ({ ...t, costExtraLines: [...t.costExtraLines, newCostLine.trim()] }));
    setNewCostLine('');
  }
  const setInc = (i, val) => setContractTexts(t => ({ ...t, includes: t.includes.map((v,j) => j===i ? val : v) }));
  const setCancelItem = (i, val) => setContractTexts(t => ({ ...t, cancellationItems: t.cancellationItems.map((v,j) => j===i ? val : v) }));
  const setObligation = (i, val) => setContractTexts(t => ({ ...t, obligations: t.obligations.map((v,j) => j===i ? val : v) }));
  const setLegalPara = (i, val) => setContractTexts(t => ({ ...t, legalParagraphs: t.legalParagraphs.map((v,j) => j===i ? val : v) }));

  function addContractInclude() {
    if (!newInclude.trim()) return;
    setContractTexts(t => ({ ...t, includes: [...t.includes, newInclude.trim()] }));
    setNewInclude('');
  }
  function addCancellationItem() {
    if (!newCancellation.trim()) return;
    setContractTexts(t => ({ ...t, cancellationItems: [...t.cancellationItems, newCancellation.trim()] }));
    setNewCancellation('');
  }
  function addObligationItem() {
    if (!newObligation.trim()) return;
    setContractTexts(t => ({ ...t, obligations: [...t.obligations, newObligation.trim()] }));
    setNewObligation('');
  }
  function addPaymentExtra() {
    if (!newPaymentExtra.trim()) return;
    setContractTexts(t => ({ ...t, paymentExtras: [...(t.paymentExtras || []), newPaymentExtra.trim()] }));
    setNewPaymentExtra('');
  }

  const setField = (k, v) => setFields(f => ({ ...f, [k]: v }));

  // Step calculations
  // "הסכם מותאם" (Phase 114): no prices — the wizard asks only who / when, then the includes
  // step and the preview, where costs and payment terms are free clauses. It follows the
  // package step layout, so `isPackage` (layout) is true for it and `isPkgContract` is the real package.
  const isCustom           = contractType === 'custom';
  const isPkgContract      = contractType === 'package';
  const isPackage          = isPkgContract || isCustom;
  const ACTIVE_FIELD_DEFS  = isCustom ? PKG_FIELD_DEFS.slice(0, 6) : isPackage ? PKG_FIELD_DEFS : FIELD_DEFS;
  const ACTIVE_FIELD_STEPS = ACTIVE_FIELD_DEFS.length;

  const addRowStep        = ROW_START + rows.length;
  const PKG_INCLUDES_STEP = ACTIVE_FIELD_STEPS + 1;
  const previewStep         = isPackage ? ACTIVE_FIELD_STEPS + 2 : addRowStep + 2;

  const isImportStep        = !importDone; // the first screen, before language/type
  const isFieldStep         = contractType !== null && step >= 1 && step <= ACTIVE_FIELD_STEPS;
  const isRowStep           = !isPackage && step >= ROW_START && step < addRowStep;
  const isAddRowStep        = !isPackage && step === addRowStep;
  const isRegIncludesStep   = !isPackage && step === addRowStep + 1;
  const isPkgIncludesStep   = isPackage && step === PKG_INCLUDES_STEP;
  const isPreviewStep     = contractType !== null && step === previewStep;

  const currentDef = isFieldStep ? ACTIVE_FIELD_DEFS[step - 1] : null;
  const currentRow = isRowStep   ? rows[step - ROW_START] : null;
  const totalSteps = previewStep;
  const progressPct = Math.min(100, Math.round((step / (totalSteps || 1)) * 100));

  // Calculated values
  const pkgTotalTyped      = isCustom ? 0 : Number(fields.packageTotal) || 0;
  const pkgTotal           = fields.packageTotalIncl === false ? toGross(pkgTotalTyped) : pkgTotalTyped; // gross (incl. VAT)
  const pkgExtraTyped      = Number(fields.packageExtraGuestPrice) || 0;
  const pkgExtraGross      = fields.packageExtraIncl === false ? toGross(pkgExtraTyped) : pkgExtraTyped;
  const cFixedSubtotal     = isPackage
    ? Math.round(pkgTotal / 1.18)
    : rows.filter(r => !r.isPct).reduce((s, r) => s + (r.qty || 0) * (r.price || 0), 0);
  const cGetRowTotal       = (r) => r.isPct ? Math.round(cFixedSubtotal * (r.pct || 0) / 100) : (r.qty || 0) * (r.price || 0);
  const subtotal           = isPackage ? Math.round(pkgTotal / 1.18) : rows.reduce((s, r) => s + cGetRowTotal(r), 0);
  const vat                = isPackage ? pkgTotal - subtotal : Math.round(subtotal * 0.18);
  const total              = isPackage ? pkgTotal : subtotal + vat;
  const depositPct       = Number(fields.depositPercent) || 0;
  const depositAmount    = Math.round(subtotal * depositPct / 100);
  const depositAmountVat = Math.round(depositAmount * 1.18);
  const remainingBalance = total - depositAmountVat;
  const cancellationDate = fields.eventDate
    ? (() => { const d = new Date(fields.eventDate + 'T12:00:00'); d.setMonth(d.getMonth() + 6); return d.toLocaleDateString(language === 'en' ? 'en-GB' : 'he-IL'); })()
    : '';

  // English/Hebrew document presentation helpers.
  const en  = language === 'en';
  const cur = en ? 'NIS' : 'ש"ח';
  const docDir = en ? 'ltr' : 'rtl';
  const mark = (s) => en ? s : ('‫' + s + '‬');

  // Package contract, costs section: two free-text lines the user can edit in
  // the preview. Built from the wizard numbers when reaching the preview; rebuilt
  // only if guests / prices / VAT basis changed since they were last generated,
  // so manual edits survive going back and forth.
  useEffect(() => {
    if (!isPreviewStep || !isPkgContract) return;
    const sig = [language, fields.packageGuests, fields.packageTotal, fields.packageTotalIncl !== false, fields.packageExtraGuestPrice, fields.packageExtraIncl !== false].join('|');
    if (contractTexts.packageLinesSig === sig && contractTexts.packageCostLine) return;
    const g = fields.packageGuests || '';
    const amt = (typed, incl, gross) => incl
      ? (en ? `${fmtNum(typed)} ${cur} incl. VAT` : `${fmtNum(typed)} ${cur} כולל מע"מ`)
      : (en ? `${fmtNum(typed)} ${cur} excl. VAT (${fmtNum(gross)} ${cur} incl. VAT)` : `${fmtNum(typed)} ${cur} לא כולל מע"מ (${fmtNum(gross)} ${cur} כולל מע"מ)`);
    const totalTxt = amt(pkgTotalTyped, fields.packageTotalIncl !== false, pkgTotal);
    const extraTxt = amt(pkgExtraTyped, fields.packageExtraIncl !== false, pkgExtraGross);
    const costLine  = en ? `Package cost for ${g} guests - ${totalTxt}` : `עלות החבילה עבור ${g} אורחים - ${totalTxt}`;
    const extraLine = pkgExtraTyped > 0
      ? (en ? `Each additional guest above ${g} guests at ${extraTxt}` : `כל אורח נוסף מעל ${g} אורחים בתוספת של ${extraTxt}`)
      : '';
    setContractTexts(t => ({ ...t, packageCostLine: costLine, packageExtraLine: extraLine, packageLinesSig: sig }));
  }, [isPreviewStep, isPkgContract, language, fields.packageGuests, fields.packageTotal, fields.packageTotalIncl, fields.packageExtraGuestPrice, fields.packageExtraIncl]);
  const CL = en ? {
    eventH: 'The Event:', eventDateL: 'Event date:', venueL: 'Venue: Sharabiya, 3 Rabbi Pinchas Ben Yair St., Tel Aviv–Yafo',
    startL: 'Start time:', endL: 'End time:', costsH: 'Costs:',
    thItem: 'Item', thDesc: 'Description', thQty: 'Qty', thPrice: 'Price', thTotal: 'Total before VAT',
    subtotal: 'Total subject to VAT:', vat: 'VAT (18%):', total: 'Total to pay:',
    signConfirm: 'In witness whereof the parties have signed:', ordererNameL: 'Orderer name:', signerNameL: 'Signer name:',
    ordererSig: 'The Orderer', vendorSig: 'The Vendor',
    between: 'Between:', idL: 'ID/Company No.:', ordererParen: '(jointly and severally, hereinafter: "the Orderer")',
    firstParty: 'First party;', andBetween: 'And between:', vendorName: 'Sharabiya, partnership no. 558450383',
    vendorAddr: 'Marche, 18 Shimon HaTzadik St., Tel Aviv.', vendorParen: '(hereinafter: "the Vendor")', secondParty: 'Second party;',
    signedOnPre: 'Entered into and signed on ', signedOnMid: ' for an event on ',
    minGuestsPre: 'This agreement is for holding an event with a minimum of ', minGuestsSuf: ' guests',
  } : {
    eventH: 'האירוע:', eventDateL: 'תאריך אירוע:', venueL: 'אולם אירועים: שרביה ברחוב רבי פנחס בן יאיר 3 תל-אביב יפו',
    startL: 'שעת התחלה:', endL: 'שעת סיום האירוע:', costsH: 'עלויות:',
    thItem: 'שם הפריט', thDesc: 'תיאור', thQty: 'כמות', thPrice: 'מחיר', thTotal: 'סה"כ לפני מע"מ',
    subtotal: 'סה"כ חייב במע"מ:', vat: 'מע"מ (18%):', total: 'סה"כ לתשלום:',
    signConfirm: 'לראיה באו הצדדים על החתום:', ordererNameL: 'שם המזמין:', signerNameL: 'שם החותם:',
    ordererSig: 'המזמין', vendorSig: 'הספק',
    between: 'בין:', idL: 'ת.ז/ח.פ:', ordererParen: '(ביחד ולחוד להלן: "המזמין")',
    firstParty: 'מצד אחד;', andBetween: 'לבין:', vendorName: 'שרביה, מספר שותפות 558450383',
    vendorAddr: 'מרח\' שמעון הצדיק 18 תל אביב.', vendorParen: '(להלן: "הספק")', secondParty: 'מצד שני;',
    signedOnPre: 'נערך ונחתם ביום ', signedOnMid: ' לאירוע בתאריך ',
    minGuestsPre: 'הסכם זה עבור קיום אירוע עם מינימום ', minGuestsSuf: ' אורחים',
  };
  const money = (n) => `${fmtNum(n)} ${cur}`;

  // Data entry stays in Hebrew; English is applied only at the preview step.
  function chooseLanguage(lng) {
    setLanguage(lng);
    setLanguageSelected(true);
  }

  // On reaching the English preview: swap boilerplate to the English defaults (keeping
  // row qty/price), and translate free-text inputs (chef/bar menu). Entry stays Hebrew.
  useEffect(() => {
    if (!isPreviewStep || !en || translatedRef.current) return;
    translatedRef.current = true;
    setContractTexts(JSON.parse(JSON.stringify(CONTRACT_TEXTS_EN)));
    setRows(rs => rs.map(r => { const d = CONTRACT_ROWS_EN.find(x => x.id === r.id); return d ? { ...r, label: d.label, desc: d.desc } : r; }));
    const keys = ['chefMenu', 'barMenu'];
    const isAsciiish = v => /^[\x00-\x7F]*$/.test(v);
    const todo = keys.filter(k => (fields[k] || '').trim() && !isAsciiish(fields[k]));
    if (!todo.length) return;
    setTranslating(true);
    Promise.all(todo.map(k =>
      api.post('/ai/translate', { text: fields[k], to: 'en' }).then(({ data }) => [k, data.result]).catch(() => null)
    )).then(pairs => {
      const upd = {};
      pairs.filter(Boolean).forEach(([k, v]) => { upd[k] = v; });
      if (Object.keys(upd).length) setFields(f => ({ ...f, ...upd }));
    }).finally(() => setTranslating(false));
  }, [isPreviewStep, en]);

  // Phase 114: after the language question the user chooses "with the assistant" (the
  // conversational builder — it proposes the template, asks before continuing, then asks
  // only about what is missing) or "manually" (type → fields, as before).
  const [modeChosen, setModeChosen]         = useState(false);
  const [builderOn, setBuilderOn]           = useState(false);
  const [builderSummary, setBuilderSummary] = useState(''); // "check before sending" line in the preview
  function applyBuilderSpec(spec) {
    // English: fill the English template directly and skip the preview's Hebrew→English swap
    const next = applyContractSpec({ fields, rows, texts: contractTexts }, spec,
      en ? { texts: JSON.parse(JSON.stringify(CONTRACT_TEXTS_EN)), rows: CONTRACT_ROWS_EN } : null);
    if (en) translatedRef.current = true;
    setFields(next.fields); setRows(next.rows); setContractTexts(next.texts);
    setContractType(next.contractType);
    // jump straight to the preview step of that type (same numbering as the wizard)
    setStep(next.contractType === 'custom' ? 6 + 2 : next.contractType === 'package' ? PKG_FIELD_DEFS.length + 2 : ROW_START + next.rows.length + 2);
    setBuilderSummary(next.summary);
    setBuilderOn(false);
  }

  // Import already ran as the first screen; choosing a type here (the "create
  // new" path) just enters the wizard at the first field step.
  function handleSelectType(type) {
    setContractType(type);
    setStep(1);
  }

  // Data entry stays Hebrew: when importing from an English source, keep the
  // Hebrew default texts/labels and take only the data (prices, qty, client info).
  function rowsWithHebrewLabels(rows) {
    return rows.map(r => { const d = DEFAULT_ROWS.find(x => x.id === r.id); return d ? { ...r, label: d.label, desc: d.desc } : r; });
  }

  // Import is the first screen (before type selection) — the caller sets the
  // adopted type; this adopts language, closes the import screen, and enters the
  // wizard at the first field step.
  // Phase 142 — opened from a shared draft ("שתף לפני שליחה"): load it and go straight to the preview.
  // (Phase 248: the same loader opens a saved draft — "המשך מהטיוטה".)
  const [savedDraft, removeSavedDraft, setSavedDraft] = useDocDraft(lead.id, 'contract');
  useEffect(() => { loadDraftState(review && review.state); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function loadDraftState(d) {
    if (!d || !d.fields) return;
    const type = d.contractType === 'package' || d.contractType === 'custom' ? d.contractType : 'regular';
    const dRows = Array.isArray(d.rows) ? d.rows : [];
    setFields(f => ({ ...f, ...d.fields }));
    if (dRows.length || type === 'regular') setRows(dRows);
    if (d.texts && Object.keys(d.texts).length) setContractTexts(d.texts);
    setContractType(type);
    if (d.language === 'en') { setLanguage('en'); translatedRef.current = true; } // its texts are already in English
    setLanguageSelected(true); setModeChosen(true); setImportDone(true);
    setStep(type === 'custom' ? 6 + 2 : type === 'package' ? PKG_FIELD_DEFS.length + 2 : ROW_START + dRows.length + 2);
  }
  const draftState = () => ({ fields, rows, texts: contractTexts, contractType, language });
  // Edits made on a shared draft are kept: whenever this window closes while the draft is still on
  // the preview and was not sent, the current state is saved back (a closed review answers 404 — ignored).
  const draftRef = useRef(null);
  draftRef.current = review && contractType !== null && isPreviewStep && !sent ? draftState() : null;
  useEffect(() => () => { if (review && draftRef.current) api.patch(`/leads/${lead.id}/doc-reviews/${review.id}`, { state: draftRef.current }).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 140: after an import the user still chooses — with the assistant (it starts from the
  // imported details and only asks what to change) or manually (the wizard, as before).
  const [importAsk, setImportAsk]       = useState(false);
  const [importSource, setImportSource] = useState(''); // 'contract' | 'offer'
  const [builderSeed, setBuilderSeed]   = useState(null); // { spec, label } handed to the builder after an import
  function beginImported(srcLang, source) {
    setModeChosen(true);
    if (srcLang === 'en' || srcLang === 'he') { setLanguage(srcLang); setLanguageSelected(true); }
    setImportDone(true);
    setImportSource(source || '');
    setImportAsk(true); // the wizard's first field (step 1) opens only after "ידנית"
    setStep(0);
  }
  // The imported document as a builder spec, so that applying the final spec onto the imported
  // state changes only what the conversation changed. Cost rows are stored before VAT.
  function seedFromImported() {
    const reg = contractType === 'regular', pkg = contractType === 'package';
    const row1 = rows.find(r => r.id === 1);
    const n = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
    return {
      imported: true, contractType, typeReason: '', typeConfirmed: true, historyCheck: 'no', historyDone: false,
      pricesInclVat: reg ? false : pkg ? fields.packageTotalIncl !== false : null,
      guests: n(reg ? fields.guests : fields.packageGuests) || null,
      perGuestPrice: reg ? (n(row1?.price) || null) : null,
      packagePrice: pkg ? (n(fields.packageTotal) || null) : null,
      extraGuestPrice: reg ? (n(fields.extraGuestPrice) || 0) : pkg ? (n(fields.packageExtraGuestPrice) || 0) : null,
      depositPercent: contractType === 'custom' ? null : n(fields.depositPercent),
      clientName: null, eventDate: null, startTime: null, endTime: null, chefMenu: fields.chefMenu || '', barMenu: fields.barMenu || '',
      serviceRows: reg ? rows.filter(r => r.id !== 1).map(r => (r.isPct ? { id: r.id, include: true } : { id: r.id, include: true, qty: r.qty, price: r.price })) : [],
      extraRows: [], includesAdd: [], includesRemove: [], eventAdd: [], costAdd: [], paymentAdd: [], cancellationAdd: [], obligationsAdd: [], standardRemove: [], includesHeader: null,
    };
  }

  function handleImportFromOffer() {
    const data = latestPriceOffer;
    if (!data) return;
    const f = data.fields || {};
    const srcEn = f.language === 'en';
    const srcPackage = data.offer_type === 'package';
    setContractType(srcPackage ? 'package' : 'regular');
    if (srcPackage) {
      setFields(prev => ({
        ...prev,
        clientName:             f.name                    || '',
        clientEmail:            f.email                   || '',
        clientPhone:            f.phone                   || '',
        startTime:              f.doorTime                || '',
        endTime:                f.endTime                 || '',
        packageGuests:          f.packageGuests          != null ? String(f.packageGuests)          : '',
        packageTotal:           f.packagePrice           != null ? String(f.packagePrice)           : '',
        packageExtraGuestPrice: f.packageExtraGuestPrice != null ? String(f.packageExtraGuestPrice) : '',
        packageTotalIncl:       f.withVat === false ? false : f.packagePriceIncl !== false,
        packageExtraIncl:       f.withVat === false ? false : f.packageExtraIncl !== false,
        chefMenu:               f.chefMenu               || '',
        barMenu:                f.barMenu                || '',
      }));
    } else {
      setFields(prev => ({
        ...prev,
        clientName:      f.name            || '',
        clientEmail:     f.email           || '',
        clientPhone:     f.phone           || '',
        startTime:       f.doorTime        || '',
        endTime:         f.endTime         || '',
        guests:          f.guests          != null ? String(f.guests)          : '',
        extraGuestPrice: f.extraGuestPrice != null ? String(f.extraGuestPrice) : '',
        chefMenu:        f.chefMenu        || '',
        barMenu:         f.barMenu         || '',
      }));
      if (data.rows?.length) setRows(srcEn ? rowsWithHebrewLabels(data.rows) : data.rows);
    }
    if (data.includes?.length && !srcEn) setContractTexts(t => ({ ...t, includes: data.includes }));
    beginImported(srcEn ? 'en' : 'he', 'offer');
  }

  function handleImportFromContract() {
    const data = latestContract;
    if (!data) return;
    const srcEn = data.language === 'en';
    const srcPackage = data.offerType === 'package' || data.offerType === 'custom'; // neither uses the cost rows
    setContractType(data.offerType === 'custom' ? 'custom' : srcPackage ? 'package' : 'regular');
    if (data.fields) setFields(prev => ({ ...prev, ...data.fields }));
    if (!srcPackage && data.rows?.length) setRows(srcEn ? rowsWithHebrewLabels(data.rows) : data.rows);
    if (data.texts && !srcEn) setContractTexts(data.texts);
    beginImported(srcEn ? 'en' : 'he', 'contract');
  }

  // Phase 225 — "המשך מחוזה אחרון בתצוגה מקדימה": the lead's last contract exactly as it was saved
  // (fields, cost rows, every edited text, type, language), opened straight on the preview with the
  // assistant — no import questions, no wizard steps. Sending from there creates a new contract.
  function continueFromLastContract() {
    const d = latestContract;
    if (!d || !d.fields) return;
    const type = d.offerType === 'package' || d.offerType === 'custom' ? d.offerType : 'regular';
    const dRows = Array.isArray(d.rows) ? d.rows : [];
    setFields(f => ({ ...f, ...d.fields }));
    if (dRows.length || type === 'regular') setRows(dRows);
    if (d.texts) setContractTexts(d.texts);
    setContractType(type);
    if (d.language === 'en') { setLanguage('en'); translatedRef.current = true; } // its texts are already in English
    setLanguageSelected(true); setModeChosen(true); setImportDone(true);
    setStep(type === 'custom' ? 6 + 2 : type === 'package' ? PKG_FIELD_DEFS.length + 2 : ROW_START + dRows.length + 2);
  }

  // Download the contract PDF without sending — the contract is still saved
  // in the system (record + PDF in lead files) so it can be imported later.
  async function handleDownload() {
    setSending('download');
    try {
      const calculated = isCustom || contractTexts.paymentStandardOff === true // no deposit / cheque lines in the document
        ? { subtotal: 0, vat: 0, total: 0, depositAmount: null, depositAmountVat: null, remainingBalance: null, cancellationDate } // no sums: nothing is auto-recorded on the lead after signing
        : { subtotal, vat, total, depositAmount, depositAmountVat, remainingBalance, cancellationDate };
      const res = await api.post(`/leads/${lead.id}/contracts`, {
        contract_data: { fields, rows, calculated, texts: contractTexts, offerType: contractType, language },
        download: true,
      }, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `חוזה - ${fields.clientName || lead.name || ''}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert('שגיאה בהורדת החוזה');
    } finally {
      setSending('');
    }
  }

  async function handleSend(channel) {
    setSending(channel);
    setContractSendStep(null);
    try {
      const calculated = isCustom || contractTexts.paymentStandardOff === true // no deposit / cheque lines in the document
        ? { subtotal: 0, vat: 0, total: 0, depositAmount: null, depositAmountVat: null, remainingBalance: null, cancellationDate } // no sums: nothing is auto-recorded on the lead after signing
        : { subtotal, vat, total, depositAmount, depositAmountVat, remainingBalance, cancellationDate };
      // Both channels may target several contact people. For email the first
      // address stays fields.clientEmail (it is printed on the contract) and the
      // rest ride in clientEmailExtra, so the signed copy goes back to all.
      const emailList = String(contractEmailTo || fields.clientEmail || '')
        .split(',').map(x => x.trim()).filter(Boolean);
      const sendFields = channel === 'email' && emailList.length
        ? { ...fields, clientEmail: emailList[0], clientEmailExtra: emailList.slice(1) }
        : fields;
      const { data } = await api.post(`/leads/${lead.id}/contracts`, {
        contract_data: { fields: sendFields, rows, calculated, texts: contractTexts, offerType: contractType, language },
        sent_via: channel === 'email' ? 'email' : 'whatsapp',
        whatsapp_phone: channel === 'email' ? null : waPhone,
      });
      const url = `${window.location.origin}/sign/${data.token}`;
      setSigningUrl(url);

      const msg = `שלום ${fields.clientName},\n\nמצורף קישור לחוזה לחתימה דיגיטלית:\n${url}\n\nבברכה, צוות שרביה`;
      if (channel === 'email') {
        const fd = new FormData();
        fd.append('to', emailList.join(', ') || fields.clientEmail);
        fd.append('subject', `חוזה לחתימה — ${fields.clientName} — שרביה`);
        fd.append('body', msg);
        const driveIds = [];
        for (const att of contractExtraFiles) {
          if (att.type === 'local') fd.append('files', att.file);
          else driveIds.push(att.fileId);
        }
        if (driveIds.length) fd.append('driveFileIds', JSON.stringify(driveIds));
        await api.post(`/leads/${lead.id}/email/send`, fd);
      } else {
        await api.post('/whatsapp/send', { leadId: lead.id, message: msg, phone: waPhone });
        for (let i = 0; i < contractExtraFiles.length; i++) {
          await new Promise(r => setTimeout(r, 2000));
          const att = contractExtraFiles[i];
          const fd = new FormData();
          fd.append('leadId', lead.id);
          fd.append('message', '');
          fd.append('phone', waPhone);
          if (att.type === 'local') fd.append('file', att.file);
          else fd.append('driveFileId', att.fileId);
          await api.post('/whatsapp/send-file', fd);
        }
      }
      const stageOrder = ['new','contacted','meeting_scheduled','meeting','offer_sent','negotiation','contract_sent','contract_signed','deposit','production','completed'];
      if (stageOrder.indexOf(lead.stage) < stageOrder.indexOf('contract_sent')) {
        await api.patch(`/leads/${lead.id}`, { stage: 'contract_sent' });
      }
      setSentChannel(channel);
      setSent(true);
      closeReviewOnSend(lead.id, 'contract'); // Phase 142: an open "review before sending" of this contract is done
    } catch (err) {
      alert('שגיאה בשליחה: ' + (err.response?.data?.error || err.message));
    } finally {
      setSending('');
    }
  }

  const cls = 'w-full rounded-xl px-3 py-3 text-sm border border-violet-200 focus:border-violet-400 focus:outline-none text-slate-700 bg-white';

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" dir="rtl"
      onClick={() => { if (window.confirm(DIRTY_MSG)) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>

        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none">✕</button>
          <h2 className="font-bold text-lg text-slate-800">חוזה לחתימה</h2>
        </div>

        {contractType !== null && (
          <div className="h-1 bg-slate-100 shrink-0">
            <div className="h-1 bg-violet-500 transition-all duration-300" style={{ width: `${progressPct}%` }} />
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5">

          {/* Language selection */}
          {importDone && contractType === null && !languageSelected && (
            <div className="flex flex-col items-center gap-4 py-8">
              <p className="font-bold text-slate-700 text-base">באיזו שפה להפיק את החוזה?</p>
              <button onClick={() => chooseLanguage('he')}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm text-white"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                עברית
              </button>
              <button onClick={() => chooseLanguage('en')}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm border-2 border-violet-400 text-violet-700 bg-white">
                English
              </button>
            </div>
          )}

          {/* Phase 114: with the assistant or manually (after the language) */}
          {importDone && contractType === null && languageSelected && !modeChosen && (
            <div className="flex flex-col items-center gap-4 py-8">
              <p className="font-bold text-slate-700 text-base">איך להכין את החוזה?</p>
              <button onClick={() => { setModeChosen(true); setBuilderOn(true); }}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm text-white"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                ✦ עם העוזר
                <span className="block text-xs font-semibold opacity-90 mt-0.5">מדביקים, כותבים או מקליטים מה סוכם, והעוזר שואל על החסר</span>
              </button>
              <button onClick={() => setModeChosen(true)}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm border-2 border-violet-400 text-violet-700 bg-white">
                ידנית
                <span className="block text-xs font-semibold text-slate-500 mt-0.5">שלב אחרי שלב, כמו עד עכשיו</span>
              </button>
            </div>
          )}

          {/* Phase 140: after an import — continue with the assistant or manually */}
          {importAsk && !builderOn && (
            <div className="flex flex-col items-center gap-4 py-8">
              <p className="font-bold text-slate-700 text-base">הפרטים יובאו. איך להמשיך?</p>
              <button onClick={() => { setBuilderSeed({ spec: seedFromImported(), label: importSource === 'offer' ? 'הצעת המחיר' : 'החוזה הקודם' }); setImportAsk(false); setBuilderOn(true); }}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm text-white"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                ✦ עם העוזר
                <span className="block text-xs font-semibold opacity-90 mt-0.5">העוזר מתחיל ממה שיובא, ואומרים לו רק מה לשנות או להוסיף</span>
              </button>
              <button onClick={() => { setImportAsk(false); setStep(1); }}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm border-2 border-violet-400 text-violet-700 bg-white">
                ידנית
                <span className="block text-xs font-semibold text-slate-500 mt-0.5">שלב אחרי שלב, כמו עד עכשיו</span>
              </button>
            </div>
          )}

          {/* Phase 114: build the contract in a conversation (Phase 140: also on top of an import) */}
          {builderOn && (contractType === null || builderSeed) && (
            <OfferBuilder lead={lead} language={language} endpoint="contracts/build" copy={CONTRACT_COPY} cardStart={!builderSeed} seed={builderSeed} initialText={builderSeed ? '' : builderText}
              template={{ rows, includes: contractTexts.includes, cancellation: contractTexts.cancellationItems, obligations: contractTexts.obligations, eventDate: fields.eventDate,
                hasConsideration: (contractTexts.costExtraLines || []).length + (contractTexts.paymentExtras || []).length > 0 }}
              onDone={applyBuilderSpec} onManual={() => { setBuilderOn(false); if (builderSeed) setStep(1); }} />
          )}

          {/* Type selection */}
          {importDone && contractType === null && languageSelected && modeChosen && !builderOn && (
            <div className="flex flex-col items-center gap-4 py-8">
              <p className="font-bold text-slate-700 text-base">בחר סוג חוזה</p>
              <button onClick={() => handleSelectType('regular')}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm text-white"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                חוזה רגיל
              </button>
              <button onClick={() => handleSelectType('package')}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm border-2 border-violet-400 text-violet-700 bg-white">
                חוזה חבילה
              </button>
              <button onClick={() => handleSelectType('custom')}
                className="w-full max-w-xs py-4 rounded-2xl font-black text-sm border-2 border-violet-400 text-violet-700 bg-white">
                הסכם מותאם
                <span className="block text-xs font-semibold text-slate-500 mt-0.5">בלי טבלת מחירים ומקדמה, התמורה והתשלום נכתבים כסעיפים</span>
              </button>
            </div>
          )}

          {/* Field steps */}
          {isFieldStep && currentDef && (
            <div className="space-y-4">
              <p className="text-base font-bold text-slate-700">{currentDef.label}</p>
              {currentDef.type === 'date' ? (
                <PickerDateInput value={fields[currentDef.key]} onChange={v => setField(currentDef.key, v)} className={cls} />
              ) : currentDef.type === 'time' ? (
                <PickerTimeInput value={fields[currentDef.key]} onChange={v => setField(currentDef.key, v)} className={cls} />
              ) : (currentDef.key === 'packageTotal' || currentDef.key === 'packageExtraGuestPrice') ? (
                (() => {
                  const inclKey = currentDef.key === 'packageTotal' ? 'packageTotalIncl' : 'packageExtraIncl';
                  const incl = fields[inclKey] !== false;
                  return (
                    <>
                      <input
                        type="number"
                        value={fields[currentDef.key] ?? ''}
                        onChange={e => setField(currentDef.key, numVal(e))}
                        className={cls}
                        autoFocus
                        onKeyDown={e => e.key === 'Enter' && setStep(s => s + 1)}
                      />
                      <VatToggle incl={incl} onChange={v => setField(inclKey, v)} amount={fields[currentDef.key]} cur={cur} mode="gross" />
                    </>
                  );
                })()
              ) : currentDef.key === 'extraGuestPrice' ? (
                <>
                  <input
                    type="number"
                    value={entryIncl ? String(toGross(fields.extraGuestPrice)) : (fields.extraGuestPrice ?? '')}
                    onChange={e => setField('extraGuestPrice', entryIncl ? String(toNet(numVal(e))) : numVal(e))}
                    className={cls}
                    autoFocus
                    onKeyDown={e => e.key === 'Enter' && setStep(s => s + 1)}
                  />
                  <VatToggle incl={entryIncl} onChange={setEntryIncl}
                    amount={entryIncl ? toGross(fields.extraGuestPrice) : fields.extraGuestPrice} cur={cur} />
                </>
              ) : (
                <input
                  type={currentDef.type}
                  value={fields[currentDef.key]}
                  onChange={e => setField(currentDef.key, currentDef.type === 'number' ? numVal(e) : e.target.value)}
                  className={cls}
                  autoFocus
                  onKeyDown={e => e.key === 'Enter' && setStep(s => s + 1)}
                />
              )}
            </div>
          )}

          {/* Import step — the FIRST screen, before language/type */}
          {isImportStep && (
            <div className="flex flex-col items-center gap-4 py-6">
              {loadingImport ? (
                <p className="text-slate-500 text-sm">טוען...</p>
              ) : (
                <div className="text-center w-full max-w-xs">
                  <DraftBanner draft={savedDraft} onContinue={() => loadDraftState(savedDraft.state)} onDelete={removeSavedDraft} />
                  <p className="font-bold text-slate-700 mb-1">לייבא פרטים ממסמך קודם?</p>
                  <p className="text-xs text-slate-400 mb-5">פרטי לקוח, תאריך, שעות, תפריטים ועלויות ימולאו אוטומטית — הסוג (רגיל/חבילה) יילקח מהמסמך שממנו מייבאים</p>
                  <div className="flex flex-col gap-3">
                    {latestContract?.fields && (
                      <button onClick={continueFromLastContract}
                        className="w-full py-3 rounded-xl font-black text-sm border-2 border-violet-500 text-violet-700 bg-violet-50 hover:bg-violet-100">
                        המשך מחוזה אחרון בתצוגה מקדימה
                      </button>
                    )}
                    <button onClick={handleImportFromContract} disabled={!latestContract}
                      className="w-full py-3 rounded-xl font-bold text-sm text-white disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                      ייבא מחוזה אחרון
                    </button>
                    <button onClick={handleImportFromOffer} disabled={!latestPriceOffer}
                      className="w-full py-3 rounded-xl font-bold text-sm text-white disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ background: 'linear-gradient(135deg, #06b6d4, #3b82f6)' }}>
                      ייבא מהצעת מחיר
                    </button>
                    {!latestContract && !latestPriceOffer && (
                      <p className="text-xs text-slate-400">אין מסמך קודם לליד זה לייבא ממנו</p>
                    )}
                    <button onClick={() => setImportDone(true)}
                      className="w-full py-3 rounded-xl font-bold text-sm border border-slate-200 text-slate-600 mt-1">
                      צור חדש
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Row step */}
          {isRowStep && currentRow && (
            <div className="space-y-3">
              <p className="font-bold text-slate-700">{currentRow.label}</p>
              {currentRow.desc && <p className="text-xs text-slate-400">{currentRow.desc}</p>}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-500 mb-1 block">כמות</label>
                  <input type="number" min="0" value={currentRow.qty}
                    onChange={e => setRows(rs => rs.map(r => r.id === currentRow.id ? { ...r, qty: Number(numVal(e)) } : r))}
                    className={cls} autoFocus
                    onKeyDown={e => e.key === 'Enter' && setStep(s => s + 1)} />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 mb-1 block">מחיר ליחידה (ש"ח)</label>
                  <input type="number" min="0"
                    value={entryIncl ? String(toGross(currentRow.price)) : currentRow.price}
                    onChange={e => { const v = numVal(e); const p = entryIncl ? toNet(v) : Number(v); setRows(rs => rs.map(r => r.id === currentRow.id ? { ...r, price: p } : r)); }}
                    className={cls}
                    onKeyDown={e => e.key === 'Enter' && setStep(s => s + 1)} />
                </div>
              </div>
              {!currentRow.isPct && (
                <VatToggle incl={entryIncl} onChange={setEntryIncl}
                  amount={entryIncl ? toGross(currentRow.price) : currentRow.price} cur={cur} />
              )}
            </div>
          )}

          {/* Add row step */}
          {isAddRowStep && (
            <div className="space-y-3">
              <p className="font-bold text-slate-700">הוסף שורת תמחור (אופציונלי)</p>
              <input placeholder="שם פריט" value={newRow.label} onChange={e => setNewRow(r => ({ ...r, label: e.target.value }))} className={cls} />
              <input placeholder="תיאור (אופציונלי)" value={newRow.desc} onChange={e => setNewRow(r => ({ ...r, desc: e.target.value }))} className={cls} />
              <div className="flex gap-1 p-1 rounded-xl bg-slate-100">
                <button onClick={() => setNewRow(r => ({ ...r, isPct: false }))}
                  className={`flex-1 py-1.5 rounded-lg font-bold text-xs transition ${!newRow.isPct ? 'bg-violet-600 text-white' : 'text-slate-500 hover:text-slate-700'}`}>
                  מחיר בש"ח
                </button>
                <button onClick={() => setNewRow(r => ({ ...r, isPct: true }))}
                  className={`flex-1 py-1.5 rounded-lg font-bold text-xs transition ${newRow.isPct ? 'bg-violet-600 text-white' : 'text-slate-500 hover:text-slate-700'}`}>
                  מחיר באחוזים
                </button>
              </div>
              {newRow.isPct ? (
                <input type="number" placeholder="אחוזים %" min="0" value={newRow.pct} onChange={e => setNewRow(r => ({ ...r, pct: Number(numVal(e)) }))} className={cls} />
              ) : (
                <>
                <div className="grid grid-cols-2 gap-3">
                  <input type="number" placeholder="כמות" min="0" value={newRow.qty} onChange={e => setNewRow(r => ({ ...r, qty: Number(numVal(e)) }))} className={cls} />
                  <input type="number" placeholder="מחיר" min="0" value={newRow.price} onChange={e => setNewRow(r => ({ ...r, price: Number(numVal(e)) }))} className={cls} />
                </div>
                <VatToggle incl={newRow.inclVat} onChange={v => setNewRow(r => ({ ...r, inclVat: v }))} amount={newRow.price} cur={cur} />
                </>
              )}
              {newRow.label.trim() && (
                <button type="button" onClick={() => {
                  setRows(rs => [...rs, newRow.isPct
                    ? { label: newRow.label, desc: newRow.desc, isPct: true, pct: Number(newRow.pct) || 0, qty: 0, price: 0, id: Date.now() }
                    : { label: newRow.label, desc: newRow.desc, isPct: false, qty: Number(newRow.qty) || 0, price: newRow.inclVat ? toNet(newRow.price) : (Number(newRow.price) || 0), id: Date.now() }]);
                  setNewRow({ label: '', desc: '', qty: 1, price: 0, isPct: false, pct: 0, inclVat: false });
                  setStep(s => s + 1);
                }} className="text-sm font-bold text-violet-600 underline">+ הוסף שורה</button>
              )}
            </div>
          )}

          {/* Regular contract: includes editing step */}
          {isRegIncludesStep && (
            <div className="space-y-3">
              <p className="font-bold text-slate-700">המחיר כולל בתוכו:</p>
              <ul className="space-y-1.5">
                {contractTexts.includes.map((item, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 text-sm bg-slate-50 rounded-lg px-3 py-1.5">
                    <span className="flex-1">{item}</span>
                    <button type="button" onClick={() => setContractTexts(t => ({
                      ...t, includes: t.includes.filter((_, j) => j !== i)
                    }))} className="text-red-400 hover:text-red-600 text-xs font-bold">הסר</button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2 pt-1">
                <input
                  value={newInclude}
                  onChange={e => setNewInclude(e.target.value)}
                  placeholder="הוסף פריט (למשל: די ג'יי)"
                  className={cls}
                  onKeyDown={e => { if (e.key === 'Enter' && newInclude.trim()) { setContractTexts(t => ({ ...t, includes: [...t.includes, newInclude.trim()] })); setNewInclude(''); } }}
                />
                <button type="button" onClick={() => {
                  if (!newInclude.trim()) return;
                  setContractTexts(t => ({ ...t, includes: [...t.includes, newInclude.trim()] }));
                  setNewInclude('');
                }} className="px-4 py-2 rounded-xl bg-violet-100 text-violet-700 text-sm font-bold whitespace-nowrap">הוסף</button>
              </div>
            </div>
          )}

          {/* Package includes editing step */}
          {isPkgIncludesStep && (
            <div className="space-y-3">
              <p className="font-bold text-slate-700">המחיר כולל בתוכו:</p>
              <ul className="space-y-1.5">
                {contractTexts.includes.map((item, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 text-sm bg-slate-50 rounded-lg px-3 py-1.5">
                    <span className="flex-1">{item}</span>
                    <button type="button" onClick={() => setContractTexts(t => ({
                      ...t, includes: t.includes.filter((_, j) => j !== i)
                    }))} className="text-red-400 hover:text-red-600 text-xs font-bold">הסר</button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2 pt-1">
                <input
                  value={newInclude}
                  onChange={e => setNewInclude(e.target.value)}
                  placeholder="הוסף פריט (למשל: די ג'יי)"
                  className={cls}
                  onKeyDown={e => { if (e.key === 'Enter' && newInclude.trim()) { setContractTexts(t => ({ ...t, includes: [...t.includes, newInclude.trim()] })); setNewInclude(''); } }}
                />
                <button type="button" onClick={() => {
                  if (!newInclude.trim()) return;
                  setContractTexts(t => ({ ...t, includes: [...t.includes, newInclude.trim()] }));
                  setNewInclude('');
                }} className="px-4 py-2 rounded-xl bg-violet-100 text-violet-700 text-sm font-bold whitespace-nowrap">הוסף</button>
              </div>
            </div>
          )}

          {/* Preview step — full editable contract document */}
          {isPreviewStep && !sent && (
            <div>
              <ReviewNote review={review} />
              {builderSummary && (
                <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-slate-700 flex items-start gap-2">
                  <div className="flex-1 min-w-0"><p className="font-black text-amber-700 text-xs">בדוק לפני שליחה — כך מילא העוזר</p><p className="wrap-anywhere">{builderSummary}</p></div>
                  <button type="button" onClick={() => setBuilderSummary('')} className="text-amber-600 font-bold text-sm shrink-0" aria-label="סגור">✕</button>
                </div>
              )}
              <p className="text-xs text-slate-400 text-center mb-3">לחץ על כל טקסט לעריכה</p>
              {translating && <p className="text-xs text-amber-600 text-center mb-2 font-bold">ממיר לאנגלית…</p>}
              <div dir={docDir} style={{ fontFamily: 'Arial, sans-serif', fontSize: '10pt', color: '#222', background: '#fff', padding: '10px', lineHeight: 1.8, maxWidth: '100%', overflowWrap: 'anywhere' }}>

                <div style={{ textAlign: 'center', marginBottom: 8 }}>
                  <img src="/logo.jpg" alt="" style={{ height: 60, objectFit: 'contain' }} />
                </div>

                <h2 style={{ textAlign: 'center', fontSize: '14pt', fontWeight: 'bold', marginBottom: 8 }}>
                  <EditableCell value={contractTexts.title} onChange={v => setTxt('title', v)} />
                </h2>

                <p>{CL.signedOnPre}___{CL.signedOnMid}{fields.eventDate ? new Date(fields.eventDate + 'T12:00:00').toLocaleDateString(en ? 'en-GB' : 'he-IL') : '___'}</p>
                <p>{mark(CL.between)} ___ &nbsp;&nbsp;&nbsp; {mark(CL.idL)} ___</p>
                <p style={{ textAlign: en ? 'right' : 'left' }}>{CL.firstParty}</p>
                <p>{CL.andBetween}</p>
                <p>{CL.vendorName}</p>
                <p>{CL.vendorAddr}</p>
                <p style={{ textAlign: en ? 'right' : 'left', marginBottom: 8 }}>{CL.secondParty}</p>

                <p><EditableCell value={contractTexts.whereas1} onChange={v => setTxt('whereas1', v)} multiline /></p>
                <p><EditableCell value={contractTexts.whereas2} onChange={v => setTxt('whereas2', v)} multiline /></p>
                <p style={{ marginBottom: 8 }}><EditableCell value={contractTexts.therefore} onChange={v => setTxt('therefore', v)} /></p>
                <p style={{ marginBottom: 10 }}><EditableCell value={contractTexts.preamble} onChange={v => setTxt('preamble', v)} multiline /></p>

                <h3 style={{ fontWeight: 'bold', marginTop: 8 }}>1. {CL.eventH}</h3>
                <p>{CL.eventDateL} <EditableCell value={fields.eventDate ? new Date(fields.eventDate + 'T12:00:00').toLocaleDateString(en ? 'en-GB' : 'he-IL') : ''} onChange={v => setField('eventDate', v)} /></p>
                <p>{CL.venueL}</p>
                <p>{CL.startL} <EditableCell value={fields.startTime} onChange={v => setField('startTime', v)} /></p>
                <p>{CL.endL} <EditableCell value={fields.endTime} onChange={v => setField('endTime', v)} /></p>
                {contractTexts.eventExtraLines.map((line, i) => (
                  <p key={i} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <EditableCell value={line} onChange={v => setEventLine(i, v)} multiline />
                    <button type="button" data-html2canvas-ignore="true" onClick={() => removeEventLine(i)}
                      style={{ color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer', fontSize: '9pt' }}>✕</button>
                  </p>
                ))}
                <div data-html2canvas-ignore="true" style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                  <input value={newEventLine} onChange={e => setNewEventLine(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addEventLine()}
                    placeholder="הוסף שורה לפרטי האירוע..."
                    style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt', direction: 'rtl' }} />
                  <button type="button" onClick={addEventLine} disabled={!newEventLine.trim()}
                    style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newEventLine.trim() ? 1 : 0.4 }}>+ הוסף</button>
                </div>

                <h3 style={{ fontWeight: 'bold', marginTop: 10, marginBottom: 4 }}>2. {CL.costsH}</h3>

                {isCustom ? null : isPackage ? (
                  <div style={{ marginBottom: 8 }}>
                    <p><EditableCell value={contractTexts.packageCostLine || ''} onChange={v => setTxt('packageCostLine', v)} multiline /></p>
                    {(contractTexts.packageExtraLine || '').trim() && (
                      <p><EditableCell value={contractTexts.packageExtraLine} onChange={v => setTxt('packageExtraLine', v)} multiline /></p>
                    )}
                  </div>
                ) : (
                  <>
                <table className="crm-doc-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                  <thead>
                    <tr style={{ background: '#f5f5f5' }}>
                      {[CL.thItem, CL.thDesc, CL.thQty, CL.thPrice, CL.thTotal].map(h => (
                        <th key={h} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>{h}</th>
                      ))}
                      <th style={{ border: '1px solid #ccc', padding: '4px 6px', width: 20 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr key={row.id}>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px' }}>
                          <EditableCell value={row.label} onChange={v => setRows(rs => rs.map(r => r.id === row.id ? { ...r, label: v } : r))} />
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px', fontSize: '8pt', color: '#555' }}>
                          <EditableCell value={row.desc || ''} onChange={v => setRows(rs => rs.map(r => r.id === row.id ? { ...r, desc: v } : r))} />
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>
                          {row.isPct ? '-' : <EditableCell value={String(row.qty)} onChange={v => setRows(rs => rs.map(r => r.id === row.id ? { ...r, qty: parseFloat(v) || 0 } : r))} />}
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>
                          {row.isPct
                            ? `${row.pct || 0}%`
                            : <><EditableCell value={String(row.price)} onChange={v => setRows(rs => rs.map(r => r.id === row.id ? { ...r, price: parseFloat(v) || 0 } : r))} />{' ' + cur}</>}
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>
                          {cGetRowTotal(row).toLocaleString()}{' ' + cur}
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '2px', textAlign: 'center' }}>
                          <button type="button" onClick={() => { setRows(rs => rs.filter((_, idx) => idx !== i)); setStep(s => s - 1); }}
                            style={{ color: '#ef4444', fontWeight: 'bold', background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px' }}>✕</button>
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={4} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'right', fontWeight: 'bold' }}>{mark(CL.subtotal)}</td>
                      <td colSpan={2} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center', fontWeight: 'bold' }}>{subtotal.toLocaleString()} {cur}</td>
                    </tr>
                    <tr>
                      <td colSpan={4} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'right' }}>{mark(CL.vat)}</td>
                      <td colSpan={2} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>{vat.toLocaleString()} {cur}</td>
                    </tr>
                    <tr style={{ fontWeight: 'bold' }}>
                      <td colSpan={4} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'right' }}>{mark(CL.total)}</td>
                      <td colSpan={2} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>{total.toLocaleString()} {cur}</td>
                    </tr>
                  </tbody>
                </table>

                <p style={{ marginTop: 8 }}>
                  {CL.minGuestsPre}<EditableCell value={String(fields.guests || '')} onChange={v => setField('guests', v)} />{CL.minGuestsSuf}
                </p>
                {fields.extraGuestPrice && Number(fields.extraGuestPrice) > 0 && (
                  <p>
                    <EditableCell value={contractTexts.extraGuestPre} onChange={v => setTxt('extraGuestPre', v)} />{' '}
                    {fields.guests}{' '}
                    <EditableCell value={contractTexts.extraGuestMid} onChange={v => setTxt('extraGuestMid', v)} />{' '}
                    <EditableCell value={Number(fields.extraGuestPrice).toLocaleString()} onChange={v => setField('extraGuestPrice', v.replace(/,/g, ''))} />{' ' + cur + ' '}
                    <EditableCell value={contractTexts.extraGuestSuffix} onChange={v => setTxt('extraGuestSuffix', v)} />
                  </p>
                )}
                  </>
                )}
                {contractTexts.costExtraLines.map((line, i) => (
                  <p key={i} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <EditableCell value={line} onChange={v => setCostLine(i, v)} multiline />
                    <button type="button" data-html2canvas-ignore="true" onClick={() => removeCostLine(i)}
                      style={{ color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer', fontSize: '9pt' }}>✕</button>
                  </p>
                ))}
                <div data-html2canvas-ignore="true" style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                  <input value={newCostLine} onChange={e => setNewCostLine(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addCostLine()}
                    placeholder="הוסף שורה לעלויות..."
                    style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt', direction: 'rtl' }} />
                  <button type="button" onClick={addCostLine} disabled={!newCostLine.trim()}
                    style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newCostLine.trim() ? 1 : 0.4 }}>+ הוסף</button>
                </div>

                <h3 style={{ fontWeight: 'bold', marginTop: 10, marginBottom: 4 }}>
                  3. <EditableCell value={contractTexts.includesHeader} onChange={v => setTxt('includesHeader', v)} />
                </h3>
                <ul style={{ paddingRight: 16, lineHeight: 1.8 }}>
                  {(() => {
                    // Anchor the popup menu texts to their bullet by content, not position —
                    // the list is editable and may be imported from a price offer.
                    const chefIdx = contractTexts.includes.findIndex(x => /תפריט שף|chef menu/i.test(x || ''));
                    const barIdx  = contractTexts.includes.findIndex(x => /תפריט בר|bar menu/i.test(x || ''));
                    return contractTexts.includes.map((item, i) => (
                    <li key={i}>
                      {`3.${i + 1} `}
                      {i === chefIdx ? (
                        <><EditableCell value={item} onChange={v => setInc(i, v)} />{fields.chefMenu && !item.includes(fields.chefMenu) ? <>{' '}<EditableCell value={fields.chefMenu} onChange={v => setField('chefMenu', v)} /></> : null}</>
                      ) : i === barIdx ? (
                        <><EditableCell value={item} onChange={v => setInc(i, v)} />{fields.barMenu && !item.includes(fields.barMenu) ? <>{' '}<EditableCell value={fields.barMenu} onChange={v => setField('barMenu', v)} /></> : null}</>
                      ) : (
                        <EditableCell value={item} onChange={v => setInc(i, v)} multiline />
                      )}
                    </li>
                    ));
                  })()}
                </ul>
                <div data-html2canvas-ignore="true" style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                  <input value={newInclude} onChange={e => setNewInclude(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addContractInclude()}
                    placeholder="הוסף פריט..."
                    style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt', direction: 'rtl' }} />
                  <button onClick={addContractInclude} disabled={!newInclude.trim()}
                    style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newInclude.trim() ? 1 : 0.4 }}>
                    + הוסף
                  </button>
                </div>

                <h3 style={{ fontWeight: 'bold', marginTop: 10, marginBottom: 4 }}>
                  4. <EditableCell value={contractTexts.paymentHeader} onChange={v => setTxt('paymentHeader', v)} />
                </h3>
                {!isCustom && contractTexts.paymentStandardOff === true && (
                  <p data-html2canvas-ignore="true" style={{ fontSize: '8.5pt', color: '#92400e', background: '#fffbeb', border: '1px dashed #fcd34d', borderRadius: 6, padding: '2px 8px', display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ flex: 1 }}>שורות התשלום הרגילות (מקדמה, המחאות) הוסרו מהחוזה הזה.</span>
                    <button type="button" onClick={() => setContractTexts(t => ({ ...t, paymentStandardOff: false }))}
                      style={{ border: 'none', background: 'none', color: '#6d28d9', fontWeight: 'bold', cursor: 'pointer', textDecoration: 'underline' }}>החזר אותן</button>
                  </p>
                )}
                {!isCustom && contractTexts.paymentStandardOff !== true && (<>
                <p>
                  <EditableCell value={contractTexts.depositLine} onChange={v => setTxt('depositLine', v)} multiline />{' '}
                  <strong>
                    <EditableCell value={contractTexts.depositAmtLabel ?? `${fmtNum(depositAmount)} ש"ח`} onChange={v => setTxt('depositAmtLabel', v)} />{' '}
                    <EditableCell value={contractTexts.depositPctLabel ?? `(${fields.depositPercent}%)`} onChange={v => setTxt('depositPctLabel', v)} />
                  </strong>{' '}
                  <EditableCell value={contractTexts.depositSuffix} onChange={v => setTxt('depositSuffix', v)} />{' '}
                  <strong>
                    <EditableCell value={contractTexts.depositAmtVatLabel ?? `${fmtNum(depositAmountVat)} ש"ח`} onChange={v => setTxt('depositAmtVatLabel', v)} />
                  </strong>
                </p>
                <p><EditableCell value={contractTexts.finalSettlementIntro} onChange={v => setTxt('finalSettlementIntro', v)} multiline /></p>
                <p>
                  <EditableCell value={contractTexts.securityCheckPre} onChange={v => setTxt('securityCheckPre', v)} />{' '}
                  <strong>
                    <EditableCell value={contractTexts.remainderAmtLabel ?? `${fmtNum(remainingBalance)} ${cur}`} onChange={v => setTxt('remainderAmtLabel', v)} />
                  </strong>{' '}
                  <EditableCell value={contractTexts.securityCheckSuf} onChange={v => setTxt('securityCheckSuf', v)} multiline />
                </p>
                <p>
                  <EditableCell value={contractTexts.reserveCheckPre} onChange={v => setTxt('reserveCheckPre', v)} />{' '}
                  <strong>
                    <EditableCell value={contractTexts.reserveAmtLabel ?? `${fmtNum(Math.round(total * 0.1))} ${cur}`} onChange={v => setTxt('reserveAmtLabel', v)} />
                  </strong>{' '}
                  <EditableCell value={contractTexts.reserveCheckSuf} onChange={v => setTxt('reserveCheckSuf', v)} multiline />
                </p>
                <p><EditableCell value={contractTexts.checksUsageNote} onChange={v => setTxt('checksUsageNote', v)} multiline /></p>
                <p><EditableCell value={contractTexts.paymentNote} onChange={v => setTxt('paymentNote', v)} multiline /></p>
                </>)}
                {(contractTexts.paymentExtras || []).map((line, i) => (
                  <p key={i}><EditableCell value={line} onChange={v => setContractTexts(t => ({ ...t, paymentExtras: t.paymentExtras.map((x, j) => j === i ? v : x) }))} multiline /></p>
                ))}
                <div data-html2canvas-ignore="true" style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                  <input value={newPaymentExtra} onChange={e => setNewPaymentExtra(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addPaymentExtra()}
                    placeholder="הוסף שורה..."
                    style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt', direction: 'rtl' }} />
                  <button onClick={addPaymentExtra} disabled={!newPaymentExtra.trim()}
                    style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newPaymentExtra.trim() ? 1 : 0.4 }}>
                    + הוסף
                  </button>
                </div>

                <h3 style={{ fontWeight: 'bold', marginTop: 10, marginBottom: 4 }}>
                  5. <EditableCell value={contractTexts.cancellationHeader} onChange={v => setTxt('cancellationHeader', v)} />
                </h3>
                <ul style={{ paddingRight: 16, lineHeight: 1.8 }}>
                  {contractTexts.cancellationItems.map((item, i) => (
                    <li key={i}>
                      {`5.${i + 1} `}
                      <EditableCell value={item} onChange={v => setCancelItem(i, v)} multiline />
                      {i === 0 && (cancellationDate || contractTexts.cancellationDateLabel) && !textHasDate(item, contractTexts.cancellationDateLabel ?? cancellationDate) ? (
                        <strong> <EditableCell value={contractTexts.cancellationDateLabel ?? cancellationDate} onChange={v => setTxt('cancellationDateLabel', v)} /></strong>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div data-html2canvas-ignore="true" style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                  <input value={newCancellation} onChange={e => setNewCancellation(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addCancellationItem()}
                    placeholder="הוסף שורה..."
                    style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt', direction: 'rtl' }} />
                  <button onClick={addCancellationItem} disabled={!newCancellation.trim()}
                    style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newCancellation.trim() ? 1 : 0.4 }}>
                    + הוסף
                  </button>
                </div>

                <h3 style={{ fontWeight: 'bold', marginTop: 10, marginBottom: 4 }}>
                  6. <EditableCell value={contractTexts.obligationsHeader} onChange={v => setTxt('obligationsHeader', v)} />
                </h3>
                <ul style={{ paddingRight: 16, lineHeight: 1.8 }}>
                  {contractTexts.obligations.map((item, i) => (
                    <li key={i}>{`6.${i + 1} `}<EditableCell value={item} onChange={v => setObligation(i, v)} multiline /></li>
                  ))}
                </ul>
                <div data-html2canvas-ignore="true" style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                  <input value={newObligation} onChange={e => setNewObligation(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addObligationItem()}
                    placeholder="הוסף שורה..."
                    style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt', direction: 'rtl' }} />
                  <button onClick={addObligationItem} disabled={!newObligation.trim()}
                    style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newObligation.trim() ? 1 : 0.4 }}>
                    + הוסף
                  </button>
                </div>

                {contractTexts.legalParagraphs.map((para, i) => (
                  <p key={i} style={{ marginTop: 6 }}>
                    <EditableCell value={para} onChange={v => setLegalPara(i, v)} multiline />
                  </p>
                ))}

                <p style={{ marginTop: 12, fontWeight: 'bold' }}>{CL.signConfirm}</p>
                <p>{CL.ordererNameL} ___</p>
                <table style={{ width: '100%', marginTop: 16 }}>
                  <tbody><tr>
                    <td style={{ width: '50%', textAlign: 'center', paddingTop: 8 }}>
                      <div style={{ borderTop: '1px solid #333', paddingTop: 4 }}>{CL.ordererSig}</div>
                    </td>
                    <td style={{ width: '50%', textAlign: 'center', paddingTop: 8 }}>
                      <div style={{ borderTop: '1px solid #333', paddingTop: 4 }}>{CL.vendorSig}</div>
                    </td>
                  </tr></tbody>
                </table>
              </div>
            </div>
          )}

          {/* Sent state */}
          {isPreviewStep && sent && (
            <div className="space-y-4 text-center">
              <p className="text-3xl">✅</p>
              <p className="font-bold text-slate-800">החוזה נשלח לחתימה!</p>
              <p className="text-xs text-slate-500">
                {sentChannel === 'email'
                  ? `נשלח לאימייל: ${(contractEmailTo || fields.clientEmail || '').split(',').join(', ')}`
                  : `נשלח ב-WhatsApp ל: ${(waPhone || fields.clientPhone || '').split(',').join(', ')}`}
              </p>
              <div className="bg-slate-50 rounded-xl p-3 text-xs text-slate-600 break-all">{signingUrl}</div>
              <button onClick={() => { navigator.clipboard.writeText(signingUrl); }}
                className="text-sm font-bold text-violet-600 underline">העתק קישור</button>
            </div>
          )}
        </div>

        {/* Footer */}
        {contractType !== null && !isImportStep && !importAsk && !builderOn && <div className="border-t border-slate-100 p-4 shrink-0">
          {/* Phase 89: contract assistant — proposes a change in chat, applies it only after approval */}
          <ContractAssistant
            leadId={lead.id}
            visible={isPreviewStep && !sent && !contractSendStep && !translating}
            getContract={() => ({
              fields, rows, texts: contractTexts, offerType: contractType, language,
              calculated: { subtotal, vat, total, depositAmount, depositAmountVat, remainingBalance, cancellationDate },
            })}
            onApply={next => {
              // rows added / removed by the assistant move the preview's step number with them
              if (!isPackage && next.rows.length !== rows.length) setStep(s => s + (next.rows.length - rows.length));
              setFields(next.fields); setRows(next.rows); setContractTexts(next.texts);
            }}
            reviewable
          />
          {/* Phase 142: hand the draft to another user before sending (or, for the reviewer, back to the author) */}
          {isPreviewStep && !sent && !contractSendStep && !translating && (
            <div className="mb-2"><ReviewActions leadId={lead.id} kind="contract" getState={draftState} review={review} onDone={onSaved} /></div>
          )}
          {/* Phase 248: keep the document as it is now and come back to it later */}
          {isPreviewStep && !sent && !contractSendStep && !translating && (
            <SaveDraftButton leadId={lead.id} kind="contract" getState={draftState} onSaved={d => setSavedDraft({ ...d, state: draftState() })} />
          )}
          {sent ? (
            <button onClick={() => { onSaved(); onClose(); }}
              className="w-full py-2.5 rounded-xl font-black text-sm text-white"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
              סגור
            </button>
          ) : contractSendStep ? (
            <div className="space-y-2">
              {contractSendStep === 'whatsapp' && allPhones?.length > 1 && (
                <ContactCheckList title="שלח לנייד:" options={allPhones} labels={allPhoneLabels}
                  value={waPhone} onChange={setWaPhone} />
              )}
              {contractSendStep === 'email' && allEmails?.length > 1 && (
                <ContactCheckList title="שלח לאימייל:" options={allEmails} labels={allEmailLabels}
                  value={contractEmailTo} onChange={setContractEmailTo} />
              )}
              <p className="text-sm font-bold text-slate-700">קבצים נוספים (אופציונלי)</p>
              <input ref={contractFileRef} type="file" className="hidden" onChange={e => { const f = e.target.files[0]; if (f) { setContractExtraFiles(a => [...a, { type: 'local', file: f }]); e.target.value = ''; } }} />
              <div className="flex gap-2">
                <button onClick={() => contractFileRef.current.click()}
                  className="flex-1 border-2 border-dashed rounded-xl py-2 text-xs font-semibold text-center transition border-slate-200 text-slate-400 hover:border-violet-300 hover:text-violet-600">
                  + מהמחשב
                </button>
                <button onClick={() => setContractDrivePicker(true)}
                  className="flex-1 border-2 border-dashed rounded-xl py-2 text-xs font-semibold text-center transition border-slate-200 text-slate-400 hover:border-violet-300 hover:text-violet-600">
                  מ-Google Drive
                </button>
              </div>
              {contractExtraFiles.length > 0 && (
                <div className="space-y-1">
                  {contractExtraFiles.map((att, i) => (
                    <div key={i} className="flex items-center justify-between bg-violet-50 border border-violet-200 rounded-lg px-2.5 py-1.5 text-xs">
                      <span className="truncate text-violet-800">📎 {att.type === 'local' ? att.file.name : att.name}</span>
                      <button onClick={() => setContractExtraFiles(a => a.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600 mr-1 shrink-0">&times;</button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <button onClick={() => { setContractSendStep(null); setContractExtraFiles([]); }} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-sm">ביטול</button>
                <button onClick={() => handleSend(contractSendStep)} disabled={!!sending}
                  className={`flex-1 py-2.5 rounded-xl font-black text-sm text-white disabled:opacity-50 ${contractSendStep === 'whatsapp' ? 'bg-green-600' : 'bg-sky-600'}`}>
                  {sending ? 'שולח...' : 'שלח'}
                </button>
              </div>
            </div>
          ) : isPreviewStep ? (
            <div className="flex gap-2">
              <button onClick={() => setStep(s => s - 1)}
                className="px-4 py-2.5 rounded-xl font-bold text-sm border border-slate-200 text-slate-600">
                חזור
              </button>
              <button onClick={() => { setContractExtraFiles([]); setContractSendStep('whatsapp'); }} disabled={!!sending || !fields.clientPhone}
                className="flex-1 py-2.5 rounded-xl font-black text-sm bg-green-600 text-white disabled:opacity-50">
                {sending === 'whatsapp' ? 'שולח...' : 'וואטסאפ'}
              </button>
              <button onClick={() => { setContractExtraFiles([]); setContractEmailTo(fields.clientEmail || allEmails?.[0] || ''); setContractSendStep('email'); }} disabled={!!sending || !fields.clientEmail}
                className="flex-1 py-2.5 rounded-xl font-black text-sm bg-sky-600 text-white disabled:opacity-50">
                {sending === 'email' ? 'שולח...' : 'אימייל'}
              </button>
              <button onClick={handleDownload} disabled={!!sending}
                className="flex-1 py-2.5 rounded-xl font-black text-sm border-2 border-violet-300 text-violet-700 hover:bg-violet-50 transition disabled:opacity-50">
                {sending === 'download' ? 'מוריד...' : 'הורדה'}
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button onClick={() => setStep(s => s + 1)}
                className="flex-1 py-2.5 rounded-xl font-black text-sm text-white"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                {isAddRowStep ? 'המשך ללא הוספה' : isRegIncludesStep ? 'המשך לתצוגה מקדימה' : 'הבא'}
              </button>
              {step > 0 && (
                <button onClick={() => setStep(s => s - 1)}
                  className="px-4 py-2.5 rounded-xl font-bold text-sm border border-slate-200 text-slate-600">
                  חזור
                </button>
              )}
            </div>
          )}
        </div>}
      </div>
      {contractDrivePicker && (
        <DriveFilePicker
          onSelect={files => setContractExtraFiles(a => [...a, ...files])}
          onClose={() => setContractDrivePicker(false)}
        />
      )}
    </div>
  );
}

// English defaults for the price offer (curated; editable in the preview).
const OFFER_TEXTS_EN = {
  title:          'Price Offer – Event at Sharabiya',
  arrival:        'Event entrance: via 3 Rabbi Pinchas Ben Yair St., Tel Aviv–Yafo',
  venueDescHeader: 'Venue details:',
  venueDescIntro:  'Our gallery is made up of several spaces',
  venueDescItems: [
    'Louis XVI hall: a stunning space with exposed stone walls, meticulously designed with antique furniture and a magical Jaffa atmosphere, suitable for any type of event.',
    'Louis XVII hall: an additional space with the same design character, equipped with upgraded sound systems for a dance floor. Also suitable for any type of event.',
    'Outdoor area: the outdoor area sits on the picturesque promenade of the Greek market. The area is fenced and private to the event guests. It allows seating, designed sofas and includes parasols, a music system and ventilation / heaters to suit winter and summer.',
  ],
  costsHeader:    'Costs:',
  tableHeaders:   ['Item', 'Description', 'Qty', 'Price', 'Total before VAT'],
  includesHeader: 'The price includes:',
  includes: [
    'Hall rental',
    'Setup crew',
    'Operations crew',
    'Chef menu',
    'Bar menu',
    'Security',
    'Cleaning crew',
    'Projector for wall projection (computer and HDMI cable not included)',
    'Stage and DJ booth setup',
    'Microphone',
    'Venue styling — knights’ tables with white tablecloths, decorative vases, alternative seating areas including sofas, high bar tables, low tables, antique wine barrels, luxurious rugs',
  ],
  extrasHeader:    'Add-ons (optional):',
  extras: [
    'DJ: 5,500 NIS excl. VAT',
    'Stills photographer + highlights: 5,500 NIS excl. VAT',
    'Alchemist cocktail bar (two hours at reception): 4,500 NIS excl. VAT',
    'Parking: 40 NIS per car (parking arrangement with "Hatzrot Yafo" lot, which closes at 24:00. If the event runs past 24:00, the host pays 100 NIS per additional hour to the lot attendant)',
  ],
  packageCostLines: [],
  minGuestsPrefix: 'This price offer is for an event with a minimum of',
  minGuestsSuffix: 'guests',
  payment:  'Payment terms: 30% deposit, balance due on the event day before the event begins.',
  validity: 'This offer is valid for 3 days.',
  closing:  'We look forward to seeing you, the Sharabiya team',
};
const OFFER_ROWS_EN = [
  { id: 1, label: 'Per-guest price', desc: 'Includes venue rental, catering menu, bar menu', qty: 0, price: 395 },
  { id: 2, label: 'Waiter service', desc: '', qty: 1, price: 500 },
  { id: 3, label: 'Bartender service', desc: '', qty: 1, price: 550 },
  { id: 4, label: 'Event manager / catering service', desc: '', qty: 1, price: 900 },
  { id: 5, label: 'Lighting & sound + operation throughout the event', desc: '', qty: 1, price: 0 },
];
// Document labels by language (editor chrome stays Hebrew for staff).
const OFFER_LABELS = {
  he: {
    to: 'לכבוד', email: 'מייל', phone: 'טלפון', eventDate: 'תאריך האירוע',
    doorTime: 'שעת פתיחת דלתות', endTime: 'שעת סיום האירוע',
    subtotal: 'סה"כ חייב במע"מ:', vat: 'מע"מ (18%):', total: 'סה"כ לתשלום:',
    notes: 'הערות: ', noVat: 'המחיר אינו כולל מע"מ',
    extraGuestPre: 'עלות כל אורח נוסף מעל ', extraGuestMid: ' אורחים הינה ', vatIncl: 'כולל מע"מ',
  },
  en: {
    to: 'To', email: 'Email', phone: 'Phone', eventDate: 'Event date',
    doorTime: 'Doors open', endTime: 'Event end',
    subtotal: 'Subtotal (before VAT):', vat: 'VAT (18%):', total: 'Total to pay:',
    notes: 'Notes: ', noVat: 'Price does not include VAT',
    extraGuestPre: 'Each additional guest above ', extraGuestMid: ' guests is ', vatIncl: 'incl. VAT',
  },
};

function PriceOfferModal({ lead, allEmails, allPhones, allPhoneLabels, allEmailLabels = {}, onClose, onSaved, review = null, builderText = '' }) {
  const FIELD_STEPS = 10;
  const FIELD_DEFS = [
    { key: 'name',      label: 'לכבוד',                type: 'text' },
    { key: 'email',     label: 'מייל',                  type: 'email' },
    { key: 'phone',     label: 'טלפון',                 type: 'tel' },
    { key: 'eventDate', label: 'תאריך האירוע',          type: 'text' },
    { key: 'doorTime',  label: 'שעת פתיחת דלתות',       type: 'time' },
    { key: 'endTime',   label: 'שעת סיום האירוע',        type: 'time' },
    { key: 'guests',    label: 'מספר אורחים (מינימום)', type: 'number' },
    { key: 'chefMenu',  label: 'תפריט שף',              type: 'text' },
    { key: 'barMenu',   label: 'תפריט בר',              type: 'text' },
    { key: 'notes',    label: 'הערות',               type: 'textarea' },
  ];

  const PACKAGE_FIELD_DEFS = [
    { key: 'name',      label: 'לכבוד',              type: 'text' },
    { key: 'email',     label: 'מייל',                type: 'email' },
    { key: 'phone',     label: 'טלפון',               type: 'tel' },
    { key: 'eventDate', label: 'תאריך האירוע',        type: 'text' },
    { key: 'doorTime',  label: 'שעת פתיחת דלתות',     type: 'time' },
    { key: 'endTime',   label: 'שעת סיום האירוע',      type: 'time' },
    { key: 'notes',     label: 'הערות',               type: 'textarea' },
  ];
  const PACKAGE_FIELD_STEPS = PACKAGE_FIELD_DEFS.length; // 7

  const [step, setStep]           = useState(0);
  const [offerType, setOfferType] = useState(''); // '' | 'regular' | 'package'
  const [editMode, setEditMode]   = useState(false);
  const [vatAnswered, setVatAnswered] = useState(false);
  const [withVat, setWithVat]         = useState(true);
  const [importDone, setImportDone]   = useState(false); // import is the first screen, before language/VAT/type
  const [loadingImport, setLoadingImport] = useState(true);
  const [latestContract,   setLatestContract]   = useState(undefined);
  const [latestPriceOffer, setLatestPriceOffer] = useState(undefined);
  const [language, setLanguage]             = useState('he'); // 'he' | 'en'
  const [languageSelected, setLanguageSelected] = useState(false);
  const [translating, setTranslating]       = useState(false);
  const translatedRef = useRef(false);
  const [fields, setFields]   = useState({
    name: lead.name || '', email: allEmails[0] || '', phone: lead.phone || '',
    eventDate: lead.event_date_text || '', doorTime: lead.event_time || '',
    endTime: lead.event_end_time || '', guests: lead.guest_count ? String(parseInt(lead.guest_count) || '') : '', // lower number of a range
    chefMenu: '', barMenu: '', notes: '', extraGuestPrice: '',
    packagePrice: '', packageGuests: '', packageExtraGuestPrice: '',
    packagePriceIncl: true, packageExtraIncl: true, // VAT basis of the typed package prices (only meaningful when withVat)
  });
  const [rows, setRows] = useState([
    { id: 1, label: 'מחיר אורח', desc: 'כולל שכירות המקום, תפריט קייטרינג, תפריט בר', qty: 0, price: 395 },
    { id: 2, label: 'שירות מלצרים', desc: '', qty: 1, price: 500 },
    { id: 3, label: 'שירות ברמנים', desc: '', qty: 1, price: 550 },
    { id: 4, label: 'מנהל אירוע / קייטרינג שירות', desc: '', qty: 1, price: 900 },
    { id: 5, label: 'תאורה והגברה + תפעול לאורך האירוע', desc: '', qty: 1, price: 0 },
  ]);
  const [newRow, setNewRow]         = useState({ label: '', desc: '', qty: 1, price: 0, isPct: false, pct: 0, inclVat: false });
  const [entryIncl, setEntryIncl]   = useState(false); // VAT basis for a price entry (default excl)
  useEffect(() => { setEntryIncl(false); }, [step]);

  // Fetch importable sources up front — the import screen is now the FIRST step,
  // before language/type. Latest contract is fetched without a type filter so we
  // can offer it regardless of the (not-yet-chosen) new contract's type.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [cRes, oRes] = await Promise.allSettled([
        api.get(`/leads/${lead.id}/contracts/latest`),
        api.get(`/leads/${lead.id}/price-offer/latest`),
      ]);
      if (!alive) return;
      setLatestContract(cRes.status === 'fulfilled' ? cRes.value.data : null);
      setLatestPriceOffer(oRes.status === 'fulfilled' ? oRes.value.data : null);
      setLoadingImport(false);
    })();
    return () => { alive = false; };
  }, [lead.id]);
  const [newInclude, setNewInclude] = useState('');
  const [newExtra, setNewExtra]     = useState('');
  const [newPkgLine, setNewPkgLine] = useState('');
  const [saving, setSaving]     = useState(false);
  const [sending, setSending]   = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailTo, setEmailTo]     = useState(allEmails[0] || '');
  const [emailSubject, setEmailSubject] = useState(`הצעת מחיר - ${lead.name} - שרביה`);
  const [emailBody, setEmailBody] = useState(`שלום ${lead.name},\nמצורפת הצעת המחיר שלנו לאירוע שלך.\nנשמח לראותכם, צוות שרביה.`);
  const [offerExtraFiles, setOfferExtraFiles] = useState([]);
  const [showWaExtraFiles, setShowWaExtraFiles] = useState(false);
  const [offerDrivePicker, setOfferDrivePicker] = useState(null); // 'wa' | 'email' | null
  const [waPhone, setWaPhone] = useState(allPhones?.[0] || lead?.phone || '');
  const offerFileRef = useRef(null);
  const previewRef = useRef(null);
  const [texts, setTexts] = useState({
    title:          'הצעת מחיר – אירוע בשרביה',
    arrival:        'כניסה לאירוע: דרך רחוב פנחס בן יאיר 3, תל אביב יפו',
    venueDescHeader: 'מפרט מקום:',
    venueDescIntro:  'הגלריה שלנו מורכבת מכמה מתחמים',
    venueDescItems: [
      'חלל לואי ה-16: חלל מהמם עם קירות אבן חשופים, מעוצב בקפדנות עם ריהוט עתיק באווירה יפואית קסומה, מתאים לכל סוג אירוע.',
      'חלל לואי ה-17: חלל נוסף באותו ניחוח עיצובי המאובזר במערכות סאונד משודרגות לקיום רחבת ריקודים. גם כן יכול לשמש לכל סוג אירוע.',
      'חלק חיצוני: החלק החיצוני יושב על המדרחוב הציורי בשוק היווני. האזור מתוחם ופרטי למשתתפי האירוע. מאפשר מקומות ישיבה, ספות מעוצבות וכולל שמשיות, מערכת מוזיקה ואיוורור / גופי חימום להתאמה לעונות החורף והקיץ.',
    ],
    costsHeader:    'עלויות:',
    tableHeaders:   ['שם הפריט', 'תיאור', 'כמות', 'מחיר', 'סה"כ לפני מע"מ'],
    includesHeader: 'המחיר כולל בתוכו:',
    includes: [
      'שכירות האולם',
      'צוות הקמה',
      'צוות תפעול',
      'תפריט שף',
      'תפריט בר',
      'אבטחה',
      'צוות נקיון',
      'מקרן להקרנה על מסך (לא כולל מחשב וכבל HDMI)',
      'במה והקמת עמדת די גיי',
      'מיקרופון',
      'עיצוב המקום - שולחנות אבירים עם מפות לבנות, כדי נוי דקורטיבים, פינות ישיבה אלטרנטיבות כולל ספות, שולחנות בר גבוהים, שולחנות נמוכים, חביות יין עתיקות, שטיחים מפוארים',
    ],
    extrasHeader:    'תוספות (אופציונלי):',
    extras: [
      'דיג׳יי: 5,500 ש"ח לא כולל מע"מ',
      'צלם סטילס + היילייטס: 5,500 ש"ח לא כולל מע"מ',
      'בר קוקטיילים של האלכימאי (לשעתיים בקבלת פנים): 4,500 ש"ח לא כולל מע"מ',
      'חניות: 40 ש"ח לרכב (יש הסדר חניה עם חניון "חצרות יפו". שעת סגירת החניון ב- 24:00. במידה והאירוע התארך לאחר השעה 24:00, על בעל האירוע לשלם 100 שקלים על כל שעה נוספת לשומר החניון)',
    ],
    packageCostLines: [],
    minGuestsPrefix: 'הצעת מחיר זו הינה עבור קיום אירוע עם מינימום',
    minGuestsSuffix: 'אורחים',
    payment:  'תנאי תשלום: מקדמה 30% והיתרה לתשלום ביום האירוע לפני תחילת האירוע.',
    validity: 'הצעה זו תקפה ל 3 ימים.',
    closing:  'נשמח לראותכם, צוות שרביה',
  });
  const setTxt = (k, v) => setTexts(t => ({ ...t, [k]: v }));
  const setInc = (i, v) => setTexts(t => ({ ...t, includes: t.includes.map((x, j) => j === i ? v : x) }));
  const setExt = (i, v) => setTexts(t => ({ ...t, extras: t.extras.map((x, j) => j === i ? v : x) }));
  const setTh  = (i, v) => setTexts(t => ({ ...t, tableHeaders: t.tableHeaders.map((x, j) => j === i ? v : x) }));
  const setVenueDesc = (i, v) => setTexts(t => ({ ...t, venueDescItems: t.venueDescItems.map((x, j) => j === i ? v : x) }));
  const setPkgLine   = (i, v) => setTexts(t => ({ ...t, packageCostLines: t.packageCostLines.map((x, j) => j === i ? v : x) }));

  // Sync מחיר אורח qty with guests count
  useEffect(() => {
    const g = parseInt(fields.guests) || 0;
    setRows(prev => prev.map(r => r.id === 1 ? { ...r, qty: g } : r));
  }, [fields.guests]);

  // Regular offer step constants
  const EXTRA_GUEST_STEP = FIELD_STEPS;
  const ADD_INCLUDE_STEP = FIELD_STEPS + 1;
  const ROW_START        = FIELD_STEPS + 2;
  const addRowStep  = ROW_START + rows.length;
  const previewStep = addRowStep + 1;

  // Package offer step constants
  const PKG_PRICE_STEP       = PACKAGE_FIELD_STEPS;
  const PKG_GUESTS_STEP      = PACKAGE_FIELD_STEPS + 1;
  const PKG_EXTRA_STEP       = PACKAGE_FIELD_STEPS + 2;
  const PKG_CHEF_STEP        = PACKAGE_FIELD_STEPS + 3;
  const PKG_BAR_STEP         = PACKAGE_FIELD_STEPS + 4;
  const PKG_ADD_INCLUDE_STEP = PACKAGE_FIELD_STEPS + 5;
  const PKG_PREVIEW_STEP     = PACKAGE_FIELD_STEPS + 6;

  const isFieldStep          = offerType !== '' && (offerType === 'regular' ? step < FIELD_STEPS : step < PACKAGE_FIELD_STEPS);
  const isExtraGuestStep     = offerType === 'regular' && step === EXTRA_GUEST_STEP;
  const isAddIncludeStep     = offerType === 'regular' && step === ADD_INCLUDE_STEP;
  const isRowStep            = offerType === 'regular' && step >= ROW_START && step < addRowStep;
  const isAddRowStep         = offerType === 'regular' && step === addRowStep;
  const isPkgPriceStep       = offerType === 'package' && step === PKG_PRICE_STEP;
  const isPkgGuestsStep      = offerType === 'package' && step === PKG_GUESTS_STEP;
  const isPkgExtraStep       = offerType === 'package' && step === PKG_EXTRA_STEP;
  const isPkgChefStep        = offerType === 'package' && step === PKG_CHEF_STEP;
  const isPkgBarStep         = offerType === 'package' && step === PKG_BAR_STEP;
  const isPkgAddIncludeStep  = offerType === 'package' && step === PKG_ADD_INCLUDE_STEP;
  const isPreviewStep        = offerType === 'regular' ? step === previewStep : step === PKG_PREVIEW_STEP;

  const fixedSubtotal = rows.filter(r => !r.isPct).reduce((s, r) => s + r.qty * r.price, 0);
  const getRowTotal   = (r) => r.isPct ? Math.round(fixedSubtotal * (r.pct || 0) / 100) : r.qty * r.price;
  const subtotal      = rows.reduce((s, r) => s + getRowTotal(r), 0);
  const vat           = withVat ? Math.round(subtotal * 0.18) : 0;
  const total         = subtotal + vat;

  const advance = () => { setEditMode(false); setStep(s => s + 1); };
  const back    = () => { setEditMode(false); setStep(s => Math.max(0, s - 1)); };

  // English/Hebrew document presentation helpers.
  const en  = language === 'en';
  const L    = OFFER_LABELS[en ? 'en' : 'he'];
  const cur  = en ? 'NIS' : 'ש"ח';
  const docDir = en ? 'ltr' : 'rtl';
  const money  = (n) => `${Number(n || 0).toLocaleString()} ${cur}`;
  const mark = (s) => en ? s : ('‫' + s + '‬'); // RTL-embed only in Hebrew

  // Data entry stays in Hebrew; English is applied only at the preview step.
  function chooseLanguage(lng) {
    setLanguage(lng);
    setLanguageSelected(true);
  }

  // Keep data entry in Hebrew: relabel imported rows back to the Hebrew defaults
  // (by id) when the source document was English.
  function offerRowsHe(srcRows) {
    const he = {
      1: { label: 'מחיר אורח', desc: 'כולל שכירות המקום, תפריט קייטרינג, תפריט בר' },
      2: { label: 'שירות מלצרים', desc: '' },
      3: { label: 'שירות ברמנים', desc: '' },
      4: { label: 'מנהל אירוע / קייטרינג שירות', desc: '' },
      5: { label: 'תאורה והגברה + תפעול לאורך האירוע', desc: '' },
    };
    return srcRows.map(r => he[r.id] ? { ...r, ...he[r.id] } : r);
  }

  // Import is the first screen (before language/VAT/type) — each import ADOPTS
  // the source's type, language and VAT, then enters the wizard at the first field.
  // Phase 142 — opened from a shared draft ("שתף לפני שליחה"): load it and go straight to the preview.
  // (Phase 248: the same loader opens a saved draft — "המשך מהטיוטה".)
  const [savedDraft, removeSavedDraft, setSavedDraft] = useDocDraft(lead.id, 'offer');
  useEffect(() => { loadDraftState(review && review.state); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function loadDraftState(d) {
    if (!d || !d.fields) return;
    const type = d.offerType === 'package' ? 'package' : 'regular';
    const dRows = Array.isArray(d.rows) ? d.rows : [];
    setFields(f => ({ ...f, ...d.fields }));
    setRows(dRows);
    if (d.texts && Object.keys(d.texts).length) setTexts(d.texts);
    if (d.language === 'en') { setLanguage('en'); translatedRef.current = true; } // its texts are already in English
    setLanguageSelected(true); setModeChosen(true);
    setWithVat(d.withVat !== false); setVatAnswered(true);
    setImportDone(true); setEditMode(false);
    setOfferType(type);
    setStep(type === 'package' ? PACKAGE_FIELD_STEPS + 6 : FIELD_STEPS + 2 + dRows.length + 1);
  }
  const draftState = () => ({ fields, rows, texts, offerType, language, withVat });
  // Edits made on a shared draft are kept: whenever this window closes on the preview, the current
  // state is saved back (a review that was closed by a send answers 404 — ignored).
  const draftRef = useRef(null);
  draftRef.current = review && offerType !== '' && isPreviewStep ? draftState() : null;
  useEffect(() => () => { if (review && draftRef.current) api.patch(`/leads/${lead.id}/doc-reviews/${review.id}`, { state: draftRef.current }).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 141: after an import the user still chooses — with the assistant (it starts from the
  // imported details and only asks what to change) or manually. The type is held in
  // `pendingType` until then, so the wizard's first field does not open under the question.
  const [importAsk, setImportAsk]     = useState(false);
  const [pendingType, setPendingType] = useState('');
  const [importSource, setImportSource] = useState(''); // 'contract' | 'offer'
  const [builderSeed, setBuilderSeed] = useState(null);  // { spec, label }
  function beginImported({ type, lang, vat, source }) {
    setModeChosen(true);
    setPendingType(type); setImportSource(source || '');
    setLanguage(lang); setLanguageSelected(true);
    setWithVat(vat); setVatAnswered(true);
    setImportDone(true);
    setImportAsk(true);
    setStep(0);
  }
  // The imported document as a builder spec (cost rows are stored before VAT), so applying the
  // final spec onto the imported state changes only what the conversation changed.
  function seedFromImported() {
    const reg = pendingType !== 'package';
    const row1 = rows.find(r => r.id === 1);
    const n = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
    return {
      imported: true, offerType: reg ? 'regular' : 'package',
      pricesInclVat: reg ? false : (withVat && fields.packagePriceIncl !== false),
      guests: n(reg ? fields.guests : fields.packageGuests) || null,
      perGuestPrice: reg ? (n(row1?.price) || null) : null,
      packagePrice: reg ? null : (n(fields.packagePrice) || null),
      extraGuestPrice: n(reg ? fields.extraGuestPrice : fields.packageExtraGuestPrice) || 0,
      name: null, eventDate: null, doorTime: null, endTime: null, chefMenu: fields.chefMenu || '', barMenu: fields.barMenu || '', notes: '',
      serviceRows: reg ? rows.filter(r => r.id !== 1).map(r => (r.isPct ? { id: r.id, include: true } : { id: r.id, include: true, qty: r.qty, price: r.price })) : [],
      extraRows: [], includesAdd: [], includesRemove: [], extraCostLines: [],
    };
  }

  function handleImportFromOffer() {
    const data = latestPriceOffer;
    if (!data) return;
    const f = data.fields || {};
    const srcEn = f.language === 'en';
    setFields(prev => ({
      ...prev,
      name: f.name || '', email: f.email || '', phone: f.phone || '',
      eventDate: f.eventDate || '', doorTime: f.doorTime || '', endTime: f.endTime || '',
      guests: f.guests != null ? String(f.guests) : '',
      chefMenu: f.chefMenu || '', barMenu: f.barMenu || '', notes: f.notes || '',
      extraGuestPrice: f.extraGuestPrice != null ? String(f.extraGuestPrice) : '',
      packagePrice: f.packagePrice != null ? String(f.packagePrice) : '',
      packageGuests: f.packageGuests != null ? String(f.packageGuests) : '',
      packageExtraGuestPrice: f.packageExtraGuestPrice != null ? String(f.packageExtraGuestPrice) : '',
      packagePriceIncl: f.packagePriceIncl !== false,
      packageExtraIncl: f.packageExtraIncl !== false,
    }));
    if (data.rows?.length) setRows(srcEn ? offerRowsHe(data.rows) : data.rows);
    if (data.includes?.length && !srcEn) setTexts(t => ({ ...t, includes: data.includes }));
    beginImported({ type: data.offer_type === 'package' ? 'package' : 'regular', lang: srcEn ? 'en' : 'he', vat: f.withVat !== false, source: 'offer' });
  }

  function handleImportFromContract() {
    const data = latestContract; // contract_data JSON: { fields, rows, texts, calculated, offerType, language }
    if (!data) return;
    const srcEn = data.language === 'en';
    const cf = data.fields || {};
    const srcPackage = data.offerType === 'package';
    // Contract field names differ from offer field names — map across.
    setFields(prev => ({
      ...prev,
      name: cf.clientName || '', email: cf.clientEmail || '', phone: cf.clientPhone || '',
      eventDate: cf.eventDate || prev.eventDate,
      doorTime: cf.startTime || '', endTime: cf.endTime || '',
      guests: cf.guests != null ? String(cf.guests) : '',
      chefMenu: cf.chefMenu || '', barMenu: cf.barMenu || '',
      extraGuestPrice: cf.extraGuestPrice != null ? String(cf.extraGuestPrice) : '',
      packagePrice: cf.packageTotal != null ? String(cf.packageTotal) : '',
      packageGuests: cf.packageGuests != null ? String(cf.packageGuests) : '',
      packageExtraGuestPrice: cf.packageExtraGuestPrice != null ? String(cf.packageExtraGuestPrice) : '',
      packagePriceIncl: cf.packageTotalIncl !== false,
      packageExtraIncl: cf.packageExtraIncl !== false,
    }));
    if (!srcPackage && data.rows?.length) setRows(srcEn ? offerRowsHe(data.rows) : data.rows);
    beginImported({ type: srcPackage ? 'package' : 'regular', lang: srcEn ? 'en' : 'he', vat: (data.calculated?.vat || 0) > 0, source: 'contract' });
  }

  // Phase 102: after the language question the user chooses "with the assistant" (the
  // conversational builder) or "manually" (the wizard: VAT → type → fields, as before).
  const [modeChosen, setModeChosen]         = useState(false);
  const [builderOn, setBuilderOn]           = useState(false);
  const [builderSummary, setBuilderSummary] = useState(''); // "check before sending" line in the preview
  function applyBuilderSpec(spec) {
    // English: fill the English template directly (the model already wrote its texts in English)
    // and skip the preview's Hebrew→English swap, which would replace the texts we just filled.
    const next = applyOfferSpec({ fields, rows, texts }, spec,
      en ? { texts: JSON.parse(JSON.stringify(OFFER_TEXTS_EN)), rows: OFFER_ROWS_EN } : null);
    if (en) {
      translatedRef.current = true;
      const d = next.fields.eventDate || '';
      if (d.trim() && !/^[\x00-\x7F]*$/.test(d)) {
        api.post('/ai/translate', { text: d, to: 'en' }).then(({ data }) => { if (data?.result) setFields(f => ({ ...f, eventDate: data.result })); }).catch(() => {});
      }
    }
    setFields(next.fields); setRows(next.rows); setTexts(next.texts);
    setOfferType(next.offerType);
    if (!builderSeed) setWithVat(true); // an imported document keeps its own VAT setting
    setVatAnswered(true);
    setImportDone(true);
    setEditMode(false);
    // jump straight to the preview step of that type (same numbering as the wizard)
    setStep(next.offerType === 'package' ? PACKAGE_FIELD_STEPS + 6 : FIELD_STEPS + 2 + next.rows.length + 1);
    setBuilderSummary(next.summary);
    setBuilderOn(false);
  }

  const isImportStep = !importDone; // the first screen, before language / mode / VAT / type

  // On reaching the English preview: swap boilerplate to the English defaults (keeping
  // row qty/price), and translate free-text inputs. Entry stays Hebrew throughout.
  useEffect(() => {
    if (!isPreviewStep || !en || translatedRef.current) return;
    translatedRef.current = true;
    setTexts(t => ({ ...JSON.parse(JSON.stringify(OFFER_TEXTS_EN)), packageCostLines: t.packageCostLines }));
    setRows(rs => rs.map(r => { const d = OFFER_ROWS_EN.find(x => x.id === r.id); return d ? { ...r, label: d.label, desc: d.desc } : r; }));
    const keys = ['eventDate', 'chefMenu', 'barMenu', 'notes'];
    const isAsciiish = v => /^[\x00-\x7F]*$/.test(v); // already English/numeric → skip
    const todo = keys.filter(k => (fields[k] || '').trim() && !isAsciiish(fields[k]));
    if (!todo.length) return;
    setTranslating(true);
    Promise.all(todo.map(k =>
      api.post('/ai/translate', { text: fields[k], to: 'en' })
        .then(({ data }) => [k, data.result]).catch(() => null)
    )).then(pairs => {
      const upd = {};
      pairs.filter(Boolean).forEach(([k, v]) => { upd[k] = v; });
      if (Object.keys(upd).length) setFields(f => ({ ...f, ...upd }));
    }).finally(() => setTranslating(false));
  }, [isPreviewStep, en]);

  function deleteCurrentRow() {
    const idx = step - ROW_START;
    const next = rows.filter((_, i) => i !== idx);
    setRows(next);
    setEditMode(false);
    if (idx >= next.length) setStep(ROW_START + next.length);
  }

  function addIncludeItem() {
    if (!newInclude.trim()) return;
    setTexts(t => ({ ...t, includes: [...t.includes, newInclude.trim()] }));
    setNewInclude('');
  }

  function addExtrasItem() {
    if (!newExtra.trim()) return;
    setTexts(t => ({ ...t, extras: [...t.extras, newExtra.trim()] }));
    setNewExtra('');
  }

  function addPkgLine() {
    if (!newPkgLine.trim()) return;
    setTexts(t => ({ ...t, packageCostLines: [...t.packageCostLines, newPkgLine.trim()] }));
    setNewPkgLine('');
  }

  useEffect(() => {
    if (!isPreviewStep || offerType !== 'package' || texts.packageCostLines.length > 0) return;
    // Amount text: offer without VAT → "excl. VAT"; with VAT → as typed, and when
    // typed excl. VAT also the VAT-inclusive equivalent in brackets.
    const amt = (typed, incl) => {
      const n = Number(typed) || 0;
      if (!withVat) return en ? `${n.toLocaleString()} ${cur} excl. VAT` : `${n.toLocaleString()} ${cur} לא כולל מע"מ`;
      if (incl)     return en ? `${n.toLocaleString()} ${cur} incl. VAT` : `${n.toLocaleString()} ${cur} כולל מע"מ`;
      return en
        ? `${n.toLocaleString()} ${cur} excl. VAT (${toGross(n).toLocaleString()} ${cur} incl. VAT)`
        : `${n.toLocaleString()} ${cur} לא כולל מע"מ (${toGross(n).toLocaleString()} ${cur} כולל מע"מ)`;
    };
    const lines = [];
    if (fields.packageGuests && fields.packagePrice)
      lines.push(en
        ? `Package cost for ${fields.packageGuests} guests - ${amt(fields.packagePrice, fields.packagePriceIncl !== false)}`
        : `עלות החבילה עבור ${fields.packageGuests} אורחים - ${amt(fields.packagePrice, fields.packagePriceIncl !== false)}`);
    if (fields.packageGuests && fields.packageExtraGuestPrice)
      lines.push(en
        ? `Each additional guest above ${fields.packageGuests} guests adds - ${amt(fields.packageExtraGuestPrice, fields.packageExtraIncl !== false)}`
        : `כל אורח נוסף מעל ${fields.packageGuests} אורחים בתוספת של - ${amt(fields.packageExtraGuestPrice, fields.packageExtraIncl !== false)}`);
    if (lines.length) setTexts(t => ({ ...t, packageCostLines: lines }));
  }, [isPreviewStep]);

  function addNewRow() {
    if (!newRow.label.trim()) return;
    const nextId = Math.max(0, ...rows.map(r => r.id)) + 1;
    const row = newRow.isPct
      ? { ...newRow, id: nextId, pct: parseFloat(newRow.pct) || 0 }
      : { ...newRow, id: nextId, qty: parseFloat(newRow.qty) || 0, price: (withVat && newRow.inclVat) ? toNet(newRow.price) : (parseFloat(newRow.price) || 0) };
    setRows(prev => [...prev, row]);
    setNewRow({ label: '', desc: '', qty: 1, price: 0, isPct: false, pct: 0, inclVat: false });
    setStep(s => s + 1);
  }

  function updateRow(idx, patch) {
    setRows(prev => prev.map((r, i) => i === idx ? { ...r, ...patch } : r));
  }

  async function generateBlob() {
    const res = await api.post(
      `/leads/${lead.id}/price-offer`,
      { fields: { ...fields, withVat, language }, rows, texts, offerType, language },
      { responseType: 'blob' }
    );
    return res.data;
  }

  async function handleSave() {
    setSaving(true);
    try {
      const blob = await generateBlob();
      const fd = new FormData();
      fd.append('file', blob, `הצעת מחיר - ${fields.name}.pdf`);
      await api.post(`/leads/${lead.id}/files`, fd);
      onSaved(); onClose();
    } catch { alert('שגיאה בשמירת הקובץ'); setSaving(false); }
  }

  async function handleSendWA() {
    setSending(true);
    setShowWaExtraFiles(false);
    try {
      const blob = await generateBlob();
      const fd1 = new FormData();
      fd1.append('leadId', lead.id);
      fd1.append('file', blob, `הצעת מחיר - ${fields.name}.pdf`);
      fd1.append('message', 'הצעת המחיר שלנו עבור האירוע שלך');
      fd1.append('phone', waPhone);
      await api.post('/whatsapp/send-file', fd1);
      // send extra files with 2-second delay each
      for (let i = 0; i < offerExtraFiles.length; i++) {
        await new Promise(r => setTimeout(r, 2000));
        const att = offerExtraFiles[i];
        const fd = new FormData();
        fd.append('leadId', lead.id);
        fd.append('message', '');
        fd.append('phone', waPhone);
        if (att.type === 'local') fd.append('file', att.file);
        else fd.append('driveFileId', att.fileId);
        await api.post('/whatsapp/send-file', fd);
      }
      const fd2 = new FormData();
      fd2.append('file', blob, `הצעת מחיר - ${fields.name}.pdf`);
      await api.post(`/leads/${lead.id}/files`, fd2);
      const stageOrder = ['new','contacted','meeting_scheduled','meeting','offer_sent','negotiation','contract_sent','contract_signed','deposit','production','completed'];
      if (stageOrder.indexOf(lead.stage) < stageOrder.indexOf('offer_sent')) {
        await api.patch(`/leads/${lead.id}`, { stage: 'offer_sent' });
      }
      await closeReviewOnSend(lead.id, 'offer'); // Phase 142
      onSaved(); onClose();
    } catch { alert('שגיאה בשליחה'); setSending(false); }
  }

  async function handleSendEmail() {
    setSending(true);
    try {
      const blob = await generateBlob();
      const fd = new FormData();
      fd.append('to', emailTo);
      fd.append('subject', emailSubject);
      fd.append('body', emailBody);
      fd.append('files', blob, `הצעת מחיר - ${fields.name}.pdf`);
      const driveIds = [];
      for (const att of offerExtraFiles) {
        if (att.type === 'local') fd.append('files', att.file);
        else driveIds.push(att.fileId);
      }
      if (driveIds.length) fd.append('driveFileIds', JSON.stringify(driveIds));
      await api.post(`/leads/${lead.id}/email/send`, fd);
      const stageOrder = ['new','contacted','meeting_scheduled','meeting','offer_sent','negotiation','contract_sent','contract_signed','deposit','production','completed'];
      if (stageOrder.indexOf(lead.stage) < stageOrder.indexOf('offer_sent')) {
        await api.patch(`/leads/${lead.id}`, { stage: 'offer_sent' });
      }
      await closeReviewOnSend(lead.id, 'offer'); // Phase 142
      onSaved(); onClose();
    } catch { alert('שגיאה בשליחת אימייל'); setSending(false); }
  }

  const totalSteps  = offerType === 'regular' ? previewStep : PKG_PREVIEW_STEP;
  const progressPct = isPreviewStep ? 100 : offerType === '' ? 0 : Math.round((step / totalSteps) * 100);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" dir="rtl"
      onClick={() => { if (window.confirm(DIRTY_MSG)) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none">✕</button>
          <h2 className="font-bold text-lg text-slate-800">הצעת מחיר</h2>
        </div>

        {/* Progress bar */}
        <div className="h-1 bg-slate-100 shrink-0">
          <div className="h-1 bg-amber-400 transition-all duration-300" style={{ width: `${progressPct}%` }} />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">

          {/* ── Import pre-step (the FIRST screen) ── */}
          {isImportStep && (
            <div className="flex flex-col items-center gap-4 py-6">
              {loadingImport ? (
                <p className="text-slate-500 text-sm">טוען...</p>
              ) : (
                <div className="text-center w-full max-w-xs">
                  <DraftBanner draft={savedDraft} onContinue={() => loadDraftState(savedDraft.state)} onDelete={removeSavedDraft} />
                  <p className="font-black text-slate-700 text-lg mb-1">לייבא פרטים ממסמך קודם?</p>
                  <p className="text-xs text-slate-400 mb-5">פרטי לקוח, תאריך, שעות, תפריטים ועלויות ימולאו אוטומטית — הסוג (רגיל/חבילה) יילקח מהמסמך שממנו מייבאים</p>
                  <div className="flex flex-col gap-3">
                    <button onClick={handleImportFromOffer} disabled={!latestPriceOffer}
                      className="w-full py-3.5 rounded-xl font-bold text-white disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ background: 'linear-gradient(135deg, #f59e0b, #f97316)' }}>
                      ייבא מהצעת מחיר אחרונה
                    </button>
                    <button onClick={handleImportFromContract} disabled={!latestContract}
                      className="w-full py-3.5 rounded-xl font-bold text-white disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
                      ייבא מחוזה אחרון
                    </button>
                    {!latestContract && !latestPriceOffer && (
                      <p className="text-xs text-slate-400">אין מסמך קודם לליד זה לייבא ממנו</p>
                    )}
                    <button onClick={() => setImportDone(true)}
                      className="w-full py-3.5 rounded-xl font-bold border-2 border-amber-300 text-amber-700 hover:bg-amber-50 mt-1">
                      צור חדש
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Language pre-step ── */}
          {importDone && offerType === '' && !languageSelected && (
            <div className="space-y-4 text-center">
              <p className="font-black text-slate-700 text-lg">באיזו שפה להפיק את ההצעה?</p>
              <button onClick={() => chooseLanguage('he')}
                className="w-full border-2 border-amber-300 text-amber-700 font-bold py-4 rounded-xl hover:bg-amber-50 text-lg">
                עברית
              </button>
              <button onClick={() => chooseLanguage('en')}
                className="w-full border-2 border-amber-300 text-amber-700 font-bold py-4 rounded-xl hover:bg-amber-50 text-lg">
                English
              </button>
            </div>
          )}

          {/* ── Phase 102: with the assistant or manually (after the language, before VAT) ── */}
          {importDone && offerType === '' && languageSelected && !modeChosen && (
            <div className="space-y-4 text-center">
              <p className="font-black text-slate-700 text-lg">איך להכין את ההצעה?</p>
              <button onClick={() => { setModeChosen(true); setBuilderOn(true); }}
                className="w-full border-2 border-violet-300 text-violet-700 font-bold py-4 rounded-xl hover:bg-violet-50 text-lg">
                ✦ עם העוזר
                <span className="block text-sm font-semibold text-slate-500 mt-0.5">מקליטים או כותבים מה רוצים, והעוזר שואל על החסר</span>
              </button>
              <button onClick={() => setModeChosen(true)}
                className="w-full border-2 border-amber-300 text-amber-700 font-bold py-4 rounded-xl hover:bg-amber-50 text-lg">
                ידנית
                <span className="block text-sm font-semibold text-slate-500 mt-0.5">שלב אחרי שלב, כמו עד עכשיו</span>
              </button>
            </div>
          )}

          {/* ── Phase 102: build the offer in a conversation ── */}
          {/* Phase 141: after an import — continue with the assistant or manually */}
          {importAsk && !builderOn && (
            <div className="space-y-4 text-center">
              <p className="font-black text-slate-700 text-lg">הפרטים יובאו. איך להמשיך?</p>
              <button onClick={() => { setBuilderSeed({ spec: seedFromImported(), label: importSource === 'contract' ? 'החוזה' : 'הצעת המחיר הקודמת' }); setImportAsk(false); setBuilderOn(true); }}
                className="w-full border-2 border-violet-300 text-violet-700 font-bold py-4 rounded-xl hover:bg-violet-50 text-lg">
                ✦ עם העוזר
                <span className="block text-sm font-semibold text-slate-500 mt-0.5">העוזר מתחיל ממה שיובא, ואומרים לו רק מה לשנות או להוסיף</span>
              </button>
              <button onClick={() => { setImportAsk(false); setOfferType(pendingType); }}
                className="w-full border-2 border-amber-300 text-amber-700 font-bold py-4 rounded-xl hover:bg-amber-50 text-lg">
                ידנית
                <span className="block text-sm font-semibold text-slate-500 mt-0.5">שלב אחרי שלב, כמו עד עכשיו</span>
              </button>
            </div>
          )}

          {builderOn && (
            <OfferBuilder lead={lead} language={language} cardStart={!builderSeed} seed={builderSeed} initialText={builderSeed ? '' : builderText} template={{ rows, includes: texts.includes }}
              onDone={applyBuilderSpec} onManual={() => { setBuilderOn(false); if (builderSeed) setOfferType(pendingType); }} />
          )}

          {/* ── VAT pre-step ── */}
          {importDone && offerType === '' && languageSelected && modeChosen && !builderOn && !vatAnswered && (
            <div className="space-y-4 text-center">
              <p className="font-black text-slate-700 text-lg">האם ההצעה כוללת מע"מ?</p>
              <button onClick={() => { setWithVat(true); setVatAnswered(true); }}
                className="w-full border-2 border-amber-300 text-amber-700 font-bold py-4 rounded-xl hover:bg-amber-50 text-lg">
                עם מע"מ (18%)
              </button>
              <button onClick={() => { setWithVat(false); setVatAnswered(true); }}
                className="w-full border-2 border-amber-300 text-amber-700 font-bold py-4 rounded-xl hover:bg-amber-50 text-lg">
                ללא מע"מ
              </button>
            </div>
          )}

          {/* ── Type selection ── */}
          {importDone && offerType === '' && vatAnswered && !builderOn && !importAsk && (
            <div className="space-y-4">
              <p className="text-slate-500 text-sm font-semibold text-center">בחר סוג הצעת מחיר</p>
              <button onClick={() => setOfferType('regular')}
                className="w-full border-2 border-amber-300 text-amber-700 font-bold py-4 rounded-xl hover:bg-amber-50 text-lg">
                הצעת מחיר רגילה
              </button>
              <button onClick={() => setOfferType('package')}
                className="w-full border-2 border-amber-300 text-amber-700 font-bold py-4 rounded-xl hover:bg-amber-50 text-lg">
                הצעת מחיר חבילה
              </button>
            </div>
          )}

          {/* ── Field step ── */}
          {isFieldStep && (() => {
            const def = (offerType === 'package' ? PACKAGE_FIELD_DEFS : FIELD_DEFS)[step];
            const val = fields[def.key];
            const isLtr = def.type === 'email' || def.type === 'tel';
            return (
              <div className="space-y-5">
                <p className="text-slate-400 text-sm font-semibold">{def.label}</p>
                {editMode ? (
                  def.type === 'textarea' ? (
                    <textarea autoFocus value={val}
                      onChange={e => setFields(f => ({ ...f, [def.key]: e.target.value }))}
                      rows={4} dir="rtl"
                      className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-base focus:outline-none focus:border-amber-500 resize-none" />
                  ) : (
                  <input autoFocus type={def.type} value={val}
                    onChange={e => setFields(f => ({ ...f, [def.key]: def.type === 'number' ? numVal(e) : e.target.value }))}
                    onKeyDown={e => e.key === 'Enter' && advance()}
                    className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-lg focus:outline-none focus:border-amber-500"
                    dir={isLtr ? 'ltr' : 'rtl'} />
                  )
                ) : (
                  <p className="text-2xl font-bold text-slate-800 py-1 min-h-[2.5rem]">{val || <span className="text-slate-300">(ריק)</span>}</p>
                )}
                <div className="flex gap-2 pt-1">
                  {step > 0 && <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>}
                  {!editMode && <button onClick={() => setEditMode(true)} className="border-2 border-amber-300 text-amber-600 font-bold py-2.5 px-4 rounded-xl hover:bg-amber-50">ערוך</button>}
                  <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך</button>
                </div>
              </div>
            );
          })()}

          {/* ── Extra guest cost step ── */}
          {isExtraGuestStep && (
            <div className="space-y-5">
              <p className="text-slate-400 text-sm font-semibold">עלות אורח נוסף</p>
              <input
                autoFocus type="number"
                value={withVat && entryIncl ? String(toGross(fields.extraGuestPrice)) : (fields.extraGuestPrice ?? '')}
                onChange={e => setFields(f => ({ ...f, extraGuestPrice: (withVat && entryIncl) ? String(toNet(numVal(e))) : numVal(e) }))}
                onKeyDown={e => e.key === 'Enter' && advance()}
                placeholder="לדוגמה: 400"
                className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-lg focus:outline-none focus:border-amber-500"
              />
              {withVat && (
                <VatToggle incl={entryIncl} onChange={setEntryIncl}
                  amount={entryIncl ? toGross(fields.extraGuestPrice) : fields.extraGuestPrice} cur={cur} />
              )}
              <p className="text-xs text-slate-400">אופציונלי — אם לא רלוונטי, השאר ריק</p>
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך</button>
              </div>
            </div>
          )}

          {/* ── Add includes step ── */}
          {isAddIncludeStep && (
            <div className="space-y-4">
              <p className="text-slate-400 text-sm font-semibold">המחיר כולל בתוכו:</p>
              <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                {texts.includes.map((item, i) => {
                  if (!item.trim()) return null;
                  return (
                    <li key={i} className="flex items-center justify-between gap-2 text-sm bg-slate-50 rounded-lg px-3 py-1.5">
                      <span className="flex-1">{item}</span>
                      <button type="button" onClick={() => setTexts(t => ({ ...t, includes: t.includes.filter((_, j) => j !== i) }))}
                        className="text-red-400 hover:text-red-600 text-xs font-bold">הסר</button>
                    </li>
                  );
                })}
              </ul>
              <div className="flex gap-2">
                <input
                  value={newInclude}
                  onChange={e => setNewInclude(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && addIncludeItem()}
                  placeholder="פריט חדש..."
                  className="flex-1 border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-amber-400"
                />
                <button onClick={addIncludeItem} disabled={!newInclude.trim()}
                  className="border-2 border-amber-300 text-amber-600 font-bold py-2 px-4 rounded-xl hover:bg-amber-50 disabled:opacity-40">
                  + הוסף
                </button>
              </div>
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך לעלויות</button>
              </div>
            </div>
          )}

          {/* ── Package: package price step ── */}
          {isPkgPriceStep && (
            <div className="space-y-5">
              <p className="text-slate-400 text-sm font-semibold">מחיר החבילה{!withVat && ' (לא כולל מע"מ)'}</p>
              <input
                autoFocus type="number" value={fields.packagePrice}
                onChange={e => setFields(f => ({ ...f, packagePrice: numVal(e) }))}
                onKeyDown={e => e.key === 'Enter' && advance()}
                placeholder="לדוגמה: 50000"
                className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-lg focus:outline-none focus:border-amber-500"
              />
              {withVat && (
                <VatToggle incl={fields.packagePriceIncl !== false} onChange={v => setFields(f => ({ ...f, packagePriceIncl: v }))}
                  amount={fields.packagePrice} cur={cur} mode="gross" />
              )}
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך</button>
              </div>
            </div>
          )}

          {/* ── Package: guests step ── */}
          {isPkgGuestsStep && (
            <div className="space-y-5">
              <p className="text-slate-400 text-sm font-semibold">כמות האורחים בחבילה</p>
              <input
                autoFocus type="number" value={fields.packageGuests}
                onChange={e => setFields(f => ({ ...f, packageGuests: numVal(e) }))}
                onKeyDown={e => e.key === 'Enter' && advance()}
                placeholder="לדוגמה: 130"
                className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-lg focus:outline-none focus:border-amber-500"
              />
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך</button>
              </div>
            </div>
          )}

          {/* ── Package: extra guest cost step ── */}
          {isPkgExtraStep && (
            <div className="space-y-5">
              <p className="text-slate-400 text-sm font-semibold">מחיר אורח נוסף{!withVat && ' (לא כולל מע"מ)'}</p>
              <input
                autoFocus type="number" value={fields.packageExtraGuestPrice}
                onChange={e => setFields(f => ({ ...f, packageExtraGuestPrice: numVal(e) }))}
                onKeyDown={e => e.key === 'Enter' && advance()}
                placeholder="לדוגמה: 400"
                className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-lg focus:outline-none focus:border-amber-500"
              />
              {withVat && (
                <VatToggle incl={fields.packageExtraIncl !== false} onChange={v => setFields(f => ({ ...f, packageExtraIncl: v }))}
                  amount={fields.packageExtraGuestPrice} cur={cur} mode="gross" />
              )}
              <p className="text-xs text-slate-400">אופציונלי — אם לא רלוונטי, השאר ריק</p>
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך</button>
              </div>
            </div>
          )}

          {/* ── Package: chef menu step ── */}
          {isPkgChefStep && (
            <div className="space-y-5">
              <p className="text-slate-400 text-sm font-semibold">תפריט שף</p>
              <input
                autoFocus type="text" value={fields.chefMenu}
                onChange={e => setFields(f => ({ ...f, chefMenu: e.target.value }))}
                onKeyDown={e => e.key === 'Enter' && advance()}
                placeholder="לדוגמה: תפריט ים תיכוני"
                className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-lg focus:outline-none focus:border-amber-500"
              />
              <p className="text-xs text-slate-400">אופציונלי — אם לא רלוונטי, השאר ריק</p>
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך</button>
              </div>
            </div>
          )}

          {/* ── Package: bar menu step ── */}
          {isPkgBarStep && (
            <div className="space-y-5">
              <p className="text-slate-400 text-sm font-semibold">תפריט בר</p>
              <input
                autoFocus type="text" value={fields.barMenu}
                onChange={e => setFields(f => ({ ...f, barMenu: e.target.value }))}
                onKeyDown={e => e.key === 'Enter' && advance()}
                placeholder="לדוגמה: פתוח עם אלכוהול"
                className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-lg focus:outline-none focus:border-amber-500"
              />
              <p className="text-xs text-slate-400">אופציונלי — אם לא רלוונטי, השאר ריק</p>
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך</button>
              </div>
            </div>
          )}

          {/* ── Package: add includes step ── */}
          {isPkgAddIncludeStep && (
            <div className="space-y-4">
              <p className="text-slate-400 text-sm font-semibold">המחיר כולל בתוכו:</p>
              <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                {texts.includes.map((item, i) => {
                  if (!item.trim()) return null;
                  return (
                    <li key={i} className="flex items-center justify-between gap-2 text-sm bg-slate-50 rounded-lg px-3 py-1.5">
                      <span className="flex-1">{item}</span>
                      <button type="button" onClick={() => setTexts(t => ({ ...t, includes: t.includes.filter((_, j) => j !== i) }))}
                        className="text-red-400 hover:text-red-600 text-xs font-bold">הסר</button>
                    </li>
                  );
                })}
              </ul>
              <div className="flex gap-2">
                <input
                  value={newInclude}
                  onChange={e => setNewInclude(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && addIncludeItem()}
                  placeholder="פריט חדש..."
                  className="flex-1 border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-amber-400"
                />
                <button onClick={addIncludeItem} disabled={!newInclude.trim()}
                  className="border-2 border-amber-300 text-amber-600 font-bold py-2 px-4 rounded-xl hover:bg-amber-50 disabled:opacity-40">
                  + הוסף
                </button>
              </div>
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך לתצוגה מקדימה</button>
              </div>
            </div>
          )}

          {/* ── Row step ── */}
          {isRowStep && (() => {
            const rowIdx = step - ROW_START;
            const row = rows[rowIdx];
            if (!row) return null;
            return (
              <div className="space-y-5">
                <p className="text-slate-400 text-sm font-semibold">שורה בטבלת עלויות</p>
                {editMode ? (
                  <div className="space-y-2">
                    <input value={row.label} onChange={e => updateRow(rowIdx, { label: e.target.value })}
                      className="w-full border-2 border-amber-300 rounded-xl px-3 py-2 text-base focus:outline-none" placeholder="שם פריט" />
                    <input value={row.desc} onChange={e => updateRow(rowIdx, { desc: e.target.value })}
                      className="w-full border-2 border-amber-300 rounded-xl px-3 py-2 text-sm focus:outline-none text-slate-500" placeholder="תיאור (אופציונלי)" />
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <p className="text-xs text-slate-400 mb-1">כמות</p>
                        <input type="number" value={row.qty} onChange={e => updateRow(rowIdx, { qty: parseFloat(numVal(e)) || 0 })}
                          className="w-full border-2 border-amber-300 rounded-xl px-3 py-2 text-base focus:outline-none" />
                      </div>
                      <div className="flex-1">
                        <p className="text-xs text-slate-400 mb-1">מחיר ש"ח</p>
                        <input type="number"
                          value={withVat && entryIncl ? String(toGross(row.price)) : row.price}
                          onChange={e => { const v = numVal(e); updateRow(rowIdx, { price: (withVat && entryIncl) ? toNet(v) : (parseFloat(v) || 0) }); }}
                          className="w-full border-2 border-amber-300 rounded-xl px-3 py-2 text-base focus:outline-none" />
                      </div>
                    </div>
                    {withVat && !row.isPct && (
                      <VatToggle incl={entryIncl} onChange={setEntryIncl}
                        amount={entryIncl ? toGross(row.price) : row.price} cur={cur} />
                    )}
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="text-xl font-bold text-slate-800">{row.label}</p>
                    {row.desc && <p className="text-sm text-slate-500">{row.desc}</p>}
                    <div className="flex flex-wrap gap-4 text-base text-slate-600 mt-2">
                      <span>כמות: <strong>{row.qty}</strong></span>
                      <span>מחיר: <strong>{row.price.toLocaleString()} {cur}</strong></span>
                      <span>סה"כ: <strong>{(row.qty * row.price).toLocaleString()} {cur}</strong></span>
                    </div>
                  </div>
                )}
                <div className="flex gap-2 flex-wrap pt-1">
                  <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                  <button onClick={deleteCurrentRow} className="border-2 border-red-200 text-red-500 font-bold py-2.5 px-4 rounded-xl hover:bg-red-50">מחק שורה</button>
                  {!editMode && <button onClick={() => setEditMode(true)} className="border-2 border-amber-300 text-amber-600 font-bold py-2.5 px-4 rounded-xl hover:bg-amber-50">ערוך</button>}
                  <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך</button>
                </div>
              </div>
            );
          })()}

          {/* ── Add row step ── */}
          {isAddRowStep && (
            <div className="space-y-5">
              <p className="text-slate-400 text-sm font-semibold">הוסף שורה לטבלת העלויות</p>
              <div className="space-y-2">
                <input value={newRow.label} onChange={e => setNewRow(r => ({ ...r, label: e.target.value }))}
                  className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-amber-400" placeholder="שם פריט *" />
                <input value={newRow.desc} onChange={e => setNewRow(r => ({ ...r, desc: e.target.value }))}
                  className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-amber-400 text-slate-600" placeholder="תיאור (אופציונלי)" />
                <div className="flex gap-1 p-1 rounded-xl bg-slate-100">
                  <button onClick={() => setNewRow(r => ({ ...r, isPct: false }))}
                    className={`flex-1 py-1.5 rounded-lg font-bold text-xs transition ${!newRow.isPct ? 'bg-amber-500 text-white' : 'text-slate-500 hover:text-slate-700'}`}>
                    מחיר בש"ח
                  </button>
                  <button onClick={() => setNewRow(r => ({ ...r, isPct: true }))}
                    className={`flex-1 py-1.5 rounded-lg font-bold text-xs transition ${newRow.isPct ? 'bg-amber-500 text-white' : 'text-slate-500 hover:text-slate-700'}`}>
                    מחיר באחוזים
                  </button>
                </div>
                {newRow.isPct ? (
                  <div>
                    <p className="text-xs text-slate-400 mb-1">אחוזים מסכום השורות הקבועות</p>
                    <input type="number" value={newRow.pct} onChange={e => setNewRow(r => ({ ...r, pct: parseFloat(numVal(e)) || 0 }))}
                      className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-amber-400" placeholder="לדוגמה: 10" />
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <p className="text-xs text-slate-400 mb-1">כמות</p>
                      <input type="number" value={newRow.qty} onChange={e => setNewRow(r => ({ ...r, qty: parseFloat(numVal(e)) || 0 }))}
                        className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-amber-400" />
                    </div>
                    <div className="flex-1">
                      <p className="text-xs text-slate-400 mb-1">מחיר ש"ח</p>
                      <input type="number" value={newRow.price} onChange={e => setNewRow(r => ({ ...r, price: parseFloat(numVal(e)) || 0 }))}
                        className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-amber-400" />
                    </div>
                  </div>
                )}
                {withVat && !newRow.isPct && (
                  <VatToggle incl={newRow.inclVat} onChange={v => setNewRow(r => ({ ...r, inclVat: v }))} amount={newRow.price} cur={cur} />
                )}
              </div>
              <button onClick={addNewRow} disabled={!newRow.label.trim()}
                className="w-full border-2 border-amber-300 text-amber-600 font-bold py-2.5 rounded-xl hover:bg-amber-50 disabled:opacity-40 disabled:cursor-not-allowed transition">
                + הוסף שורה
              </button>
              <div className="flex gap-2">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2.5 px-4 rounded-xl">חזור</button>
                <button onClick={advance} className="flex-1 bg-amber-500 text-white font-bold py-2.5 rounded-xl">המשך לתצוגה מקדימה</button>
              </div>
            </div>
          )}

          {/* ── Preview step ── */}
          {isPreviewStep && (
            <div>
              <ReviewNote review={review} />
              {builderSummary && (
                <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-slate-700 flex items-start gap-2">
                  <div className="flex-1 min-w-0"><p className="font-black text-amber-700 text-xs">בדוק לפני שליחה — כך מילא העוזר</p><p className="wrap-anywhere">{builderSummary}</p></div>
                  <button type="button" onClick={() => setBuilderSummary('')} className="text-amber-600 font-bold text-sm shrink-0" aria-label="סגור">✕</button>
                </div>
              )}
              <p className="text-xs text-slate-400 text-center mb-3">לחץ על כל טקסט לעריכה</p>
              {translating && <p className="text-xs text-amber-600 text-center mb-2 font-bold">ממיר לאנגלית…</p>}
              <div ref={previewRef} dir={docDir} style={{ fontFamily: 'Arial, sans-serif', fontSize: '10pt', color: '#222', background: '#fff', padding: '12px', lineHeight: 1.7, maxWidth: '100%', overflowWrap: 'anywhere' }}>

                {/* Logo */}
                <div style={{ textAlign: 'center', marginBottom: '10pt' }}>
                  <img src="/logo.jpg" alt="Sharabiya" crossOrigin="anonymous" style={{ height: '80px', objectFit: 'contain', display: 'inline-block' }} />
                </div>

                <h2 style={{ textAlign: 'center', fontSize: '15pt', fontWeight: 'bold', marginBottom: '12pt' }}>
                  <EditableCell value={texts.title} onChange={v => setTxt('title', v)} />
                </h2>

                {/* Header fields — table keeps label:value correct in RTL */}
                <table style={{ marginBottom: '8pt', borderCollapse: 'collapse' }}>
                  <tbody>
                    {[
                      { label: 'לכבוד', key: 'name' },
                      { label: 'מייל', key: 'email', ltr: true },
                      { label: 'טלפון', key: 'phone', ltr: true },
                      { label: 'תאריך האירוע', key: 'eventDate' },
                      { label: 'שעת פתיחת דלתות', key: 'doorTime' },
                      { label: 'שעת סיום האירוע', key: 'endTime' },
                    ].map(({ key, ltr }) => {
                      const label = L[{ name: 'to', email: 'email', phone: 'phone', eventDate: 'eventDate', doorTime: 'doorTime', endTime: 'endTime' }[key]];
                      return (
                      <tr key={key}>
                        <td style={{ fontWeight: 'bold', whiteSpace: 'nowrap', paddingLeft: '6pt', verticalAlign: 'top', paddingBottom: '2pt' }}>
                          {'‫' + label + ':‬'}
                        </td>
                        <td style={{ direction: (en || ltr) ? 'ltr' : 'rtl', paddingBottom: '2pt', verticalAlign: 'top' }}>
                          <EditableCell value={fields[key]} onChange={v => setFields(f => ({ ...f, [key]: v }))} dir={(en || ltr) ? 'ltr' : 'rtl'} />
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>

                <p style={{ marginTop: '8pt', fontSize: '9pt', color: '#555' }}>
                  <EditableCell value={texts.arrival} onChange={v => setTxt('arrival', v)} />
                </p>

                {/* Venue description */}
                <p style={{ marginTop: '6pt', fontWeight: 'bold', fontSize: '9pt' }}>
                  <EditableCell value={texts.venueDescHeader} onChange={v => setTxt('venueDescHeader', v)} />
                </p>
                <p style={{ fontSize: '9pt', marginBottom: '2pt' }}>
                  <EditableCell value={texts.venueDescIntro} onChange={v => setTxt('venueDescIntro', v)} />
                </p>
                <div style={{ fontSize: '9pt', lineHeight: 1.8 }}>
                  {texts.venueDescItems.map((item, i) => {
                    if (!item.trim()) return null;
                    return (
                      <div key={i} style={{ direction: docDir }}>
                        <EditableCell value={item} onChange={v => setVenueDesc(i, v)} multiline />
                      </div>
                    );
                  })}
                </div>

                <h3 style={{ marginTop: '12pt', marginBottom: '4pt' }}>
                  <EditableCell value={texts.costsHeader} onChange={v => setTxt('costsHeader', v)} />
                </h3>
                {offerType === 'regular' && <table className="crm-doc-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                  <thead>
                    <tr style={{ background: '#f5f5f5' }}>
                      {texts.tableHeaders.map((h, i) => (
                        <th key={i} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>
                          <EditableCell value={h} onChange={v => setTh(i, v)} />
                        </th>
                      ))}
                      <th data-html2canvas-ignore="true" style={{ border: '1px solid #ccc', padding: '4px 6px', width: 24 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr key={row.id}>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px' }}>
                          <EditableCell value={row.label} onChange={v => updateRow(i, { label: v })} />
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px', fontSize: '8pt', color: '#555' }}>
                          <EditableCell value={row.desc} onChange={v => updateRow(i, { desc: v })} />
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>
                          {row.isPct ? '-' : <EditableCell value={String(row.qty)} onChange={v => updateRow(i, { qty: parseFloat(v) || 0 })} />}
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>
                          {row.isPct
                            ? `${row.pct || 0}%`
                            : <><EditableCell value={String(row.price)} onChange={v => updateRow(i, { price: parseFloat(v) || 0 })} />{' ' + cur}</>}
                        </td>
                        <td style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>
                          {getRowTotal(row).toLocaleString()} {cur}
                        </td>
                        <td data-html2canvas-ignore="true" style={{ border: '1px solid #ccc', padding: '2px', textAlign: 'center' }}>
                          {/* the preview's step number is counted after the rows — one row less means one step back, or the window goes blank */}
                          <button onClick={() => { setRows(prev => prev.filter((_, idx) => idx !== i)); setStep(s => s - 1); }}
                            style={{ color: '#ef4444', fontWeight: 'bold', fontSize: '12px', background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px' }}>✕</button>
                        </td>
                      </tr>
                    ))}
                    {withVat && <>
                      <tr>
                        <td colSpan={4} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'right', fontWeight: 'bold' }}>{mark(L.subtotal)}</td>
                        <td colSpan={2} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center', fontWeight: 'bold' }}>{subtotal.toLocaleString()} {cur}</td>
                      </tr>
                      <tr>
                        <td colSpan={4} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'right' }}>{mark(L.vat)}</td>
                        <td colSpan={2} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>{vat.toLocaleString()} {cur}</td>
                      </tr>
                    </>}
                    <tr style={{ fontWeight: 'bold' }}>
                      <td colSpan={4} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'right' }}>{mark(L.total)}</td>
                      <td colSpan={2} style={{ border: '1px solid #ccc', padding: '4px 6px', textAlign: 'center' }}>{total.toLocaleString()} {cur}</td>
                    </tr>
                  </tbody>
                </table>}

                {/* Regular offer: minimum guests + extra guest cost */}
                {offerType === 'regular' && (
                  <>
                    <p style={{ marginTop: '10pt' }}>
                      <EditableCell value={texts.minGuestsPrefix} onChange={v => setTxt('minGuestsPrefix', v)} />
                      {' '}
                      <EditableCell value={fields.guests} onChange={v => setFields(f => ({ ...f, guests: v }))} />
                      {' '}
                      <EditableCell value={texts.minGuestsSuffix} onChange={v => setTxt('minGuestsSuffix', v)} />
                    </p>
                    {fields.extraGuestPrice && Number(fields.extraGuestPrice) > 0 && (
                      <p style={{ marginTop: '4pt' }}>
                        {L.extraGuestPre}
                        <EditableCell value={fields.guests || ''} onChange={v => setFields(f => ({ ...f, guests: v }))} />
                        {L.extraGuestMid}
                        <EditableCell value={Number(fields.extraGuestPrice).toLocaleString()} onChange={v => setFields(f => ({ ...f, extraGuestPrice: v.replace(/,/g, '') }))} />
                        {' ' + cur}
                        {withVat && <>{' '}<EditableCell value={texts.extraGuestSuffix ?? L.vatIncl} onChange={v => setTxt('extraGuestSuffix', v)} /></>}
                      </p>
                    )}
                  </>
                )}

                {/* Package offer: cost lines */}
                {offerType === 'package' && (
                  <div style={{ fontSize: '9pt', lineHeight: 2, marginTop: '4pt' }}>
                    {texts.packageCostLines.map((line, i) => {
                      if (!line.trim()) return null;
                      return (
                        <div key={i} style={{ direction: docDir }}>
                          <EditableCell value={line} onChange={v => setPkgLine(i, v)} multiline />
                        </div>
                      );
                    })}
                    <div style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                      <input value={newPkgLine} onChange={e => setNewPkgLine(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && addPkgLine()}
                        placeholder="הוסף שורה..."
                        style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt' }} />
                      <button onClick={addPkgLine} disabled={!newPkgLine.trim()}
                        style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newPkgLine.trim() ? 1 : 0.4 }}>
                        + הוסף
                      </button>
                    </div>
                  </div>
                )}

                {/* Included items */}
                <p style={{ marginTop: '8pt', marginBottom: '2pt', fontWeight: 'bold' }}>
                  <EditableCell value={texts.includesHeader} onChange={v => setTxt('includesHeader', v)} />
                </p>
                <div style={{ lineHeight: 2 }}>
                  {(() => {
                    // Anchor the popup menu texts to their bullet by content, not position —
                    // the list is editable, so fixed indices drift when items change.
                    const chefIdx = texts.includes.findIndex(x => /תפריט שף|chef menu/i.test(x || ''));
                    const barIdx  = texts.includes.findIndex(x => /תפריט בר|bar menu/i.test(x || ''));
                    return texts.includes.map((item, i) => {
                      const showChef = i === chefIdx && !(fields.chefMenu && item.includes(fields.chefMenu));
                      const showBar  = i === barIdx  && !(fields.barMenu  && item.includes(fields.barMenu));
                      const combined = item.trim()
                        + (showChef && fields.chefMenu ? ' ' + fields.chefMenu : '')
                        + (showBar  && fields.barMenu  ? ' ' + fields.barMenu  : '');
                      if (!combined.trim()) return null;
                      return (
                        <div key={i} style={{ direction: docDir }}>
                          {showChef ? (
                            <><EditableCell value={item} onChange={v => setInc(i, v)} />{' '}<EditableCell value={fields.chefMenu} onChange={v => setFields(f => ({ ...f, chefMenu: v }))} /></>
                          ) : showBar ? (
                            <><EditableCell value={item} onChange={v => setInc(i, v)} />{' '}<EditableCell value={fields.barMenu} onChange={v => setFields(f => ({ ...f, barMenu: v }))} /></>
                          ) : (
                            <EditableCell value={item} onChange={v => setInc(i, v)} multiline={i === 10} />
                          )}
                        </div>
                      );
                    });
                  })()}
                </div>
                <div data-html2canvas-ignore="true" style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                  <input value={newInclude} onChange={e => setNewInclude(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addIncludeItem()}
                    placeholder="הוסף פריט..."
                    style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt', direction: 'rtl' }} />
                  <button onClick={addIncludeItem} disabled={!newInclude.trim()}
                    style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newInclude.trim() ? 1 : 0.4 }}>
                    + הוסף
                  </button>
                </div>

                {/* Optional extras */}
                <p style={{ marginTop: '10pt', fontWeight: 'bold' }}>
                  <EditableCell value={texts.extrasHeader} onChange={v => setTxt('extrasHeader', v)} />
                </p>
                <div style={{ lineHeight: 2 }}>
                  {texts.extras.map((item, i) => {
                    if (!item.trim()) return null;
                    return (
                      <div key={i} style={{ direction: docDir }}>
                        <EditableCell value={item} onChange={v => setExt(i, v)} multiline />
                      </div>
                    );
                  })}
                </div>
                <div data-html2canvas-ignore="true" style={{ marginTop: '4pt', display: 'flex', gap: '6px' }}>
                  <input value={newExtra} onChange={e => setNewExtra(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addExtrasItem()}
                    placeholder="הוסף תוספת..."
                    style={{ flex: 1, border: '1px solid #ccc', borderRadius: '6px', padding: '2px 6px', fontSize: '9pt', direction: 'rtl' }} />
                  <button onClick={addExtrasItem} disabled={!newExtra.trim()}
                    style={{ border: '1px solid #f59e0b', color: '#b45309', borderRadius: '6px', padding: '2px 8px', fontSize: '9pt', background: 'none', cursor: 'pointer', opacity: newExtra.trim() ? 1 : 0.4 }}>
                    + הוסף
                  </button>
                </div>

                {fields.notes && (
                  <p style={{ marginTop: '8pt' }}>
                    {mark(L.notes)}<EditableCell value={fields.notes} onChange={v => setFields(f => ({ ...f, notes: v }))} multiline />
                  </p>
                )}

                <p style={{ marginTop: '10pt', fontSize: '9pt', color: '#555' }}>
                  <EditableCell value={texts.payment} onChange={v => setTxt('payment', v)} multiline />
                </p>
                {!withVat && (
                  <p style={{ fontSize: '9pt', fontWeight: 'bold' }}>{L.noVat}</p>
                )}
                <p style={{ fontSize: '9pt', color: '#555' }}>
                  <EditableCell value={texts.validity} onChange={v => setTxt('validity', v)} />
                </p>
                <p style={{ marginTop: '6pt', fontWeight: 'bold' }}>
                  <EditableCell value={texts.closing} onChange={v => setTxt('closing', v)} />
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer — only on preview step */}
        {isPreviewStep && (
          <div className="border-t border-slate-100 p-4 space-y-2 shrink-0">
            {/* Phase 102: the same assistant as in the contract — proposes a change, applies it after approval */}
            <ContractAssistant
              leadId={lead.id} endpoint="price-offer/assistant" noun="ההצעה"
              visible={!showWaExtraFiles && !showEmailForm && !translating}
              initialStatus={builderSummary ? '✓ ההצעה מוכנה. אפשר לבקש שינויים או לערוך ביד.' : ''}
              getContract={() => ({ fields, rows, texts, offerType, language, withVat, calculated: { subtotal, vat, total } })}
              onApply={next => {
                // rows added / removed by the assistant move the preview's step number with them
                if (offerType === 'regular' && next.rows.length !== rows.length) setStep(s => s + (next.rows.length - rows.length));
                setFields(next.fields); setRows(next.rows); setTexts(next.texts);
              }}
            />
            {/* Phase 142: hand the draft to another user before sending (or, for the reviewer, back to the author) */}
            {!showWaExtraFiles && !showEmailForm && !translating && (
              <ReviewActions leadId={lead.id} kind="offer" getState={draftState} review={review} onDone={onSaved} />
            )}
            {/* Phase 248: keep the document as it is now and come back to it later */}
            {!showWaExtraFiles && !showEmailForm && !translating && (
              <SaveDraftButton leadId={lead.id} kind="offer" getState={draftState} onSaved={d => setSavedDraft({ ...d, state: draftState() })} />
            )}
            {showWaExtraFiles ? (
              <div className="space-y-2">
                {allPhones?.length > 1 && (
                  <ContactCheckList title="שלח לנייד:" options={allPhones} labels={allPhoneLabels}
                    value={waPhone} onChange={setWaPhone} />
                )}
                <p className="text-sm font-bold text-slate-700">קבצים נוספים לשליחה בוואטסאפ (אופציונלי)</p>
                <input ref={offerFileRef} type="file" className="hidden" onChange={e => { const f = e.target.files[0]; if (f) { setOfferExtraFiles(a => [...a, { type: 'local', file: f }]); e.target.value = ''; } }} />
                <div className="flex gap-2">
                  <button onClick={() => offerFileRef.current.click()}
                    className="flex-1 border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center transition border-slate-200 text-slate-400 hover:border-green-300 hover:text-green-600">
                    + מהמחשב
                  </button>
                  <button onClick={() => setOfferDrivePicker('wa')}
                    className="flex-1 border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center transition border-slate-200 text-slate-400 hover:border-green-300 hover:text-green-600">
                    מ-Google Drive
                  </button>
                </div>
                {offerExtraFiles.length > 0 && (
                  <div className="space-y-1">
                    {offerExtraFiles.map((att, i) => (
                      <div key={i} className="flex items-center justify-between bg-green-50 border border-green-200 rounded-lg px-2.5 py-1.5 text-xs">
                        <span className="truncate text-green-800">📎 {att.type === 'local' ? att.file.name : att.name}</span>
                        <button onClick={() => setOfferExtraFiles(a => a.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600 mr-1 shrink-0">&times;</button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <button onClick={() => { setShowWaExtraFiles(false); setOfferExtraFiles([]); }} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl">ביטול</button>
                  <button onClick={handleSendWA} disabled={sending}
                    className="flex-1 bg-green-600 text-white font-bold py-2 rounded-xl disabled:opacity-50">{sending ? '...' : 'שלח'}</button>
                </div>
              </div>
            ) : showEmailForm ? (
              <div className="space-y-2">
                {allEmails.length > 1 ? (
                  <ContactCheckList title="שלח לאימייל:" options={allEmails} labels={allEmailLabels}
                    value={emailTo} onChange={setEmailTo} />
                ) : (
                  <input value={emailTo} onChange={e => setEmailTo(e.target.value)}
                    className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-sky-400" placeholder="אימייל נמען" dir="ltr" />
                )}
                <input value={emailSubject} onChange={e => setEmailSubject(e.target.value)}
                  className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-sky-400" placeholder="נושא" />
                <textarea value={emailBody} onChange={e => setEmailBody(e.target.value)} rows={3}
                  className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-sky-400 resize-none" placeholder="גוף ההודעה" />
                <p className="text-xs font-bold text-slate-600">קבצים נוספים (אופציונלי)</p>
                <input ref={offerFileRef} type="file" className="hidden" onChange={e => { const f = e.target.files[0]; if (f) { setOfferExtraFiles(a => [...a, { type: 'local', file: f }]); e.target.value = ''; } }} />
                <div className="flex gap-2">
                  <button onClick={() => offerFileRef.current.click()}
                    className="flex-1 border-2 border-dashed rounded-xl py-2 text-xs font-semibold text-center transition border-slate-200 text-slate-400 hover:border-sky-300 hover:text-sky-600">
                    + מהמחשב
                  </button>
                  <button onClick={() => setOfferDrivePicker('email')}
                    className="flex-1 border-2 border-dashed rounded-xl py-2 text-xs font-semibold text-center transition border-slate-200 text-slate-400 hover:border-sky-300 hover:text-sky-600">
                    מ-Google Drive
                  </button>
                </div>
                {offerExtraFiles.length > 0 && (
                  <div className="space-y-1">
                    {offerExtraFiles.map((att, i) => (
                      <div key={i} className="flex items-center justify-between bg-sky-50 border border-sky-200 rounded-lg px-2.5 py-1.5 text-xs">
                        <span className="truncate text-sky-800">📎 {att.type === 'local' ? att.file.name : att.name}</span>
                        <button onClick={() => setOfferExtraFiles(a => a.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600 mr-1 shrink-0">&times;</button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <button onClick={() => { setShowEmailForm(false); setOfferExtraFiles([]); }} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl">ביטול</button>
                  <button onClick={handleSendEmail} disabled={sending || !emailTo.trim()}
                    className="flex-1 bg-sky-600 text-white font-bold py-2 rounded-xl disabled:opacity-50">{sending ? '...' : 'שלח'}</button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2 flex-wrap">
                <button onClick={back} className="border-2 border-slate-200 text-slate-500 font-bold py-2 px-4 rounded-xl">חזור</button>
                <button onClick={handleSave} disabled={saving}
                  className="flex-1 bg-amber-500 text-white font-bold py-2 rounded-xl disabled:opacity-50">{saving ? '...' : 'שמור כ-PDF'}</button>
                <button onClick={() => { setOfferExtraFiles([]); setShowWaExtraFiles(true); }} disabled={sending || !lead.phone}
                  className="flex-1 bg-green-600 text-white font-bold py-2 rounded-xl disabled:opacity-50">{sending ? '...' : 'שלח בוואטסאפ'}</button>
                <button onClick={() => { setOfferExtraFiles([]); setShowEmailForm(true); }} disabled={sending}
                  className="flex-1 bg-sky-600 text-white font-bold py-2 rounded-xl disabled:opacity-50">שלח באימייל</button>
              </div>
            )}
          </div>
        )}
        {offerDrivePicker && (
          <DriveFilePicker
            onSelect={files => setOfferExtraFiles(a => [...a, ...files])}
            onClose={() => setOfferDrivePicker(null)}
          />
        )}
      </div>
    </div>
  );
}

/* ── VOICE RECORDER ── record audio in the browser and transcribe to text.
   Calls onTranscript(text) with the Hebrew transcription. Text-only (the audio
   itself is not stored). */
function VoiceRecorder({ onTranscript, disabled }) {
  const [state, setState] = useState('idle'); // 'idle' | 'recording' | 'transcribing'
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const recRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const timerRef = useRef(null);

  function pickMime() {
    const opts = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
    return opts.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  }

  async function start() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('הדפדפן לא תומך בהקלטה'); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickMime();
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      rec.ondataavailable = e => { if (e.data.size) chunksRef.current.push(e.data); };
      rec.onstop = () => transcribe(rec.mimeType || mimeType || 'audio/webm');
      recRef.current = rec;
      rec.start();
      setState('recording');
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed(s => s + 1), 1000);
    } catch (err) {
      setError(err.name === 'NotAllowedError' ? 'הגישה למיקרופון נדחתה' : 'שגיאה בפתיחת המיקרופון');
    }
  }

  function stop() {
    clearInterval(timerRef.current);
    try { recRef.current?.stop(); } catch {}
    streamRef.current?.getTracks().forEach(t => t.stop());
    setState('transcribing');
  }

  async function transcribe(mimeType) {
    try {
      const blob = new Blob(chunksRef.current, { type: mimeType });
      if (!blob.size) { setState('idle'); return; }
      const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
      const fd = new FormData();
      fd.append('audio', blob, `rec.${ext}`);
      const { data } = await api.post('/ai/transcribe', fd);
      if (data.text?.trim()) onTranscript(data.text.trim());
      else setError('לא זוהה טקסט בהקלטה');
    } catch (err) {
      setError(err.response?.data?.error || 'שגיאה בתמלול');
    } finally {
      setState('idle');
    }
  }

  useEffect(() => () => { clearInterval(timerRef.current); streamRef.current?.getTracks().forEach(t => t.stop()); }, []);

  const mmss = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {state === 'idle' && (
        <button type="button" onClick={start} disabled={disabled}
          className="text-sm font-bold px-3 py-1.5 rounded-xl border-2 border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-40 transition">
          🎤 הקלטה
        </button>
      )}
      {state === 'recording' && (
        <button type="button" onClick={stop}
          className="text-sm font-bold px-3 py-1.5 rounded-xl bg-rose-600 text-white flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-white animate-pulse" />
          עצור ותמלל · {mmss}
        </button>
      )}
      {state === 'transcribing' && (
        <span className="text-sm font-bold text-slate-500 flex items-center gap-2">
          <span className="inline-block w-4 h-4 border-2 border-slate-300 border-t-slate-600 rounded-full animate-spin" />
          מתמלל…
        </span>
      )}
      {error && <span className="text-xs text-red-600 font-bold">{error}</span>}
    </div>
  );
}

/* ── TIMELINE SECTION ── */
function TimelineSection({ leadId, lead, timeline, allPhones, allEmails, allPhoneLabels = {}, leadFiles = [], onAdded, onAddTask }) {
  const phone = allPhones[0] || null;
  const email = allEmails[0] || null;
  const [adding, setAdding]       = useState(null); // 'call'|'meeting'|'note'
  const [body, setBody]           = useState('');
  const [dir, setDir]             = useState('outbound');
  const [saving, setSaving]       = useState(false);
  const [showFollowUp, setShowFollowUp] = useState(false);
  useBackGuard(showFollowUp, () => setShowFollowUp(false));

  const [translations, setTranslations]   = useState({}); // itemId → translated text
  const [translating, setTranslating]     = useState({}); // itemId → bool
  const [editingInteractionId, setEditingInteractionId] = useState(null);
  const [editInteractionBody, setEditInteractionBody]   = useState('');

  async function saveInteractionEdit(rawId) {
    await api.patch(`/leads/${leadId}/interactions/${rawId}`, { body: editInteractionBody.trim() });
    setEditingInteractionId(null);
    setEditInteractionBody('');
    onAdded();
  }

  async function translateItem(itemId, text) {
    const plain = text.replace(/\[\[FILE:[^\]]+\]\]/g, '').trim();
    if (!plain) return;
    setTranslating(t => ({ ...t, [itemId]: true }));
    try {
      const { data } = await api.post('/ai/translate', { text: plain, to: 'he' });
      setTranslations(t => ({ ...t, [itemId]: data.result }));
    } catch { }
    setTranslating(t => ({ ...t, [itemId]: false }));
  }

  const LOG_TYPES = [
    { type: 'call',     label: '📞 שיחה' },
    { type: 'meeting',  label: '🤝 פגישה' },
    { type: 'note',     label: '📝 הערה' },
  ];

  function openAdding(type) {
    setAdding(adding === type ? null : type);
    setBody(''); setDir('outbound');
    setShowFollowUp(false);
  }

  async function saveLog() {
    if (!body.trim()) return;
    setSaving(true);
    await api.post(`/leads/${leadId}/interactions`, { type: adding, direction: dir, body });
    setBody(''); setAdding(null);
    await onAdded();
    setSaving(false);
    setShowFollowUp(true);
  }

  return (
    <div className="space-y-3">
      {/* Quick-log buttons */}
      <div className="flex flex-wrap gap-1.5">
        {LOG_TYPES.map(btn => (
          <button key={btn.type}
            onClick={() => openAdding(btn.type)}
            className={`text-sm font-bold px-3 py-1.5 rounded-xl border-2 transition ${
              adding === btn.type ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-slate-600 border-slate-200 hover:border-violet-300'
            }`}>
            {btn.label}
          </button>
        ))}
      </div>

      {/* Log interaction form */}
      {adding && ['call','meeting','note'].includes(adding) && (
        <div className="bg-white border border-violet-100 rounded-xl p-3 space-y-2">
          <div className="flex gap-2">
            <button onClick={() => setDir('outbound')}
              className={`flex-1 text-sm font-bold py-1.5 rounded-xl border-2 transition ${dir === 'outbound' ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-200 text-slate-500'}`}>
              {adding === 'call' ? 'תיעוד שיחה יוצאת ↗' : 'יוצא ↗'}
            </button>
            <button onClick={() => setDir('inbound')}
              className={`flex-1 text-sm font-bold py-1.5 rounded-xl border-2 transition ${dir === 'inbound' ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-200 text-slate-500'}`}>
              {adding === 'call' ? 'תיעוד שיחה נכנסת ↙' : 'נכנס ↙'}
            </button>
          </div>
          <textarea autoFocus value={body} onChange={e => setBody(e.target.value)}
            className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 resize-none"
            rows={3} placeholder="תיאור... (או הקלטה קולית)" />
          <VoiceRecorder disabled={saving} onTranscript={t => setBody(b => b.trim() ? b.trim() + '\n' + t : t)} />
          <div className="flex gap-2">
            <button onClick={() => setAdding(null)} className="flex-1 border-2 border-slate-200 text-slate-500 text-base font-bold py-1.5 rounded-xl">ביטול</button>
            <button onClick={saveLog} disabled={saving || !body.trim()}
              className="flex-1 bg-violet-600 text-white text-base font-bold py-1.5 rounded-xl disabled:opacity-50">
              {saving ? '...' : 'שמור'}
            </button>
          </div>
        </div>
      )}

      {/* Follow-up task prompt */}
      {showFollowUp && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50" dir="rtl"
          onClick={() => setShowFollowUp(false)}>
          <div className="bg-white rounded-2xl shadow-2xl p-6 w-80 mx-4 space-y-4"
            onClick={e => e.stopPropagation()}>
            <p className="text-lg font-black text-slate-800 text-center">הוסף משימת מעקב?</p>
            <p className="text-sm text-slate-500 text-center">האחראי יוגדר אוטומטית אליך</p>
            <div className="flex gap-3">
              <button onClick={() => { setShowFollowUp(false); const cu = JSON.parse(localStorage.getItem('crm_user') || '{}'); onAddTask(cu.id); }}
                className="flex-1 py-3 rounded-2xl font-bold text-white text-base bg-violet-600 hover:bg-violet-700">
                כן, הוסף משימה
              </button>
              <button onClick={() => setShowFollowUp(false)}
                className="flex-1 py-3 rounded-2xl font-bold text-slate-600 text-base border-2 border-slate-200">
                לא תודה
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feed */}
      {timeline.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-4">אין פעילות עדיין</p>
      ) : (
        <div className="space-y-2">
          {timeline.map(item => {
            const meta = TYPE_META[item.type] || { icon: '💬', label: item.type, bg: 'bg-slate-100', text: 'text-slate-600' };
            const isIn = item.direction === 'inbound';
            return (
              <div key={item.id} className="bg-white border border-slate-100 rounded-xl px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 text-sm text-slate-400">
                    <span>{formatFull(item._time)}</span>
                    {item.author && <span>· {item.author}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 shrink-0 max-w-full">
                    <span className={`text-sm font-semibold px-2 py-0.5 rounded-full ${isIn ? 'bg-sky-100 text-sky-700' : 'bg-slate-100 text-slate-600'}`}>
                      {isIn ? '↙ נכנס' : '↗ יוצא'}
                    </span>
                    <span className={`text-sm font-semibold px-2 py-0.5 rounded-full ${meta.bg} ${meta.text}`}>
                      {meta.icon} {meta.label}
                    </span>
                    {item.type === 'whatsapp' && !isIn && item.contact_value && (() => {
                      const lastN = p => (p || '').replace(/\D/g, '').slice(-9);
                      const isPrimary = lastN(item.contact_value) === lastN(lead?.phone);
                      const name = allPhoneLabels[item.contact_value]
                        || (isPrimary ? (lead?.event_name || lead?.name) : null);
                      return (
                        <span className="text-xs text-slate-400 font-medium">
                          {name ? `${name} (${item.contact_value})` : item.contact_value}
                        </span>
                      );
                    })()}
                    {item.type === 'whatsapp' && isIn && item.contact_value && allPhones.length > 1 && (() => {
                      const label = allPhoneLabels[item.contact_value];
                      return (
                        <span className="text-xs text-slate-400 font-medium">
                          {label ? `${label} (${item.contact_value})` : item.contact_value}
                        </span>
                      );
                    })()}
                    {item.id.startsWith('i-') && ['call','meeting','note'].includes(item.type) && (
                      <button
                        onClick={() => { setEditingInteractionId(item.id); setEditInteractionBody(item.body); }}
                        className="text-slate-300 hover:text-violet-500 transition text-xs px-1"
                        title="ערוך"
                      >✏️</button>
                    )}
                  </div>
                </div>
                {editingInteractionId === item.id ? (
                  <div className="mt-1">
                    <textarea
                      autoFocus
                      value={editInteractionBody}
                      onChange={e => setEditInteractionBody(e.target.value)}
                      rows={3}
                      className="w-full border border-violet-300 rounded-xl px-3 py-2 text-sm text-slate-700 resize-none focus:outline-none focus:border-violet-500"
                    />
                    <div className="flex gap-2 mt-1.5">
                      <button
                        onClick={() => saveInteractionEdit(item.id.replace('i-', ''))}
                        disabled={!editInteractionBody.trim()}
                        className="px-3 py-1 rounded-lg text-xs font-black text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-40"
                      >שמור</button>
                      <button
                        onClick={() => { setEditingInteractionId(null); setEditInteractionBody(''); }}
                        className="px-3 py-1 rounded-lg text-xs font-bold text-slate-500 border border-slate-200 hover:bg-slate-50"
                      >ביטול</button>
                    </div>
                  </div>
                ) : (
                  <BodyWithFile body={item.body} />
                )}
                {isIn && (
                  <div className="mt-1.5">
                    {translations[item.id] ? (
                      <div className="text-sm text-slate-600 bg-blue-50 border border-blue-100 rounded-lg px-2 py-1.5 whitespace-pre-wrap">
                        <span className="text-xs text-blue-400 font-semibold block mb-0.5">תרגום לעברית:</span>
                        {translations[item.id]}
                      </div>
                    ) : (
                      <button
                        onClick={() => translateItem(item.id, item.body)}
                        disabled={translating[item.id]}
                        className="text-xs font-semibold px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-500 hover:text-blue-600 transition disabled:opacity-50">
                        {translating[item.id] ? '...' : '🌐 תרגם לעברית'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ── QUICK ADD TASK (inline in info tab) ── */
function QuickAddTask({ leadId, users, onAdded, tasks, completeTask }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle]   = useState('');
  const [saving, setSaving] = useState(false);
  const openTasks = tasks.filter(t => !t.completed_at);

  async function save() {
    if (!title.trim()) return;
    setSaving(true);
    await api.post(`/leads/${leadId}/tasks`, { title });
    setTitle(''); setAdding(false);
    await onAdded();
    setSaving(false);
  }

  return (
    <div className="space-y-2">
      {openTasks.slice(0, 3).map(task => (
        <div key={task.id} className="flex items-center gap-2 bg-white rounded-xl px-3 py-2 border border-slate-100">
          <button onClick={() => completeTask(task.id)}
            className="shrink-0 w-5 h-5 rounded-full border-2 border-slate-300 hover:border-violet-400 flex items-center justify-center transition" />
          <p className="flex-1 text-base text-slate-700 text-right">{task.title}</p>
          {task.due_at && <span className="text-sm text-slate-400 shrink-0">{formatFull(task.due_at)}</span>}
        </div>
      ))}
      {openTasks.length === 0 && !adding && (
        <p className="text-sm text-slate-400 text-center py-1">אין משימות פתוחות</p>
      )}
      {adding ? (
        <div className="flex gap-2">
          <button onClick={() => { setAdding(false); setTitle(''); }}
            className="shrink-0 border-2 border-slate-200 text-slate-500 text-sm font-bold px-3 py-2 rounded-xl">ביטול</button>
          <button onClick={save} disabled={saving || !title.trim()}
            className="shrink-0 bg-violet-600 text-white text-sm font-bold px-3 py-2 rounded-xl disabled:opacity-50">
            {saving ? '...' : 'הוסף'}
          </button>
          <input autoFocus value={title} onChange={e => setTitle(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && save()}
            className="flex-1 border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 text-right"
            placeholder="כותרת המשימה..." />
        </div>
      ) : (
        <button onClick={() => setAdding(true)}
          className="w-full border-2 border-dashed border-slate-200 text-slate-400 hover:border-violet-300 hover:text-violet-600 text-sm font-bold py-2 rounded-xl transition">
          + משימה חדשה
        </button>
      )}
    </div>
  );
}

/* ── TASKS TAB ── */
function TasksTab({ leadId, tasks, users, onUpdated, completeTask, onTaskAction, onAddTask }) {
  const now = new Date();
  const [editingTask, setEditingTask] = useState(null);

  async function handleDelete(e, taskId) {
    e.stopPropagation();
    if (!window.confirm('למחוק את המשימה?')) return;
    await api.delete(`/tasks/${taskId}`);
    onUpdated();
  }

  return (
    <div className="max-w-2xl mx-auto p-4 space-y-3">
      <button onClick={onAddTask}
        className="w-full text-base font-bold py-2.5 rounded-xl border-2 border-dashed border-slate-200 text-slate-400 hover:border-violet-300 hover:text-violet-600 transition">
        + משימה חדשה
      </button>

      {tasks.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-base">אין משימות</div>
      ) : (
        <div className="space-y-2">
          {tasks.map(task => {
            const isOverdue = !task.completed_at && task.due_at && new Date(task.due_at) <= now;
            return (
              <div key={task.id}
                onClick={() => !task.completed_at && onTaskAction(task)}
                className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition ${
                  task.completed_at ? 'bg-slate-50 border-slate-100 opacity-60 cursor-default' :
                  isOverdue ? 'bg-red-50 border-red-200 hover:bg-red-100' :
                  'bg-white border-slate-200 hover:border-violet-300 hover:bg-violet-50'
                }`}>
                <div className={`shrink-0 mt-0.5 w-6 h-6 rounded-full border-2 flex items-center justify-center text-sm ${
                  task.completed_at ? 'bg-emerald-500 border-emerald-500 text-white' :
                  isOverdue ? 'border-red-400' : 'border-slate-300'
                }`}>
                  {task.completed_at && '✓'}
                  {isOverdue && !task.completed_at && <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />}
                </div>
                <div className="flex-1 text-right">
                  <p className={`text-base font-semibold ${task.completed_at ? 'line-through text-slate-400' : isOverdue ? 'text-red-700' : 'text-slate-700'}`}>
                    {task.title}
                  </p>
                  <div className="flex gap-3 mt-0.5 text-sm text-slate-400 flex-wrap justify-end">
                    {task.due_at && <span className={isOverdue ? 'text-red-500 font-semibold' : ''}>📅 {formatFull(task.due_at)}</span>}
                    {task.assigned_name && <span>👤 {task.assigned_name}</span>}
                    {task.completed_at && <span>✓ {formatFull(task.completed_at)}</span>}
                    {task.result && <span className="text-violet-700">💬 {task.result}</span>}
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                  <button onClick={e => { e.stopPropagation(); setEditingTask(task); }}
                    className="text-slate-400 hover:text-violet-600 text-sm px-1">✏️</button>
                  <button onClick={e => handleDelete(e, task.id)}
                    className="text-slate-400 hover:text-red-500 text-sm px-1">🗑</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingTask && (
        <TaskEditModal task={editingTask} users={users}
          onSaved={() => { setEditingTask(null); onUpdated(); }}
          onClose={() => setEditingTask(null)} />
      )}
    </div>
  );
}

/* ── WHATSAPP TAB ── */
const TEMP_META = {
  hot:  { label: 'חם', cls: 'bg-red-100 text-red-700',       emoji: '🔥' },
  warm: { label: 'פושר', cls: 'bg-amber-100 text-amber-700', emoji: '🌤️' },
  cold: { label: 'קר', cls: 'bg-sky-100 text-sky-700',       emoji: '❄️' },
};

// "בקשה לחשבונית" (Phase 151): a deposit / full payment was marked as received in this card —
// who marked it, the payment proof, where the invoice details stand, and "הפק חשבונית מס קבלה".
const SIGNAL_KIND = { deposit: 'מקדמה', full_payment: 'תשלום מלא' };
function PaymentSignalBanner({ signal, onMakeReceipt, onResolved }) {
  const [busy, setBusy] = useState(false);
  const when = signal.said_at ? new Date(signal.said_at).toLocaleDateString('he-IL') : '';
  const marked = signal.detected_at ? new Date(signal.detected_at).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const kind = SIGNAL_KIND[signal.kind] || 'תשלום';
  async function dismiss() {
    setBusy(true);
    try { await api.post(`/payment-signals/${signal.id}/dismiss`); onResolved(); }
    catch { alert('שגיאה'); setBusy(false); }
  }
  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 flex flex-col gap-2" dir="rtl">
      <div className="flex items-start gap-2">
        <span className="text-xl leading-none">🧾</span>
        <div className="flex-1 min-w-0">
          <p className="font-black text-amber-900 text-sm">
            בקשה לחשבונית מס קבלה · {kind}{signal.amount ? ` ₪${Number(signal.amount).toLocaleString('he-IL')}` : ''}
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 text-xs text-amber-900/90 mt-1">
            <dt className="text-amber-800/70">תשלום</dt><dd>{[when, signal.method].filter(Boolean).join(' · ') || '—'}</dd>
            <dt className="text-amber-800/70">סומן ע"י</dt><dd>{[signal.marked_by_name || 'לא ידוע', marked].filter(Boolean).join(' · ')}</dd>
            <dt className="text-amber-800/70">אסמכתא</dt><dd><ProofLine sig={signal} /></dd>
            <dt className="text-amber-800/70">פרטי חשבונית</dt><dd><InvoiceDetailsStatus sig={signal} /></dd>
          </dl>
        </div>
      </div>
      <div className="flex gap-2 flex-wrap">
        <button onClick={onMakeReceipt} disabled={busy}
          className="text-xs px-3 py-1.5 rounded-lg bg-amber-500 text-white font-bold hover:bg-amber-600 transition disabled:opacity-50">
          הפק חשבונית מס קבלה ←
        </button>
        <button onClick={dismiss} disabled={busy}
          className="text-xs px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800 font-bold bg-white hover:bg-amber-100 transition disabled:opacity-50">
          לא רלוונטי
        </button>
      </div>
    </div>
  );
}

// AI deal advisor: temperature + evidence + next action (with one-click task / meeting) + a ready-to-send draft
function DealAdvisor({ leadId, onUseDraft, onCreateTask, onScheduleMeeting }) {
  const [advice, setAdvice]   = useState(undefined); // undefined=loading, null=none yet
  const [busy, setBusy]       = useState(false);

  useEffect(() => {
    let alive = true;
    api.get(`/sales/leads/${leadId}/advice`)
      .then(r => { if (alive) setAdvice(r.data.advice || null); })
      .catch(() => { if (alive) setAdvice(null); });
    return () => { alive = false; };
  }, [leadId]);

  async function generate() {
    setBusy(true);
    try {
      const { data } = await api.post(`/sales/leads/${leadId}/advice`);
      setAdvice(data.advice);
    } catch (err) {
      alert(err.response?.data?.error || 'שגיאה בניתוח');
    } finally { setBusy(false); }
  }

  const t = advice && TEMP_META[advice.temperature] ? TEMP_META[advice.temperature] : null;

  return (
    <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4">
      <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-black text-slate-800">🤖 יועץ עסקה</span>
          {t && <span className={`text-xs font-bold rounded-full px-2 py-0.5 ${t.cls}`}>{t.emoji} {t.label}</span>}
          {advice?.deal_value > 0 && (
            <span className="text-xs font-bold rounded-full px-2 py-0.5 bg-white border border-violet-200 text-violet-800">
              ₪{Number(advice.deal_value).toLocaleString('he-IL')}
            </span>
          )}
        </div>
        <button onClick={generate} disabled={busy}
          className="text-xs px-3 py-1 rounded-lg bg-violet-600 text-white font-bold hover:bg-violet-700 transition disabled:opacity-50">
          {busy ? 'מנתח...' : advice ? 'רענן ניתוח' : 'נתח את הליד'}
        </button>
      </div>

      {advice === undefined ? (
        <p className="text-xs text-slate-400">טוען...</p>
      ) : !advice ? (
        <p className="text-xs text-slate-500">לחץ "נתח את הליד" כדי לקבל סיכום, המלצה לפעולה וטיוטת הודעה.</p>
      ) : (
        <div className="space-y-2.5 text-sm">
          {advice.headline && <p className="font-bold text-slate-800">{advice.headline}</p>}
          {advice.summary && <p className="text-slate-600 whitespace-pre-wrap">{advice.summary}</p>}
          {advice.evidence?.length > 0 && (
            <ul className="space-y-0.5">
              {advice.evidence.map((e, i) => (
                <li key={i} className="text-xs text-slate-600 flex gap-1.5"><span className="text-violet-500 shrink-0">◆</span><span>{e}</span></li>
              ))}
            </ul>
          )}
          {advice.next_action && (
            <div className="bg-white rounded-xl border border-violet-200 p-2.5">
              <p className="text-slate-700"><span className="font-bold text-violet-700">הצעד הבא: </span>{advice.next_action}</p>
              {(advice.suggested_task || advice.suggest_meeting) && (
                <div className="flex gap-2 flex-wrap mt-2">
                  {advice.suggested_task?.title && onCreateTask && (
                    <button onClick={() => onCreateTask(advice.suggested_task.title, advice.suggested_task.due_in_days)}
                      className="text-xs px-3 py-1.5 rounded-lg bg-violet-600 text-white font-bold hover:bg-violet-700 transition">
                      ✅ צור משימה: {advice.suggested_task.title.length > 34 ? advice.suggested_task.title.slice(0, 34) + '…' : advice.suggested_task.title}
                    </button>
                  )}
                  {advice.suggest_meeting && onScheduleMeeting && (
                    <button onClick={onScheduleMeeting}
                      className="text-xs px-3 py-1.5 rounded-lg border border-violet-300 text-violet-700 bg-white font-bold hover:bg-violet-50 transition">
                      📅 קבע פגישה
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {advice.draft_message && (
            <div className="bg-white rounded-xl border border-slate-200 p-2.5">
              <p className="text-xs font-bold text-slate-500 mb-1">טיוטת הודעה</p>
              <p className="text-sm text-slate-700 whitespace-pre-wrap">{advice.draft_message}</p>
              <button onClick={() => onUseDraft(advice.draft_message)}
                className="mt-2 text-xs px-3 py-1.5 rounded-lg bg-green-600 text-white font-bold hover:bg-green-700 transition">
                השתמש בטיוטה →
              </button>
            </div>
          )}
          {advice.generated_at && (
            <p className="text-[11px] text-slate-400">נוצר {new Date(advice.generated_at).toLocaleString('he-IL')} · ה-AI מנסח טיוטות בלבד — שום הודעה לא נשלחת בלי אישורך</p>
          )}
        </div>
      )}
    </div>
  );
}

// WhatsApp chat bubble: plain text + [[FILE:id|name]] markers rendered as a voice-note player
// or a file button (the raw marker used to show up as text).
export function WaBubbleBody({ body }) {
  if (!body) return null;
  const FILE_RE = /\[\[FILE:([^\|]+)\|([^\]]+)\]\]/g;
  const files = [...body.matchAll(FILE_RE)].map(m => ({ id: m[1], name: m[2] }));
  const text = body.replace(FILE_RE, '').trim();
  return (
    <div>
      {text && <p className="wrap-anywhere">{text}</p>}
      {files.map((f, i) => isAudioFile(f.name) ? (
        <VoiceNotePlayer key={i} fileId={f.id} />
      ) : (
        <span key={i} className="inline-flex items-center gap-1 mt-1.5 max-w-full">
          <button
            onClick={e => { e.stopPropagation(); openFile(f.id, { filename: f.name }); }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-violet-50 border border-slate-200 hover:border-violet-300 text-sm font-semibold text-slate-700 hover:text-violet-700 transition min-w-0 wrap-anywhere">
            {fileIconByExt(f.name)} {f.name}
          </button>
          <FileActions fileRef={leadFileRef(f.id)} filename={f.name} size="xs" />
        </span>
      ))}
    </div>
  );
}

function WhatsAppTab({ leadId, allPhones, allPhoneLabels = {}, allEmails = [], leadFiles = [], messages = [], onSent, initialDraft = null }) {
  const [adding, setAdding]           = useState(null); // null | 'wa_send' | 'email_send'
  const [body, setBody]               = useState('');
  // Seed the composer when the AI advisor pushes a draft (ts makes re-seeding the same text work)
  useEffect(() => { if (initialDraft?.text) setBody(initialDraft.text); }, [initialDraft?.ts]);
  const [attachments, setAttachments] = useState([]);
  const [drivePickerFor, setDrivePickerFor] = useState(null);
  const [waPhone, setWaPhone]         = useState(allPhones[0] || '');
  const [emailTo, setEmailTo]         = useState(allEmails[0] || '');
  const [subject, setSubject]         = useState('');
  const [saving, setSaving]           = useState(false);
  const [confirmWA, setConfirmWA]     = useState(false);
  const [draggingWA, setDraggingWA]   = useState(false);
  const [draggingEmail, setDraggingEmail] = useState(false);
  const [showLeadFiles, setShowLeadFiles] = useState(false);
  const [aiLoading, setAiLoading]     = useState(null);
  const fileRef = useRef();
  const phone = allPhones[0] || null;

  async function aiAction(action) {
    setAiLoading(action);
    try {
      if (action === 'translate') {
        const { data } = await api.post('/ai/translate', { text: body, to: 'en' });
        setBody(data.result);
      } else if (action === 'reply') {
        const { data } = await api.post('/ai/reply', { leadId });
        setBody(data.result);
      } else if (action === 'improve') {
        const { data } = await api.post('/ai/improve', { text: body });
        setBody(data.result);
      }
    } catch { alert('שגיאה בבקשת ה-AI'); }
    setAiLoading(null);
  }

  function openAdding(type) {
    setAdding(adding === type ? null : type);
    setBody(''); setAttachments([]);
    setWaPhone(allPhones[0] || '');
    setEmailTo(allEmails[0] || ''); setSubject('');
  }

  async function sendWA() {
    if (!body.trim() && !attachments.length) return;
    setSaving(true);
    const progress = { textSent: false, filesSent: 0, failedName: '' };
    try {
      if (!attachments.length) {
        await api.post('/whatsapp/send', { leadId, message: body, phone: waPhone || undefined });
      } else {
        if (body.trim()) {
          await api.post('/whatsapp/send', { leadId, message: body, phone: waPhone || undefined });
          progress.textSent = true;
        }
        for (let i = 0; i < attachments.length; i++) {
          if (i > 0) await new Promise(r => setTimeout(r, 2000));
          const att = attachments[i];
          const fd = new FormData();
          fd.append('leadId', leadId);
          fd.append('message', '');
          if (waPhone) fd.append('phone', waPhone);
          if (att.type === 'local') fd.append('file', att.file);
          else if (att.type === 'drive') fd.append('driveFileId', att.fileId);
          else if (att.type === 'lead_file') fd.append('leadFileId', att.fileId);
          progress.failedName = att.name || att.file?.name || att.filename || '';
          await api.post('/whatsapp/send-file', fd);
          progress.filesSent++; progress.failedName = '';
        }
      }
      setBody(''); setAttachments([]); setAdding(null);
      await onSent();
    } catch (err) {
      alert(waSendErrorText(err, progress));
      // What already went out must not be sent again on the next try.
      if (progress.textSent) setBody('');
      if (progress.filesSent) setAttachments(list => list.slice(progress.filesSent));
      if (progress.textSent || progress.filesSent) { try { await onSent(); } catch {} }
    }
    setSaving(false);
  }

  async function sendEmail() {
    if (!emailTo.trim() || !body.trim()) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('to', emailTo);
      fd.append('subject', subject || '(ללא נושא)');
      fd.append('body', body);
      const driveIds = [];
      for (const att of attachments) {
        if (att.type === 'local') fd.append('files', att.file);
        else driveIds.push(att.fileId);
      }
      if (driveIds.length) fd.append('driveFileIds', JSON.stringify(driveIds));
      await api.post(`/leads/${leadId}/email/send`, fd);
      setBody(''); setAttachments([]); setAdding(null);
      await onSent();
    } catch (err) { alert(err.response?.data?.error || 'שגיאה בשליחת המייל'); }
    setSaving(false);
  }

  // Newest first (Oran, 2026-10-14): the latest message sits at the top, no scrolling down.
  const waMessages = messages.filter(m => m.channel === 'whatsapp').slice().reverse();

  return (
    <div className="flex flex-col h-full">
      <input ref={fileRef} type="file" multiple className="hidden"
        onChange={e => { Array.from(e.target.files).forEach(f => setAttachments(a => [...a, { type: 'local', file: f }])); e.target.value = ''; }} />

      {/* Message history */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-2 max-w-2xl mx-auto w-full">
        {waMessages.length === 0
          ? <div className="text-center py-12 text-slate-400 text-base">אין הודעות וואטסאפ</div>
          : waMessages.map(m => (
            <div key={m.id} className={`flex ${m.direction === 'outbound' ? 'justify-start' : 'justify-end'}`}>
              <div className={`max-w-[75%] min-w-0 rounded-2xl px-3 py-2 text-base ${m.direction === 'outbound' ? 'bg-green-600 text-white' : 'bg-slate-100 text-slate-800'}`}>
                <WaBubbleBody body={m.body} />
                <p className={`text-sm mt-1 ${m.direction === 'outbound' ? 'text-green-200' : 'text-slate-400'}`}>{formatFull(m.timestamp)}</p>
                {m.contact_value && (
                  <p className={`text-xs mt-0.5 ${m.direction === 'outbound' ? 'text-green-200' : 'text-slate-400'}`} dir="ltr">
                    {allPhoneLabels[m.contact_value]
                      ? `${allPhoneLabels[m.contact_value]} (${m.contact_value})`
                      : m.contact_value}
                  </p>
                )}
              </div>
            </div>
          ))}
      </div>

      {/* Send area */}
      <div className="border-t border-slate-100 p-3 max-w-2xl mx-auto w-full space-y-3">
        {!adding && (
          <div className="flex gap-2">
            <button onClick={() => openAdding('wa_send')} disabled={!phone}
              className="flex-1 bg-green-600 text-white font-bold py-2 rounded-xl text-sm disabled:opacity-40">
              שלח וואטסאפ
            </button>
            <button onClick={() => openAdding('email_send')}
              className="flex-1 bg-sky-600 text-white font-bold py-2 rounded-xl text-sm">
              שלח אימייל
            </button>
          </div>
        )}

        {/* WA form */}
        {adding === 'wa_send' && (
          <div className="bg-white border border-green-100 rounded-xl p-3 space-y-2">
            {allPhones.length > 1 ? (
              <ContactCheckList title="שלח לנייד:" options={allPhones} labels={allPhoneLabels}
                value={waPhone} onChange={setWaPhone} />
            ) : (
              <p className="text-sm text-slate-500 font-semibold text-right">שלח ל: {phone || '(אין מספר)'}</p>
            )}
            <textarea autoFocus value={body} onChange={e => setBody(e.target.value)}
              className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-green-400 resize-none"
              rows={3} placeholder="הודעה..." />
            <AiButtons onAction={aiAction} aiLoading={aiLoading} hasBody={!!body.trim()} />
            <div className="flex gap-2">
              <div
                onDragOver={e => { e.preventDefault(); setDraggingWA(true); }}
                onDragEnter={e => { e.preventDefault(); setDraggingWA(true); }}
                onDragLeave={() => setDraggingWA(false)}
                onDrop={e => { e.preventDefault(); setDraggingWA(false); Array.from(e.dataTransfer.files).forEach(f => setAttachments(a => [...a, { type: 'local', file: f }])); }}
                onClick={() => fileRef.current.click()}
                className={`flex-1 border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center cursor-pointer transition ${
                  draggingWA ? 'border-green-400 bg-green-50 text-green-600' : 'border-slate-200 text-slate-400 hover:border-green-300 hover:text-green-600'
                }`}>
                {draggingWA ? 'שחרר להוספה' : '+ מהמחשב / גרור לכאן'}
              </div>
              <button onClick={() => setDrivePickerFor('wa')}
                className="flex-1 border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center transition border-slate-200 text-slate-400 hover:border-green-300 hover:text-green-600">
                מ-Google Drive
              </button>
              {leadFiles.length > 0 && (
                <button onClick={() => setShowLeadFiles(v => !v)}
                  className={`flex-1 border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center transition ${
                    showLeadFiles ? 'border-green-400 bg-green-50 text-green-600' : 'border-slate-200 text-slate-400 hover:border-green-300 hover:text-green-600'
                  }`}>
                  מקבצים שנשלחו
                </button>
              )}
            </div>
            {showLeadFiles && (
              <div className="border-2 border-slate-200 rounded-xl p-2 space-y-1 max-h-40 overflow-y-auto">
                {leadFiles.map(f => (
                  <button key={f.id}
                    onClick={() => { setAttachments(a => [...a, { type: 'lead_file', fileId: f.id, filename: f.filename }]); setShowLeadFiles(false); }}
                    className="w-full text-right text-sm text-slate-700 hover:bg-slate-50 px-2 py-1 rounded-lg truncate block">
                    {f.filename}
                  </button>
                ))}
              </div>
            )}
            {attachments.length > 0 && (
              <div className="space-y-1">
                {attachments.map((att, i) => (
                  <div key={i} className="flex items-center justify-between bg-green-50 border border-green-200 rounded-lg px-2.5 py-1.5 text-xs">
                    <span className="truncate text-green-800">📎 {att.type === 'local' ? att.file.name : att.filename ?? att.name}</span>
                    <button onClick={() => setAttachments(a => a.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600 mr-1 shrink-0">&times;</button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={() => setAdding(null)} className="flex-1 border-2 border-slate-200 text-slate-500 text-base font-bold py-1.5 rounded-xl">ביטול</button>
              <button onClick={() => setConfirmWA(true)} disabled={saving || (!body.trim() && !attachments.length) || !waPhone}
                className="flex-1 bg-green-600 text-white text-base font-bold py-1.5 rounded-xl disabled:opacity-50">
                {saving ? '...' : 'שלח'}
              </button>
            </div>
          </div>
        )}

        {/* Email form */}
        {adding === 'email_send' && (
          <div className="bg-white border border-sky-100 rounded-xl p-3 space-y-2">
            {allEmails.length > 1 ? (
              <ContactCheckList title="שלח לאימייל:" options={allEmails}
                value={emailTo} onChange={setEmailTo} />
            ) : (
              <input value={emailTo} onChange={e => setEmailTo(e.target.value)}
                className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-sky-400"
                placeholder="אימייל נמען..." dir="ltr" />
            )}
            <input value={subject} onChange={e => setSubject(e.target.value)}
              className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-sky-400"
              placeholder="נושא..." />
            <textarea autoFocus value={body} onChange={e => setBody(e.target.value)}
              className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-sky-400 resize-none"
              rows={4} placeholder="תוכן ההודעה..." />
            <AiButtons onAction={aiAction} aiLoading={aiLoading} hasBody={!!body.trim()} />
            <div className="flex gap-2">
              <div
                onDragOver={e => { e.preventDefault(); setDraggingEmail(true); }}
                onDragEnter={e => { e.preventDefault(); setDraggingEmail(true); }}
                onDragLeave={() => setDraggingEmail(false)}
                onDrop={e => { e.preventDefault(); setDraggingEmail(false); Array.from(e.dataTransfer.files).forEach(f => setAttachments(a => [...a, { type: 'local', file: f }])); }}
                onClick={() => fileRef.current.click()}
                className={`flex-1 border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center cursor-pointer transition ${
                  draggingEmail ? 'border-sky-400 bg-sky-50 text-sky-600' : 'border-slate-200 text-slate-400 hover:border-sky-300 hover:text-sky-600'
                }`}>
                {draggingEmail ? 'שחרר להוספה' : '+ מהמחשב / גרור לכאן'}
              </div>
              <button onClick={() => setDrivePickerFor('email')}
                className="flex-1 border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center transition border-slate-200 text-slate-400 hover:border-sky-300 hover:text-sky-600">
                מ-Google Drive
              </button>
            </div>
            {attachments.length > 0 && (
              <div className="space-y-1">
                {attachments.map((att, i) => (
                  <div key={i} className="flex items-center justify-between bg-sky-50 border border-sky-200 rounded-lg px-2.5 py-1.5 text-xs">
                    <span className="truncate text-sky-800">📎 {att.type === 'local' ? att.file.name : att.name}</span>
                    <button onClick={() => setAttachments(a => a.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600 mr-1 shrink-0">&times;</button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={() => setAdding(null)} className="flex-1 border-2 border-slate-200 text-slate-500 text-base font-bold py-1.5 rounded-xl">ביטול</button>
              <button onClick={sendEmail} disabled={saving || !emailTo.trim() || !body.trim()}
                className="flex-1 bg-sky-600 text-white text-base font-bold py-1.5 rounded-xl disabled:opacity-50">
                {saving ? '...' : 'שלח'}
              </button>
            </div>
          </div>
        )}

        {drivePickerFor && (
          <DriveFilePicker
            onSelect={files => setAttachments(a => [...a, ...files])}
            onClose={() => setDrivePickerFor(null)}
          />
        )}
      </div>

      {confirmWA && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50" onClick={() => setConfirmWA(false)}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-80 mx-4 text-right space-y-3" onClick={e => e.stopPropagation()}>
            <p className="font-bold text-slate-800 text-base">האם אתה בטוח שאתה רוצה לשלוח את הודעת הוואטסאפ?</p>
            <div className="flex gap-2">
              <button onClick={() => setConfirmWA(false)}
                className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl">לא</button>
              <button onClick={() => { setConfirmWA(false); sendWA(); }}
                className="flex-1 bg-green-600 text-white font-bold py-2 rounded-xl">כן, שלח</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── SHARED ── */
// Extra phone numbers inside the edit form. They are separate rows (lead_contacts), so
// add/remove hit the API right away — the main form's "שמור" is not needed for them.
function ExtraPhonesEdit({ leadId, contacts, onChanged, cls }) {
  const phones = contacts.filter(c => c.type === 'phone');
  const [value, setValue] = useState('');
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  async function add() {
    if (!value.trim()) return;
    setSaving(true);
    try {
      await api.post(`/leads/${leadId}/contacts`, { type: 'phone', value: value.trim(), label: label.trim() || undefined });
      setValue(''); setLabel('');
      await onChanged();
    } catch {}
    setSaving(false);
  }
  async function remove(id) { await api.delete(`/leads/${leadId}/contacts/${id}`); await onChanged(); }
  return (
    <div className="col-span-2">
      <label className="text-sm text-slate-500">טלפונים נוספים</label>
      <div className="space-y-1.5 mt-0.5">
        {phones.map(c => (
          <div key={c.id} className="flex items-center gap-2 bg-slate-50 rounded-xl px-3 py-1.5 border border-slate-200 min-w-0">
            {c.label && <span className="text-sm font-semibold text-slate-500 min-w-0 max-w-[45%] truncate" title={c.label}>{c.label}</span>}
            <span className="flex-1 min-w-0 text-base text-slate-700 truncate" dir="ltr">{c.value}</span>
            <button type="button" onClick={() => remove(c.id)} className="text-slate-300 hover:text-red-400 text-sm px-1 shrink-0">🗑️</button>
          </div>
        ))}
        {/* Narrow name, wide phone, and the button on its own row: with all three on one line the
            phone box shrank to a dot on a phone screen (`cls` carries w-full, so widths are set here). */}
        <div className="flex gap-2">
          <input value={label} onChange={e => setLabel(e.target.value)} className={cls} style={{ width: '32%' }} placeholder="שם" />
          <input value={value} onChange={e => setValue(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), add())}
            type="tel" className={cls + ' text-right'} style={{ width: 'auto', flex: '1 1 0%', minWidth: 0 }} placeholder="מספר טלפון נוסף" dir="ltr" />
        </div>
        <button type="button" onClick={add} disabled={saving || !value.trim()}
          className="w-full bg-violet-600 text-white text-sm font-bold py-2 rounded-xl disabled:opacity-50">{saving ? '…' : '+ הוסף טלפון'}</button>
      </div>
    </div>
  );
}

function InfoRow({ label, children }) {
  return (
    <div className="bg-white rounded-xl px-3 py-2 border border-slate-100">
      <p className="text-sm text-slate-400 font-semibold mb-0.5">{label}</p>
      <div className="text-slate-700 font-medium text-base min-w-0 wrap-anywhere">{children}</div>
    </div>
  );
}

function EditForm({ form, setForm, users, onSave, onCancel, leadId, contacts = [], onContactsChanged = () => {} }) {
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 transition bg-white';
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div><label className="text-sm text-slate-500">שם</label><input value={form.name || ''} onChange={e => set('name', e.target.value)} className={cls} /></div>
        <div><label className="text-sm text-slate-500">טלפון</label><input value={form.phone || ''} onChange={e => set('phone', e.target.value)} className={cls} dir="ltr" /></div>
        {leadId && <ExtraPhonesEdit leadId={leadId} contacts={contacts} onChanged={onContactsChanged} cls={cls} />}
        <div className="col-span-2"><label className="text-sm text-slate-500">שם האירוע</label><input value={form.event_name || ''} onChange={e => set('event_name', e.target.value)} className={cls} placeholder="שם האירוע" /></div>
        <div><label className="text-sm text-slate-500">אימייל</label><input value={form.email || ''} onChange={e => set('email', e.target.value)} className={cls} dir="ltr" /></div>
        <div><label className="text-sm text-slate-500">תאריך אירוע</label>
          <PickerDateInput
            value={parseDateIL(form.event_date_text || '') || (form.event_date ? String(form.event_date).slice(0, 10) : '')}
            onChange={iso => setForm(f => ({ ...f, event_date: iso || null, event_date_text: iso ? iso.split('-').reverse().join('/') : '' }))}
            className={cls} />
        </div>
        <div><label className="text-sm text-slate-500">שעת האירוע</label><PickerTimeInput value={form.event_time || ''} onChange={v => set('event_time', v)} className={cls} /></div>
        <div><label className="text-sm text-slate-500">שעת סיום</label><PickerTimeInput value={form.event_end_time || ''} onChange={v => set('event_end_time', v)} className={cls} /></div>
        <div><label className="text-sm text-slate-500">סוג אירוע</label>
          <select
            value={EVENT_TYPES.includes(form.event_type) || !form.event_type ? (form.event_type || '') : 'אחר'}
            onChange={e => set('event_type', e.target.value)}
            className={cls}>
            <option value="">בחר...</option>
            {EVENT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          {(form.event_type === 'אחר' || (form.event_type && !EVENT_TYPES.includes(form.event_type))) && (
            <input
              value={form.event_type === 'אחר' ? '' : form.event_type}
              onChange={e => set('event_type', e.target.value || 'אחר')}
              className={`${cls} mt-1`}
              placeholder="פרט סוג אירוע..." />
          )}</div>
        <div><label className="text-sm text-slate-500">מוזמנים</label><input type="text" inputMode="numeric" dir="ltr" value={form.guest_count || ''} onChange={e => set('guest_count', e.target.value)} className={cls + ' text-right'} placeholder="100 או 100-120" /></div>
        <div><label className="text-sm text-slate-500">תקציב</label><input type="text" value={form.budget || ''} onChange={e => set('budget', e.target.value)} className={cls} /></div>
        <div><label className="text-sm text-slate-500">עדיפות</label>
          <select value={form.priority || 'normal'} onChange={e => set('priority', e.target.value)} className={cls}>
            <option value="normal">רגיל</option><option value="hot">🔥 חם</option><option value="urgent">⚡ דחוף</option><option value="cold">❄️ קר</option>
          </select></div>
        <div className="col-span-2"><label className="text-sm text-slate-500">אחראי</label>
          <select value={form.assigned_to || ''} onChange={e => set('assigned_to', e.target.value)} className={cls}>
            <option value="">ללא</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.display_name}</option>)}
          </select></div>
        <div className="col-span-2"><label className="text-sm text-slate-500">תיאור</label>
          <textarea value={form.notes || ''} onChange={e => set('notes', e.target.value)} className={`${cls} resize-none`} rows={3} /></div>
      </div>
      <div className="flex gap-2">
        <button onClick={onCancel} className="flex-1 border-2 border-slate-200 text-slate-500 text-base font-bold py-2 rounded-xl">ביטול</button>
        <button onClick={onSave} className="flex-1 bg-violet-600 text-white text-base font-bold py-2 rounded-xl">שמור</button>
      </div>
    </div>
  );
}

function ProductionSection({ leadId, lead, onUpdated, users = [], proofKinds = [] }) {
  // Phase 151: ticking "מקדמה התקבלה" / "תשלום מלא התקבל" first asks for the payment proof
  const [proofKind, setProofKind] = useState(null);
  const [form, setForm] = useState({
    deposit_amount:         lead.deposit_amount         || '',
    deposit_date:           lead.deposit_date           ? lead.deposit_date.split('T')[0] : '',
    deposit_confirmed:      lead.deposit_confirmed      || false,
    full_payment_amount:    lead.full_payment_amount    || '',
    full_payment_date:      lead.full_payment_date      ? lead.full_payment_date.split('T')[0] : '',
    full_payment_confirmed: lead.full_payment_confirmed || false,
    production_manager_id:  lead.production_manager_id  ? String(lead.production_manager_id) : '',
    production_notes:       lead.production_notes       || '',
  });
  // אחראי הפקה — users with the production role (plus whoever is already set, so the value never disappears)
  const productionUsers = users.filter(u => {
    const r = u.roles?.length ? u.roles : [u.role];
    return r.includes('production') || r.includes('admin') || r.includes('manager') || String(u.id) === form.production_manager_id;
  });
  const [saving, setSaving]           = useState(false);
  const [balanceEdit, setBalanceEdit] = useState(false);
  const [balanceDraft, setBalanceDraft] = useState('');
  const [savingBalance, setSavingBalance] = useState(false);
  const [balanceData, setBalanceData] = useState({
    override: lead.remaining_balance_override,
    override_name: lead.remaining_balance_override_name,
    override_at: lead.remaining_balance_override_at,
  });
  const [contractTotal, setContractTotal] = useState(null);

  useEffect(() => {
    api.get(`/leads/${leadId}/event-brief`)
      .then(r => {
        const v = r.data?.auto?.contract_total;
        if (v != null && v !== '') setContractTotal(Number(v));
      })
      .catch(() => {});
  }, [leadId]);

  // Auto balance: contract total minus the deposit actually received (live)
  const autoBalance = contractTotal != null
    ? contractTotal - (Number(form.deposit_amount) || 0)
    : null;

  async function save() {
    setSaving(true);
    try {
      await api.patch(`/leads/${leadId}`, {
        ...form,
        deposit_amount:        form.deposit_amount        === '' ? null : form.deposit_amount,
        deposit_date:          form.deposit_date          === '' ? null : form.deposit_date,
        full_payment_amount:   form.full_payment_amount   === '' ? null : form.full_payment_amount,
        full_payment_date:     form.full_payment_date     === '' ? null : form.full_payment_date,
        production_manager_id: form.production_manager_id === '' ? null : Number(form.production_manager_id),
      });
      await onUpdated();
    } catch { alert('שגיאה בשמירה'); }
    setSaving(false);
  }

  async function saveBalance() {
    setSavingBalance(true);
    try {
      const { data } = await api.patch(`/leads/${leadId}/remaining-balance`, { amount: balanceDraft });
      const user = JSON.parse(localStorage.getItem('crm_user') || '{}');
      setBalanceData({ override: data.remaining_balance_override, override_name: user.display_name, override_at: data.remaining_balance_override_at });
      setBalanceEdit(false);
    } catch { alert('שגיאה בשמירה'); }
    setSavingBalance(false);
  }

  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 transition bg-white';

  const displayBalance = balanceData.override != null ? balanceData.override : autoBalance;
  const isManual = balanceData.override != null;
  const isAuto   = !isManual && autoBalance != null;

  // The proof was stored — save the marking right away (this is what opens the request)
  async function proofDone({ amount, date }) {
    const patch = proofKind === 'deposit'
      ? { deposit_amount: amount, deposit_date: date, deposit_confirmed: true }
      : { full_payment_amount: amount, full_payment_date: date, full_payment_confirmed: true };
    setProofKind(null);
    setForm(f => ({ ...f, ...patch }));
    try { await api.patch(`/leads/${leadId}`, patch); await onUpdated(); }
    catch { alert('שגיאה בשמירה'); }
  }

  return (
    <Section title="תשלומים">
      {proofKind && (
        <PaymentProofModal lead={lead} kind={proofKind}
          defaultAmount={proofKind === 'deposit' ? form.deposit_amount : form.full_payment_amount}
          defaultDate={proofKind === 'deposit' ? form.deposit_date : form.full_payment_date}
          onClose={() => setProofKind(null)} onDone={proofDone} />
      )}
      <div className="space-y-3">
        <div>
          <label className="text-sm text-slate-500 block mb-1">אחראי הפקה</label>
          <select value={form.production_manager_id}
            onChange={e => setForm(f => ({ ...f, production_manager_id: e.target.value }))}
            className={cls}>
            <option value="">— לא נבחר —</option>
            {productionUsers.map(u => <option key={u.id} value={u.id}>{u.display_name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-sm text-slate-500 block mb-1">סכום מקדמה (₪)</label>
            <input type="number" value={form.deposit_amount}
              onChange={e => setForm(f => ({ ...f, deposit_amount: e.target.value }))}
              className={cls} placeholder="0" />
          </div>
          <div>
            <label className="text-sm text-slate-500 block mb-1">תאריך מקדמה</label>
            <PickerDateInput value={form.deposit_date} onChange={v => setForm(f => ({ ...f, deposit_date: v }))} className={cls} />
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer justify-end">
          <span className="text-base font-semibold text-slate-700">מקדמה התקבלה</span>
          <input type="checkbox" checked={form.deposit_confirmed}
            onChange={e => {
              if (e.target.checked && !lead.deposit_confirmed && !proofKinds.includes('deposit')) { setProofKind('deposit'); return; }
              setForm(f => ({ ...f, deposit_confirmed: e.target.checked }));
            }}
            className="w-4 h-4 accent-violet-600" />
        </label>

        {/* תשלום מלא — same shape as the deposit; amount auto-filled from the signed contract (editable) */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-sm text-slate-500 block mb-1">סכום תשלום מלא (₪)</label>
            <input type="number" value={form.full_payment_amount}
              onChange={e => setForm(f => ({ ...f, full_payment_amount: e.target.value }))}
              className={cls} placeholder="0" />
          </div>
          <div>
            <label className="text-sm text-slate-500 block mb-1">תאריך תשלום מלא</label>
            <PickerDateInput value={form.full_payment_date} onChange={v => setForm(f => ({ ...f, full_payment_date: v }))} className={cls} />
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer justify-end">
          <span className="text-base font-semibold text-slate-700">תשלום מלא התקבל</span>
          <input type="checkbox" checked={form.full_payment_confirmed}
            onChange={e => {
              if (e.target.checked && !lead.full_payment_confirmed && !proofKinds.includes('full_payment')) { setProofKind('full_payment'); return; }
              setForm(f => ({ ...f, full_payment_confirmed: e.target.checked }));
            }}
            className="w-4 h-4 accent-violet-600" />
        </label>

        {/* יתרה לתשלום */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="flex items-center justify-between mb-1">
            <label className="text-sm text-slate-500 font-semibold">יתרה לתשלום (₪)</label>
            <button onClick={() => { setBalanceDraft(displayBalance ?? ''); setBalanceEdit(e => !e); }}
              className="text-xs text-violet-600 font-bold hover:underline">
              {balanceEdit ? 'ביטול' : 'ערוך'}
            </button>
          </div>
          {balanceEdit ? (
            <div className="flex gap-2">
              <input type="number" value={balanceDraft} onChange={e => setBalanceDraft(e.target.value)}
                className="flex-1 border-2 border-violet-300 rounded-xl px-3 py-1.5 text-base focus:outline-none focus:border-violet-500" />
              <button onClick={saveBalance} disabled={savingBalance}
                className="px-3 py-1.5 rounded-xl bg-violet-600 text-white text-sm font-bold disabled:opacity-50">
                {savingBalance ? '...' : 'שמור'}
              </button>
            </div>
          ) : (
            <>
              <p className="text-lg font-black text-slate-800">
                {displayBalance != null ? `₪${Number(displayBalance).toLocaleString('he-IL')}` : '—'}
              </p>
              {isManual && (
                <p className="text-[11px] text-slate-400 mt-0.5">
                  הוכנס ידנית ע"י {balanceData.override_name || 'משתמש'}
                </p>
              )}
              {isAuto && (
                <p className="text-[11px] text-slate-400 mt-0.5">מחושב אוטומטית: סה"כ החוזה פחות המקדמה שהתקבלה</p>
              )}
            </>
          )}
        </div>

        <div>
          <label className="text-sm text-slate-500 block mb-1">הערות</label>
          <textarea value={form.production_notes}
            onChange={e => setForm(f => ({ ...f, production_notes: e.target.value }))}
            ref={el => { if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }}
            className={`${cls} resize-none overflow-hidden`} rows={3} placeholder="הערות..." />
        </div>
        <button onClick={save} disabled={saving}
          className="w-full bg-violet-600 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
          {saving ? 'שומר...' : 'שמור'}
        </button>
      </div>
    </Section>
  );
}

function formatMeetingDateTime(isoStr) {
  const dt = new Date(isoStr);
  const date = dt.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Jerusalem' });
  const time = dt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem', hour12: false });
  return `${date} ${time}`;
}

function CalendarSection({ lead, leadId, editForm, calStatus, onUpdated, allPhones = [], allPhoneLabels = {} }) {
  const [marking, setMarking] = useState(false);
  const [syncWarning, setSyncWarning] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [pendingMark, setPendingMark] = useState(null);
  const [pendingUnmark, setPendingUnmark] = useState(false);
  const [meeting, setMeeting] = useState(null);
  const [showMeetingAction, setShowMeetingAction] = useState(false);
  useBackGuard(showMeetingAction, () => setShowMeetingAction(false));

  useEffect(() => {
    if (!lead?.meeting_event_id) { setMeeting(null); return; }
    api.get(`/calendar/meetings/${lead.meeting_event_id}/details`)
      .then(r => setMeeting(r.data))
      .catch(() => setMeeting(null));
  }, [lead?.meeting_event_id]);

  function handleMarkClick(type) {
    // Clicking the already-active button again = take the event off the calendar (after confirmation)
    if (calStatus?.type && calStatus.type === type) {
      setPendingUnmark(true);
      return;
    }
    const dateStr = editForm?.event_date_text || '';
    const timeStr = editForm?.event_time || '';

    if (!dateStr.trim() && !timeStr.trim()) {
      alert('צריך למלא את התאריך וזמן האירוע על מנת להכניס ליומן');
      return;
    }

    const parsedDate = parseDateIL(dateStr);
    const parsedTime = parseTimeIL(timeStr);

    if (!parsedDate && !parsedTime) {
      alert('התאריך והשעה לא ברורים — אנא הכנס תאריך בפורמט DD/MM/YYYY ושעה בפורמט HH:MM');
      return;
    }
    if (!parsedDate) {
      alert('התאריך לא ברור — אנא הכנס תאריך בפורמט DD/MM/YYYY');
      return;
    }
    if (!parsedTime) {
      alert('השעה לא ברורה — אנא הכנס שעה בפורמט HH:MM');
      return;
    }

    const [y, mo, d] = parsedDate.split('-');
    setPendingMark({ type, parsedDate, parsedTime, displayDate: `${d}/${mo}/${y}` });
  }

  async function confirmMark() {
    const { type, parsedDate, parsedTime } = pendingMark;
    setPendingMark(null);
    setMarking(true);
    setSyncWarning(false);
    setSyncError('');
    try {
      await api.patch(`/leads/${leadId}`, { event_date: parsedDate, event_time: parsedTime, event_date_text: editForm?.event_date_text || null });
      const { data } = await api.post(`/calendar/leads/${leadId}/mark`, { type });
      if (data.calendarSynced === false) {
        setSyncWarning(true);
        setSyncError(data.syncError || '');
      }
      await onUpdated();
    } catch { alert('שגיאה בסימון יומן'); }
    setMarking(false);
  }

  async function confirmUnmark() {
    setPendingUnmark(false);
    setMarking(true);
    setSyncWarning(false);
    setSyncError('');
    try {
      await api.post(`/calendar/leads/${leadId}/unmark`);
      await onUpdated();
    } catch { alert('שגיאה בהסרת האירוע מהיומן'); }
    setMarking(false);
  }

  const type = calStatus?.type;

  return (
    <Section title="יומן Google">
      <div className="flex items-center gap-3">
        <div className="flex gap-2">
          <button onClick={() => handleMarkClick('option')} disabled={marking}
            className={`text-sm font-bold px-3 py-1.5 rounded-xl border-2 transition ${type === 'option' ? 'bg-yellow-400 text-white border-yellow-400' : 'border-slate-200 text-slate-500 hover:border-yellow-300 hover:text-yellow-600'}`}>
            אופציה
          </button>
          <button onClick={() => handleMarkClick('confirmed')} disabled={marking}
            className={`text-sm font-bold px-3 py-1.5 rounded-xl border-2 transition ${type === 'confirmed' ? 'bg-emerald-500 text-white border-emerald-500' : 'border-slate-200 text-slate-500 hover:border-violet-300 hover:text-violet-600'}`}>
            סגור
          </button>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-sm text-slate-400">
            {type === 'confirmed' ? 'מסומן כסגור ביומן' : type === 'option' ? 'מסומן כאופציה ביומן' : 'לא מסומן ביומן'}
          </span>
          {calStatus?.html_link && (
            <a href={calStatus.html_link} target="_blank" rel="noreferrer"
               className="text-xs text-violet-600 hover:underline">פתח ביומן Google</a>
          )}
        </div>
      </div>
      {lead?.meeting_event_id && (
        <div className="mt-3 bg-violet-50 border border-violet-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-sm text-right">
            <span className="font-bold text-violet-700">נקבעה פגישה ל-</span>
            <span className="text-slate-700 font-semibold">
              {meeting ? formatMeetingDateTime(meeting.start_time) : '...'}
            </span>
            {meeting?.host_name && (
              <span className="block text-xs text-violet-600 font-semibold mt-0.5">
                מקיים/ת: {meeting.host_name}
                {meeting.booked_by_name && meeting.booked_by !== meeting.host_user_id && (
                  <span className="text-slate-500 font-normal"> · נקבעה ע״י {meeting.booked_by_name}</span>
                )}
              </span>
            )}
            {meeting && (
              <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full border mt-1 ${
                meeting.customer_status === 'confirmed' ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                : meeting.customer_status === 'declined' ? 'bg-red-100 text-red-600 border-red-200'
                : meeting.reminder_sent_at ? 'bg-slate-100 text-slate-500 border-slate-200'
                : meeting.date_confirmed_at ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-50 text-slate-400 border-slate-200'}`}>
                {meeting.customer_status === 'confirmed' ? '✅ הלקוח אישר הגעה'
                  : meeting.customer_status === 'declined' ? '❌ הלקוח ביטל'
                  : meeting.reminder_sent_at ? (meeting.date_confirmed_at ? '✅ אישר את המועד · ⏳ לא ענה לתזכורת' : '⏳ לא ענה לתזכורת')
                  : meeting.date_confirmed_at ? '✅ אישר את המועד'
                  : meeting.booking_msg_sent_at ? '⏳ ממתין לאישור המועד'
                  : '⏳ תזכורת טרם נשלחה'}
              </span>
            )}
          </div>
          <button onClick={() => setShowMeetingAction(true)}
            className="text-sm font-bold px-3 py-1.5 rounded-xl border-2 border-red-200 text-red-600 hover:bg-red-50 transition whitespace-nowrap">
            בטל\דחה פגישה
          </button>
        </div>
      )}
      {syncWarning && (
        <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 mt-2">
          הסטטוס עודכן ב-CRM, אך הסנכרון ל-Google Calendar נכשל{syncError ? `: ${syncError}` : ''}
        </p>
      )}
      {showMeetingAction && (
        <MeetingActionModal
          lead={lead}
          leadId={leadId}
          eventId={lead.meeting_event_id}
          meeting={meeting}
          allPhones={allPhones}
          allPhoneLabels={allPhoneLabels}
          onClose={() => setShowMeetingAction(false)}
          onUpdated={async () => { setShowMeetingAction(false); await onUpdated(); }}
        />
      )}
      {pendingUnmark && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={() => setPendingUnmark(false)}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-80 mx-4 text-right space-y-3" onClick={e => e.stopPropagation()}>
            <p className="font-bold text-slate-800 text-base">להסיר את האירוע מהיומן?</p>
            <p className="text-slate-600 text-sm">
              האירוע יימחק מיומן Google והליד יסומן כ"לא מסומן ביומן".
              {type === 'confirmed' ? ' אם האירוע רק עבר לאופציה — לחץ ביטול ובחר "אופציה".' : ''}
            </p>
            <div className="flex gap-2">
              <button onClick={() => setPendingUnmark(false)}
                className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl">ביטול</button>
              <button onClick={confirmUnmark}
                className="flex-1 bg-red-500 text-white font-bold py-2 rounded-xl">הסר מהיומן</button>
            </div>
          </div>
        </div>
      )}
      {pendingMark && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={() => setPendingMark(null)}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-80 mx-4 text-right space-y-3" onClick={e => e.stopPropagation()}>
            <p className="font-bold text-slate-800 text-base">האם אלו התאריך וזמן האירוע הנכונים?</p>
            <p className="text-slate-700 text-lg font-semibold">{pendingMark.displayDate} · {pendingMark.parsedTime}</p>
            <div className="flex gap-2">
              <button onClick={() => setPendingMark(null)}
                className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl">ביטול</button>
              <button onClick={confirmMark}
                className="flex-1 bg-violet-600 text-white font-bold py-2 rounded-xl">אישור</button>
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}

/* ── ADD TASK MODAL ── */
// Common task titles (Oran's list) — a dropdown next to the free-text title. Picking one fills
// the title, which stays editable; "אחר" keeps whatever was typed.
const TASK_PRESETS = ['להביא לפגישה', 'לעשות פולואו אפ', 'לשלוח הצעת מחיר', 'לשלוח חוזה'];
function TaskPresetSelect({ value, onPick, className }) {
  const current = TASK_PRESETS.includes(value) ? value : '';
  return (
    <select value={current} onChange={e => { if (e.target.value) onPick(e.target.value); }} className={className}>
      <option value="">משימה נפוצה…</option>
      {TASK_PRESETS.map(t => <option key={t} value={t}>{t}</option>)}
    </select>
  );
}

function AddTaskModal({ leadId, users, onClose, onSaved, defaultAssignedTo, initial = null }) {
  const [form, setForm] = useState({ title: initial?.title || '', due_date: initial?.due_date || '', due_time: initial?.due_time || '', assignee_ids: defaultAssignedTo ? [String(defaultAssignedTo)] : [], remind_via: 'whatsapp' });
  const [saving, setSaving] = useState(false);
  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 bg-white';

  async function save() {
    if (!form.title.trim()) return;
    setSaving(true);
    const payload = { title: form.title, remind_via: form.remind_via };
    if (form.due_date) payload.due_at = localToISO(form.due_date, form.due_time);
    if (form.assignee_ids.length) payload.assignee_ids = form.assignee_ids.map(Number);
    await api.post(`/leads/${leadId}/tasks`, payload);
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl p-5 w-96 mx-4 space-y-3" onClick={e => e.stopPropagation()}>
        <h3 className="font-black text-slate-800 text-lg text-right">+ משימה חדשה</h3>
        <CallbackButton lead={{ id: leadId }} wide onSaved={onSaved} />
        <TaskPresetSelect value={form.title} onPick={t => setForm(f => ({ ...f, title: t }))} className={cls} />
        <input autoFocus value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
          className={cls} placeholder="או כתוב כותרת משימה..." />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-sm text-slate-500 block mb-1 text-right">תאריך</label>
            <PickerDateInput value={form.due_date} onChange={v => setForm(f => ({ ...f, due_date: v }))} className={cls} />
          </div>
          <div>
            <label className="text-sm text-slate-500 block mb-1 text-right">שעה</label>
            <PickerTimeInput value={form.due_time} onChange={v => setForm(f => ({ ...f, due_time: v }))} className={cls} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-sm text-slate-500 block mb-1 text-right">אחראי</label>
            <AssigneesSelect ids={form.assignee_ids} onChange={ids => setForm(f => ({ ...f, assignee_ids: ids }))} users={users} selectCls={cls} />
          </div>
          <div>
            <label className="text-sm text-slate-500 block mb-1 text-right">תזכורת</label>
            <select value={form.remind_via} onChange={e => setForm(f => ({ ...f, remind_via: e.target.value }))} className={cls}>
              <option value="whatsapp">וואטסאפ</option>
              <option value="app">אפליקציה</option>
            </select>
          </div>
        </div>
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">ביטול</button>
          <button onClick={save} disabled={saving || !form.title.trim()}
            className="flex-1 bg-violet-600 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
            {saving ? '...' : 'הוסף משימה'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── TASK ACTION MODAL ── */
function TaskActionModal({ task, leadId, lead, users, allPhones, allPhoneLabels, allEmails, onClose, onDone, completeTask }) {
  const [mode, setMode]           = useState(null); // null|'done'|'reschedule'|'followup'
  const [outcomeType, setOutcomeType] = useState(null); // null|'call'|'meeting'|'note'|'wa_send'|'email_send'
  const [body, setBody]           = useState('');
  const [dir, setDir]             = useState('outbound');
  const [emailTo, setEmailTo]     = useState((allEmails && allEmails[0]) || lead?.email || '');
  const [waPhone, setWaPhone]     = useState((allPhones && allPhones[0]) || lead?.phone || '');
  const [subject, setSubject]     = useState('');
  const [file, setFile]           = useState(null);
  const [newDueDate, setNewDueDate]   = useState('');
  const [newDueTime, setNewDueTime]   = useState('');
  const [followTitle, setFollowTitle] = useState('');
  const [followDueDate, setFollowDueDate] = useState('');
  const [followDueTime, setFollowDueTime] = useState('');
  const [saving, setSaving]       = useState(false);
  const fileRef = useRef(null);

  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400';

  async function handleDoneSubmit() {
    if (!outcomeType) return;
    setSaving(true);
    try {
      if (outcomeType === 'wa_send') {
        const fd = new FormData();
        fd.append('leadId', leadId);
        fd.append('message', body);
        if (file) fd.append('file', file);
        if (waPhone) fd.append('phone', waPhone);
        await api.post('/whatsapp/send-file', fd);
      } else if (outcomeType === 'email_send') {
        const fd = new FormData();
        fd.append('to', emailTo);
        fd.append('subject', subject);
        fd.append('body', body);
        if (file) fd.append('file', file);
        await api.post(`/leads/${leadId}/email/send`, fd);
      } else {
        await api.post(`/leads/${leadId}/interactions`, { type: outcomeType, direction: dir, body });
      }
      await completeTask(task.id, body || outcomeType);
      onDone();
    } catch { setSaving(false); }
  }

  async function handleReschedule() {
    if (!newDueDate) return;
    setSaving(true);
    await api.patch(`/leads/${leadId}/tasks/${task.id}/reschedule`, { due_at: localToISO(newDueDate, newDueTime) });
    onDone();
  }

  async function handleFollowup() {
    if (!followTitle.trim()) return;
    setSaving(true);
    await completeTask(task.id, 'הועבר למשימת המשך');
    await api.post(`/leads/${leadId}/tasks`, { title: followTitle, due_at: followDueDate ? localToISO(followDueDate, followDueTime) : undefined });
    onDone();
  }

  const isOverdue = task.due_at && new Date(task.due_at) <= new Date();

  const OUTCOME_BTNS = [
    { type: 'call',       label: '📞 שיחה',          cls: 'border-slate-200 hover:border-violet-300' },
    { type: 'meeting',    label: '🤝 פגישה',          cls: 'border-slate-200 hover:border-violet-300' },
    { type: 'note',       label: '📝 הערה',           cls: 'border-slate-200 hover:border-violet-300' },
    { type: 'wa_send',    label: '📱 שלח וואטסאפ',   cls: 'border-slate-200 hover:border-green-300' },
    { type: 'email_send', label: '✉️ שלח אימייל',     cls: 'border-slate-200 hover:border-sky-300' },
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl p-5 w-[26rem] mx-4 space-y-3 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="text-right">
          <h3 className="font-black text-slate-800 text-lg">{task.title}</h3>
          {task.due_at && (
            <p className={`text-sm mt-0.5 ${isOverdue ? 'text-red-500 font-semibold' : 'text-slate-400'}`}>
              📅 {formatFull(task.due_at)} {isOverdue ? '— באיחור!' : ''}
            </p>
          )}
          {task.assigned_name && <p className="text-sm text-slate-400">👤 {task.assigned_name}</p>}
        </div>

        {/* Top-level mode picker */}
        {!mode && (
          <div className="space-y-2 pt-1">
            <button onClick={() => setMode('done')}
              className="w-full bg-violet-600 text-white font-bold py-2.5 rounded-xl text-base hover:bg-violet-700 transition">
              ✅ סמן כהושלם + הוסף תוצאה
            </button>
            <button onClick={() => setMode('reschedule')}
              className="w-full bg-violet-100 text-violet-700 font-bold py-2.5 rounded-xl text-base hover:bg-violet-200 transition">
              🔄 קבע מחדש (לא ענה)
            </button>
            <button onClick={() => setMode('followup')}
              className="w-full bg-sky-100 text-sky-700 font-bold py-2.5 rounded-xl text-base hover:bg-sky-200 transition">
              ➕ צור משימת המשך
            </button>
            <button onClick={onClose}
              className="w-full border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">
              ביטול
            </button>
          </div>
        )}

        {/* Done — pick outcome type */}
        {mode === 'done' && !outcomeType && (
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-500 text-right">מה עשית?</p>
            {OUTCOME_BTNS.map(btn => (
              <button key={btn.type} onClick={() => setOutcomeType(btn.type)}
                className={`w-full text-right font-bold py-2.5 px-4 rounded-xl text-base border-2 transition ${btn.cls}`}>
                {btn.label}
              </button>
            ))}
            <button onClick={() => setMode(null)}
              className="w-full border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">
              חזרה
            </button>
          </div>
        )}

        {/* Done — call/meeting/note form */}
        {mode === 'done' && outcomeType && ['call','meeting','note'].includes(outcomeType) && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <button onClick={() => setDir('outbound')}
                className={`flex-1 text-sm font-bold py-1.5 rounded-xl border-2 transition ${dir === 'outbound' ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-200 text-slate-500'}`}>
                {outcomeType === 'call' ? 'תיעוד שיחה יוצאת ↗' : 'יוצא ↗'}
              </button>
              <button onClick={() => setDir('inbound')}
                className={`flex-1 text-sm font-bold py-1.5 rounded-xl border-2 transition ${dir === 'inbound' ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-200 text-slate-500'}`}>
                {outcomeType === 'call' ? 'תיעוד שיחה נכנסת ↙' : 'נכנס ↙'}
              </button>
            </div>
            <textarea autoFocus value={body} onChange={e => setBody(e.target.value)}
              className={`${cls} resize-none text-right`} rows={3} placeholder="תיאור..." />
            <div className="flex gap-2">
              <button onClick={() => setOutcomeType(null)} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">חזרה</button>
              <button onClick={handleDoneSubmit} disabled={saving || !body.trim()}
                className="flex-1 bg-violet-600 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
                {saving ? '...' : 'שמור וסמן הושלם'}
              </button>
            </div>
          </div>
        )}

        {/* Done — WhatsApp form */}
        {mode === 'done' && outcomeType === 'wa_send' && (
          <div className="space-y-2">
            {allPhones && allPhones.length > 1 ? (
              <ContactCheckList title="שלח לנייד:" options={allPhones} labels={allPhoneLabels}
                value={waPhone} onChange={setWaPhone} />
            ) : (
              <p className="text-sm text-slate-500 font-semibold text-right">שלח ל: {lead?.phone || '(אין מספר)'}</p>
            )}
            <textarea autoFocus value={body} onChange={e => setBody(e.target.value)}
              className={`${cls} resize-none`} rows={3} placeholder="הודעה..." />
            <input ref={fileRef} type="file" className="hidden" onChange={e => setFile(e.target.files[0] || null)} />
            <div onClick={() => fileRef.current.click()}
              className={`w-full border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center cursor-pointer transition ${file ? 'border-green-300 text-green-700 bg-green-50' : 'border-slate-200 text-slate-400 hover:border-green-300'}`}>
              {file ? `📎 ${file.name}` : '+ צרף קובץ'}
            </div>
            {file && <button onClick={() => setFile(null)} className="text-sm text-red-400 hover:underline">הסר קובץ</button>}
            <div className="flex gap-2">
              <button onClick={() => setOutcomeType(null)} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">חזרה</button>
              <button onClick={handleDoneSubmit} disabled={saving || (!body.trim() && !file) || !waPhone}
                className="flex-1 bg-green-600 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
                {saving ? '...' : 'שלח וסמן הושלם'}
              </button>
            </div>
          </div>
        )}

        {/* Done — Email form */}
        {mode === 'done' && outcomeType === 'email_send' && (
          <div className="space-y-2">
            {allEmails && allEmails.length > 1 ? (
              <ContactCheckList title="שלח לאימייל:" options={allEmails}
                value={emailTo} onChange={setEmailTo} />
            ) : (
              <input value={emailTo} onChange={e => setEmailTo(e.target.value)}
                className={cls} placeholder="אימייל נמען..." dir="ltr" />
            )}
            <input value={subject} onChange={e => setSubject(e.target.value)}
              className={cls} placeholder="נושא..." />
            <textarea autoFocus value={body} onChange={e => setBody(e.target.value)}
              className={`${cls} resize-none`} rows={4} placeholder="תוכן ההודעה..." />
            <input ref={fileRef} type="file" className="hidden" onChange={e => setFile(e.target.files[0] || null)} />
            <div onClick={() => fileRef.current.click()}
              className={`w-full border-2 border-dashed rounded-xl py-2 text-sm font-semibold text-center cursor-pointer transition ${file ? 'border-sky-300 text-sky-700 bg-sky-50' : 'border-slate-200 text-slate-400 hover:border-sky-300'}`}>
              {file ? `📎 ${file.name}` : '+ צרף קובץ'}
            </div>
            {file && <button onClick={() => setFile(null)} className="text-sm text-red-400 hover:underline">הסר קובץ</button>}
            <div className="flex gap-2">
              <button onClick={() => setOutcomeType(null)} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">חזרה</button>
              <button onClick={handleDoneSubmit} disabled={saving || !emailTo.trim() || !body.trim()}
                className="flex-1 bg-sky-600 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
                {saving ? '...' : 'שלח וסמן הושלם'}
              </button>
            </div>
          </div>
        )}

        {/* Reschedule */}
        {mode === 'reschedule' && (
          <div className="space-y-2">
            <label className="text-sm text-slate-500 block text-right">תאריך ושעה חדשים</label>
            <div className="flex gap-2">
              <PickerDateInput value={newDueDate} onChange={setNewDueDate} className={`${cls} flex-1`} />
              <PickerTimeInput value={newDueTime} onChange={setNewDueTime} className={`${cls} w-28`} />
            </div>
            <div className="flex gap-2">
              <button onClick={() => setMode(null)} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">חזרה</button>
              <button onClick={handleReschedule} disabled={saving || !newDueDate}
                className="flex-1 bg-violet-500 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
                {saving ? '...' : 'קבע מחדש'}
              </button>
            </div>
          </div>
        )}

        {/* Follow-up */}
        {mode === 'followup' && (
          <div className="space-y-2">
            <TaskPresetSelect value={followTitle} onPick={setFollowTitle} className={`${cls} text-right`} />
            <input value={followTitle} onChange={e => setFollowTitle(e.target.value)}
              className={`${cls} text-right`} autoFocus placeholder="או כתוב כותרת משימת המשך..." />
            <div className="flex gap-2">
              <PickerDateInput value={followDueDate} onChange={setFollowDueDate} className={`${cls} flex-1`} />
              <PickerTimeInput value={followDueTime} onChange={setFollowDueTime} className={`${cls} w-28`} />
            </div>
            <div className="flex gap-2">
              <button onClick={() => setMode(null)} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">חזרה</button>
              <button onClick={handleFollowup} disabled={saving || !followTitle.trim()}
                className="flex-1 bg-sky-600 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
                {saving ? '...' : 'צור משימת המשך'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── AI BUTTONS (outgoing compose) ── */
function AiButtons({ onAction, aiLoading, hasBody }) {
  const btns = [
    { key: 'translate', label: '🌐 תרגם לאנגלית', cls: 'hover:border-blue-300 hover:text-blue-600' },
    { key: 'reply',     label: '🤖 הצע תשובה',    cls: 'hover:border-violet-300 hover:text-violet-600' },
    { key: 'improve',   label: '✨ שפר',           cls: 'hover:border-violet-300 hover:text-violet-600', requiresBody: true },
  ];
  return (
    <div className="flex flex-wrap gap-1.5">
      {btns.map(btn => (
        <button key={btn.key}
          onClick={() => onAction(btn.key)}
          disabled={!!aiLoading || (btn.requiresBody && !hasBody)}
          className={`text-xs font-bold px-2.5 py-1 rounded-lg border-2 border-slate-200 text-slate-500 transition disabled:opacity-40 ${aiLoading === btn.key ? 'bg-slate-100' : btn.cls}`}>
          {aiLoading === btn.key ? '...' : btn.label}
        </button>
      ))}
    </div>
  );
}

/* ── MEETING ACTION MODAL (cancel / postpone) ── */
function MeetingActionModal({ lead, leadId, eventId, meeting, allPhones, allPhoneLabels, onClose, onUpdated }) {
  const [step, setStep] = useState(1); // 1=choose, 2=cancel, 3=postpone
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [delivery, setDelivery] = useState(lead?.phone ? 'whatsapp' : 'email');
  const [waPhone, setWaPhone] = useState(allPhones?.[0] || lead?.phone || '');
  const [saving, setSaving] = useState(false);
  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 bg-white';

  useEffect(() => {
    if (meeting?.start_time) {
      const dt = new Date(meeting.start_time);
      setDate(dt.toLocaleDateString('sv', { timeZone: 'Asia/Jerusalem' }));
      setStartTime(dt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem', hour12: false }));
    }
    if (meeting?.end_time) {
      const dt = new Date(meeting.end_time);
      setEndTime(dt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem', hour12: false }));
    }
  }, [meeting]);

  async function confirmCancel() {
    setSaving(true);
    try {
      await api.delete(`/calendar/meetings/${eventId}`, { data: { reason } });
      await onUpdated();
    } catch { alert('שגיאה בביטול הפגישה'); }
    setSaving(false);
  }

  async function confirmPostpone() {
    if (!date || !startTime || !endTime) return;
    setSaving(true);
    try {
      const newStart = israelToISO(date, startTime);
      const newEnd   = israelToISO(date, endTime);
      await api.patch(`/calendar/meetings/${eventId}/reschedule`, { newStart, newEnd, reason });

      const icsUrl = `${window.location.origin}/api/calendar/meetings/${eventId}/ics`;
      const newDt = new Date(`${date}T${startTime}`);
      const fmtDate = newDt.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' });
      if (delivery === 'whatsapp') {
        await api.post('/whatsapp/send', {
          leadId,
          phone: waPhone,
          message: `שלום! הפגישה שלך נדחתה לתאריך ${fmtDate} בשעה ${startTime}–${endTime}.\nהנה הקישור המעודכן:\n${icsUrl}`,
        });
        if (lead?.email) await api.post(`/calendar/meetings/${eventId}/notify`);
      } else {
        await api.post(`/calendar/meetings/${eventId}/notify`);
      }

      await onUpdated();
    } catch { alert('שגיאה בדחיית הפגישה'); }
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl p-5 w-[22rem] mx-4 space-y-3 text-right" onClick={e => e.stopPropagation()}>

        {step === 1 && (
          <>
            <h3 className="font-black text-slate-800 text-lg">מה ברצונך לעשות?</h3>
            {meeting && (
              <p className="text-sm text-slate-500">פגישה: {formatMeetingDateTime(meeting.start_time)}</p>
            )}
            <div className="flex gap-2 pt-1">
              <button onClick={() => setStep(3)}
                className="flex-1 border-2 border-amber-300 text-amber-700 font-bold py-2 rounded-xl hover:bg-amber-50 transition">
                דחה פגישה
              </button>
              <button onClick={() => setStep(2)}
                className="flex-1 border-2 border-red-300 text-red-600 font-bold py-2 rounded-xl hover:bg-red-50 transition">
                בטל פגישה
              </button>
            </div>
            <button onClick={onClose} className="w-full text-sm text-slate-400 hover:text-slate-600 transition">חזור</button>
          </>
        )}

        {step === 2 && (
          <>
            <h3 className="font-black text-slate-800 text-lg">ביטול פגישה</h3>
            <div>
              <label className="text-sm text-slate-500 block mb-1">הכנס את סיבת הביטול</label>
              <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3}
                className={cls} placeholder="סיבת הביטול..." />
            </div>
            <div className="flex gap-2 pt-1">
              <button onClick={() => setStep(1)} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl">חזור</button>
              <button onClick={confirmCancel} disabled={saving}
                className="flex-1 bg-red-600 text-white font-bold py-2 rounded-xl disabled:opacity-50">
                {saving ? '...' : 'בטל פגישה'}
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h3 className="font-black text-slate-800 text-lg">דחיית פגישה</h3>
            <div>
              <label className="text-sm text-slate-500 block mb-1">סיבת הדחייה</label>
              <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2}
                className={cls} placeholder="סיבת הדחייה..." />
            </div>
            <div>
              <label className="text-sm text-slate-500 block mb-1">תאריך חדש</label>
              <PickerDateInput value={date} onChange={setDate} className={cls} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-sm text-slate-500 block mb-1">שעת התחלה</label>
                <PickerTimeInput value={startTime} onChange={setStartTime} className={cls} />
              </div>
              <div>
                <label className="text-sm text-slate-500 block mb-1">שעת סיום</label>
                <PickerTimeInput value={endTime} onChange={setEndTime} className={cls} />
              </div>
            </div>
            <div>
              <label className="text-sm text-slate-500 block mb-1">שלח עדכון דרך</label>
              <div className="flex gap-2">
                {lead?.phone && (
                  <button onClick={() => setDelivery('whatsapp')}
                    className={`flex-1 text-sm font-bold py-2 rounded-xl border-2 transition ${delivery === 'whatsapp' ? 'bg-green-600 text-white border-green-600' : 'border-slate-200 text-slate-600 hover:border-green-300'}`}>
                    וואטסאפ
                  </button>
                )}
                {lead?.email && (
                  <button onClick={() => setDelivery('email')}
                    className={`flex-1 text-sm font-bold py-2 rounded-xl border-2 transition ${delivery === 'email' ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-200 text-slate-600 hover:border-sky-300'}`}>
                    אימייל
                  </button>
                )}
                {!lead?.phone && !lead?.email && (
                  <p className="text-sm text-red-400">אין מספר טלפון או אימייל</p>
                )}
              </div>
            </div>
            {delivery === 'whatsapp' && allPhones?.length > 1 && (
              <ContactCheckList title="שלח לנייד:" options={allPhones} labels={allPhoneLabels}
                value={waPhone} onChange={setWaPhone} />
            )}
            <div className="flex gap-2 pt-1">
              <button onClick={() => setStep(1)} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl">חזור</button>
              <button onClick={confirmPostpone} disabled={saving || !date || !startTime || !endTime}
                className="flex-1 bg-amber-500 text-white font-bold py-2 rounded-xl disabled:opacity-50">
                {saving ? '...' : 'דחה ושלח'}
              </button>
            </div>
          </>
        )}

      </div>
    </div>
  );
}

/* ── SCHEDULE MEETING MODAL ── */
// Default meeting length; 'HH:MM' + minutes → 'HH:MM' (wraps past midnight).
const MEETING_DEFAULT_MINUTES = 45;
function addMinutesToTime(hhmm, minutes) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  if (!match) return '';
  const h = Number(match[1]), m = Number(match[2]);
  const total = ((h * 60 + m + minutes) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function ScheduleMeetingModal({ lead, leadId, users = [], allPhones, allPhoneLabels, onClose, onDone }) {
  const currentUser = JSON.parse(localStorage.getItem('crm_user') || '{}');
  // Who holds the meeting — internal only (never shown to the customer). Defaults to whoever books it.
  const [hostUserId, setHostUserId] = useState(currentUser.id ? String(currentUser.id) : '');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toLocaleDateString('sv', { timeZone: 'Asia/Jerusalem' }); // yyyy-mm-dd

  const [title, setTitle]       = useState(`פגישה עם ${lead.name || ''}`);
  const [date, setDate]         = useState(tomorrowStr);
  const [startTime, setStart]   = useState('10:00');
  const [endTime, setEnd]       = useState(addMinutesToTime('10:00', MEETING_DEFAULT_MINUTES));
  // Picking a start time moves the end to start + 45 min; the end stays editable afterwards.
  function onStartChange(t) {
    setStart(t);
    if (t) setEnd(addMinutesToTime(t, MEETING_DEFAULT_MINUTES));
  }
  const [delivery, setDelivery] = useState(lead.phone ? 'whatsapp' : 'email');
  const [waPhone, setWaPhone]   = useState(allPhones?.[0] || lead?.phone || '');
  const [step, setStep]         = useState(1); // 1=form, 2=done
  const [saving, setSaving]     = useState(false);
  const [result, setResult]     = useState(null); // { eventId, eventLink }
  const [rsvp, setRsvp]         = useState(null);
  const [checkingRsvp, setCheckingRsvp] = useState(false);

  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 bg-white';

  function buildDateTime(d, t) {
    return israelToISO(d, t);
  }

  async function submit() {
    if (!date || !startTime || !endTime) return;
    setSaving(true);
    try {
      const start = buildDateTime(date, startTime);
      const end   = buildDateTime(date, endTime);
      const guestEmail = lead.email || null;

      const { data } = await api.post(`/calendar/leads/${leadId}/meeting`, {
        title, start, end, guestEmail, guestName: lead.name,
        sendInvite: delivery === 'email',
        hostUserId: hostUserId ? Number(hostUserId) : null,
        customerMessageFollows: delivery === 'whatsapp',
      });

      if (delivery === 'whatsapp') {
        // Phase 218: the server builds the message — date, calendar link and "is the date OK" buttons
        // The meeting already exists at this point — a failed send must not leave the window open,
        // or pressing again books the same meeting twice (1.88.1).
        try {
          await api.post(`/calendar/meetings/${data.eventId}/send-booking`, { phone: waPhone });
        } catch (sendErr) {
          alert('הפגישה נקבעה ונכנסה ליומן, אבל שליחת הוואטסאפ ללקוח נכשלה. אין צורך לקבוע שוב — אפשר לשלוח ללקוח מהכרטיס ("שלח תזכורת").');
        }
        if (guestEmail) await api.post(`/calendar/meetings/${data.eventId}/notify`).catch(() => {});
      }

      setResult(data);
      setStep(2);
    } catch (err) {
      alert(err.response?.data?.error || 'שגיאה ביצירת הפגישה');
    }
    setSaving(false);
  }

  async function checkRsvp() {
    if (!result || !lead.email) return;
    setCheckingRsvp(true);
    try {
      const { data } = await api.get(`/calendar/meetings/${result.eventId}/status`, {
        params: { leadId, guestEmail: lead.email },
      });
      setRsvp(data.status);
    } catch { }
    setCheckingRsvp(false);
  }

  const RSVP_LABELS = {
    accepted:  { text: '✅ אישר',    cls: 'bg-emerald-100 text-emerald-700' },
    declined:  { text: '❌ דחה',     cls: 'bg-red-100 text-red-600' },
    tentative: { text: '❓ אולי',    cls: 'bg-amber-100 text-amber-700' },
    needsAction: { text: '⏳ ממתין', cls: 'bg-slate-100 text-slate-600' },
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl p-5 w-[22rem] mx-4 space-y-3" onClick={e => e.stopPropagation()}>
        <h3 className="font-black text-slate-800 text-lg text-right">📅 קבע פגישה</h3>

        {step === 1 && (
          <>
            <div>
              <label className="text-sm text-slate-500 block mb-1 text-right">כותרת</label>
              <input value={title} onChange={e => setTitle(e.target.value)} className={cls} />
            </div>
            <div>
              <label className="text-sm text-slate-500 block mb-1 text-right">תאריך</label>
              <PickerDateInput value={date} onChange={setDate} className={cls} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-sm text-slate-500 block mb-1 text-right">שעת התחלה</label>
                <PickerTimeInput value={startTime} onChange={onStartChange} className={cls} />
              </div>
              <div>
                <label className="text-sm text-slate-500 block mb-1 text-right">שעת סיום</label>
                <PickerTimeInput value={endTime} onChange={setEnd} className={cls} />
              </div>
            </div>
            <div>
              <label className="text-sm text-slate-500 block mb-1 text-right">מי מקיים את הפגישה <span className="text-slate-400">(פנימי – הלקוח לא רואה)</span></label>
              <select value={hostUserId} onChange={e => setHostUserId(e.target.value)} className={cls}>
                {users.map(u => <option key={u.id} value={u.id}>{u.display_name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-sm text-slate-500 block mb-1 text-right">שלח הזמנה דרך</label>
              <div className="flex gap-2">
                {lead.phone && (
                  <button onClick={() => setDelivery('whatsapp')}
                    className={`flex-1 text-sm font-bold py-2 rounded-xl border-2 transition ${delivery === 'whatsapp' ? 'bg-green-600 text-white border-green-600' : 'border-slate-200 text-slate-600 hover:border-green-300'}`}>
                    📱 וואטסאפ
                  </button>
                )}
                {lead.email && (
                  <button onClick={() => setDelivery('email')}
                    className={`flex-1 text-sm font-bold py-2 rounded-xl border-2 transition ${delivery === 'email' ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-200 text-slate-600 hover:border-sky-300'}`}>
                    ✉️ אימייל
                  </button>
                )}
              </div>
              {!lead.phone && !lead.email && (
                <p className="text-sm text-red-400 text-right mt-1">אין מספר טלפון או אימייל</p>
              )}
            </div>
            {delivery === 'whatsapp' && allPhones?.length > 1 && (
              <ContactCheckList title="שלח לנייד:" options={allPhones} labels={allPhoneLabels}
                value={waPhone} onChange={setWaPhone} />
            )}
            <div className="flex gap-2 pt-1">
              <button onClick={onClose} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">ביטול</button>
              <button onClick={submit} disabled={saving || !date || (!lead.phone && !lead.email)}
                className="flex-1 bg-violet-600 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
                {saving ? '...' : 'צור ושלח'}
              </button>
            </div>
          </>
        )}

        {step === 2 && result && (
          <div className="space-y-3 text-right">
            <p className="text-base font-bold text-emerald-600">✅ הפגישה נוצרה ונשלחה בהצלחה!</p>
            <a href={result.eventLink} target="_blank" rel="noreferrer"
              className="block text-sm text-violet-600 hover:underline font-semibold">
              🔗 פתח ב-Google Calendar
            </a>
            {lead.email && (
              <div className="flex items-center gap-2">
                <button onClick={checkRsvp} disabled={checkingRsvp}
                  className="text-sm font-bold px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition disabled:opacity-50">
                  {checkingRsvp ? '...' : 'בדוק תשובה'}
                </button>
                {rsvp && (
                  <span className={`text-sm font-bold px-3 py-1 rounded-full ${RSVP_LABELS[rsvp]?.cls || 'bg-slate-100 text-slate-600'}`}>
                    {RSVP_LABELS[rsvp]?.text || rsvp}
                  </span>
                )}
              </div>
            )}
            <button onClick={onDone} className="w-full bg-violet-600 text-white font-bold py-2 rounded-xl text-base">סגור</button>
          </div>
        )}
      </div>
    </div>
  );
}

// Shown when moving a lead to "אירוע הסתיים והתקבל תשלום" without the full payment recorded.
function CompleteEventModal({ lead, onClose, onConfirm }) {
  const [amount, setAmount] = useState(lead?.full_payment_amount || '');
  const [date, setDate]     = useState(lead?.full_payment_date ? String(lead.full_payment_date).split('T')[0] : '');
  const ok = Number(amount) > 0 && !!date;
  const cls = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-violet-400 bg-white';
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl p-5 w-80 mx-4" onClick={e => e.stopPropagation()}>
        <h3 className="font-black text-slate-800 text-lg text-right mb-2">אירוע הסתיים והתקבל תשלום</h3>
        <p className="text-base text-slate-600 text-right mb-3">כדי לסמן שהאירוע הסתיים והתקבל תשלום, יש למלא את פרטי התשלום המלא:</p>
        <div className="space-y-2 mb-4">
          <div>
            <label className="text-sm text-slate-500 block mb-1">סכום תשלום מלא (₪)</label>
            <input type="number" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className={cls} placeholder="0" />
          </div>
          <div>
            <label className="text-sm text-slate-500 block mb-1">תאריך קבלת התשלום</label>
            <PickerDateInput value={date} onChange={setDate} className={cls} />
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">ביטול</button>
          <button onClick={() => ok && onConfirm(amount, date)} disabled={!ok}
            className="flex-1 bg-slate-700 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
            שמור וסמן כהסתיים
          </button>
        </div>
      </div>
    </div>
  );
}

function LostModal({ onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  const [text, setText]     = useState('');
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={onClose}>
      {/* Nine reasons + a text box are ~620px tall: on a short window (a Windows laptop at 125–150%
          scaling) the buttons fell below the screen with no way to reach them. The window is now
          capped to the viewport and only the reasons list scrolls, so the buttons always show. */}
      <div className="bg-white rounded-2xl shadow-2xl p-5 w-80 mx-4 flex flex-col max-h-[calc(100dvh-1.5rem)]" onClick={e => e.stopPropagation()}>
        <h3 className="font-black text-slate-800 text-lg text-right mb-3 shrink-0">סיבת אי-סגירה</h3>
        <div className="space-y-2 mb-3 min-h-0 overflow-y-auto">
          {LOST_REASONS.map(r => (
            <button key={r.value} onClick={() => setReason(r.value)}
              className={`w-full text-right px-3 py-2 rounded-xl text-base font-semibold transition border-2 ${reason === r.value ? 'bg-red-50 border-red-400 text-red-700' : 'border-slate-200 text-slate-600 hover:border-red-200'}`}>
              {r.label}
            </button>
          ))}
        </div>
        <textarea value={text} onChange={e => setText(e.target.value)}
          className="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-base focus:outline-none focus:border-red-300 resize-none mb-3 shrink-0"
          rows={2} placeholder="פירוט נוסף (אופציונלי)..." />
        <div className="flex gap-2 shrink-0">
          <button onClick={onClose} className="flex-1 border-2 border-slate-200 text-slate-500 font-bold py-2 rounded-xl text-base">ביטול</button>
          <button onClick={() => reason && onConfirm(reason, text)} disabled={!reason}
            className="flex-1 bg-red-500 text-white font-bold py-2 rounded-xl text-base disabled:opacity-50">
            סמן כלא סגרו
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── ADDITIONAL CONTACTS ── */
// Extra phones are shown (and called) inside the "טלפון" row and edited in the edit form;
// this block only carries the extra emails now.
function AdditionalContacts({ leadId, contacts, onChanged }) {
  const emails = contacts.filter(c => c.type === 'email');

  async function remove(id) {
    await api.delete(`/leads/${leadId}/contacts/${id}`);
    await onChanged();
  }

  return (
    <div className="mt-3 space-y-3">
      <ContactGroup label="✉️ אימיילים נוספים" type="email" items={emails} leadId={leadId}
        onRemove={remove} onAdded={onChanged} placeholder="כתובת אימייל..." inputDir="ltr" />
    </div>
  );
}

function ContactGroup({ label, type, items, leadId, onRemove, onAdded, placeholder, inputDir }) {
  const [adding, setAdding]   = useState(false);
  const [value, setValue]     = useState('');
  const [itemLabel, setItemLabel] = useState('');
  const [saving, setSaving]   = useState(false);

  async function add() {
    if (!value.trim()) return;
    setSaving(true);
    try {
      await api.post(`/leads/${leadId}/contacts`, { type, value: value.trim(), label: itemLabel.trim() || undefined });
      setValue(''); setItemLabel(''); setAdding(false);
      await onAdded();
    } catch { }
    setSaving(false);
  }

  function cancel() { setAdding(false); setValue(''); setItemLabel(''); }

  return (
    <div>
      <p className="text-sm font-bold text-slate-500 mb-1.5">{label}</p>
      <div className="space-y-1">
        {items.map(c => (
          <div key={c.id} className="flex items-center gap-2 bg-white rounded-xl px-3 py-2 border border-slate-100">
            {c.label && <span className="text-sm font-semibold text-slate-500 shrink-0">{c.label}</span>}
            <span className="flex-1 text-base text-slate-700 font-medium" dir={inputDir}>{c.value}</span>
            <button onClick={() => onRemove(c.id)}
              className="text-slate-300 hover:text-red-400 transition text-sm px-1 rounded">🗑️</button>
          </div>
        ))}
        {adding ? (
          <div className="space-y-1.5">
            <input autoFocus value={itemLabel} onChange={e => setItemLabel(e.target.value)}
              className="w-full border-2 border-slate-200 rounded-xl px-3 py-1.5 text-base focus:outline-none focus:border-violet-400"
              placeholder="שם (אופציונלי)" dir="rtl" />
            <div className="flex gap-2">
              <input value={value} onChange={e => setValue(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && add()}
                className="flex-1 border-2 border-slate-200 rounded-xl px-3 py-1.5 text-base focus:outline-none focus:border-violet-400"
                placeholder={placeholder} dir={inputDir} />
              <button onClick={add} disabled={saving || !value.trim()}
                className="bg-violet-600 text-white text-sm font-bold px-3 py-1.5 rounded-xl disabled:opacity-50">
                {saving ? '...' : 'הוסף'}
              </button>
              <button onClick={cancel}
                className="text-slate-400 hover:text-slate-600 text-sm px-2">✕</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="text-sm text-violet-600 hover:underline font-semibold">
            + הוסף
          </button>
        )}
      </div>
    </div>
  );
}

function TaskEditModal({ task, users, onSaved, onClose }) {
  const [title, setTitle]       = useState(task.title);
  const [dueAt, setDueAt]       = useState(isoToIsraelLocal(task.due_at));
  const [assignees, setAssignees] = useState(assigneeIdsOf(task, 'assigned_to'));
  const [saving, setSaving]     = useState(false);

  async function save() {
    setSaving(true);
    try {
      await api.patch(`/tasks/${task.id}`, {
        title,
        due_at: israelLocalToISO(dueAt),
        assignee_ids: assignees.map(Number),
      });
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  const inputCls = 'w-full rounded-xl px-3 py-2 text-sm border border-violet-200 focus:border-violet-400 focus:outline-none text-slate-700';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-sm space-y-3" onClick={e => e.stopPropagation()} dir="rtl">
        <h3 className="font-black text-slate-800 text-base">עריכת משימה</h3>
        <input className={inputCls} placeholder="כותרת *" value={title} onChange={e => setTitle(e.target.value)} />
        <input className={inputCls} type="datetime-local" value={dueAt} onChange={e => setDueAt(e.target.value)} />
        <AssigneesSelect ids={assignees} onChange={setAssignees} users={users} selectCls={inputCls}
          emptyLabel="ללא שיוך" nameOf={u => u.display_name || u.username} />
        <div className="flex gap-2 pt-1">
          <button onClick={save} disabled={saving || !title.trim()}
            className="flex-1 py-2.5 rounded-xl font-black text-sm text-white disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {saving ? 'שומר...' : 'שמור'}
          </button>
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl font-bold text-sm border border-slate-200 text-slate-600 hover:bg-slate-50">
            ביטול
          </button>
        </div>
      </div>
    </div>
  );
}

function SendReminderButton({ eventId }) {
  const [state, setState] = useState('idle'); // idle | sending | sent | error
  async function send() {
    setState('sending');
    try {
      await api.post(`/calendar/meetings/${eventId}/remind`);
      setState('sent');
      setTimeout(() => setState('idle'), 3000);
    } catch {
      setState('error');
      setTimeout(() => setState('idle'), 3000);
    }
  }
  return (
    <button onClick={send} disabled={state === 'sending'}
      className="text-sm font-bold px-2.5 py-1 rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 transition disabled:opacity-50">
      {state === 'sending' ? '⏳...' : state === 'sent' ? '✅ נשלח' : state === 'error' ? '❌ שגיאה' : '🔔 שלח תזכורת'}
    </button>
  );
}
