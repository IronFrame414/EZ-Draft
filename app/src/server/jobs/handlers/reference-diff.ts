// EZD-909a (phase-09 EZD-909a "choosing another pair queues the same job for that pair and caches the result";
// vault/build/assumptions/EZD-909a.md Settled "When it runs"): the diff job. The payload names two ready versions of
// one reference of the job's project (Compared, then Current); the job builds and stores their change list
// (reference-diff/build.ts). A pair that cannot be compared (not this project's, not ready, unreadable or missing
// file) is stored failed with its code. A retryable failure is retried; on the last attempt it is stored failed too,
// so a request can queue the pair again. Safe to run twice: the row is upserted on (reference_id, from, to).
import { z } from 'zod';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import type { JobHandler } from '../registry';
import { buildReferenceDiff, markReferenceDiffFailed } from '../reference-diff/build';

export type ReferenceDiffPayload = { fromVersionId: string; toVersionId: string };
export type ReferenceDiffResult = { status: 'ready' | 'failed'; diffId: string | null };

export const referenceDiffHandler: JobHandler<ReferenceDiffPayload, never, ReferenceDiffResult> = {
  kind: 'diff',
  payload: z.object({ fromVersionId: z.uuid(), toVersionId: z.uuid() }),
  result: z.object({ status: z.enum(['ready', 'failed']), diffId: z.uuid().nullable() }),
  maxAttempts: 3,
  async run(ctx) {
    const projectId = ctx.job.project_id;
    if (!projectId) throw new JobError('invalid_payload', { retry: false });
    const db = createJobsDbClient();
    const input = { tenantId: ctx.job.tenant_id, projectId, ...ctx.payload };
    try {
      const { diffId } = await buildReferenceDiff(db, input);
      return { done: { status: 'ready', diffId } };
    } catch (e) {
      const retry = !(e instanceof JobError) || e.retry;
      if (retry && ctx.job.attempts < ctx.job.max_attempts) throw e;
      await markReferenceDiffFailed(db, input, e instanceof JobError ? e.code : 'diff_failed');
      return { done: { status: 'failed', diffId: null } };
    }
  },
};
