// Phase 173 — the employment contract of an employee file, built from the terms the manager typed.
//
// Structure follows the usual Israeli personal employment agreement (recitals, personal agreement,
// role, employee's declarations, term + trial, hours, pay, travel, attendance, pension + section 14,
// vacation / sick / holidays / convalescence, confidentiality (+ optional non-solicitation), termination, general),
// compared on 2.12.2026 with three published samples. Oran's rule for this text: never write "לפי
// החוק" alone — name the law or the extension order and say what the employee gets.
// Three variants for hours and pay: hourly by shifts, monthly, and "global" (base salary + a separate
// global overtime component for an agreed number of hours — the split is what makes it valid).
// Sales commissions are appendix ב, added only for an employee with a commission rate.
// Assumes the 2008 extension order for event halls and gardens applies to the business (clause
// 2.2); under it tips from guests are not wages, and tips are deliberately not mentioned (his
// decision). THE WORDING IS A DRAFT THAT NO LAWYER HAS REVIEWED — the screen says so.
const BLANK = '________';
const v = x => (x === null || x === undefined || String(x).trim() === '' ? BLANK : String(x).trim());
const money = n => (n === null || n === undefined || n === '' ? BLANK : Number(n).toLocaleString('he-IL'));
const dmy = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}.${m}.${y}`; };
const MONTHS_HE = { 1: 'חודש', 2: 'חודשיים', 3: 'שלושה חודשים', 4: 'ארבעה חודשים', 5: 'חמישה חודשים', 6: 'שישה חודשים' };

const OVERTIME = 'לפי סעיף 16 לחוק שעות עבודה ומנוחה, התשי"א-1951, העובד זכאי ל-125% משכרו עבור כל אחת משתי השעות הנוספות הראשונות ביום, ול-150% עבור כל שעה נוספת שאחריהן.';

function hoursSection(e) {
  const p = [];
  if (e.pay_type === 'hourly' || e.scope === 'shifts') {
    p.push('6.1 העובד יועסק לפי משמרות, בהתאם לסידור עבודה שיפרסם המעסיק מראש ולצורכי העבודה. היקף העבודה משתנה מחודש לחודש.');
    p.push('6.2 משמרת נחשבת משובצת רק לאחר שהעובד אישר אותה. עובד שאישר משמרת ואינו יכול להגיע יודיע על כך מוקדם ככל האפשר.');
    p.push(`6.3 עבודה בשעות נוספות תיעשה רק באישור מראש של הממונה. ${OVERTIME}`);
  } else if (e.pay_type === 'global') {
    p.push(`6.1 העובד יועסק במשרה מלאה, 182 שעות בחודש, בימים ${v(e.work_days)}.`);
    p.push(`6.2 התפקיד דורש מעת לעת עבודה מעבר לשעות הרגילות. הצדדים מעריכים את ההיקף בעד ${v(e.global_hours)} שעות נוספות בחודש, והתמורה עבורן קבועה בסעיף 7.`);
    p.push(`6.3 עבודה מעבר למכסה שבסעיף 6.2 תיעשה רק באישור מראש של הממונה, ותשולם בנפרד. ${OVERTIME}`);
  } else {
    p.push(`6.1 העובד יועסק בימים ${v(e.work_days)}, בשעות ${v(e.work_hours)}.`);
    p.push(`6.2 עבודה בשעות נוספות תיעשה רק באישור מראש של הממונה. ${OVERTIME}`);
  }
  p.push(`6.4 יום המנוחה השבועי של העובד: ${v(e.rest_day)}.`);
  p.push('6.5 עבודה ביום המנוחה השבועי תיעשה רק כשהדבר מותר לפי חוק שעות עבודה ומנוחה. לפי סעיף 17 לחוק, העובד זכאי עבורה ל-150% משכרו ולשעות מנוחה חלופיות. אותן הוראות חלות על עבודה בימי חג, שדינם כדין המנוחה השבועית.');
  p.push('6.6 לפי סעיף 20 לחוק שעות עבודה ומנוחה, ביום עבודה של שש שעות ומעלה העובד זכאי להפסקה למנוחה ולסעודה של 45 דקות לפחות, מתוכן 30 דקות רצופות לפחות. ביום שלפני המנוחה השבועית או חג ההפסקה היא 30 דקות לפחות. ההפסקה אינה חלק משעות העבודה ואינה בתשלום, אלא אם העובד נדרש להישאר במקום העבודה במהלכה. בנוסף העובד רשאי להפסיק את עבודתו לשימוש בשירותים לפי צרכיו, לפי סעיף 20א לחוק.');
  return { heading: '6. שעות העבודה', paragraphs: p };
}

function paySection(e) {
  const p = [];
  if (e.pay_type === 'hourly') {
    p.push(`7.1 שכר העובד הוא ${money(e.wage)} ₪ ברוטו לכל שעת עבודה בפועל.`);
  } else if (e.pay_type === 'global') {
    // Phase 187 (Oran): the clause opens with the total he typed, then says what it is made of
    const total = e.wage != null && e.global_amount != null ? Number(e.wage) + Number(e.global_amount) : null;
    p.push(`7.1 שכרו הכולל של העובד הוא ${money(total)} ₪ ברוטו לחודש. השכר הכולל מורכב משני הרכיבים הבאים, שיופיעו בנפרד גם בתלוש השכר:`);
    p.push(`שכר יסוד: ${money(e.wage)} ₪ ברוטו לחודש, עבור משרה מלאה.`);
    // Phase 175: say how the hours split between the two legal rates, so the component can be checked
    const h150 = Number(e.global_hours_150) || 0;
    const split = h150 > 0 ? ` (מתוכן ${Number(e.global_hours) - h150} שעות לפי 125% ו-${h150} שעות לפי 150%)` : ' (לפי 125%)';
    p.push(`גמול שעות נוספות גלובלי: ${money(e.global_amount)} ₪ ברוטו לחודש, עבור עד ${v(e.global_hours)} שעות נוספות בחודש${e.global_hours ? split : ''}.`);
    p.push('7.2 הגמול הגלובלי חושב לפי ערך שעה של שכר היסוד חלקי 182, בתוספת הקבועה בסעיף 16 לחוק שעות עבודה ומנוחה, ואינו נמוך מהתמורה המגיעה לפי החוק עבור מספר השעות האמור.');
    p.push('7.3 עבד העובד בחודש מסוים יותר שעות נוספות מהמכסה, ישולם לו ההפרש לפי סעיף 16 לחוק. המעסיק יבדוק זאת מדי חודש לפי רישום הנוכחות.');
    p.push('7.4 הגמול הגלובלי משולם כנגד עבודה בפועל בשעות נוספות. אחת לשישה חודשים יבדקו הצדדים אם המכסה משקפת את היקף העבודה בפועל, ויעדכנו אותה בכתב לפי הצורך.');
    p.push('7.5 ההפרשות הסוציאליות יחושבו משכר היסוד. הגמול הגלובלי אינו חלק מהשכר לעניין זה, כל עוד הוא משקף שעות נוספות בפועל.');
  } else {
    p.push(`7.1 שכר העובד הוא ${money(e.wage)} ₪ ברוטו לחודש עבודה מלא.`);
  }
  p.push('7.6 לפי חוק הגנת השכר, התשי"ח-1958, השכר ישולם עד היום ה-9 בכל חודש עבור החודש הקודם, בהעברה לחשבון הבנק של העובד, ויפורט בתלוש שכר.');
  p.push('7.7 מהשכר ינוכו מס הכנסה, ביטוח לאומי, ביטוח בריאות וחלקו של העובד בהפרשות לפנסיה, כנדרש בדין.');
  if (hasCommission(e)) p.push('7.8 העובד זכאי לעמלות מכירה. תנאי העמלות קבועים בנספח ב להסכם זה.');
  return { heading: '7. השכר', paragraphs: p };
}

// Phase 180: clauses worded by the AI from the manager's free text (services/employmentClausesAI.js)
const custom = (e, topic) => (Array.isArray(e.extra_clauses?.clauses?.[topic]) ? e.extra_clauses.clauses[topic] : []);
const hasCommission = e => !!e.commission_rate || custom(e, 'commission').length > 0;
// Append them to a section, numbered on from its last numbered clause ("7.8" → "7.9", "7.10"…)
function addCustom(section, e, topic, prefix) {
  const list = custom(e, topic);
  let n = Math.max(0, ...section.paragraphs.map(t => { const m = new RegExp(`^${prefix}\\.(\\d+) `).exec(t); return m ? Number(m[1]) : 0; }));
  for (const c of list) section.paragraphs.push(`${prefix}.${++n} ${c}`);
  return section;
}

function commissionAppendix(e) {
  // a fixed rate (2.1) and/or what the manager wrote freely — tiers, bonuses — as 2.x clauses
  const rate = e.commission_rate ? [`2.1 העובד זכאי לעמלה בשיעור ${Number(e.commission_rate)}% מסכום העסקה בכל עסקה מזכה.`] : [];
  const own = custom(e, 'commission').map((c, i) => `2.${rate.length + i + 1} ${c}`);
  return {
    heading: 'נספח ב: תוכנית עמלות מכירה',
    paragraphs: [
      '1.1 "עסקה מזכה": הסכם לקיום אירוע שנחתם בין המעסיק ללקוח, שהעובד רשום במערכת המעסיק כאחראי המכירה שלו, ושהלקוח שילם בגינו מקדמה.',
      '1.2 "סכום העסקה": הסכום שהלקוח שילם בפועל למעסיק בגין העסקה, לפני מע"מ.',
      ...rate, ...own,
      '3.1 הזכאות לעמלה נוצרת כשהתשלום מהלקוח מתקבל בפועל אצל המעסיק, ובשיעור היחסי לתשלום שהתקבל.',
      '3.2 העמלה תשולם בתלוש השכר של החודש שאחרי החודש שבו התקבל התשלום, ותופיע בו כרכיב נפרד.',
      '3.3 עם כל תשלום עמלה יקבל העובד פירוט של העסקאות והסכומים שעליהם חושבה.',
      '4.1 בוטלה עסקה והמעסיק החזיר ללקוח כסף, תופחת העמלה בהתאם לסכום שהוחזר.',
      '4.2 עמלה ששולמה על סכום שהוחזר ללקוח תקוזז מעמלות עתידיות. העובד נותן בזאת הסכמה בכתב לקיזוז כזה.',
      '5.1 עסקה משויכת לעובד שרשום במערכת כאחראי המכירה שלה במועד חתימת ההסכם עם הלקוח.',
      '5.2 טיפלו בעסקה שני עובדים או יותר, יקבע המנהל את חלוקת העמלה לפני תשלומה ויודיע עליה לעובדים.',
      '6.1 העמלות הן חלק משכר העובד, ויובאו בחשבון בחישוב ההפרשות לפנסיה ולפיצויים, דמי חופשה ודמי מחלה.',
      '7.1 המעסיק רשאי לעדכן את שיעורי העמלה בהודעה בכתב של 30 ימים מראש. העדכון לא יחול על עסקאות שנחתמו לפני כניסתו לתוקף.',
      '8.1 הסתיימה העסקת העובד, יהיה זכאי לעמלה על עסקאות מזכות שנחתמו לפני יום העבודה האחרון שלו, בגין תשלומים שהתקבלו עד 90 ימים לאחר מכן.',
    ],
  };
}

// employee = a row of `employees`; business = { name, address, city, companyId }
function buildContract(employee, business = {}) {
  const e = employee;
  const b = business;
  const trial = Number(e.trial_months) || 0;
  const sections = [
    { heading: '1. מבוא', paragraphs: [
      '1.1 המבוא להסכם והנספחים שלו הם חלק בלתי נפרד ממנו.',
      '1.2 כותרות הסעיפים נועדו לנוחות בלבד ואינן משמשות לפרשנות.',
      '1.3 ההסכם מנוסח בלשון זכר מטעמי נוחות ומתייחס לכל המינים.',
    ] },
    { heading: '2. הסכם אישי', paragraphs: [
      '2.1 הסכם זה הוא הסכם אישי, והוא מסדיר את כל תנאי העבודה של העובד אצל המעסיק.',
      '2.2 על הצדדים חלים צווי ההרחבה הכלליים במשק. בכל עניין שבו החוק או צו הרחבה מיטיבים עם העובד יותר מהסכם זה, יחולו הם.',
      '2.3 הסכם זה משמש גם הודעה לעובד על תנאי עבודה לפי חוק הודעה לעובד ולמועמד לעבודה, התשס"ב-2002.',
    ] },
    { heading: '3. התפקיד', paragraphs: [
      `3.1 העובד יועסק בתפקיד ${v(e.role_title)}.${e.job_description ? ` עיקרי התפקיד: ${e.job_description.trim()}.` : ''}`,
      `3.2 הממונה הישיר על העובד: ${v(e.supervisor)}.`,
      `3.3 מקום העבודה: ${v(b.address)}, ובכל מקום אחר שבו המעסיק מקיים אירוע.`,
      '3.4 המעסיק רשאי לשנות את הגדרת התפקיד לפי צורכי העבודה, באופן סביר ולאחר שיחה עם העובד.',
    ] },
    { heading: '4. הצהרות והתחייבויות העובד', paragraphs: [
      '4.1 העובד יבצע את תפקידו במסירות, ביושר ובנאמנות, ולפי הוראות הממונים ונהלי מקום העבודה.',
      '4.2 העובד יודיע למעסיק מיד על כל עניין שעלול ליצור ניגוד עניינים עם תפקידו.',
      '4.3 העובד לא יקבל טובת הנאה מלקוח או מספק של המעסיק בקשר לעבודתו, אלא באישור המעסיק.',
      '4.4 העובד מאשר שהפרטים שמסר בתהליך הקליטה נכונים, ויעדכן את המעסיק בכל שינוי בהם.',
    ] },
    { heading: trial ? '5. תקופת ההסכם ותקופת ניסיון' : '5. תקופת ההסכם', paragraphs: [
      `5.1 העבודה מתחילה ביום ${dmy(e.start_date)}. ההסכם אינו לתקופה קצובה.`,
      ...(trial ? [`5.2 ${MONTHS_HE[trial] || `${trial} חודשים`} ראשונים של העבודה הם תקופת ניסיון. בתקופה זו כל צד רשאי לסיים את ההסכם בהודעה מוקדמת כאמור בסעיף 13.`] : []),
    ] },
    hoursSection(e),
    paySection(e),
    { heading: '8. נסיעות והוצאות', paragraphs: [
      '8.1 הוצאות נסיעה לעבודה וממנה ישולמו בתלוש השכר, לפי צו ההרחבה בדבר השתתפות המעסיק בהוצאות נסיעה לעבודה וממנה: עלות הנסיעה בתחבורה ציבורית עד לתקרה היומית הקבועה בצו.',
      '8.2 הוצאה אחרת שהעובד הוציא לצורך עבודתו תוחזר לו רק אם אושרה מראש ובכפוף לקבלה.',
    ] },
    { heading: '9. רישום נוכחות', paragraphs: [
      '9.1 העובד יחתים כניסה ויציאה בכל יום עבודה במערכת הנוכחות של המעסיק. הרישום במערכת הוא הבסיס לחישוב השכר, גם לעובד בשכר חודשי או גלובלי.',
      '9.2 בסוף כל חודש יוצג לעובד סיכום השעות, ימי החופשה וימי המחלה שלו, והעובד יאשר אותו או יבקש תיקון בתוך 7 ימים.',
      '9.3 המערכת רושמת את מיקום המכשיר ברגע ההחתמה בלבד, כדי לוודא שההחתמה נעשתה במקום העבודה. העובד נותן לכך הסכמה נפרדת.',
    ] },
    { heading: '10. ביטוח פנסיוני ופיצויי פיטורים', paragraphs: [
      '10.1 המעסיק יבטח את העובד בביטוח פנסיוני לפי צו ההרחבה לביטוח פנסיוני מקיף במשק: 6% על חשבון העובד, 6.5% על חשבון המעסיק לתגמולים ו-6% על חשבון המעסיק לפיצויים, מהשכר המבוטח. לעובד שיש לו ביטוח פנסיוני פעיל ההפרשה היא מיום העבודה הראשון ומבוצעת לאחר שלושה חודשי עבודה או בתום שנת המס, לפי המוקדם. לעובד שאין לו, ההפרשה מתחילה לאחר שישה חודשי עבודה.',
      '10.2 העובד יודיע למעסיק בכתב באיזו קרן או קופה הוא בוחר. לא הודיע, יבוטח בקרן ברירת מחדל לפי הדין.',
      '10.3 הצדדים מאמצים את האישור הכללי בדבר תשלומי מעסיקים לקרן פנסיה ולקופת ביטוח במקום פיצויי פיטורים לפי סעיף 14 לחוק פיצויי פיטורים, התשכ"ג-1963. האישור מצורף כנספח א. הפרשות המעסיק לפיצויים יבואו במקום פיצויי פיטורים בגין השכר והתקופה שבעדם הופרשו.',
      '10.4 המעסיק מוותר מראש על כל זכות להחזר כספים מתוך הפרשותיו, אלא במקרים הקבועים באישור הכללי.',
    ] },
    { heading: '11. חופשה, מחלה, חגים והבראה', paragraphs: [
      '11.1 חופשה שנתית, לפי חוק חופשה שנתית, התשי"א-1951: במקום עבודה של חמישה ימים בשבוע, 12 ימי עבודה בשנה בכל אחת מחמש השנים הראשונות, ומהשנה השישית לפי הוותק, כקבוע בחוק. עובד בשכר שעתי או במשרה חלקית זכאי לחלק יחסי, לפי ימי עבודתו בפועל. מועד החופשה יתואם מראש עם הממונה ויאושר במערכת.',
      '11.2 דמי מחלה, לפי חוק דמי מחלה, התשל"ו-1976: העובד צובר יום וחצי מחלה לכל חודש עבודה מלא, עד 90 ימים. עבור יום המחלה הראשון לא משולם שכר, עבור היום השני והשלישי משולם 50% מהשכר, ומהיום הרביעי 100%. היעדרות בשל מחלה תדווח במערכת ביום ההיעדרות, בצירוף אישור רפואי.',
      '11.3 דמי חגים ודמי הבראה, לפי צווי ההרחבה הכלליים במשק: לאחר שלושה חודשי עבודה העובד זכאי לשכר עבור תשעה ימי חג בשנה, ובלבד שלא נעדר ביום שלפני החג או שאחריו בלי הסכמת המעסיק. לאחר שנת עבודה העובד זכאי לדמי הבראה: חמישה ימים עבור השנה הראשונה, שישה ימים לשנה בשנים 2 ו-3, ושבעה ימים לשנה בשנים 4 עד 10, בתעריף ליום הבראה הקבוע בצו ההרחבה הכללי, ובאופן יחסי להיקף משרתו.',
      '11.4 ימי אבל, לפי צו ההרחבה הכללי (הסכם המסגרת): לאחר שלושה חודשי עבודה, עובד השרוי באבל על קרוב משפחה מדרגה ראשונה זכאי לשכר עבור ימי האבל שבהם נעדר, עד שבעה ימים.',
    ] },
    { heading: '12. סודיות ושמירה על רכוש', paragraphs: [
      '12.1 העובד ישמור בסוד כל מידע שהגיע אליו בעבודתו על המעסיק, על לקוחותיו, על ספקיו, על מחירים ועל אירועים, ולא ישתמש בו אלא לצורך תפקידו. ההתחייבות חלה גם לאחר סיום העבודה.',
      '12.2 רשימות לקוחות, פרטי לידים, הצעות מחיר וחוזים הם רכוש המעסיק. העובד לא יעתיק ולא יוציא אותם ממערכות המעסיק.',
      '12.3 העובד ישמור על ציוד המעסיק שנמסר לו, ויחזיר אותו במצב תקין בסיום העבודה.',
      ...(e.non_compete ? ['12.4 במשך שישה חודשים לאחר סיום העבודה, העובד לא יפנה ביוזמתו ללקוחות שטיפל בהם אצל המעסיק כדי להעביר את האירוע שלהם למקום אחר.'] : []),
    ] },
    { heading: '13. סיום ההסכם', paragraphs: [
      e.pay_type === 'hourly'
        ? '13.1 כל צד רשאי לסיים את ההסכם בהודעה מוקדמת בכתב, לפי חוק הודעה מוקדמת לפיטורים ולהתפטרות, התשס"א-2001: בשנת העבודה הראשונה, יום אחד לכל חודש עבודה; בשנה השנייה, 14 ימים ועוד יום לכל שני חודשי עבודה באותה שנה; בשנה השלישית, 21 ימים ועוד יום לכל שני חודשי עבודה באותה שנה; לאחר שלוש שנים, חודש.'
        : '13.1 כל צד רשאי לסיים את ההסכם בהודעה מוקדמת בכתב, לפי חוק הודעה מוקדמת לפיטורים ולהתפטרות, התשס"א-2001: בששת החודשים הראשונים, יום אחד לכל חודש עבודה; מהחודש השביעי ועד תום השנה הראשונה, שישה ימים ועוד יומיים וחצי לכל חודש עבודה נוסף; לאחר שנה, חודש.',
      '13.2 המעסיק רשאי לוותר על עבודת העובד בתקופת ההודעה המוקדמת ולשלם לו את תמורתה.',
      '13.3 לפני החלטה על פיטורים תינתן לעובד הזדמנות להשמיע את טענותיו.',
      '13.4 המעסיק רשאי לסיים את ההסכם לאלתר, בכפוף לדין, במקרה של גניבה, מעילה באמון, אלימות, או הפרת משמעת חמורה.',
      '13.5 בסיום העבודה העובד יעביר את תפקידו באופן מסודר, ויחזיר כל ציוד, מסמך ומידע של המעסיק שברשותו.',
      '13.6 המעסיק יערוך לעובד גמר חשבון וימסור לו אישור על תקופת העסקתו.',
    ] },
    { heading: '14. שונות', paragraphs: [
      '14.1 העובד מאשר שקיבל את התקנון למניעת הטרדה מינית וקרא אותו.',
      '14.2 הסכם זה מחליף כל הסכמה קודמת בין הצדדים, בכתב או בעל פה.',
      '14.3 שינוי בתנאי ההסכם ייעשה בכתב ובחתימת שני הצדדים.',
      '14.4 אין בהסכם כדי לגרוע מזכות המוקנית לעובד לפי כל דין.',
      '14.5 הודעות בין הצדדים יימסרו בכתב, לרבות בהודעה לטלפון הנייד שמסר העובד בקליטה.',
      '14.6 העובד מאשר שקרא את ההסכם, הבין אותו, חתם עליו מרצונו וקיבל עותק ממנו.',
    ] },
  ];
  const appendices = [
    { heading: 'נספח א', paragraphs: ['האישור הכללי בדבר תשלומי מעסיקים לקרן פנסיה ולקופת ביטוח במקום פיצויי פיטורים, לפי סעיף 14 לחוק פיצויי פיטורים (מצורף כלשונו).'] },
    ...(hasCommission(e) ? [commissionAppendix(e)] : []),
  ];
  // Phase 180: the free-text clauses go into their sections; 'general' becomes a section of its own
  addCustom(sections.find(x => x.heading.startsWith('6.')), e, 'hours', '6');
  addCustom(sections.find(x => x.heading.startsWith('7.')), e, 'pay', '7');
  if (custom(e, 'general').length) sections.push(addCustom({ heading: '15. תנאים נוספים', paragraphs: [] }, e, 'general', '15'));
  const customTexts = ['hours', 'pay', 'commission', 'general'].flatMap(t => custom(e, t));

  const missing = [];
  if (!b.companyId) missing.push('מספר ח.פ. / עוסק של העסק');
  if (!b.address) missing.push('כתובת העסק');
  if (!e.supervisor) missing.push('הממונה הישיר');
  if (!e.rest_day) missing.push('יום המנוחה השבועי');
  if (e.pay_type !== 'hourly' && !e.work_days) missing.push('ימי העבודה');
  if (e.pay_type === 'monthly' && e.scope !== 'shifts' && !e.work_hours) missing.push('שעות העבודה');
  // Phase 174: the employee fills these in himself in his onboarding (step 1)
  if (!e.id_number || !e.address) missing.push('תעודת זהות וכתובת של העובד (ימלא בעצמו בקליטה)');

  return {
    title: 'הסכם עבודה אישי',
    parties: [
      `בין: ${v(b.name)}, ח.פ./ע.מ. ${v(b.companyId)}, כתובת: ${v(b.address)} (להלן: "המעסיק")`,
      `לבין: ${v(e.full_name)}, ת"ז ${v(e.id_number)}, כתובת: ${v(e.address)} (להלן: "העובד")`,
    ],
    recitals: [
      `הואיל והמעסיק מעוניין להעסיק את העובד בתפקיד ${v(e.role_title)};`,
      'והואיל והעובד מצהיר כי הוא בעל הכישורים והיכולת למלא את התפקיד, וכי אין מניעה חוקית או חוזית להעסקתו;',
      'והואיל והצדדים מעוניינים לקבוע את תנאי העבודה בהסכם זה;',
      'לפיכך הוסכם בין הצדדים כדלקמן:',
    ],
    sections,
    appendices,
    missing,
    // for the manager's preview only: which clauses came from his free text, and the AI's open questions
    custom: customTexts,
    ai_notes: e.extra_clauses?.notes || [],
    ai_failed: !!e.extra_clauses?.failed,
  };
}

// ---- Phase 181: the manager can edit any text of the contract (like the customer contracts) --------
// Every text has a stable key: 'title', 'party|0', 'recital|2', 'h|s6' (a heading), 's6|6.5' (a numbered
// clause), 's7|#1' (an unnumbered line, by position), 'apB|2.1' (appendix ב). An edit is stored per
// employee as { text, base } — base = the automatic wording at the moment of the edit — and replaces
// the automatic text; an empty text removes the clause. When the automatic wording later changes (the
// terms were edited), the key is reported in `stale`, because the manual text may now be out of date.
// Phase 182 adds two things to the same map: a whole section is removed by an empty heading
// ('h|s8' → text ''), and a brand-new clause is an entry 'add|s7|<id>' = { text, added: true } that is
// appended to its section and numbered on from the section's last clause ('add|s15|…' opens
// "15. תנאים נוספים" at the end when the contract has no such section). Numbers are never shifted:
// a removed clause or section leaves a gap, so references between clauses stay true.
const secKey = h => { const m = /^(\d+)\./.exec(h); return m ? `s${m[1]}` : h.startsWith('נספח ב') ? 'apB' : h.startsWith('נספח א') ? 'apA' : `x${h}`; };
const EXTRA_SECTION = { key: 's15', heading: '15. תנאים נוספים' };
function withEdits(c, edits) {
  const ed = edits && typeof edits === 'object' ? edits : {};
  const edited = [], stale = [], removed = [], base = {};
  const take = (key, text) => {
    base[key] = text;
    const e = ed[key];
    if (!e || typeof e.text !== 'string') return text;
    edited.push(key);
    if (e.base !== text) stale.push(key);
    return e.text;
  };
  const added = sk => Object.keys(ed).filter(k => k.startsWith(`add|${sk}|`) && ed[k]?.added && typeof ed[k].text === 'string' && ed[k].text.trim())
    .sort((x, y) => String(ed[x].at || '').localeCompare(String(ed[y].at || '')));
  c.title = take('title', c.title);
  c.parties = c.parties.map((t, i) => take(`party|${i}`, t));
  c.recitals = c.recitals.map((t, i) => take(`recital|${i}`, t));
  if (added(EXTRA_SECTION.key).length && !c.sections.some(x => secKey(x.heading) === EXTRA_SECTION.key)) c.sections.push({ heading: EXTRA_SECTION.heading, paragraphs: [] });
  const keep = sec => {
    const sk = secKey(sec.heading), keys = [], paragraphs = [];
    let group = Number(/^s(\d+)$/.exec(sk)?.[1]) || 0, last = 0, maxGroup = 0;
    sec.paragraphs.forEach((t, i) => {
      const m = /^(\d+)\.(\d+) /.exec(t);
      if (m) { maxGroup = Math.max(maxGroup, Number(m[1])); if (!group || Number(m[1]) === group) last = Math.max(last, Number(m[2])); }
      const key = `${sk}|${m ? `${m[1]}.${m[2]}` : `#${i}`}`;
      const out = take(key, t);
      if (!out.trim()) { removed.push({ key, text: t }); return; }
      keys.push(key); paragraphs.push(out);
    });
    if (!group) { group = maxGroup + 1; last = 0; } // an appendix: new clauses open the next group (9.1, 9.2…)
    for (const key of added(sk)) {
      const text = ed[key].text.trim();
      edited.push(key); base[key] = '';
      keys.push(key); paragraphs.push(`${group}.${++last} ${text}`);
    }
    sec.key = sk; sec.keys = keys; sec.paragraphs = paragraphs;
    const heading = take(`h|${sk}`, sec.heading);
    if (!heading.trim()) { removed.push({ key: `h|${sk}`, text: `${sec.heading} (הסעיף כולו)` }); edited.pop(); return false; }
    sec.heading = heading;
    return true;
  };
  c.sections = c.sections.filter(keep);
  c.appendices = c.appendices.filter(keep);
  Object.defineProperty(c, 'base', { value: base, enumerable: false }); // for the route, not sent to the screen
  return Object.assign(c, { edited, stale, removed });
}

// One change to the edits map → the new map, or { error } in Hebrew. `auto` = the automatic wording by
// key (contract.base of the contract built without edits). Used by the click-to-edit route and by the
// assistant's approved proposals, so both follow the same rules.
//   key 's7|7.1' / 'h|s8' / 'title' …  text: new wording · '' remove (a heading: the whole section) · null restore
//   key 'add|s7'                        text: a new clause for that section
//   key 'add|s7|<id>'                   text: reword the added clause · '' or null drop it
function editOne(edits, auto, key, text, by) {
  const next = { ...(edits || {}) };
  const at = new Date().toISOString();
  const add = /^add\|([a-zA-Z0-9]+)(?:\|([a-z0-9]+))?$/.exec(key);
  if (add) {
    // an added clause is always numbered by the system: a number typed (or left from the screen) at its start is dropped
    if (typeof text === 'string') text = text.replace(/^\d+\.\d+\s+/, '').trim();
    const [, sk, id] = add;
    if (sk !== EXTRA_SECTION.key && !(`h|${sk}` in auto)) return { error: 'הסעיף שאליו רצית להוסיף כבר לא קיים בחוזה' };
    if (sk === 'apA') return { error: 'לנספח א אי אפשר להוסיף סעיפים' };
    if (id) {
      if (!next[key]) return { error: 'הסעיף שהוספת כבר לא קיים' };
      if (!text) delete next[key]; else next[key] = { ...next[key], text };
      return { edits: next };
    }
    if (!text) return { error: 'הסעיף החדש ריק' };
    next[`add|${sk}|${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`] = { text, added: true, by, at };
    return { edits: next };
  }
  if (!(key in auto)) return { error: 'הטקסט הזה כבר לא קיים בחוזה' };
  if (text === '' && (key === 'title' || /^(party|recital)\|/.test(key))) return { error: 'את הכותרת ואת פרטי הצדדים אפשר לערוך, לא למחוק' };
  if (text === null || text === auto[key]) delete next[key];
  else next[key] = { text, base: auto[key], by, at };
  return { edits: next };
}

module.exports = { buildContract, withEdits, editOne, EXTRA_SECTION };