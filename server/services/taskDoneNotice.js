// Phase 213 — "a task I gave someone was done": one WhatsApp to the giver when a lead task or a
// תפעול task that he created is completed by someone else. (Hub tasks send their own notice in
// routes/taskHub.js; cancelling — "לא רלוונטי" — already tells the giver in routes/myTasks.js.)
// Called after the task was closed, from every place that closes one. Never throws.
const pool = require('../db/pool');

// kind: 'lead' | 'op'. actor: the signed-in user who closed it ({ id, display_name }), or null when it
// was closed from a WhatsApp link (no login) — then the assignees are named, and a giver who is
// himself one of the assignees is not told (it was most likely him).
async function notifyGiverDone(kind, id, actor, result) {
  try {
    const sql = kind === 'lead'
      ? `SELECT t.title, t.created_by, t.assigned_to, t.extra_assignees, t.cancelled_at, l.name AS context,
                (SELECT string_agg(u.display_name, ', ') FROM users u WHERE u.id = t.assigned_to OR u.id = ANY(t.extra_assignees)) AS assignees
         FROM tasks t LEFT JOIN leads l ON l.id = t.lead_id WHERE t.id = $1`
      : `SELECT t.title, t.created_by, t.assigned_to, t.extra_assignees, t.cancelled_at, NULL::text AS context,
                (SELECT string_agg(u.display_name, ', ') FROM users u WHERE u.id = t.assigned_to OR u.id = ANY(t.extra_assignees)) AS assignees
         FROM op_tasks t WHERE t.id = $1`;
    const { rows: [t] } = await pool.query(sql, [Number(id) || 0]);
    if (!t || !t.created_by || t.cancelled_at) return;
    const actorId = actor?.id || null;
    if (actorId) { if (actorId === t.created_by) return; }
    else if (t.assigned_to === t.created_by || (t.extra_assignees || []).includes(t.created_by)) return;
    let who = t.assignees || 'העובד';
    if (actorId) {
      const { rows: [u] } = await pool.query('SELECT display_name, username FROM users WHERE id = $1', [actorId]);
      who = u?.display_name || u?.username || actor.display_name || who;
    }
    const text = `✅ ${who} סיים/ה: "${t.title}"${t.context ? ` (${t.context})` : ''}${result ? ` — ${String(result).trim().slice(0, 300)}` : ''}`;
    require('./taskNudgeService').queueNudge(t.created_by, text);
  } catch (err) {
    console.error('[TaskDoneNotice]', err.message);
  }
}

module.exports = { notifyGiverDone };
