// EZD-2095, local stack: holdJobQueueSharedForFile() (test-harness/jobs/queue-lock.ts), the one line a database
// test file that makes job rows writes at its top. It must hold the shared job-queue lock from before the
// file's own beforeAll to after the file's own afterAll, because files create their job rows in beforeAll and
// delete them in afterAll. The lock is looked up in pg_locks by this file's lock connection name, so a lock
// held by another test file does not count.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  holdJobQueueSharedForFile,
  JOB_QUEUE_LOCK_APP_NAME,
  JOB_QUEUE_TEST_LOCK_KEY,
} from '../../../test-harness/jobs/queue-lock';

holdJobQueueSharedForFile();

let sql: ReturnType<typeof postgres>;

// The advisory locks on the job-queue key held by this file's lock connection: [mode, granted].
async function ownLocks(): Promise<{ mode: string; granted: boolean }[]> {
  return sql<{ mode: string; granted: boolean }[]>`
    select l.mode, l.granted
    from pg_locks l
    join pg_stat_activity a on a.pid = l.pid
    where l.locktype = 'advisory' and l.classid = 0 and l.objid = ${JOB_QUEUE_TEST_LOCK_KEY}
      and a.application_name = ${JOB_QUEUE_LOCK_APP_NAME}`;
}

const held = [{ mode: 'ShareLock', granted: true }];
let inBeforeAll: { mode: string; granted: boolean }[] = [];

beforeAll(async () => {
  sql = postgres(process.env.EZD_TEST_DB_URL as string, { max: 1, onnotice: () => {} });
  inBeforeAll = [...(await ownLocks())];
});

afterAll(async () => {
  try {
    // This hook was registered after the helper's, so it runs before the helper releases the lock.
    expect([...(await ownLocks())]).toEqual(held);
  } finally {
    await sql.end({ timeout: 5 });
  }
});

describe('EZD-2095 holdJobQueueSharedForFile', () => {
  it('holds the shared lock before the file’s own beforeAll runs', () => {
    expect(inBeforeAll).toEqual(held);
  });

  it('holds the shared lock, once, while a test runs', async () => {
    expect([...(await ownLocks())]).toEqual(held);
  });

  it('keeps a sweep test file out: the exclusive lock cannot be taken while this file holds the shared one', async () => {
    const [row] = await sql<{ ok: boolean }[]>`
      select pg_try_advisory_lock(${JOB_QUEUE_TEST_LOCK_KEY}) as ok`;
    if (row?.ok) await sql`select pg_advisory_unlock(${JOB_QUEUE_TEST_LOCK_KEY})`;
    expect(row?.ok).toBe(false);
  });
});
