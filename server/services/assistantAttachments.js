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
    if ((w.length > 3 && /^[והבלמשכ]/.test(w)) || (w.length === 3 && w[0] === 'ה')) keys.add(skeleton(w.slice(1)));
    if (w.length > 4 && /^[ושכ][הבלמ]/.test(w)) keys.add(skeleton(w.slice(2)));
  }
  keys.delete('');
  return keys;
}

// Words that name a kind of paper and not which one: they never decide a match on their own.
const GENERIC = new Set(['אישור', 'אישורי', 'תעודת', 'תעודה', 'מסמך', 'מסמכי', 'טופס', 'קובץ', 'פרטי', 'צילום', 'העתק'].map(skeleton));

// The request names a different paper than the title: a word of the title is followed, in the
// request, by a word the title does not have, while in the title another word follows it
// ("אישור ניהול חשבון" asked, title "…אישור ניהול ספרים"). Oran, 7.12.2026.
function namesAnotherPaper(message, titleWords) {
  const inTitle = new Set(titleWords);
  for (const part of String(message || '').split(/[.,;:!?\n()"]+/)) {
    const mw = words(part).map(w => {
      const k = skeleton(w);
      if (inTitle.has(k)) return k;
      const k1 = (w.length > 3 && /^[והבלמשכ]/.test(w)) || (w.length === 3 && w[0] === 'ה') ? skeleton(w.slice(1)) : null;
      return k1 && inTitle.has(k1) ? k1 : k;
    });
    for (let i = 0; i + 1 < mw.length; i++) {
      const at = titleWords.indexOf(mw[i]);
      if (at < 0 || inTitle.has(mw[i + 1])) continue;
      if (at + 1 < titleWords.length) return true; // the title goes on with something else
    }
  }
  return false;
}

// items: [{ tag: '[[media:3]]', title: 'רשיון עסק' }, …] → the tags to attach (at most 2)
function requestedAttachments(message, items) {
  if (!ASKS.test(String(message || ''))) return [];
  const keys = messageKeys(message);
  const scored = [];
  for (const it of items) {
    const tw = [...new Set(words(it.title).map(skeleton).filter(Boolean))];
    if (!tw.length) continue;
    const hits = tw.filter(w => keys.has(w));
    // every word of a one- or two-word title, or at least two words of a longer one — and at
    // least one of them must say WHICH paper it is
    if (hits.length < Math.min(tw.length, 2) || !hits.some(w => !GENERIC.has(w))) continue;
    if (namesAnotherPaper(message, tw)) continue;
    scored.push({ tag: it.tag, score: hits.length / tw.length + hits.length });
  }
  if (!scored.length) return [];
  const best = Math.max(...scored.map(s => s.score));
  return scored.filter(s => s.score === best).slice(0, 2).map(s => s.tag);
}

module.exports = { requestedAttachments };
