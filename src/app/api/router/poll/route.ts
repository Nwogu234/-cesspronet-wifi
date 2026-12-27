// auth: per-router agent token (Bearer cra_...). Checked by its hash against the flag store only: a wrong token finds
// no flag and gets the same "-" as a router with nothing to do. This route never touches the database on purpose.
import { after, type NextRequest } from 'next/server';
import { quickRouterCheck } from '@/lib/alerts';
import { readFlag } from '@/lib/router-flags';
import { tokenHashFromHeader } from '@/lib/routers';

/** Called by each router about every 30 seconds. Plain text: "c" = fetch commands and report, "r" = report now, "-" = nothing. */
export async function GET(req: NextRequest) {
  const hash = tokenHashFromHeader(req.headers.get('authorization'));
  const flag = hash ? await readFlag(hash) : null;
  // Are any routers quiet? This check is not tied to the caller's token (the token is not verified here), so it runs at
  // most once every 5 minutes site-wide, reads only Upstash, and wakes the database only when a router has gone quiet.
  if (hash) after(() => quickRouterCheck().catch((e) => console.error('[alert] quick check', e)));
  return new Response(flag ?? '-', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
}
