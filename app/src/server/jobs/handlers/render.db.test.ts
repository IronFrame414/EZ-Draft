// EZD-1101 (AC-EZD-1101-1 "A queued render moves through statuses and stores its inputs"; phase-11 EZD-1101 "on
// completion a job writes the 400 px thumbnail and the 1600 px preview", "failed renders not charged"; S08 States
// "Render finished: ... row status Needs review", "Render failed: row shows error and Retry; not counted against the
// allowance"; vault/build/assumptions/EZD-1101.md Settled "Status flow", "Storage", "Thumbnail and preview", "Project
// delete"; docs/architecture.md Storage buckets: renders `<tenant_id>/<project_id>/<render_id>/full|1600|400.<ext>`).
// The render job, run in-process with a stub provider (CLAUDE.md rule 5). Expected sizes come from the long-edge rule:
// a 2000 x 1000 output gives 1600 x 800 and 400 x 200; an 800 x 600 output is never enlarged, so 800 x 600 and
// 400 x 300.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../../test-harness/storage/storage-state';
import type { Database } from '../../db/database.types';
import type { RenderImage, RenderImageRequest } from '../../renders/generate';
import { requestRender } from '../../renders/renders';
import { readObject } from '../../storage/objects';
import { JobError } from '../errors';
import { runJobs } from '../runner';

vi.mock('../kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

// The stub provider: answers what the test sets, records each call and the render's status during it.
const stub = vi.hoisted(() => ({
  next: null as null | (() => Promise<RenderImage>),
  calls: [] as { req: RenderImageRequest; statusDuring: string | null }[],
}));
vi.mock('../../renders/generate', () => ({
  generateRenderImage: async (req: RenderImageRequest) => {
    const { harnessSql: sql } = await import('../../../../test-harness/rls/fixtures');
    const [row] = await sql()<
      { status: string }[]
    >`select status from public.render where id = ${req.renderId}::uuid`;
    stub.calls.push({ req, statusDuring: row?.status ?? null });
    if (!stub.next) throw new Error('no stub image');
    return stub.next();
  },
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

async function png(width: number, height: number): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 180, b: 150 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

async function size(bytes: Uint8Array): Promise<[number, number, string | undefined]> {
  const m = await sharp(bytes).metadata();
  return [m.width!, m.height!, m.format];
}

type Row = {
  status: string;
  output_path: string | null;
  preview_path: string | null;
  thumb_path: string | null;
  cost_usd: string | null;
  error_text: string | null;
};

const row = async (id: string) =>
  (
    await harnessSql()<Row[]>`
      select status, output_path, preview_path, thumb_path, cost_usd::text, error_text
      from public.render where id = ${id}::uuid`
  )[0]!;

describe('EZD-1101 render job', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let sA: Session;
  let sListed: Session;
  let sB: Session;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = await createProjects(tA, 2);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const listed = await createMember({ tenantId: tA, scope: 'listed', listed: [pA2!] });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, a.membershipId, [
      'view_projects',
      'run_fast_renders',
      'run_photoreal_renders',
    ]);
    await setPermissions(tA, listed.membershipId, ['view_projects']);
    await setPermissions(tB, b.membershipId, ['view_projects']);
    sA = await signIn(a.email);
    sListed = await signIn(listed.email);
    sB = await signIn(b.email);
    await waitForStorageReady({ withinMs: 5000 });
  }, 120000);

  beforeEach(() => {
    stub.next = null;
    stub.calls = [];
  });

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders' and name like ${tA + '/%'}`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('renders')
          .remove(rows.map((r) => r.name));
      await harnessSql()`delete from public.job where tenant_id = any(${[tA, tB]}::uuid[])`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  async function queue(tier: 'fast' | 'photoreal' = 'fast', inputs: Record<string, unknown> = {}) {
    const r = await requestRender(db(sA), { projectId: pA, tier, style: 'Golden', inputs });
    if (!r.ok) throw new Error(r.code);
    return r;
  }

  it('AC-EZD-1101-1 a queued render runs: pending, running, needs review, with its files and cost', async () => {
    const full = await png(2000, 1000);
    stub.next = async () => ({ bytes: full, contentType: 'image/png', costUsd: 0.04 });
    const r = await queue('photoreal', { preset: 'Golden', direction: 'model' });
    expect((await row(r.renderId)).status).toBe('pending');

    const summary = await runJobs({ onlyTenantId: tA });
    // EZD-1110: the finished photoreal render queues the requester's notification email, run in the same pass.
    expect(summary.done).toBe(2);

    // The provider was called once, while the render was running, with the stored inputs.
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0]!.statusDuring).toBe('running');
    expect(stub.calls[0]!.req).toMatchObject({
      tenantId: tA,
      projectId: pA,
      renderId: r.renderId,
      jobId: r.jobId,
      tier: 'photoreal',
      modelVersionId: r.modelVersionId,
      style: 'Golden',
      inputs: { preset: 'Golden', direction: 'model' },
    });

    const dir = `${tA}/${pA}/${r.renderId}`;
    expect(await row(r.renderId)).toEqual({
      status: 'needs_review',
      output_path: `${dir}/full.png`,
      preview_path: `${dir}/1600.jpg`,
      thumb_path: `${dir}/400.jpg`,
      cost_usd: '0.0400',
      error_text: null,
    });
    const [job] = await harnessSql()<{ status: string; result: unknown }[]>`
      select status, result from public.job where id = ${r.jobId}::uuid`;
    expect(job).toEqual({
      status: 'done',
      result: {
        renderId: r.renderId,
        outputPath: `${dir}/full.png`,
        previewPath: `${dir}/1600.jpg`,
        thumbPath: `${dir}/400.jpg`,
      },
    });

    // The original is stored unchanged; the copies are JPEG on the long edge.
    const stored = await readObject(db(sA), { bucket: 'renders', path: `${dir}/full.png` });
    expect(stored).toEqual(full);
    const preview = await readObject(db(sA), { bucket: 'renders', path: `${dir}/1600.jpg` });
    const thumb = await readObject(db(sA), { bucket: 'renders', path: `${dir}/400.jpg` });
    expect(await size(preview!)).toEqual([1600, 800, 'jpeg']);
    expect(await size(thumb!)).toEqual([400, 200, 'jpeg']);

    // Project scope reads the files; a member not listed on the project and another company do not.
    expect(await readObject(db(sListed), { bucket: 'renders', path: `${dir}/400.jpg` })).toBeNull();
    expect(await readObject(db(sB), { bucket: 'renders', path: `${dir}/400.jpg` })).toBeNull();
    // Members never write render files.
    const put = await db(sA)
      .storage.from('renders')
      .upload(`${dir}/extra.jpg`, thumb!, { contentType: 'image/jpeg' });
    expect(put.error).not.toBeNull();
  });

  it('a small output is never enlarged', async () => {
    stub.next = async () => ({
      bytes: await png(800, 600),
      contentType: 'image/png',
      costUsd: 0.01,
    });
    const r = await queue();
    await runJobs({ onlyTenantId: tA });
    const dir = `${tA}/${pA}/${r.renderId}`;
    const preview = await readObject(db(sA), { bucket: 'renders', path: `${dir}/1600.jpg` });
    const thumb = await readObject(db(sA), { bucket: 'renders', path: `${dir}/400.jpg` });
    expect(await size(preview!)).toEqual([800, 600, 'jpeg']);
    expect(await size(thumb!)).toEqual([400, 300, 'jpeg']);
  });

  it('a provider failure fails the render, uncharged, after one try', async () => {
    stub.next = async () => {
      throw new JobError('render_provider_missing', { retry: false });
    };
    const r = await queue();
    const summary = await runJobs({ onlyTenantId: tA });
    expect(summary.failed).toBe(1);
    expect(stub.calls).toHaveLength(1);
    expect(await row(r.renderId)).toEqual({
      status: 'failed',
      output_path: null,
      preview_path: null,
      thumb_path: null,
      cost_usd: null,
      error_text: 'render_provider_missing',
    });
  });

  it('a plain throw also fails the render without a second provider call', async () => {
    stub.next = async () => {
      throw new Error('provider down');
    };
    const r = await queue();
    await runJobs({ onlyTenantId: tA });
    await runJobs({ onlyTenantId: tA });
    expect(stub.calls).toHaveLength(1);
    expect(await row(r.renderId)).toMatchObject({
      status: 'failed',
      cost_usd: null,
      error_text: 'handler_failed',
    });
  });

  it('a deleted project stops the job before it writes', async () => {
    const [p] = await createProjects(tA, 1);
    const r = await requestRender(db(sA), { projectId: p!, tier: 'fast' });
    if (!r.ok) throw new Error(r.code);
    stub.next = async () => {
      await harnessSql()`delete from public.project where id = ${p!}::uuid`;
      return { bytes: await png(400, 300), contentType: 'image/png', costUsd: 0.02 };
    };
    await runJobs({ onlyTenantId: tA });
    const [n] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render where id = ${r.renderId}::uuid`;
    expect(n!.n).toBe(0);
    // No file was written under the deleted project.
    const files = await harnessSql()<{ name: string }[]>`
      select name from storage.objects where bucket_id = 'renders' and name like ${`${tA}/${p!}/%`}`;
    expect(files).toEqual([]);
  });

  it('a render job whose run died (lease expired, no tries left) fails its render, uncharged', async () => {
    const r = await queue();
    await harnessSql()`update public.job set status = 'running', run_id = ${randomUUID()}::uuid, attempts = 1,
      lease_expires_at = now() - interval '1 minute' where id = ${r.jobId!}::uuid`;
    await harnessSql()`update public.render set status = 'running' where id = ${r.renderId}::uuid`;
    const { createJobsDbClient } = await import('../db');
    const expired = await createJobsDbClient().rpc('job_fail_expired', { p_only_tenant: tA });
    expect(expired.error).toBeNull();
    const [job] = await harnessSql()<{ status: string; error: string }[]>`
      select status, error from public.job where id = ${r.jobId!}::uuid`;
    expect(job).toEqual({ status: 'failed', error: 'lease_expired' });
    expect(await row(r.renderId)).toMatchObject({
      status: 'failed',
      cost_usd: null,
      error_text: 'lease_expired',
    });
  });

  it('render is safe to run twice: one provider call, the same answer', async () => {
    stub.next = async () => ({
      bytes: await png(1200, 900),
      contentType: 'image/png',
      costUsd: 0.04,
    });
    const r = await queue();
    await expectSafeToRunTwice('render', {
      payload: { renderId: r.renderId },
      job: { id: r.jobId!, tenant_id: tA, project_id: pA },
    });
    expect(stub.calls).toHaveLength(1);
    expect((await row(r.renderId)).status).toBe('needs_review');
    await harnessSql()`update public.job set status = 'done' where id = ${r.jobId}::uuid`;
  });

  it('a job that is no longer the render job changes nothing', async () => {
    stub.next = async () => ({
      bytes: await png(400, 300),
      contentType: 'image/png',
      costUsd: 0.04,
    });
    const r = await queue();
    const { getHandlers } = await import('../handlers');
    const handler = getHandlers().render!;
    const other = randomUUID();
    await expect(
      handler.run({
        job: { id: other, tenant_id: tA, project_id: pA, kind: 'render', attempts: 1 } as never,
        payload: { renderId: r.renderId },
        state: null,
        progress: async () => {},
        timeLeft: () => 60_000,
        sleep: async () => {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: 'render_job_replaced' });
    expect(stub.calls).toHaveLength(0);
    expect((await row(r.renderId)).status).toBe('pending');
    await harnessSql()`delete from public.job where id = ${r.jobId}::uuid`;
  });
});
