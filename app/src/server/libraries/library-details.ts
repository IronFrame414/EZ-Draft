// EZD-817 (S15h Tab: Details, Detail row "Open / Duplicate / Delete"; vault/build/assumptions/EZD-817.md Settled
// "Details tab Add and Open need the editor outside a project"): the company detail library (public.detail) as the
// Settings > Libraries Details tab lists and changes it: title and scale (or NTS), rename, Duplicate and Delete. Open
// and Add are EZD-814. Everything goes through the caller's session client (RLS: the claim tenant, through the detail
// write policies of 20261203161700_detail_libraries.sql; the routes check the Libraries switch). A library detail's title is kept in
// the title column (the list) and data.title (the detail itself); both change together.
import type { SupabaseClient } from '@supabase/supabase-js';
import { DETAIL_TITLE_MAX, detailTitleSchema } from '@ezdraft/geometry';
import { z } from 'zod';
import type { Database, Json } from '../db/database.types';

export type LibraryDetail = { id: string; title: string; scale: string; updatedAt: string };

const COLUMNS = 'id, title, scale, updated_at';
// A company library is small; the list is capped so one response stays bounded.
export const LIBRARY_DETAILS_MAX = 2000;

type Client = SupabaseClient<Database>;
type Row = { id: string; title: string; scale: string; updated_at: string };

const toDetail = (r: Row): LibraryDetail => ({
  id: r.id,
  title: r.title,
  scale: r.scale,
  updatedAt: r.updated_at,
});

export async function listLibraryDetails(client: Client): Promise<LibraryDetail[]> {
  const { data, error } = await client
    .from('detail')
    .select(COLUMNS)
    .order('title')
    .order('id')
    .limit(LIBRARY_DETAILS_MAX);
  if (error) throw error;
  return data.map(toDetail);
}

export async function readLibraryDetail(client: Client, id: string): Promise<LibraryDetail | null> {
  const { data, error } = await client.from('detail').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data === null ? null : toDetail(data);
}

const renameSchema = z.strictObject({ title: z.string().max(1000) });

/** A rename body's title, trimmed, or null when it is not a detail title (blank, too long, a control character). */
export function parseDetailRename(body: unknown): string | null {
  const parsed = renameSchema.safeParse(body);
  if (!parsed.success) return null;
  const title = parsed.data.title.trim();
  return detailTitleSchema.safeParse(title).success ? title : null;
}

/** The duplicate's title: "{title} (copy)", the title cut so the whole stays within DETAIL_TITLE_MAX. */
export function duplicateTitle(title: string): string {
  const suffix = ' (copy)';
  return `${title.slice(0, DETAIL_TITLE_MAX - suffix.length).trimEnd()}${suffix}`;
}

/** A library detail's stored data, or null when no visible row has that id. */
async function dataOf(client: Client, id: string): Promise<Json | null> {
  const { data, error } = await client.from('detail').select('data').eq('id', id).maybeSingle();
  if (error) throw error;
  return data === null ? null : data.data;
}

/** The detail's data with its title replaced. */
export function withTitle(data: Json, title: string): { [key: string]: Json } {
  const obj =
    data !== null && typeof data === 'object' && !Array.isArray(data)
      ? (data as { [key: string]: Json })
      : {};
  return { ...obj, title };
}

/**
 * Renames a library detail (title column and data.title). The update policy needs the caller's company; the
 * renamed row, or null when no row could be changed.
 */
export async function renameLibraryDetail(
  client: Client,
  id: string,
  title: string,
): Promise<LibraryDetail | null> {
  const data = await dataOf(client, id);
  if (data === null) return null;
  const { data: rows, error } = await client
    .from('detail')
    .update({ title, data: withTitle(data, title) })
    .eq('id', id)
    .select(COLUMNS);
  if (error) throw error;
  return rows.length === 0 ? null : toDetail(rows[0]);
}

/** A copy of a library detail titled duplicateTitle(source title), same scale and content; null when gone. */
export async function duplicateLibraryDetail(
  client: Client,
  tenantId: string,
  source: LibraryDetail,
  createdBy: string | null,
): Promise<LibraryDetail | null> {
  const data = await dataOf(client, source.id);
  if (data === null) return null;
  const title = duplicateTitle(source.title);
  const { data: row, error } = await client
    .from('detail')
    .insert({
      tenant_id: tenantId,
      title,
      scale: source.scale,
      data: withTitle(data, title),
      created_by: createdBy,
    })
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return toDetail(row);
}

/** Deletes a library detail; false when no row could be deleted. */
export async function deleteLibraryDetail(client: Client, id: string): Promise<boolean> {
  const { data, error } = await client.from('detail').delete().eq('id', id).select('id');
  if (error) throw error;
  return data.length > 0;
}

/**
 * EZD-817 (S15h Validation & warnings; Settled "Delete shows how many projects hold copies"): how many of the
 * company's projects hold a copy of one library detail, part or hatch (public.library_usage, counts only).
 */
export async function libraryUsageCount(
  client: Client,
  kind: 'detail' | 'part' | 'hatch',
  id: string,
): Promise<number> {
  const { data, error } = await client
    .from('library_usage')
    .select('projects')
    .eq('kind', kind)
    .eq('library_id', id)
    .maybeSingle();
  if (error) throw error;
  return data?.projects ?? 0;
}
