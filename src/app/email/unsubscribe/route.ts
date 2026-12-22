// auth: signed unsubscribe token (readUnsubscribe); no token, no change.
import { NextResponse } from 'next/server';
import { readUnsubscribe } from '@/lib/email';
import { q } from '@/lib/db';

const page = (title: string, text: string) => new NextResponse(
  `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:480px;margin:60px auto;padding:0 20px;color:#1d1d1f">
<h1 style="font-size:24px">${title}</h1><p style="font-size:16px;line-height:1.5">${text}</p><p><a href="/my-plan" style="color:#0071e3">Go to My plan</a></p></body></html>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

async function apply(token: string | null) {
  const t = token ? await readUnsubscribe(token) : null;
  if (!t) return null;
  if (t.kind === 'promos') await q('update customers set email_promos = false where id = $1', [t.customerId]);
  else await q('update customers set email_alerts = false, email_promos = false where id = $1', [t.customerId]);
  return t.kind;
}

// GET from the link in the email; POST from mail apps' one-click unsubscribe button.
export async function GET(req: Request) {
  const kind = await apply(new URL(req.url).searchParams.get('t'));
  if (!kind) return page('Link not valid', 'This unsubscribe link is broken or too old. You can change email settings under My plan.');
  return page('You are unsubscribed', kind === 'promos'
    ? 'You will no longer get offers or buy-again emails. You will still get emails about your plans and WiFi maintenance.'
    : 'You will no longer get alert emails from Cesspro Networks.');
}
export async function POST(req: Request) {
  await apply(new URL(req.url).searchParams.get('t'));
  return new NextResponse(null, { status: 200 });
}
