// EZD-3127 (2.5D build spec "Selection types", row Product image: "Image, real width and height, product name and
// link"; "Sources": "Uploaded photos, with real size entered"; AC-EZD-3127-1..3; vault/build/assumptions/EZD-3127.md):
// a product image selection made or changed from an uploaded photo. Under the caller's session throughout (RLS on
// material_selection; the storage policy storage_media_selection_image_insert of
// 20261223120000_material_selection_company_catalog.sql checks the company, the project scope and the caller's own
// Edit model switch).
// - The photo is a PNG, JPEG or WebP by its first bytes, of at most TEXTURE_MAX_BYTES (the catalog item files' limit).
//   The server keeps only a compressed copy, the 1024 px WebP a catalog item's texture is (catalog-files.ts
//   textureCopy), at media/<tenant_id>/<project_id>/selections/<selection_id>/<uuid>.webp: the company's own folder,
//   as a project row's image copy (company-selections.ts). A new name every time; nothing is overwritten or removed.
// - The row's id is picked here first, so the image sits in its own row's folder, then the row is written.
// - EZD-3128: a tile or plank selection's one tile image is uploaded the same way (the same checks, copy and folder);
//   its record keeps width, length, pattern, grout width and grout color as the caller sent them.
// - EZD-3129: a stone or slab selection's slab image is uploaded the same way; its record keeps the real width and
//   height and the vein direction as the caller sent them.
// - EZD-3130: instead of a photo, `readId` names the caller's own supplier link read (link-read.ts); its found image is
//   copied the same way (the same checks and compressed copy), only when the form is saved. A photo sent too wins.
// - The image is answered only as a short signed link (SELECTION_IMAGE_LINK_SECONDS), never its bytes or a lasting URL.
import { randomUUID } from 'node:crypto';
import { TEXTURE_MAX_BYTES, textureTypeOf } from '../../lib/catalog/catalog';
import type { MaterialSelection, SelectionInput } from '../../lib/selections/kinds';
import { textureCopy } from '../catalog/catalog-files';
import {
  signedDownloadUrl,
  StorageError,
  uploadObject,
  type DbClient,
} from '../storage/objects';
import { projectImageFolder } from './company-selections';
import { readImageBytes } from './link-read';
import {
  createSelection,
  getSelection,
  projectTenant,
  updateSelection,
  type SelectionRefusal,
} from './material-selections';

export const SELECTION_IMAGE_LINK_SECONDS = 300;

export type ProductImageRefusal =
  | SelectionRefusal
  | 'file_required'
  | 'file_type'
  | 'file_too_large'
  | 'read_not_found';
export type ProductImageResult =
  | { ok: true; tenantId: string; value: MaterialSelection }
  | { ok: false; code: ProductImageRefusal };

/** Why the photo's bytes cannot be kept (wrong kind by its bytes first, then too big), or null. */
export function photoRefusal(bytes: Uint8Array): 'file_type' | 'file_too_large' | null {
  if (textureTypeOf(bytes.subarray(0, 16)) === null) return 'file_type';
  if (bytes.byteLength > TEXTURE_MAX_BYTES) return 'file_too_large';
  return null;
}

/**
 * Makes (selectionId null) or changes a product image (or EZD-3128 tile or plank) selection. `bytes` is the uploaded photo; a new selection needs
 * one, a change without one keeps the stored image. The record's imagePath is the server's, never the caller's.
 */
export async function saveProductImage(
  client: DbClient,
  input: {
    projectId: string;
    selectionId: string | null;
    selection: SelectionInput;
    bytes: Uint8Array | null;
    /** EZD-3130: the caller's own link read whose image is kept when no photo is sent. */
    readId?: string | null;
  },
): Promise<ProductImageResult> {
  const { projectId, selectionId, selection } = input;
  let { bytes } = input;
  if (selection.kind !== 'product_image' && selection.kind !== 'tile_plank' && selection.kind !== 'stone_slab')
    return { ok: false, code: 'invalid_input' };
  if (bytes === null && input.readId != null) {
    const found = await readImageBytes(client, projectId, input.readId);
    if (!found.ok) {
      // A read with no image is as no photo: a new selection still needs one, a change keeps the stored image.
      if (found.code === 'read_not_found') return { ok: false, code: 'read_not_found' };
    } else bytes = found.bytes;
  }
  if (bytes !== null) {
    const refused = photoRefusal(bytes);
    if (refused !== null) return { ok: false, code: refused };
  } else if (selectionId === null) return { ok: false, code: 'file_required' };

  let tenantId: string | null;
  let keptPath: string | null = null;
  if (selectionId === null) {
    tenantId = await projectTenant(client, projectId);
    if (tenantId === null) return { ok: false, code: 'project_not_found' };
  } else {
    const before = await getSelection(client, { projectId, selectionId });
    if (!before.ok) return before;
    const prior = before.value;
    if (prior.kind === 'color' || prior.kind !== selection.kind) return { ok: false, code: 'kind_changed' };
    tenantId = before.tenantId;
    keptPath = prior.data.imagePath;
  }

  const id = selectionId ?? randomUUID();
  let imagePath = keptPath;
  if (bytes !== null) {
    const copy = await textureCopy(bytes);
    if (copy === null) return { ok: false, code: 'file_type' };
    imagePath = `${projectImageFolder(tenantId, projectId, id)}${randomUUID()}.webp`;
    try {
      await uploadObject(client, { bucket: 'media', path: imagePath }, new Uint8Array(copy), 'image/webp');
    } catch (e) {
      if (e instanceof StorageError && e.code === 'upload_refused') return { ok: false, code: 'permission_denied' };
      throw e;
    }
  }
  // The kind is unchanged; only the image path is the server's.
  const record = { ...selection, data: { ...selection.data, imagePath } } as SelectionInput;
  return selectionId === null
    ? createSelection(client, { projectId, selection: record, id })
    : updateSelection(client, { projectId, selectionId, selection: record });
}

/** A short signed link to a project selection's stored image, or why not (no_image: none stored). */
export async function selectionImageLink(
  client: DbClient,
  input: { projectId: string; selectionId: string },
): Promise<
  | { ok: true; tenantId: string; value: { url: string; expiresIn: number } }
  | { ok: false; code: SelectionRefusal | 'no_image' }
> {
  const got = await getSelection(client, input);
  if (!got.ok) return got;
  const s = got.value;
  const path = s.kind === 'color' ? null : s.data.imagePath;
  if (path === null) return { ok: false, code: 'no_image' };
  try {
    const url = await signedDownloadUrl(
      client,
      { bucket: 'media', path },
      { expiresIn: SELECTION_IMAGE_LINK_SECONDS },
    );
    return { ok: true, tenantId: got.tenantId, value: { url, expiresIn: SELECTION_IMAGE_LINK_SECONDS } };
  } catch (e) {
    if (e instanceof StorageError && e.code === 'object_not_found') return { ok: false, code: 'no_image' };
    throw e;
  }
}
