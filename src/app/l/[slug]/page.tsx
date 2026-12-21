import Link from 'next/link';
import { notFound } from 'next/navigation';
import { one, q } from '@/lib/db';
import { naira } from '@/lib/format';
import { buy } from '../../actions';

const MESSAGES: Record<string, string> = {
  out_of_stock: 'Sorry, that plan just sold out at this lodge. Please pick another plan.',
  no_plan: 'That plan is no longer on sale.',
  payment_unavailable: 'We could not reach the payment service. Please try again in a minute.',
};

export default async function LodgePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ e?: string }> }) {
  const { slug } = await params;
  const { e } = await searchParams;
  const lodge = await one<{ id: string; name: string }>('select id, name from lodges where slug = $1 and active', [slug]);
  if (!lodge) notFound();
  const plans = await q<{ id: string; name: string; price_kobo: number; duration_label: string; data_label: string | null; speed_label: string | null; devices: number; available: string }>(
    `select p.id, p.name, p.price_kobo, p.duration_label, p.data_label, p.speed_label, p.devices, s.available
       from plans p join plan_stock s on s.plan_id = p.id
      where p.lodge_id = $1 and p.active order by p.sort_order, p.price_kobo`, [lodge.id]);
  return (
    <>
      <h1>WiFi plans at {lodge.name}</h1>
      <p className="muted">Not at {lodge.name}? <Link href="/?choose=1">Choose another lodge</Link></p>
      {e && MESSAGES[e] && <div className="note bad">{MESSAGES[e]}</div>}
      {plans.length === 0 && <div className="note warn">No plans are on sale here yet.</div>}
      <div className="grid">
        {plans.map((p) => {
          const inStock = Number(p.available) > 0;
          return (
            <div className="card" key={p.id}>
              <strong>{p.name}</strong>
              <div className="price">{naira(p.price_kobo)}</div>
              <div className="muted">
                {p.duration_label}{p.data_label ? ` · ${p.data_label}` : ''}{p.speed_label ? ` · ${p.speed_label}` : ''}
                <br />{p.devices} device{p.devices > 1 ? 's' : ''}
              </div>
              <form action={buy} style={{ marginTop: 12 }}>
                <input type="hidden" name="plan" value={p.id} />
                <input type="hidden" name="slug" value={slug} />
                <button disabled={!inStock}>{inStock ? 'Buy' : 'Sold out'}</button>
              </form>
            </div>
          );
        })}
      </div>
    </>
  );
}
