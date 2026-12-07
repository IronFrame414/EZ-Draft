// EZD-1103 (vault/build/assumptions/EZD-1103.md Settled "Image count 1–4": "Generate with count N creates N render
// rows (same code, next render_no), each its own job and cost"). requestRenders with a count of 3 makes three pending
// rows numbered one after another, each with its own queued render job; a count outside 1 to 4 makes none.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import { requestRenders } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-1103 image count', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let pA = '';
  let sA: Session;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'run_standard_renders']);
    sA = await signIn(a.email);
  }, 120000);

  afterAll(async () => {
    try {
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('Settled "Image count": a count of 3 makes 3 pending renders, numbered in order, each with its own job', async () => {
    const r = await requestRenders(
      db(sA),
      { projectId: pA, tier: 'standard', style: 'Airy', instructions: 'Show the new vanity' },
      3,
    );
    if (!r.ok) throw new Error(r.code);
    expect(r.renders).toHaveLength(3);
    const ids = r.renders.map((x) => x.renderId);
    const rows = await harnessSql()<
      {
        id: string;
        status: string;
        render_no: number;
        job_id: string | null;
        instructions: string;
      }[]
    >`select id, status, render_no, job_id, instructions from public.render
      where id = any(${ids}::uuid[]) order by render_no`;
    expect(rows.map((x) => x.render_no)).toEqual([1, 2, 3]);
    expect(
      rows.every((x) => x.status === 'pending' && x.instructions === 'Show the new vanity'),
    ).toBe(true);
    expect(new Set(rows.map((x) => x.job_id)).size).toBe(3);
    const jobs = await harnessSql()<{ kind: string }[]>`
      select kind from public.job where id = any(${rows.map((x) => x.job_id!)}::uuid[])`;
    expect(jobs.map((j) => j.kind)).toEqual(['render', 'render', 'render']);
  });

  it('a count of 0 or 5 makes no render', async () => {
    const before = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render where project_id = ${pA}::uuid`;
    for (const count of [0, 5]) {
      const r = await requestRenders(db(sA), { projectId: pA, tier: 'standard' }, count);
      expect(r).toEqual({ ok: false, code: 'invalid_input', renders: [] });
    }
    const after = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render where project_id = ${pA}::uuid`;
    expect(after[0]!.n).toBe(before[0]!.n);
  });
});
