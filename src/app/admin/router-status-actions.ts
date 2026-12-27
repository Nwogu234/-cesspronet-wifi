'use server';
import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { flagWatching } from '@/lib/router-flags';

/**
 * Someone has a router status page open, or pressed Refresh: ask every connected router for a fresh report.
 * The tunnel worker checks about every 12 seconds and each router's own check runs every 30 seconds, so the
 * new reports normally land within half a minute. Only flags are set here: nothing is sent to a router directly.
 */
export async function askForReports(): Promise<void> {
  await requireAdmin();
  const rows = await q<{ agent_token_hash: string }>('select agent_token_hash from routers where agent_token_hash is not null').catch(() => []);
  if (!rows.length) return;
  await Promise.all(rows.map((r) => flagWatching(r.agent_token_hash)));
}
