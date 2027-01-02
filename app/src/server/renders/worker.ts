// EZD-1104a (AC-EZD-1104a-1..3; R24 #50; S15f Local render worker; 03e render_worker; 13b R14, R18;
// vault/build/assumptions/EZD-1104a.md Settled "Where the one-time token lives", "Routing without changing the job
// queue", "Worker routes and the service key", "What a worker result goes through", "Cost of a worker render").
// The local render worker's protocol, server side:
// - The worker holds its own key (32 random bytes, base64url). It reaches the database as anon through the gated
//   session client with an empty cookie jar (as the error tunnel's alertStoreClient), and only through the
//   render_worker_* definer functions, which check the key's sha-256. It never holds the secret key.
// - The secret key is used here for three things only, each for the claimed render's own folder
//   renders/<tenant>/<project>/<render>/: signing the guide and mask downloads, signing the one upload of the
//   result (worker-<run>.png, new per claim, so a worker whose claim was retaken cannot touch the cloud's files),
//   and the completion (EZD-1101 completeRender: 1600 px and 400 px copies, needs review; then job_complete).
//   docs/architecture.md records the exception.
// - EZD-3139 (2.5D build spec "Rendering pipeline > Flow of one render" step 4, "Render worker"; AC-EZD-3139-1..4):
//   a bundle render's claim carries, in place of the guide and mask, signed downloads of its three bundle files
//   (bundle/model.glb, materials.json, scene.json, paths built from the claimed row's own ids, never from the inputs)
//   and one per distinct image the materials file names, each only when it is a selection image of the claimed
//   render's own company (media/<tenant>/<project>/selections/... or media/<tenant>/tenant/selections/...). The
//   secret key reads that materials file, so a name outside those folders (another company's, another project's, a
//   `..`) is never signed. The key, heartbeat, claim and completion protocol is unchanged.
// - EZD-3143 (flow step 6 "A failure retries once, then shows Failed with the error"; AC-EZD-3143-1..3): a bundle
//   render's job has two tries. The worker reports a failed claim with one of WORKER_FAIL_CODES through
//   render_worker_fail (key and claim checked as for completion); a claim whose lease runs out counts as a failure with
//   lease_expired. The first failure puts the render back in the queue, the second fails it with the code.
import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RenderTier, WorkerSummary } from '../../lib/render-settings/models';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { createJobsDbClient } from '../jobs/db';
import { createJobQueue } from '../jobs/queue';
import { completeRender, type RenderDone } from './complete';
import { bundleFiles, RENDERS_BUCKET, renderFiles } from './paths';

type Client = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

/** The worker routes' database client: anon through the API gate, never a session, never the secret key. */
export function workerDbClient(): Client {
  return createSessionClient(SIGNED_OUT_JAR);
}

/** 32 random bytes, base64url (43 characters): a one-time token or a worker key. */
export function newWorkerSecret(): string {
  return randomBytes(32).toString('base64url');
}

const SECRET = /^[A-Za-z0-9_-]{43}$/;

export function isWorkerSecret(value: unknown): value is string {
  return typeof value === 'string' && SECRET.test(value);
}

/** Lower-case hex sha-256: what the database stores for a token or a key. */
export function hashWorkerSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/** The worker key from `Authorization: Bearer <key>`, or null. */
export function bearerKey(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (header === null) return null;
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header.trim());
  return m ? m[1]! : null;
}

export type WorkerFailure =
  'worker_key_invalid' | 'worker_token_invalid' | 'worker_claim_lost' | 'invalid_input';

export class WorkerError extends Error {
  constructor(readonly code: WorkerFailure) {
    super(code);
  }
}

function mapError(error: { code?: string; message?: string }): never {
  if (error.message === 'worker_key_invalid') throw new WorkerError('worker_key_invalid');
  if (error.message === 'worker_token_invalid') throw new WorkerError('worker_token_invalid');
  if (error.message === 'worker_claim_lost') throw new WorkerError('worker_claim_lost');
  if (error.code === '22023' || error.code === '23514' || error.code === '22P02') {
    throw new WorkerError('invalid_input');
  }
  throw Object.assign(new Error('worker_db_failed'), { cause: error });
}

// The stub runner never takes production renders (Settled "A stub runner must never take production renders").
export function workerRoutable(runner: string | null, production: boolean): boolean {
  return !(production && runner === 'stub');
}

export async function exchangeWorkerToken(
  db: Client,
  token: string,
  name: string,
): Promise<{ key: string; workerId: string; company: string }> {
  const key = newWorkerSecret();
  const { data, error } = await db.rpc('render_worker_exchange', {
    p_token_hash: hashWorkerSecret(token),
    p_key_hash: hashWorkerSecret(key),
    p_name: name,
  });
  if (error) mapError(error);
  const row = data?.[0];
  if (!row) throw new Error('worker_db_failed');
  return { key, workerId: row.worker_id, company: row.company };
}

export type Heartbeat = {
  gpuLabel: string | null;
  gpuMemoryGb: number | null;
  workerVersion: string | null;
  runner: string | null;
  tiers: RenderTier[];
  jobId?: string | null;
  runId?: string | null;
};

export async function workerHeartbeat(
  db: Client,
  key: string,
  hb: Heartbeat,
  production: boolean,
): Promise<{ timeoutSeconds: number; leaseExtended: boolean }> {
  const args = {
    p_key_hash: hashWorkerSecret(key),
    p_gpu_label: hb.gpuLabel,
    p_gpu_memory_gb: hb.gpuMemoryGb,
    p_worker_version: hb.workerVersion,
    p_runner: hb.runner,
    p_tiers: hb.tiers,
    p_routable: workerRoutable(hb.runner, production),
    p_job: hb.jobId ?? null,
    p_run: hb.runId ?? null,
  } as unknown as Database['public']['Functions']['render_worker_heartbeat']['Args'];
  const { data, error } = await db.rpc('render_worker_heartbeat', args);
  if (error) mapError(error);
  const row = data?.[0];
  if (!row) throw new Error('worker_db_failed');
  return { timeoutSeconds: row.timeout_seconds, leaseExtended: row.lease_extended };
}

export type WorkerClaim = {
  jobId: string;
  runId: string;
  projectId: string;
  renderId: string;
  tier: RenderTier;
  style: string | null;
  instructions: string | null;
  inputs: unknown;
  leaseSeconds: number;
  /** Signed downloads of the render's guide image and mask, when they exist (null on a bundle render). */
  guideUrl: string | null;
  maskUrl: string | null;
  /** A bundle render's signed downloads (EZD-3139); null on any other render. A file that cannot be signed is null. */
  bundle: WorkerBundle | null;
  /** The one upload of the result: a PNG at this signed URL (PUT, Storage's signed-upload form). */
  upload: { path: string; url: string; token: string };
};

export type WorkerBundle = {
  gltf: string | null;
  materials: string | null;
  scene: string | null;
  /** One per distinct selection image the materials file names: its stored media path and a signed download. */
  images: Array<{ path: string; url: string }>;
};

const uploadName = (runId: string) => `worker-${runId}.png`;

/** How long a claim's signed downloads last, in seconds. */
export const WORKER_LINK_SECONDS = 900;

const MEDIA_BUCKET = 'media';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const SAFE_REST = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

/**
 * Whether `path` is a selection image of the claimed render's company: under its project's or its company's
 * selections folder (company-selections.ts), plain segments only (no `..`, no leading slash, no backslash).
 */
export function claimImageAllowed(path: string, tenantId: string, projectId: string): boolean {
  if (typeof path !== 'string' || path.length > 1024 || path.includes('..')) return false;
  const m = new RegExp(`^(${UUID})/(${UUID}|tenant)/selections/(${UUID})/(.+)$`).exec(path);
  if (!m) return false;
  if (m[1] !== tenantId.toLowerCase()) return false;
  if (m[2] !== 'tenant' && m[2] !== projectId.toLowerCase()) return false;
  return SAFE_REST.test(m[4]!);
}

/** The distinct image paths a materials file names (image, tile and slab entries), in file order. */
export function materialsImagePaths(text: string): string[] {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return [];
  }
  const entries = (file as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(entries)) return [];
  const out = new Set<string>();
  for (const e of entries) {
    const m = (e as { material?: unknown } | null)?.material;
    if (m === null || typeof m !== 'object') continue;
    const { type, imagePath } = m as { type?: unknown; imagePath?: unknown };
    if ((type === 'image' || type === 'tile' || type === 'slab') && typeof imagePath === 'string') {
      out.add(imagePath);
    }
  }
  return [...out];
}

function isBundleRender(inputs: unknown): boolean {
  return (
    inputs !== null && typeof inputs === 'object' && (inputs as { renderKind?: unknown }).renderKind === 'bundle'
  );
}

async function claimBundle(
  secret: Client,
  r: { tenantId: string; projectId: string; renderId: string },
): Promise<WorkerBundle> {
  const files = bundleFiles(r);
  const [gltf, materials, scene, text] = await Promise.all([
    signedOrNull(secret, files.gltf),
    signedOrNull(secret, files.materials),
    signedOrNull(secret, files.scene),
    secret.storage
      .from(RENDERS_BUCKET)
      .download(files.materials)
      .then(async (d) => (d.error || !d.data ? null : await d.data.text())),
  ]);
  // An unreadable materials file signs no images; the worker still downloads materials.json itself.
  const paths = text === null ? [] : materialsImagePaths(text).filter((p) => claimImageAllowed(p, r.tenantId, r.projectId));
  const images = await Promise.all(
    paths.map(async (path) => {
      const { data, error } = await secret.storage.from(MEDIA_BUCKET).createSignedUrl(path, WORKER_LINK_SECONDS);
      return error || !data ? null : { path, url: data.signedUrl };
    }),
  );
  return { gltf, materials, scene, images: images.filter((i) => i !== null) };
}

async function signedOrNull(secret: Client, path: string): Promise<string | null> {
  const { data, error } = await secret.storage.from(RENDERS_BUCKET).createSignedUrl(path, WORKER_LINK_SECONDS);
  return error || !data ? null : data.signedUrl;
}

/** The worker's next render, or null when there is none for it. */
export async function claimWorkerJob(
  db: Client,
  key: string,
  secretClient: () => Client = createJobsDbClient,
): Promise<WorkerClaim | null> {
  const { data, error } = await db.rpc('render_worker_claim', {
    p_key_hash: hashWorkerSecret(key),
  });
  if (error) mapError(error);
  const row = data?.[0];
  if (!row) return null;
  const secret = secretClient();
  const files = renderFiles(
    { tenantId: row.tenant_id, projectId: row.project_id, renderId: row.render_id },
    'image/png',
  );
  const dir = `${row.tenant_id}/${row.project_id}/${row.render_id}`;
  const path = `${dir}/${uploadName(row.run_id)}`;
  const ref = { tenantId: row.tenant_id, projectId: row.project_id, renderId: row.render_id };
  const isBundle = isBundleRender(row.inputs);
  const [guideUrl, maskUrl, bundle, upload] = await Promise.all([
    isBundle ? Promise.resolve(null) : signedOrNull(secret, files.guide),
    !isBundle && row.mask ? signedOrNull(secret, row.mask) : Promise.resolve(null),
    isBundle ? claimBundle(secret, ref) : Promise.resolve(null),
    secret.storage.from(RENDERS_BUCKET).createSignedUploadUrl(path),
  ]);
  if (upload.error || !upload.data) throw new Error('storage_unavailable');
  return {
    jobId: row.job_id,
    runId: row.run_id,
    projectId: row.project_id,
    renderId: row.render_id,
    tier: row.tier as RenderTier,
    style: row.style,
    instructions: row.instructions,
    inputs: row.inputs,
    leaseSeconds: row.lease_seconds,
    guideUrl,
    maskUrl,
    bundle,
    upload: { path, url: upload.data.signedUrl, token: upload.data.token },
  };
}

/**
 * The worker's result: the claim is checked (key, job, run, still running) before anything is read or written, then
 * the same completion as the cloud job with ran_on 'worker' ($0.00, no allowance), then the job is done.
 */
export async function completeWorkerJob(
  db: Client,
  key: string,
  claim: { jobId: string; runId: string },
  secretClient: () => Client = createJobsDbClient,
): Promise<RenderDone> {
  const { data, error } = await db.rpc('render_worker_complete', {
    p_key_hash: hashWorkerSecret(key),
    p_job: claim.jobId,
    p_run: claim.runId,
  });
  if (error) mapError(error);
  const row = data?.[0];
  if (!row) throw new WorkerError('worker_claim_lost');
  const secret = secretClient();
  const path = `${row.tenant_id}/${row.project_id}/${row.render_id}/${uploadName(claim.runId)}`;
  const read = await secret.storage.from(RENDERS_BUCKET).download(path);
  if (read.error || !read.data) throw new WorkerError('invalid_input');
  const bytes = new Uint8Array(await read.data.arrayBuffer());
  const ref = {
    tenantId: row.tenant_id,
    projectId: row.project_id,
    renderId: row.render_id,
    jobId: claim.jobId,
  };
  const done = await completeRender(
    secret,
    ref,
    { bytes, contentType: 'image/png', costUsd: 0 },
    { ranOn: 'worker' },
  );
  const finished = await createJobQueue(secret).complete(claim.jobId, claim.runId, done);
  if (!finished) throw new WorkerError('worker_claim_lost');
  await secret.storage.from(RENDERS_BUCKET).remove([path]);
  return done;
}

/** The codes a worker may report for a failed bundle claim (render_worker_fail checks the same list). */
export const WORKER_FAIL_CODES = [
  'bundle_download_failed',
  'bundle_image_path_invalid',
  'runner_failed',
  'upload_failed',
] as const;

export type WorkerFailCode = (typeof WORKER_FAIL_CODES)[number];

/**
 * The worker's claim of a bundle render failed: 'queued' when the one retry is left (the render reads Queued again),
 * 'failed' when it was the second failure (the render reads Failed with this code). Nothing is charged either way.
 */
export async function failWorkerJob(
  db: Client,
  key: string,
  claim: { jobId: string; runId: string; code: WorkerFailCode },
): Promise<'queued' | 'failed'> {
  const { data, error } = await db.rpc('render_worker_fail', {
    p_key_hash: hashWorkerSecret(key),
    p_job: claim.jobId,
    p_run: claim.runId,
    p_code: claim.code,
  });
  if (error) mapError(error);
  if (data !== 'queued' && data !== 'failed') throw new Error('worker_db_failed');
  return data;
}

// ---- Settings > Render models (members, settings_render_models) ----

export async function loadWorkerSummary(client: Client): Promise<WorkerSummary> {
  const { data, error } = await client.rpc('render_worker_summary');
  if (error) throw error;
  const raw = data as unknown as WorkerSummary & {
    worker: (WorkerSummary['worker'] & { gpuMemoryGb: unknown }) | null;
    cloudUsd?: unknown;
  };
  return {
    worker:
      raw.worker === null
        ? null
        : {
            ...raw.worker,
            gpuMemoryGb: raw.worker.gpuMemoryGb === null ? null : Number(raw.worker.gpuMemoryGb),
            tiers: raw.worker.tiers ?? [],
          },
    company: String(raw.company ?? ''),
    localFirst: raw.localFirst,
    timeoutMinutes: Number(raw.timeoutMinutes),
    lastJob: raw.lastJob ?? null,
    queue: Number(raw.queue),
    localJobs: Number(raw.localJobs),
    periodRenders: Number(raw.periodRenders),
    cloudRuns: Number(raw.cloudRuns),
    ...(raw.cloudUsd === undefined
      ? {}
      : { cloudUsd: Math.round(Number(raw.cloudUsd) * 100) / 100 }),
  };
}

/**
 * The Render screen's note: Use local worker first is on and the connected worker is offline (any member; a yes or no
 * only). A failed read answers false, so the note is simply not shown.
 */
export async function loadWorkerOffline(client: Client): Promise<boolean> {
  try {
    const { data, error } = await client.rpc('render_worker_offline');
    return !error && data === true;
  } catch {
    return false;
  }
}

/**
 * EZD-3144: the Render screen's waiting note: the project has a Queued bundle render and the company has no worker
 * online, so it waits for one (any member who can see the project; a yes or no only). A failed read answers false.
 */
export async function loadWorkerWaiting(client: Client, projectId: string): Promise<boolean> {
  try {
    const { data, error } = await client.rpc('render_worker_waiting', { p_project: projectId });
    return !error && data === true;
  } catch {
    return false;
  }
}

/** Connect worker: a new one-time token, shown once; the current worker is disconnected at once. */
export async function connectWorker(
  client: Client,
): Promise<
  | { ok: true; token: string; expiresAt: string; revoked: boolean }
  | { ok: false; code: 'permission_denied' }
> {
  const token = newWorkerSecret();
  const { data, error } = await client.rpc('render_worker_connect', {
    p_token_hash: hashWorkerSecret(token),
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    throw error;
  }
  const row = data?.[0];
  if (!row) throw new Error('worker_db_failed');
  return { ok: true, token, expiresAt: row.expires_at, revoked: row.revoked };
}

/**
 * EZD-2240 (AC-EZD-2240-1, -4): Revoke. The company's current worker is revoked at once and unused connect tokens stop
 * working (public.render_worker_revoke, settings_render_models, the caller's own company only).
 */
export async function revokeWorker(
  client: Client,
): Promise<{ ok: true; revoked: boolean } | { ok: false; code: 'permission_denied' }> {
  const { data, error } = await client.rpc('render_worker_revoke');
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    throw error;
  }
  return { ok: true, revoked: data === true };
}

export async function setLocalFirst(
  client: Client,
  on: boolean,
): Promise<{ ok: true } | { ok: false; code: 'permission_denied' }> {
  const { error } = await client.rpc('set_render_local_first', { p_on: on });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    throw error;
  }
  return { ok: true };
}

// ---- The worker routes' answers ----

export const WORKER_HEADERS = { 'Cache-Control': 'no-store' } as const;

export const workerFail = (status: number, code: string, messageKey: string) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers: WORKER_HEADERS });

const FAILURE: Record<WorkerFailure, [number, string]> = {
  worker_key_invalid: [401, 'error.not_authorized'],
  worker_token_invalid: [401, 'error.not_authorized'],
  worker_claim_lost: [409, 'error.job_not_found'],
  invalid_input: [400, 'error.invalid_input'],
};

/**
 * Runs one worker route: no key (or a revoked one) is 401 before anything else; a WorkerError maps to its answer;
 * any other failure is reported (code only) and answers 500 db_unavailable.
 */
export async function workerRoute(
  request: Request,
  route: string,
  run: (key: string, body: unknown) => Promise<Response>,
): Promise<Response> {
  const key = bearerKey(request);
  if (key === null) return workerFail(401, 'worker_key_invalid', 'error.not_authorized');
  try {
    let body: unknown = {};
    const text = await request.text();
    if (text.trim() !== '') {
      try {
        body = JSON.parse(text);
      } catch {
        return workerFail(400, 'invalid_input', 'error.invalid_input');
      }
    }
    return await run(key, body);
  } catch (e) {
    return workerCaught(e, route);
  }
}

export async function workerCaught(e: unknown, route: string): Promise<Response> {
  if (e instanceof WorkerError) {
    const [status, messageKey] = FAILURE[e.code];
    return workerFail(status, e.code, messageKey);
  }
  const { reportRouteFailure } = await import('../errors/route-failure');
  await reportRouteFailure(e, route);
  return workerFail(500, 'db_unavailable', 'error.db_unavailable');
}
