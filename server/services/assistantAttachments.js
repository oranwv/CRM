// Safety net for the general assistant (Phase 221): when the user asks to get / see / send one of
// the business's documents and the model answered without attaching it, the server attaches the
// knowledge-base item whose title was asked for. (Oran, 7.12.2026: "תשלח לי את הרשיון עסק שלנו" →
// "לא יכול לשלוח", although "רשיון עסק" is in the knowledge base.)
const ASKS = /(שלח|שלחי|תראה|תראי|הראה|הצג|תציג|תביא|תביאי|תן לי|תני לי|צרף|תצרף|צריך את|צריכה את|מבקש את|מבקשת את|להוריד את|איפה ה)/;
const STOP = new Set(['של', 'את', 'על', 'או', 'עם', 'לי', 'לנו', 'שלנו', 'זה', 'pdf', 'jpg', 'jpeg', 'png', 'docx', 'doc']);

// Hebrew spelling varies (רשיון / רישיון): compare words without י and ו, and without a leading
// ה / ו / ב / ל / מ / ש / כ on the words of the message.
const skeleton = (w) => w.replace(/[יו]/g, '');
function words(text) {
  return String(text || '').toLowerCase().replace(/[֑-ׇ]/g, '').split(/[^a-z0-9א-ת]+/).filter(w => w.length >= 2 && !STOP.has(w));
}
function messageKeys(message) {
  const keys = new Set();
  for (const w of words(message)) {
    keys.add(skeleton(w));
    if (w.length > 3 && /^[והבלמשכ]/.test(w)) keys.add(skeleton(w.slice(1)));
    if (w.length > 4 && /^[ושכ][הבלמ]/.test(w)) keys.add(skeleton(w.slice(2)));
  }
  keys.delete('');
  return keys;
}

// items: [{ tag: '[[media:3]]', title: 'רשיון עסק' }, …] → the tags to attach (at most 2)
function requestedAttachments(message, items) {
  if (!ASKS.test(String(message || ''))) return [];
  const keys = messageKeys(message);
  const scored = [];
  for (const it of items) {
    const tw = [...new Set(words(it.title).map(skeleton).filter(Boolean))];
    if (!tw.length) continue;
    const hit = tw.filter(w => keys.has(w)).length;
    // every word of a one- or two-word title, or at least two words of a longer one
    if (hit >= Math.min(tw.length, 2)) scored.push({ tag: it.tag, score: hit / tw.length + hit });
  }
  if (!scored.length) return [];
  const best = Math.max(...scored.map(s => s.score));
  return scored.filter(s => s.score === best).slice(0, 2).map(s => s.tag);
}

module.exports = { requestedAttachments };
