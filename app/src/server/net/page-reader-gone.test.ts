// EZD-1608 (vault/build/assumptions/EZD-1608.md Settled "What Refresh reads and compares": "404/410 ... counts as
// discontinued; a blocked page is 'couldn't check'"): the page reader names a 404 or 410 status with its error, and
// only those. No network: a fixed resolver and a stub transport.
import { describe, expect, it } from 'vitest';
import { fetchGuarded, type Resolver, type TransportResponse } from './page-reader';

const HTML = { accept: 'text/html', types: /^text\/html/i, maxBytes: 1000, timeoutMs: 5000, env: {} };
const resolve: Resolver = async () => [{ address: '93.184.216.34', family: 4 }];
const reply = (status: number): TransportResponse => ({
  status,
  headers: { 'content-type': 'text/html' },
  body: (async function* () {
    yield new TextEncoder().encode('gone');
  })(),
  cancel: () => undefined,
});
const read = (status: number) =>
  fetchGuarded('https://shop.example.com/p', { ...HTML, resolve, transport: async () => reply(status) });

describe('EZD-1608 page reader: a page gone', () => {
  it('answers 404 and 410 as blocked with their status', async () => {
    expect(await read(404)).toEqual({ ok: false, code: 'page_blocked', status: 404 });
    expect(await read(410)).toEqual({ ok: false, code: 'page_blocked', status: 410 });
  });

  it('names no status for a block or a server error', async () => {
    expect(await read(403)).toEqual({ ok: false, code: 'page_blocked' });
    expect(await read(500)).toEqual({ ok: false, code: 'page_failed' });
  });
});
