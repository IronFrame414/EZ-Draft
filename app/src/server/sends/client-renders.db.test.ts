// EZD-1203 (AC-EZD-1203-1 "An approved but not client-ready render does not appear"; vault/build/assumptions/
// EZD-1203.md Settled rows "Which renders the gallery shows", "Where the client-ready list comes from", "AC added"
// (AC-EZD-1203-2 to -5), "Image sizes and links"; S18 States "Render outdated or hidden: hidden renders are removed until
// re-rendered"; S08b Validation "Only approved, client-ready renders reach the share link"; 03c render status list;
// CLAUDE.md rule 4). GET /api/c/[token]/renders against the local database, with renders and sends written directly
// (the composer refuses to tick a render that is not client-ready, so the later status moves are set the same way):
//   - AC-1: an approved render ticked for the send is absent; AC-2: needs review, approved, rejected, outdated and
//     hidden are absent and a client-ready one is present; AC-3: a client-ready render not ticked is absent;
//   - AC-4: hiding a ticked render removes it, and a newer client-ready render of the same code then stands in its place;
//   - AC-5: a camera-view render answers before = null; a site-photo render answers a signed before link;
//   - no cost data; another company's live link sees none of these renders and cannot sign their files; the storage
//     check refuses a hidden render's files, an untouched path and a request without the server's gate header.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import {
  adminDb,
  anonDb,
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../test-harness/rls/fixtures';
import { GET } from '../../app/api/c/[token]/renders/route';
import type { ClientRenderView } from '../../components/client/client-page-model';
import { createSessionClient } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { MONEY_FIELDS } from '../db/money-fields';
import { StorageError, signedDownloadUrl } from '../storage/objects';

const norm = (k: string) => k.toLowerCase().replace(/[_-]/g, '');
const MONEY_KEYS = new Set(MONEY_FIELDS.flatMap((f) => [norm(f.column), ...f.responseKeys.map(norm)]));
const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;

function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  }
  return out;
}

async function get(token: string): Promise<Response> {
  return GET(
    new Request(`http://localhost:3000/api/c/${token}/renders`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
}

async function renders(token: string): Promise<ClientRenderView[]> {
  const res = await get(token);
  expect(res.status).toBe(200);
  return ((await res.json()) as { renders: ClientRenderView[] }).renders;
}

const signedOut = () =>
  createSessionClient({ getAll: () => [], set: () => {}, isHttps: () => false }) as unknown as SupabaseClient<Database>;

async function signCode(client: SupabaseClient<Database>, bucket: 'renders' | 'media', path: string): Promise<string> {
  try {
    await signedDownloadUrl(client, { bucket, path });
    return 'signed';
  } catch (e) {
    return e instanceof StorageError ? e.code : 'other';
  }
}

describe('EZD-1203 client render gallery', () => {
  let tA = '';
  let pA = '';
  let tB = '';
  let pB = '';
  let versionA = '';
  let versionB = '';
  let viewA = '';
  let photoA = '';
  let renderNo = 0;
  let releaseQueue: (() => Promise<void>) | undefined;
  const sql = () => harnessSql();

  async function version(t: string, p: string): Promise<string> {
    const [v] = await sql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${p}::uuid, ${t}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    return v!.id;
  }

  async function insertRender(o: {
    t?: string;
    p?: string;
    v?: string;
    status: string;
    code?: string | null;
    view?: string | null;
    photo?: string | null;
  }): Promise<{ id: string; preview: string; thumb: string }> {
    const t = o.t ?? tA;
    const p = o.p ?? pA;
    const id = randomUUID();
    const dir = `${t}/${p}/${id}`;
    await sql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
        camera_view_id, site_photo_id, output_path, preview_path, thumb_path, cost_usd)
      values (${id}::uuid, ${t}::uuid, ${p}::uuid, ${o.v ?? versionA}::uuid, 'standard', 'Daylight', ${++renderNo},
        ${o.status}, ${o.code ?? null}, ${o.view ?? null}::uuid, ${o.photo ?? null}::uuid, ${`${dir}/full.png`},
        ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.06)`;
    // The full-size output too, so a refusal to sign it is the policy's and not a missing file.
    for (const name of ['full.png', '1600.jpg', '400.jpg']) {
      const up = await adminDb()
        .storage.from('renders')
        .upload(`${dir}/${name}`, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { contentType: 'image/jpeg', upsert: true });
      if (up.error) throw new Error(`upload failed: ${up.error.message}`);
    }
    return { id, preview: `${dir}/1600.jpg`, thumb: `${dir}/400.jpg` };
  }

  async function sendWith(ids: string[], o: { t?: string; p?: string; v?: string } = {}): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const shared = {
      offers: [],
      renders: ids.map((renderId) => ({ renderId, thumbPath: 'x', previewPath: 'x' })),
    };
    await sql()`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash,
        expires_at, shared)
      values (${o.t ?? tA}::uuid, ${o.p ?? pA}::uuid, ${o.v ?? versionA}::uuid, 'client',
        ${sql().json([{ email: 'pat@example.test', name: 'Pat' }])},
        ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 day', ${sql().json(shared)})`;
    return token;
  }

  // A site photo of company A with its display copy in Storage.
  async function newPhoto(): Promise<string> {
    const id = randomUUID();
    await sql()`
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, 'photo', ${`${tA}/${pA}/${id}`}, 'kitchen.jpg', 'image/jpeg', 4)`;
    const up = await adminDb()
      .storage.from('media')
      .upload(`${tA}/${pA}/photo/${id}.jpg`, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), {
        contentType: 'image/jpeg',
        upsert: true,
      });
    if (up.error) throw new Error(`photo upload failed: ${up.error.message}`);
    return id;
  }

  const setStatus = (id: string, status: string) =>
    sql()`update public.render set status = ${status} where id = ${id}::uuid`;

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    versionA = await version(tA, pA);
    versionB = await version(tB, pB);
    const [view] = await sql()<{ id: string }[]>`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tA}::uuid, ${pA}::uuid, 'Kitchen', 'orbit', '{60,60,54}', '{60,60,40}', '{0,0,1}', 60)
      returning id`;
    viewA = view!.id;
    photoA = await newPhoto();
  }, 240000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it('AC-EZD-1203-1 an approved but not client-ready render does not appear', async () => {
    const approved = await insertRender({ status: 'approved', code: 'K01', view: viewA });
    const ready = await insertRender({ status: 'client_ready', code: 'K02', view: viewA });
    const token = await sendWith([approved.id, ready.id]);
    const ids = (await renders(token)).map((r) => r.id);
    expect(ids).not.toContain(approved.id);
    expect(ids).toEqual([ready.id]);
  });

  it('AC-EZD-1203-2 needs review, approved, rejected, outdated and hidden renders are absent; client-ready is present', async () => {
    const absent: string[] = [];
    for (const status of ['needs_review', 'approved', 'rejected', 'outdated', 'hidden']) {
      absent.push((await insertRender({ status, view: viewA })).id);
    }
    const ready = await insertRender({ status: 'client_ready', view: viewA });
    const token = await sendWith([...absent, ready.id]);
    const ids = (await renders(token)).map((r) => r.id);
    for (const id of absent) expect(ids).not.toContain(id);
    expect(ids).toEqual([ready.id]);
  });

  it('AC-EZD-1203-3 a client-ready render that is not ticked for the send is absent', async () => {
    const ticked = await insertRender({ status: 'client_ready', code: 'B01', view: viewA });
    const other = await insertRender({ status: 'client_ready', code: 'B02', view: viewA });
    const token = await sendWith([ticked.id]);
    const ids = (await renders(token)).map((r) => r.id);
    expect(ids).toEqual([ticked.id]);
    expect(ids).not.toContain(other.id);
  });

  it('AC-EZD-1203-4 hiding a ticked render removes it; a newer client-ready render of the same code then appears', async () => {
    const first = await insertRender({ status: 'client_ready', code: 'F01', view: viewA });
    const token = await sendWith([first.id]);
    expect((await renders(token)).map((r) => r.id)).toEqual([first.id]);

    await setStatus(first.id, 'hidden');
    expect(await renders(token)).toEqual([]);
    // Its files can no longer be signed for the client either.
    expect(await signCode(signedOut(), 'renders', first.preview)).toBe('object_not_found');

    // Re-rendered: a newer render of the same angle (same code), first in review, then client-ready.
    const newer = await insertRender({ status: 'needs_review', code: 'F01', view: viewA });
    expect(await renders(token)).toEqual([]);
    await setStatus(newer.id, 'client_ready');
    expect((await renders(token)).map((r) => r.id)).toEqual([newer.id]);
  });

  it('AC-EZD-1203-5 a camera-view render answers before = null; a site-photo render answers a signed before link', async () => {
    const fromView = await insertRender({ status: 'client_ready', code: 'D01', view: viewA });
    const fromPhoto = await insertRender({ status: 'client_ready', code: 'D02', photo: photoA });
    const token = await sendWith([fromPhoto.id, fromView.id]);
    const list = await renders(token);
    // Code order: D01 before D02 (Settled "Order, swipe and dots").
    expect(list.map((r) => r.id)).toEqual([fromView.id, fromPhoto.id]);
    expect(list[0]!.before).toBeNull();
    expect(list[0]!.cameraViewId).toBe(viewA);
    expect(list[1]!.sitePhotoId).toBe(photoA);
    expect(list[1]!.before).toMatch(/^https?:\/\/.+\/storage\/v1\/object\/sign\/media\//);
    expect(list[1]!.src).toMatch(/\/storage\/v1\/object\/sign\/renders\/.+1600\.jpg\?token=/);
    expect(list[1]!.thumb).toMatch(/\/storage\/v1\/object\/sign\/renders\/.+400\.jpg\?token=/);
  });

  it('EZD-1203 the gallery answer holds the fixed field list and no cost data', async () => {
    const ready = await insertRender({ status: 'client_ready', code: 'L01', view: viewA });
    const token = await sendWith([ready.id]);
    const res = await get(token);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const body = (await res.json()) as { renders: Record<string, unknown>[] };
    expect(Object.keys(body.renders[0]!).sort()).toEqual(
      // EZD-3146: outOfDate is the one added field.
      ['before', 'cameraViewId', 'code', 'designOptionId', 'id', 'name', 'outOfDate', 'sitePhotoId', 'src', 'thumb'].sort(),
    );
    for (const k of keysOf(body)) {
      expect(MONEY_KEYS.has(norm(k)), k).toBe(false);
      expect(k.toLowerCase()).not.toMatch(/cost|price|sell|markup|instruction|created_by/);
    }
  });

  it('EZD-1203 a revoked, expired or unknown link answers no renders', async () => {
    const ready = await insertRender({ status: 'client_ready', code: 'M01', view: viewA });
    const token = await sendWith([ready.id]);
    const hash = createHash('sha256').update(token).digest('hex');
    await sql()`update public.sent_package set revoked_at = now() where token_hash = ${hash}`;
    expect((await get(token)).status).toBe(404);
    expect((await get(randomBytes(32).toString('base64url'))).status).toBe(404);
    expect((await get('not-a-token')).status).toBe(404);
    // With no live link left for the render, its files cannot be signed.
    expect(await signCode(signedOut(), 'renders', ready.preview)).toBe('object_not_found');
  });

  it('EZD-1203 rule 4: another company sees none of these renders and cannot tick or sign them', async () => {
    // Company A's renders with their files in Storage, ticked by no live send of A.
    const fromView = await insertRender({ status: 'client_ready', code: 'K09', view: viewA });
    const photo = await newPhoto();
    const fromPhoto = await insertRender({ status: 'client_ready', code: 'K10', photo });
    const photoPath = `${tA}/${pA}/photo/${photo}.jpg`;
    // Only company B's live link ticks their ids.
    const tokenB = await sendWith([fromView.id, fromPhoto.id], { t: tB, p: pB, v: versionB });
    expect(await renders(tokenB)).toEqual([]);
    for (const path of [fromView.preview, fromView.thumb, fromPhoto.preview, fromPhoto.thumb]) {
      expect(await signCode(signedOut(), 'renders', path), path).toBe('object_not_found');
    }
    expect(await signCode(signedOut(), 'media', photoPath)).toBe('object_not_found');
    // Once A's own live link ticks them, the same files sign: the refusal above was the policy's.
    const tokenA = await sendWith([fromView.id, fromPhoto.id]);
    expect((await renders(tokenA)).map((r) => r.id)).toEqual([fromView.id, fromPhoto.id]);
    expect(await signCode(signedOut(), 'renders', fromView.preview)).toBe('signed');
    expect(await signCode(signedOut(), 'media', photoPath)).toBe('signed');
    // B's own client-ready render shows on B's link only.
    const own = await insertRender({ t: tB, p: pB, v: versionB, status: 'client_ready', code: 'K01' });
    const tokenB2 = await sendWith([own.id], { t: tB, p: pB, v: versionB });
    expect((await renders(tokenB2)).map((r) => r.id)).toEqual([own.id]);
    expect((await renders(tokenA)).map((r) => r.id)).not.toContain(own.id);
  });

  it('EZD-1203 the storage check answers only to the server and only for gallery files', async () => {
    const ready = await insertRender({ status: 'client_ready', code: 'S01', photo: photoA });
    await sendWith([ready.id]);
    // The server (gate header) signs the gallery files and the before photo.
    expect(await signCode(signedOut(), 'renders', ready.preview)).toBe('signed');
    expect(await signCode(signedOut(), 'renders', ready.thumb)).toBe('signed');
    expect(await signCode(signedOut(), 'media', `${tA}/${pA}/photo/${photoA}.jpg`)).toBe('signed');
    // Not the full-size output, nor a render no send ticked.
    expect(await signCode(signedOut(), 'renders', ready.preview.replace('1600.jpg', 'full.png'))).toBe(
      'object_not_found',
    );
    const unticked = await insertRender({ status: 'client_ready', code: 'S02', view: viewA });
    expect(await signCode(signedOut(), 'renders', unticked.preview)).toBe('object_not_found');
    // A browser holding the public key but not the gate header can neither call the check nor sign.
    const browser = anonDb({ gate: false }) as unknown as SupabaseClient<Database>;
    const direct = await browser.rpc('client_render_object_readable', { p_bucket: 'renders', p_name: ready.preview });
    expect(direct.error).not.toBeNull();
    expect(await signCode(browser, 'renders', ready.preview)).not.toBe('signed');
  });
});
