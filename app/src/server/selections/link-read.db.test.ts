// EZD-3130 AC-EZD-3130-1, -2, -3 (2.5D build spec "Selections and materials > Sources": "Supplier links: the image and
// size are pulled from the product page where the page allows it, else entered by hand"; ticket "The page price the
// read may return is not shown or stored on the selection"; CLAUDE.md rules 4 and 5; vault/build/assumptions/
// EZD-3130.md). Against the local stack, under real sessions. The recorded product page
// (server/ai/test-harness/recordings/product-page.ts) is served from a loopback fixture server and Claude answers with
// the stub reply, so no test reaches a supplier site or a model. Expected values come from that recording: the name
// "Pull-down kitchen faucet, 1 handle", W x D x H 2.25 x 9.75 x 17.5 in., the page price $289.00, and the og:image.
import type { SupabaseClient } from '@supabase/supabase-js';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeAiTestContext } from '../../../test-harness/ai/context';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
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
import { productImageInputOf } from '../../editor/inspector/product-image-form';
import { tilePlankInputOf, EMPTY_TILE_PLANK_FORM } from '../../editor/inspector/tile-plank-form';
import { parseSelectionInput } from '../../lib/selections/material-selection';
import {
  PRODUCT_IMAGE_PATH,
  PRODUCT_PAGE_HTML,
  PRODUCT_PAGE_PATH,
} from '../ai/test-harness/recordings/product-page';
import type { Database } from '../db/database.types';
import { catalogReadPagePurpose } from '../jobs/ai-purposes/catalog-read';
import { startCatalogLinkRead } from '../catalog/read-link';
import { readImageBytes, readSelectionLink } from './link-read';
import { saveProductImage } from './product-images';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to after its
// last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

const isWebp = (b: Uint8Array) =>
  String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' &&
  String.fromCharCode(...b.subarray(8, 12)) === 'WEBP';

async function insertJob(tenantId: string, projectId: string, createdBy: string) {
  const [row] = await harnessSql()<{ id: string; created_at: string }[]>`
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
    values (${tenantId}::uuid, ${projectId}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${createdBy}::uuid)
    returning id, created_at::text`;
  return { id: row!.id, created_at: new Date(row!.created_at).toISOString() };
}

describe('EZD-3130 selections from a supplier link', () => {
  let server: http.Server;
  let base = '';
  let pageUrl = '';
  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let sA: Session;
  let sB: Session;
  let a: { appUserId: string; email: string; membershipId: string };
  let readId = '';
  let texturePath = '';

  beforeAll(async () => {
    const png = await sharp({
      create: { width: 600, height: 400, channels: 3, background: '#808080' },
    })
      .png()
      .toBuffer();
    server = http.createServer((req, res) => {
      if (req.url === PRODUCT_PAGE_PATH) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(PRODUCT_PAGE_HTML);
      } else if (req.url === PRODUCT_IMAGE_PATH) {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(png);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    pageUrl = `${base}${PRODUCT_PAGE_PATH}`;
    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = (await createProjects(tA, 2)) as [string, string];
    await createProjects(tB, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    // A has See company costs too: the selection answers still carry no price.
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model', 'see_company_costs']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model', 'see_company_costs']);
    sA = await signIn(a.email);
    sB = await signIn(b.email);

    // The recorded read, run as the job runs it, for member A on project A.
    const job = await insertJob(tA, pA, a.appUserId);
    const ctx = makeAiTestContext({
      job: {
        id: job.id,
        tenant_id: tA,
        project_id: pA,
        created_by: a.appUserId,
        created_at: job.created_at,
      },
    });
    const out = await catalogReadPagePurpose.run(ctx, { url: pageUrl });
    readId = out.readId;
    texturePath = `${tA}/tenant/catalog/reads/${job.id}/texture.webp`;
  }, 60000);

  afterAll(async () => {
    try {
      await new Promise<void>((done) => server.close(() => done()));
      const { data } = await adminDb()
        .from('material_selection')
        .select('data')
        .eq('tenant_id', tA);
      const paths = (data ?? [])
        .map((r) => (r.data as { imagePath?: string | null }).imagePath)
        .filter((p): p is string => typeof p === 'string');
      if (paths.length > 0) await adminDb().storage.from('media').remove(paths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const rowOf = async (id: string) => {
    const { data, error } = await adminDb()
      .from('material_selection')
      .select('kind, name, data')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  };

  it('AC-EZD-3130-1 the recorded read answers the name, the size and an image link, and no price', async () => {
    const read = await readSelectionLink(db(sA), pA, readId);
    expect(read).not.toBeNull();
    expect(Object.keys(read!).sort()).toEqual([
      'height',
      'imageUrl',
      'name',
      'readId',
      'sourceUrl',
      'width',
    ]);
    expect(read).toMatchObject({
      readId,
      sourceUrl: pageUrl,
      name: 'Pull-down kitchen faucet, 1 handle',
      width: 2.25,
      height: 17.5,
    });
    expect(typeof read!.imageUrl).toBe('string');
    // The page price (289) is in no value; the image link's token is random, so values are compared, not text.
    expect(Object.values(read!)).not.toContain(289);
  });

  it('AC-EZD-3130-1 saving with the read stores the name, the size, the link and its own copy of the image', async () => {
    const record = productImageInputOf({
      productName: 'Pull-down kitchen faucet, 1 handle',
      width: '2 1/4"',
      height: `1' 5 1/2"`,
      link: pageUrl,
    })!;
    const r = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: null,
      selection: record,
      bytes: null,
      readId,
    });
    if (!r.ok) throw new Error(`refused: ${r.code}`);
    const row = await rowOf(r.value.id);
    expect(row.kind).toBe('product_image');
    const data = row.data as Record<string, unknown>;
    expect(data).toMatchObject({
      width: 2.25,
      height: 17.5,
      productName: 'Pull-down kitchen faucet, 1 handle',
      link: pageUrl,
    });
    expect(Object.keys(data).sort()).toEqual([
      'height',
      'imagePath',
      'link',
      'productName',
      'width',
    ]);
    const path = data.imagePath as string;
    expect(path.startsWith(`${tA}/${pA}/selections/${r.value.id}/`)).toBe(true);
    expect(path).not.toBe(texturePath);
    const got = await adminDb().storage.from('media').download(path);
    expect(got.error).toBeNull();
    expect(isWebp(new Uint8Array(await got.data!.arrayBuffer()))).toBe(true);
  });

  it('AC-EZD-3130-1 a tile or plank keeps the link it was read from; the page height is its length', async () => {
    const input = tilePlankInputOf({
      ...EMPTY_TILE_PLANK_FORM,
      name: 'Pull-down kitchen faucet, 1 handle',
      width: '2 1/4"',
      length: `1' 5 1/2"`,
      link: pageUrl,
    })!;
    const r = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: null,
      selection: input,
      bytes: null,
      readId,
    });
    if (!r.ok) throw new Error(`refused: ${r.code}`);
    const data = (await rowOf(r.value.id)).data as Record<string, unknown>;
    expect(data).toMatchObject({ width: 2.25, length: 17.5, link: pageUrl });
    expect(typeof data.imagePath).toBe('string');
  });

  it('AC-EZD-3130-2 a read with no size and no image answers nulls, and a new selection still needs a photo', async () => {
    const job = await insertJob(tA, pA, a.appUserId);
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_read (tenant_id, project_id, created_by, job_id, mode, source_url, fields)
      values (${tA}::uuid, ${pA}::uuid, ${a.appUserId}::uuid, ${job.id}::uuid, 'link', 'https://shop.example.com/oak',
        ${harnessSql().json({ name: 'Natural oak plank' })})
      returning id`;
    const read = await readSelectionLink(db(sA), pA, row!.id);
    expect(read).toEqual({
      readId: row!.id,
      sourceUrl: 'https://shop.example.com/oak',
      name: 'Natural oak plank',
      width: null,
      height: null,
      imageUrl: null,
    });
    expect(await readImageBytes(db(sA), pA, row!.id)).toEqual({ ok: false, code: 'no_image' });
    const input = tilePlankInputOf({
      ...EMPTY_TILE_PLANK_FORM,
      name: 'Natural oak plank',
      width: '7"',
      length: '48"',
    })!;
    const r = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: null,
      selection: input,
      bytes: null,
      readId: row!.id,
    });
    expect(r).toEqual({ ok: false, code: 'file_required' });
  });

  it('AC-EZD-3130-3 an address that is not http or https is refused before any job is queued', async () => {
    const count = async () => {
      const [{ n }] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.job where tenant_id = ${tA}::uuid`;
      return n;
    };
    const before = await count();
    for (const url of [
      'ftp://shop.example.com/p',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'mailto:sales@shop.example.com',
    ]) {
      expect(await startCatalogLinkRead(db(sA), pA, url, { kick: () => {} })).toEqual({
        refused: 'invalid_url',
      });
    }
    expect(await count()).toBe(before);
  });

  it('AC-EZD-3130-3 the selection row carries no price: a price key is refused by the parser and the table', async () => {
    const record = {
      kind: 'product_image',
      name: 'Faucet',
      data: {
        imagePath: null,
        width: 2.25,
        height: 17.5,
        productName: 'Faucet',
        link: null,
        price: 289,
      },
    };
    expect(parseSelectionInput(record)).toBeNull();
    const tile = {
      ...tilePlankInputOf({ ...EMPTY_TILE_PLANK_FORM, name: 'T', width: '12"', length: '24"' })!,
    };
    const insert = (data: unknown) =>
      adminDb()
        .from('material_selection')
        .insert({
          tenant_id: tA,
          project_id: pA,
          kind: 'tile_plank',
          name: 'T',
          data: data as never,
        });
    const priced = await insert({ ...tile.data, link: pageUrl, price: 289 });
    expect(priced.error?.code).toBe('23514');
    const badLink = await insert({ ...tile.data, link: 'ftp://shop.example.com/p' });
    expect(badLink.error?.code).toBe('23514');
    const noLink = await insert(tile.data);
    expect(noLink.error).toBeNull();
  });

  it('AC-EZD-3130-3 a member of another company cannot read the read row or its image, or save from it', async () => {
    const { data: rows } = await db(sB).from('catalog_read').select('id').eq('id', readId);
    expect(rows ?? []).toEqual([]);
    expect(await readSelectionLink(db(sB), pA, readId)).toBeNull();
    expect(await readImageBytes(db(sB), pA, readId)).toEqual({ ok: false, code: 'read_not_found' });
    const download = await db(sB).storage.from('media').download(texturePath);
    expect(download.data).toBeNull();
    const signed = await db(sB).storage.from('media').createSignedUrl(texturePath, 60);
    expect(signed.data).toBeNull();
    const record = productImageInputOf({
      productName: 'Faucet',
      width: '2"',
      height: '17"',
      link: '',
    })!;
    const r = await saveProductImage(db(sB), {
      projectId: pA,
      selectionId: null,
      selection: record,
      bytes: null,
      readId,
    });
    expect(r.ok).toBe(false);
    // Company A's own member can, but not from another project of A.
    expect(await readSelectionLink(db(sA), pA2, readId)).toBeNull();
    const own = await readImageBytes(db(sA), pA, readId);
    expect(own.ok).toBe(true);
  });
});
