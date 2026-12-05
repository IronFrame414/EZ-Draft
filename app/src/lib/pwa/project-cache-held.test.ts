// EZD-1403 (S06 States "Offline (lock holder): editing continues, lock holds, changes queue"; "Offline (viewer):
// view of last loaded version"; Q-0697 lock per user; vault/build/assumptions/EZD-1403.md Settled "What 'lock holder
// keeps editing offline' adds" and "What the cached copy must record"). Stubbed caches and fetch. Expected values:
// with no network the stored model answer stays editable, with the recorded epoch, only when the device's lock
// record names the same person and the stored answer had Edit model; every other open is read-only (EZD-1401).
import { describe, expect, it } from 'vitest';
import { createProjectCache } from './project-cache';
import { writeHeld } from './project-cache-held';
import { PROJECT_CACHE, projectIdOf } from './sw-rules.mjs';

const ORIGIN = 'https://ezdraft.example.com';
const P = '00000000-0000-4000-8000-00000000000a';
const HELD_URL = `${ORIGIN}/api/projects/${P}/lock-held`;

function stubStore() {
  const stores = new Map<string, Map<string, Response>>();
  const store = {
    open: async (name: string) => {
      const m = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, m);
      return {
        match: async (u: string) => m.get(u)?.clone(),
        put: async (u: string, r: Response) => void m.set(u, r),
        delete: async (u: string) => m.delete(u),
      } as unknown as Cache;
    },
  };
  return { stores, store };
}

const load = (canEdit = true, appUserId = 'u1') => ({
  project: { id: P, name: 'Kitchen remodel', clientName: null, planScale: '1/4' },
  viewer: { appUserId, tenantId: 't', membershipId: 'm', canEdit },
  lockEpoch: 3,
  objects: [],
  invalid: [],
  numberHighs: {},
});

const basic = (body: unknown) => {
  const r = new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  Object.defineProperty(r, 'type', { value: 'basic' });
  return r;
};

const flush = () => new Promise((r) => setTimeout(r, 0));

async function storedThenOffline(
  body: ReturnType<typeof load>,
  held: { appUserId: string; lockEpoch: number } | null,
) {
  const s = stubStore();
  const online = createProjectCache({ store: s.store, origin: ORIGIN });
  await online.wrap(async () => basic(body))(`/api/projects/${P}/model`);
  await flush();
  await writeHeld(P, held, s.store, ORIGIN);
  const offline = createProjectCache({ store: s.store, origin: ORIGIN });
  const res = await offline.wrap(async () => {
    throw new TypeError('Failed to fetch');
  })(`/api/projects/${P}/model`);
  return { ...s, answer: (await res.json()) as Record<string, unknown> & ReturnType<typeof load> };
}

describe('EZD-1403 the lock holder opens the stored copy offline', () => {
  it('the holder: editable, with the lock epoch held at the last online open, marked offlineHeld', async () => {
    const { answer, stores } = await storedThenOffline(load(), { appUserId: 'u1', lockEpoch: 5 });
    expect(answer.viewer.canEdit).toBe(true);
    expect(answer.lockEpoch).toBe(5);
    expect(answer.offlineHeld).toBe(true);
    // The record lives under the project's address, so the worker's trim and sign-out remove it with the project.
    expect(stores.get(PROJECT_CACHE)?.has(HELD_URL)).toBe(true);
    expect(projectIdOf(HELD_URL)).toBe(P);
  });

  it('no record (did not hold the lock): read-only, as EZD-1401', async () => {
    const { answer } = await storedThenOffline(load(), null);
    expect(answer.viewer.canEdit).toBe(false);
    expect(answer.offlineHeld).toBeUndefined();
    expect(answer.lockEpoch).toBe(3);
  });

  it('a record of another person on this device: read-only', async () => {
    const { answer } = await storedThenOffline(load(true, 'u1'), { appUserId: 'u2', lockEpoch: 5 });
    expect(answer.viewer.canEdit).toBe(false);
    expect(answer.offlineHeld).toBeUndefined();
  });

  it('a viewer without Edit model: read-only even with a record', async () => {
    const { answer } = await storedThenOffline(load(false), { appUserId: 'u1', lockEpoch: 5 });
    expect(answer.viewer.canEdit).toBe(false);
    expect(answer.offlineHeld).toBeUndefined();
  });

  it('writeHeld(null) removes the record: the next offline open is read-only', async () => {
    const s = stubStore();
    const cache = createProjectCache({ store: s.store, origin: ORIGIN });
    await cache.wrap(async () => basic(load()))(`/api/projects/${P}/model`);
    await flush();
    await writeHeld(P, { appUserId: 'u1', lockEpoch: 5 }, s.store, ORIGIN);
    await writeHeld(P, null, s.store, ORIGIN);
    expect(s.stores.get(PROJECT_CACHE)?.has(HELD_URL)).toBe(false);
    const res = await cache.wrap(async () => {
      throw new TypeError('Failed to fetch');
    })(`/api/projects/${P}/model`);
    expect((await res.json()).viewer.canEdit).toBe(false);
  });

  it('online, the server answer passes through unchanged, record or not', async () => {
    const s = stubStore();
    const cache = createProjectCache({ store: s.store, origin: ORIGIN });
    await writeHeld(P, { appUserId: 'u1', lockEpoch: 5 }, s.store, ORIGIN);
    const res = await cache.wrap(async () => basic(load()))(`/api/projects/${P}/model`);
    const body = await res.json();
    expect(body.lockEpoch).toBe(3);
    expect(body.offlineHeld).toBeUndefined();
  });

  it('no Cache API or a failing one: writeHeld does nothing and never throws', async () => {
    await expect(
      writeHeld(P, { appUserId: 'u1', lockEpoch: 5 }, undefined, ORIGIN),
    ).resolves.toBeUndefined();
    const broken = {
      open: async () => Promise.reject(new Error('quota')),
    } as unknown as CacheStorage;
    await expect(writeHeld(P, null, broken, ORIGIN)).resolves.toBeUndefined();
  });
});
