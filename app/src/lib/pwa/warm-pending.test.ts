// EZD-2144 (S17 States "Offline: fully usable after first load"; S17 Offline status icon "Green offline_pin = pack
// cached; spinner while caching"): the page counts as still being stored from its warm message until the worker's
// "done" answer to it, and files that load meanwhile are named after that answer. The offline icon reads the flag
// (OfflineStatusIcon: no green pin while it is set; the browser tests of S17's offline rows cover the icon).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WARM_MESSAGE } from './sw-constants.mjs';
import { startWarm } from './warm-message';
import { onWarmPending, setWarmPending, warmPending } from './warm-pending';

const ORIGIN = 'https://ezdraft.example.com';
const P = '00000000-0000-4000-8000-00000000000a';
const PAGE = `${ORIGIN}/projects/${P}/field`;
const entry = (name: string) => ({ name, initiatorType: 'script' }) as unknown as PerformanceEntry;
const chunk = (name: string) => `${ORIGIN}/_next/static/chunks/${name}`;

type Listener = (e: MessageEvent) => void;
// A page with a worker container that hears answers, and a resource observer the test drives.
function stubPage(pathname = `/projects/${P}/field`) {
  const heard = new Set<Listener>();
  let loaded: (list: { getEntries(): PerformanceEntry[] }) => void = () => {};
  vi.stubGlobal('window', { location: { href: `${ORIGIN}${pathname}`, pathname } });
  vi.stubGlobal('performance', { getEntriesByType: () => [entry(chunk('page.js'))] });
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      constructor(cb: typeof loaded) {
        loaded = cb;
      }
      observe() {}
    },
  );
  vi.stubGlobal('navigator', {
    storage: { persisted: async () => true },
    serviceWorker: {
      addEventListener: (_: string, l: Listener) => heard.add(l),
      removeEventListener: (_: string, l: Listener) => heard.delete(l),
    },
  });
  return {
    answer: (data: unknown) => {
      for (const l of [...heard]) l({ data } as MessageEvent);
    },
    load: (...names: string[]) => loaded({ getEntries: () => names.map((n) => entry(chunk(n))) }),
    listeners: () => heard.size,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  setWarmPending(false);
});

describe('EZD-2144 the page is not "saved for offline use" while the worker is still storing it', () => {
  it('the flag tells its watchers when it changes, and only then', () => {
    const told = vi.fn();
    const stop = onWarmPending(told);
    setWarmPending(true);
    setWarmPending(true);
    expect(warmPending()).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    setWarmPending(false);
    expect(told).toHaveBeenCalledTimes(2);
    stop();
    setWarmPending(true);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('pending from the page message until the worker’s done answer; other messages do not end it', async () => {
    const page = stubPage();
    const postMessage = vi.fn();
    await startWarm(Promise.resolve({ active: { postMessage } }));
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage.mock.calls[0][0]).toMatchObject({ type: WARM_MESSAGE, page: PAGE, files: [chunk('page.js')] });
    expect(warmPending()).toBe(true);
    page.answer({ type: 'other', done: true });
    page.answer({ type: WARM_MESSAGE });
    expect(warmPending()).toBe(true);
    page.answer({ type: WARM_MESSAGE, done: true });
    expect(warmPending()).toBe(false);
    expect(page.listeners()).toBe(0);
  });

  it('files that load while pending are named in one message after the answer; later files at once', async () => {
    const page = stubPage();
    const postMessage = vi.fn();
    await startWarm(Promise.resolve({ active: { postMessage } }));
    page.load('a.js');
    page.load('b.js');
    expect(postMessage).toHaveBeenCalledTimes(1);
    page.answer({ type: WARM_MESSAGE, done: true });
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage.mock.calls[1][0]).toMatchObject({ page: null, files: [chunk('a.js'), chunk('b.js')] });
    page.load('c.js');
    expect(postMessage).toHaveBeenCalledTimes(3);
    expect(postMessage.mock.calls[2][0]).toMatchObject({ page: null, files: [chunk('c.js')] });
    // That message's own answer changes nothing.
    page.answer({ type: WARM_MESSAGE, done: true });
    expect(warmPending()).toBe(false);
  });

  it('nothing to wait for: no worker, a page the device keeps no copy of, or no way to hear the answer', async () => {
    stubPage();
    setWarmPending(true);
    await startWarm(Promise.reject(new Error('no worker')));
    expect(warmPending()).toBe(false);

    stubPage('/sign-in');
    setWarmPending(true);
    const postMessage = vi.fn();
    await startWarm(Promise.resolve({ active: { postMessage } }));
    expect(postMessage).not.toHaveBeenCalled();
    expect(warmPending()).toBe(false);

    stubPage();
    vi.stubGlobal('navigator', { storage: { persisted: async () => true } });
    setWarmPending(true);
    await startWarm(Promise.resolve({ active: { postMessage } }));
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(warmPending()).toBe(false);
  });
});
