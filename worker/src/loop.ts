// EZD-1104b (phase-11 EZD-1104b; vault/build/assumptions/EZD-1104b.md Settled "Loop"): the worker's loop.
// - A heartbeat at start and every 30 s carries the version, the runner, its tiers and its GPU as the runner reports
//   them; while a job runs it also carries the job and run ids, which extends the claim's lease (EZD-1104a).
// - A claim is tried after each heartbeat while idle and right after each job; one job at a time.
// - A job: download the guide and mask, call the runner, upload its one image to the claim's signed upload, complete.
// - A revoked key (401) stops the loop; a lost claim (409) drops the job; anything else is logged and reported, and the
//   loop carries on (an unfinished claim's lease runs out and the cloud runs the render).
import { WorkerHttpError, type Claim, type HeartbeatBody, type WorkerClient } from './client.ts';
import type { Logger } from './logger.ts';
import type { Runner } from './runner.ts';

export const HEARTBEAT_MS = 30_000;

export type LoopDeps = {
  client: Pick<WorkerClient, 'heartbeat' | 'claim' | 'complete' | 'download' | 'upload'>;
  runner: Runner;
  version: string;
  log: Logger;
  report?: (error: unknown) => void;
  intervalMs?: number;
};

export type WorkerLoop = {
  /** Starts the loop; resolves when it stops (stop() or a revoked key) with the reason. */
  run(): Promise<'stopped' | 'key_revoked'>;
  stop(): void;
  /** Settles when the current tick and job, if any, are done (tests). */
  idle(): Promise<void>;
};

export function createWorkerLoop(deps: LoopDeps): WorkerLoop {
  const intervalMs = deps.intervalMs ?? HEARTBEAT_MS;
  let current: Claim | null = null;
  let busy = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let finish: ((reason: 'stopped' | 'key_revoked') => void) | null = null;
  let pending: Promise<void> = Promise.resolve();

  const end = (reason: 'stopped' | 'key_revoked') => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    const f = finish;
    finish = null;
    f?.(reason);
  };

  const failed = (e: unknown, what: string): boolean => {
    if (e instanceof WorkerHttpError && e.status === 401) {
      deps.log.error('The worker key was refused. Connect the worker again from Settings > Render models.');
      end('key_revoked');
      return true;
    }
    if (e instanceof WorkerHttpError && e.status === 409) {
      deps.log.warn(`${what}: the render was taken back; dropping it.`);
      return false;
    }
    deps.log.error(`${what} failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    deps.report?.(e);
    return false;
  };

  const heartbeatBody = (): HeartbeatBody => ({
    gpuLabel: deps.runner.gpu?.label ?? null,
    gpuMemoryGb: deps.runner.gpu?.memoryGb ?? null,
    workerVersion: deps.version,
    runner: deps.runner.name,
    tiers: [...deps.runner.tiers],
    ...(current ? { jobId: current.jobId, runId: current.runId } : {}),
  });

  const runJob = async (job: Claim) => {
    deps.log.info(`Rendering ${job.tier} render ${job.renderId}.`);
    const [guide, mask] = await Promise.all([
      deps.client.download(job.guideUrl),
      deps.client.download(job.maskUrl),
    ]);
    const result = await deps.runner.run({
      tier: job.tier,
      guide,
      mask,
      photo: null,
      instruction: job.instructions,
      style: job.style,
    });
    await deps.client.upload(job.upload.url, result.bytes, result.contentType);
    await deps.client.complete(job.jobId, job.runId);
    deps.log.info(`Finished render ${job.renderId}.`);
  };

  // Claims and runs jobs one at a time until there is none (a claim right after each job).
  const work = async () => {
    if (busy) return;
    busy = true;
    try {
      while (finish !== null) {
        let job: Claim | null;
        try {
          job = await deps.client.claim();
        } catch (e) {
          failed(e, 'Claim');
          return;
        }
        if (job === null) return;
        current = job;
        try {
          await runJob(job);
        } catch (e) {
          if (failed(e, `Render ${job.renderId}`)) return;
        } finally {
          current = null;
        }
      }
    } finally {
      busy = false;
    }
  };

  const tick = async () => {
    try {
      await deps.client.heartbeat(heartbeatBody());
    } catch (e) {
      if (failed(e, 'Heartbeat')) return;
    }
    if (finish !== null) await work();
  };

  const schedule = () => {
    // The tick's job may outlast the next tick; work() runs one job at a time and the heartbeat still goes out.
    pending = Promise.all([pending, tick()]).then(() => undefined);
  };

  return {
    run() {
      return new Promise((resolve) => {
        finish = resolve;
        timer = setInterval(schedule, intervalMs);
        schedule();
      });
    },
    stop() {
      end('stopped');
    },
    async idle() {
      let seen: Promise<void> | null = null;
      while (seen !== pending) {
        seen = pending;
        await seen;
      }
    },
  };
}
