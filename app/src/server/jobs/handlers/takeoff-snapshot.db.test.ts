// EZD-1611c on the local stack (AC-EZD-1611c-2 "a send stores exactly one takeoff row and emits takeoff.updated",
// AC-EZD-1611c-3 "a working save stores none"; vault/build/assumptions/EZD-1611c.md Settled "When and how the row is
// written", "Tests (AC-EZD-1611c-2, -3)"): a send through send_to_client queues exactly one takeoff_snapshot job.
// Running it stores one takeoff row, with the lines of the frozen version (the ACT fixture, worked by hand in
// packages/geometry/src/takeoff/fixtures/act.md), and one event_log takeoff.updated row; running it again stores
// nothing. A save_objects call queues none. A job of another company naming the version writes nothing. A permit
// issue (Rev N, which never sets is_sent) queues one job too, and a version both sent and issued gets one row.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { createFakeClock } from '../../../../test-harness/jobs/fake-clock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../test-harness/rls/fixtures';
import type { Database } from '../../db/database.types';
import { sendToClient } from '../../sends/sends';
import { issuePermitSet } from '../../sheets/issue-revision';
import { storedTakeoffLine, takeoffSnapshotHandler } from './takeoff-snapshot';

const fixtures = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../packages/geometry/src/takeoff/fixtures',
);
const read = (f: string) => JSON.parse(readFileSync(path.join(fixtures, f), 'utf8'));
const model = read('act.model.json') as {
  objects: { id: string; type: string; schema_version: number; data: Record<string, unknown> }[];
};
const expectedLines = (read('act.expected.json') as { lines: unknown[] }).lines;

// EZD-3097: a sent version's takeoff is all work (every object not Demo), so the three Existing rooms and the Existing
// Storage grid count too. Worked by hand from act.md's model (rooms with no walls or openings): each room gives
// drywall (its ceiling), paint walls (0 SF, no wall faces), paint ceiling and base trim, 12 lines; Office and Hall keep
// act.md's 11 ACT lines; Storage's 2 x 4 grid adds 5 (tile, mains, 4 ft tees, wall angle, hanger wire): 28 lines.
// Office 144 x 120 = 120.0 SF, perimeter 528" = 44.0 LF; Hall 120 x 72 = 60.0 SF, perimeter 384" = 32.0 LF; Storage
// 96 x 96 = 64.0 SF, perimeter 384" = 32.0 LF (EZD-3100: base trim is 0 LF, no wall faces; the perimeters feed ACT). Storage ACT: mains ceil(96 / 48) = 2, each 96": 192" = 16.0 LF, ceil(192 / 144) = 2 pieces;
// wall angle 32.0 LF, ceil(384 / 144) = 3 pieces; hanger wire 2 x ceil(96 / 48) = 4.
// EZD-3098: each room also gives floor area and flooring (no cabinets, so both its floor SF): 28 + 3 x 2 = 34 lines.
// EZD-3099: each room also gives gross wall area, openings and net drywall and paint, all 0 SF (no wall faces):
// 34 + 3 x 3 = 43 lines.
// EZD-3100: base trim is read from wall faces only (inside lengths of the room's non-demo wall faces), so a room with no
// walls has 0 LF of base trim (the line stays, at 0).
// EZD-3103: each room also gives a ceiling area line, its floor area (flat ceilings): 43 + 3 = 46 lines.
// EZD-3110: each room also gives a flooring material line, its flooring SF (no tile layout, so plank): 46 + 3 = 49.
const ALL_LINES = 49;
const uidOf = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
function expectAllWork(lines: unknown[], actLines: unknown[]): void {
  expect(lines).toHaveLength(ALL_LINES);
  expect(lines).toEqual(expect.arrayContaining(actLines));
  const qty = (room: number, item: string) =>
    (lines as { roomId: string | null; item: string; qty: number }[])
      .filter((l) => l.roomId === uidOf(room) && l.item === item)
      .map((l) => l.qty);
  for (const [room, sf] of [
    [0x31, 120],
    [0x32, 60],
    [0x33, 64],
  ] as const) {
    expect(qty(room, 'drywall')).toEqual([sf]);
    expect(qty(room, 'paint_walls')).toEqual([0]);
    expect(qty(room, 'paint_ceiling')).toEqual([sf]);
    expect(qty(room, 'base_trim')).toEqual([0]);
    expect(qty(room, 'floor_area')).toEqual([sf]);
    expect(qty(room, 'flooring')).toEqual([sf]);
    expect(qty(room, 'ceiling_area')).toEqual([sf]);
    expect(qty(room, 'wall_gross')).toEqual([0]);
    expect(qty(room, 'openings')).toEqual([0]);
    expect(qty(room, 'wall_net')).toEqual([0]);
    expect(qty(room, 'flooring_material')).toEqual([sf]);
  }
  const storage = (item: string) =>
    (lines as { roomId: string | null; item: string }[]).find(
      (l) => l.roomId === uidOf(0x33) && l.item === item,
    );
  expect(storage('act_main')).toMatchObject({ qty: 16, order: { unit: 'pieces', value: 2 } });
  expect(storage('act_wall_angle')).toMatchObject({ qty: 32, order: { unit: 'pieces', value: 3 } });
  expect(storage('act_hanger_wire')).toMatchObject({ qty: 4 });
}

const SENDER = [
  'view_projects',
  'edit_model',
  'send_to_client',
  'issue_permit_sets',
  'issue_revisions',
] as const;
const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

type JobRow = { id: string; payload: { modelVersionId: string } };

describe('EZD-1611c takeoff snapshot at send', () => {
  let release: () => Promise<void>;
  let tenant = '';
  let other = '';
  let project = '';
  let saved = '';
  let issued = '';
  let s: Session;

  const jobsOf = (p: string) =>
    harnessSql()<JobRow[]>`
      select id, payload from public.job where project_id = ${p}::uuid and kind = 'takeoff_snapshot'`;
  const run = async (versionId: string, tenantId = tenant, projectId = project) => {
    const clock = createFakeClock();
    return takeoffSnapshotHandler.run({
      job: {
        id: crypto.randomUUID(),
        tenant_id: tenantId,
        project_id: projectId,
        kind: 'takeoff_snapshot',
        attempts: 1,
      } as never,
      payload: takeoffSnapshotHandler.payload.parse({ modelVersionId: versionId }),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: clock.sleep,
      signal: new AbortController().signal,
    });
  };
  const takeoffRows = (versionId: string) =>
    harnessSql()<{ project_id: string; lines: unknown[]; schema_version: number }[]>`
      select project_id, lines, schema_version from public.takeoff where model_version_id = ${versionId}::uuid`;
  const events = (p: string) =>
    harnessSql()<{ details: Record<string, unknown>; actor_app_user_id: string | null }[]>`
      select details, actor_app_user_id from public.event_log
      where action = 'takeoff.updated' and object_type = 'project' and object_id = ${p}::uuid`;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    [project, saved, issued] = await createProjects(tenant, 3);
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Zed Co', 'zedco@example.test') returning id`;
    await sql`update public.project set customer_id = ${c!.id}::uuid where tenant_id = ${tenant}::uuid`;
    for (const p of [project, saved, issued])
      for (const o of model.objects)
        await sql`
          insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
          values (${p}::uuid, ${o.id}::uuid, ${tenant}::uuid, ${o.type}, ${sql.json(o.data as never)},
            ${o.schema_version}, 1)`;
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [...SENDER]);
    s = await signIn(m.email);
    other = await createTenant();
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  }, 180000);

  it('AC-EZD-1611c-2 a send queues one job; running it stores one takeoff row and one takeoff.updated', async () => {
    const r = await sendToClient(
      db(s),
      { projectId: project, note: null },
      { env: ENV, requestIp: async () => null },
    );
    if (!r.ok) throw new Error('send refused: ' + r.code);
    const versionId = r.send.modelVersionId;

    const jobs = await jobsOf(project);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.payload).toEqual({ modelVersionId: versionId });
    expect(await takeoffRows(versionId)).toEqual([]);

    // The ACT fixture's lines (act.md), as the job stores them, among the all-work lines (EZD-3097).
    const stored = expectedLines.map((l) => storedTakeoffLine(l as never));
    expect(await run(versionId)).toEqual({ done: { modelVersionId: versionId, lines: ALL_LINES } });
    // The row carries the frozen version's schema version.
    const [v] = await harnessSql()<{ schema_version: number }[]>`
      select schema_version from public.model_version where id = ${versionId}::uuid`;
    const rows = await takeoffRows(versionId);
    expect(rows).toEqual([
      { project_id: project, lines: expect.any(Array), schema_version: v!.schema_version },
    ]);
    expectAllWork(rows[0]!.lines, stored);
    expect(await events(project)).toEqual([
      {
        details: {
          model_version_id: versionId,
          version_no: 1,
          rev_no: null,
          line_count: ALL_LINES,
        },
        actor_app_user_id: null,
      },
    ]);

    // A second run (a retry) stores nothing more and writes no second event.
    expect(await run(versionId)).toEqual({ done: { modelVersionId: versionId, lines: ALL_LINES } });
    expect(await takeoffRows(versionId)).toHaveLength(1);
    expect(await events(project)).toHaveLength(1);
    expect(await jobsOf(project)).toHaveLength(1);
  });

  it('a job of another company naming the version writes nothing', async () => {
    const [job] = await jobsOf(project);
    const versionId = job!.payload.modelVersionId;
    await expect(run(versionId, other, project)).rejects.toMatchObject({
      code: 'version_not_found',
    });
    const n = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.takeoff where tenant_id = ${other}::uuid`;
    expect(n[0]!.n).toBe(0);
  });

  it('AC-EZD-1611c-3 a working save stores none', async () => {
    const lock = await s.serverDb.rpc('acquire_edit_lock', {
      p_project: saved,
      p_device_id: 'dev-1611c',
    });
    if (lock.error) throw new Error(lock.error.message);
    const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    const office = model.objects.find((o) => o.type === 'room')!;
    const data = {
      ...office.data,
      attributes: { ...(office.data.attributes as object), name: 'Front office' },
    };
    const save = await s.serverDb.rpc('save_objects', {
      p_project: saved,
      p_lock_epoch: epoch,
      p_changes: [
        { id: office.id, base_seq: 1, deleted: false, type: 'room', schema_version: 8, data },
      ],
    });
    expect(save.error).toBeNull();
    const name = await harnessSql()<{ name: string }[]>`
      select data -> 'attributes' ->> 'name' as name from public.model_object
      where project_id = ${saved}::uuid and object_id = ${office.id}::uuid`;
    expect(name).toEqual([{ name: 'Front office' }]);
    expect(await jobsOf(saved)).toEqual([]);
    const rows = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.takeoff where project_id = ${saved}::uuid`;
    expect(rows[0]!.n).toBe(0);
  });

  it('a Rev N issue queues one job; running it stores one takeoff row and one takeoff.updated (S19 step 3; 13b R8)', async () => {
    const r = await issuePermitSet(db(s), {
      projectId: issued,
      description: null,
      electrical: null,
      ip: null,
    });
    if (!r.ok) throw new Error('issue refused: ' + JSON.stringify(r));
    const [rev] = await harnessSql()<{ model_version_id: string; rev_no: number }[]>`
      select model_version_id, rev_no from public.permit_revision where project_id = ${issued}::uuid`;
    const versionId = rev!.model_version_id;
    // The issue does not mark the version sent; the permit_revision trigger queues the job.
    const [v] = await harnessSql()<{ is_sent: boolean }[]>`
      select is_sent from public.model_version where id = ${versionId}::uuid`;
    expect(v!.is_sent).toBe(false);
    const jobs = await jobsOf(issued);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.payload).toEqual({ modelVersionId: versionId });

    const stored = expectedLines.map((l) => storedTakeoffLine(l as never));
    expect(await run(versionId, tenant, issued)).toEqual({
      done: { modelVersionId: versionId, lines: ALL_LINES },
    });
    const rows = await takeoffRows(versionId);
    expect(rows).toHaveLength(1);
    expectAllWork(rows[0]!.lines, stored);
    expect(await events(issued)).toEqual([
      {
        details: {
          model_version_id: versionId,
          version_no: null,
          rev_no: 0,
          line_count: ALL_LINES,
        },
        actor_app_user_id: null,
      },
    ]);
    expect(await run(versionId, tenant, issued)).toEqual({
      done: { modelVersionId: versionId, lines: ALL_LINES },
    });
    expect(await takeoffRows(versionId)).toHaveLength(1);
    expect(await events(issued)).toHaveLength(1);
  });

  it('a version that is both sent and issued still gets one job, one row and one event', async () => {
    // The version the first test sent (its job and row exist) now also gets a permit revision.
    const [job] = await jobsOf(project);
    const versionId = job!.payload.modelVersionId;
    await harnessSql()`
      insert into public.permit_revision (tenant_id, project_id, rev_no, model_version_id, sent_to)
      values (${tenant}::uuid, ${project}::uuid, 0, ${versionId}::uuid, 'client')`;
    expect(await jobsOf(project)).toHaveLength(1);
    await run(versionId);
    expect(await takeoffRows(versionId)).toHaveLength(1);
    expect(await events(project)).toHaveLength(1);
  });

  it('takeoff_snapshot is safe to run twice', async () => {
    const [job] = await jobsOf(project);
    await expectSafeToRunTwice('takeoff_snapshot', {
      payload: { modelVersionId: job!.payload.modelVersionId },
      job: { tenant_id: tenant, project_id: project },
    });
  });
});
