// EZD-1119 (AC-EZD-1119-1, -2; vault/build/assumptions/EZD-1119.md Settled "Finish schedule rows", "Which renders
// print", "The drawing list has no image item"): what R1.0 reads from the database.
// - readFinishItems: the catalog items a model's finishes name, by id: name, brand, model, finish and group, never a
//   price. Deleted items still read (they are only hidden from lists, EZD-1607).
// - readSheetRenders: the client-ready renders through EZD-1114's client-visible query (no cost fields), one per render
//   code (lib/sheets/renders-sheet.ts sheetRenders), each with its design option's name.
// - loadFinishRenders: the Sheets screen's answer (GET /api/projects/[id]/finish-renders): both, and a signed link to
//   each printed render's 1600 px copy. Read with the member's session client, so RLS applies.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FinishCatalogItem } from '../../lib/sheets/finish-schedule';
import { sheetRenders, type SheetRender } from '../../lib/sheets/renders-sheet';
import type { Database } from '../db/database.types';
import { listClientRenders } from '../renders/client-renders';
import { RENDERS_BUCKET } from '../renders/paths';
import { SIGNED_DOWNLOAD_SECONDS } from '../storage/objects';

type Client = SupabaseClient<Database>;

// The most ids one read takes (a model's distinct finishes; the route refuses more).
export const FINISH_ITEMS_MAX = 500;

/** The catalog items of `ids` the reader may see; `tenantId` narrows a service-role read to one company. */
export async function readFinishItems(
  client: Client,
  ids: readonly string[],
  tenantId?: string,
): Promise<FinishCatalogItem[]> {
  if (ids.length === 0) return [];
  let q = client.from('catalog_item').select('id, name, brand, model, finish, category').in('id', [...ids]);
  if (tenantId !== undefined) q = q.eq('tenant_id', tenantId);
  const { data, error } = await q.order('id');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    brand: r.brand,
    model: r.model,
    finish: r.finish,
    category: r.category,
  }));
}

/** The renders R1.0 prints, in order: client-ready only, one per code, with their option names. */
export async function readSheetRenders(client: Client, projectId: string): Promise<SheetRender[]> {
  const ready = await listClientRenders(client, projectId);
  const optionIds = [...new Set(ready.flatMap((r) => (r.designOptionId === null ? [] : [r.designOptionId])))];
  const names = new Map<string, string>();
  if (optionIds.length > 0) {
    const { data, error } = await client
      .from('model_object')
      .select('object_id, name:data->>name')
      .eq('project_id', projectId)
      .eq('type', 'design_option')
      .in('object_id', optionIds);
    if (error) throw error;
    for (const o of data ?? []) if (typeof o.name === 'string') names.set(o.object_id.toLowerCase(), o.name);
  }
  return sheetRenders(
    ready.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      renderNo: r.renderNo,
      option: r.designOptionId === null ? null : (names.get(r.designOptionId.toLowerCase()) ?? null),
      previewPath: r.previewPath,
    })),
  );
}

export type FinishRendersRender = SheetRender & { url: string | null };
export type FinishRendersAnswer = { items: FinishCatalogItem[]; renders: FinishRendersRender[] };

/** The Sheets screen's R1.0 data: the named catalog items and the printed renders with a signed 1600 px link each. */
export async function loadFinishRenders(
  client: Client,
  projectId: string,
  itemIds: readonly string[],
): Promise<FinishRendersAnswer> {
  const [items, renders] = await Promise.all([readFinishItems(client, itemIds), readSheetRenders(client, projectId)]);
  if (renders.length === 0) return { items, renders: [] };
  const signed = await client.storage
    .from(RENDERS_BUCKET)
    .createSignedUrls(
      renders.map((r) => r.previewPath),
      SIGNED_DOWNLOAD_SECONDS,
    );
  if (signed.error) throw signed.error;
  const urls = new Map((signed.data ?? []).map((s) => [s.path ?? '', s.signedUrl ?? null]));
  return { items, renders: renders.map((r) => ({ ...r, url: urls.get(r.previewPath) ?? null })) };
}

/** A service-role read for the PDF: each printed render's 1600 px bytes, by render id (a file that fails is left out). */
export async function downloadRenderPreviews(
  client: Client,
  renders: readonly SheetRender[],
): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  await Promise.all(
    renders.map(async (r) => {
      const { data, error } = await client.storage.from(RENDERS_BUCKET).download(r.previewPath);
      if (error || data === null) return;
      out.set(r.id, new Uint8Array(await data.arrayBuffer()));
    }),
  );
  return out;
}
