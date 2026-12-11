// EZD-1413 on the local stack (AC-EZD-1413-1 "Approving updates the model and lists conflicts"; AC-EZD-1413-2 "Reject
// notifies the Foreman with the note"; S21 Permissions "Approve or reject: Approve field measurements, plus edit lock";
// Controls "Reject with note ... Note required"; States "stale"; vault/build/assumptions/EZD-1413.md Settled
// "field_measurement_review columns", "Reject to the Foreman", "Stale", "Test numbers"; CLAUDE.md rule 4: one company
// cannot read or change another company's rows).
// Expected values come from the Settled rows: tolerance 1/8"; the back wall of the 11' 9 1/2" (141.5") by 10' room is
// measured 11' 9 1/8" (141.125"): Approve moves its end 3/8" back to (141.125, 0) and lists EZD-310's conflicts: a 3/8"
// gap at the southwest corner (error) and the far wall's door moved 3/8" (warning). The Foreman's notification carries
// the object's name as the Conflicts panel names it ("Wall 1") and the note, and opens the field pack.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOpeningData, createWallData, CURRENT_SCHEMA_VERSION, newRoomAttributes } from '@ezdraft/geometry';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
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
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { syncFieldAction, type SyncBody } from '../outbox/field-actions';
import type { DbClient } from '../storage/objects';
import { approveFieldMeasurement, readFieldMeasurements, rejectFieldMeasurement } from './review';

const DEVICE = '55555555-5555-4555-8555-555555555555';
const FOREMAN = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict', 'send_field_measurement'];
const OFFICE = ['view_projects', 'edit_model', 'approve_field_measurements'];
const NOTE = 'Opening is 36 1/4 at the toe kick. Left wall looks out of plumb.';

type Who = { session: Session; appUserId: string };
const db = (w: Who) => w.session.serverDb as never;

async function memberWith(tenant: string, permissions: string[]): Promise<Who> {
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, permissions as never);
  return { session: await signIn(m.email), appUserId: m.appUserId };
}

const W = 141.5;
const H = 120;

/** The room's four walls, its door on the far wall, numbered as the plan numbers them. */
function modelObjects(level: string) {
  const ids = {
    south: crypto.randomUUID(),
    east: crypto.randomUUID(),
    north: crypto.randomUUID(),
    west: crypto.randomUUID(),
    room: crypto.randomUUID(),
    door: crypto.randomUUID(),
  };
  const wall = (id: string, n: number, start: { x: number; y: number }, end: { x: number; y: number }) => {
    const r = createWallData({ start, end, level });
    if (!r.ok) throw new Error(r.reason);
    return { id, type: 'wall', data: { ...r.data, attributes: { ...r.data.attributes, number: n } } };
  };
  const south = wall(ids.south, 1, { x: 0, y: 0 }, { x: W, y: 0 });
  const north = wall(ids.north, 3, { x: W, y: H }, { x: 0, y: H });
  const door = createOpeningData({
    kind: 'door',
    host: { id: ids.north, type: 'wall', data: north.data } as never,
    center: { x: 70, y: H },
  });
  const objects = [
    south,
    wall(ids.east, 2, { x: W, y: 0 }, { x: W, y: H }),
    north,
    wall(ids.west, 4, { x: 0, y: H }, { x: 0, y: 0 }),
    {
      id: ids.room,
      type: 'room',
      data: {
        geometry: { boundary: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }] },
        status: 'existing',
        level,
        attributes: newRoomAttributes('Kitchen'),
        closureOverride: null,
      },
    },
    { id: ids.door, type: 'opening', data: { ...door, attributes: { ...door.attributes, number: 1 } } },
  ];
  return { ids, objects };
}

const wallEnd = async (projectId: string, id: string) =>
  (
    await harnessSql()<{ end: { x: number; y: number } }[]>`
      select data -> 'geometry' -> 'end' as "end" from public.model_object
      where project_id = ${projectId}::uuid and object_id = ${id}::uuid`
  )[0]!.end;

const statusOf = async (id: string) =>
  (await harnessSql()<{ status: string }[]>`select status from public.field_measurement where id = ${id}::uuid`)[0]!
    .status;

const openItem = async (projectId: string, ref: string) =>
  (
    await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.review_item
      where project_id = ${projectId}::uuid and source = 'field_measure' and source_ref = ${ref} and resolved_at is null`
  )[0]!.n;

let releaseJobQueue: () => Promise<void> = async () => {};
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue();
});

describe('EZD-1413 Field measurements review', () => {
  let tA = '';
  let pA = '';
  let issue = '';
  let roomId = '';
  let ids: ReturnType<typeof modelObjects>['ids'];
  let foreman: Who;
  let office: Who;
  let approverOnly: Who;
  let viewer: Who;
  let other: Who;

  /** The Foreman sends a measurement of the back wall; answers its field_measurement id. */
  const send = async (measured: number, objectId: string = ids.south): Promise<string> => {
    const body: SyncBody = {
      id: crypto.randomUUID(),
      deviceId: DEVICE,
      kind: 'measurement',
      ops: {
        issueId: issue,
        roomId,
        objectId,
        a: { x: 0, y: 0 },
        b: { x: measured, y: 0 },
        measured,
        drawing: W,
        note: NOTE,
      },
      baseVersionId: null,
      queuedAt: Date.now(),
      photo: null,
    };
    expect(await syncFieldAction(db(foreman) as DbClient, pA, body)).toMatchObject({ ok: true, status: 'synced' });
    return (
      await harnessSql()<{ id: string }[]>`select id from public.field_measurement where change_id = ${body.id}::uuid`
    )[0]!.id;
  };

  const lockEpoch = async (w: Who) => {
    const lock = await w.session.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'ezd-1413' });
    if (lock.error) throw new Error(lock.error.message);
    return Number((lock.data as { lock_epoch: number }).lock_epoch);
  };

  beforeAll(async () => {
    tA = await createTenant();
    [pA] = (await createProjects(tA, 1)) as [string];
    foreman = await memberWith(tA, FOREMAN);
    office = await memberWith(tA, OFFICE);
    approverOnly = await memberWith(tA, ['view_projects', 'approve_field_measurements']);
    viewer = await memberWith(tA, ['view_projects']);
    await harnessSql()`update public.app_user set name = 'Luis Ortega' where id = ${foreman.appUserId}::uuid`;
    // Settled "Test numbers": tolerance 1/8".
    await harnessSql()`update public.tenant set defaults = ${harnessSql().json({ measurement_tolerance: 0.125 })}
      where id = ${tA}::uuid`;
    const level = crypto.randomUUID();
    const made = modelObjects(level);
    ids = made.ids;
    roomId = ids.room;
    const seeded = await seedFieldPack(harnessSql(), {
      tenantId: tA,
      projectId: pA,
      rooms: [],
      floor: level,
      objects: made.objects.map((o) => ({ ...o, schema_version: CURRENT_SCHEMA_VERSION })),
    });
    issue = seeded.issueId;
    // The working copy the office edits.
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
      values (${pA}::uuid, ${level}::uuid, ${tA}::uuid, 'floor',
        ${harnessSql().json({ name: 'Floor 1', order: 1 })}, ${CURRENT_SCHEMA_VERSION}, 1)`;
    for (const o of made.objects) {
      await harnessSql()`
        insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
        values (${pA}::uuid, ${o.id}::uuid, ${tA}::uuid, ${o.type}, ${harnessSql().json(o.data as never)},
          ${CURRENT_SCHEMA_VERSION}, 1)`;
    }
    const tB = await createTenant();
    await createProjects(tB, 1);
    other = await memberWith(tB, [...FOREMAN, ...OFFICE]);
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('the screen reads the pending measurement: field, model, the tolerance, room, object and Foreman', async () => {
    const id = await send(141.125);
    const view = await readFieldMeasurements(db(office), pA);
    expect(view.tolerance).toBe(0.125);
    const m = view.measurements.find((x) => x.id === id);
    expect(m).toMatchObject({
      status: 'pending',
      objectId: ids.south,
      object: { kind: 'wall', number: 1 },
      roomName: 'Kitchen',
      measured: 141.125,
      model: 141.5,
      drawing: 141.5,
      submittedBy: 'Luis Ortega',
      note: NOTE,
      photoUrl: null,
      baseVersionNo: 1,
      stale: false,
      decision: null,
    });
    // Another company's member sees none of it.
    expect((await readFieldMeasurements(db(other), pA)).measurements).toEqual([]);
  });

  it('AC-EZD-1413-1 Approve moves the wall end 3/8" and lists the gap and the moved door', async () => {
    const id = await send(141.125);
    expect(await wallEnd(pA, ids.south)).toEqual({ x: W, y: 0 });
    const r = await approveFieldMeasurement(db(office), {
      projectId: pA,
      measurementId: id,
      lockEpoch: await lockEpoch(office),
      appUserId: office.appUserId,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const end = await wallEnd(pA, ids.south);
    expect(end.x).toBeCloseTo(141.125, 9);
    expect(end.y).toBeCloseTo(0, 9);
    expect(W - end.x).toBeCloseTo(0.375, 9);
    expect(r.conflicts).toHaveLength(2);
    expect(r.conflicts[0]).toMatchObject({ kind: 'gap', severity: 'error', id: ids.room, corner: 'southwest' });
    expect(r.conflicts[0]!.inches).toBeCloseTo(0.375, 9);
    expect(r.conflicts[1]).toMatchObject({
      kind: 'opening_offset',
      severity: 'warning',
      id: ids.door,
      opening: { kind: 'door', number: 1 },
    });
    expect(r.conflicts[1]!.inches).toBeCloseTo(0.375, 9);
    expect(r).toMatchObject({ objectId: ids.south, measured: 141.125, model: 141.5, submittedBy: foreman.appUserId });

    expect(await statusOf(id)).toBe('approved');
    const reviews = await harnessSql()`
      select decision, note, reviewer, tenant_id, project_id from public.field_measurement_review
      where measurement_id = ${id}::uuid`;
    expect(reviews).toEqual([
      { decision: 'approved', note: null, reviewer: office.appUserId, tenant_id: tA, project_id: pA },
    ]);
    expect(await openItem(pA, `measurement:${id}`)).toBe(0);

    // Once decided, a second Approve or a Reject changes nothing.
    const again = await approveFieldMeasurement(db(office), {
      projectId: pA,
      measurementId: id,
      lockEpoch: await lockEpoch(office),
      appUserId: office.appUserId,
    });
    expect(again).toEqual({ ok: false, code: 'decided' });
    expect(await rejectFieldMeasurement(db(office), { projectId: pA, measurementId: id, note: 'x' })).toEqual({
      ok: false,
      code: 'decided',
    });

    // The read shows it approved, with who decided.
    const m = (await readFieldMeasurements(db(office), pA)).measurements.find((x) => x.id === id);
    expect(m?.status).toBe('approved');
    expect(m?.model).toBeCloseTo(141.125, 9);
    expect(m?.decision?.note).toBeNull();
  });

  it('AC-EZD-1413-2 Reject keeps the model and notifies the Foreman with the note, on the field pack', async () => {
    const before = await wallEnd(pA, ids.south);
    const id = await send(141.75);
    const r = await rejectFieldMeasurement(db(office), {
      projectId: pA,
      measurementId: id,
      note: 'The plan value stays; re-check at the floor.',
    });
    expect(r).toMatchObject({ ok: true, object: 'Wall 1', submittedBy: foreman.appUserId });
    expect(await wallEnd(pA, ids.south)).toEqual(before);
    expect(await statusOf(id)).toBe('rejected');
    expect(await openItem(pA, `measurement:${id}`)).toBe(0);
    const notes = await harnessSql()`
      select user_id, kind, payload, link, project_id from public.notification
      where kind = 'field_measurement_rejected' and project_id = ${pA}::uuid`;
    expect(notes).toEqual([
      {
        user_id: foreman.appUserId,
        kind: 'field_measurement_rejected',
        payload: { object: 'Wall 1', note: 'The plan value stays; re-check at the floor.' },
        link: `/projects/${pA}/field`,
        project_id: pA,
      },
    ]);
    const reviews = await harnessSql()`
      select decision, note from public.field_measurement_review where measurement_id = ${id}::uuid`;
    expect(reviews).toEqual([{ decision: 'rejected', note: 'The plan value stays; re-check at the floor.' }]);
  });

  it('refusals: a note is required to reject; Approve needs the lock and Edit model; the switch is needed', async () => {
    const id = await send(141.25);
    const end = await wallEnd(pA, ids.south);

    const blank = await office.session.serverDb.rpc('decide_field_measurement', {
      p_project: pA,
      p_measurement: id,
      p_decision: 'rejected',
      p_object: 'Wall 1',
      p_note: '   ',
      p_lock_epoch: 0,
    });
    expect(blank.error?.code).toBe('22023');

    // Without the lock at the epoch sent: nothing saved, still pending.
    const epoch = await lockEpoch(office);
    expect(
      await approveFieldMeasurement(db(office), {
        projectId: pA,
        measurementId: id,
        lockEpoch: epoch + 5,
        appUserId: office.appUserId,
      }),
    ).toEqual({ ok: false, code: 'stale_lock_epoch' });
    // The settle checks the lock too.
    const settle = await office.session.serverDb.rpc('decide_field_measurement', {
      p_project: pA,
      p_measurement: id,
      p_decision: 'approved',
      p_object: null,
      p_note: null,
      p_lock_epoch: epoch + 5,
    });
    expect(settle.data).toEqual({ status: 'stale_lock_epoch' });

    // Approve field measurements without Edit model: the model change is refused.
    expect(
      await approveFieldMeasurement(db(approverOnly), {
        projectId: pA,
        measurementId: id,
        lockEpoch: epoch,
        appUserId: approverOnly.appUserId,
      }),
    ).toMatchObject({ ok: false });

    // View projects only: 42501 from the database.
    const denied = await viewer.session.serverDb.rpc('decide_field_measurement', {
      p_project: pA,
      p_measurement: id,
      p_decision: 'rejected',
      p_object: 'Wall 1',
      p_note: 'n',
      p_lock_epoch: 0,
    });
    expect(denied.error?.code).toBe('42501');

    // Another company: the project is not found.
    expect(await rejectFieldMeasurement(db(other), { projectId: pA, measurementId: id, note: 'n' })).toEqual({
      ok: false,
      code: 'not_found',
    });

    expect(await wallEnd(pA, ids.south)).toEqual(end);
    expect(await statusOf(id)).toBe('pending');
    expect(await openItem(pA, `measurement:${id}`)).toBe(1);

    // A member may not write decisions directly (no write policy).
    const direct = await office.session.serverDb
      .from('field_measurement_review')
      .insert({ measurement_id: id, tenant_id: tA, project_id: pA, decision: 'approved' } as never);
    expect(direct.error).not.toBeNull();
  });

  it('a measurement taken on a version older than the newest sent one is stale and can still be rejected', async () => {
    const id = await send(141.0);
    await seedFieldPack(harnessSql(), { tenantId: tA, projectId: pA, rooms: [], versionNo: 2 });
    const m = (await readFieldMeasurements(db(office), pA)).measurements.find((x) => x.id === id);
    expect(m).toMatchObject({ stale: true, baseVersionNo: 1, status: 'pending' });
    expect(await rejectFieldMeasurement(db(office), { projectId: pA, measurementId: id, note: 'Old revision' })).toMatchObject({
      ok: true,
    });
  });

  describeTenantIsolation('field_measurement_review', {
    makeRow: async (t, ctx) => {
      const [m] = await harnessSql()<{ id: string }[]>`
        insert into public.field_measurement
          (tenant_id, project_id, point_a, point_b, measured_value, drawing_value, submitted_by, submitted_at)
        values (${t}::uuid, ${ctx.projectIds[0]!}::uuid, '{"x":0,"y":0}', '{"x":36,"y":0}', 36.25, 36,
          ${ctx.member.appUserId}::uuid, now())
        returning id`;
      return {
        measurement_id: m!.id,
        tenant_id: t,
        project_id: ctx.projectIds[0],
        decision: 'rejected',
        note: 'n',
        reviewer: ctx.member.appUserId,
      };
    },
    update: { note: 'changed' },
  });
});
