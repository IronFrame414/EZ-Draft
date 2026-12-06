// EZD-1603 (phase-16 EZD-1603 "The fetch refuses private and local addresses"; vault/build/assumptions/EZD-1603.md
// Settled "The fetch refuses private and local addresses ...", "Limits the spec does not give"): the server's reader
// for a page link a member pastes (S09 Product page URL) and for the image found on it. http and https only, ports 80
// and 443, no user name or password in the link. The host is resolved once and every address it gives is checked;
// the connection goes to the checked address (the lookup is pinned, no second lookup), every redirect hop (at most 5)
// is checked again, and the body has a byte cap and a time limit. EZD-711's appraiser reader
// (server/property-record/import.ts) fetches only a fixed list of appraiser hosts, so it needs no address check; this
// reader is for any host, and reuses its page text (pageText) rather than a second copy.
//
// Tests: a unit test passes its own resolver and transport. The browser tests serve a recorded page from a fixture
// server on 127.0.0.1: a loopback address (only loopback, on any port) is let through when VERCEL_ENV is not
// production and AI_MODE is stub, the test env flag the Playwright server sets (server/ai/config.ts never allows stub
// in production). Production ignores it.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';

export const PAGE_REDIRECTS_MAX = 5;
export const PAGE_URL_MAX = 2048;
// EZD-1608 (Settled "What Refresh reads and compares": 404/410 counts as discontinued).
export const GONE_STATUS: ReadonlySet<number> = new Set([404, 410]);

export type PageReadError = 'page_refused' | 'page_blocked' | 'page_too_big' | 'page_failed';

export type Resolved = { address: string; family: 4 | 6 };
export type Resolver = (host: string) => Promise<Resolved[]>;

export type TransportResponse = {
  status: number;
  headers: Record<string, string | undefined>;
  body: AsyncIterable<Uint8Array>;
  cancel(): void;
};
export type Transport = (req: {
  url: URL;
  address: string;
  family: 4 | 6;
  accept: string;
  signal: AbortSignal;
}) => Promise<TransportResponse>;

export type PageFetchResult =
  | { ok: true; url: string; contentType: string; body: Uint8Array }
  // EZD-1608: `status` when the page answered 404 or 410 (gone).
  | { ok: false; code: PageReadError; status?: number };

type Env = Record<string, string | undefined>;

// ---- Addresses ------------------------------------------------------------------------------------------------

function ipv4Value(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let v = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    v = v * 256 + n;
  }
  return v;
}

const V4_REFUSED: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8], // unspecified, "this network"
  ['10.0.0.0', 8], // RFC 1918
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local
  ['172.16.0.0', 12], // RFC 1918
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.168.0.0', 16], // RFC 1918
  ['198.18.0.0', 15], // benchmarking
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
];

function inV4(v: number, base: string, bits: number): boolean {
  const b = ipv4Value(base)!;
  const size = 2 ** (32 - bits);
  return Math.floor(v / size) === Math.floor(b / size);
}

function v4Refused(v: number): boolean {
  return V4_REFUSED.some(([base, bits]) => inV4(v, base, bits));
}

// Eight 16-bit groups, or null when not an IPv6 address.
function ipv6Groups(raw: string): number[] | null {
  let ip = raw.toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  const zone = ip.indexOf('%');
  if (zone >= 0) ip = ip.slice(0, zone);
  if (!ip.includes(':')) return null;
  // A dotted IPv4 tail (::ffff:10.0.0.1) becomes its two hex groups.
  const lastColon = ip.lastIndexOf(':');
  const last = ip.slice(lastColon + 1);
  if (last.includes('.')) {
    const v = ipv4Value(last);
    if (v === null) return null;
    ip = `${ip.slice(0, lastColon + 1)}${Math.floor(v / 65536).toString(16)}:${(v % 65536).toString(16)}`;
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const parse = (s: string) => (s === '' ? [] : s.split(':'));
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  const groups: number[] = [];
  for (const g of all) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    groups.push(Number.parseInt(g, 16));
  }
  return groups.length === 8 ? groups : null;
}

/**
 * True for an address the reader never connects to: loopback, private (RFC 1918), link-local (169.254/16,
 * fe80::/10), carrier-grade NAT (100.64/10), unique-local (fc00::/7), unspecified, multicast and the IPv4-mapped,
 * IPv4-compatible and NAT64 forms of a refused IPv4 address. Anything that is not an IP address is refused too.
 */
export function isRefusedAddress(ip: string): boolean {
  const v4 = ipv4Value(ip);
  if (v4 !== null) return v4Refused(v4);
  const g = ipv6Groups(ip);
  if (g === null) return true;
  const zeroPrefix = (n: number) => g.slice(0, n).every((x) => x === 0);
  const embedded = g[6] * 65536 + g[7];
  if (zeroPrefix(8)) return true; // ::
  if (zeroPrefix(7) && g[7] === 1) return true; // ::1
  if (zeroPrefix(5) && g[5] === 0xffff) return v4Refused(embedded); // ::ffff:a.b.c.d
  if (zeroPrefix(6)) return true; // ::a.b.c.d (IPv4-compatible, deprecated)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4Refused(embedded); // 64:ff9b::/96
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
  return false;
}

export function isLoopbackAddress(ip: string): boolean {
  const v4 = ipv4Value(ip);
  if (v4 !== null) return inV4(v4, '127.0.0.0', 8);
  const g = ipv6Groups(ip);
  if (g === null) return false;
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true;
  return g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff && inV4(g[6] * 65536 + g[7], '127.0.0.0', 8);
}

/** The test allowance: loopback is reachable only outside production with the stub AI mode set. */
export function loopbackAllowed(env: Env): boolean {
  return env.VERCEL_ENV !== 'production' && env.AI_MODE === 'stub';
}

// ---- Links ----------------------------------------------------------------------------------------------------

/** The link as a URL the reader may try (http or https, ports 80 and 443, no user name or password), else null. */
export function pageUrl(raw: string): URL | null {
  const value = raw.trim();
  if (value === '' || value.length > PAGE_URL_MAX) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.hostname === '') return null;
  url.hash = '';
  return url;
}

function portAllowed(url: URL): boolean {
  return url.port === '' || url.port === '80' || url.port === '443';
}

const bareHost = (url: URL) => url.hostname.replace(/^\[|\]$/g, '');

// ---- Defaults -------------------------------------------------------------------------------------------------

export const systemResolver: Resolver = async (host) => {
  const found = await dns.promises.lookup(host, { all: true, verbatim: true });
  return found.map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));
};

// node:http / node:https to the checked address. The lookup answers with that address only, so the socket never
// resolves the name again; TLS still checks the certificate against the host name.
export const nodeTransport: Transport = ({ url, address, family, accept, signal }) =>
  new Promise((resolve, reject) => {
    const pinned: LookupFunction = (_host, options, cb) => {
      if ((options as { all?: boolean }).all) {
        (cb as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [
          { address, family },
        ]);
      } else cb(null, address, family);
    };
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(
      {
        protocol: url.protocol,
        host: bareHost(url),
        port: url.port === '' ? undefined : Number(url.port),
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: { accept, 'user-agent': 'EZDraft/1.0 (product page reader)' },
        lookup: pinned,
        servername: url.protocol === 'https:' ? bareHost(url) : undefined,
        signal,
      },
      (res) => {
        const headers: Record<string, string | undefined> = {};
        for (const [k, v] of Object.entries(res.headers)) headers[k] = Array.isArray(v) ? v.join(', ') : v;
        resolve({
          status: res.statusCode ?? 0,
          headers,
          body: res as AsyncIterable<Uint8Array>,
          cancel: () => res.destroy(),
        });
      },
    );
    req.on('error', reject);
    req.end();
  });

// ---- Reading --------------------------------------------------------------------------------------------------

const BLOCKED_STATUS = new Set([401, 403, 407, 429, 451, 503]);

async function readBody(
  res: TransportResponse,
  maxBytes: number,
): Promise<Uint8Array | 'too_big'> {
  const declared = Number(res.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) {
    res.cancel();
    return 'too_big';
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      res.cancel();
      return 'too_big';
    }
    chunks.push(chunk);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

export type FetchGuardedOptions = {
  // The accept header and the content types taken (a regex on the content-type header).
  accept: string;
  types: RegExp;
  maxBytes: number;
  timeoutMs: number;
  signal?: AbortSignal;
  env?: Env;
  resolve?: Resolver;
  transport?: Transport;
};

/** One guarded GET, following at most 5 redirects, each checked again. Never throws. */
export async function fetchGuarded(raw: string, opts: FetchGuardedOptions): Promise<PageFetchResult> {
  const env = opts.env ?? process.env;
  const resolve = opts.resolve ?? systemResolver;
  const transport = opts.transport ?? nodeTransport;
  const timeout = AbortSignal.timeout(Math.max(1, opts.timeoutMs));
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  let url = pageUrl(raw);
  if (url === null) return { ok: false, code: 'page_refused' };
  try {
    for (let hop = 0; hop <= PAGE_REDIRECTS_MAX; hop++) {
      let found: Resolved[];
      try {
        found = await resolve(bareHost(url));
      } catch {
        return { ok: false, code: 'page_failed' };
      }
      if (found.length === 0) return { ok: false, code: 'page_failed' };
      const allowLoopback = loopbackAllowed(env) && found.every((a) => isLoopbackAddress(a.address));
      if (!allowLoopback) {
        if (!portAllowed(url)) return { ok: false, code: 'page_refused' };
        if (found.some((a) => isRefusedAddress(a.address))) return { ok: false, code: 'page_refused' };
      }
      const target = found[0];
      const res = await transport({ url, address: target.address, family: target.family, accept: opts.accept, signal });
      if (res.status >= 300 && res.status < 400) {
        res.cancel();
        const location = res.headers.location;
        if (!location) return { ok: false, code: 'page_failed' };
        let next: URL | null;
        try {
          next = pageUrl(new URL(location, url).toString());
        } catch {
          next = null;
        }
        if (next === null) return { ok: false, code: 'page_refused' };
        url = next;
        continue;
      }
      if (res.status !== 200) {
        res.cancel();
        // EZD-1608: a page gone (404, 410) names its status, so a price check can tell it from a block.
        return {
          ok: false,
          code: BLOCKED_STATUS.has(res.status) || (res.status >= 400 && res.status < 500) ? 'page_blocked' : 'page_failed',
          ...(GONE_STATUS.has(res.status) ? { status: res.status } : {}),
        };
      }
      const contentType = res.headers['content-type'] ?? '';
      if (!opts.types.test(contentType)) {
        res.cancel();
        return { ok: false, code: 'page_failed' };
      }
      const body = await readBody(res, opts.maxBytes);
      if (body === 'too_big') return { ok: false, code: 'page_too_big' };
      return { ok: true, url: url.toString(), contentType, body };
    }
    return { ok: false, code: 'page_failed' };
  } catch {
    return { ok: false, code: 'page_failed' };
  }
}
