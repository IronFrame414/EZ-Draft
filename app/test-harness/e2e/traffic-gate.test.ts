// EZD-2200 G1-G3 (AC-EZD-2200-3): captureTraffic has at most TRAFFIC_FETCH_CONCURRENCY fetches open at a time (16, so
// 4 workers stay at 64 connections, under the macOS listen queue of 128); the others wait, and every request is still
// fetched. A fake context and route, so no browser starts.
import type { BrowserContext, Request, Route } from '@playwright/test';
import { describe, expect, test } from 'vitest';
import { captureTraffic, fetchGate, TRAFFIC_FETCH_CONCURRENCY } from './traffic';

type Handler = (route: Route) => Promise<void>;

function fakeContext() {
  let handler: Handler | null = null;
  const context = {
    browser: () => null,
    on: () => {},
    route: async (_match: unknown, h: Handler) => {
      handler = h;
    },
  } as unknown as BrowserContext;
  return { context, handler: () => handler! };
}

function fakeRequest(path: string): Request {
  return {
    method: () => 'GET',
    url: () => `http://127.0.0.1:4000${path}`,
    resourceType: () => 'script',
    serviceWorker: () => null,
    isNavigationRequest: () => false,
    headers: () => ({ 'sec-fetch-site': 'same-origin' }),
    frame: () => ({ url: () => 'http://127.0.0.1:4000/' }),
  } as unknown as Request;
}

// Each route's fetch waits until the test settles it.
function heldRoute(path: string, started: string[], settle: Map<string, (ok: boolean) => void>): Route {
  return {
    request: () => fakeRequest(path),
    fetch: () =>
      new Promise((resolve, reject) => {
        started.push(path);
        settle.set(path, (ok) =>
          ok
            ? resolve({
                status: () => 200,
                headersArray: () => [],
                headers: () => ({}),
                body: async () => Buffer.from(''),
              })
            : reject(new Error('connect ECONNRESET')),
        );
      }),
    fulfill: async () => {},
    abort: async () => {},
    fallback: async () => {},
  } as unknown as Route;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-2200 captureTraffic fetch limit', () => {
  test('EZD-2200 G1 the limit is 16 fetches per capture', () => {
    expect(TRAFFIC_FETCH_CONCURRENCY).toBe(16);
  });

  test('EZD-2200 G2 with N + 2 requests only N fetch; one ending (answered or failed) starts the next', async () => {
    const { context, handler } = fakeContext();
    await captureTraffic(context, { fetchConcurrency: 2 });
    const started: string[] = [];
    const settle = new Map<string, (ok: boolean) => void>();
    const done = ['/a.js', '/b.js', '/c.js', '/d.js'].map((p) => handler()(heldRoute(p, started, settle)));
    await tick();
    expect(started).toEqual(['/a.js', '/b.js']);
    settle.get('/a.js')!(true);
    await tick();
    expect(started).toEqual(['/a.js', '/b.js', '/c.js']);
    settle.get('/b.js')!(false);
    await tick();
    expect(started).toEqual(['/a.js', '/b.js', '/c.js', '/d.js']);
    settle.get('/c.js')!(true);
    settle.get('/d.js')!(true);
    await Promise.all(done);
  });

  test('EZD-2200 G3 the gate frees its place when the work throws', async () => {
    const run = fetchGate(1);
    await expect(run(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(run(async () => 7)).resolves.toBe(7);
  });
});
