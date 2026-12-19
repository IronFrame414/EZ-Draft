// EZD-2200 T1-T3 (AC-EZD-2200-2): captureTraffic tells onAnswered listeners each request whose answer its route has
// handed to the browser (route.fulfill resolved), and no other: not one whose fetch failed (aborted) or is still
// waiting. A fake context and route, so no browser starts.
import type { BrowserContext, Request, Route } from '@playwright/test';
import { describe, expect, test } from 'vitest';
import { captureTraffic } from './traffic';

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
    method: () => 'POST',
    url: () => `http://127.0.0.1:4000${path}`,
    resourceType: () => 'fetch',
    serviceWorker: () => null,
    isNavigationRequest: () => false,
    headers: () => ({ 'sec-fetch-site': 'same-origin' }),
    frame: () => ({ url: () => 'http://127.0.0.1:4000/settings' }),
  } as unknown as Request;
}

// fetch: what route.fetch does (resolve with a 200, reject, or never settle). log records the route's calls in order.
function fakeRoute(req: Request, fetch: () => Promise<unknown>, log: string[]): Route {
  return {
    request: () => req,
    fetch: async () => {
      log.push('fetch');
      return fetch();
    },
    fulfill: async () => {
      await Promise.resolve();
      log.push('fulfill done');
    },
    abort: async () => {
      log.push('abort');
    },
    fallback: async () => {
      log.push('fallback');
    },
  } as unknown as Route;
}

const ok = async () => ({
  status: () => 200,
  headersArray: () => [{ name: 'content-type', value: 'application/json' }],
  headers: () => ({ 'content-type': 'application/json' }),
  body: async () => Buffer.from('{}'),
});

describe('EZD-2200 captureTraffic onAnswered', () => {
  test('EZD-2200 T1 a fulfilled request is told to the listener after its fulfill resolved', async () => {
    const { context, handler } = fakeContext();
    const traffic = await captureTraffic(context);
    const log: string[] = [];
    const seen: Request[] = [];
    traffic.onAnswered((req) => {
      log.push('answered');
      seen.push(req);
    });
    const req = fakeRequest('/api/monitoring');
    await handler()(fakeRoute(req, ok, log));
    expect(log).toEqual(['fetch', 'fulfill done', 'answered']);
    expect(seen).toEqual([req]);
  });

  test('EZD-2200 T2 a request whose fetch failed is aborted and not told; one still waiting is not told', async () => {
    const { context, handler } = fakeContext();
    const traffic = await captureTraffic(context);
    const log: string[] = [];
    traffic.onAnswered(() => log.push('answered'));
    await handler()(fakeRoute(fakeRequest('/api/a'), async () => Promise.reject(new Error('socket hang up')), log));
    expect(log).toEqual(['fetch', 'abort']);
    void handler()(fakeRoute(fakeRequest('/api/stuck'), () => new Promise(() => {}), log));
    await new Promise((r) => setTimeout(r, 20));
    expect(log).toEqual(['fetch', 'abort', 'fetch']);
  });

  test('EZD-2200 T3 a listener that stopped is not told', async () => {
    const { context, handler } = fakeContext();
    const traffic = await captureTraffic(context);
    const log: string[] = [];
    const stop = traffic.onAnswered(() => log.push('answered'));
    stop();
    await handler()(fakeRoute(fakeRequest('/api/monitoring'), ok, log));
    expect(log).toEqual(['fetch', 'fulfill done']);
  });
});
