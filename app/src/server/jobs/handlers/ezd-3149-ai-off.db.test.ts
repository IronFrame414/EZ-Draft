// EZD-3149 (AC-EZD-3149-1 "With the switch off, a request or a retry for an AI render is refused with a code and stores
// no render row, a render job for a non-bundle render fails without calling any provider or stub adapter, and nothing
// is charged"; server/renders/ai-switch.ts). On the local database with the job runner in-process:
// - a non-bundle render queued while the switch was on, run with it off, fails ai_renders_off, uncharged (no cost), and
//   the image step (server/renders/generate.ts, stubbed here as a spy) is never called;
// - Regenerate, Fix marked area (start and queue) and Rerun with tweak of a non-bundle render are refused with
//   ai_renders_off and make no render row.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../test-harness/rls/fixtures';
import type { Database } from '../../db/database.types';
import { queueFix, regenerate, renderSettings, startFix } from '../../renders/regenerate';
import { requestRender } from '../../renders/renders';
import { runJobs } from '../runner';

vi.mock('../kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));
const image = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../../renders/generate', () => ({
  generateRenderImage: async () => {
    image.calls += 1;
    throw new Error('the image step ran');
  },
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

const renderCount = async (projectId: string) =>
  Number(
    (
      await harnessSql()<{ n: string }[]>`
        select count(*)::text as n from public.render where project_id = ${projectId}::uuid`
    )[0]!.n,
  );

describe('EZD-3149 AI client renders off: the job and the copies', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let pA = '';
  let sA: Session;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'run_fast_renders']);
    sA = await signIn(a.email);
  }, 120000);

  afterEach(() => {
    vi.unstubAllEnvs();
    image.calls = 0;
  });

  afterAll(async () => {
    try {
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-3149-1 a non-bundle render job fails ai_renders_off, uncharged, with no image step', async () => {
    const r = await requestRender(db(sA), { projectId: pA!, tier: 'fast', style: 'Golden', inputs: {} });
    if (!r.ok) throw new Error(r.code);
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    const summary = await runJobs({ onlyTenantId: tA });
    expect(summary.failed).toBe(1);
    expect(image.calls).toBe(0);
    const [row] = await harnessSql()<
      { status: string; cost_usd: string | null; output_path: string | null; error_text: string | null }[]
    >`select status, cost_usd::text, output_path, error_text from public.render where id = ${r.renderId}::uuid`;
    expect(row).toEqual({
      status: 'failed',
      cost_usd: null,
      output_path: null,
      error_text: 'ai_renders_off',
    });
    const [job] = await harnessSql()<{ status: string; attempts: number }[]>`
      select status, attempts from public.job where id = ${r.jobId}::uuid`;
    expect(job).toEqual({ status: 'failed', attempts: 1 });
  });

  it('AC-EZD-3149-1 Regenerate, Fix marked area and Rerun with tweak of a non-bundle render make no row', async () => {
    const src = await requestRender(db(sA), { projectId: pA!, tier: 'fast', style: null, inputs: {}, queue: false });
    if (!src.ok) throw new Error(src.code);
    // The refusal comes before the source's state is looked at, so an unfinished source shows it as well.
    vi.stubEnv('AI_CLIENT_RENDERS', 'yes');
    const before = await renderCount(pA!);
    const o = { projectId: pA!, sourceId: src.renderId };
    expect(await regenerate(db(sA), o)).toEqual({ ok: false, code: 'ai_renders_off' });
    expect(await startFix(db(sA), { ...o, instructions: 'make it blue' })).toEqual({
      ok: false,
      code: 'ai_renders_off',
    });
    expect(await queueFix(db(sA), { ...o, renderId: src.renderId })).toEqual({
      ok: false,
      code: 'ai_renders_off',
    });
    expect(await renderSettings(db(sA), o)).toBeNull();
    expect(await renderCount(pA!)).toBe(before);

    // With the switch on the same source's settings are answered again (the path is kept).
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    expect((await renderSettings(db(sA), o))?.renderId).toBe(src.renderId);
  });
});
