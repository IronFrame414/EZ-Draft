// EZD-3131 (CLAUDE.md rule 4; AC-EZD-3131-1, -2, -3; 2.5D build spec "Selections and materials > Sources": "An EZ
// Draft catalog the company maintains, reused across projects"; 20261223120000_material_selection_company_catalog.sql).
// Save to company catalog makes one company row (project_id null) with the same kind and values and its own copy of the
// image, offered in a second project of the company. Choosing it in a project makes a project row whose
// source_selection_id names it, assigned to a slot as { selectionId }; a later edit of the company row leaves that row
// as it was. Company B's member cannot read, copy, change or delete company A's company rows or their images; A's
// member without Edit catalog reads and uses them but cannot add, change or delete them, in the table itself.
import { randomUUID } from 'node:crypto';
import { sampleKitchenModel, slotSelection, withMaterialSlot } from '@ezdraft/geometry';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { pickerGroups } from '../../components/selections/company-catalog';
import type { MaterialSelection, SelectionInput } from '../../lib/selections/kinds';
import type { Database } from '../db/database.types';
import { StorageError, uploadObject } from '../storage/objects';
import {
  chooseCompanySelection,
  deleteCompanySelection,
  getCompanySelection,
  listCompanySelections,
  saveToCompanyCatalog,
  updateCompanySelection,
} from './company-selections';
import { createSelection, getSelection, listSelections } from './material-selections';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

// A small WebP header's bytes stand in for the photo; only their copy is checked.
const IMAGE = new Uint8Array([
  82, 73, 70, 70, 26, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 32, 1, 2, 3, 4,
]);

const COLOR: SelectionInput = {
  kind: 'color',
  name: 'Cabinet white',
  data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'semi_gloss' },
};

async function download(client: SupabaseClient, path: string): Promise<Uint8Array | null> {
  const { data, error } = await client.storage.from('media').download(path);
  if (error || data === null) return null;
  return new Uint8Array(await data.arrayBuffer());
}

describe('EZD-3131 company selections catalog', () => {
  describeTenantIsolation('material_selection', {
    makeRow: (t) => ({
      tenant_id: t,
      project_id: null,
      kind: 'color',
      name: 'Company white',
      data: { brand: null, code: null, hex: '#FFFFFF', sheen: null },
    }),
    update: { name: 'Renamed' },
  });

  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let pB = '';
  let sCatalog: Session; // A, all projects, Edit catalog and Edit model
  let sMember: Session; // A, listed on pA2 only, Edit model without Edit catalog
  let sStranger: Session; // B, all projects, every switch this ticket reads
  let product: MaterialSelection;
  let company: MaterialSelection;
  let companyColor: MaterialSelection;

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = (await createProjects(tA, 2)) as [string, string];
    [pB] = (await createProjects(tB, 1)) as [string];
    const catalog = await createMember({ tenantId: tA, scope: 'all' });
    const member = await createMember({ tenantId: tA, scope: 'listed', listed: [pA2] });
    const stranger = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, catalog.membershipId, ['view_projects', 'edit_model', 'edit_catalog']);
    await setPermissions(tA, member.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tB, stranger.membershipId, [
      'view_projects',
      'edit_model',
      'edit_catalog',
    ]);
    sCatalog = await signIn(catalog.email);
    sMember = await signIn(member.email);
    sStranger = await signIn(stranger.email);

    // A project selection with a photo in project A's folder (the upload itself comes with EZD-3127).
    // EZD-2232: in the row's own folder, so its id is picked first.
    const seedId = randomUUID();
    const photo = `${tA}/${pA}/selections/${seedId}/hood.webp`;
    const up = await adminDb()
      .storage.from('media')
      .upload(photo, IMAGE, { contentType: 'image/webp', upsert: false });
    if (up.error) throw new Error(`seed upload failed: ${up.error.message}`);
    const made = await createSelection(db(sCatalog), {
      projectId: pA,
      id: seedId,
      selection: {
        kind: 'product_image',
        name: 'Range hood',
        data: {
          imagePath: photo,
          width: 30,
          height: 18.5,
          productName: 'Chimney hood 30"',
          link: 'https://example.com/hood',
        },
      },
    });
    if (!made.ok) throw new Error(`project selection refused: ${made.code}`);
    product = made.value;
    const color = await createSelection(db(sCatalog), { projectId: pA, selection: COLOR });
    if (!color.ok) throw new Error(`color refused: ${color.code}`);
    const savedColor = await saveToCompanyCatalog(db(sCatalog), {
      projectId: pA,
      selectionId: color.value.id,
    });
    if (!savedColor.ok) throw new Error(`color save refused: ${savedColor.code}`);
    companyColor = savedColor.value;
  });

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'media'
          and (name like ${`${tA}/%`} or name like ${`${tB}/%`})`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('media')
          .remove(rows.map((r) => r.name));
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-3131-1 Save to company catalog makes one company row with the same kind, values and its own image', async () => {
    const sql = harnessSql();
    const count = async () =>
      (
        await sql<{ n: number }[]>`
          select count(*)::int as n from public.material_selection
          where tenant_id = ${tA}::uuid and project_id is null`
      )[0]!.n;
    const before = await count();
    const saved = await saveToCompanyCatalog(db(sCatalog), {
      projectId: pA,
      selectionId: product.id,
    });
    if (!saved.ok) throw new Error(`save refused: ${saved.code}`);
    company = saved.value;
    expect(await count()).toBe(before + 1);
    expect(company).toMatchObject({
      projectId: null,
      sourceSelectionId: null,
      kind: 'product_image',
      name: 'Range hood',
    });
    expect(company.id).not.toBe(product.id);
    if (company.kind !== 'product_image' || product.kind !== 'product_image')
      throw new Error('kind');
    const { imagePath, ...values } = company.data;
    const { imagePath: from, ...fromValues } = product.data;
    expect(values).toEqual(fromValues);
    expect(values).toEqual({
      width: 30,
      height: 18.5,
      productName: 'Chimney hood 30"',
      link: 'https://example.com/hood',
    });
    expect(imagePath).not.toBe(from);
    expect(imagePath).toMatch(
      new RegExp(`^${tA}/tenant/selections/${company.id}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(await download(adminDb(), imagePath!)).toEqual(IMAGE);
    // Its own copy: the project's photo is still there and separate.
    expect(await download(adminDb(), from!)).toEqual(IMAGE);
  });

  it('AC-EZD-3131-1 the company row is offered in the picker of a second project of the same company', async () => {
    // sMember sees only pA2, not the project the selection was saved from.
    const own = await listSelections(db(sMember), pA2);
    if (!own.ok) throw new Error('project list refused');
    const groups = pickerGroups(own.value, await listCompanySelections(db(sMember)));
    expect(groups.company.map((s) => s.id)).toEqual(
      expect.arrayContaining([company.id, companyColor.id]),
    );
    expect(groups.project.map((s) => s.id)).not.toContain(company.id);
    // The company image is readable by that member too.
    if (company.kind !== 'product_image') throw new Error('kind');
    expect(await download(sMember.serverDb, company.data.imagePath!)).toEqual(IMAGE);
    // The company rows never show in a project's own list.
    const projectList = await listSelections(db(sCatalog), pA);
    if (!projectList.ok) throw new Error('list refused');
    expect(projectList.value.map((s) => s.id)).not.toContain(company.id);
  });

  it('AC-EZD-3131-2 choosing a company selection copies it into the project, names its source and fills the slot', async () => {
    const chosen = await chooseCompanySelection(db(sMember), {
      projectId: pA2,
      companySelectionId: company.id,
    });
    if (!chosen.ok) throw new Error(`choose refused: ${chosen.code}`);
    const copy = chosen.value;
    expect(copy).toMatchObject({
      projectId: pA2,
      sourceSelectionId: company.id,
      kind: 'product_image',
      name: 'Range hood',
    });
    expect(copy.id).not.toBe(company.id);
    if (copy.kind !== 'product_image' || company.kind !== 'product_image') throw new Error('kind');
    expect(copy.data.imagePath).toMatch(
      new RegExp(`^${tA}/${pA2}/selections/${copy.id}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(await download(adminDb(), copy.data.imagePath!)).toEqual(IMAGE);
    const [row] = await harnessSql()<{ source_selection_id: string; project_id: string }[]>`
      select source_selection_id, project_id from public.material_selection where id = ${copy.id}::uuid`;
    expect(row).toEqual({ source_selection_id: company.id, project_id: pA2 });

    // The copy is assigned to a slot as { selectionId }.
    const room = sampleKitchenModel().find((o) => o.type === 'room');
    if (!room) throw new Error('no room');
    const filled = withMaterialSlot(room.data as { attributes: object }, 'floor', copy.id);
    expect(
      slotSelection(
        (filled.attributes as { materials?: Record<string, { selectionId: string }> }).materials,
        'floor',
      ),
    ).toBe(copy.id);

    // Editing the company row afterward leaves the project row unchanged.
    const edited = await updateCompanySelection(db(sCatalog), {
      selectionId: company.id,
      selection: {
        kind: 'product_image',
        name: 'Range hood, stainless',
        data: { ...company.data, width: 36, productName: 'Chimney hood 36"' },
      },
    });
    if (!edited.ok) throw new Error(`edit refused: ${edited.code}`);
    expect(edited.value.name).toBe('Range hood, stainless');
    const after = await getSelection(db(sMember), { projectId: pA2, selectionId: copy.id });
    if (!after.ok) throw new Error('copy not read back');
    expect(after.value.name).toBe('Range hood');
    expect(after.value.data).toEqual(copy.data);
    expect(after.value.updatedAt).toBe(copy.updatedAt);

    // Deleting the company row keeps the copy; its source becomes null.
    const temp = await chooseCompanySelection(db(sMember), {
      projectId: pA2,
      companySelectionId: companyColor.id,
    });
    if (!temp.ok) throw new Error('choose color refused');
    expect(await deleteCompanySelection(db(sCatalog), companyColor.id)).toEqual({
      ok: true,
      tenantId: tA,
      value: null,
    });
    const kept = await getSelection(db(sMember), { projectId: pA2, selectionId: temp.value.id });
    if (!kept.ok) throw new Error('copy gone');
    expect(kept.value).toMatchObject({ sourceSelectionId: null, name: 'Cabinet white' });
    expect(kept.value.data).toEqual(COLOR.data);
  });

  it('AC-EZD-3131-2 the source is a company row of the same company and never changes', async () => {
    const sql = harnessSql();
    const color = { brand: null, code: null, hex: '#FFFFFF', sheen: null };
    // A project row as a source is refused.
    await expect(sql`
      insert into public.material_selection (tenant_id, project_id, source_selection_id, kind, name, data)
      values (${tA}::uuid, ${pA2}::uuid, ${product.id}::uuid, 'color', 'Copy', ${sql.json(color)})`).rejects.toMatchObject(
      { code: '23514' },
    );
    // A company row cannot itself have a source.
    await expect(sql`
      insert into public.material_selection (tenant_id, project_id, source_selection_id, kind, name, data)
      values (${tA}::uuid, null, ${company.id}::uuid, 'color', 'Copy', ${sql.json(color)})`).rejects.toMatchObject(
      { code: '23514' },
    );
    // Another company's row as a source is refused (the source check runs before the composite key).
    await expect(sql`
      insert into public.material_selection (tenant_id, project_id, source_selection_id, kind, name, data)
      values (${tB}::uuid, ${pB}::uuid, ${company.id}::uuid, 'color', 'Copy', ${sql.json(color)})`).rejects.toMatchObject(
      { code: '23514' },
    );
    const copied = await chooseCompanySelection(db(sCatalog), {
      projectId: pA,
      companySelectionId: company.id,
    });
    if (!copied.ok) throw new Error('choose refused');
    await expect(sql`
      update public.material_selection set source_selection_id = ${copied.value.id}::uuid
      where id = ${copied.value.id}::uuid`).rejects.toMatchObject({ code: '42501' });
    await expect(sql`
      update public.material_selection set project_id = null where id = ${copied.value.id}::uuid`).rejects.toMatchObject(
      { code: '42501' },
    );
  });

  it('AC-EZD-3131-3 company B cannot read, copy, change or delete company A rows or their images', async () => {
    const s = db(sStranger);
    expect((await listCompanySelections(s)).map((r) => r.id)).not.toContain(company.id);
    expect(await getCompanySelection(s, company.id)).toEqual({
      ok: false,
      code: 'selection_not_found',
    });
    expect(
      await chooseCompanySelection(s, { projectId: pB, companySelectionId: company.id }),
    ).toEqual({ ok: false, code: 'selection_not_found' });
    expect(await saveToCompanyCatalog(s, { projectId: pA, selectionId: product.id })).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    const { data: raw } = await s
      .from('material_selection')
      .insert({
        tenant_id: tB,
        project_id: pB,
        source_selection_id: company.id,
        kind: 'color',
        name: 'Stolen',
        data: { brand: null, code: null, hex: '#000000', sheen: null },
      })
      .select('id');
    expect(raw ?? []).toEqual([]);
    expect(await updateCompanySelection(s, { selectionId: company.id, selection: COLOR })).toEqual({
      ok: false,
      code: 'selection_not_found',
    });
    const { data: changed } = await s
      .from('material_selection')
      .update({ name: 'Changed by B' })
      .eq('id', company.id)
      .select('id');
    expect(changed ?? []).toEqual([]);
    expect(await deleteCompanySelection(s, company.id)).toEqual({
      ok: false,
      code: 'selection_not_found',
    });
    const { data: gone } = await s
      .from('material_selection')
      .delete()
      .eq('id', company.id)
      .select('id');
    expect(gone ?? []).toEqual([]);
    const [still] = await harnessSql()<{ name: string }[]>`
      select name from public.material_selection where id = ${company.id}::uuid`;
    expect(still?.name).toBe('Range hood, stainless');

    // The image: not readable, not listable, not replaceable, not removable by B.
    if (company.kind !== 'product_image') throw new Error('kind');
    const image = company.data.imagePath!;
    expect(await download(sStranger.serverDb, image)).toBeNull();
    expect(await download(sStranger.browserDb, image)).toBeNull();
    const listed = await sStranger.serverDb.storage
      .from('media')
      .list(`${tA}/tenant/selections/${company.id}`);
    expect(listed.data ?? []).toEqual([]);
    await expect(
      uploadObject(
        s,
        {
          bucket: 'media',
          path: `${tA}/tenant/selections/${company.id}/${crypto.randomUUID()}.webp`,
        },
        IMAGE,
        'image/webp',
      ),
    ).rejects.toMatchObject({ code: 'upload_refused' });
    await sStranger.serverDb.storage.from('media').remove([image]);
    expect(await download(adminDb(), image)).toEqual(IMAGE);
  });

  it('AC-EZD-3131-3 a member of A without Edit catalog reads and uses company rows but cannot add, change or delete them', async () => {
    const s = db(sMember);
    // Read and use (AC-EZD-3131-2 above chose with this member).
    expect((await getCompanySelection(s, company.id)).ok).toBe(true);
    // Add: Save to company catalog and a direct insert are refused by the table.
    const own = await createSelection(s, { projectId: pA2, selection: COLOR });
    if (!own.ok) throw new Error('project row refused');
    expect(await saveToCompanyCatalog(s, { projectId: pA2, selectionId: own.value.id })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    const { error: insertError } = await s.from('material_selection').insert({
      tenant_id: tA,
      project_id: null,
      kind: 'color',
      name: 'Not allowed',
      data: { brand: null, code: null, hex: '#000000', sheen: null },
    });
    expect(insertError?.code).toBe('42501');
    // Change and delete are refused.
    expect(
      await updateCompanySelection(s, {
        selectionId: company.id,
        selection: {
          ...(company as SelectionInput),
          name: 'Changed without switch',
        } as SelectionInput,
      }),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect(await deleteCompanySelection(s, company.id)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    const [still] = await harnessSql()<{ name: string }[]>`
      select name from public.material_selection where id = ${company.id}::uuid`;
    expect(still?.name).toBe('Range hood, stainless');
    // No image into the company folder without the switch.
    await expect(
      uploadObject(
        s,
        {
          bucket: 'media',
          path: `${tA}/tenant/selections/${company.id}/${crypto.randomUUID()}.webp`,
        },
        IMAGE,
        'image/webp',
      ),
    ).rejects.toBeInstanceOf(StorageError);
  });

  it('AC-EZD-3131-3 the image folders take uploads only from the server', async () => {
    const path = `${tA}/tenant/selections/${crypto.randomUUID()}/${crypto.randomUUID()}.webp`;
    const { error } = await sCatalog.browserDb.storage
      .from('media')
      .upload(path, IMAGE, { contentType: 'image/webp', upsert: false });
    expect(error).not.toBeNull();
    await uploadObject(db(sCatalog), { bucket: 'media', path }, IMAGE, 'image/webp');
    expect(await download(adminDb(), path)).toEqual(IMAGE);
  });
});
