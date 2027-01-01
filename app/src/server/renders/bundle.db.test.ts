// EZD-3137 AC-EZD-3137-2 (2.5D build spec "Flow of one render" steps 2 and 3: the render job carries the glTF and the
// materials file, then "The job goes to a queue"; 20261225210000_render_bundle.sql). A bundle render, as the Render
// press makes it (renders/route.ts start, the two signed uploads, queue): one render row with its model version, the
// two bundle paths under that render's own folder and status pending, and one render job; the job cannot be queued
// before both files are uploaded. The render job never calls an AI provider for it (jobs/handlers/render.ts), and a
// render's other inputs still never change (render_touch).
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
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
import { runJobs } from '../jobs/runner';
import { bundleFiles } from './paths';
import { regenerate } from './regenerate';
import { queueRender, requestRenders, setRenderBundle } from './renders';
import { readObject } from '../storage/objects';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));
// The AI provider path: must never be reached for a bundle render.
const provider = vi.hoisted(() => ({ calls: 0 }));
vi.mock('./generate', () => ({
  generateRenderImage: async () => {
    provider.calls += 1;
    throw new Error('provider called');
  },
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const renders = (c: SupabaseClient) =>
  (c as unknown as SupabaseClient<Database>).storage.from('renders');
const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
const JSON_BYTES = new TextEncoder().encode('{"version":1,"entries":[]}');
// EZD-3138: the third bundle file, a valid scene.json (lib/renders/scene-schema.ts) with no lights.
const SCENE_BYTES = new TextEncoder().encode(
  '{"version":1,"lights":[],"camera":{"position":[0,1.5,0],"target":[1,1.2,-1],"fov":50},"output":{"width":1920,"height":1440}}',
);
const INPUTS = { style: 'Golden', direct: { fromModel: true } };

describe('EZD-3137 AC-EZD-3137-2 a bundle render', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let pA = '';
  let sA: Session;
  const stored: string[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'run_standard_renders']);
    sA = await signIn(a.email);
    await waitForStorageReady({ withinMs: 5000 });
  }, 120000);

  afterAll(async () => {
    try {
      if (stored.length > 0) await adminDb().storage.from('renders').remove(stored);
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  async function put(p: string, bytes: Uint8Array, contentType: string) {
    const signed = await renders(sA.serverDb).createSignedUploadUrl(p);
    expect(signed.error, p).toBeNull();
    const up = await renders(sA.serverDb).uploadToSignedUrl(
      p,
      signed.data!.token,
      new Blob([bytes as BlobPart], { type: contentType }),
      { contentType },
    );
    expect(up.error, p).toBeNull();
    stored.push(p);
  }

  const renderRow = async (id: string) =>
    (
      await harnessSql()<
        { status: string; model_version_id: string | null; inputs: Record<string, unknown>; job_id: string | null }[]
      >`select status, model_version_id, inputs, job_id from public.render where id = ${id}::uuid`
    )[0]!;
  const jobsOf = async (renderId: string) =>
    harnessSql()<{ id: string; kind: string; status: string; error: string | null }[]>`
      select id, kind, status, error from public.job
      where tenant_id = ${tA}::uuid and payload ->> 'renderId' = ${renderId}`;

  async function start() {
    const made = await requestRenders(
      db(sA),
      { projectId: pA, tier: 'standard', style: 'Golden', inputs: INPUTS, queue: false },
      1,
    );
    if (!made.ok) throw new Error(made.code);
    return made.renders[0]!;
  }

  it('is one pending row with its model version and both bundle paths in its folder, and one render job', async () => {
    const r = await start();
    const files = bundleFiles({ tenantId: tA, projectId: pA, renderId: r.renderId });
    expect(files).toEqual({
      gltf: `${tA}/${pA}/${r.renderId}/bundle/model.glb`,
      materials: `${tA}/${pA}/${r.renderId}/bundle/materials.json`,
      scene: `${tA}/${pA}/${r.renderId}/bundle/scene.json`,
    });
    // Not yet uploaded: the bundle cannot be recorded, so nothing is queued.
    expect(await setRenderBundle(db(sA), r.renderId, 'final')).toEqual({ ok: false, code: 'render_bundle_missing' });
    await put(files.gltf, GLB, 'model/gltf-binary');
    expect(await setRenderBundle(db(sA), r.renderId, 'final')).toEqual({ ok: false, code: 'render_bundle_missing' });
    expect(await jobsOf(r.renderId)).toEqual([]);
    await put(files.materials, JSON_BYTES, 'application/json');
    // EZD-3138: and the third file, scene.json.
    expect(await setRenderBundle(db(sA), r.renderId, 'final')).toEqual({ ok: false, code: 'render_bundle_missing' });
    expect(await jobsOf(r.renderId)).toEqual([]);
    await put(files.scene, SCENE_BYTES, 'application/json');

    expect((await setRenderBundle(db(sA), r.renderId, 'final')).ok).toBe(true);
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);

    const row = await renderRow(r.renderId);
    expect(row.status).toBe('pending');
    expect(row.model_version_id).toBe(r.modelVersionId);
    expect(row.model_version_id).not.toBeNull();
    expect(row.inputs).toEqual({
      ...INPUTS,
      renderKind: 'bundle',
      bundle: { gltf: files.gltf, materials: files.materials, scene: files.scene },
    });
    const jobs = await jobsOf(r.renderId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ id: q.jobId, kind: 'render' });
    expect(row.job_id).toBe(q.jobId);
    // Both files were in storage before the job existed.
    const [order] = await harnessSql()<{ uploaded_first: boolean }[]>`
      select (select max(o.created_at) from storage.objects o
              where o.bucket_id = 'renders' and o.name = any(${[files.gltf, files.materials, files.scene]}::text[]))
             <= (select j.created_at from public.job j where j.id = ${q.jobId}::uuid) as uploaded_first`;
    expect(order!.uploaded_first).toBe(true);
    // Queued, the bundle is not recorded again.
    expect(await setRenderBundle(db(sA), r.renderId, 'final')).toEqual({ ok: false, code: 'render_already_queued' });
  });

  // EZD-3144: the app's job runner no longer takes a bundle render's job at all; it waits for a worker.
  it('the render job sends a bundle render to no AI provider: the job runner leaves it queued, uncharged', async () => {
    const r = await start();
    const files = bundleFiles({ tenantId: tA, projectId: pA, renderId: r.renderId });
    await put(files.gltf, GLB, 'model/gltf-binary');
    await put(files.materials, JSON_BYTES, 'application/json');
    await put(files.scene, SCENE_BYTES, 'application/json');
    expect((await setRenderBundle(db(sA), r.renderId, 'final')).ok).toBe(true);
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);
    provider.calls = 0;
    await runJobs({ onlyTenantId: tA });
    expect(provider.calls).toBe(0);
    const [job] = await jobsOf(r.renderId);
    expect(job).toMatchObject({ status: 'queued' });
    const [row] = await harnessSql()<{ status: string; cost_usd: string | null }[]>`
      select status, cost_usd::text from public.render where id = ${r.renderId}::uuid`;
    expect(row).toEqual({ status: 'pending', cost_usd: null });
  });

  it('Regenerate of a bundle render copies its three files into the new render folder and records them there', async () => {
    const r = await start();
    const files = bundleFiles({ tenantId: tA, projectId: pA, renderId: r.renderId });
    await put(files.gltf, GLB, 'model/gltf-binary');
    await put(files.materials, JSON_BYTES, 'application/json');
    await put(files.scene, SCENE_BYTES, 'application/json');
    expect((await setRenderBundle(db(sA), r.renderId, 'final')).ok).toBe(true);
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);
    // As if the worker had finished it.
    const dir = `${tA}/${pA}/${r.renderId}`;
    await harnessSql()`update public.render set status = 'running' where id = ${r.renderId}::uuid`;
    await harnessSql()`update public.render set status = 'needs_review', output_path = ${dir + '/full.png'},
      preview_path = ${dir + '/1600.jpg'}, thumb_path = ${dir + '/400.jpg'} where id = ${r.renderId}::uuid`;
    const again = await regenerate(db(sA), { projectId: pA, sourceId: r.renderId });
    if (!again.ok) throw new Error(again.code);
    const copy = bundleFiles({ tenantId: tA, projectId: pA, renderId: again.renderId });
    stored.push(copy.gltf, copy.materials, copy.scene);
    expect((await renderRow(again.renderId)).inputs).toEqual({
      ...INPUTS,
      renderKind: 'bundle',
      bundle: { gltf: copy.gltf, materials: copy.materials, scene: copy.scene },
    });
    expect(await readObject(db(sA), { bucket: 'renders', path: copy.gltf })).toEqual(GLB);
    expect(await readObject(db(sA), { bucket: 'renders', path: copy.materials })).toEqual(JSON_BYTES);
    expect(await readObject(db(sA), { bucket: 'renders', path: copy.scene })).toEqual(SCENE_BYTES);
  });

  it('a render cannot be requested with the bundle keys in its inputs, so none skips the uploads or names another folder', async () => {
    for (const inputs of [
      { renderKind: 'bundle' },
      { bundle: { gltf: 'x/y/z/bundle/model.glb', materials: 'x/y/z/bundle/materials.json' } },
    ]) {
      expect(
        await requestRenders(db(sA), { projectId: pA, tier: 'standard', inputs, queue: true }, 1),
      ).toMatchObject({ ok: false, code: 'invalid_input' });
    }
  });

  it("a render's inputs still never change outside set_render_bundle", async () => {
    const r = await start();
    await expect(
      harnessSql()`update public.render set inputs = inputs || '{"renderKind":"bundle","bundle":{}}'::jsonb
        where id = ${r.renderId}::uuid`,
    ).rejects.toThrow(/render_fixed_columns/);
  });
});
