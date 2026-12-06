// EZD-1610 (S09 States "Offline: browsing cached catalog"; S09 Decision 10 "browsing the cached catalog and placing
// items still work"; vault/build/assumptions/EZD-1610.md Settled "What can be browsed offline" and Open "Cache key"):
// the drawer's catalog read. Each 200 answer of GET /api/catalog?view=drawer (already filtered by the member's
// permissions) is kept in the device's storage under the member and company; when the read cannot reach the server
// (offline, or the request throws) the kept answer is shown instead. Imported only by the lazy drawer (11 rule 7).
import type { DrawerCatalog } from './catalog';

/** Who the kept answer belongs to: the member (the answer is filtered by their permissions) and the company. */
export type DrawerCacheKey = { readonly appUserId: string; readonly tenantId: string };

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

const PREFIX = 'ezdraft.catalog-drawer.v1';

export function drawerCacheName(key: DrawerCacheKey): string {
  return `${PREFIX}.${key.tenantId}.${key.appUserId}`;
}

function deviceStorage(): KeyValueStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isDrawerCatalog(v: unknown): v is DrawerCatalog {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Partial<DrawerCatalog>;
  return (
    Array.isArray(c.items) &&
    typeof c.library === 'object' &&
    c.library !== null &&
    typeof c.recentlyAddedWindow === 'number'
  );
}

/** The kept answer for this member and company; null when none is kept or it cannot be read. */
export function readCachedDrawer(
  key: DrawerCacheKey,
  storage: KeyValueStorage | null = deviceStorage(),
): DrawerCatalog | null {
  if (storage === null) return null;
  try {
    const raw = storage.getItem(drawerCacheName(key));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isDrawerCatalog(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Keeps the answer; a full or closed storage keeps nothing (the drawer still shows the answer). */
export function writeCachedDrawer(
  key: DrawerCacheKey,
  catalog: DrawerCatalog,
  storage: KeyValueStorage | null = deviceStorage(),
): void {
  if (storage === null) return;
  try {
    storage.setItem(drawerCacheName(key), JSON.stringify(catalog));
  } catch {
    // Quota or private mode: nothing kept.
  }
}

export type LoadDrawerDeps = {
  readonly fetchImpl?: typeof fetch;
  readonly storage?: KeyValueStorage | null;
  /** The browser's connection now (navigator.onLine); offline reads the kept answer without asking the server. */
  readonly online?: boolean;
  readonly signal?: AbortSignal;
};

/**
 * The drawer's catalog: the server's answer (kept when `key` is given), else, offline or when the request throws, the
 * kept answer. A server that answers with an error, or no kept answer, fails the read as before.
 */
export async function loadDrawerCatalog(
  key: DrawerCacheKey | null,
  deps: LoadDrawerDeps = {},
): Promise<DrawerCatalog> {
  const storage = deps.storage === undefined ? deviceStorage() : deps.storage;
  const kept = () => (key === null ? null : readCachedDrawer(key, storage));
  if (deps.online === false) {
    const cached = kept();
    if (cached !== null) return cached;
  }
  let res: Response;
  try {
    res = await (deps.fetchImpl ?? fetch)('/api/catalog?view=drawer', {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: deps.signal,
    });
  } catch (error) {
    if (deps.signal?.aborted) throw error;
    const cached = kept();
    if (cached !== null) return cached;
    throw error;
  }
  if (res.status !== 200) throw new Error('catalog_load_failed');
  const catalog = (await res.json()) as DrawerCatalog;
  if (key !== null) writeCachedDrawer(key, catalog, storage);
  return catalog;
}
