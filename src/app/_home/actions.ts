'use server';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { normalisePhone, str } from '@/lib/format';
import { raiseAlert } from '@/lib/alerts';
import { SERVICE_OPTIONS } from '@/lib/services';
import { ambassadorForLead } from '@/lib/ambassadors';

const back = (m: string) => redirect('/?e=' + encodeURIComponent(m) + '#quote');

/** Public quote form on /services. Saves a lead for the admin Leads page. */
export async function requestQuote(form: FormData) {
  // Bots fill every field, people never see this one.
  if (str(form, 'website')) redirect('/?sent=1#quote');
  const name = str(form, 'name').slice(0, 120);
  const phone = normalisePhone(str(form, 'phone'));
  const email = str(form, 'email').toLowerCase().slice(0, 200) || null;
  const organisation = str(form, 'organisation').slice(0, 160) || null;
  const location = str(form, 'location').slice(0, 200) || null;
  const message = str(form, 'message').slice(0, 4000) || null;
  const services = form.getAll('services').map(String).filter((s) => (SERVICE_OPTIONS as readonly string[]).includes(s));
  if (!name) back('Please enter your name.');
  if (!phone) back('Please enter a phone number we can call, for example 0803 123 4567.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back('That email address does not look right.');
  if (services.length === 0 && !message) back('Tell us what you need: tick a service or write a short message.');

  const recent = await one<{ n: number }>(`select count(*)::int n from service_leads where phone = $1 and created_at > now() - interval '1 hour'`, [phone]);
  if ((recent?.n ?? 0) >= 3) redirect('/?sent=1#quote');

  // Sent by a Cesspro Ambassador? Their link fills this in; a wrong, paused or own code is simply left off.
  const ambassador = await ambassadorForLead(str(form, 'ref'), phone!, email);
  await q(
    `insert into service_leads (name, phone, email, organisation, location, services, message, ambassador_id) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [name, phone, email, organisation, location, services, message, ambassador]);
  // No name, phone, email or message in the email: those stay on the Leads page.
  const what = services.length ? services.join(', ') : 'a message';
  const area = (location ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  await raiseAlert({ kind: 'lead', title: `New lead: ${what}${area ? `, ${area}` : ''}`,
    body: `A new quote request came in${ambassador ? ' (sent by a Cesspro Ambassador)' : ''}.\nWants: ${what}.${area ? `\nArea: ${area}.` : ''}`,
    link: '/admin/leads' });
  redirect('/?sent=1#quote');
}
