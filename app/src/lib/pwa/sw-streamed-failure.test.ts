// EZD-2158 (review finding; S17 States "Offline: fully usable after first load"; AC-EZD-2002-1): behind a loading
// screen a page is streamed, so a read that fails after the answer has started is HTTP 200 with the failure in the
// body. The worker must treat that as it treats a 5xx: the stored copy answers and is kept (answerFieldPage), and it
// is never stored as the offline copy (warmPageCopy). Expected values: AC-EZD-2002-1 ("answers with a 5xx, the
// stored copy is shown"), its 4 seconds, and React's own streamed output for a failed part (rendered here with
// react-dom/server, so a React upgrade that changes the mark fails this file).
import { PassThrough } from 'node:stream';
import { createElement, Suspense, type ReactNode } from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILD_HEADER,
  PROJECT_CACHE,
  SHELL_CACHE,
  WORKER_FUNCTIONS,
  answerFieldPage,
  streamedFailure,
  warmPageCopy,
} from './sw-rules.mjs';

const ORIGIN = 'https://ezdraft.example.com';
const P = '00000000-0000-4000-8000-00000000000a';
const FIELD = `${ORIGIN}/projects/${P}/field`;
const BUILD = 1763600000;

// What React streams for a page whose content is behind a loading screen (a Suspense boundary). `digest` is what
// the server's error handler answers for the thrown error, as Next's does.
function streamed(page: () => ReactNode, digest = 'x'): Promise<string> {
  let resolveRead!: (value: unknown) => void;
  const read = new Promise((r) => (resolveRead = r));
  let done = false;
  function Page(): ReactNode {
    if (!done) throw read.then(() => (done = true));
    return page();
  }
  return new Promise((resolve, reject) => {
    const out = new PassThrough();
    let html = '';
    out.on('data', (c: Buffer) => (html += c.toString('utf8')));
    out.on('end', () => resolve(html));
    const { pipe } = renderToPipeableStream(
      createElement(
        'main',
        null,
        createElement(Suspense, { fallback: createElement('p', null, 'loading') }, createElement(Page)),
      ),
      {
        onShellReady() {
          // The loading screen goes out first, the read answers after it: the streamed case.
          pipe(out);
          setTimeout(() => resolveRead(null), 0);
        },
        onShellError: reject,
        onError: () => digest,
      },
    );
  });
}

const failingPage = (): ReactNode => {
  throw new Error('the project read failed');
};
const wholePage = (): ReactNode => createElement('section', null, 'the field pack');

type Store = Map<string, Map<string, Response>>;
function stubCaches(stores: Store) {
  const open = async (name: string) => {
    const m = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, m);
    return {
      match: async (u: string) => m.get(u)?.clone(),
      put: async (u: string, r: Response) => void m.set(u, r),
    };
  };
  vi.stubGlobal('caches', { open });
}

const basic = (text: string, status = 200) => {
  const r = new Response(text, { status, headers: { [BUILD_HEADER]: String(BUILD) } });
  Object.defineProperty(r, 'type', { value: 'basic' });
  return r;
};

function event() {
  const waits: Promise<unknown>[] = [];
  return { waits, waitUntil: (p: Promise<unknown>) => void waits.push(p) };
}
const call = (href: string, ev = event()) =>
  answerFieldPage({ event: ev, request: new Request(href), url: new URL(href) });

beforeEach(() => vi.stubGlobal('location', { origin: ORIGIN }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('EZD-2158 streamedFailure', () => {
  it('a streamed page whose read failed carries the mark; a whole one does not', async () => {
    const failed = await streamed(failingPage);
    expect(failed).toContain('loading');
    expect(failed).not.toContain('the field pack');
    expect(streamedFailure(failed)).toBe(true);
    const whole = await streamed(wholePage);
    expect(whole).toContain('the field pack');
    expect(streamedFailure(whole)).toBe(false);
  });

  it('a streamed "not found" or redirect is a failure too', async () => {
    expect(streamedFailure(await streamed(failingPage, 'NEXT_HTTP_ERROR_FALLBACK;404'))).toBe(true);
    expect(streamedFailure(await streamed(failingPage, 'NEXT_REDIRECT;replace;/sign-in;307;'))).toBe(true);
  });

  it('both forms React writes are read: the template and the script call', () => {
    expect(streamedFailure('<!--$!--><template data-dgst="123"></template>loading<!--/$-->')).toBe(true);
    expect(streamedFailure('<script>$RX("B:0","123")</script>')).toBe(true);
    expect(streamedFailure('<script>$RX("B:0")</script>')).toBe(true);
  });

  it('a part that is only drawn in the browser is no failure', async () => {
    const page = await streamed(failingPage, 'BAILOUT_TO_CLIENT_SIDE_RENDERING');
    expect(page).toContain('BAILOUT_TO_CLIENT_SIDE_RENDERING');
    expect(streamedFailure(page)).toBe(false);
    expect(streamedFailure('<template data-dgst="BAILOUT_TO_CLIENT_SIDE_RENDERING"></template>')).toBe(false);
  });

  it('the worker gets the function (the build copies WORKER_FUNCTIONS into public/sw.js)', () => {
    expect(WORKER_FUNCTIONS).toContain(streamedFailure);
  });
});

describe('EZD-2158 field page online: a streamed failure', () => {
  it('HTTP 200 with a streamed error: the stored copy answers and is kept', async () => {
    const failed = await streamed(failingPage);
    const stores: Store = new Map([[PROJECT_CACHE, new Map([[FIELD, basic('stored page')]])]]);
    stubCaches(stores);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => basic(failed)),
    );
    const ev = event();
    const res = await call(FIELD, ev);
    expect(await res.text()).toBe('stored page');
    await Promise.all(ev.waits);
    expect(await stores.get(PROJECT_CACHE)?.get(FIELD)?.clone().text()).toBe('stored page');
  });

  it('with no stored copy the streamed error is passed on and nothing is stored', async () => {
    const failed = await streamed(failingPage);
    const stores: Store = new Map();
    stubCaches(stores);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => basic(failed)),
    );
    const ev = event();
    expect(await (await call(FIELD, ev)).text()).toBe(failed);
    await Promise.all(ev.waits);
    expect(stores.get(PROJECT_CACHE)?.has(FIELD) ?? false).toBe(false);
  });

  it('a whole streamed page is the answer and replaces the stored copy', async () => {
    const whole = await streamed(wholePage);
    const stores: Store = new Map([[PROJECT_CACHE, new Map([[FIELD, basic('stored page')]])]]);
    stubCaches(stores);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => basic(whole)),
    );
    const ev = event();
    expect(await (await call(FIELD, ev)).text()).toBe(whole);
    await Promise.all(ev.waits);
    expect(await stores.get(PROJECT_CACHE)?.get(FIELD)?.clone().text()).toBe(whole);
  });

  it('the 4 seconds cover the body: headers at once but a body still arriving, the stored copy answers', async () => {
    vi.useFakeTimers();
    const stores: Store = new Map([[PROJECT_CACHE, new Map([[FIELD, basic('stored page')]])]]);
    stubCaches(stores);
    let send!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (send = c) });
    const slow = new Response(body, { status: 200 });
    Object.defineProperty(slow, 'type', { value: 'basic' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => slow),
    );
    const ev = event();
    let answered: Response | undefined;
    void call(FIELD, ev).then((r) => (answered = r));
    await vi.advanceTimersByTimeAsync(3999);
    expect(answered).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(await answered?.text()).toBe('stored page');
    // The rest of the body lands later, whole: it replaces the stored copy behind the page.
    send.enqueue(new TextEncoder().encode('<main>the field pack</main>'));
    send.close();
    await Promise.all(ev.waits);
    expect(await stores.get(PROJECT_CACHE)?.get(FIELD)?.clone().text()).toBe(
      '<main>the field pack</main>',
    );
  });
});

describe('EZD-2158 warmPageCopy: a streamed failure is never the offline copy', () => {
  it('a streamed error on a project page or a shell page is not stored; a whole page is', async () => {
    const failed = await streamed(failingPage);
    const whole = await streamed(wholePage);
    const stores: Store = new Map();
    stubCaches(stores);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => basic(failed)),
    );
    expect(await warmPageCopy(`${ORIGIN}/projects/${P}`, BUILD)).toBe(false);
    expect(await warmPageCopy(FIELD, BUILD)).toBe(false);
    expect(await warmPageCopy(`${ORIGIN}/`, BUILD)).toBe(false);
    expect(stores.get(PROJECT_CACHE)?.size ?? 0).toBe(0);
    expect(stores.get(SHELL_CACHE)?.size ?? 0).toBe(0);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => basic(whole)),
    );
    expect(await warmPageCopy(`${ORIGIN}/projects/${P}`, BUILD)).toBe(true);
    expect(await stores.get(PROJECT_CACHE)?.get(`${ORIGIN}/projects/${P}`)?.clone().text()).toBe(whole);
  });

  it('a stored copy from an older build is kept when the new answer is a streamed error', async () => {
    const failed = await streamed(failingPage);
    const old = new Response('older page', { headers: { [BUILD_HEADER]: String(BUILD - 1) } });
    const stores: Store = new Map([[PROJECT_CACHE, new Map([[FIELD, old]])]]);
    stubCaches(stores);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => basic(failed)),
    );
    expect(await warmPageCopy(FIELD, BUILD)).toBe(false);
    expect(await stores.get(PROJECT_CACHE)?.get(FIELD)?.clone().text()).toBe('older page');
  });
});
