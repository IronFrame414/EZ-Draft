// EZD-814 (S15h Tab: Details "Open launches the Detail editor (S10)"; vault/build/assumptions/EZD-814.md Settled "S15h
// Open and Add": "open the editor in library mode at a Settings route: same tools, no Place, Cut, Underlay or
// Extrude, no edit lock; saves write the library row (Libraries switch)"): the detail editor's library mode. One
// company library detail in a model store of its own (no project, no outbox, no lock); every edit (undo and redo too)
// sends the detail's content to api/settings/libraries/details/[id] (PUT), the newest content once the one in flight
// answers. Add opens with no detail; its New detail names the row the first save makes.
import type { DetailData } from '@ezdraft/geometry';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { createModelStore, type ModelStore } from '../model/model-store';
import type { Change } from '../model/patches';

export type LibraryLists = {
  hatches: { id: string; name: string }[];
  parts: { id: string; name: string; size: string }[];
};

export type LibraryOpen =
  | { kind: 'ready'; store: ModelStore; lists: LibraryLists; dispose(): void }
  | { kind: 'failed' | 'no-access' | 'not-found' };

/** Where the library editor lives: /settings/libraries/details/[id] (`new` for Add). */
export const libraryDetailHref = (id: string | null): string =>
  `/settings/libraries/details/${id ?? 'new'}`;

/** Sends library details' content, one request at a time per row, the newest content last. */
export function librarySaver(
  fetchImpl: typeof fetch,
  onResult: (ok: boolean) => void,
): (changes: readonly Change[]) => void {
  const latest = new Map<string, Record<string, unknown>>();
  const busy = new Set<string>();
  const send = (id: string) => {
    const data = latest.get(id);
    if (data === undefined || busy.has(id)) return;
    latest.delete(id);
    busy.add(id);
    fetchImpl(`/api/settings/libraries/details/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data }),
    })
      .then(
        (res) => onResult(res.ok),
        () => onResult(false),
      )
      .finally(() => {
        busy.delete(id);
        send(id);
      });
  };
  return (changes) => {
    for (const c of changes) {
      // An undone Add leaves the row as it was last saved; the Details tab deletes rows.
      if (c.value === null || c.value.type !== 'detail') continue;
      latest.set(c.id, c.value.data);
      send(c.id);
    }
  };
}

/** Opens library detail `id` (null: Add) for editing; its edits are saved through `saver`. */
export async function openLibraryDetail(
  id: string | null,
  fetchImpl: typeof fetch,
  saver: (changes: readonly Change[]) => void,
): Promise<LibraryOpen> {
  let res: Response;
  try {
    res = await fetchImpl(`/api/settings/libraries/details/${id ?? 'new'}`);
  } catch {
    return { kind: 'failed' };
  }
  if (res.status === 401 || res.status === 403) return { kind: 'no-access' };
  if (res.status === 404) return { kind: 'not-found' };
  if (!res.ok) return { kind: 'failed' };
  const body = (await res.json()) as {
    detail: { id: string; data: DetailData } | null;
    hatches: LibraryLists['hatches'];
    parts: LibraryLists['parts'];
  };
  const objects = new Map(
    body.detail === null
      ? []
      : [
          [
            body.detail.id,
            {
              type: 'detail',
              schemaVersion: CURRENT_SCHEMA_VERSION,
              data: body.detail.data as unknown as Record<string, unknown>,
            },
          ] as const,
        ],
  );
  const store = createModelStore({ objects, onCommit: saver });
  return {
    kind: 'ready',
    store,
    lists: { hatches: body.hatches, parts: body.parts },
    dispose: () => {},
  };
}
