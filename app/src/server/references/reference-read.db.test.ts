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
});
