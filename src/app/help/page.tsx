import { hotspotLoginUrl } from '@/lib/format';
export default function Help() {
  const wa = (process.env.SUPPORT_WHATSAPP ?? '').replace(/\D/g, '');
  return (
    <>
      <h1>Help</h1>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>How to connect</h2>
        <ol>
          <li>Join the Cesspro Networks WiFi at your lodge.</li>
          <li>A login page opens by itself. If it does not, open your browser and try any website.</li>
          <li>Type your code exactly as shown. Capital and small letters matter.</li>
        </ol>
        <h2 id="have-code">I already have a code</h2>
        <p>You do not need this site. Join the Cesspro Networks WiFi at your lodge and type your code on the login page that opens, the same as always.</p>
        <p><a className="btn alt" href={hotspotLoginUrl()}>Open the WiFi login page</a></p>
        <h2>My code does not work</h2>
        <ul>
          <li>Check you are at the right lodge. A code only works at the lodge it was bought for.</li>
          <li>Check each letter. O and 0, and I, l and 1, are easy to mix up.</li>
          <li>If your plan allows one device, the code will not work on a second phone.</li>
        </ul>
        <h2>I paid but did not get a code</h2>
        <p>Do not pay again. Open <a href="/my-plan">My plan</a>. Your code appears there as soon as the payment is confirmed. Bank transfers can take a few minutes.</p>
        <h2>Contact us</h2>
        {wa ? <p><a className="btn" href={`https://wa.me/${wa}`}>Message us on WhatsApp</a></p> : <p>Ask at the lodge front desk.</p>}
      </div>
    </>
  );
}
