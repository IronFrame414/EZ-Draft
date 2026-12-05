// EZD-2037 on the local stack (Q-0916 "916 A"; S03 Sketch "Freehand pen on a markup layer"; 03c Tables markup "target
// ... plan", "Never alters the target"; S11 Permissions "Add clouds, arrows, dims, text: Add markup, plus edit lock";
// CLAUDE.md rule 4; AC-EZD-2037-1..4; vault/build/assumptions/EZD-2037.md).
// - AC-1: a sketch is saved as a markup row with target plan, kind sketch and its floor, and another member reads it
//   back as it was drawn.
// - AC-2: deleting a sketch removes its row; adding the same shape again (Undo) brings it back; no model object
//   changes; a reference's list carries the sketch with the other markup.
// - AC-3: adding or deleting needs Add markup and the edit lock (as a cloud); a member who may only view reads the
//   sketches and can neither add nor delete one.
// - AC-4: another company can neither read nor change the project's sketches; direct writes are refused.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../../../test-harness/reference/seed';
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
import {
  addPlanSketch,
  deleteMarkup,
  listMarkups,
  listPlanSketches,
  SKETCH_MAX_POINTS,
} from './markup';

type Db = Parameters<typeof addPlanSketch>[0];
const db = (s: Session) => s.serverDb as unknown as Db;

// A cleaned rectangle 48" x 36" and a raw stroke, in model inches.
const RECT = {
  shape: {
    kind: 'rectangle',
    corners: [
      { x: 0, y: 0 },
      { x: 48, y: 0 },
      { x: 48, y: 36 },
      { x: 0, y: 36 },
    ],
  },
};
const LINE = { shape: { kind: 'line', from: { x: 10, y: 20 }, to: { x: 106, y: 44 } } };

describe('EZD-2037 plan sketches on the markup layer', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let floorA = '';
  let a: Member;
  let b: Member;
  let asA: Session;
  let asB: Session;
  let viewer: Session;
  let outsider: Session;
  let seeded: SeededReference;

  const holdLock = async (who: Member, epoch: number) => {
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${pA}::uuid, ${tA}::uuid, ${who.appUserId}::uuid, ${epoch}, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
        lock_epoch = excluded.lock_epoch, since = excluded.since`;
  };
  const rows = () =>
    harnessSql()<
      { id: string; target: string; target_id: string; kind: string; text: string | null }[]
    >`
      select id, target, target_id, kind, text from public.markup
      where project_id = ${pA}::uuid and kind = 'sketch' order by created_at, id`;
  const modelRows = async () =>
    harnessSql()<{ object_id: string; updated_seq: number; deleted: boolean }[]>`
      select object_id, updated_seq, deleted from public.model_object
      where project_id = ${pA}::uuid order by object_id`;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${pA}::uuid and type = 'floor' limit 1`;
    floorA = floor.object_id;
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model', 'add_markup']);
    asA = await signIn(a.email);
    b = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, b.membershipId, ['view_projects', 'edit_model', 'add_markup']);
    asB = await signIn(b.email);
    const v = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, v.membershipId, ['view_projects']);
    viewer = await signIn(v.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects', 'edit_model', 'add_markup']);
    outsider = await signIn(out.email);
    seeded = await seedReadyReference(adminDb(), { tenantId: tA, projectId: pA });
  }, 180000);

  afterAll(async () => {
    try {
      if (pA) await harnessSql()`delete from public.markup where project_id = ${pA}::uuid`;
      if (seeded) await removeSeededReference(adminDb(), seeded);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-2037-1 a sketch is a markup row (target plan, kind sketch, its floor) another member reads as drawn', async () => {
    await holdLock(a, 3);
    const before = await modelRows();
    const r = await addPlanSketch(db(asA), {
      projectId: pA,
      floorId: floorA,
      geometry: RECT,
      lockEpoch: 3,
    });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    const [row] = (await rows()).filter((x) => x.id === r.id);
    expect(row).toEqual({
      id: r.id,
      target: 'plan',
      target_id: floorA,
      kind: 'sketch',
      text: null,
    });
    // Another member (and a reload) reads it back where it was drawn.
    const seen = await listPlanSketches(db(asB), pA);
    expect(seen.find((m) => m.id === r.id)).toMatchObject({
      kind: 'sketch',
      floorId: floorA,
      geometry: RECT,
      authorId: a.appUserId,
    });
    // 03c: markup never alters the target.
    expect(await modelRows()).toEqual(before);
  });

  it('AC-EZD-2037-2 deleting removes the row, adding it again brings it back; the reference list carries sketches', async () => {
    await holdLock(a, 4);
    const before = await modelRows();
    const added = await addPlanSketch(db(asA), {
      projectId: pA,
      floorId: floorA,
      geometry: LINE,
      lockEpoch: 4,
    });
    if (!added.ok) throw new Error('add failed');
    expect(
      await deleteMarkup(db(asA), { projectId: pA, markupId: added.id, lockEpoch: 4 }),
    ).toEqual({ ok: true });
    expect((await rows()).some((x) => x.id === added.id)).toBe(false);
    const back = await addPlanSketch(db(asA), {
      projectId: pA,
      floorId: floorA,
      geometry: LINE,
      lockEpoch: 4,
    });
    if (!back.ok) throw new Error('re-add failed');
    expect((await listPlanSketches(db(asA), pA)).find((m) => m.id === back.id)?.geometry).toEqual(
      LINE,
    );
    // Listed in the Markup tab with the other markup (as AC-EZD-907-3).
    const list = await listMarkups(db(asA), pA, seeded.referenceId);
    expect(list?.filter((m) => m.kind === 'sketch').map((m) => m.id)).toContain(back.id);
    expect(await modelRows()).toEqual(before);
  });

  it('AC-EZD-2037-3 add and delete need Add markup and the lock; a viewer reads but cannot add or delete', async () => {
    await holdLock(b, 5);
    const refused = await addPlanSketch(db(asA), {
      projectId: pA,
      floorId: floorA,
      geometry: RECT,
      lockEpoch: 5,
    });
    expect(refused).toEqual({ ok: false, code: 'stale_lock_epoch' });
    const byB = await addPlanSketch(db(asB), {
      projectId: pA,
      floorId: floorA,
      geometry: RECT,
      lockEpoch: 5,
    });
    if (!byB.ok) throw new Error('add failed');
    // A moved epoch is refused too.
    expect(
      await addPlanSketch(db(asB), {
        projectId: pA,
        floorId: floorA,
        geometry: RECT,
        lockEpoch: 4,
      }),
    ).toEqual({ ok: false, code: 'stale_lock_epoch' });
    // Delete without the lock.
    expect(await deleteMarkup(db(asA), { projectId: pA, markupId: byB.id, lockEpoch: 5 })).toEqual({
      ok: false,
      code: 'stale_lock_epoch',
    });
    // The viewer sees it and can do neither.
    const seen = await listPlanSketches(db(viewer), pA);
    expect(seen.map((m) => m.id)).toContain(byB.id);
    expect(
      await addPlanSketch(db(viewer), {
        projectId: pA,
        floorId: floorA,
        geometry: RECT,
        lockEpoch: 5,
      }),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect(
      await deleteMarkup(db(viewer), { projectId: pA, markupId: byB.id, lockEpoch: 5 }),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect((await rows()).some((x) => x.id === byB.id)).toBe(true);
  });

  it("EZD-2037 the floor must be the project's; the shape is checked; a raw stroke of SKETCH_MAX_POINTS fits", async () => {
    await holdLock(a, 6);
    expect(
      await addPlanSketch(db(asA), {
        projectId: pA,
        floorId: '00000000-0000-4000-8000-000000002037',
        geometry: RECT,
        lockEpoch: 6,
      }),
    ).toEqual({ ok: false, code: 'not_found' });
    expect(
      await addPlanSketch(db(asA), {
        projectId: pA,
        floorId: floorA,
        geometry: { shape: { kind: 'blob' } },
        lockEpoch: 6,
      }),
    ).toEqual({ ok: false, code: 'invalid_input' });
    // The largest raw stroke the device saves: coordinates to 1/100 inch, far from the origin.
    const points = Array.from({ length: SKETCH_MAX_POINTS }, (_, i) => ({
      x: -123456.78 + i * 0.37,
      y: 98765.43 - i * 0.29,
    }));
    expect(
      await addPlanSketch(db(asA), {
        projectId: pA,
        floorId: floorA,
        geometry: { shape: { kind: 'raw', points } },
        lockEpoch: 6,
      }),
    ).toMatchObject({ ok: true });
  });

  it('AC-EZD-2037-4 another company can neither read nor change the sketches (CLAUDE.md rule 4)', async () => {
    const [m] = await rows();
    expect(m).toBeDefined();
    expect(await listPlanSketches(db(outsider), pA)).toEqual([]);
    const { data } = await outsider.serverDb.from('markup').select('id').eq('id', m.id);
    expect(data).toEqual([]);
    expect(
      await addPlanSketch(db(outsider), {
        projectId: pA,
        floorId: floorA,
        geometry: RECT,
        lockEpoch: 0,
      }),
    ).toEqual({ ok: false, code: 'not_found' });
    expect(
      await deleteMarkup(db(outsider), { projectId: pA, markupId: m.id, lockEpoch: 0 }),
    ).toEqual({ ok: false, code: 'not_found' });
    // Direct writes are refused, by the outsider and by a member (no write policy).
    const { error: insertErr } = await outsider.serverDb.from('markup').insert({
      tenant_id: tA,
      project_id: pA,
      target: 'plan',
      target_id: floorA,
      kind: 'sketch',
      geometry: RECT,
    });
    expect(insertErr).not.toBeNull();
    const { error: memberErr } = await asA.serverDb.from('markup').insert({
      tenant_id: tA,
      project_id: pA,
      target: 'plan',
      target_id: floorA,
      kind: 'sketch',
      geometry: RECT,
    });
    expect(memberErr?.code).toBe('42501');
    await outsider.serverDb.from('markup').update({ geometry: LINE }).eq('id', m.id);
    await outsider.serverDb.from('markup').delete().eq('id', m.id);
    const [still] = await harnessSql()<{ geometry: unknown }[]>`
      select geometry from public.markup where id = ${m.id}::uuid`;
    expect(still?.geometry).toBeDefined();
    expect(still?.geometry).not.toEqual(LINE);
  });
});
