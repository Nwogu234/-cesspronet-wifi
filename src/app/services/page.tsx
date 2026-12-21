import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Cesspro Networks · Internet, networks, CCTV and solar',
  description: 'Internet installation, networking, router programming, CCTV and solar for hotels, lodges, homes and businesses in Nigeria. Quality materials sourced from China.',
};

// Contact buttons appear only once these are set in the site's environment.
// Nothing is shown until Cesspro gives the real details.
function contact() {
  const wa = (process.env.SALES_WHATSAPP ?? '').replace(/\D/g, '');
  const phone = (process.env.SALES_PHONE ?? '').trim();
  const email = (process.env.SALES_EMAIL ?? '').trim();
  return { wa, phone, email, any: Boolean(wa || phone || email) };
}

const I = {
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" /></>,
  network: <><rect x="9" y="2.5" width="6" height="5" rx="1.2" /><rect x="2.5" y="16.5" width="6" height="5" rx="1.2" /><rect x="15.5" y="16.5" width="6" height="5" rx="1.2" /><path d="M12 7.5V12M5.5 16.5V12h13v4.5" /></>,
  router: <><rect x="2.5" y="13" width="19" height="7" rx="2" /><path d="M7 13 5 6M17 13l2-7M6.5 16.5h.01M10 16.5h.01" /><path d="M9.2 7.6a4 4 0 0 1 5.6 0M7.3 5.5a6.8 6.8 0 0 1 9.4 0" /></>,
  cctv: <><path d="M3 7.5 15.5 4l2 6.5L5 14z" /><path d="m17.5 8 3-1 1 3.5-3 1M8.5 13.2 9.5 17H4v4" /></>,
  sun: <><path d="M3 20h18M4.5 20l2-8h11l2 8M9 12l-.7 8M15 12l.7 8M5.6 16h12.8" /><circle cx="12" cy="5.5" r="2.2" /><path d="M12 1.2v.8M16.3 3.2l-.6.6M7.7 3.2l.6.6M17.6 6.3h-.8M7.2 6.3h-.8" /></>,
  ship: <><path d="M3 15.5h18l-2.5 4.5h-13z" /><path d="M5.5 15.5V11h13v4.5M9 11V7h6v4M12 7V3.5" /></>,
};

function Icon({ d }: { d: React.ReactNode }) {
  return (
    <svg className="svc-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
  );
}

const SERVICES = [
  { icon: I.globe, name: 'Internet connection', line: 'We bring fast internet to your building and set it up end to end, so guests, staff and family get online.', tags: ['Hotels and lodges', 'Homes', 'Offices'] },
  { icon: I.network, name: 'Network installation', line: 'Cabling, switches and WiFi access points laid out properly, with strong signal in every room.', tags: ['Structured cabling', 'WiFi coverage', 'Hotspots'] },
  { icon: I.router, name: 'Router management', line: 'We program, secure and look after your routers: guest logins, speed limits, user codes and updates.', tags: ['Router programming', 'Hotspot setup', 'Ongoing care'] },
  { icon: I.cctv, name: 'CCTV installation', line: 'Cameras placed where they matter, recording reliably, and viewable from your phone.', tags: ['Indoor and outdoor', 'Recording', 'Phone viewing'] },
  { icon: I.sun, name: 'Solar installation', line: 'Panels, inverters and batteries sized for your load, so your power and your internet stay on.', tags: ['Homes', 'Businesses', 'Backup power'] },
  { icon: I.ship, name: 'Materials sourcing', line: 'Quality solar and networking materials sourced from China, through trusted suppliers in Lagos.', tags: ['Solar materials', 'Networking gear', 'Lagos suppliers'] },
];

export default function Services() {
  const c = contact();
  return (
    <div className="svc">
      <section className="hero svc-hero">
        <img className="mark" src="/logo-white.png" alt="" />
        <p className="eyebrow">Cesspro Networks</p>
        <h1>Connected. Secured.<br />Powered.</h1>
        <p className="lead">Internet, networks, CCTV and solar for hotels, lodges, homes and businesses. Installed properly, and looked after.</p>
        <div className="actions">
          <a className="btn" href="#quote">Get a quote</a>
          <a className="btn alt" href="#services">See what we do</a>
        </div>
      </section>

      <section id="services">
        <p className="eyebrow svc-eyebrow">What we do</p>
        <h2 className="svc-h">Everything your building needs<br />to stay online.</h2>
        <div className="svc-grid">
          {SERVICES.map((s) => (
            <article key={s.name} className="card svc-card">
              <Icon d={s.icon} />
              <h3>{s.name}</h3>
              <p>{s.line}</p>
              <ul className="chips">{s.tags.map((t) => <li key={t}>{t}</li>)}</ul>
            </article>
          ))}
        </div>
      </section>

      <section className="svc-band">
        <div>
          <p className="eyebrow">For hotels and lodges</p>
          <h2>One team for the whole job.</h2>
          <p>Internet, WiFi, cameras and backup power usually mean four different contractors. We do all of it, so it is planned together, works together, and there is one number to call.</p>
          <p>We already run paid guest WiFi at lodges, with plans guests buy from their phones. <Link href="/">See our WiFi</Link></p>
        </div>
        <ul className="svc-list">
          <li><span>Guest WiFi</span>with login codes and paid plans</li>
          <li><span>Staff network</span>kept apart from guests</li>
          <li><span>CCTV</span>on the same network, viewable anywhere</li>
          <li><span>Solar backup</span>so the WiFi stays on when power goes</li>
        </ul>
      </section>

      <section className="hero svc-source">
        <p className="eyebrow">Sourcing</p>
        <h2>Quality materials.<br />From China to Lagos.</h2>
        <p className="lead">We procure solar and networking materials from China, with trusted suppliers in Lagos, Nigeria. Buy them for your own project, or let us install them for you.</p>
        <div className="svc-pills">
          <span>Solar panels</span><span>Inverters</span><span>Batteries</span><span>Routers</span><span>Access points</span><span>Cables</span><span>CCTV cameras</span>
        </div>
      </section>

      <section>
        <p className="eyebrow svc-eyebrow">How we work</p>
        <h2 className="svc-h">From first visit to fully running.</h2>
        <ol className="steps">
          <li><strong>Site survey</strong><span>We visit, look at the building, and listen to what you need.</span></li>
          <li><strong>Plan and quote</strong><span>A clear plan and a clear price, with materials listed.</span></li>
          <li><strong>Install</strong><span>Neat, tested installation by our own team.</span></li>
          <li><strong>Support</strong><span>We stay on call to manage, fix and upgrade as you grow.</span></li>
        </ol>
      </section>

      <section id="quote" className="card svc-quote">
        <h2>Tell us about your project.</h2>
        <p className="muted">Hotel, lodge, home or office. Internet, CCTV, solar or materials. We will come back with a plan and a price.</p>
        {c.any ? (
          <div className="actions">
            {c.wa && <a className="btn" href={`https://wa.me/${c.wa}?text=${encodeURIComponent('Hello Cesspro Networks, I would like a quote for ')}`}>Chat on WhatsApp</a>}
            {c.phone && <a className="btn alt" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>Call {c.phone}</a>}
            {c.email && <a className="btn alt" href={`mailto:${c.email}?subject=${encodeURIComponent('Quote request')}`}>Email us</a>}
          </div>
        ) : (
          <p className="note">Contact details are coming soon.</p>
        )}
      </section>
    </div>
  );
}
