// auth: Authorization: Bearer CRON_SECRET; a missing CRON_SECRET refuses every call.
import { NextResponse } from 'next/server';
import { sendMorningSummary } from '@/lib/alerts';

export const maxDuration = 60;

/** The 7am (Lagos) staff summary, and a catch-all check for quiet routers. Called by Vercel Cron at 06:00 UTC. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  return NextResponse.json(await sendMorningSummary());
}
