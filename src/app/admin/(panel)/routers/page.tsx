import { requireAdmin } from '@/lib/auth';
import { LodgeTiles } from '../lodge-tiles';

export default async function Routers() {
  const admin = await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  return (
    <>
      <h1>Routers</h1>
      <p className="muted">Tap a lodge to see who is on, find a code or top up.</p>
      <LodgeTiles detail login={admin.role === 'owner'} />
    </>
  );
}
