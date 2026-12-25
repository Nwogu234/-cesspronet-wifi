import 'server-only';
import { cookies } from 'next/headers';
import { one } from './db';
import { unseal } from './totp';

// The secret and recovery codes made by the setup step are shown once, from a sealed httpOnly cookie that only
// the setup page reads. Kept out of the server-actions file so it can't be called from the browser.
export const SHOW_COOKIE = 'cw_totp_show';

/** For the setup page only: the secret and codes just made, if they belong to this person and are still current. */
export async function readShown(id: string): Promise<{ secret: string; codes: string[] } | null> {
  const raw = (await cookies()).get(SHOW_COOKIE)?.value;
  const plain = raw ? unseal(raw) : null;
  if (!plain) return null;
  try {
    const v = JSON.parse(plain) as { id: string; secret: string; codes: string[] };
    if (v.id !== id) return null;
    const row = await one<{ enc: string | null }>('select totp_secret_enc enc from admins where id = $1 and totp_enabled_at is null', [id]);
    return row?.enc && unseal(row.enc) === v.secret ? { secret: v.secret, codes: v.codes } : null;
  } catch {
    return null;
  }
}

