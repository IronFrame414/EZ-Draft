// EZD-1119 (AC-EZD-1119-1, -2; vault/build/assumptions/EZD-1119.md Settled "Which renders print", "The drawing list
// has no image item"): what R-1 reads from the database.
// - readFinishSelections (EZD-3136, AC-EZD-3136-1..3): the project's material selections the model's filled slots
//   name, by id, cut to what the schedule prints (lib/sheets/finish-schedule.ts finishSelectionOf: no link, no image
//   path; the table has no supplier, lead time or price). The catalog is not read: sheets never print who supplies a
//   material.
// - readSheetRenders: the client-ready renders through EZD-1114's client-visible query (no cost fields), one per render
//   code (lib/sheets/renders-sheet.ts sheetRenders), each with its design option's name.
// - loadFinishRenders: the Sheets screen's answer (GET /api/projects/[id]/finish-renders): both, and a signed link to
//   each printed render's 1600 px copy. Read with the member's session client, so RLS applies.
import type { SupabaseClient } from '@supabase/supabase-js';
import { finishSelectionOf, type FinishSelection } from '../../lib/sheets/finish-schedule';
import { sheetRenders, type SheetRender } from '../../lib/sheets/renders-sheet';
import type { Database } from '../db/database.types';
import { listClientRenders } from '../renders/client-renders';
import { RENDERS_BUCKET } from '../renders/paths';
import { SIGNED_DOWNLOAD_SECONDS } from '../storage/objects';

type Client = SupabaseClient<Database>;

// The most ids one read takes (a model's distinct selections; the route refuses more).
export const FINISH_ITEMS_MAX = 500;

/**
 * The selections of project `projectId` among `ids` the reader may see, printable part only; `tenantId` narrows a
 * service-role read to one company.
 */
export async function readFinishSelections(
  client: Client,
  projectId: string,
  ids: readonly string[],
  tenantId?: string,
): Promise<FinishSelection[]> {
  if (ids.length === 0) return [];
  let q = client.from('material_selection').select('id, kind, name, data').eq('project_id', projectId).in('id', [...ids]);
  if (tenantId !== undefined) q = q.eq('tenant_id', tenantId);
  const { data, error } = await q.order('id');
  if (error) throw error;
  return (data ?? []).flatMap((r) => {
    const s = finishSelectionOf(r);
    return s === null ? [] : [s];
  });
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
// `items` are the selections asked for (the query names them items, as before EZD-3136).
export type FinishRendersAnswer = { items: FinishSelection[]; renders: FinishRendersRender[] };

/** The Sheets screen's R-1 data: the named selections and the printed renders with a signed 1600 px link each. */
export async function loadFinishRenders(
  client: Client,
  projectId: string,
  itemIds: readonly string[],
): Promise<FinishRendersAnswer> {
  const [items, renders] = await Promise.all([
    readFinishSelections(client, projectId, itemIds),
    readSheetRenders(client, projectId),
  ]);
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
