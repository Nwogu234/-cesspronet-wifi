import type { Metadata } from 'next';
import Link from 'next/link';
import { contactDetails, prettyPhone } from '@/lib/contact';

export const metadata: Metadata = { title: 'Privacy · Cesspro Networks' };

// Keep this page true to what the site really does. If a feature starts keeping something new about people, add it here.
export default function Privacy() {
  const c = contactDetails();
  return (
    <div className="card privacy">
      <h1>Privacy notice</h1>
      <p className="muted">Last updated 27 December 2026.</p>
      <p>Cesspro Networks runs this site. This page says what we keep about you, why, and what you can ask us to do.</p>

      <h2>What we keep</h2>
      <ul>
        <li><strong>Your account:</strong> name, email, phone number (if you give it) and your password, stored scrambled so nobody can read it.</li>
        <li><strong>Your plans:</strong> what you bought, when, the price, and the WiFi code you got.</li>
        <li><strong>Your lodge:</strong> the lodge you chose. It is saved in your browser and, once you have an account, on your account.</li>
        <li><strong>WiFi use:</strong> the lodge router reports how much time and data each code has used, and the devices online on it right now (device ID and local address). We keep the totals per code. The list of devices online is replaced each time.</li>
        <li><strong>CessPoints:</strong> the points you earn and spend.</li>
        <li><strong>Ambassadors:</strong> your ambassador code, how many times your link was opened each day (a count only), the people and jobs you brought, your commission, and the bank details you give us to pay you.</li>
        <li><strong>Quote requests:</strong> the name, phone, email, place and message you send us.</li>
        <li><strong>Public posts:</strong> if you asked in public online for a service we offer, we may keep your name or handle, place, post and its link so we can reply once. If nothing comes of it, we close it within 30 days of our last step and delete it 90 days after that.</li>
        <li><strong>Notifications:</strong> if you say yes, a browser address we use to send them.</li>
        <li><strong>Sign-in safety:</strong> each sign-in try (the email or phone typed, or the address a router joins from), to stop password guessing. Deleted after a day.</li>
      </ul>

      <h2>Payments</h2>
      <p>Paystack takes your payment. We never see your card or bank login details. Paystack tells us whether the payment worked and how you paid (card, transfer or USSD).</p>

      <h2>Why we keep it</h2>
      <ul>
        <li>To sell you WiFi and give you your codes.</li>
        <li>To show your plan, usage and points.</li>
        <li>To send emails and notices about your plan, the WiFi, and offers.</li>
        <li>To pay ambassadors.</li>
        <li>To help you when something goes wrong, and to stop fraud.</li>
      </ul>
      <p>You can turn off plan emails and offer emails on your <Link href="/profile">Profile</Link>.</p>

      <h2>Who sees it</h2>
      <p>Only our team (including AI assistants that help us run the site), and the services we use to run the site: hosting (Vercel), database (Neon), email (Resend), payments (Paystack), our router server (Oracle Cloud, UK), which carries router reports, and Cloudflare, which carries our web address and router pages. Some of these keep data outside Nigeria. Full bank details are seen only by the owners who pay commissions. We never sell your details.</p>

      <h2>Cookies</h2>
      <p>We use a few small cookies to keep you signed in, remember your lodge, and note which ambassador sent you. No advert cookies.</p>

      <h2>Your rights</h2>
      <p>Under the Nigeria Data Protection Act 2023 you can ask for a copy of your details, ask us to fix them, ask us to delete your account, or withdraw your consent. </p>
      <p>We keep your account until you ask us to delete it. We keep order and payment records for our accounts.</p>

      <h2>Contact</h2>
      <p>
        {c.email && <>Email <a href={`mailto:${c.email}`}>{c.email}</a></>}
        {c.phones.length > 0 && <>{c.email ? ' or call ' : 'Call '}{c.phones.map(prettyPhone).join(' or ')}</>}.
        {' '}You can also use the <Link href="/help">Help page</Link>.
      </p>
    </div>
  );
}
