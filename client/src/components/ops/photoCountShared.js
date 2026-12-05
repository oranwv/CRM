// Shared by PhotoCount.jsx and ChecklistDetail.jsx (Phase 203 — inventory count by photo).
export const PHOTO_LOCATIONS = [
  { key: 'storeroom', label: 'מחסן' },
  { key: 'bar',       label: 'בר' },
  { key: 'fridge',    label: 'מקרר שתייה' },
];
export const locationLabel = (key) => PHOTO_LOCATIONS.find(l => l.key === key)?.label || 'מחסן';
export const PHOTO_SESSION_MS = 18 * 60 * 60 * 1000; // photo parts older than this belong to a previous count
