import 'server-only';
import { q } from '@/lib/db';

export type ActivityKind =
  | 'sign_in' | 'codes_upload' | 'codes_revoke' | 'codes_expire' | 'refund' | 'plan' | 'lodge' | 'test_mode'
  | 'points' | 'commission' | 'ambassador' | 'lead' | 'job' | 'team' | 'notice' | 'code_flag';

/**
 * Records one thing a staff member did, for the Activity page. Plain words only: never a full code, phone
 * number, email or password in `summary` or `detail`. A failure to record never stops the action itself.
 */
export async function logActivity(adminId: string | null, kind: ActivityKind, summary: string,
  opts: { lodgeId?: string | null; detail?: Record<string, unknown> } = {}): Promise<void> {
  await q(`insert into activity_log (admin_id, kind, lodge_id, summary, detail) values ($1, $2, $3, $4, $5)`,
    [adminId, kind, opts.lodgeId && /^[0-9a-f-]{36}$/.test(opts.lodgeId) ? opts.lodgeId : null, summary.slice(0, 300),
     opts.detail ? JSON.stringify(opts.detail) : null])
    .catch((e) => console.error('activity log failed', e));
}
