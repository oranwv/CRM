// Phase 196 — the pass an employee gets after typing his user name and password again
// (POST /my-onboarding/unlock). Everything under /my-onboarding except the badge needs it, so it is
// attached here to every such request; a 423 answer means it is missing or ran out, and the page is
// told to ask for the password (event 'crm-onboarding-locked'). Kept in memory only: a reload, or
// closing the tab, asks again.
import api from './api';

let pass = null; // { value, until }
export function setDocPass(value, minutes) { pass = { value, until: Date.now() + (minutes * 60 - 20) * 1000 }; }
export const hasDocPass = () => !!pass && Date.now() < pass.until;

api.interceptors.request.use(config => {
  if (String(config.url || '').startsWith('/my-onboarding') && hasDocPass()) config.headers['x-doc-pass'] = pass.value;
  return config;
});
api.interceptors.response.use(r => r, err => {
  if (err.response?.status === 423 && String(err.config?.url || '').startsWith('/my-onboarding')) {
    pass = null;
    window.dispatchEvent(new Event('crm-onboarding-locked'));
  }
  return Promise.reject(err);
});
