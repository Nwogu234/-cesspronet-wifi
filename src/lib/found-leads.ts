// Leads that Muse finds online (design: docs/found-leads.md). Plain helpers, used by the agent route and admin.

export const FOUND_SERVICES = ['starlink', 'solar_install', 'solar_purchase', 'cctv', 'networking', 'hotel_business'] as const;
export type FoundService = (typeof FOUND_SERVICES)[number];
export const FOUND_SERVICE_LABEL: Record<FoundService, string> = {
  starlink: 'Starlink', solar_install: 'Solar install', solar_purchase: 'Solar purchase', cctv: 'CCTV',
  networking: 'Networking', hotel_business: 'Hotel or business work',
};
/** The normal lead's service tick when a found lead becomes a normal lead. */
export const FOUND_TO_SERVICE: Record<FoundService, string> = {
  starlink: 'Internet connection', solar_install: 'Solar installation', solar_purchase: 'Materials sourcing', cctv: 'CCTV installation',
  networking: 'Network installation', hotel_business: 'Network installation',
};

export const FOUND_STATUSES = ['to_check', 'ok', 'replied', 'talking', 'not_fit', 'no_answer'] as const;
export type FoundStatus = (typeof FOUND_STATUSES)[number];
export const FOUND_STATUS_LABEL: Record<FoundStatus, string> = {
  to_check: 'To check', ok: 'OK to reply', replied: 'Replied', talking: 'Talking', not_fit: 'Not a fit', no_answer: 'No answer',
};
export const FOUND_STATUS_TAG: Record<FoundStatus, string> = { to_check: 'warn', ok: 'ok', replied: '', talking: 'ok', not_fit: 'bad', no_answer: 'bad' };

export const MAX_POST_AGE_DAYS = 30;
export const MAX_PER_CALL = 50;

/** One key per post: https, lower-case host without www, no #fragment, no tracking parameters, no trailing slash. */
export function urlKey(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  const keep = [...u.searchParams.entries()]
    .filter(([k]) => !/^(utm_|fbclid$|mibextid$|ref$|ref_src$|s$|t$|igsh$|si$|__cft__|__tn__)/i.test(k))
    .sort(([a], [b]) => a.localeCompare(b));
  const qs = keep.length ? '?' + new URLSearchParams(keep).toString() : '';
  return `${host}${u.pathname.replace(/\/+$/, '') || '/'}${qs}`.slice(0, 500);
}

const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  // No control characters; single spaces except line breaks in longer text.
  const s = v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

export type FoundLeadIn = {
  service: FoundService; who: string; town: string | null; state: string | null; need: string; posted_on: string;
  source_url: string; url_key: string; source_group: string | null; draft_reply: string;
};

/** Checks one lead from the agent. Returns the clean lead, or why it was skipped. */
export function checkFoundLead(x: unknown, today = new Date()): { lead: FoundLeadIn } | { skip: string } {
  if (!x || typeof x !== 'object') return { skip: 'not a lead' };
  const o = x as Record<string, unknown>;
  const service = typeof o.service === 'string' && (FOUND_SERVICES as readonly string[]).includes(o.service) ? (o.service as FoundService) : null;
  if (!service) return { skip: `service must be one of ${FOUND_SERVICES.join(', ')}` };
  const who = clean(o.who, 120); if (!who) return { skip: 'who is missing' };
  const need = clean(o.need, 1000); if (!need) return { skip: 'need is missing' };
  const draft = clean(o.draft_reply, 1500); if (!draft) return { skip: 'draft_reply is missing' };
  const url = typeof o.source_url === 'string' ? o.source_url.trim() : '';
  const key = url.length <= 500 ? urlKey(url) : null;
  if (!key) return { skip: 'source_url must be an https link' };
  const posted = typeof o.posted_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.posted_on) ? o.posted_on : null;
  const pd = posted ? new Date(posted + 'T00:00:00Z') : null;
  if (!pd || Number.isNaN(pd.getTime())) return { skip: 'posted_on must be a date like 2026-12-27' };
  const age = (today.getTime() - pd.getTime()) / 86_400_000;
  if (age > MAX_POST_AGE_DAYS) return { skip: `post is older than ${MAX_POST_AGE_DAYS} days` };
  if (age < -1) return { skip: 'posted_on is in the future' };
  return { lead: { service, who, town: clean(o.town, 80), state: clean(o.state, 40), need, posted_on: posted!,
    source_url: url, url_key: key, source_group: clean(o.source_group, 160), draft_reply: draft } };
}
