// EZD-1104b (phase-11 EZD-1104b "sends a heartbeat every 30 seconds"; Settled "Loop": a heartbeat every 30 s carries
// name, version, runner, tiers, and GPU label and memory as the run function reports them; a claim is tried on each
// heartbeat and right after each job; one job at a time). Fake timers; the client is a stub that records calls.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkerHttpError, type Claim, type HeartbeatBody } from './client.ts';
import type { Logger } from './logger.ts';
import { createWorkerLoop, HEARTBEAT_MS } from './loop.ts';
import type { Runner, RunInputs } from './runner.ts';

const quiet: Logger = { info: () => {}, warn: () => {}, error: () => {} };

const claimOf = (n: number): Claim => ({
  jobId: `00000000-0000-4000-8000-00000000000${n}`,
  runId: `10000000-0000-4000-8000-00000000000${n}`,
  projectId: '20000000-0000-4000-8000-000000000000',
  renderId: `30000000-0000-4000-8000-00000000000${n}`,
  tier: 'standard',
  style: 'Golden',
  instructions: 'Pendants on',
  leaseSeconds: 120,
  guideUrl: `http://storage.test/guide-${n}`,
  maskUrl: null,
  upload: { path: `t/p/r/worker-${n}.png`, url: `http://storage.test/upload-${n}`, token: 'tok' },
});

const IMAGE = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

function setup(opts: { claims?: Array<Claim | null>; runner?: Partial<Runner> } = {}) {
  const calls: string[] = [];
  const heartbeats: HeartbeatBody[] = [];
  const uploads: Array<{ url: string; bytes: Uint8Array; type: string }> = [];
  const runs: RunInputs[] = [];
  const claims = [...(opts.claims ?? [])];
  const client = {
    heartbeat: vi.fn(async (b: HeartbeatBody) => {
      calls.push('heartbeat');
      heartbeats.push(b);
      return { timeoutSeconds: 120, leaseExtended: false };
    }),
    claim: vi.fn(async () => {
      calls.push('claim');
      return claims.shift() ?? null;
    }),
    complete: vi.fn(async (jobId: string) => {
      calls.push(`complete ${jobId.slice(-1)}`);
      return { renderId: 'r' };
    }),
    download: vi.fn(async (url: string | null) => (url === null ? null : new Uint8Array([7, url.length]))),
    upload: vi.fn(async (url: string, bytes: Uint8Array, type: string) => {
      calls.push(`upload ${url.slice(-1)}`);
      uploads.push({ url, bytes, type });
    }),
  };
  const runner: Runner = {
    name: 'stub',
    tiers: ['fast', 'standard', 'photoreal'],
    gpu: null,
    run: async (inputs) => {
      calls.push('run');
      runs.push(inputs);
      return { bytes: IMAGE, contentType: 'image/png' };
    },
    ...opts.runner,
  };
  const loop = createWorkerLoop({ client, runner, version: '1.0.0', log: quiet });
  return { loop, client, calls, heartbeats, uploads, runs };
}

describe('EZD-1104b worker loop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends a heartbeat at start and every 30 seconds, with what the runner reports', async () => {
    expect(HEARTBEAT_MS).toBe(30_000);
    const t = setup({
      runner: { name: 'comfy', tiers: ['fast', 'photoreal'], gpu: { label: 'RTX 4090', memoryGb: 24 } },
    });
    const done = t.loop.run();
    await t.loop.idle();
    expect(t.client.heartbeat).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(t.client.heartbeat).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.client.heartbeat).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.client.heartbeat).toHaveBeenCalledTimes(4);
    expect(t.heartbeats[0]).toEqual({
      gpuLabel: 'RTX 4090',
      gpuMemoryGb: 24,
      workerVersion: '1.0.0',
      runner: 'comfy',
      tiers: ['fast', 'photoreal'],
    });
    t.loop.stop();
    expect(await done).toBe('stopped');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.client.heartbeat).toHaveBeenCalledTimes(4);
  });

  it('tries a claim after each heartbeat while idle', async () => {
    const t = setup();
    void t.loop.run();
    await t.loop.idle();
    await vi.advanceTimersByTimeAsync(30_000);
    await t.loop.idle();
    expect(t.calls).toEqual(['heartbeat', 'claim', 'heartbeat', 'claim']);
    t.loop.stop();
  });

  it('runs a claimed job (downloads, run function, upload, complete) and claims again right after it', async () => {
    const t = setup({ claims: [claimOf(1), claimOf(2), null] });
    void t.loop.run();
    await t.loop.idle();
    expect(t.calls).toEqual([
      'heartbeat',
      'claim',
      'run',
      'upload 1',
      'complete 1',
      'claim',
      'run',
      'upload 2',
      'complete 2',
      'claim',
    ]);
    expect(t.runs[0]).toEqual({
      tier: 'standard',
      guide: new Uint8Array([7, 'http://storage.test/guide-1'.length]),
      mask: null,
      photo: null,
      instruction: 'Pendants on',
      style: 'Golden',
    });
    expect(t.uploads[0]).toEqual({ url: 'http://storage.test/upload-1', bytes: IMAGE, type: 'image/png' });
    t.loop.stop();
  });

  it('runs one job at a time; a heartbeat during a job carries its job and run ids and claims nothing', async () => {
    let release: () => void = () => {};
    const t = setup({
      claims: [claimOf(1)],
      runner: {
        run: () =>
          new Promise((resolve) => {
            release = () => resolve({ bytes: IMAGE, contentType: 'image/png' });
          }),
      },
    });
    void t.loop.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.client.claim).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.client.heartbeat).toHaveBeenCalledTimes(2);
    expect(t.heartbeats[1]).toMatchObject({ jobId: claimOf(1).jobId, runId: claimOf(1).runId });
    expect(t.client.claim).toHaveBeenCalledTimes(1);
    release();
    await t.loop.idle();
    expect(t.client.complete).toHaveBeenCalledTimes(1);
    expect(t.client.claim).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.heartbeats[2]).not.toHaveProperty('jobId');
    t.loop.stop();
  });

  it('stops when the key is refused (401)', async () => {
    const t = setup();
    t.client.heartbeat.mockRejectedValueOnce(new WorkerHttpError(401, 'worker_key_invalid'));
    expect(await t.loop.run()).toBe('key_revoked');
    await vi.advanceTimersByTimeAsync(90_000);
    expect(t.client.heartbeat).toHaveBeenCalledTimes(1);
    expect(t.client.claim).not.toHaveBeenCalled();
  });

  it('drops a job whose claim was lost (409) and carries on', async () => {
    const t = setup({ claims: [claimOf(1), null] });
    t.client.complete.mockRejectedValueOnce(new WorkerHttpError(409, 'worker_claim_lost'));
    void t.loop.run();
    await t.loop.idle();
    expect(t.client.claim).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.client.heartbeat).toHaveBeenCalledTimes(2);
    t.loop.stop();
  });
});
