// EZD-2199 (AC-EZD-2199-1, AC-EZD-2199-2; vault/build/assumptions/EZD-2199.md): a claimed job whose queue write
// throws once (the database or its gateway did not answer) used to stay running until its 360 s lease with no report:
// the runner caught the throw around the job and wrote nothing more, which is the trace of the reference_convert job
// that never ended on the CI runner (claimed, running, progress 0, attempts 1, then nothing). The queue here is an
// in-memory copy of the job_* functions' fencing (supabase/migrations/20261022130001_create_job_functions.sql: every
// write after the claim matches id, run_id and status running). Expected values: the job_* rules and config.ts
// (3 tries 1 s apart; the first retry waits jobBackoffMs(1) = 60 000 ms, EZD-009 Q-0059 (a); 60 s per request).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createFakeClock } from '../../../test-harness/jobs/fake-clock';
import { defaultRunnerConfig, JOB_REQUEST_TIMEOUT_MS, JOB_WRITE_RETRY_MS, JOB_WRITE_TRIES } from './config';
import { fetchWithTimeout } from './db';
import type { JobQueue } from './queue';
import type { AnyJobHandler, JobRow } from './registry';
import { runJobs } from './runner';

type Op = 'complete' | 'fail' | 'progress' | 'continueJob';

function memoryQueue(job: JobRow, throws: Partial<Record<Op, number>> = {}) {
  const row: JobRow = { ...job };
  const calls: Array<{ op: Op; args: unknown[] }> = [];
  let claimed = false;
  const left = { ...throws };
  const fenced = (op: Op, jobId: string, runId: string, args: unknown[], apply: () => void) => {
    calls.push({ op, args });
    if ((left[op] ?? 0) > 0) {
      left[op] = (left[op] ?? 0) - 1;
      throw Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' });
    }
    if (row.id !== jobId || row.run_id !== runId || row.status !== 'running') return false;
    apply();
    return true;
  };
  const queue: JobQueue = {
    failExpired: async () => [],
    claim: async (runId) => {
      if (claimed) return null;
      claimed = true;
      Object.assign(row, {
        status: 'running',
        run_id: runId,
        attempts: row.attempts + 1,
        lease_expires_at: '2026-12-19T00:06:00Z',
      });
      return { ...row };
    },
    progress: async (jobId, runId, progress) =>
      fenced('progress', jobId, runId, [progress], () => {
        row.progress = progress;
      }),
    complete: async (jobId, runId, result) =>
      fenced('complete', jobId, runId, [result], () => {
        Object.assign(row, { status: 'done', progress: 100, result, run_id: null, lease_expires_at: null });
      }),
    continueJob: async (jobId, runId, state) =>
      fenced('continueJob', jobId, runId, [state], () => {
        Object.assign(row, { status: 'queued', state, attempts: 0, run_id: null, lease_expires_at: null });
      }),
    fail: async (jobId, runId, error, retryAfterMs) =>
      fenced('fail', jobId, runId, [error, retryAfterMs], () => {
        const retry = retryAfterMs !== null && row.attempts < row.max_attempts;
        Object.assign(row, {
          status: retry ? 'queued' : 'failed',
          error,
          run_id: null,
          lease_expires_at: null,
        });
      }),
  };
  return { queue, row, calls };
}

const JOB_ID = '6f1c9a52-3d0e-4a59-9a43-1b7f2f6f0a11';
const RESULT = { referenceDrawingId: '0b8f6c1e-58b4-4a1c-9a2f-8b2a3c7e5d10', status: 'ready' as const };

function queuedJob(): JobRow {
  return {
    id: JOB_ID,
    tenant_id: 'f3a1d6a4-1c55-4f2e-8a64-6b7a3b0b9c21',
    project_id: 'a7d2e1f0-5b3c-4d8e-9f10-2a3b4c5d6e7f',
    kind: 'reference_convert',
    payload: {},
    state: null,
    status: 'queued',
    progress: 0,
    attempts: 0,
    max_attempts: 3,
    error: null,
    result: null,
    run_id: null,
    lease_expires_at: null,
    run_after: '2026-12-19T00:00:00Z',
    created_at: '2026-12-19T00:00:00Z',
    started_at: null,
    finished_at: null,
    created_by: null,
  } as unknown as JobRow;
}

function handler(run: AnyJobHandler['run'] = async () => ({ done: RESULT })): AnyJobHandler {
  return {
    kind: 'reference_convert',
    payload: z.object({}),
    result: z.object({ referenceDrawingId: z.uuid(), status: z.enum(['ready', 'failed']) }),
    maxAttempts: 3,
    run,
  };
}

async function run(
  q: ReturnType<typeof memoryQueue>,
  h: AnyJobHandler = handler(),
  config: Partial<ReturnType<typeof defaultRunnerConfig>> = {},
) {
  const reported: unknown[] = [];
  const clock = createFakeClock(0);
  const slept: number[] = [];
  const summary = await runJobs({
    queue: q.queue,
    handlers: { reference_convert: h },
    clock: {
      now: clock.now,
      sleep: async (ms) => {
        slept.push(ms);
        await clock.sleep(ms);
      },
    },
    config,
    onRunError: (_job, e) => {
      reported.push(e);
    },
  });
  return { summary, reported, slept };
}

describe('EZD-2199 a claimed job whose queue write throws', () => {
  it('config: 3 tries 1 s apart, 60 s per request', () => {
    expect(JOB_WRITE_TRIES).toBe(3);
    expect(JOB_WRITE_RETRY_MS).toBe(1000);
    expect(JOB_REQUEST_TIMEOUT_MS).toBe(60000);
    expect(defaultRunnerConfig().writeTries).toBe(3);
    expect(defaultRunnerConfig().writeRetryMs).toBe(1000);
  });

  it('AC-EZD-2199-1 and -2 one thrown job_complete is tried again 1 s later and the job ends done (before the fix it stayed running)', async () => {
    const q = memoryQueue(queuedJob(), { complete: 1 });
    const { summary, reported, slept } = await run(q);
    expect(q.row.status).toBe('done');
    expect(q.row.result).toEqual(RESULT);
    expect(q.calls.filter((c) => c.op === 'complete')).toHaveLength(2);
    expect(slept).toEqual([1000]);
    expect(summary).toMatchObject({ claimed: 1, done: 1, leaseLost: 0, writeErrors: 0 });
    expect(reported).toEqual([]);
  });

  it('AC-EZD-2199-2 when the fallback job_fail throws too the job is left to its lease, and reported', async () => {
    const q = memoryQueue(queuedJob(), { complete: 3, fail: 1 });
    const { summary, reported } = await run(q);
    expect(q.row.status).toBe('running');
    expect(summary).toMatchObject({ done: 0, writeErrors: 1 });
    expect(reported).toHaveLength(1);
  });

  it('AC-EZD-2199-2 a job_complete that throws on all 3 tries is reported and the job re-queued in 60 s', async () => {
    const q = memoryQueue(queuedJob(), { complete: 3 });
    const { summary, reported, slept } = await run(q);
    expect(q.calls.filter((c) => c.op === 'complete')).toHaveLength(3);
    expect(slept).toEqual([1000, 1000]);
    expect(reported).toHaveLength(1);
    expect(summary.writeErrors).toBe(1);
    expect(q.calls.at(-1)).toEqual({ op: 'fail', args: ['queue_write_failed', 60000] });
    expect(q.row).toMatchObject({ status: 'queued', error: 'queue_write_failed', run_id: null });
  });

  it('AC-EZD-2199-2 on its last try the fallback fails the job for good', async () => {
    const q = memoryQueue({ ...queuedJob(), attempts: 2 }, { complete: 3 });
    await run(q);
    expect(q.calls.at(-1)).toEqual({ op: 'fail', args: ['queue_write_failed', null] });
    expect(q.row).toMatchObject({ status: 'failed', error: 'queue_write_failed' });
  });

  it('AC-EZD-2199-2 a thrown job_fail after a handler error is tried again and the job is re-queued', async () => {
    const q = memoryQueue(queuedJob(), { fail: 1 });
    const h = handler(async () => {
      throw new Error('boom');
    });
    const { summary, reported } = await run(q, h);
    expect(q.calls.filter((c) => c.op === 'fail')).toHaveLength(2);
    expect(q.row).toMatchObject({ status: 'queued', error: 'handler_failed' });
    expect(summary).toMatchObject({ retried: 1, writeErrors: 0 });
    expect(reported).toEqual([]);
  });

  it('AC-EZD-2199-2 a write that landed but lost its answer is never written twice (fenced by run id)', async () => {
    const q = memoryQueue(queuedJob());
    // The first job_complete lands, then its answer is lost (the call throws after the write).
    const complete = q.queue.complete;
    let first = true;
    q.queue.complete = async (...args) => {
      const ok = await complete(...args);
      if (first) {
        first = false;
        throw new Error('fetch failed');
      }
      return ok;
    };
    const { summary } = await run(q);
    expect(q.row.status).toBe('done');
    expect(summary).toMatchObject({ done: 0, leaseLost: 1, writeErrors: 0 });
  });
});

describe('EZD-2199 the runner client ends a request that gets no answer', () => {
  it('a request with no answer is aborted after the timeout', async () => {
    const real = globalThis.fetch;
    let seen: AbortSignal | undefined;
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        seen = init?.signal ?? undefined;
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as typeof fetch;
    try {
      const started = Date.now();
      await expect(fetchWithTimeout(50)('http://127.0.0.1:54321/rest/v1/rpc/job_complete')).rejects.toMatchObject({
        name: 'TimeoutError',
      });
      expect(Date.now() - started).toBeGreaterThanOrEqual(45);
      expect(seen?.aborted).toBe(true);
    } finally {
      globalThis.fetch = real;
    }
  });

  it("a caller's own signal still aborts the request", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as typeof fetch;
    try {
      const own = new AbortController();
      const pending = fetchWithTimeout(60000)('http://127.0.0.1:54321/rest/v1/job', { signal: own.signal });
      own.abort(new Error('caller_stopped'));
      await expect(pending).rejects.toThrow('caller_stopped');
    } finally {
      globalThis.fetch = real;
    }
  });
});
