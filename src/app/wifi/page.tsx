import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { currentCustomer } from '@/lib/auth';
import { LODGE_COOKIE, mainLodge } from '@/lib/lodge-choice';
import { Notices } from '../notices';
import { InstallPrompt } from '../pwa';

export const metadata: Metadata = { title: 'Cesspro Networks WiFi', description: 'Fast WiFi at your lodge. Buy a plan in under a minute.' };

export default async function Home({ searchParams }: { searchParams: Promise<{ choose?: string }> }) {
  const sp = await searchParams;
  const lodges = await q<{ name: string; slug: string }>('select name, slug from lodges where active order by name');
  // The guest's lodge comes first (CLEMENCE, 27 Dec): the Plans tab opens straight on it. Phone first, then the account.
  const customer = await currentCustomer();
  const remembered = (await cookies()).get(LODGE_COOKIE)?.value ?? (customer ? (await mainLodge(customer.id))?.slug : undefined);
  if (!sp.choose && remembered && lodges.some((l) => l.slug === remembered)) redirect(`/l/${remembered}`);
  if (!sp.choose && lodges.length === 1) redirect(`/l/${lodges[0].slug}`);
  return (
    <>
      <section className="app-hero">
        <img className="mark" src="/logo-white.png" alt="" />
        <h1>Fast WiFi,<br />right where you stay.</h1>
        <p>Pick your lodge, choose a plan, and you are online in under a minute.</p>
      </section>
      <InstallPrompt />
      <Notices lodgeIds="all" />
      <div className="section-head"><h2>Where are you staying?</h2></div>
      {lodges.length === 0 && <div className="note warn">No lodges are set up yet.</div>}
      <div className="list-group">
        {lodges.map((l) => (
          <Link key={l.slug} href={`/l/${l.slug}`} className="list-row">
            <span className="list-ico lodge">{l.name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
            <span className="list-txt"><b>{l.name}</b><small>See plans and prices</small></span>
          </Link>
        ))}
      </div>
      <p className="muted center">A WiFi code works only at the lodge it was bought for.</p>
    </>
  );
}
