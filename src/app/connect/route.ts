// auth: none (public by design): the router login page links here; it only picks a lodge and sets a lodge cookie.
import { NextResponse, type NextRequest } from 'next/server';
import { one } from '@/lib/db';
import { siteUrl } from '@/lib/paystack';
import { LODGE_COOKIE, LODGE_COOKIE_DAYS } from '@/lib/lodge-choice';

// The router's login page links here: /connect?router=$(identity)
// We work out the lodge from the router name and remember it.
export async function GET(req: NextRequest) {
  const router = (req.nextUrl.searchParams.get('router') ?? '').trim();
  const lodge = router
    ? await one<{ slug: string }>(
        'select slug from lodges where active and (lower(router_identity) = lower($1) or slug = lower($1) or lower(name) = lower($1))', [router])
    : null;
  const res = NextResponse.redirect(`${siteUrl()}${lodge ? `/l/${lodge.slug}` : '/wifi?choose=1'}`);
  if (lodge) res.cookies.set(LODGE_COOKIE, lodge.slug, { path: '/', maxAge: LODGE_COOKIE_DAYS * 86400, sameSite: 'lax' });
  return res;
}
