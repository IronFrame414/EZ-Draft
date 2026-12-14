// EZD-2157 (AC-EZD-2157-1, -3). Expected values: AC-EZD-2157-1 (the first screen shows the cards and counts with no
// /api/projects or /api/projects/counts request on first load); AC-EZD-2157-3 (scrolling still loads later pages
// through the existing client loader, and a filter or search change still reloads the list as today: architecture
// "Projects page" Store: a tab or sort change = one page request, counts unchanged; scrolling = the next page by
// `after`; a search = a page and a counts request after SEARCH_DEBOUNCE_MS, 250 ms). A part the server could not
// read (null) is loaded by the browser.
import { describe, expect, it, vi } from 'vitest';
import type { ProjectCounts, ProjectPage, ProjectSummary } from './projects';
import { createProjectListStore, type ProjectListApi } from './projects-store';

type Deferred<T> = { promise: Promise<T>; resolve(v: T): void };
function deferred<T>(): Deferred<T> {
  let resolve: (v: T) => void = () => {};
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function fakeApi() {
  const pages: { q: Record<string, unknown>; signal: AbortSignal; d: Deferred<ProjectPage> }[] = [];
  const counts: { args: unknown[]; d: Deferred<ProjectCounts> }[] = [];
  const api: ProjectListApi = {
    fetchPage: vi.fn((q, signal) => {
      const d = deferred<ProjectPage>();
      pages.push({ q: q as Record<string, unknown>, signal, d });
      return d.promise;
    }),
    fetchCounts: vi.fn((...args: unknown[]) => {
      const d = deferred<ProjectCounts>();
      counts.push({ args, d });
      return d.promise;
    }),
  };
  return { api, pages, counts };
}

function fakeTimers() {
  const pending: { ms: number; run: () => void }[] = [];
  return {
    timers: {
      setTimeout: (run: () => void, ms: number) => {
        const t = { ms, run };
        pending.push(t);
        return t;
      },
      clearTimeout: (handle: unknown) => {
        const i = pending.indexOf(handle as { ms: number; run: () => void });
        if (i >= 0) pending.splice(i, 1);
      },
    },
    pending,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

const item = (id: string): ProjectSummary => ({
  id,
  name: `Project ${id}`,
  clientName: null,
  address: `${id} Main St`,
  status: 'draft',
  openItems: 0,
  hasThumbnail: false,
});
const PAGE: ProjectPage = { items: [item('a'), item('b')], next: 'cursor1' };
const COUNTS: ProjectCounts = {
  all: 3,
  draft: 3,
  client_review: 0,
  permit_submitted: 0,
  approved: 0,
  in_build: 0,
  complete: 0,
  archived: 1,
};

describe('EZD-2157 the list starts from the server read', () => {
  it('AC-EZD-2157-1 with the first page and the counts it is ready before start(), and start() makes no request', () => {
    const { api } = fakeApi();
    const store = createProjectListStore(api, fakeTimers().timers, { page: PAGE, counts: COUNTS });
    expect(store.get()).toEqual({
      status: 'ready',
      tab: 'all',
      sort: 'edited',
      items: PAGE.items,
      next: 'cursor1',
      moreStatus: 'idle',
      counts: COUNTS,
      countsStatus: 'ready',
      search: '',
    });
    store.start();
    expect(api.fetchPage).not.toHaveBeenCalled();
    expect(api.fetchCounts).not.toHaveBeenCalled();
    expect(store.get().status).toBe('ready');
  });

  it('AC-EZD-2157-1 a stop and a second start (the development double mount) still makes no request', () => {
    const { api } = fakeApi();
    const store = createProjectListStore(api, fakeTimers().timers, { page: PAGE, counts: COUNTS });
    store.start();
    store.dispose();
    store.start();
    expect(api.fetchPage).not.toHaveBeenCalled();
    expect(api.fetchCounts).not.toHaveBeenCalled();
    expect(store.get().items).toEqual(PAGE.items);
  });

  it('AC-EZD-2157-3 scrolling asks the client loader for the next page by the server cursor and adds its cards', async () => {
    const { api, pages } = fakeApi();
    const store = createProjectListStore(api, fakeTimers().timers, { page: PAGE, counts: COUNTS });
    store.start();
    store.loadMore();
    expect(store.get().moreStatus).toBe('loading');
    expect(pages).toHaveLength(1);
    expect(pages[0].q).toEqual({ tab: 'all', sort: 'edited', after: 'cursor1' });
    pages[0].d.resolve({ items: [item('b'), item('c')], next: null });
    await flush();
    expect(store.get().items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(store.get().next).toBeNull();
    expect(store.get().moreStatus).toBe('idle');
    expect(api.fetchCounts).not.toHaveBeenCalled();
  });

  it('AC-EZD-2157-3 a tab change reloads the page (one page request, counts unchanged), then a sort change too', async () => {
    const { api, pages } = fakeApi();
    const store = createProjectListStore(api, fakeTimers().timers, { page: PAGE, counts: COUNTS });
    store.start();
    store.setTab('draft');
    expect(store.get()).toMatchObject({ status: 'loading', tab: 'draft', items: [], next: null });
    expect(pages).toHaveLength(1);
    expect(pages[0].q).toEqual({ tab: 'draft', sort: 'edited', after: null });
    pages[0].d.resolve({ items: [item('a')], next: null });
    await flush();
    expect(store.get()).toMatchObject({ status: 'ready', items: [item('a')], counts: COUNTS });
    store.setSort('name');
    expect(pages).toHaveLength(2);
    expect(pages[1].q).toEqual({ tab: 'draft', sort: 'name', after: null });
    expect(api.fetchCounts).not.toHaveBeenCalled();
  });

  it('AC-EZD-2157-3 a search reloads the page and the counts after 250 ms; the server counts stay until the new ones arrive', async () => {
    const { api, pages, counts } = fakeApi();
    const clock = fakeTimers();
    const store = createProjectListStore(api, clock.timers, { page: PAGE, counts: COUNTS });
    store.start();
    store.setQuery('main');
    expect(clock.pending).toHaveLength(1);
    expect(clock.pending[0].ms).toBe(250);
    expect(pages).toHaveLength(0);
    clock.pending[0].run();
    expect(pages).toHaveLength(1);
    expect(pages[0].q).toEqual({ tab: 'all', sort: 'edited', after: null, search: 'main' });
    expect(counts).toHaveLength(1);
    expect(counts[0].args[1]).toBe('main');
    expect(store.get()).toMatchObject({ status: 'loading', counts: COUNTS, countsStatus: 'loading' });
    const narrowed = { ...COUNTS, all: 1, draft: 1 };
    counts[0].d.resolve(narrowed);
    pages[0].d.resolve({ items: [item('a')], next: null });
    await flush();
    expect(store.get()).toMatchObject({ status: 'ready', counts: narrowed, countsStatus: 'ready' });
  });

  it('AC-EZD-2157-3 refresh() after a card menu change reads the page and the counts again', () => {
    const { api, pages, counts } = fakeApi();
    const store = createProjectListStore(api, fakeTimers().timers, { page: PAGE, counts: COUNTS });
    store.start();
    store.refresh();
    expect(pages).toHaveLength(1);
    expect(pages[0].q).toEqual({ tab: 'all', sort: 'edited', after: null });
    expect(counts).toHaveLength(1);
    // The cards on screen stay until the new ones arrive.
    expect(store.get().items).toEqual(PAGE.items);
  });

  it('a first page the server could not read is loaded by the browser; the server counts are kept', async () => {
    const { api, pages } = fakeApi();
    const store = createProjectListStore(api, fakeTimers().timers, { page: null, counts: COUNTS });
    expect(store.get()).toMatchObject({ status: 'loading', items: [], counts: COUNTS, countsStatus: 'ready' });
    store.start();
    expect(pages).toHaveLength(1);
    expect(pages[0].q).toEqual({ tab: 'all', sort: 'edited', after: null });
    expect(api.fetchCounts).not.toHaveBeenCalled();
    pages[0].d.resolve(PAGE);
    await flush();
    expect(store.get()).toMatchObject({ status: 'ready', items: PAGE.items, next: 'cursor1' });
  });

  it('counts the server could not read are loaded by the browser; the server page is kept', () => {
    const { api, counts } = fakeApi();
    const store = createProjectListStore(api, fakeTimers().timers, { page: PAGE, counts: null });
    expect(store.get()).toMatchObject({ status: 'ready', counts: null, countsStatus: 'loading' });
    store.start();
    expect(counts).toHaveLength(1);
    expect(counts[0].args).toHaveLength(1);
    expect(api.fetchPage).not.toHaveBeenCalled();
  });

  it('without a server read the store loads both, as before', () => {
    const { api } = fakeApi();
    const store = createProjectListStore(api, fakeTimers().timers, null);
    expect(store.get()).toMatchObject({ status: 'loading', counts: null, countsStatus: 'loading' });
    store.start();
    expect(api.fetchPage).toHaveBeenCalledTimes(1);
    expect(api.fetchCounts).toHaveBeenCalledTimes(1);
  });
});
