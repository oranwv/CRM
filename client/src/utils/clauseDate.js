// Clause 5.1 of the contract is followed automatically by the free-cancellation date. When the
// clause text already states that date (the assistant or the user wrote it inside the sentence),
// the automatic one is left out — otherwise the date shows twice (Oran, 2.12.2026).
// The same rule lives in server/routes/contracts.js (textHasDate) for the PDF.
const DATE_RE = /(\d{1,2})[./](\d{1,2})[./](\d{2,4})/g;
const key = (d, m, y) => `${Number(d)}.${Number(m)}.${Number(y) % 100}`;

export function textHasDate(text, date) {
  const t = String(text || ''), d = String(date || '').trim();
  if (!t || !d) return false;
  const want = [...d.matchAll(DATE_RE)].map(m => key(m[1], m[2], m[3]));
  if (!want.length) return t.includes(d); // a hand-written label that is not a date
  const have = new Set([...t.matchAll(DATE_RE)].map(m => key(m[1], m[2], m[3])));
  return want.some(k => have.has(k));
}
