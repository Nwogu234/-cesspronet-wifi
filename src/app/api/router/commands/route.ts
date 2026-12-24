// auth: per-router agent token (Bearer cra_...), checked by routerFromRequest.
import { NextResponse, type NextRequest } from 'next/server';
import { claimCommands, finishCommand, routerFromRequest } from '@/lib/routers';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Commands waiting for this router. */
export async function GET(req: NextRequest) {
  const router = await routerFromRequest(req.headers.get('authorization'));
  if (!router) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, commands: await claimCommands(router.id) });
}

/** The router says how a command went: { id, ok, result }. */
export async function POST(req: NextRequest) {
  const router = await routerFromRequest(req.headers.get('authorization'));
  if (!router) return NextResponse.json({ ok: false }, { status: 401 });
  const raw = await req.text();
  if (raw.length > 100_000) return NextResponse.json({ ok: false, error: 'too big' }, { status: 413 });
  let body: { id?: unknown; ok?: unknown; result?: unknown };
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: false, error: 'bad json' }, { status: 400 }); }
  if (typeof body?.id !== 'string' || !UUID.test(body.id)) return NextResponse.json({ ok: false, error: 'bad id' }, { status: 400 });
  const found = await finishCommand(router.id, body.id, body.ok === true || body.ok === 'true', body.result);
  return NextResponse.json({ ok: found }, { status: found ? 200 : 404 });
}
