// auth: tunnel worker token (Bearer crw_...), checked by isWorker against ROUTER_WORKER_TOKEN_SHA256.
import { NextResponse, type NextRequest } from 'next/server';
import { workerStep } from '@/lib/router-joins';
import { isWorker } from '@/lib/routers';

/** The worker reports one step of a join: {step: peer_added | ready | joined | gone | failed, error?}. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isWorker(req.headers.get('authorization'))) return NextResponse.json({ ok: false }, { status: 401 });
  const { id } = await params;
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const ok = await workerStep(id, String(b?.step ?? ''), b?.error);
  return NextResponse.json({ ok }, { status: ok ? 200 : 409 });
}
