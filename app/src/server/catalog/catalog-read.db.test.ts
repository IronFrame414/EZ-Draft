// EZD-1603 (AC-EZD-1603-1 "A recorded product page served by the fixture server fills the fields with confidence dots";
// vault/build/assumptions/EZD-1603.md Settled "Where the read result goes" (RLS on tenant and creator, two-company
// test), "Model and purposes" (run-twice test), "Retries", "Image found on page"; CLAUDE.md rules 4 and 5). The
// recorded page (server/ai/test-harness/recordings/product-page.ts) is served from a loopback fixture server and
// Claude answers with the stub reply. Expected values come from that recording: all eight rows read, so 8 fields
// filled; W x D x H 2.25 x 9.75 x 17.5 marked check ("Depth read as spout reach"), Lead time a guess ("From banner,
// not spec table"), the others high; page price $289.00 as page_cost; the og:image re-encoded to a 256 px WebP thumb.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeAiTestContext } from '../../../test-harness/ai/context';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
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
import {
  PRODUCT_IMAGE_PATH,
  PRODUCT_PAGE_HTML,
  PRODUCT_PAGE_PATH,
} from '../ai/test-harness/recordings/product-page';
import { JobError } from '../jobs/errors';
import { catalogReadPagePurpose, catalogReadTextPurpose } from '../jobs/ai-purposes/catalog-read';
import { readCatalogRead } from './read-link';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

async function insertJob(tenantId: string, projectId: string, createdBy: string): Promise<{ id: string; created_at: string }> {
  const [row] = await harnessSql()<{ id: string; created_at: string }[]>`
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
    values (${tenantId}::uuid, ${projectId}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${createdBy}::uuid)
    returning id, created_at::text`;
  return { id: row.id, created_at: new Date(row.created_at).toISOString() };
}

describe('EZD-1603 catalog_read', () => {
  describeTenantIsolation('catalog_read', {
    makeRow: async (t, ctx) => {
      const job = await insertJob(t, ctx.projectIds[0], ctx.member.appUserId);
      return {
        tenant_id: t,
        project_id: ctx.projectIds[0],
        created_by: ctx.member.appUserId,
        job_id: job.id,
        mode: 'link',
        source_url: 'https://shop.example.com/p',
        page_cost: 289,
      };
    },
  });

  let server: http.Server;
  let base = '';
  let png: Buffer;
  let tenant = '';
  let project = '';
  let creator: { appUserId: string; email: string };
  let other: { appUserId: string; email: string };

  beforeAll(async () => {
    png = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#202020' } }).png().toBuffer();
    server = http.createServer((req, res) => {
      if (req.url === PRODUCT_PAGE_PATH) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(PRODUCT_PAGE_HTML);
      } else if (req.url === PRODUCT_IMAGE_PATH) {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(png);
      } else if (req.url === '/blocked') {
        res.writeHead(403, { 'content-type': 'text/html' });
        res.end('<h1>Access Denied</h1>');
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    tenant = await createTenant();
    [project] = await createProjects(tenant, 1);
    creator = await createMember({ tenantId: tenant, scope: 'all' });
    other = await createMember({ tenantId: tenant, scope: 'all' });
  }, 60000);

  afterAll(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    await cleanup();
    await closeHarness();
  });

  const ctxFor = (job: { id: string; created_at: string }) =>
    makeAiTestContext({
      job: { id: job.id, tenant_id: tenant, project_id: project, created_by: creator.appUserId, created_at: job.created_at },
    });

  it('AC-EZD-1603-1: the recorded page fills the eight rows with confidence, the price and the image', async () => {
    const job = await insertJob(tenant, project, creator.appUserId);
    const out = await catalogReadPagePurpose.run(ctxFor(job), { url: `${base}${PRODUCT_PAGE_PATH}` });
    expect(out.filled).toBe(8);
    expect(Object.keys(out).sort()).toEqual(['elapsedMs', 'filled', 'readId']);

    const [row] = await harnessSql()<
      { fields: unknown; confidence: unknown; page_cost: string; mode: string; source_url: string; thumb_path: string; texture_path: string; job_id: string }[]
    >`select fields, confidence, page_cost::text, mode, source_url, thumb_path, texture_path, job_id
      from public.catalog_read where id = ${out.readId}::uuid`;
    expect(row.job_id).toBe(job.id);
    expect(row.mode).toBe('link');
    expect(row.source_url).toBe(`${base}${PRODUCT_PAGE_PATH}`);
    expect(row.page_cost).toBe('289.00');
    expect(row.fields).toEqual({
      name: 'Pull-down kitchen faucet, 1 handle',
      brand: 'Larkspur',
      model: '7594-MB',
      width: 2.25,
      depth: 9.75,
      height: 17.5,
      finish: 'Matte black',
      leadTime: 'Ships in 2–4 days',
      category: 'plumbing_fixtures',
      subcategory: 'faucet',
    });
    expect(row.confidence).toEqual({
      name: { level: 'high', reason: null },
      brand: { level: 'high', reason: null },
      model: { level: 'high', reason: null },
      size: { level: 'check', reason: 'Depth read as spout reach' },
      finish: { level: 'high', reason: null },
      price: { level: 'high', reason: null },
      leadTime: { level: 'guess', reason: 'From banner, not spec table' },
      category: { level: 'high', reason: null },
    });
    expect(row.thumb_path).toBe(`${tenant}/tenant/catalog/reads/${job.id}/thumb.webp`);
    expect(row.texture_path).toBe(`${tenant}/tenant/catalog/reads/${job.id}/texture.webp`);
    const thumb = await adminDb().storage.from('media').download(row.thumb_path);
    expect(thumb.error).toBeNull();
    const meta = await sharp(Buffer.from(await thumb.data!.arrayBuffer())).metadata();
    expect(meta.format).toBe('webp');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(256);
  });

  it('is safe to run twice: one row, the same output', async () => {
    const job = await insertJob(tenant, project, creator.appUserId);
    await expectSafeToRunTwice('ai_read', {
      payload: { purpose: 'catalog.read_page', input: { url: `${base}${PRODUCT_PAGE_PATH}` } },
      job: { id: job.id, tenant_id: tenant, project_id: project, created_by: creator.appUserId, created_at: job.created_at },
    });
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.catalog_read where job_id = ${job.id}::uuid`;
    expect(n).toBe(1);
  });

  it('the pasted text read is safe to run twice too', async () => {
    // EZD-1604: the pasted text is a jobs bucket object (Settled "Pasted text and screenshots as job input").
    const job = await insertJob(tenant, project, creator.appUserId);
    const path = `${tenant}/${project}/${job.id}/in/text.txt`;
    const up = await adminDb()
      .storage.from('jobs')
      .upload(path, new TextEncoder().encode('Pull-down kitchen faucet, 1 handle. Larkspur 7594-MB.'), {
        contentType: 'text/plain; charset=utf-8',
        upsert: true,
      });
    expect(up.error).toBeNull();
    await expectSafeToRunTwice('ai_read', {
      payload: {
        purpose: 'catalog.read_text',
        input: { text: { bucket: 'jobs', path }, sourceUrl: 'https://shop.example.com/p' },
      },
      job: { id: job.id, tenant_id: tenant, project_id: project, created_by: creator.appUserId, created_at: job.created_at },
    });
    const rows = await harnessSql()<{ mode: string; thumb_path: string | null; source_url: string | null }[]>`
      select mode, thumb_path, source_url from public.catalog_read where job_id = ${job.id}::uuid`;
    expect(rows).toEqual([{ mode: 'text', thumb_path: null, source_url: 'https://shop.example.com/p' }]);
  });

  it('the screenshot read is safe to run twice too, and stores no thumbnail', async () => {
    const job = await insertJob(tenant, project, creator.appUserId);
    const path = `${tenant}/${project}/${job.id}/in/screenshot.png`;
    const up = await adminDb().storage.from('jobs').upload(path, png, { contentType: 'image/png', upsert: true });
    expect(up.error).toBeNull();
    await expectSafeToRunTwice('ai_read', {
      payload: { purpose: 'catalog.read_screenshot', input: { image: { bucket: 'jobs', path }, mediaType: 'image/png' } },
      job: { id: job.id, tenant_id: tenant, project_id: project, created_by: creator.appUserId, created_at: job.created_at },
    });
    const rows = await harnessSql()<{ mode: string; thumb_path: string | null; page_cost: string }[]>`
      select mode, thumb_path, page_cost::text from public.catalog_read where job_id = ${job.id}::uuid`;
    expect(rows).toEqual([{ mode: 'screenshot', thumb_path: null, page_cost: '289.00' }]);
  });

  it('a refused address and a blocked page fail at once, with no retry and no row', async () => {
    for (const [url, code] of [
      ['http://10.0.0.1/p', 'page_refused'],
      ['http://169.254.169.254/latest/meta-data', 'page_refused'],
      [`${base}/blocked`, 'page_blocked'],
    ] as const) {
      const job = await insertJob(tenant, project, creator.appUserId);
      const err = await catalogReadPagePurpose.run(ctxFor(job), { url }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(JobError);
      expect((err as JobError).code).toBe(code);
      expect((err as JobError).retry).toBe(false);
      const [{ n }] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.catalog_read where job_id = ${job.id}::uuid`;
      expect(n).toBe(0);
    }
  });

  it('EZD-1604: a text read whose object is gone or outside the company fails at once, with no row', async () => {
    for (const [path, code] of [
      [`${tenant}/${project}/missing/in/text.txt`, 'text_missing'],
      [`00000000-0000-4000-8000-000000000000/${project}/x/in/text.txt`, 'invalid_payload'],
    ] as const) {
      const job = await insertJob(tenant, project, creator.appUserId);
      const err = await catalogReadTextPurpose.run(ctxFor(job), { text: { bucket: 'jobs', path } }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(JobError);
      expect((err as JobError).code).toBe(code);
      expect((err as JobError).retry).toBe(false);
      const [{ n }] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.catalog_read where job_id = ${job.id}::uuid`;
      expect(n).toBe(0);
    }
  });

  describe('who sees a read', () => {
    let readId = '';
    let creatorSession: Session;
    let otherSession: Session;

    beforeAll(async () => {
      const job = await insertJob(tenant, project, creator.appUserId);
      readId = (await catalogReadPagePurpose.run(ctxFor(job), { url: `${base}${PRODUCT_PAGE_PATH}` })).readId;
      creatorSession = await signIn(creator.email);
      otherSession = await signIn(other.email);
    }, 60000);

    it('only the member who started it reads it; the page price only with See company costs', async () => {
      const mine = await readCatalogRead(creatorSession.serverDb as never, readId, { seeCosts: true });
      expect(mine?.fields.name).toBe('Pull-down kitchen faucet, 1 handle');
      expect(mine?.pageCost).toBe(289);
      expect(mine?.thumbUrl).toMatch(/^http/);
      const noCost = await readCatalogRead(creatorSession.serverDb as never, readId, { seeCosts: false });
      expect(noCost).not.toHaveProperty('pageCost');
      expect(await readCatalogRead(otherSession.serverDb as never, readId, { seeCosts: true })).toBeNull();
    });

    it('without See company costs the price row confidence is left out with the page price', async () => {
      const job = await insertJob(tenant, project, creator.appUserId);
      const { readId: id } = await catalogReadPagePurpose.run(ctxFor(job), { url: `${base}${PRODUCT_PAGE_PATH}` });
      await harnessSql()`
        update public.catalog_read
        set confidence = jsonb_set(confidence, '{price}', '{"level":"guess","reason":"Price $289.00 from a banner"}')
        where id = ${id}::uuid`;
      const noCost = await readCatalogRead(creatorSession.serverDb as never, id, { seeCosts: false });
      expect(noCost).not.toHaveProperty('pageCost');
      expect(noCost?.confidence).not.toHaveProperty('price');
      expect(noCost?.confidence.size?.reason).toBe('Depth read as spout reach');
      expect(JSON.stringify(noCost)).not.toContain('$289');
      const withCost = await readCatalogRead(creatorSession.serverDb as never, id, { seeCosts: true });
      expect(withCost?.pageCost).toBe(289);
      expect(withCost?.confidence.price?.reason).toBe('Price $289.00 from a banner');
    });

    it('a member cannot insert or update a read; another member cannot delete it, the creator can', async () => {
      const job = await insertJob(tenant, project, creator.appUserId);
      const ins = await creatorSession.serverDb.from('catalog_read').insert({
        tenant_id: tenant,
        project_id: project,
        created_by: creator.appUserId,
        job_id: job.id,
        mode: 'link',
      });
      expect(ins.error?.code).toBe('42501');
      const upd = await creatorSession.serverDb.from('catalog_read').update({ page_cost: 1 }).eq('id', readId).select('id');
      expect(upd.error === null ? upd.data : upd.error.code).toEqual(upd.error === null ? [] : '42501');

      const theirs = await otherSession.serverDb.from('catalog_read').delete().eq('id', readId).select('id');
      expect(theirs.data ?? []).toEqual([]);
      const own = await creatorSession.serverDb.from('catalog_read').delete().eq('id', readId).select('id');
      expect(own.error).toBeNull();
      expect(own.data).toEqual([{ id: readId }]);
    });
  });
});
