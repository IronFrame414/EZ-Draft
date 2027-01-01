// EZD-3146 (2.5D build spec "Image rules": "Every render records which model version it shows. A render from an older
// version is marked Out of date"; behavior test 12 "A render records the model version. Editing the model afterward
// marks that render Out of date."; AC-EZD-3146-1 to -3; CLAUDE.md rule 4). On the local stack, with saves through
// public.save_objects as a route makes them:
// - AC-1: a render requested, then one model edit saved: the renders list and the Render view answer outOfDate true;
//   a render requested after the edit answers false;
// - AC-2: with no edit after the request the render is not marked, and a save in another project (of the same company
//   or another) does not mark it;
// - AC-3: no job is run and no member chooses anything: the save queues no job and writes no render row, model_object
//   has no trigger that reads renders, Keep as-is does not remove the mark, and the client gallery answers the same
//   mark with no other new field.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { GET } from '../../app/api/c/[token]/renders/route';
import type { ClientRenderView } from '../../components/client/client-page-model';
import type { Database } from '../db/database.types';
import { listRenders } from './list';
import { setRenderModelChange } from './model-change';
import { readRenderView } from './view';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-3146 renders are marked Out of date by model version', () => {
  let release: () => Promise<void> = async () => {};
  let tA = '';
  let tB = '';
  let pEdit = '';
  let pQuiet = '';
  let pOther = '';
  let pKeep = '';
  let pClient = '';
  let pB = '';
  let sEditor: Session;
  let sReady: Session;
  let sB: Session;
  const versionOf = new Map<string, string>();
  const floorOf = new Map<string, string>();
  const noOf = new Map<string, number>();

  async function save(s: Session, project: string, changes: unknown[]): Promise<void> {
    const r = await s.serverDb.rpc('save_objects', { p_project: project, p_lock_epoch: 0, p_changes: changes });
    expect(r.error).toBeNull();
    expect((r.data as { status: string }).status).toBe('saved');
  }

  const seqOf = async (project: string, id: string): Promise<number> => {
    const [r] = await harnessSql()<{ updated_seq: number }[]>`
      select updated_seq from public.model_object where project_id = ${project}::uuid and object_id = ${id}::uuid`;
    return r?.updated_seq ?? 0;
  };

  /** One wall saved (added, or edited when it exists) in the project. */
  async function saveWall(s: Session, project: string, id: string, n: number): Promise<void> {
    await save(s, project, [
      {
        id,
        base_seq: await seqOf(project, id),
        deleted: false,
        type: 'wall',
        schema_version: 1,
        data: { n, level: floorOf.get(project)! },
      },
    ]);
  }

  async function insertRender(tenant: string, project: string, status: string): Promise<string> {
    const id = randomUUID();
    const dir = `${tenant}/${project}/${id}`;
    const no = (noOf.get(project) ?? 0) + 1;
    noOf.set(project, no);
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, code,
        output_path, preview_path, thumb_path)
      values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, ${versionOf.get(project)!}::uuid, 'standard', ${no},
        ${status}, ${`K${String(no).padStart(2, '0')}`}, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`},
        ${`${dir}/400.jpg`})`;
    for (const name of ['1600.jpg', '400.jpg']) {
      const up = await adminDb()
        .storage.from('renders')
        .upload(`${dir}/${name}`, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { contentType: 'image/jpeg', upsert: true });
      if (up.error) throw new Error(`upload failed: ${up.error.message}`);
    }
    return id;
  }

  const listed = async (s: Session, project: string) =>
    new Map((await listRenders(db(s), project, { kind: 'all' })).renders.map((r) => [r.id, r]));

  const viewed = async (s: Session, project: string, id: string) =>
    (await readRenderView(db(s), project, id, { canSeeCosts: false }))!;

  async function clientGallery(project: string, ids: string[]): Promise<Record<string, unknown>[]> {
    const token = randomBytes(32).toString('base64url');
    const shared = { offers: [], renders: ids.map((renderId) => ({ renderId, thumbPath: 'x', previewPath: 'x' })) };
    await harnessSql()`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash,
        expires_at, shared)
      values (${tA}::uuid, ${project}::uuid, ${versionOf.get(project)!}::uuid, 'client',
        ${harnessSql().json([{ email: 'pat@example.test', name: 'Pat' }])},
        ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 day', ${harnessSql().json(shared)})`;
    const res = await GET(
      new Request(`http://localhost:3000/api/c/${token}/renders`, {
        headers: { 'x-forwarded-for': `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}` },
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { renders: Record<string, unknown>[] }).renders;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pEdit, pQuiet, pOther, pKeep, pClient] = await createProjects(tA, 5);
    [pB] = await createProjects(tB, 1);
    const editor = await createMember({ tenantId: tA, scope: 'all' });
    const ready = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, editor.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tA, ready.membershipId, ['view_projects', 'mark_client_ready']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sEditor = await signIn(editor.email);
    sReady = await signIn(ready.email);
    sB = await signIn(b.email);
    await waitForStorageReady({ withinMs: 5000 });
    for (const [t, p] of [
      [tA, pEdit],
      [tA, pQuiet],
      [tA, pOther],
      [tA, pKeep],
      [tA, pClient],
      [tB, pB],
    ] as const) {
      const [v] = await harnessSql()<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version)
        values (${p}::uuid, ${t}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
      versionOf.set(p, v!.id);
      const [f] = await harnessSql()<{ object_id: string }[]>`
        select object_id from public.model_object where project_id = ${p}::uuid and type = 'floor'`;
      floorOf.set(p, f!.object_id);
    }
  }, 240000);

  afterAll(async () => {
    await release();
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-3146-1 a render requested, then one model edit saved, is Out of date; one requested after is not @smoke', async () => {
    const before = await insertRender(tA, pEdit, 'needs_review');
    expect((await listed(sEditor, pEdit)).get(before)!.outOfDate).toBe(false);

    await saveWall(sEditor, pEdit, randomUUID(), 1);
    const after = await insertRender(tA, pEdit, 'needs_review');

    const list = await listed(sEditor, pEdit);
    expect(list.get(before)!.outOfDate).toBe(true);
    expect(list.get(after)!.outOfDate).toBe(false);
    expect((await viewed(sEditor, pEdit, before)).outOfDate).toBe(true);
    expect((await viewed(sEditor, pEdit, after)).outOfDate).toBe(false);
  });

  it('AC-EZD-3146-2 no edit after the request, or a save in another project, leaves the render unmarked', async () => {
    const wall = randomUUID();
    await saveWall(sEditor, pQuiet, wall, 1);
    const r = await insertRender(tA, pQuiet, 'approved');
    expect((await listed(sEditor, pQuiet)).get(r)!.outOfDate).toBe(false);
    expect((await viewed(sEditor, pQuiet, r)).outOfDate).toBe(false);

    // A save in another project of the same company, and one in another company's project.
    await saveWall(sEditor, pOther, randomUUID(), 1);
    await saveWall(sB, pB, randomUUID(), 1);
    expect((await listed(sEditor, pQuiet)).get(r)!.outOfDate).toBe(false);
    expect((await viewed(sEditor, pQuiet, r)).outOfDate).toBe(false);

    // Another company's member reads nothing of it.
    expect((await listRenders(db(sB), pQuiet, { kind: 'all' })).renders).toEqual([]);
    expect(await readRenderView(db(sB), pQuiet, r, { canSeeCosts: false })).toBeNull();
  });

  it('AC-EZD-3146-3 the mark needs no job and no choice; a save writes nothing for it; Keep as-is keeps it', async () => {
    const r = await insertRender(tA, pKeep, 'approved');
    const [before] = await harnessSql()<{ at: Date }[]>`
      select updated_at as at from public.render where id = ${r}::uuid`;
    const at = before!.at;

    await saveWall(sEditor, pKeep, randomUUID(), 1);

    // The save queued no job for the project and wrote nothing to its render.
    const [jobs] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.job where project_id = ${pKeep}::uuid`;
    expect(jobs!.n).toBe(0);
    const [row] = await harnessSql()<{ at: Date; model_changed: boolean; status: string }[]>`
      select updated_at as at, model_changed, status from public.render where id = ${r}::uuid`;
    expect(row).toEqual({ at, model_changed: false, status: 'approved' });
    // No trigger on model_object reads or writes renders.
    const triggers = await harnessSql()<{ src: string }[]>`
      select p.prosrc as src from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = 'public.model_object'::regclass and not t.tgisinternal`;
    for (const t of triggers) expect(t.src).not.toMatch(/\brender\b/);

    // Marked with no job run and no choice made.
    expect((await listed(sReady, pKeep)).get(r)!.outOfDate).toBe(true);

    // The EZD-1115 choice stays for hiding from the client, but Keep as-is does not remove the mark.
    await harnessSql()`update public.render set model_changed = true where id = ${r}::uuid`;
    expect(await setRenderModelChange(db(sReady), r, 'keep')).toEqual({
      ok: true,
      status: 'approved',
      modelChanged: false,
    });
    const kept = (await listed(sReady, pKeep)).get(r)!;
    expect(kept.modelChanged).toBe(false);
    expect(kept.outOfDate).toBe(true);
    expect((await viewed(sReady, pKeep, r)).outOfDate).toBe(true);
  });

  it('AC-EZD-3146-3 the client gallery shows the same mark with no other new field', async () => {
    const old = await insertRender(tA, pClient, 'client_ready');
    await saveWall(sEditor, pClient, randomUUID(), 1);
    const fresh = await insertRender(tA, pClient, 'client_ready');

    const gallery = await clientGallery(pClient, [old, fresh]);
    const byId = new Map(gallery.map((g) => [g.id as string, g as unknown as ClientRenderView]));
    expect(byId.get(old)!.outOfDate).toBe(true);
    expect(byId.get(fresh)!.outOfDate).toBe(false);
    // The EZD-1203 field list, with outOfDate the one new field.
    for (const g of gallery) {
      expect(Object.keys(g).sort()).toEqual(
        [
          'before',
          'cameraViewId',
          'code',
          'designOptionId',
          'id',
          'name',
          'outOfDate',
          'sitePhotoId',
          'src',
          'thumb',
        ].sort(),
      );
    }
  });
});
