// auth: Authorization: Bearer CRON_SECRET; a missing CRON_SECRET refuses every call.
import { q } from '@/lib/db';
import { NextResponse } from 'next/server';
import { runDueNotifications } from '@/lib/push';
import { expireVouchers } from '@/lib/points';

export const maxDuration = 60;

/**
 * Sends scheduled notices and plan reminders. Called by Vercel Cron (daily) and by the GitHub Actions
 * workflow .github/workflows/notify.yml (every 15 minutes). Both send "Authorization: Bearer CRON_SECRET".
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  // The agent call log holds IP addresses: keep one year.
  await q(`delete from agent_calls where at < now() - interval '1 year'`).catch(() => {});
  // Found-online leads (strangers' public posts): one left untouched for 30 days closes by itself, and closed ones
  // are deleted 90 days after closing, so nothing is kept forever.
  await q(`update found_leads set status = case when status = 'to_check' then 'not_fit' else 'no_answer' end, closed_at = now(),
             notes = left(concat_ws(E'\n', notes, 'Closed by itself: no change for 30 days.'), 2000)
           where status in ('to_check', 'ok', 'replied') and updated_at < now() - interval '30 days'`).catch(() => {});
  await q(`delete from found_leads where closed_at < now() - interval '90 days'`).catch(() => {});
  // CessPoints vouchers not started by their use-by date are switched off on the router.
  const vouchersExpired = await expireVouchers().catch((e) => { console.error(e); return -1; });
  return NextResponse.json({ ...(await runDueNotifications()), vouchersExpired });
}
