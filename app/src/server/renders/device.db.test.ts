// EZD-1105 (AC-EZD-1105-1 "... makes no request to a render provider and saves a render record at cost 0"; 13b R30
// "A browser path-traced image is saved as a Photoreal render at cost $0 that needs review."; vault/build/assumptions/
// EZD-1105.md Settled "Saving the result": "tier photoreal, cost_usd 0.00, status running, inputs.source 'device', and
// EZD-1115's visible_object_ids ... a signed upload link for full.png ... A second call marks it done and runs
// EZD-1101's completion; the render then needs review, with EZD-1110's review item ... No allowance charge.";
// CLAUDE.md rule 4; 20261209140000_render_device.sql). The company has a $50.00 allowance and a $0.14 Photoreal price,
// so a charge would show; the device render must leave both untouched and queue no job.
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
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import type { Database } from '../db/database.types';
import {
  completeDeviceRender,
  deviceRenderUploaded,
  failDeviceRender,
  startDeviceRender,
  type DeviceRenderRequest,
} from './device';
import { requestRender } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const bucket = (c: SupabaseClient) =>
  (c as unknown as SupabaseClient<Database>).storage.from('renders');
const ALL = [
  'view_projects',
  'run_fast_renders',
  'run_standard_renders',
  'run_photoreal_renders',
] as const;
const VISIBLE = ['7d1f6f0e-6a8b-4a36-9a51-1f1c4f3b2a01', '7d1f6f0e-6a8b-4a36-9a51-1f1c4f3b2a02'];

describe('EZD-1105 Browser path tracer: the device render', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let requester: Member;
  let sReq: Session;
  let sColleague: Session;
  let sOther: Session;
  let sNoPhotoreal: Session;
  let png: Uint8Array;
  const stored: string[] = [];

  beforeAll(async () => {
    await waitForStorageReady({ withinMs: 5000 });
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    requester = await createMember({ tenantId: tA, scope: 'all' });
    const colleague = await createMember({ tenantId: tA, scope: 'all' });
    const other = await createMember({ tenantId: tB, scope: 'all' });
    const noPhotoreal = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, requester.membershipId, ALL);
    await setPermissions(tA, colleague.membershipId, ALL);
    await setPermissions(tB, other.membershipId, ALL);
    await setPermissions(tA, noPhotoreal.membershipId, [
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
    ]);
    sReq = await signIn(requester.email);
    sColleague = await signIn(colleague.email);
    sOther = await signIn(other.email);
    sNoPhotoreal = await signIn(noPhotoreal.email);
    const sql = harnessSql();
    // The two objects the angle shows (request_render keeps only the project's own ids).
    await sql`insert into public.model_object (tenant_id, project_id, object_id, type, schema_version, data, updated_seq)
      values (${tA}::uuid, ${pA}::uuid, ${VISIBLE[0]!}::uuid, 'floor', 1, ${sql.json({ name: 'First floor', order: 1 })}, 1),
             (${tA}::uuid, ${pA}::uuid, ${VISIBLE[1]!}::uuid, 'floor', 1, ${sql.json({ name: 'Second floor', order: 2 })}, 2)`;
    for (const t of [tA, tB]) {
      await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
        values (${t}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
      await sql`insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd, last_refilled_at)
        values (${t}::uuid, 50.00, 50.00, 50.00, now() - interval '3 days')`;
    }
    // A 64 x 48 traced image (AC-EZD-1105-1's 64 px test size, the angle's 4:3).
    png = new Uint8Array(
      await sharp({
        create: {
          width: 64,
          height: 48,
          channels: 4,
          background: { r: 180, g: 140, b: 90, alpha: 1 },
        },
      })
        .png()
        .toBuffer(),
    );
  }, 120000);

  afterAll(async () => {
    try {
      if (stored.length > 0) await adminDb().storage.from('renders').remove(stored);
      await harnessSql()`delete from public.job where tenant_id = any(${[tA, tB]}::uuid[])`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  const req = (
    projectId: string,
    extra: Partial<DeviceRenderRequest> = {},
  ): DeviceRenderRequest => ({
    projectId,
    cameraViewId: null,
    style: 'Golden',
    inputs: { camera: { mode: 'orbit' } },
    visibleObjectIds: VISIBLE,
    designOptionId: null,
    ...extra,
  });

  async function start(s: Session, projectId: string) {
    const r = await startDeviceRender(db(s), req(projectId));
    if (!r.ok) throw new Error(r.code);
    return r;
  }

  const full = (t: string, p: string, r: string) => `${t}/${p}/${r}/full.png`;

  async function put(s: Session, path: string, bytes: Uint8Array = png) {
    const signed = await bucket(s.serverDb).createSignedUploadUrl(path);
    expect(signed.error, path).toBeNull();
    const up = await bucket(s.serverDb).uploadToSignedUrl(
      path,
      signed.data!.token,
      new Blob([bytes as BlobPart], { type: 'image/png' }),
      { contentType: 'image/png' },
    );
    expect(up.error, path).toBeNull();
    stored.push(path);
  }

  const row = async (id: string) => {
    const [r] = await harnessSql()<
      {
        tier: string;
        status: string;
        ran_on: string | null;
        job_id: string | null;
        cost_usd: string | null;
        price_usd: string | null;
        charged_at: string | null;
        inputs: Record<string, unknown>;
        visible_object_ids: string[];
        style: string | null;
        output_path: string | null;
        preview_path: string | null;
        thumb_path: string | null;
        error_text: string | null;
      }[]
    >`select tier, status, ran_on, job_id, cost_usd::text, price_usd::text, charged_at::text, inputs,
        visible_object_ids::text[] as visible_object_ids, style, output_path, preview_path, thumb_path, error_text
      from public.render where id = ${id}::uuid`;
    return r!;
  };

  const balance = async (t: string) => {
    const [a] = await harnessSql()<{ balance_usd: string }[]>`
      select balance_usd::text from public.render_allowance where tenant_id = ${t}::uuid`;
    return a!.balance_usd;
  };

  it('AC-EZD-1105-1 the saved render is Photoreal at $0.00, needs review with its review item, queues no job and draws nothing from the allowance', async () => {
    const r = await start(sReq, pA);
    expect(r.tenantId).toBe(tA);
    const started = await row(r.renderId);
    expect(started).toMatchObject({
      tier: 'photoreal',
      status: 'running',
      ran_on: 'device',
      job_id: null,
      price_usd: '0.0000',
      style: 'Golden',
      inputs: { camera: { mode: 'orbit' }, source: 'device' },
    });
    expect([...started.visible_object_ids].sort()).toEqual([...VISIBLE].sort());

    // The file is not there yet: nothing is completed.
    expect(await deviceRenderUploaded(db(sReq), r.renderId)).toEqual({
      ok: false,
      code: 'render_file_missing',
    });
    await put(sReq, full(tA, pA, r.renderId));
    const up = await deviceRenderUploaded(db(sReq), r.renderId);
    expect(up).toEqual({
      ok: true,
      ref: { renderId: r.renderId, renderNo: r.renderNo, tenantId: tA, projectId: pA },
    });
    if (!up.ok) return;
    const done = await completeDeviceRender(up.ref);
    expect(done).toEqual({
      ok: true,
      outputPath: full(tA, pA, r.renderId),
      previewPath: `${tA}/${pA}/${r.renderId}/1600.jpg`,
      thumbPath: `${tA}/${pA}/${r.renderId}/400.jpg`,
    });
    stored.push(`${tA}/${pA}/${r.renderId}/1600.jpg`, `${tA}/${pA}/${r.renderId}/400.jpg`);

    const finished = await row(r.renderId);
    expect(finished).toMatchObject({
      status: 'needs_review',
      ran_on: 'device',
      job_id: null,
      cost_usd: '0.0000',
      charged_at: null,
      output_path: full(tA, pA, r.renderId),
    });
    expect(await balance(tA)).toBe('50.00');
    const [jobs] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.job where project_id = ${pA}::uuid and kind = 'render'`;
    expect(jobs!.n).toBe(0);
    const items = await harnessSql()<{ source: string }[]>`
      select source from public.review_item where project_id = ${pA}::uuid and source_ref = ${r.renderId}`;
    expect(items).toEqual([{ source: 'render_approval' }]);
    // The 400 px copy is there and never enlarged past the 64 px traced image.
    const thumb = await adminDb()
      .storage.from('renders')
      .download(`${tA}/${pA}/${r.renderId}/400.jpg`);
    expect(thumb.error).toBeNull();
    const meta = await sharp(new Uint8Array(await thumb.data!.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 64, 48]);

    // Done once: a second completion and a second upload are refused.
    expect(await deviceRenderUploaded(db(sReq), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_running',
    });
    expect(
      (await bucket(sReq.serverDb).createSignedUploadUrl(full(tA, pA, r.renderId))).error,
    ).not.toBeNull();
  });

  it('the free path keys on the device row only: a plain request with inputs.source device is priced as Photoreal', async () => {
    const plain = await requestRender(db(sReq), {
      projectId: pA,
      tier: 'photoreal',
      inputs: { source: 'device' },
      queue: false,
    });
    if (!plain.ok) throw new Error(plain.code);
    expect(await row(plain.renderId)).toMatchObject({
      ran_on: null,
      price_usd: '0.1400',
      status: 'pending',
    });
    // Its full.png is never signed for the browser.
    expect(
      (await bucket(sReq.serverDb).createSignedUploadUrl(full(tA, pA, plain.renderId))).error,
    ).not.toBeNull();
    expect(await deviceRenderUploaded(db(sReq), plain.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await failDeviceRender(db(sReq), plain.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
  });

  it('without Run photoreal renders no device render is made', async () => {
    expect(await startDeviceRender(db(sNoPhotoreal), req(pA))).toEqual({
      ok: false,
      code: 'permission_denied',
    });
  });

  it('a file that is not a PNG fails the render, uncharged', async () => {
    const r = await start(sReq, pA);
    await put(sReq, full(tA, pA, r.renderId), new TextEncoder().encode('not an image'));
    const up = await deviceRenderUploaded(db(sReq), r.renderId);
    if (!up.ok) throw new Error(up.code);
    expect(await completeDeviceRender(up.ref)).toEqual({
      ok: false,
      code: 'render_image_unreadable',
    });
    expect(await row(r.renderId)).toMatchObject({
      status: 'failed',
      error_text: 'render_image_unreadable',
      cost_usd: null,
      charged_at: null,
    });
    expect(await balance(tA)).toBe('50.00');
  });

  it('an upload that could not be made fails the render, uncharged', async () => {
    const r = await start(sReq, pA);
    expect(await failDeviceRender(db(sReq), r.renderId)).toEqual({ ok: true });
    expect(await row(r.renderId)).toMatchObject({
      status: 'failed',
      error_text: 'device_upload_failed',
      cost_usd: null,
    });
    expect(await failDeviceRender(db(sReq), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_running',
    });
  });

  it('another member of the same company cannot sign, complete or fail the requester’s device render', async () => {
    const r = await start(sReq, pA);
    expect(
      (await bucket(sColleague.serverDb).createSignedUploadUrl(full(tA, pA, r.renderId))).error,
    ).not.toBeNull();
    expect(await deviceRenderUploaded(db(sColleague), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await failDeviceRender(db(sColleague), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    // A browser request without the server's gate is never signed either.
    expect(
      (await bucket(sReq.browserDb).createSignedUploadUrl(full(tA, pA, r.renderId))).error,
    ).not.toBeNull();
  });

  it("rule 4: another company cannot start, sign, complete or fail on this company's project, nor this company on theirs", async () => {
    const r = await start(sReq, pA);
    expect(await startDeviceRender(db(sOther), req(pA))).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(
      (await bucket(sOther.serverDb).createSignedUploadUrl(full(tA, pA, r.renderId))).error,
    ).not.toBeNull();
    expect(
      (await bucket(sOther.serverDb).createSignedUploadUrl(full(tB, pA, r.renderId))).error,
    ).not.toBeNull();
    expect(await deviceRenderUploaded(db(sOther), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await failDeviceRender(db(sOther), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await row(r.renderId)).toMatchObject({ status: 'running' });

    const theirs = await start(sOther, pB);
    expect(await startDeviceRender(db(sReq), req(pB))).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(
      (await bucket(sReq.serverDb).createSignedUploadUrl(full(tB, pB, theirs.renderId))).error,
    ).not.toBeNull();
    expect(await deviceRenderUploaded(db(sReq), theirs.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await failDeviceRender(db(sReq), theirs.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    // Their render reads nowhere in this company.
    const seen = await db(sReq).from('render').select('id').eq('id', theirs.renderId);
    expect(seen.data).toEqual([]);
    expect(await balance(tB)).toBe('50.00');
  });
});
