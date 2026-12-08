// EZD-1411 (S17 Save PDF "Works offline from the cached pack"; assumptions EZD-1411 Settled "Offline Save PDF": the
// issue's PDF is stored on each online open, EZD-1401 pattern, in the worker's project cache; wording row "The PDF isn't
// saved on this phone yet. Connect to download it." / "Couldn't save the PDF." with Retry). A Cache API stand-in and a
// stubbed fetch (CLAUDE.md rule 5): storing keeps the answer under the page's own address in the project cache; Save
// PDF with no network hands over the stored copy with the server's file name; with no copy and no network it answers
// not_saved; online with no copy it downloads, stores and hands it over; a refusal answers failed.
import { describe, expect, it } from 'vitest';
import { PROJECT_CACHE } from '../lib/pwa/sw-constants.mjs';
import { fileNameOf, pdfPath, savePdf, storePdf, storedPdf } from './pdf-copy';

const ORIGIN = 'https://ezdraft.test';
const PROJECT = '11111111-1111-4111-8111-111111111111';
const ISSUE = '22222222-2222-4222-8222-222222222222';
const NAME = 'Kitchen remodel field pack Version 3.pdf';
const BYTES = '%PDF-1.7\n%%EOF\n';

function fakeStore() {
  const caches = new Map<string, Map<string, Response>>();
  return {
    caches,
    open: async (name: string) => {
      let c = caches.get(name);
      if (!c) caches.set(name, (c = new Map()));
      const cache = c;
      return {
        put: async (key: string, res: Response) => void cache.set(key, res),
        match: async (key: string) => cache.get(key)?.clone(),
      } as unknown as Cache;
    },
  };
}

const pdf = () =>
  new Response(BYTES, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${NAME}"; filename*=UTF-8''${encodeURIComponent(NAME)}`,
    },
  });

describe('EZD-1411 the field pack PDF on the phone', () => {
  it('addresses the issue PDF in the language under the project', () => {
    expect(pdfPath(PROJECT, ISSUE, 'es')).toBe(`/api/projects/${PROJECT}/field-pack/pdf/${ISSUE}/es`);
  });

  it('stores the PDF in the project cache under its own address', async () => {
    const store = fakeStore();
    const path = pdfPath(PROJECT, ISSUE, 'en');
    const res = await storePdf(path, { store, origin: ORIGIN, fetch: async () => pdf() });
    expect(res?.status).toBe(200);
    expect([...store.caches.get(PROJECT_CACHE)!.keys()]).toEqual([`${ORIGIN}${path}`]);
    expect(await (await storedPdf(path, { store, origin: ORIGIN }))!.text()).toBe(BYTES);
  });

  it('stores nothing for an answer that is not a PDF (not ready yet) or no network', async () => {
    const store = fakeStore();
    const path = pdfPath(PROJECT, ISSUE, 'en');
    const notReady = async () => Response.json({ error: { code: 'pdf_not_ready' } }, { status: 409 });
    expect(await storePdf(path, { store, origin: ORIGIN, fetch: notReady })).toBeNull();
    const offline = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect(await storePdf(path, { store, origin: ORIGIN, fetch: offline })).toBeNull();
    expect(await storedPdf(path, { store, origin: ORIGIN })).toBeUndefined();
  });

  it('with the network off, saves the stored copy under the server file name', async () => {
    const store = fakeStore();
    const path = pdfPath(PROJECT, ISSUE, 'en');
    await storePdf(path, { store, origin: ORIGIN, fetch: async () => pdf() });
    const saved: { name: string; text: string }[] = [];
    const r = await savePdf(path, {
      store,
      origin: ORIGIN,
      online: false,
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
      download: (blob, name) => void blob.text().then((text) => saved.push({ name, text })),
    });
    expect(r).toBe('saved');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(saved).toEqual([{ name: NAME, text: BYTES }]);
  });

  it('with the network off and no stored copy, answers not_saved', async () => {
    const r = await savePdf(pdfPath(PROJECT, ISSUE, 'en'), {
      store: fakeStore(),
      origin: ORIGIN,
      online: false,
      download: () => {
        throw new Error('nothing to save');
      },
    });
    expect(r).toBe('not_saved');
  });

  it('online with no stored copy, downloads, stores and saves; a refusal answers failed', async () => {
    const store = fakeStore();
    const path = pdfPath(PROJECT, ISSUE, 'es');
    const names: string[] = [];
    expect(
      await savePdf(path, { store, origin: ORIGIN, online: true, fetch: async () => pdf(), download: (_b, n) => void names.push(n) }),
    ).toBe('saved');
    expect(names).toEqual([NAME]);
    expect(await storedPdf(path, { store, origin: ORIGIN })).toBeDefined();
    const refused = async () => Response.json({ error: { code: 'pdf_not_ready' } }, { status: 409 });
    expect(
      await savePdf(pdfPath(PROJECT, '33333333-3333-4333-8333-333333333333', 'en'), {
        store,
        origin: ORIGIN,
        online: true,
        fetch: refused,
        download: () => {},
      }),
    ).toBe('failed');
  });

  it('reads the UTF-8 file name first, then the plain one', () => {
    const es = 'Cocina paquete de campo Versión 3.pdf';
    expect(fileNameOf(`attachment; filename="x.pdf"; filename*=UTF-8''${encodeURIComponent(es)}`, 'f.pdf')).toBe(es);
    expect(fileNameOf('attachment; filename="plain.pdf"', 'f.pdf')).toBe('plain.pdf');
    expect(fileNameOf(null, 'f.pdf')).toBe('f.pdf');
  });
});
