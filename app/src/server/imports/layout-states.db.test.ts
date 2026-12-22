// EZD-3155 on the local stack (decision "Spec Q3. Layout import"; AC-EZD-3155-1, -2; CLAUDE.md rule 4). A failed layout
// import (a plan image read for a layout) says why: a read that answered unreadable (session error sketch_unreadable),
// a provider that was busy or did not answer (job error ai_rate_limited or ai_provider_timeout, after the runner's
// tries), or no AI key (job error ai_key_not_set). Its failed file is the plan image. Trace by hand is Cancel import:
// the session is closed, the model gets no object and the plan image stays a project file (the underlay). Retry of a
// provider failure puts the read on the queue once: one queued import job. Another company sees none of it. No model
// is called: the rows are written as the import job would leave them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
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
import { startSourceFileUpload, type DbClient } from '../storage';
import { cancelImport } from './cancel-import';
import { readImportReview, retryImport } from './review';

const db = (s: Session) => s.serverDb as unknown as DbClient;

describe('EZD-3155 layout import states', () => {
  let release: (() => Promise<void>) | undefined;
  let tA = '';
  let pA = '';
  let a: Member;
  let sA: Session;
  let sB: Session;
  let sourceFileId = '';

  async function layoutJob(jobError: string | null, sessionError: string | null): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload: { sourceFileIds: [sourceFileId] },
        status: jobError === null ? 'done' : 'failed',
        attempts: 3,
        max_attempts: 3,
        error: jobError,
        // Never due while the test runs: a runner does not take it before the test reads it.
        run_after: '2099-01-01T00:00:00Z',
        created_by: a.appUserId,
        finished_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    if (sessionError !== null) {
      const s = await adminDb().from('import_session').insert({
        tenant_id: tA,
        project_id: pA,
        source_file_id: sourceFileId,
        job_id: id,
        source_kind: 'layout',
        status: 'failed',
        items: [],
        summary: {},
        error: sessionError,
      });
      if (s.error) throw s.error;
    }
    return id;
  }

  const objects = async () =>
    (await harnessSql()`select object_id from public.model_object where project_id = ${pA}::uuid`).length;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model']);
    sA = await signIn(a.email);
    const tB = await createTenant();
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sB = await signIn(b.email);
    const { sourceFile } = await startSourceFileUpload(db(sA), {
      projectId: pA,
      kind: 'plan_image',
      originalName: 'kitchen-sketch.png',
      contentType: 'image/png',
      size: 10,
      uploadedBy: a.appUserId,
    });
    sourceFileId = sourceFile.id;
  }, 180_000);

  afterAll(async () => {
    try {
      if (tA) await adminDb().from('job').delete().eq('tenant_id', tA);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-3155-1: an unreadable drawing reads as sketch_unreadable; Trace by hand leaves no object and the image', async () => {
    const job = await layoutJob(null, 'sketch_unreadable');
    const view = await readImportReview(db(sA), pA, job);
    expect(view?.status).toBe('failed');
    expect(view?.failedCode).toBe('sketch_unreadable');
    expect(view?.failedFile).toBe('kitchen-sketch.png');
    const before = await objects();
    expect(await cancelImport(db(sA), pA, job)).toMatchObject({ status: 'cancelled' });
    expect((await readImportReview(db(sA), pA, job))?.status).toBe('cancelled');
    expect(await objects()).toBe(before);
    const file = await adminDb().from('source_file').select('id, kind').eq('id', sourceFileId).single();
    expect(file.data).toEqual({ id: sourceFileId, kind: 'plan_image' });
  });

  it('AC-EZD-3155-2: no AI key reads as ai_key_not_set', async () => {
    const job = await layoutJob('ai_key_not_set', null);
    const view = await readImportReview(db(sA), pA, job);
    expect(view?.status).toBe('failed');
    expect(view?.failedCode).toBe('ai_key_not_set');
    expect(view?.failedFile).toBe('kitchen-sketch.png');
  });

  it('AC-EZD-3155-2: a rate limit or timeout reads as ai_unavailable, and Retry queues one import job', async () => {
    for (const code of ['ai_rate_limited', 'ai_provider_timeout']) {
      const job = await layoutJob(code, null);
      expect((await readImportReview(db(sA), pA, job))?.failedCode).toBe('ai_unavailable');
      const queuedBefore = await harnessSql()`select id from public.job
        where project_id = ${pA}::uuid and kind = 'import' and status = 'queued'`;
      expect(queuedBefore).toHaveLength(0);
      expect(await retryImport(db(sA), pA, job)).toBe('queued');
      const queued = await harnessSql()<{ id: string }[]>`select id from public.job
        where project_id = ${pA}::uuid and kind = 'import' and status = 'queued'`;
      expect(queued.map((r) => r.id)).toEqual([job]);
      expect((await readImportReview(db(sA), pA, job))?.status).toBe('detecting');
      // Keep it off the queue for the next round and the runner.
      await adminDb().from('job').update({ status: 'failed', error: code, run_after: '2099-01-01T00:00:00Z' }).eq('id', job);
    }
  });

  it('a failed scan import has no layout code', async () => {
    const job = await layoutJob('handler_failed', null);
    expect((await readImportReview(db(sA), pA, job))?.failedCode).toBeUndefined();
  });

  it('another company cannot read the failed layout import', async () => {
    const job = await layoutJob(null, 'sketch_unreadable');
    expect(await readImportReview(db(sB), pA, job)).toBeNull();
  });
});
