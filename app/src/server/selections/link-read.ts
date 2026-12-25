// EZD-3130 (2.5D build spec "Selections and materials > Sources": "Supplier links: the image and size are pulled from
// the product page where the page allows it, else entered by hand"; AC-EZD-3130-1..3; vault/build/assumptions/
// EZD-3130.md): a selection form's Read of a product link, under the member's session throughout.
// - The read is queued by the route with the catalog's startCatalogLinkRead (server/catalog/read-link.ts): an address
//   that is not http or https is refused before any job is queued. It is not imported here, so the files that use
//   these readers (product-images.ts) make no job.
// - readSelectionLink answers only what a selection form fills: the product name, the width and the height (decimal
//   inches; null where the page gave none), the page address and a short signed link to the found image. The page
//   price (catalog_read.page_cost) and the field confidence are never selected, so no answer of a selection read
//   carries a price, whatever the caller's permissions. RLS on catalog_read: only the member who started the read,
//   in their own company and project scope; a read of another project is not answered here either.
// - readImageBytes reads the found image (its 1024 px texture copy, else the 256 px thumb) for the product-image route,
//   which keeps its own compressed copy in the selection's folder when the form is saved (product-images.ts).
//   Nothing is written to a selection before then.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { readObject, signedDownloadUrl, StorageError } from '../storage/objects';

type Client = SupabaseClient<Database>;

// The found image's signed link lives as long as a saved selection's image link (product-images.ts, 300 s).
export const READ_IMAGE_LINK_SECONDS = 300;

/** What a selection form fills from a read; no price and no confidence. */
export type SelectionLinkRead = {
  readId: string;
  sourceUrl: string | null;
  name: string | null;
  width: number | null;
  height: number | null;
  imageUrl: string | null;
};

const inches = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

type ReadRowPaths = {
  id: string;
  source_url: string | null;
  fields: unknown;
  thumb_path: string | null;
  texture_path: string | null;
};

async function readRow(
  client: Client,
  projectId: string,
  readId: string,
): Promise<ReadRowPaths | null> {
  const { data, error } = await client
    .from('catalog_read')
    .select('id, source_url, fields, thumb_path, texture_path')
    .eq('id', readId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** The caller's own read of this project as a selection form uses it, or null when there is none they may see. */
export async function readSelectionLink(
  client: Client,
  projectId: string,
  readId: string,
): Promise<SelectionLinkRead | null> {
  const row = await readRow(client, projectId, readId);
  if (row === null) return null;
  const fields = (row.fields ?? {}) as Record<string, unknown>;
  const path = row.thumb_path ?? row.texture_path;
  let imageUrl: string | null = null;
  if (path !== null) {
    try {
      imageUrl = await signedDownloadUrl(
        client,
        { bucket: 'media', path },
        { expiresIn: READ_IMAGE_LINK_SECONDS },
      );
    } catch (e) {
      if (!(e instanceof StorageError)) throw e;
    }
  }
  return {
    readId: row.id,
    sourceUrl: row.source_url,
    name: text(fields.name),
    width: inches(fields.width),
    height: inches(fields.height),
    imageUrl,
  };
}

/** The found image's bytes of the caller's own read: null when the read is not theirs or found no image. */
export async function readImageBytes(
  client: Client,
  projectId: string,
  readId: string,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; code: 'read_not_found' | 'no_image' }> {
  const row = await readRow(client, projectId, readId);
  if (row === null) return { ok: false, code: 'read_not_found' };
  for (const path of [row.texture_path, row.thumb_path]) {
    if (path === null) continue;
    const bytes = await readObject(client, { bucket: 'media', path }).catch((e: unknown) => {
      if (e instanceof StorageError) return null;
      throw e;
    });
    if (bytes !== null) return { ok: true, bytes };
  }
  return { ok: false, code: 'no_image' };
}
