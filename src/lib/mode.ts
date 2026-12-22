import 'server-only';
import { cookies } from 'next/headers';
import { currentAdmin } from './auth';

const COOKIE = 'cw_test';

/**
 * Staff-only test mode. True only for a browser that is logged in as an admin AND has switched test mode on.
 * Guests can never be in test mode, so real sales carry on whatever staff are doing.
 */
export async function testMode(): Promise<boolean> {
  if ((await cookies()).get(COOKIE)?.value !== '1') return false;
  return (await currentAdmin()) !== null;
}

export async function setTestModeCookie(on: boolean) {
  const jar = await cookies();
  if (on) jar.set(COOKIE, '1', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 86400 });
  else jar.delete(COOKIE);
}

/** SQL literal for the current mode. Only ever 'true' or 'false'. */
export const modeSql = (test: boolean) => (test ? 'true' : 'false');
