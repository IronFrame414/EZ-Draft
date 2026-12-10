// EZD-1407 on the local stack (AC-EZD-1407-1 "A flagged conflict notifies the office"; AC-EZD-1407-2 "a sent
// measurement does not change the model"; S17 Controls "Send measurement", "Flag conflict to office"; Permissions
// "Flag conflict to office: Flag conflict. Send measurement: Send field measurement"; Validation "Field measurements
// never change the model until approved"; vault/build/assumptions/EZD-1407.md Settled "field_measurement columns",
// "field_pin columns", "Who the office is", "Review pill rows", "Permissions", "New tables"; CLAUDE.md rule 4: one
// company cannot read or change another company's rows).
// Expected values come from the action sent: points (15, 24) and (51, 24) are 36" apart on the drawing, the crew
// measured 36 1/4" (36.25), so the delta is 0.25 and the conflict pin sits at the middle of the two points, (33, 24).
// The office for a conflict is every other active member who can see the project and holds Edit model; for a
// measurement, Approve field measurements.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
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
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { uploadFile } from '../../lib/storage/upload';
import { fieldMeasureRow, startFieldPhoto, syncFieldAction, type SyncBody } from '../outbox/field-actions';
import type { DbClient } from '../storage/objects';

const DEVICE = '44444444-4444-4444-8444-444444444444';
const QUEUED_AT = Date.UTC(2026, 11, 9, 15, 0, 0);
const OBJECT = 'c1111111-1111-4111-8111-111111111111';
const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];
const FOREMAN = [...CREW, 'send_field_measurement'];
const uploaded: string[] = [];

type Who = { session: Session; appUserId: string };
const db = (w: Who) => w.session.serverDb as unknown as DbClient;

async function memberWith(
  tenant: string,
  permissions: string[],
  scope: { listed: string[] } | 'all' = 'all',
): Promise<Who> {
  const m = await createMember(
    scope === 'all' ? { tenantId: tenant, scope: 'all' } : { tenantId: tenant, scope: 'listed', listed: scope.listed },
  );
  await setPermissions(tenant, m.membershipId, permissions as never);
  return { session: await signIn(m.email), appUserId: m.appUserId };
}

const notes = async (projectId: string, userId: string, kind: string) =>
  (
    await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.notification
      where project_id = ${projectId}::uuid and user_id = ${userId}::uuid and kind = ${kind}`
  )[0]!.n;

const openItems = async (projectId: string, source: string) =>
  (
    await harnessSql()<{ source_ref: string }[]>`
      select source_ref from public.review_item
      where project_id = ${projectId}::uuid and source = ${source} and resolved_at is null`
  ).map((r) => r.source_ref);

const recorded = async (id: string) =>
  (await harnessSql()<{ n: number }[]>`select count(*)::int as n from public.offline_change where id = ${id}::uuid`)[0]!
    .n;

// The project's model as stored: every object row and every version, in a fixed order.
const modelOf = async (projectId: string) => ({
  objects: await harnessSql()`
    select object_id, type, data, schema_version, updated_seq, updated_by, deleted, updated_at
    from public.model_object where project_id = ${projectId}::uuid order by object_id`,
  versions: await harnessSql()`
    select id, model_json, schema_version, is_sent, version_no
    from public.model_version where project_id = ${projectId}::uuid order by id`,
});

let releaseJobQueue: () => Promise<void> = async () => {};
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue();
});

describe('EZD-1407 Send measurement and Flag conflict', () => {
  let tA = '';
  let pA = '';
  let pA2 = '';
  let pB = '';
  let issue = '';
  let version = '';
  let room = '';
  let issueA2 = '';
  let crew: Who;
  let foreman: Who;
  let editor: Who;
  let approver: Who;
  let viewer: Who;
  let editorElsewhere: Who;
  let other: Who;

  const action = (kind: 'measurement' | 'conflict_flag', over: Partial<SyncBody> = {}): SyncBody => ({
    id: crypto.randomUUID(),
    deviceId: DEVICE,
    kind,
    ops: {
      issueId: issue,
      roomId: room,
      objectId: OBJECT,
      a: { x: 15, y: 24 },
      b: { x: 51, y: 24 },
      measured: 36.25,
      drawing: 36,
      note: 'Opening is wide at the top',
    },
    baseVersionId: null,
    queuedAt: QUEUED_AT,
    photo: null,
    ...over,
  });

  beforeAll(async () => {
    tA = await createTenant();
    [pA, pA2] = (await createProjects(tA, 2)) as [string, string];
    crew = await memberWith(tA, CREW);
    foreman = await memberWith(tA, FOREMAN);
    editor = await memberWith(tA, ['view_projects', 'edit_model']);
    approver = await memberWith(tA, ['view_projects', 'approve_field_measurements']);
    viewer = await memberWith(tA, ['view_projects']);
    // Holds both office switches but is listed on the other project only.
    editorElsewhere = await memberWith(tA, ['view_projects', 'edit_model', 'approve_field_measurements'], {
      listed: [pA2],
    });
    const tB = await createTenant();
    [pB] = (await createProjects(tB, 1)) as [string];
    other = await memberWith(tB, [...FOREMAN, 'edit_model', 'approve_field_measurements']);
    const seeded = await seedFieldPack(harnessSql(), { tenantId: tA, projectId: pA, rooms: ['Kitchen'] });
    issue = seeded.issueId;
    version = seeded.versionId;
    room = seeded.rooms[0]!.id;
    issueA2 = (await seedFieldPack(harnessSql(), { tenantId: tA, projectId: pA2 })).issueId;
    // The working model the office edits: one stored object the measurement names.
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
      values (${pA}::uuid, ${OBJECT}::uuid, ${tA}::uuid, 'floor',
        ${harnessSql().json({ name: 'Floor 1', order: 1 })}, 1, 1)`;
  }, 180000);

  afterAll(async () => {
    try {
      if (uploaded.length > 0) await adminDb().storage.from('media').remove(uploaded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-1407-1 a flagged conflict writes the pin, opens a review item and notifies the office once', async () => {
    const flag = action('conflict_flag');
    expect(await syncFieldAction(db(crew), pA, flag)).toMatchObject({ ok: true, status: 'synced' });

    const pins = await harnessSql()`select * from public.field_pin where change_id = ${flag.id}::uuid`;
    expect(pins).toHaveLength(1);
    const pin = pins[0]!;
    expect(pin).toMatchObject({
      tenant_id: tA,
      project_id: pA,
      kind: 'conflict',
      status: 'open',
      xy: { x: 33, y: 24 },
      room_id: room,
      object_id: OBJECT,
      note: 'Opening is wide at the top',
      photo_path: null,
      created_by: crew.appUserId,
      base_version_id: version,
      field_pack_issue_id: issue,
    });
    expect(Number(pin.measured)).toBe(36.25);
    expect(Number(pin.drawing)).toBe(36);
    expect(Number(pin.delta)).toBe(0.25);
    expect((pin.created_at as Date).getTime()).toBe(QUEUED_AT);

    // The office: Edit model and able to see the project. Not the sender, not a member without the switch, not a
    // member who cannot see the project, not the approver of measurements.
    expect(await notes(pA, editor.appUserId, 'field_conflict')).toBe(1);
    expect(await notes(pA, crew.appUserId, 'field_conflict')).toBe(0);
    expect(await notes(pA, viewer.appUserId, 'field_conflict')).toBe(0);
    expect(await notes(pA, approver.appUserId, 'field_conflict')).toBe(0);
    expect(await notes(pA, editorElsewhere.appUserId, 'field_conflict')).toBe(0);
    expect(await notes(pA, editor.appUserId, 'field_measurements_received')).toBe(0);

    // The review pill: one open field_conflict item naming the pin.
    expect(await openItems(pA, 'field_conflict')).toEqual([pin.id]);

    // The resend after a lost answer: duplicate, still one pin, one item and one notification.
    expect(await syncFieldAction(db(crew), pA, flag)).toMatchObject({ ok: true, status: 'duplicate' });
    expect(
      await harnessSql()`select id from public.field_pin where project_id = ${pA}::uuid and kind = 'conflict'`,
    ).toHaveLength(1);
    expect(await openItems(pA, 'field_conflict')).toHaveLength(1);
    expect(await notes(pA, editor.appUserId, 'field_conflict')).toBe(1);

    // The row the route reads back for the event.
    expect(await fieldMeasureRow(db(crew), 'conflict_flag', flag.id)).toEqual({ id: pin.id, photo: null });
  });

  it('AC-EZD-1407-2 a sent measurement is recorded pending and leaves the model as it was', async () => {
    const before = await modelOf(pA);
    expect(before.objects.some((o) => o.object_id === OBJECT)).toBe(true);
    const send = action('measurement');
    expect(await syncFieldAction(db(foreman), pA, send)).toMatchObject({ ok: true, status: 'synced' });

    const rows = await harnessSql()`select * from public.field_measurement where change_id = ${send.id}::uuid`;
    expect(rows).toHaveLength(1);
    const m = rows[0]!;
    expect(m).toMatchObject({
      tenant_id: tA,
      project_id: pA,
      status: 'pending',
      object_id: OBJECT,
      room_id: room,
      point_a: { x: 15, y: 24 },
      point_b: { x: 51, y: 24 },
      note: 'Opening is wide at the top',
      photo_path: null,
      submitted_by: foreman.appUserId,
      base_version_id: version,
      field_pack_issue_id: issue,
    });
    expect(Number(m.measured_value)).toBe(36.25);
    expect(Number(m.drawing_value)).toBe(36);
    expect((m.submitted_at as Date).getTime()).toBe(QUEUED_AT);

    // Every object row and every version is exactly as before.
    expect(await modelOf(pA)).toEqual(before);

    // The office for a measurement: Approve field measurements. The sender and the Edit model member get none.
    expect(await notes(pA, approver.appUserId, 'field_measurements_received')).toBe(1);
    expect(await notes(pA, foreman.appUserId, 'field_measurements_received')).toBe(0);
    expect(await notes(pA, editor.appUserId, 'field_measurements_received')).toBe(0);
    expect(await notes(pA, editorElsewhere.appUserId, 'field_measurements_received')).toBe(0);
    expect(await openItems(pA, 'field_measure')).toEqual([`measurement:${m.id}`]);

    expect(await syncFieldAction(db(foreman), pA, send)).toMatchObject({ ok: true, status: 'duplicate' });
    expect(await notes(pA, approver.appUserId, 'field_measurements_received')).toBe(1);
    expect(await modelOf(pA)).toEqual(before);
  });

  it('a flagged conflict leaves the model as it was too', async () => {
    const before = await modelOf(pA);
    expect(await syncFieldAction(db(foreman), pA, action('conflict_flag'))).toMatchObject({ ok: true });
    expect(await modelOf(pA)).toEqual(before);
  });

  it('a measurement with no room, object or note is recorded with none', async () => {
    const send = action('measurement');
    send.ops = { ...send.ops, roomId: null, objectId: null, note: null };
    expect(await syncFieldAction(db(foreman), pA, send)).toMatchObject({ ok: true, status: 'synced' });
    const [m] = await harnessSql()`
      select room_id, object_id, note from public.field_measurement where change_id = ${send.id}::uuid`;
    expect(m).toEqual({ room_id: null, object_id: null, note: null });
  });

  it('the optional photo is kept with the row', async () => {
    const id = crypto.randomUUID();
    const path = `${tA}/${pA}/field-photos/${id}.jpg`;
    uploaded.push(path);
    const started = await startFieldPhoto(db(crew), pA, { id, kind: 'conflict_flag', photo: 'jpg' });
    if (!started.ok || started.upload === null) throw new Error('start refused');
    await uploadFile(started.upload, new Blob([new Uint8Array(1200).fill(0xff) as BlobPart]), {
      contentType: 'image/jpeg',
    });
    expect(await syncFieldAction(db(crew), pA, action('conflict_flag', { id, photo: 'jpg' }))).toMatchObject({
      ok: true,
      status: 'synced',
    });
    expect(await fieldMeasureRow(db(crew), 'conflict_flag', id)).toMatchObject({ photo: path });
  });

  it('each button needs its own switch (S17 Permissions, Decision 5: Crew has Flag conflict, not Send)', async () => {
    const send = action('measurement');
    expect(await syncFieldAction(db(crew), pA, send)).toEqual({ ok: false, code: 'permission_denied' });
    const flag = action('conflict_flag');
    expect(await syncFieldAction(db(viewer), pA, flag)).toEqual({ ok: false, code: 'permission_denied' });
    expect(await recorded(send.id)).toBe(0);
    expect(await recorded(flag.id)).toBe(0);
    // A member who cannot see the project.
    expect(await syncFieldAction(db(editorElsewhere), pA, action('conflict_flag'))).toMatchObject({ ok: false });
  });

  it('ops that are not a measurement are refused and nothing is recorded', async () => {
    const bad: Array<Record<string, unknown>> = [
      {},
      { ...action('measurement').ops, measured: 0 },
      { ...action('measurement').ops, measured: '36' },
      { ...action('measurement').ops, drawing: -1 },
      { ...action('measurement').ops, a: { x: 15 } },
      { ...action('measurement').ops, objectId: 'SB36' },
      { ...action('measurement').ops, note: '' },
      { ...action('measurement').ops, note: 'x'.repeat(1001) },
      { ...action('measurement').ops, extra: true },
      // An issue of another project of the company, and no such issue.
      { ...action('measurement').ops, issueId: issueA2 },
      { ...action('measurement').ops, issueId: crypto.randomUUID() },
    ];
    for (const ops of bad) {
      for (const kind of ['measurement', 'conflict_flag'] as const) {
        const a = action(kind, { ops });
        expect(await syncFieldAction(db(foreman), pA, a), JSON.stringify(ops)).toEqual({
          ok: false,
          code: 'invalid_input',
        });
        expect(await recorded(a.id)).toBe(0);
      }
    }
  });

  it('rule 4: another company reads none of the rows and cannot flag or send on the project', async () => {
    for (const table of ['field_measurement', 'field_pin'] as const) {
      const mine = await db(foreman).from(table).select('id').eq('project_id', pA);
      expect(mine.error).toBeNull();
      expect(mine.data!.length).toBeGreaterThan(0);
      const theirs = await db(other).from(table).select('id').eq('project_id', pA);
      expect(theirs.error).toBeNull();
      expect(theirs.data).toEqual([]);
      const all = await db(other).from(table).select('id');
      expect(all.data).toEqual([]);
    }
    for (const kind of ['measurement', 'conflict_flag'] as const) {
      const a = action(kind);
      expect(await syncFieldAction(db(other), pA, a)).toEqual({ ok: false, code: 'project_not_found' });
      expect(await recorded(a.id)).toBe(0);
    }
    // Their own project takes no issue of ours.
    expect(await syncFieldAction(db(other), pB, action('conflict_flag'))).toEqual({
      ok: false,
      code: 'invalid_input',
    });
  });

  it('rule 4: no member writes the rows directly, in their own company or another', async () => {
    const [m] = await harnessSql()<{ id: string }[]>`
      select id from public.field_measurement where project_id = ${pA}::uuid limit 1`;
    const [pin] = await harnessSql()<{ id: string }[]>`
      select id from public.field_pin where project_id = ${pA}::uuid limit 1`;
    for (const who of [other, foreman, editor]) {
      const tenant = who === other ? (await harnessSql()`select tenant_id from public.project where id = ${pB}::uuid`)[0]!.tenant_id : tA;
      const project = who === other ? pB : pA;
      const addM = await db(who).from('field_measurement').insert({
        tenant_id: tenant,
        project_id: project,
        point_a: { x: 0, y: 0 },
        point_b: { x: 1, y: 0 },
        measured_value: 1,
        drawing_value: 1,
        submitted_at: new Date().toISOString(),
      });
      expect(addM.error).not.toBeNull();
      const addP = await db(who).from('field_pin').insert({
        tenant_id: tenant,
        project_id: project,
        xy: { x: 0, y: 0 },
        kind: 'note',
        created_at: new Date().toISOString(),
      });
      expect(addP.error).not.toBeNull();
      await db(who).from('field_measurement').update({ status: 'approved' }).eq('id', m!.id);
      await db(who).from('field_pin').update({ status: 'resolved' }).eq('id', pin!.id);
      await db(who).from('field_measurement').delete().eq('id', m!.id);
      await db(who).from('field_pin').delete().eq('id', pin!.id);
    }
    expect(
      await harnessSql()`select status from public.field_measurement where id = ${m!.id}::uuid`,
    ).toEqual([{ status: 'pending' }]);
    expect(await harnessSql()`select status from public.field_pin where id = ${pin!.id}::uuid`).toEqual([
      { status: 'open' },
    ]);
  });

  it('a member listed on another project only reads none of this project', async () => {
    for (const table of ['field_measurement', 'field_pin'] as const) {
      const rows = await db(editorElsewhere).from(table).select('id').eq('project_id', pA);
      expect(rows.data).toEqual([]);
    }
  });
  // CLAUDE.md rule 4, the EZD-006 harness: a row of company A is invisible and unwritable to company B's member.
  describeTenantIsolation('field_measurement', {
    makeRow: (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      point_a: { x: 15, y: 24 },
      point_b: { x: 51, y: 24 },
      measured_value: 36.25,
      drawing_value: 36,
      submitted_by: ctx.member.appUserId,
      submitted_at: new Date(QUEUED_AT).toISOString(),
      note: 'n',
    }),
    update: { note: 'changed' },
  });

  describeTenantIsolation('field_pin', {
    makeRow: (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      xy: { x: 33, y: 24 },
      kind: 'conflict',
      measured: 36.25,
      drawing: 36,
      delta: 0.25,
      created_by: ctx.member.appUserId,
      created_at: new Date(QUEUED_AT).toISOString(),
      note: 'n',
    }),
    update: { note: 'changed' },
  });
});
