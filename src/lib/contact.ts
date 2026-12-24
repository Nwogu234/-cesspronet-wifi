/**
 * How guests and customers reach Cesspro. Defaults are the details on the flyer, approved by Clemence on 24 Dec 2026.
 * Each can be changed in Vercel without a code change: SUPPORT_EMAIL, SUPPORT_PHONES (comma separated), SUPPORT_WHATSAPP.
 */
export type Contact = { email: string; phones: string[]; whatsapp: string };

export function contactDetails(): Contact {
  const phones = (process.env.SUPPORT_PHONES ?? '07052313456,09035703720')
    .split(',').map((p) => p.trim()).filter((p) => /^\+?[\d\s-]{7,20}$/.test(p));
  const email = (process.env.SUPPORT_EMAIL ?? 'support@cesspronet.com').trim();
  return {
    email: /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) ? email : '',
    phones,
    whatsapp: (process.env.SUPPORT_WHATSAPP ?? '').replace(/\D/g, ''),
  };
}

/** 07052313456 -> 0705 231 3456, for reading. */
export const prettyPhone = (p: string) => (/^0\d{10}$/.test(p) ? `${p.slice(0, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : p);
export const telHref = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;
