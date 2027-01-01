// EZD-3137 AC-EZD-3137-3 (CLAUDE.md rule 4; 20261225210000_render_bundle.sql storage_renders_bundle_insert,
// set_render_bundle; storage_renders_select for reads). A bundle folder renders/<tenant>/<project>/<render>/bundle/ is
// written only through an upload the server signs for the member who requested the render, while it is pending and not
// yet queued and while they hold its tier's Run renders switch; a member of company A gets no upload or download link
// for company B's bundle folder; a member without the permission to run renders is refused.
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
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import type { Database } from '../db/database.types';
import { bundleFiles } from './paths';
import { requestRenders, setRenderBundle } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const renders = (c: SupabaseClient) =>
  (c as unknown as SupabaseClient<Database>).storage.from('renders');
const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
const JSON_BYTES = new TextEncoder().encode('{"version":1,"entries":[]}');
// EZD-3138: the third bundle file, a valid scene.json (lib/renders/scene-schema.ts) with no lights.
const SCENE_BYTES = new TextEncoder().encode(
  '{"version":1,"lights":[],"camera":{"position":[0,1.5,0],"target":[1,1.2,-1],"fov":50},"output":{"width":1920,"height":1440}}',
);

describe('EZD-3137 AC-EZD-3137-3 bundle uploads and downloads', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let requester: Member;
  let sReq: Session;
  let sColleague: Session;
  let sOther: Session;
  let sViewer: Session;
  const stored: string[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    requester = await createMember({ tenantId: tA, scope: 'all' });
    const colleague = await createMember({ tenantId: tA, scope: 'all' });
    const viewer = await createMember({ tenantId: tA, scope: 'all' });
    const other = await createMember({ tenantId: tB, scope: 'all' });
    const all = ['view_projects', 'run_fast_renders', 'run_standard_renders', 'run_photoreal_renders'] as const;
    await setPermissions(tA, requester.membershipId, all);
    await setPermissions(tA, colleague.membershipId, all);
    await setPermissions(tA, viewer.membershipId, ['view_projects']);
    await setPermissions(tB, other.membershipId, all);
    sReq = await signIn(requester.email);
    sColleague = await signIn(colleague.email);
    sViewer = await signIn(viewer.email);
    sOther = await signIn(other.email);
    await waitForStorageReady({ withinMs: 5000 });
  }, 120000);

  afterAll(async () => {
    try {
      if (stored.length > 0) await adminDb().storage.from('renders').remove(stored);
      await harnessSql()`delete from public.job where tenant_id = any(${[tA, tB]}::uuid[])`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  async function unqueued(s: Session, projectId: string) {
    const r = await requestRenders(db(s), { projectId, tier: 'standard', inputs: {}, queue: false }, 1);
    if (!r.ok) throw new Error(r.code);
    return r.renders[0]!;
  }

  async function put(s: Session, p: string, bytes: Uint8Array, contentType: string) {
    const signed = await renders(s.serverDb).createSignedUploadUrl(p);
    expect(signed.error, p).toBeNull();
    const up = await renders(s.serverDb).uploadToSignedUrl(
      p,
      signed.data!.token,
      new Blob([bytes as BlobPart], { type: contentType }),
      { contentType },
    );
    expect(up.error, p).toBeNull();
    stored.push(p);
  }

  async function filled(s: Session, t: string, p: string) {
    const r = await unqueued(s, p);
    const files = bundleFiles({ tenantId: t, projectId: p, renderId: r.renderId });
    await put(s, files.gltf, GLB, 'model/gltf-binary');
    await put(s, files.materials, JSON_BYTES, 'application/json');
    await put(s, files.scene, SCENE_BYTES, 'application/json');
    return { ...r, files };
  }

  it('the requester has the server sign both bundle files of their unqueued render and records them', async () => {
    const r = await filled(sReq, tA, pA);
    expect(await setRenderBundle(db(sReq), r.renderId, 'final')).toEqual({
      ok: true,
      renderId: r.renderId,
      gltf: r.files.gltf,
      materials: r.files.materials,
      scene: r.files.scene,
      quality: 'final',
    });
    // Their own company's member reads it through a signed link.
    const link = await renders(sReq.serverDb).createSignedUrl(r.files.gltf, 60);
    expect(link.error).toBeNull();
  });

  it("rule 4: company A gets no upload or download link for company B's bundle folder", async () => {
    const theirs = await filled(sOther, tB, pB);
    for (const p of [theirs.files.gltf, theirs.files.materials, theirs.files.scene]) {
      expect((await renders(sReq.serverDb).createSignedUploadUrl(p)).error, p).not.toBeNull();
      const down = await renders(sReq.serverDb).createSignedUrl(p, 60);
      expect(down.data?.signedUrl ?? null, p).toBeNull();
      expect((await renders(sReq.serverDb).download(p)).data, p).toBeNull();
    }
    expect(await setRenderBundle(db(sReq), theirs.renderId, 'final')).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    // Nor under company A's own prefix with B's render id.
    const mine = bundleFiles({ tenantId: tA, projectId: pA, renderId: theirs.renderId });
    expect((await renders(sReq.serverDb).createSignedUploadUrl(mine.gltf)).error).not.toBeNull();
    // And the other way: company B on company A's render.
    const ours = await unqueued(sReq, pA);
    const ourFiles = bundleFiles({ tenantId: tA, projectId: pA, renderId: ours.renderId });
    expect((await renders(sOther.serverDb).createSignedUploadUrl(ourFiles.gltf)).error).not.toBeNull();
    expect((await renders(sOther.serverDb).createSignedUploadUrl(ourFiles.materials)).error).not.toBeNull();
    expect((await renders(sOther.serverDb).createSignedUploadUrl(ourFiles.scene)).error).not.toBeNull();
  });

  it('a member without the permission to run renders is refused; so are a colleague, a plain upload and another name', async () => {
    const r = await unqueued(sReq, pA);
    const files = bundleFiles({ tenantId: tA, projectId: pA, renderId: r.renderId });
    // A member who may view the project but not run renders cannot request one, sign its files or record them.
    expect(
      await requestRenders(db(sViewer), { projectId: pA, tier: 'standard', inputs: {}, queue: false }, 1),
    ).toMatchObject({ ok: false, code: 'permission_denied' });
    for (const p of [files.gltf, files.materials, files.scene]) {
      expect((await renders(sViewer.serverDb).createSignedUploadUrl(p)).error, p).not.toBeNull();
      expect((await renders(sColleague.serverDb).createSignedUploadUrl(p)).error, p).not.toBeNull();
      expect((await renders(sReq.browserDb).createSignedUploadUrl(p)).error, p).not.toBeNull();
    }
    expect(await setRenderBundle(db(sViewer), r.renderId, 'final')).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setRenderBundle(db(sColleague), r.renderId, 'final')).toEqual({ ok: false, code: 'render_not_found' });
    const dir = `${tA}/${pA}/${r.renderId}/bundle`;
    // EZD-3138: scene.json is a bundle file now; other names stay refused.
    for (const name of ['model.gltf', 'scene.jsn', 'other/model.glb', 'model.glb.png', 'other/scene.json']) {
      expect((await renders(sReq.serverDb).createSignedUploadUrl(`${dir}/${name}`)).error, name).not.toBeNull();
    }
    expect(
      (await renders(sReq.serverDb).upload(files.gltf, GLB, { contentType: 'model/gltf-binary' })).error,
    ).not.toBeNull();
    // The requester loses Run standard renders: nothing more is signed or recorded.
    await setPermissions(tA, requester.membershipId, ['view_projects', 'run_fast_renders']);
    const after = await signIn(requester.email);
    expect((await renders(after.serverDb).createSignedUploadUrl(files.gltf)).error).not.toBeNull();
    expect(await setRenderBundle(db(after), r.renderId, 'final')).toEqual({ ok: false, code: 'permission_denied' });
    await setPermissions(tA, requester.membershipId, [
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
    ]);
  });
});
