import { hotspotLoginUrl } from '@/lib/format';
import { ContactLinks } from '../contact-links';
export default function Help() {
  return (
    <>
      <h1>Help</h1>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>How to connect</h2>
        <ol>
          <li>Join the Cesspro Networks WiFi at your lodge.</li>
          <li>A login page opens. If not, open any website.</li>
          <li>Type your code exactly as shown.</li>
        </ol>
        <h2 id="have-code">I already have a code</h2>
        <p>Join the WiFi and type it on the login page, as always.</p>
        <p><a className="btn alt" href={hotspotLoginUrl()}>Open the WiFi login page</a></p>
        <h2>My code does not work</h2>
        <ul>
          <li>A code only works at the lodge it was bought for.</li>
          <li>Check each letter and number.</li>
          <li>A one-device plan will not work on a second phone.</li>
        </ul>
        <h2>I paid but did not get a code</h2>
        <p>Do not pay again. Your code will appear in <a href="/my-plan">My WiFi</a>. Transfers can take a few minutes.</p>
        <h2>Contact us</h2>
        <p>Tell us your lodge and your payment reference.</p>
        <ContactLinks subject="WiFi help" />
      </div>
    </>
  );
}
