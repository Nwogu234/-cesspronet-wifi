import 'server-only';
import { SignJWT, jwtVerify } from 'jose';
import { siteUrl } from './paystack';

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

function secret(): Uint8Array {
  return new TextEncoder().encode(`${process.env.SESSION_SECRET ?? ''}:email-unsubscribe`);
}

/** A link that turns off one kind of email for one customer, without logging in. Valid for a year. */
export async function unsubscribeUrl(customerId: string, kind: 'promos' | 'all'): Promise<string> {
  const t = await new SignJWT({ k: kind }).setProtectedHeader({ alg: 'HS256' }).setSubject(customerId).setAudience('unsub')
    .setIssuedAt().setExpirationTime('365d').sign(secret());
  return `${siteUrl()}/email/unsubscribe?t=${encodeURIComponent(t)}`;
}

export async function readUnsubscribe(token: string): Promise<{ customerId: string; kind: 'promos' | 'all' } | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), { audience: 'unsub' });
    if (!payload.sub || (payload.k !== 'promos' && payload.k !== 'all')) return null;
    return { customerId: payload.sub, kind: payload.k };
  } catch {
    return null;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export type AlertEmail = { to: string; customerId: string; subject: string; heading: string; body: string; button: string; path: string; promo: boolean; transactional?: boolean };

async function render(m: AlertEmail) {
  const url = `${siteUrl()}${m.path}`;
  const unsub = m.transactional ? '' : await unsubscribeUrl(m.customerId, m.promo ? 'promos' : 'all');
  const why = m.transactional ? 'You got this because this address was used for a Cesspro Networks WiFi account.'
    : m.promo ? 'You get offers because you bought Cesspro Networks WiFi.' : 'You get these because you bought Cesspro Networks WiFi.';
  const stop = m.transactional ? '' : m.promo ? 'Stop offers and buy-again emails' : 'Stop these emails';
  const text = `${m.heading}\n\n${m.body}\n\n${m.button}: ${url}\n\n--\nCesspro Networks\n${why}${unsub ? ` ${stop}: ${unsub}` : ''}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1d1d1f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:18px;overflow:hidden">
<tr><td style="background:#000080;padding:22px 28px;color:#fff;font-weight:700;font-size:20px;letter-spacing:.02em">Cesspro Networks</td></tr>
<tr><td style="padding:28px">
<h1 style="font-size:22px;line-height:1.25;margin:0 0 12px">${esc(m.heading)}</h1>
<p style="font-size:16px;line-height:1.5;margin:0 0 22px;white-space:pre-wrap">${esc(m.body)}</p>
<a href="${esc(url)}" style="display:inline-block;background:#0071e3;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:980px">${esc(m.button)}</a>
</td></tr></table>
<p style="font-size:12px;color:#86868b;max-width:520px;margin:16px auto 0;line-height:1.5">${esc(why)}${unsub ? ` <a href="${esc(unsub)}" style="color:#86868b">${esc(stop)}</a>` : ''}</p>
</td></tr></table></body></html>`;
  return {
    from: process.env.EMAIL_FROM, to: m.to, subject: m.subject, text, html,
    ...(unsub ? { headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
  };
}

/** Sends through Resend's batch endpoint, 100 at a time. Returns how many Resend accepted. */
export async function sendAlertEmails(list: AlertEmail[]): Promise<{ sent: number; failed: number }> {
  if (!emailConfigured() || list.length === 0) return { sent: 0, failed: 0 };
  let sent = 0, failed = 0;
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    try {
      const res = await fetch(`${process.env.RESEND_API_BASE ?? 'https://api.resend.com'}/emails/batch`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(await Promise.all(chunk.map(render))),
      });
      if (res.ok) sent += chunk.length;
      else { failed += chunk.length; console.warn('[email] batch failed', res.status, (await res.text()).slice(0, 300)); }
    } catch (e) {
      failed += chunk.length; console.warn('[email] batch error', String(e).slice(0, 200));
    }
  }
  return { sent, failed };
}
