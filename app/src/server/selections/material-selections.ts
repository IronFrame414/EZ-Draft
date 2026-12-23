// EZD-3124 (2.5D build spec "Selection types"; AC-EZD-3124-1..3; 20261223065802_material_selection.sql): a project's
// material selections, read and written under the caller's session (RLS: company and project scope; Edit model for
// writes is the routes' check). The kind never changes after the row is made. Answers carry the id, project, kind,
// name, the kind's values and the stamps only: the table has no cost or price.
import type { MaterialSelection, SelectionInput } from '../../lib/selections/kinds';
import type { Json } from '../db/database.types';
import type { DbClient } from '../storage/objects';

export type SelectionRefusal =
  | 'project_not_found'
  | 'selection_not_found'
  | 'permission_denied'
  | 'kind_changed'
  | 'invalid_input';
export type SelectionResult<T> =
  { ok: true; tenantId: string; value: T } | { ok: false; code: SelectionRefusal };

export type Row = {
  id: string;
  tenant_id: string;
  project_id: string | null;
  source_selection_id: string | null;
  kind: string;
  name: string;
  data: Json;
  created_at: string;
  updated_at: string;
};

export const COLUMNS =
  'id, tenant_id, project_id, source_selection_id, kind, name, data, created_at, updated_at';

export const isRefused = (error: { code?: string } | null) => error?.code === '42501';
// The table's check: the route checked the body first, so this is a path outside the company folder.
export const isCheck = (error: { code?: string } | null) => error?.code === '23514';

export async function projectTenant(client: DbClient, projectId: string): Promise<string | null> {
  const { data, error } = await client
    .from('project')
    .select('tenant_id')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw error;
  return data === null ? null : (data.tenant_id as string);
}

// An image path, when set, sits under the caller's company folder (the table checks it again).
export function pathInCompany(input: SelectionInput, tenantId: string): boolean {
  if (input.kind === 'color') return true;
  const p = input.data.imagePath;
  return p === null || p.startsWith(`${tenantId}/`);
}

export function toSelection(row: Row): MaterialSelection {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceSelectionId: row.source_selection_id,
    kind: row.kind,
    name: row.name,
    data: row.data,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } as MaterialSelection;
}

export async function listSelections(
  client: DbClient,
  projectId: string,
): Promise<SelectionResult<MaterialSelection[]>> {
  const tenantId = await projectTenant(client, projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  const { data, error } = await client
    .from('material_selection')
    .select(COLUMNS)
    .eq('project_id', projectId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return { ok: true, tenantId, value: (data as Row[]).map(toSelection) };
}

export async function getSelection(
  client: DbClient,
  input: { projectId: string; selectionId: string },
): Promise<SelectionResult<MaterialSelection>> {
  const tenantId = await projectTenant(client, input.projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  const { data, error } = await client
    .from('material_selection')
    .select(COLUMNS)
    .eq('id', input.selectionId)
    .eq('project_id', input.projectId)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return { ok: false, code: 'selection_not_found' };
  return { ok: true, tenantId, value: toSelection(data as Row) };
}

export async function createSelection(
  client: DbClient,
  // EZD-3127: `id` is the row's id when the server picked it first (a product image stored under it); else new.
  input: { projectId: string; selection: SelectionInput; id?: string },
): Promise<SelectionResult<MaterialSelection>> {
  const tenantId = await projectTenant(client, input.projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  if (!pathInCompany(input.selection, tenantId)) return { ok: false, code: 'invalid_input' };
  const { data, error } = await client
    .from('material_selection')
    .insert({
      ...(input.id === undefined ? {} : { id: input.id }),
      tenant_id: tenantId,
      project_id: input.projectId,
      kind: input.selection.kind,
      name: input.selection.name,
      data: input.selection.data as NonNullable<Json>,
    })
    .select(COLUMNS)
    .single();
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    if (isCheck(error)) return { ok: false, code: 'invalid_input' };
    throw error;
  }
  return { ok: true, tenantId, value: toSelection(data as Row) };
}

// The whole record is replaced: name and the kind's values. A body of another kind is refused (kind_changed).
export async function updateSelection(
  client: DbClient,
  input: { projectId: string; selectionId: string; selection: SelectionInput },
): Promise<SelectionResult<MaterialSelection>> {
  const before = await getSelection(client, input);
  if (!before.ok) return before;
  if (before.value.kind !== input.selection.kind) return { ok: false, code: 'kind_changed' };
  if (!pathInCompany(input.selection, before.tenantId)) return { ok: false, code: 'invalid_input' };
  const { data, error } = await client
    .from('material_selection')
    .update({ name: input.selection.name, data: input.selection.data as NonNullable<Json> })
    .eq('id', input.selectionId)
    .eq('project_id', input.projectId)
    .select(COLUMNS)
    .maybeSingle();
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    if (isCheck(error)) return { ok: false, code: 'invalid_input' };
    throw error;
  }
  if (data === null) return { ok: false, code: 'permission_denied' };
  return { ok: true, tenantId: before.tenantId, value: toSelection(data as Row) };
}

// Slots that point at a deleted row read as empty (EZD-3125), so nothing else changes here.
export async function deleteSelection(
  client: DbClient,
  input: { projectId: string; selectionId: string },
): Promise<SelectionResult<null>> {
  const tenantId = await projectTenant(client, input.projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  const { data, error } = await client
    .from('material_selection')
    .delete()
    .eq('id', input.selectionId)
    .eq('project_id', input.projectId)
    .select('id');
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    throw error;
  }
  if ((data as { id: string }[]).length === 0) return { ok: false, code: 'selection_not_found' };
  return { ok: true, tenantId, value: null };
}
