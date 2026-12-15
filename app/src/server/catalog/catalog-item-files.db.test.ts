// EZD-2117 (AC-EZD-2117-1..4; S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"; S09
// Decision 9; vault/build/assumptions/EZD-1605.md Settled "Spec sheet PDF storage": "The media bucket, widened to
// application/pdf with the SOURCE_MAX_BYTES limit for PDFs (images keep 4,000,000 bytes); server-only write";
// CLAUDE.md rule 4): a catalog item keeps its spec sheet and its own texture/photo in the company catalog folder, and
// another company can neither read, replace nor delete them through the new policy (storage_media_catalog_file_insert).
// Expected values: SOURCE_MAX_BYTES 52,428,800 (architecture Storage buckets); 4,000,000 bytes for images (Q-0512 (a));
// thumbnails 256 px and textures at most 1024 px (assumptions EZD-1603 Settled "Image found on page").
// AC-EZD-2117-5 (the gate passes): the gate's test step runs this file with app/src/app/api/catalog/[id]/files.test.ts
// and the catalog drawer tests, after its database step applied 20261215150000_catalog_item_files.sql.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { uploadFile } from '../../lib/storage/upload';
import type { Database } from '../db/database.types';
import { projectPurgeHandler } from '../jobs/handlers/project-purge';
import { createCatalogItem, loadDrawerCatalog, loadItemDetail } from './catalog';
import { finishSpecSheetUpload, startSpecSheetUpload, storeItemTexture } from './catalog-files';

holdJobQueueSharedForFile();

const NO_MONEY = { seeCosts: false, seeSell: false };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n% spec sheet\n%%EOF\n');

async function png(width: number, height: number): Promise<Uint8Array> {
  const out = await sharp({ create: { width, height, channels: 3, background: { r: 180, g: 140, b: 90 } } })
    .png()
    .toBuffer();
  return new Uint8Array(out);
}

describe('EZD-2117 catalog item files', () => {
  let tenantA = '';
  let tenantB = '';
  let projectA = '';
  let editorMember: Member;
  let editor: Session; // view_projects, edit_catalog
  let viewer: Session; // view_projects only
  let stranger: Session; // company B, view_projects and edit_catalog
  let itemA = '';
  let itemB = '';
  let specPath = '';
  let texturePath = '';
  const uploaded: string[] = [];

  const objectRow = async (path: string) =>
    (await harnessSql()<{ size: string | null; mimetype: string | null }[]>`
      select metadata ->> 'size' as size, metadata ->> 'mimetype' as mimetype
      from storage.objects where bucket_id = 'media' and name = ${path}`)[0] ?? null;

  const newItem = async (tenant: string, name: string) =>
    (await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, width, depth, height)
      values (${tenant}::uuid, 'plumbing_fixtures', ${name}, 30, 22, 9) returning id`)[0]!.id;

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    [projectA] = await createProjects(tenantA, 1);
    editorMember = await createMember({ tenantId: tenantA, scope: 'all' });
    const v = await createMember({ tenantId: tenantA, scope: 'all' });
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantA, editorMember.membershipId, ['view_projects', 'edit_catalog', 'delete_projects']);
    await setPermissions(tenantA, v.membershipId, ['view_projects']);
    await setPermissions(tenantB, b.membershipId, ['view_projects', 'edit_catalog']);
    editor = await signIn(editorMember.email);
    viewer = await signIn(v.email);
    stranger = await signIn(b.email);
    itemA = await newItem(tenantA, 'Undermount sink, 30 in');
    itemB = await newItem(tenantB, 'Company B sink');
  }, 180000);

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'media'
          and (name like ${`${tenantA}/%`} or name like ${`${tenantB}/%`})`;
      const names = [...new Set([...uploaded, ...rows.map((r) => r.name)])];
      if (names.length > 0) await adminDb().storage.from('media').remove(names);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-2117-1 a chosen spec sheet PDF is stored in the item folder and the item detail answers its Open link', async () => {
    const started = await startSpecSheetUpload(db(editor), itemA, PDF_BYTES.byteLength);
    if (!('upload' in started)) throw new Error(`start refused: ${started.failed}`);
    expect(started.upload.bucket).toBe('media');
    expect(started.upload.path).toMatch(
      new RegExp(`^${tenantA}/tenant/catalog/items/${itemA}/[0-9a-f-]{36}\\.pdf$`),
    );
    uploaded.push(started.upload.path);
    await uploadFile(started.upload, new Blob([PDF_BYTES]), { contentType: 'application/pdf' });
    const done = await finishSpecSheetUpload(db(editor), itemA, started.upload.path, NO_MONEY);
    if (!('item' in done)) throw new Error(`finish refused: ${done.failed}`);
    specPath = started.upload.path;
    expect(done.item.specSheetUrl).toMatch(/^http.*\.pdf/);
    expect(await objectRow(specPath)).toEqual({ size: String(PDF_BYTES.byteLength), mimetype: 'application/pdf' });
    const [row] = await harnessSql()<{ spec_sheet_path: string | null }[]>`
      select spec_sheet_path from public.catalog_item where id = ${itemA}::uuid`;
    expect(row!.spec_sheet_path).toBe(specPath);
    // Every member of the company reads it (tenant-level media).
    const seen = await loadItemDetail(db(viewer), itemA, NO_MONEY);
    expect(seen?.specSheetUrl).toMatch(/^http.*\.pdf/);
    const opened = await fetch(seen!.specSheetUrl!);
    expect(opened.status).toBe(200);
    expect(new Uint8Array(await opened.arrayBuffer())).toEqual(PDF_BYTES);
  });

  it('AC-EZD-2117-1 a spec sheet over 52,428,800 bytes is refused before any upload', async () => {
    expect(await startSpecSheetUpload(db(editor), itemA, 52_428_801)).toEqual({ failed: 'file_too_large' });
    const ok = await startSpecSheetUpload(db(editor), itemA, 52_428_800);
    expect('upload' in ok).toBe(true);
  });

  it('AC-EZD-2117-1 a file that is not a PDF is refused and the item keeps its spec sheet', async () => {
    const started = await startSpecSheetUpload(db(editor), itemA, 64);
    if (!('upload' in started)) throw new Error('start refused');
    uploaded.push(started.upload.path);
    await uploadFile(started.upload, new Blob([new Uint8Array(64).fill(0x41)]), { contentType: 'application/pdf' });
    expect(await finishSpecSheetUpload(db(editor), itemA, started.upload.path, NO_MONEY)).toEqual({
      failed: 'file_type',
    });
    const [row] = await harnessSql()<{ spec_sheet_path: string | null }[]>`
      select spec_sheet_path from public.catalog_item where id = ${itemA}::uuid`;
    expect(row!.spec_sheet_path).toBe(specPath);
  });

  it('images keep 4,000,000 bytes in media: a larger picture is refused even through a signed upload', async () => {
    const started = await startSpecSheetUpload(db(editor), itemA, 4_000_001);
    if (!('upload' in started)) throw new Error('start refused');
    const big = new Uint8Array(4_000_001);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await expect(uploadFile(started.upload, new Blob([big]), { contentType: 'image/png' })).rejects.toThrow();
    expect(await objectRow(started.upload.path)).toBeNull();
  });

  it('a PDF is kept only in the catalog folder', async () => {
    const elsewhere = `${tenantA}/tenant/logo/${randomUUID()}.pdf`;
    const put = await adminDb()
      .storage.from('media')
      .upload(elsewhere, PDF_BYTES, { contentType: 'application/pdf' });
    expect(put.error).not.toBeNull();
    expect(await objectRow(elsewhere)).toBeNull();
  });

  it('AC-EZD-2117-2 a chosen photo becomes the item thumbnail (256 px) and its 3D texture (1024 px) in the item folder', async () => {
    const saved = await storeItemTexture(db(editor), itemA, await png(2000, 1500), NO_MONEY);
    if (!('item' in saved)) throw new Error(`texture refused: ${saved.failed}`);
    const [row] = await harnessSql()<{ thumb_path: string; texture_path: string }[]>`
      select thumb_path, texture_path from public.catalog_item where id = ${itemA}::uuid`;
    const folder = `^${tenantA}/tenant/catalog/items/${itemA}/[0-9a-f-]{36}`;
    expect(row!.thumb_path).toMatch(new RegExp(`${folder}-thumb\\.webp$`));
    expect(row!.texture_path).toMatch(new RegExp(`${folder}-texture\\.webp$`));
    texturePath = row!.texture_path;
    const thumb = await adminDb().storage.from('media').download(row!.thumb_path);
    const texture = await adminDb().storage.from('media').download(row!.texture_path);
    const thumbMeta = await sharp(Buffer.from(await thumb.data!.arrayBuffer())).metadata();
    const textureMeta = await sharp(Buffer.from(await texture.data!.arrayBuffer())).metadata();
    expect([thumbMeta.format, thumbMeta.width, thumbMeta.height]).toEqual(['webp', 256, 192]);
    expect([textureMeta.format, textureMeta.width, textureMeta.height]).toEqual(['webp', 1024, 768]);
    // The 3D scene draws the item's texture link (scene-3d/finishes.ts); the card shows its thumbnail link.
    expect(saved.item.textureUrl).toMatch(/-texture\.webp/);
    expect(saved.item.thumbUrl).toMatch(/-thumb\.webp/);
    const drawer = await loadDrawerCatalog(db(viewer), { withCost: false, withSell: false });
    expect(drawer.items.find((i) => i.id === itemA)?.thumbUrl).toMatch(/-thumb\.webp/);
  });

  it('AC-EZD-2117-2 a texture of another kind or over 4,000,000 bytes is refused', async () => {
    expect(await storeItemTexture(db(editor), itemA, PDF_BYTES, NO_MONEY)).toEqual({ failed: 'file_type' });
    const big = new Uint8Array(4_000_001);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(await storeItemTexture(db(editor), itemA, big, NO_MONEY)).toEqual({ failed: 'file_too_large' });
  });

  it('AC-EZD-2117-4 a member without Edit catalog cannot put a file in the item folder', async () => {
    const path = `${tenantA}/tenant/catalog/items/${itemA}/${randomUUID()}.pdf`;
    const signed = await viewer.serverDb.storage.from('media').createSignedUploadUrl(path);
    expect(signed.error).not.toBeNull();
    const put = await viewer.serverDb
      .storage.from('media')
      .upload(`${tenantA}/tenant/catalog/items/${itemA}/${randomUUID()}-thumb.webp`, new Uint8Array(16), {
        contentType: 'image/webp',
      });
    expect(put.error).not.toBeNull();
  });

  it('AC-EZD-2117-4 another company cannot read, replace or delete either file, nor add one to the item', async () => {
    for (const path of [specPath, texturePath]) {
      expect(path).not.toBe('');
      const link = await stranger.serverDb.storage.from('media').createSignedUrl(path, 60);
      expect(link.error).not.toBeNull();
      const got = await stranger.serverDb.storage.from('media').download(path);
      expect(got.error).not.toBeNull();
      const before = await objectRow(path);
      const replace = await stranger.serverDb
        .storage.from('media')
        .upload(path, path.endsWith('.pdf') ? PDF_BYTES : await png(8, 8), {
          contentType: path.endsWith('.pdf') ? 'application/pdf' : 'image/webp',
          upsert: true,
        });
      expect(replace.error).not.toBeNull();
      const signedReplace = await stranger.serverDb.storage.from('media').createSignedUploadUrl(path, { upsert: true });
      expect(signedReplace.error).not.toBeNull();
      await stranger.serverDb.storage.from('media').remove([path]);
      expect(await objectRow(path)).toEqual(before);
    }
    // Nor through the server helpers, nor into A's folder under its own item's name.
    expect(await startSpecSheetUpload(db(stranger), itemA, 100)).toEqual({ failed: 'catalog_item_not_found' });
    expect(await storeItemTexture(db(stranger), itemA, await png(8, 8), NO_MONEY)).toEqual({
      failed: 'catalog_item_not_found',
    });
    expect(await finishSpecSheetUpload(db(stranger), itemA, specPath, NO_MONEY)).toEqual({
      failed: 'catalog_item_not_found',
    });
    const planted = await stranger.serverDb
      .storage.from('media')
      .createSignedUploadUrl(`${tenantA}/tenant/catalog/items/${itemB}/${randomUUID()}.pdf`);
    expect(planted.error).not.toBeNull();
    // A's member cannot point A's item at B's folder either.
    const own = await startSpecSheetUpload(db(stranger), itemB, PDF_BYTES.byteLength);
    if (!('upload' in own)) throw new Error('B start refused');
    uploaded.push(own.upload.path);
    await uploadFile(own.upload, new Blob([PDF_BYTES]), { contentType: 'application/pdf' });
    expect(await finishSpecSheetUpload(db(editor), itemA, own.upload.path, NO_MONEY)).toEqual({
      failed: 'spec_sheet_invalid',
    });
    const rpc = await editor.serverDb.rpc('set_catalog_spec_sheet', { p_item: itemA, p_path: own.upload.path });
    expect(rpc.error?.code).toBe('P0001');
  });

  it('AC-EZD-2117-3 an item saved from a project read keeps its image after that project is deleted', async () => {
    const [job] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
      values (${tenantA}::uuid, ${projectA}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${editorMember.appUserId}::uuid)
      returning id`;
    // Where the read job stores the page image (jobs/ai-purposes/catalog-read.ts), and one project file for contrast.
    const folder = `${tenantA}/tenant/catalog/reads/${job!.id}`;
    const thumb = `${folder}/thumb.webp`;
    const texture = `${folder}/texture.webp`;
    const projectFile = `${tenantA}/${projectA}/views/${randomUUID()}/${randomUUID()}.webp`;
    for (const path of [thumb, texture, projectFile]) {
      const up = await adminDb().storage.from('media').upload(path, new Uint8Array(16), { contentType: 'image/webp' });
      expect(up.error).toBeNull();
    }
    const [read] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_read (tenant_id, project_id, created_by, job_id, mode, fields, confidence, thumb_path,
        texture_path)
      values (${tenantA}::uuid, ${projectA}::uuid, ${editorMember.appUserId}::uuid, ${job!.id}::uuid, 'link',
        '{}'::jsonb, '{}'::jsonb, ${thumb}, ${texture})
      returning id`;
    const saved = await createCatalogItem(
      db(editor),
      {
        readId: read!.id,
        projectId: projectA,
        library: true,
        name: 'Pull-down kitchen faucet',
        category: 'plumbing_fixtures',
        subcategory: null,
        brand: null,
        model: null,
        sku: null,
        finish: null,
        width: null,
        depth: null,
        height: null,
        leadTimeText: null,
        leadTimeDays: null,
        supplier: null,
        allowanceCategory: null,
        sourceUrl: null,
        installSpecs: {},
        aiConfidence: {},
      },
      NO_MONEY,
    );
    const id = saved!.item.id;
    const [p] = await harnessSql()<{ name: string }[]>`select name from public.project where id = ${projectA}::uuid`;
    const gone = await editor.serverDb.rpc('delete_project', {
      p_project: projectA,
      p_confirm_name: p!.name,
      p_ip: null as never,
    });
    expect(gone.error).toBeNull();
    // The purge job removes everything under <tenant>/<project>/.
    await projectPurgeHandler.run({
      payload: { projectId: projectA },
      job: { tenant_id: tenantA },
      timeLeft: () => 60_000,
    } as never);
    expect(await objectRow(projectFile)).toBeNull();
    expect(await objectRow(thumb)).not.toBeNull();
    expect(await objectRow(texture)).not.toBeNull();
    const item = await loadItemDetail(db(viewer), id, NO_MONEY);
    expect(item?.thumbUrl).toMatch(/thumb\.webp/);
    expect(item?.textureUrl).toMatch(/texture\.webp/);
    expect((await fetch(item!.thumbUrl!)).status).toBe(200);
  });
});
