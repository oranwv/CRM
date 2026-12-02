import { useEffect, useState } from 'react';
import api from './api';

// Phase 173 — does the logged-in user have an employee onboarding to finish? Drives the
// "קליטה להשלים" button at the top of the system. Re-checked when the onboarding page saves a step.
export default function useOnboardingStatus(enabled = true) {
  const [st, setSt] = useState({ open: false });
  useEffect(() => {
    if (!enabled || !localStorage.getItem('crm_token')) return undefined;
    const load = () => api.get('/my-onboarding/status').then(r => setSt(r.data)).catch(() => {});
    load();
    window.addEventListener('crm-onboarding-changed', load);
    return () => window.removeEventListener('crm-onboarding-changed', load);
  }, [enabled]);
  return enabled ? st : { open: false };
}
