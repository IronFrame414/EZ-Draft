// EZD-2189: the server read hold (server-read-hold.mjs). Expected values: the rule in that file's header (only a GET
// of `/rest/v1/<table>` whose `select` lists the held column and whose bearer token names the held company waits,
// until the hold file is gone or the limit passes; every other request passes untouched), PostgREST's `select`
// syntax (`alias:column`, `column::cast`) and the session token's `tenant_id` claim (session-claims.ts). The host is
// a placeholder: the hold looks only at the path, never the host or port.
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  holdMatches,
  holdServerRead,
  installServerReadHold,
  readHolds,
  selectedColumns,
  tenantOf,
} from './server-read-hold.mjs';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const HOST = 'http://supabase.test';
const REST = `${HOST}/rest/v1`;

const bearer = (claims: object) =>
  `Bearer ${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const A = bearer({ sub: 'a', tenant_id: TENANT_A });
const B = bearer({ sub: 'b', tenant_id: TENANT_B });
const HOLD = { tenantId: TENANT_A, table: 'tenant', column: 'defaults' };

const dirs: string[] = [];
function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'ezd-2189-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// A fake real fetch that records the URLs it was called with, in order.
function installOver(dir: string, options: { maxMs?: number } = {}) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: string) => {
    calls.push(input);
    return new Response('ok');
  });
  installServerReadHold({ dir, pollMs: 5, ...options });
  return calls;
}

const turn = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('EZD-2189 server read hold', () => {
  it('reads the tenant_id claim of a bearer token, and null for anything else', () => {
    expect(tenantOf(A)).toBe(TENANT_A);
    expect(tenantOf(bearer({ sub: 'x' }))).toBeNull();
    expect(tenantOf('Bearer not-a-jwt')).toBeNull();
    expect(tenantOf('Bearer a.%%%.c')).toBeNull();
    expect(tenantOf(null)).toBeNull();
    expect(tenantOf(undefined)).toBeNull();
  });

  it('lists the columns of a select, through aliases and casts', () => {
    expect(selectedColumns('name,logo_path,license_no,contact')).toEqual([
      'name',
      'logo_path',
      'license_no',
      'contact',
    ]);
    expect(selectedColumns('id, label:name, defaults::text')).toEqual(['id', 'name', 'defaults']);
    expect(selectedColumns('')).toEqual([]);
    expect(selectedColumns(null)).toEqual([]);
  });

  it("matches only a GET of the held table column by the held company's token", () => {
    const read = { method: 'GET', url: `${REST}/tenant?select=defaults`, authorization: A };
    expect(holdMatches(HOLD, read)).toBe(true);
    expect(holdMatches(HOLD, { ...read, method: 'get' })).toBe(true);
    expect(holdMatches(HOLD, { ...read, url: `${REST}/tenant?select=id%2Cdefaults&id=eq.1` })).toBe(true);
    // The Settings shell's own read of the same table (shell-data.ts) is another column: never held.
    expect(holdMatches(HOLD, { ...read, url: `${REST}/tenant?select=id%2Cname` })).toBe(false);
    expect(holdMatches(HOLD, { ...read, url: `${REST}/tenant` })).toBe(false);
    expect(holdMatches(HOLD, { ...read, authorization: B })).toBe(false);
    expect(holdMatches(HOLD, { ...read, authorization: null })).toBe(false);
    expect(holdMatches(HOLD, { ...read, method: 'PATCH' })).toBe(false);
    expect(holdMatches(HOLD, { ...read, url: `${REST}/tenant_other?select=defaults` })).toBe(false);
    expect(holdMatches(HOLD, { ...read, url: `${REST}/rpc/tenant?select=defaults` })).toBe(false);
    expect(holdMatches(HOLD, { ...read, url: `${HOST}/auth/v1/user` })).toBe(false);
    expect(holdMatches(HOLD, { ...read, url: 'not a url' })).toBe(false);
  });

  it('writes one whole hold file and removes it on release (twice is safe)', () => {
    const dir = tempDir();
    const release = holdServerRead(dir, HOLD);
    expect(readHolds(dir).map(({ tenantId, table, column }) => ({ tenantId, table, column }))).toEqual([
      HOLD,
    ]);
    expect(readdirSync(dir).filter((n) => !n.endsWith('.json'))).toEqual([]);
    release();
    release();
    expect(readHolds(dir)).toEqual([]);
  });

  it('refuses a table or column name that is not a plain name', () => {
    expect(() => holdServerRead(tempDir(), { ...HOLD, table: '../x' })).toThrow(
      'not a table name: ../x',
    );
    expect(() => holdServerRead(tempDir(), { ...HOLD, column: 'a,b' })).toThrow(
      'not a column name: a,b',
    );
  });

  it('skips files that are not a whole hold, and a missing folder is no holds', () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, 'half.json'), '{"tenantId":');
    writeFileSync(path.join(dir, 'other.json'), '{"table":"tenant","column":"defaults"}');
    writeFileSync(path.join(dir, 'x.draft'), JSON.stringify(HOLD));
    expect(readHolds(dir)).toEqual([]);
    expect(readHolds(path.join(dir, 'missing'))).toEqual([]);
  });

  it("holds the company's read until release, and lets every other request through at once", async () => {
    const dir = tempDir();
    const calls = installOver(dir);
    const release = holdServerRead(dir, HOLD);
    const heldUrl = `${REST}/tenant?select=defaults`;
    let answered = false;
    const held = fetch(heldUrl, { headers: { Authorization: A } }).then((r) => {
      answered = true;
      return r;
    });
    // Another company, another column, another table and a write all pass while it waits.
    await fetch(`${REST}/tenant?select=defaults`, { headers: { Authorization: B } });
    await fetch(`${REST}/tenant?select=id%2Cname`, { headers: new Headers({ authorization: A }) });
    await fetch(`${REST}/project?select=id`, { headers: { Authorization: A } });
    await fetch(`${REST}/tenant?id=eq.1`, { method: 'PATCH', headers: { Authorization: A } });
    await turn(40);
    expect(answered).toBe(false);
    expect(calls).toEqual([
      `${REST}/tenant?select=defaults`,
      `${REST}/tenant?select=id%2Cname`,
      `${REST}/project?select=id`,
      `${REST}/tenant?id=eq.1`,
    ]);
    release();
    expect(await (await held).text()).toBe('ok');
    expect(calls.at(-1)).toBe(heldUrl);
  });

  it('holds a read made with a Request object', async () => {
    const dir = tempDir();
    const calls: unknown[] = [];
    vi.stubGlobal('fetch', async (input: unknown) => {
      calls.push(input);
      return new Response('ok');
    });
    installServerReadHold({ dir, pollMs: 5 });
    const release = holdServerRead(dir, HOLD);
    const pending = fetch(
      new Request(`${REST}/tenant?select=defaults`, { headers: { Authorization: A } }),
    );
    await turn(40);
    expect(calls).toEqual([]);
    release();
    await pending;
    expect(calls).toHaveLength(1);
  });

  it('lets a hold that was never released go after the limit', async () => {
    const dir = tempDir();
    const calls = installOver(dir, { maxMs: 30 });
    holdServerRead(dir, HOLD);
    const response = await fetch(`${REST}/tenant?select=defaults`, {
      headers: { Authorization: A },
    });
    expect(await response.text()).toBe('ok');
    expect(calls).toEqual([`${REST}/tenant?select=defaults`]);
    expect(readHolds(dir)).toHaveLength(1);
  });

  it('wraps fetch once, and not at all without a folder', () => {
    const real = async () => new Response('ok');
    vi.stubGlobal('fetch', real);
    installServerReadHold({ dir: '' });
    expect(globalThis.fetch).toBe(real);
    const dir = tempDir();
    installServerReadHold({ dir });
    const wrapped = globalThis.fetch;
    expect(wrapped).not.toBe(real);
    installServerReadHold({ dir });
    expect(globalThis.fetch).toBe(wrapped);
  });
});
