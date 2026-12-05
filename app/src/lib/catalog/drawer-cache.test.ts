// EZD-1610 (S09 States "Offline: browsing cached catalog"; S09 Decision 10; vault/build/assumptions/EZD-1610.md Settled
// "What can be browsed offline", Open "Cache key"): the drawer's read kept on the device per member and company, and
// shown when the server cannot be reached. A stub fetch and an in-memory storage; no network.
import { describe, expect, it } from 'vitest';
import type { DrawerCatalog } from './catalog';
import {
  drawerCacheName,
  loadDrawerCatalog,
  readCachedDrawer,
  writeCachedDrawer,
  type DrawerCacheKey,
} from './drawer-cache';

const memory = () => {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};

const ME: DrawerCacheKey = { appUserId: 'u1', tenantId: 't1' };
const CATALOG: DrawerCatalog = {
  items: [],
  library: { name: 'Worth Properties', sharedWith: 3 },
  recentlyAddedWindow: 30,
  may: { editCatalog: true, seeSellPrices: false },
};

const ok = (body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
const throws: typeof fetch = (async () => {
  throw new TypeError('Failed to fetch');
}) as typeof fetch;

describe('EZD-1610 drawer cache', () => {
  it('keeps and reads back the answer for the same member and company only', () => {
    const s = memory();
    writeCachedDrawer(ME, CATALOG, s);
    expect(readCachedDrawer(ME, s)).toEqual(CATALOG);
    expect(readCachedDrawer({ appUserId: 'u2', tenantId: 't1' }, s)).toBeNull();
    expect(readCachedDrawer({ appUserId: 'u1', tenantId: 't2' }, s)).toBeNull();
  });

  it('a damaged or foreign entry reads as none; a full storage keeps nothing without throwing', () => {
    const s = memory();
    s.m.set(drawerCacheName(ME), '{not json');
    expect(readCachedDrawer(ME, s)).toBeNull();
    s.m.set(drawerCacheName(ME), JSON.stringify({ items: 'x' }));
    expect(readCachedDrawer(ME, s)).toBeNull();
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    };
    expect(() => writeCachedDrawer(ME, CATALOG, full)).not.toThrow();
    expect(readCachedDrawer(ME, null)).toBeNull();
  });

  it('a 200 answer is shown and kept', async () => {
    const s = memory();
    expect(await loadDrawerCatalog(ME, { fetchImpl: ok(CATALOG), storage: s })).toEqual(CATALOG);
    expect(readCachedDrawer(ME, s)).toEqual(CATALOG);
  });

  it('a request that throws shows the kept answer; with none kept the read fails', async () => {
    const s = memory();
    writeCachedDrawer(ME, CATALOG, s);
    expect(await loadDrawerCatalog(ME, { fetchImpl: throws, storage: s })).toEqual(CATALOG);
    await expect(loadDrawerCatalog(ME, { fetchImpl: throws, storage: memory() })).rejects.toThrow(
      'Failed to fetch',
    );
    await expect(loadDrawerCatalog(null, { fetchImpl: throws, storage: s })).rejects.toThrow();
  });

  it('offline the kept answer is shown without asking the server', async () => {
    const s = memory();
    writeCachedDrawer(ME, CATALOG, s);
    let asked = 0;
    const counting = (async () => {
      asked += 1;
      throw new TypeError('offline');
    }) as typeof fetch;
    expect(await loadDrawerCatalog(ME, { fetchImpl: counting, storage: s, online: false })).toEqual(CATALOG);
    expect(asked).toBe(0);
  });

  it('a server error fails the read (the kept answer is for no connection only)', async () => {
    const s = memory();
    writeCachedDrawer(ME, CATALOG, s);
    const err = (async () => new Response('{}', { status: 500 })) as typeof fetch;
    await expect(loadDrawerCatalog(ME, { fetchImpl: err, storage: s })).rejects.toThrow(
      'catalog_load_failed',
    );
  });
});
