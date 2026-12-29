// auth: per-router agent token (Bearer cra_...), checked by routerFromRequest. The tunnel worker also sends its own
// token in X-Cesspro-Worker (checked by isWorker), which is the only way worker-only commands are handed out.
import { after, NextResponse, type NextRequest } from 'next/server';
import { noteRouterReport } from '@/lib/alerts';
import { clearFlag } from '@/lib/router-flags';
import { claimCommands, isWorker, routerFromRequest, saveReport, type Report } from '@/lib/routers';

const MAX_BYTES = 4_000_000;

/** A router (or the tunnel worker for it) reports its state; the reply carries any commands waiting for it. */
export async function POST(req: NextRequest) {
  const router = await routerFromRequest(req.headers.get('authorization'));
  if (!router) return NextResponse.json({ ok: false }, { status: 401 });
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false, error: 'too big' }, { status: 413 });
  let body: Report;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: false, error: 'bad json' }, { status: 400 }); }
  if (!body || typeof body !== 'object') return NextResponse.json({ ok: false, error: 'bad json' }, { status: 400 });
  await clearFlag(router.hash); // before claiming, so a command queued from now on raises it again
  const worker = isWorker(req.headers.get('x-cesspro-worker'));
  const saved = await saveReport(router.id, body, { worker });
  after(() => noteRouterReport(router.id).catch((e) => console.error('[alert] report note', e)));
  const commands = await claimCommands(router.id, worker);
  return NextResponse.json({ ok: true, saved, commands });
}
