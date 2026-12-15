// EZD-2120 (S07 "Saved view rename / delete / update (not in mockup)": "Warn if a render or client gallery uses the
// view"; AC-EZD-2120-1..3; 20261206220000_render.sql "camera_view_id ... on delete set null"): a delete without force
// of a view that renders use (a client gallery shows render rows, here a client-ready one) is refused with the number
// of renders and removes nothing; an unused view deletes at once; after a forced delete each render keeps its camera
// (inputs), loses only the link to the view, and the Render view still opens it. The other company cannot see or
// delete the view, used or not.
// AC-EZD-2120-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its test step runs this file,
// route.in-use.test.ts and saved-views-in-use.test.ts, and its e2e step runs e2e/saved-view-in-use.spec.ts.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import { readRenderView } from '../renders/view';
import { countViewRenders, deleteCameraView } from './camera-views';

vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

// The model_version insert queues a takeoff snapshot job (EZD-2095).
holdJobQueueSharedForFile();

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

const CAMERA = { mode: 'orbit', position: [1, 2, 3], target: [4, 5, 6], up: [0, 0, 1], fov: 50 };

describe('EZD-2120 deleting a saved view that renders use', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let versionId = '';
  let sEditor: Session;
  let sStranger: Session;
  let renderNo = 0;

  const insertView = async (name: string): Promise<string> => {
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tA}::uuid, ${pA}::uuid, ${name}, 'orbit', '{1,2,3}', '{4,5,6}', '{0,0,1}', 50)
      returning id`;
    return v!.id;
  };
  const insertRender = async (viewId: string, status: string): Promise<string> => {
    renderNo += 1;
    const sql = harnessSql();
    const id = randomUUID();
    const dir = `${tA}/${pA}/${id}`;
    const [r] = await sql<{ id: string }[]>`
      insert into public.render (id, tenant_id, project_id, model_version_id, camera_view_id, tier, inputs, render_no, status,
                                 output_path, preview_path, thumb_path)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, ${versionId}::uuid, ${viewId}::uuid, 'fast',
              ${sql.json({ camera: CAMERA })}, ${renderNo}, ${status},
              ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`})
      returning id`;
    return r!.id;
  };
  const renderRow = async (id: string) => {
    const [r] = await harnessSql()<{ camera_view_id: string | null; inputs: unknown; status: string }[]>`
      select camera_view_id, inputs, status from public.render where id = ${id}::uuid`;
    return r;
  };
  const viewExists = async (id: string) =>
    (await harnessSql()`select 1 from public.camera_view where id = ${id}::uuid`).length === 1;

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    const editor = await createMember({ tenantId: tA, scope: 'all' });
    const stranger = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, editor.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tB, stranger.membershipId, ['view_projects', 'edit_model']);
    sEditor = await signIn(editor.email);
    sStranger = await signIn(stranger.email);
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    versionId = v!.id;
  });

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-2120-1 a used view is refused without force, naming how many renders use it, and stays', async () => {
    const viewId = await insertView('Kitchen, island');
    await insertRender(viewId, 'needs_review');
    await insertRender(viewId, 'client_ready');
    expect(await countViewRenders(db(sEditor), { projectId: pA, viewId })).toBe(2);
    expect(await deleteCameraView(db(sEditor), { projectId: pA, viewId })).toEqual({
      ok: false,
      code: 'view_in_use',
      renders: 2,
    });
    expect(await viewExists(viewId)).toBe(true);
  });

  it('AC-EZD-2120-2 an unused view deletes at once', async () => {
    const viewId = await insertView('Hall, straight');
    expect(await deleteCameraView(db(sEditor), { projectId: pA, viewId })).toMatchObject({
      ok: true,
      tenantId: tA,
    });
    expect(await viewExists(viewId)).toBe(false);
  });

  it('AC-EZD-2120-3 after a forced delete each render keeps its camera and still opens', async () => {
    const viewId = await insertView('Family room, overview');
    const review = await insertRender(viewId, 'needs_review');
    const gallery = await insertRender(viewId, 'client_ready');
    expect(
      await deleteCameraView(db(sEditor), { projectId: pA, viewId, force: true }),
    ).toMatchObject({ ok: true });
    expect(await viewExists(viewId)).toBe(false);
    for (const [id, status] of [
      [review, 'needs_review'],
      [gallery, 'client_ready'],
    ] as const) {
      expect(await renderRow(id)).toEqual({
        camera_view_id: null,
        inputs: { camera: CAMERA },
        status,
      });
      const opened = await readRenderView(db(sEditor), pA, id, { canSeeCosts: false });
      expect(opened?.id).toBe(id);
    }
  });

  it("the other company neither counts nor deletes the company's view", async () => {
    const viewId = await insertView('Bath, vanity');
    await insertRender(viewId, 'needs_review');
    expect(await countViewRenders(db(sStranger), { projectId: pA, viewId })).toBe(0);
    expect(await deleteCameraView(db(sStranger), { projectId: pA, viewId })).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(
      await deleteCameraView(db(sStranger), { projectId: pA, viewId, force: true }),
    ).toEqual({ ok: false, code: 'project_not_found' });
    expect(await viewExists(viewId)).toBe(true);
  });
});
