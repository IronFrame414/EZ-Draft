// EZD-1109 (AC-EZD-1109-2 "queues one render whose inputs hold all four directions' data"; vault/build/assumptions/
// EZD-1101.md Settled "Storage": "guide.png and mask.png, uploaded through server-signed uploads after the row exists";
// CLAUDE.md rule 4; 20261208100000_render_generate_uploads.sql storage_renders_input_insert, set_render_mask). Generate's
// render stores the four directions in its inputs; only the member who requested a render, while it is pending and not
// yet queued and while they hold that tier's Run renders switch, may have the server sign its guide.png and mask.png;
// another company's member, another member of the same company and a plain (unsigned-by-server) request may not; the
// mask is set only on the requester's own unqueued render once mask.png is there.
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
import type { Database } from '../db/database.types';
import { boundedInputs } from '../../lazy/render-setup/generate';
import { queueRender, requestRenders, setRenderMask } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const renders = (c: SupabaseClient) =>
  (c as unknown as SupabaseClient<Database>).storage.from('renders');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// The four directions as the setup sends them (lazy/render-setup/direct.ts directionInputs).
const INPUTS = {
  style: 'Golden',
  instructions: 'warm afternoon light',
  direct: {
    fromModel: true,
    taps: [
      {
        at: [120, 80],
        frame: { width: 400, height: 300 },
        objectId: null,
        surface: null,
        point: null,
        finish: { catalogItemId: 'cat-quartz', name: 'Calacatta quartz' },
      },
    ],
    instruction: 'warm afternoon light',
    mask: {
      frame: { width: 400, height: 300 },
      strokes: [
        {
          mode: 'paint',
          size: 32,
          points: [
            [10, 10],
            [60, 40],
          ],
        },
      ],
    },
  },
};

describe('EZD-1109 Generate: inputs, guide and mask uploads', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let requester: Member;
  let colleague: Member;
  let sReq: Session;
  let sColleague: Session;
  let sOther: Session;
  const stored: string[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    requester = await createMember({ tenantId: tA, scope: 'all' });
    colleague = await createMember({ tenantId: tA, scope: 'all' });
    const other = await createMember({ tenantId: tB, scope: 'all' });
    const all = [
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
    ] as const;
    await setPermissions(tA, requester.membershipId, all);
    await setPermissions(tA, colleague.membershipId, all);
    await setPermissions(tB, other.membershipId, all);
    sReq = await signIn(requester.email);
    sColleague = await signIn(colleague.email);
    sOther = await signIn(other.email);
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

  async function unqueued(
    s: Session,
    projectId: string,
    tier: 'standard' | 'photoreal' = 'standard',
  ) {
    const r = await requestRenders(
      db(s),
      {
        projectId,
        tier,
        style: 'Golden',
        instructions: 'warm afternoon light',
        inputs: INPUTS,
        queue: false,
      },
      1,
    );
    if (!r.ok) throw new Error(r.code);
    return r.renders[0]!;
  }

  const path = (t: string, p: string, r: string, file: string) => `${t}/${p}/${r}/${file}`;

  async function put(s: Session, p: string) {
    const signed = await renders(s.serverDb).createSignedUploadUrl(p);
    expect(signed.error, p).toBeNull();
    const up = await renders(s.serverDb).uploadToSignedUrl(
      p,
      signed.data!.token,
      new Blob([PNG as BlobPart], { type: 'image/png' }),
      { contentType: 'image/png' },
    );
    expect(up.error, p).toBeNull();
    stored.push(p);
  }

  it('AC-EZD-1109-2 the render stores all four directions in its inputs, with the style and typed instruction', async () => {
    const r = await unqueued(sReq, pA);
    const [row] = await harnessSql()<
      {
        inputs: unknown;
        style: string;
        instructions: string;
        status: string;
        job_id: string | null;
      }[]
    >`select inputs, style, instructions, status, job_id from public.render where id = ${r.renderId}::uuid`;
    expect(row).toEqual({
      inputs: INPUTS,
      style: 'Golden',
      instructions: 'warm afternoon light',
      status: 'pending',
      job_id: null,
    });
  });

  it('a long painted mask (12,000 points): the raw inputs pass the 65,536 byte cap and are refused; thinned as Generate sends them, the render is stored and queued', async () => {
    const strokes = Array.from({ length: 4 }, (_, k) => ({
      mode: 'paint',
      size: 32,
      points: Array.from({ length: 3000 }, (_, i) => [
        100.123456789 + i * 1.0000001,
        200.987654321 + k * 90 + Math.sin(i / 40) * 30,
      ]),
    }));
    const raw = {
      ...INPUTS,
      direct: { ...INPUTS.direct, mask: { frame: { width: 4032, height: 3024 }, strokes } },
    };
    const req = { projectId: pA, tier: 'standard' as const, style: 'Golden', queue: false };
    expect(await requestRenders(db(sReq), { ...req, inputs: raw }, 1)).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    const made = await requestRenders(db(sReq), { ...req, inputs: boundedInputs(raw) }, 1);
    if (!made.ok) throw new Error(made.code);
    const id = made.renders[0]!.renderId;
    expect((await queueRender(db(sReq), id)).ok).toBe(true);
    const [row] = await harnessSql()<{ bytes: number; n: number; job_id: string | null }[]>`
      select octet_length(inputs::text) as bytes, jsonb_array_length(inputs #> '{direct,mask,strokes}') as n, job_id
      from public.render where id = ${id}::uuid`;
    expect(row!.bytes).toBeLessThan(65536);
    expect(row!.n).toBe(4);
    expect(row!.job_id).not.toBeNull();
  });

  it('the requester has the server sign the guide and mask of their unqueued render, and sets the mask', async () => {
    const r = await unqueued(sReq, pA);
    expect(await setRenderMask(db(sReq), r.renderId)).toEqual({
      ok: false,
      code: 'render_mask_missing',
    });
    await put(sReq, path(tA, pA, r.renderId, 'guide.png'));
    await put(sReq, path(tA, pA, r.renderId, 'mask.png'));
    const m = await setRenderMask(db(sReq), r.renderId);
    expect(m).toEqual({
      ok: true,
      renderId: r.renderId,
      mask: path(tA, pA, r.renderId, 'mask.png'),
    });
    const q = await queueRender(db(sReq), r.renderId);
    expect(q.ok).toBe(true);
    const [row] = await harnessSql()<{ mask: string | null }[]>`
      select mask from public.render where id = ${r.renderId}::uuid`;
    expect(row!.mask).toBe(path(tA, pA, r.renderId, 'mask.png'));
    // Once queued, nothing more is signed or set.
    expect(
      (await renders(sReq.serverDb).createSignedUploadUrl(path(tA, pA, r.renderId, 'guide.png')))
        .error,
    ).not.toBeNull();
    expect(await setRenderMask(db(sReq), r.renderId)).toEqual({
      ok: false,
      code: 'render_already_queued',
    });
  });

  it("rule 4: another company never signs or sets on this company's render, nor this company on theirs", async () => {
    const r = await unqueued(sReq, pA);
    for (const file of ['guide.png', 'mask.png']) {
      expect(
        (await renders(sOther.serverDb).createSignedUploadUrl(path(tA, pA, r.renderId, file)))
          .error,
      ).not.toBeNull();
      // The other company's own tenant prefix with this render's id is refused too.
      expect(
        (await renders(sOther.serverDb).createSignedUploadUrl(path(tB, pB, r.renderId, file)))
          .error,
      ).not.toBeNull();
    }
    expect(await setRenderMask(db(sOther), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    const theirs = await unqueued(sOther, pB);
    expect(
      (
        await renders(sReq.serverDb).createSignedUploadUrl(
          path(tB, pB, theirs.renderId, 'guide.png'),
        )
      ).error,
    ).not.toBeNull();
    expect(await setRenderMask(db(sReq), theirs.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
  });

  it('another member of the company, a plain request, another file name or a lost tier switch is refused', async () => {
    const r = await unqueued(sReq, pA, 'photoreal');
    expect(
      (
        await renders(sColleague.serverDb).createSignedUploadUrl(
          path(tA, pA, r.renderId, 'guide.png'),
        )
      ).error,
    ).not.toBeNull();
    expect(await setRenderMask(db(sColleague), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    // Without the server's gate header (the browser's own client).
    expect(
      (await renders(sReq.browserDb).createSignedUploadUrl(path(tA, pA, r.renderId, 'guide.png')))
        .error,
    ).not.toBeNull();
    for (const file of ['full.png', '1600.jpg', 'guide.jpg', 'other/mask.png']) {
      expect(
        (await renders(sReq.serverDb).createSignedUploadUrl(path(tA, pA, r.renderId, file))).error,
        file,
      ).not.toBeNull();
    }
    // A plain upload is never allowed.
    expect(
      (
        await renders(sReq.serverDb).upload(path(tA, pA, r.renderId, 'guide.png'), PNG, {
          contentType: 'image/png',
        })
      ).error,
    ).not.toBeNull();
    // The requester loses Run photoreal renders: the photoreal render's uploads are no longer signed.
    await setPermissions(tA, requester.membershipId, [
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
    ]);
    const after = await signIn(requester.email);
    expect(
      (await renders(after.serverDb).createSignedUploadUrl(path(tA, pA, r.renderId, 'guide.png')))
        .error,
    ).not.toBeNull();
    expect(await setRenderMask(db(after), r.renderId)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
  });
});
