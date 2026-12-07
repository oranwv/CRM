// What to tell the user when an AI assistant call fails (Phase 226). Until now every failure
// read "העוזר לא זמין כרגע, נסה שוב", which says nothing about why (Oran, 7.12.2026: "מה זה?").
// → { status, error } for res.status(status).json({ error })
function aiError(err) {
  const status = err?.status || err?.response?.status || 0;
  const code = String(err?.code || err?.error?.code || err?.error?.type || '');
  const msg = String(err?.error?.message || err?.message || '');
  if (code === 'insufficient_quota' || /exceeded your current quota|billing/i.test(msg))
    return { status: 503, error: 'נגמרה היתרה בחשבון OpenAI של המערכת, ולכן העוזר לא עונה. צריך לטעון את החשבון.' };
  if (status === 429)
    return { status: 503, error: 'שירות ה-AI עמוס כרגע (הגענו למגבלת הקצב). נסה שוב בעוד דקה.' };
  if (/timeout|timed out|ETIMEDOUT|ECONNRESET|ECONNABORTED/i.test(`${code} ${msg} ${err?.name || ''}`))
    return { status: 504, error: 'העוזר לא הספיק לענות בזמן. נסה שוב, ואם זה חוזר — בקש שינוי אחד בכל פעם.' };
  if (status === 401 || status === 403)
    return { status: 503, error: 'החיבור של המערכת ל-OpenAI לא תקין (מפתח או הרשאה). צריך לבדוק את ההגדרה בשרת.' };
  if (status >= 500)
    return { status: 503, error: 'שירות ה-AI (OpenAI) לא זמין כרגע. נסה שוב בעוד רגע.' };
  if (/context length|maximum context|too many tokens|string too long/i.test(msg))
    return { status: 400, error: 'המסמך והשיחה ארוכים מדי לעוזר. סגור את השיחה עם העוזר, פתח אותה מחדש ונסה שוב.' };
  return { status: 500, error: `העוזר נתקל בשגיאה${status ? ` (${status})` : ''}. נסה שוב; אם זה חוזר, שלח צילום של ההודעה הזו.` };
}
module.exports = { aiError };
