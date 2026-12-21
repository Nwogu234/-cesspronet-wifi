import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { Notices } from '../notices';
import { InstallPrompt } from '../pwa';

export const metadata: Metadata = { title: 'Cesspro Networks WiFi', description: 'Fast WiFi at your lodge. Buy a plan in under a minute.' };

export default async function Home({ searchParams }: { searchParams: Promise<{ choose?: string }> }) {
  const sp = await searchParams;
  const lodges = await q<{ name: string; slug: string }>('select name, slug from lodges where active order by name');
  const remembered = (await cookies()).get('cw_lodge')?.value;
  if (!sp.choose && remembered && lodges.some((l) => l.slug === remembered)) redirect(`/l/${remembered}`);
  if (!sp.choose && lodges.length === 1) redirect(`/l/${lodges[0].slug}`);
  return (
    <>
      <section className="hero">
        <img className="mark" src="/logo-white.png" alt="" />
        <p className="eyebrow">Cesspro Networks</p>
        <h1>Fast internet.<br />Right where you stay.</h1>
        <p className="lead">Choose your lodge, pick a plan, and you are online in under a minute.</p>
      </section>
      <InstallPrompt />
      <Notices lodgeIds="all" />
      <h2>Where are you staying?</h2>
      {lodges.length === 0 && <div className="note warn">No lodges are set up yet.</div>}
      <div className="grid">
        {lodges.map((l) => <Link key={l.slug} href={`/l/${l.slug}`} className="card tile">{l.name}</Link>)}
      </div>
      <p className="muted" style={{ marginTop: 18 }}>A WiFi code works only at the lodge it was bought for.</p>
    </>
  );
}
