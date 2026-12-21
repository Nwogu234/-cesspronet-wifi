/** The services Cesspro Networks offers. Used by the quote form and the admin leads and jobs pages. */
export const SERVICE_OPTIONS = [
  'Internet connection',
  'Network installation',
  'Router management',
  'CCTV installation',
  'Solar installation',
  'Materials sourcing',
] as const;

export const LEAD_STATUSES = ['new', 'contacted', 'quoted', 'won', 'lost'] as const;
export const JOB_STATUSES = ['planned', 'scheduled', 'in_progress', 'done', 'cancelled'] as const;

export const LEAD_TAG: Record<string, string> = { new: 'warn', contacted: '', quoted: '', won: 'ok', lost: 'bad' };
export const JOB_TAG: Record<string, string> = { planned: '', scheduled: 'warn', in_progress: 'warn', done: 'ok', cancelled: 'bad' };

export function label(status: string): string {
  const s = status.replace('_', ' ');
  return s[0].toUpperCase() + s.slice(1);
}
