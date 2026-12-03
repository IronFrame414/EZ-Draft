// EZD-1603 (phase-16 EZD-1603 "The fetch refuses private and local addresses"; vault/build/assumptions/EZD-1603.md
// Settled "... Unit tests cover each refused range ... a test proves production ignores it"). Expected values: the
// ranges named in that row (RFC 1918, RFC 3927 link-local, RFC 6598 carrier-grade NAT, RFC 4193 unique-local, RFC 4291
// loopback, unspecified, multicast and IPv4-mapped). No live network: a stub resolver and transport, and one loopback
// server for the real transport.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fetchGuarded,
  isRefusedAddress,
  loopbackAllowed,
  pageUrl,
  type Resolver,
  type Transport,
  type TransportResponse,
} from './page-reader';

const HTML = { accept: 'text/html', types: /^text\/html/i, maxBytes: 1000, timeoutMs: 5000 };
const PUBLIC = '93.184.216.34';
const TEST_ENV = { AI_MODE: 'stub' };

function bodyOf(text: string): AsyncIterable<Uint8Array> {
  return (async function* () {
    yield new TextEncoder().encode(text);
  })();
}

function reply(status: number, headers: Record<string, string>, text = ''): TransportResponse {
  return { status, headers, body: bodyOf(text), cancel: () => undefined };
}

const fixed =
  (map: Record<string, string>): Resolver =>
  async (host) => {
    const a = map[host];
    if (!a) throw new Error('ENOTFOUND');
    return [{ address: a, family: a.includes(':') ? 6 : 4 }];
  };

describe('EZD-1603 page reader: refused addresses', () => {
  it.each([
    ['127.0.0.1', 'loopback'],
    ['127.255.0.9', 'loopback /8'],
    ['10.0.0.1', 'RFC 1918 10/8'],
    ['172.16.0.1', 'RFC 1918 172.16/12'],
    ['172.31.255.254', 'RFC 1918 172.16/12 top'],
    ['192.168.1.1', 'RFC 1918 192.168/16'],
    ['169.254.169.254', 'link-local (cloud metadata)'],
    ['100.64.0.1', 'carrier-grade NAT'],
    ['100.127.255.255', 'carrier-grade NAT top'],
    ['0.0.0.0', 'unspecified'],
    ['224.0.0.1', 'multicast'],
    ['239.255.255.250', 'multicast'],
    ['255.255.255.255', 'broadcast'],
    ['::', 'unspecified v6'],
    ['::1', 'loopback v6'],
    ['fe80::1', 'link-local v6'],
    ['febf::1', 'link-local v6 top of fe80::/10'],
    ['fc00::1', 'unique-local'],
    ['fd12:3456::1', 'unique-local fd'],
    ['ff02::1', 'multicast v6'],
    ['::ffff:127.0.0.1', 'IPv4-mapped loopback'],
    ['::ffff:10.0.0.1', 'IPv4-mapped private'],
    ['::ffff:a9fe:a9fe', 'IPv4-mapped link-local, hex form'],
    ['::ffff:192.168.0.1', 'IPv4-mapped private'],
    ['not-an-ip', 'not an address'],
  ])('%s is refused (%s)', (ip) => {
    expect(isRefusedAddress(ip)).toBe(true);
  });

  it.each([PUBLIC, '8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:93.184.216.34'])(
    '%s is a public address',
    (ip) => {
      expect(isRefusedAddress(ip)).toBe(false);
    },
  );
});

describe('EZD-1603 page reader: links', () => {
  it('takes http and https only, with no user name or password', () => {
    expect(pageUrl('https://shop.example.com/p/1')?.hostname).toBe('shop.example.com');
    expect(pageUrl('http://shop.example.com/p/1')?.protocol).toBe('http:');
    expect(pageUrl('shop.example.com/p/1')?.protocol).toBe('https:');
    expect(pageUrl('ftp://shop.example.com/p')).toBeNull();
    expect(pageUrl('file:///etc/passwd')).toBeNull();
    expect(pageUrl('https://user:pw@shop.example.com/')).toBeNull();
    expect(pageUrl('')).toBeNull();
  });

  it('refuses a port other than 80 and 443', async () => {
    const transport: Transport = async () => reply(200, { 'content-type': 'text/html' }, 'x');
    const r = await fetchGuarded('https://shop.example.com:8443/p', {
      ...HTML,
      env: {},
      resolve: fixed({ 'shop.example.com': PUBLIC }),
      transport,
    });
    expect(r).toEqual({ ok: false, code: 'page_refused' });
  });
});

describe('EZD-1603 page reader: fetch', () => {
  it('connects to the address it checked, once resolved', async () => {
    let lookups = 0;
    const seen: string[] = [];
    const resolve: Resolver = async () => {
      lookups += 1;
      return [{ address: PUBLIC, family: 4 }];
    };
    const transport: Transport = async ({ address }) => {
      seen.push(address);
      return reply(200, { 'content-type': 'text/html; charset=utf-8' }, '<p>ok</p>');
    };
    const r = await fetchGuarded('https://shop.example.com/p', { ...HTML, env: {}, resolve, transport });
    expect(r.ok).toBe(true);
    expect(lookups).toBe(1);
    expect(seen).toEqual([PUBLIC]);
  });

  it('refuses a host that resolves to a private address, and one with any private address', async () => {
    const transport: Transport = async () => {
      throw new Error('must not connect');
    };
    expect(
      await fetchGuarded('https://intranet.example.com/', {
        ...HTML,
        env: {},
        resolve: fixed({ 'intranet.example.com': '10.1.2.3' }),
        transport,
      }),
    ).toEqual({ ok: false, code: 'page_refused' });
    const mixed: Resolver = async () => [
      { address: PUBLIC, family: 4 },
      { address: '192.168.0.5', family: 4 },
    ];
    expect(await fetchGuarded('https://mixed.example.com/', { ...HTML, env: {}, resolve: mixed, transport })).toEqual({
      ok: false,
      code: 'page_refused',
    });
  });

  it('checks every redirect hop again', async () => {
    const transport: Transport = async ({ url }) =>
      url.hostname === 'shop.example.com'
        ? reply(302, { location: 'http://metadata.example.com/latest' })
        : reply(200, { 'content-type': 'text/html' }, 'secret');
    const r = await fetchGuarded('https://shop.example.com/p', {
      ...HTML,
      env: {},
      resolve: fixed({ 'shop.example.com': PUBLIC, 'metadata.example.com': '169.254.169.254' }),
      transport,
    });
    expect(r).toEqual({ ok: false, code: 'page_refused' });
  });

  it('follows at most 5 redirects', async () => {
    let n = 0;
    const transport: Transport = async () => {
      n += 1;
      return reply(301, { location: `/hop${n}` });
    };
    const r = await fetchGuarded('https://shop.example.com/p', {
      ...HTML,
      env: {},
      resolve: fixed({ 'shop.example.com': PUBLIC }),
      transport,
    });
    expect(r).toEqual({ ok: false, code: 'page_failed' });
    expect(n).toBe(6);
  });

  it('answers a 403 as blocked and a body over the cap as too big', async () => {
    const resolve = fixed({ 'shop.example.com': PUBLIC });
    expect(
      await fetchGuarded('https://shop.example.com/p', {
        ...HTML,
        env: {},
        resolve,
        transport: async () => reply(403, { 'content-type': 'text/html' }, 'Access denied'),
      }),
    ).toEqual({ ok: false, code: 'page_blocked' });
    expect(
      await fetchGuarded('https://shop.example.com/p', {
        ...HTML,
        env: {},
        resolve,
        transport: async () => reply(200, { 'content-type': 'text/html' }, 'x'.repeat(1001)),
      }),
    ).toEqual({ ok: false, code: 'page_too_big' });
    expect(
      await fetchGuarded('https://shop.example.com/p', {
        ...HTML,
        env: {},
        resolve,
        transport: async () => reply(200, { 'content-type': 'text/html', 'content-length': '5000000' }),
      }),
    ).toEqual({ ok: false, code: 'page_too_big' });
  });

  it('refuses a content type it was not asked for', async () => {
    const r = await fetchGuarded('https://shop.example.com/p', {
      ...HTML,
      env: {},
      resolve: fixed({ 'shop.example.com': PUBLIC }),
      transport: async () => reply(200, { 'content-type': 'image/svg+xml' }, '<svg/>'),
    });
    expect(r).toEqual({ ok: false, code: 'page_failed' });
  });
});

describe('EZD-1603 page reader: the test loopback allowance', () => {
  it('is on only with AI_MODE stub outside production', () => {
    expect(loopbackAllowed({ AI_MODE: 'stub' })).toBe(true);
    expect(loopbackAllowed({ AI_MODE: 'stub', VERCEL_ENV: 'preview' })).toBe(true);
    expect(loopbackAllowed({ AI_MODE: 'stub', VERCEL_ENV: 'production' })).toBe(false);
    expect(loopbackAllowed({})).toBe(false);
    expect(loopbackAllowed({ AI_MODE: 'live' })).toBe(false);
  });

  it('still refuses private addresses that are not loopback', async () => {
    const r = await fetchGuarded('http://router.example.com/', {
      ...HTML,
      env: TEST_ENV,
      resolve: fixed({ 'router.example.com': '192.168.0.1' }),
      transport: async () => reply(200, { 'content-type': 'text/html' }, 'x'),
    });
    expect(r).toEqual({ ok: false, code: 'page_refused' });
  });

  describe('with a loopback server', () => {
    let server: http.Server;
    let port = 0;
    beforeAll(async () => {
      server = http.createServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<h1>Fixture</h1>');
      });
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      port = (server.address() as AddressInfo).port;
    });
    afterAll(async () => {
      await new Promise<void>((done) => server.close(() => done()));
    });

    it('reads the loopback page through the real transport in the test env', async () => {
      const r = await fetchGuarded(`http://127.0.0.1:${port}/page`, { ...HTML, env: TEST_ENV });
      expect(r.ok).toBe(true);
      if (r.ok) expect(new TextDecoder().decode(r.body)).toBe('<h1>Fixture</h1>');
    });

    it('production ignores the allowance', async () => {
      const r = await fetchGuarded(`http://127.0.0.1:${port}/page`, {
        ...HTML,
        env: { ...TEST_ENV, VERCEL_ENV: 'production' },
      });
      expect(r).toEqual({ ok: false, code: 'page_refused' });
    });

    it('without the test flag, loopback is refused', async () => {
      const r = await fetchGuarded(`http://127.0.0.1:${port}/page`, { ...HTML, env: {} });
      expect(r).toEqual({ ok: false, code: 'page_refused' });
    });
  });
});
