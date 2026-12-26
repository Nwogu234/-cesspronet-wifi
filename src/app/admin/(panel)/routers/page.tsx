import { requireAdmin } from '@/lib/auth';
import { LodgeTiles } from '../lodge-tiles';

export default async function Routers() {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  return (
    <>
      <h1>Routers</h1>
      <p className="muted">Each lodge router reports here about once a minute. Tap a lodge to see who is connected, look up a code, top up or make codes.</p>
      <LodgeTiles detail />
    </>
  );
}
