// EZD-1110 (S08 Layout "Renders list for this angle (status pills)"; S08 Data shown "Renders for this angle: version,
// style, tier, date, status"; S08 States "Render pending (queued / running): row shows progress and estimated time",
// "Render failed: row shows error and Retry"; vault/build/assumptions/EZD-1110.md; CLAUDE.md rule 4). The list reader on
// the local stack, with a member's session: one angle's renders newest first, the job's progress while running, a
// signed thumbnail once finished, the error only on a failed row, no cost; another company and a member outside the
// project's scope read nothing.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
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
} from '../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import type { Database } from '../db/database.types';
import { listRenders } from './list';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-1110 renders list reader', () => {
  let tA = '';
  let pA = '';
  let pA2 = '';
  let sA: Session;
  let sListed: Session;
  let sB: Session;
  let viewId = '';
  let photoId = '';
  const ids: Record<string, string> = {};

  async function insertRender(o: {
    no: number;
    status: string;
    tier?: string;
    view?: string | null;
    photo?: string | null;
    error?: string | null;
    jobProgress?: number;
    files?: boolean;
  }): Promise<string> {
    const id = randomUUID();
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    let jobId: string | null = null;
    if (o.jobProgress !== undefined) {
      const [j] = await harnessSql()<{ id: string }[]>`
        insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after, progress,
          run_id, lease_expires_at)
        values (${tA}::uuid, ${pA}::uuid, 'render', ${harnessSql().json({ renderId: id })}, 'running', 1,
          now() + interval '1 day', ${o.jobProgress}, gen_random_uuid(), now() + interval '1 day') returning id`;
      jobId = j!.id;
    }
    const dir = `${tA}/${pA}/${id}`;
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status,
        camera_view_id, site_photo_id, error_text, job_id, output_path, preview_path, thumb_path, cost_usd)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, ${v!.id}::uuid, ${o.tier ?? 'standard'}, 'Daylight', ${o.no},
        ${o.status}, ${o.view ?? null}::uuid, ${o.photo ?? null}::uuid, ${o.error ?? null}, ${jobId}::uuid,
        ${o.files ? `${dir}/full.png` : null}, ${o.files ? `${dir}/1600.jpg` : null},
        ${o.files ? `${dir}/400.jpg` : null}, ${o.files ? 0.06 : null})`;
    if (o.files) {
      const up = await adminDb()
        .storage.from('renders')
        .upload(`${dir}/400.jpg`, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          contentType: 'image/jpeg',
          upsert: true,
        });
      if (up.error) throw up.error;
    }
    return id;
  }

  beforeAll(async () => {
    tA = await createTenant();
    const tB = await createTenant();
    [pA, pA2] = await createProjects(tA, 2);
    await createProjects(tB, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const listed = await createMember({ tenantId: tA, scope: 'listed', listed: [pA2!] });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects']);
    await setPermissions(tA, listed.membershipId, ['view_projects']);
    await setPermissions(tB, b.membershipId, ['view_projects']);
    sA = await signIn(a.email);
    sListed = await signIn(listed.email);
    sB = await signIn(b.email);
    await waitForStorageReady({ withinMs: 5000 });

    const [view] = await harnessSql()<{ id: string }[]>`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tA}::uuid, ${pA}::uuid, 'Kitchen, fam rm', 'orbit', '{0,1.5,4}', '{0,1,0}', '{0,1,0}', 60)
      returning id`;
    viewId = view!.id;
    photoId = randomUUID();

    ids.done = await insertRender({ no: 1, status: 'needs_review', view: viewId, files: true });
    ids.running = await insertRender({ no: 2, status: 'running', view: viewId, jobProgress: 70 });
    ids.failed = await insertRender({
      no: 3,
      status: 'failed',
      tier: 'photoreal',
      view: viewId,
      error: 'handler_failed',
    });
    ids.photo = await insertRender({ no: 4, status: 'pending', photo: photoId });
    ids.camera = await insertRender({ no: 5, status: 'pending' });
  }, 120000);

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders' and name like ${tA + '/%'}`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('renders')
          .remove(rows.map((r) => r.name));
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it("S08 Layout: a saved view's renders, newest first, with progress, thumbnail and error as the spec lists", async () => {
    const list = await listRenders(db(sA), pA, { kind: 'view', cameraViewId: viewId });
    expect(list.nextRenderNo).toBe(6);
    expect(list.renders.map((r) => [r.renderNo, r.status])).toEqual([
      [3, 'failed'],
      [2, 'running'],
      [1, 'needs_review'],
    ]);
    const [failed, running, done] = list.renders;
    expect(failed).toMatchObject({
      tier: 'photoreal',
      errorText: 'handler_failed',
      progress: null,
      thumbUrl: null,
    });
    expect(running).toMatchObject({ progress: 70, errorText: null, thumbUrl: null });
    expect(done).toMatchObject({
      style: 'Daylight',
      tier: 'standard',
      progress: null,
      errorText: null,
    });
    expect(done!.thumbUrl).toMatch(/\/storage\/v1\/object\/sign\/renders\/.+\/400\.jpg\?token=/);
    // No money field in the list.
    expect(Object.keys(done!).sort()).toEqual(
      [
        'createdAt',
        'errorText',
        'id',
        'modelChanged',
        'name',
        'outOfDate',
        'progress',
        'renderNo',
        'status',
        'style',
        'thumbUrl',
        'tier',
      ].sort(),
    );
  });

  it('a site photo, an unsaved camera and all renders read their own rows', async () => {
    const photo = await listRenders(db(sA), pA, { kind: 'photo', sitePhotoId: photoId });
    expect(photo.renders.map((r) => r.id)).toEqual([ids.photo]);
    expect(photo.renders[0]!.progress).toBe(0);
    const camera = await listRenders(db(sA), pA, { kind: 'camera' });
    expect(camera.renders.map((r) => r.id)).toEqual([ids.camera]);
    const all = await listRenders(db(sA), pA, { kind: 'all' });
    expect(all.renders.map((r) => r.renderNo)).toEqual([5, 4, 3, 2, 1]);
  });

  it('CLAUDE.md rule 4: another company and a member outside the project read nothing', async () => {
    for (const s of [sB, sListed]) {
      const list = await listRenders(db(s), pA, { kind: 'all' });
      expect(list).toEqual({ renders: [], nextRenderNo: 1 });
    }
  });
});
