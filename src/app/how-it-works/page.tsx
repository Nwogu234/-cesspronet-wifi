import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactLinks } from '../contact-links';

export const metadata: Metadata = { title: 'How it works · Cesspro Networks WiFi' };

export default function HowItWorks() {
  return (
    <div className="guide">
      <section className="hero">
        <img className="mark" src="/logo-white.png" alt="" />
        <p className="eyebrow">Cesspro Networks WiFi</p>
        <h1>Online in four steps.</h1>
        <p className="lead">Buy WiFi from your phone. No queue, no cash.</p>
        <div className="actions noprint"><Link className="btn" href="/wifi">Buy a plan</Link></div>
      </section>

      <h2>How to get online</h2>
      <ol className="steps">
        <li><strong>Join the WiFi</strong><span>A login page opens by itself.</span></li>
        <li><strong>Tap Buy a WiFi plan</strong><span>Create your account. It takes 20 seconds.</span></li>
        <li><strong>Pick a plan and pay</strong><span>Pay by card, transfer or USSD.</span></li>
        <li><strong>Connect</strong><span>Your code appears at once. Tap Connect now.</span></li>
      </ol>

      <h2>Good to know</h2>
      <div className="grid">
        <div className="card"><h3>Your code is saved</h3><p className="muted">Lost it? Open <Link href="/my-plan">My WiFi</Link>.</p></div>
        <div className="card"><h3>One lodge, one code</h3><p className="muted">A code works only at the lodge you bought it for.</p></div>
        <div className="card"><h3>Devices</h3><p className="muted">A one-device plan will not work on a second phone.</p></div>
        <div className="card"><h3>Easy log in</h3><p className="muted">Log in with your email or phone number.</p></div>
      </div>

      <h2>Questions</h2>
      <div className="card">
        <h3>I already have a code. Do I need this?</h3>
        <p>No. Type it on the WiFi login page, as always.</p>
      </div>
      <div className="card">
        <h3>I paid but I do not see a code.</h3>
        <p>Do not pay again. Your code will appear in <Link href="/my-plan">My WiFi</Link>. Transfers can take a few minutes.</p>
      </div>
      <div className="card">
        <h3>My code does not work.</h3>
        <p>Check each letter and number, and that you are at the right lodge.</p>
      </div>
      <div className="card">
        <h3>Is my payment safe?</h3>
        <p>Yes. Paystack handles it. We never see your card details.</p>
      </div>
      <div className="card">
        <h3>Need help?</h3>
        <ContactLinks subject="WiFi help" />
      </div>
    </div>
  );
}
