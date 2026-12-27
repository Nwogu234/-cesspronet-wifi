// auth: requireOwner (Lord admin) in the handler itself; the join code comes from the short cookie Add router set.
import { cookies } from 'next/headers';
import { type NextRequest } from 'next/server';
import { requireOwner } from '@/lib/auth';
import { JOIN_COOKIE, JOIN_FILE_NAME, joinFile } from '@/lib/router-joins';

/** The join file for this lodge's waiting join. Never cached. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ lodge: string }> }) {
  await requireOwner();
  const { lodge } = await params;
  const code = (await cookies()).get(JOIN_COOKIE)?.value ?? '';
  const file = await joinFile(lodge, code);
  if (!file) return new Response('This join file has run out. Tap Start again on the router page.', { status: 410, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
  return new Response(file, { headers: {
    'content-type': 'text/plain; charset=us-ascii',
    'content-disposition': `attachment; filename="${JOIN_FILE_NAME}"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  } });
}
