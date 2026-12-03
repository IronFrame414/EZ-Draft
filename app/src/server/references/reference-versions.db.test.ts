// EZD-908 on the local stack (AC-EZD-908-1 "A second upload becomes Arch rev C of the same reference"; S11 Decisions
// 1, 2; CLAUDE.md rule 4; vault/build/assumptions/EZD-908.md Settled "Versions and the current one", "What a new
// version copies", "New rev badge and the review pill", "Event", "AC test"): the reference_convert job's write of a
// new version (saveReferenceVersion → public.save_reference_version).
// - The first upload (Arch rev B, as the AC test's first letter) is version 1 and current, its reference_id its own id.
// - A second upload typed C is version 2 of the same reference, reads "Arch rev C", is not current (B stays current),
//   carries B's alignment and floor and each same-named layer's visibility and converted flag, opens one
//   reference_revision review item (project open_items_count 1) and logs reference.version_uploaded with
//   { referenceId, version 2, revLabel C } by the job's creator.
// - Run twice for the same file: still two versions, one item, one event.
// - A job of company B that names company A's reference writes nothing (reference_not_found); members cannot call the
//   function; company B cannot read A's versions.
import { randomUUID } from 'node:crypto';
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
import { listProjectReferences } from './reference-read';
import { saveReferenceVersion, type SavedConversion } from './reference-versions';

type Db = Parameters<typeof saveReferenceVersion>[0];
const secret = () => adminDb() as unknown as Db;
const member = (s: Session) => s.serverDb as unknown as Db;

const ALIGNED = {
  method: 'one_point',
  offset_x: 12,
  offset_y: -6,
  rotation_deg: 0,
  residual_in: 0,
};
const FLOOR = 'floor-1';

describe('EZD-908 reference versions', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let tB = '';
  let pB = '';
  let a: Member;
  let sA: Session;
  let sB: Session;
  let first: SeededReference;
  let hiddenLayer = '';
  let convertedLayer = '';

  async function sourceFile(tenant: string, project: string): Promise<string> {
    const id = randomUUID();
    await harnessSql()`
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes, uploaded_at)
      values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, 'dxf', ${`${tenant}/${project}/${id}`},
        'architect-plan-c.dxf', 'image/vnd.dxf', 10, now())`;
    return id;
  }

  async function job(tenant: string, project: string, createdBy: string | null): Promise<string> {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
      values (${tenant}::uuid, ${project}::uuid, 'reference_convert', '{}'::jsonb, 'done', 1, ${createdBy}::uuid)
      returning id`;
    return row!.id;
  }

  // The new file's conversion as the job leaves it: the same layers as the fixture, all visible, none converted.
  async function conversion(tenant: string, project: string): Promise<SavedConversion> {
    const [row] = await harnessSql()<{ layer_state: Array<Record<string, unknown>> }[]>`
      select layer_state from public.reference_drawing where id = ${first.referenceId}::uuid`;
    return {
      status: 'ready',
      error: null,
      units: 'inches',
      layer_state: row!.layer_state.map((l) => ({ ...l, visible: true, converted: false })),
      not_read: {},
      manifest_path: `${tenant}/${project}/${randomUUID()}/out/reference/manifest.json`,
    } as SavedConversion;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'upload_references']);
    sA = await signIn(a.email);
    tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, ['view_projects', 'upload_references']);
    sB = await signIn(b.email);

    // The first upload, typed B, aligned and on a floor; one layer hidden and one converted.
    first = await seedReadyReference(adminDb(), { tenantId: tA, projectId: pA });
    const [row] = await harnessSql()<{ layer_state: Array<Record<string, unknown>> }[]>`
      select layer_state from public.reference_drawing where id = ${first.referenceId}::uuid`;
    const layers = row!.layer_state;
    hiddenLayer = layers[0]!.name as string;
    convertedLayer = layers[1]!.name as string;
    const changed = layers.map((l) =>
      l.name === hiddenLayer
        ? { ...l, visible: false }
        : l.name === convertedLayer
          ? { ...l, converted: true }
          : l,
    );
    await harnessSql()`
      update public.reference_drawing
        set rev_label = 'B', alignment = ${harnessSql().json(ALIGNED)}, floor_id = ${FLOOR},
            layer_state = ${harnessSql().json(changed as never)}
        where id = ${first.referenceId}::uuid`;
  }, 180000);

  afterAll(async () => {
    try {
      if (first) await removeSeededReference(adminDb(), first);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  let version2 = '';
  let sourceC = '';
  let jobC = '';

  it('EZD-908 the first upload is version 1 of its own reference and current', async () => {
    const [row] = await harnessSql()<
      { reference_id: string; version_no: number; is_current: boolean; decision: string | null }[]
    >`select reference_id, version_no, is_current, decision from public.reference_drawing
        where id = ${first.referenceId}::uuid`;
    expect(row).toEqual({
      reference_id: first.referenceId,
      version_no: 1,
      is_current: true,
      decision: null,
    });
  });

  it('EZD-908 a second upload becomes Arch rev C of the same reference (AC-EZD-908-1)', async () => {
    sourceC = await sourceFile(tA, pA);
    jobC = await job(tA, pA, a.appUserId);
    version2 = await saveReferenceVersion(secret(), {
      jobId: jobC,
      tenantId: tA,
      projectId: pA,
      sourceFileId: sourceC,
      versionOf: first.referenceId,
      revLabel: 'C',
      sourceName: 'Smith Architects',
      row: await conversion(tA, pA),
    });
    const rows = await harnessSql()<
      {
        id: string;
        reference_id: string;
        version_no: number;
        rev_label: string | null;
        is_current: boolean;
        source_name: string | null;
        alignment: unknown;
        floor_id: string | null;
        layer_state: Array<{ name: string; visible: boolean; converted: boolean }>;
      }[]
    >`select id, reference_id, version_no, rev_label, is_current, source_name, alignment, floor_id, layer_state
        from public.reference_drawing where project_id = ${pA}::uuid order by version_no`;
    expect(rows.map((r) => [r.reference_id, r.version_no, r.rev_label, r.is_current])).toEqual([
      [first.referenceId, 1, 'B', true],
      [first.referenceId, 2, 'C', false],
    ]);
    const c = rows[1]!;
    expect(c.id).toBe(version2);
    expect(c.source_name).toBe('Smith Architects');
    // S11 Decisions 2: new versions inherit the alignment (and the floor it draws on).
    expect(c.alignment).toEqual(ALIGNED);
    expect(c.floor_id).toBe(FLOOR);
    // Same-named layers keep B's visibility and converted flag.
    expect(c.layer_state.find((l) => l.name === hiddenLayer)?.visible).toBe(false);
    expect(c.layer_state.find((l) => l.name === convertedLayer)?.converted).toBe(true);

    // One open review item for the new version; the project card's count follows.
    const items = await harnessSql()<{ source: string; source_ref: string }[]>`
      select source, source_ref from public.review_item where project_id = ${pA}::uuid and resolved_at is null`;
    expect(items).toEqual([{ source: 'reference_revision', source_ref: version2 }]);
    const [project] = await harnessSql()<{ open_items_count: number }[]>`
      select open_items_count from public.project where id = ${pA}::uuid`;
    expect(project!.open_items_count).toBe(1);

    // The event, by the person who uploaded (the job's creator), in the same transaction.
    const events = await harnessSql()<
      {
        actor_app_user_id: string | null;
        object_type: string;
        object_id: string;
        details: unknown;
      }[]
    >`select actor_app_user_id, object_type, object_id, details from public.event_log
        where tenant_id = ${tA}::uuid and action = 'reference.version_uploaded'`;
    expect(events).toEqual([
      {
        actor_app_user_id: a.appUserId,
        object_type: 'project',
        object_id: pA,
        details: { referenceId: first.referenceId, version: 2, revLabel: 'C' },
      },
    ]);
  });

  it('EZD-908 the member list reads both versions, current first, with letters and the From name', async () => {
    const list = await listProjectReferences(member(sA), pA);
    expect(
      list.references.map((r) => [
        r.id,
        r.referenceId,
        r.versionNo,
        r.isCurrent,
        r.revLabel,
        r.sourceName,
      ]),
    ).toEqual([
      [first.referenceId, first.referenceId, 1, true, 'B', null],
      [version2, first.referenceId, 2, false, 'C', 'Smith Architects'],
    ]);
    expect(list.references.every((r) => typeof r.receivedAt === 'string')).toBe(true);
  });

  it('EZD-908 run twice for the same file adds no version, item or event', async () => {
    const again = await saveReferenceVersion(secret(), {
      jobId: jobC,
      tenantId: tA,
      projectId: pA,
      sourceFileId: sourceC,
      versionOf: first.referenceId,
      revLabel: 'C',
      sourceName: 'Smith Architects',
      row: await conversion(tA, pA),
    });
    expect(again).toBe(version2);
    const [counts] = await harnessSql()<{ versions: number; items: number; events: number }[]>`
      select
        (select count(*)::int from public.reference_drawing where project_id = ${pA}::uuid) as versions,
        (select count(*)::int from public.review_item where project_id = ${pA}::uuid) as items,
        (select count(*)::int from public.event_log
          where tenant_id = ${tA}::uuid and action = 'reference.version_uploaded') as events`;
    expect(counts).toEqual({ versions: 2, items: 1, events: 1 });
  });

  it('EZD-908 a third upload is version 3 and leaves B current', async () => {
    const id = await saveReferenceVersion(secret(), {
      jobId: await job(tA, pA, a.appUserId),
      tenantId: tA,
      projectId: pA,
      sourceFileId: await sourceFile(tA, pA),
      versionOf: version2,
      revLabel: 'D',
      sourceName: null,
      row: await conversion(tA, pA),
    });
    const [row] = await harnessSql()<
      { version_no: number; reference_id: string; is_current: boolean }[]
    >`
      select version_no, reference_id, is_current from public.reference_drawing where id = ${id}::uuid`;
    expect(row).toEqual({ version_no: 3, reference_id: first.referenceId, is_current: false });
    const current = await harnessSql()<{ id: string }[]>`
      select id from public.reference_drawing where reference_id = ${first.referenceId}::uuid and is_current`;
    expect(current.map((r) => r.id)).toEqual([first.referenceId]);
  });

  it("EZD-908 company B's job cannot add a version to company A's reference (CLAUDE.md rule 4)", async () => {
    const before = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.reference_drawing where reference_id = ${first.referenceId}::uuid`;
    await expect(
      saveReferenceVersion(secret(), {
        jobId: await job(tB, pB, null),
        tenantId: tB,
        projectId: pB,
        sourceFileId: await sourceFile(tB, pB),
        versionOf: first.referenceId,
        revLabel: 'Z',
        sourceName: null,
        row: await conversion(tB, pB),
      }),
    ).rejects.toMatchObject({ code: 'P0002' });
    const after = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.reference_drawing where reference_id = ${first.referenceId}::uuid`;
    expect(after[0]!.n).toBe(before[0]!.n);
    // B reads none of A's versions.
    const { data } = await sB.serverDb
      .from('reference_drawing')
      .select('id')
      .eq('reference_id', first.referenceId);
    expect(data).toEqual([]);
  });

  it('EZD-908 a member cannot call save_reference_version or write a version row', async () => {
    const call = await sA.serverDb.rpc('save_reference_version', {
      p_job: randomUUID(),
      p_source_file: randomUUID(),
      p_reference: first.referenceId,
      p_rev_label: 'E',
      p_source_name: null,
      p_status: 'ready',
      p_error: null,
      p_units: null,
      p_layer_state: [],
      p_convert_status: {},
      p_not_read: {},
      p_manifest_path: null,
    });
    expect(call.error).not.toBeNull();
    const upd = await sA.serverDb
      .from('reference_drawing')
      .update({ is_current: true })
      .eq('id', version2)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const [row] = await harnessSql()<{ is_current: boolean }[]>`
      select is_current from public.reference_drawing where id = ${version2}::uuid`;
    expect(row!.is_current).toBe(false);
  });
});
