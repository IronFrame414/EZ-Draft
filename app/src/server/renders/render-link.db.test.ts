// EZD-1213 (AC-EZD-1213-1 "Send image is absent on a render that is not client-ready"; vault/build/assumptions/
// EZD-1213.md Settled rows "What emails the image sends", "What the link is", "Recipient, permission, states",
// "Events", "AC added" (AC-EZD-1213-2 to -4), "Where the render-only link lives"; S08b Send image, Copy link; Q-0701
// sender copy; S15d Share link expiry 30 days; CLAUDE.md rule 4). Against the local database:
//   - AC-2: Send image on a client-ready render writes one render_link (hash only, 30 days), emails the client the link
//     and the sender a copy, writes the labelled image beside the render, and the link answers that image, whose label
//     region differs from the clean output and the rest is identical (EZD-1116 method); render.sent with emailed true.
//   - Copy link writes a link with no email (emailed false), also with no client; each press is a new token.
//   - With no client email, Send image is refused before anything is written.
//   - AC-1 (server side): needs review, approved, rejected, outdated and hidden are refused.
//   - AC-3: after Hide from client the same link answers the expired page (410) and its file can no longer be read;
//     revoked and expired links answer the same.
//   - Permissions: no Send to client is refused; a project out of scope is not found.
//   - Two companies: B cannot read A's render_link rows, make a link to A's render, write A's labelled image or read
//     it without a live link; describeTenantIsolation('render_link').
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  anonDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { GET } from '../../app/api/c/[token]/route';
import type { Database } from '../db/database.types';
import { clearStubOutbox, readStubOutbox } from '../email/test-harness/stub-transport';
import { hashClientToken } from '../sends/token';
import { labelLayout } from './download';
import { createRenderLink, type RenderSentEmit } from './render-link';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const SENDER = ['view_projects', 'send_to_client'] as const;
const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const W = 1200;
const H = 800;

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const tokenOf = (link: string) => link.split('/').pop() as string;
const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;

// EZD-2150 (AC-EZD-2150-1, accepted record: the Settled row of vault/build/assumptions/EZD-2150.md): on busy lane
// gates tests in this file ended with 'Test timed out in 15000ms'; the record puts the time in the upload of the
// 1.66 MB per-pixel gradient that every insertRender sends through the lane's local gateway. The fixture is now a
// gradient of BLOCK-pixel squares, same size and colour range, which a PNG packs into a few KB, so the upload
// (and the labelled copy the code writes from it) is small. No timeout and no expectation changed.
const BLOCK = 16;
const CLEAN_MAX_BYTES = 8 * 1024;
const LABELLED_MAX_BYTES = 64 * 1024;

/**
 * A clean render: a colour gradient in BLOCK-pixel squares; every channel stays under 200, so every pixel
 * differs from the white pill (EZD-1116's fixture, made coarse for EZD-2150).
 */
async function cleanPng(): Promise<Buffer> {
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const bx = Math.floor(x / BLOCK);
      const by = Math.floor(y / BLOCK);
      raw[i] = (bx * 7) % 200;
      raw[i + 1] = (by * 5) % 180;
      raw[i + 2] = ((bx + by) * 3) % 160;
    }
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

async function getLink(token: string): Promise<Response> {
  return GET(
    new Request(`http://localhost:3000/api/c/${token}`, {
      headers: { 'x-forwarded-for': address() },
    }),
    {
      params: Promise.resolve({ token }),
    },
  );
}

describe('EZD-1213 Send image and Copy link (database)', () => {
  let tA = '';
  let pA = '';
  let pNoClient = '';
  let pOut = '';
  let tB = '';
  let pB = '';
  let versionA = '';
  let renderNo = 0;
  let clean: Buffer;
  let s: Session;
  let plainS: Session;
  let listedS: Session;
  let bS: Session;
  let senderId = '';
  const emits: Parameters<RenderSentEmit>[] = [];
  const emit: RenderSentEmit = async (...args) => {
    emits.push(args);
  };
  const sql = () => harnessSql();

  async function insertRender(
    status: string,
    p = pA,
    t = tA,
  ): Promise<{ id: string; full: string; labelled: string }> {
    const id = randomUUID();
    const dir = `${t}/${p}/${id}`;
    const [v] =
      p === pA
        ? [{ id: versionA }]
        : await sql()<{ id: string }[]>`
            insert into public.model_version (project_id, tenant_id, model_json, schema_version)
            values (${p}::uuid, ${t}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    await sql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
        output_path, preview_path, thumb_path, cost_usd)
      values (${id}::uuid, ${t}::uuid, ${p}::uuid, ${v!.id}::uuid, 'standard', 'Daylight', ${++renderNo},
        ${status}, 'K01', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.06)`;
    const up = await adminDb()
      .storage.from('renders')
      .upload(`${dir}/full.png`, clean, { contentType: 'image/png', upsert: true });
    if (up.error) throw new Error(`upload failed: ${up.error.message}`);
    return { id, full: `${dir}/full.png`, labelled: `${dir}/labelled.png` };
  }

  const links = (renderId: string) =>
    sql()<{ token_hash: string; created_by: string; life_s: string; tenant_id: string }[]>`
      select token_hash, created_by, tenant_id, extract(epoch from (expires_at - created_at))::bigint::text as life_s
      from public.render_link where render_id = ${renderId}::uuid order by created_at`;

  const readable = async (path: string, gate = true) => {
    const { data, error } = await (anonDb({ gate }) as unknown as SupabaseClient<Database>).rpc(
      'render_link_object_readable',
      { p_name: path },
    );
    return error ? `error:${error.code}` : data;
  };

  beforeAll(async () => {
    clean = await cleanPng();
    tA = await createTenant();
    [pA, pNoClient, pOut] = await createProjects(tA, 3);
    tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    await sql()`update public.tenant set name = 'Acme Remodel' where id = ${tA}::uuid`;
    const [c] = await sql()<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tA}::uuid, 'Zed Co', 'zedco@example.test') returning id`;
    await sql()`update public.project set customer_id = ${c!.id}::uuid, name = 'Hill kitchen'
      where id = ${pA}::uuid`;
    const [v] = await sql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    versionA = v!.id;

    const sender = await createMember({ tenantId: tA, scope: 'all' });
    senderId = sender.appUserId;
    await setPermissions(tA, sender.membershipId, [...SENDER]);
    const plain = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, plain.membershipId, ['view_projects']);
    const listed = await createMember({ tenantId: tA, scope: 'listed', listed: [pOut] });
    await setPermissions(tA, listed.membershipId, [...SENDER]);
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, [...SENDER]);
    s = await signIn(sender.email);
    plainS = await signIn(plain.email);
    listedS = await signIn(listed.email);
    bS = await signIn(b.email);
  }, 180000);

  beforeEach(() => {
    clearStubOutbox();
    emits.length = 0;
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-1213-2 Send image emails the client and the sender, and the link answers the labelled image', async () => {
    const r = await insertRender('client_ready');
    const out = await createRenderLink(
      db(s),
      { projectId: pA, renderId: r.id, email: true },
      { env: ENV, emit },
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.emailSent).toBe(true);
    expect(out.result.recipientName).toBe('Zed Co');
    const token = tokenOf(out.result.link);
    expect(out.result.link).toBe('http://localhost:3000/c/' + token);

    const rows = await links(r.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).toBe(hashClientToken(token));
    expect(rows[0]!.created_by).toBe(senderId);
    expect(Number(rows[0]!.life_s)).toBe(30 * 24 * 3600);

    const mail = readStubOutbox();
    const toClient = mail.filter((m) => m.to === 'zedco@example.test');
    expect(toClient).toHaveLength(1);
    expect(toClient[0]!.subject).toBe('Acme Remodel: a rendering of Hill kitchen');
    expect(toClient[0]!.text).toContain(
      'Acme Remodel sent you a rendering of Hill kitchen. For illustration; drawings govern.',
    );
    expect(toClient[0]!.text).toContain(out.result.link);
    expect(mail.filter((m) => m.to !== 'zedco@example.test')).toHaveLength(1);

    expect(emits).toEqual([
      [
        'render.sent',
        { renderId: r.id, shareLinkId: expect.any(String), emailed: true },
        { tenantId: tA, projectId: pA, actorId: senderId },
      ],
    ]);

    // The labelled file is beside the render; the original is unchanged.
    const stored = await adminDb().storage.from('renders').download(r.full);
    expect(Buffer.from(await stored.data!.arrayBuffer()).equals(clean)).toBe(true);

    const res = await getLink(token);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    const image = new Uint8Array(await res.arrayBuffer());
    const a = await sharp(clean).raw().toBuffer({ resolveWithObject: true });
    const b = await sharp(image).raw().toBuffer({ resolveWithObject: true });
    expect([b.info.width, b.info.height]).toEqual([W, H]);
    const { x, y, width, height } = labelLayout(W, H).box;
    let insideChanged = 0;
    let outsideChanged = 0;
    const ch = a.info.channels;
    for (let py = 0; py < H; py++)
      for (let px = 0; px < W; px++) {
        const i = (py * W + px) * ch;
        let same = true;
        for (let c = 0; c < ch; c++) if (a.data[i + c] !== b.data[i + c]) same = false;
        const inBox = px >= x && px < x + width && py >= y && py < y + height;
        if (!same && inBox) insideChanged++;
        else if (!same) outsideChanged++;
      }
    expect(outsideChanged).toBe(0);
    expect(insideChanged).toBeGreaterThan(0);
  });

  it('AC-EZD-2150-2 the fixture and its labelled copy are small files, still a full-size colour image', async () => {
    // AC-EZD-2150-1 is closed by the Settled row of vault/build/assumptions/EZD-2150.md; this guards its fix.
    expect(clean.length).toBeLessThan(CLEAN_MAX_BYTES);
    const { data, info } = await sharp(clean).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([W, H, 3]);
    // Still a gradient: neighbouring squares differ, and no channel reaches the pill's white.
    const at = (x: number, y: number) => [...data.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
    expect(at(0, 0)).not.toEqual(at(BLOCK, 0));
    expect(at(0, 0)).not.toEqual(at(0, BLOCK));
    let max = 0;
    for (const v of data) if (v > max) max = v;
    expect(max).toBeLessThan(200);

    const r = await insertRender('client_ready');
    const out = await createRenderLink(
      db(s),
      { projectId: pA, renderId: r.id, email: false },
      { env: ENV, emit },
    );
    expect(out.ok).toBe(true);
    const labelled = await adminDb().storage.from('renders').download(r.labelled);
    expect(labelled.error).toBeNull();
    expect(labelled.data!.size).toBeGreaterThan(0);
    expect(labelled.data!.size).toBeLessThan(LABELLED_MAX_BYTES);
  });

  it('Copy link makes a new link each press with no email, also with no client', async () => {
    const r = await insertRender('client_ready', pNoClient);
    const one = await createRenderLink(
      db(s),
      { projectId: pNoClient, renderId: r.id, email: false },
      { env: ENV, emit },
    );
    const two = await createRenderLink(
      db(s),
      { projectId: pNoClient, renderId: r.id, email: false },
      { env: ENV, emit },
    );
    expect(one.ok && two.ok).toBe(true);
    if (!one.ok || !two.ok) return;
    expect(one.result.link).not.toBe(two.result.link);
    expect(one.result.emailSent).toBe(false);
    expect(readStubOutbox()).toHaveLength(0);
    expect(await links(r.id)).toHaveLength(2);
    expect(emits.map((e) => e[1].emailed)).toEqual([false, false]);
    expect((await getLink(tokenOf(two.result.link))).status).toBe(200);
  });

  it('Send image with no client email is refused before anything is written', async () => {
    const r = await insertRender('client_ready', pNoClient);
    const out = await createRenderLink(
      db(s),
      { projectId: pNoClient, renderId: r.id, email: true },
      { env: ENV, emit },
    );
    expect(out).toEqual({ ok: false, code: 'no_client' });
    expect(await links(r.id)).toHaveLength(0);
    expect(readStubOutbox()).toHaveLength(0);
    expect(emits).toHaveLength(0);
    const file = await adminDb().storage.from('renders').download(r.labelled);
    expect(file.data).toBeNull();
  });

  it.each(['needs_review', 'approved', 'rejected', 'outdated', 'hidden'])(
    'AC-EZD-1213-1 a %s render cannot be sent',
    async (status) => {
      const r = await insertRender(status);
      for (const email of [true, false]) {
        const out = await createRenderLink(
          db(s),
          { projectId: pA, renderId: r.id, email },
          { env: ENV, emit },
        );
        expect(out).toEqual({ ok: false, code: 'render_not_client_ready' });
      }
      expect(await links(r.id)).toHaveLength(0);
      // Nor may its labelled image be written.
      const up = await db(s)
        .storage.from('renders')
        .upload(r.labelled, new Uint8Array([1, 2, 3]), { contentType: 'image/png' });
      expect(up.error).not.toBeNull();
    },
  );

  it('AC-EZD-1213-3 after Hide from client the same link answers the expired page and its file is closed', async () => {
    const r = await insertRender('client_ready');
    const out = await createRenderLink(
      db(s),
      { projectId: pA, renderId: r.id, email: false },
      { env: ENV, emit },
    );
    if (!out.ok) throw new Error('link failed');
    const token = tokenOf(out.result.link);
    expect((await getLink(token)).status).toBe(200);
    expect(await readable(r.labelled)).toBe(true);
    expect(await readable(r.labelled, false)).toBe('error:42501');

    await sql()`update public.render set status = 'hidden' where id = ${r.id}::uuid`;
    const res = await getLink(token);
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({
      error: { code: 'share_link_expired' },
      company: 'Acme Remodel',
    });
    expect(await readable(r.labelled)).toBe(false);

    // Revoked and expired links answer the same once the render is client-ready again.
    await sql()`update public.render set status = 'client_ready' where id = ${r.id}::uuid`;
    expect((await getLink(token)).status).toBe(200);
    await sql()`update public.render_link set revoked_at = now() where render_id = ${r.id}::uuid`;
    expect((await getLink(token)).status).toBe(410);
    expect(await readable(r.labelled)).toBe(false);
    await sql()`update public.render_link set revoked_at = null, created_at = now() - interval '2 days',
      expires_at = now() - interval '1 second' where render_id = ${r.id}::uuid`;
    expect((await getLink(token)).status).toBe(410);
    expect(await readable(r.labelled)).toBe(false);

    // An unknown token is not found.
    expect((await getLink(randomBytes(32).toString('base64url'))).status).toBe(404);
  });

  it('AC-EZD-1213-4 without Send to client or out of scope no link is made', async () => {
    const r = await insertRender('client_ready');
    expect(
      await createRenderLink(
        db(plainS),
        { projectId: pA, renderId: r.id, email: false },
        { env: ENV, emit },
      ),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect(
      await createRenderLink(
        db(listedS),
        { projectId: pA, renderId: r.id, email: false },
        { env: ENV, emit },
      ),
    ).toEqual({ ok: false, code: 'project_not_found' });
    expect(await links(r.id)).toHaveLength(0);
    const up = await db(plainS)
      .storage.from('renders')
      .upload(r.labelled, new Uint8Array([1, 2, 3]), { contentType: 'image/png' });
    expect(up.error).not.toBeNull();
  });

  it("two companies: B cannot read, make or write A's render links, nor read A's labelled image without a link", async () => {
    const r = await insertRender('client_ready');
    const out = await createRenderLink(
      db(s),
      { projectId: pA, renderId: r.id, email: false },
      { env: ENV, emit },
    );
    expect(out.ok).toBe(true);
    const seen = await db(bS).from('render_link').select('id').eq('render_id', r.id);
    expect(seen.data ?? []).toEqual([]);
    expect(
      await createRenderLink(
        db(bS),
        { projectId: pA, renderId: r.id, email: false },
        { env: ENV, emit },
      ),
    ).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    // B's own project with A's render id is not found either.
    expect(
      await createRenderLink(
        db(bS),
        { projectId: pB, renderId: r.id, email: false },
        { env: ENV, emit },
      ),
    ).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    const up = await db(bS)
      .storage.from('renders')
      .upload(`${tA}/${pA}/${randomUUID()}/labelled.png`, new Uint8Array([1]), {
        contentType: 'image/png',
      });
    expect(up.error).not.toBeNull();
    // A client-ready render of B with no link: its labelled path is not readable signed out.
    const rb = await insertRender('client_ready', pB, tB);
    expect(await readable(rb.labelled)).toBe(false);
    // The direct API call is refused without the gate header.
    const direct = await (anonDb({ gate: false }) as unknown as SupabaseClient<Database>).rpc(
      'resolve_render_link',
      {
        p_token_hash: '0'.repeat(64),
      },
    );
    expect(direct.error?.code).toBe('42501');
  });

  it('Q-0795 a locked company\'s link shows "This link isn\'t available" and its file is closed', async () => {
    const r = await insertRender('client_ready');
    const out = await createRenderLink(
      db(s),
      { projectId: pA, renderId: r.id, email: false },
      { env: ENV, emit },
    );
    if (!out.ok) throw new Error('link failed');
    const token = tokenOf(out.result.link);
    const [exempt] = await sql()<{ billing_exempt: boolean }[]>`
      select billing_exempt from public.tenant where id = ${tA}::uuid`;
    try {
      await sql()`update public.tenant set billing_exempt = false where id = ${tA}::uuid`;
      await sql()`
        insert into public.billing_account (tenant_id, stripe_customer_id, status, lapsed_at)
        values (${tA}::uuid, ${`cus_${randomUUID().replace(/-/g, '')}`}, 'unpaid', now() - interval '15 days')`;
      const res = await getLink(token);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: 'share_link_unavailable' } });
      expect(await readable(r.labelled)).toBe(false);
    } finally {
      await sql()`delete from public.billing_account where tenant_id = ${tA}::uuid`;
      await sql()`update public.tenant set billing_exempt = ${exempt!.billing_exempt} where id = ${tA}::uuid`;
    }
    expect((await getLink(token)).status).toBe(200);
  });

  describeTenantIsolation('render_link', {
    makeRow: async (tenantId, ctx) => {
      const project = ctx.projectIds[0]!;
      const [v] = await harnessSql()<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version)
        values (${project}::uuid, ${tenantId}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
      const renderId = randomUUID();
      await harnessSql()`
        insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status,
          output_path, preview_path, thumb_path)
        values (${renderId}::uuid, ${tenantId}::uuid, ${project}::uuid, ${v!.id}::uuid, 'standard', 'Daylight',
          ${randomInt(1, 1_000_000)}, 'client_ready', ${`${tenantId}/${project}/${renderId}/full.png`},
          ${`${tenantId}/${project}/${renderId}/1600.jpg`}, ${`${tenantId}/${project}/${renderId}/400.jpg`})`;
      return {
        tenant_id: tenantId,
        project_id: project,
        render_id: renderId,
        token_hash: randomBytes(32).toString('hex'),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      };
    },
  });
});
