// EZD-2050 (AC-EZD-2050-1, -2; 11 Budgets "Measured on the benchmark project: ... a 150,000-entity reference DXF";
// vault/build/assumptions/EZD-2050.md): the benchmark route answers once the benchmark project's reference
// conversion (EZD-901a's reference_convert job, still queued as before) has finished, so the editor opens the
// project with its reference ready and draws it as the plan loads, not part-way through a session or a benchmark
// run. Read with the caller's client (RLS), as the editor's listing is. Bounded: after `timeoutMs` the route answers
// anyway and the editor watches the conversion as EZD-901b does.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { listProjectReferences } from './reference-read';

export const BENCHMARK_REFERENCE_WAIT_MS = 60_000;
export const BENCHMARK_REFERENCE_POLL_MS = 250;

/** True when no conversion of the project is queued or running; false when the wait ran out first. */
export async function waitForBenchmarkReference(
  client: SupabaseClient<Database>,
  projectId: string,
  options: {
    timeoutMs?: number;
    pollMs?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
  } = {},
): Promise<boolean> {
  const timeoutMs = options.timeoutMs ?? BENCHMARK_REFERENCE_WAIT_MS;
  const pollMs = options.pollMs ?? BENCHMARK_REFERENCE_POLL_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  const end = now() + timeoutMs;
  for (;;) {
    const { converting } = await listProjectReferences(client, projectId);
    if (converting.length === 0) return true;
    if (now() >= end) return false;
    await sleep(pollMs);
  }
}
