// EZD-163 (vault/plans/EZD-163.md section 1 Step 1 algorithm, section 3; Q-0337 (b)): the traffic collector
// for the leak checks (EZD-016a T12, EZD-007f T21 and T23). Its context route fetches every loopback request
// in Node with route.fetch, reads the whole body, then fulfills the request, so the page gets only bytes the
// test read. Nothing here awaits a read on a Request or Response object of the browser (C1, C2): those race
// the service worker's lifetime ("Worker closed") and miss bodies. A navigation redirect is handed back
// through Playwright's internal _redirectNavigationRequest so the next request is routed too (D-Redirect;
// traffic.spec.ts R4 fails by name if an upgrade removes it). A non-loopback request falls through to the
// net guard of EZD-021 and is marked external. Labels carry the path only, never the query (a query can hold
// a token_hash).
// EZD-353 (vault/plans/EZD-353.md; debt D-085): a document fulfilled from Node has no IP address, so Chromium puts it in
// the public address space and its Local Network Access check refuses the page's loopback Realtime websocket
// (net::ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS). On Chromium, captureTraffic first grants local-network-access to the
// context, which gives the routed page the loopback reach an unrouted 127.0.0.1 page has. WebKit has no such check and
// refuses the permission name, so it gets no grant.
// EZD-125: Chromium adds Sec-Fetch-Site in its network layer, after interception, so a routed request lacks it and
// the EZD-346 same-origin guard (src/server/auth/same-origin.ts) refused the copy route.fetch sends of the editor's
// lock POST at open. The handler gives a routed subresource request the Sec-Fetch-Site the browser would send:
// same-origin when the requesting frame's origin is the target's, same-site for the same host on another port,
// cross-site otherwise; nothing for a navigation,
// a request with no frame (a service worker's) or one that already carries it.
// EZD-2002: online the worker now answers the two field page loads itself (sw-rules.mjs answerFieldPage). Such a
// page request never reaches the route (the worker's own fetch for it does, and is read as any other), so it is
// counted as read when the browser reports it finished or failed without having been routed. The worker's fetch
// for a page load that is waiting on it is recorded as that page load's answer (resourceType 'document').
// EZD-2200: onAnswered tells a listener (quiet.ts watchRequests) each request whose answer the route has handed to the
// browser: route.fulfill resolved. Playwright may never report the end of such a request: in the money pages sweep
// (CI run 50528589940) the page's error report, sent as /settings was being replaced by /settings/company, was fulfilled
// with 200, yet the page saw neither its response nor its end. A request whose answer never comes is never answered.
// EZD-2200 (AC-EZD-2200-3): at most TRAFFIC_FETCH_CONCURRENCY fetches of one capture are open at a time; the others wait
// their turn, so every request is still fetched and read in full. With routing on, Playwright keeps no browser cache
// and the browser's own six-per-host limit does not apply, so the six tabs of a money pages sweep opened a new
// connection for every chunk at once. On this Mac (kern.ipc.somaxconn 128), 4 workers doing that reset some
// connections at connect (route.fetch: connect ECONNRESET 127.0.0.1:3010 in 7 of 40 runs of W1 and W2); a bare Node
// server and 6 routed tabs showed 545 such resets in two rounds without the limit and none with it.
import type { BrowserContext, Request, Route } from '@playwright/test';
import { isLoopback } from '../net-guard/net-guard.mjs';

/** D-Bound: one third of the 60,000 ms test timeout, so a named error comes before the test times out. */
export const TRAFFIC_SETTLE_TIMEOUT_MS = 20000;
export const TRAFFIC_FETCH_TIMEOUT_MS = 20000;
/** 4 workers (playwright.config.ts) x 16 = 64 connections at most, half the macOS listen queue of 128. */
export const TRAFFIC_FETCH_CONCURRENCY = 16;

/** A counting gate: run() waits for one of `limit` places, and frees it however `fn` ends. */
export function fetchGate(limit: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async (fn) => {
    if (active < limit) active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

export type TrafficOptions = { settleTimeoutMs?: number; fetchTimeoutMs?: number; fetchConcurrency?: number };

export type TrafficRequest = {
  method: string;
  path: string;
  resourceType: string;
  fromServiceWorker: boolean;
  isNavigation: boolean;
  external: boolean;
  headerNames: string[];
};

export type TrafficResponse = {
  method: string;
  path: string;
  resourceType: string;
  status: number;
  fromServiceWorker: boolean;
  headerValues: string[];
  body: string;
  redirectedTo: string | null;
};

export type TrafficResult = {
  requests: TrafficRequest[];
  responses: TrafficResponse[];
  cookieValues: string[];
};

export type AnswerSource = {
  /** Calls `fn` with each request the route has answered from now on; returns the function that stops it. */
  onAnswered(fn: (req: Request) => void): () => void;
};

export type Traffic = AnswerSource & { stop(): void; settle(): Promise<TrafficResult> };

// Playwright redirectStatus2 (coreBundle.js 57095); other 3xx are fulfilled as they are.
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];
// The body Node holds is already decoded and complete; fulfill sets the length (coreBundle.js 28017-28025).
const DROPPED_RESPONSE_HEADERS = [
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
];

type RedirectableRoute = { _redirectNavigationRequest?: (url: string) => Promise<void> };

type Item = {
  entry: TrafficRequest;
  index: number;
  done: boolean;
  finished: Promise<void>;
  resolve(): void;
  failure: string | null;
  /** EZD-2002: the route handler took the request. */
  routed: boolean;
};

function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0] ?? '';
}

// The request's headers with the Sec-Fetch-Site the browser sends, or null (the request is a navigation, has the
// header or has no frame).
function fetchSiteHeader(req: Request, target: URL): Record<string, string> | null {
  const headers = req.headers();
  if (req.isNavigationRequest() || 'sec-fetch-site' in headers) return null;
  let from: string;
  try {
    from = req.frame().url();
  } catch {
    return null;
  }
  let source: URL;
  try {
    source = new URL(from);
  } catch {
    return null;
  }
  // Every routed target is loopback, so same-site is the same scheme and host (another port).
  const site =
    source.origin === target.origin
      ? 'same-origin'
      : source.protocol === target.protocol && source.hostname === target.hostname
        ? 'same-site'
        : 'cross-site';
  return { ...headers, 'sec-fetch-site': site };
}

function labelOf(entry: TrafficRequest): string {
  return `${entry.method} ${entry.path}`;
}

export async function captureTraffic(
  context: BrowserContext,
  opts: TrafficOptions = {},
): Promise<Traffic> {
  // EZD-353: see the header (Chromium Local Network Access).
  if (context.browser()?.browserType().name() === 'chromium') {
    await context.grantPermissions(['local-network-access']);
  }
  const fetchLimit = opts.fetchTimeoutMs ?? TRAFFIC_FETCH_TIMEOUT_MS;
  const settleLimit = opts.settleTimeoutMs ?? TRAFFIC_SETTLE_TIMEOUT_MS;
  let recording = true;
  const requests: TrafficRequest[] = [];
  const responses: TrafficResponse[] = [];
  const byRequest = new Map<Request, Item>();
  const items: Item[] = [];
  const answerListeners = new Set<(req: Request) => void>();
  const gate = fetchGate(opts.fetchConcurrency ?? TRAFFIC_FETCH_CONCURRENCY);

  // Synchronous getters only.
  function entryFor(req: Request): Item | null {
    const known = byRequest.get(req);
    if (known) return known;
    if (!recording) return null;
    const entry: TrafficRequest = {
      method: req.method(),
      path: new URL(req.url()).pathname,
      resourceType: req.resourceType(),
      fromServiceWorker: req.serviceWorker() !== null,
      isNavigation: req.isNavigationRequest(),
      external: false,
      headerNames: [],
    };
    requests.push(entry);
    let resolve: () => void = () => {};
    const finished = new Promise<void>((r) => {
      resolve = r;
    });
    const item: Item = {
      entry,
      index: requests.length - 1,
      done: false,
      finished,
      resolve,
      failure: null,
      routed: false,
    };
    byRequest.set(req, item);
    items.push(item);
    return item;
  }

  // The request event comes before the route (P12); entryFor makes the order irrelevant.
  context.on('request', (req) => {
    entryFor(req);
  });

  // EZD-2002: a request the worker answered ends without a route (see the header).
  const endUnrouted = (req: Request): void => {
    const item = byRequest.get(req);
    if (!item || item.routed || item.done) return;
    item.done = true;
    item.resolve();
  };
  context.on('requestfinished', endUnrouted);
  context.on('requestfailed', endUnrouted);

  async function handler(route: Route): Promise<void> {
    let item: Item | null = null;
    try {
      const req = route.request();
      item = entryFor(req);
      if (item === null) {
        await route.fallback();
        return;
      }
      item.routed = true;
      const entry = item.entry;
      const url = new URL(req.url());
      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !isLoopback(url)) {
        entry.external = true;
        await route.fallback();
        return;
      }
      // What route.fetch sends (coreBundle.js 60815).
      entry.headerNames = Object.keys(req.headers()).map((k) => k.toLowerCase());

      let res: Awaited<ReturnType<Route['fetch']>>;
      let buf: Buffer;
      try {
        // No postData option: route.fetch sends the request's own post data (coreBundle.js 60866).
        const headers = fetchSiteHeader(req, url);
        [res, buf] = await gate(async () => {
          const fetched = await route.fetch({
            maxRedirects: entry.isNavigation ? 0 : 20,
            timeout: fetchLimit,
            ...(headers ? { headers } : {}),
          });
          return [fetched, await fetched.body()] as const;
        });
      } catch (error) {
        item.failure = firstLine(error);
        await route.abort().catch(() => {});
        return;
      }

      const status = res.status();
      const response: TrafficResponse = {
        method: entry.method,
        path: entry.path,
        resourceType: entry.resourceType,
        status,
        fromServiceWorker: entry.fromServiceWorker,
        headerValues: res.headersArray().map((h) => h.value),
        body: buf.toString('utf8'),
        redirectedTo: null,
      };
      responses.push(response);

      const location = res.headers()['location'];
      if (entry.isNavigation && REDIRECT_STATUSES.includes(status) && location) {
        if ((status === 307 || status === 308) && entry.method !== 'GET') {
          item.failure = `redirect ${status} keeps the method`;
          await route.abort().catch(() => {});
          return;
        }
        const target = new URL(location, req.url());
        response.redirectedTo = target.pathname;
        const redirect = (route as unknown as RedirectableRoute)._redirectNavigationRequest;
        if (typeof redirect !== 'function') {
          item.failure = 'route redirect unavailable';
          await route.abort().catch(() => {});
          return;
        }
        await redirect.call(route, target.toString());
        return;
      }

      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(res.headers())) {
        if (!DROPPED_RESPONSE_HEADERS.includes(name.toLowerCase())) headers[name] = value;
      }
      await route.fulfill({ status, headers, body: buf });
      for (const fn of [...answerListeners]) fn(req);
    } catch (error) {
      if (item !== null) item.failure = firstLine(error);
    } finally {
      if (item !== null) {
        item.done = true;
        item.resolve();
      }
    }
  }

  // Resolves only after the route is in place, so no request of the test goes unrouted. The route stays
  // until the context closes.
  await context.route(() => true, handler);

  function stop(): void {
    recording = false;
  }

  let settling: Promise<TrafficResult> | null = null;

  async function settleOnce(): Promise<TrafficResult> {
    stop();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = await Promise.race([
      Promise.all(items.map((i) => i.finished)).then(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), settleLimit);
      }),
    ]);
    clearTimeout(timer);
    if (timedOut) {
      const pending = items.filter((i) => !i.done).map((i) => labelOf(i.entry));
      throw new Error(`traffic reads pending after ${settleLimit} ms: ${pending.join(', ')}`);
    }
    const failed = items.find((i) => i.failure !== null);
    if (failed) {
      throw new Error(`traffic read failed: ${labelOf(failed.entry)}: ${failed.failure}`);
    }
    // EZD-2002: the worker's read of a page load it answered (same method and path; the page load itself was not
    // routed) is that page load's answer. The browser may report the page load after the worker's fetch, so this is
    // settled here.
    const workerLoads = items.filter((i) => i.entry.isNavigation && !i.routed).map((i) => i.entry);
    for (const r of responses) {
      if (!r.fromServiceWorker || r.resourceType === 'document') continue;
      if (workerLoads.some((e) => e.method === r.method && e.path === r.path)) r.resourceType = 'document';
    }
    const cookieValues = (await context.cookies()).map((c) => c.value);
    return { requests, responses, cookieValues };
  }

  return {
    stop,
    onAnswered(fn: (req: Request) => void): () => void {
      answerListeners.add(fn);
      return () => {
        answerListeners.delete(fn);
      };
    },
    settle(): Promise<TrafficResult> {
      if (settling === null) settling = settleOnce();
      return settling;
    },
  };
}
