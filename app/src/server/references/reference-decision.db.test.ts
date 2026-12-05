// EZD-910 on the local stack (AC-EZD-910-1; S11 Keep / Accept; S11 Decisions 1, 5; S11 Events;
// vault/build/assumptions/EZD-910.md Settled "What the buttons act on", "Permission and lock", "Flags after Accept",
// "Events", "AC test"; CLAUDE.md rule 4).
// - AC-EZD-910-1: Accept Arch rev C on the fixture pair (fixtures/synthetic/architect-plan.dxf as rev B,
//   architect-plan-rev.dxf as rev C, a wall on the moved partition's new face): the model's object rows and its
//   checkpoint (model_version) count are unchanged, C is current with decision accepted and B is not, and the diff
//   still lists the wall as affected (it stays flagged). Its review item is resolved and reference.version_accepted
//   is logged with { referenceId, fromVersion 1, toVersion 2, revLabel 'C' }.
// - Keep: the version's decision is kept, the current version stays current, its review item is resolved, no event.
// - Refusals: without Upload references (42501), another company's member (P0002, nothing changes), the current
//   version (55000), a decision that is neither (22023).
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
  type Session,
} from '../../../test-harness/rls/fixtures';
import { buildReferenceDiff } from '../jobs/reference-diff/build';
import { decideReferenceVersion, isVersionOf } from './reference-decision';
import { readReferenceDiff } from './reference-diff';

type Db = Parameters<typeof decideReferenceVersion>[0];
const db = (s: Session) => s.serverDb as unknown as Db;
const LEVEL = '00000000-0000-4000-8000-0000000000a1';

describe('EZD-910 keep or accept a reference revision', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let uploader: Session;
  let uploaderUser = '';
  let viewer: Session;
  let outsider: Session;
  let revB: SeededReference;
  let revC: SeededReference;
  let revD: SeededReference;
  const seeded: SeededReference[] = [];
  const wall = randomUUID();

  type Version = {
    id: string;
    is_current: boolean;
    decision: string | null;
    decided_at: string | null;
  };
  const versions = async (): Promise<Record<string, Version>> => {
    const rows = await harnessSql()<Version[]>`
      select id, is_current, decision, decided_at from public.reference_drawing
      where reference_id = ${revB.referenceId}::uuid`;
    return Object.fromEntries(rows.map((r) => [r.id, r]));
  };
  const openItems = async (versionId: string) =>
    (
      await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.review_item
        where project_id = ${pA}::uuid and source = 'reference_revision' and source_ref = ${versionId}
          and resolved_at is null`
    )[0].n;
  const accepted = async () =>
    harnessSql()<
      { actor_app_user_id: string; object_type: string; object_id: string; details: unknown }[]
    >`
      select actor_app_user_id, object_type, object_id, details from public.event_log
      where tenant_id = ${tA}::uuid and action = 'reference.version_accepted'`;
  const modelRows = async () =>
    harnessSql()<{ object_id: string; data: unknown; updated_seq: number; deleted: boolean }[]>`
      select object_id, data, updated_seq, deleted from public.model_object
      where project_id = ${pA}::uuid order by object_id`;
  const checkpoints = async () =>
    (
      await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.model_version where project_id = ${pA}::uuid`
    )[0].n;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const up = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, up.membershipId, ['view_projects', 'upload_references']);
    uploader = await signIn(up.email);
    uploaderUser = up.appUserId;
    const view = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, view.membershipId, ['view_projects']);
    viewer = await signIn(view.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects', 'upload_references']);
    outsider = await signIn(out.email);

    const at = { tenantId: tA, projectId: pA, uploadSource: true };
    revB = await seedReadyReference(adminDb(), { ...at, revLabel: 'B' });
    revC = await seedReadyReference(adminDb(), {
      ...at,
      fixture: 'fixtures/synthetic/architect-plan-rev.dxf',
      versionOf: revB.referenceId,
      versionNo: 2,
      revLabel: 'C',
    });
    revD = await seedReadyReference(adminDb(), {
      ...at,
      fixture: 'fixtures/synthetic/architect-plan-rev-nohandles.dxf',
      versionOf: revB.referenceId,
      versionNo: 3,
      revLabel: 'D',
    });
    seeded.push(revB, revC, revD);
    // The uploads' review items, as save_reference_version opens them.
    for (const v of [revC, revD])
      await harnessSql()`select private.add_review_item(${pA}::uuid, 'reference_revision', ${v.referenceId})`;

    // Not aligned, so file inches are plan inches: a wall on the moved partition's new face (x 126), as in the
    // EZD-909a diff job test.
    const objects = await adminDb()
      .from('model_object')
      .insert([
        {
          project_id: pA,
          object_id: LEVEL,
          tenant_id: tA,
          type: 'floor',
          data: { name: 'First floor', order: 1 },
          schema_version: 1,
          updated_seq: 1,
        },
        {
          project_id: pA,
          object_id: wall,
          tenant_id: tA,
          type: 'wall',
          data: {
            geometry: { start: { x: 126, y: 6 }, end: { x: 126, y: 100 } },
            level: LEVEL,
            status: 'existing',
            attributes: { thickness: 4, thicknessSide: 'left', height: 96 },
          },
          schema_version: 1,
          updated_seq: 1,
        },
      ]);
    if (objects.error) throw objects.error;
    const tol = await adminDb()
      .from('tenant')
      .update({ defaults: { reference_change_tolerance: 0.5 } })
      .eq('id', tA);
    if (tol.error) throw tol.error;
    await buildReferenceDiff(adminDb() as never, {
      tenantId: tA,
      projectId: pA,
      fromVersionId: revB.referenceId,
      toVersionId: revC.referenceId,
    });
  }, 180000);

  afterAll(async () => {
    try {
      for (const s of seeded) await removeSeededReference(adminDb(), s);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('starts with B current and C, D undecided', async () => {
    const v = await versions();
    expect(v[revB.referenceId]).toMatchObject({ is_current: true });
    expect(v[revC.referenceId]).toMatchObject({ is_current: false, decision: null });
    expect(v[revD.referenceId]).toMatchObject({ is_current: false, decision: null });
    expect(
      await isVersionOf(db(uploader), {
        projectId: pA,
        referenceId: revB.referenceId,
        versionId: revC.referenceId,
      }),
    ).toBe(true);
  });

  it('refuses a member without Upload references (42501) and changes nothing', async () => {
    const before = await versions();
    expect(
      await decideReferenceVersion(db(viewer), {
        projectId: pA,
        versionId: revC.referenceId,
        decision: 'accepted',
      }),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect(await versions()).toEqual(before);
    expect(await openItems(revC.referenceId)).toBe(1);
  });

  it("another company's member cannot see or decide this company's versions (P0002)", async () => {
    const before = await versions();
    expect(
      await isVersionOf(db(outsider), {
        projectId: pA,
        referenceId: revB.referenceId,
        versionId: revC.referenceId,
      }),
    ).toBe(false);
    for (const decision of ['kept', 'accepted'] as const) {
      expect(
        await decideReferenceVersion(db(outsider), {
          projectId: pA,
          versionId: revC.referenceId,
          decision,
        }),
      ).toEqual({ ok: false, code: 'reference_not_found' });
    }
    expect(await versions()).toEqual(before);
    expect(await openItems(revC.referenceId)).toBe(1);
    expect(await accepted()).toEqual([]);
  });

  it('refuses the current version (55000) and a decision that is neither (22023)', async () => {
    expect(
      await decideReferenceVersion(db(uploader), {
        projectId: pA,
        versionId: revB.referenceId,
        decision: 'accepted',
      }),
    ).toEqual({ ok: false, code: 'already_current' });
    expect(
      await decideReferenceVersion(db(uploader), {
        projectId: pA,
        versionId: revC.referenceId,
        decision: 'maybe' as never,
      }),
    ).toEqual({ ok: false, code: 'invalid_input' });
    expect((await versions())[revC.referenceId]).toMatchObject({ decision: null });
  });

  it('Keep Arch rev B: D is stored as kept, B stays current, its review item is resolved, no event', async () => {
    expect(
      await decideReferenceVersion(db(uploader), {
        projectId: pA,
        versionId: revD.referenceId,
        decision: 'kept',
      }),
    ).toEqual({ ok: true });
    const v = await versions();
    expect(v[revB.referenceId]).toMatchObject({ is_current: true });
    expect(v[revD.referenceId]).toMatchObject({ is_current: false, decision: 'kept' });
    expect(v[revD.referenceId].decided_at).not.toBeNull();
    expect(await openItems(revD.referenceId)).toBe(0);
    expect(await openItems(revC.referenceId)).toBe(1);
    expect(await accepted()).toEqual([]);
  });

  it('AC-EZD-910-1 accepting Arch rev C leaves model objects unchanged and flagged', async () => {
    const objectsBefore = await modelRows();
    const checkpointsBefore = await checkpoints();
    const pair = {
      projectId: pA,
      referenceId: revB.referenceId,
      fromVersionId: revB.referenceId,
      toVersionId: revC.referenceId,
    };
    const diffBefore = await readReferenceDiff(db(uploader), pair);
    expect(diffBefore).toMatchObject({ status: 'ready', affectedObjectIds: [wall] });

    expect(
      await decideReferenceVersion(db(uploader), {
        projectId: pA,
        versionId: revC.referenceId,
        decision: 'accepted',
      }),
    ).toEqual({ ok: true });

    // Model unchanged: the same object rows and no new checkpoint.
    expect(await modelRows()).toEqual(objectsBefore);
    expect(objectsBefore.map((o) => o.object_id)).toContain(wall);
    expect(await checkpoints()).toBe(checkpointsBefore);
    // C is current; B is not.
    const v = await versions();
    expect(v[revC.referenceId]).toMatchObject({ is_current: true, decision: 'accepted' });
    expect(v[revC.referenceId].decided_at).not.toBeNull();
    expect(v[revB.referenceId]).toMatchObject({ is_current: false });
    expect(v[revD.referenceId]).toMatchObject({ is_current: false, decision: 'kept' });
    // Still flagged: the pair's diff lists the same affected objects and changes.
    const diffAfter = await readReferenceDiff(db(uploader), pair);
    expect(diffAfter).toMatchObject({ status: 'ready', affectedObjectIds: [wall] });
    expect(diffAfter!.changes).toEqual(diffBefore!.changes);
    // The review item is resolved and the accept is logged.
    expect(await openItems(revC.referenceId)).toBe(0);
    expect(await accepted()).toEqual([
      {
        actor_app_user_id: uploaderUser,
        object_type: 'project',
        object_id: pA,
        details: { referenceId: revB.referenceId, fromVersion: 1, toVersion: 2, revLabel: 'C' },
      },
    ]);
  });

  it('the accepted version cannot be accepted again (55000); B can be accepted back', async () => {
    expect(
      await decideReferenceVersion(db(uploader), {
        projectId: pA,
        versionId: revC.referenceId,
        decision: 'accepted',
      }),
    ).toEqual({ ok: false, code: 'already_current' });
    expect(
      await decideReferenceVersion(db(uploader), {
        projectId: pA,
        versionId: revB.referenceId,
        decision: 'accepted',
      }),
    ).toEqual({ ok: true });
    const v = await versions();
    expect(
      Object.values(v)
        .filter((r) => r.is_current)
        .map((r) => r.id),
    ).toEqual([revB.referenceId]);
  });
});
