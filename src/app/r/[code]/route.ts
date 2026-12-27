import { NextResponse, type NextRequest } from 'next/server';
import { cleanCode, LEAD_DAYS, REF_COOKIE } from '@/lib/ambassadors';
import { siteUrl } from '@/lib/paystack';

// auth: public. An ambassador's share link. Only remembers the code (letters and digits) for the quote form;
// the code is checked against active ambassadors when a quote request is sent, never trusted here.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const code = cleanCode((await params).code);
  const res = NextResponse.redirect(new URL('/#quote', siteUrl()), 303);
  if (code.length >= 4) {
    res.cookies.set(REF_COOKIE, code, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: LEAD_DAYS * 86400, secure: siteUrl().startsWith('https://') });
  }
  return res;
}
