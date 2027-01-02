// EZD-3124 (CLAUDE.md rule 4; AC-EZD-3124-1, -2, -3; 2.5D build spec "Selection types";
// 20261223065802_material_selection.sql). A row of each of the four kinds saves and reads back with every value the
// spec lists; the database check refuses a hex that is not six digits, an image kind's width or height of zero or
// less, a pattern outside stack, offset, herringbone and diagonal, and a negative grout width. Company B's member
// cannot read, insert, update or delete company A's rows; a member limited to listed projects cannot read a row of a
// project outside the list. The table has no cost, price or supplier-cost column.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import type { SelectionInput } from '../../lib/selections/kinds';
import type { Database } from '../db/database.types';
import {
  createSelection,
  deleteSelection,
  getSelection,
  listSelections,
  updateSelection,
} from './material-selections';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

const COLOR: SelectionInput = {
  kind: 'color',
  name: 'Cabinet white',
  data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'semi_gloss' },
};
// EZD-2232: the image sits in the row's own folder, so the row's id is picked first.
const productOf = (tenantId: string, projectId: string, id: string): SelectionInput => ({
  kind: 'product_image',
  name: 'Range hood',
  data: {
    imagePath: `${tenantId}/${projectId}/selections/${id}/hood.webp`,
    width: 30,
    height: 18.5,
    productName: 'Chimney hood 30"',
    link: 'https://example.com/hood',
  },
});
const TILE: SelectionInput = {
  kind: 'tile_plank',
  name: 'Floor tile',
  data: {
    imagePath: null,
    width: 12,
    length: 24,
    pattern: 'herringbone',
    groutWidth: 0.125,
    groutColor: '#808080',
  },
};
const SLAB: SelectionInput = {
  kind: 'stone_slab',
  name: 'Counter quartz',
  data: { imagePath: null, width: 126, height: 63, vein: 'vertical' },
};

describe('EZD-3124 material selections', () => {
  describeTenantIsolation('material_selection', {
    makeRow: (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      kind: 'color',
      name: 'Cabinet white',
      data: { brand: null, code: null, hex: '#FFFFFF', sheen: null },
    }),
    update: { name: 'Renamed' },
  });

  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let pB = '';
  let sEditor: Session;
  let sListed: Session;
  let sStranger: Session;

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = (await createProjects(tA, 2)) as [string, string];
    [pB] = (await createProjects(tB, 1)) as [string];
    const editor = await createMember({ tenantId: tA, scope: 'all' });
    const listed = await createMember({ tenantId: tA, scope: 'listed', listed: [pA] });
    const stranger = await createMember({ tenantId: tB, scope: 'all' });
    sEditor = await signIn(editor.email);
    sListed = await signIn(listed.email);
    sStranger = await signIn(stranger.email);
  });

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-3124-1 a row of each of the four kinds saves and reads back with every value', async () => {
    const productId = randomUUID();
    const product = productOf(tA, pA, productId);
    for (const input of [COLOR, product, TILE, SLAB]) {
      const id = input === product ? productId : undefined;
      const made = await createSelection(db(sEditor), { projectId: pA, selection: input, ...(id ? { id } : {}) });
      if (!made.ok) throw new Error(`${input.kind} refused: ${made.code}`);
      const back = await getSelection(db(sEditor), { projectId: pA, selectionId: made.value.id });
      if (!back.ok) throw new Error(`${input.kind} not read back`);
      expect(back.value).toMatchObject({ projectId: pA, kind: input.kind, name: input.name });
      expect(back.value.data).toEqual(input.data);
      expect(back.value.createdAt).toEqual(expect.any(String));
      expect(back.value.updatedAt).toEqual(expect.any(String));
    }
    const list = await listSelections(db(sEditor), pA);
    if (!list.ok) throw new Error('list refused');
    expect(list.value.map((s) => s.kind)).toEqual(
      expect.arrayContaining(['color', 'product_image', 'tile_plank', 'stone_slab']),
    );
  });

  it('AC-EZD-3124-1 an update replaces name and values; the kind and project never change', async () => {
    const made = await createSelection(db(sEditor), { projectId: pA, selection: TILE });
    if (!made.ok) throw new Error('save refused');
    const id = made.value.id;
    const next: SelectionInput = {
      ...TILE,
      name: 'Floor tile, stacked',
      data: { ...TILE.data, pattern: 'stack', groutWidth: 0 } as never,
    };
    const up = await updateSelection(db(sEditor), {
      projectId: pA,
      selectionId: id,
      selection: next,
    });
    if (!up.ok) throw new Error(`update refused: ${up.code}`);
    expect(up.value.name).toBe('Floor tile, stacked');
    expect(up.value.data).toEqual(next.data);
    expect(
      await updateSelection(db(sEditor), { projectId: pA, selectionId: id, selection: SLAB }),
    ).toEqual({ ok: false, code: 'kind_changed' });
    const sql = harnessSql();
    await expect(
      sql`update public.material_selection set kind = 'stone_slab' where id = ${id}::uuid`,
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      sql`update public.material_selection set project_id = ${pA2}::uuid where id = ${id}::uuid`,
    ).rejects.toMatchObject({ code: '42501' });
    expect(await deleteSelection(db(sEditor), { projectId: pA, selectionId: id })).toEqual({
      ok: true,
      tenantId: tA,
      value: null,
    });
    expect(await getSelection(db(sEditor), { projectId: pA, selectionId: id })).toEqual({
      ok: false,
      code: 'selection_not_found',
    });
  });

  it('AC-EZD-3124-1 the database check refuses each bad value', async () => {
    const sql = harnessSql();
    const color = { brand: null, code: null, hex: '#FFFFFF', sheen: null };
    const product = { imagePath: null, width: 30, height: 18, productName: null, link: null };
    const tile = {
      imagePath: null,
      width: 12,
      length: 24,
      pattern: 'stack',
      groutWidth: 0.125,
      groutColor: '#FFFFFF',
    };
    const slab = { imagePath: null, width: 126, height: 63, vein: 'horizontal' };
    const bad: [string, Record<string, unknown>][] = [
      ['color', { ...color, hex: '#FFF' }],
      ['color', { ...color, hex: 'FFFFFF' }],
      ['color', { ...color, hex: '#FFFFFG' }],
      ['color', { ...color, hex: null }],
      ['color', { brand: null, code: null, sheen: null }],
      ['product_image', { ...product, width: 0 }],
      ['product_image', { ...product, height: -1 }],
      ['product_image', { ...product, width: '30' }],
      ['tile_plank', { ...tile, width: 0 }],
      ['tile_plank', { ...tile, length: -24 }],
      ['stone_slab', { ...slab, width: 0 }],
      ['stone_slab', { ...slab, height: -63 }],
      ['tile_plank', { ...tile, pattern: 'basketweave' }],
      ['tile_plank', { ...tile, pattern: 'straight' }],
      ['tile_plank', { ...tile, groutWidth: -0.125 }],
      ['stone_slab', { ...slab, vein: 'diagonal' }],
      // No cost or price can ride in data.
      ['tile_plank', { ...tile, unitCost: 4.5 }],
      ['color', { ...color, price: 30 }],
      // An image path outside the row's own company folder.
      ['stone_slab', { ...slab, imagePath: `${tB}/selections/slab.webp` }],
      // A color's values under another kind.
      ['stone_slab', color],
    ];
    for (const [kind, data] of bad) {
      await expect(
        sql`insert into public.material_selection (tenant_id, project_id, kind, name, data)
            values (${tA}::uuid, ${pA}::uuid, ${kind}, 'Bad', ${sql.json(data as never)})`,
        `${kind} ${JSON.stringify(data)}`,
      ).rejects.toMatchObject({ code: '23514' });
    }
    // The same values with the bad one fixed are taken: zero grout is allowed.
    const [ok] = await sql<{ id: string }[]>`
      insert into public.material_selection (tenant_id, project_id, kind, name, data)
      values (${tA}::uuid, ${pA}::uuid, 'tile_plank', 'Good', ${sql.json({ ...tile, groutWidth: 0 } as never)})
      returning id`;
    expect(ok!.id).toEqual(expect.any(String));
    await sql`delete from public.material_selection where id = ${ok!.id}::uuid`;
  });

  it("AC-EZD-3124-2 company B's member cannot read, insert, update or delete company A's rows", async () => {
    const made = await createSelection(db(sEditor), { projectId: pA, selection: COLOR });
    if (!made.ok) throw new Error('save refused');
    const id = made.value.id;
    const b = db(sStranger);
    expect(await listSelections(b, pA)).toEqual({ ok: false, code: 'project_not_found' });
    expect(await getSelection(b, { projectId: pA, selectionId: id })).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    const read = await b.from('material_selection').select('id').eq('id', id);
    expect(read.data).toEqual([]);
    const ins = await b.from('material_selection').insert({
      tenant_id: tA,
      project_id: pA,
      kind: 'color',
      name: 'Planted',
      data: COLOR.data as never,
    });
    expect(ins.error?.code).toBe('42501');
    const upd = await b
      .from('material_selection')
      .update({ name: 'Taken' })
      .eq('id', id)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const del = await b.from('material_selection').delete().eq('id', id).select('id');
    expect(del.data ?? []).toEqual([]);
    expect(await createSelection(b, { projectId: pA, selection: COLOR })).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    const [row] = await harnessSql()<{ name: string }[]>`
      select name from public.material_selection where id = ${id}::uuid`;
    expect(row!.name).toBe('Cabinet white');
    // B's own project still works for B.
    expect((await createSelection(b, { projectId: pB, selection: COLOR })).ok).toBe(true);
  });

  it('AC-EZD-3124-2 a member limited to listed projects cannot read a row of a project outside the list', async () => {
    const inList = await createSelection(db(sEditor), { projectId: pA, selection: SLAB });
    const outside = await createSelection(db(sEditor), { projectId: pA2, selection: SLAB });
    if (!inList.ok || !outside.ok) throw new Error('save refused');
    const l = db(sListed);
    expect((await getSelection(l, { projectId: pA, selectionId: inList.value.id })).ok).toBe(true);
    expect(await listSelections(l, pA2)).toEqual({ ok: false, code: 'project_not_found' });
    const read = await l.from('material_selection').select('id').eq('id', outside.value.id);
    expect(read.data).toEqual([]);
    const ins = await l.from('material_selection').insert({
      tenant_id: tA,
      project_id: pA2,
      kind: 'stone_slab',
      name: 'Planted',
      data: SLAB.data as never,
    });
    expect(ins.error?.code).toBe('42501');
  });

  it('AC-EZD-3124-3 the table has no cost, price or supplier-cost column', async () => {
    const cols = await harnessSql()<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'material_selection' order by ordinal_position`;
    expect(cols.map((c) => c.column_name)).toEqual([
      'id',
      'tenant_id',
      'project_id',
      'kind',
      'name',
      'data',
      'created_at',
      'updated_at',
      'source_selection_id',
    ]);
    const { data } = await adminDb().from('material_selection').select('*').limit(1);
    expect(Object.keys(data?.[0] ?? {}).join(' ')).not.toMatch(/cost|price|sell|markup|supplier/i);
  });
});
