// auth: none (public by design): only clears the caller's own customer cookie.
import { NextResponse } from 'next/server';
import { signOutCustomer } from '@/lib/auth';
import { siteUrl } from '@/lib/paystack';

export async function GET() {
  await signOutCustomer();
  return NextResponse.redirect(`${siteUrl()}/wifi`);
}
