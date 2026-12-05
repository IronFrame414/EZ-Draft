// EZD-1403 (S06 States "Offline (lock holder)"; Q-0697 lock per user; assumptions EZD-1403 "What the cached copy must
// record"): the device's record of the lock this person held at the last online open, and the stored model answer
// it keeps editable. Loaded with the editor's lock code on the first edit (session-lock.ts writes the record, so the
// worker has stored this file before an offline open needs it), never in the editor's first download (11 Budgets).
import { PROJECT_CACHE } from './sw-constants.mjs';

export type HeldLock = { appUserId: string; lockEpoch: number };

type Store = Pick<CacheStorage, 'open'>;

// Under the project's own address, so the worker's trim (pruneProjects) and sign-out remove it with the project.
const heldHref = (origin: string, projectId: string) =>
  new URL(`/api/projects/${encodeURIComponent(projectId)}/lock-held`, origin).href;

// Records (or, with null, removes) the lock this person holds. Never throws: a full device or no Cache API leaves
// the offline open read-only, as before.
export async function writeHeld(
  projectId: string,
  held: HeldLock | null,
  store: Store | undefined = typeof caches === 'undefined' ? undefined : caches,
  origin: string = globalThis.location?.origin ?? 'http://localhost',
): Promise<void> {
  if (!store) return;
  try {
    const cache = await store.open(PROJECT_CACHE);
    const href = heldHref(origin, projectId);
    if (held === null) await cache.delete(href, { ignoreVary: true });
    else {
      await cache.put(
        href,
        new Response(JSON.stringify(held), {
          headers: { 'content-type': 'application/json', date: new Date().toUTCString() },
        }),
      );
    }
  } catch {
    /* read-only offline, as before */
  }
}

async function readHeld(store: Store, origin: string, projectId: string): Promise<HeldLock | null> {
  try {
    const r = await (
      await store.open(PROJECT_CACHE)
    ).match(heldHref(origin, projectId), {
      ignoreVary: true,
    });
    const h = (r ? await r.json() : null) as Partial<HeldLock> | null;
    return h && typeof h.appUserId === 'string' && Number.isSafeInteger(h.lockEpoch)
      ? { appUserId: h.appUserId, lockEpoch: h.lockEpoch as number }
      : null;
  } catch {
    return null;
  }
}

type StoredModel = {
  viewer?: { canEdit?: boolean; appUserId?: string };
  lockEpoch?: number;
  offlineHeld?: boolean;
};

// The stored model answer: editable with the recorded epoch and `offlineHeld` when the record names the stored
// viewer and the answer had Edit model; otherwise read-only (EZD-1401).
export async function heldAnswer(
  store: Store,
  origin: string,
  projectId: string,
  stored: Response,
): Promise<Response> {
  const held = await readHeld(store, origin, projectId);
  const body = (await stored.json()) as StoredModel | null;
  if (body && body.viewer) {
    if (held && body.viewer.canEdit === true && body.viewer.appUserId === held.appUserId) {
      body.lockEpoch = held.lockEpoch;
      body.offlineHeld = true;
    } else {
      body.viewer.canEdit = false;
    }
  }
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
}
