// The text of the "WhatsApp send failed" alert (Phase 191): what went out, what did not, and the
// reason the server gave — instead of a bare "שגיאה בשליחת הוואטסאפ".
// progress = { textSent, filesSent, failedName }
export function waSendErrorText(err, progress = {}) {
  const d = err?.response?.data || {};
  const reason = d.error && !/^Failed to /.test(d.error) ? d.error : '';
  const lines = [];
  if (progress.failedName) lines.push(`הקובץ "${progress.failedName}" לא נשלח.`);
  else lines.push(progress.textSent || progress.filesSent ? 'חלק מהשליחה נכשל.' : 'שגיאה בשליחת הוואטסאפ.');
  if (progress.textSent) lines.push('הודעת הטקסט כן נשלחה.');
  if (progress.filesSent) lines.push(`${progress.filesSent} קבצים כן נשלחו.`);
  if (reason) lines.push(`הסיבה: ${reason}`);
  if (!err?.response) lines.push('אין תשובה מהשרת — בדוק את החיבור לאינטרנט ונסה שוב.');
  if (d.detail) lines.push(`פרטים טכניים: ${String(d.detail).slice(0, 200)}`);
  return lines.join('\n');
}
