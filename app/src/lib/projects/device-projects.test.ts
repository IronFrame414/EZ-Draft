// EZD-2121 (S01 States "Offline: show cached projects that were opened on this device; New project disabled; banner
// \"Offline\""; AC-EZD-2121-1, -3). Stubbed caches and fetch. Expected values come from the spec row and the ACs:
// offline the list is the projects opened on this device (their model answer is stored, EZD-1401) with the cards the
// list showed online; a project never opened here is not listed; once the list is read online, an opened project
// the member no longer sees (GET /api/projects/visible leaves it out) is forgotten, every stored answer under its
// address with it. The tabs, search and counts follow S01 (All and the five statuses: active and not complete;
// Completed; Archived; search by client, address or name, case-insensitive).
import { describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from './projects';
import { PROJECT_CACHE } from '../pwa/sw-constants.mjs';
import {
  DEVICE_CARDS_PATH,
  deviceCounts,
  deviceListApi,
  devicePage,
  forgetLost,
  keepListed,
  readDeviceProjects,
} from './device-projects';

const ORIGIN = 'https://ezdraft.example.com';
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

const keyOf = (u: RequestInfo | URL) =>
  typeof u === 'string' ? u : u instanceof URL ? u.href : (u as Request).url;

function stubStore() {
  const stores = new Map<string, Map<string, Response>>();
  const store = {
    open: async (name: string) => {
      const m = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, m);
      return {
        match: async (u: RequestInfo) => m.get(keyOf(u))?.clone(),
        put: async (u: RequestInfo, r: Response) => void m.set(keyOf(u), r),
        delete: async (u: RequestInfo) => m.delete(keyOf(u)),
        keys: async () => [...m.keys()].map((k) => new Request(k)),
      } as unknown as Cache;
    },
  };
  const projects = () => stores.get(PROJECT_CACHE) ?? new Map<string, Response>();
  return { store, projects };
}

const card = (id: string, over: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id,
  name: `Project ${id.slice(-1)}`,
  clientName: null,
  address: `${id.slice(-1)} Main St`,
  status: 'draft',
  openItems: 0,
  hasThumbnail: false,
  ...over,
});

// The editor's online open stores the model answer (project-cache.ts).
async function opened(store: ReturnType<typeof stubStore>['store'], id: string) {
  const cache = await store.open(PROJECT_CACHE);
  await cache.put(`${ORIGIN}/api/projects/${id}/model`, new Response('{}'));
  await cache.put(`${ORIGIN}/projects/${id}`, new Response('<html></html>'));
}

describe('EZD-2121 the Projects list from the device', () => {
  it('AC-EZD-2121-1: after opening two projects online, the device list is those two, from the cards shown online', async () => {
    const { store } = stubStore();
    const deps = { store, origin: ORIGIN };
    await keepListed(
      [card(A, { clientName: 'Rivera', hasThumbnail: true }), card(B), card(C)],
      deps,
    );
    await opened(store, A);
    await opened(store, B);
    const list = await readDeviceProjects(deps);
    expect(list.map((p) => p.id)).toEqual([A, B]);
    // The thumbnail link is not stored, so the offline card shows none.
    expect(list[0]).toEqual(card(A, { clientName: 'Rivera', hasThumbnail: false }));
  });

  it('AC-EZD-2121-3: a project never opened on this device is not listed, and no lock holder is kept', async () => {
    const { store, projects } = stubStore();
    const deps = { store, origin: ORIGIN };
    await opened(store, A);
    await keepListed(
      [card(A, { lockHolder: { name: 'Dana Reyes', initials: 'DR' } }), card(C)],
      deps,
    );
    const list = await readDeviceProjects(deps);
    expect(list.map((p) => p.id)).toEqual([A]);
    expect(list[0]!.lockHolder).toBeUndefined();
    // A later list that leaves out a card keeps it only while its project is opened here.
    await keepListed([card(B)], deps);
    const kept = (await (await projects().get(ORIGIN + DEVICE_CARDS_PATH))!.clone().json()) as {
      cards: ProjectSummary[];
    };
    expect(kept.cards.map((c) => c.id)).toEqual([B, A]);
  });

  it('AC-EZD-2121-3: once read online, an opened project the member lost is forgotten with everything stored under it', async () => {
    const { store, projects } = stubStore();
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () =>
        new Response(JSON.stringify({ ids: [A] }), {
          headers: { 'content-type': 'application/json' },
        }),
    );
    const deps = { store, origin: ORIGIN, fetch: fetch as unknown as typeof globalThis.fetch };
    await opened(store, A);
    await opened(store, B);
    await keepListed([card(A), card(B)], deps);
    expect(await forgetLost(deps)).toEqual([B]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe(`/api/projects/visible?ids=${A},${B}`);
    expect([...projects().keys()].filter((k) => k.includes(B))).toEqual([]);
    expect((await readDeviceProjects(deps)).map((p) => p.id)).toEqual([A]);
  });

  it('AC-EZD-2121-3: a refused or failed check forgets nothing, and with nothing opened no request is made', async () => {
    const { store } = stubStore();
    const fetch = vi.fn(async () => new Response('{}', { status: 500 }));
    const deps = { store, origin: ORIGIN, fetch: fetch as unknown as typeof globalThis.fetch };
    expect(await forgetLost(deps)).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    await opened(store, A);
    await keepListed([card(A)], deps);
    expect(await forgetLost(deps)).toEqual([]);
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(
      await forgetLost({ ...deps, fetch: offline as unknown as typeof globalThis.fetch }),
    ).toEqual([]);
    expect((await readDeviceProjects(deps)).map((p) => p.id)).toEqual([A]);
  });

  it('S01 tabs, search and counts work on the device list', async () => {
    const list = [
      card(A, { name: 'Kitchen', clientName: 'Rivera', status: 'approved' }),
      card(B, { name: 'Bath', address: '9 Oak Ave', status: 'complete' }),
      card(C, { name: 'Hall', status: 'draft', archived: true }),
    ];
    expect(devicePage(list, { tab: 'all', sort: 'edited' })).toEqual({
      items: [list[0]],
      next: null,
    });
    expect(devicePage(list, { tab: 'complete', sort: 'edited' }).items).toEqual([list[1]]);
    expect(devicePage(list, { tab: 'archived', sort: 'edited' }).items).toEqual([list[2]]);
    expect(devicePage(list, { tab: 'draft', sort: 'edited' }).items).toEqual([]);
    expect(devicePage(list, { tab: 'all', sort: 'edited', search: 'RIV' }).items).toEqual([
      list[0],
    ]);
    expect(devicePage(list, { tab: 'complete', sort: 'edited', search: 'oak' }).items).toEqual([
      list[1],
    ]);
    const counts = deviceCounts(list);
    expect(counts).toEqual({
      all: 1,
      draft: 0,
      client_review: 0,
      permit_submitted: 0,
      approved: 1,
      in_build: 0,
      complete: 1,
      archived: 1,
    });
    expect(deviceCounts(list, 'kitchen').all).toBe(1);
    expect(deviceCounts(list, 'kitchen').complete).toBe(0);
    const named = [card(A, { name: 'Zeta' }), card(B, { name: 'alpha' })];
    expect(devicePage(named, { tab: 'all', sort: 'name' }).items.map((p) => p.id)).toEqual([B, A]);
  });

  it('the offline api answers from the device and asks for no lock holders', async () => {
    const { store } = stubStore();
    const deps = { store, origin: ORIGIN };
    await opened(store, A);
    await keepListed([card(A), card(B)], deps);
    const api = deviceListApi(deps);
    const signal = new AbortController().signal;
    expect(
      (await api.fetchPage({ tab: 'all', sort: 'edited', after: null }, signal)).items.map(
        (p) => p.id,
      ),
    ).toEqual([A]);
    expect((await api.fetchCounts(signal)).all).toBe(1);
    expect(await api.fetchLockHolders!([A], signal)).toEqual({});
  });
});
