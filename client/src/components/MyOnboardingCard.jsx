// Phase 197 — the employee's own entry to his onboarding and his documents, on his personal screen
// ("השעות שלי", which every employee has). While the onboarding is open it says how far he got; once
// it is done it stays as "המסמכים שלי" — form 101 and the signed contract — so he can always get back
// to them without the link from the message. Shows nothing for a user who has no employee file.
import { useNavigate } from 'react-router-dom';
import useOnboardingStatus from '../useOnboardingStatus';

export default function MyOnboardingCard() {
  const navigate = useNavigate();
  const st = useOnboardingStatus();
  if (!st.exists) return null;
  return (
    <button type="button" onClick={() => navigate('/my-onboarding')} dir="rtl"
      className={`w-full min-h-14 rounded-2xl px-4 py-3 text-right flex items-center justify-between gap-3 ${st.open ? 'bg-violet-600 text-white' : 'bg-white border border-violet-200 text-slate-900'}`}>
      <span className="flex flex-col">
        <span className="font-black">{st.open ? 'קליטה לעבודה: יש שלבים להשלים' : 'המסמכים שלי'}</span>
        <span className={`text-sm ${st.open ? 'text-white' : 'text-slate-600'}`}>{st.open ? `הושלמו ${st.done} מתוך ${st.total} שלבים` : 'טופס 101 והסכם העבודה החתום'}</span>
      </span>
      <span aria-hidden="true" className="text-xl">🪪</span>
    </button>
  );
}
