// EZD-1603 (S09 Controls "Product page URL", "Image found on page", "Pending product card"; Permissions "Cost: See
// company costs"; vault/build/assumptions/EZD-1603.md Settled "Where the read result goes", "Live updates for the read
// job", "Who sees the pending card"): the server side of an Add product link read, under the member's session.
// startCatalogLinkRead queues one ai_read job (catalog.read_page) on the open project, so its progress reaches the
// drawer on the project channel; enqueue_job checks the company and the project scope. readCatalogRead answers one
// catalog_read row (RLS: only the member who started it), its thumbnail as a 900 s signed link, and the page price only
// with See company costs. discardCatalogRead removes the row when the card closes.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CATALOG_READ_PAGE_PURPOSE,
  type CatalogRead,
  type FieldConfidence,
  type ReadFields,
  type ReadRow,
} from '../../lib/catalog/catalog-read';
import type { Database } from '../db/database.types';
import { enqueueJob } from '../jobs/enqueue';
import { pageUrl } from '../net/page-reader';

type Client = SupabaseClient<Database>;

export const THUMB_LINK_SECONDS = 900;

export type StartedLinkRead = { jobId: string } | { refused: 'invalid_url' };

export async function startCatalogLinkRead(
  client: Client,
  projectId: string,
  url: string,
  options: { kick?: () => void } = {},
): Promise<StartedLinkRead> {
  const checked = pageUrl(url);
  if (checked === null) return { refused: 'invalid_url' };
  const { id } = await enqueueJob(
    client,
    {
      kind: 'ai_read',
      projectId,
      payload: { purpose: CATALOG_READ_PAGE_PURPOSE, input: { url: checked.toString() } },
    },
    options,
  );
  return { jobId: id };
}

const EMPTY_FIELDS: ReadFields = {
  name: null,
  brand: null,
  model: null,
  width: null,
  depth: null,
  height: null,
  finish: null,
  leadTime: null,
  category: null,
  subcategory: null,
};

/** One read of the caller's own, or null when there is none they may see. */
export async function readCatalogRead(
  client: Client,
  readId: string,
  opts: { seeCosts: boolean },
): Promise<CatalogRead | null> {
  const { data, error } = await client
    .from('catalog_read')
    .select('id, mode, source_url, fields, confidence, thumb_path, page_cost')
    .eq('id', readId)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;
  let thumbUrl: string | null = null;
  if (data.thumb_path !== null) {
    const signed = await client.storage.from('media').createSignedUrl(data.thumb_path, THUMB_LINK_SECONDS);
    thumbUrl = signed.error ? null : signed.data.signedUrl;
  }
  const read: CatalogRead = {
    id: data.id,
    mode: data.mode as CatalogRead['mode'],
    sourceUrl: data.source_url,
    fields: { ...EMPTY_FIELDS, ...(data.fields as Partial<ReadFields>) },
    confidence: data.confidence as Partial<Record<ReadRow, FieldConfidence>>,
    thumbUrl,
  };
  if (opts.seeCosts) read.pageCost = data.page_cost === null ? null : Number(data.page_cost);
  else {
    // The price row's confidence (its reason is free text from the page and can state the price) is a company cost too.
    read.confidence = { ...read.confidence };
    delete read.confidence.price;
  }
  return read;
}

/** Removes the caller's own read (the card closed); false when there was none. */
export async function discardCatalogRead(client: Client, readId: string): Promise<boolean> {
  const { data, error } = await client.from('catalog_read').delete().eq('id', readId).select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
}
