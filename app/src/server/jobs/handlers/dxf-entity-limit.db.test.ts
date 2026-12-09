// EZD-1702 on the local stack (AC-EZD-1702-1 "With the Defaults DXF limits set below the fixture, uploading it is
// refused before anything is stored, and the message names the limit (... entity count for entities)";
// vault/build/assumptions/EZD-1702.md Settled "Where the limits apply": the entity count is checked when the worker
// parses the file and nothing is stored as a version; "Test numbers": the entity limit is the generator's count minus
// one, so the stock 150,000-entity stand-in is over). The benchmark reference (1,500 units of 100 entities, 11
// Budgets) goes through the reference_convert job of a company whose Defaults allow 149,999: the job ends with the
// count and the limit and writes no reference, no version and no layer files. A Polycam scan over the limit gives a
// failed import session with the count and the limit and no items. Another company's limit never applies.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Member,
  type Session,
} from '../../../../test-harness/rls/fixtures';
import { uploadFile } from '../../../lib/storage/upload';
import type { JobKind } from '../../../lib/jobs/kinds';
import { BENCHMARK_DXF_ENTITIES, generateBenchmarkDxf } from '../../references/benchmark-dxf';
import {
  completeSourceFileUpload,
  startSourceFileUpload,
  type DbClient,
  type SourceFileView,
} from '../../storage';
import { getHandlers } from '../handlers';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const ROOM = path.join(repo, 'fixtures/synthetic/room-12x10.dxf');
const roomCount = (
  JSON.parse(readFileSync(`${ROOM}.expected.json`, 'utf8')) as { entityCount: number }
).entityCount;
const db = (s: Session) => s.serverDb as unknown as DbClient;
const DXF = 'image/vnd.dxf';

describe('EZD-1702 DXF entity limit in the jobs', () => {
  const sourcePaths: string[] = [];
  const jobIds: string[] = [];
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let tB = '';
  let pB = '';
  let a: Member;
  let b: Member;
  let sA: Session;
  let sB: Session;
  let benchA: SourceFileView;
  let scanA: SourceFileView;
  let scanB: SourceFileView;

  async function send(
    s: Session,
    m: Member,
    projectId: string,
    kind: 'dxf' | 'polycam_dxf',
    name: string,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<SourceFileView> {
    const { sourceFile, upload } = await startSourceFileUpload(db(s), {
      projectId,
      kind,
      originalName: name,
      contentType: DXF,
      size: bytes.length,
      uploadedBy: m.appUserId,
    });
    sourcePaths.push(sourceFile.storagePath);
    await uploadFile(upload, new Blob([bytes]), { contentType: DXF });
    return completeSourceFileUpload(db(s), sourceFile.id);
  }

  // A finished job row the handler runs against (status done, so no runner in another test file claims it).
  async function newJob(kind: JobKind, tenantId: string, projectId: string, payload: object): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tenantId, project_id: projectId, kind, payload, status: 'done', max_attempts: 3 })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    jobIds.push(id);
    return id;
  }

  async function run(kind: JobKind, tenantId: string, projectId: string, payload: object): Promise<unknown> {
    const id = await newJob(kind, tenantId, projectId, payload);
    const handler = getHandlers()[kind]!;
    const outcome = await handler.run({
      job: { id, tenant_id: tenantId, project_id: projectId, kind, attempts: 1, created_by: null },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    expect('done' in outcome).toBe(true);
    return (outcome as { done: unknown }).done;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    b = await createMember({ tenantId: tB, scope: 'all' });
    sA = await signIn(a.email);
    sB = await signIn(b.email);
    // Company A: one under the benchmark's count. Company B: one under the room scan's count.
    const setA = await adminDb()
      .from('tenant')
      .update({ defaults: { dxf_max_entities: BENCHMARK_DXF_ENTITIES - 1 } })
      .eq('id', tA);
    if (setA.error) throw setA.error;
    const setB = await adminDb()
      .from('tenant')
      .update({ defaults: { dxf_max_entities: roomCount - 1 } })
      .eq('id', tB);
    if (setB.error) throw setB.error;
    benchA = await send(sA, a, pA, 'dxf', 'bench.dxf', new TextEncoder().encode(generateBenchmarkDxf()));
    const room = new Uint8Array(readFileSync(ROOM));
    scanA = await send(sA, a, pA, 'polycam_dxf', 'scan-a.dxf', room);
    scanB = await send(sB, b, pB, 'polycam_dxf', 'scan-b.dxf', room);
  }, 120000);

  afterAll(async () => {
    try {
      if (sourcePaths.length > 0) await adminDb().storage.from('sources').remove(sourcePaths);
      if (jobIds.length > 0) {
        await adminDb().from('import_session').delete().in('job_id', jobIds);
        await adminDb().from('job').delete().in('id', jobIds);
      }
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it(
    'AC-EZD-1702-1 refuses the 150,000-entity reference over a 149,999 limit: count and limit, nothing stored',
    async () => {
      const done = await run('reference_convert', tA, pA, { sourceFileId: benchA.id });
      expect(done).toEqual({ refused: 'too_many_entities', entities: 150000, limit: 149999 });
      const { data: refs } = await adminDb()
        .from('reference_drawing')
        .select('id')
        .eq('source_file_id', benchA.id);
      expect(refs ?? []).toEqual([]);
      const last = jobIds[jobIds.length - 1];
      const { data: out } = await adminDb().storage.from('jobs').list(`${tA}/${pA}/${last}/out/reference`);
      expect(out ?? []).toEqual([]);
    },
    120000,
  );

  it('AC-EZD-1702-1 fails a Polycam scan over the limit with its count and limit, and stores no item', async () => {
    const done = (await run('import', tB, pB, { sourceFileIds: [scanB.id] })) as { importSessionIds: string[] };
    const { data, error } = await adminDb()
      .from('import_session')
      .select('status, error, items, summary')
      .eq('id', done.importSessionIds[0]!)
      .single();
    expect(error).toBeNull();
    expect(data).toEqual({
      status: 'failed',
      error: 'too_many_entities',
      items: [],
      summary: { entities: roomCount, limit: roomCount - 1 },
    });
  });

  it("never applies one company's limit to another: A's limit (149,999) lets the same scan through", async () => {
    const done = (await run('import', tA, pA, { sourceFileIds: [scanA.id] })) as { importSessionIds: string[] };
    const { data } = await adminDb()
      .from('import_session')
      .select('status, error')
      .eq('id', done.importSessionIds[0]!)
      .single();
    expect(data).toEqual({ status: 'ready', error: null });
  });
});
