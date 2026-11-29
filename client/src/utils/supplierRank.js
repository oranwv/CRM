// Phase 148 — supplier rating (A / B / C / X = לא רלוונטי), one per role, stored in
// suppliers.shift_ranks. For waiters / bartenders it also sets the order of the shift-offer
// waves (Phase 144); for any other supplier it is simply a quality rating. Managers only.
import api from '../api';

export const RANKS = [
  { v: 'A', label: 'A', on: 'bg-emerald-100 text-emerald-700 border-emerald-300' },
  { v: 'B', label: 'B', on: 'bg-amber-100 text-amber-700 border-amber-300' },
  { v: 'C', label: 'C', on: 'bg-slate-200 text-slate-700 border-slate-300' },
  { v: 'X', label: '✕', title: 'לא רלוונטי', on: 'bg-rose-100 text-rose-700 border-rose-300' },
];
export const RANK_ORDER = { A: 0, B: 1, C: 2, '': 3, X: 4 };

// The supplier's rank in his own category ('' = not rated yet).
export function rankOf(s, role = s?.category) {
  const r = (s?.shift_ranks || {})[role];
  return ['A', 'B', 'C', 'X'].includes(r) ? r : '';
}

// Set (or clear, when v is the current rank) the rank for a role. Returns the updated supplier.
export async function saveRank(s, v, role = s.category) {
  const ranks = { ...(s.shift_ranks || {}) };
  if (ranks[role] === v) delete ranks[role]; else ranks[role] = v;
  const r = await api.put(`/suppliers/${s.id}/shift-profile`, { shift_ranks: ranks, hourly_wage: s.hourly_wage ?? null });
  return r.data;
}
