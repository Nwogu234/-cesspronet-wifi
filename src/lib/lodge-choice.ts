import { cookies } from 'next/headers';
import { one } from './db';

/** The lodge the guest picked (CLEMENCE, 27 Dec: every customer page is about that lodge). Set by the lodge page and /connect. */
export const LODGE_COOKIE = 'cw_lodge';
export const LODGE_COOKIE_DAYS = 90;

export type ChosenLodge = { id: string; name: string; slug: string };

export async function chosenLodge(): Promise<ChosenLodge | null> {
  const slug = (await cookies()).get(LODGE_COOKIE)?.value?.replace(/[^a-z0-9-]/g, '');
  if (!slug) return null;
  return one<ChosenLodge>('select id, name, slug from lodges where slug = $1 and active', [slug]);
}
