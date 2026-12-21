import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'How it works · Cesspro Networks WiFi' };

export default function HowItWorks() {
  const wa = (process.env.SUPPORT_WHATSAPP ?? '').replace(/\D/g, '');
  return (
    <div className="guide">
      <section className="hero">
        <img className="mark" src="/logo-white.png" alt="" />
        <p className="eyebrow">Cesspro Networks WiFi</p>
        <h1>Online in four steps.</h1>
        <p className="lead">Buy your WiFi plan from your phone. No queue, no cash, no waiting for anyone.</p>
        <div className="actions noprint"><Link className="btn" href="/wifi">Buy a plan</Link></div>
      </section>

      <h2>How to get online</h2>
      <ol className="steps">
        <li><strong>Join the WiFi</strong><span>Connect to the Cesspro Networks WiFi at your lodge. A login page opens by itself.</span></li>
        <li><strong>Tap Buy a WiFi plan</strong><span>Our shop opens free of charge. Create your account with your name and phone number. It takes 20 seconds.</span></li>
        <li><strong>Pick a plan and pay</strong><span>Choose hours, days, weeks or a month. Pay safely with card, bank transfer or USSD through Paystack.</span></li>
        <li><strong>Connect</strong><span>Your WiFi code appears straight away. Tap Connect now, or type the code on the login page.</span></li>
      </ol>

      <h2>Good to know</h2>
      <div className="grid">
        <div className="card"><h3>Your code is saved</h3><p className="muted">Lost it? Log in and open <Link href="/my-plan">My plan</Link>. Every code and receipt you have bought is there.</p></div>
        <div className="card"><h3>One lodge, one code</h3><p className="muted">A code works only at the lodge you bought it for. Check the lodge name before you pay.</p></div>
        <div className="card"><h3>Devices</h3><p className="muted">Each plan shows how many phones or laptops can use it. A one-device plan will not work on a second phone.</p></div>
        <div className="card"><h3>Easy log in</h3><p className="muted">Next time, log in with your phone number or your email, whichever you remember.</p></div>
      </div>

      <h2>Questions</h2>
      <div className="card">
        <h3>I already have a code. Do I need this?</h3>
        <p>No. Join the WiFi and type your code on the login page, the same as always.</p>
      </div>
      <div className="card">
        <h3>I paid but I do not see a code.</h3>
        <p>Do not pay again. Open <Link href="/my-plan">My plan</Link>. Bank transfers can take a few minutes to confirm, and your code appears there as soon as they do.</p>
      </div>
      <div className="card">
        <h3>My code does not work.</h3>
        <p>Type it exactly as shown. Capital and small letters matter, and O and 0, or l and 1, are easy to mix up. Check you are at the right lodge.</p>
      </div>
      <div className="card">
        <h3>Is my payment safe?</h3>
        <p>Yes. Paystack handles the payment. We never see or keep your card details.</p>
      </div>
      <div className="card">
        <h3>Need help?</h3>
        {wa ? <p><a href={`https://wa.me/${wa}`}>Message us on WhatsApp</a>, or ask at the front desk.</p> : <p>Ask at the lodge front desk, or see the <Link href="/help">Help page</Link>.</p>}
      </div>
    </div>
  );
}
