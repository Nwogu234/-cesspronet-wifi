import 'server-only';

// A tiny "anything for me?" flag per router, kept in a free Upstash Redis store so a router's frequent check
// never wakes the database (Neon's free plan sleeps after 5 idle minutes and allows 100 compute-hours a month).
// The key is the router's token hash, so a check needs no database lookup and a wrong token simply finds nothing.
// Values: "c" = commands waiting (then also send a report), "r" = someone is watching, send a fresh report.

const url = () => process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const token = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';

export const flagsConfigured = () => Boolean(url() && token());

/** One Upstash command; null when the store is missing or slow. Also used by the alert checks (lib/alerts.ts). */
export async function redis(cmd: (string | number)[]): Promise<unknown> {
  if (!flagsConfigured()) return null;
  try {
    const res = await fetch(url(), {
      method: 'POST', headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd), cache: 'no-store', signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { result?: unknown }).result ?? null;
  } catch {
    return null; // a missing flag only delays a router by one report cycle
  }
}

const key = (tokenHash: string) => `rf:${tokenHash}`;
// One extra flag for the tunnel worker on the free Oracle server: it covers every router, so the worker's
// frequent check costs one read however many lodges there are.
const WORKER_KEY = 'rf:worker';

/** What the router should do now: 'c', 'r' or nothing. */
export async function readFlag(tokenHash: string): Promise<string | null> {
  const v = await redis(['GET', key(tokenHash)]);
  return v === 'c' || v === 'r' ? v : null;
}

/** Commands are waiting. */
export async function flagCommands(tokenHash: string | null) {
  if (tokenHash) await redis(['SET', key(tokenHash), 'c', 'EX', 86400]);
  await redis(['SET', WORKER_KEY, 'c', 'EX', 86400]);
}

/** Someone has the router's page open: ask for a fresh report, unless commands are already flagged. */
export async function flagWatching(tokenHash: string | null) {
  if (tokenHash) await redis(['SET', key(tokenHash), 'r', 'EX', 300, 'NX']);
  await redis(['SET', WORKER_KEY, 'r', 'EX', 300, 'NX']);
}

/** The router has reported and collected its commands. */
export async function clearFlag(tokenHash: string) {
  await redis(['DEL', key(tokenHash)]);
}

/**
 * True when the worker has not collected its flag for over a minute, although it checks about every 12 seconds:
 * the server link is stuck or down. Read before raising a new flag (one extra command per panel check).
 */
export async function workerBehind(): Promise<boolean> {
  const [v, ttl] = await Promise.all([redis(['GET', WORKER_KEY]), redis(['TTL', WORKER_KEY])]);
  if (typeof ttl !== 'number' || ttl < 0) return false;
  if (v === 'r') return 300 - ttl > 60;
  if (v === 'c') return 86400 - ttl > 60;
  return false;
}

/** The worker's check: what is waiting, taken in one step so a flag raised from now on is seen next time. */
export async function takeWorkerFlag(): Promise<string | null> {
  const v = await redis(['GETDEL', WORKER_KEY]);
  return v === 'c' || v === 'r' ? v : null;
}

// A router join moved on (called in, confirmed, cancelled or removed): the worker should collect joins now.
// Its own key, so it never hides or replaces a "c" or "r" for the worker.
const JOIN_KEY = 'rf:worker:j';

export async function flagJoins() {
  await redis(['SET', JOIN_KEY, 'j', 'EX', 86400]);
}

export async function takeJoinFlag(): Promise<boolean> {
  return (await redis(['GETDEL', JOIN_KEY])) === 'j';
}
