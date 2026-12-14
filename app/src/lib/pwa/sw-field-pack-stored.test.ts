// EZD-2091 (AC-EZD-2091-2; S17 States "Offline: fully usable after first load"; S17 Offline status icon "Green
// offline_pin = pack cached; spinner while caching"; audit flaky-tests 2026-12-11 A4 and A10): the worker's answer to
// the field pack page's load says whether everything the pack needs with no signal is stored: the page copy, the
// files the page named and every tap-loaded part (each tab, the Photo tab's part included, and each sheet). The page
// counts as still being stored until that answer is true (warm-message.ts), and the offline icon reads "cached" only
// then (OfflineStatusIcon.tsx: offlineIcon with `page && !warming`). Run against stubbed caches, fetch and location.
// AC-EZD-2091-4 (the gate passes): the gate's unit step (scripts/check.mjs) runs this file, and its e2e stage runs
// the browser tests that failed on a missing part (field-pack-photo.spec.ts AC-EZD-1410-1 and the S17 Offline and
// Revision conflict rows of screen-states-phone-client/field-pack.ts).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { offlineIcon } from './offline-icon';
import {
  PROJECT_CACHE,
  STATIC_CACHE,
  WARM_MESSAGE,
  WORKER_FUNCTIONS,
  fieldPackStored,
  onWarmMessage,
  replyWarmed,
} from './sw-rules.mjs';
import { startWarm } from './warm-message';
import { setWarmPending, warmPending } from './warm-pending';

const here = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'https://ezdraft.example.com';
const P = '00000000-0000-4000-8000-00000000000a';
const PAGE = `${ORIGIN}/projects/${P}/field`;
const chunk = (name: string) => `${ORIGIN}/_next/static/chunks/${name}`;

// The site's files: the page script names the Tasks tab's part and the Photo tab's part; the Photo part names the
// sheet a photo pin opens.
const SITE: Record<string, string> = {
  [PAGE]: '<html lang="en"></html>',
  [chunk('page.js')]:
    '1,s=>{s.v(t=>Promise.all(["static/chunks/tasks.js","static/chunks/photo.css","static/chunks/photo.js"].map(t=>s.l(t))).then(()=>t(2)))}',
  [chunk('page.css')]: '.page{}',
  [chunk('tasks.js')]: 'let tasks=1;',
  [chunk('photo.js')]: '3,s=>{s.v(t=>Promise.all(["static/chunks/pin-sheet.js"].map(t=>s.l(t))).then(()=>t(4)))}',
  [chunk('photo.css')]: '.photo{}',
  [chunk('pin-sheet.js')]: 'let sheet=1;',
};
const FILES = [chunk('page.js'), chunk('page.css')];
const PARTS = [chunk('tasks.js'), chunk('photo.js'), chunk('photo.css'), chunk('pin-sheet.js')];

type Store = Map<string, Map<string, Response>>;
function stubCaches(stores: Store) {
  const open = async (name: string) => {
    const m = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, m);
    const key = (r: Request | string) => (typeof r === 'string' ? r : r.url);
    return {
      match: async (r: Request | string) => m.get(key(r))?.clone(),
      put: async (r: Request | string, res: Response) => void m.set(key(r), res),
      keys: async () => [...m.keys()].map((u) => new Request(u)),
      delete: async (r: Request | string) => m.delete(key(r)),
    };
  };
  vi.stubGlobal('caches', { open, has: async (n: string) => stores.has(n) });
}
const basic = (body: string) => {
  const r = new Response(body);
  Object.defineProperty(r, 'type', { value: 'basic' });
  return r;
};

let stores: Store;
// Addresses that fail as with no signal.
let down: Set<string>;
let fetched: string[];
beforeEach(() => {
  stores = new Map();
  down = new Set();
  fetched = [];
  stubCaches(stores);
  vi.stubGlobal('location', { origin: ORIGIN });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string) => {
      fetched.push(u);
      if (down.has(u)) throw new TypeError('Failed to fetch');
      const body = SITE[u];
      return body === undefined ? new Response('', { status: 404 }) : basic(body);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  setWarmPending(false);
});

const message = { type: WARM_MESSAGE, build: 1, page: PAGE, files: FILES, openProject: P };
// Everything stored, as after a whole first load.
function storeAll() {
  stores.set(PROJECT_CACHE, new Map([[PAGE, basic(SITE[PAGE] as string)]]));
  stores.set(STATIC_CACHE, new Map([...FILES, ...PARTS].map((u) => [u, basic(SITE[u] as string)])));
}

describe('EZD-2091 the worker says whether the field pack can open with no signal', () => {
  it('true when the page, the files it named and every tap-loaded part are stored; it makes no request', async () => {
    storeAll();
    expect(await fieldPackStored(PAGE, FILES)).toBe(true);
    expect(fetched).toEqual([]);
  });

  it.each([
    ['the Tasks tab’s part', chunk('tasks.js')],
    ['the Photo tab’s part', chunk('photo.js')],
    ['the Photo tab’s styles', chunk('photo.css')],
    ['the photo pin sheet, named by the Photo part', chunk('pin-sheet.js')],
    ['a file the page named', chunk('page.css')],
    ['the page’s own script', chunk('page.js')],
  ])('false with %s removed from the stored copy', async (_what, gone) => {
    storeAll();
    stores.get(STATIC_CACHE)!.delete(gone);
    expect(await fieldPackStored(PAGE, FILES)).toBe(false);
  });

  it('false with the page copy removed', async () => {
    storeAll();
    stores.get(PROJECT_CACHE)!.delete(PAGE);
    expect(await fieldPackStored(PAGE, FILES)).toBe(false);
  });

  it('is copied into the worker', () => {
    expect(WORKER_FUNCTIONS).toContain(fieldPackStored);
    const src = readFileSync(path.join(here, '..', '..', '..', 'public', 'sw.js'), 'utf8');
    expect(src).toContain('async function fieldPackStored(');
    expect(src).toContain('onWarmMessage(event.data).then((ready) => replyWarmed(event.source, ready))');
  });
});

describe('EZD-2091 the warm answer for the field pack page', () => {
  it('a whole first load stores every part and answers true', async () => {
    expect(await onWarmMessage(message)).toBe(true);
    expect([...stores.get(STATIC_CACHE)!.keys()].sort()).toEqual([...FILES, ...PARTS].sort());
  });

  // Audit A4 and A10: the signal dropped while the worker was storing the parts; the old answer was a bare "done".
  it.each([
    ['Photo', chunk('photo.js')],
    ['Tasks', chunk('tasks.js')],
  ])('answers false when the %s tab’s part could not be downloaded', async (_tab, part) => {
    down.add(part);
    expect(await onWarmMessage(message)).toBe(false);
  });

  it('a message that names no page, and a page that is not the field pack, answer nothing', async () => {
    expect(await onWarmMessage({ ...message, page: null })).toBeUndefined();
    expect(await onWarmMessage({ ...message, page: `${ORIGIN}/projects/${P}` })).toBeUndefined();
    expect(await onWarmMessage({ ...message, page: `${ORIGIN}/` })).toBeUndefined();
  });

  it('the reply carries the answer when there is one', () => {
    const source = { postMessage: vi.fn() };
    replyWarmed(source, false);
    replyWarmed(source, true);
    replyWarmed(source, undefined);
    expect(source.postMessage.mock.calls.map((c) => c[0])).toEqual([
      { type: WARM_MESSAGE, done: true, ready: false },
      { type: WARM_MESSAGE, done: true, ready: true },
      { type: WARM_MESSAGE, done: true },
    ]);
  });
});

type Listener = (e: MessageEvent) => void;
// The field pack page with a worker that runs the real warm work and answers as the generated worker does.
function stubPage() {
  const heard = new Set<Listener>();
  const onWindow = new Map<string, () => void>();
  vi.stubGlobal('window', {
    location: { href: PAGE, pathname: `/projects/${P}/field` },
    addEventListener: (type: string, l: () => void) => onWindow.set(type, l),
    removeEventListener: (type: string) => onWindow.delete(type),
  });
  vi.stubGlobal('performance', {
    getEntriesByType: () => FILES.map((name) => ({ name, initiatorType: 'script' })),
  });
  vi.stubGlobal(
    'PerformanceObserver',
    class {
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
  const work: Promise<void>[] = [];
  const source = {
    postMessage: (data: unknown) => {
      for (const l of [...heard]) l({ data } as MessageEvent);
    },
  };
  const postMessage = vi.fn((data: unknown) => {
    work.push(onWarmMessage(data).then((ready: boolean | undefined) => replyWarmed(source, ready)));
  });
  return {
    postMessage,
    settle: async () => {
      while (work.length > 0) await work.shift();
    },
    backOnline: () => onWindow.get('online')?.(),
    waitsForOnline: () => onWindow.has('online'),
  };
}
// The icon's look for a stored pack whose page copy is stored (OfflineStatusIcon.tsx: `page && !warming`).
const icon = (online: boolean) =>
  offlineIcon({ online, model: 'stored', page: !warmPending(), queued: 0 });

// AC-EZD-2091-3: the browser tests go offline when the icon reads "cached" (field-pack-photo.spec.ts AC-EZD-1410-1;
// openCached of the S17 Offline and Revision conflict rows). These show that moment now comes only after the worker
// has checked the stored copy, so a slow device (the 4x CPU slowdown) only delays it. The 10-in-a-row local runs of
// the unchanged specs are in the last describe below.
describe('EZD-2091 the offline icon reads "cached" only when every part is stored', () => {
  it('a whole first load: cached after the worker’s answer, not before', async () => {
    const page = stubPage();
    await startWarm(Promise.resolve({ active: { postMessage: page.postMessage } }));
    expect(icon(true)).toEqual({ kind: 'caching' });
    await page.settle();
    expect(warmPending()).toBe(false);
    expect(icon(true)).toEqual({ kind: 'cached' });
    expect(page.waitsForOnline()).toBe(false);
  });

  it('with the Photo tab’s part not in the stored copy the icon does not read cached, online or offline', async () => {
    const page = stubPage();
    down.add(chunk('photo.js'));
    await startWarm(Promise.resolve({ active: { postMessage: page.postMessage } }));
    await page.settle();
    expect(stores.get(STATIC_CACHE)!.has(chunk('photo.js'))).toBe(false);
    expect(warmPending()).toBe(true);
    expect(icon(true)).toEqual({ kind: 'caching' });
    expect(icon(false)).toBeNull();
  });

  it('when the network comes back the page is named again, the part is stored and the icon reads cached', async () => {
    const page = stubPage();
    down.add(chunk('tasks.js'));
    await startWarm(Promise.resolve({ active: { postMessage: page.postMessage } }));
    await page.settle();
    expect(icon(true)).toEqual({ kind: 'caching' });
    expect(page.postMessage).toHaveBeenCalledTimes(1);

    down.clear();
    page.backOnline();
    expect(page.postMessage).toHaveBeenCalledTimes(2);
    expect(page.postMessage.mock.calls[1]![0]).toMatchObject({ type: WARM_MESSAGE, page: PAGE, files: FILES });
    await page.settle();
    expect(stores.get(STATIC_CACHE)!.has(chunk('tasks.js'))).toBe(true);
    expect(icon(true)).toEqual({ kind: 'cached' });
    expect(page.waitsForOnline()).toBe(false);
  });
});

// What was found in the kept CI traces and what the local runs showed, written in the ticket's assumptions file.
describe('EZD-2091 the causes from the CI traces and the local runs are written down', () => {
  const rows = readFileSync(
    path.join(here, '..', '..', '..', '..', 'vault', 'build', 'assumptions', 'EZD-2091.md'),
    'utf8',
  )
    .split('\n')
    .filter((line) => line.startsWith('| EZD-2091 |'));

  it('AC-EZD-2091-1 the request that fails offline in the A4 runs is written with its runs and evidence', () => {
    const a4 = rows.find((row) => row.includes('AC-EZD-2091-1: which request fails offline in the A4 runs'));
    expect(a4).toBeDefined();
    for (const run of ['48791851916', '48551591317']) expect(a4, run).toContain(run);
    expect(a4).toContain('16u22coywfrip.js');
    expect(a4).toContain('net::ERR_INTERNET_DISCONNECTED');
  });

  it('AC-EZD-2091-1 the request that fails offline in the A10 runs is written with its runs and evidence', () => {
    const a10 = rows.find((row) => row.includes('AC-EZD-2091-1: which request fails offline in the A10 runs'));
    expect(a10).toBeDefined();
    for (const run of ['48801663082', '48815412264']) expect(a10, run).toContain(run);
    expect(a10).toContain('16u22coywfrip.js');
    expect(a10).toContain('no-response');
    // AC-EZD-2091-3 "if the trace shows the tasks were stored, the reason ... is found": the Tasks tab's code.
    expect(a10).toContain('The tasks themselves were stored');
  });

  it('AC-EZD-2091-3 the 10-in-a-row local runs of the unchanged specs are written with their results', () => {
    const runs = rows.find((row) => row.includes('AC-EZD-2091-3: how the 4x CPU slowdown is switched on'));
    expect(runs).toBeDefined();
    expect(runs).toContain('`--repeat-each 10`: 10 passed with the 4x slowdown');
    expect(runs).toContain('`--repeat-each 10`: 20 passed');
    expect(runs).toContain('No spec was changed');
  });
});
