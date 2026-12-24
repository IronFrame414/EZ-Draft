// EZD-3129 (2.5D build spec "Selection types", row Stone or slab: "Slab image, real size, vein direction"; CLAUDE.md
// rule 4; vault/build/assumptions/EZD-3129.md). Against the local stack, under real sessions: a stone or slab saved
// from the form with its slab photo is one material_selection row of kind stone_slab holding the stored image, the real
// width and height and the vein direction; an edit keeps the stored image and cannot change the kind; company B cannot
// change company A's slab. No new table or policy (material_selection, EZD-3124; storage policy, EZD-3131).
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
import { stoneSlabInputOf } from '../../editor/inspector/stone-slab-form';
import type { SelectionInput } from '../../lib/selections/kinds';
import type { Database } from '../db/database.types';
import { saveProductImage } from './product-images';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-3129 stone or slab saved with its slab image', () => {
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
    record = stoneSlabInputOf({ name: 'Calacatta slab', width: `10' 6"`, height: '63"', vein: 'horizontal' })!;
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

  it('stores kind stone_slab with the image, the real width and height and the vein direction', async () => {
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
    expect(rows[0]).toMatchObject({ id: madeId, kind: 'stone_slab', name: 'Calacatta slab' });
    const data = rows[0]!.data as Record<string, unknown>;
    expect(data).toMatchObject({ width: 126, height: 63, vein: 'horizontal' });
    expect(Object.keys(data).sort()).toEqual(['height', 'imagePath', 'vein', 'width']);
    expect(data.imagePath as string).toMatch(
      new RegExp(`^${tA}/${pA}/selections/${madeId}/[0-9a-f-]{36}\\.webp$`),
    );
    const got = await adminDb()
      .storage.from('media')
      .download(data.imagePath as string);
    expect(got.error).toBeNull();
  });

  it('an edit keeps the stored image and cannot change the kind', async () => {
    const kept = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: madeId,
      selection: {
        ...record,
        data: { ...(record.data as object), vein: 'vertical' },
      } as SelectionInput,
      bytes: null,
    });
    if (!kept.ok) throw new Error(`refused: ${kept.code}`);
    expect(kept.value.data).toMatchObject({ vein: 'vertical', width: 126, height: 63 });
    expect((kept.value.data as { imagePath: string | null }).imagePath).toMatch(
      new RegExp(`^${tA}/${pA}/selections/${madeId}/`),
    );
    const turned = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: madeId,
      selection: {
        kind: 'product_image',
        name: 'Calacatta slab',
        data: { imagePath: null, width: 12, height: 24, productName: null, link: null },
      },
      bytes: null,
    });
    expect(turned).toEqual({ ok: false, code: 'kind_changed' });
  });

  it("company B cannot change company A's slab", async () => {
    const r = await saveProductImage(db(sB), {
      projectId: pA,
      selectionId: madeId,
      selection: { ...record, name: 'Taken' } as SelectionInput,
      bytes: photo,
    });
    expect(r.ok).toBe(false);
    expect((await rowsOf(pA))[0]).toMatchObject({ name: 'Calacatta slab' });
  });
});
