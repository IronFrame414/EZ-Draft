// EZD-2080 (AC-EZD-2080-2 "Code that the editor does not need for its first paint is moved out of the editor route's
// first load (loaded on use ...)"; EZD-024 "browser error reporting, always on"): the page's error watcher. The SDK is
// asked for at the first uncaught error, unhandled rejection or input, never before; what the window reported in the
// meantime is handed to the SDK start in order; and the SDK start hands each on through the window handlers.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BrowserClient } from '@sentry/browser';
import { getClient } from '@sentry/core';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { startBrowserSentry } from './browser-client';
import { captureBrowserError } from './capture';
import {
  FIRST_INPUT_EVENTS,
  KEPT_ERRORS_MAX,
  startBrowserErrorReporting,
  type KeptError,
} from './browser-start';

type Listener = (event: Event) => void;

function fakeWindow() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    addEventListener: (type: string, fn: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Listener) => {
      listeners.get(type)?.delete(fn);
    },
    fire: (type: string, event: object = {}) => {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event as Event);
    },
    count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
}

function fakeSdk() {
  const starts: KeptError[][] = [];
  let resolve: () => void = () => {};
  let reject: () => void = () => {};
  const load = vi.fn(
    () =>
      new Promise<{ startBrowserSentry(kept?: readonly KeptError[]): void }>((res, rej) => {
        resolve = () => res({ startBrowserSentry: (kept = []) => void starts.push([...kept]) });
        reject = () => rej(new Error('chunk failed'));
      }),
  );
  return { load, starts, arrive: () => resolve(), fail: () => reject() };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const win = (w: ReturnType<typeof fakeWindow>) => w as unknown as Window;

describe('EZD-2080 browser error watcher', () => {
  it('EZD-2080 S1 with no error and no input the SDK is never asked for', async () => {
    const w = fakeWindow();
    const sdk = fakeSdk();
    startBrowserErrorReporting(win(w), sdk.load);
    await settle();
    expect(sdk.load).toHaveBeenCalledTimes(0);
  });

  for (const type of FIRST_INPUT_EVENTS) {
    it(`EZD-2080 S2 the first ${type} asks for the SDK once and starts it with nothing kept`, async () => {
      const w = fakeWindow();
      const sdk = fakeSdk();
      startBrowserErrorReporting(win(w), sdk.load);
      w.fire(type);
      w.fire(type);
      expect(sdk.load).toHaveBeenCalledTimes(1);
      sdk.arrive();
      await settle();
      expect(sdk.starts).toEqual([[]]);
      expect(w.count()).toBe(0);
    });
  }

  it('EZD-2080 S3 errors and rejections before the SDK arrives are handed over in order, and the watcher stops', async () => {
    const w = fakeWindow();
    const sdk = fakeSdk();
    startBrowserErrorReporting(win(w), sdk.load);
    const first = { message: 'first' };
    const second = { reason: 'second' };
    const third = { message: 'third' };
    w.fire('error', first);
    expect(sdk.load).toHaveBeenCalledTimes(1);
    w.fire('unhandledrejection', second);
    // Still downloading: this one is kept too.
    w.fire('error', third);
    expect(sdk.load).toHaveBeenCalledTimes(1);
    sdk.arrive();
    await settle();
    expect(sdk.starts).toEqual([
      [
        { kind: 'error', event: first },
        { kind: 'rejection', event: second },
        { kind: 'error', event: third },
      ],
    ]);
    // The SDK's own handlers take over: the watcher keeps and starts nothing more.
    expect(w.count()).toBe(0);
    w.fire('error', { message: 'later' });
    await settle();
    expect(sdk.starts).toHaveLength(1);
  });

  it('EZD-2080 S4 a failed download is asked for again at the next error, with everything kept', async () => {
    const w = fakeWindow();
    const sdk = fakeSdk();
    startBrowserErrorReporting(win(w), sdk.load);
    const first = { message: 'first' };
    const second = { message: 'second' };
    w.fire('error', first);
    sdk.fail();
    await settle();
    expect(sdk.starts).toEqual([]);
    w.fire('error', second);
    expect(sdk.load).toHaveBeenCalledTimes(2);
    sdk.arrive();
    await settle();
    expect(sdk.starts).toEqual([
      [
        { kind: 'error', event: first },
        { kind: 'error', event: second },
      ],
    ]);
  });

  it('EZD-2080 S5 at most KEPT_ERRORS_MAX errors are kept', async () => {
    expect(KEPT_ERRORS_MAX).toBe(20);
    const w = fakeWindow();
    const sdk = fakeSdk();
    startBrowserErrorReporting(win(w), sdk.load);
    for (let i = 0; i < 25; i++) w.fire('error', { message: `e${i}` });
    sdk.arrive();
    await settle();
    expect(sdk.starts[0]).toHaveLength(20);
    expect((sdk.starts[0]![19]!.event as ErrorEvent).message).toBe('e19');
  });

  it('EZD-2080 S6 the watcher and the page start import nothing of the SDK statically', () => {
    const read = (file: string) => readFileSync(path.join(__dirname, file), 'utf8');
    const statics = (text: string) =>
      [...text.matchAll(/^import\s[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1]);
    expect(statics(read('browser-start.ts'))).toEqual([]);
    expect(statics(read('../../instrumentation-client.ts'))).toEqual(['./lib/errors/browser-start']);
  });
});

describe('EZD-2080 SDK start with kept errors', () => {
  afterAll(async () => {
    await getClient()?.close(0);
  });

  it('EZD-2080 S8 a handled error reported before anything else starts the client, and a second start keeps it', () => {
    captureBrowserError(new Error('handled first'), 'test.location');
    const client = getClient();
    expect(client).toBeInstanceOf(BrowserClient);
    startBrowserSentry();
    expect(getClient()).toBe(client);
  });

  it('EZD-2080 S7 each kept error goes through window.onerror and each rejection through window.onunhandledrejection', () => {
    const calls: unknown[][] = [];
    const w = {
      onerror: (...args: unknown[]) => void calls.push(['error', ...args]),
      onunhandledrejection: (event: unknown) => void calls.push(['rejection', event]),
    };
    const error = new Error('boom');
    const errorEvent = { message: 'Uncaught Error: boom', filename: '/a.js', lineno: 3, colno: 7, error };
    const rejection = { reason: new Error('later') };
    startBrowserSentry(
      [
        { kind: 'error', event: errorEvent as unknown as ErrorEvent },
        { kind: 'rejection', event: rejection as unknown as PromiseRejectionEvent },
      ],
      w,
    );
    expect(calls).toEqual([
      ['error', 'Uncaught Error: boom', '/a.js', 3, 7, error],
      ['rejection', rejection],
    ]);
  });
});
