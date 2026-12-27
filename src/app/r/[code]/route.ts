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
  return NextResponse.redirect(`https://wa.me/${salesWhatsApp()}?text=${encodeURIComponent(whatsAppMessage(valid ? code : null))}`, 303);
}
