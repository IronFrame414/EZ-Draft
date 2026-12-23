// EZD-3131 (2.5D build spec "Selections and materials > Sources": "An EZ Draft catalog the company maintains, reused
// across projects"; AC-EZD-3131-1..3; 20261223120000_material_selection_company_catalog.sql;
// vault/build/assumptions/EZD-3131.md): the company's selections catalog, the material_selection rows with no project.
// Read and written under the caller's session: every member of the company reads them; a company row is added, changed
// and deleted only through add_company_selection, update_company_selection and delete_company_selection, which read
// the caller's own Edit catalog switch live (the routes check it first). Project rows are written as in EZD-3124.
//
// Save to company catalog copies a project row to a new company row; choosing a company selection copies it to a new
// project row whose source_selection_id names it. Each copy gets its own copy of the image, so a later edit or delete
// of one row never changes the other:
//   media/<tenant_id>/tenant/selections/<selection_id>/<uuid>.<ext>        a company row's image
//   media/<tenant_id>/<project_id>/selections/<selection_id>/<uuid>.<ext>  a project row's image
// The image is written first (the new row's id is picked here), then the row; a row refused after its image was
// written leaves the image unused in a folder no row names.
import { randomUUID } from 'node:crypto';
import type { MaterialSelection, SelectionInput } from '../../lib/selections/kinds';
import type { Json } from '../db/database.types';
import { readObject, StorageError, uploadObject, type DbClient } from '../storage/objects';
import {
  COLUMNS,
  getSelection,
  isCheck,
  isRefused,
  pathInCompany,
  projectTenant,
  toSelection,
  type Row,
  type SelectionResult,
} from './material-selections';

// The image types a selection's copy keeps; the extension names the content type.
const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export const companyImageFolder = (tenantId: string, selectionId: string): string =>
  `${tenantId}/tenant/selections/${selectionId}/`;
export const projectImageFolder = (
  tenantId: string,
  projectId: string,
  selectionId: string,
): string => `${tenantId}/${projectId}/selections/${selectionId}/`;

type Copied =
  { ok: true; path: string | null } | { ok: false; code: 'invalid_input' | 'permission_denied' };

function imageOf(selection: SelectionInput): string | null {
  return selection.kind === 'color' ? null : selection.data.imagePath;
}

function withImage(selection: SelectionInput, path: string | null): SelectionInput {
  if (selection.kind === 'color') return selection;
  return { ...selection, data: { ...selection.data, imagePath: path } } as SelectionInput;
}

// The row's own copy of `from` in `folder`, or null when the selection has no image.
async function copyImage(client: DbClient, from: string | null, folder: string): Promise<Copied> {
  if (from === null) return { ok: true, path: null };
  const ext = /\.([A-Za-z0-9]+)$/.exec(from)?.[1]?.toLowerCase() ?? '';
  const type = IMAGE_TYPES[ext];
  if (type === undefined) return { ok: false, code: 'invalid_input' };
  const bytes = await readObject(client, { bucket: 'media', path: from });
  if (bytes === null) return { ok: false, code: 'invalid_input' };
  const path = `${folder}${randomUUID()}.${ext}`;
  try {
    await uploadObject(client, { bucket: 'media', path }, bytes, type);
  } catch (e) {
    if (e instanceof StorageError && e.code === 'upload_refused') {
      return { ok: false, code: 'permission_denied' };
    }
    throw e;
  }
  return { ok: true, path };
}

type InsertResult = SelectionResult<MaterialSelection>;

async function insertRow(
  client: DbClient,
  row: {
    id: string;
    tenantId: string;
    projectId: string | null;
    sourceSelectionId: string | null;
    selection: SelectionInput;
  },
): Promise<InsertResult> {
  const { data, error } =
    row.projectId === null
      ? await client
          .rpc('add_company_selection', {
            p_id: row.id,
            p_kind: row.selection.kind,
            p_name: row.selection.name,
            p_data: row.selection.data as NonNullable<Json>,
          })
          .single()
      : await insertProjectRow(client, row);
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    if (isCheck(error)) return { ok: false, code: 'invalid_input' };
    throw error;
  }
  return { ok: true, tenantId: row.tenantId, value: toSelection(data as Row) };
}

const isNotFound = (error: { code?: string } | null) => error?.code === 'P0002';

function insertProjectRow(
  client: DbClient,
  row: {
    id: string;
    tenantId: string;
    projectId: string | null;
    sourceSelectionId: string | null;
    selection: SelectionInput;
  },
) {
  return client
    .from('material_selection')
    .insert({
      id: row.id,
      tenant_id: row.tenantId,
      project_id: row.projectId,
      source_selection_id: row.sourceSelectionId,
      kind: row.selection.kind,
      name: row.selection.name,
      data: row.selection.data as NonNullable<Json>,
    })
    .select(COLUMNS)
    .single();
}

async function companyRow(client: DbClient, selectionId: string): Promise<Row | null> {
  const { data, error } = await client
    .from('material_selection')
    .select(COLUMNS)
    .eq('id', selectionId)
    .is('project_id', null)
    .maybeSingle();
  if (error) throw error;
  return data as Row | null;
}

// The company's selections, oldest first.
export async function listCompanySelections(client: DbClient): Promise<MaterialSelection[]> {
  const { data, error } = await client
    .from('material_selection')
    .select(COLUMNS)
    .is('project_id', null)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return (data as Row[]).map(toSelection);
}

export async function getCompanySelection(
  client: DbClient,
  selectionId: string,
): Promise<SelectionResult<MaterialSelection>> {
  const row = await companyRow(client, selectionId);
  if (row === null) return { ok: false, code: 'selection_not_found' };
  return { ok: true, tenantId: row.tenant_id, value: toSelection(row) };
}

// Save to company catalog: one new company row with the project row's kind, name and values and its own image copy.
export async function saveToCompanyCatalog(
  client: DbClient,
  input: { projectId: string; selectionId: string },
): Promise<SelectionResult<MaterialSelection>> {
  const from = await getSelection(client, input);
  if (!from.ok) return from;
  const id = randomUUID();
  const image = await copyImage(client, imageOf(from.value), companyImageFolder(from.tenantId, id));
  if (!image.ok) return image;
  return insertRow(client, {
    id,
    tenantId: from.tenantId,
    projectId: null,
    sourceSelectionId: null,
    selection: withImage(from.value, image.path),
  });
}

// Choosing a company selection in a project: a new project row copied from it, source_selection_id naming it, with
// its own image copy. The caller assigns the new row to the slot ({ selectionId: <new id> }).
export async function chooseCompanySelection(
  client: DbClient,
  input: { projectId: string; companySelectionId: string },
): Promise<SelectionResult<MaterialSelection>> {
  const tenantId = await projectTenant(client, input.projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  const row = await companyRow(client, input.companySelectionId);
  if (row === null || row.tenant_id !== tenantId) return { ok: false, code: 'selection_not_found' };
  const source = toSelection(row);
  const id = randomUUID();
  const image = await copyImage(
    client,
    imageOf(source),
    projectImageFolder(tenantId, input.projectId, id),
  );
  if (!image.ok) return image;
  return insertRow(client, {
    id,
    tenantId,
    projectId: input.projectId,
    sourceSelectionId: source.id,
    selection: withImage(source, image.path),
  });
}

// The whole record is replaced (name and values); the kind never changes. Copies already made stay as they are.
export async function updateCompanySelection(
  client: DbClient,
  input: { selectionId: string; selection: SelectionInput },
): Promise<SelectionResult<MaterialSelection>> {
  const before = await getCompanySelection(client, input.selectionId);
  if (!before.ok) return before;
  if (before.value.kind !== input.selection.kind) return { ok: false, code: 'kind_changed' };
  if (!pathInCompany(input.selection, before.tenantId)) return { ok: false, code: 'invalid_input' };
  const { data, error } = await client
    .rpc('update_company_selection', {
      p_id: input.selectionId,
      p_name: input.selection.name,
      p_data: input.selection.data as NonNullable<Json>,
    })
    .single();
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    if (isNotFound(error)) return { ok: false, code: 'selection_not_found' };
    if (isCheck(error)) return { ok: false, code: 'invalid_input' };
    throw error;
  }
  return { ok: true, tenantId: before.tenantId, value: toSelection(data as Row) };
}

// Project rows copied from it keep their values and image; their source becomes null.
export async function deleteCompanySelection(
  client: DbClient,
  selectionId: string,
): Promise<SelectionResult<null>> {
  const before = await getCompanySelection(client, selectionId);
  if (!before.ok) return before;
  const { error } = await client.rpc('delete_company_selection', { p_id: selectionId });
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    if (isNotFound(error)) return { ok: false, code: 'selection_not_found' };
    throw error;
  }
  return { ok: true, tenantId: before.tenantId, value: null };
}
