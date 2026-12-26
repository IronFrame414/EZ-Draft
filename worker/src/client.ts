// EZD-1104b: the worker's side of the EZD-1104a protocol (app/src/app/api/worker/*). Every call but exchange
// carries `Authorization: Bearer <key>`. Node 22's own fetch; injectable for tests.
import type { RenderTier } from './runner.ts';

export type Fetch = typeof fetch;

export class WorkerHttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`worker_http_${status}_${code}`);
    this.status = status;
    this.code = code;
  }
}

/** EZD-3143: the codes the fail route takes (app/src/server/renders/worker.ts WORKER_FAIL_CODES). */
export type WorkerFailCode = 'bundle_download_failed' | 'bundle_image_path_invalid' | 'runner_failed' | 'upload_failed';

export type HeartbeatBody = {
  gpuLabel: string | null;
  gpuMemoryGb: number | null;
  workerVersion: string;
  runner: string;
  tiers: RenderTier[];
  jobId?: string;
  runId?: string;
};

export type Claim = {
  jobId: string;
  runId: string;
  projectId: string;
  renderId: string;
  tier: RenderTier;
  style: string | null;
  instructions: string | null;
  leaseSeconds: number;
  guideUrl: string | null;
  maskUrl: string | null;
  /** EZD-3139: a bundle render's signed downloads; null (or absent from an older app) on any other render. */
  bundle?: ClaimBundle | null;
  upload: { path: string; url: string; token: string };
};

export type ClaimBundle = {
  gltf: string | null;
  materials: string | null;
  scene: string | null;
  images: Array<{ path: string; url: string }>;
};

async function errorOf(res: Response): Promise<WorkerHttpError> {
  let code = 'unknown';
  try {
    const body = (await res.json()) as { error?: { code?: unknown } };
    if (typeof body?.error?.code === 'string') code = body.error.code;
  } catch {
    // Not JSON: the status alone.
  }
  return new WorkerHttpError(res.status, code);
}

export type WorkerClient = ReturnType<typeof createWorkerClient>;

export function createWorkerClient(opts: { url: string; key?: string; fetch?: Fetch }) {
  const f = opts.fetch ?? fetch;
  const auth = (): Record<string, string> =>
    opts.key ? { authorization: `Bearer ${opts.key}` } : {};

  const post = async (route: string, body: unknown): Promise<unknown> => {
    const res = await f(`${opts.url}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...auth() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await errorOf(res);
    return res.json();
  };

  return {
    /** Trades the one-time token for the worker's own key. */
    async exchange(token: string, name: string): Promise<{ key: string; workerId: string }> {
      const r = (await post('/api/worker/exchange', { token, name })) as {
        key: string;
        workerId: string;
      };
      return { key: r.key, workerId: r.workerId };
    },
    async heartbeat(body: HeartbeatBody): Promise<{ timeoutSeconds: number; leaseExtended: boolean }> {
      return (await post('/api/worker/heartbeat', body)) as {
        timeoutSeconds: number;
        leaseExtended: boolean;
      };
    },
    async claim(): Promise<Claim | null> {
      const r = (await post('/api/worker/claim', {})) as { job: Claim | null };
      return r.job ?? null;
    },
    async complete(jobId: string, runId: string): Promise<{ renderId: string }> {
      return (await post('/api/worker/complete', { jobId, runId })) as { renderId: string };
    },
    /**
     * EZD-3143: the claim of a bundle render failed with this code. 'queued' when the server puts it back for one more
     * try, 'failed' when the render now reads Failed.
     */
    async fail(jobId: string, runId: string, code: WorkerFailCode): Promise<{ status: 'queued' | 'failed' }> {
      return (await post('/api/worker/fail', { jobId, runId, code })) as { status: 'queued' | 'failed' };
    },
    /** A signed download (guide, mask, a bundle file or image); null when the link is absent. */
    async download(url: string | null): Promise<Uint8Array | null> {
      if (url === null) return null;
      const res = await f(url);
      if (!res.ok) throw new WorkerHttpError(res.status, 'download_failed');
      return new Uint8Array(await res.arrayBuffer());
    },
    /** The claim's one signed upload (Storage's signed-upload URL, PUT). */
    async upload(url: string, bytes: Uint8Array, contentType: string): Promise<void> {
      const res = await f(url, {
        method: 'PUT',
        headers: { 'content-type': contentType, 'x-upsert': 'false' },
        body: bytes,
      });
      if (!res.ok) throw new WorkerHttpError(res.status, 'upload_failed');
    },
  };
}
