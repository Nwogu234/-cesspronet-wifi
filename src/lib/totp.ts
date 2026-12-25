import 'server-only';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

// Two-step login (RFC 6238 TOTP): SHA-1, 6 digits, 30 s step, one step either side.
// The secret is sealed with AES-256-GCM under env TOTP_KEY (32 bytes, base64 or 64 hex characters).
// Design: docs/agent-and-2fa-design.md section 5.

const STEP = 30;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function key(): Buffer | null {
  const raw = process.env.TOTP_KEY?.trim();
  if (!raw) return null;
  const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  return k.length === 32 ? k : null;
}
/** True when TOTP_KEY is set and valid. Without it nobody can turn on two-step login. */
export const totpConfigured = () => key() !== null;

export function seal(plain: string): string {
  const k = key();
  if (!k) throw new Error('TOTP_KEY is not set');
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]).toString('base64');
}

export function unseal(sealed: string): string | null {
  const k = key();
  if (!k) return null;
  try {
    const b = Buffer.from(sealed, 'base64');
    if (b.length < 29) return null;
    const d = createDecipheriv('aes-256-gcm', k, b.subarray(0, 12));
    d.setAuthTag(b.subarray(b.length - 16));
    return Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function base32(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function unbase32(s: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s.replace(/[\s=]/g, '').toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('bad base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** A new 160-bit secret, as base32. */
export const newSecret = () => base32(randomBytes(20));

export function codeAt(secretB32: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', unbase32(secretB32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

export const currentStep = (nowMs = Date.now()) => Math.floor(nowMs / 1000 / STEP);

/**
 * The time step a typed code matches, or null. Only steps after lastStep count, so each code works once.
 * Compares in constant time.
 */
export function matchStep(secretB32: string, typed: string, lastStep: number | null, nowMs = Date.now()): number | null {
  const code = typed.replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return null;
  const now = currentStep(nowMs);
  let hit: number | null = null;
  for (const s of [now - 1, now, now + 1]) {
    if (lastStep !== null && s <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(codeAt(secretB32, s)), Buffer.from(code)) && hit === null) hit = s;
  }
  return hit;
}

export function otpauthUri(secretB32: string, account: string): string {
  const label = encodeURIComponent(`Cesspro Networks:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent('Cesspro Networks')}&algorithm=SHA1&digits=6&period=${STEP}`;
}

// Recovery codes: 10 characters from an alphabet with no look-alikes, shown as xxxxx-xxxxx.
const RC = 'abcdefghjkmnpqrstuvwxyz23456789';
export function newRecoveryCodes(n = 10): string[] {
  return Array.from({ length: n }, () => {
    let s = '';
    for (let i = 0; i < 10; i++) s += RC[randomInt(RC.length)];
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}
/** Normalises what was typed (case, spaces, dash) before hashing, so "ABCDE FGHJK" matches "abcde-fghjk". */
export function recoveryHash(typed: string): string | null {
  const s = typed.toLowerCase().replace(/[\s-]/g, '');
  if (!/^[a-z0-9]{10}$/.test(s)) return null;
  return createHash('sha256').update(`${s.slice(0, 5)}-${s.slice(5)}`).digest('hex');
}
