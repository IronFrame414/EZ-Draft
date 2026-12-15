// EZD-2121 (S01 States "Offline: show cached projects that were opened on this device; New project disabled; banner
// \"Offline\""; AC-EZD-2121-1, -3): the Projects list from this device's stored copy.
// - A project counts as opened on this device while the worker's project cache holds its model answer (stored by the
//   editor on every online open, project-cache.ts), so the list follows the worker's budget trim and sign-out.
// - The model answer has no address, status or open items, so the page keeps the cards it is shown online (the
//   server's first page and every later page) in one record in the same cache, DEVICE_CARDS_PATH (no project id, so
//   the trim reads past it; sign-out deletes the whole cache). A card is kept while it is on screen or its project
//   is opened on this device; a stored copy with no card (a project opened only from a link) is not listed.
// - Offline the list is these cards for the opened projects, filtered, searched, sorted and counted here; no
//   thumbnail (its link is not stored) and no lock holder.
// - Once the list is read online, the opened projects are checked with GET /api/projects/visible; a project the
//   member no longer gets back loses every stored answer under its address and its card.
// Loaded only offline or after the page is idle (11 Budgets; Q-0814), never in the first load.
import { PROJECT_CACHE } from '../pwa/sw-constants.mjs';
import {
  PROJECT_STATES,
  PROJECT_TABS,
  type ProjectCounts,
  type ProjectPage,
  type ProjectSort,
  type ProjectSummary,
  type ProjectTab,
} from './projects';
import { VISIBLE_IDS_MAX, visibleProjectsUrl } from './device-projects-api';
import type { ProjectListApi } from './projects-store';

// A cache key only, never fetched: outside /api/ and /projects/ so no route or worker rule reads it as an address.
export const DEVICE_CARDS_PATH = '/device/project-cards';

type Store = Pick<CacheStorage, 'open'>;

export type DeviceDeps = {
  store?: Store | undefined;
  origin?: string;
  fetch?: typeof fetch;
};

type Cards = { cards: ProjectSummary[] };

const MODEL = /^\/api\/projects\/([^/]+)\/model$/;

// The project a stored address belongs to, as the worker's trim reads it (sw-rules.mjs projectIdOf; not imported, so
// the worker's own addresses stay out of this page's files).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function projectIdOf(href: string): string | null {
  const m = /^\/(?:api\/)?projects\/([^/?#]+)/.exec(new URL(href, 'http://x').pathname);
  if (!m) return null;
  const id = decodeURIComponent(m[1]!);
  return UUID.test(id) ? id : null;
}

function resolve(deps: DeviceDeps) {
  const store: Store | undefined =
    'store' in deps ? deps.store : typeof caches === 'undefined' ? undefined : caches;
  const origin = deps.origin ?? globalThis.location?.origin ?? 'http://localhost';
  return {
    store,
    origin,
    fetchImpl: deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)),
  };
}

// Writes to the cards record one after another, so a check and a keep never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

async function readCards(cache: Cache, origin: string): Promise<ProjectSummary[]> {
  const held = await cache.match(origin + DEVICE_CARDS_PATH, { ignoreVary: true });
  if (!held) return [];
  try {
    const body = (await held.json()) as Partial<Cards> | null;
    return Array.isArray(body?.cards) ? body.cards : [];
  } catch {
    return [];
  }
}

async function writeCards(cache: Cache, origin: string, cards: ProjectSummary[]): Promise<void> {
  await cache.put(
    origin + DEVICE_CARDS_PATH,
    new Response(JSON.stringify({ cards } satisfies Cards), {
      headers: { 'content-type': 'application/json' },
    }),
  );
}

// The projects whose model answer the cache holds.
async function openedIds(cache: Cache): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    const m = MODEL.exec(path);
    const id = m ? projectIdOf(path) : null;
    if (id !== null) ids.add(id);
  }
  return ids;
}

// The card as the device keeps it: no lock holder (it changes while offline) and no thumbnail (not stored).
const kept = (p: ProjectSummary): ProjectSummary => {
  const card: ProjectSummary = { ...p, hasThumbnail: false };
  delete card.lockHolder;
  return card;
};

// The cards shown online: kept, newest first, beside the earlier cards of opened projects.
export function keepListed(items: readonly ProjectSummary[], deps: DeviceDeps = {}): Promise<void> {
  const { store, origin } = resolve(deps);
  if (!store) return Promise.resolve();
  return serial(async () => {
    try {
      const cache = await store.open(PROJECT_CACHE);
      const opened = await openedIds(cache);
      const listed = new Set(items.map((i) => i.id));
      const earlier = (await readCards(cache, origin)).filter(
        (c) => !listed.has(c.id) && opened.has(c.id),
      );
      await writeCards(cache, origin, [...items.map(kept), ...earlier]);
    } catch {
      // kept on the next online read
    }
  });
}

// The device's list: the kept cards of the projects opened on this device, in the order last seen.
export async function readDeviceProjects(deps: DeviceDeps = {}): Promise<ProjectSummary[]> {
  const { store, origin } = resolve(deps);
  if (!store) return [];
  const cache = await store.open(PROJECT_CACHE);
  const opened = await openedIds(cache);
  return (await readCards(cache, origin)).filter((c) => opened.has(c.id)).map(kept);
}

// Once the list is read online: the opened projects the member no longer sees are forgotten (every stored answer
// under the project's address, and its card). A failed or refused check changes nothing. Answers the forgotten ids.
export function forgetLost(deps: DeviceDeps = {}): Promise<string[]> {
  const { store, origin, fetchImpl } = resolve(deps);
  if (!store) return Promise.resolve([]);
  return serial(async () => {
    try {
      const cache = await store.open(PROJECT_CACHE);
      const ids = [...(await openedIds(cache))].sort();
      if (ids.length === 0) return [];
      const visible = new Set<string>();
      for (let i = 0; i < ids.length; i += VISIBLE_IDS_MAX) {
        const res = await fetchImpl(visibleProjectsUrl(ids.slice(i, i + VISIBLE_IDS_MAX)), {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (res.status !== 200) return [];
        const body = (await res.json()) as { ids?: unknown } | null;
        if (!Array.isArray(body?.ids)) return [];
        for (const id of body.ids) if (typeof id === 'string') visible.add(id.toLowerCase());
      }
      const lost = new Set(ids.filter((id) => !visible.has(id)));
      if (lost.size === 0) return [];
      for (const request of await cache.keys()) {
        const id = projectIdOf(request.url);
        if (id !== null && lost.has(id.toLowerCase()))
          await cache.delete(request, { ignoreVary: true });
      }
      const cards = await readCards(cache, origin);
      await writeCards(
        cache,
        origin,
        cards.filter((c) => !lost.has(c.id.toLowerCase())),
      );
      return [...lost].sort();
    } catch {
      return [];
    }
  });
}

// S01 tabs: All and the five status tabs list active projects that are not complete; Completed lists complete ones;
// Archived lists archived ones (list_projects).
function onTab(p: ProjectSummary, tab: ProjectTab): boolean {
  if (tab === 'archived') return p.archived === true;
  if (p.archived === true) return false;
  if (tab === 'all') return p.status !== 'complete';
  return p.status === tab;
}

// S01 Search field: case-insensitive, by client, address or project name.
function matches(p: ProjectSummary, search: string | undefined): boolean {
  const s = (search ?? '').trim().toLowerCase();
  if (s === '') return true;
  return [p.name, p.address, p.clientName ?? ''].some((v) => v.toLowerCase().includes(s));
}

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

// The sorts of list_projects; Last edited keeps the order the cards were last seen in (newest list first).
function sorted(list: ProjectSummary[], sort: ProjectSort): ProjectSummary[] {
  const out = [...list];
  if (sort === 'name') out.sort((a, b) => byText(a.name, b.name));
  if (sort === 'client') {
    out.sort((a, b) =>
      a.clientName === null
        ? b.clientName === null
          ? byText(a.name, b.name)
          : 1
        : b.clientName === null
          ? -1
          : byText(a.clientName, b.clientName) || byText(a.name, b.name),
    );
  }
  if (sort === 'status') {
    const rank = (p: ProjectSummary) => PROJECT_STATES.indexOf(p.status);
    out.sort((a, b) => rank(a) - rank(b));
  }
  if (sort === 'open_items') out.sort((a, b) => b.openItems - a.openItems);
  return out;
}

export function devicePage(
  list: readonly ProjectSummary[],
  q: { tab: ProjectTab; sort: ProjectSort; search?: string },
): ProjectPage {
  return {
    items: sorted(
      list.filter((p) => onTab(p, q.tab) && matches(p, q.search)),
      q.sort,
    ),
    next: null,
  };
}

export function deviceCounts(list: readonly ProjectSummary[], search?: string): ProjectCounts {
  const counts = {} as ProjectCounts;
  for (const tab of PROJECT_TABS) {
    counts[tab] = list.filter((p) => onTab(p, tab) && matches(p, search)).length;
  }
  return counts;
}

// The Projects store's api offline: every page and the counts from the device's list; no lock holders.
export function deviceListApi(deps: DeviceDeps = {}): ProjectListApi {
  return {
    fetchPage: async (q) => devicePage(await readDeviceProjects(deps), q),
    fetchCounts: async (_signal, search) => deviceCounts(await readDeviceProjects(deps), search),
    fetchLockHolders: async () => ({}),
  };
}
