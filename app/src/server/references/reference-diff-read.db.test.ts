// EZD-909b on the local stack (AC-EZD-909b-1, -2; S11 Change row, Chip; vault/build/assumptions/EZD-909b.md Settled
// "Change rows and sort", "Canvas tags and chip", "A pair still building, or failed", "AC tests"; CLAUDE.md rule 4).
// - The diff builder stores each change's label (block name or text value) and its old and new boxes in file inches:
//   on the EZD-901a fixture pair (fixtures/synthetic/architect-plan-rev.dxf.expected.json) the wall 108 moved 6"
//   east, so its new box is its old box 6" to the east; the removed INSERT is the LAV block; the changed dim's label
//   is its new value 15'-6".
// - readReferenceDiff reads a pair under RLS and never queues; a queued pair answers its waiting diff job; a pair
//   never asked for is null. A second ask of a ready pair queues no job (the cached result).
// - toleranceSet follows Defaults reference_change_tolerance.
// - Another company's member reads nothing and isReferencePair is false for them.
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
import { isReferencePair, readReferenceDiff, requestReferenceDiff } from './reference-diff';

type Db = Parameters<typeof readReferenceDiff>[0];
const db = (s: Session) => s.serverDb as unknown as Db;
const noKick = { kick: () => {} };

type Stored = {
  kind: string;
  layer: string;
  type: string;
  label: string | null;
  oldBox: number[] | null;
  newBox: number[] | null;
  newValue?: string | null;
};

describe('EZD-909b reference diff read', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let viewer: Session;
  let outsider: Session;
  let plan: SeededReference;
  let rev: SeededReference;
  let third: SeededReference;
  const seeded: SeededReference[] = [];

  const diffJobs = async (from: string, to: string) =>
    (
      await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.job
        where tenant_id = ${tA}::uuid and kind = 'diff'
          and payload ->> 'fromVersionId' = ${from} and payload ->> 'toVersionId' = ${to}`
    )[0].n;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const view = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, view.membershipId, ['view_projects']);
    viewer = await signIn(view.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects']);
    outsider = await signIn(out.email);
    const at = { tenantId: tA, projectId: pA, uploadSource: true };
    plan = await seedReadyReference(adminDb(), { ...at, revLabel: 'B' });
    rev = await seedReadyReference(adminDb(), {
      ...at,
      fixture: 'fixtures/synthetic/architect-plan-rev.dxf',
      versionOf: plan.referenceId,
      versionNo: 2,
      revLabel: 'C',
    });
    third = await seedReadyReference(adminDb(), {
      ...at,
      fixture: 'fixtures/synthetic/architect-plan-rev-nohandles.dxf',
      versionOf: plan.referenceId,
      versionNo: 3,
      revLabel: 'D',
    });
    seeded.push(plan, rev, third);
    const { error } = await adminDb()
      .from('tenant')
      .update({ defaults: { reference_change_tolerance: 0.5 } })
      .eq('id', tA);
    if (error) throw error;
  }, 180000);

  afterAll(async () => {
    try {
      for (const s of seeded) await removeSeededReference(adminDb(), s);
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid and kind = 'diff'`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  const pair = () => ({
    projectId: pA,
    referenceId: plan.referenceId,
    fromVersionId: plan.referenceId,
    toVersionId: rev.referenceId,
  });

  it('a pair never asked for reads as null, and the read queues nothing', async () => {
    expect(await readReferenceDiff(db(viewer), pair())).toBeNull();
    expect(await diffJobs(plan.referenceId, rev.referenceId)).toBe(0);
  });

  it('a queued pair answers its waiting diff job (AC-EZD-909b-2: one job for the pair)', async () => {
    const asked = await requestReferenceDiff(db(viewer), pair(), noKick);
    expect(asked).toMatchObject({ ok: true, status: 'queued', queued: true });
    const read = await readReferenceDiff(db(viewer), pair());
    const [job] = await harnessSql()<{ id: string }[]>`
      select id from public.job where tenant_id = ${tA}::uuid and kind = 'diff'
        and payload ->> 'toVersionId' = ${rev.referenceId}`;
    expect(read).toMatchObject({ status: 'queued', jobId: job.id, changes: [] });
    expect(await diffJobs(plan.referenceId, rev.referenceId)).toBe(1);
  });

  it('the built pair carries each change label and boxes; a second ask uses the cached result (AC-EZD-909b-1, -2)', async () => {
    await buildReferenceDiff(adminDb() as never, {
      tenantId: tA,
      projectId: pA,
      fromVersionId: plan.referenceId,
      toVersionId: rev.referenceId,
    });
    const read = await readReferenceDiff(db(viewer), pair());
    expect(read).toMatchObject({
      status: 'ready',
      jobId: null,
      toleranceSet: true,
      toleranceUsed: 0.5,
    });
    const changes = read!.changes as Stored[];
    expect(changes).toHaveLength(4);

    const moved = changes.find((c) => c.kind === 'moved')!;
    expect(moved).toMatchObject({ layer: 'A-WALL', type: 'LWPOLYLINE', label: null });
    expect(moved.oldBox).toHaveLength(4);
    const shift = moved.newBox!.map((v, i) => v - moved.oldBox![i]);
    for (const [i, want] of [6, 0, 6, 0].entries()) expect(shift[i]).toBeCloseTo(want, 9);

    const removed = changes.find((c) => c.kind === 'removed')!;
    expect(removed).toMatchObject({ layer: 'A-FURN', type: 'INSERT', label: 'LAV', newBox: null });
    expect(removed.oldBox).toHaveLength(4);

    const added = changes.find((c) => c.kind === 'added')!;
    expect(added).toMatchObject({ layer: 'A-GLAZ', type: 'LINE', label: null, oldBox: null });

    const changed = changes.find((c) => c.kind === 'changed')!;
    expect(changed).toMatchObject({ type: 'DIMENSION', label: `15'-6"`, newValue: `15'-6"` });

    const again = await requestReferenceDiff(db(viewer), pair(), noKick);
    expect(again).toMatchObject({ ok: true, status: 'ready', queued: false });
    expect(await diffJobs(plan.referenceId, rev.referenceId)).toBe(1);
  });

  it('toleranceSet is false while Defaults reference_change_tolerance is Not set', async () => {
    const { error } = await adminDb().from('tenant').update({ defaults: {} }).eq('id', tA);
    if (error) throw error;
    expect((await readReferenceDiff(db(viewer), pair()))!.toleranceSet).toBe(false);
    const back = await adminDb()
      .from('tenant')
      .update({ defaults: { reference_change_tolerance: 0.5 } })
      .eq('id', tA);
    if (back.error) throw back.error;
  });

  it('isReferencePair: two ready versions of this reference only', async () => {
    expect(await isReferencePair(db(viewer), pair())).toBe(true);
    expect(await isReferencePair(db(viewer), { ...pair(), toVersionId: plan.referenceId })).toBe(
      false,
    );
    expect(await isReferencePair(db(viewer), { ...pair(), referenceId: rev.referenceId })).toBe(
      false,
    );
  });

  it("another company's member reads nothing (CLAUDE.md rule 4)", async () => {
    expect(await readReferenceDiff(db(outsider), pair())).toBeNull();
    expect(await isReferencePair(db(outsider), pair())).toBe(false);
  });
});
