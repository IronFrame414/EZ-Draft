// EZD-3125 (2.5D build spec "Selections and materials"; ticket "The picker reads the project's rows once per open";
// AC-EZD-3125-2, -3; vault/build/assumptions/EZD-3125.md): the rows the inspector's Material section names and picks
// from. Nothing is read until the section is opened; each open reads the project's selections
// (GET /api/projects/[id]/material-selections) and the company catalog (GET /api/company/material-selections, EZD-3131)
// together, once; closing drops them, so the next open reads again. A company list that fails leaves the project's
// rows usable with no company group. Browser-safe and zod-free (kinds.ts types only), so it stays light in the
// inspector's lazy chunk.
import { chooseFromCatalog, pickerGroups, type PickerGroups } from '../../components/selections/company-catalog';
import type { MaterialSelection, SelectionInput } from './kinds';

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export type PickerState =
  | { status: 'closed' }
  | { status: 'loading' }
  | { status: 'failed' }
  | ({ status: 'ready' } & PickerGroups);

export type SelectionPicker = {
  get(): PickerState;
  subscribe(listener: () => void): () => void;
  /** The section was opened: read both lists once. */
  open(): void;
  /** The section was folded: forget the rows. */
  close(): void;
  /** A company row chosen here: the slot value of the project's new copy, which joins the project's rows. */
  chooseCompany(companySelectionId: string): Promise<{ selectionId: string } | null>;
  /** EZD-3126: create (selectionId null) or edit a project selection through the EZD-3124 routes. The saved row
   * joins or replaces its place in the project's rows at once, with no second read; slots hold only the id, so every
   * slot that names it shows the new values. */
  save(input: SelectionInput, selectionId: string | null): Promise<SaveResult>;
  /** EZD-3127: create (selectionId null) or edit a product image selection with its photo (POST
   * .../material-selections/product-image, multipart). `file` null keeps the stored photo of an edit. The saved row
   * joins or replaces its place in the project's rows as save() does. EZD-3128: a tile_plank record with its one tile
   * photo goes the same way. */
  // EZD-3130: `readId` names the caller's own supplier link read whose image is kept when no file is sent.
  saveProductImage(
    input: SelectionInput,
    file: Blob | null,
    selectionId: string | null,
    readId?: string | null,
  ): Promise<SaveResult>;
  /** EZD-3127: a short signed link to a project selection's stored image, or null. */
  imageLink(selectionId: string): Promise<string | null>;
};

/** `code` is the server's refusal code when it sent one (file_type, file_too_large, ...). */
export type SaveResult =
  | { ok: true; selection: MaterialSelection }
  | { ok: false; status: number; code?: string };

const CLOSED: PickerState = { status: 'closed' };

async function readList(fetcher: Fetch, url: string): Promise<MaterialSelection[] | null> {
  try {
    const res = await fetcher(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const json = (await res.json()) as { selections?: MaterialSelection[] };
    return Array.isArray(json.selections) ? json.selections : null;
  } catch {
    return null;
  }
}

/** The selection a slot names, or null when it is empty or names a row that is no longer there (AC-EZD-3125-2). */
export function selectionOf(
  state: PickerState,
  selectionId: string | null,
): MaterialSelection | null {
  if (selectionId === null || state.status !== 'ready') return null;
  const id = selectionId.toLowerCase();
  return state.project.find((s) => s.id.toLowerCase() === id) ?? null;
}

export function createSelectionPicker(fetcher: Fetch, projectId: string): SelectionPicker {
  let state: PickerState = CLOSED;
  let opening = 0;
  const listeners = new Set<() => void>();
  const set = (next: PickerState) => {
    state = next;
    for (const l of listeners) l();
  };
  const projectUrl = `/api/projects/${encodeURIComponent(projectId)}/material-selections`;
  // One save's answer: 201 for a new row, 200 for an edit; the saved row joins or replaces its place in the rows.
  // `withCode`: a product image save also answers the server's refusal code (the form names a refused photo).
  const send = async (
    isNew: boolean,
    request: () => Promise<Response>,
    withCode = false,
  ): Promise<SaveResult> => {
    let res: Response;
    try {
      res = await request();
    } catch {
      return { ok: false, status: 0 };
    }
    const json = (await res.json().catch(() => null)) as {
      selection?: MaterialSelection;
      error?: { code?: unknown };
    } | null;
    if (!(res.status === (isNew ? 201 : 200)) || !json?.selection) {
      const code = json?.error?.code;
      return withCode && typeof code === 'string'
        ? { ok: false, status: res.status, code }
        : { ok: false, status: res.status };
    }
    const saved = json.selection;
    const s = state;
    if (s.status === 'ready') {
      const at = s.project.findIndex((r) => r.id === saved.id);
      set({
        ...s,
        project: at < 0 ? [...s.project, saved] : s.project.map((r, i) => (i === at ? saved : r)),
      });
    }
    return { ok: true, selection: saved };
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    open() {
      if (state.status !== 'closed') return;
      const n = ++opening;
      set({ status: 'loading' });
      void Promise.all([readList(fetcher, projectUrl), readList(fetcher, '/api/company/material-selections')]).then(
        ([project, company]) => {
          if (n !== opening || state.status !== 'loading') return;
          set(project === null ? { status: 'failed' } : { status: 'ready', ...pickerGroups(project, company ?? []) });
        },
      );
    },
    close() {
      opening += 1;
      if (state.status !== 'closed') set(CLOSED);
    },
    async chooseCompany(companySelectionId) {
      const r = await chooseFromCatalog(fetcher, { projectId, companySelectionId }).catch(() => null);
      if (r === null || !r.ok) return null;
      // The copy holds the company row's kind, name and values (EZD-3131), so it joins the project's rows here with
      // no second read; the next open reads it with the rest.
      const s = state;
      const source = s.status === 'ready' ? s.company.find((c) => c.id === companySelectionId) : undefined;
      if (s.status === 'ready' && source !== undefined)
        set({
          ...s,
          project: [...s.project, { ...source, id: r.value.selectionId, projectId, sourceSelectionId: source.id }],
        });
      return r.value;
    },
    async save(input, selectionId) {
      const url =
        selectionId === null ? projectUrl : `${projectUrl}/${encodeURIComponent(selectionId)}`;
      return send(selectionId === null, () =>
        fetcher(url, {
          method: selectionId === null ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }),
      );
    },
    async saveProductImage(input, file, selectionId, readId = null) {
      const body = new FormData();
      body.set('selection', JSON.stringify(input));
      if (selectionId !== null) body.set('selectionId', selectionId);
      if (file !== null) body.set('file', file);
      else if (readId !== null) body.set('readId', readId);
      return send(selectionId === null, () =>
        fetcher(`${projectUrl}/product-image`, { method: 'POST', body }),
        true,
      );
    },
    async imageLink(selectionId) {
      try {
        const res = await fetcher(`${projectUrl}/${encodeURIComponent(selectionId)}/image`, { cache: 'no-store' });
        if (!res.ok) return null;
        const json = (await res.json()) as { url?: unknown };
        return typeof json.url === 'string' ? json.url : null;
      } catch {
        return null;
      }
    },
  };
}
