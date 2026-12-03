// EZD-909a on the local stack (AC-EZD-909a-1; phase-09 EZD-909a; S11 Decisions 9; vault/build/assumptions/EZD-909a.md
// Settled "The reference_diff table", "Tolerance while Defaults is Not set", "Affected", "When it runs", "Numbers for
// AC-EZD-909a-1"): the diff job on the EZD-901a fixture pair. Expected changes come from
// fixtures/synthetic/architect-plan-rev.dxf.expected.json `changes`: wall 108 moved 6" east, window 200 added,
// lavatory 10E removed, dim 118 from 15'-0" to 15'-6"; once against the revised file with handles kept and once
// against the copy with every handle stripped. The company tolerance is set to 1/2", below the 6" move.
// - A markup 1/4" from the old partition face and a model wall on the new face are affected; a markup and a fixture in
//   open floor are not (positions worked by hand from the generator's coordinates).
// - Not set in Defaults, the job compares at the fixed 1/64" (03g).
// - A pair whose file is missing is stored failed with its code; a job of company B naming A's versions writes
//   nothing.
// - The reference_convert job of a new version builds the pair (current, new) in the same job.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../../../../test-harness/reference/seed';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  type Member,
} from '../../../../test-harness/rls/fixtures';
import type { Database } from '../../db/database.types';
import { referenceChangeTolerance } from '../reference-diff/build';
import type { AffectedChange } from '../reference-diff/affected';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const expected = JSON.parse(
  readFileSync(path.join(repo, 'fixtures/synthetic/architect-plan-rev.dxf.expected.json'), 'utf8'),
) as {
  changes: {
    added: Array<{ handle: string; layer: string; type: string }>;
    removed: Array<{ handle: string; layer: string; type: string }>;
    moved: Array<{ handle: string; layer: string; type: string; byIn: [number, number] }>;
    changed: Array<{ handle: string; layer: string; type: string; from: string; to: string }>;
  };
};

type DiffRow = Database['public']['Tables']['reference_diff']['Row'];
const LEVEL = '00000000-0000-4000-8000-0000000000a1';

describe('EZD-909a reference diff job', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let tB = '';
  let pB = '';
  let a: Member;
  let plan: SeededReference;
  let rev: SeededReference;
  let stripped: SeededReference;
  let noFile: SeededReference;
  const seeded: SeededReference[] = [];
  const jobIds: string[] = [];
  const sourcePaths: string[] = [];
  const near = randomUUID();
  const far = randomUUID();
  const wall = randomUUID();
  const sink = randomUUID();

  const job = (kind: 'diff' | 'reference_convert', tenantId = tA, projectId = pA) => {
    const id = randomUUID();
    jobIds.push(id);
    return { id, tenant_id: tenantId, project_id: projectId, kind, attempts: 1, max_attempts: 3 };
  };

  const rowOf = async (from: string, to: string): Promise<DiffRow | null> => {
    const { data, error } = await adminDb()
      .from('reference_diff')
      .select('*')
      .eq('from_version_id', from)
      .eq('to_version_id', to)
      .maybeSingle();
    if (error) throw error;
    return data as DiffRow | null;
  };

  const setTolerance = async (value: number | null) => {
    const defaults = value === null ? {} : { reference_change_tolerance: value };
    const { error } = await adminDb().from('tenant').update({ defaults }).eq('id', tA);
    if (error) throw error;
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    const at = { tenantId: tA, projectId: pA, uploadSource: true };
    plan = await seedReadyReference(adminDb(), { ...at, revLabel: 'B' });
    rev = await seedReadyReference(adminDb(), {
      ...at,
      fixture: 'fixtures/synthetic/architect-plan-rev.dxf',
      versionOf: plan.referenceId,
      versionNo: 2,
      revLabel: 'C',
    });
    stripped = await seedReadyReference(adminDb(), {
      ...at,
      fixture: 'fixtures/synthetic/architect-plan-rev-nohandles.dxf',
      versionOf: plan.referenceId,
      versionNo: 3,
      revLabel: 'D',
    });
    noFile = await seedReadyReference(adminDb(), {
      tenantId: tA,
      projectId: pA,
      fixture: 'fixtures/synthetic/architect-plan-rev.dxf',
      versionOf: plan.referenceId,
      versionNo: 4,
    });
    seeded.push(plan, rev, stripped, noFile);

    // On the reference (its grouping id is the first version's id): a comment 1/4" east of the old partition face
    // (x 124) and one in open floor.
    const markups = await adminDb()
      .from('markup')
      .insert([
        {
          id: near,
          tenant_id: tA,
          project_id: pA,
          target: 'reference',
          target_id: plan.referenceId,
          kind: 'comment',
          geometry: { kind: 'comment', at: { x: 124.25, y: 50 } },
          text: 'Check this wall',
          number: 1,
          author_app_user_id: a.appUserId,
        },
        {
          id: far,
          tenant_id: tA,
          project_id: pA,
          target: 'reference',
          target_id: plan.referenceId,
          kind: 'comment',
          geometry: { kind: 'comment', at: { x: 180, y: 150 } },
          text: 'Open floor',
          number: 2,
          author_app_user_id: a.appUserId,
        },
      ]);
    if (markups.error) throw markups.error;
    // Not aligned, so file inches are plan inches: a wall on the new partition face (x 126) and a sink in open floor.
    const floor = await adminDb().from('model_object').insert({
      project_id: pA,
      object_id: LEVEL,
      tenant_id: tA,
      type: 'floor',
      data: { name: 'First floor', order: 1 },
      schema_version: 1,
      updated_seq: 1,
    });
    if (floor.error) throw floor.error;
    const objects = await adminDb()
      .from('model_object')
      .insert([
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
        {
          project_id: pA,
          object_id: sink,
          tenant_id: tA,
          type: 'fixture',
          data: { geometry: { center: { x: 180, y: 150 }, axis: { x: 1, y: 0 } }, level: LEVEL, status: 'new' },
          schema_version: 1,
          updated_seq: 1,
        },
      ]);
    if (objects.error) throw objects.error;
    await setTolerance(0.5);
  }, 180000);

  afterAll(async () => {
    try {
      for (const s of seeded) await removeSeededReference(adminDb(), s);
      if (sourcePaths.length > 0) await adminDb().storage.from('sources').remove(sourcePaths);
      for (const id of jobIds) {
        const prefix = `${tA}/${pA}/${id}/out/reference`;
        const { data } = await adminDb().storage.from('jobs').list(prefix, { limit: 1000 });
        const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
        if (names.length > 0) await adminDb().storage.from('jobs').remove(names);
      }
      if (jobIds.length > 0) await adminDb().from('job').delete().in('id', jobIds);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  const kinds = (row: DiffRow) => {
    const changes = row.changes as unknown as AffectedChange[];
    const pick = (kind: AffectedChange['kind']) =>
      changes
        .filter((c) => c.kind === kind)
        .map((c) => ({ layer: c.layer, type: c.type, old: c.old?.handle ?? null, new: c.new?.handle ?? null }));
    return { changes, pick };
  };

  for (const variant of ['kept', 'stripped'] as const) {
    it(`AC-EZD-909a-1 stores exactly the declared added, removed, moved and changed entities with handles ${variant}`, async () => {
      const to = variant === 'kept' ? rev : stripped;
      const payload = { fromVersionId: plan.referenceId, toVersionId: to.referenceId };
      await expectSafeToRunTwice('diff', { payload, job: job('diff') });
      const row = (await rowOf(plan.referenceId, to.referenceId))!;
      expect(row).toMatchObject({
        tenant_id: tA,
        project_id: pA,
        reference_id: plan.referenceId,
        status: 'ready',
        error: null,
      });
      expect(Number(row.tolerance_used)).toBe(0.5);
      expect(row.built_at).not.toBeNull();
      const { changes, pick } = kinds(row);
      const newHandle = (h: string) => (variant === 'kept' ? h : null);
      expect(changes).toHaveLength(4);
      expect(pick('added')).toEqual(
        expected.changes.added.map((c) => ({ layer: c.layer, type: c.type, old: null, new: newHandle(c.handle) })),
      );
      expect(pick('removed')).toEqual(
        expected.changes.removed.map((c) => ({ layer: c.layer, type: c.type, old: c.handle, new: null })),
      );
      expect(pick('moved')).toEqual(
        expected.changes.moved.map((c) => ({ layer: c.layer, type: c.type, old: c.handle, new: newHandle(c.handle) })),
      );
      expect(pick('changed')).toEqual(
        expected.changes.changed.map((c) => ({ layer: c.layer, type: c.type, old: c.handle, new: newHandle(c.handle) })),
      );
      const moved = changes.find((c) => c.kind === 'moved')!;
      expect(moved.distance).toBeCloseTo(6, 9);
      expect(moved.direction!.x).toBeCloseTo(1, 9);
      expect(moved.direction!.y).toBeCloseTo(0, 9);
      const changed = changes.find((c) => c.kind === 'changed')!;
      expect([changed.oldValue, changed.newValue]).toEqual([
        expected.changes.changed[0].from,
        expected.changes.changed[0].to,
      ]);
      // Affected: the comment by the old face and the wall on the new face, both on the moved partition only.
      expect(row.affected_markup_ids).toEqual([near]);
      expect(row.affected_object_ids).toEqual([wall]);
      expect(moved.markupIds).toEqual([near]);
      expect(moved.objectIds).toEqual([wall]);
    });
  }

  it('compares at the fixed 1/64" while the tolerance is Not set in Defaults', async () => {
    await setTolerance(null);
    try {
      expect(await referenceChangeTolerance(adminDb() as never, tA, pA)).toBe(0.015625);
    } finally {
      await setTolerance(0.5);
    }
    expect(await referenceChangeTolerance(adminDb() as never, tA, pA)).toBe(0.5);
  });

  it('stores a pair whose file is missing as failed with its code', async () => {
    const payload = { fromVersionId: plan.referenceId, toVersionId: noFile.referenceId };
    await expectSafeToRunTwice('diff', { payload, job: job('diff') });
    expect(await rowOf(plan.referenceId, noFile.referenceId)).toMatchObject({
      status: 'failed',
      error: 'source_missing',
      changes: [],
      built_at: null,
    });
  });

  it("writes nothing for a job of company B that names company A's versions", async () => {
    const before = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.reference_diff where tenant_id in (${tA}::uuid, ${tB}::uuid)`;
    const payload = { fromVersionId: plan.referenceId, toVersionId: rev.referenceId };
    await expectSafeToRunTwice('diff', { payload, job: job('diff', tB, pB) });
    const after = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.reference_diff where tenant_id in (${tA}::uuid, ${tB}::uuid)`;
    expect(after[0].n).toBe(before[0].n);
  });

  it('the reference_convert job of a new version builds the pair (current, new) in the same job', async () => {
    const bytes = new Uint8Array(readFileSync(path.join(repo, 'fixtures/synthetic/architect-plan-rev-nohandles.dxf')));
    const sourceFileId = randomUUID();
    const storagePath = `${tA}/${pA}/${sourceFileId}`;
    const sf = await adminDb().from('source_file').insert({
      id: sourceFileId,
      tenant_id: tA,
      project_id: pA,
      kind: 'dxf',
      storage_path: storagePath,
      original_name: 'architect-plan-rev-nohandles.dxf',
      content_type: 'image/vnd.dxf',
      size_bytes: bytes.length,
      uploaded_at: new Date().toISOString(),
    });
    if (sf.error) throw sf.error;
    const up = await adminDb()
      .storage.from('sources')
      .upload(storagePath, bytes, { contentType: 'image/vnd.dxf', upsert: true });
    if (up.error) throw up.error;
    sourcePaths.push(storagePath);

    // save_reference_version reads the job row (its creator is the event's actor); done, so no runner claims it.
    const convert = job('reference_convert');
    const payload = { sourceFileId, versionOf: plan.referenceId, revLabel: 'E' };
    const inserted = await adminDb().from('job').insert({
      id: convert.id,
      tenant_id: tA,
      project_id: pA,
      kind: 'reference_convert',
      payload,
      status: 'done',
      max_attempts: 3,
    });
    if (inserted.error) throw inserted.error;
    await expectSafeToRunTwice('reference_convert', { payload, job: convert });
    const { data: version, error } = await adminDb()
      .from('reference_drawing')
      .select('id, is_current')
      .eq('source_file_id', sourceFileId)
      .single();
    if (error) throw error;
    expect(version.is_current).toBe(false);
    const row = (await rowOf(plan.referenceId, version.id))!;
    expect(row.status).toBe('ready');
    const { pick } = kinds(row);
    expect(pick('moved').map((c) => c.old)).toEqual(['108']);
    expect(pick('added')).toHaveLength(1);
    expect(pick('removed').map((c) => c.old)).toEqual(['10E']);
    expect(pick('changed').map((c) => c.old)).toEqual(['118']);
  });
});
