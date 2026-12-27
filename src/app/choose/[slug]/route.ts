// auth: none (public by design): it only remembers which lodge the guest picked (a lodge slug in a cookie) and opens My WiFi.
import { NextResponse, type NextRequest } from 'next/server';
import { one } from '@/lib/db';
import { siteUrl } from '@/lib/paystack';
import { LODGE_COOKIE, LODGE_COOKIE_DAYS } from '@/lib/lodge-choice';

// Picking a lodge (CLEMENCE, 27 Dec): save it on the phone and land on My WiFi for that lodge.
// The main lodge on the account is set by My WiFi itself (a POST), never by this GET.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug.replace(/[^a-z0-9-]/g, '').slice(0, 80);
  const lodge = slug ? await one<{ slug: string }>('select slug from lodges where slug = $1 and active', [slug]) : null;
  const res = NextResponse.redirect(`${siteUrl()}${lodge ? '/my-plan' : '/wifi?choose=1'}`);
  if (lodge) res.cookies.set(LODGE_COOKIE, lodge.slug, { path: '/', maxAge: LODGE_COOKIE_DAYS * 86400, sameSite: 'lax' });
  return res;
}
