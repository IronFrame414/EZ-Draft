// EZD-2117 (S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"; S09 Decision 9 "The page image
// is the default thumbnail and texture. A Texture/photo field allows upload of a different one"; 03c catalog_item
// spec_sheet_path, texture_path, thumb_path (256 px); vault/build/assumptions/EZD-1605.md Settled "Spec sheet PDF
// storage"; AC-EZD-2117-1, -2): the files a catalog item keeps, in the company catalog folder
// `<tenant>/tenant/catalog/items/<item>/` of the media bucket, a new name on every upload (nothing is overwritten).
// Session client throughout: the storage policy storage_media_catalog_file_insert and set_catalog_spec_sheet check the
// company, the caller's own Edit catalog switch and a listed item they can see (supabase/migrations/
// 20261215150000_catalog_item_files.sql).
// - Spec sheet: up to 52,428,800 bytes, so the browser uploads it straight to Storage with an upload URL the server
//   signs (architecture Storage: browser uploads never pass through the app server); the finish call checks the
//   stored object (a PDF, its size, the caller's own upload, "%PDF-" first bytes) and points the item at it.
// - Texture/photo: a PNG, JPEG or WebP of at most 4,000,000 bytes, sent to the server, which makes the 256 px thumbnail
//   and the 1024 px texture as WebP (the same copies a page read makes, EZD-1603) and points the item at both.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import {
  isPdfHead,
  SPEC_SHEET_MAX_BYTES,
  TEXTURE_MAX_BYTES,
  textureTypeOf,
  type ItemDetail,
} from '../../lib/catalog/catalog';
import type { SignedUpload } from '../../lib/storage/upload';
import type { Database } from '../db/database.types';
import { createSignedUpload, StorageError, uploadObject } from '../storage/objects';
import { loadItemDetail, type MoneySwitches } from './catalog';

type Db = SupabaseClient<Database>;

// The page read's sizes (jobs/ai-purposes/catalog-read.ts THUMB_PX, TEXTURE_PX), repeated so this route does not load
// the AI job module.
export const ITEM_THUMB_PX = 256;
export const ITEM_TEXTURE_PX = 1024;
const MAX_INPUT_PIXELS = 40_000_000;

export type ItemFileFailure =
  | 'catalog_item_not_found'
  | 'file_type'
  | 'file_too_large'
  | 'upload_refused'
  | 'spec_sheet_invalid';

/** EZD-3127: the 1024 px WebP texture copy of a PNG, JPEG or WebP (turned upright), or null when sharp cannot read
 * it (a broken or disguised file). Also the stored copy of a product image selection (server/selections). */
export async function textureCopy(bytes: Uint8Array): Promise<Buffer | null> {
  try {
    return await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(ITEM_TEXTURE_PX, ITEM_TEXTURE_PX, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    return null;
  }
}

const folderOf = (tenantId: string, itemId: string) => `${tenantId}/tenant/catalog/items/${itemId}`;

// The listed item's company, or null (RLS: the claim tenant; a project-only item needs the project in scope).
async function itemTenant(client: Db, itemId: string): Promise<string | null> {
  const { data, error } = await client
    .from('catalog_item')
    .select('tenant_id')
    .eq('id', itemId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw error;
  return data?.tenant_id ?? null;
}

/** An upload URL for one spec sheet of `size` bytes, or why not. */
export async function startSpecSheetUpload(
  client: Db,
  itemId: string,
  size: number,
): Promise<{ upload: SignedUpload } | { failed: ItemFileFailure }> {
  if (!Number.isInteger(size) || size < 1 || size > SPEC_SHEET_MAX_BYTES) return { failed: 'file_too_large' };
  const tenantId = await itemTenant(client, itemId);
  if (tenantId === null) return { failed: 'catalog_item_not_found' };
  try {
    const upload = await createSignedUpload(client, {
      bucket: 'media',
      path: `${folderOf(tenantId, itemId)}/${randomUUID()}.pdf`,
    });
    return { upload };
  } catch (e) {
    // The policy refuses a member without Edit catalog or an item they cannot change.
    if (e instanceof StorageError && e.code === 'upload_refused') return { failed: 'upload_refused' };
    throw e;
  }
}

// The stored object's first bytes, through a short signed link (a ranged read; the file may be 50 MB).
async function firstBytes(client: Db, path: string, fetchFn: typeof fetch): Promise<Uint8Array | null> {
  const signed = await client.storage.from('media').createSignedUrl(path, 60);
  if (signed.error) return null;
  const res = await fetchFn(signed.data.signedUrl, { headers: { Range: 'bytes=0-7' } });
  if (!res.ok) return null;
  return new Uint8Array(await res.arrayBuffer()).subarray(0, 8);
}

/** Points the item at the spec sheet the caller uploaded to `path`; answers the item detail, or why not. */
export async function finishSpecSheetUpload(
  client: Db,
  itemId: string,
  path: string,
  money: MoneySwitches,
  fetchFn: typeof fetch = fetch,
): Promise<{ item: ItemDetail; tenantId: string } | { failed: ItemFileFailure }> {
  const tenantId = await itemTenant(client, itemId);
  if (tenantId === null) return { failed: 'catalog_item_not_found' };
  if (!path.startsWith(`${folderOf(tenantId, itemId)}/`)) return { failed: 'spec_sheet_invalid' };
  const head = await firstBytes(client, path, fetchFn);
  if (head === null) return { failed: 'spec_sheet_invalid' };
  if (!isPdfHead(head)) return { failed: 'file_type' };
  const { error } = await client.rpc('set_catalog_spec_sheet', { p_item: itemId, p_path: path });
  if (error) {
    if (error.code === 'P0002') return { failed: 'catalog_item_not_found' };
    if (error.code === 'P0001') return { failed: 'spec_sheet_invalid' };
    throw error;
  }
  const item = await loadItemDetail(client, itemId, money);
  return item === null ? { failed: 'catalog_item_not_found' } : { item, tenantId };
}

/** Stores a chosen texture/photo as the item's thumbnail and texture; answers the item detail, or why not. */
export async function storeItemTexture(
  client: Db,
  itemId: string,
  bytes: Uint8Array,
  money: MoneySwitches,
): Promise<{ item: ItemDetail; tenantId: string } | { failed: ItemFileFailure }> {
  if (textureTypeOf(bytes) === null) return { failed: 'file_type' };
  if (bytes.byteLength > TEXTURE_MAX_BYTES) return { failed: 'file_too_large' };
  const tenantId = await itemTenant(client, itemId);
  if (tenantId === null) return { failed: 'catalog_item_not_found' };
  let thumb: Buffer;
  try {
    thumb = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(ITEM_THUMB_PX, ITEM_THUMB_PX, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    // Not a picture sharp can read (a broken or disguised file).
    return { failed: 'file_type' };
  }
  const texture = await textureCopy(bytes);
  if (texture === null) return { failed: 'file_type' };
  const name = `${folderOf(tenantId, itemId)}/${randomUUID()}`;
  const paths = { thumb: `${name}-thumb.webp`, texture: `${name}-texture.webp` };
  try {
    await uploadObject(client, { bucket: 'media', path: paths.thumb }, new Uint8Array(thumb), 'image/webp');
    await uploadObject(client, { bucket: 'media', path: paths.texture }, new Uint8Array(texture), 'image/webp');
  } catch (e) {
    if (e instanceof StorageError && e.code === 'upload_refused') return { failed: 'upload_refused' };
    throw e;
  }
  const saved = await client
    .from('catalog_item')
    .update({ thumb_path: paths.thumb, texture_path: paths.texture })
    .eq('id', itemId)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (saved.error) throw saved.error;
  if (saved.data === null) return { failed: 'catalog_item_not_found' };
  const item = await loadItemDetail(client, itemId, money);
  return item === null ? { failed: 'catalog_item_not_found' } : { item, tenantId };
}
