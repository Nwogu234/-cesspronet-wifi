// auth: Authorization: Bearer CRON_SECRET; a missing CRON_SECRET refuses every call.
import { NextResponse } from 'next/server';
import { runDueNotifications } from '@/lib/push';

export const maxDuration = 60;

/**
 * Sends scheduled notices and plan reminders. Called by Vercel Cron (daily) and by the GitHub Actions
 * workflow .github/workflows/notify.yml (every 15 minutes). Both send "Authorization: Bearer CRON_SECRET".
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  return NextResponse.json(await runDueNotifications());
}
