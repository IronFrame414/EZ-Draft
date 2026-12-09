// EZD-1411 (S17 Save PDF "Works offline from the cached pack"; vault/build/assumptions/EZD-1411.md Settled "Offline
// Save PDF": "The issue's PDFs are stored by the worker on each online open (EZD-1401 pattern)"): the worker's
// warmFieldPdf (sw-rules.mjs), run here against stubbed caches and fetch as sw-field-parts.test.ts. Expected: on the
// field pack page's load the newest issue's PDF is stored in the project cache under
// /api/projects/<id>/field-pack/pdf/<issue>/<language>, in the stored page's language; once stored it is not
// downloaded again; an answer that is no PDF (409 not ready) stores nothing; other pages store nothing.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_CACHE, WARM_MESSAGE, onWarmMessage, warmFieldPdf } from './sw-rules.mjs';

const ORIGIN = 'https://ezdraft.example.com';
const P = '00000000-0000-4000-8000-00000000000a';
const ISSUE = '00000000-0000-4000-8000-0000000000b1';
const PAGE = `${ORIGIN}/projects/${P}/field`;
const PACK = `${ORIGIN}/api/projects/${P}/field-pack`;
const pdfUrl = (language: string, issue = ISSUE) => `${PACK}/pdf/${issue}/${language}`;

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

const pdf = () => new Response('%PDF-1.7\n%%EOF\n', { headers: { 'content-type': 'application/pdf' } });
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

let stores: Store;
let fetched: string[];
let site: Record<string, () => Response>;
beforeEach(() => {
  stores = new Map();
  fetched = [];
  site = {
    [PACK]: () => json({ projectName: 'Kitchen remodel', clientName: null, pack: { issueId: ISSUE } }),
    [pdfUrl('en')]: pdf,
    [pdfUrl('es')]: pdf,
  };
  stubCaches(stores);
  vi.stubGlobal('location', { origin: ORIGIN });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string) => {
      fetched.push(u);
      return site[u]?.() ?? new Response('', { status: 404 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const held = () => [...(stores.get(PROJECT_CACHE)?.keys() ?? [])].sort();
const storePage = (lang: string) => {
  const m = new Map<string, Response>([[PAGE, new Response(`<!DOCTYPE html><html lang="${lang}" class="x"><body></body></html>`)]]);
  stores.set(PROJECT_CACHE, m);
};

describe('EZD-1411 the worker stores the issue PDF on the field pack page’s load', () => {
  it('stores the newest issue’s PDF under the address Save PDF reads, once', async () => {
    expect(await warmFieldPdf(PAGE)).toBe(true);
    expect(held()).toEqual([pdfUrl('en')]);
    expect(fetched).toEqual([PACK, pdfUrl('en')]);
    // The next open reads the pack again but does not download the stored PDF again.
    expect(await warmFieldPdf(PAGE)).toBe(false);
    expect(fetched).toEqual([PACK, pdfUrl('en'), PACK]);
  });

  it('stores the Spanish PDF for a page stored in Spanish', async () => {
    storePage('es');
    expect(await warmFieldPdf(PAGE)).toBe(true);
    expect(held()).toEqual([PAGE, pdfUrl('es')].sort());
  });

  it('stores the English PDF for a page stored in English', async () => {
    storePage('en');
    expect(await warmFieldPdf(PAGE)).toBe(true);
    expect(held()).toEqual([PAGE, pdfUrl('en')].sort());
  });

  it('a newer issue’s PDF is stored beside the older one', async () => {
    await warmFieldPdf(PAGE);
    const next = '00000000-0000-4000-8000-0000000000b2';
    site[PACK] = () => json({ pack: { issueId: next } });
    site[pdfUrl('en', next)] = pdf;
    expect(await warmFieldPdf(PAGE)).toBe(true);
    expect(held()).toEqual([pdfUrl('en'), pdfUrl('en', next)].sort());
  });

  it('stores nothing while the PDF is not ready, with no issued pack, or when the pack cannot be read', async () => {
    site[pdfUrl('en')] = () => new Response('{"error":{"code":"pdf_not_ready"}}', { status: 409 });
    expect(await warmFieldPdf(PAGE)).toBe(false);
    // A 200 that is no PDF is not stored either.
    site[pdfUrl('en')] = () => json({});
    expect(await warmFieldPdf(PAGE)).toBe(false);
    site[PACK] = () => json({ pack: null });
    expect(await warmFieldPdf(PAGE)).toBe(false);
    site[PACK] = () => new Response('', { status: 403 });
    expect(await warmFieldPdf(PAGE)).toBe(false);
    expect(held()).toEqual([]);
  });

  it('other pages and other sites store nothing and read nothing', async () => {
    for (const href of [`${ORIGIN}/projects/${P}`, `${ORIGIN}/projects/${P}/field-measure`, `https://other.example.com/projects/${P}/field`])
      expect(await warmFieldPdf(href)).toBe(false);
    expect(fetched).toEqual([]);
  });

  it('the field pack page’s load message stores the PDF', async () => {
    await onWarmMessage({ type: WARM_MESSAGE, build: 1, page: PAGE, files: [], openProject: P });
    expect(held()).toContain(pdfUrl('en'));
  });

  it('the generated worker holds the function', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(path.join(here, '..', '..', '..', 'public', 'sw.js'), 'utf8');
    expect(src).toContain('async function warmFieldPdf(href)');
  });
});
