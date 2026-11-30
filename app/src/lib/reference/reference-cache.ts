// EZD-901b (11 rule 5 "cached on the device"; docs/architecture.md App-shell cache "Sign-out", "Cache budget";
// vault/build/assumptions/EZD-901b.md Settled "Cached on the device"): reference layer files kept in Cache Storage
// `ezdraft-reference`, keyed by project, reference_drawing id and file name (never the signed link, which changes
// every read). The `ezdraft-` prefix means sign-out deletes it (clearAppCaches). The worker reads and writes it;
// the page trims it to the company's device cache budget, oldest project first, never the open project's files.
// No imports beyond the cache constants, so the worker loads nothing else.
import {
  BYTES_PER_MB,
  CACHE_PREFIX,
  DEVICE_CACHE_BUDGET_DEFAULT_MB,
  DEVICE_CACHE_BUDGET_KEY,
  DEVICE_CACHE_BUDGET_MIN_MB,
} from '../pwa/sw-constants.mjs';

export const REFERENCE_CACHE = `${CACHE_PREFIX}reference`;
// Each stored answer carries when it was stored and its size, so trimming never reads the bodies.
export const CACHED_AT_HEADER = 'x-ezdraft-cached-at';
export const BYTES_HEADER = 'x-ezdraft-bytes';
const KEY_ROOT = '/ezdraft-reference/';

type Store = Pick<CacheStorage, 'open' | 'has'>;

/** The cache key of one layer file: same origin, never fetched (no route answers it). */
export function referenceCacheKey(
  origin: string,
  projectId: string,
  referenceId: string,
  file: string,
): string {
  return `${origin}${KEY_ROOT}${encodeURIComponent(projectId)}/${encodeURIComponent(referenceId)}/${encodeURIComponent(file)}`;
}

/** The project a cache key belongs to, or null for a key this file did not make. */
export function projectOfKey(key: string): string | null {
  const path = new URL(key).pathname;
  if (!path.startsWith(KEY_ROOT)) return null;
  const first = path.slice(KEY_ROOT.length).split('/')[0];
  return first ? decodeURIComponent(first) : null;
}

/**
 * The layer file's bytes: from the device cache when stored, else from `url` (then stored). A cache that cannot be
 * opened or written is skipped; a failed download throws `reference.download_failed`.
 */
export async function readLayerFile(o: {
  key: string;
  url: string;
  store?: Store;
  fetch?: typeof fetch;
  now?: () => number;
}): Promise<ArrayBuffer> {
  const store = o.store ?? (typeof caches === 'undefined' ? undefined : caches);
  let cache: Cache | undefined;
  try {
    cache = store ? await store.open(REFERENCE_CACHE) : undefined;
    const hit = cache ? await cache.match(o.key) : undefined;
    if (hit) return await hit.arrayBuffer();
  } catch {
    cache = undefined;
  }
  const res = await (o.fetch ?? fetch)(o.url, { cache: 'no-store', credentials: 'omit' });
  if (!res.ok) throw new Error('reference.download_failed');
  const bytes = await res.arrayBuffer();
  if (cache) {
    try {
      await cache.put(
        o.key,
        new Response(bytes.slice(0), {
          headers: {
            'content-type': 'application/octet-stream',
            [CACHED_AT_HEADER]: String((o.now ?? Date.now)()),
            [BYTES_HEADER]: String(bytes.byteLength),
          },
        }),
      );
    } catch {
      // Over the browser's quota or no storage: drawn this time, downloaded again next time.
    }
  }
  return bytes;
}

export async function readBudgetMb(f: typeof fetch = fetch): Promise<number> {
  try {
    const res = await f('/api/settings/defaults', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return DEVICE_CACHE_BUDGET_DEFAULT_MB;
    const body = (await res.json()) as { effective?: Record<string, unknown> } | null;
    const v = body?.effective?.[DEVICE_CACHE_BUDGET_KEY];
    return typeof v === 'number' && Number.isFinite(v) && v > 0
      ? v
      : DEVICE_CACHE_BUDGET_DEFAULT_MB;
  } catch {
    return DEVICE_CACHE_BUDGET_DEFAULT_MB;
  }
}

type Entry = { projectId: string; bytes: number; cachedAt: number; keys: Request[] };

/** Which projects to drop: oldest first until the rest fit, never the open project (even alone over the budget). */
export function planReferenceEviction(
  projects: ReadonlyArray<{ projectId: string; bytes: number; cachedAt: number }>,
  budgetBytes: number,
  openProjectId: string,
): string[] {
  let total = projects.reduce((s, p) => s + p.bytes, 0);
  const drop: string[] = [];
  const oldestFirst = projects
    .filter((p) => p.projectId !== openProjectId)
    .sort((a, b) => a.cachedAt - b.cachedAt || (a.projectId < b.projectId ? -1 : 1));
  for (const p of oldestFirst) {
    if (total <= budgetBytes) break;
    drop.push(p.projectId);
    total -= p.bytes;
  }
  return drop;
}

/**
 * Trims `ezdraft-reference` to the device cache budget after a write. The budget is read only when the cache is
 * over the smallest allowed budget, so a small cache makes no request. Answers the dropped project ids.
 */
export async function trimReferenceCache(
  openProjectId: string,
  deps: { store?: Store; budgetMb?: () => Promise<number> } = {},
): Promise<string[]> {
  const store = deps.store ?? (typeof caches === 'undefined' ? undefined : caches);
  if (!store) return [];
  try {
    if (!(await store.has(REFERENCE_CACHE))) return [];
    const cache = await store.open(REFERENCE_CACHE);
    const byProject = new Map<string, Entry>();
    for (const request of await cache.keys()) {
      const projectId = projectOfKey(request.url);
      if (projectId === null) continue;
      const res = await cache.match(request);
      const bytes = Number(res?.headers.get(BYTES_HEADER) ?? 0) || 0;
      const at = Number(res?.headers.get(CACHED_AT_HEADER) ?? 0) || 0;
      const e = byProject.get(projectId) ?? { projectId, bytes: 0, cachedAt: 0, keys: [] };
      e.bytes += bytes;
      e.cachedAt = Math.max(e.cachedAt, at);
      e.keys.push(request);
      byProject.set(projectId, e);
    }
    const entries = [...byProject.values()];
    const total = entries.reduce((s, e) => s + e.bytes, 0);
    if (total <= DEVICE_CACHE_BUDGET_MIN_MB * BYTES_PER_MB) return [];
    const budget = (await (deps.budgetMb ?? (() => readBudgetMb()))()) * BYTES_PER_MB;
    const drop = planReferenceEviction(entries, budget, openProjectId);
    for (const id of drop) for (const k of byProject.get(id)!.keys) await cache.delete(k);
    return drop;
  } catch {
    return [];
  }
}
