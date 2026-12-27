// auth: one-use join code (Bearer cpj_...), checked by its hash in constant time (joinCall); wrong codes are rate
// limited by caller IP. The answer is "ok" or a short reason, never a secret.
import { type NextRequest } from 'next/server';
import { recordAttempt, tooManyFails } from '@/lib/attempts';
import { joinCall } from '@/lib/router-joins';

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });

/** A new router's one call home, from routeros/cesspro-join.rsc. */
export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
  const who = ['join-ip:' + ip.slice(0, 64)];
  if (await tooManyFails(who)) return text('too many tries, wait 15 minutes', 429);
  const raw = await req.text();
  if (raw.length > 2000) return text('too big', 413);
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { /* joinCall refuses it */ }
  const r = await joinCall(req.headers.get('authorization'), body);
  await recordAttempt(who, r.ok);
  return text(r.text, r.status);
}
