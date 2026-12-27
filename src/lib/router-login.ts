import 'server-only';
import { slugFor } from '@/lib/router-joins';

// Each router's own login page (WebFig) is reached through Cloudflare at router-<slug>.cesspronet.com. Cloudflare
// Access asks for an allowed email first, so a link here opens nothing for anyone else (docs/router-access-design.md).
const DOMAIN = 'cesspronet.com';
// The first routers were added by hand (oracle/add-router.py) under these names, which differ from the lodge name.
// Routers that joined later use their join's slug, which is made from the lodge name.
const HAND_ADDED: Record<string, string> = { 'okc-lodge': 'okc' };

/** The router login address for a lodge, or null if its name can't make one. */
export function routerLoginUrl(lodgeName: string, joinSlug?: string | null): string | null {
  const own = slugFor(lodgeName);
  const slug = joinSlug || (own && HAND_ADDED[own]) || own;
  return slug ? `https://router-${slug}.${DOMAIN}/` : null;
}

/** SQL for the slug of the lodge's joined router, if it joined with a join file. Expects the lodge as `l`. */
export const JOIN_SLUG_SQL = `(select j.slug from router_joins j where j.lodge_id = l.id and j.status = 'joined' order by j.made_at desc limit 1)`;
