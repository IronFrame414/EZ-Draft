// EZD-1107 (AC-EZD-1107-1 "An unaligned photo + text render runs with no alignment step"; S08 Decision 5 "Camera
// matching is optional. A photo plus text instruction renders with no alignment step"; S08 Validation "A site-photo
// render keeps the photo's angle"; vault/build/assumptions/EZD-1107.md). A site-photo render with a typed instruction,
// no alignment in its inputs and no guide uploaded runs to Needs review: the photo's display copy is the guide the
// provider gets. The render job runs for real on the AI stub recordings (AI_MODE=stub, rule 5).
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearStubRecordings, lastStubRequests } from '../../ai/test-harness/stub';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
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
import { saveRenderModelsSettings } from '../../render-settings/render-settings';
import { queueRender, requestRender } from '../../renders/renders';
import { MEDIA_BUCKET, sitePhotoDisplayPath } from '../../site-photos/paths';
import { runJobs } from '../runner';

vi.mock('../kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

async function pixels(bytes: Uint8Array) {
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: Buffer.from(data).toString('base64') };
}

describe('EZD-1107 an unaligned photo + text render', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let pA = '';
  let sA: Session;
  let photoId = '';
  let photo: Uint8Array;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, [
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
      'settings_render_models',
      'see_company_costs',
    ]);
    sA = await signIn(a.email);
    await waitForStorageReady({ withinMs: 5000 });
    const saved = await saveRenderModelsSettings(db(sA), {
      tiers: (['fast', 'standard', 'photoreal'] as const).map((tier) => ({
        tier,
        model: 'stub-image-1k',
        costUsdPerRender: 0.1,
      })),
    });
    expect(saved.ok).toBe(true);
    // A site photo (source_file of kind photo) with its display copy, as EZD-1106's upload and job leave it.
    const [row] = await harnessSql()<{ id: string }[]>`
      with n as (select gen_random_uuid() as id)
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes, uploaded_at)
      select n.id, ${tA}::uuid, ${pA}::uuid, 'photo', ${tA} || '/' || ${pA} || '/' || n.id, 'IMG_2041.HEIC',
        'image/heic', 100, now()
      from n
      returning id`;
    photoId = row!.id;
    photo = new Uint8Array(
      await sharp({ create: { width: 8, height: 6, channels: 3, background: { r: 200, g: 90, b: 30 } } })
        .jpeg({ quality: 100 })
        .toBuffer(),
    );
    const up = await adminDb()
      .storage.from(MEDIA_BUCKET)
      .upload(sitePhotoDisplayPath(tA, pA, photoId), photo, { contentType: 'image/jpeg' });
    if (up.error) throw up.error;
  }, 120000);

  beforeEach(() => clearStubRecordings());

  afterAll(async () => {
    try {
      for (const bucket of ['renders', MEDIA_BUCKET]) {
        const rows = await harnessSql()<{ name: string }[]>`
          select name from storage.objects where bucket_id = ${bucket} and name like ${tA + '/%'}`;
        if (rows.length > 0)
          await adminDb()
            .storage.from(bucket)
            .remove(rows.map((r) => r.name));
      }
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-1107-1 runs to Needs review with the photo as its guide and no alignment input', async () => {
    const r = await requestRender(db(sA), {
      projectId: pA,
      tier: 'photoreal',
      sitePhotoId: photoId,
      instructions: 'warm afternoon light',
      inputs: { direction: 'type' },
      queue: false,
    });
    if (!r.ok) throw new Error(r.code);
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);
    const summary = await runJobs({ onlyTenantId: tA });
    // EZD-1110: the finished photoreal render also queues the requester's notification email (same pass).
    expect(summary.done).toBe(2);

    const requests = lastStubRequests('stub');
    expect(requests).toHaveLength(1);
    const body = JSON.parse(requests[0]!.bodyText!);
    expect(body.instruction).toContain('warm afternoon light');
    // The photo itself guides the render (its angle kept); no mask was sent.
    expect(await pixels(Buffer.from(body.image.data, 'base64'))).toEqual(await pixels(photo));
    expect(body.mask).toBeUndefined();

    const [row] = await harnessSql()<{ status: string; error_text: string | null; inputs: unknown }[]>`
      select status, error_text, inputs from public.render where id = ${r.renderId}::uuid`;
    expect(row).toEqual({ status: 'needs_review', error_text: null, inputs: { direction: 'type' } });
  });

  it("a photo that is not the project's photo source file gives no guide", async () => {
    const r = await requestRender(db(sA), {
      projectId: pA,
      tier: 'photoreal',
      sitePhotoId: '00000000-0000-4000-8000-000000000001',
      instructions: 'warm afternoon light',
      queue: false,
    });
    if (!r.ok) throw new Error(r.code);
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);
    await runJobs({ onlyTenantId: tA });
    expect(lastStubRequests('stub')).toEqual([]);
    const [row] = await harnessSql()<{ status: string; error_text: string | null }[]>`
      select status, error_text from public.render where id = ${r.renderId}::uuid`;
    expect(row).toEqual({ status: 'failed', error_text: 'render_guide_missing' });
  });
});
