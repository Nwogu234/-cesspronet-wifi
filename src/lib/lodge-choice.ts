import { cookies } from 'next/headers';
import { one, q } from './db';

/**
 * The guest's lodge (CLEMENCE, 27 Dec): chosen first, and every customer page is about it.
 * - cw_lodge cookie: the lodge being looked at. Set by the lodge page and /connect. "Change lodge" changes it.
 * - customers.main_lodge_id: the main lodge on the account. The first lodge chosen; it follows their choice until
 *   their first real purchase, then only staff change it. CessPoints are used there only.
 */
export const LODGE_COOKIE = 'cw_lodge';
export const LODGE_COOKIE_DAYS = 90;

export type ChosenLodge = { id: string; name: string; slug: string };

/** The lodge in the cookie, if it is still an active lodge. */
export async function chosenLodge(): Promise<ChosenLodge | null> {
  const slug = (await cookies()).get(LODGE_COOKIE)?.value?.replace(/[^a-z0-9-]/g, '');
  if (!slug) return null;
  return one<ChosenLodge>('select id, name, slug from lodges where slug = $1 and active', [slug]);
}

/** The customer's main lodge, or null when they have not chosen one. */
export async function mainLodge(customerId: string): Promise<ChosenLodge | null> {
  return one<ChosenLodge>(
    'select l.id, l.name, l.slug from customers c join lodges l on l.id = c.main_lodge_id where c.id = $1 and l.active', [customerId]);
}

/** The lodge the pages are about: the one being looked at, else the main lodge. Null means ask first. */
export async function currentLodge(customerId: string | null): Promise<ChosenLodge | null> {
  return (await chosenLodge()) ?? (customerId ? mainLodge(customerId) : null);
}

/** True once the customer has a real paid plan: from then on only staff change the main lodge. */
export async function mainLodgeLocked(customerId: string): Promise<boolean> {
  const r = await one<{ locked: boolean }>(
    `select exists (select 1 from orders where customer_id = $1 and status = 'fulfilled' and not is_test) locked`, [customerId]);
  return Boolean(r?.locked);
}

/** Sets the main lodge while it may still change (no real purchase yet). Does nothing once locked. */
export async function chooseMainLodge(customerId: string, lodgeId: string): Promise<void> {
  await q(
    `update customers set main_lodge_id = $2
      where id = $1 and main_lodge_id is distinct from $2
        and exists (select 1 from lodges where id = $2 and active)
        and not exists (select 1 from orders where customer_id = $1 and status = 'fulfilled' and not is_test)`, [customerId, lodgeId]);
}

/** Active lodges, for the "Which lodge are you in?" list. */
export const activeLodges = () => q<{ name: string; slug: string }>('select name, slug from lodges where active order by name');
