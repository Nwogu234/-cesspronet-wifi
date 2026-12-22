// auth: none required (public by design): anyone may save a push subscription; a login only links it to the customer.
import { NextResponse } from 'next/server';
import { currentCustomer } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { allowedEndpoint } from '@/lib/push';

/** Saves this phone's push subscription. Works with or without a login; with one, plan reminders can reach it. */
export async function POST(req: Request) {
  let body: { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; wantsPromos?: unknown; lodge?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'bad request' }, { status: 400 }); }
  const endpoint = String(body.subscription?.endpoint ?? '');
  const p256dh = String(body.subscription?.keys?.p256dh ?? '');
  const auth = String(body.subscription?.keys?.auth ?? '');
  const b64 = /^[A-Za-z0-9_-]+=*$/;
  if (endpoint.length > 1000 || !allowedEndpoint(endpoint) || !b64.test(p256dh) || p256dh.length > 200 || !b64.test(auth) || auth.length > 100) {
    return NextResponse.json({ error: 'not a supported push subscription' }, { status: 400 });
  }
  const customer = await currentCustomer().catch(() => null);
  const slug = typeof body.lodge === 'string' ? body.lodge : '';
  const lodge = slug ? await one<{ id: string }>('select id from lodges where slug = $1', [slug]) : null;
  await q(
    `insert into push_subscriptions (customer_id, lodge_id, endpoint, p256dh, auth, wants_promos, user_agent)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (endpoint) do update set
       customer_id = coalesce(excluded.customer_id, push_subscriptions.customer_id),
       lodge_id = coalesce(excluded.lodge_id, push_subscriptions.lodge_id),
       p256dh = excluded.p256dh, auth = excluded.auth, wants_promos = excluded.wants_promos,
       user_agent = excluded.user_agent, fail_count = 0`,
    [customer?.id ?? null, lodge?.id ?? null, endpoint, p256dh, auth, body.wantsPromos !== false, (req.headers.get('user-agent') ?? '').slice(0, 300)]);
  return NextResponse.json({ ok: true });
}
