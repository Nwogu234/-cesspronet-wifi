// auth: tunnel worker token (Bearer crw_...), checked by isWorker against ROUTER_WORKER_TOKEN_SHA256.
// Like the routers' own poll, this route never touches the database: the worker asks every few seconds.
import { type NextRequest } from 'next/server';
import { takeWorkerFlag } from '@/lib/router-flags';
import { isWorker } from '@/lib/routers';

/** Called by the worker on the Oracle server every 10 to 15 seconds. "c" = commands waiting, "r" = someone is watching, "-" = nothing. */
export async function GET(req: NextRequest) {
  if (!isWorker(req.headers.get('authorization'))) return new Response('unauthorized', { status: 401 });
  const flag = await takeWorkerFlag();
  return new Response(flag ?? '-', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
}
