// EZD-1113 (AC-EZD-1113-2 "Fix, Regenerate and Rerun each create a new render with previous_render_id set";
// vault/build/assumptions/EZD-1113.md Settled "Fix, Regenerate, Rerun": "Fix: previous output, painted mask, optional
// instruction, same tier. Regenerate: same inputs. Rerun with tweak: opens S08 setup with the settings copied. Each is a
// new row with previous_render_id, the same code and the next render_no; each needs the tier's render permission";
// S08b Validation "Fix marked area requires a mask"; CLAUDE.md rule 4). On the local stack with members' sessions.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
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
import { queueFix, regenerate, renderSettings, startFix } from './regenerate';
import { requestRender } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

// The source render's full output: a 24 x 16 px image (the Fix guide and the mask frame take its size).
const OUT_W = 24;
const OUT_H = 16;

type Row = {
  id: string;
  code: string | null;
  render_no: number;
  previous_render_id: string | null;
  tier: string;
  status: string;
  job_id: string | null;
  instructions: string | null;
  style: string | null;
  camera_view_id: string | null;
  mask: string | null;
  inputs: unknown;
};

describe('EZD-1113 Fix, Regenerate and Rerun make new versions', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let versionId = '';
  let viewId = '';
  let sA: Session;
  let sFastOnly: Session;
  let sB: Session;
  let fullPng: Uint8Array;
  const guideBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const stored: string[] = [];

  const rowOf = async (id: string): Promise<Row> => {
    const [row] = await harnessSql()<Row[]>`
      select id, code, render_no, previous_render_id, tier, status, job_id, instructions, style, camera_view_id, mask,
        inputs
      from public.render where id = ${id}::uuid`;
    return row!;
  };
  const maxNo = async (): Promise<number> => {
    const [row] = await harnessSql()<{ n: number | null }[]>`
      select max(render_no)::int as n from public.render where project_id = ${pA}::uuid`;
    return row!.n ?? 0;
  };
  const exists = async (path: string): Promise<boolean> => {
    const [row] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from storage.objects where bucket_id = 'renders' and name = ${path}`;
    return row!.n === 1;
  };
  const upload = async (path: string, bytes: Uint8Array, type: string) => {
    const up = await adminDb().storage.from('renders').upload(path, bytes, { contentType: type, upsert: true });
    if (up.error) throw up.error;
    stored.push(path);
  };

  async function source(o: {
    finished?: boolean;
    mask?: boolean;
    guide?: boolean;
  }): Promise<string> {
    const id = randomUUID();
    const dir = `${tA}/${pA}/${id}`;
    const finished = o.finished ?? true;
    const no = ((await maxNo()) ?? 0) + 1;
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, instructions, render_no,
        status, camera_view_id, inputs, output_path, preview_path, thumb_path, mask, code, name)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, ${versionId}::uuid, 'standard', 'Golden', 'warm light', ${no},
        ${finished ? 'needs_review' : 'running'}, ${viewId}::uuid,
        ${harnessSql().json({ style: 'Golden', direct: { fromModel: true, taps: [], instruction: 'warm light', mask: null } } as never)},
        ${finished ? `${dir}/full.png` : null}, ${finished ? `${dir}/1600.jpg` : null},
        ${finished ? `${dir}/400.jpg` : null}, ${o.mask ? `${dir}/mask.png` : null}, 'K01', 'Kitchen from family room')`;
    if (finished) await upload(`${dir}/full.png`, fullPng, 'image/png');
    if (o.guide) await upload(`${dir}/guide.png`, guideBytes, 'image/png');
    if (o.mask) await upload(`${dir}/mask.png`, guideBytes, 'image/png');
    return id;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    await createProjects(tB, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const fastOnly = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'run_standard_renders']);
    await setPermissions(tA, fastOnly.membershipId, ['view_projects', 'run_fast_renders']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'run_standard_renders']);
    sA = await signIn(a.email);
    sFastOnly = await signIn(fastOnly.email);
    sB = await signIn(b.email);
    await waitForStorageReady({ withinMs: 5000 });
    fullPng = new Uint8Array(
      await sharp({ create: { width: OUT_W, height: OUT_H, channels: 3, background: '#336699' } })
        .png()
        .toBuffer(),
    );
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    versionId = v!.id;
    const [cv] = await harnessSql()<{ id: string }[]>`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tA}::uuid, ${pA}::uuid, 'Kitchen', 'orbit', '{60,60,54}', '{60,60,40}', '{0,0,1}', 60)
      returning id`;
    viewId = cv!.id;
  }, 120000);

  afterAll(async () => {
    try {
      const folders = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders' and name like ${`${tA}/%`}`;
      const all = [...new Set([...stored, ...folders.map((f) => f.name)])];
      if (all.length > 0) await adminDb().storage.from('renders').remove(all);
      await harnessSql()`delete from public.job where tenant_id = any(${[tA, tB]}::uuid[])`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('Regenerate makes a queued render with previous_render_id, the same code and the next render_no', async () => {
    const src = await source({ guide: true, mask: true });
    const before = await maxNo();
    const r = await regenerate(db(sA), { projectId: pA, sourceId: src });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const row = await rowOf(r.renderId);
    expect(row.previous_render_id).toBe(src);
    expect(row.code).toBe('K01');
    expect(row.render_no).toBe(before + 1);
    expect(r.renderNo).toBe(before + 1);
    // Same inputs: tier, style, instruction, angle and inputs as the source; queued with a job.
    expect(row.tier).toBe('standard');
    expect(row.style).toBe('Golden');
    expect(row.instructions).toBe('warm light');
    expect(row.camera_view_id).toBe(viewId);
    expect(row.inputs).toEqual({
      style: 'Golden',
      direct: { fromModel: true, taps: [], instruction: 'warm light', mask: null },
    });
    expect(row.job_id).not.toBeNull();
    // The source's guide image and mask are copied to the new render's folder.
    const dir = `${tA}/${pA}/${r.renderId}`;
    expect(await exists(`${dir}/guide.png`)).toBe(true);
    expect(row.mask).toBe(`${dir}/mask.png`);
    expect(await exists(`${dir}/mask.png`)).toBe(true);
  });

  it('Fix makes a render from the source output and the painted mask, with the typed instruction', async () => {
    const src = await source({});
    const before = await maxNo();
    const started = await startFix(db(sA), {
      projectId: pA,
      sourceId: src,
      instructions: '  make the hood plaster  ',
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.frame).toEqual({ width: OUT_W, height: OUT_H });
    const dir = `${tA}/${pA}/${started.renderId}`;
    expect(started.maskUpload.path).toBe(`${dir}/mask.png`);
    expect(await exists(`${dir}/guide.png`)).toBe(true);
    const guide = await adminDb().storage.from('renders').download(`${dir}/guide.png`);
    const meta = await sharp(new Uint8Array(await guide.data!.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['png', OUT_W, OUT_H]);

    // Not queued until the mask is there (S08b Validation "Fix marked area requires a mask").
    const early = await queueFix(db(sA), { projectId: pA, sourceId: src, renderId: started.renderId });
    expect(early).toEqual({ ok: false, code: 'render_mask_missing' });

    const mask = new Uint8Array(
      await sharp({ create: { width: OUT_W, height: OUT_H, channels: 3, background: '#000000' } })
        .png()
        .toBuffer(),
    );
    const up = await db(sA)
      .storage.from('renders')
      .uploadToSignedUrl(started.maskUpload.path, started.maskUpload.token, mask, {
        contentType: 'image/png',
      });
    expect(up.error).toBeNull();
    const q = await queueFix(db(sA), { projectId: pA, sourceId: src, renderId: started.renderId });
    expect(q.ok).toBe(true);
    const row = await rowOf(started.renderId);
    expect(row.previous_render_id).toBe(src);
    expect(row.code).toBe('K01');
    expect(row.render_no).toBe(before + 1);
    expect(row.tier).toBe('standard');
    expect(row.instructions).toBe('make the hood plaster');
    expect(row.mask).toBe(`${dir}/mask.png`);
    expect(row.job_id).not.toBeNull();
  });

  it('a fix with no typed instruction stores none', async () => {
    const src = await source({});
    const started = await startFix(db(sA), { projectId: pA, sourceId: src, instructions: '   ' });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect((await rowOf(started.renderId)).instructions).toBeNull();
  });

  it('Rerun with tweak: Generate with previousRenderId makes a render with previous_render_id and the same code', async () => {
    const src = await source({ guide: true });
    const settings = await renderSettings(db(sA), { projectId: pA, sourceId: src });
    expect(settings).toMatchObject({
      renderId: src,
      tier: 'standard',
      cameraViewId: viewId,
      sitePhotoId: null,
      style: 'Golden',
      instructions: 'warm light',
    });
    expect(settings?.guideUrl).toEqual(expect.any(String));
    const before = await maxNo();
    const made = await requestRender(db(sA), {
      projectId: pA,
      tier: 'standard',
      cameraViewId: viewId,
      style: 'Golden',
      instructions: 'warm light, brass pulls',
      previousRenderId: src,
      queue: false,
    });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const row = await rowOf(made.renderId);
    expect(row.previous_render_id).toBe(src);
    expect(row.code).toBe('K01');
    expect(row.render_no).toBe(before + 1);
    expect(row.instructions).toBe('warm light, brass pulls');
  });

  it('a render with no image yet is refused', async () => {
    const src = await source({ finished: false });
    expect(await regenerate(db(sA), { projectId: pA, sourceId: src })).toEqual({
      ok: false,
      code: 'render_not_finished',
    });
    expect(await startFix(db(sA), { projectId: pA, sourceId: src, instructions: null })).toEqual({
      ok: false,
      code: 'render_not_finished',
    });
  });

  it("each needs the source tier's render permission", async () => {
    const src = await source({ guide: true });
    const before = await maxNo();
    expect(await regenerate(db(sFastOnly), { projectId: pA, sourceId: src })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(
      await startFix(db(sFastOnly), { projectId: pA, sourceId: src, instructions: null }),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect(await maxNo()).toBe(before);
  });

  it("another company's member can neither read nor start from the render", async () => {
    const src = await source({ guide: true });
    const before = await maxNo();
    expect(await regenerate(db(sB), { projectId: pA, sourceId: src })).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await startFix(db(sB), { projectId: pA, sourceId: src, instructions: null })).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await renderSettings(db(sB), { projectId: pA, sourceId: src })).toBeNull();
    const made = await requestRender(db(sB), {
      projectId: pA,
      tier: 'standard',
      previousRenderId: src,
      queue: false,
    });
    expect(made.ok).toBe(false);
    expect(await maxNo()).toBe(before);
  });
});
