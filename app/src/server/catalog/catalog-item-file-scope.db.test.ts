// EZD-2164 (security audit 2026-12-17 N4, vault/plans/audit-security-2026-12-17.md; AC-EZD-2164-1..3; CLAUDE.md
// rule 4): the files of a catalog item saved to one project (spec sheet PDF, thumbnail, texture; EZD-2117) are read
// through Storage only by members who can see that project, the scope the item row itself has
// (catalog_item_select). Company-wide items' files keep the company read. Another company reads neither kind.
// Migration: supabase/migrations/20261217150000_catalog_item_file_read_scope.sql (the restrictive select policy
// storage_media_catalog_file_scope and private.catalog_item_file_readable).
// "A direct Storage call with their own session" is the member's access token with no server header (browserDb);
// each check is also made with the server's client (serverDb), the one the app's routes use.
// AC-EZD-2164-4 (the gate passes): the gate's test step runs this file after its database step applied the migration.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  asClaims,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { uploadFile } from '../../lib/storage/upload';
import type { Database } from '../db/database.types';
import { loadDrawerCatalog, loadItemDetail } from './catalog';
import { finishSpecSheetUpload, startSpecSheetUpload, storeItemTexture } from './catalog-files';

holdJobQueueSharedForFile();

const NO_MONEY = { seeCosts: false, seeSell: false };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n% spec sheet\n%%EOF\n');

type Files = { spec: string; thumb: string; texture: string };
const pathsOf = (f: Files) => [f.spec, f.thumb, f.texture];

describe('EZD-2164 a project item’s files follow the project’s scope in Storage', () => {
  let tenantA = '';
  let tenantB = '';
  let projectOne = '';
  let projectTwo = '';
  let inScope: Session; // company A, listed on project one, Edit catalog
  let outside: Session; // company A, listed on project two only
  let outsideMembership = '';
  let outsideEmail = '';
  let everyProject: Session; // company A, all projects
  let stranger: Session; // company B, all projects, Edit catalog
  let projectItem = ''; // company A, saved to project one
  let companyItem = ''; // company A, company-wide
  let projectFiles: Files;
  let companyFiles: Files;
  let readPath = ''; // a page read's image, outside the items folder

  const clients = (s: Session) => [s.browserDb, s.serverDb];
  const folderOf = (item: string) => `${tenantA}/tenant/catalog/items/${item}`;

  const newItem = async (tenant: string, name: string, project: string | null) =>
    (await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, project_id, category, name, width, depth, height)
      values (${tenant}::uuid, ${project}::uuid, 'plumbing_fixtures', ${name}, 30, 22, 9) returning id`)[0]!.id;

  // The three files, put there the way the app does it, by a member with Edit catalog who can see the item.
  const fill = async (item: string): Promise<Files> => {
    const started = await startSpecSheetUpload(db(inScope), item, PDF_BYTES.byteLength);
    if (!('upload' in started)) throw new Error(`start refused: ${started.failed}`);
    await uploadFile(started.upload, new Blob([PDF_BYTES]), { contentType: 'application/pdf' });
    const done = await finishSpecSheetUpload(db(inScope), item, started.upload.path, NO_MONEY);
    if (!('item' in done)) throw new Error(`finish refused: ${done.failed}`);
    const photo = await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 180, g: 140, b: 90 } } })
      .png()
      .toBuffer();
    const saved = await storeItemTexture(db(inScope), item, new Uint8Array(photo), NO_MONEY);
    if (!('item' in saved)) throw new Error(`texture refused: ${saved.failed}`);
    const [row] = await harnessSql()<{ spec_sheet_path: string; thumb_path: string; texture_path: string }[]>`
      select spec_sheet_path, thumb_path, texture_path from public.catalog_item where id = ${item}::uuid`;
    return { spec: row!.spec_sheet_path, thumb: row!.thumb_path, texture: row!.texture_path };
  };

  // What one session gets from Storage for a file: the download, a signed link, the folder list, the object row.
  const reads = async (s: Session, item: string, path: string) => {
    const out: boolean[] = [];
    const name = path.split('/').pop()!;
    for (const client of clients(s)) {
      const media = client.storage.from('media');
      const got = await media.download(path);
      out.push(got.error === null && got.data !== null);
      const link = await media.createSignedUrl(path, 60);
      out.push(link.error === null && Boolean(link.data?.signedUrl));
      const links = await media.createSignedUrls([path], 60);
      out.push(links.error === null && Boolean(links.data?.[0]?.signedUrl));
      const listed = await media.list(folderOf(item));
      out.push((listed.data ?? []).some((o) => o.name === name));
    }
    const rows = await asClaims(
      s.accessToken,
      (tx) => tx<{ n: number }[]>`
        select count(*)::int as n from storage.objects where bucket_id = 'media' and name = ${path}`,
    );
    out.push(rows[0]!.n === 1);
    return out;
  };
  const ALLOWED = Array.from({ length: 9 }, () => true);
  const REFUSED = Array.from({ length: 9 }, () => false);

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    [projectOne, projectTwo] = (await createProjects(tenantA, 2)) as [string, string];
    const a = await createMember({ tenantId: tenantA, scope: 'listed', listed: [projectOne] });
    const o = await createMember({ tenantId: tenantA, scope: 'listed', listed: [projectTwo] });
    const e = await createMember({ tenantId: tenantA, scope: 'all' });
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantA, a.membershipId, ['view_projects', 'edit_catalog']);
    await setPermissions(tenantA, o.membershipId, ['view_projects']);
    await setPermissions(tenantA, e.membershipId, ['view_projects']);
    await setPermissions(tenantB, b.membershipId, ['view_projects', 'edit_catalog']);
    inScope = await signIn(a.email);
    outside = await signIn(o.email);
    outsideMembership = o.membershipId;
    outsideEmail = o.email;
    everyProject = await signIn(e.email);
    stranger = await signIn(b.email);
    projectItem = await newItem(tenantA, 'Project one sink', projectOne);
    companyItem = await newItem(tenantA, 'Company sink', null);
    projectFiles = await fill(projectItem);
    companyFiles = await fill(companyItem);
    // A page read's image (EZD-1603), written by the job with the secret key.
    readPath = `${tenantA}/tenant/catalog/reads/${randomUUID()}/thumb.webp`;
    const thumb = await adminDb().storage.from('media').download(projectFiles.thumb);
    const put = await adminDb()
      .storage.from('media')
      .upload(readPath, new Uint8Array(await thumb.data!.arrayBuffer()), { contentType: 'image/webp' });
    if (put.error) throw put.error;
  }, 180000);

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'media'
          and (name like ${`${tenantA}/%`} or name like ${`${tenantB}/%`})`;
      if (rows.length > 0) await adminDb().storage.from('media').remove(rows.map((r) => r.name));
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('the files are in each item’s own folder of the company catalog folder', () => {
    for (const [item, files] of [
      [projectItem, projectFiles],
      [companyItem, companyFiles],
    ] as const) {
      const folder = `^${tenantA}/tenant/catalog/items/${item}/[0-9a-f-]{36}`;
      expect(files.spec).toMatch(new RegExp(`${folder}\\.pdf$`));
      expect(files.thumb).toMatch(new RegExp(`${folder}-thumb\\.webp$`));
      expect(files.texture).toMatch(new RegExp(`${folder}-texture\\.webp$`));
    }
  });

  it('AC-EZD-2164-1, -3 a member outside the project’s scope cannot read, list or download a project item’s files', async () => {
    for (const path of pathsOf(projectFiles)) {
      expect(await reads(outside, projectItem, path), path).toEqual(REFUSED);
    }
    // The whole folder lists as empty, and the item row is hidden as before.
    for (const client of clients(outside)) {
      const listed = await client.storage.from('media').list(folderOf(projectItem));
      expect(listed.data ?? []).toEqual([]);
    }
    expect(await loadItemDetail(db(outside), projectItem, NO_MONEY)).toBeNull();
    const drawer = await loadDrawerCatalog(db(outside), { withCost: false, withSell: false });
    expect(drawer.items.find((i) => i.id === projectItem)).toBeUndefined();
  });

  it('AC-EZD-2164-1, -3 a member in the project’s scope reads, lists and downloads them', async () => {
    for (const s of [inScope, everyProject]) {
      for (const path of pathsOf(projectFiles)) {
        expect(await reads(s, projectItem, path), path).toEqual(ALLOWED);
      }
      const listed = await s.browserDb.storage.from('media').list(folderOf(projectItem));
      expect((listed.data ?? []).map((o) => o.name).sort()).toEqual(
        pathsOf(projectFiles)
          .map((p) => p.split('/').pop()!)
          .sort(),
      );
    }
    const got = await inScope.browserDb.storage.from('media').download(projectFiles.spec);
    expect(new Uint8Array(await got.data!.arrayBuffer())).toEqual(PDF_BYTES);
  });

  it('AC-EZD-2164-1 the catalog drawer still shows a project item’s thumbnail and spec sheet to a member in scope', async () => {
    for (const s of [inScope, everyProject]) {
      const drawer = await loadDrawerCatalog(db(s), { withCost: false, withSell: false });
      expect(drawer.items.find((i) => i.id === projectItem)?.thumbUrl).toMatch(/-thumb\.webp/);
      const detail = await loadItemDetail(db(s), projectItem, NO_MONEY);
      expect(detail?.specSheetUrl).toMatch(/^http.*\.pdf/);
      expect(detail?.thumbUrl).toMatch(/-thumb\.webp/);
      expect(detail?.textureUrl).toMatch(/-texture\.webp/);
      // The signed links open the stored files.
      const pdf = await fetch(detail!.specSheetUrl!);
      expect(pdf.status).toBe(200);
      expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(PDF_BYTES);
    }
  });

  it('AC-EZD-2164-2 a company-wide item’s files keep the company-wide read', async () => {
    for (const s of [outside, inScope, everyProject]) {
      for (const path of pathsOf(companyFiles)) {
        expect(await reads(s, companyItem, path), path).toEqual(ALLOWED);
      }
    }
    const drawer = await loadDrawerCatalog(db(outside), { withCost: false, withSell: false });
    expect(drawer.items.find((i) => i.id === companyItem)?.thumbUrl).toMatch(/-thumb\.webp/);
    const detail = await loadItemDetail(db(outside), companyItem, NO_MONEY);
    expect(detail?.specSheetUrl).toMatch(/^http.*\.pdf/);
  });

  it('AC-EZD-2164-3 another company’s member is refused for both kinds', async () => {
    for (const [item, files] of [
      [projectItem, projectFiles],
      [companyItem, companyFiles],
    ] as const) {
      for (const path of pathsOf(files)) {
        expect(await reads(stranger, item, path), path).toEqual(REFUSED);
      }
      for (const client of clients(stranger)) {
        const listed = await client.storage.from('media').list(folderOf(item));
        expect(listed.data ?? []).toEqual([]);
      }
    }
  });

  it('the scope follows the item row: a project item made company-wide is read by the company, and back', async () => {
    const sql = harnessSql();
    await sql`update public.catalog_item set project_id = null where id = ${projectItem}::uuid`;
    try {
      expect(await reads(outside, projectItem, projectFiles.spec)).toEqual(ALLOWED);
    } finally {
      await sql`update public.catalog_item set project_id = ${projectOne}::uuid where id = ${projectItem}::uuid`;
    }
    expect(await reads(outside, projectItem, projectFiles.spec)).toEqual(REFUSED);
    // A member newly listed on the project reads them. A change to a member's project list ends their sessions, so
    // they sign in again each time.
    await sql`insert into public.membership_project (tenant_id, membership_id, project_id)
      values (${tenantA}::uuid, ${outsideMembership}::uuid, ${projectOne}::uuid)`;
    try {
      outside = await signIn(outsideEmail);
      expect(await reads(outside, projectItem, projectFiles.spec)).toEqual(ALLOWED);
    } finally {
      await sql`delete from public.membership_project
        where membership_id = ${outsideMembership}::uuid and project_id = ${projectOne}::uuid`;
      outside = await signIn(outsideEmail);
    }
    expect(await reads(outside, projectItem, projectFiles.spec)).toEqual(REFUSED);
  });

  it('a folder under catalog/items with no item of the company is read by no member', async () => {
    const path = `${tenantA}/tenant/catalog/items/${randomUUID()}/${randomUUID()}-thumb.webp`;
    const thumb = await adminDb().storage.from('media').download(projectFiles.thumb);
    const put = await adminDb()
      .storage.from('media')
      .upload(path, new Uint8Array(await thumb.data!.arrayBuffer()), { contentType: 'image/webp' });
    expect(put.error).toBeNull();
    for (const s of [inScope, everyProject, outside, stranger]) {
      const got = await s.browserDb.storage.from('media').download(path);
      expect(got.error).not.toBeNull();
    }
  });

  it('other company-level media is untouched: a page read’s image keeps the company read, closed to another company', async () => {
    for (const s of [outside, inScope, everyProject]) {
      const got = await s.browserDb.storage.from('media').download(readPath);
      expect(got.error).toBeNull();
    }
    const other = await stranger.browserDb.storage.from('media').download(readPath);
    expect(other.error).not.toBeNull();
  });

  it('the narrowing is one restrictive select policy for members, and its check is not callable by anon', async () => {
    const policies = await harnessSql()<{ permissive: string; cmd: string; roles: string[]; qual: string | null }[]>`
      select permissive, cmd, roles::text[] as roles, qual from pg_policies
      where schemaname = 'storage' and tablename = 'objects' and policyname = 'storage_media_catalog_file_scope'`;
    expect(policies).toHaveLength(1);
    expect(policies[0]!.permissive).toBe('RESTRICTIVE');
    expect(policies[0]!.cmd).toBe('SELECT');
    expect(policies[0]!.roles).toEqual(['authenticated']);
    expect(policies[0]!.qual).toContain('catalog_item_file_readable(name)');
    const [grant] = await harnessSql()<{ anon: boolean; member: boolean; definer: boolean; path: string[] | null }[]>`
      select has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as member,
             p.prosecdef as definer, p.proconfig as path
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.proname = 'catalog_item_file_readable'`;
    expect(grant).toEqual({ anon: false, member: true, definer: true, path: ['search_path=""'] });
  });
});
