// EZD-2138 (AC-EZD-2138-1, AC-EZD-2138-2; CLAUDE.md rule 11): a pointermove the browser makes itself at the
// viewport's corner (client 0, 0; headless Chromium on Linux at first layout) is not the person's first input, so it
// does not download the Sentry SDK. Every real input and every error still does.
import { describe, expect, it, vi } from 'vitest';
import { isBrowserMadeMove, startBrowserErrorReporting, type KeptError } from './browser-start';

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
      for (const fn of [...(listeners.get(type) ?? [])]) fn({ type, ...event } as Event);
    },
    count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
}

function fakeSdk() {
  const starts: KeptError[][] = [];
  const load = vi.fn(async () => ({
    startBrowserSentry: (kept: readonly KeptError[] = []) => void starts.push([...kept]),
  }));
  return { load, starts };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const win = (w: ReturnType<typeof fakeWindow>) => w as unknown as Window;
const ev = (type: string, init: object = {}) => ({ type, ...init }) as unknown as Event;

describe('EZD-2138 browser-made pointer move', () => {
  it('EZD-2138 M1 only a pointermove at client (0, 0) is browser-made', () => {
    expect(isBrowserMadeMove(ev('pointermove', { clientX: 0, clientY: 0 }))).toBe(true);
    expect(isBrowserMadeMove(ev('pointermove', { clientX: 1, clientY: 0 }))).toBe(false);
    expect(isBrowserMadeMove(ev('pointermove', { clientX: 0, clientY: 1 }))).toBe(false);
    expect(isBrowserMadeMove(ev('pointermove', { clientX: 320, clientY: 200 }))).toBe(false);
    expect(isBrowserMadeMove(ev('pointerdown', { clientX: 0, clientY: 0 }))).toBe(false);
    expect(isBrowserMadeMove(ev('touchstart'))).toBe(false);
    expect(isBrowserMadeMove(ev('keydown'))).toBe(false);
  });

  it('EZD-2138 M2 a pointermove at (0, 0) does not ask for the SDK, however often it comes', async () => {
    const w = fakeWindow();
    const sdk = fakeSdk();
    startBrowserErrorReporting(win(w), sdk.load);
    w.fire('pointermove', { clientX: 0, clientY: 0 });
    w.fire('pointermove', { clientX: 0, clientY: 0 });
    await settle();
    expect(sdk.load).toHaveBeenCalledTimes(0);
    expect(sdk.starts).toEqual([]);
  });

  it('EZD-2138 M3 after it, the first real pointermove asks for the SDK once and the watcher stops', async () => {
    const w = fakeWindow();
    const sdk = fakeSdk();
    startBrowserErrorReporting(win(w), sdk.load);
    w.fire('pointermove', { clientX: 0, clientY: 0 });
    w.fire('pointermove', { clientX: 12, clientY: 40 });
    w.fire('pointermove', { clientX: 13, clientY: 41 });
    expect(sdk.load).toHaveBeenCalledTimes(1);
    await settle();
    expect(sdk.starts).toEqual([[]]);
    expect(w.count()).toBe(0);
  });

  for (const type of ['pointerdown', 'keydown', 'touchstart']) {
    it(`EZD-2138 M4 after it, the first ${type} asks for the SDK, at (0, 0) too`, async () => {
      const w = fakeWindow();
      const sdk = fakeSdk();
      startBrowserErrorReporting(win(w), sdk.load);
      w.fire('pointermove', { clientX: 0, clientY: 0 });
      w.fire(type, { clientX: 0, clientY: 0 });
      expect(sdk.load).toHaveBeenCalledTimes(1);
      await settle();
      expect(sdk.starts).toEqual([[]]);
    });
  }

  it('EZD-2138 M5 after it, an error is still kept and handed to the SDK', async () => {
    const w = fakeWindow();
    const sdk = fakeSdk();
    startBrowserErrorReporting(win(w), sdk.load);
    w.fire('pointermove', { clientX: 0, clientY: 0 });
    w.fire('error', { message: 'boom' });
    expect(sdk.load).toHaveBeenCalledTimes(1);
    await settle();
    expect(sdk.starts).toHaveLength(1);
    expect(sdk.starts[0]).toHaveLength(1);
    expect(sdk.starts[0]![0]!.kind).toBe('error');
    expect((sdk.starts[0]![0]!.event as ErrorEvent).message).toBe('boom');
  });
});
