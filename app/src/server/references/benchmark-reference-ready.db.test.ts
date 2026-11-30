// EZD-2050 (AC-EZD-2050-1, -2; vault/build/assumptions/EZD-2050.md) on the local stack: the benchmark route's wait
// for its reference conversion. Read with a View projects member's own client (RLS), as the editor's listing is.
// - no reference_convert job queued or running: answers true at once, without sleeping;
// - a queued job: keeps polling every 250 ms until the job is done, then answers true;
// - a job that never finishes: answers false once the 60 s wait has run out (a fake clock), never hangs.
// The job queue is held so no runner on this lane picks the test's job up.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
} from '../../../test-harness/rls/fixtures';
import {
  BENCHMARK_REFERENCE_POLL_MS,
  BENCHMARK_REFERENCE_WAIT_MS,
  waitForBenchmarkReference,
} from './benchmark-reference-ready';

describe('EZD-2050 benchmark reference wait', () => {
  let release: () => Promise<void>;
  let tenant = '';
  let project = '';
  let db: Awaited<ReturnType<typeof signIn>>['serverDb'];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    [project] = (await createProjects(tenant, 1)) as [string];
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects'] as never);
    db = (await signIn(m.email)).serverDb;
  });

  afterAll(async () => {
    try {
      if (tenant) await adminDb().from('job').delete().eq('tenant_id', tenant);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  const queueConversion = async () => {
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tenant,
        project_id: project,
        kind: 'reference_convert',
        payload: { sourceFileId: randomUUID() },
        max_attempts: 3,
      })
      .select('id')
      .single();
    expect(error).toBeNull();
    return data!.id;
  };

  it('EZD-2050 no conversion queued or running: true at once', async () => {
    let slept = 0;
    const ok = await waitForBenchmarkReference(db, project, {
      sleep: async () => {
        slept += 1;
      },
    });
    expect(ok).toBe(true);
    expect(slept).toBe(0);
  });

  it('EZD-2050 a queued conversion: polls every 250 ms until it is done', async () => {
    const job = await queueConversion();
    const sleeps: number[] = [];
    const ok = await waitForBenchmarkReference(db, project, {
      sleep: async (ms) => {
        sleeps.push(ms);
        if (sleeps.length === 2) {
          const { error } = await adminDb()
            .from('job')
            .update({ status: 'done', finished_at: new Date().toISOString() })
            .eq('id', job);
          expect(error).toBeNull();
        }
      },
    });
    expect(ok).toBe(true);
    expect(BENCHMARK_REFERENCE_POLL_MS).toBe(250);
    expect(sleeps).toEqual([250, 250]);
  });

  it('EZD-2050 a conversion that never finishes: false after the 60 s wait', async () => {
    await queueConversion();
    let t = 0;
    let slept = 0;
    const ok = await waitForBenchmarkReference(db, project, {
      now: () => t,
      sleep: async (ms) => {
        slept += 1;
        t += ms;
      },
    });
    expect(ok).toBe(false);
    expect(BENCHMARK_REFERENCE_WAIT_MS).toBe(60_000);
    // 60,000 / 250 sleeps reach the end; the read after the last one sees the job still queued.
    expect(slept).toBe(240);
  });
});
