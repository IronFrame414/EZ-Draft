// EZD-3139 Worker takes a bundle job (AC-EZD-3139-1 "A claim of a bundle render answers download links for the three
// bundle files and one per image in the materials file, all under the claimed render's own company", AC-EZD-3139-2 "A
// worker key of company A cannot claim, download or complete a render of company B, and a revoked key is refused at
// claim and at heartbeat", AC-EZD-3139-3 the server side of a failed download and the heartbeat, AC-EZD-3139-4 "The worker never receives the secret key or any link outside the claimed
// render's folder and its selection images"). The worker routes are called as the worker program calls them
// (Authorization: Bearer <key>); every link the claim answers is fetched as the worker would.
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
  type Session,
} from '../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import { POST as claimRoute } from '../../app/api/worker/claim/route';
import { POST as completeRoute } from '../../app/api/worker/complete/route';
import { POST as exchangeRoute } from '../../app/api/worker/exchange/route';
import { POST as heartbeatRoute } from '../../app/api/worker/heartbeat/route';
import type { Database } from '../db/database.types';
import { bundleFiles } from './paths';
import { queueRender, requestRenders, setRenderBundle } from './renders';
import { connectWorker, type WorkerClaim } from './worker';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const BASE = 'http://localhost:3000';
const enc = (v: unknown) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));
const uuid = () => crypto.randomUUID();

const post = (path: string, body: unknown, key?: string) =>
  new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body),
  });

const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
const SCENE =
  '{"version":1,"lights":[],"camera":{"position":[0,1.5,0],"target":[1,1.2,-1],"fov":50},"output":{"width":1920,"height":1440}}';

/** The bucket and object path of a Storage signed link (download or upload). */
function signedObject(url: string): { bucket: string; path: string } {
  const m = /\/storage\/v1\/object\/(?:upload\/)?sign\/([^/]+)\/(.+)$/.exec(new URL(url).pathname);
  if (!m) throw new Error(`not a signed link: ${url}`);
  return { bucket: m[1]!, path: decodeURIComponent(m[2]!) };
}

/** Every string in `v` that is a link. */
function linksIn(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') {
    if (/^https?:\/\//.test(v)) out.push(v);
  } else if (Array.isArray(v)) v.forEach((x) => linksIn(x, out));
  else if (v !== null && typeof v === 'object') Object.values(v).forEach((x) => linksIn(x, out));
  return out;
}

async function png(width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: { r: 90, g: 120, b: 150 } } })
      .png()
      .toBuffer(),
  );
}

type Company = { t: string; p: string; s: Session; key: string };

describe('EZD-3139 a worker takes a bundle job', () => {
  let release: (() => Promise<void>) | null = null;
  let A: Company;
  let B: Company;
  let pA2 = '';
  const media: string[] = [];
  const IMAGE_BYTES = new Map<string, Uint8Array>();

  // Selection images in media: A's project, A's company folder, A's other project, B's project.
  let imgA = '';
  let imgCompany = '';
  let imgOtherProject = '';
  let imgB = '';

  async function putMedia(path: string, bytes: Uint8Array) {
    const up = await adminDb().storage.from('media').upload(path, bytes, { contentType: 'image/webp' });
    if (up.error) throw up.error;
    media.push(path);
    IMAGE_BYTES.set(path, bytes);
  }

  async function company(): Promise<Company> {
    const t = await createTenant();
    const [p] = await createProjects(t, 1);
    const m = await createMember({ tenantId: t, scope: 'all' });
    await setPermissions(t, m.membershipId, ['view_projects', 'run_standard_renders', 'settings_render_models']);
    const s = await signIn(m.email);
    return { t, p: p!, s, key: await exchange(s) };
  }

  // Settings > Render models > Connect worker, then the worker trades the token for its key.
  async function exchange(s: Session): Promise<string> {
    const connected = await connectWorker(db(s));
    if (!connected.ok) throw new Error(connected.code);
    const res = await exchangeRoute(
      post('/api/worker/exchange', { token: connected.token, name: 'Office workstation' }),
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { key: string }).key;
  }

  const heartbeat = (key: string, extra: Record<string, unknown> = {}) =>
    heartbeatRoute(
      post(
        '/api/worker/heartbeat',
        { gpuLabel: null, gpuMemoryGb: null, workerVersion: '1.0.0', runner: 'stub', tiers: ['standard'], ...extra },
        key,
      ),
    );

  const claimRaw = (key: string) => claimRoute(post('/api/worker/claim', {}, key));
  const claim = async (key: string): Promise<{ job: WorkerClaim | null; text: string }> => {
    const res = await claimRaw(key);
    expect(res.status).toBe(200);
    const text = await res.text();
    return { job: (JSON.parse(text) as { job: WorkerClaim | null }).job, text };
  };

  // A bundle render as the Render view makes it (EZD-3137, EZD-3138): the row, its three files through the server's
  // signed uploads, set_render_bundle, then the job.
  async function queueBundle(c: Company, materials: unknown) {
    const made = await requestRenders(
      db(c.s),
      { projectId: c.p, tier: 'standard', style: 'Golden', inputs: {}, queue: false },
      1,
    );
    if (!made.ok) throw new Error(made.code);
    const renderId = made.renders[0]!.renderId;
    const files = bundleFiles({ tenantId: c.t, projectId: c.p, renderId });
    const bucket = (c.s.serverDb as unknown as SupabaseClient<Database>).storage.from('renders');
    for (const [p, bytes, type] of [
      [files.gltf, GLB, 'model/gltf-binary'],
      [files.materials, enc(materials), 'application/json'],
      [files.scene, enc(SCENE), 'application/json'],
    ] as const) {
      const signed = await bucket.createSignedUploadUrl(p);
      expect(signed.error, p).toBeNull();
      const up = await bucket.uploadToSignedUrl(p, signed.data!.token, new Blob([bytes as BlobPart], { type }), {
        contentType: type,
      });
      expect(up.error, p).toBeNull();
    }
    expect((await setRenderBundle(db(c.s), renderId, 'final')).ok).toBe(true);
    const q = await queueRender(db(c.s), renderId);
    if (!q.ok) throw new Error(q.code);
    return { renderId, jobId: q.jobId, files };
  }

  const entry = (material: unknown) => ({
    objectId: uuid(),
    slot: 'floor',
    partId: null,
    selectionId: uuid(),
    zone: null,
    material,
  });

  beforeAll(async () => {
    release = await holdJobQueueShared();
    await waitForStorageReady({ withinMs: 5000 });
    A = await company();
    B = await company();
    [pA2] = await createProjects(A.t, 1);
    imgA = `${A.t}/${A.p}/selections/${uuid()}/${uuid()}.webp`;
    imgCompany = `${A.t}/tenant/selections/${uuid()}/${uuid()}.webp`;
    imgOtherProject = `${A.t}/${pA2}/selections/${uuid()}/${uuid()}.webp`;
    imgB = `${B.t}/${B.p}/selections/${uuid()}/${uuid()}.webp`;
    await putMedia(imgA, new Uint8Array([0x52, 0x49, 0x46, 0x46, 1]));
    await putMedia(imgCompany, new Uint8Array([0x52, 0x49, 0x46, 0x46, 2]));
    await putMedia(imgOtherProject, new Uint8Array([0x52, 0x49, 0x46, 0x46, 3]));
    await putMedia(imgB, new Uint8Array([0x52, 0x49, 0x46, 0x46, 4]));
    for (const c of [A, B]) expect((await heartbeat(c.key)).status).toBe(200);
  }, 120000);

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects
        where bucket_id = 'renders' and (name like ${A.t + '/%'} or name like ${B.t + '/%'})`;
      if (rows.length > 0) await adminDb().storage.from('renders').remove(rows.map((r) => r.name));
      if (media.length > 0) await adminDb().storage.from('media').remove(media);
      await harnessSql()`delete from public.job where tenant_id = any(${[A.t, B.t]}::uuid[])`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-3139-1, -4 the claim carries the three bundle files and one link per selection image, nothing else', async () => {
    const r = await queueBundle(A, {
      version: 1,
      entries: [
        entry({ type: 'image', imagePath: imgA, width: 24, height: 24 }),
        // The same image again: one link.
        entry({ type: 'tile', imagePath: imgA, width: 12, length: 24, pattern: 'offset', groutWidth: 0.125, groutColor: '#ffffff' }),
        entry({ type: 'slab', imagePath: imgCompany, width: 126, height: 63, vein: 'vertical', placement: { x: 0, y: 0 } }),
        entry({ type: 'color', hex: '#aabbcc', sheen: null }),
        entry('neutral'),
        // Names the claim must never sign: company B's image, A's other project, a climb out, a render file.
        entry({ type: 'image', imagePath: imgB, width: 24, height: 24 }),
        entry({ type: 'image', imagePath: imgOtherProject, width: 24, height: 24 }),
        entry({ type: 'image', imagePath: `${A.t}/${A.p}/selections/${uuid()}/../../../../${imgB}`, width: 24, height: 24 }),
        entry({ type: 'image', imagePath: `${A.t}/${A.p}/${uuid()}/full.png`, width: 24, height: 24 }),
      ],
    });

    const { job, text } = await claim(A.key);
    expect(job).toMatchObject({ jobId: r.jobId, renderId: r.renderId, projectId: A.p, tier: 'standard' });
    // In place of the guide and mask.
    expect(job!.guideUrl).toBeNull();
    expect(job!.maskUrl).toBeNull();
    const b = job!.bundle!;
    expect(signedObject(b.gltf!)).toEqual({ bucket: 'renders', path: r.files.gltf });
    expect(signedObject(b.materials!)).toEqual({ bucket: 'renders', path: r.files.materials });
    expect(signedObject(b.scene!)).toEqual({ bucket: 'renders', path: r.files.scene });
    expect(b.images.map((i) => i.path)).toEqual([imgA, imgCompany]);
    for (const i of b.images) expect(signedObject(i.url)).toEqual({ bucket: 'media', path: i.path });

    // Each link downloads its own file, as the worker fetches it.
    const got = async (u: string) => {
      const res = await fetch(u);
      expect(res.status, u).toBe(200);
      return new Uint8Array(await res.arrayBuffer());
    };
    expect(await got(b.gltf!)).toEqual(GLB);
    expect(new TextDecoder().decode(await got(b.scene!))).toBe(SCENE);
    for (const i of b.images) expect(await got(i.url)).toEqual(IMAGE_BYTES.get(i.path));

    // AC-4: every link in the answer is in the claimed render's folder or is one of its selection images.
    const dir = `${A.t}/${A.p}/${r.renderId}/`;
    const links = linksIn(JSON.parse(text));
    expect(links).toHaveLength(3 + 2 + 1);
    for (const u of links) {
      const o = signedObject(u);
      const inFolder = o.bucket === 'renders' && o.path.startsWith(dir) && !o.path.includes('..');
      const image = o.bucket === 'media' && (o.path === imgA || o.path === imgCompany);
      expect(inFolder || image, u).toBe(true);
    }
    expect(text).not.toContain(imgB);
    expect(text).not.toContain(imgOtherProject);
    expect(text).not.toContain(B.t);
    // Nor the secret key.
    const secret = process.env.SUPABASE_SECRET_KEY;
    expect(secret).toBeTruthy();
    expect(text).not.toContain(secret!);

    // The result upload and the completion are unchanged: the 1600 px and 400 px copies are made.
    const up = await adminDb()
      .storage.from('renders')
      .uploadToSignedUrl(job!.upload.path, job!.upload.token, await png(2000, 1000), { contentType: 'image/png' });
    expect(up.error).toBeNull();
    const done = await completeRoute(post('/api/worker/complete', { jobId: job!.jobId, runId: job!.runId }, A.key));
    expect(done.status).toBe(200);
    const [row] = await harnessSql()<{ status: string; ran_on: string }[]>`
      select status, ran_on from public.render where id = ${r.renderId}::uuid`;
    expect(row).toEqual({ status: 'needs_review', ran_on: 'worker' });
    const left = await harnessSql()<{ name: string }[]>`
      select name from storage.objects where bucket_id = 'renders' and name like ${dir + '%'}
        and name not like ${dir + 'bundle/%'} order by name`;
    expect(left.map((o) => o.name)).toEqual([`${dir}1600.jpg`, `${dir}400.jpg`, `${dir}full.png`]);
  });

  // AC-EZD-3139-3 "A failed download of any bundle file fails the job with a code and uploads nothing, and the heartbeat
  // still carries the job and run ids while a job runs": the server's half. A bundle file that cannot be signed comes
  // back as a null link and one gone after the claim fails its download, while a heartbeat with the job and run ids
  // still extends the claim's lease and nothing is uploaded. The worker's half (the loop fails the job with
  // `bundle_download_failed`, runs and uploads nothing, removes the folder) is worker/src/loop.test.ts.
  it('AC-EZD-3139-3 a bundle file that fails to download gets nothing uploaded; the heartbeat with job and run ids keeps the lease', async () => {
    const r = await queueBundle(A, { version: 1, entries: [entry({ type: 'image', imagePath: imgA, width: 24, height: 24 })] });
    // scene.json is gone before the claim: its link is null.
    expect((await adminDb().storage.from('renders').remove([r.files.scene])).error).toBeNull();
    const { job } = await claim(A.key);
    expect(job).toMatchObject({ jobId: r.jobId, renderId: r.renderId });
    expect(job!.bundle!.scene).toBeNull();
    expect(job!.bundle!.gltf).not.toBeNull();
    // model.glb is gone after the claim: its signed download fails.
    expect((await adminDb().storage.from('renders').remove([r.files.gltf])).error).toBeNull();
    expect((await fetch(job!.bundle!.gltf!)).ok).toBe(false);
    // While the job runs the heartbeat carries its job and run ids and extends the lease.
    const hb = await heartbeat(A.key, { jobId: job!.jobId, runId: job!.runId });
    expect(hb.status).toBe(200);
    expect(((await hb.json()) as { leaseExtended: boolean }).leaseExtended).toBe(true);
    // Nothing uploaded, nothing completed.
    const [obj] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from storage.objects where bucket_id = 'renders' and name = ${job!.upload.path}`;
    expect(obj!.n).toBe(0);
    const [row] = await harnessSql()<{ status: string }[]>`
      select status from public.render where id = ${r.renderId}::uuid`;
    expect(row!.status).toBe('running');
  });

  it("AC-EZD-3139-2 company A's worker key cannot claim, download or complete company B's render", async () => {
    const r = await queueBundle(B, { version: 1, entries: [entry({ type: 'image', imagePath: imgB, width: 24, height: 24 })] });
    // A has nothing queued: B's render is not A's to claim.
    expect((await claim(A.key)).job).toBeNull();
    // B's own worker takes it; its links are B's.
    const { job } = await claim(B.key);
    expect(job).toMatchObject({ jobId: r.jobId, renderId: r.renderId });
    expect(job!.bundle!.images.map((i) => i.path)).toEqual([imgB]);
    // A's key with B's job and run: no lease extended, no completion, and the render is untouched.
    const hb = await heartbeat(A.key, { jobId: job!.jobId, runId: job!.runId });
    expect(hb.status).toBe(200);
    expect(((await hb.json()) as { leaseExtended: boolean }).leaseExtended).toBe(false);
    const up = await adminDb()
      .storage.from('renders')
      .uploadToSignedUrl(job!.upload.path, job!.upload.token, await png(400, 300), { contentType: 'image/png' });
    expect(up.error).toBeNull();
    const done = await completeRoute(post('/api/worker/complete', { jobId: job!.jobId, runId: job!.runId }, A.key));
    expect(done.status).toBe(409);
    const [row] = await harnessSql()<{ status: string }[]>`
      select status from public.render where id = ${r.renderId}::uuid`;
    expect(row!.status).toBe('running');
    const [jobRow] = await harnessSql()<{ status: string; run_id: string }[]>`
      select status, run_id from public.job where id = ${r.jobId}::uuid`;
    expect(jobRow).toEqual({ status: 'running', run_id: job!.runId });
  });

  it('AC-EZD-3139-2 a revoked key is refused at claim and at heartbeat', async () => {
    const old = A.key;
    // Connect worker again: the old key is revoked at once.
    A.key = await exchange(A.s);
    const c = await claimRaw(old);
    expect(c.status).toBe(401);
    expect(((await c.json()) as { error: { code: string } }).error.code).toBe('worker_key_invalid');
    const h = await heartbeat(old);
    expect(h.status).toBe(401);
    expect(((await h.json()) as { error: { code: string } }).error.code).toBe('worker_key_invalid');
    // The new key still works.
    expect((await heartbeat(A.key)).status).toBe(200);
  });
});
