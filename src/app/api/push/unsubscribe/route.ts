// auth: none required (public by design): removing a subscription needs its secret endpoint URL.
import { NextResponse } from 'next/server';
import { q } from '@/lib/db';

export async function POST(req: Request) {
  let endpoint = '';
  try { endpoint = String((await req.json()).endpoint ?? ''); } catch { /* empty */ }
  if (endpoint) await q('delete from push_subscriptions where endpoint = $1', [endpoint]);
  return NextResponse.json({ ok: true });
}
