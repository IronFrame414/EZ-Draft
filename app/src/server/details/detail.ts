// EZD-801 (S10 Tab: Library; S10 Data shown; vault/build/assumptions/EZD-801.md Settled "Where details live", "Detail
// number", "How the editor is reached"; AC-EZD-801-1): the reads behind the detail editor's Library tab and its New
// detail window, through the member's session so project, model_object and detail RLS apply.
// - The project's details ("In this project", newest first, by number) and the next detail number: one more than the highest
//   number any detail of the project ever held, deleted ones included, so a number is never reused after a delete.
// - The company library ("Company library"), by title. It starts empty (Q-0773); EZD-814 fills it.
// - EZD-804 (Settled "Custom hatches"): the company's custom hatches (library_item kind `hatch`), by name, shown after
//   the ten standard swatches.
// - EZD-817 (AC-EZD-817-1; S10 Add part; S15h Tab: Parts): the company's parts (library_item kind `part`), by name,
//   for the Parts tab's Add part list.
// A detail itself is read and saved with the rest of the model (the model and objects routes); these are lists only.
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseStoredObject, type DetailScale, type DetailStart } from '@ezdraft/geometry';
import type { Database } from '../db/database.types';

export type ProjectDetailRow = {
  id: string;
  number: number;
  title: string;
  scale: DetailScale;
  start: DetailStart;
  updatedAt: string;
};

export type ProjectDetails = { details: ProjectDetailRow[]; nextNumber: number };

export type LibraryDetailRow = { id: string; title: string; scale: string };

const isWhole = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 1;

/** The project's live details, newest first, and the next number; null for a project out of reach. */
export async function loadProjectDetails(
  client: SupabaseClient<Database>,
  projectId: string,
): Promise<ProjectDetails | null> {
  const [project, rows] = await Promise.all([
    client.from('project').select('id').eq('id', projectId).maybeSingle(),
    client
      .from('model_object')
      .select('object_id, type, schema_version, data, deleted, updated_at')
      .eq('project_id', projectId)
      .eq('type', 'detail'),
  ]);
  if (project.error) throw project.error;
  if (rows.error) throw rows.error;
  if (project.data === null) return null;
  let high = 0;
  const details: ProjectDetailRow[] = [];
  for (const row of rows.data) {
    // A deleted row keeps its number; it is read raw, as its data may predate a later schema.
    const n = (row.data as { number?: unknown } | null)?.number;
    if (isWhole(n) && n > high) high = n;
    if (row.deleted) continue;
    const parsed = parseStoredObject({
      id: row.object_id,
      type: row.type,
      schema_version: row.schema_version,
      data: row.data,
    });
    if (!parsed.ok || parsed.object.type !== 'detail') continue;
    const d = parsed.object.data;
    details.push({
      id: row.object_id,
      number: d.number,
      title: d.title,
      scale: d.scale,
      start: d.start,
      updatedAt: row.updated_at,
    });
  }
  // Newest first: numbers are given in creation order.
  details.sort((a, b) => b.number - a.number);
  return { details, nextNumber: high + 1 };
}

/** The company detail library, by title then id. */
export async function loadLibraryDetails(
  client: SupabaseClient<Database>,
): Promise<LibraryDetailRow[]> {
  const { data, error } = await client
    .from('detail')
    .select('id, title, scale')
    .order('title')
    .order('id');
  if (error) throw error;
  return data.map((r) => ({ id: r.id, title: r.title, scale: r.scale }));
}

export type LibraryHatchRow = { id: string; name: string };

/** EZD-804: the company's custom hatches (library_item kind `hatch`), by name then id. */
export async function loadLibraryHatches(
  client: SupabaseClient<Database>,
): Promise<LibraryHatchRow[]> {
  const { data, error } = await client
    .from('library_item')
    .select('id, name')
    .eq('kind', 'hatch')
    .order('name')
    .order('id');
  if (error) throw error;
  return data.map((r) => ({ id: r.id, name: r.name }));
}

export type LibraryPartRow = { id: string; name: string; size: string };

/** EZD-817: the company's parts (library_item kind `part`), by name then id, each with its size note. */
export async function loadLibraryParts(
  client: SupabaseClient<Database>,
): Promise<LibraryPartRow[]> {
  const { data, error } = await client
    .from('library_item')
    .select('id, name, data')
    .eq('kind', 'part')
    .order('name')
    .order('id');
  if (error) throw error;
  return data.map((r) => {
    const size =
      r.data !== null && typeof r.data === 'object' && !Array.isArray(r.data) ? r.data.size : '';
    return { id: r.id, name: r.name, size: typeof size === 'string' ? size : '' };
  });
}
