// EZD-3145 AC-EZD-3145-3 (2.5D build spec "Rendering pipeline > Image rules": "Quality levels: Preview ... and Final";
// CLAUDE.md rule 4; 20261231200000_render_quality.sql). Against the lane's database: render.quality takes only preview,
// final or null; set_render_bundle records the level with the bundle and refuses a bundle render without one (nothing
// is written, so it cannot be queued as a bundle render); no render is a bundle render without a level or has a level
// without being one; the level never changes after; and a member of company B cannot read company A's render row.
// AC-EZD-3145-2: the Renders list carries the level of a bundle render.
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
import { listRenders } from './list';
import { bundleFiles } from './paths';
import { queueRender, requestRenders, setRenderBundle } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const renders = (c: SupabaseClient) => (c as unknown as SupabaseClient<Database>).storage.from('renders');
const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const scene = (width: number, samples: number) => ({
  version: 1,
  lights: [],
  camera: { position: [0.254, 1.524, -0.508], target: [2.54, 1.2192, -1.27], fov: 50 },
  output: { width, height: Math.round((width * 3) / 4), samples },
});

describe('EZD-3145 AC-EZD-3145-3 render.quality', () => {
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

  /** A pending render of company A with its three bundle files uploaded, not yet recorded. */
  async function filled(width = 1920, samples = 512) {
    const made = await requestRenders(
      db(sA),
      { projectId: pA, tier: 'standard', style: 'Golden', inputs: {}, queue: false },
      1,
    );
    if (!made.ok) throw new Error(made.code);
    const r = { tenantId: tA, projectId: pA, renderId: made.renders[0]!.renderId };
    const files = bundleFiles(r);
    await put(files.gltf, new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]));
    await put(files.materials, encode({ version: 1, entries: [] }));
    await put(files.scene, encode(scene(width, samples)));
    return r;
  }

  const row = async (id: string) =>
    (
      await harnessSql()<{ quality: string | null; kind: string | null; job_id: string | null }[]>`
        select quality, inputs ->> 'renderKind' as kind, job_id from public.render where id = ${id}::uuid`
    )[0]!;

  it('a new render has no quality; set_render_bundle records final or preview with the bundle', async () => {
    const f = await filled();
    expect((await row(f.renderId)).quality).toBeNull();
    const set = await setRenderBundle(db(sA), f.renderId, 'final');
    expect(set).toMatchObject({ ok: true, quality: 'final' });
    expect(await row(f.renderId)).toMatchObject({ quality: 'final', kind: 'bundle' });
    const p = await filled(960, 32);
    expect(await setRenderBundle(db(sA), p.renderId, 'preview')).toMatchObject({ ok: true, quality: 'preview' });
    expect((await row(p.renderId)).quality).toBe('preview');
  });

  it('a bundle render without a quality is refused and stays an unrecorded, unqueued render', async () => {
    const r = await filled();
    expect(await setRenderBundle(db(sA), r.renderId, null)).toEqual({ ok: false, code: 'render_quality_missing' });
    expect(await row(r.renderId)).toEqual({ quality: null, kind: null, job_id: null });
  });

  it('a quality other than preview or final is refused by set_render_bundle and by the column', async () => {
    const r = await filled();
    const bad = await db(sA).rpc('set_render_bundle', { p_render: r.renderId, p_quality: 'photoreal' });
    expect(bad.error?.message).toBe('invalid_input');
    expect(await row(r.renderId)).toMatchObject({ quality: null, kind: null });
    // The column itself, with the row triggers off for the one transaction (session_replication_role replica skips
    // triggers, never check constraints): only preview, final or null, and only on a bundle render.
    const direct = (set: string) =>
      harnessSql().begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx.unsafe(`update public.render set ${set} where id = '${r.renderId}'::uuid`);
      });
    await expect(
      direct(`quality = 'fast', inputs = inputs || '{"renderKind":"bundle"}'::jsonb`),
    ).rejects.toThrow(/render_quality_check/);
    await expect(direct(`quality = 'final'`)).rejects.toThrow(/render_quality_bundle/);
    await expect(direct(`inputs = inputs || '{"renderKind":"bundle"}'::jsonb`)).rejects.toThrow(
      /render_quality_bundle/,
    );
    await direct(`quality = 'final', inputs = inputs || '{"renderKind":"bundle"}'::jsonb`);
    expect(await row(r.renderId)).toMatchObject({ quality: 'final', kind: 'bundle' });
  });

  it('no render is a bundle render without a quality, nor has a quality without being one', async () => {
    const sql = harnessSql();
    const r = await filled();
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('ezd.render_bundle', ${r.renderId}, true)`;
        await tx`update public.render
          set inputs = inputs || '{"renderKind":"bundle","bundle":{}}'::jsonb where id = ${r.renderId}::uuid`;
      }),
    ).rejects.toThrow(/render_quality_bundle|render_fixed_columns/);
    expect((await row(r.renderId)).kind).toBeNull();
  });

  it("the quality never changes once recorded, and a queued bundle render keeps it", async () => {
    const r = await filled();
    expect((await setRenderBundle(db(sA), r.renderId, 'final')).ok).toBe(true);
    await expect(
      harnessSql()`update public.render set quality = 'preview' where id = ${r.renderId}::uuid`,
    ).rejects.toThrow(/render_fixed_columns/);
    const q = await queueRender(db(sA), r.renderId);
    expect(q.ok).toBe(true);
    expect((await row(r.renderId)).quality).toBe('final');
  });

  it("rule 4: a member of company B cannot read company A's render row or its quality, nor record one", async () => {
    const r = await filled();
    expect((await setRenderBundle(db(sA), r.renderId, 'preview')).ok).toBe(true);
    const own = await db(sA).from('render').select('id, quality').eq('id', r.renderId);
    expect(own.error).toBeNull();
    expect(own.data).toEqual([{ id: r.renderId, quality: 'preview' }]);
    const theirs = await db(sB).from('render').select('id, quality').eq('id', r.renderId);
    expect(theirs.error).toBeNull();
    expect(theirs.data).toEqual([]);
    // Nor can B record a quality on A's render, or write the column directly.
    const other = await filled();
    expect(await setRenderBundle(db(sB), other.renderId, 'final')).toEqual({ ok: false, code: 'render_not_found' });
    await db(sB).from('render').update({ quality: 'final' }).eq('id', other.renderId);
    await db(sA).from('render').update({ quality: 'final' }).eq('id', other.renderId);
    expect((await row(other.renderId)).quality).toBeNull();
  });

  it("AC-EZD-3145-2: the Renders list carries a bundle render's quality and none on an AI render", async () => {
    const r = await filled(960, 32);
    expect((await setRenderBundle(db(sA), r.renderId, 'preview')).ok).toBe(true);
    const ai = await requestRenders(
      db(sA),
      { projectId: pA, tier: 'standard', style: 'Golden', inputs: {}, queue: false },
      1,
    );
    if (!ai.ok) throw new Error(ai.code);
    const list = await listRenders(db(sA), pA, { kind: 'all' });
    const bundleRow = list.renders.find((x) => x.id === r.renderId);
    const aiRow = list.renders.find((x) => x.id === ai.renders[0]!.renderId);
    expect(bundleRow).toMatchObject({ bundle: true, quality: 'preview' });
    expect(aiRow).toBeDefined();
    expect(aiRow).not.toHaveProperty('quality');
  });
});
