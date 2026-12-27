// auth: tunnel worker token (Bearer crw_...), checked by isWorker against ROUTER_WORKER_TOKEN_SHA256.
// A confirmed join's router key is handed over here once (only its hash is kept).
import { NextResponse, type NextRequest } from 'next/server';
import { workerJoins } from '@/lib/router-joins';
import { isWorker } from '@/lib/routers';

/** Every join the worker has to act on: add a peer, finish a confirmed one, or clean one up. */
export async function GET(req: NextRequest) {
  if (!isWorker(req.headers.get('authorization'))) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ joins: await workerJoins() }, { headers: { 'cache-control': 'no-store' } });
}
