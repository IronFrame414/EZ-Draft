// EZD-2190 (vault/build/assumptions/EZD-2190.md; R-048; EZD-291): local Realtime stops its database broadcast
// stream 600 s after the stream starts ("Rebalancing Tenant database connection for a closer region", the
// tenant's region us-east-1 against the container's unset region) and starts it again only at the next channel
// join. Channels joined before stay SUBSCRIBED, so a lock event sent in that gap never reaches a page and the page
// is never told to read again. Hosted Realtime runs in the tenant's region and has no such stop.
//
// `freshStream` is the precondition of a step that needs a page to hear a database broadcast: it returns once the
// stream is running and has at least `minLeftMs` before its stop. A stream too close to the stop is left to stop
// (the rows sent then would be lost), then one public channel join starts a new one. Nothing is slept for a fixed
// time: the slot is asked every 250 ms, up to a limit. Test-only; never imported by app code.
import { connectRealtime } from '../realtime/node-client';
import type { Sql } from '../rls/db';

// R-048: REBALANCE_CHECK_INTERVAL_IN_MS default; the stop comes this long after the stream's start.
export const STREAM_LIFETIME_MS = 600_000;
export const FRESH_STREAM_MIN_LEFT_MS = 30_000;
const POLL_MS = 250;
const START_LIMIT_MS = 20_000;

// Seconds since the running stream's replication connection started, or null when no stream runs.
export const STREAM_AGE_SQL = `select extract(epoch from (clock_timestamp() - a.backend_start))::float8 as age
from pg_catalog.pg_replication_slots s join pg_catalog.pg_stat_activity a on a.pid = s.active_pid
where starts_with(s.slot_name, 'supabase_realtime_messages_replication_slot') and s.active`;

export type FreshStreamDeps = {
  // Milliseconds the running stream has run, or null when none runs.
  age: () => Promise<number | null>;
  // Joins one channel (which starts a stopped stream); resolves to its close.
  join: () => Promise<() => Promise<void>>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
};

export type FreshStreamResult = { waitedForStop: boolean; joined: boolean };

export async function freshStreamWith(
  deps: FreshStreamDeps,
  minLeftMs: number = FRESH_STREAM_MIN_LEFT_MS,
): Promise<FreshStreamResult> {
  const oldest = STREAM_LIFETIME_MS - minLeftMs;
  const stopLimit = deps.now() + minLeftMs + START_LIMIT_MS;
  let age = await deps.age();
  let waitedForStop = false;
  while (age !== null && age > oldest) {
    if (deps.now() >= stopLimit) throw new Error('realtime_stream_did_not_stop');
    waitedForStop = true;
    await deps.sleep(POLL_MS);
    age = await deps.age();
  }
  if (age !== null) return { waitedForStop, joined: false };
  const close = await deps.join();
  try {
    const startLimit = deps.now() + START_LIMIT_MS;
    for (;;) {
      age = await deps.age();
      if (age !== null && age <= oldest) return { waitedForStop, joined: true };
      if (deps.now() >= startLimit) throw new Error('realtime_stream_not_started');
      await deps.sleep(POLL_MS);
    }
  } finally {
    await close();
  }
}

export async function streamAgeMs(sql: Sql): Promise<number | null> {
  const rows = await sql.unsafe(STREAM_AGE_SQL);
  if (rows.length === 0) return null;
  const age = Number((rows[0] as unknown as { age: unknown }).age);
  return Number.isFinite(age) ? age * 1000 : null;
}

// The local stack's stream, with the e2e harness's database connection.
export function freshStream(sql: Sql, minLeftMs?: number): Promise<FreshStreamResult> {
  return freshStreamWith(
    {
      age: () => streamAgeMs(sql),
      join: async () => {
        const rt = await connectRealtime(null);
        await rt.join('ezd-e2e-stream-warmup', { private: false }).joined;
        return () => rt.close();
      },
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      now: () => Date.now(),
    },
    minLeftMs,
  );
}
