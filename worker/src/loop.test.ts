// EZD-1104b (phase-11 EZD-1104b "sends a heartbeat every 30 seconds"; Settled "Loop": a heartbeat every 30 s carries
// name, version, runner, tiers, and GPU label and memory as the run function reports them; a claim is tried on each
// heartbeat and right after each job; one job at a time). Fake timers; the client is a stub that records calls.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkerHttpError, type Claim, type HeartbeatBody } from './client.ts';
import type { Logger } from './logger.ts';
import { createWorkerLoop, HEARTBEAT_MS } from './loop.ts';
import type { Runner, RunInputs } from './runner.ts';
import { createStubRunner, STUB_IMAGE_URL } from './stub-runner.ts';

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
      folder: expect.stringContaining('ezdraft-job-'),
      instruction: 'Pendants on',
      style: 'Golden',
    });
    expect(t.uploads[0]).toEqual({ url: 'http://storage.test/upload-1', bytes: IMAGE, type: 'image/png' });
    t.loop.stop();
  });

  it('runs one job at a time; a heartbeat during a job carries its job and run ids and claims nothing', async () => {
    let release: () => void = () => {};
    let started: () => void = () => {};
    const running = new Promise<void>((r) => (started = r));
    const t = setup({
      claims: [claimOf(1)],
      runner: {
        run: () =>
          new Promise((resolve) => {
            release = () => resolve({ bytes: IMAGE, contentType: 'image/png' });
            started();
          }),
      },
    });
    void t.loop.run();
    await running;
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

// EZD-3139 (AC-EZD-3139-1, -3; ticket: "make the loop download them into a fresh temporary folder per job and delete it
// afterward, and keep the stub runner returning its committed image"). Job folders are made under a test-owned folder,
// so the test sees each one made and removed.
describe('EZD-3139 worker loop: a bundle job', () => {
  const T = '40000000-0000-4000-8000-000000000000';
  const P = '20000000-0000-4000-8000-000000000000';
  const IMG = `${T}/${P}/selections/50000000-0000-4000-8000-000000000000/a1.webp`;
  const URLS = {
    gltf: 'http://storage.test/model.glb',
    materials: 'http://storage.test/materials.json',
    scene: 'http://storage.test/scene.json',
    image: 'http://storage.test/a1.webp',
  };
  const BODY: Record<string, Uint8Array> = {
    [URLS.gltf]: new Uint8Array([0x67, 0x6c, 0x54, 0x46]),
    [URLS.materials]: new TextEncoder().encode('{"version":1,"entries":[]}'),
    [URLS.scene]: new TextEncoder().encode('{"version":1}'),
    [URLS.image]: new Uint8Array([0x52, 0x49, 0x46, 0x46]),
  };

  const bundleClaim = (over: Partial<NonNullable<Claim['bundle']>> = {}): Claim => ({
    ...claimOf(1),
    guideUrl: null,
    maskUrl: null,
    bundle: {
      gltf: URLS.gltf,
      materials: URLS.materials,
      scene: URLS.scene,
      images: [{ path: IMG, url: URLS.image }],
      ...over,
    },
  });

  let root = '';
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ezd-3139-loop-'));
  });
  afterEach(async () => {
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  });

  function bundleSetup(claims: Array<Claim | null>, failUrl?: string, run?: Runner['run']) {
    const errors: string[] = [];
    const log: Logger = { info: () => {}, warn: () => {}, error: (m: string) => errors.push(m) };
    const queue = [...claims];
    const uploads: Uint8Array[] = [];
    const client = {
      heartbeat: vi.fn(async (body: HeartbeatBody) => {
        void body;
        return { timeoutSeconds: 120, leaseExtended: false };
      }),
      claim: vi.fn(async () => queue.shift() ?? null),
      complete: vi.fn(async () => ({ renderId: 'r' })),
      download: vi.fn(async (url: string | null) => {
        if (url === null) return null;
        // A storage refusal is a 401 too; it must not read as a refused worker key.
        if (url === failUrl) throw new WorkerHttpError(401, 'download_failed');
        return BODY[url]!;
      }),
      upload: vi.fn(async (_url: string, bytes: Uint8Array) => {
        uploads.push(bytes);
      }),
    };
    const stub = createStubRunner();
    const seen: Array<{ folder: string; files: string[] }> = [];
    const runner: Runner = {
      ...stub,
      run: async (inputs) => {
        const files = (await readdir(inputs.folder, { recursive: true, withFileTypes: true }))
          .filter((d) => d.isFile())
          .map((d) => relative(inputs.folder, join(d.parentPath, d.name)).split(sep).join('/'))
          .sort();
        seen.push({ folder: inputs.folder, files });
        return run ? run(inputs) : stub.run(inputs);
      },
    };
    const loop = createWorkerLoop({ client, runner, version: '1.0.0', log, tmpRoot: root });
    return { loop, client, uploads, seen, errors };
  }

  it('AC-EZD-3139-1 downloads the bundle into one job folder, uploads the stub image, completes, removes the folder', async () => {
    const t = bundleSetup([bundleClaim(), null]);
    void t.loop.run();
    await t.loop.idle();
    expect(t.seen).toHaveLength(1);
    expect(dirname(t.seen[0]!.folder)).toBe(root);
    expect(t.seen[0]!.files).toEqual([`images/${IMG}`, 'materials.json', 'model.glb', 'scene.json']);
    expect(t.client.download.mock.calls.map((c) => c[0]).sort()).toEqual(Object.values(URLS).sort());
    const committed = new Uint8Array(await readFile(STUB_IMAGE_URL));
    expect(t.uploads).toEqual([committed]);
    expect(t.client.complete).toHaveBeenCalledWith(claimOf(1).jobId, claimOf(1).runId);
    expect(await readdir(root)).toEqual([]);
    t.loop.stop();
  });

  it('AC-EZD-3139-1 each file lands in the folder with the downloaded bytes', async () => {
    const copies: Record<string, Uint8Array> = {};
    const t = bundleSetup([bundleClaim(), null], undefined, async (inputs) => {
      for (const [name, url] of [
        ['model.glb', URLS.gltf],
        ['materials.json', URLS.materials],
        ['scene.json', URLS.scene],
        [`images/${IMG}`, URLS.image],
      ] as const) {
        copies[url] = new Uint8Array(await readFile(join(inputs.folder, name)));
      }
      return { bytes: IMAGE, contentType: 'image/png' };
    });
    void t.loop.run();
    await t.loop.idle();
    expect(copies).toEqual(BODY);
    t.loop.stop();
  });

  for (const which of ['gltf', 'materials', 'scene', 'image'] as const) {
    it(`AC-EZD-3139-3 a failed ${which} download fails the job with a code: nothing run or uploaded, folder removed`, async () => {
      const t = bundleSetup([bundleClaim(), null], URLS[which]);
      const done = t.loop.run();
      await t.loop.idle();
      expect(t.seen).toEqual([]);
      expect(t.client.upload).not.toHaveBeenCalled();
      expect(t.client.complete).not.toHaveBeenCalled();
      expect(t.errors.some((m) => m.includes('bundle_download_failed'))).toBe(true);
      expect(await readdir(root)).toEqual([]);
      // The loop carries on: it claims again and is not stopped as for a refused key.
      expect(t.client.claim).toHaveBeenCalledTimes(2);
      t.loop.stop();
      expect(await done).toBe('stopped');
    });
  }

  it('AC-EZD-3139-3 a bundle file the server could not sign fails the job the same way', async () => {
    const t = bundleSetup([bundleClaim({ scene: null }), null]);
    void t.loop.run();
    await t.loop.idle();
    expect(t.client.upload).not.toHaveBeenCalled();
    expect(t.client.complete).not.toHaveBeenCalled();
    expect(t.errors.some((m) => m.includes('bundle_download_failed'))).toBe(true);
    expect(await readdir(root)).toEqual([]);
    t.loop.stop();
  });

  it('an image path that would leave the folder fails the job with its code and downloads nothing', async () => {
    for (const path of ['../../escape.webp', `/${IMG}`, `${T}/../../x.webp`, 'a\\b.webp']) {
      const t = bundleSetup([bundleClaim({ images: [{ path, url: URLS.image }] }), null]);
      void t.loop.run();
      await t.loop.idle();
      expect(t.client.download, path).not.toHaveBeenCalled();
      expect(t.client.upload, path).not.toHaveBeenCalled();
      expect(t.errors.some((m) => m.includes('bundle_image_path_invalid')), path).toBe(true);
      expect(await readdir(root), path).toEqual([]);
      t.loop.stop();
    }
  });

  it('AC-EZD-3139-3 a heartbeat while a bundle job runs carries its job and run ids', async () => {
    vi.useFakeTimers();
    let release: () => void = () => {};
    let started: () => void = () => {};
    const running = new Promise<void>((r) => (started = r));
    const t = bundleSetup(
      [bundleClaim(), null],
      undefined,
      () =>
        new Promise((resolve) => {
          release = () => resolve({ bytes: IMAGE, contentType: 'image/png' });
          started();
        }),
    );
    void t.loop.run();
    await running;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.client.heartbeat).toHaveBeenCalledTimes(2);
    expect(t.client.heartbeat.mock.calls[1]![0]).toMatchObject({
      jobId: claimOf(1).jobId,
      runId: claimOf(1).runId,
    });
    release();
    await t.loop.idle();
    expect(t.client.complete).toHaveBeenCalledTimes(1);
    expect(await readdir(root)).toEqual([]);
    t.loop.stop();
  });
});

describe('EZD-3143 worker loop: a failed bundle job is reported with its code', () => {
  const bundle = { gltf: 'http://storage.test/model.glb', materials: 'http://storage.test/m.json', scene: 'http://storage.test/s.json', images: [] };
  const bundleJob = (): Claim => ({ ...claimOf(1), guideUrl: null, maskUrl: null, bundle });

  let root = '';
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ezd-3143-loop-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function failSetup(
    job: Claim,
    o: {
      download?: (url: string | null) => Promise<Uint8Array | null>;
      run?: Runner['run'];
      upload?: () => Promise<void>;
      fail?: () => Promise<{ status: 'queued' | 'failed' }>;
    } = {},
  ) {
    const warnings: string[] = [];
    const log: Logger = { info: () => {}, warn: (m: string) => warnings.push(m), error: () => {} };
    const queue: Array<Claim | null> = [job, null];
    const client = {
      heartbeat: vi.fn(async () => ({ timeoutSeconds: 120, leaseExtended: false })),
      claim: vi.fn(async () => queue.shift() ?? null),
      complete: vi.fn(async () => ({ renderId: 'r' })),
      download: vi.fn(o.download ?? (async (url: string | null) => (url === null ? null : new Uint8Array([1])))),
      upload: vi.fn(o.upload ?? (async () => {})),
      fail: vi.fn(o.fail ?? (async () => ({ status: 'queued' as const }))),
    };
    const stub = createStubRunner();
    const runner: Runner = { ...stub, run: o.run ?? stub.run };
    const loop = createWorkerLoop({ client, runner, version: '1.0.0', log, tmpRoot: root });
    return { loop, client, warnings };
  }

  const ids = () => [claimOf(1).jobId, claimOf(1).runId] as const;

  it('AC-EZD-3143-1 a failed download is reported as bundle_download_failed, and the loop claims again', async () => {
    const t = failSetup(bundleJob(), {
      download: async () => {
        throw new WorkerHttpError(400, 'download_failed');
      },
    });
    void t.loop.run();
    await t.loop.idle();
    expect(t.client.fail).toHaveBeenCalledWith(...ids(), 'bundle_download_failed');
    expect(t.client.complete).not.toHaveBeenCalled();
    expect(t.client.claim).toHaveBeenCalledTimes(2);
    t.loop.stop();
  });

  it('AC-EZD-3143-1 a runner that throws is reported as runner_failed; a failed upload as upload_failed', async () => {
    const a = failSetup(bundleJob(), {
      run: async () => {
        throw new Error('blender exited 1');
      },
    });
    void a.loop.run();
    await a.loop.idle();
    expect(a.client.fail).toHaveBeenCalledWith(...ids(), 'runner_failed');
    expect(a.client.upload).not.toHaveBeenCalled();
    a.loop.stop();

    const b = failSetup(bundleJob(), {
      upload: async () => {
        throw new WorkerHttpError(500, 'upload_failed');
      },
    });
    void b.loop.run();
    await b.loop.idle();
    expect(b.client.fail).toHaveBeenCalledWith(...ids(), 'upload_failed');
    expect(b.client.complete).not.toHaveBeenCalled();
    b.loop.stop();
  });

  it('a lost claim (409) or a finished job is not reported; a report that does not go through is logged', async () => {
    const lost = failSetup(bundleJob(), {
      upload: async () => {
        throw new WorkerHttpError(409, 'worker_claim_lost');
      },
    });
    void lost.loop.run();
    await lost.loop.idle();
    expect(lost.client.fail).not.toHaveBeenCalled();
    lost.loop.stop();

    const ok = failSetup(bundleJob());
    void ok.loop.run();
    await ok.loop.idle();
    expect(ok.client.complete).toHaveBeenCalledTimes(1);
    expect(ok.client.fail).not.toHaveBeenCalled();
    ok.loop.stop();

    const down = failSetup(bundleJob(), {
      run: async () => {
        throw new Error('blender exited 1');
      },
      fail: async () => {
        throw new WorkerHttpError(500, 'db_unavailable');
      },
    });
    void down.loop.run();
    await down.loop.idle();
    expect(down.client.fail).toHaveBeenCalledTimes(1);
    expect(down.warnings.some((m) => m.includes(claimOf(1).renderId))).toBe(true);
    expect(down.client.claim).toHaveBeenCalledTimes(2);
    down.loop.stop();
  });

  it('AC-EZD-3143-2 an AI render (no bundle) is never reported: its lease runs out as before', async () => {
    const t = failSetup(claimOf(1), {
      run: async () => {
        throw new Error('runner failed');
      },
    });
    void t.loop.run();
    await t.loop.idle();
    expect(t.client.fail).not.toHaveBeenCalled();
    t.loop.stop();
  });
});
