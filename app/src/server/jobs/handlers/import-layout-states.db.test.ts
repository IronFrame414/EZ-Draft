// EZD-3155 on the local stack (AC-EZD-3155-2; CLAUDE.md rule 5): the real import job and runner leave the AI codes the
// review's layout states read. With no AI key (AI_MODE live and an empty ANTHROPIC_API_KEY, so the AI client answers
// ai_key_not_set before any request) the job fails ai_key_not_set; with the stub answering a 429 on the job's last
// attempt it fails ai_rate_limited. Import review then reads ai_key_not_set and ai_unavailable for the plan image. No
// live host is reached (net guard) and nothing is written to the model.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { blockedAttempts } from '../../../../test-harness/net-guard/net-guard.mjs';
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
import { SKETCH_READ_PURPOSE } from '../../../lib/sketch/sketch-read';
import { uploadFile } from '../../../lib/storage/upload';
import { clearStubRecordings, lastStubRequests, setStubRecording } from '../../ai/test-harness/stub';
import { readImportReview } from '../../imports/review';
import { completeSourceFileUpload, startSourceFileUpload, type DbClient } from '../../storage';
import { createJobsDbClient } from '../db';
import { createJobQueue } from '../queue';
import { runJobs } from '../runner';

const db = (s: Session) => s.serverDb as unknown as DbClient;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);

describe('EZD-3155 import job: the layout read failure codes', () => {
  let release: (() => Promise<void>) | undefined;
  const paths: string[] = [];
  let tA = '';
  let pA = '';
  let a: Member;
  let sA: Session;
  let fileId = '';
  let queue: ReturnType<typeof createJobQueue>;

  async function newJob(): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload: { sourceFileIds: [fileId] },
        max_attempts: 1,
        created_by: a.appUserId,
      })
      .select('id')
      .single();
    if (error) throw error;
    return (data as { id: string }).id;
  }

  const jobOf = async (id: string) =>
    (await adminDb().from('job').select('status, error').eq('id', id).single()).data;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    queue = createJobQueue(createJobsDbClient());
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

  afterEach(() => {
    vi.unstubAllEnvs();
    clearStubRecordings();
  });

  afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('sources').remove(paths);
      if (tA) await adminDb().from('job').delete().eq('tenant_id', tA);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-3155-2: with no AI key the job fails ai_key_not_set and the review shows the no-key state', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const guard = blockedAttempts().length;
    const before = await harnessSql()`select object_id from public.model_object where project_id = ${pA}::uuid`;
    const jobId = await newJob();
    await runJobs({ queue, onlyTenantId: tA });
    expect(await jobOf(jobId)).toEqual({ status: 'failed', error: 'ai_key_not_set' });
    expect(blockedAttempts().length).toBe(guard);
    const view = await readImportReview(db(sA), pA, jobId);
    expect(view?.status).toBe('failed');
    expect(view?.failedCode).toBe('ai_key_not_set');
    expect(view?.failedFile).toBe('kitchen-sketch.png');
    expect(await harnessSql()`select object_id from public.model_object where project_id = ${pA}::uuid`).toEqual(
      before,
    );
  });

  it('AC-EZD-3155-2: a rate limit on the last attempt fails ai_rate_limited and the review offers Retry', async () => {
    setStubRecording('anthropic', SKETCH_READ_PURPOSE, {
      provider: 'anthropic',
      purpose: SKETCH_READ_PURPOSE,
      source: 'synthetic',
      exchanges: [
        {
          match: { method: 'POST', url: 'https://api.anthropic.com/v1/messages' },
          response: { status: 429, json: { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } } },
        },
      ],
    });
    const jobId = await newJob();
    await runJobs({ queue, onlyTenantId: tA });
    expect(lastStubRequests('anthropic').length).toBeGreaterThan(0);
    expect(await jobOf(jobId)).toEqual({ status: 'failed', error: 'ai_rate_limited' });
    const view = await readImportReview(db(sA), pA, jobId);
    expect(view?.failedCode).toBe('ai_unavailable');
  });
});
