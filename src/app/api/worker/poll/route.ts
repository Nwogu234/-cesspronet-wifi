// auth: tunnel worker token (Bearer crw_...), checked by isWorker against ROUTER_WORKER_TOKEN_SHA256.
// Like the routers' own poll, this route never touches the database: the worker asks every few seconds.
import { after, type NextRequest } from 'next/server';
import { quickRouterCheck } from '@/lib/alerts';
import { takeJoinFlag, takeWorkerFlag } from '@/lib/router-flags';
import { isWorker } from '@/lib/routers';

/**
 * Called by the worker on the Oracle server every 10 to 15 seconds. "c" = commands waiting, "r" = someone is watching,
 * "-" = nothing. A worker that sends "X-Cesspro-Joins: 1" also gets a "j" when a router join moved on ("j", "cj", "rj");
 * an older worker never sees the "j", so its "c" and "r" keep working as before.
 */
export async function GET(req: NextRequest) {
  if (!isWorker(req.headers.get('authorization'))) return new Response('unauthorized', { status: 401 });
  const flag = await takeWorkerFlag();
  const joins = req.headers.get('x-cesspro-joins') === '1' && (await takeJoinFlag());
  const out = (flag ?? '') + (joins ? 'j' : '');
  // At most once every 5 minutes site-wide: are any routers quiet? Reads only Upstash (see lib/alerts.ts quickRouterCheck).
  after(() => quickRouterCheck().catch((e) => console.error('[alert] quick check', e)));
  return new Response(out || '-', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
}
