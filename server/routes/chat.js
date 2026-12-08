const router = require('express').Router();
const { biz } = require('../services/businessProfile');
const { OpenAI } = require('openai');
const pool = require('../db/pool');
const requireAuth = require('../middleware/auth');
const { sendText, configured: waConfigured } = require('../services/metaWhatsapp');
const { getSignedUrl } = require('../services/storageService');

const { openai: meteredOpenAI } = require('../services/openaiClient');
const getClient = () => meteredOpenAI('assistant-chat');
const assistantActions = require('../services/assistantActions'); // Phase 168: actions on leads and cards
const { requestedAttachments } = require('../services/assistantAttachments'); // Phase 221
const systemGuide = require('../services/systemGuide');

// ── Phase 224: things a manager taught the assistant ─────────────────────────────────────────
// A correction ("לא, זה לא אישור ניהול חשבון") or "תזכור ש…" from a manager becomes a card; once he
// confirms it, the rule is stored and goes into the prompt of every user's assistant.
const canTeach = (roles) => roles.includes('admin') || roles.includes('manager');
const cleanLesson = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 400);
const LESSON_LIMIT = 80;
const LESSON_TOOL = {
  type: 'function',
  function: {
    name: 'propose_lesson',
    description: 'מציג למנהל כרטיס "לזכור מעכשיו?" עם כלל שהעוזר ילמד לתמיד. קרא לזה כשהמשתמש מתקן אותך ("לא, זה לא…", "טעית", "זה לא נכון, …") או מבקש שתזכור / שתדע משהו מעכשיו ("תזכור ש…", "מעכשיו כש… אז…"). אל תקרא לזה על דברים חד-פעמיים או על מידע על ליד מסוים.',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string', description: 'הכלל, במשפט אחד או שניים, מנוסח כך שיהיה ברור גם בלי השיחה הזו. למשל: "אישור ניהול חשבון הוא מסמך מהבנק; הוא לא אישור ניכוי מס במקור ולא אישור ניהול ספרים."' } },
      required: ['text'],
    },
  },
}; // Phase 218: the user guide the assistant explains the system from

const ADMIN_SET   = new Set(['admin', 'manager']);
const SALES_SET   = new Set(['admin', 'manager', 'sales_manager', 'sales']);
// Roles that see every rep's leads (lead scoping in the tools below)
const ALL_LEADS_SET = new Set(['admin', 'manager', 'sales_manager']);
const LEAD_SET    = new Set(['admin', 'manager', 'sales_manager', 'sales', 'production']);
const OPS_SET     = new Set(['admin', 'manager', 'operations', 'production']);
const SUPPLY_SET  = new Set(['admin', 'manager', 'suppliers']);
const RSVP_SET    = new Set(['admin', 'manager', 'rsvp']);

function hasRole(userRoles, set) {
  return userRoles.some(r => set.has(r));
}

const TOOL_DEFS = {
  get_my_tasks: {
    type: 'function',
    function: {
      name: 'get_my_tasks',
      description: 'מחזיר משימות ותזכורות של המשתמש שטרם הושלמו',
      parameters: {
        type: 'object',
        properties: {
          urgent_only: { type: 'boolean', description: 'true כדי להחזיר רק משימות שעבר מועדן' }
        },
        required: []
      }
    }
  },
  get_today_schedule: {
    type: 'function',
    function: {
      name: 'get_today_schedule',
      description: 'מחזיר פגישות ומשימות להיום',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  get_schedule: {
    type: 'function',
    function: {
      name: 'get_schedule',
      description: 'מחזיר פגישות, אירועים וחתונות לכל טווח תאריכים. GPT מחשב from_date/to_date לפי השאלה ("השבוע", "החודש", "השנה", "בקיץ", "במרץ" וכו\'). ניתן לבקש רק ספירה (count_only=true).',
      parameters: {
        type: 'object',
        properties: {
          from_date:  { type: 'string',  description: 'תאריך התחלה YYYY-MM-DD' },
          to_date:    { type: 'string',  description: 'תאריך סיום YYYY-MM-DD (כולל)' },
          count_only: { type: 'boolean', description: 'true אם המשתמש שואל רק כמה (ספירה, ללא רשימה)' }
        },
        required: ['from_date', 'to_date']
      }
    }
  },
  get_leads: {
    type: 'function',
    function: {
      name: 'get_leads',
      description: 'מחזיר רשימת לידים, ניתן לסנן לפי שלב, עדיפות, חיפוש שם',
      parameters: {
        type: 'object',
        properties: {
          stage: {
            type: 'string',
            enum: ['new','contacted','meeting_scheduled','meeting','offer_sent','negotiation','contract_sent','contract_signed','deposit','production','completed','lost'],
            description: 'שלב לסינון — מפה עברית לערך DB: חדש=new, נחתם חוזה=contract_signed, שיחה ראשונית=contacted, נקבעה פגישה=meeting_scheduled, בוצעה פגישה=meeting, הצעת מחיר נשלחה=offer_sent, מו"מ=negotiation, חוזה נשלח=contract_sent, מקדמה=deposit, הפקה=production, הסתיים=completed, לא סגרו=lost'
          },
          priority:      { type: 'string', enum: ['דחוף','גבוה','רגיל'], description: 'עדיפות: דחוף, גבוה, רגיל' },
          search:        { type: 'string', description: 'חיפוש לפי שם' },
          limit:         { type: 'number', description: 'מספר תוצאות (ברירת מחדל 15, מקסימום 30)' },
          include_closed: { type: 'boolean', description: 'true כאשר שואלים על שלבים סגורים: deposit, production, completed, lost. ברירת מחדל: false' },
          no_open_tasks:  { type: 'boolean', description: 'true — החזר רק לידים שאין להם אף משימה פתוחה' }
        },
        required: []
      }
    }
  },
  get_lead_details: {
    type: 'function',
    function: {
      name: 'get_lead_details',
      description: 'מחזיר פרטים מלאים של ליד: אינטראקציות, משימות פתוחות',
      parameters: {
        type: 'object',
        properties: {
          lead_id: { type: 'number', description: 'מזהה הליד' }
        },
        required: ['lead_id']
      }
    }
  },
  search_lead_history: {
    type: 'function',
    function: {
      name: 'search_lead_history',
      description: 'מחפש בכל ההיסטוריה של ליד אחד: תמלולי שיחות טלפון, סיכומי שיחות, הערות, פגישות, אימיילים והודעות וואטסאפ. להשתמש בכל שאלה על מה נאמר / סוכם / הובטח / דובר עם הלקוח (תאריך, מחיר, כמות מוזמנים, כשרות, התנגדויות וכו\'), ובכל בקשה למצוא איפה משהו הוזכר. מחזיר את המקורות עם כותרת לכל מקור (סוג, תאריך ושעה, מי) וזמן משוער בתוך התמלול.',
      parameters: {
        type: 'object',
        properties: {
          lead_id:  { type: 'number', description: 'מזהה הליד' },
          question: { type: 'string', description: 'מה מחפשים, בניסוח מלא (למשל: "כל אזכור של תאריך האירוע")' }
        },
        required: ['lead_id', 'question']
      }
    }
  },
  get_urgent_leads: {
    type: 'function',
    function: {
      name: 'get_urgent_leads',
      description: 'מחזיר לידים פעילים שהאינטראקציה האחרונה איתם הייתה לפני יותר מ-N ימים, או שאין אינטראקציה בכלל. השתמש בכלי זה כשמבקשים: "לידים שלא דיברנו איתם", "לידים שצריך לחזור אליהם", "לידים ללא מענה מעל X ימים".',
      parameters: {
        type: 'object',
        properties: {
          days_without_contact: { type: 'number', description: 'ימים ללא מענה (ברירת מחדל 3)' }
        },
        required: []
      }
    }
  },
  get_op_tasks: {
    type: 'function',
    function: {
      name: 'get_op_tasks',
      description: 'מחזיר משימות תפעול',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', description: 'open, in_progress, done' }
        },
        required: []
      }
    }
  },
  get_maintenance: {
    type: 'function',
    function: {
      name: 'get_maintenance',
      description: 'מחזיר לוח תחזוקה — מה מתוכנן ומה עבר את המועד',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  get_suppliers: {
    type: 'function',
    function: {
      name: 'get_suppliers',
      description: 'מחזיר רשימת ספקים, ניתן לסנן לפי קטגוריה או חיפוש שם',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'קטגוריית ספק' },
          search:   { type: 'string', description: 'חיפוש שם ספק' }
        },
        required: []
      }
    }
  },
  get_rsvp_summary: {
    type: 'function',
    function: {
      name: 'get_rsvp_summary',
      description: 'מחזיר סיכום קמפיינים של אישורי הגעה עם ספירות מוזמנים',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },

  // ── Read tools added 2026-09-13 (landing-page roadmap: "עוזר AI לכל השאלות") ──
  get_lead_documents: {
    type: 'function',
    function: {
      name: 'get_lead_documents',
      description: 'מחזיר את המסמכים של ליד: הצעות מחיר (תאריך, סכום), חוזים (נשלח/נחתם, סכום, כמה פעמים דף החתימה נפתח), מסמכים פיננסיים (חשבוניות/קבלות שהופקו או ממתינות לאישור) וקבצים. השתמש כששואלים "נשלחה הצעה?", "החוזה נחתם?", "הופקה חשבונית?", "מה הסכום של העסקה".',
      parameters: {
        type: 'object',
        properties: { lead_id: { type: 'number', description: 'מזהה הליד' } },
        required: ['lead_id']
      }
    }
  },
  get_sales_worklist: {
    type: 'function',
    function: {
      name: 'get_sales_worklist',
      description: 'רשימת השיחות המדורגת של AI מכירות — מי הכי דחוף לטפל בו היום: חוזים שנשלחו וטרם נחתמו, הצעות מחיר פתוחות, דחופים. השתמש כששואלים "מה הכי דחוף", "למי לחזור קודם", "מה מצב המכירות".',
      parameters: {
        type: 'object',
        properties: { limit: { type: 'number', description: 'כמה לידים להחזיר (ברירת מחדל 10, מקסימום 25)' } },
        required: []
      }
    }
  },
  get_analytics_kpis: {
    type: 'function',
    function: {
      name: 'get_analytics_kpis',
      description: 'מספרי אנליטיקס לתקופה: כמה לידים התקבלו, כמה הצעות וחוזים נשלחו, כמה נחתמו, כמה אבדו, אחוז סגירה, ומקורות הלידים. GPT מחשב from_date/to_date לפי השאלה ("החודש", "ספטמבר", "הרבעון").',
      parameters: {
        type: 'object',
        properties: {
          from_date: { type: 'string', description: 'YYYY-MM-DD' },
          to_date:   { type: 'string', description: 'YYYY-MM-DD (כולל)' }
        },
        required: ['from_date', 'to_date']
      }
    }
  },
  get_finance_summary: {
    type: 'function',
    function: {
      name: 'get_finance_summary',
      description: 'תמונת מצב כספים: מסמכים פיננסיים שממתינים לאישור מנהל, הוצאות שחסרה להן חשבונית בהתאמה האחרונה, חשבוניות ספקים שנסרקו מהמייל החודש, ומקדמות/תשלומים שסומנו כהתקבלו בכרטיס הליד בלי שהופקה קבלה.',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  get_event_brief: {
    type: 'function',
    function: {
      name: 'get_event_brief',
      description: 'בריף ההפקה של אירוע (לפי ליד): פרטי האירוע, תפריט/שף/בר מהחוזה, הערות הבריף, ספקי האירוע, מצב הצ\'קליסט וההושבה. השתמש כששואלים על אירוע ספציפי בהפקה: "מה הספקים של האירוע של X", "מה חסר לאירוע של שבת".',
      parameters: {
        type: 'object',
        properties: { lead_id: { type: 'number', description: 'מזהה הליד' } },
        required: ['lead_id']
      }
    }
  },
  get_employee_activity: {
    type: 'function',
    function: {
      name: 'get_employee_activity',
      description: 'למנהלים: פעילות עובדים בטווח תאריכים — שיחות, פגישות, הערות, הודעות וואטסאפ, משימות שנוצרו/הושלמו, לידים שנוצרו, שעות פעילות, ותוצאות (הצעות שנשלחו, חוזים שנחתמו). השתמש כששואלים "מי עבד השבוע", "כמה שיחות עשתה נועה", "מי סגר הכי הרבה".',
      parameters: {
        type: 'object',
        properties: {
          from_date: { type: 'string', description: 'YYYY-MM-DD' },
          to_date:   { type: 'string', description: 'YYYY-MM-DD (כולל)' }
        },
        required: ['from_date', 'to_date']
      }
    }
  },

  // ── Action tools: they only PROPOSE — the user confirms in a card in the chat ──
  propose_task: {
    type: 'function',
    function: {
      name: 'propose_task',
      description: 'מציע למשתמש ליצור משימה/תזכורת (המשתמש מאשר בכרטיס בצ\'אט — שום דבר לא נשמר בלי אישור). השתמש כשהמשתמש מבקש "צור לי משימה", "תזכיר לי", "תזכורת מחר", או כשהצעת פעולה והוא אמר "כן, תעשה את זה".',
      parameters: {
        type: 'object',
        properties: {
          title:   { type: 'string', description: 'כותרת המשימה בעברית, קצרה וברורה' },
          lead_id: { type: 'number', description: 'מזהה הליד שהמשימה קשורה אליו (אם רלוונטי; חפש עם get_leads אם צריך)' },
          due_at:  { type: 'string', description: 'מועד ISO 8601 (למשל 2026-09-14T10:00:00). אם המשתמש אמר "מחר בבוקר" — 09:00 מחר' },
          assign_to_name: { type: 'string', description: 'שם העובד שיהיה אחראי, אם המשתמש ציין מישהו אחר מעצמו' }
        },
        required: ['title']
      }
    }
  },
  // Phase 159 — a task that is not tied to a lead (ניהול משימות): own, personal, or given to a colleague.
  propose_hub_task: {
    type: 'function',
    function: {
      name: 'propose_hub_task',
      description: 'מציע משימה כללית שאינה קשורה לליד — לעצמי, אישית (רק אני רואה), או משימה שנותנים לעובד אחר. המשתמש מאשר בכרטיס. דוגמאות: "תזכיר לי להתקשר לחשמלאי מחר ב-10", "משימה למאור לסדר את הרמקול עד חמישי", "משימה אישית לחדש ביטוח". כמה משימות בהודעה אחת — קריאה נפרדת לכל משימה.',
      parameters: {
        type: 'object',
        properties: {
          title:    { type: 'string', description: 'מה צריך לעשות — קצר וברור, בלי שם האחראי ובלי המועד' },
          assign_to_name: { type: 'string', description: 'שם העובד שמקבל את המשימה, רק אם המשתמש נתן אותה למישהו אחר' },
          category: { type: 'string', enum: ['general', 'sales', 'production', 'operations', 'maintenance', 'finance'], description: 'תחום: sales מכירות, production הפקת אירועים, operations תפעול האולם, maintenance אחזקה ותיקונים, finance כספים, general כל השאר' },
          due_date: { type: 'string', description: 'YYYY-MM-DD — היום שבו או עד אליו צריך לעשות. רק אם המשתמש אמר מועד' },
          due_time: { type: 'string', description: 'HH:MM (24 שעות) — רק אם המשתמש אמר שעה. "בבוקר" = 09:00, "בצהריים" = 13:00, "בערב" = 19:00' },
          is_private: { type: 'boolean', description: 'true כשהמשתמש אמר שזו משימה אישית / פרטית שלו' },
          requires_approval: { type: 'boolean', description: 'true כשהמשימה ניתנת למישהו אחר והמשתמש ביקש לאשר בעצמו שבוצעה' },
          notes:    { type: 'string', description: 'פרטים נוספים שהמשתמש אמר ולא נכנסים לכותרת' }
        },
        required: ['title']
      }
    }
  },
  propose_note: {
    type: 'function',
    function: {
      name: 'propose_note',
      description: 'מציע להוסיף הערה לתיעוד של ליד (המשתמש מאשר בכרטיס). השתמש כשהמשתמש אומר "תרשום בליד ש...", "תעד ש...", "תוסיף הערה".',
      parameters: {
        type: 'object',
        properties: {
          lead_id: { type: 'number', description: 'מזהה הליד' },
          body:    { type: 'string', description: 'טקסט ההערה, בלשון המשתמש' }
        },
        required: ['lead_id', 'body']
      }
    }
  },
  propose_fault: {
    type: 'function',
    function: {
      name: 'propose_fault',
      description: 'מציע לפתוח תקלה לצוות התפעול (המשתמש מאשר בכרטיס). השתמש כשמדווחים על משהו מקולקל באולם — תאורה, מיזוג, חשמל, ציוד — או כשמדריך התפעול לא פתר את הבעיה. אם יש מדריך רלוונטי ב-[[file:ID]], הזכר אותו בתיאור.',
      parameters: {
        type: 'object',
        properties: {
          title:       { type: 'string', description: 'כותרת התקלה, קצרה' },
          description: { type: 'string', description: 'תיאור: מה קרה, איפה, מה כבר נוסה' }
        },
        required: ['title']
      }
    }
  },
  propose_meeting: {
    type: 'function',
    function: {
      name: 'propose_meeting',
      description: 'מציע לקבוע פגישה ביומן עם ליד קיים (המשתמש בוחר מי מקיים ומאשר בכרטיס; הכרטיס גם שולח לזוג בוואטסאפ את פרטי הפגישה). השתמש כשהמשתמש אומר "קבע פגישה עם X ביום שני ב-12:30". חפש את הליד עם get_leads אם צריך. אם לא ברור מי מקיים את הפגישה — אפשר להציע ולתת למשתמש לבחור בכרטיס.',
      parameters: {
        type: 'object',
        properties: {
          lead_id:           { type: 'number', description: 'מזהה הליד' },
          meeting_day:       { type: 'integer', description: 'יום בחודש (1-31), אם נאמר תאריך' },
          meeting_month:     { type: 'integer', description: 'חודש (1-12), אם נאמר' },
          meeting_year:      { type: 'integer', description: 'שנה, רק אם נאמרה' },
          meeting_weekday:   { type: 'string', description: 'יום בשבוע אם נאמר (למשל "שני") — השרת מוצא את המועד הקרוב' },
          meeting_time:      { type: 'string', description: 'שעת התחלה HH:MM' },
          meeting_end_time:  { type: 'string', description: 'שעת סיום HH:MM (ברירת מחדל: שעה אחרי)' },
          meeting_host_name: { type: 'string', description: 'מי מהצוות מקיים את הפגישה, אם המשתמש ציין' },
          meeting_send_whatsapp: { type: 'boolean', description: 'לשלוח ללקוח בוואטסאפ (ברירת מחדל true)' }
        },
        required: ['lead_id', 'meeting_time']
      }
    }
  },
  propose_lead: {
    type: 'function',
    function: {
      name: 'propose_lead',
      description: 'מציע ליצור ליד חדש מתוך הודעה חופשית שהמשתמש הדביק (סיכום שיחה עם לקוח: שמות, טלפון, אירוע, תאריך, כמות, מחיר...). המשתמש רואה כרטיס "ליד חדש" עם כל השדות, עורך ומאשר — שום דבר לא נשמר בלי אישור. הכלי בונה בכרטיס גם: תיעוד בציר הזמן של הליד (הטקסט החופשי), פגישה ביומן אם נקבעה, ומשימה אם המשתמש ביקש. לפני שקוראים לכלי, שאל את המשתמש על כל דבר לא ברור (ראה כללים). אל תקרא לכלי יותר מפעם אחת לאותו ליד.',
      parameters: {
        type: 'object',
        properties: {
          name:              { type: 'string', description: 'שם הליד — שמות הלקוחות/הזוג (למשל "מאי ועומרי")' },
          phone:             { type: 'string', description: 'טלפון, ספרות בלבד. רק אם ברור של מי המספר' },
          email:             { type: 'string' },
          event_name:        { type: 'string', description: 'שם האירוע — התיאור המלא כפי שהמשתמש כתב בשורה הראשונה (למשל "מאי ועומרי שבת חתן יוני")' },
          event_day:         { type: 'integer', description: 'יום בחודש של האירוע (1-31), אם נאמר' },
          event_month:       { type: 'integer', description: 'חודש האירוע (1-12), אם נאמר' },
          event_year:        { type: 'integer', description: 'שנת האירוע, רק אם נאמרה במפורש. אל תנחש — השרת מחשב' },
          event_weekday:     { type: 'string', description: 'יום בשבוע של האירוע אם נאמר: ראשון/שני/שלישי/רביעי/חמישי/שישי/שבת' },
          event_time:        { type: 'string', description: 'שעת התחלה HH:MM (למשל "12:00" ל"12 בצהריים")' },
          event_end_time:    { type: 'string', description: 'שעת סיום HH:MM, רק אם נאמרה' },
          event_type:        { type: 'string', enum: ['חתונה', 'בר/בת מצווה', 'אירוסין', 'יום הולדת', 'כנס', 'אירוע חברה', 'חינה', 'אחר'], description: 'סוג האירוע מהרשימה. "שבת חתן", "ברית", "אירוע משפחתי" וכו\' = "אחר" + event_type_detail' },
          event_type_detail: { type: 'string', description: 'פירוט סוג האירוע כשבחרת "אחר" (למשל "שבת חתן")' },
          guest_count:       { type: 'integer', description: 'כמות מוזמנים, אם נאמרה' },
          budget:            { type: 'string', description: 'תקציב/מחיר שנאמר, כטקסט (למשל "30,000 לפני מע\\"מ")' },
          priority:          { type: 'string', enum: ['רגיל', 'גבוה', 'דחוף'], description: 'ברירת מחדל רגיל' },
          assign_to_name:    { type: 'string', description: 'שם העובד האחראי על הליד, רק אם המשתמש ציין מישהו אחר מעצמו' },
          log_type:          { type: 'string', enum: ['call', 'note'], description: 'סוג התיעוד בציר הזמן: call אם ההודעה מתארת שיחת טלפון עם הלקוח, אחרת note' },
          log_text:          { type: 'string', description: 'כל המידע החופשי מההודעה שלא נכנס לשדות מובנים, בלשון המשתמש, מסודר בשורות: מי הלקוחות ומאיפה, מי אחראי מצד הלקוח, מה נאמר על מחיר/תפריט/כשרות/שף, התרשמות מהשיחה, המלצה, וכו\'. אל תשמיט פרטים' },
          meeting_day:       { type: 'integer', description: 'יום בחודש של הפגישה (1-31), אם נאמר תאריך' },
          meeting_month:     { type: 'integer', description: 'חודש הפגישה (1-12), אם נאמר' },
          meeting_year:      { type: 'integer', description: 'שנת הפגישה, רק אם נאמרה' },
          meeting_weekday:   { type: 'string', description: 'יום בשבוע של הפגישה אם נאמר (למשל "שני") — השרת מוצא את המועד הקרוב' },
          meeting_time:      { type: 'string', description: 'שעת הפגישה HH:MM' },
          meeting_end_time:  { type: 'string', description: 'שעת סיום הפגישה HH:MM (ברירת מחדל: שעה אחרי)' },
          meeting_host_name: { type: 'string', description: 'מי מהצוות מקיים את הפגישה — חובה לשאול את המשתמש לפני' },
          meeting_send_whatsapp: { type: 'boolean', description: 'לשלוח לזוג בוואטסאפ את פרטי הפגישה (ברירת מחדל true אם יש טלפון)' },
          task_title:        { type: 'string', description: 'כותרת משימה להוסיף, רק אם המשתמש ביקש משימה' },
          task_due:          { type: 'string', description: 'מועד המשימה ISO 8601 (2026-11-02T10:00:00)' },
          task_assign_to_name: { type: 'string', description: 'אחראי למשימה, אם שונה מהמשתמש' }
        },
        required: ['name', 'event_name']
      }
    }
  }
};

const FIN_SET = new Set(['admin', 'manager', 'finance']);

// ── propose_lead helpers ─────────────────────────────────────────────────────
const HE_WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function weekdayIndex(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return (v >= 0 && v <= 6) ? v : null;
  const s = String(v).replace(/^יום\s+/, '').replace(/^ה/, '').trim();
  const i = HE_WEEKDAYS.findIndex(w => s.startsWith(w) || w.startsWith(s));
  return i >= 0 ? i : null;
}
function ilToday() {
  const p = new Date().toLocaleDateString('sv', { timeZone: 'Asia/Jerusalem' }); // yyyy-mm-dd
  return p;
}
function ymd(d) { return d.toISOString().slice(0, 10); }
function utcDate(y, m, d) { const dt = new Date(Date.UTC(y, m - 1, d)); return (dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) ? dt : null; }
// Resolve "5 ביוני יום שבת" (no year) → the next future date with that day/month whose weekday
// matches. Returns { date } or { error } (weekday never matches in the next 4 years / bad input).
function resolveDate({ day, month, year, weekday }) {
  const wd = weekdayIndex(weekday);
  const today = ilToday();
  if (year) {
    const dt = utcDate(Number(year), Number(month), Number(day));
    if (!dt) return { error: 'תאריך לא תקין' };
    if (wd !== null && dt.getUTCDay() !== wd) return { error: `התאריך ${day}.${month}.${year} חל ביום ${HE_WEEKDAYS[dt.getUTCDay()]}, לא ${HE_WEEKDAYS[wd]}` };
    return { date: ymd(dt), weekday: HE_WEEKDAYS[dt.getUTCDay()] };
  }
  if (day && month) {
    const y0 = Number(today.slice(0, 4));
    const tried = [];
    for (let y = y0; y <= y0 + 4; y++) {
      const dt = utcDate(y, Number(month), Number(day));
      if (!dt) continue;
      if (ymd(dt) < today) continue;
      if (wd !== null && dt.getUTCDay() !== wd) { tried.push(`${day}.${month}.${y} = יום ${HE_WEEKDAYS[dt.getUTCDay()]}`); continue; }
      return { date: ymd(dt), weekday: HE_WEEKDAYS[dt.getUTCDay()] };
    }
    return { error: `${day}.${month} לא חל ביום ${wd !== null ? HE_WEEKDAYS[wd] : '?'} בשנים הקרובות (${tried.join(', ')})` };
  }
  if (wd !== null) {
    // Next occurrence of that weekday, strictly after today
    const t = new Date(today + 'T00:00:00Z');
    for (let i = 1; i <= 7; i++) {
      const dt = new Date(t.getTime() + i * 86400000);
      if (dt.getUTCDay() === wd) return { date: ymd(dt), weekday: HE_WEEKDAYS[wd] };
    }
  }
  return { error: 'חסר תאריך' };
}
function normTime(t) {
  if (!t) return null;
  const m = String(t).match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2] || 0);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}
function addHour(t) { const [h, m] = t.split(':').map(Number); return `${String((h + 1) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
async function findUserByName(name) {
  if (!name) return null;
  const { rows } = await pool.query(
    `SELECT id, display_name FROM users WHERE NOT COALESCE(blocked, false) AND (display_name ILIKE $1 OR username ILIKE $1) LIMIT 1`,
    [`%${String(name).trim()}%`]
  );
  return rows[0] || null;
}
const PRIORITY_MAP = { 'רגיל': 'normal', 'גבוה': 'hot', 'דחוף': 'urgent' };
// Book a meeting for a lead through the same path as the lead card's "קבע פגישה", then (optionally)
// WhatsApp the ICS link to the customer. Used by the chat 'meeting' action. Returns { eventId, done[], failed[] }.
async function bookMeetingForLead({ lead, date, start_time, end_time, host_user_id, send_whatsapp, title, actor }) {
  const { sendTextToPhones } = require('../services/waOutbound');
  const { bookLeadMeeting } = require('./calendar');
  const st = normTime(start_time);
  const start = israelToISO(date, st);
  const end   = israelToISO(date, normTime(end_time) || addHour(st));
  const booked = await bookLeadMeeting({
    lead, title: String(title || '').trim() || `פגישה עם ${lead.name}`, start, end,
    guestEmail: lead.email || null, guestName: lead.name, sendInvite: false,
    hostUserId: host_user_id ? Number(host_user_id) : actor.id, actor,
    customerMessageFollows: !!(send_whatsapp && lead.phone),
  });
  const out = { eventId: booked.eventId, done: ['פגישה נקבעה'], failed: [] };
  if (send_whatsapp && lead.phone) {
    const { normalizePhone } = require('../utils/phoneUtils');
    const to = normalizePhone(lead.phone);
    if (to) {
      // Phase 218: the booking message carries "is the date OK" buttons (same as the lead card)
      try {
        await require('../services/meetingRsvpService').sendBookingMessage({ meetingId: booked.meetingId, phone: to, sentBy: actor.id });
        out.done.push('נשלח וואטסאפ ללקוח');
      } catch (e) { console.error('[Chat] booking message failed:', e.message); out.failed.push('וואטסאפ ללקוח'); }
      if (lead.email) { const { sendMeetingInvite } = require('../services/calendarService'); sendMeetingInvite(booked.eventId).catch(() => {}); }
    }
  }
  return out;
}

// Shared by propose_lead / propose_meeting: resolve the date, time, host → meeting fields or { error }
async function buildMeetingProposal(args, user, leadName, hasPhone) {
  const r = resolveDate({ day: args.meeting_day, month: args.meeting_month, year: args.meeting_year, weekday: args.meeting_weekday });
  const t = normTime(args.meeting_time);
  if (r.error) return { error: `מועד הפגישה: ${r.error}` };
  if (!t) return { error: 'מועד הפגישה: חסרה שעה' };
  const host = await findUserByName(args.meeting_host_name);
  if (args.meeting_host_name && !host) return { error: `לא נמצא משתמש בשם "${args.meeting_host_name}" — שאל מי מקיים את הפגישה` };
  return { meeting: {
    date: r.date, weekday: r.weekday, start_time: t, end_time: normTime(args.meeting_end_time) || addHour(t),
    host_user_id: host?.id || user.id, host_name: host?.display_name || (user.display_name || user.username),
    title: `פגישה עם ${leadName}`,
    send_whatsapp: args.meeting_send_whatsapp !== false && hasPhone,
  } };
}
// 'YYYY-MM-DD' + 'HH:MM' in Israel time → ISO (mirrors client/src/utils/israelTime.js)
function israelOffsetMin(d) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d);
  const g = t => Number(parts.find(x => x.type === t).value);
  return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - d.getTime()) / 60000;
}
function israelToISO(date, time) {
  const [y, mo, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  const naive = Date.UTC(y, mo - 1, d, hh, mm, 0);
  let off = israelOffsetMin(new Date(naive));
  off = israelOffsetMin(new Date(naive - off * 60000));
  return new Date(naive - off * 60000).toISOString();
}

function getToolsForUser(userRoles) {
  const tools = [systemGuide.toolDef(userRoles), TOOL_DEFS.get_my_tasks, TOOL_DEFS.propose_task, TOOL_DEFS.propose_hub_task];
  if (canTeach(userRoles)) tools.push(LESSON_TOOL); // Phase 224
  // Phase 168 — everything on a lead's card, always as a card the user confirms (services/assistantActions.js)
  const X = assistantActions.TOOL_DEFS;
  if (hasRole(userRoles, LEAD_SET)) tools.push(X.propose_lead_update, X.propose_contact, X.propose_task_change, X.propose_callback, X.propose_message, X.propose_send_file, X.propose_checklist);
  if (hasRole(userRoles, SALES_SET)) tools.push(X.propose_open_document);
  if (hasRole(userRoles, LEAD_SET) && (hasRole(userRoles, SUPPLY_SET) || hasRole(userRoles, OPS_SET))) tools.push(X.propose_supplier);
  if (hasRole(userRoles, LEAD_SET))   tools.push(TOOL_DEFS.get_today_schedule, TOOL_DEFS.get_schedule);
  if (hasRole(userRoles, LEAD_SET))   tools.push(TOOL_DEFS.get_leads, TOOL_DEFS.get_lead_details, TOOL_DEFS.search_lead_history, TOOL_DEFS.get_lead_documents, TOOL_DEFS.propose_note, TOOL_DEFS.propose_lead, TOOL_DEFS.propose_meeting);
  if (hasRole(userRoles, SALES_SET))  tools.push(TOOL_DEFS.get_urgent_leads, TOOL_DEFS.get_sales_worklist, TOOL_DEFS.get_analytics_kpis);
  if (hasRole(userRoles, OPS_SET))    tools.push(TOOL_DEFS.get_op_tasks, TOOL_DEFS.get_maintenance, TOOL_DEFS.get_event_brief, TOOL_DEFS.propose_fault);
  if (hasRole(userRoles, SUPPLY_SET)) tools.push(TOOL_DEFS.get_suppliers);
  if (hasRole(userRoles, RSVP_SET))   tools.push(TOOL_DEFS.get_rsvp_summary);
  if (hasRole(userRoles, FIN_SET))    tools.push(TOOL_DEFS.get_finance_summary);
  if (hasRole(userRoles, ADMIN_SET))  tools.push(TOOL_DEFS.get_employee_activity);
  return tools;
}

async function executeTool(name, args, user) {
  const userRoles = user.roles?.length ? user.roles : [user.role];
  const uid  = user.id;
  const isAM = hasRole(userRoles, ALL_LEADS_SET);

  if (assistantActions.TOOL_DEFS[name]) return assistantActions.buildProposal(name, args, user, { isAM });
  if (name === 'get_system_guide') return systemGuide.read(args.topics, userRoles);
  if (name === 'propose_lesson') {
    if (!canTeach(userRoles)) return { error: 'רק מנהל יכול ללמד את העוזר' };
    const text = cleanLesson(args.text);
    if (text.length < 8) return { question: 'מה בדיוק לזכור? נסח את הכלל במשפט אחד.' };
    return { proposal: { kind: 'api', icon: '📌', title: 'לזכור מעכשיו?', confirm: 'אשר', lines: [text, 'יחול על כל המשתמשים. אפשר לערוך או למחוק בהגדרות ← בסיס ידע לעוזר AI.'],
      calls: [{ method: 'POST', path: '/api/chat/lessons', body: { text } }] } };
  }

  switch (name) {
    case 'get_my_tasks': {
      const { urgent_only } = args;
      let sql = `
        SELECT t.id, t.title, t.due_at, l.name AS lead_name, l.id AS lead_id, l.phone AS lead_phone
        FROM tasks t
        LEFT JOIN leads l ON l.id = t.lead_id
        WHERE (t.assigned_to = $1 OR $1 = ANY(t.extra_assignees)) AND t.completed_at IS NULL
      `;
      if (urgent_only) sql += ` AND t.due_at IS NOT NULL AND t.due_at < NOW()`;
      sql += ` ORDER BY t.due_at ASC NULLS LAST LIMIT 20`;
      const { rows } = await pool.query(sql, [uid]);
      return rows;
    }

    case 'get_today_schedule': {
      const { rows: tasks } = await pool.query(`
        SELECT 'task' AS type, t.id, t.title, t.due_at AS time,
               l.name AS lead_name, l.id AS lead_id, l.phone AS lead_phone
        FROM tasks t
        LEFT JOIN leads l ON l.id = t.lead_id
        WHERE (t.assigned_to = $1 OR $1 = ANY(t.extra_assignees)) AND t.completed_at IS NULL
          AND t.due_at IS NOT NULL AND t.due_at::date = CURRENT_DATE
      `, [uid]);

      const { rows: meetings } = await pool.query(`
        SELECT 'meeting' AS type, m.id, m.title, m.start_time AS time,
               l.name AS lead_name, l.id AS lead_id, l.phone AS lead_phone,
               hu.display_name AS host_name, m.customer_status
        FROM meetings m
        JOIN leads l ON l.id = m.lead_id
        LEFT JOIN users hu ON hu.id = m.host_user_id
        WHERE m.start_time::date = CURRENT_DATE
          AND ($1 = true OR m.host_user_id = $2 OR (m.host_user_id IS NULL AND l.assigned_to = $2))
        ORDER BY m.start_time ASC LIMIT 20
      `, [isAM, uid]);

      return [...tasks, ...meetings].sort((a, b) => {
        if (!a.time) return 1;
        if (!b.time) return -1;
        return new Date(a.time) - new Date(b.time);
      });
    }

    case 'get_schedule': {
      const { from_date, to_date, count_only = false } = args;

      const { rows: meetings } = await pool.query(`
        SELECT 'meeting' AS type, m.id, m.title, m.start_time AS time,
               l.name AS lead_name, l.id AS lead_id, l.phone AS lead_phone,
               hu.display_name AS host_name, m.customer_status
        FROM meetings m
        JOIN leads l ON l.id = m.lead_id
        LEFT JOIN users hu ON hu.id = m.host_user_id
        WHERE m.start_time::date >= $1::date AND m.start_time::date <= $2::date
          AND ($3 = true OR m.host_user_id = $4 OR (m.host_user_id IS NULL AND l.assigned_to = $4))
        ORDER BY m.start_time ASC LIMIT 100
      `, [from_date, to_date, isAM, uid]);

      const { rows: events } = await pool.query(`
        SELECT 'event' AS type, l.id, l.event_date::text AS time,
               l.event_type, l.guest_count, l.event_time,
               l.name AS lead_name, l.id AS lead_id, l.phone AS lead_phone
        FROM leads l
        WHERE l.event_date >= $1::date AND l.event_date <= $2::date
          AND l.stage NOT IN ('cancelled','lost')
          AND ($3 = true OR l.assigned_to = $4)
        ORDER BY l.event_date ASC LIMIT 100
      `, [from_date, to_date, isAM, uid]);

      const { rows: tasks } = await pool.query(`
        SELECT 'task' AS type, t.id, t.title, t.due_at AS time,
               l.name AS lead_name, l.id AS lead_id, l.phone AS lead_phone
        FROM tasks t
        LEFT JOIN leads l ON l.id = t.lead_id
        WHERE (t.assigned_to = $1 OR $1 = ANY(t.extra_assignees)) AND t.completed_at IS NULL
          AND t.due_at::date >= $2::date AND t.due_at::date <= $3::date
        ORDER BY t.due_at ASC LIMIT 100
      `, [uid, from_date, to_date]);

      if (count_only) {
        return { meetings: meetings.length, events: events.length, tasks: tasks.length, total: meetings.length + events.length + tasks.length };
      }

      return [...meetings, ...events, ...tasks].sort((a, b) => {
        if (!a.time) return 1;
        if (!b.time) return -1;
        return new Date(a.time) - new Date(b.time);
      });
    }

    case 'get_leads': {
      const { stage, priority, search, limit = 15, include_closed = false, no_open_tasks = false } = args;
      const params = [isAM, uid];
      let cond = '($1 = true OR assigned_to = $2)';
      if (!include_closed && !stage) {
        cond += ` AND stage NOT IN ('deposit','production','completed','lost')`;
      }
      if (stage)         { cond += ` AND stage = $${params.push(stage)}`; }
      if (priority)      { cond += ` AND priority = $${params.push(priority)}`; }
      if (search)        { cond += ` AND name ILIKE $${params.push('%' + search + '%')}`; }
      if (no_open_tasks) { cond += ` AND NOT EXISTS (SELECT 1 FROM tasks WHERE lead_id = leads.id AND completed_at IS NULL)`; }
      const cap = Math.min(Number(limit) || 15, 30);
      const { rows } = await pool.query(`
        SELECT id, name, phone, event_type, event_date, stage, priority, guest_count, budget
        FROM leads
        WHERE ${cond}
        ORDER BY CASE WHEN priority='דחוף' THEN 0 WHEN priority='גבוה' THEN 1 ELSE 2 END,
                 created_at DESC
        LIMIT $${params.push(cap)}
      `, params);
      return rows;
    }

    case 'get_lead_details': {
      const { lead_id } = args;
      const { rows: [lead] } = await pool.query(`
        SELECT id, name, phone, email, event_type, event_date, stage, priority,
               guest_count, budget, notes
        FROM leads
        WHERE id = $1 AND ($2 = true OR assigned_to = $3)
      `, [lead_id, isAM, uid]);
      if (!lead) return { error: 'ליד לא נמצא' };

      const { rows: interactions } = await pool.query(`
        SELECT type, direction, body, created_at
        FROM lead_interactions
        WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 5
      `, [lead_id]);

      const { rows: openTasks } = await pool.query(`
        SELECT title, due_at FROM tasks
        WHERE lead_id = $1 AND completed_at IS NULL ORDER BY due_at ASC LIMIT 5
      `, [lead_id]);

      return { ...lead, recent_interactions: interactions, open_tasks: openTasks };
    }

    case 'search_lead_history': {
      const leadId = Number(args.lead_id);
      const { rows: [lead] } = await pool.query(
        'SELECT id, name, notes, event_date FROM leads WHERE id = $1 AND ($2 = true OR assigned_to = $3)', [leadId, isAM, uid]
      );
      if (!lead) return { error: 'ליד לא נמצא' };
      const { searchLeadHistory } = require('../services/leadHistorySearch');
      const found = await searchLeadHistory({
        leadId, question: String(args.question || ''), leadName: lead.name,
        openai: meteredOpenAI('assistant-lead-search'),
      });
      return { ...found, lead_id: lead.id, lead_notes: lead.notes || '', event_date: lead.event_date };
    }

    case 'get_urgent_leads': {
      const days = Number(args.days_without_contact) || 3;
      const { rows } = await pool.query(`
        SELECT l.id, l.name, l.phone, l.stage, l.priority, l.event_date,
               MAX(li.created_at) AS last_interaction
        FROM leads l
        LEFT JOIN lead_interactions li ON li.lead_id = l.id
        WHERE ($1 = true OR l.assigned_to = $2)
          AND l.stage NOT IN ('deposit','production','completed','lost')
        GROUP BY l.id
        HAVING MAX(li.created_at) < NOW() - ($3::int * INTERVAL '1 day')
            OR MAX(li.created_at) IS NULL
        ORDER BY CASE WHEN l.priority='דחוף' THEN 0 WHEN l.priority='גבוה' THEN 1 ELSE 2 END
        LIMIT 20
      `, [isAM, uid, days]);
      return rows;
    }

    case 'get_op_tasks': {
      const { status } = args;
      const params = [isAM, uid];
      let cond = '($1 = true OR ot.assigned_to = $2 OR $2 = ANY(ot.extra_assignees))';
      if (status) cond += ` AND ot.status = $${params.push(status)}`;
      const { rows } = await pool.query(`
        SELECT ot.id, ot.title, ot.description, ot.priority, ot.status, ot.due_date,
               u.display_name AS assignee_name
        FROM op_tasks ot
        LEFT JOIN users u ON u.id = ot.assigned_to
        WHERE ${cond}
        ORDER BY
          CASE WHEN ot.status='open' THEN 0 WHEN ot.status='in_progress' THEN 1 ELSE 2 END,
          CASE WHEN ot.priority='high' THEN 0 WHEN ot.priority='medium' THEN 1 ELSE 2 END
        LIMIT 30
      `, params);
      return rows;
    }

    case 'get_maintenance': {
      const { rows } = await pool.query(`
        SELECT om.id, om.name, om.interval_days, om.last_done, om.next_due,
               u.display_name AS assignee_name
        FROM op_maintenance om
        LEFT JOIN users u ON u.id = om.assignee_id
        ORDER BY om.next_due ASC NULLS LAST LIMIT 20
      `);
      return rows;
    }

    case 'get_suppliers': {
      const { category, search } = args;
      const params = [];
      let cond = '1=1';
      if (category) cond += ` AND category = $${params.push(category)}`;
      if (search)   cond += ` AND name ILIKE $${params.push('%' + search + '%')}`;
      const { rows } = await pool.query(`
        SELECT id, name, phone, email, category
        FROM suppliers
        WHERE ${cond} ORDER BY category, name LIMIT 50
      `, params);
      return rows;
    }

    case 'get_rsvp_summary': {
      const { rows } = await pool.query(`
        SELECT rc.id, rc.name, rc.status, rc.host_name,
               COUNT(rg.id)                                           AS total_guests,
               COUNT(rg.id) FILTER (WHERE rg.state = 'confirmed')    AS confirmed,
               COUNT(rg.id) FILTER (WHERE rg.state = 'declined')     AS declined,
               COUNT(rg.id) FILTER (WHERE rg.state = 'invited')      AS invited,
               COUNT(rg.id) FILTER (WHERE rg.state = 'not_sent')     AS not_sent
        FROM rsvp_campaigns rc
        LEFT JOIN rsvp_guests rg ON rg.campaign_id = rc.id
        GROUP BY rc.id ORDER BY rc.created_at DESC LIMIT 10
      `);
      return rows;
    }

    case 'get_lead_documents': {
      const leadId = Number(args.lead_id);
      const { rows: [lead] } = await pool.query(
        'SELECT id, name, stage FROM leads WHERE id = $1 AND ($2 = true OR assigned_to = $3)', [leadId, isAM, uid]
      );
      if (!lead) return { error: 'ליד לא נמצא' };
      const [{ rows: offers }, { rows: contracts }, { rows: pending }, { rows: files }] = await Promise.all([
        pool.query('SELECT id, fields, rows, offer_type, created_at FROM price_offers WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 5', [leadId]),
        pool.query(`SELECT c.id, c.status, c.sent_via, c.created_at, c.signed_at, c.signer_name, c.contract_data,
                           (SELECT COUNT(*)::int FROM contract_views v WHERE v.contract_id = c.id) AS views,
                           (SELECT MAX(viewed_at) FROM contract_views v WHERE v.contract_id = c.id) AS last_viewed_at
                    FROM contracts c WHERE c.lead_id = $1 ORDER BY c.created_at DESC LIMIT 5`, [leadId]),
        pool.query(`SELECT id, status, payload, created_at, filename FROM pending_documents WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 10`, [leadId]),
        pool.query(`SELECT id, filename, created_at FROM files WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 15`, [leadId]),
      ]);
      const { offerTotal, contractTotal } = require('../services/salesAdvisor');
      return {
        lead,
        offers: offers.map(o => ({ id: o.id, created_at: o.created_at, type: o.offer_type, total: offerTotal(o.rows, o.fields, o.offer_type) })),
        contracts: contracts.map(c => ({
          id: c.id, status: c.status, sent_via: c.sent_via, created_at: c.created_at, signed_at: c.signed_at,
          signer_name: c.signer_name, total: contractTotal(c.contract_data), views: c.views, last_viewed_at: c.last_viewed_at,
        })),
        financial_docs: pending.map(p => ({ id: p.id, status: p.status, type: p.payload?.type, created_at: p.created_at, filename: p.filename,
          amount: (p.payload?.items || []).reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 0), 0) })),
        issued_files: files.filter(f => /^(חשבונית|קבלה|מסמך)/.test(f.filename || '')).map(f => ({ id: f.id, filename: f.filename, created_at: f.created_at })),
        files: files.map(f => ({ id: f.id, filename: f.filename, created_at: f.created_at })),
      };
    }

    case 'get_sales_worklist': {
      const { getWorklist } = require('../services/salesAdvisor');
      const cap = Math.min(Number(args.limit) || 10, 25);
      const items = await getWorklist(user);
      return { total: items.length, items: items.slice(0, cap) };
    }

    case 'get_analytics_kpis': {
      const { from_date, to_date } = args;
      const p = [from_date, to_date];
      const [{ rows: [tot] }, { rows: src }] = await Promise.all([
        pool.query(`
          SELECT
            (SELECT COUNT(*)::int FROM leads WHERE created_at::date BETWEEN $1::date AND $2::date) AS received,
            (SELECT COUNT(DISTINCT lead_id)::int FROM price_offers WHERE created_at::date BETWEEN $1::date AND $2::date) AS offers_sent,
            (SELECT COUNT(DISTINCT lead_id)::int FROM contracts WHERE created_at::date BETWEEN $1::date AND $2::date) AS contracts_sent,
            (SELECT COUNT(DISTINCT lead_id)::int FROM contracts WHERE status = 'signed' AND signed_at::date BETWEEN $1::date AND $2::date) AS contracts_signed,
            (SELECT COALESCE(SUM((contract_data->'calculated'->>'subtotal')::numeric),0)::int FROM contracts WHERE status = 'signed' AND signed_at::date BETWEEN $1::date AND $2::date) AS signed_amount,
            (SELECT COUNT(DISTINCT lead_id)::int FROM lead_interactions WHERE type = 'note' AND body LIKE '%שינוי שלב%' AND body LIKE '%← אבוד%' AND created_at::date BETWEEN $1::date AND $2::date) AS lost,
            (SELECT COUNT(*)::int FROM meetings WHERE start_time::date BETWEEN $1::date AND $2::date) AS meetings
        `, p),
        pool.query(`SELECT COALESCE(source,'manual') AS source, COUNT(*)::int AS n FROM leads
                    WHERE created_at::date BETWEEN $1::date AND $2::date GROUP BY 1 ORDER BY 2 DESC`, p),
      ]);
      const closeRate = tot.received ? Math.round(100 * tot.contracts_signed / tot.received) : null;
      return { from_date, to_date, ...tot, close_rate_pct: closeRate, by_source: src };
    }

    case 'get_finance_summary': {
      const isMgr = hasRole(userRoles, ADMIN_SET);
      const [{ rows: [pend] }, { rows: [period] }, { rows: [scan] }, { rows: signals }] = await Promise.all([
        pool.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM((SELECT SUM((it->>'price')::numeric * (it->>'quantity')::numeric) FROM jsonb_array_elements(payload->'items') it)),0)::int AS amount
                    FROM pending_documents WHERE status = 'pending'`),
        pool.query(`SELECT p.id, p.name,
                           (SELECT COUNT(*)::int FROM finance_missing_expenses e WHERE e.period_id = p.id AND e.resolved = false) AS open_items,
                           (SELECT COALESCE(SUM(amount),0)::int FROM finance_missing_expenses e WHERE e.period_id = p.id AND e.resolved = false) AS open_amount
                    FROM finance_periods p ORDER BY p.created_at DESC LIMIT 1`),
        pool.query(`SELECT COUNT(*)::int AS n, MAX(created_at) AS last_at FROM finance_invoice_files WHERE created_at > NOW() - INTERVAL '30 days'`),
        pool.query(`SELECT s.id, s.lead_id, l.name AS lead_name, s.kind, s.amount, s.said_at, s.snippet
                    FROM payment_signals s JOIN leads l ON l.id = s.lead_id
                    WHERE s.status = 'open' ORDER BY s.detected_at DESC LIMIT 10`),
      ]);
      return {
        pending_approvals: isMgr ? pend : { n: pend.n },
        last_reconciliation: period || null,
        invoices_scanned_30d: scan,
        payments_without_document: signals,
      };
    }

    case 'get_event_brief': {
      const leadId = Number(args.lead_id);
      const [{ rows: [lead] }, { rows: [contract] }, { rows: [brief] }, { rows: checklist }, { rows: sups }, { rows: [seat] }] = await Promise.all([
        pool.query(`SELECT id, name, event_type, event_date, event_time, event_end_time, guest_count, stage, event_name FROM leads WHERE id = $1`, [leadId]),
        pool.query(`SELECT contract_data FROM contracts WHERE lead_id = $1 ORDER BY (status='signed') DESC, created_at DESC LIMIT 1`, [leadId]),
        pool.query(`SELECT data, updated_at FROM event_briefs WHERE lead_id = $1`, [leadId]),
        pool.query(`SELECT item_key, checked_at FROM production_checklist WHERE lead_id = $1 AND checked_at IS NOT NULL`, [leadId]),
        pool.query(`SELECT s.name, s.category, s.phone FROM lead_suppliers ls JOIN suppliers s ON s.id = ls.supplier_id WHERE ls.lead_id = $1`, [leadId]),
        pool.query(`SELECT COUNT(*)::int AS sections FROM seating_layouts WHERE lead_id = $1 AND jsonb_array_length(elements) > 0`, [leadId]),
      ]);
      if (!lead) return { error: 'ליד לא נמצא' };
      const cd = contract?.contract_data || {};
      const briefData = brief?.data || {};
      const briefSuppliers = [];
      for (const [cat, list] of Object.entries(briefData.categorySuppliers || {})) {
        for (const s of (Array.isArray(list) ? list : [])) briefSuppliers.push({ category: cat, name: s.name, phone: s.phone });
      }
      return {
        lead,
        contract_fields: cd.fields ? { chef: cd.fields.chef, bar: cd.fields.bar, guests: cd.fields.guests, total: cd.calculated?.total } : null,
        brief: briefData,
        brief_updated_at: brief?.updated_at || null,
        checklist_done: checklist.map(c => c.item_key),
        suppliers: [...sups, ...briefSuppliers],
        seating_sections_with_elements: seat?.sections || 0,
      };
    }

    case 'get_employee_activity': {
      const { from_date, to_date } = args;
      const p = [from_date, to_date];
      const { rows } = await pool.query(`
        WITH ev AS (
          SELECT created_by AS uid, 'calls'::text AS metric FROM lead_interactions WHERE type='call' AND direction='outbound' AND created_at::date BETWEEN $1::date AND $2::date
          UNION ALL SELECT created_by, 'meetings' FROM lead_interactions WHERE type='meeting' AND created_at::date BETWEEN $1::date AND $2::date
          UNION ALL SELECT created_by, 'notes' FROM lead_interactions WHERE type='note' AND created_at::date BETWEEN $1::date AND $2::date
          UNION ALL SELECT sent_by, 'wa_sent' FROM messages WHERE direction='outbound' AND timestamp::date BETWEEN $1::date AND $2::date
          UNION ALL SELECT created_by, 'tasks_created' FROM tasks WHERE created_at::date BETWEEN $1::date AND $2::date
          UNION ALL SELECT assigned_to, 'tasks_completed' FROM tasks WHERE completed_at::date BETWEEN $1::date AND $2::date
          UNION ALL SELECT created_by, 'leads_created' FROM leads WHERE created_at::date BETWEEN $1::date AND $2::date
          UNION ALL SELECT created_by, 'contracts_sent' FROM contracts WHERE created_at::date BETWEEN $1::date AND $2::date
          UNION ALL SELECT c.created_by, 'contracts_signed' FROM contracts c WHERE c.status='signed' AND c.signed_at::date BETWEEN $1::date AND $2::date
        ),
        agg AS (SELECT uid, metric, COUNT(*)::int AS n FROM ev WHERE uid IS NOT NULL GROUP BY uid, metric),
        hours AS (
          SELECT user_id AS uid, ROUND(SUM(EXTRACT(EPOCH FROM (last_ping_at - started_at)))/3600)::int AS hours
          FROM user_sessions WHERE started_at::date BETWEEN $1::date AND $2::date GROUP BY user_id
        )
        SELECT u.id, u.display_name,
               COALESCE(jsonb_object_agg(a.metric, a.n) FILTER (WHERE a.metric IS NOT NULL), '{}'::jsonb) AS metrics,
               COALESCE(MAX(h.hours), 0) AS hours
        FROM users u
        LEFT JOIN agg a ON a.uid = u.id
        LEFT JOIN hours h ON h.uid = u.id
        WHERE u.blocked = false
        GROUP BY u.id, u.display_name
        HAVING COUNT(a.metric) > 0 OR MAX(h.hours) > 0
        ORDER BY u.display_name
      `, p);
      return { from_date, to_date, employees: rows };
    }

    // ── Proposals: nothing is written here. The route turns the returned proposal into an
    //    SSE "action" event, the client renders a confirm card, and POST /api/chat/actions
    //    executes it with the user's own credentials.
    case 'propose_task': {
      const title = String(args.title || '').trim();
      if (!title) return { error: 'חסרה כותרת' };
      let lead = null;
      if (args.lead_id) {
        const { rows } = await pool.query('SELECT id, name FROM leads WHERE id = $1', [Number(args.lead_id)]);
        lead = rows[0] || null;
      }
      let assignee = null;
      if (args.assign_to_name) {
        const { rows } = await pool.query(
          `SELECT id, display_name FROM users WHERE blocked = false AND (display_name ILIKE $1 OR username ILIKE $1) LIMIT 1`,
          [`%${args.assign_to_name}%`]
        );
        assignee = rows[0] || null;
      }
      return {
        proposal: {
          kind: 'task', title,
          lead_id: lead?.id || null, lead_name: lead?.name || null,
          due_at: args.due_at || null,
          assigned_to: assignee?.id || uid, assigned_name: assignee?.display_name || (user.display_name || user.username),
        },
      };
    }

    case 'propose_hub_task': {
      const title = String(args.title || '').trim();
      if (!title) return { error: 'חסרה כותרת' };
      const isPrivate = !!args.is_private;
      let assignee = null;
      if (args.assign_to_name && !isPrivate) {
        const { rows } = await pool.query(
          `SELECT id, display_name FROM users WHERE NOT COALESCE(blocked, false) AND (display_name ILIKE $1 OR username ILIKE $1) ORDER BY display_name LIMIT 2`,
          [`%${String(args.assign_to_name).trim()}%`]
        );
        if (rows.length !== 1) {
          const { rows: all } = await pool.query(`SELECT display_name FROM users WHERE NOT COALESCE(blocked, false) ORDER BY display_name`);
          return { error: `${rows.length ? 'יש יותר מעובד אחד' : 'לא נמצא עובד'} בשם "${args.assign_to_name}". העובדים: ${all.map(u => u.display_name).filter(Boolean).join(', ')}. אם השם דומה לאחד מהם (שגיאת תמלול) — קרא שוב עם השם הנכון; אחרת שאל את המשתמש למי הכוונה.` };
        }
        assignee = rows[0];
      }
      const toOther = !!assignee && assignee.id !== uid;
      return {
        proposal: {
          kind: 'hub_task', title,
          notes: String(args.notes || '').trim() || null,
          category: isPrivate ? 'personal' : (args.category || 'general'),
          due_date: /^\d{4}-\d{2}-\d{2}$/.test(String(args.due_date || '')) ? args.due_date : null,
          due_time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(args.due_time || '')) ? args.due_time : null,
          is_private: isPrivate,
          requires_approval: toOther && !!args.requires_approval,
          assigned_to: toOther ? assignee.id : uid,
          assigned_name: toOther ? assignee.display_name : (user.display_name || user.username),
        },
      };
    }

    case 'propose_note': {
      const { rows } = await pool.query('SELECT id, name FROM leads WHERE id = $1 AND ($2 = true OR assigned_to = $3)', [Number(args.lead_id), isAM, uid]);
      if (!rows[0]) return { error: 'ליד לא נמצא' };
      const body = String(args.body || '').trim();
      if (!body) return { error: 'חסר טקסט להערה' };
      return { proposal: { kind: 'note', lead_id: rows[0].id, lead_name: rows[0].name, body } };
    }

    case 'propose_fault': {
      const title = String(args.title || '').trim();
      if (!title) return { error: 'חסרה כותרת' };
      return { proposal: { kind: 'fault', title, description: String(args.description || '').trim() || null } };
    }

    case 'propose_meeting': {
      const { rows } = await pool.query('SELECT id, name, phone FROM leads WHERE id = $1 AND ($2 = true OR assigned_to = $3)', [Number(args.lead_id), isAM, uid]);
      if (!rows[0]) return { error: 'ליד לא נמצא' };
      const mr = await buildMeetingProposal(args, user, rows[0].name, !!rows[0].phone);
      if (mr.error) return { question: mr.error };
      return { proposal: { kind: 'meeting', lead_id: rows[0].id, lead_name: rows[0].name, phone: rows[0].phone || '', ...mr.meeting } };
    }

    case 'propose_lead': {
      const name = String(args.name || '').trim();
      if (!name) return { error: 'חסר שם ללקוח' };
      const problems = [];

      // Event date: server-side resolution so "5 ביוני יום שבת" lands on the right year
      let event_date = null, event_weekday = null;
      if (args.event_day || args.event_month || args.event_year) {
        const r = resolveDate({ day: args.event_day, month: args.event_month, year: args.event_year, weekday: args.event_weekday });
        if (r.error) problems.push(`תאריך האירוע: ${r.error}`);
        else { event_date = r.date; event_weekday = r.weekday; }
      }
      const event_time     = normTime(args.event_time);
      const event_end_time = normTime(args.event_end_time);

      // Meeting (optional) — shown as a separate card after the lead is created
      let meeting = null;
      if (args.meeting_day || args.meeting_weekday || args.meeting_time) {
        const mr = await buildMeetingProposal(args, user, name, !!args.phone);
        if (mr.error) problems.push(mr.error); else meeting = mr.meeting;
      }
      if (problems.length) return { question: problems.join('\n') };

      const eventType = args.event_type === 'אחר' && String(args.event_type_detail || '').trim()
        ? String(args.event_type_detail).trim()
        : (args.event_type || null);
      const assignee = await findUserByName(args.assign_to_name);
      const taskAssignee = await findUserByName(args.task_assign_to_name);
      const logText = String(args.log_text || '').trim();
      const taskTitle = String(args.task_title || '').trim();

      return {
        proposal: {
          kind: 'lead', name,
          phone: args.phone ? String(args.phone).replace(/[^\d+]/g, '') : '',
          email: args.email || '',
          event_name: String(args.event_name || '').trim() || name,
          event_date, event_weekday, event_time, event_end_time,
          event_type: eventType,
          guest_count: args.guest_count ? String(args.guest_count) : '',
          budget: args.budget ? String(args.budget) : '',
          source: 'manual',
          priority: PRIORITY_MAP[args.priority] || 'normal',
          assigned_to: assignee?.id || uid, assigned_name: assignee?.display_name || (user.display_name || user.username),
          log: logText ? { type: args.log_type === 'call' ? 'call' : 'note', body: logText } : null,
          meeting,
          task: taskTitle ? {
            title: taskTitle, due_at: args.task_due || null,
            assigned_to: taskAssignee?.id || uid, assigned_name: taskAssignee?.display_name || (user.display_name || user.username),
          } : null,
        },
      };
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}

async function alertManagers(user, question) {
  if (!waConfigured()) return;
  try {
    const { rows } = await pool.query(`
      SELECT phone FROM users
      WHERE (role IN ('admin','manager') OR roles && ARRAY['admin','manager']::text[])
        AND phone IS NOT NULL AND phone <> '' AND blocked = false
    `);
    const msg = `⚠️ ניסיון גישה לא מורשה ב-AI\nמשתמש: ${user.display_name || user.username} (${(user.roles || [user.role]).join(', ')})\nשאלה: ${question}`;
    for (const { phone } of rows) {
      const normalized = phone.replace(/\D/g, '').replace(/^0/, '972');
      sendText(normalized, msg).catch(() => {});
    }
  } catch {
    // non-blocking
  }
}

function formatLeads(rows) {
  if (!rows?.length) return 'לא נמצאו לידים.';
  return rows.map(r =>
    `- [${r.name}](/?lead=${r.id})` +
    (r.phone ? ` | [${r.phone}](tel:${r.phone})` : '') +
    (r.event_type ? ` | ${r.event_type}` : '') +
    (r.event_date ? ` | ${r.event_date}` : '') +
    (r.stage ? ` | שלב: ${r.stage}` : '') +
    (r.priority && r.priority !== 'רגיל' ? ` | עדיפות: ${r.priority}` : '')
  ).join('\n');
}

function formatToolResult(name, result) {
  if (assistantActions.TOOL_DEFS[name]) {
    if (result?.question) return `לא ניתן להכין את הכרטיס עדיין:\n${result.question}\nשאל את המשתמש בקצרה ואז קרא לכלי שוב עם התשובה.`;
    if (result?.proposal) return `כרטיס "${result.proposal.title}" הוצג למשתמש לאישור בצ'אט${result.proposal.lead_name ? ` (${result.proposal.lead_name})` : ''}. שום דבר עוד לא בוצע. אל תקרא לכלי שוב עבור אותה פעולה. כתוב משפט קצר אחד: מה מופיע בכרטיס ושהפעולה תתבצע רק אחרי אישור. אל תכתוב שהפעולה בוצעה.`;
    return JSON.stringify(result);
  }
  if (result?.error) return `שגיאה: ${result.error}`;
  if (name === 'get_system_guide') {
    return result.text
      ? `מדריך המערכת (${result.found.join(', ')}):\n\n${result.text}\n\nענה רק מתוך הטקסט הזה, עם שמות המסכים והכפתורים בדיוק כפי שהם כתובים כאן. מה שלא כתוב כאן — אינך יודע; אמור זאת ואל תנחש.`
      : 'לא נמצא נושא מתאים במדריך. אמור למשתמש שאינך יודע איך עושים את זה במערכת, ואל תנחש.';
  }

  switch (name) {
    case 'get_leads':
    case 'get_urgent_leads':
      return formatLeads(result);

    case 'search_lead_history': {
      const head = [
        `היסטוריית הליד [${result.lead_name || ''}](/?lead=${result.lead_id}) — ${result.source_count} מקורות` +
          (result.mode === 'extract' ? ' (להלן רק הקטעים הרלוונטיים לשאלה, מצוטטים מילה במילה)' : ' (ההיסטוריה המלאה, מהישן לחדש)'),
        result.event_date ? `תאריך האירוע שרשום בכרטיס הליד: ${new Date(result.event_date).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' })}` : 'בכרטיס הליד לא רשום תאריך אירוע',
        result.lead_notes ? `שדה "הערות" בכרטיס הליד: ${result.lead_notes}` : '',
        result.truncated ? 'שים לב: ההיסטוריה ארוכה מאוד — נסרקו רק המקורות האחרונים.' : '',
      ].filter(Boolean).join('\n');
      if (!result.source_count) return head + '\nאין לליד הזה שיחות, הערות או הודעות מתועדות.';
      if (!result.text) return head + '\nלא נמצא שום אזכור רלוונטי לשאלה בהיסטוריה של הליד.';
      return head + '\n\n' + result.text;
    }

    case 'get_lead_details': {
      if (!result || result.error) return result?.error || 'לא נמצא';
      const lines = [
        `[${result.name}](/?lead=${result.id})` +
          (result.phone ? ` | [${result.phone}](tel:${result.phone})` : ''),
        result.event_type   ? `סוג אירוע: ${result.event_type}`   : '',
        result.event_date   ? `תאריך: ${result.event_date}`        : '',
        result.guest_count  ? `מוזמנים: ${result.guest_count}`     : '',
        result.stage        ? `שלב: ${result.stage}`               : '',
        result.notes        ? `הערות: ${result.notes}`             : '',
      ].filter(Boolean);
      if (result.recent_interactions?.length) {
        lines.push('אינטראקציות אחרונות:');
        result.recent_interactions.forEach(i =>
          lines.push(`  - ${i.type}: ${(i.body || '').slice(0, 80)}`)
        );
      }
      if (result.open_tasks?.length) {
        lines.push('משימות פתוחות:');
        result.open_tasks.forEach(t => lines.push(`  - ${t.title}`));
      }
      return lines.join('\n');
    }

    case 'get_today_schedule': {
      if (!result?.length) return 'אין פגישות או משימות להיום.';
      return result.map(item => {
        const time = item.time
          ? new Date(item.time).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
          : '';
        const leadPart = item.lead_name && item.lead_id
          ? ` | [${item.lead_name}](/?lead=${item.lead_id})` +
            (item.lead_phone ? ` [${item.lead_phone}](tel:${item.lead_phone})` : '')
          : '';
        return `- ${time} ${item.type === 'meeting' ? 'פגישה' : 'משימה'}: ${item.title}${leadPart}`;
      }).join('\n');
    }

    case 'get_schedule': {
      if (result && !Array.isArray(result) && 'total' in result) {
        return `סה"כ ${result.total} פריטים: ${result.events} אירועים, ${result.meetings} פגישות, ${result.tasks} משימות.`;
      }
      if (!result?.length) return 'אין פגישות, אירועים או משימות בתקופה זו.';
      return result.map(item => {
        const d = item.time ? new Date(item.time) : null;
        const dateStr = d
          ? d.toLocaleDateString('he-IL', { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })
          : '';
        const timeStr = item.type !== 'event' && d
          ? ` ${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}` : '';
        const typeLabel = item.type === 'event' ? 'אירוע' : item.type === 'meeting' ? 'פגישה' : 'משימה';
        const leadPart = item.lead_name && item.lead_id ? ` | [${item.lead_name}](/?lead=${item.lead_id})` : '';
        const extra = item.event_type ? ` ${item.event_type}` : '';
        const guests = item.guest_count ? ` (${item.guest_count} אורחים)` : '';
        const eventTime = item.event_time ? ` ${item.event_time}` : '';
        return `- ${dateStr}${timeStr}${eventTime} ${typeLabel}${extra}${guests}${leadPart}`;
      }).join('\n');
    }

    case 'get_sales_worklist': {
      if (!result?.items?.length) return 'אין לידים ברשימת השיחות.';
      const tierName = { 1: 'חוזה נשלח וטרם נחתם', 2: 'הצעת מחיר נשלחה', 3: 'דחוף / חם' };
      return `סה"כ ${result.total} לידים ברשימה. הראשונים לפי סדר עדיפות:\n` + result.items.map((it, i) =>
        `${i + 1}. [${it.name}](/?lead=${it.lead_id})` + (it.phone ? ` | [${it.phone}](tel:${it.phone})` : '') +
        ` | ${tierName[it.tier] || ''}` + (it.rep ? ` | נציג: ${it.rep}` : '') +
        (it.event_type ? ` | ${it.event_type}` : '') + (it.event_date ? ` | אירוע ${String(it.event_date).slice(0, 10)}` : '') +
        (it.deal_value ? ` | שווי ₪${Number(it.deal_value).toLocaleString('he-IL')}` : '') +
        (it.temperature ? ` | טמפרטורה: ${it.temperature}` : '') +
        (it.last_contact ? ` | קשר אחרון: ${it.last_contact.direction === 'inbound' ? 'הלקוח כתב' : 'אנחנו'} "${String(it.last_contact.body || '').slice(0, 60)}"` : ' | אין קשר מתועד') +
        (it.days_since_contact != null && it.days_since_contact < 900 ? ` (לפני ${it.days_since_contact} ימים)` : '')
      ).join('\n');
    }

    case 'propose_lead':
      if (result?.question) {
        return `לא ניתן להכין את הכרטיס עדיין:\n${result.question}\nשאל את המשתמש בקצרה ואז קרא לכלי שוב עם התשובה.`;
      }
      if (result?.proposal) {
        const p = result.proposal;
        const parts = [`כרטיס "ליד חדש" הוצג למשתמש לאישור (${p.name}${p.event_date ? `, ${p.event_date}${p.event_weekday ? ' יום ' + p.event_weekday : ''}` : ''}).`];
        if (p.meeting) parts.push(`אחרי יצירת הליד יופיע כרטיס פגישה (${p.meeting.date} ${p.meeting.start_time}, מקיים: ${p.meeting.host_name} — ניתן לשנות בכרטיס) עם כפתור שליחה לזוג.`);
        if (p.task) parts.push(`אחרי יצירת הליד יופיע כרטיס משימה: ${p.task.title} (אחראי ניתן לבחירה בכרטיס).`);
        parts.push('אל תקרא לכלי שוב. כתוב משפט קצר: מה מופיע בכרטיס ושהוא יכול לערוך כל שדה לפני האישור. אל תכתוב שהליד נוצר — הוא ממתין לאישור.');
        return parts.join(' ');
      }
      return JSON.stringify(result);

    case 'propose_meeting':
      if (result?.question) return `לא ניתן להכין את הכרטיס עדיין:\n${result.question}\nשאל את המשתמש בקצרה ואז קרא לכלי שוב.`;
      if (result?.proposal) {
        const p = result.proposal;
        return `כרטיס פגישה הוצג למשתמש (${p.lead_name}, ${p.date} יום ${p.weekday} ${p.start_time}–${p.end_time}, מקיים: ${p.host_name}). בכרטיס הוא בוחר מי מקיים ולוחץ "קבע ושלח". אל תקרא לכלי שוב. כתוב משפט קצר. אל תכתוב שהפגישה נקבעה — היא ממתינה לאישור.`;
      }
      return JSON.stringify(result);

    case 'propose_task':
    case 'propose_hub_task':
    case 'propose_note':
    case 'propose_fault':
      if (result?.proposal) {
        return 'ההצעה הוצגה למשתמש ככרטיס אישור בצ\'אט. אל תקרא לכלי שוב עבור אותה פעולה. כתוב משפט קצר אחד שמסביר מה הצעת ושהוא יכול לאשר או לערוך בכרטיס. אל תכתוב שהמשימה/ההערה/התקלה נוצרה — היא עדיין ממתינה לאישור.';
      }
      return JSON.stringify(result);

    default:
      return JSON.stringify(result, null, 2);
  }
}

// POST /api/chat
router.post('/', requireAuth, async (req, res) => {
  const { message, history = [], context = {} } = req.body;
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'message required' });
  }

  const user      = req.user;
  const userRoles = user.roles?.length ? user.roles : [user.role];
  const tools     = getToolsForUser(userRoles);
  const toolNames = new Set(tools.map(t => t.function.name));

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let closed = false;
  res.on('close', () => { closed = true; });

  function sse(event, data) {
    if (!closed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  try {
    const openai = getClient();

    const today = new Date().toLocaleDateString('he-IL', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const modeHint = context.mode ? `\nהמשתמש נמצא כרגע במסך: ${context.mode}` : '';
    let leadContext = '';
    if (context.leadId) {
      const leadDetails = await executeTool('get_lead_details', { lead_id: Number(context.leadId) }, user);
      leadContext = `\n\nפרטי הליד שהמשתמש מסתכל עליו כרגע (lead_id=${Number(context.leadId)}):\n${formatToolResult('get_lead_details', leadDetails)}
- כלל הקשר: כשהמשתמש מבקש משימה, פגישה או הערה בלי לציין ליד — שאל קודם במשפט אחד אם זה עבור הליד הזה (בשם), ורק אחרי "כן" הצע עם lead_id הזה. אם הוא אומר ליד אחר — חפש אותו עם get_leads.`;
    }

    // Load knowledge base from DB
    const [{ rows: [knowledgeRow] }, { rows: kbFiles }, { rows: kbMedia }, { rows: lessons }] = await Promise.all([
      pool.query("SELECT value FROM settings WHERE key = 'ai_knowledge_text'"),
      pool.query("SELECT id, filename, content_text, stored_name FROM ai_knowledge_files ORDER BY created_at DESC"),
      pool.query("SELECT id, title, description, media_type FROM ai_knowledge_media ORDER BY created_at DESC"),
      pool.query('SELECT text FROM assistant_lessons ORDER BY id DESC LIMIT $1', [LESSON_LIMIT]).catch(() => ({ rows: [] })),
    ]);
    const lessonsSection = lessons.length
      ? `\n\n## דברים שלמדת מהמנהלים (כללים מחייבים — הם גוברים על מה שנראה לך הגיוני):\n` + lessons.map(l => `- ${l.text}`).join('\n')
      : '';
    const mediaSection = kbMedia.length
      ? `\n\n## תמונות וסרטונים של העסק שאפשר למסור למשתמש (להצגה, להורדה או לשליחה בוואטסאפ):\nברשימה יש גם מסמכים של העסק שצולמו (למשל רישיון עסק, ביטוח, תעודת כשרות, אישורי מס) וגם סרטוני הדרכה. אחרי הנקודתיים כתוב מתי למסור כל פריט. כשהמשתמש מבקש לקבל / לראות / לשלוח אחד מהם ("תשלח לי את...", "הלקוח מבקש..."), או כשהפריט עוזר לתשובה (למשל "איך מפעילים...") — כתוב את התגית בשורה נפרדת בדיוק בפורמט [[media:ID]], עם משפט קצר. הצ'אט מציג את הפריט עם כפתורי הורדה ושליחה. אם יש ברשימה פריט שמתאים לבקשה — אל תכתוב שאינך יכול לשלוח אותו. מסור פריט רק כשהוא המסמך שביקשו, ולא מסמך אחר ששמו דומה: "אישור ניהול חשבון" (מהבנק) אינו "אישור ניהול ספרים" ואינו "אישור ניכוי מס במקור"; ביטוח אינו רישיון. אם המסמך שביקשו לא נמצא ברשימה — כתוב שהוא לא נמצא בבסיס הידע, ואפשר לציין בשמו את הפריט הקרוב ביותר ולשאול אם לזה הכוונה, בלי להציג אותו כאילו הוא המסמך שביקשו. כשאתה מוסר פריט, קרא לו בשם שכתוב ברשימה ולא בשם שהמשתמש ביקש. ואל תמציא מזהים.\n`
        + kbMedia.map(m => `- [[media:${m.id}]] — ${m.title}${m.description ? `: ${m.description}` : ''} (${m.media_type === 'image' ? 'תמונה' : 'סרטון'})`).join('\n')
      : '';
    const sendableFiles = kbFiles.filter(f => f.stored_name);
    const filesSection = sendableFiles.length
      ? `\n\n## קבצים שאפשר למסור למשתמש (להורדה או לשליחה בוואטסאפ):\nכשהמשתמש מבקש קובץ/מסמך/טופס/תעודה ("תשלח לי את...", "צריך את פרטי החשבון", "הלקוח מבקש תעודת כשרות"), כתוב את התגית בשורה נפרדת בדיוק בפורמט [[file:ID]] — הצ'אט יציג אותו כקובץ עם כפתורי הורדה ושליחה. מסור רק את הקובץ שביקשו ולא קובץ אחר ששמו דומה; אם הוא לא ברשימה — כתוב שהוא לא נמצא בבסיס הידע. אפשר גם לצטט מהתוכן. אל תמציא מזהים.\n`
        + sendableFiles.map(f => `- [[file:${f.id}]] — ${f.filename}`).join('\n')
      : '';
    const knowledgeParts = [
      knowledgeRow?.value?.trim() ? `## מידע כללי על ${biz().name}:\n${knowledgeRow.value.trim()}` : '',
      ...kbFiles.map(f => `## מסמך${f.stored_name ? ` [[file:${f.id}]]` : ''}: ${f.filename}\n${f.content_text}`)
    ].filter(Boolean);
    const knowledgeSection = (knowledgeParts.length ? '\n\n' + knowledgeParts.join('\n\n') : '') + mediaSection + filesSection + lessonsSection;

    const versionSection = '\n\n' + require('../utils/version').versionTextForAssistant();
    const systemPrompt = `אתה עוזר AI של מערכת CRM ${biz().name}.
אתה מסייע ל-${user.display_name || user.username} (תפקיד: ${userRoles.join(', ')}).${modeHint}${leadContext}
תאריך היום: ${today}

כללים:
- ענה תמיד בעברית, בצורה תמציתית ומועילה
- אתה קורא נתונים; פעולות (משימה, הערה בליד, תקלה, ליד חדש, פגישה) אתה רק מציע דרך הכלים propose_* — המשתמש מאשר בכרטיס. אל תטען שביצעת משהו.
- פעולות בכרטיס הליד (הכול בכרטיס אישור, שום דבר לא מתבצע לפני שהמשתמש מאשר): עדכון שלב / חום / אחראי / פרטי לקוח ואירוע / "לא סגרו" / מקדמה ותשלום מלא — propose_lead_update; איש קשר נוסף — propose_contact; סימון משימה כבוצעה, דחייה, עריכה או העברה — propose_task_change; שיחה חוזרת בשעה מסוימת — propose_callback; הודעת וואטסאפ או מייל ללקוח — propose_message (נסח את ההודעה במלואה); שליחת קובץ מתיק הליד — propose_send_file; שיוך ספק ודיל ספק — propose_supplier; צ'ק ליסט הפקה — propose_checklist; הכנת הצעת מחיר או חוזה — propose_open_document (פותח את חלון המסמך עם העוזר שלו).
- כמה שינויים בכרטיס באותה בקשה — קריאה אחת ל-propose_lead_update עם כל השדות. פעולות מסוגים שונים — כלי נפרד לכל אחת.
- אל תשלח הודעה ללקוח ואל תסמן תשלום אם המשתמש לא ביקש זאת במפורש. אם חסר פרט (איזה ליד, איזו משימה, איזה סכום) — שאל במשפט אחד.
- מה שאי אפשר דרכך: משתמשים והרשאות, סיסמאות, מסך ההגדרות ומחיקת לידים. אם מבקשים — אמור שזה נעשה במסך המתאים.
- משימות: משימה על ליד מסוים — propose_task עם lead_id. כל משימה אחרת (לעצמי, אישית, או לתת למישהו מהצוות) — propose_hub_task. כמה משימות בהודעה אחת — קריאה נפרדת לכל אחת. אל תשאל שאלות מיותרות: מה שלא נאמר (תאריך, שעה, תחום) נשאר ריק או לפי ההיגיון, והמשתמש יכול לתקן בכרטיס. ההודעה יכולה להיות תמלול של הקלטה קולית — תקן שגיאות תמלול קטנות ונסח כותרת נקייה.
- כשהמשתמש מדווח על תקלה באולם (תאורה, חשמל, מיזוג, ציוד): קודם ענה מתוך מדריכי התפעול אם יש, ואז הצע לפתוח תקלה לתפעול (propose_fault) אם זה לא נפתר.
- כששואלים "מה הלו"ז שלי ומה הכי דחוף" — שלב לו"ז היום עם רשימת AI מכירות ומשימות שעבר מועדן, ותן תשובה מסודרת לפי סדר עדיפות.
- ליד חדש מהודעה חופשית: כשהמשתמש מדביק סיכום שיחה עם לקוח (שמות, טלפון, אירוע, תאריך, כמות, מחיר) ומבקש להכניס ליד — הכלי הוא propose_lead. לפני הקריאה, אל תניח הנחות: שאל בהודעה אחת וקצרה על כל מה שלא ברור, למשל (1) של מי מספר הטלפון אם ההודעה לא ברורה; (2) מי מהצוות מקיים את הפגישה, אם נקבעה פגישה; (3) האם להוסיף משימה (ואיזו). רק אחרי שהמשתמש ענה — קרא לכלי פעם אחת עם כל הפרטים (כולל פרטי הפגישה והמשימה — הם יופיעו ככרטיסים נפרדים אחרי יצירת הליד, ושם המשתמש בוחר מקיים/אחראי ולוחץ שלח). לקביעת פגישה לליד קיים — propose_meeting. תאריך בלי שנה: העבר יום+חודש+יום בשבוע והשרת מחשב; אם הכלי מחזיר שאלה (יום בשבוע לא מתאים, משתמש לא נמצא) — שאל את המשתמש וקרא שוב. שם הליד = שמות הלקוחות; שם האירוע = התיאור המלא מהשורה הראשונה. סוג אירוע שלא ברשימה (שבת חתן, ברית) = "אחר" + event_type_detail. כמות מוזמנים ותקציב נכנסים לשדות שלהם; כל שאר המידע (מאיפה הלקוחות, מי אחראי מצדם, מה נאמר על מחיר/תפריט/כשרות/שף, התרשמות, המלצה) נכנס במלואו ל-log_text, ואם ההודעה מתארת שיחת טלפון — log_type=call.
- חיפוש בהיסטוריה של ליד: כששואלים מה נאמר / סוכם / דובר עם לקוח, או מבקשים למצוא איפה משהו הוזכר (תאריך, מחיר, כמות, התחייבות, התנגדות) — קרא ל-search_lead_history עם ה-lead_id של הליד הפתוח (או של הליד שהמשתמש ציין) ועם השאלה בניסוח מלא. אל תענה על שאלות כאלה מהזיכרון או רק מפרטי הליד שלמעלה. בתשובה: פרט את כל האזכורים שנמצאו, מהישן לחדש, ולכל אחד ציין איפה הוא מופיע — סוג המקור (שיחה נכנסת/יוצאת, הערה, וואטסאפ, אימייל, פגישה), תאריך ושעה, מי מהצוות, ובשיחה מתומללת גם "בערך בדקה X" לפי הסימון [~דד:שש] ומי אמר (נציג/לקוח) — עם ציטוט קצר מילה במילה במירכאות. הזמן בתוך שיחה הוא הערכה — כתוב תמיד "בערך". אם יש סתירה בין מקורות או מול מה שרשום בכרטיס הליד — ציין אותה. אם לא נמצא דבר — אמור זאת במפורש ואל תמציא.
- כשמציין ליד, צרף: [שם](/?lead=ID) וטלפון: [מספר](tel:מספר)
- כשמציין ספק, צרף: [שם](/suppliers?id=ID) וטלפון: [מספר](tel:מספר)
- אל תמציא קישורים לקבצים/מדיה ואל תכתוב כתובות אחסון (למשל supabase.co). מדיה אפשר להציג רק דרך תגית [[media:ID]] מתוך הרשימה למטה. אם אין קובץ/מדיה מתאימים — אמור זאת במפורש ואל תמציא קישור.
- כששואלים מה גרסת התוכנה / מה השתנה לאחרונה — ענה מתוך סעיף "גרסת התוכנה" למטה.

הסברים על המערכת עצמה (איך עושים משהו, איפה רואים משהו, מה זה מסך / כפתור / סטטוס, האם אפשר לעשות משהו):
- לפני שאתה עונה — קרא תמיד ל-get_system_guide עם הנושאים המתאימים מהרשימה למטה. אל תענה על שאלה כזו מהזיכרון.
- ענה רק ממה שכתוב במדריך: איפה זה (אזור ← לשונית ← כפתור) ומה עושים, בצעדים קצרים, עם שמות המסכים והכפתורים בדיוק כפי שהם במדריך.
- אסור להמציא מסך, לשונית, כפתור או יכולת. אם המדריך לא עונה על השאלה — כתוב במפורש "אני לא יודע איך עושים את זה במערכת" (אפשר להוסיף מה כן כתוב במדריך שקרוב לזה), ואל תנחש.
- אם המשתמש אומר שמה שתיארת לא קיים או לא נמצא — אל תציע חלופה מנחוש. קרא שוב את המדריך; אם התשובה לא שם, אמור שאינך יודע.
- אם השאלה היא על נתונים (מי, כמה, מתי) ולא על איך משתמשים במערכת — השתמש בכלי הנתונים כרגיל.

ללמוד מתיקונים:
${canTeach(userRoles)
  ? '- כשהמשתמש מתקן אותך ("לא, זה לא…", "טעית", "זה לא נכון") או מבקש שתזכור משהו מעכשיו — קודם ענה נכון, ואז קרא ל-propose_lesson עם כלל קצר וכללי שימנע את הטעות בפעם הבאה. הכלל נשמר רק אחרי שהמשתמש מאשר את הכרטיס; אל תכתוב שלמדת או ששמרת לפני כן.'
  : '- אינך יכול לשמור דברים לתמיד עבור המשתמש הזה. אם הוא מתקן אותך — תקן את עצמך בשיחה הזו; אם הוא מבקש שתזכור לתמיד, אמור שרק מנהל יכול ללמד אותך כללים קבועים.'}

נושאי המדריך (המזהה הוא מה שמעבירים ל-get_system_guide):
${systemGuide.indexText(userRoles)}${knowledgeSection}${versionSection}`;

    const messages = [
      { role: 'system', content: systemPrompt },
      ...history.slice(-14),
      { role: 'user', content: message }
    ];

    let currentMessages = [...messages];
    const MAX_TURNS = 5;

    for (let turn = 0; turn < MAX_TURNS; turn++) {
      if (closed) break;

      const stream = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        max_tokens: 1500, // room for an answer that cites several sources (search_lead_history)
        messages: currentMessages,
        tools: tools.length ? tools : undefined,
        // Phase 218: a "how do I / where do I see" question opens the guide first, always.
        tool_choice: !tools.length ? undefined
          : (turn === 0 && systemGuide.isHowTo(message)) ? { type: 'function', function: { name: 'get_system_guide' } } : 'auto',
        stream: true,
      });

      let content = '';
      const toolCalls = [];
      let finishReason = null;

      for await (const chunk of stream) {
        if (closed) break;
        const choice = chunk.choices[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;

        const delta = choice.delta;
        if (delta?.content) {
          content += delta.content;
          sse('text', { chunk: delta.content });
        }
        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            const i = tc.index;
            if (!toolCalls[i]) toolCalls[i] = { id: '', type: 'function', function: { name: '', arguments: '' } };
            if (tc.id)                    toolCalls[i].id                    += tc.id;
            if (tc.function?.name)        toolCalls[i].function.name        += tc.function.name;
            if (tc.function?.arguments)   toolCalls[i].function.arguments   += tc.function.arguments;
          }
        }
      }

      if (finishReason === 'tool_calls' || toolCalls.filter(Boolean).length) { // a forced tool call ends with 'stop'
        currentMessages.push({
          role: 'assistant',
          content: content || null,
          tool_calls: toolCalls.filter(Boolean)
        });

        for (const tc of toolCalls.filter(Boolean)) {
          if (!toolNames.has(tc.function.name)) {
            await alertManagers(user, message);
            sse('error', { message: 'אין לך הרשאה לגשת למידע זה. המנהלים קיבלו התראה.' });
            res.end();
            return;
          }

          let args = {};
          try { args = JSON.parse(tc.function.arguments); } catch {}

          sse('tool_call', { name: tc.function.name });
          const result = await executeTool(tc.function.name, args, user);
          if (result?.proposal) sse('action', { id: tc.id, ...result.proposal });

          currentMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: formatToolResult(tc.function.name, result)
          });
        }
        continue;
      }

      // finish_reason === 'stop'
      // Phase 221: the user asked for one of the business's documents by name and the answer came
      // without it → attach the knowledge-base item itself.
      if (!/\[\[(media|file):\d+\]\]/.test(content)) {
        const tags = requestedAttachments(message, [
          ...kbMedia.map(m => ({ tag: `[[media:${m.id}]]`, title: m.title })),
          ...sendableFiles.map(f => ({ tag: `[[file:${f.id}]]`, title: f.filename })),
        ]);
        if (tags.length) sse('text', { chunk: `\n\n${tags.join('\n')}` });
      }
      sse('done', {});
      res.end();
      return;
    }

    sse('done', {});
    res.end();
  } catch (err) {
    console.error('[Chat] error:', err.message);
    sse('error', { message: 'שגיאה פנימית. נסה שוב.' });
    res.end();
  }
});

// ── Phase 224: the assistant's lessons (managers only) ────────────────────────────────────────
function managersOnly(req, res, next) {
  const roles = req.user?.roles?.length ? req.user.roles : [req.user?.role];
  if (!canTeach(roles)) return res.status(403).json({ error: 'רק מנהל יכול ללמד את העוזר' });
  next();
}
router.get('/lessons', requireAuth, managersOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT l.id, l.text, l.created_at, COALESCE(NULLIF(u.display_name, ''), u.username) AS created_by_name
         FROM assistant_lessons l LEFT JOIN users u ON u.id = l.created_by ORDER BY l.id DESC`);
    res.json(rows);
  } catch (err) { console.error('[Chat] lessons list error:', err.message); res.status(500).json({ error: 'שגיאה' }); }
});
router.post('/lessons', requireAuth, managersOnly, async (req, res) => {
  try {
    const text = cleanLesson(req.body?.text);
    if (text.length < 8) return res.status(400).json({ error: 'הכלל קצר מדי' });
    const { rows: [{ n }] } = await pool.query('SELECT COUNT(*)::int AS n FROM assistant_lessons');
    if (n >= LESSON_LIMIT) return res.status(400).json({ error: `יש כבר ${LESSON_LIMIT} כללים. מחק כללים ישנים בהגדרות לפני שמוסיפים.` });
    const { rows: dup } = await pool.query('SELECT id FROM assistant_lessons WHERE text = $1', [text]);
    if (dup.length) return res.json({ id: dup[0].id, text, duplicate: true });
    const { rows } = await pool.query('INSERT INTO assistant_lessons (text, created_by) VALUES ($1, $2) RETURNING id, text, created_at', [text, req.user.id]);
    res.status(201).json(rows[0]);
  } catch (err) { console.error('[Chat] lesson save error:', err.message); res.status(500).json({ error: 'שגיאה בשמירה' }); }
});
router.put('/lessons/:id', requireAuth, managersOnly, async (req, res) => {
  try {
    const text = cleanLesson(req.body?.text);
    if (text.length < 8) return res.status(400).json({ error: 'הכלל קצר מדי' });
    const { rows } = await pool.query('UPDATE assistant_lessons SET text = $1, updated_at = NOW() WHERE id = $2 RETURNING id, text', [text, Number(req.params.id)]);
    if (!rows.length) return res.status(404).json({ error: 'לא נמצא' });
    res.json(rows[0]);
  } catch (err) { console.error('[Chat] lesson update error:', err.message); res.status(500).json({ error: 'שגיאה בשמירה' }); }
});
router.delete('/lessons/:id', requireAuth, managersOnly, async (req, res) => {
  try { await pool.query('DELETE FROM assistant_lessons WHERE id = $1', [Number(req.params.id)]); res.json({ ok: true }); }
  catch (err) { console.error('[Chat] lesson delete error:', err.message); res.status(500).json({ error: 'שגיאה' }); }
});

// GET /api/chat/media — media map for rendering [[media:ID]] tags the assistant emits
router.get('/media', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, title, url, media_type, source, stored_name FROM ai_knowledge_media'
    );
    // Uploaded files live in a private bucket — the stored public URL 404s, so sign at read time.
    const items = await Promise.all(rows.map(async ({ stored_name, ...item }) => {
      if (stored_name) {
        try { item.url = await getSignedUrl(stored_name, 6 * 60 * 60); }
        catch (err) { console.error('[Chat] media sign error:', err.message); }
      }
      return item;
    }));
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/chat/files — knowledge files the assistant may hand over ([[file:ID]] chips)
router.get('/files', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, filename, stored_name FROM ai_knowledge_files WHERE stored_name IS NOT NULL ORDER BY created_at DESC'
    );
    const items = await Promise.all(rows.map(async ({ stored_name, ...item }) => {
      try { item.url = await getSignedUrl(stored_name, 6 * 60 * 60); }
      catch (err) { console.error('[Chat] file sign error:', err.message); }
      return item;
    }));
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/chat/send — send a knowledge file / media item over WhatsApp.
// body: { kind: 'file'|'media', id, leadId?, phone?, toSelf?, caption? }
// Recipient = the lead's phone (logged on the lead's timeline), an explicit phone,
// or the user's own phone (toSelf) so an employee gets the document on their device.
router.post('/send', requireAuth, async (req, res) => {
  const { kind, id, leadId, phone: phoneOverride, toSelf, caption = '' } = req.body || {};
  const { sendFileToPhones, sendTextToPhones } = require('../services/waOutbound');
  const { normalizePhone } = require('../utils/phoneUtils');
  try {
    // Resolve recipients
    let phones = [];
    let logLeadId = null;
    if (toSelf) {
      const { rows } = await pool.query('SELECT phone FROM users WHERE id = $1', [req.user.id]);
      const p = normalizePhone(rows[0]?.phone);
      if (!p) return res.status(400).json({ error: 'אין מספר טלפון בפרופיל שלך' });
      phones = [p];
    } else if (phoneOverride) {
      const p = normalizePhone(phoneOverride);
      if (!p) return res.status(400).json({ error: 'מספר טלפון לא תקין' });
      phones = [p];
      if (leadId) logLeadId = Number(leadId);
    } else if (leadId) {
      const { rows } = await pool.query('SELECT id, phone FROM leads WHERE id = $1', [Number(leadId)]);
      if (!rows.length) return res.status(404).json({ error: 'ליד לא נמצא' });
      const p = normalizePhone(rows[0].phone);
      if (!p) return res.status(400).json({ error: 'אין מספר טלפון בליד' });
      phones = [p];
      logLeadId = rows[0].id;
    } else {
      return res.status(400).json({ error: 'לא נבחר נמען' });
    }

    // Resolve the item
    let storedName = null, fileName = null, mime = 'application/octet-stream', externalUrl = null;
    if (kind === 'file') {
      const { rows } = await pool.query('SELECT filename, stored_name FROM ai_knowledge_files WHERE id = $1', [Number(id)]);
      if (!rows.length || !rows[0].stored_name) return res.status(404).json({ error: 'הקובץ לא נמצא' });
      storedName = rows[0].stored_name; fileName = rows[0].filename;
      mime = /\.pdf$/i.test(fileName) ? 'application/pdf' : /\.txt$/i.test(fileName) ? 'text/plain' : mime;
    } else if (kind === 'media') {
      const { rows } = await pool.query('SELECT title, url, media_type, source, stored_name FROM ai_knowledge_media WHERE id = $1', [Number(id)]);
      if (!rows.length) return res.status(404).json({ error: 'המדיה לא נמצאה' });
      const m = rows[0];
      if (m.stored_name) {
        storedName = m.stored_name;
        const ext = (m.stored_name.match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
        fileName = `${m.title || 'media'}${ext}`;
        mime = m.media_type === 'image' ? (ext === '.png' ? 'image/png' : 'image/jpeg') : 'video/mp4';
      } else {
        externalUrl = m.url; fileName = m.title || 'קישור';
      }
    } else {
      return res.status(400).json({ error: 'kind לא נתמך' });
    }

    let sentTo;
    let logBody;
    if (externalUrl) {
      const text = [caption, `${fileName}: ${externalUrl}`].filter(Boolean).join('\n');
      sentTo = await sendTextToPhones(phones, text);
      logBody = text;
    } else {
      const signed = await getSignedUrl(storedName, 300);
      sentTo = await sendFileToPhones(phones, { signedUrl: signed, fileName, mime, caption });
      logBody = `${caption ? caption + '\n' : ''}📎 ${fileName} (נשלח מהעוזר)`;
    }
    if (!sentTo.length) return res.status(500).json({ error: 'השליחה נכשלה' });

    if (logLeadId) {
      try {
        for (const p of sentTo) {
          await pool.query(
            `INSERT INTO messages (lead_id, channel, direction, body, timestamp, contact_value, sent_by)
             VALUES ($1, 'whatsapp', 'outbound', $2, NOW(), $3, $4)`,
            [logLeadId, logBody, p, req.user.id]
          );
        }
        await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [logLeadId]);
      } catch (dbErr) { console.error('[Chat] send log error:', dbErr.message); }
    }
    res.json({ success: true, sentTo });
  } catch (err) {
    console.error('[Chat] send error:', err.response?.data || err.message);
    res.status(500).json({ error: 'השליחה נכשלה' });
  }
});

// POST /api/chat/actions — execute a proposal the user confirmed in the chat card.
// body: { kind: 'task'|'note'|'fault', ...fields }. Permission = the same role sets
// that expose the propose_* tool; everything is attributed to the confirming user.
router.post('/actions', requireAuth, async (req, res) => {
  const user = req.user;
  const userRoles = user.roles?.length ? user.roles : [user.role];
  const a = req.body || {};
  try {
    // Phase 168: a confirmed lead-card action — runs the CRM's own API with this user's token
    if (a.kind === 'api') {
      if (!hasRole(userRoles, LEAD_SET)) return res.status(403).json({ error: 'אין הרשאה' });
      const out = await assistantActions.runApiAction(req, a.calls);
      if (!out.ok) return res.status(out.status || 500).json({ error: out.error });
      return res.json({ ok: true });
    }
    if (a.kind === 'task') {
      const title = String(a.title || '').trim();
      if (!title) return res.status(400).json({ error: 'חסרה כותרת' });
      const dueAt = a.due_at ? new Date(a.due_at) : null;
      if (dueAt && isNaN(dueAt)) return res.status(400).json({ error: 'מועד לא תקין' });
      const { rows } = await pool.query(
        `INSERT INTO tasks (lead_id, title, due_at, remind_via, assigned_to, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, title, due_at, lead_id`,
        [a.lead_id ? Number(a.lead_id) : null, title, dueAt, a.remind_via === 'app' ? 'app' : 'whatsapp',
         a.assigned_to ? Number(a.assigned_to) : user.id, user.id]
      );
      return res.json({ ok: true, task: rows[0] });
    }
    // Phase 159: a general task (hub) — same creation as the "+ משימה" window of ניהול משימות
    if (a.kind === 'hub_task') return require('./taskHub').createHubTask(user, a, res);
    if (a.kind === 'note') {
      if (!hasRole(userRoles, LEAD_SET)) return res.status(403).json({ error: 'אין הרשאה' });
      const body = String(a.body || '').trim();
      if (!a.lead_id || !body) return res.status(400).json({ error: 'חסר ליד או טקסט' });
      const { rows } = await pool.query(
        `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, source)
         VALUES ($1, 'note', 'outbound', $2, $3, 'assistant') RETURNING id`,
        [Number(a.lead_id), body, user.id]
      );
      await pool.query('UPDATE leads SET updated_at = NOW() WHERE id = $1', [Number(a.lead_id)]);
      return res.json({ ok: true, interaction_id: rows[0].id });
    }
    if (a.kind === 'fault') {
      if (!hasRole(userRoles, OPS_SET)) return res.status(403).json({ error: 'אין הרשאה' });
      const title = String(a.title || '').trim();
      if (!title) return res.status(400).json({ error: 'חסרה כותרת' });
      const { rows } = await pool.query(
        `INSERT INTO op_faults (title, description, reported_by) VALUES ($1, $2, $3) RETURNING id`,
        [title, a.description ? String(a.description).trim() : null, user.id]
      );
      try {
        await pool.query(
          `INSERT INTO op_activity_log (entity_type, entity_id, type, body, created_by) VALUES ('fault', $1, 'note', $2, $3)`,
          [rows[0].id, 'נפתח דרך העוזר', user.id]
        );
      } catch {}
      return res.json({ ok: true, fault_id: rows[0].id });
    }
    if (a.kind === 'lead') {
      if (!hasRole(userRoles, LEAD_SET)) return res.status(403).json({ error: 'אין הרשאה' });
      const name = String(a.name || '').trim();
      if (!name) return res.status(400).json({ error: 'חסר שם' });
      const eventDate = a.event_date && /^\d{4}-\d{2}-\d{2}$/.test(a.event_date) ? a.event_date : null;
      const evTime = normTime(a.event_time), evEnd = normTime(a.event_end_time);
      const phone = a.phone ? String(a.phone).trim() : null;
      const sourceOk = ['manual', 'whatsapp', 'instagram', 'facebook', 'website_form', 'website_popup', 'call_event', 'telekol', 'landing'];
      const source = sourceOk.includes(a.source) ? a.source : 'manual';
      const priority = ['normal', 'hot', 'urgent', 'cold'].includes(a.priority) ? a.priority : 'normal';

      // 1. The lead — same insert as POST /api/leads
      const { rows: lrows } = await pool.query(
        `INSERT INTO leads (name, phone, email, event_name, event_date, event_time, event_end_time, event_type, guest_count, budget, source, assigned_to, priority, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [name, phone, a.email ? String(a.email).trim() : null, String(a.event_name || '').trim() || name, eventDate, evTime, evEnd,
         a.event_type ? String(a.event_type).trim() : null, a.guest_count ? String(a.guest_count) : null, a.budget ? String(a.budget) : null,
         source, a.assigned_to ? Number(a.assigned_to) : user.id, priority, user.id]
      );
      const lead = lrows[0];
      if (lead.event_date) {
        const { syncLeadToCalendar } = require('../services/calendarService');
        syncLeadToCalendar(lead.id, 'option', user.id).catch(err => console.error('[Chat] lead calendar sync failed:', err.message));
      }
      const out = { ok: true, lead_id: lead.id, lead_name: lead.name, done: [], failed: [] };

      // 2. Timeline entry — the free text from the message (call or note)
      const logBody = String(a.log?.body || '').trim();
      if (logBody) {
        try {
          const type = a.log?.type === 'call' ? 'call' : 'note';
          await pool.query(
            `INSERT INTO lead_interactions (lead_id, type, direction, body, created_by, source) VALUES ($1, $2, 'outbound', $3, $4, 'assistant')`,
            [lead.id, type, logBody, user.id]
          );
          out.done.push(type === 'call' ? 'שיחה תועדה' : 'הערה נוספה');
        } catch (e) { console.error('[Chat] lead log failed:', e.message); out.failed.push('תיעוד'); }
      }

      return res.json(out);
    }
    if (a.kind === 'meeting') {
      if (!hasRole(userRoles, LEAD_SET)) return res.status(403).json({ error: 'אין הרשאה' });
      if (!a.lead_id || !a.date || !normTime(a.start_time)) return res.status(400).json({ error: 'חסר ליד, תאריך או שעה' });
      const { rows } = await pool.query('SELECT * FROM leads WHERE id = $1', [Number(a.lead_id)]);
      if (!rows[0]) return res.status(404).json({ error: 'ליד לא נמצא' });
      const out = await bookMeetingForLead({ lead: rows[0], date: a.date, start_time: a.start_time, end_time: a.end_time, host_user_id: a.host_user_id, send_whatsapp: !!a.send_whatsapp, title: a.title, actor: user });
      return res.json({ ok: true, lead_id: rows[0].id, lead_name: rows[0].name, ...out });
    }
    res.status(400).json({ error: 'פעולה לא מוכרת' });
  } catch (err) {
    console.error('[Chat] action error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports._executeTool = executeTool; // exposed for scripted tests (no HTTP / OpenAI needed)
