// auth: tunnel worker token (Bearer crw_...), checked by isWorker; the router is named by its own key in
// X-Cesspro-Router (checked by routerFromRequest). Only backup facts are accepted: never the file itself.
import { NextResponse, type NextRequest } from 'next/server';
import { one, q } from '@/lib/db';
import { alertLordAdmins } from '@/lib/notify';
import { isWorker, routerFromRequest } from '@/lib/routers';

const NAME = /^cp-[a-z0-9-]{1,40}-\d{4}-\d{2}-\d{2}-\d{4}\.backup\.age$/;
const SHA = /^[0-9a-f]{64}$/;

/** The worker reports one backup: {ok: true, name, bytes, sha256} or {ok: false, error}. */
export async function POST(req: NextRequest) {
  if (!isWorker(req.headers.get('authorization'))) return NextResponse.json({ ok: false }, { status: 401 });
  const router = await routerFromRequest(req.headers.get('x-cesspro-router'));
  if (!router) return NextResponse.json({ ok: false }, { status: 401 });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return NextResponse.json({ ok: false, error: 'bad json' }, { status: 400 }); }
  if (b?.ok === true) {
    const name = String(b.name ?? ''), sha = String(b.sha256 ?? ''), bytes = Number(b.bytes);
    if (!NAME.test(name) || !SHA.test(sha) || !Number.isInteger(bytes) || bytes <= 0 || bytes > 60_000_000) {
      return NextResponse.json({ ok: false, error: 'bad backup facts' }, { status: 400 });
    }
    await q('insert into router_backups (router_id, file_name, bytes, sha256) values ($1, $2, $3, $4)', [router.id, name, bytes, sha]);
    await q('update routers set backup_failures = 0, last_backup_error = null, last_backup_at = now() where id = $1', [router.id]);
    return NextResponse.json({ ok: true });
  }
  const error = String(b?.error ?? 'unknown').replace(/[^\x20-\x7e]/g, '').slice(0, 200);
  const r = await one<{ n: number; lodge: string }>(
    `update routers r set backup_failures = backup_failures + 1, last_backup_error = $2
       from lodges l where l.id = r.lodge_id and r.id = $1 returning r.backup_failures n, l.name lodge`, [router.id, error]);
  if (r && r.n === 2) {
    await alertLordAdmins(`Router backup failed twice: ${r.lodge}`,
      `The weekly backup of the ${r.lodge} router failed twice in a row. Last reason: ${error}. Ask Muse to check the backup script on that router.`, null);
  }
  return NextResponse.json({ ok: true });
}
