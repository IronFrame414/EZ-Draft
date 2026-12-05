// EZD-814 (AC-EZD-814-1; S10 Tab: Library; S10 Decision 9; S15h Tab: Details; vault/build/assumptions/EZD-814.md
// Settled "Library copy", "Save to company library"): the company library detail's content as the detail editor
// copies it into a project and saves a project detail into the library. Through the caller's session client: RLS keeps
// every read and write to the claim tenant (public.detail policies of 20261201120000_detail.sql and
// 20261203161700_detail_libraries.sql). A copy is written with the project model (a `detail` model object); nothing here
// ever writes a library row from a project copy's edits.
import type { SupabaseClient } from '@supabase/supabase-js';
import { DETAIL_SCALE_VALUES, detailTitleSchema, type DetailData } from '@ezdraft/geometry';
import type { Database, Json } from '../db/database.types';
import { libraryDataOf, parseLibraryData } from '../../lib/details/detail-library';
import type { LibraryDetail } from '../libraries/library-details';

type Client = SupabaseClient<Database>;

export type LibraryDetailContent = { id: string; title: string; scale: string; data: DetailData };

/**
 * One library detail with its content, or null when no visible row has that id or its content is not a detail the
 * schema accepts. The row's title and scale win over data.title / data.scale (the Settings list edits the column).
 */
export async function readLibraryDetailContent(
  client: Client,
  id: string,
): Promise<LibraryDetailContent | null> {
  const { data, error } = await client
    .from('detail')
    .select('id, title, scale, data')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;
  const parsed = parseLibraryData(data.data);
  if (parsed === null) return null;
  const rowScale = DETAIL_SCALE_VALUES.find((s) => s === data.scale) ?? parsed.scale;
  return {
    id: data.id,
    title: data.title,
    scale: data.scale,
    data: {
      ...parsed,
      title: detailTitleSchema.safeParse(data.title).success ? data.title : parsed.title,
      scale: rowScale,
    },
  };
}

const COLUMNS = 'id, title, scale, updated_at';

/**
 * A new library row from a project detail (libraryDataOf: no placement, underlay or extrusions). `id`, when given,
 * names the row (library mode's Add).
 */
export async function saveDetailToLibrary(
  client: Client,
  tenantId: string,
  detail: DetailData,
  createdBy: string | null,
  id?: string,
): Promise<LibraryDetail> {
  const data = libraryDataOf(detail);
  const { data: row, error } = await client
    .from('detail')
    .insert({
      ...(id === undefined ? {} : { id }),
      tenant_id: tenantId,
      title: data.title,
      scale: data.scale,
      data: data as unknown as { [key: string]: Json },
      created_by: createdBy,
    })
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return { id: row.id, title: row.title, scale: row.scale, updatedAt: row.updated_at };
}

/**
 * EZD-814 (Settled "S15h Open and Add": saves in library mode write the library row): the library row's content
 * replaced by `detail` (libraryDataOf), title and scale with it; null when no row could be changed.
 */
export async function writeLibraryDetailContent(
  client: Client,
  id: string,
  detail: DetailData,
): Promise<LibraryDetail | null> {
  const data = libraryDataOf(detail);
  const { data: rows, error } = await client
    .from('detail')
    .update({
      title: data.title,
      scale: data.scale,
      data: data as unknown as { [key: string]: Json },
    })
    .eq('id', id)
    .select(COLUMNS);
  if (error) throw error;
  const row = rows[0];
  return row === undefined
    ? null
    : { id: row.id, title: row.title, scale: row.scale, updatedAt: row.updated_at };
}
