import 'server-only';
import { q } from './db';
import { contactDetails, prettyPhone } from './contact';

function supportLine() {
  const c = contactDetails();
  return [c.email, ...c.phones.map(prettyPhone)].filter(Boolean).join(' / ') || 'the lodge front desk';
}

type Result = { ok: boolean; error?: string };

/** WhatsApp Cloud API template message. Template body takes: {{1}} code, {{2}} plan, {{3}} lodge. */
async function whatsappTemplate(to: string, params: string[]): Promise<Result> {
  const token = process.env.WHATSAPP_TOKEN, phoneId = process.env.WHATSAPP_PHONE_ID;
  if (!token || !phoneId) return { ok: false, error: 'whatsapp not configured' };
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: process.env.WHATSAPP_TEMPLATE ?? 'wifi_code',
          language: { code: 'en' },
          components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }],
        },
      }),
    });
    if (!res.ok) return { ok: false, error: `whatsapp ${res.status}: ${(await res.text()).slice(0, 300)}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

const RESEND = 'https://api.resend.com/emails';
/** RESEND_API_URL is for local tests only (a stand-in mail server): honoured only for localhost, so codes and the key never go elsewhere. */
function resendUrl(): string {
  const v = process.env.RESEND_API_URL;
  if (!v) return RESEND;
  try {
    const u = new URL(v);
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1') ? u.toString() : RESEND;
  } catch { return RESEND; }
}

async function email(to: string | string[], subject: string, text: string): Promise<Result> {
  const k = process.env.RESEND_API_KEY;
  if (!k || !process.env.EMAIL_FROM) return { ok: false, error: 'email not configured' };
  try {
    const res = await fetch(resendUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to, subject, text, ...(contactDetails().email ? { reply_to: contactDetails().email } : {}) }),
    });
    if (!res.ok) return { ok: false, error: `email ${res.status}: ${(await res.text()).slice(0, 300)}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

async function log(orderId: string, channel: string, destination: string, r: Result) {
  await q('insert into deliveries (order_id, channel, destination, status, error) values ($1,$2,$3,$4,$5)',
    [orderId, channel, destination, r.ok ? 'sent' : 'failed', r.error ?? null]);
}

/** Send the code to the customer. The code is always shown on screen too, so a failure here never loses a sale. */
export async function deliverCode(o: { orderId: string; codeId: string; code: string; password: string | null; plan: string; lodge: string; phone: string | null; email: string | null }) {
  let sent = false;
  const shown = o.password ? `${o.code} (password ${o.password})` : o.code;
  if (process.env.WHATSAPP_TOKEN && o.phone) {
    const r = await whatsappTemplate(o.phone, [shown, o.plan, o.lodge]);
    await log(o.orderId, 'whatsapp', o.phone, r);
    sent ||= r.ok;
  }
  if (o.email && process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    const r = await email(o.email, 'Your Cesspro Networks WiFi code',
      `Your WiFi code: ${shown}\nPlan: ${o.plan}\nLodge: ${o.lodge}\n\nConnect to the Cesspro Networks WiFi at ${o.lodge} and enter the code on the login page.\n\nNeed help? Reply to this email or contact ${supportLine()}.`);
    await log(o.orderId, 'email', o.email, r);
    sent ||= r.ok;
  }
  if (sent) await q(`update codes set state = 'delivered' where id = $1 and state = 'sold'`, [o.codeId]);
}

/** A staff email (alerts, the 7am summary). Several addresses go in one email. */
export const sendStaffEmail = (to: string[], subject: string, text: string) => email(to, subject, text);
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export async function alertAdmins(subject: string, text: string) {
  const jobs: Promise<unknown>[] = [];
  if (process.env.ADMIN_ALERT_EMAIL) jobs.push(email(process.env.ADMIN_ALERT_EMAIL, subject, text));
  // WhatsApp free-text only works inside a 24h conversation window; email is the reliable alert channel.
  await Promise.allSettled(jobs);
  console.warn(`[alert] ${subject}: ${text}`);
}

/** Emails every active Lord admin except one (the person the event is about), and the alert address. */
export async function alertLordAdmins(subject: string, text: string, exceptAdminId: string | null) {
  const rows = await q<{ email: string }>(
    `select coalesce(c.email, a.email) email from admins a left join customers c on c.id = a.customer_id
      where a.active and a.role = 'owner' and a.id is distinct from $1`, [exceptAdminId]);
  await Promise.allSettled(rows.filter((r) => r.email?.includes('@')).map((r) => email(r.email, subject, text)));
  await alertAdmins(subject, text);
}
