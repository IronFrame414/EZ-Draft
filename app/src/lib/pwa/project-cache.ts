// EZD-1401 (phase-14.md EZD-1401 row; 11 Offline "the current project [is] cached by the service worker after first
// load"; AC-EZD-1401-1): the open project's data on this device. Each time the editor loads a project online, the
// model answer is stored in the worker's project cache (PROJECT_CACHE, beside the project page the worker stores),
// so the worker's budget trim (sw-rules.mjs pruneProjects, which reads /api/projects/<id> keys) and sign-out
// (clear-caches.ts) cover it. With no network the load is answered from that copy, read-only: the copy says the
// viewer cannot edit, so the editor asks for no lock, starts no autosave and shows no drawing tools.
// The page stores it rather than a worker route: Chromium sends /api/* straight to the network (sw-rules.mjs
// NETWORK_ONLY_PATHS), and storing the answer the page already has costs no second download.
// Sheet images and render copies are not built yet; when they are, their same-origin reads under
// /api/projects/<id>/ are stored the same way (vault/build/assumptions.md EZD-1401).
// EZD-2002 (audit 2026-11-27 A1; AC-EZD-2002-1): the field pack read waits for the network, then answers from the
// stored pack (project-cache-field.ts, the phone's cache only since EZD-1403). The editor's model read is unchanged.
// EZD-1403 (S06 States "Offline (lock holder)"; Q-0501; Q-0697 lock per user; assumptions EZD-1403 "What the cached
// copy must record"): beside the stored model answer, the editor's lock code records the lock this person holds
// (project-cache-held.ts writeHeld: this person and the epoch, removed on Stop editing or a lost lock). With no
// network the stored model answer stays editable when that record names the same person and the stored answer had Edit model: it answers with the
// recorded epoch and `offlineHeld: true`, and the editor queues edits as the lock holder until reconnect, when the
// server decides. Any other stored answer is read-only as before. The record lives under the project's own address
// (`/api/projects/<id>/lock-held`), so the worker's trim and sign-out remove it with the project.
import { PROJECT_CACHE } from './sw-constants.mjs';
import { isStorable } from './sw-rules.mjs';

// What this page knows of the open project's stored copy: none yet, being stored, stored (or opened from it), or
// the store failed (a full device or no Cache API).
export type ModelCopy = 'none' | 'storing' | 'stored' | 'failed';

export type ProjectCache = {
  // A fetch that stores and falls back as above; every other request goes to `base` unchanged.
  wrap(base: typeof fetch): typeof fetch;
  get(): ModelCopy;
  subscribe(cb: () => void): () => void;
  // EZD-2002: a field pack answer that landed after the stored pack answered, with its address.
  fresh(cb: (href: string, body: unknown) => void): () => void;
};

type Store = Pick<CacheStorage, 'open'>;

// EZD-1404: the phone's field pack answer (/api/projects/<id>/field-pack) is stored and answered the same way.
const MODEL = /^\/api\/projects\/([^/]+)\/(?:model|field-pack)$/;
const FIELD_PACK = /^\/api\/projects\/[^/]+\/field-pack$/;

// The stored answer, made read-only.
async function readOnly(stored: Response): Promise<Response> {
  const body = (await stored.json()) as { viewer?: { canEdit?: boolean } } | null;
  if (body && body.viewer) body.viewer.canEdit = false;
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
}

// EZD-2002: what the field pack read (project-cache-field.ts) needs from the cache. Kept out of this file so the
// editor's first download does not carry the phone's field pack wait (11 Budgets).
export type FieldPackContext = {
  attempt: Promise<Response>;
  href: string;
  readStored(): Promise<Response | undefined>;
  fromStored(stored: Response): Promise<Response>;
  keep(href: string, response: Response): Promise<void>;
  fresh(href: string, body: unknown): void;
};
export type FieldPackRead = (c: FieldPackContext) => Promise<Response>;

export function createProjectCache(
  opts: { store?: Store | undefined; origin?: string; fieldPack?: FieldPackRead } = {},
): ProjectCache {
  const store: Store | undefined =
    'store' in opts ? opts.store : typeof caches === 'undefined' ? undefined : caches;
  const origin = opts.origin ?? globalThis.location?.origin ?? 'http://localhost';
  let copy: ModelCopy = 'none';
  const listeners = new Set<() => void>();
  const freshListeners = new Set<(href: string, body: unknown) => void>();
  const set = (next: ModelCopy) => {
    if (next === copy) return;
    copy = next;
    for (const cb of [...listeners]) cb();
  };

  const keep = async (key: string, response: Response) => {
    set('storing');
    try {
      const cache = await store!.open(PROJECT_CACHE);
      await cache.put(key, response);
      set('stored');
    } catch {
      set('failed');
    }
  };

  return {
    get: () => copy,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    fresh(cb) {
      freshListeners.add(cb);
      return () => freshListeners.delete(cb);
    },
    wrap(base) {
      // The editor names its reads by address (model-api.ts fetchModel); any other form goes to `base` unchanged.
      return async (input, init) => {
        const url = typeof input === 'string' ? new URL(input, origin) : null;
        if (
          !url ||
          (init?.method ?? 'GET') !== 'GET' ||
          url.origin !== origin ||
          !MODEL.test(url.pathname) ||
          !store
        ) {
          return base(input, init);
        }
        const held = store;
        const readStored = () =>
          held
            .open(PROJECT_CACHE)
            .then((c) => c.match(url.href, { ignoreVary: true }))
            .catch(() => undefined);
        const fromStored = async (stored: Response) => {
          const answer = await readOnly(stored);
          set('stored');
          return answer;
        };
        // EZD-2002: the field pack, on the phone's cache only (project-cache-field.ts).
        if (opts.fieldPack && FIELD_PACK.test(url.pathname)) {
          return opts.fieldPack({
            attempt: Promise.resolve().then(() => base(input, init)),
            href: url.href,
            readStored,
            fromStored,
            keep,
            fresh: (href, body) => {
              for (const cb of [...freshListeners]) cb(href, body);
            },
          });
        }
        let response: Response;
        try {
          response = await base(input, init);
        } catch (error) {
          const stored = await readStored();
          if (!stored) throw error;
          // EZD-1403: the lock holder's copy stays editable (read-only when that code cannot load).
          const id = decodeURIComponent(MODEL.exec(url.pathname)![1]);
          const answer = await import('./project-cache-held').then(
            (m) => m.heldAnswer(held, origin, id, stored),
            () => readOnly(stored),
          );
          set('stored');
          return answer;
        }
        if (isStorable(response)) void keep(url.href, response.clone());
        return response;
      };
    },
  };
}

// The page's own copy in the worker's project cache (warmPageCopy stores it under its address with no hash).
export async function pageStored(
  href: string,
  store: Store | undefined = typeof caches === 'undefined' ? undefined : caches,
): Promise<boolean> {
  if (!store) return false;
  try {
    const url = new URL(href);
    url.hash = '';
    return (
      (await (await store.open(PROJECT_CACHE)).match(url.href, { ignoreVary: true })) !== undefined
    );
  } catch {
    return false;
  }
}
