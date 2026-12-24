import { contactDetails, prettyPhone, telHref } from '@/lib/contact';

/** Email, call and (when set) WhatsApp buttons for support. Server component. */
export function ContactLinks({ subject }: { subject?: string }) {
  const c = contactDetails();
  if (!c.email && !c.phones.length && !c.whatsapp) return <p>Ask at the lodge front desk.</p>;
  return (
    <div className="actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {c.whatsapp && <a className="btn" href={`https://wa.me/${c.whatsapp}`}>Message us on WhatsApp</a>}
      {c.phones.map((p) => <a key={p} className="btn alt" href={telHref(p)}>Call {prettyPhone(p)}</a>)}
      {c.email && <a className="btn alt" href={`mailto:${c.email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`}>Email {c.email}</a>}
    </div>
  );
}
