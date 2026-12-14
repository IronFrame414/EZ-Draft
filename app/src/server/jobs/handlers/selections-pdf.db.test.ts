// EZD-1212 on the local stack (AC-EZD-1212-1 "The default PDF contains no prices"; W10 step 4; 08 Exports "Selections
// PDF"; vault/build/assumptions/EZD-1212.md Settled rows "Who downloads, and the Q-0209 box", "How and when the PDF is
// made", "Test for AC-EZD-1212-1").
//
// Fixture (the Settled test row): a client send whose finish offer names two catalog items carrying a unit cost and a
// sell price, an edge offer whose frozen choices carry the price difference total made from a rate per LF, and a
// design option of the project with internal cost lines. The client approves through the real route. Expected: the
// approval queues one `export` job { selections: { sentPackageId } }; the job writes one letter-size PDF at
// exports/<tenant>/<project>/selections/<send>.pdf whose pages are, in order, the cover (company name, license number,
// "Selections", project name, version label), the shared client-ready render (its name), "Products" (each offer's
// label and chosen item, brand · finish, the open offer under "Still open") and "Signature" ("Approved by {name} on
// {date} at {time}" in the client's time zone). Its text has no "$", none of the fixture amounts, no email and no IP.
// The new storage policy and the two functions get their two-company tests here (CLAUDE.md rule 4).
import { randomInt, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// EZD-1212: the approve route starts the job runner after a 200 (next/server after(), no request scope here).
vi.mock('../kick', () => ({ kickJobRunner: vi.fn() }));
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import { setPermissions } from '../../../../test-harness/permissions/grant';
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
} from '../../../../test-harness/rls/fixtures';
import { POST as APPROVE } from '../../../app/api/c/[token]/approve/route';
import { GET as CLIENT_PDF } from '../../../app/api/c/[token]/selections-pdf/route';
import { projectSelectionsPdfLink } from '../../sends/selections-pdf-file';
import { hashClientToken, newClientToken } from '../../sends/token';
import { getHandlers } from '../handlers';
import type { PdfExportResult } from './pdf-export';
import { selectionsPdfPath } from './selections-pdf';

// The fixture's money: none of these may reach the PDF, in any spelling.
const ITEM_COST = 1234.56;
const ITEM_SELL = 2345.67;
const EDGE_RATE = 87.65;
const EDGE_TOTAL = 1053.21;
const LINE_COST = 412.37;
const AMOUNTS = ['1234.56', '1,234.56', '2345.67', '2,345.67', '87.65', '1053.21', '1,053.21', '412.37', '1237.11'];

const PRINTED = 'Jo Hendricks';
const TZ = 'America/Chicago';

const address = () => `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;

async function png(w: number, h: number, rgb = { r: 20, g: 23, b: 28 }): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: { create: { width: w - 10, height: 2, channels: 4, background: { ...rgb, alpha: 1 } } }, left: 5, top: 7 },
    ])
    .png()
    .toBuffer();
}

async function pdfText(bytes: Uint8Array) {
  const pdf = await getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false }).promise;
  const pages: string[] = [];
  const sizes: number[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    sizes.push(page.view.slice(2));
    const items = (await page.getTextContent()).items as { str?: string }[];
    pages.push(items.map((i) => i.str ?? '').join(' ').replace(/\s+/g, ' '));
  }
  return { pages, sizes, all: pages.join(' ') };
}

describe('EZD-1212 Selections PDF', () => {
  let release: (() => Promise<void>) | undefined;
  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let pB = '';
  let sendId = '';
  let token = '';
  let jobId = '';
  let member: Session;
  let other: Session;
  const itemWhite = randomUUID();
  const itemBlack = randomUUID();
  const sinkItem = randomUUID();
  const renderId = randomUUID();
  const FINISH = randomUUID();
  const EDGE = randomUUID();
  const SINK = randomUUID();
  const files: { bucket: string; path: string }[] = [];

  async function put(bucket: string, path: string, bytes: Buffer, type: string) {
    const { error } = await adminDb().storage.from(bucket).upload(path, bytes, { contentType: type, upsert: true });
    if (error) throw error;
    files.push({ bucket, path });
  }

  async function runJob(id: string, tenant: string, project: string, sent: string) {
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { id, tenant_id: tenant, project_id: project, kind: 'export', attempts: 1, created_at: new Date().toISOString() },
      payload: handler.payload.parse({ selections: { sentPackageId: sent } }),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    return (outcome as { done: PdfExportResult }).done;
  }

  const clientPdf = (t: string) =>
    CLIENT_PDF(
      new Request(`http://localhost:3000/api/c/${t}/selections-pdf`, { headers: { 'x-forwarded-for': address() } }),
      { params: Promise.resolve({ token: t }) },
    );

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = await createProjects(tA, 2);
    [pB] = await createProjects(tB, 1);
    const sql = harnessSql();
    const logoPath = `${tA}/tenant/logo/${randomUUID()}.png`;
    await put('media', logoPath, await png(120, 40, { r: 30, g: 60, b: 200 }), 'image/png');
    await sql`update public.tenant set name = 'Worth Test Builders', license_no = 'CGC1530001', logo_path = ${logoPath}
      where id = ${tA}::uuid`;
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email) values (${tA}::uuid, ${PRINTED}, 'jo@example.com') returning id`;
    await sql`update public.project set name = 'Golfview Kitchen', customer_id = ${c.id}::uuid where id = ${pA}::uuid`;

    // Catalog items with a cost and a sell price, each with a thumbnail.
    for (const [id, name, finish] of [
      [itemWhite, 'Shaker Door', 'Arctic White'],
      [itemBlack, 'Slab Door', 'Ink Black'],
      [sinkItem, 'Farm Sink', 'Fireclay'],
    ] as const) {
      const thumb = `${tA}/catalog/${id}/thumb.png`;
      await put('media', thumb, await png(60, 60), 'image/png');
      await sql`
        insert into public.catalog_item (id, tenant_id, category, name, brand, finish, unit_cost, sell_price, thumb_path)
        values (${id}::uuid, ${tA}::uuid, 'hardware', ${name}, 'Northline', ${finish}, ${ITEM_COST}, ${ITEM_SELL}, ${thumb})`;
    }
    // The company's ogee profile and its section drawing.
    await sql`
      insert into public.edge_profile (tenant_id, key, name, section_svg, position)
      values (${tA}::uuid, 'ogee', 'Ogee', ${'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path d="M0 0H40V20H0Z" fill="#888"/></svg>'}, 4)
      on conflict (tenant_id, key) do nothing`;
    await sql`
      insert into public.edge_profile (tenant_id, key, name, section_svg, position)
      values (${tA}::uuid, 'eased', 'Eased', ${'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path d="M0 0H40V20H0Z"/></svg>'}, 0)
      on conflict (tenant_id, key) do nothing`;
    // A design option of the project with internal cost lines (company costs; never read by the PDF).
    await sql`
      insert into public.design_option_cost_line (tenant_id, project_id, option_id, item, qty, unit_cost, sort)
      values (${tA}::uuid, ${pA}::uuid, ${randomUUID()}::uuid, 'Beam labor', 3, ${LINE_COST}, 0)`;

    // A client-ready render with its preview.
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${pA}::uuid, ${tA}::uuid, '{}'::jsonb, 1, true, 3, now()) returning id`;
    const dir = `${tA}/${pA}/${renderId}`;
    await put(
      'renders',
      `${dir}/1600.jpg`,
      await sharp({ create: { width: 160, height: 90, channels: 3, background: { r: 200, g: 180, b: 150 } } })
        .jpeg()
        .toBuffer(),
      'image/jpeg',
    );
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, code, name, status,
        output_path, preview_path, thumb_path, cost_usd)
      values (${renderId}::uuid, ${tA}::uuid, ${pA}::uuid, ${v.id}::uuid, 'photoreal', 1, 'R01', 'Kitchen island view',
        'client_ready', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.14)`;

    // The send, frozen as the composer freezes it (the edge choice carries its price difference total).
    const shared = {
      renders: [{ renderId, thumbPath: `${dir}/400.jpg`, previewPath: `${dir}/1600.jpg` }],
      offers: [
        {
          offerId: FINISH,
          kind: 'finish',
          label: 'Cabinet doors',
          choices: [
            { key: itemWhite, label: 'Shaker Door', catalogItemId: itemWhite, brand: 'Northline', finish: 'Arctic White' },
            { key: itemBlack, label: 'Slab Door', catalogItemId: itemBlack, brand: 'Northline', finish: 'Ink Black' },
          ],
        },
        {
          offerId: EDGE,
          kind: 'edge_profile',
          label: 'Countertop edge · Island',
          pieceId: randomUUID(),
          choices: [
            { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
            { key: 'ogee', label: 'Ogee', priceDeltaTotal: EDGE_TOTAL },
          ],
        },
        {
          offerId: SINK,
          kind: 'finish',
          label: 'Sink',
          choices: [
            { key: sinkItem, label: 'Farm Sink', catalogItemId: sinkItem, brand: 'Northline', finish: 'Fireclay' },
            { key: itemBlack, label: 'Slab Door', catalogItemId: itemBlack },
          ],
        },
      ],
    };
    const made = newClientToken();
    token = made.token;
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared)
      values (${tA}::uuid, ${pA}::uuid, ${v.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${made.hash},
        now() + interval '30 days', ${sql.json(shared as never)})
      returning id`;
    sendId = row.id;
    // The live edge offer: the rate per LF the frozen total was made from (a sell price; on the live offer only).
    const profiles = await sql<{ id: string; key: string }[]>`
      select id, key from public.edge_profile where tenant_id = ${tA}::uuid and key in ('eased', 'ogee')`;
    const byKey = new Map(profiles.map((p) => [p.key, p.id]));
    await sql`
      insert into public.selection_offer (id, tenant_id, project_id, kind, subject_id, choices, price_deltas)
      values (${EDGE}::uuid, ${tA}::uuid, ${pA}::uuid, 'edge_profile', ${randomUUID()}::uuid,
        ${[byKey.get('eased')!, byKey.get('ogee')!]}::uuid[], ${[0, EDGE_RATE]}::numeric[])`;
    await sql`
      insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
      values (${tA}::uuid, ${pA}::uuid, ${sendId}::uuid, ${FINISH}::uuid, ${itemWhite}),
        (${tA}::uuid, ${pA}::uuid, ${sendId}::uuid, ${EDGE}::uuid, 'ogee')`;

    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, ['view_projects', 'send_to_client', 'export']);
    member = await signIn(m.email);
    const o = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, o.membershipId, ['view_projects', 'send_to_client', 'export']);
    other = await signIn(o.email);
  }, 240000);

  afterAll(async () => {
    try {
      const byBucket = new Map<string, string[]>();
      for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
      byBucket.set('exports', [...(byBucket.get('exports') ?? []), selectionsPdfPath(tA, pA, sendId)]);
      for (const [bucket, paths] of byBucket) await adminDb().storage.from(bucket).remove(paths);
      await adminDb().from('job').delete().in('tenant_id', [tA, tB]);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-1212-1 @smoke approval queues the job; the PDF has the cover, render, products and signature pages and no prices', async () => {
    // Before approval: nothing to download.
    expect((await clientPdf(token)).status).toBe(404);
    expect(await projectSelectionsPdfLink(member.serverDb, tA, pA, { seeSellPrices: false })).toEqual({ status: 'not_found' });

    const approved = await APPROVE(
      new Request(`http://localhost:3000/api/c/${token}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
        body: JSON.stringify({
          email: 'jo@example.com',
          printedName: PRINTED,
          signature: (await png(68, 16)).toString('base64'),
          timeZone: TZ,
        }),
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(approved.status).toBe(200);

    // The approval queued one export job for the send.
    const jobs = await harnessSql()<{ id: string; kind: string; payload: unknown; status: string }[]>`
      select id, kind, payload, status from public.job
      where tenant_id = ${tA}::uuid and project_id = ${pA}::uuid and payload ? 'selections'`;
    expect(jobs.map((j) => ({ kind: j.kind, payload: j.payload, status: j.status }))).toEqual([
      { kind: 'export', payload: { selections: { sentPackageId: sendId } }, status: 'queued' },
    ]);
    jobId = jobs[0]!.id;

    // Until the job writes the file the downloads say so.
    expect(await (await clientPdf(token)).json()).toEqual({ status: 'preparing' });

    const done = await runJob(jobId, tA, pA, sendId);
    const path = selectionsPdfPath(tA, pA, sendId);
    expect(done.files).toEqual([
      { name: 'Golfview Kitchen Selections Version 3.pdf', key: 'selections', sheets: [], bucket: 'exports', path },
    ]);
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    const pdf = await pdfText(new Uint8Array(await data.arrayBuffer()));

    // Letter size, four pages in order.
    expect(pdf.sizes).toEqual([
      [612, 792],
      [612, 792],
      [612, 792],
      [612, 792],
    ]);
    const [cover, render, products, signature] = pdf.pages as [string, string, string, string];
    for (const s of ['Worth Test Builders', 'License CGC1530001', 'Selections', 'Golfview Kitchen', 'Version 3'])
      expect(cover).toContain(s);
    expect(render).toContain('Kitchen island view');
    // ';' and '·' are drawn as outlines in the mono font (scope-text.ts), so they do not read back as text.
    expect(render).toContain('For illustration');
    expect(render).toContain('drawings govern');
    expect(products).toContain('Products');
    for (const s of ['Cabinet doors', 'Shaker Door', 'Northline', 'Arctic White', 'Countertop edge', 'Island', 'Ogee'])
      expect(products).toContain(s);
    // Only the chosen items: the slab door was offered, not chosen.
    expect(products).not.toContain('Slab Door');
    expect(products).toContain('Still open');
    expect(products.slice(products.indexOf('Still open'))).toContain('Sink');
    expect(signature).toContain('Signature');
    expect(signature).toContain(PRINTED);
    const [set] = await harnessSql()<{ approved_at: Date }[]>`
      select approved_at from public.selection_set where sent_package_id = ${sendId}::uuid`;
    const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ })
      .format(set!.approved_at);
    const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ })
      .format(set!.approved_at);
    expect(signature).toContain(`Approved by ${PRINTED} on ${date} at ${time}`);

    // The fixture holds every amount it must not print.
    const [rate] = await harnessSql()<{ r: string }[]>`
      select price_deltas[2]::text as r from public.selection_offer where id = ${EDGE}::uuid`;
    expect(rate!.r).toBe('87.65');
    // AC-EZD-1212-1: no prices.
    expect(pdf.all).not.toContain('$');
    for (const amount of AMOUNTS) expect(pdf.all).not.toContain(amount);
    // No email and no IP.
    expect(pdf.all.toLowerCase()).not.toContain('jo@example.com');
    expect(pdf.all).not.toContain('203.0.113.9');
  }, 120000);

  it('is safe to run twice', async () => {
    await expectSafeToRunTwice('export', {
      payload: { selections: { sentPackageId: sendId } },
      job: { id: randomUUID(), tenant_id: tA, project_id: pA },
    });
  }, 120000);

  it('a job of another company naming the send finds nothing', async () => {
    await expect(runJob(randomUUID(), tB, pA, sendId)).rejects.toMatchObject({ code: 'project_not_found' });
  }, 60000);

  it('the client gets a signed link to the file; a bad, unknown or unapproved link gets none', async () => {
    const res = await clientPdf(token);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { status: string; url: string };
    expect(Object.keys(body).sort()).toEqual(['status', 'url']);
    expect(body.status).toBe('ready');
    const file = await fetch(body.url);
    expect(file.status).toBe(200);
    expect(new TextDecoder().decode((await file.arrayBuffer()).slice(0, 5))).toBe('%PDF-');

    expect((await clientPdf('not-a-token')).status).toBe(404);
    expect((await clientPdf(newClientToken().token)).status).toBe(404);
    // An unapproved send of the same company.
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      select model_version_id as id from public.sent_package where id = ${sendId}::uuid`;
    const fresh = newClientToken();
    await sql`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tA}::uuid, ${pA2}::uuid, ${v!.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${fresh.hash},
        now() + interval '30 days')`.catch(() => undefined);
    expect((await clientPdf(fresh.token)).status).toBe(404);
  }, 60000);

  it('client_selections_pdf answers only for an approved send behind a live link, and only to anon', async () => {
    const hash = hashClientToken(token);
    const anon = await anonDb({ gate: true }).rpc('client_selections_pdf', { p_token_hash: hash });
    expect(anon.error).toBeNull();
    expect(anon.data).toEqual({
      tenantId: tA,
      projectId: pA,
      sentPackageId: sendId,
      projectName: 'Golfview Kitchen',
      versionNo: 3,
      revNo: null,
    });
    const signedIn = await other.serverDb.rpc('client_selections_pdf', { p_token_hash: hash });
    expect(signedIn.error).not.toBeNull();
    await harnessSql()`update public.sent_package set revoked_at = now() where id = ${sendId}::uuid`;
    try {
      expect((await anonDb({ gate: true }).rpc('client_selections_pdf', { p_token_hash: hash })).data).toBeNull();
      expect((await clientPdf(token)).status).toBe(404);
    } finally {
      await harnessSql()`update public.sent_package set revoked_at = null where id = ${sendId}::uuid`;
    }
  }, 60000);

  it("a member's own session signs the file of the project's newest approved send", async () => {
    const link = await projectSelectionsPdfLink(member.serverDb, tA, pA, { seeSellPrices: false });
    expect(link).toMatchObject({
      status: 'ready',
      name: 'Golfview Kitchen Selections Version 3.pdf',
      sentPackageId: sendId,
    });
    expect((await fetch((link as { url: string }).url)).status).toBe(200);
    // A project with no approved send.
    expect(await projectSelectionsPdfLink(member.serverDb, tA, pA2, { seeSellPrices: false })).toEqual({ status: 'not_found' });
  }, 60000);

  it('a member of the company without Send to client cannot read the file from storage', async () => {
    const n = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, n.membershipId, ['view_projects', 'export']);
    const viewer = await signIn(n.email);
    const signed = await viewer.serverDb.storage.from('exports').createSignedUrl(selectionsPdfPath(tA, pA, sendId), 60);
    expect(signed.data?.signedUrl ?? null).toBeNull();
  }, 60000);

  describe('two companies', () => {
    it('two companies: B cannot find or read A’s selections PDF', async () => {
      const r = await other.serverDb.rpc('project_selections_pdf', { p_project: pA });
      expect(r.error).toBeNull();
      expect(r.data).toBeNull();
      const own = await other.serverDb.rpc('project_selections_pdf', { p_project: pB });
      expect(own.data).toEqual({ sentPackageId: null });
      const path = selectionsPdfPath(tA, pA, sendId);
      expect(await projectSelectionsPdfLink(other.serverDb, tA, pA, { seeSellPrices: false })).toEqual({ status: 'not_found' });
      const signB = await other.serverDb.storage.from('exports').createSignedUrl(path, 60);
      expect(signB.data?.signedUrl ?? null).toBeNull();
      const readB = await other.serverDb.storage.from('exports').download(path);
      expect(readB.data).toBeNull();
      // A's member reads it with their own session; the signature folder stays closed to them.
      const signA = await member.serverDb.storage.from('exports').createSignedUrl(path, 60);
      expect(signA.error).toBeNull();
      const [set] = await harnessSql()<{ signature_path: string }[]>`
        select signature_path from public.selection_set where sent_package_id = ${sendId}::uuid`;
      const sig = await member.serverDb.storage.from('exports').createSignedUrl(set!.signature_path, 60);
      expect(sig.data?.signedUrl ?? null).toBeNull();
      // project_selections_pdf is not for anon.
      expect((await anonDb({ gate: true }).rpc('project_selections_pdf', { p_project: pA })).error).not.toBeNull();
    });
  });
});
