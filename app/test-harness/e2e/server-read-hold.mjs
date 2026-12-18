// EZD-2189: hold one company's server read of one table column, so a browser test sees a server-loaded page's
// loading screen the way a person does: the navigation is answered at once with the page's loading.tsx (streamed)
// and the page itself follows when the read is let go. Plain ESM with Node built-ins only, because the app server
// preloads it (`node --import server-read-hold-preload.mjs`, app/playwright.config.ts) after the net guard; nothing
// in app/src knows about it, and without EZD_SERVER_READ_HOLD_DIR it does nothing.
//
// A hold is one JSON file `{ tenantId, table, column }` in the folder EZD_SERVER_READ_HOLD_DIR. The server's fetch,
// before a GET of `/rest/v1/<table>` whose `select` lists `column` and whose bearer token names that company
// (`tenant_id` claim), waits until the file is gone. Every other request passes untouched: another company, another
// table, another column (the Settings shell's own `tenant` read), a write, the auth server. A hold left behind (a
// crashed test) ends by itself after HOLD_MAX_MS, so the server never hangs.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export const HOLD_DIR_ENV = 'EZD_SERVER_READ_HOLD_DIR';
export const HOLD_POLL_MS = 20;
export const HOLD_MAX_MS = 20000;
const INSTALLED = Symbol.for('ezd.serverReadHold.installed');
const NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * The `tenant_id` claim of a `Bearer <jwt>` header value (decoded, not verified), or null.
 * @param {string | null | undefined} authorization
 * @returns {string | null}
 */
export function tenantOf(authorization) {
  if (!authorization) return null;
  const match = /^Bearer\s+[^.\s]+\.([^.\s]+)\.[^.\s]*$/i.exec(authorization);
  if (!match) return null;
  try {
    const claims = JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8'));
    return typeof claims?.tenant_id === 'string' ? claims.tenant_id : null;
  } catch {
    return null;
  }
}

/**
 * The column names a PostgREST `select` lists (an alias `a:b` and a cast `b::text` name column `b`).
 * @param {string | null} select
 * @returns {string[]}
 */
export function selectedColumns(select) {
  if (!select) return [];
  return select
    .split(',')
    .map((part) => {
      const noCast = part.split('::')[0] ?? '';
      return (noCast.includes(':') ? noCast.slice(noCast.indexOf(':') + 1) : noCast).trim();
    })
    .filter((name) => name !== '');
}

/**
 * True when the request is a read (GET) of the hold's table column by the hold's company.
 * @param {{ tenantId: string, table: string, column: string }} hold
 * @param {{ method: string, url: string, authorization: string | null | undefined }} request
 */
export function holdMatches(hold, request) {
  if (request.method.toUpperCase() !== 'GET') return false;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }
  if (url.pathname !== `/rest/v1/${hold.table}`) return false;
  if (!selectedColumns(url.searchParams.get('select')).includes(hold.column)) return false;
  return tenantOf(request.authorization) === hold.tenantId;
}

/**
 * The holds in `dir` now. A file that is not a whole hold (half written, not JSON) is skipped.
 * @param {string} dir
 * @returns {Array<{ file: string, tenantId: string, table: string, column: string }>}
 */
export function readHolds(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const holds = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const file = path.join(dir, name);
    try {
      const hold = JSON.parse(readFileSync(file, 'utf8'));
      if (
        typeof hold?.tenantId === 'string' &&
        typeof hold?.table === 'string' &&
        typeof hold?.column === 'string'
      ) {
        holds.push({ file, tenantId: hold.tenantId, table: hold.table, column: hold.column });
      }
    } catch {
      // Removed or unreadable between the listing and the read: not a hold.
    }
  }
  return holds;
}

/**
 * Test side: hold the company's reads of `table`.`column` until the returned release is called (safe to call twice).
 * @param {string} dir
 * @param {{ tenantId: string, table: string, column: string }} hold
 * @returns {() => void}
 */
export function holdServerRead(dir, hold) {
  if (!NAME.test(hold.table)) throw new Error(`not a table name: ${hold.table}`);
  if (!NAME.test(hold.column)) throw new Error(`not a column name: ${hold.column}`);
  mkdirSync(dir, { recursive: true });
  const id = randomUUID();
  const file = path.join(dir, `${id}.json`);
  // Written under another name, then renamed, so the server never reads half a file.
  const draft = path.join(dir, `${id}.draft`);
  writeFileSync(
    draft,
    JSON.stringify({ tenantId: hold.tenantId, table: hold.table, column: hold.column }),
  );
  renameSync(draft, file);
  return () => rmSync(file, { force: true });
}

function methodOf(input, init) {
  if (init?.method) return init.method;
  return typeof input === 'object' && input && typeof input.method === 'string' ? input.method : 'GET';
}

function urlOf(input) {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return typeof input?.url === 'string' ? input.url : '';
}

function authorizationOf(input, init) {
  try {
    if (init?.headers) {
      const value = new Headers(init.headers).get('authorization');
      if (value) return value;
    }
    if (typeof input === 'object' && input && 'headers' in input) {
      return new Headers(input.headers).get('authorization');
    }
  } catch {
    // Headers the wrapper cannot read: the real fetch deals with them.
  }
  return null;
}

/**
 * Server side: wraps globalThis.fetch so a held read waits for its hold file to go. Does nothing without a folder.
 * Idempotent. `maxMs` and `pollMs` are for tests.
 * @param {{ dir?: string, maxMs?: number, pollMs?: number }} [options]
 */
export function installServerReadHold(options = {}) {
  const dir = options.dir ?? process.env[HOLD_DIR_ENV];
  const maxMs = options.maxMs ?? HOLD_MAX_MS;
  const pollMs = options.pollMs ?? HOLD_POLL_MS;
  const realFetch = globalThis.fetch;
  if (!dir || typeof realFetch !== 'function' || realFetch[INSTALLED]) return;
  const held = async function fetch(input, init) {
    const url = urlOf(input);
    if (url.includes('/rest/v1/')) {
      const request = { method: methodOf(input, init), url, authorization: authorizationOf(input, init) };
      const hold = readHolds(dir).find((h) => holdMatches(h, request));
      if (hold) {
        const deadline = Date.now() + maxMs;
        while (existsSync(hold.file) && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, pollMs));
        }
      }
    }
    return realFetch.call(this, input, init);
  };
  held[INSTALLED] = true;
  globalThis.fetch = held;
}
