// EZD-3152 on the local stack (decision "Spec Q3. Layout import": automatic detection, then a review step; CLAUDE.md
// rule 5): an import started from a plan image (kind plan_image, EZD-3073) reads it with the sketch read in stub mode
// (the committed recording, sketch-read-recording.ts: four walls, 10' along the top and 8' down the right, a 3' door
// on the bottom wall) and writes one layout session; Import review reads it as a layout whose solve is the 10' x 8'
// room with nothing unresolved (AC-EZD-3151-1's numbers: 120 in. and 96 in.). A drawing the read cannot use gives a
// failed session. Nothing is written to the model.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import { setPermissions } from '../../../../test-harness/permissions/grant';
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
} from '../../../../test-harness/rls/fixtures';
import { solveLayoutReview } from '../../../lib/imports/layout-review';
import { uploadFile } from '../../../lib/storage/upload';
import { readImportReview } from '../../imports/review';
import { completeSourceFileUpload, startSourceFileUpload, type DbClient } from '../../storage';
import { setSketchImageReader } from '../ai-purposes/sketch-read';

const db = (s: Session) => s.serverDb as unknown as DbClient;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);

describe('EZD-3152 import job: a plan image is read for a layout', () => {
  let release: (() => Promise<void>) | undefined;
  const paths: string[] = [];
  let tA = '';
  let pA = '';
  let a: Member;
  let sA: Session;
  let fileId = '';

  async function newJob(): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload: { sourceFileIds: [fileId] },
        max_attempts: 3,
        run_after: '2099-01-01T00:00:00Z',
      })
      .select('id')
      .single();
    if (error) throw error;
    return (data as { id: string }).id;
  }

  const run = (jobId: string) =>
    expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [fileId] },
      job: { id: jobId, tenant_id: tA, project_id: pA, kind: 'import' },
    });

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model', 'upload_references']);
    sA = await signIn(a.email);
    const { sourceFile, upload } = await startSourceFileUpload(db(sA), {
      projectId: pA,
      kind: 'plan_image',
      originalName: 'kitchen-sketch.png',
      contentType: 'image/png',
      size: PNG.length,
      uploadedBy: a.appUserId,
    });
    paths.push(sourceFile.storagePath);
    await uploadFile(upload, new Blob([PNG]), { contentType: 'image/png' });
    fileId = (await completeSourceFileUpload(db(sA), sourceFile.id)).id;
  }, 180_000);

  afterAll(async () => {
    try {
      setSketchImageReader(null);
      if (paths.length > 0) await adminDb().storage.from('sources').remove(paths);
      if (tA) await adminDb().from('job').delete().eq('tenant_id', tA);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('writes one layout session the review solves to the 10 ft x 8 ft room, and no model object', async () => {
    const jobId = await newJob();
    const sql = harnessSql();
    const before = await sql`select object_id from public.model_object where project_id = ${pA}::uuid`;
    await run(jobId);
    const { data: rows, error } = await adminDb()
      .from('import_session')
      .select('source_kind, status, summary, error')
      .eq('job_id', jobId);
    if (error) throw error;
    expect(rows).toEqual([
      {
        source_kind: 'layout',
        status: 'ready',
        error: null,
        summary: { walls: 4, openings: 1, rooms: 0 },
      },
    ]);
    await adminDb().from('job').update({ status: 'done' }).eq('id', jobId);
    const view = await readImportReview(db(sA), pA, jobId);
    expect(view?.status).toBe('ready');
    expect(view?.files).toEqual([{ name: 'kitchen-sketch.png', kind: 'plan_image' }]);
    expect(view?.items).toEqual([]);
    expect(view?.layout?.items.filter((i) => i.type === 'layout_wall').map((i) => i.id)).toEqual([
      'w1',
      'w2',
      'w3',
      'w4',
    ]);
    expect(typeof view?.layout?.imageUrl).toBe('string');
    const r = solveLayoutReview(view!.layout!.items, view!.layout!.corrections);
    expect(r.unresolved).toEqual([]);
    expect(r.solved.walls.map((w) => w.source)).toEqual(['written', 'written', 'computed', 'computed']);
    expect(r.solved.walls[0]!.lengthIn).toBe(120);
    expect(r.solved.walls[1]!.lengthIn).toBe(96);
    expect(r.solved.openings).toEqual([
      expect.objectContaining({ kind: 'door', wall: 'w3', widthText: "3'", widthIn: 36 }),
    ]);
    expect(await sql`select object_id from public.model_object where project_id = ${pA}::uuid`).toEqual(before);
  });

  it('a drawing the read cannot use gives a failed session', async () => {
    setSketchImageReader(async () => null);
    try {
      const jobId = await newJob();
      await run(jobId);
      const { data } = await adminDb()
        .from('import_session')
        .select('source_kind, status, error')
        .eq('job_id', jobId);
      expect(data).toEqual([{ source_kind: 'layout', status: 'failed', error: 'sketch_unreadable' }]);
      await adminDb().from('job').update({ status: 'done' }).eq('id', jobId);
      const view = await readImportReview(db(sA), pA, jobId);
      expect(view?.status).toBe('failed');
      expect(view?.failedFile).toBe('kitchen-sketch.png');
    } finally {
      setSketchImageReader(null);
    }
  });
});
