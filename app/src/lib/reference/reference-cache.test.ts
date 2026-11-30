// EZD-901b (11 rule 5 "cached on the device"; docs/architecture.md App-shell cache "Sign-out", "Cache budget";
// vault/build/assumptions/EZD-901b.md Settled "Cached on the device"): the reference layer cache.
import { describe, expect, it, vi } from 'vitest';
import { clearAppCaches } from '../pwa/clear-caches';
import { BYTES_PER_MB } from '../pwa/sw-constants.mjs';
import {
  BYTES_HEADER,
  CACHED_AT_HEADER,
  REFERENCE_CACHE,
  planReferenceEviction,
  projectOfKey,
  readLayerFile,
  referenceCacheKey,
  trimReferenceCache,
} from './reference-cache';

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const P3 = '33333333-3333-4333-8333-333333333333';
const R1 = '44444444-4444-4444-8444-444444444444';

// A Cache Storage in memory: name → (url → Response).
function memoryCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    let m = stores.get(name);
    if (!m) stores.set(name, (m = new Map()));
    const map = m;
    return {
      match: async (k: string | Request) => map.get(typeof k === 'string' ? k : k.url)?.clone(),
      put: async (k: string, r: Response) => void map.set(k, r),
      keys: async () => [...map.keys()].map((u) => new Request(u)),
      delete: async (k: Request) => map.delete(k.url),
    } as unknown as Cache;
  };
  return {
    stores,
    open,
    has: async (name: string) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
}

describe('EZD-901b reference cache', () => {
  it('EZD-901b the key names project, reference and file, never the signed link', () => {
    const key = referenceCacheKey('https://ezdraft.example', P1, R1, 'layer-1-0.bin');
    expect(key).toBe(`https://ezdraft.example/ezdraft-reference/${P1}/${R1}/layer-1-0.bin`);
    expect(projectOfKey(key)).toBe(P1);
    expect(projectOfKey('https://ezdraft.example/projects/x')).toBeNull();
    expect(REFERENCE_CACHE).toBe('ezdraft-reference');
  });

  it('EZD-901b a file is downloaded once, then read from the device', async () => {
    const store = memoryCaches();
    const fetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4])));
    const key = referenceCacheKey('https://a.test', P1, R1, 'layer-0-0.bin');
    const first = await readLayerFile({
      key,
      url: 'https://storage.test/signed?token=1',
      store,
      fetch,
      now: () => 5,
    });
    expect(Array.from(new Uint8Array(first))).toEqual([1, 2, 3, 4]);
    const second = await readLayerFile({
      key,
      url: 'https://storage.test/signed?token=2',
      store,
      fetch,
    });
    expect(Array.from(new Uint8Array(second))).toEqual([1, 2, 3, 4]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const stored = store.stores.get(REFERENCE_CACHE)!.get(key)!;
    expect(stored.headers.get(BYTES_HEADER)).toBe('4');
    expect(stored.headers.get(CACHED_AT_HEADER)).toBe('5');
  });

  it('EZD-901b a refused download throws and stores nothing', async () => {
    const store = memoryCaches();
    const fetch = vi.fn(async () => new Response(null, { status: 400 }));
    await expect(
      readLayerFile({ key: 'https://a.test/ezdraft-reference/p/r/f', url: 'u', store, fetch }),
    ).rejects.toThrow('reference.download_failed');
    expect(store.stores.get(REFERENCE_CACHE)?.size ?? 0).toBe(0);
  });

  it('EZD-901b eviction drops the oldest other projects until the rest fit, never the open project', () => {
    const projects = [
      { projectId: P1, bytes: 400, cachedAt: 1 },
      { projectId: P2, bytes: 300, cachedAt: 2 },
      { projectId: P3, bytes: 300, cachedAt: 3 },
    ];
    expect(planReferenceEviction(projects, 700, P3)).toEqual([P1]);
    expect(planReferenceEviction(projects, 100, P3)).toEqual([P1, P2]);
    expect(planReferenceEviction(projects, 100, P1)).toEqual([P2, P3]);
  });

  it('EZD-901b trimming reads the budget only over 100 MB and keeps the open project', async () => {
    const store = memoryCaches();
    const cache = await store.open(REFERENCE_CACHE);
    const put = (p: string, mb: number, at: number) =>
      cache.put(
        referenceCacheKey('https://a.test', p, R1, 'layer-0-0.bin'),
        new Response('x', {
          headers: { [BYTES_HEADER]: String(mb * BYTES_PER_MB), [CACHED_AT_HEADER]: String(at) },
        }),
      );
    await put(P1, 40, 1);
    await put(P2, 40, 2);
    const budgetMb = vi.fn(async () => 100);
    expect(await trimReferenceCache(P2, { store, budgetMb })).toEqual([]);
    expect(budgetMb).not.toHaveBeenCalled();
    await put(P3, 40, 3);
    expect(await trimReferenceCache(P2, { store, budgetMb })).toEqual([P1]);
    expect(budgetMb).toHaveBeenCalledTimes(1);
    expect((await cache.keys()).map((r) => projectOfKey(r.url)).sort()).toEqual([P2, P3].sort());
  });

  it('EZD-901b sign-out deletes the reference cache with every other ezdraft- cache', async () => {
    const store = memoryCaches();
    await store.open(REFERENCE_CACHE);
    await store.open('other-app');
    expect(await clearAppCaches(store)).toBe(1);
    expect(await store.has(REFERENCE_CACHE)).toBe(false);
    expect(await store.has('other-app')).toBe(true);
  });
});
