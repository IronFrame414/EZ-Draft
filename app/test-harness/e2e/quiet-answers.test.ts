// EZD-2200 Q1-Q4 (AC-EZD-2200-2): watchRequests with the harness's route answers. The events replay the money pages
// sweep's failure in CI run 50528589940 (W2, trace of the tab that opened /settings): the /settings document, its
// meta refresh to /settings/company, and the error report POST /api/monitoring that Playwright reported only after the
// new document had begun and never reported ended, although the route had fulfilled it with 200. A fake page and fake
// timers, so no browser starts.
import type { Frame, Page, Request } from '@playwright/test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PAGE_QUIET_TIMEOUT_MS, watchRequests, type QuietAnswers } from './quiet';

type Listener = (arg: Request | Frame) => void;

const MAIN = { name: 'main' } as unknown as Frame;

function fakePage() {
  const listeners = new Map<string, Set<Listener>>();
  const page = {
    mainFrame: () => MAIN,
    on: (event: string, fn: Listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    off: (event: string, fn: Listener) => {
      listeners.get(event)?.delete(fn);
    },
  } as unknown as Pick<Page, 'on' | 'off' | 'mainFrame'>;
  const emit = (event: string, arg: Request | Frame) => {
    for (const fn of listeners.get(event) ?? []) fn(arg);
  };
  return { page, emit };
}

// The traffic capture's side: answer(req) is the route's fulfill resolving.
function fakeAnswers() {
  const fns = new Set<(req: Request) => void>();
  const answers: QuietAnswers = {
    onAnswered(fn) {
      fns.add(fn);
      return () => {
        fns.delete(fn);
      };
    },
  };
  return {
    answers,
    answer: (req: Request) => fns.forEach((fn) => fn(req)),
    listening: () => fns.size,
  };
}

function request(url: string, resourceType: string, method = 'GET'): Request {
  return {
    url: () => url,
    resourceType: () => resourceType,
    method: () => method,
    isNavigationRequest: () => resourceType === 'document',
    frame: () => MAIN,
  } as unknown as Request;
}

function outcomeOf(p: Promise<void>): { get(): string } {
  let state = 'pending';
  p.then(
    () => {
      state = 'quiet';
    },
    (e: Error) => {
      state = e.message;
    },
  );
  return { get: () => state };
}

const REPORT = 'http://app.test/api/monitoring';

// /settings loads, its meta refresh opens /settings/company, the new document begins, and then the report arrives.
function replaySettings(emit: (event: string, arg: Request | Frame) => void): Request {
  const settings = request('http://app.test/settings', 'document');
  emit('request', settings);
  emit('framenavigated', MAIN);
  emit('requestfinished', settings);
  const company = request('http://app.test/settings/company', 'document');
  emit('request', company);
  emit('framenavigated', MAIN);
  emit('requestfinished', company);
  const report = request(REPORT, 'fetch', 'POST');
  emit('request', report);
  return report;
}

describe('EZD-2200 watchRequests and the route answers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('EZD-2200 Q1 without the answers the report keeps the page from being quiet for the whole bound', async () => {
    const { page, emit } = fakePage();
    const watch = watchRequests(page);
    replaySettings(emit);
    const out = outcomeOf(watch.quiet('money pages sweep: page /settings'));
    await vi.advanceTimersByTimeAsync(PAGE_QUIET_TIMEOUT_MS);
    expect(out.get()).toBe(
      `money pages sweep: page /settings did not go quiet within 30000 ms; open requests: POST ${REPORT} (fetch) open for 30000 ms`,
    );
  });

  test('EZD-2200 Q2 the report the route answered ends there: the page is quiet 500 ms later', async () => {
    const { page, emit } = fakePage();
    const { answers, answer } = fakeAnswers();
    const watch = watchRequests(page, { answers });
    const report = replaySettings(emit);
    const out = outcomeOf(watch.quiet('money pages sweep: page /settings'));
    // In the trace the route fetched the report in 433 ms, then fulfilled it.
    await vi.advanceTimersByTimeAsync(433);
    expect(out.get()).toBe('pending');
    answer(report);
    await vi.advanceTimersByTimeAsync(499);
    expect(out.get()).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(out.get()).toBe('quiet');
    // Playwright reporting the end later changes nothing.
    emit('requestfinished', report);
  });

  test('EZD-2200 Q3 a request the route never answers still fails the wait after the same 30 s bound', async () => {
    const { page, emit } = fakePage();
    const { answers, answer } = fakeAnswers();
    const watch = watchRequests(page, { answers });
    replaySettings(emit);
    // Another request's answer does not end this one.
    answer(request('http://app.test/_next/static/chunks/a.js', 'script'));
    const out = outcomeOf(watch.quiet('money pages sweep: page /settings'));
    await vi.advanceTimersByTimeAsync(PAGE_QUIET_TIMEOUT_MS - 1);
    expect(out.get()).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(out.get()).toBe(
      `money pages sweep: page /settings did not go quiet within 30000 ms; open requests: POST ${REPORT} (fetch) open for 30000 ms`,
    );
  });

  test('EZD-2200 Q4 stop() stops listening to the answers', () => {
    const { page } = fakePage();
    const { answers, listening } = fakeAnswers();
    const watch = watchRequests(page, { answers });
    expect(listening()).toBe(1);
    watch.stop();
    expect(listening()).toBe(0);
  });
});
