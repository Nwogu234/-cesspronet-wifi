import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';

export const metadata: Metadata = { title: 'Team guide · Cesspro Networks WiFi', robots: { index: false, follow: false } };

/** For the team only: anyone not signed in to admin is sent to the admin login. It used to be a public page at /guide/team. */
export default async function TeamGuide() {
  await requireAdmin();
  return (
    <div className="guide">
      <section className="hero">
        <img className="mark" src="/logo-white.png" alt="" />
        <p className="eyebrow">Team guide</p>
        <h1>How the WiFi shop works.</h1>
        <p className="lead">For the people who run it. The customer side, the admin side, and the one-time router setup.</p>
        <div className="toc noprint">
          <a href="#big-picture">Big picture</a><a href="#customer">Customer side</a><a href="#admin">Admin side</a>
          <a href="#setup">Router setup</a><a href="#paystack">Paystack</a><a href="#limits">Limits today</a>
        </div>
      </section>

      <h2 id="big-picture">The big picture</h2>
      <div className="card">
        <p><strong>The MikroTik routers still run the WiFi.</strong> They show the login page, check each code, and count time and data, exactly as today. Nothing about that changes.</p>
        <p><strong>This site is only the shop.</strong> It sells codes that already exist on a lodge&apos;s router. You make codes the usual way, upload them here, and the site sells each one once.</p>
        <p>Selling by hand still works alongside it. If the site is ever down, nothing at the lodges breaks.</p>
      </div>

      <h2 id="customer">The customer side</h2>
      <ol className="steps">
        <li><strong>Joins the WiFi</strong><span>The router login page opens, as it does now.</span></li>
        <li><strong>Has a code</strong><span>Types it in and is online. Same as today.</span></li>
        <li><strong>No code</strong><span>Taps Buy a WiFi plan. The shop opens free, they register, pick a plan and pay with Paystack.</span></li>
        <li><strong>Gets the code</strong><span>It shows on screen and is saved under My plan. Connect now takes them back to the login page.</span></li>
      </ol>
      <p className="muted">The page customers see is <Link href="/how-it-works">How it works</Link>. Share that link with guests.</p>

      <h2 id="admin">The admin side</h2>
      <p className="muted">Log in at <Link href="/admin">/admin</Link>. A Lord admin can do everything, including giving other people admin access on the Team page. Admins can do everything except manage the team, add or remove lodges and mark refunds.</p>
      <p className="muted"><strong>Two-step login.</strong> Lord admins must use an authenticator app: after the password, admin asks for a 6-digit code.
        Admins can turn it on too (Settings, Two-step login). Keep the 10 recovery codes somewhere private; each one works once if the phone is lost.
        If someone loses both, another Lord admin presses Reset two-step login on the Team page. If no other Lord admin can, the site owner sets
        TOTP_RESET_EMAIL to that person&apos;s email in Vercel and redeploys; it resets that one login once. Delete the setting straight after.</p>
      <div className="card">
        <h3>1. Lodges</h3>
        <p>One lodge is one router. Add a lodge, rename it, switch it off, or delete it. A lodge with sales can only be switched off, so its history is kept.</p>
        <p>Two router details live here: the <strong>router name</strong> (so the Buy button knows which lodge the guest is at) and the <strong>router login page address</strong> (so Connect now works).</p>
      </div>
      <div className="card">
        <h3>2. Plans</h3>
        <p>Each lodge has its own plans and prices. Set the name, price, how long it lasts (hours, days, weeks or months), data, speed and devices.</p>
        <p><strong>The plan name must match the profile name on the router</strong>, for example <code>2days 4gb</code>, because uploads are matched by that name.</p>
        <p>To stop selling a plan, untick On sale. A plan with no sales can be deleted.</p>
      </div>
      <div className="card">
        <h3>3. Upload codes</h3>
        <p>Make codes on the router as usual. Then choose the lodge, plan and a batch name, and paste the codes, one per line. Or upload a CSV file.</p>
        <p>You get a report straight away: how many were accepted, and why any were rejected. A code that was already uploaded for that lodge is always rejected, so nothing is sold twice.</p>
        <p><strong>Only upload codes that have not been given to anyone.</strong></p>
      </div>
      <div className="card">
        <h3>4. Stock</h3>
        <p>Shows codes left for every lodge and plan, with a Low warning when a plan is running out. When a plan reaches zero the site shows Sold out and stops taking money for it.</p>
        <p>If a batch is no longer valid on the router, press Retire unused so those codes are never sold.</p>
      </div>
      <div className="card">
        <h3>5. Sales</h3>
        <p>Every order with customer, lodge, plan, code, amount and Paystack reference. Search by code, phone, name or reference. Totals per day and lodge for the last 7 days.</p>
        <p><strong>Refund needed</strong> means a customer paid but no code was left. Refund them in the Paystack dashboard, then mark it here.</p>
      </div>
      <div className="card">
        <h3>6. Codes to disable</h3>
        <p>When you revoke a code here, the site stops showing it as valid but <strong>cannot switch it off on the router yet</strong>. It goes on this list. Disable or remove it in the router&apos;s User Manager, then tick it done.</p>
      </div>
      <div className="card">
        <h3>8. Customers and forgotten passwords</h3>
        <p>Every customer signs up with an email; a phone number is optional. We email them a link to confirm the address.</p>
        <p><strong>Forgot your password?</strong> on the log in page emails them a reset link that works once, for 1 hour. A new password logs out every other phone on that account. <strong>Customers</strong> in the admin finds anyone by name, email or phone.</p>
      </div>
      <div className="card">
        <h3>7. Notices and alerts</h3>
        <p>Tell customers about <strong>maintenance</strong>, an <strong>outage</strong>, an <strong>offer</strong> or general news, for one lodge or all of them. Each notice can show as a banner on the WiFi pages between the times you choose, be sent to phones as a notification and by email (now or at a set time), or any mix. Press <strong>End now</strong> when the work is finished.</p>
        <p>Customers turn alerts on from their receipt or My plan. Customers who gave an email address get the same by email, with an unsubscribe link in every email. The site also sends <strong>plan reminders</strong> by itself: before a plan runs out, when it has ended, and buy-again reminders 2 days, 1 week and 2 weeks later (only to people who accepted offers). You can switch the reminders off on the same page.</p>
        <p>A notification reaches a phone only when it has internet. During an outage at a lodge, customers see it on mobile data. iPhones only get notifications if the customer adds the site to the home screen first; the site shows them how.</p>
      </div>

      <h2 id="setup">One-time router setup</h2>
      <p className="muted">Do one router at a time, smallest lodge first, at a quiet hour. Take a backup before any change.</p>
      <div className="card">
        <h3>A. Let guests reach the shop without a code (walled garden)</h3>
        <p>On each router, add the shop and Paystack to the hotspot walled garden. Replace the first line with the real shop address.</p>
        <pre><code>{`/ip hotspot walled-garden
add dst-host=cesspronet-wifi.vercel.app comment="wifi shop"
add dst-host=paystack.com comment=paystack
add dst-host=*.paystack.com comment=paystack
add dst-host=*.paystack.co comment=paystack`}</code></pre>
        <p>Then test from a phone that is <strong>not</strong> logged in: the shop must open, and a card, a bank transfer and a USSD payment must each go through. Card payments open the bank&apos;s own one-time-password page, so a few bank addresses may need adding after the first test.</p>
      </div>
      <div className="card">
        <h3>B. Add the Buy button to the router login page</h3>
        <p>In the router&apos;s hotspot <code>login.html</code>, add this link near the code box. The router fills in its own name.</p>
        <pre><code>{`<a href="https://cesspronet-wifi.vercel.app/connect?router=$(identity)">Buy a WiFi plan</a>`}</code></pre>
        <p>Make sure the router name in Admin, Lodges matches the router&apos;s identity exactly.</p>
      </div>
      <div className="card">
        <h3>C. Turn on Connect now</h3>
        <p>In Admin, Lodges, set the router login page address, for example <code>http://10.5.50.1/login</code>. After paying, the customer taps Connect now and the router login opens with the code filled in. Test this once per router. It needs the hotspot to accept login by link (HTTP PAP).</p>
      </div>

      <h2 id="paystack">Paystack</h2>
      <div className="card">
        <p>1. Open a Paystack business account for Cesspro Networks and complete verification, so live payments and payouts to the bank account are enabled.</p>
        <p>2. In Paystack, open Developers, API configuration, and switch to <strong>Test</strong>. Create a restricted key with Transactions set to read and write, and copy it. Copy the <strong>webhook signing secret</strong> too.</p>
        <p>3. In Vercel, project settings, Environment Variables, set <code>PAYSTACK_SECRET_KEY</code> to the key, <code>PAYSTACK_WEBHOOK_SECRET</code> to the signing secret, and <code>PAYMENT_MODE</code> to <code>paystack</code>. Redeploy.</p>
        <p>4. Back in Paystack, Developers, Webhooks, set the test webhook URL to <code>https://cesspronet-wifi.vercel.app/api/paystack/webhook</code>.</p>
        <p>5. Make a test purchase with a Paystack test card. When it works, repeat steps 2 to 4 on the <strong>Live</strong> tab with the live key and live signing secret.</p>
        <p className="muted">Never send a secret key by chat or email. Paste it straight into Vercel.</p>
      </div>
      <div className="card">
        <h3>Why a customer can never get a code without paying</h3>
        <p>The site does not trust the customer&apos;s browser. Before releasing a code, the server asks Paystack directly whether that payment succeeded and for the right amount. A screenshot or a faked success page gets nothing.</p>
      </div>

      <h2 id="limits">What is still manual today</h2>
      <div className="card">
        <p><strong>Making codes.</strong> Codes are still made on the router and uploaded here. Watch the Low warnings.</p>
        <p><strong>Disabling codes.</strong> Revoked codes must be switched off on the router by hand.</p>
        <p><strong>Balance.</strong> My plan shows what the customer bought, not how much time or data is left. The router keeps that count.</p>
        <p><strong>Refunds.</strong> Made in the Paystack dashboard.</p>
      </div>
      <div className="card">
        <h3>What comes next</h3>
        <p>The next stage connects the site to each router directly, through a private tunnel. Then a payment creates the code on the router by itself, revoking a code switches it off straight away, and customers see their real remaining time and data. No more uploads and no more running out.</p>
      </div>
    </div>
  );
}
