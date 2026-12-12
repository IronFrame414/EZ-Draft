// EZD-1203 gate fix (EZD-123 sweep; migration 20261209204000): the daily cleanup sweep locks company rows in id order,
// the order a delete of several companies uses (test-harness/rls/fixtures.ts cleanup), so the two cannot deadlock.
// Before, the sweep locked rows in table order: it could hold a later company while waiting for an earlier one that a
// delete held, and the delete then waited for the later one ("deadlock detected", seen in the gate).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import {
  cleanup,
  cleanupCreated,
  closeHarness,
  createProjects,
  harnessSql,
  tenantName,
} from '../../../test-harness/rls/fixtures';
import { createJobsDbClient } from './db';
import { enqueueVersionCleanupWith } from '../versions/cleanup';

// A day no other test's sweep uses.
const SLOT = '2031-02-09T08:00:00Z';

// EZD-2094: chosen ids, used by no other test file. The company stored first has the higher id, so the order
// the test needs never depends on chance (random ids failed about 1 run in 42).
// AC-EZD-2094-1: the ids are these two constants and there is no retry loop; the test below checks SECOND < FIRST.
// AC-EZD-2094-2: the assertions of the test below are the ones it had (sweep held, the higher id free inside the
// 500 ms lock timeout, the sweep then enqueues both companies).
// AC-EZD-2094-3 (50 runs in a row): what differed from one run to the next was only the two random ids; with the
// chosen ids every run takes the same path, and the test below is the one that was run 50 times (all passed when
// this was fixed).
// AC-EZD-2094-4 (the gate passes): the gate's test stage (scripts/check.mjs) runs this file.
const FIRST = 'e2d20940-0000-4000-8000-000000000002';
const SECOND = 'e2d20940-0000-4000-8000-000000000001';
const CHOSEN = { tenantIds: [FIRST, SECOND], authUserIds: [], appUserIds: [] };

async function companyWithWorkingVersion(id: string): Promise<string> {
  const [{ id: tenant }] = await harnessSql()<{ id: string }[]>`
    insert into public.tenant (id, name) values (${id}::uuid, ${tenantName()}) returning id`;
  const [p] = await createProjects(tenant, 1);
  await harnessSql()`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, created_at)
    values (${p}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1, '2026-10-01T00:00:00Z'::timestamptz)`;
  return tenant;
}

describe('EZD-123 sweep enqueue locks companies in id order (database)', () => {
  let release: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    // Rows a stopped earlier run left behind.
    await cleanupCreated(CHOSEN);
  }, 60000);

  afterAll(async () => {
    await harnessSql()`delete from public.job where kind = 'cleanup' and payload ->> 'at' = ${SLOT}`;
    await release?.();
    await cleanupCreated(CHOSEN);
    await cleanup();
    await closeHarness();
  });

  it('a transaction locking two companies in id order is not deadlocked by the sweep', async () => {
    // Two companies where the one stored first has the higher id, so table order and id order differ.
    const first = await companyWithWorkingVersion(FIRST);
    const second = await companyWithWorkingVersion(SECOND);
    expect(second < first).toBe(true);

    let sweep: Promise<number> | null = null;
    let settled = false;
    await harnessSql().begin(async (tx) => {
      // The lower id first, as the delete of several companies does.
      await tx`select id from public.tenant where id = ${second}::uuid for update`;
      sweep = enqueueVersionCleanupWith(createJobsDbClient(), new Date('2031-02-09T09:00:00Z')).finally(
        () => (settled = true),
      );
      // The sweep is held by the open lock.
      await new Promise((r) => setTimeout(r, 1500));
      expect(settled).toBe(false);
      // The higher id next: free, because the sweep waits on the lower id before it locks anything after it.
      await tx`set local lock_timeout = '500ms'`;
      await tx`select id from public.tenant where id = ${first}::uuid for update`;
    });
    await expect(sweep).resolves.toBeGreaterThanOrEqual(2);
    const jobs = await harnessSql()<{ tenant_id: string }[]>`
      select tenant_id from public.job
      where kind = 'cleanup' and payload ->> 'at' = ${SLOT} and tenant_id in (${first}::uuid, ${second}::uuid)`;
    expect(jobs).toHaveLength(2);
  }, 60000);
});
