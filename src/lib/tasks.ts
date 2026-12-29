import 'server-only';
import { one, q, tx } from './db';
import { POINTS_DAYS } from './points';
import { sendToSubs } from './push';

/**
 * "Earn more CessPoints" (CLEMENCE, 29 Dec 2026). Each task pays once per customer, and only once they have bought a
 * real plan, so empty accounts can't collect. To add a task: add it here and say in claimTask how it is checked.
 */
export const TASKS = [
  { key: 'first_plan', points: 100, icon: '🎉', title: 'Buy your first plan', hint: 'On top of your normal points.' },
  { key: 'email', points: 100, icon: '✉️', title: 'Confirm your email', hint: 'So we can reach you if you change phones.' },
  { key: 'alerts', points: 100, icon: '🔔', title: 'Turn on alerts', hint: 'Hear before your plan runs out.' },
  { key: 'app', points: 100, icon: '📱', title: 'Install the Cesspro app', hint: 'Then open it from your home screen.' },
  { key: 'streak', points: 200, icon: '🔥', title: 'Buy a plan 4 weeks in a row', hint: 'Monthly plans count too.' },
] as const;
export type TaskKey = (typeof TASKS)[number]['key'];
export const isTaskKey = (k: string): k is TaskKey => TASKS.some((t) => t.key === k);

export const STREAK_DAYS = 28;
export const STREAK_GAP = '2 days';

export type TaskState = { unlocked: boolean; done: TaskKey[]; alertsOn: boolean; emailOk: boolean; hasEmail: boolean; streakDays: number };

/**
 * "4 weeks in a row": the longest run of time the customer's paid plans covered, up to now. Each paid plan covers
 * from when it was bought for its plan length (1 day if it has none); runs join when the gap is at most STREAK_GAP.
 * So weekly buyers, daily buyers and a monthly buyer all qualify once 28 days have really passed.
 */
const STREAK_SQL = `
  with iv as (
    select o.fulfilled_at s, least(now(), o.fulfilled_at + make_interval(mins => coalesce(p.duration_minutes, 1440))) e
    from orders o join plans p on p.id = o.plan_id
    where o.customer_id = $1 and o.status = 'fulfilled' and o.amount_kobo > 0 and not o.is_test and o.fulfilled_at is not null),
  ord as (select s, e, max(e) over (order by s rows between unbounded preceding and 1 preceding) prev_e from iv),
  grp as (select s, e, sum(case when prev_e is null or s > prev_e + interval '${STREAK_GAP}' then 1 else 0 end) over (order by s) g from ord)
  select coalesce(max(extract(epoch from (top - start)) / 86400), 0)::float days
  from (select min(s) start, max(e) top from grp group by g) runs`;

export async function taskState(customerId: string): Promise<TaskState> {
  const r = await one<{ unlocked: boolean; done: TaskKey[]; alerts_on: boolean; email_ok: boolean; has_email: boolean }>(
    `select exists (select 1 from orders where customer_id = $1 and status = 'fulfilled' and amount_kobo > 0 and not is_test) unlocked,
            coalesce((select array_agg(task) from point_task_claims where customer_id = $1), '{}') done,
            exists (select 1 from push_subscriptions where customer_id = $1) alerts_on,
            exists (select 1 from customers where id = $1 and email is not null and email_verified_at is not null) email_ok,
            exists (select 1 from customers where id = $1 and email is not null) has_email`, [customerId]);
  const streak = r?.unlocked ? (await one<{ days: number }>(STREAK_SQL, [customerId]))?.days ?? 0 : 0;
  return { unlocked: !!r?.unlocked, done: r?.done ?? [], alertsOn: !!r?.alerts_on, emailOk: !!r?.email_ok, hasEmail: !!r?.has_email,
    streakDays: Math.floor(streak) };
}

export type ClaimResult = 'ok' | 'locked' | 'done' | 'not_yet';

/**
 * Pays a task's points if it is really done (customers who did it before the task existed can collect too, once):
 * - first_plan: a real paid plan (same as the unlock);
 * - email: the email on the account is confirmed;
 * - streak: paid plans covered STREAK_DAYS in a row (see STREAK_SQL);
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
  if (key === 'email' && !st.emailOk) return 'not_yet';
  if (key === 'streak' && st.streakDays < STREAK_DAYS) return 'not_yet';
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
