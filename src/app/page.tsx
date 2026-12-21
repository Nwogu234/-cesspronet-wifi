import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';

export default async function Home({ searchParams }: { searchParams: Promise<{ choose?: string }> }) {
  const sp = await searchParams;
  const lodges = await q<{ name: string; slug: string }>('select name, slug from lodges where active order by name');
  const remembered = (await cookies()).get('cw_lodge')?.value;
  if (!sp.choose && remembered && lodges.some((l) => l.slug === remembered)) redirect(`/l/${remembered}`);
  if (!sp.choose && lodges.length === 1) redirect(`/l/${lodges[0].slug}`);
  return (
    <>
      <h1>Which lodge are you at?</h1>
      <p className="muted">WiFi codes only work at the lodge they are bought for.</p>
      {lodges.length === 0 && <div className="note warn">No lodges are set up yet.</div>}
      <div className="grid">
        {lodges.map((l) => (
          <Link key={l.slug} href={`/l/${l.slug}`} className="card" style={{ textDecoration: 'none', color: 'inherit', fontWeight: 700 }}>
            {l.name}
          </Link>
        ))}
      </div>
    </>
  );
}
