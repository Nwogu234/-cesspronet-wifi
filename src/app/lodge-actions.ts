'use server';
import { currentCustomer } from '@/lib/auth';
import { one } from '@/lib/db';
import { chooseMainLodge } from '@/lib/lodge-choice';

/** Called by the lodge page for a logged-in guest: their choice becomes the main lodge until their first purchase. */
export async function rememberMainLodge(slug: string): Promise<void> {
  const customer = await currentCustomer();
  if (!customer || typeof slug !== 'string') return;
  const lodge = await one<{ id: string }>('select id from lodges where slug = $1 and active', [slug.replace(/[^a-z0-9-]/g, '').slice(0, 80)]);
  if (lodge) await chooseMainLodge(customer.id, lodge.id);
}
