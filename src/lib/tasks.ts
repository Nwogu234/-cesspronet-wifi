import 'server-only';
import { one, q, tx } from './db';
import { POINTS_DAYS } from './points';
import { sendToSubs } from './push';

/**
 * "Earn more CessPoints" (CLEMENCE, 29 Dec 2026). Each task pays once per customer, and only once they have bought a
 * real plan, so empty accounts can't collect. To add a task: add it here and say in claimTask how it is checked.
 */
export const TASKS = [
  { key: 'alerts', points: 100, icon: '🔔', title: 'Turn on alerts', hint: 'Hear before your plan runs out.' },
  { key: 'app', points: 100, icon: '📱', title: 'Install the Cesspro app', hint: 'Then open it from your home screen.' },
] as const;
export type TaskKey = (typeof TASKS)[number]['key'];
export const isTaskKey = (k: string): k is TaskKey => TASKS.some((t) => t.key === k);

export type TaskState = { unlocked: boolean; done: TaskKey[]; alertsOn: boolean };

export async function taskState(customerId: string): Promise<TaskState> {
  const r = await one<{ unlocked: boolean; done: TaskKey[]; alerts_on: boolean }>(
    `select exists (select 1 from orders where customer_id = $1 and status = 'fulfilled' and amount_kobo > 0 and not is_test) unlocked,
            coalesce((select array_agg(task) from point_task_claims where customer_id = $1), '{}') done,
            exists (select 1 from push_subscriptions where customer_id = $1) alerts_on`, [customerId]);
  return { unlocked: !!r?.unlocked, done: r?.done ?? [], alertsOn: !!r?.alerts_on };
}

export type ClaimResult = 'ok' | 'locked' | 'done' | 'not_yet';

/**
 * Pays a task's points if it is really done:
 * - alerts: a test alert is sent to the customer's saved phones, and only a delivered one counts (a made-up
 *   subscription can't collect);
 * - app: the page was opened as the installed app. The phone says so, which can't be fully checked, so it is worth
 *   little, pays once, and only after a real purchase.
 */
export async function claimTask(customerId: string, key: TaskKey, opts: { standalone?: boolean } = {}): Promise<ClaimResult> {
  const task = TASKS.find((t) => t.key === key)!;
  const st = await taskState(customerId);
  if (!st.unlocked) return 'locked';
  if (st.done.includes(key)) return 'done';
  if (key === 'alerts') {
    const subs = await q<{ id: string; endpoint: string; p256dh: string; auth: string }>(
      'select id, endpoint, p256dh, auth from push_subscriptions where customer_id = $1 order by created_at desc limit 5', [customerId]);
    if (!subs.length) return 'not_yet';
    const r = await sendToSubs(subs, { title: 'Alerts are on', body: `You earned ${task.points} CessPoints.`, url: '/earn', tag: 'task-alerts' });
    if (r.sent === 0) return 'not_yet';
  }
  if (key === 'app' && !opts.standalone) return 'not_yet';
  return tx(async (c) => {
    const claimed = await c.query('insert into point_task_claims (customer_id, task) values ($1, $2) on conflict do nothing returning task', [customerId, key]);
    if (!claimed.rowCount) return 'done' as const;
    const lot = (await c.query<{ id: string }>(
      `insert into point_lots (customer_id, is_test, source, points, remaining, expires_at, note)
       values ($1, false, 'task', $2, $2, now() + make_interval(days => $3), $4) returning id`,
      [customerId, task.points, POINTS_DAYS, `Bonus: ${task.title.toLowerCase()}`])).rows[0];
    await c.query('update point_task_claims set lot_id = $3 where customer_id = $1 and task = $2', [customerId, key, lot.id]);
    return 'ok' as const;
  });
}
