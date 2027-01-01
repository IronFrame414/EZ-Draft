// EZD-3138 AC-EZD-3138-3 (ticket "The server checks scene.json against a schema before the job is queued"; CLAUDE.md
// rule 4; 20261226120000_render_bundle_scene.sql). Against the lane's storage: a bundle render's bundle/scene.json is
// signed for its requester like the other two files; renderSceneValid reads it under the caller's session and checks it
// against the schema (a missing camera, a size of 0 or an unknown field is not valid; an empty light list is); company
// B cannot read company A's scene.json, so it never reads as valid for them; set_render_bundle needs all three files.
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
import { bundleFiles } from './paths';
import { renderSceneValid, requestRenders, setRenderBundle } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const renders = (c: SupabaseClient) => (c as unknown as SupabaseClient<Database>).storage.from('renders');
const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const VALID = {
  version: 1,
  lights: [],
  camera: { position: [0.254, 1.524, -0.508], target: [2.54, 1.2192, -1.27], fov: 50 },
  output: { width: 1920, height: 1440 },
};

describe('EZD-3138 AC-EZD-3138-3 scene.json in storage', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let sA: Session;
  let sB: Session;
  const stored: string[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    await createProjects(tB, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'run_standard_renders']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'run_standard_renders']);
    sA = await signIn(a.email);
    sB = await signIn(b.email);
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

  async function put(p: string, bytes: Uint8Array) {
    const signed = await renders(sA.serverDb).createSignedUploadUrl(p);
    expect(signed.error, p).toBeNull();
    const up = await renders(sA.serverDb).uploadToSignedUrl(
      p,
      signed.data!.token,
      new Blob([bytes as BlobPart], { type: 'application/json' }),
      { contentType: 'application/json' },
    );
    expect(up.error, p).toBeNull();
    stored.push(p);
  }

  async function withScene(scene: unknown | null) {
    const made = await requestRenders(
      db(sA),
      { projectId: pA, tier: 'standard', style: 'Golden', inputs: {}, queue: false },
      1,
    );
    if (!made.ok) throw new Error(made.code);
    const r = { tenantId: tA, projectId: pA, renderId: made.renders[0]!.renderId };
    if (scene !== null) await put(bundleFiles(r).scene, encode(scene));
    return r;
  }

  it('a valid scene.json with no lights reads as valid for its own company', async () => {
    const r = await withScene(VALID);
    expect(await renderSceneValid(db(sA), r)).toBe(true);
  });

  it('a missing camera, a size of 0, an unknown field and no file read as not valid', async () => {
    const noCamera = Object.fromEntries(Object.entries(VALID).filter(([k]) => k !== 'camera'));
    for (const scene of [noCamera, { ...VALID, output: { width: 0, height: 1440 } }, { ...VALID, extra: true }, null]) {
      const r = await withScene(scene);
      expect(await renderSceneValid(db(sA), r), JSON.stringify(scene)).toBe(false);
    }
  });

  it("rule 4: company B cannot read company A's scene.json, so it is never valid for them", async () => {
    const r = await withScene(VALID);
    const path = bundleFiles(r).scene;
    expect((await renders(sB.serverDb).download(path)).data).toBeNull();
    expect(await renderSceneValid(db(sB), r)).toBe(false);
    // Nor can B sign an upload into A's bundle folder.
    expect((await renders(sB.serverDb).createSignedUploadUrl(path)).error).not.toBeNull();
  });

  it('set_render_bundle needs scene.json with the other two files', async () => {
    const r = await withScene(null);
    const files = bundleFiles(r);
    await put(files.gltf, new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]));
    await put(files.materials, encode({ version: 1, entries: [] }));
    expect(await setRenderBundle(db(sA), r.renderId, 'final')).toEqual({ ok: false, code: 'render_bundle_missing' });
    await put(files.scene, encode(VALID));
    expect(await setRenderBundle(db(sA), r.renderId, 'final')).toEqual({
      ok: true,
      renderId: r.renderId,
      gltf: files.gltf,
      materials: files.materials,
      scene: files.scene,
      quality: 'final',
    });
  });
});
