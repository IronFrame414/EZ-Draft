// EZD-901b on the local stack (S11 Permissions "View: View projects"; docs/architecture.md Architect references
// (EZD-901a) "the jobs bucket has no member policy, so EZD-901b serves the objects through a server route"; CLAUDE.md
// rule 4): the editor's reference reads. A member lists their project's references and running conversions and gets
// signed links for the model-space layer files of a ready one; the links download the stored files. A member of
// another company lists nothing and is refused the files (the row is read with their own client first, so the secret
// key never signs for them). Expected layer names: fixtures/synthetic/architect-plan.dxf.expected.json.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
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
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { decodeLayerBuffer } from '../jobs/reference-dxf/format';
import { listProjectReferences, ReferenceReadFailure, referenceFiles } from './reference-read';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const expected = JSON.parse(
  readFileSync(path.join(repo, 'fixtures/synthetic/architect-plan.dxf.expected.json'), 'utf8'),
) as {
  layers: Array<{ name: string }>;
  entitiesByLayerAndSpace: Record<string, { model: number }>;
};

type Db = Parameters<typeof listProjectReferences>[0];
const db = (s: Session) => s.serverDb as unknown as Db;
const secret = () => adminDb() as unknown as Db;

describe('EZD-901b reference reads', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let pEmpty = '';
  let sA: Session;
  let sB: Session;
  let seeded: SeededReference;
  let jobId = '';

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA, pEmpty] = await createProjects(tA, 2);
    sA = await signIn((await createMember({ tenantId: tA, scope: 'all' })).email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    sB = await signIn((await createMember({ tenantId: tB, scope: 'all' })).email);
    seeded = await seedReadyReference(adminDb(), { tenantId: tA, projectId: pA });
    const { data, error } = await adminDb()
      .from('job')
      // Running under a lease no runner holds, so no runner claims it.
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'reference_convert',
        payload: {},
        status: 'running',
        max_attempts: 3,
        run_id: randomUUID(),
        lease_expires_at: new Date(Date.now() + 3600_000).toISOString(),
      })
      .select('id')
      .single();
    if (error) throw error;
    jobId = (data as { id: string }).id;
  }, 60000);

  afterAll(async () => {
    try {
      await adminDb().from('job').delete().eq('id', jobId);
      if (seeded) await removeSeededReference(adminDb(), seeded);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('EZD-901b a member lists the ready reference and the running conversion; an empty project lists none', async () => {
    const list = await listProjectReferences(db(sA), pA);
    expect(list.references.map((r) => [r.id, r.status, r.units])).toEqual([
      [seeded.referenceId, 'ready', 'inches'],
    ]);
    expect(list.references[0]!.layers.map((l) => l.name)).toEqual(
      expected.layers.map((l) => l.name),
    );
    expect(list.converting).toEqual([{ jobId }]);
    expect(await listProjectReferences(db(sA), pEmpty)).toEqual({ references: [], converting: [] });
  });

  it('EZD-901b the files are the model-space layers, each signed; the link downloads the stored layer', async () => {
    const files = await referenceFiles(db(sA), secret(), pA, seeded.referenceId);
    expect(files.id).toBe(seeded.referenceId);
    expect(files.units).toEqual({ name: 'inches', inchesPerUnit: 1 });
    const withFile = files.layers.filter((l) => l.file !== null).map((l) => l.name);
    const modelLayers = Object.entries(expected.entitiesByLayerAndSpace)
      .filter(([, s]) => s.model > 0)
      .map(([name]) => name);
    expect(withFile.sort()).toEqual(modelLayers.sort());
    for (const l of files.layers) {
      if (l.file === null) {
        expect(l.url).toBeNull();
        continue;
      }
      expect(l.url).toMatch(/\/storage\/v1\/object\/sign\/jobs\//);
      expect(l.url).toContain(`${seeded.dir}/${l.file}`);
    }
    const wall = files.layers.find((l) => l.name === 'A-WALL')!;
    const res = await fetch(wall.url!);
    expect(res.status).toBe(200);
    expect(decodeLayerBuffer(new Uint8Array(await res.arrayBuffer())).entities).toHaveLength(
      expected.entitiesByLayerAndSpace['A-WALL']!.model,
    );
  });

  it('EZD-901b another company lists nothing and is refused the files; the wrong project is refused too', async () => {
    expect(await listProjectReferences(db(sB), pA)).toEqual({ references: [], converting: [] });
    await expect(referenceFiles(db(sB), secret(), pA, seeded.referenceId)).rejects.toBeInstanceOf(
      ReferenceReadFailure,
    );
    await expect(
      referenceFiles(db(sA), secret(), pEmpty, seeded.referenceId),
    ).rejects.toMatchObject({
      code: 'reference_not_found',
    });
  });

  // EZD-905 (AC-EZD-905-1; S11 "Paper-space layout selector"): the choices are Model, then each layout of the fixture
  // with its count (the expected JSON's names and counts); a layout's files are its own sheet files; another company
  // is still refused a layout, and a space the reference does not have is not found.
  it('EZD-905 lists Model and each layout; a layout answers its own sheet files, signed', async () => {
    const layouts = (
      JSON.parse(
        readFileSync(path.join(repo, 'fixtures/synthetic/architect-plan.dxf.expected.json'), 'utf8'),
      ) as { layouts: Array<{ name: string; entities: number }> }
    ).layouts;
    const model = await referenceFiles(db(sA), secret(), pA, seeded.referenceId);
    expect(model.space).toBe(0);
    expect(model.spaces.map((c) => c.name)).toEqual(['Model', ...layouts.map((l) => l.name)]);
    expect(model.spaces.slice(1).map((c) => c.count)).toEqual(layouts.map((l) => l.entities));
    const sheet = await referenceFiles(db(sA), secret(), pA, seeded.referenceId, model.spaces[1]!.space);
    expect(sheet.space).toBe(model.spaces[1]!.space);
    // The fixture's sheets are all A-TTLB (6 on A1.0); no layout has viewports, so no view files.
    const withFile = sheet.layers.filter((l) => l.file !== null);
    expect(withFile.map((l) => l.name)).toEqual(['A-TTLB']);
    expect(sheet.layers.every((l) => l.viewFile === null && l.viewUrl === null)).toBe(true);
    const res = await fetch(withFile[0]!.url!);
    expect(res.status).toBe(200);
    expect(decodeLayerBuffer(new Uint8Array(await res.arrayBuffer())).entities).toHaveLength(layouts[0]!.entities);
    await expect(
      referenceFiles(db(sB), secret(), pA, seeded.referenceId, 1),
    ).rejects.toBeInstanceOf(ReferenceReadFailure);
    await expect(referenceFiles(db(sA), secret(), pA, seeded.referenceId, 9)).rejects.toMatchObject({
      code: 'reference_not_found',
    });
  });

  // EZD-921 (S11 Decisions 9 reference_drawing.rev_label; vault/build/assumptions/EZD-921.md Settled "One label" Files
  // tab row "{file name} · Arch rev {X} · {received date}"): the files carry the stored letter (null when none was
  // typed, as the seed leaves it) and the upload's received time (source_file.uploaded_at).
  it('EZD-921 the files carry the architect letter and the received time', async () => {
    const before = await referenceFiles(db(sA), secret(), pA, seeded.referenceId);
    expect(before.revLabel).toBeNull();
    const { data: sf, error: sfError } = await adminDb()
      .from('source_file')
      .select('uploaded_at')
      .eq('id', seeded.sourceFileId)
      .single();
    if (sfError) throw sfError;
    expect(before.receivedAt).not.toBeNull();
    expect(Date.parse(before.receivedAt!)).toBe(Date.parse((sf as { uploaded_at: string }).uploaded_at));
    const up = await adminDb().from('reference_drawing').update({ rev_label: 'C' }).eq('id', seeded.referenceId);
    if (up.error) throw up.error;
    try {
      const after = await referenceFiles(db(sA), secret(), pA, seeded.referenceId);
      expect(after.revLabel).toBe('C');
    } finally {
      await adminDb().from('reference_drawing').update({ rev_label: null }).eq('id', seeded.referenceId);
    }
  });

  // EZD-904 (S11 Data shown "reference_drawing: file name ... layer state (... converted)"; board S11 status bar "File",
  // "Converted" badge): the files carry the uploaded file's name and each layer's converted flag from layer_state.
  // The seed names the upload after the fixture file and marks no layer converted; one layer marked converted (as
  // EZD-906 will) is reported converted, the rest not.
  it('EZD-904 the files carry the file name and which layers are converted', async () => {
    const before = await referenceFiles(db(sA), secret(), pA, seeded.referenceId);
    expect(before.fileName).toBe('architect-plan.dxf');
    expect(before.layers.every((l) => l.converted === false)).toBe(true);
    const { data: row, error } = await adminDb()
      .from('reference_drawing')
      .select('layer_state')
      .eq('id', seeded.referenceId)
      .single();
    if (error) throw error;
    const state = (row as { layer_state: Array<Record<string, unknown>> }).layer_state;
    const marked = state.map((l) => (l.name === 'A-DOOR' ? { ...l, converted: true } : l));
    const up = await adminDb()
      .from('reference_drawing')
      .update({ layer_state: marked })
      .eq('id', seeded.referenceId);
    if (up.error) throw up.error;
    try {
      const after = await referenceFiles(db(sA), secret(), pA, seeded.referenceId);
      expect(after.layers.filter((l) => l.converted).map((l) => l.name)).toEqual(['A-DOOR']);
    } finally {
      await adminDb()
        .from('reference_drawing')
        .update({ layer_state: state as never })
        .eq('id', seeded.referenceId);
    }
  });
});
