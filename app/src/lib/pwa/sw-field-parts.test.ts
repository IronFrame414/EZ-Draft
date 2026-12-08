// EZD-1405 (S17 States "Offline: fully usable after first load"; 11 Budgets download.field-pack; CLAUDE.md rule 11):
// the field pack page loads its tap-opened parts (the 3D tab, the Layers sheet, the detail and elevation views) only
// on the tap, so the page never names their files to the worker. The worker reads the part files' names from the
// page's stored scripts and stores them too, and the files those name (sw-rules.mjs warmFieldParts), run here against
// stubbed caches, fetch and location.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATIC_CACHE, WARM_MESSAGE, onWarmMessage, warmFieldParts } from './sw-rules.mjs';

const ORIGIN = 'https://ezdraft.example.com';
const P = '00000000-0000-4000-8000-00000000000a';
const chunk = (name: string) => `${ORIGIN}/_next/static/chunks/${name}`;

// The site's files: the page script names two parts (a script and its styles); the part script names the 3D code.
const SITE: Record<string, string> = {
  [chunk('page.js')]:
    '1,s=>{s.v(t=>Promise.all(["static/chunks/views.css","static/chunks/views.js"].map(t=>s.l(t))).then(()=>t(2)))}',
  [chunk('views.js')]: '3,s=>{s.v(t=>Promise.all(["static/chunks/three.js"].map(t=>s.l(t))).then(()=>t(4)))}',
  [chunk('views.css')]: '.view{}',
  [chunk('three.js')]: 'let three=1;',
  [chunk('shared.js')]: 'let shared=1;',
};

type Store = Map<string, Map<string, Response>>;
function stubCaches(stores: Store) {
  const open = async (name: string) => {
    const m = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, m);
    const key = (r: Request | string) => (typeof r === 'string' ? r : r.url);
    return {
      match: async (r: Request | string) => m.get(key(r))?.clone(),
      put: async (r: Request | string, res: Response) => void m.set(key(r), res),
      keys: async () => [...m.keys()].map((u) => new Request(u)),
      delete: async (r: Request | string) => m.delete(key(r)),
    };
  };
  vi.stubGlobal('caches', { open, has: async (n: string) => stores.has(n) });
}
const basic = (body: string) => {
  const r = new Response(body);
  Object.defineProperty(r, 'type', { value: 'basic' });
  return r;
};

let stores: Store;
let fetched: string[];
beforeEach(() => {
  stores = new Map();
  fetched = [];
  stubCaches(stores);
  vi.stubGlobal('location', { origin: ORIGIN });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string) => {
      fetched.push(u);
      const body = SITE[u];
      return body === undefined ? new Response('', { status: 404 }) : basic(body);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const held = () => [...(stores.get(STATIC_CACHE)?.keys() ?? [])].sort();

describe('EZD-1405 the field pack page’s tap-loaded parts are stored with the page', () => {
  it('stores the files the stored page scripts name, and the files those name', async () => {
    stores.set(STATIC_CACHE, new Map([[chunk('page.js'), basic(SITE[chunk('page.js')] as string)]]));
    expect(await warmFieldParts([chunk('page.js')])).toBe(3);
    expect(held()).toEqual([chunk('page.js'), chunk('three.js'), chunk('views.css'), chunk('views.js')].sort());
    // Each part is fetched once; the page script itself is not fetched again.
    expect(fetched.sort()).toEqual([chunk('three.js'), chunk('views.css'), chunk('views.js')].sort());
  });

  it('a file already stored is not fetched again; a script that names nothing stores nothing', async () => {
    stores.set(
      STATIC_CACHE,
      new Map([
        [chunk('page.js'), basic(SITE[chunk('page.js')] as string)],
        [chunk('views.js'), basic(SITE[chunk('views.js')] as string)],
        [chunk('shared.js'), basic('let shared=1;')],
      ]),
    );
    await warmFieldParts([chunk('page.js'), chunk('shared.js')]);
    expect(fetched.sort()).toEqual([chunk('three.js'), chunk('views.css')].sort());
    fetched = [];
    expect(await warmFieldParts([chunk('shared.js')])).toBe(0);
    expect(fetched).toEqual([]);
  });

  it('files of another site or outside the static files are left alone', async () => {
    expect(await warmFieldParts(['https://other.example.com/_next/static/chunks/page.js', `${ORIGIN}/api/x`, 7])).toBe(0);
    expect(fetched).toEqual([]);
  });

  it('the field pack page’s load stores its parts; another project page’s load does not', async () => {
    const data = (page: string | null) => ({
      type: WARM_MESSAGE,
      build: 1,
      page,
      files: [chunk('page.js')],
      openProject: null,
    });
    await onWarmMessage(data(`${ORIGIN}/projects/${P}`));
    expect(held()).toEqual([chunk('page.js')]);
    await onWarmMessage(data(`${ORIGIN}/projects/${P}/field-measure`));
    expect(held()).toEqual([chunk('page.js')]);
    // A later message of the field pack page (files that loaded after the load) names no page.
    await onWarmMessage(data(null));
    expect(held()).toEqual([chunk('page.js')]);
    await onWarmMessage(data(`${ORIGIN}/projects/${P}/field`));
    expect(held()).toEqual([chunk('page.js'), chunk('three.js'), chunk('views.css'), chunk('views.js')].sort());
  });

  it('the generated worker holds the function', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(path.join(here, '..', '..', '..', 'public', 'sw.js'), 'utf8');
    expect(src).toContain('async function warmFieldParts(hrefs)');
  });
});
