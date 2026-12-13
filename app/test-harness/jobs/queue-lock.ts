// EZD-009 Step 8 (vault/plans/EZD-009.md): a Postgres advisory lock so the unscoped sweep tests run while no
// other test file has a due job. Files that insert or enqueue job rows hold it shared; sweep.db.test.ts holds
// it exclusive. Each call opens its own connection, because session-level locks live on one backend; a
// crashed worker's closed connection frees its lock. Pattern: test-harness/rls/db.ts.
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll } from 'vitest';

export const JOB_QUEUE_TEST_LOCK_KEY = 9009;
// EZD-2095: this test file's lock connections carry this name (Vitest loads the module once per test file),
// so a test can see in pg_locks that its own file holds the lock (job-queue-lock-file.db.test.ts).
export const JOB_QUEUE_LOCK_APP_NAME = `ezd-job-queue-lock ${randomUUID()}`;

async function hold(kind: 'shared' | 'exclusive'): Promise<() => Promise<void>> {
  const url = process.env.EZD_TEST_DB_URL;
  if (!url) throw new Error('EZD_TEST_DB_URL is not set: the app Vitest global setup reads it');
  const sql = postgres(url, {
    max: 1,
    onnotice: () => {},
    connection: { application_name: JOB_QUEUE_LOCK_APP_NAME },
  });
  if (kind === 'shared') await sql`select pg_advisory_lock_shared(${JOB_QUEUE_TEST_LOCK_KEY})`;
  else await sql`select pg_advisory_lock(${JOB_QUEUE_TEST_LOCK_KEY})`;
  return async () => {
    try {
      if (kind === 'shared')
        await sql`select pg_advisory_unlock_shared(${JOB_QUEUE_TEST_LOCK_KEY})`;
      else await sql`select pg_advisory_unlock(${JOB_QUEUE_TEST_LOCK_KEY})`;
    } finally {
      await sql.end({ timeout: 5 });
    }
  };
}

export const holdJobQueueShared = () => hold('shared');
export const holdJobQueueExclusive = () => hold('exclusive');

// EZD-2095: one line for a file that makes job rows, written at the top of the file, before any describe:
// `holdJobQueueSharedForFile();`. Hooks registered first run first in beforeAll and last in afterAll, so the
// lock is held from before the file's first row to after its last cleanup (job-queue-lock-file.db.test.ts).
export function holdJobQueueSharedForFile(): void {
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await holdJobQueueShared();
  }, 180000);
  afterAll(async () => {
    await release?.();
    release = undefined;
  });
}
