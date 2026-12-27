import { NextResponse, type NextRequest } from 'next/server';
import { cleanCode, countClick, LEAD_DAYS, REF_COOKIE, salesWhatsApp, whatsAppMessage } from '@/lib/ambassadors';
import { siteUrl } from '@/lib/paystack';

// auth: public. An ambassador's share link. Counts the opening for that ambassador (a daily count, nothing about
// the visitor), then opens Cesspro's WhatsApp with a ready message that carries the code. ?to=form opens the
// quote form instead, with the code remembered (letters and digits only, re-checked when the form is sent).
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const code = cleanCode((await params).code);
  const valid = code.length >= 4 && (await countClick(code).catch(() => false));
  if (req.nextUrl.searchParams.get('to') === 'form') {
    const res = NextResponse.redirect(new URL('/#quote', siteUrl()), 303);
    if (valid) res.cookies.set(REF_COOKIE, code, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: LEAD_DAYS * 86400, secure: siteUrl().startsWith('https://') });
    return res;
  }
  const phone = salesWhatsApp();
  const text = encodeURIComponent(whatsAppMessage(valid ? code : null));
  const web = `https://wa.me/${phone}?text=${text}`;
  const ua = req.headers.get('user-agent') ?? '';
  const android = /Android/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua));
  // Phones. A redirect to wa.me lands on WhatsApp's own web page ("download") instead of the app when the link is
  // opened in a browser or inside another app, so open the installed app directly:
  // - Android: an intent link opens WhatsApp (or WhatsApp Business); if neither is installed, Chrome goes to wa.me.
  // - iPhone: the whatsapp:// link opens the app (Safari may ask "Open in WhatsApp?" once).
  // - Computer: nothing opens by itself (Safari shows an error for an app that isn't installed). Two buttons:
  //   the WhatsApp desktop app (whatsapp://) or WhatsApp Web, both with the message ready.
  // The button is for in-app browsers that only open apps on a tap; the web link is for phones without the app.
  const desktop = !android && !ios;
  const app = android
    ? `intent://send?phone=${phone}&text=${text}#Intent;scheme=whatsapp;S.browser_fallback_url=${encodeURIComponent(web)};end`
    : `whatsapp://send?phone=${phone}&text=${text}`;
  const webLink = desktop ? `https://web.whatsapp.com/send?phone=${phone}&text=${text}` : web;
  const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Opening WhatsApp…</title>
<style>body{font:16px/1.4 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f4f6fb;color:#111}
main{text-align:center;padding:24px}a.btn{display:inline-block;min-width:220px;background:#25d366;color:#fff;font-weight:700;padding:14px 26px;border-radius:12px;text-decoration:none;font-size:1.1rem}
p{margin:14px 0;color:#555}a.btn.alt{background:#fff;color:#128c7e;border:2px solid #25d366}small a{color:#555}</style></head>
<body><main><p>${desktop ? 'Chat with Cesspro on WhatsApp' : 'Opening WhatsApp to chat with Cesspro…'}</p>
<a class="btn" id="open" href="${attr(app)}">${desktop ? 'Open WhatsApp app' : 'Open WhatsApp'}</a>
${desktop ? `<p><a class="btn alt" href="${attr(webLink)}" target="_blank" rel="noopener">Use WhatsApp Web</a></p>` : `<p><small>No WhatsApp app? <a href="${attr(webLink)}">Chat on the web</a></small></p>`}</main>
${desktop ? '' : `<script>window.location.href=${JSON.stringify(app)};</script>`}</body></html>`;
  return new NextResponse(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}
