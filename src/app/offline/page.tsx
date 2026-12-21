export const metadata = { title: 'Offline · Cesspro Networks', robots: { index: false } };
export const dynamic = 'force-static';

export default function Offline() {
  return (
    <div className="card narrow" style={{ textAlign: 'center' }}>
      <h1>You are offline.</h1>
      <p className="muted">Join the Cesspro Networks WiFi at your lodge, or turn on mobile data, then try again. Buying a plan works on the lodge WiFi even before you log in.</p>
      <p><a className="btn" href="/wifi">Try again</a></p>
    </div>
  );
}
