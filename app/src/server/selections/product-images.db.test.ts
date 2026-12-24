// EZD-3127 AC-EZD-3127-1, -2, -3 (2.5D build spec "Selection types", row Product image: "Image, real width and
// height, product name and link", "Image at true size on the surface"; "Sources": "Uploaded photos, with real size
// entered"; CLAUDE.md rule 4; vault/build/assumptions/EZD-3127.md). Against the local stack, under real sessions:
// - a 24 in. x 24 in. product image from an uploaded photo is one material_selection row of kind product_image whose
//   imagePath is the stored file, a compressed WebP copy under the company's own folder
//   (<tenant>/<project>/selections/<selection>/), and its real size repeats 5 across and 4 up a 120 in. x 96 in.
//   surface (120 / 24, 96 / 24);
// - a file that is not a PNG, JPEG or WebP by its bytes, or over 4,000,000 bytes (the catalog item files' limit), is
//   refused and nothing is written;
// - a member of company B cannot get a signed link for, overwrite or delete company A's selection image, nor change
//   the selection; company A's member gets a short signed link that serves the stored copy.
// No new table or policy: material_selection (EZD-3124) and storage_media_selection_image_insert (EZD-3131).
import { randomUUID } from 'node:crypto';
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
import { productImageInputOf } from '../../editor/inspector/product-image-form';
import { imageRepeat } from '../../lib/selections/image-repeat';
import type { SelectionInput } from '../../lib/selections/kinds';
import type { Database } from '../db/database.types';
import { saveProductImage, SELECTION_IMAGE_LINK_SECONDS, selectionImageLink } from './product-images';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

const isWebp = (b: Uint8Array) =>
  String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP';

describe('EZD-3127 product images at real size, from an uploaded photo', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let sA: Session;
  let sB: Session;
  let photo: Uint8Array;
  let record: SelectionInput;
  let madeId = '';
  let madePath = '';

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = (await createProjects(tA, 1)) as [string];
    [pB] = (await createProjects(tB, 1)) as [string];
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sA = await signIn(a.email);
    sB = await signIn(b.email);
    photo = new Uint8Array(
      await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 180, g: 140, b: 90 } } })
        .png()
        .toBuffer(),
    );
    record = productImageInputOf({
      productName: 'Oak leaf wallpaper',
      width: "2'",
      height: '24"',
      link: 'https://example.test/oak-leaf',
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
  const stored = async (path: string) => {
    const got = await adminDb().storage.from('media').download(path);
    return got.error === null && got.data !== null ? new Uint8Array(await got.data.arrayBuffer()) : null;
  };

  it('AC-EZD-3127-1 a 24 x 24 product image is one product_image row with the stored file, 5 across and 4 up 120 x 96', async () => {
    const r = await saveProductImage(db(sA), { projectId: pA, selectionId: null, selection: record, bytes: photo });
    if (!r.ok) throw new Error(`refused: ${r.code}`);
    madeId = r.value.id;
    const rows = await rowsOf(pA);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row).toMatchObject({ id: madeId, kind: 'product_image', name: 'Oak leaf wallpaper' });
    const data = row.data as { imagePath: string; width: number; height: number; productName: string; link: string };
    expect(data).toMatchObject({
      width: 24,
      height: 24,
      productName: 'Oak leaf wallpaper',
      link: 'https://example.test/oak-leaf',
    });
    madePath = data.imagePath;
    // The company's own folder, the row's own subfolder, a WebP copy.
    expect(madePath.startsWith(`${tA}/${pA}/selections/${madeId}/`)).toBe(true);
    expect(madePath).toMatch(/\/[0-9a-f-]{36}\.webp$/);
    const bytes = await stored(madePath);
    expect(bytes).not.toBeNull();
    expect(isWebp(bytes!)).toBe(true);
    expect(imageRepeat({ width: 120, height: 96 }, { width: data.width, height: data.height })).toEqual({
      across: 5,
      up: 4,
    });
  });

  it('AC-EZD-3127-2 a file that is not a JPEG, PNG or WebP by its bytes, or over 4,000,000 bytes, is refused', async () => {
    const gif = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]);
    const pdf = new TextEncoder().encode('%PDF-1.7\n%fake\n');
    const big = new Uint8Array(4_000_001);
    big.set(photo.subarray(0, 8));
    // A PNG signature on bytes sharp cannot read is not a picture either.
    const disguised = new Uint8Array(200);
    disguised.set(photo.subarray(0, 8));
    const before = await rowsOf(pA);
    for (const [bytes, code] of [
      [gif, 'file_type'],
      [pdf, 'file_type'],
      [big, 'file_too_large'],
      [disguised, 'file_type'],
    ] as const) {
      const r = await saveProductImage(db(sA), { projectId: pA, selectionId: null, selection: record, bytes });
      expect(r, code).toEqual({ ok: false, code });
    }
    expect(await saveProductImage(db(sA), { projectId: pA, selectionId: null, selection: record, bytes: null })).toEqual(
      { ok: false, code: 'file_required' },
    );
    expect(await rowsOf(pA)).toEqual(before);
  });

  it('AC-EZD-3127-3 company A gets a short signed link to its own image', async () => {
    const link = await selectionImageLink(db(sA), { projectId: pA, selectionId: madeId });
    if (!link.ok) throw new Error(`refused: ${link.code}`);
    expect(link.value.expiresIn).toBe(SELECTION_IMAGE_LINK_SECONDS);
    expect(SELECTION_IMAGE_LINK_SECONDS).toBeLessThanOrEqual(300);
    const res = await fetch(link.value.url);
    expect(res.status).toBe(200);
    expect(isWebp(new Uint8Array(await res.arrayBuffer()))).toBe(true);
  });

  it("AC-EZD-3127-3 company B cannot get a signed link for, overwrite or delete company A's selection image", async () => {
    // Through the app's server code.
    expect((await selectionImageLink(db(sB), { projectId: pA, selectionId: madeId })).ok).toBe(false);
    const changed = await saveProductImage(db(sB), {
      projectId: pA,
      selectionId: madeId,
      selection: { ...record, name: 'Taken' } as SelectionInput,
      bytes: photo,
    });
    expect(changed.ok).toBe(false);
    // B's own project cannot name A's selection either.
    expect((await selectionImageLink(db(sB), { projectId: pB, selectionId: madeId })).ok).toBe(false);

    // Straight to Storage, with both of B's clients.
    const before = await stored(madePath);
    for (const client of [sB.serverDb, sB.browserDb]) {
      const media = client.storage.from('media');
      const signed = await media.createSignedUrl(madePath, 60);
      expect(signed.data?.signedUrl ?? null).toBeNull();
      const signedMany = await media.createSignedUrls([madePath], 60);
      expect(signedMany.data?.[0]?.signedUrl ?? null).toBeNull();
      const over = await media.upload(madePath, photo, { contentType: 'image/png', upsert: true });
      expect(over.error).not.toBeNull();
      const beside = await media.upload(`${tA}/${pA}/selections/${madeId}/${randomUUID()}.webp`, photo, {
        contentType: 'image/webp',
      });
      expect(beside.error).not.toBeNull();
      await media.remove([madePath]);
    }
    expect(await stored(madePath)).toEqual(before);
    const rows = await rowsOf(pA);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: madeId, name: 'Oak leaf wallpaper' });
    expect((rows[0]!.data as { imagePath: string }).imagePath).toBe(madePath);
  });

  it("AC-EZD-3127-3 company B's own image sits under company B's folder, which A cannot read", async () => {
    const r = await saveProductImage(db(sB), { projectId: pB, selectionId: null, selection: record, bytes: photo });
    if (!r.ok) throw new Error(`refused: ${r.code}`);
    const path = (r.value.data as { imagePath: string }).imagePath;
    expect(path.startsWith(`${tB}/${pB}/selections/${r.value.id}/`)).toBe(true);
    expect((await selectionImageLink(db(sA), { projectId: pB, selectionId: r.value.id })).ok).toBe(false);
    const signed = await sA.serverDb.storage.from('media').createSignedUrl(path, 60);
    expect(signed.data?.signedUrl ?? null).toBeNull();
  });

  it('an edit with a new photo stores a new copy in the same folder; without one it keeps the stored image', async () => {
    const kept = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: madeId,
      selection: { ...record, name: 'Oak leaf wallpaper, sage' } as SelectionInput,
      bytes: null,
    });
    if (!kept.ok) throw new Error(`refused: ${kept.code}`);
    expect((kept.value.data as { imagePath: string }).imagePath).toBe(madePath);
    const next = await saveProductImage(db(sA), {
      projectId: pA,
      selectionId: madeId,
      selection: record,
      bytes: photo,
    });
    if (!next.ok) throw new Error(`refused: ${next.code}`);
    const nextPath = (next.value.data as { imagePath: string }).imagePath;
    expect(nextPath).not.toBe(madePath);
    expect(nextPath.startsWith(`${tA}/${pA}/selections/${madeId}/`)).toBe(true);
    expect(await rowsOf(pA)).toHaveLength(1);
    madePath = nextPath;
  });
});
