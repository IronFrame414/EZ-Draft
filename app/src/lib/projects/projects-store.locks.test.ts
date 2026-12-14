// EZD-2148 (Q-0934; AC-EZD-2148-2): the Projects list store reads the lock holders of the cards on screen again
// and sets each card's lockHolder without reloading the page; connectLockEvents does so on the user channel's
// project_lock.changed and each reconnect (not the first join, AC-EZD-117a-2), with the Realtime hub loaded only once the page is ready (Q-0814 rule 11).
// Fake api and fake hub.
import { describe, expect, it, vi } from 'vitest';
import type { ProjectCounts, ProjectLockHolder, ProjectSummary } from './projects';
import type { RealtimeHub } from '../realtime/hub';
import { connectLockEvents, createProjectListStore, type ProjectListApi } from './projects-store';

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const item = (id: string, lockHolder?: ProjectLockHolder | null): ProjectSummary => ({
  id,
  name: id,
  clientName: null,
  address: `${id} Lock St`,
  status: 'draft',
  openItems: 0,
  hasThumbnail: false,
  ...(lockHolder === undefined ? {} : { lockHolder }),
});
const COUNTS = { all: 2 } as ProjectCounts;
const DANA: ProjectLockHolder = { name: 'Dana Reyes', initials: 'DR' };

function setup(items: ProjectSummary[], holders: () => Promise<Record<string, ProjectLockHolder>>) {
  const fetchLockHolders = vi.fn<NonNullable<ProjectListApi['fetchLockHolders']>>(() => holders());
  const fetchPage = vi.fn(async () => ({ items: [...items], next: null }));
  const api: ProjectListApi = { fetchPage, fetchCounts: async () => COUNTS, fetchLockHolders };
  return { store: createProjectListStore(api), fetchLockHolders, fetchPage };
}

describe('EZD-2148 refreshLocks', () => {
  it('AC-EZD-2148-2: a taken lock adds the initials and a released one removes them, without a page reload', async () => {
    let answer: Record<string, ProjectLockHolder> = { b: DANA };
    const { store, fetchLockHolders, fetchPage } = setup(
      [item('a', { name: 'Old', initials: 'O' }), item('b')],
      async () => answer,
    );
    store.start();
    await flush();
    store.refreshLocks();
    await flush();
    expect(fetchLockHolders).toHaveBeenCalledTimes(1);
    expect(fetchLockHolders.mock.calls[0][0]).toEqual(['a', 'b']);
    expect(store.get().items.map((i) => i.lockHolder ?? null)).toEqual([null, DANA]);
    answer = {};
    store.refreshLocks();
    await flush();
    expect(store.get().items.map((i) => i.lockHolder ?? null)).toEqual([null, null]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('an unchanged answer keeps the same items (no re-render); a failed read changes nothing', async () => {
    let fail = false;
    const { store } = setup([item('a', DANA)], async () => {
      if (fail) throw new Error('down');
      return { a: { ...DANA } };
    });
    store.start();
    await flush();
    const before = store.get().items;
    store.refreshLocks();
    await flush();
    expect(store.get().items).toBe(before);
    fail = true;
    store.refreshLocks();
    await flush();
    expect(store.get().items).toBe(before);
  });

  it('an answer that comes back after the cards changed is dropped; nothing is read before the page is ready', async () => {
    let resolve: (v: Record<string, ProjectLockHolder>) => void = () => {};
    const { store, fetchLockHolders } = setup([item('a')], () => new Promise((r) => (resolve = r)));
    store.refreshLocks();
    expect(fetchLockHolders).not.toHaveBeenCalled();
    store.start();
    await flush();
    store.refreshLocks();
    store.setTab('draft');
    await flush();
    resolve({ a: DANA });
    await flush();
    expect(store.get().items.map((i) => i.lockHolder ?? null)).toEqual([null]);
  });

  it('more than 500 cards are read in requests of at most 500 ids', async () => {
    const many = Array.from({ length: 501 }, (_, i) => item(`p${i}`));
    const { store, fetchLockHolders } = setup(many, async () => ({ p500: DANA }));
    store.start();
    await flush();
    store.refreshLocks();
    await flush();
    expect(fetchLockHolders.mock.calls.map((c) => c[0].length)).toEqual([500, 1]);
    expect(store.get().items[500].lockHolder).toEqual(DANA);
  });
});

type Handler = () => void;
function fakeHub() {
  const events = new Map<string, Set<Handler>>();
  const resyncs = new Set<Handler>();
  let released = 0;
  const handle = {
    on: (event: string, cb: Handler) => {
      if (!events.has(event)) events.set(event, new Set());
      events.get(event)!.add(cb);
      return () => events.get(event)!.delete(cb);
    },
    onResync: (cb: Handler) => {
      resyncs.add(cb);
      return () => resyncs.delete(cb);
    },
    release: () => {
      released++;
    },
  };
  const hub = { user: vi.fn(() => handle) } as unknown as Pick<RealtimeHub, 'user'>;
  return {
    hub,
    emit: (event: string) => events.get(event)?.forEach((cb) => cb()),
    resync: () => resyncs.forEach((cb) => cb()),
    listeners: () => [...events.values()].reduce((n, s) => n + s.size, 0) + resyncs.size,
    released: () => released,
  };
}

describe('EZD-2148 connectLockEvents', () => {
  it('AC-EZD-2148-2: after the page is ready, project_lock.changed and each reconnect read the lock holders again; the first join reads nothing', async () => {
    const store = { refreshLocks: vi.fn() };
    const f = fakeHub();
    let scheduled: (() => void) | null = null;
    const loadHub = vi.fn(async () => f.hub);
    const stop = connectLockEvents(store, {
      loadHub,
      schedule: (run) => ((scheduled = run), () => {}),
    });
    // Nothing is downloaded before the page is ready (Q-0814 rule 11).
    expect(loadHub).not.toHaveBeenCalled();
    scheduled!();
    await flush();
    // The first join's resync: the cards were just loaded, no extra request (AC-EZD-117a-2).
    f.resync();
    expect(store.refreshLocks).not.toHaveBeenCalled();
    f.resync();
    expect(store.refreshLocks).toHaveBeenCalledTimes(1);
    f.emit('project_lock.changed');
    expect(store.refreshLocks).toHaveBeenCalledTimes(2);
    f.emit('notification.created');
    expect(store.refreshLocks).toHaveBeenCalledTimes(2);
    stop();
    expect(f.listeners()).toBe(0);
    expect(f.released()).toBe(1);
  });

  it('stopped before the page is ready: nothing is loaded; a failed download changes nothing', async () => {
    const store = { refreshLocks: vi.fn() };
    let cancelled = false;
    const loadHub = vi.fn(async () => fakeHub().hub);
    connectLockEvents(store, { loadHub, schedule: () => () => (cancelled = true) })();
    expect(cancelled).toBe(true);
    expect(loadHub).not.toHaveBeenCalled();

    let run: (() => void) | null = null;
    const failing = vi.fn(async () => {
      throw new Error('offline');
    });
    connectLockEvents(store, { loadHub: failing, schedule: (r) => ((run = r), () => {}) });
    run!();
    await flush();
    expect(store.refreshLocks).not.toHaveBeenCalled();
  });

  it('stopped while the hub downloads: the channel is never joined', async () => {
    const store = { refreshLocks: vi.fn() };
    const f = fakeHub();
    let run: (() => void) | null = null;
    const stop = connectLockEvents(store, {
      loadHub: async () => f.hub,
      schedule: (r) => ((run = r), () => {}),
    });
    run!();
    stop();
    await flush();
    expect(f.hub.user).not.toHaveBeenCalled();
  });
});
