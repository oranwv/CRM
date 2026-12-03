// Phase 182 — the assistant on the employment contract (the same idea as the customer contracts'
// assistant, services/contractAssistant.js): the manager asks in his own words for a clause to be
// added, reworded or removed; the model answers with a *proposal* — exact text and where it goes — and
// nothing changes until the manager approves it. The proposal is a list of ops over the contract's
// keys (see withEdits / editOne in employmentContract.js); ops that name something that is not in the
// contract are dropped here, before the manager ever sees them.
const { openai } = require('./openaiClient');

const MODEL = process.env.EMPLOYMENT_CONTRACT_MODEL || 'gpt-4.1';

const SYSTEM = `You are the assistant inside an Israeli personal employment agreement (הסכם עבודה אישי) that an employer is preparing for one employee. The employer writes to you in Hebrew.
You see the whole contract as an outline: every text has a key. You never rewrite the contract — you propose changes as ops, and the employer approves or declines them.
Ops:
- {"op":"replace","key":"<key of an existing text>","text":"<the full new text of that item>"} — keep the clause number at the start exactly as it is.
- {"op":"delete","key":"<key of a clause>"} — remove one clause.
- {"op":"delete_section","section":"<section key, e.g. s8>"} — remove a whole section with its heading.
- {"op":"add","section":"<section key>","text":"<the new clause, without a number>"} — the system numbers it. Use section "s15" for something that fits no existing section.
Rules:
- Do exactly what was asked and nothing else. Never touch a text that the request does not concern.
- Never invent a term, amount, date or percentage. If the request lacks something you need, ask in "reply" and return no ops.
- Formal contract Hebrew, parties are "המעסיק" and "העובד", no markdown.
- Whenever a text relies on a law or an extension order, name it and say what the employee is entitled to under it — never a bare "לפי החוק".
- If a requested change seems to give the employee less than Israeli law requires, still propose it, and add a short Hebrew warning to "notes" that names the law.
- Do not add anything about tips unless the employer explicitly asks for it.
- When asked to check the contract for contradictions, propose only what is needed to make the clauses agree.
Return JSON only: {"reply":"<one or two short Hebrew sentences>","ops":[...],"notes":["..."]}.`;

// The contract as the model sees it: key → text, in reading order
function outline(c) {
  const rows = [`title: ${c.title}`];
  c.parties.forEach((t, i) => rows.push(`party|${i}: ${t}`));
  c.recitals.forEach((t, i) => rows.push(`recital|${i}: ${t}`));
  for (const sec of [...c.sections, ...c.appendices]) {
    rows.push(`\n[section ${sec.key}] h|${sec.key}: ${sec.heading}`);
    sec.paragraphs.forEach((t, i) => rows.push(`${sec.keys[i]}: ${t}`));
  }
  return rows.join('\n');
}

// → { reply, ops, items, notes }. items = the same proposal, worded for the screen.
async function propose(contract, { message, history = [] }) {
  const all = [...contract.sections, ...contract.appendices];
  const textOf = key => {
    if (key === 'title') return contract.title;
    const [kind, i] = key.split('|');
    if (kind === 'party') return contract.parties[Number(i)];
    if (kind === 'recital') return contract.recitals[Number(i)];
    if (kind === 'h') return all.find(s => s.key === i)?.heading;
    const sec = all.find(s => s.keys.includes(key));
    return sec ? sec.paragraphs[sec.keys.indexOf(key)] : undefined;
  };
  const headingOf = sk => all.find(s => s.key === sk)?.heading || (sk === 's15' ? '15. תנאים נוספים (סעיף חדש בסוף החוזה)' : null);

  const res = await openai('employment-contract').chat.completions.create({
    model: MODEL,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'system', content: `CONTRACT OUTLINE (current state):\n${outline(contract)}` },
      ...history.filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string').slice(-10).map(m => ({ role: m.role, content: m.content.slice(0, 2000) })),
      { role: 'user', content: String(message).slice(0, 3000) },
    ],
  });
  let out = {};
  try { out = JSON.parse(res.choices?.[0]?.message?.content || '{}'); } catch { /* handled below */ }

  const ops = [], items = [];
  for (const o of Array.isArray(out.ops) ? out.ops.slice(0, 20) : []) {
    const text = typeof o?.text === 'string' ? o.text.trim().slice(0, 4000) : '';
    if (o?.op === 'replace' && typeof o.key === 'string' && textOf(o.key) !== undefined && text && text !== textOf(o.key)) {
      ops.push({ key: o.key, text });
      items.push({ kind: 'replace', where: o.key.startsWith('h|') ? 'כותרת' : (textOf(o.key).match(/^\d+\.\d+/)?.[0] ? `סעיף ${textOf(o.key).match(/^\d+\.\d+/)[0]}` : 'טקסט בחוזה'), before: textOf(o.key), after: text });
    } else if (o?.op === 'delete' && typeof o.key === 'string' && /\|/.test(o.key) && !/^(h|party|recital)\|/.test(o.key) && textOf(o.key) !== undefined) {
      ops.push({ key: o.key, text: o.key.startsWith('add|') ? null : '' });
      items.push({ kind: 'delete', where: 'מחיקת סעיף', before: textOf(o.key), after: null });
    } else if (o?.op === 'delete_section' && typeof o.section === 'string' && all.some(s => s.key === o.section)) {
      const sec = all.find(s => s.key === o.section);
      ops.push({ key: `h|${o.section}`, text: '' });
      items.push({ kind: 'delete', where: 'מחיקת סעיף שלם', before: [sec.heading, ...sec.paragraphs].join('\n'), after: null });
    } else if (o?.op === 'add' && typeof o.section === 'string' && headingOf(o.section) && o.section !== 'apA' && text) {
      ops.push({ key: `add|${o.section}`, text });
      items.push({ kind: 'add', where: `הוספה ל: ${headingOf(o.section)}`, before: null, after: text });
    }
  }
  return {
    reply: typeof out.reply === 'string' && out.reply.trim() ? out.reply.trim().slice(0, 1200) : (ops.length ? 'זו ההצעה שלי:' : 'לא הצלחתי להבין מה לשנות. אפשר לנסח שוב?'),
    ops, items,
    notes: Array.isArray(out.notes) ? out.notes.map(n => String(n).trim()).filter(Boolean).slice(0, 6) : [],
  };
}

module.exports = { propose };
