import type { Metadata } from 'next';
import './_home/services.css';
import { SERVICE_OPTIONS } from '@/lib/services';
import { cookies } from 'next/headers';
import { requestQuote } from './_home/actions';
import { cleanCode, REF_COOKIE } from '@/lib/ambassadors';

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

// Photos in public/services are stock photos (Unsplash licence, one from the
// old Cesspro site via Pexels). Swap in photos of real Cesspro jobs when we have them.
const SERVICES = [
  { img: 'internet', kicker: 'Internet', name: 'Fast internet, installed end to end.', line: 'We bring a strong connection to your building and set it up for guests, staff and family.' },
  { img: 'network', kicker: 'Networking', name: 'Cabled right. Signal in every room.', line: 'Structured cabling, switches and WiFi access points, planned around your building.' },
  { img: 'router', kicker: 'Router management', name: 'Programmed, secured, looked after.', line: 'Guest logins, speed limits, user codes, updates. We run your routers so you do not have to.' },
  { img: 'cctv', kicker: 'CCTV', name: 'Eyes on what matters.', line: 'Cameras placed with care, recording reliably, and viewable from your phone anywhere.' },
  { img: 'solar', kicker: 'Solar', name: 'Power that stays on.', line: 'Panels, inverters and batteries sized for your load, so lights and internet keep running.' },
  { img: 'home', kicker: 'Homes and offices', name: 'The same care, at any size.', line: 'From a single flat to a full office floor, we plan it, install it and support it.' },
];

export default async function Services({ searchParams }: { searchParams: Promise<{ sent?: string; e?: string }> }) {
  const sp = await searchParams;
  const c = contact();
  const ref = cleanCode((await cookies()).get(REF_COOKIE)?.value);
  return (
    <div className="svc">
      {/* 1. Hero */}
      <section className="s-hero">
        <img src="/services/hero.jpg" alt="A technician at work on an electrical installation" className="bg" />
        <div className="shade" />
        <div className="in">
          <h1>Connected.<br />Secured.<br />Powered.</h1>
          <p>Internet, networks, CCTV and solar for hotels, lodges, homes and businesses across Nigeria. Installed properly, and looked after.</p>
          <div className="cta">
            <a className="btn" href="#quote">Get a quote</a>
            <a className="btn ghost" href="#services">Explore services</a>
          </div>
        </div>
      </section>

      {/* 2. Statement */}
      <section className="s-statement">
        <p>One team for your internet, your network, your cameras and your power. <span>Planned together. Installed together. Supported by people you can call.</span></p>
      </section>

      {/* 3. Services, photo tiles */}
      <section id="services" className="s-wrap">
        <div className="s-grid">
          {SERVICES.map((s, i) => (
            <article key={s.img} className={`s-tile${i < 2 ? ' big' : i === SERVICES.length - 1 ? ' wide' : ''}`}>
              <img src={`/services/${s.img}.jpg`} alt="" loading={i < 2 ? 'eager' : 'lazy'} />
              <div className="txt">
                <p className="k">{s.kicker}</p>
                <h3>{s.name}</h3>
                <p>{s.line}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 4. Hotels and lodges */}
      <section id="hotels" className="s-band">
        <img src="/services/hotel.jpg" alt="A hotel pool at dusk" className="bg" loading="lazy" />
        <div className="shade side" />
        <div className="in">
          <p className="k">For hotels and lodges</p>
          <h2>Your guests expect WiFi that just works.</h2>
          <p>We install the internet, the guest WiFi, the staff network, the cameras and the solar backup, so it all works together. We already run paid guest WiFi at lodges today, with plans guests buy from their phones.</p>
          <ul>
            <li><b>Guest WiFi</b>with login codes and paid plans</li>
            <li><b>Staff network</b>kept apart from guests</li>
            <li><b>CCTV</b>on the same network, on your phone</li>
            <li><b>Solar backup</b>so WiFi stays on when power goes</li>
          </ul>
        </div>
      </section>

      {/* 5. People */}
      <section className="s-wrap s-people">
        <p className="k c">Made for the people who use it</p>
        <h2 className="c">Lectures streamed. Calls that do not drop.<br />Cameras checked from anywhere.</h2>
        <div className="s-trio">
          <figure><img src="/services/student.jpg" alt="A smiling young man" loading="lazy" /><figcaption><b>Students</b>Fast, affordable WiFi where they live and study.</figcaption></figure>
          <figure><img src="/services/evening.jpg" alt="A woman relaxing on a balcony at dusk" loading="lazy" /><figcaption><b>Guests and families</b>Online the moment they arrive, all evening long.</figcaption></figure>
          <figure><img src="/services/office.jpg" alt="Two colleagues working together at a computer" loading="lazy" /><figcaption><b>Businesses</b>A network the whole team can rely on, every day.</figcaption></figure>
        </div>
      </section>

      {/* 6. Sourcing */}
      <section id="sourcing" className="s-split">
        <div className="pic"><img src="/services/sourcing.jpg" alt="Rooftop solar panels at sunset" loading="lazy" /></div>
        <div className="body">
          <p className="k">Sourcing</p>
          <h2>Quality materials.<br />From China to Lagos.</h2>
          <p>We procure solar and networking materials from China, through trusted suppliers in Lagos, Nigeria. Buy them for your own project, or let us install them for you.</p>
          <div className="pills"><span>Solar panels</span><span>Inverters</span><span>Batteries</span><span>Routers</span><span>Access points</span><span>Cables</span><span>CCTV cameras</span></div>
        </div>
      </section>

      {/* 7. How we work */}
      <section id="how" className="s-wrap s-how">
        <div className="pic"><img src="/services/team.jpg" alt="A team planning a project around a table" loading="lazy" /></div>
        <div>
          <p className="k">How we work</p>
          <h2>From first visit to fully running.</h2>
          <ol>
            <li><b>Site survey</b>We visit, walk the building, and listen to what you need.</li>
            <li><b>Plan and quote</b>A clear plan and a clear price, with every material listed.</li>
            <li><b>Install</b>Neat, tested work, finished on the agreed day.</li>
            <li><b>Support</b>We stay on call to manage, fix and upgrade as you grow.</li>
          </ol>
        </div>
      </section>

      {/* 8. Quote */}
      <section id="quote" className="s-band s-quote">
        <img src="/services/handshake.jpg" alt="" className="bg" loading="lazy" />
        <div className="shade" />
        <div className="in c">
          <h2>Tell us about your project.</h2>
          <p>Hotel, lodge, home or office. Internet, CCTV, solar or materials. Leave your details and we will call you with a plan and a price.</p>
          {sp.sent ? (
            <div className="q-done">
              <b>Thank you. We have your request.</b>
              We will call you on the number you gave us to talk about your project.
            </div>
          ) : (
            <form action={requestQuote} className="q-form">
              {sp.e && <p className="q-err">{sp.e}</p>}
              <div className="q-row">
                <input name="name" required placeholder="Your name" autoComplete="name" />
                <input name="phone" required placeholder="Phone number" inputMode="tel" autoComplete="tel" />
              </div>
              <div className="q-row">
                <input name="email" type="email" placeholder="Email (optional)" autoComplete="email" />
                <input name="organisation" placeholder="Hotel, lodge or business (optional)" />
              </div>
              <input name="location" placeholder="Where is the project? Area and city" />
              <fieldset>
                <legend>What do you need?</legend>
                {SERVICE_OPTIONS.map((o) => <label key={o}><input type="checkbox" name="services" value={o} /><span>{o}</span></label>)}
              </fieldset>
              <textarea name="message" placeholder="Tell us a little about the building and what you want done" />
              <input name="ref" defaultValue={ref} placeholder="Ambassador code, if someone sent you (optional)" autoCapitalize="characters" maxLength={12} aria-label="Ambassador code (optional)" />
              <input name="website" tabIndex={-1} autoComplete="off" className="q-hp" aria-hidden="true" />
              <button>Request a quote</button>
            </form>
          )}
          {c.any && (
            <div className="cta">
              {c.wa && <a className="btn ghost" href={`https://wa.me/${c.wa}?text=${encodeURIComponent('Hello Cesspro Networks, I would like a quote for ')}`}>Chat on WhatsApp</a>}
              {c.phone && <a className="btn ghost" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>Call {c.phone}</a>}
              {c.email && <a className="btn ghost" href={`mailto:${c.email}?subject=${encodeURIComponent('Quote request')}`}>Email us</a>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
