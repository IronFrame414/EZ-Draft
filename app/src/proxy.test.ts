// EZD-007d T11, T37 (vault/plans/EZD-007d.md sections 3 and 4; parent P-T11, P-Step 4; Q-0173): the
// request gate. createSessionClient is mocked (vi.mock of app/src/server/auth/supabase-server.ts); the mock
// receives the jar the proxy passes, so a case can write cookies through it as a token refresh would.
// SESSION_COOKIE_OPTIONS is the real export (EZD-007c, Q-0048 (a)). No database, no network.
import { AsyncLocalStorage } from 'node:async_hooks';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest, NextResponse } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uncoveredWriteRoutes, writeRoutes } from '../test-harness/same-origin/write-routes';
import { CROSS_ORIGIN_REFUSED, SAME_ORIGIN_EXCEPTIONS } from './server/auth/same-origin';
import {
  createSessionClient,
  SESSION_COOKIE_OPTIONS,
  type SessionCookieJar,
} from './server/auth/supabase-server';
import { config, proxy } from './proxy';

type Claims = { data: { claims: Record<string, unknown> } | null; error: unknown };

const h = vi.hoisted(() => ({
  make: null as null | ((jar: SessionCookieJar) => unknown),
}));

vi.mock('./server/auth/supabase-server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./server/auth/supabase-server')>();
  return {
    ...actual,
    createSessionClient: vi.fn((jar: SessionCookieJar) => {
      if (!h.make) throw new Error('test did not set a client');
      return h.make(jar);
    }),
  };
});

const NO_CLAIMS: Claims = { data: null, error: null };
const WITH_SUB: Claims = { data: { claims: { sub: 'user-1' } }, error: null };

function clientWith(getClaims: (jar: SessionCookieJar) => Promise<Claims>) {
  h.make = (jar) => ({ auth: { getClaims: () => getClaims(jar) } });
}

function throwingClient() {
  h.make = () => {
    throw new Error('api_gate_secret_not_set');
  };
}

const refreshWrite = () =>
  clientWith(async (jar) => {
    await jar.set('sb-test-auth-token', 'new', SESSION_COOKIE_OPTIONS);
    return WITH_SUB;
  });

const clearingWrite = () =>
  clientWith(async (jar) => {
    await jar.set('sb-test-auth-token', '', { ...SESSION_COOKIE_OPTIONS, maxAge: 0 });
    return { data: null, error: new Error('refresh failed') };
  });

const call = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`));

// EZD-1977: next is the asked-for path the 307 carries (null: a bare /sign-in, as for Projects).
function expectSignInRedirect(res: Response, next: string | null = null) {
  expect(res.status).toBe(307);
  const location = new URL(res.headers.get('location') ?? '');
  expect(location.origin).toBe('http://localhost:3000');
  expect(location.pathname).toBe('/sign-in');
  if (next === null) expect(location.search).toBe('');
  else expect([...location.searchParams.entries()]).toEqual([['next', next]]);
}

function expectPassThrough(res: Response) {
  expect(res.status).not.toBe(307);
  expect(res.headers.get('location')).toBeNull();
  expect(res.headers.get('x-middleware-next')).toBe('1');
}

const setCookie = (res: Response, name: string) =>
  res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));

describe('EZD-007d request gate', () => {
  afterEach(() => {
    h.make = null;
  });

  it('EZD-007d done when: a page request without a session is redirected to /sign-in @smoke', async () => {
    // (a) no session on /
    clientWith(async () => NO_CLAIMS);
    expectSignInRedirect(await call('/'));

    // (b) session on /
    clientWith(async () => WITH_SUB);
    expectPassThrough(await call('/'));

    // (c) /sign-in, (d) /api/health with no session
    clientWith(async () => NO_CLAIMS);
    expectPassThrough(await call('/sign-in'));
    clientWith(async () => NO_CLAIMS);
    expectPassThrough(await call('/api/health'));

    // (e) client cannot be built: redirect, never 500
    throwingClient();
    const e = await call('/');
    expect(e.status).not.toBe(500);
    expectSignInRedirect(e);

    // (f) refresh writes the cookie through the jar
    refreshWrite();
    const f = await call('/');
    expectPassThrough(f);
    expect(
      (f as unknown as { cookies: { get(n: string): { value: string } | undefined } }).cookies.get(
        'sb-test-auth-token',
      )?.value,
    ).toBe('new');
    const fCookie = setCookie(f, 'sb-test-auth-token') ?? '';
    expect(fCookie).toContain('HttpOnly');
    expect(fCookie).toContain('Max-Age=34560000');

    // (g) /sign-in when the client cannot be built
    throwingClient();
    expectPassThrough(await call('/sign-in'));

    // (h) refresh clears the cookie and fails
    clearingWrite();
    const hRes = await call('/projects');
    expectSignInRedirect(hRes, '/projects');
    expect(setCookie(hRes, 'sb-test-auth-token') ?? '').toContain('Max-Age=0');

    // (i) matcher
    // EZD-346 E1 (Decided "Matcher"): the matcher gains the /api entry.
    expect(config.matcher).toEqual([
      '/((?!_next/static|_next/image|(?:icons|app-icons|fonts|draco|licenses)/.+\\.(?:png|jpe?g|gif|webp|avif|svg|ico|js|mjs|css|map|woff2?|txt|webmanifest|json|wasm)$|(?:favicon\\.ico|icon\\.png|apple-icon\\.png|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|sw\\.js)$).*)',
      '/api/:path*',
      '/dev/:path*',
      '/((?:d|%64)(?:e|%65)(?:v|%76)(?:/.*)?)',
      '/((?:a|%61)(?:p|%70)(?:i|%69)(?:/.*)?)',
    ]);
  });

  it('EZD-007d T37 written cookies: no cache, seen by the render', async () => {
    // (a) T11 (f)
    refreshWrite();
    const a = await call('/');
    expect(a.headers.get('cache-control')).toBe('private, no-store');
    expect(a.headers.get('x-middleware-set-cookie') ?? '').toContain('sb-test-auth-token=new');

    // (b) /sign-in with the same write and claims
    refreshWrite();
    const b = await call('/sign-in');
    expect(b.headers.get('cache-control')).toBe('private, no-store');

    // (c) T11 (h)
    clearingWrite();
    const c = await call('/projects');
    expect(c.headers.get('cache-control')).toBe('private, no-store');
  });
});

// EZD-120d U9 (vault/plans/EZD-120d.md section 4; AC-EZD-120d-2; Q-0581): the signed-out marker. A request with
// `ezd_signed_out` is signed out: the proxy deletes every `sb-` cookie and the marker from the request and the
// browser (Max-Age 0), answers a gated page with the 307 to /sign-in, and never asks the auth server.
describe('EZD-120d signed-out marker', () => {
  afterEach(() => {
    h.make = null;
  });

  const withCookies = (path: string, cookies: string) =>
    proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: cookies } }));
  const MARKED = 'ezd_signed_out=1; sb-x-auth-token=a; sb-x-auth-token.0=b; keep=me';
  const NAMES = ['sb-x-auth-token', 'sb-x-auth-token.0', 'ezd_signed_out'];

  function expectDeleted(res: Response) {
    for (const name of NAMES) {
      const c = setCookie(res, name);
      expect(c, name).toBeDefined();
      expect(c, name).toMatch(/^[^=]+=;/);
      expect(c, name).toContain('Max-Age=0');
      expect(c, name).toContain('Path=/');
    }
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  }

  it('EZD-120d U9 a marked request is signed out: deleted cookies, no auth call', async () => {
    const getClaims = vi.fn(async () => WITH_SUB);
    clientWith(getClaims);

    const home = await withCookies('/', MARKED);
    expectSignInRedirect(home);
    expectDeleted(home);

    const signIn = await withCookies('/sign-in', MARKED);
    expectPassThrough(signIn);
    expectDeleted(signIn);
    const forwarded = signIn.headers.get('x-middleware-request-cookie') ?? '';
    expect(forwarded).not.toContain('sb-');
    expect(forwarded).not.toContain('ezd_signed_out');

    const api = await withCookies('/api/projects/p/objects', MARKED);
    expectPassThrough(api);
    expectDeleted(api);
    expect(api.headers.get('x-middleware-request-cookie') ?? '').not.toContain('sb-');

    expect(getClaims).not.toHaveBeenCalled();
  });

  const withProto = (cookies: string) =>
    proxy(
      new NextRequest('http://localhost:3000/', {
        headers: { cookie: cookies, 'x-forwarded-proto': 'https' },
      }),
    );
  const HOST_MARKED = '__Host-ezd_signed_out=1; sb-x-auth-token=a; sb-x-auth-token.0=b; keep=me';
  const HOST_NAMES = ['sb-x-auth-token', 'sb-x-auth-token.0', '__Host-ezd_signed_out'];

  it('EZD-120d U9 (a) on https the __Host- marker signs out with Secure deletes', async () => {
    const getClaims = vi.fn(async () => WITH_SUB);
    clientWith(getClaims);
    const res = await withProto(HOST_MARKED);
    expectSignInRedirect(res);
    for (const name of HOST_NAMES) {
      const c = setCookie(res, name);
      expect(c, name).toBeDefined();
      expect(c, name).toMatch(/^[^=]+=;/);
      expect(c, name).toContain('Max-Age=0');
      expect(c, name).toContain('Secure');
    }
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(getClaims).not.toHaveBeenCalled();
  });

  it('EZD-120d U9 (a) the forwarded request of an https marked request has no sb- cookie', async () => {
    clientWith(async () => WITH_SUB);
    const res = await proxy(
      new NextRequest('http://localhost:3000/sign-in', {
        headers: { cookie: HOST_MARKED, 'x-forwarded-proto': 'https' },
      }),
    );
    expectPassThrough(res);
    expect(res.headers.get('x-middleware-request-cookie') ?? '').not.toContain('sb-');
  });

  const expectIgnored = (res: Response, getClaims: ReturnType<typeof vi.fn>) => {
    expectPassThrough(res);
    expect(getClaims).toHaveBeenCalledTimes(1);
    for (const name of [...NAMES, ...HOST_NAMES]) {
      const c = setCookie(res, name);
      expect(c === undefined || !c.includes('Max-Age=0'), name).toBe(true);
    }
    const forwarded = res.headers.get('x-middleware-request-cookie') ?? '';
    expect(forwarded).toContain('sb-x-auth-token=a');
    expect(forwarded).toContain('sb-x-auth-token.0=b');
  };

  it('EZD-120d U9 (b) on https a plain ezd_signed_out is ignored', async () => {
    const getClaims = vi.fn(async () => WITH_SUB);
    clientWith(getClaims);
    // EZD-342 P3 (Decided "Old plain session cookies on https"): on https the plain sb- cookies get the stale
    // delete; the plain marker itself is still ignored.
    const res = await withProto(MARKED);
    expectPassThrough(res);
    expect(getClaims).toHaveBeenCalledTimes(1);
    for (const name of ['ezd_signed_out', '__Host-ezd_signed_out']) {
      const c = setCookie(res, name);
      expect(c === undefined || !c.includes('Max-Age=0'), name).toBe(true);
    }
    for (const name of ['sb-x-auth-token', 'sb-x-auth-token.0']) {
      const c = setCookie(res, name);
      expect(c, name).toBeDefined();
      expect(c, name).toMatch(/^[^=]+=;/);
      expect(c, name).toContain('Max-Age=0');
      expect(c, name).toContain('Path=/');
      expect(c, name).toContain('Secure');
    }
    const forwarded = res.headers.get('x-middleware-request-cookie') ?? '';
    expect(forwarded).toContain('sb-x-auth-token=a');
    expect(forwarded).toContain('sb-x-auth-token.0=b');
  });

  it('EZD-120d U9 (c) on http a __Host- marker is ignored', async () => {
    const getClaims = vi.fn(async () => WITH_SUB);
    clientWith(getClaims);
    expectIgnored(await withCookies('/', HOST_MARKED), getClaims);
  });

  it('EZD-120d U9 a request without the marker is unchanged', async () => {
    const getClaims = vi.fn(async () => WITH_SUB);
    clientWith(getClaims);
    const res = await withCookies('/', 'sb-x-auth-token=a');
    expectPassThrough(res);
    expect(getClaims).toHaveBeenCalledTimes(1);
    expect(setCookie(res, 'sb-x-auth-token')).toBeUndefined();
    expect(setCookie(res, 'ezd_signed_out')).toBeUndefined();
  });
});

// EZD-342 P1, P2, P3 (vault/plans/EZD-342.md section 4; AC-EZD-342-1, 2, 3, 4; Q-0600; Q-0599): the request
// gate's cookie names. A marked https request deletes both name forms of the session cookie; the gate's jar
// answers isHttps with the one shared x-forwarded-proto test; an unmarked https request deletes old plain
// session cookies.
describe('EZD-342 request gate cookie names', () => {
  afterEach(() => {
    h.make = null;
  });

  const httpsCall = (path: string, cookies: string) =>
    proxy(
      new NextRequest(`http://localhost:3000${path}`, {
        headers: { cookie: cookies, 'x-forwarded-proto': 'https' },
      }),
    );
  const MARKED =
    '__Host-ezd_signed_out=1; __Host-sb-x-auth-token=a; __Host-sb-x-auth-token.0=b; sb-x-auth-token=c; keep=me';
  const DELETED = [
    '__Host-sb-x-auth-token',
    '__Host-sb-x-auth-token.0',
    'sb-x-auth-token',
    '__Host-ezd_signed_out',
  ];

  it('P1 a marked request on https deletes both name forms', async () => {
    const getClaims = vi.fn(async () => WITH_SUB);
    clientWith(getClaims);

    const home = await httpsCall('/', MARKED);
    expectSignInRedirect(home);
    for (const name of DELETED) {
      const c = setCookie(home, name);
      expect(c, name).toBeDefined();
      expect(c, name).toMatch(/^[^=]+=;/);
      expect(c, name).toContain('Max-Age=0');
      expect(c, name).toContain('Path=/');
      expect(c, name).toContain('Secure');
      expect(c, name).not.toContain('Domain');
    }
    expect(setCookie(home, 'keep')).toBeUndefined();

    const signIn = await httpsCall('/sign-in', MARKED);
    expectPassThrough(signIn);
    expect(signIn.headers.get('x-middleware-request-cookie') ?? '').not.toContain('sb-');

    expect(getClaims).not.toHaveBeenCalled();
  });

  it('P2 the gate jar uses the shared https test', async () => {
    const seen = new Array<boolean>();
    clientWith(async (jar) => {
      seen.push(await jar.isHttps());
      return WITH_SUB;
    });
    for (const proto of ['https', 'http, https', undefined]) {
      const headers: Record<string, string> =
        proto === undefined ? {} : { 'x-forwarded-proto': proto };
      await proxy(new NextRequest('http://localhost:3000/', { headers }));
    }
    expect(seen).toEqual([true, false, false]);
  });

  // P3 (Decided "Old plain session cookies on https"; security-reviewer round 1 finding 1; proxy.ts delete
  // options and no-store on any Set-Cookie; AC-EZD-342-3: on http the plain names are live and kept).
  it('P3 an unmarked request on https deletes old plain session cookies', async () => {
    const PLAIN = 'sb-x-auth-token=a; sb-x-auth-token.0=b; __Host-sb-x-auth-token=c; keep=me';
    const STALE = ['sb-x-auth-token', 'sb-x-auth-token.0'];
    const expectStaleDeleted = (res: Response) => {
      for (const name of STALE) {
        const c = setCookie(res, name);
        expect(c, name).toBeDefined();
        expect(c, name).toMatch(/^[^=]+=;/);
        expect(c, name).toContain('Max-Age=0');
        expect(c, name).toContain('Path=/');
        expect(c, name).toContain('Secure');
        expect(c, name).not.toContain('Domain');
      }
      expect(setCookie(res, '__Host-sb-x-auth-token')).toBeUndefined();
      expect(setCookie(res, 'keep')).toBeUndefined();
    };

    // (a) signed in, https
    clientWith(async () => WITH_SUB);
    const a = await httpsCall('/', PLAIN);
    expectPassThrough(a);
    expectStaleDeleted(a);
    expect(a.headers.get('cache-control')).toBe('private, no-store');

    // (b) signed out, https
    clientWith(async () => NO_CLAIMS);
    const b = await httpsCall('/', PLAIN);
    expectSignInRedirect(b);
    expectStaleDeleted(b);

    // (c) the same cookies on http: nothing deleted
    clientWith(async () => WITH_SUB);
    const c = await proxy(
      new NextRequest('http://localhost:3000/', { headers: { cookie: PLAIN } }),
    );
    expectPassThrough(c);
    expect(c.headers.getSetCookie()).toEqual([]);

    // (d) https with no plain session cookie: no delete, no no-store
    clientWith(async () => WITH_SUB);
    const d = await httpsCall('/', '__Host-sb-x-auth-token=c; keep=me');
    expect(d.headers.getSetCookie()).toEqual([]);
    expect(d.headers.get('cache-control')).toBeNull();
  });
});

// EZD-346 S1-S13, W1-W3 (vault/plans/EZD-346.md section 4; AC-EZD-346-1 to -4; Q-0599): every /api write is
// same-origin or refused first. The own origin is http://localhost:3000 (the NextRequest url below).
const ID0 = '00000000-0000-4000-8000-000000000000';
const CK = `/api/projects/${ID0}/checkpoints`;
const OB = `/api/projects/${ID0}/objects`;
const RA = '/api/notifications/read-all';
const CROSS = { 'sec-fetch-site': 'cross-site', origin: 'https://attacker.example' };
const SIBLING = { 'sec-fetch-site': 'same-site', origin: 'https://other.ezcontractorbinder.com' };

const callAs = (p: string, method: string, headers?: HeadersInit) =>
  proxy(new NextRequest(`http://localhost:3000${p}`, { method, headers }));

async function expectRefused(res: Response, label: string) {
  expect(res.status, label).toBe(403);
  expect(await res.json(), label).toEqual(CROSS_ORIGIN_REFUSED);
  expect(res.headers.get('cache-control'), label).toContain('no-store');
  expect(res.headers.get('set-cookie'), label).toBeNull();
  expect(res.headers.get('location'), label).toBeNull();
}

// A refusal must not build the session client.
async function refusedCall(p: string, method: string, headers?: HeadersInit, label = p) {
  clientWith(async () => WITH_SUB);
  vi.mocked(createSessionClient).mockClear();
  const res = await callAs(p, method, headers);
  await expectRefused(res, label);
  expect(createSessionClient, label).not.toHaveBeenCalled();
}

async function passingCall(p: string, method: string, headers?: HeadersInit, label = p) {
  clientWith(async () => WITH_SUB);
  const res = await callAs(p, method, headers);
  expect(res.status, label).not.toBe(403);
  expectPassThrough(res);
}

async function loadMatcher() {
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;
  const { unstable_doesMiddlewareMatch } = await import('next/experimental/testing/server');
  return (url: string) => unstable_doesMiddlewareMatch({ config, url });
}

describe('EZD-346 same-origin writes', () => {
  afterEach(() => {
    h.make = null;
  });

  it('S1 cross-site POST refused', async () => {
    for (const p of [CK, OB, RA]) await refusedCall(p, 'POST', CROSS, `POST ${p}`);
  });

  it('S2 sibling-subdomain POST refused', async () => {
    for (const p of [CK, OB, RA]) await refusedCall(p, 'POST', SIBLING, `POST ${p}`);
  });

  it('S3 same-origin header passes', async () => {
    const same = { 'sec-fetch-site': 'same-origin', origin: 'http://localhost:3000' };
    for (const p of [CK, OB, RA]) await passingCall(p, 'POST', same, `POST ${p}`);
    await passingCall(RA, 'POST', { 'sec-fetch-site': 'same-origin' }, 'POST RA header only');
  });

  it('S4 Origin fallback passes', async () => {
    for (const p of [CK, OB, RA]) {
      await passingCall(p, 'POST', { origin: 'http://localhost:3000' }, `POST ${p}`);
    }
  });

  it('S5 Origin fallback refusals', async () => {
    const cases: Array<Record<string, string>> = [
      {},
      { origin: 'null' },
      { origin: 'https://localhost:3000' },
      { origin: 'http://localhost:3001' },
      { origin: 'http://localhost:3000/' },
      { origin: 'https://ezdraft.ezcontractorbinder.com' },
    ];
    for (const headers of cases) await refusedCall(RA, 'POST', headers, JSON.stringify(headers));
  });

  it('S6 Sec-Fetch-Site forms refused', async () => {
    for (const site of ['none', 'Same-Origin', '', 'same-site']) {
      await refusedCall(
        RA,
        'POST',
        { 'sec-fetch-site': site, origin: 'http://localhost:3000' },
        `sec-fetch-site "${site}"`,
      );
    }
    const twice = new Headers();
    twice.append('sec-fetch-site', 'same-origin');
    twice.append('sec-fetch-site', 'cross-site');
    await refusedCall(RA, 'POST', twice, 'sec-fetch-site appended twice');
  });

  it('S7 every write method refused', async () => {
    for (const m of ['PUT', 'PATCH', 'DELETE', 'OPTIONS', 'PURGE']) {
      await refusedCall(RA, m, CROSS, m);
    }
  });

  it('S8 GET and HEAD unchanged', async () => {
    for (const m of ['GET', 'HEAD']) {
      for (const p of [RA, '/api/projects']) {
        clientWith(async () => WITH_SUB);
        vi.mocked(createSessionClient).mockClear();
        const res = await callAs(p, m, CROSS);
        expect(res.status, `${m} ${p}`).not.toBe(403);
        expectPassThrough(res);
        expect(createSessionClient, `${m} ${p}`).toHaveBeenCalledTimes(1);
      }
    }
  });

  it('S9 exceptions list', async () => {
    await passingCall('/api/monitoring', 'POST', undefined, 'monitoring no headers');
    await passingCall('/api/monitoring', 'POST', CROSS, 'monitoring cross');
    await refusedCall('/api/monitoring/', 'POST', undefined, '/api/monitoring/');
    await refusedCall('/api/monitoring/x', 'POST', undefined, '/api/monitoring/x');
  });

  it('S10 path class', async () => {
    for (const p of [
      '/API/notifications/read-all',
      '/%61pi/notifications/read-all',
      '//api/notifications/read-all',
      '/api%2Fnotifications/read-all',
      '/%E0%A4%A',
    ]) {
      await refusedCall(p, 'POST', undefined, p);
    }
    await passingCall('/apix', 'POST', CROSS, '/apix');
    await passingCall('/projects', 'POST', CROSS, '/projects');
  });

  it('S11 matcher', async () => {
    expect(config.matcher).toEqual([
      '/((?!_next/static|_next/image|(?:icons|app-icons|fonts|draco|licenses)/.+\\.(?:png|jpe?g|gif|webp|avif|svg|ico|js|mjs|css|map|woff2?|txt|webmanifest|json|wasm)$|(?:favicon\\.ico|icon\\.png|apple-icon\\.png|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|sw\\.js)$).*)',
      '/api/:path*',
      '/dev/:path*',
      '/((?:d|%64)(?:e|%65)(?:v|%76)(?:/.*)?)',
      '/((?:a|%61)(?:p|%70)(?:i|%69)(?:/.*)?)',
    ]);
    const matches = await loadMatcher();
    expect(matches('http://localhost:3000/api/projects/a.b/checkpoints')).toBe(true);
    expect(matches('http://localhost:3000/api/x.json')).toBe(true);
    expect(matches('http://localhost:3000/icons/sprite.svg')).toBe(false);
    expect(matches('http://localhost:3000/sw.js')).toBe(false);
  });

  it('S12 refusal before the marker', async () => {
    await refusedCall(RA, 'POST', { ...CROSS, cookie: 'ezd_signed_out=1' }, 'marked cross-site');
  });

  it('S13 exceptions list is exact', () => {
    expect(SAME_ORIGIN_EXCEPTIONS).toEqual([
      {
        path: '/api/monitoring',
        reason:
          'Error-report tunnel (EZD-024 Step 7): public, reads no session; scripts/errors/live-check.mjs posts to it from outside a browser.',
      },
      // EZD-1711: Stripe posts its webhook from its own servers.
      {
        path: '/api/billing/stripe-webhook',
        reason:
          'Stripe webhook (EZD-1711): Stripe posts it from its servers; reads no session and is trusted only by its Stripe-Signature over the raw body.',
      },
      // EZD-1104a: the local render worker program posts these with its own key, never from a browser.
      ...['exchange', 'heartbeat', 'claim', 'complete'].map((step) => ({
        path: `/api/worker/${step}`,
        reason:
          'Local render worker (EZD-1104a): posted by the worker program, not a browser; reads no session and is trusted only by its own key or one-time token.',
      })),
      // EZD-3143: the worker's failure report.
      {
        path: '/api/worker/fail',
        reason:
          'Local render worker (EZD-3143): posted by the worker program, not a browser; reads no session and is trusted only by its own key and its claim.',
      },
    ]);
  });
});

describe('EZD-346 every write route is checked', () => {
  afterEach(() => {
    h.make = null;
  });

  const appSrc = path.dirname(fileURLToPath(import.meta.url));
  const exceptionPaths = () => SAME_ORIGIN_EXCEPTIONS.map((e) => e.path);

  it('W1 every write route is covered', async () => {
    clientWith(async () => WITH_SUB);
    const routes = writeRoutes(appSrc);
    expect(
      await uncoveredWriteRoutes(routes, proxy, await loadMatcher(), exceptionPaths()),
    ).toEqual([]);
    for (const [method, url] of [
      ['POST', CK],
      ['POST', OB],
      ['POST', RA],
      ['POST', '/api/monitoring'],
    ]) {
      expect(routes, `${method} ${url}`).toEqual(
        expect.arrayContaining([expect.objectContaining({ method, url })]),
      );
    }
  });

  it('W2 the walk fails on unchecked writes', async () => {
    const routes = writeRoutes(appSrc);
    const out = await uncoveredWriteRoutes(
      routes,
      async () => NextResponse.next(),
      await loadMatcher(),
      exceptionPaths(),
    );
    // EZD-1711: every exception path (the tunnel and the Stripe webhook) is left out.
    expect(out).toEqual(
      routes.filter((r) => !exceptionPaths().includes(r.url)).map((r) => `${r.method} ${r.file}`),
    );
    expect(out.length).toBeGreaterThanOrEqual(18);
  });

  it('W3 no stale exception', () => {
    const urls = writeRoutes(appSrc).map((r) => r.url);
    for (const e of SAME_ORIGIN_EXCEPTIONS) {
      expect(urls, e.path).toContain(e.path);
      expect(e.reason.trim().length, e.path).toBeGreaterThan(0);
    }
  });
});

// EZD-1931 (audit 2026-11-23 S7; AC-EZD-1931-1, -2): one gate for /dev and /api/dev. The list of dev pages and
// routes is read from the app folder at test time, so a new dev page is covered without editing this file.
const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'app');

function devUrls(): { file: string; url: string }[] {
  const found: { file: string; url: string }[] = [];
  const walk = (dir: string, segments: string[]) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), [...segments, entry.name]);
        continue;
      }
      if (entry.name !== 'page.tsx' && entry.name !== 'route.ts') continue;
      const url =
        '/' +
        segments
          .filter((s) => !(s.startsWith('(') && s.endsWith(')')))
          .map((s) => (s.startsWith('[') ? 'sample-id' : s))
          .join('/');
      if (
        url === '/dev' ||
        url.startsWith('/dev/') ||
        url === '/api/dev' ||
        url.startsWith('/api/dev/')
      )
        found.push({ file: path.relative(APP_DIR, path.join(dir, entry.name)), url });
    }
  };
  walk(APP_DIR, []);
  return found;
}

describe('EZD-1931 dev pages gate', () => {
  afterEach(() => {
    h.make = null;
    vi.unstubAllEnvs();
    vi.mocked(createSessionClient).mockClear();
  });

  const urls = devUrls();

  it('G1 finds every dev page and route, including app/src/app/dev and app/src/app/api/dev', () => {
    // AC-EZD-1931-1: 32 files under app/src/app/dev and app/src/app/api/dev at the audit.
    const direct = urls.filter((u) => u.file.startsWith('dev/') || u.file.startsWith('api/dev/'));
    expect(direct.length).toBeGreaterThanOrEqual(32);
    expect(urls.map((u) => u.file)).toContain('dev/captcha/stub/route.ts');
    expect(urls.map((u) => u.file)).toContain('dev/cloud-check/read/route.ts');
    expect(urls.map((u) => u.file)).toContain('api/dev/jobs/route.ts');
  });

  for (const vercelEnv of ['production', 'preview']) {
    it(`G2 every dev page and route answers 404 on ${vercelEnv}, before any session read`, async () => {
      vi.stubEnv('VERCEL_ENV', vercelEnv);
      clientWith(async () => WITH_SUB);
      for (const { file, url } of urls) {
        for (const method of ['GET', 'POST']) {
          const res = await proxy(
            new NextRequest(`https://ezdraft.ezcontractorbinder.com${url}`, {
              method,
              headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' },
            }),
          );
          expect(res.status, `${method} ${file} on ${vercelEnv}`).toBe(404);
          expect(res.headers.get('x-middleware-next'), file).toBeNull();
          expect(res.headers.get('location'), file).toBeNull();
        }
      }
      expect(createSessionClient).not.toHaveBeenCalled();
    });
  }

  it('G3 locally (VERCEL_ENV unset or development) dev pages answer as before', async () => {
    for (const vercelEnv of ['', 'development']) {
      vi.stubEnv('VERCEL_ENV', vercelEnv);
      clientWith(async () => WITH_SUB);
      for (const { file, url } of urls) {
        const res = await call(url);
        expect(res.status, `${file} with VERCEL_ENV '${vercelEnv}'`).not.toBe(404);
        expectPassThrough(res);
      }
      // /dev is a public path (server/auth/public-paths.ts), so signed out it still passes through as today.
      clientWith(async () => NO_CLAIMS);
      for (const { url } of urls) expectPassThrough(await call(url));
    }
  });

  it('G4 the matcher sends every dev path to the proxy, dotted ones too', async () => {
    const matches = await loadMatcher();
    for (const { file, url } of urls)
      expect(matches(`http://localhost:3000${url}`), file).toBe(true);
    expect(matches('http://localhost:3000/dev')).toBe(true);
    expect(matches('http://localhost:3000/dev/field-outbox/a.b')).toBe(true);
    expect(matches('http://localhost:3000/dev/x.json')).toBe(true);
    expect(matches('http://localhost:3000/api/dev/model/a.b')).toBe(true);
  });

  it('G5 only whole /dev and /api/dev segments are gated', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    for (const p of [
      '/dev',
      '/dev/',
      '/dev/x.json',
      '/dev/field-outbox/a.b',
      '/api/dev',
      '/api/dev/x',
    ]) {
      expect((await call(p)).status, p).toBe(404);
    }
    clientWith(async () => WITH_SUB);
    for (const p of [
      '/devices',
      '/devx',
      '/api/devx',
      '/api/developer',
      '/projects/dev',
      '/%E0%A4%A',
    ]) {
      const res = await call(p);
      expect(res.status, p).not.toBe(404);
    }
  });
  // Reviewer finding: Next's router matches the decoded path, so an escaped letter must not slip past the gate.
  const ENCODED = [
    '/%64ev/shell',
    '/de%76/captcha/stub',
    '/api/%64ev/jobs',
    '/%61pi/dev/jobs',
    '/%64%65%76',
    '/%64ev/field-outbox/a.b',
    '/%61pi/%64ev/model/a.b',
  ];

  it('G6 percent-escaped dev paths answer 404 on production and preview', async () => {
    for (const vercelEnv of ['production', 'preview']) {
      vi.stubEnv('VERCEL_ENV', vercelEnv);
      clientWith(async () => WITH_SUB);
      for (const p of ENCODED) {
        for (const method of ['GET', 'POST']) {
          const res = await proxy(
            new NextRequest(`https://ezdraft.ezcontractorbinder.com${p}`, { method }),
          );
          expect(res.status, `${method} ${p} on ${vercelEnv}`).toBe(404);
          expect(res.headers.get('x-middleware-next'), p).toBeNull();
        }
      }
      expect(createSessionClient).not.toHaveBeenCalled();
      // Escaped paths that are not dev paths, and one that does not decode, are not gated.
      for (const p of ['/%64evices', '/api/%64eveloper', '/projects/%64ev', '/%E0%A4%A']) {
        expect((await call(p)).status, p).not.toBe(404);
      }
      vi.mocked(createSessionClient).mockClear();
    }
  });

  it('G7 percent-escaped dev paths reach the proxy through the matcher, dotted ones too', async () => {
    const matches = await loadMatcher();
    for (const p of ENCODED) expect(matches(`http://localhost:3000${p}`), p).toBe(true);
    // Static files stay outside the proxy.
    expect(matches('http://localhost:3000/icons/sprite.svg')).toBe(false);
    expect(matches('http://localhost:3000/icons/my%20sprite.svg')).toBe(false);
    // EZD-2166 (X20): a dotted root path that is not a named static file is gated.
    expect(matches('http://localhost:3000/devices.json')).toBe(true);
  });
});

// EZD-1977 (AC-EZD-1977-1; audit 2026-11-24 F2 / U4): the 307 keeps the asked-for page as a same-origin path.
describe('EZD-1977 the sign-in redirect carries the asked-for page', () => {
  afterEach(() => {
    h.make = null;
  });

  it('a deep link keeps its path and query; Projects stays bare', async () => {
    clientWith(async () => NO_CLAIMS);
    expectSignInRedirect(await call('/settings/users'), '/settings/users');
    clientWith(async () => NO_CLAIMS);
    expectSignInRedirect(await call('/projects/p1/field?pack=2'), '/projects/p1/field?pack=2');
    clientWith(async () => NO_CLAIMS);
    expectSignInRedirect(await call('/'));
  });

  it('drops the router _rsc parameter from next', async () => {
    clientWith(async () => NO_CLAIMS);
    expectSignInRedirect(await call('/settings/users?_rsc=abc'), '/settings/users');
  });

  it('a signed-out marker on a deep link keeps it too', async () => {
    clientWith(async () => WITH_SUB);
    const marked = await proxy(
      new NextRequest('http://localhost:3000/settings/users', {
        headers: { cookie: 'ezd_signed_out=1; sb-x-auth-token=a' },
      }),
    );
    expectSignInRedirect(marked, '/settings/users');
  });

  it('a path the browser would read as another host carries no next', async () => {
    clientWith(async () => NO_CLAIMS);
    expectSignInRedirect(await call('//evil.example/x'));
  });
});

// EZD-2022 (AC-EZD-2022-1; audit 2026-11-27 X5): the gate skips only real static file endings. The audit's live
// examples /projects/a.b and /settings/a.b reach the gate; the files a signed-out browser fetches (robots.txt, the
// manifest, the root icons, the service worker, public/ files) stay outside it, so they never 307 to /sign-in.
// AC-EZD-2022-4: unit tests of the matcher change through Next's own matcher; no live service.
describe('EZD-2022 the matcher skips only static file endings', () => {
  it('a page path with a dot in it reaches the gate', async () => {
    const matches = await loadMatcher();
    for (const p of [
      '/projects/a.b',
      '/settings/a.b',
      '/projects/p1/field.x',
      '/a.php',
      '/projects/a.b/c',
    ]) {
      expect(matches(`http://localhost:3000${p}`), p).toBe(true);
    }
  });

  it('static files stay outside the gate', async () => {
    const matches = await loadMatcher();
    for (const p of [
      '/robots.txt',
      '/manifest.webmanifest',
      '/icon.png',
      '/apple-icon.png',
      '/sw.js',
      '/licenses/inter.txt',
      '/icons/sprite.svg',
      '/favicon.ico',
      '/fonts/a.woff2',
      // EZD-1014: the local Draco encoder and decoder of the 3D model export.
      '/draco/draco_decoder.wasm',
    ]) {
      expect(matches(`http://localhost:3000${p}`), p).toBe(false);
    }
  });

  it('every file in public/ ends in a skipped ending', async () => {
    const matches = await loadMatcher();
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map(
        (d) => '/' + path.relative(root, path.join(d.parentPath, d.name)).split(path.sep).join('/'),
      );
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(matches(`http://localhost:3000${encodeURI(f)}`), f).toBe(false);
  });
});

// EZD-1711 (AC-EZD-1711-1, -3; Q-0795): with billing on, a signed-in request reads billing_gate and the billing
// rules decide (server/billing/gate-rules.ts); billing off or a failed read changes nothing.
describe('EZD-1711 billing in the request gate', () => {
  afterEach(() => {
    h.make = null;
    vi.unstubAllEnvs();
  });

  const billingOn = () => {
    vi.stubEnv('STRIPE_MODE', 'stub');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
  };

  function clientWithBilling(answer: { data: unknown; error: unknown }) {
    const rpc = vi.fn(async (_fn: string) => answer);
    h.make = () => ({ auth: { getClaims: async () => WITH_SUB }, rpc });
    return rpc;
  }

  const sameOrigin = (path: string, method: string) =>
    proxy(
      new NextRequest(`http://localhost:3000${path}`, {
        method,
        headers: { 'sec-fetch-site': 'same-origin' },
      }),
    );

  const GRACE = {
    data: { applies: true, mode: 'grace', status: 'unpaid', days_left: 9 },
    error: null,
  };
  const LOCKED = { data: { applies: true, mode: 'locked', status: 'unpaid' }, error: null };
  const PROJECT = '/projects/00000000-0000-4000-8000-000000000000';

  it('B1 billing off: no billing read, a write passes', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
    const rpc = clientWithBilling(GRACE);
    expectPassThrough(await sameOrigin('/api/projects', 'POST'));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('B2 grace: a write to /api is 403 billing_read_only; reads, pages and exports pass', async () => {
    billingOn();
    const rpc = clientWithBilling(GRACE);
    const res = await sameOrigin('/api/projects', 'POST');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: 'billing_read_only', message_key: 'error.billing_read_only' },
    });
    expect(rpc).toHaveBeenCalledWith('billing_gate');
    expectPassThrough(await sameOrigin('/api/projects', 'GET'));
    expectPassThrough(await sameOrigin(PROJECT, 'GET'));
    expectPassThrough(await sameOrigin(`/api${PROJECT}/exports`, 'POST'));
    expect((await sameOrigin(`/api${PROJECT}/lock`, 'POST')).status).toBe(403);
  });

  it('B3 locked: pages go to /, /api is 403 billing_inactive, Projects and Pay now pass', async () => {
    billingOn();
    clientWithBilling(LOCKED);
    const page = await sameOrigin(PROJECT, 'GET');
    expect(page.status).toBe(307);
    expect(new URL(page.headers.get('location') ?? '').pathname).toBe('/');
    expectPassThrough(await sameOrigin('/', 'GET'));
    const api = await sameOrigin('/api/projects', 'GET');
    expect(api.status).toBe(403);
    expect((await api.json()).error.code).toBe('billing_inactive');
    expectPassThrough(await sameOrigin('/api/settings/billing/checkout', 'POST'));
  });

  it('B4 a failed billing read passes the request', async () => {
    billingOn();
    clientWithBilling({ data: null, error: { code: 'XX000', message: 'boom' } });
    expectPassThrough(await sameOrigin('/api/projects', 'POST'));
  });

  it('B5 the Stripe webhook is not refused cross-site', async () => {
    billingOn();
    clientWith(async () => NO_CLAIMS);
    const res = await proxy(
      new NextRequest('http://localhost:3000/api/billing/stripe-webhook', {
        method: 'POST',
        headers: { origin: 'https://stripe.example' },
      }),
    );
    expectPassThrough(res);
  });
});

// EZD-1202 (vault/build/assumptions/EZD-1202.md Settled "Where the page and its data come from"): the client link
// page opens signed out and answers no-store, no-referrer and noindex; other pages do not get those headers.
describe('EZD-1202 client link page', () => {
  afterEach(() => {
    h.make = null;
  });

  it('/c/<token> passes without a session and carries the client link headers', async () => {
    clientWith(async () => NO_CLAIMS);
    const res = await call('/c/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde');
    expectPassThrough(res);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('a signed-in visitor gets the same headers, and other pages do not', async () => {
    clientWith(async () => WITH_SUB);
    const res = await call('/c/not-a-token');
    expectPassThrough(res);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    clientWith(async () => NO_CLAIMS);
    expect((await call('/sign-in')).headers.get('x-robots-tag')).toBeNull();
    clientWith(async () => NO_CLAIMS);
    expectSignInRedirect(await call('/clients'), '/clients');
  });
});

// EZD-2007 (audit 2026-11-27 S2):
// AC-EZD-2007-1, AC-EZD-2007-2, AC-EZD-2007-3. The emailed client link opens with no session on every
// branch of the gate (no session, the signed-out marker, a failing Auth client), never answers 307 to sign-in, and
// carries Referrer-Policy: no-referrer. A signed-in visitor of a locked company is not sent to the paywall either.
describe('EZD-2007 client link is public and its token never leaks', () => {
  const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';
  const LINK = `/c/${TOKEN}`;

  afterEach(() => {
    h.make = null;
    vi.unstubAllEnvs();
  });

  function expectClientPage(res: Response) {
    expectPassThrough(res);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  }

  it('no session: the client page, not sign-in', async () => {
    clientWith(async () => NO_CLAIMS);
    expectClientPage(await call(LINK));
    clientWith(async () => NO_CLAIMS);
    expectClientPage(await call(`${LINK}?lang=es`));
  });

  it('the signed-out marker: the client page, not sign-in', async () => {
    clientWith(async () => WITH_SUB);
    const res = await proxy(
      new NextRequest(`http://localhost:3000${LINK}`, {
        headers: { cookie: 'ezd_signed_out=1; sb-x-auth-token=a' },
      }),
    );
    expectClientPage(res);
  });

  it('a failing Auth client: the client page, not sign-in', async () => {
    throwingClient();
    expectClientPage(await call(LINK));
  });

  it('a gated page is still sent to sign-in, and its next never holds a client link', async () => {
    clientWith(async () => NO_CLAIMS);
    expectSignInRedirect(await call('/projects'), '/projects');
  });

  it('billing locked: a signed-in visitor still gets the client page and its data, with no billing read', async () => {
    vi.stubEnv('STRIPE_MODE', 'stub');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
    const rpc = vi.fn(async (_fn: string) => ({
      data: { applies: true, mode: 'locked', status: 'unpaid' },
      error: null,
    }));
    h.make = () => ({ auth: { getClaims: async () => WITH_SUB }, rpc });
    expectClientPage(await call(LINK));
    // The data route sets its own client link headers (CLIENT_PAGE_HEADERS in the route).
    expectPassThrough(await call(`/api/c/${TOKEN}`));
    expectPassThrough(await call(`/api/c/${TOKEN}/sheets`));
    expect(rpc).not.toHaveBeenCalled();
  });
});

// EZD-2107 (AC-EZD-2107-1, -2; external security audit 2026-12-11 X6): the client link page, /sign-in and the
// sign-up pages get a script policy with a per-request nonce, on the request (where Next reads the nonce for its
// script tags; a gate's request header shows on its answer as x-middleware-request-<name>) and on the answer.
describe('EZD-2107 script policy with a per-request nonce', () => {
  afterEach(() => {
    h.make = null;
  });

  const POLICY =
    /^script-src 'nonce-([A-Za-z0-9+/]{22}==)' 'strict-dynamic'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'$/;

  it('each covered page answers with the policy, names it and the nonce on the request, and no two nonces match', async () => {
    const seen = new Set<string>();
    for (const p of ['/sign-in', '/sign-up', '/sign-up/tok', '/c/tok', '/c', '/sign-in']) {
      clientWith(async () => NO_CLAIMS);
      const res = await call(p);
      expectPassThrough(res);
      const policy = res.headers.get('content-security-policy') ?? '';
      expect(policy, p).toMatch(POLICY);
      expect(policy).not.toContain('unsafe');
      const nonce = POLICY.exec(policy)![1];
      expect(res.headers.get('x-middleware-request-content-security-policy'), p).toBe(policy);
      expect(res.headers.get('x-middleware-request-x-nonce'), p).toBe(nonce);
      seen.add(nonce);
    }
    expect(seen.size).toBe(6);
  });

  it('a percent-escaped spelling of a covered page gets the policy too (signed out it is sent to sign-in)', async () => {
    clientWith(async () => NO_CLAIMS);
    const out = await call('/%73ign-in');
    expect(out.status).toBe(307);
    expect(out.headers.get('content-security-policy')).toMatch(POLICY);
    clientWith(async () => WITH_SUB);
    const signedIn = await call('/%73ign-in');
    expectPassThrough(signedIn);
    const policy = signedIn.headers.get('content-security-policy') ?? '';
    expect(policy).toMatch(POLICY);
    expect(signedIn.headers.get('x-middleware-request-x-nonce')).toBe(POLICY.exec(policy)![1]);
  });

  it('a signed-in visitor and a signed-out-marked request get the policy too; the client link headers stay', async () => {
    clientWith(async () => WITH_SUB);
    expect((await call('/sign-in')).headers.get('content-security-policy')).toMatch(POLICY);
    const marked = await proxy(
      new NextRequest('http://localhost:3000/c/tok', { headers: { cookie: 'ezd_signed_out=1' } }),
    );
    expect(marked.headers.get('content-security-policy')).toMatch(POLICY);
    expect(marked.headers.get('x-robots-tag')).toBe('noindex');
    expect(marked.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it("a caller's own nonce is replaced on a covered page", async () => {
    clientWith(async () => NO_CLAIMS);
    const res = await proxy(
      new NextRequest('http://localhost:3000/sign-in', {
        headers: { 'x-nonce': 'planted', 'content-security-policy': "script-src 'nonce-planted'" },
      }),
    );
    const policy = res.headers.get('content-security-policy') ?? '';
    expect(policy).toMatch(POLICY);
    expect(policy).not.toContain('planted');
    expect(res.headers.get('x-middleware-request-x-nonce')).toBe(POLICY.exec(policy)![1]);
    expect(res.headers.get('x-middleware-request-content-security-policy')).toBe(policy);
  });

  it('other pages and /api get no script policy from the gate', async () => {
    for (const p of ['/', '/projects', '/api/profile', '/api/c/tok', '/api/invite/tok']) {
      clientWith(async () => WITH_SUB);
      const res = await call(p);
      expect(res.headers.get('content-security-policy'), p).toBeNull();
      expect(res.headers.get('x-middleware-request-x-nonce'), p).toBeNull();
    }
  });
});

// EZD-2166 (AC-EZD-2166-1, AC-EZD-2166-3 the matcher cases; external security audit 2026-12-17 X20): a page path
// that ends in a static ending (.json, .js, .css and the rest) reaches the gate and is sent to sign-in like /projects;
// static endings skip the gate only under the static folders and for the named root files. Expected values: the
// acceptance criteria and the audit's fix (/projects/a.json and /settings/a.css in the matcher test).
describe('EZD-2166 page paths with a static ending reach the gate', () => {
  afterEach(() => {
    h.make = null;
  });

  const PAGE_PATHS = [
    '/projects/a.json',
    '/projects/a.js',
    '/projects/a.css',
    '/settings/a.css',
    '/projects/a.png',
    '/projects/a.txt',
    '/projects/a.map',
    '/projects/a.wasm',
    '/projects/p1/field.webmanifest',
    '/a.json',
    '/sw.json',
    '/robots.txt.js',
    '/icons.json',
    '/projects/icons/a.svg',
  ];

  it('the matcher sends them to the gate', async () => {
    const matches = await loadMatcher();
    for (const p of PAGE_PATHS) expect(matches(`http://localhost:3000${p}`), p).toBe(true);
  });

  it('signed out they are sent to sign-in with next, as /projects is', async () => {
    for (const p of ['/projects/a.json', '/projects/a.js', '/projects/a.css', '/settings/a.css']) {
      clientWith(async () => NO_CLAIMS);
      expectSignInRedirect(await call(p), p);
    }
  });

  it('static files, icons, fonts, the manifest, robots, the sitemap and the service worker skip the gate', async () => {
    const matches = await loadMatcher();
    for (const p of [
      '/_next/static/chunks/app.js',
      '/_next/static/css/app.css',
      '/_next/static/media/inter.woff2',
      '/_next/static/chunks/app.js.map',
      '/_next/image?url=%2Ficon.png&w=64&q=75',
      '/icons/sprite.svg',
      '/app-icons/icon-192.png',
      '/fonts/a.woff2',
      '/draco/draco_wasm_wrapper.js',
      '/licenses/heic-to.txt',
      '/favicon.ico',
      '/icon.png',
      '/apple-icon.png',
      '/manifest.webmanifest',
      '/robots.txt',
      '/sitemap.xml',
      '/sw.js',
    ]) {
      expect(matches(`http://localhost:3000${p}`), p).toBe(false);
    }
  });
});

// EZD-2166 (AC-EZD-2166-2, AC-EZD-2166-3 the three pages' headers; audit 2026-12-17 X19): /invite, /auth/confirm
// and /terms answer with the nonce policy
// of the sign-in page, a new nonce each request, and the nonce is on the request for the render.
describe('EZD-2166 script policy on /invite, /auth/confirm and /terms', () => {
  afterEach(() => {
    h.make = null;
  });

  const POLICY =
    /^script-src 'nonce-([A-Za-z0-9+/]{22}==)' 'strict-dynamic'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'$/;

  it('each page answers with the policy, signed out and signed in, and two requests differ', async () => {
    for (const p of [
      '/invite/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde',
      '/auth/confirm?token_hash=abc&type=magiclink',
      '/terms',
    ]) {
      for (const claims of [NO_CLAIMS, WITH_SUB]) {
        clientWith(async () => claims);
        const first = await call(p);
        expectPassThrough(first);
        const a = first.headers.get('content-security-policy') ?? '';
        expect(a, p).toMatch(POLICY);
        // The request the page renders carries the same nonce and policy.
        expect(first.headers.get('x-middleware-request-x-nonce'), p).toBe(POLICY.exec(a)![1]);
        expect(first.headers.get('x-middleware-request-content-security-policy'), p).toBe(a);
        clientWith(async () => claims);
        const b = (await call(p)).headers.get('content-security-policy') ?? '';
        expect(b, p).toMatch(POLICY);
        expect(POLICY.exec(b)![1], p).not.toBe(POLICY.exec(a)![1]);
      }
    }
  });
});
