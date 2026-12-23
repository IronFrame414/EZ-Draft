// EZD-3131 (2.5D build spec "Selections and materials > Sources"; AC-EZD-3131-1, -2; vault/build/assumptions/EZD-3131.md):
// what the slot picker (EZD-3125) calls for the company selections catalog. Browser-safe and zod-free:
//   pickerGroups     the project's own selections first, then the company's under them
//   saveToCatalog    Save to company catalog on a project selection (POST /api/company/material-selections)
//   chooseFromCatalog a company selection chosen in a project: the server copies it into the project and the answer is
//                    the slot value { selectionId } of the copy, so a later edit of the company row changes nothing here
import type { MaterialSelection } from '../../lib/selections/kinds';

export type PickerGroups = {
  project: readonly MaterialSelection[];
  company: readonly MaterialSelection[];
};

export type CatalogResult<T> = { ok: true; value: T } | { ok: false; status: number; code: string };

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The picker's two lists: the project's own rows, then the company catalog rows under them. */
export function pickerGroups(
  projectRows: readonly MaterialSelection[],
  companyRows: readonly MaterialSelection[],
): PickerGroups {
  return {
    project: projectRows.filter((s) => s.projectId !== null),
    company: companyRows.filter((s) => s.projectId === null),
  };
}

async function send(
  fetcher: Fetch,
  url: string,
  body: unknown,
): Promise<CatalogResult<MaterialSelection>> {
  const res = await fetcher(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as {
    selection?: MaterialSelection;
    error?: { code?: string };
  } | null;
  if (res.status === 201 && json?.selection) return { ok: true, value: json.selection };
  return { ok: false, status: res.status, code: json?.error?.code ?? 'db_unavailable' };
}

/** Save to company catalog: the new company row. */
export function saveToCatalog(
  fetcher: Fetch,
  input: { projectId: string; selectionId: string },
): Promise<CatalogResult<MaterialSelection>> {
  return send(fetcher, '/api/company/material-selections', input);
}

/** A company selection chosen in a project: the slot value of the project's new copy. */
export async function chooseFromCatalog(
  fetcher: Fetch,
  input: { projectId: string; companySelectionId: string },
): Promise<CatalogResult<{ selectionId: string }>> {
  const r = await send(
    fetcher,
    `/api/projects/${encodeURIComponent(input.projectId)}/material-selections`,
    { sourceSelectionId: input.companySelectionId },
  );
  return r.ok ? { ok: true, value: { selectionId: r.value.id } } : r;
}
