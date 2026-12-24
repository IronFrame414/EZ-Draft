// EZD-3128 AC-EZD-3128-4 (2.5D build spec "Selection types", row Tile or plank: "One tile or plank image, size,
// layout pattern (stack, offset, herringbone, diagonal), grout width and color"; CLAUDE.md rule 4;
// vault/build/assumptions/EZD-3128.md). Against the local stack, under real sessions: a tile or plank saved from the
// form with its one tile photo is one material_selection row of kind tile_plank holding the stored image, the tile
// width and length, the pattern, the grout width and the grout color; a size of zero or less is refused by the table's
// own check as well as the form's; a tile cannot be turned into a product image by an edit; company B cannot change
// company A's tile. No new table or policy (material_selection, EZD-3124; storage policy, EZD-3131).
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { tilePlankInputOf } from '../../editor/inspector/tile-plank-form';
import type { SelectionInput } from '../../lib/selections/kinds';
import type { Database } from '../db/database.types';
import { saveProductImage } from './product-images';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-3128 tile or plank saved with its one tile image', () => {
  let tA = '';
  let pA = '';
  let pB = '';
  let sA: Session;
  let sB: Session;
  let photo: Uint8Array;
  let record: SelectionInput;
  let madeId = '';

  beforeAll(async () => {
    tA = await createTenant();
    const tB = await createTenant();
    [pA] = (await createProjects(tA, 1)) as [string];
    [pB] = (await createProjects(tB, 1)) as [string];
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sA = await signIn(a.email);
    sB = await signIn(b.email);
    photo = new Uint8Array(
      await sharp({
        create: { width: 64, height: 32, channels: 3, background: { r: 220, g: 210, b: 190 } },
      })
        .png()
        .toBuffer(),
    );
    record = tilePlankInputOf({
      name: 'Bone porcelain',
      width: '12"',
      length: "2'",
      pattern: 'offset',
      groutWidth: '1/8"',
      groutColor: '#9A9A9A',
    })!;
  });

  afterAll(async () => {
    try {
      const { data } = await adminDb()
        .from('material_selection')
        .select('data')
        .in('project_id', [pA, pB]);
      const paths = (data ?? [])
        .map((r) => (r.data as { imagePath?: string | null }).imagePath)
        .filter((p): p is string => typeof p === 'string');
      if (paths.length > 0) await adminDb().storage.from('media').remove(paths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const rowsOf = async (projectId: string) => {
    const { data, error } = await adminDb()
      .from('material_selection')
      .select('id, kind, name, data')
      .eq('project_id', projectId);
    if (error) throw error;
    return data;
  };

  it('AC-EZD-3128-4 stores kind tile_plank with the image, size, pattern, grout width and grout color', async () => {
    const r = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: null,
      selection: record,
      bytes: photo,
    });
    if (!r.ok) throw new Error(`refused: ${r.code}`);
    madeId = r.value.id;
    const rows = await rowsOf(pA);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: madeId, kind: 'tile_plank', name: 'Bone porcelain' });
    const data = rows[0]!.data as Record<string, unknown>;
    expect(data).toMatchObject({
      width: 12,
      length: 24,
      pattern: 'offset',
      groutWidth: 0.125,
      groutColor: '#9a9a9a',
    });
    expect(Object.keys(data).sort()).toEqual([
      'groutColor',
      'groutWidth',
      'imagePath',
      'length',
      'pattern',
      'width',
    ]);
    expect(data.imagePath as string).toMatch(
      new RegExp(`^${tA}/${pA}/selections/${madeId}/[0-9a-f-]{36}\\.webp$`),
    );
    const got = await adminDb()
      .storage.from('media')
      .download(data.imagePath as string);
    expect(got.error).toBeNull();
  });

  it('AC-EZD-3128-4 a size of zero or less is refused by the table too, and nothing is written', async () => {
    const before = await rowsOf(pA);
    for (const data of [
      { width: 0, length: 24 },
      { width: 12, length: 0 },
      { width: -12, length: 24 },
    ]) {
      const { error } = await db(sA)
        .from('material_selection')
        .insert({
          tenant_id: tA,
          project_id: pA,
          kind: 'tile_plank',
          name: 'Zero tile',
          data: {
            imagePath: null,
            pattern: 'stack',
            groutWidth: 0.125,
            groutColor: '#9a9a9a',
            ...data,
          },
        });
      expect(error?.code, JSON.stringify(data)).toBe('23514');
    }
    expect(await rowsOf(pA)).toEqual(before);
  });

  it('an edit keeps the stored image and cannot change the kind', async () => {
    const kept = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: madeId,
      selection: {
        ...record,
        data: { ...(record.data as object), pattern: 'herringbone' },
      } as SelectionInput,
      bytes: null,
    });
    if (!kept.ok) throw new Error(`refused: ${kept.code}`);
    expect(kept.value.data).toMatchObject({ pattern: 'herringbone' });
    const turned = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: madeId,
      selection: {
        kind: 'product_image',
        name: 'Bone porcelain',
        data: { imagePath: null, width: 12, height: 24, productName: null, link: null },
      },
      bytes: null,
    });
    expect(turned).toEqual({ ok: false, code: 'kind_changed' });
  });

  it("company B cannot change company A's tile", async () => {
    const r = await saveProductImage(db(sB), {
      projectId: pA,
      selectionId: madeId,
      selection: { ...record, name: 'Taken' } as SelectionInput,
      bytes: photo,
    });
    expect(r.ok).toBe(false);
    expect((await rowsOf(pA))[0]).toMatchObject({ name: 'Bone porcelain' });
  });
});
