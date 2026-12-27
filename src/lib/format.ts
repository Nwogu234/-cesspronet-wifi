export function naira(kobo: number): string {
  const n = kobo / 100;
  return '₦' + n.toLocaleString('en-NG', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

/** Payment fee added to every plan at checkout (covers Paystack's charge; shown on checkout and receipt only), in kobo. SERVICE_FEE_NAIRA overrides the ₦50 default; 0 turns it off. */
export function serviceFeeKobo(): number {
  const raw = process.env.SERVICE_FEE_NAIRA;
  const n = raw === undefined || raw.trim() === '' ? 50 : Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 5000;
}

/** Where the router's own login page lives. A lodge can set its own; otherwise HOTSPOT_LOGIN_URL or the MikroTik default. */
export function hotspotLoginUrl(lodgeUrl?: string | null): string {
  return lodgeUrl || process.env.HOTSPOT_LOGIN_URL || 'http://192.168.88.1/login';
}

/** "40 sec ago", "19 h ago", "3 days ago": quicker to read than a full date. */
export function ago(t: Date | null): string {
  if (!t) return 'never';
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
  if (s < 90) return `${Math.round(s)} sec ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 172800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export function when(d: Date | string | null): string {
  if (!d) return '';
  return new Date(d).toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** Nigerian numbers to 234XXXXXXXXXX. Returns null when it does not look like a phone number. */
export function normalisePhone(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('0') && d.length === 11) d = '234' + d.slice(1);
  if (d.length === 10 && /^[789]/.test(d)) d = '234' + d;
  if (!/^\d{11,15}$/.test(d)) return null;
  return d;
}

export function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === 'string' ? v.trim() : '';
}
