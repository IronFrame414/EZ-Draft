// EZD-817 (S15h Details, Hatches, Parts, Validation & warnings; CLAUDE.md rule 4; vault/build/assumptions/EZD-817.md
// Settled "Standard hatches and seeded parts", "Delete shows how many projects hold copies", "Who may edit").
// Expected values:
// - the eight starting parts and sizes are the Settled row's (board S10 parts), once per company;
// - public.library_usage counts distinct projects of the caller's company whose live detail objects name the library
//   detail (librarySourceId), part (libraryPartId) or hatch (libraryHatchId); deleted objects and other companies'
//   projects never count;
// - library detail writes touch only the caller's company rows (the routes check the Libraries switch, as library_item's
//   do; app/src/app/api/settings/libraries/routes.test.ts).
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import {
  deleteLibraryDetail,
  duplicateLibraryDetail,
  libraryUsageCount,
  readLibraryDetail,
  renameLibraryDetail,
} from './library-details';

type Db = SupabaseClient<Database>;

const SEEDED_PARTS: [string, string][] = [
  ['2x4 stud', '1 1/2 × 3 1/2'],
  ['2x8 blocking', '1 1/2 × 7 1/4'],
  ['Adhesive anchor', '1/2 rod · 4 1/2 embed'],
  ['Threaded rod', '1/2" dia'],
  ['Mesh sleeve', '1/2"'],
  ['LED channel', '7/8 × 1/2'],
  ['Steel bracket', ''],
  ['Lag screw', '5/16 × 3'],
];

const partsOf = async (tenant: string) =>
  (
    await harnessSql()<{ name: string; size: string }[]>`
      select name, data ->> 'size' as size from public.library_item
      where tenant_id = ${tenant}::uuid and kind = 'part' order by created_at, name`
  ).map((r) => [r.name, r.size] as [string, string]);

const insertDetail = async (tenant: string, title: string) =>
  (
    await harnessSql()<{ id: string }[]>`
      insert into public.detail (tenant_id, title, scale, data)
      values (${tenant}::uuid, ${title}, '1-1/2', ${JSON.stringify({ title, number: 1 })}::text::jsonb)
      returning id`
  )[0].id;

// A detail model object in a project, as the model save writes it (only the fields the count reads matter).
const insertDetailObject = async (
  tenant: string,
  project: string,
  data: Record<string, unknown>,
  deleted = false,
) => {
  await harnessSql()`
    insert into public.model_object
      (project_id, object_id, tenant_id, type, data, schema_version, updated_seq, deleted)
    values (${project}::uuid, ${randomUUID()}::uuid, ${tenant}::uuid, 'detail',
      ${JSON.stringify(data)}::text::jsonb, 1, 1, ${deleted})`;
};

describe('EZD-817 detail libraries (database)', () => {
  let tenantA = '';
  let tenantB = '';
  let a: Db;
  let b: Db;

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    const ma = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, ma.membershipId, ['settings_libraries', 'view_projects']);
    const mb = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, mb.membershipId, ['settings_libraries', 'view_projects']);
    a = (await signIn(ma.email)).serverDb as unknown as Db;
    b = (await signIn(mb.email)).serverDb as unknown as Db;
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('seeds the eight starting parts once per company, as editable library rows', async () => {
    const tenant = await createTenant();
    expect(await partsOf(tenant)).toEqual([]);
    await harnessSql()`select private.seed_library_parts(${tenant}::uuid)`;
    const seeded = await partsOf(tenant);
    expect(seeded.toSorted()).toEqual(SEEDED_PARTS.toSorted());
    // Run again (a company that already has parts): nothing added.
    await harnessSql()`select private.seed_library_parts(${tenant}::uuid)`;
    expect(await partsOf(tenant)).toHaveLength(8);
  });

  it('signup makes new companies with the starting parts (private.create_company calls the seed)', async () => {
    const [{ src }] = await harnessSql()<{ src: string }[]>`
      select pg_get_functiondef('private.create_company(public.company_signup, text, text, timestamptz)'::regprocedure) as src`;
    expect(src).toContain('perform private.seed_library_parts(v_tenant);');
  });

  it("library_usage counts the caller's company projects holding a live copy, once each", async () => {
    const [p1, p2, p3] = await createProjects(tenantA, 3);
    const [pb] = await createProjects(tenantB, 1);
    const detail = await insertDetail(tenantA, 'Shower curb');
    const part = randomUUID();
    const hatch = randomUUID();
    const partRow = (id: string) => ({
      id: randomUUID(),
      name: 'Threaded rod',
      size: '1/2" dia',
      qty: 1,
      existing: false,
      libraryPartId: id,
      shapeIds: [],
    });
    const hatchRow = (id: string) => ({
      id: randomUUID(),
      pattern: 'custom',
      libraryHatchId: id,
      shapeId: randomUUID(),
      layer: randomUUID(),
    });
    // p1 holds the detail twice (counts once), the part and the hatch; p2 the part; p3 only a deleted copy;
    // the other company's project holds all three.
    await insertDetailObject(tenantA, p1, { librarySourceId: detail, parts: [], hatches: [] });
    await insertDetailObject(tenantA, p1, {
      librarySourceId: detail,
      parts: [partRow(part)],
      hatches: [hatchRow(hatch)],
    });
    await insertDetailObject(tenantA, p2, {
      librarySourceId: null,
      parts: [partRow(part)],
      hatches: [],
    });
    await insertDetailObject(
      tenantA,
      p3,
      { librarySourceId: detail, parts: [partRow(part)], hatches: [] },
      true,
    );
    await insertDetailObject(tenantB, pb, {
      librarySourceId: detail,
      parts: [partRow(part)],
      hatches: [hatchRow(hatch)],
    });

    const count = (db: Db, kind: 'detail' | 'part' | 'hatch', id: string) =>
      libraryUsageCount(db, kind, id);
    expect(await count(a, 'detail', detail)).toBe(1);
    expect(await count(a, 'part', part)).toBe(2);
    expect(await count(a, 'hatch', hatch)).toBe(1);
    expect(await count(a, 'part', randomUUID())).toBe(0);
    // The other company sees only its own project.
    expect(await count(b, 'part', part)).toBe(1);
    expect(await count(b, 'detail', detail)).toBe(1);

    // The view shows counts only: no project id, object or other company row.
    const { data: shown, error } = await a.from('library_usage').select('*');
    expect(error).toBeNull();
    for (const r of shown!)
      expect(Object.keys(r).sort()).toEqual(['kind', 'library_id', 'projects']);
  });

  it('a library detail is renamed, duplicated and deleted, own company only (the routes check the switch)', async () => {
    const mine = await insertDetail(tenantA, 'Tile niche');
    const theirs = await insertDetail(tenantB, 'Their niche');
    const titleOf = async (id: string) =>
      (
        await harnessSql()<
          { title: string }[]
        >`select title from public.detail where id = ${id}::uuid`
      )[0]?.title ?? null;

    // Another company's row: not visible, unchanged; an insert naming it is refused.
    expect(await renameLibraryDetail(a, theirs, 'Mine now')).toBeNull();
    expect(await deleteLibraryDetail(a, theirs)).toBe(false);
    expect(await titleOf(theirs)).toBe('Their niche');
    const foreign = await a
      .from('detail')
      .insert({ tenant_id: tenantB, title: 'Planted', scale: 'nts', data: {} });
    expect(foreign.error).not.toBeNull();

    // Rename: title column and data.title together.
    expect((await renameLibraryDetail(a, mine, 'Shower niche'))?.title).toBe('Shower niche');
    const [row] = await harnessSql()<{ title: string; data_title: string }[]>`
      select title, data ->> 'title' as data_title from public.detail where id = ${mine}::uuid`;
    expect(row).toEqual({ title: 'Shower niche', data_title: 'Shower niche' });

    // Duplicate: a new row of the same company, "(copy)" title, same scale.
    const source = (await readLibraryDetail(a, mine))!;
    const copy = (await duplicateLibraryDetail(a, tenantA, source, null))!;
    const [c] = await harnessSql()<
      { tenant_id: string; title: string; scale: string; data_title: string }[]
    >`select tenant_id, title, scale, data ->> 'title' as data_title from public.detail where id = ${copy.id}::uuid`;
    expect(c).toEqual({
      tenant_id: tenantA,
      title: 'Shower niche (copy)',
      scale: '1-1/2',
      data_title: 'Shower niche (copy)',
    });

    // Delete.
    expect(await deleteLibraryDetail(a, copy.id)).toBe(true);
    expect(await titleOf(copy.id)).toBeNull();
  });
});
