// Phase 139 — helpers for the per-event supplier deal (amount / terms / paid), managers only.

export function canSeeSupplierDeals() {
  try {
    const u = JSON.parse(localStorage.getItem('crm_user') || '{}');
    const roles = u.roles?.length ? u.roles : [u.role];
    return roles.includes('admin') || roles.includes('manager');
  } catch { return false; }
}

export function fmtDealAmount(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return '₪' + n.toLocaleString('he-IL', { maximumFractionDigits: 2 });
}
