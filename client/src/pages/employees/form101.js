// Phase 174 — the wording of tax form 101 (0101/130, updated 11.2025), shared by the employee's
// form and by the manager's view of the answers. Keys are what is stored in employees.form101.
export const GENDER  = { male: 'זכר', female: 'נקבה' };
export const MARITAL = { single: 'רווק/ה', married: 'נשוי/אה', divorced: 'גרוש/ה', widowed: 'אלמן/ה', separated: 'פרוד/ה' };
export const HEALTH_FUNDS = ['כללית', 'מכבי', 'מאוחדת', 'לאומית'];

// Part ד of the form (and the same list in part ה, for other income)
export const INCOME = [
  { value: 'monthly',    label: 'משכורת חודש',           hint: 'עבודה של 18 ימים בחודש לפחות' },
  { value: 'additional', label: 'משכורת בעד משרה נוספת', hint: 'יותר מ-5 שעות ביום, בנוסף למשכורת או לקצבה ממקום אחר' },
  { value: 'partial',    label: 'משכורת חלקית',          hint: '5 שעות ביום או פחות' },
  { value: 'daily',      label: 'שכר עבודה (עובד יומי)',  hint: 'פחות מ-18 ימים בחודש, ולפחות 8 שעות בשבוע' },
  { value: 'pension',    label: 'קצבה' },
  { value: 'grant',      label: 'מלגה' },
];
export const incomeLabel = v => INCOME.find(i => i.value === v)?.label || v;

// Part ח — exemption / credit requests. `extra` = fields the form asks for next to the box.
export const CREDITS = [
  { key: '2a', label: 'אני נכה 100% או עיוור/ת לצמיתות', note: 'מצרפים אישור' },
  { key: '2b', label: 'בנוסף, אני מקבל/ת תגמול חודשי לפי חוק הנכים או חוק נפגעי פעולות איבה', note: 'מצרפים אישור' },
  { key: '3',  label: 'אני תושב/ת קבוע/ה ביישוב מזכה', note: 'מצרפים אישור מהרשות בטופס 1312א', extra: [['settlement', 'שם היישוב', 'text'], ['from', 'מתאריך', 'date']] },
  { key: '4',  label: 'אני עולה חדש/ה או תושב/ת חוזר/ת', note: 'מצרפים תעודת עולה', extra: [['from', 'מתאריך', 'date']] },
  { key: '5',  label: 'בגין בן/בת זוגי שגר/ה איתי ואין לו/לה הכנסות', note: 'רק אם אחד מכם הגיע לגיל פרישה, או נכה או עיוור' },
  { key: '6',  label: 'אני הורה במשפחה חד-הורית החי/ה בנפרד' },
  { key: '7',  label: 'בגין ילדיי שבחזקתי', note: 'הורה במשפחה חד-הורית שמקבל את קצבת הילדים, אישה נשואה או הורה יחיד' },
  { key: '8',  label: 'בגין ילדיי', note: 'הורה שלא סימן את הסעיף הקודם, ואישה לא נשואה שילדיה אינם בחזקתה' },
  { key: '9',  label: 'אני הורה יחיד לילדיי שבחזקתי' },
  { key: '10', label: 'בגין ילדיי שאינם בחזקתי, ואני משתתף/ת בכלכלתם', note: 'מצרפים פסק דין' },
  { key: '11', label: 'אני הורה לילדים עם מוגבלות שטרם מלאו להם 19', note: 'מצרפים אישור גמלת ילד נכה' },
  { key: '12', label: 'בגין מזונות לבן/בת זוגי לשעבר', note: 'למי שנישא בשנית. מצרפים פסק דין' },
  { key: '13', label: 'מלאו לי 16 וטרם מלאו לי 18 בשנת המס' },
  { key: '14', label: 'אני חייל/ת משוחרר/ת או שירתתי בשירות לאומי', note: 'מצרפים תעודת שחרור', extra: [['from', 'תחילת השירות', 'date'], ['to', 'סיום השירות', 'date']] },
  { key: '15', label: 'בגין סיום לימודים לתואר אקדמי, התמחות או לימודי מקצוע', note: 'מצרפים הצהרה בטופס 119' },
  { key: '16', label: 'שירתתי כלוחם/ת מילואים בשנת המס הקודמת', note: 'מצרפים אישור מצה"ל', extra: [['days', 'מספר ימי המילואים', 'number']] },
];

// Part ט — tax coordination
export const COORDINATION = [
  { value: 'none',   label: 'לא מבקש/ת תיאום מס' },
  { value: 'no_income', label: 'לא הייתה לי הכנסה מתחילת שנת המס עד שהתחלתי לעבוד כאן' },
  { value: 'other',  label: 'יש לי הכנסות נוספות ממשכורת (מפרטים למטה)' },
  { value: 'approved', label: 'פקיד השומה אישר תיאום מס (מצרפים את האישור)' },
];
