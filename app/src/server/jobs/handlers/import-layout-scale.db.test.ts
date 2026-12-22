// EZD-3154 on the local stack (spec "Starting a model" item 2; AC-EZD-3154-1, -2, -3; CLAUDE.md rule 5): a plan
// image read as drawn to scale (toScaleIds) carries its stored scale into the layout session's summary, and Import
// review solves with it and the company's measurement tolerance (Not set: 1/2 in.). The calibration is two points
// 100 image pixels apart that are 50 in. apart, so 0.5 in. per pixel. The stub read (sketch-read-recording.ts) writes
// 10' on its top wall, drawn from (120, 80) to (610, 95), and 8' on its right wall, from (610, 95) to (600, 470); at
// 0.5 in. per pixel those measure about 245 in. and 188 in., far from 120 and 96, so both are listed for review and
// keep their written lengths. Without a scale the session fails scale_not_set and the drawing is never read.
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
const CALIBRATION = { page: 1, a: [0, 0], b: [100, 0], lengthIn: 50 };

describe('EZD-3154 import job: a plan image read as drawn to scale', () => {
  let release: (() => Promise<void>) | undefined;
  const paths: string[] = [];
  let tA = '';
  let pA = '';
  let a: Member;
  let sA: Session;

  async function planImage(): Promise<string> {
    const { sourceFile, upload } = await startSourceFileUpload(db(sA), {
      projectId: pA,
      kind: 'plan_image',
      originalName: 'scan.png',
      contentType: 'image/png',
      size: PNG.length,
      uploadedBy: a.appUserId,
    });
    paths.push(sourceFile.storagePath);
    await uploadFile(upload, new Blob([PNG]), { contentType: 'image/png' });
    return (await completeSourceFileUpload(db(sA), sourceFile.id)).id;
  }

  async function runJob(fileId: string): Promise<string> {
    const payload = { sourceFileIds: [fileId], toScaleIds: [fileId] };
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload,
        max_attempts: 3,
        run_after: '2099-01-01T00:00:00Z',
      })
      .select('id')
      .single();
    if (error) throw error;
    const jobId = (data as { id: string }).id;
    await expectSafeToRunTwice('import', {
      payload,
      job: { id: jobId, tenant_id: tA, project_id: pA, kind: 'import' },
    });
    return jobId;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model', 'upload_references']);
    sA = await signIn(a.email);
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

  it('stores the scale on the session and the review solves with it and the tolerance', async () => {
    const fileId = await planImage();
    const set = await adminDb().from('source_file').update({ scale_calibration: CALIBRATION }).eq('id', fileId);
    if (set.error) throw set.error;
    const jobId = await runJob(fileId);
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
        summary: { walls: 4, openings: 1, rooms: 0, scale: { inchesPerPixel: 0.5 } },
      },
    ]);
    await adminDb().from('job').update({ status: 'done' }).eq('id', jobId);
    const view = await readImportReview(db(sA), pA, jobId);
    expect(view?.layout?.scale).toEqual({ inchesPerPixel: 0.5, toleranceIn: 0.5 });
    const r = solveLayoutReview(view!.layout!.items, view!.layout!.corrections, view!.layout!.scale ?? null);
    expect(r.mismatches.map((m) => [m.wall, m.text, m.writtenIn, m.use])).toEqual([
      ['w1', "10'", 120, 'written'],
      ['w2', "8'", 96, 'written'],
    ]);
    expect(r.solved.walls[0]!.lengthIn).toBe(120);
    expect(r.solved.walls[1]!.lengthIn).toBe(96);
  });

  it('AC-EZD-3154-3: with no scale the session fails scale_not_set and the drawing is not read', async () => {
    const fileId = await planImage();
    let reads = 0;
    setSketchImageReader(async () => {
      reads += 1;
      return null;
    });
    try {
      const jobId = await runJob(fileId);
      const { data } = await adminDb()
        .from('import_session')
        .select('source_kind, status, error')
        .eq('job_id', jobId);
      expect(data).toEqual([{ source_kind: 'layout', status: 'failed', error: 'scale_not_set' }]);
      expect(reads).toBe(0);
    } finally {
      setSketchImageReader(null);
    }
  });
});
