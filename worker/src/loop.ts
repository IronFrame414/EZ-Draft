// EZD-1104b (phase-11 EZD-1104b; vault/build/assumptions/EZD-1104b.md Settled "Loop"): the worker's loop.
// - A heartbeat at start and every 30 s carries the version, the runner, its tiers and its GPU as the runner reports
//   them; while a job runs it also carries the job and run ids, which extends the claim's lease (EZD-1104a).
// - A claim is tried after each heartbeat while idle and right after each job; one job at a time.
// - A job: download the guide and mask, call the runner, upload its one image to the claim's signed upload, complete.
// - EZD-3139: each job gets a fresh temporary folder: a bundle render's model.glb, materials.json, scene.json and each
//   selection image at images/<its path> (another render's guide.png and mask.png), all downloaded before the runner
//   starts; the runner gets the folder's path; the folder is deleted afterward, whatever happened. A failed download
//   (or an image path that would land outside the folder) fails the job with a code (WorkerJobError): nothing is
//   run, uploaded or completed, and the claim's lease runs out as for any other unfinished job.
// - A revoked key (401) stops the loop; a lost claim (409) drops the job; anything else is logged and reported, and the
//   loop carries on (an unfinished claim's lease runs out and the cloud runs the render).
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { WorkerHttpError, type Claim, type HeartbeatBody, type WorkerClient } from './client.ts';
import type { Logger } from './logger.ts';
import { JOB_FILES, type Runner } from './runner.ts';

/** Why a job failed on the worker before anything was uploaded. */
export type WorkerJobFailure = 'bundle_download_failed' | 'bundle_image_path_invalid';

export class WorkerJobError extends Error {
  readonly code: WorkerJobFailure;
  constructor(code: WorkerJobFailure) {
    super(code);
    this.code = code;
  }
}

/** The prefix of every job folder's name, in the temporary folder. */
export const JOB_FOLDER_PREFIX = 'ezdraft-job-';

const SAFE_PATH = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

/** Where a selection image goes in `folder`, or null when its path would not stay inside images/. */
export function imageFileIn(folder: string, path: string): string | null {
  if (typeof path !== 'string' || !SAFE_PATH.test(path) || path.split('/').includes('..')) return null;
  const root = resolve(folder, JOB_FILES.images);
  const file = resolve(root, path);
  return file.startsWith(root + sep) ? file : null;
}

export const HEARTBEAT_MS = 30_000;

export type LoopDeps = {
  client: Pick<WorkerClient, 'heartbeat' | 'claim' | 'complete' | 'download' | 'upload'>;
  runner: Runner;
  version: string;
  log: Logger;
  report?: (error: unknown) => void;
  intervalMs?: number;
  /** Where job folders are made (default the system's temporary folder). */
  tmpRoot?: string;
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

  // The claim's files and where each goes in the folder; a null URL is written only when optional.
  const filesOf = (job: Claim, folder: string): Array<{ url: string | null; file: string; required: boolean }> => {
    const b = job.bundle;
    if (!b) {
      return [
        { url: job.guideUrl, file: join(folder, JOB_FILES.guide), required: false },
        { url: job.maskUrl, file: join(folder, JOB_FILES.mask), required: false },
      ];
    }
    const images = b.images.map((i) => {
      const file = imageFileIn(folder, i.path);
      if (file === null) throw new WorkerJobError('bundle_image_path_invalid');
      return { url: i.url, file, required: true };
    });
    return [
      { url: b.gltf, file: join(folder, JOB_FILES.gltf), required: true },
      { url: b.materials, file: join(folder, JOB_FILES.materials), required: true },
      { url: b.scene, file: join(folder, JOB_FILES.scene), required: true },
      ...images,
    ];
  };

  const fetchInto = async (f: { url: string | null; file: string; required: boolean }) => {
    if (f.url === null) {
      if (f.required) throw new WorkerJobError('bundle_download_failed');
      return;
    }
    let bytes: Uint8Array | null;
    try {
      bytes = await deps.client.download(f.url);
    } catch {
      // A storage link's refusal is not the worker key's: the job fails, the loop carries on.
      throw new WorkerJobError('bundle_download_failed');
    }
    if (bytes === null) throw new WorkerJobError('bundle_download_failed');
    await mkdir(dirname(f.file), { recursive: true });
    await writeFile(f.file, bytes);
  };

  const runJob = async (job: Claim) => {
    deps.log.info(`Rendering ${job.tier} render ${job.renderId}.`);
    const folder = await mkdtemp(join(deps.tmpRoot ?? tmpdir(), JOB_FOLDER_PREFIX));
    try {
      // Every download settles before the folder can be removed, so none writes into it afterward.
      const got = await Promise.allSettled(filesOf(job, folder).map(fetchInto));
      const failure = got.find((g) => g.status === 'rejected');
      if (failure) throw failure.reason;
      const result = await deps.runner.run({
        tier: job.tier,
        folder,
        instruction: job.instructions,
        style: job.style,
      });
      await deps.client.upload(job.upload.url, result.bytes, result.contentType);
      await deps.client.complete(job.jobId, job.runId);
      deps.log.info(`Finished render ${job.renderId}.`);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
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
