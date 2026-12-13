// EZD-1111 (S08b Data shown "Render code: room letter plus a two-digit sequence per room (K-01, F-01, B-01),
// auto-assigned, editable, unique per project", "version (3 of 3)", "Render record: ... cost in dollars"; S08b
// Decisions 3, 5; vault/build/assumptions/EZD-1111.md Settled "Render code"; AC-EZD-1111-2 "opening a render requests
// the preview, not the full file"; CLAUDE.md rule 4). On the local stack with members' sessions:
// - codes: the room letter of the camera's room, the next number per letter, the same code for a new render of the same
//   saved view, site photo or previous render, "R" with no room;
// - the view read signs the 1600 px preview and never the full file, sends the cost only with See company costs, counts
//   the version within the code and gives the site photo and guide links;
// - public.update_render_label moves an angle's code, refuses a code another angle holds, and refuses another
//   company's render and a member without the render's tier switch.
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
import { readRenderView, renderFullUrl, updateRenderLabel } from './view';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

describe('EZD-1111 render view and render codes', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let sA: Session;
  let sViewer: Session;
  let sB: Session;
  let versionId = '';
  let kitchenView = '';
  let familyView = '';
  let photoId = '';
  const r: Record<string, string> = {};

  async function insertRender(o: {
    no: number;
    view?: string | null;
    photo?: string | null;
    previous?: string | null;
    inputs?: Record<string, unknown>;
    files?: boolean;
    tier?: string;
  }): Promise<string> {
    const id = randomUUID();
    const dir = `${tA}/${pA}/${id}`;
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status,
        camera_view_id, site_photo_id, previous_render_id, inputs, output_path, preview_path, thumb_path, cost_usd,
        name)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, ${versionId}::uuid, ${o.tier ?? 'standard'}, 'Daylight', ${o.no},
        ${o.files ? 'needs_review' : 'pending'}, ${o.view ?? null}::uuid, ${o.photo ?? null}::uuid,
        ${o.previous ?? null}::uuid, ${harnessSql().json((o.inputs ?? {}) as never)},
        ${o.files ? `${dir}/full.png` : null}, ${o.files ? `${dir}/1600.jpg` : null},
        ${o.files ? `${dir}/400.jpg` : null}, ${o.files ? 0.14 : null}, 'Kitchen from family room')`;
    if (o.files) {
      for (const f of ['full.png', '1600.jpg', '400.jpg']) {
        const up = await adminDb()
          .storage.from('renders')
          .upload(`${dir}/${f}`, JPEG, { contentType: 'image/jpeg', upsert: true });
        if (up.error) throw up.error;
      }
    }
    return id;
  }

  const codeOf = async (id: string): Promise<string | null> => {
    const [row] = await harnessSql()<{ code: string | null }[]>`select code from public.render where id = ${id}::uuid`;
    return row!.code;
  };

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const viewer = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'run_standard_renders', 'see_company_costs']);
    await setPermissions(tA, viewer.membershipId, ['view_projects']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'run_standard_renders']);
    sA = await signIn(a.email);
    sViewer = await signIn(viewer.email);
    sB = await signIn(b.email);
    await waitForStorageReady({ withinMs: 5000 });

    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    versionId = v!.id;

    // A floor, a kitchen (0..120 x 0..120 in) and a family room (120..360 x 0..120 in).
    const floor = randomUUID();
    const room = (name: string, x0: number, x1: number) => ({
      level: floor,
      geometry: {
        boundary: [
          { x: x0, y: 0 },
          { x: x1, y: 0 },
          { x: x1, y: 120 },
          { x: x0, y: 120 },
        ],
      },
      attributes: { name },
    });
    const objects: [string, string, Record<string, unknown>][] = [
      [floor, 'floor', { name: 'First floor' }],
      [randomUUID(), 'room', room('Kitchen', 0, 120)],
      [randomUUID(), 'room', room('Family room', 120, 360)],
    ];
    await harnessSql().begin(async (tx) => {
      for (const [id, type, data] of objects) {
        await tx`
          insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
          values (${pA}::uuid, ${id}::uuid, ${tA}::uuid, ${type}, ${tx.json(data as never)}, 1, 1)`;
      }
    });

    const camera = (name: string, x: number) => harnessSql()<{ id: string }[]>`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tA}::uuid, ${pA}::uuid, ${name}, 'orbit', ${`{${x},60,54}`}::float8[], '{60,60,40}', '{0,0,1}', 60)
      returning id`;
    kitchenView = (await camera('Kitchen from family room', 60))[0]!.id;
    familyView = (await camera('Family room', 200))[0]!.id;
    photoId = randomUUID();

    r.k1 = await insertRender({ no: 1, view: kitchenView, files: true });
    r.k2 = await insertRender({ no: 2, view: kitchenView, files: true });
    r.f1 = await insertRender({ no: 3, view: familyView });
    r.photo = await insertRender({ no: 4, photo: photoId, files: true });
    r.camera = await insertRender({
      no: 5,
      inputs: { camera: { position: [30, 30, 54], target: [0, 0, 40] } },
    });
    r.rerun = await insertRender({ no: 6, previous: r.camera });
    r.outside = await insertRender({
      no: 7,
      inputs: { camera: { position: [900, 900, 54], target: [0, 0, 40] } },
    });
    // The photo's display copy and the saved view render's guide image.
    const up1 = await adminDb()
      .storage.from('media')
      .upload(`${tA}/${pA}/photo/${photoId}.jpg`, JPEG, { contentType: 'image/jpeg', upsert: true });
    if (up1.error) throw up1.error;
    const up2 = await adminDb()
      .storage.from('renders')
      .upload(`${tA}/${pA}/${r.k2}/guide.png`, JPEG, { contentType: 'image/png', upsert: true });
    if (up2.error) throw up2.error;
  }, 120000);

  afterAll(async () => {
    try {
      for (const bucket of ['renders', 'media']) {
        const rows = await harnessSql()<{ name: string }[]>`
          select name from storage.objects where bucket_id = ${bucket} and name like ${tA + '/%'}`;
        if (rows.length > 0)
          await adminDb()
            .storage.from(bucket)
            .remove(rows.map((x) => x.name));
      }
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('S08b Decision 3: the code is the room letter plus the next two-digit number, shared by one angle', async () => {
    // The kitchen view's camera (x 60) is in the Kitchen: K01, and its second render keeps K01.
    expect(await codeOf(r.k1!)).toBe('K01');
    expect(await codeOf(r.k2!)).toBe('K01');
    // The family room view (x 200): F01.
    expect(await codeOf(r.f1!)).toBe('F01');
    // A site photo has no room: R01.
    expect(await codeOf(r.photo!)).toBe('R01');
    // An unsaved camera in the kitchen is a new angle: K02; its rerun (previous render) keeps K02.
    expect(await codeOf(r.camera!)).toBe('K02');
    expect(await codeOf(r.rerun!)).toBe('K02');
    // A camera in no room: R, next number.
    expect(await codeOf(r.outside!)).toBe('R02');
  });

  it('AC-EZD-1111-2: opening a render signs the 1600 px preview and never the full file', async () => {
    const view = await readRenderView(db(sA), pA, r.k2!, { canSeeCosts: true });
    expect(view).not.toBeNull();
    expect(view!.previewUrl).toMatch(/\/storage\/v1\/object\/sign\/renders\/.+\/1600\.jpg\?token=/);
    expect(JSON.stringify(view)).not.toMatch(/full\.png/);
    expect(view!.hasFull).toBe(true);
    // The full file is its own call.
    expect(await renderFullUrl(db(sA), pA, r.k2!)).toMatch(/\/sign\/renders\/.+\/full\.png\?token=/);
  });

  it('S08b Data shown: code, version within the code, record rows, model image, filmstrip', async () => {
    const view = (await readRenderView(db(sA), pA, r.k2!, { canSeeCosts: true }))!;
    expect(view).toMatchObject({
      code: 'K01',
      name: 'Kitchen from family room',
      version: 2,
      versionCount: 2,
      tier: 'standard',
      status: 'needs_review',
      style: 'Daylight',
      modelLabel: null,
      option: null,
      hasSitePhoto: false,
      beforeUrl: null,
      costUsd: 0.14,
    });
    expect(view.modelUrl).toMatch(/\/sign\/renders\/.+\/guide\.png\?token=/);
    // Grouped by code, newest code first, newest version first.
    expect(view.filmstrip.map((t) => [t.code, t.version])).toEqual([
      ['R02', 1],
      ['K02', 2],
      ['K02', 1],
      ['R01', 1],
      ['F01', 1],
      ['K01', 2],
      ['K01', 1],
    ]);
    expect(view.filmstrip.find((t) => t.id === r.k1)!.thumbUrl).toMatch(/400\.jpg\?token=/);
    expect(view.filmstrip.find((t) => t.id === r.f1)!.thumbUrl).toBeNull();
  });

  it('S08b Controls Before: a site photo render has the photo link; one without a photo has none', async () => {
    const photo = (await readRenderView(db(sA), pA, r.photo!, { canSeeCosts: true }))!;
    expect(photo.hasSitePhoto).toBe(true);
    expect(photo.beforeUrl).toMatch(/\/sign\/media\/.+\/photo\/.+\.jpg\?token=/);
    expect(photo.modelUrl).toBeNull();
  });

  it('S08b Decision 5: the cost is not read without See company costs', async () => {
    const view = (await readRenderView(db(sViewer), pA, r.k1!, { canSeeCosts: false }))!;
    expect(view).not.toHaveProperty('costUsd');
    expect(JSON.stringify(view)).not.toContain('0.14');
  });

  it('CLAUDE.md rule 4: another company reads nothing and cannot change the code', async () => {
    expect(await readRenderView(db(sB), pA, r.k1!, { canSeeCosts: true })).toBeNull();
    expect(await renderFullUrl(db(sB), pA, r.k1!)).toBeNull();
    expect(await readRenderView(db(sB), pB, r.k1!, { canSeeCosts: true })).toBeNull();
    expect(await updateRenderLabel(db(sB), r.k1!, { code: 'Z09' })).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await codeOf(r.k1!)).toBe('K01');
  });

  it('S08b Permissions: a member without the render tier switch cannot change the code', async () => {
    expect(await updateRenderLabel(db(sViewer), r.k1!, { code: 'K07' })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
  });

  it('S08b Data shown "editable, unique per project": the angle moves to the new code; a taken code is refused', async () => {
    expect(await updateRenderLabel(db(sA), r.k1!, { code: 'F01' })).toEqual({
      ok: false,
      code: 'render_code_taken',
    });
    expect(await updateRenderLabel(db(sA), r.k1!, { code: 'k00' })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(await updateRenderLabel(db(sA), r.k1!, { code: 'k-05', name: 'Island view' })).toEqual({
      ok: true,
      code: 'K05',
      name: 'Island view',
    });
    expect(await codeOf(r.k1!)).toBe('K05');
    expect(await codeOf(r.k2!)).toBe('K05');
    // A new render of the same view keeps the edited code; a new kitchen angle takes the next number after K05.
    const k3 = await insertRender({ no: 8, view: kitchenView });
    expect(await codeOf(k3)).toBe('K05');
    const k6 = await insertRender({
      no: 9,
      inputs: { camera: { position: [10, 10, 54], target: [0, 0, 40] } },
    });
    expect(await codeOf(k6)).toBe('K06');
  });

  // EZD-1113 (S08b Compare to previous "Side-by-side with the previous version of the same render";
  // vault/build/assumptions/EZD-1113.md Settled "Compare to previous": "hidden when none").
  it('EZD-1113 Compare to previous: the previous render and its preview link; none without one', async () => {
    const fixed = await insertRender({ no: 20, view: kitchenView, previous: r.k2!, files: true });
    const view = (await readRenderView(db(sA), pA, fixed, { canSeeCosts: false }))!;
    expect(view.previous?.id).toBe(r.k2);
    expect(view.previous?.previewUrl).toMatch(
      new RegExp(`/sign/renders/${tA}/${pA}/${r.k2}/1600\\.jpg\\?token=`),
    );
    expect((await readRenderView(db(sA), pA, r.k2!, { canSeeCosts: false }))!.previous).toBeNull();
    // The previous render has no image yet: nothing to compare.
    expect((await readRenderView(db(sA), pA, r.rerun!, { canSeeCosts: false }))!.previous).toBeNull();
  });
});
