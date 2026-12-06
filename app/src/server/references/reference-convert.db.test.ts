// EZD-906 on the local stack (AC-EZD-906-1 "A converted layer's walls arrive in Import review"; AC-EZD-906-2 "the
// reference still shows"; S11 Convert layer, Tool: Convert, Events; vault/build/assumptions/EZD-906.md Settled; CLAUDE.md
// rule 4). The fixture architect DXF is a ready reference (EZD-901a's conversion); converting A-WALL as walls queues
// EZD-302/306's import job, which writes one dxf import session read through Import review. Expected numbers come from
// the fixture generator's input (architect-plan.dxf.expected.json `convert`: 5 walls, 4" and four 6", and A-WALL's
// first record LINE 100 from (0, 0) to (240, 0)), never from running the detector. After Finish import, A-WALL is
// converted on the version (layer_state and convert_status) with reference.layer_converted in event_log, while its
// files, buffer and count are unchanged and the reference still reads. Cancel converts nothing. Another company can
// neither start a conversion of A's reference nor have its job read A's file.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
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
import { cancelImport } from '../imports/cancel-import';
import { finishImport } from '../imports/finish-import';
import { readImportReview, saveImportReview } from '../imports/review';
import type { DbClient } from '../storage';
import { referenceFiles } from './reference-read';
import { readObject, uploadObject } from '../storage/objects';
import {
  REFERENCE_RANGES_MAX,
  readJobSelection,
  startReferenceConversion,
  type ImportReference,
  type ReferenceConvertBody,
} from './reference-convert';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const expected = JSON.parse(
  readFileSync(path.join(repo, 'fixtures/synthetic/architect-plan.dxf.expected.json'), 'utf8'),
) as {
  entitiesByLayer: Record<string, number>;
  convert: {
    layer: string;
    walls: number;
    thicknesses: number[];
    firstRecord: { index: number; from: [number, number]; to: [number, number] };
  };
};
const db = (s: Session) => s.serverDb as unknown as DbClient;
const secret = () => adminDb() as unknown as DbClient;

type Wall = {
  id: string;
  type: 'wall';
  thickness: number | null;
  layer: string;
  geometry: { start: { x: number; y: number }; end: { x: number; y: number } };
};
type Item = { id: string; type: string; layer?: string };

const body = (b: Partial<ReferenceConvertBody>): ReferenceConvertBody => ({
  layers: [],
  picks: [],
  ...b,
});

describe('EZD-906 Convert layers', () => {
  let release: (() => Promise<void>) | undefined;
  let tA = '';
  let pA = '';
  let tB = '';
  let pB = '';
  let a: Member;
  let sA: Session;
  let sB: Session;
  const seeded: SeededReference[] = [];

  async function seed(): Promise<SeededReference> {
    const s = await seedReadyReference(adminDb(), {
      tenantId: tA,
      projectId: pA,
      uploadSource: true,
    });
    seeded.push(s);
    return s;
  }

  // Starts a conversion as member A and runs the import job it queues (twice, as EZD-009 requires).
  // The route's write of a selection too large for the payload (the secret key, jobs bucket).
  const stored: string[] = [];
  const store = async (path: string, bytes: Uint8Array) => {
    stored.push(path);
    await uploadObject(secret(), { bucket: 'jobs', path }, bytes, 'application/json');
  };

  async function convert(ref: SeededReference, b: ReferenceConvertBody): Promise<string> {
    const started = await startReferenceConversion(db(sA), pA, ref.referenceId, b, store);
    if (!started.ok) throw new Error(started.code);
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload: started.payload,
        status: 'done',
        max_attempts: 3,
        run_after: '2099-01-01T00:00:00Z',
        created_by: a.appUserId,
        finished_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (error) throw error;
    const jobId = (data as { id: string }).id;
    await expectSafeToRunTwice('import', {
      payload: started.payload,
      job: { id: jobId, tenant_id: tA, project_id: pA, kind: 'import', created_by: a.appUserId },
    });
    return jobId;
  }

  const walls = (items: readonly Item[]) => items.filter((i): i is Wall => i.type === 'wall');

  const drawing = async (id: string) => {
    const { data, error } = await adminDb()
      .from('reference_drawing')
      .select('layer_state, convert_status, manifest_path, status')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data as {
      layer_state: Array<{ name: string; count: number; converted: boolean }>;
      convert_status: Record<string, string>;
      manifest_path: string;
      status: string;
    };
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model']);
    sA = await signIn(a.email);
    tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sB = await signIn(b.email);
  }, 180_000);

  afterAll(async () => {
    try {
      for (const s of seeded) await removeSeededReference(adminDb(), s);
      if (stored.length > 0) await adminDb().storage.from('jobs').remove(stored);
      if (tA) await adminDb().from('job').delete().eq('tenant_id', tA);
      if (tB) await adminDb().from('job').delete().eq('tenant_id', tB);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it("AC-EZD-906-1: a converted layer's walls arrive in Import review", async () => {
    const ref = await seed();
    const jobId = await convert(ref, body({ layers: [{ name: 'A-WALL', role: 'walls' }] }));

    const { data: sessions, error } = await adminDb()
      .from('import_session')
      .select('source_file_id, source_kind, status')
      .eq('job_id', jobId);
    expect(error).toBeNull();
    expect(sessions).toEqual([
      { source_file_id: ref.sourceFileId, source_kind: 'dxf', status: 'ready' },
    ]);

    const review = await readImportReview(db(sA), pA, jobId);
    expect(review?.status).toBe('ready');
    const items = (review?.items ?? []) as unknown as Item[];
    const w = walls(items);
    expect(w).toHaveLength(expected.convert.walls);
    expect(w.map((x) => x.thickness).sort((p, q) => (p ?? 0) - (q ?? 0))).toEqual(
      expected.convert.thicknesses,
    );
    // Only A-WALL was chosen: every stored item came from it (nothing from the door, glazing or furniture layers).
    const { data: stored } = await adminDb()
      .from('import_session')
      .select('items')
      .eq('job_id', jobId)
      .single();
    const raw = (stored as { items: Item[] }).items;
    expect(raw).toHaveLength(items.length);
    expect(raw.every((i) => i.layer === expected.convert.layer)).toBe(true);
  });

  it('Tool: Convert reads only the picked records (A-WALL record 0 is LINE 100)', async () => {
    const ref = await seed();
    const { index, from, to } = expected.convert.firstRecord;
    const jobId = await convert(
      ref,
      body({ picks: [{ layer: 'A-WALL', role: 'walls', ranges: [[index, index]] }] }),
    );
    const review = await readImportReview(db(sA), pA, jobId);
    const w = walls((review?.items ?? []) as unknown as Item[]);
    expect(w).toHaveLength(1);
    expect(w[0].thickness).toBeNull();
    const ends = [w[0].geometry.start, w[0].geometry.end].map((p) => [p.x, p.y]);
    expect(ends).toEqual(expect.arrayContaining([from, to]));
  });

  it('a selection too large for the payload is stored beside the reference, and the job reads it back', async () => {
    const ref = await seed();
    const { index, from, to } = expected.convert.firstRecord;
    // Record 0 plus ranges past the end of the A-WALL buffer (they pick nothing): only LINE 100 is picked.
    const ranges: Array<[number, number]> = [[index, index]];
    for (let i = 0; i < REFERENCE_RANGES_MAX - 1; i++)
      ranges.push([1_000_000 + i * 2, 1_000_000 + i * 2]);
    const picks = [{ layer: 'A-WALL', role: 'walls' as const, ranges }];
    const started = await startReferenceConversion(
      db(sA),
      pA,
      ref.referenceId,
      body({ picks }),
      store,
    );
    if (!started.ok) throw new Error(started.code);
    const sent = started.payload.reference as ImportReference;
    expect(sent.picks).toEqual([]);
    const { manifest_path } = await drawing(ref.referenceId);
    const dir = manifest_path.slice(0, manifest_path.lastIndexOf('/'));
    expect(sent.selection?.bucket).toBe('jobs');
    const stored = sent.selection?.path ?? '';
    expect(stored.startsWith(`${dir}/selections/`)).toBe(true);
    expect(stored.slice(dir.length + '/selections/'.length)).toMatch(/^[0-9a-f-]{36}\.json$/);
    expect(sent.selection?.path.startsWith(`${tA}/${pA}/`)).toBe(true);
    const bytes = await readObject(secret(), { bucket: 'jobs', path: sent.selection!.path });
    expect(JSON.parse(new TextDecoder().decode(bytes!))).toEqual(picks);

    const jobId = await convert(ref, body({ picks }));
    const w = walls(
      ((await readImportReview(db(sA), pA, jobId))?.items ?? []) as unknown as Item[],
    );
    expect(w).toHaveLength(1);
    const ends = [w[0].geometry.start, w[0].geometry.end].map((p) => [p.x, p.y]);
    expect(ends).toEqual(expect.arrayContaining([from, to]));

    // Rule 4: a job of company B never reads a selection in A's folder, nor one reached through "..".
    expect(await readJobSelection(secret(), { tenantId: tA, projectId: pA }, sent)).toEqual(picks);
    expect(await readJobSelection(secret(), { tenantId: tB, projectId: pB }, sent)).toBeNull();
    const climbing = {
      ...sent,
      selection: { bucket: 'jobs' as const, path: `${tB}/${pB}/../../${sent.selection!.path}` },
    };
    expect(await readJobSelection(secret(), { tenantId: tB, projectId: pB }, climbing)).toBeNull();
  });

  it('a stored selection that is gone fails the session with selection_missing, and Import review still reads it', async () => {
    const ref = await seed();
    const { manifest_path } = await drawing(ref.referenceId);
    const dir = manifest_path.slice(0, manifest_path.lastIndexOf('/'));
    const payload = {
      sourceFileIds: [ref.sourceFileId],
      reference: {
        sourceFileId: ref.sourceFileId,
        referenceDrawingId: ref.referenceId,
        layers: [],
        picks: [],
        selection: { bucket: 'jobs', path: `${dir}/selections/${randomUUID()}.json` },
      },
    };
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload,
        status: 'done',
        max_attempts: 3,
        run_after: '2099-01-01T00:00:00Z',
        created_by: a.appUserId,
        finished_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (error) throw error;
    const jobId = (data as { id: string }).id;
    await expectSafeToRunTwice('import', {
      payload,
      job: { id: jobId, tenant_id: tA, project_id: pA, kind: 'import', created_by: a.appUserId },
    });
    const { data: sessions } = await adminDb()
      .from('import_session')
      .select('status, error')
      .eq('job_id', jobId);
    expect(sessions).toEqual([{ status: 'failed', error: 'selection_missing' }]);
    const review = await readImportReview(db(sA), pA, jobId);
    expect(review).not.toBeNull();
  });

  it('a picked record lands where the alignment puts it (90° counter-clockwise, then the offset)', async () => {
    const ref = await seed();
    // S11 Decisions 2 / EZD-903: a file point p goes to R(90°) p + (100, 50); (x, y) -> (100 - y, 50 + x).
    const { error } = await adminDb()
      .from('reference_drawing')
      .update({
        alignment: {
          method: 'one_point',
          offset_x: 100,
          offset_y: 50,
          rotation_deg: 90,
          residual_in: 0,
        },
      })
      .eq('id', ref.referenceId);
    expect(error).toBeNull();
    const jobId = await convert(
      ref,
      body({ picks: [{ layer: 'A-WALL', role: 'walls', ranges: [[0, 0]] }] }),
    );
    const review = await readImportReview(db(sA), pA, jobId);
    const w = walls((review?.items ?? []) as unknown as Item[]);
    expect(w).toHaveLength(1);
    // LINE 100 (0, 0)-(240, 0) goes to (100, 50)-(100, 290).
    const ends = [w[0].geometry.start, w[0].geometry.end].map((p) => [
      Math.round(p.x * 1e6) / 1e6,
      Math.round(p.y * 1e6) / 1e6,
    ]);
    expect(ends).toEqual(
      expect.arrayContaining([
        [100, 50],
        [100, 290],
      ]),
    );
  });

  it('AC-EZD-906-2: after Finish the layer is Converted, the event is logged and the reference still shows', async () => {
    const ref = await seed();
    const before = await drawing(ref.referenceId);
    const bufferName = (await referenceFiles(db(sA), secret(), pA, ref.referenceId)).layers.find(
      (l) => l.name === 'A-WALL',
    )!.file!;
    const bufferBefore = await adminDb().storage.from('jobs').download(`${ref.dir}/${bufferName}`);
    expect(bufferBefore.error).toBeNull();

    const jobId = await convert(ref, body({ layers: [{ name: 'A-WALL', role: 'walls' }] }));
    const review = await readImportReview(db(sA), pA, jobId);
    const items = (review?.items ?? []) as unknown as Item[];
    await saveImportReview(db(sA), pA, jobId, {
      mode: null,
      changes: items.map((i) => ({ item_id: i.id, decision: 'accepted' as const, fix: null })),
    });
    const result = await finishImport(db(sA), pA, jobId, a.appUserId);
    expect(result.status).toBe('finished');
    if (result.status !== 'finished') return;
    expect(result.imported.walls).toBe(expected.convert.walls);

    const after = await drawing(ref.referenceId);
    expect(after.status).toBe('ready');
    expect(after.manifest_path).toBe(before.manifest_path);
    expect(after.convert_status).toEqual({ 'A-WALL': 'converted' });
    const wall = after.layer_state.find((l) => l.name === 'A-WALL')!;
    expect(wall).toMatchObject({ converted: true, count: expected.entitiesByLayer['A-WALL'] });
    expect(after.layer_state.filter((l) => l.converted).map((l) => l.name)).toEqual(['A-WALL']);
    // Everything but the converted flag is as it was.
    expect(after.layer_state.map(({ converted: _c, ...rest }) => rest)).toEqual(
      before.layer_state.map(({ converted: _c, ...rest }) => rest),
    );

    // The reference still reads, with A-WALL's buffer and count unchanged and its row marked Converted.
    const files = await referenceFiles(db(sA), secret(), pA, ref.referenceId);
    const layer = files.layers.find((l) => l.name === 'A-WALL')!;
    expect(layer).toMatchObject({
      converted: true,
      count: expected.entitiesByLayer['A-WALL'],
      file: bufferName,
    });
    const bufferAfter = await adminDb().storage.from('jobs').download(`${ref.dir}/${bufferName}`);
    expect(bufferAfter.error).toBeNull();
    expect(new Uint8Array(await bufferAfter.data!.arrayBuffer())).toEqual(
      new Uint8Array(await bufferBefore.data!.arrayBuffer()),
    );

    const { data: session } = await adminDb()
      .from('import_session')
      .select('id')
      .eq('job_id', jobId)
      .single();
    const rows = await harnessSql()<
      { actor_app_user_id: string; object_type: string; object_id: string; details: unknown }[]
    >`
      select actor_app_user_id, object_type, object_id, details from public.event_log
      where tenant_id = ${tA}::uuid and action = 'reference.layer_converted'
        and details ->> 'importSessionId' = ${(session as { id: string }).id}`;
    expect(rows).toEqual([
      {
        actor_app_user_id: a.appUserId,
        object_type: 'project',
        object_id: pA,
        details: {
          referenceId: ref.referenceId,
          version: 1,
          layers: ['A-WALL'],
          importSessionId: (session as { id: string }).id,
        },
      },
    ]);
  });

  it('a rejected layer is not converted, and Cancel import converts nothing', async () => {
    const ref = await seed();
    const jobId = await convert(ref, body({ layers: [{ name: 'A-WALL', role: 'walls' }] }));
    const cancelled = await cancelImport(db(sA), pA, jobId);
    expect(cancelled.status).toBe('cancelled');
    let after = await drawing(ref.referenceId);
    expect(after.convert_status).toEqual({});
    expect(after.layer_state.some((l) => l.converted)).toBe(false);

    const second = await convert(ref, body({ layers: [{ name: 'A-WALL', role: 'walls' }] }));
    const review = await readImportReview(db(sA), pA, second);
    await saveImportReview(db(sA), pA, second, {
      mode: null,
      changes: ((review?.items ?? []) as unknown as Item[]).map((i) => ({
        item_id: i.id,
        decision: 'rejected' as const,
        fix: null,
      })),
    });
    expect((await finishImport(db(sA), pA, second, a.appUserId)).status).toBe('finished');
    after = await drawing(ref.referenceId);
    expect(after.convert_status).toEqual({});
    expect(after.layer_state.some((l) => l.converted)).toBe(false);
  });

  it('refuses a layer the reference does not have, a layer both whole and picked, and an oversized selection it cannot store', async () => {
    const ref = await seed();
    expect(
      await startReferenceConversion(
        db(sA),
        pA,
        ref.referenceId,
        body({ layers: [{ name: 'NOPE', role: 'walls' }] }),
      ),
    ).toEqual({ ok: false, code: 'invalid_input' });
    expect(
      await startReferenceConversion(
        db(sA),
        pA,
        ref.referenceId,
        body({
          layers: [{ name: 'A-WALL', role: 'walls' }],
          picks: [{ layer: 'A-WALL', role: 'walls', ranges: [[0, 0]] }],
        }),
      ),
    ).toEqual({ ok: false, code: 'invalid_input' });
    const ranges = Array.from(
      { length: REFERENCE_RANGES_MAX },
      (_, i) => [i * 2, i * 2] as [number, number],
    );
    expect(
      await startReferenceConversion(
        db(sA),
        pA,
        ref.referenceId,
        body({ picks: [{ layer: 'A-WALL', role: 'walls', ranges }] }),
      ),
    ).toEqual({ ok: false, code: 'too_large' });
  });

  it("rule 4: another company cannot start a conversion of A's reference, and its job never reads A's file", async () => {
    const ref = await seed();
    expect(
      await startReferenceConversion(
        db(sB),
        pA,
        ref.referenceId,
        body({ layers: [{ name: 'A-WALL', role: 'walls' }] }),
      ),
    ).toEqual({ ok: false, code: 'reference_not_found' });
    expect(
      await startReferenceConversion(
        db(sB),
        pB,
        ref.referenceId,
        body({ layers: [{ name: 'A-WALL', role: 'walls' }] }),
      ),
    ).toEqual({ ok: false, code: 'reference_not_found' });

    // A job of company B that names A's file and reference writes no session.
    const payload = {
      sourceFileIds: [ref.sourceFileId],
      reference: {
        sourceFileId: ref.sourceFileId,
        referenceDrawingId: ref.referenceId,
        layers: [{ name: 'A-WALL', role: 'walls' }],
        picks: [],
      },
    };
    const jobId = randomUUID();
    await expectSafeToRunTwice('import', {
      payload,
      job: { id: jobId, tenant_id: tB, project_id: pB, kind: 'import' },
    });
    const { data } = await adminDb().from('import_session').select('id').eq('job_id', jobId);
    expect(data).toEqual([]);
    const after = await drawing(ref.referenceId);
    expect(after.convert_status).toEqual({});
  });
});
