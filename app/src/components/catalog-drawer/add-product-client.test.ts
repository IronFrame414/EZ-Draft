// EZD-1603 (S09 Controls "Product page URL"; 11 rule 11 "Push, not poll"; vault/build/assumptions/EZD-1603.md Settled
// "Live updates for the read job", "Retries"): the browser side of one link read, with a fake project channel and
// fetch. Expected: a read that finished before the subscription is still answered (the ready check); a failed job
// answers its error code; the read is fetched from GET /api/catalog/read-link after the job is done; one answer only.
import { describe, expect, it } from 'vitest';
import type { CatalogRead } from '../../lib/catalog/catalog-read';
import {
  checkItemFile,
  saveCatalogItem,
  saveItemFiles,
  startLinkRead,
  startScreenshotRead,
  startTextRead,
  watchLinkRead,
  type Channel,
} from './add-product-client';
import type { NewCatalogItem } from './add-product-fields';

type Handler = (p: { jobId: string; status: string }) => void;

function fakeChannel() {
  const handlers: Handler[] = [];
  let resolveReady: () => void = () => {};
  const ready = new Promise<void>((r) => {
    resolveReady = r;
  });
  const channel = {
    on: (_e: string, h: Handler) => {
      handlers.push(h);
      return () => {};
    },
    onResync: () => () => {},
    ready,
  } as unknown as Channel;
  return { channel, emit: (p: { jobId: string; status: string }) => handlers.forEach((h) => h(p)), ready: resolveReady };
}

const READ = { id: 'r1', mode: 'link', sourceUrl: null, fields: { name: 'Faucet' }, confidence: {}, thumbUrl: null };

function fakeFetch(job: () => unknown): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/jobs/')) return Response.json({ job: job() });
    if (url.startsWith('/api/catalog/read-link?id=r1')) return Response.json({ read: READ });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-1603 add product client', () => {
  it('answers a read that finished before the channel was ready, then fetches the read', async () => {
    const { channel, ready } = fakeChannel();
    const answers: unknown[] = [];
    const fetchFn = fakeFetch(() => ({ status: 'done', result: { output: { readId: 'r1', filled: 8, elapsedMs: 2400 } } }));
    watchLinkRead(channel, 'j1', (a) => answers.push(a), fetchFn);
    ready();
    await flush();
    await flush();
    expect(answers).toEqual([
      { status: 'done', output: { readId: 'r1', filled: 8, elapsedMs: 2400 }, read: READ as unknown as CatalogRead },
    ]);
  });

  it('a running job answers nothing until its done event; one answer only', async () => {
    const { channel, emit, ready } = fakeChannel();
    let status = 'running';
    const answers: unknown[] = [];
    const fetchFn = fakeFetch(() =>
      status === 'done' ? { status, result: { output: { readId: 'r1', filled: 8, elapsedMs: 900 } } } : { status },
    );
    watchLinkRead(channel, 'j1', (a) => answers.push(a), fetchFn);
    ready();
    await flush();
    expect(answers).toEqual([]);
    status = 'done';
    emit({ jobId: 'other', status: 'done' });
    await flush();
    expect(answers).toEqual([]);
    emit({ jobId: 'j1', status: 'done' });
    emit({ jobId: 'j1', status: 'done' });
    await flush();
    await flush();
    expect(answers.length).toBe(1);
  });

  it('a failed job answers its error code', async () => {
    const { channel, ready } = fakeChannel();
    const answers: unknown[] = [];
    watchLinkRead(channel, 'j1', (a) => answers.push(a), fakeFetch(() => ({ status: 'failed', error: 'page_blocked' })));
    ready();
    await flush();
    expect(answers).toEqual([{ status: 'failed', code: 'page_blocked' }]);
  });

  it('start: 202 gives the job; a refusal gives its code', async () => {
    const ok = (async () => Response.json({ jobId: 'j9' }, { status: 202 })) as unknown as typeof fetch;
    expect(await startLinkRead('p1', 'https://shop.example.com/p', ok)).toEqual({ jobId: 'j9' });
    const bad = (async () =>
      Response.json({ error: { code: 'invalid_url' } }, { status: 400 })) as unknown as typeof fetch;
    expect(await startLinkRead('p1', 'ftp://x', bad)).toEqual({ status: 'failed', code: 'invalid_url' });
  });
});

// EZD-1604 (S09 Controls "Mode toggle: Paste text", "Mode toggle: Screenshot", "Chip: Paste text ... keeps the URL as
// source"; vault/build/assumptions/EZD-1604.md Settled "Keep the URL as source"): the Paste text and Screenshot reads
// start at their own routes, carry the kept link (or null), and answer the route's code on a refusal.
describe('EZD-1604 add product client', () => {
  const LINK = 'https://shop.example.com/p';

  function recordingFetch(status: number, body: unknown) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return Response.json(body, { status });
    }) as typeof fetch;
    return { calls, fetchFn };
  }

  it('a text read posts the text, the project and the kept link to /api/catalog/read-text', async () => {
    const { calls, fetchFn } = recordingFetch(202, { jobId: 'j7' });
    expect(await startTextRead('p1', 'Larkspur 7594-MB', LINK, fetchFn)).toEqual({ jobId: 'j7' });
    expect(calls[0]!.url).toBe('/api/catalog/read-text');
    expect(calls[0]!.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ projectId: 'p1', text: 'Larkspur 7594-MB', sourceUrl: LINK });
  });

  it('a screenshot read posts a form with the JPEG and no source when there is no link', async () => {
    const { calls, fetchFn } = recordingFetch(202, { jobId: 'j8' });
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' });
    expect(await startScreenshotRead('p1', jpeg, null, fetchFn)).toEqual({ jobId: 'j8' });
    expect(calls[0]!.url).toBe('/api/catalog/read-screenshot');
    const form = calls[0]!.init.body as FormData;
    expect(form.get('projectId')).toBe('p1');
    expect(form.get('sourceUrl')).toBeNull();
    expect((form.get('screenshot') as File).size).toBe(4);
  });

  it('a refused start answers the route code; a network failure answers network', async () => {
    const { fetchFn } = recordingFetch(400, { error: { code: 'screenshot_unreadable' } });
    expect(await startScreenshotRead('p1', new Blob([]), LINK, fetchFn)).toEqual({
      status: 'failed',
      code: 'screenshot_unreadable',
    });
    const down = (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    expect(await startTextRead('p1', 'x', null, down)).toEqual({ status: 'failed', code: 'network' });
  });
});

// EZD-2117 (AC-EZD-2117-1, -2; S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"): the
// chosen files are checked when picked and sent after the item is saved. Expected: a PDF starts "%PDF-"; 52,428,800
// bytes for a spec sheet and 4,000,000 for a picture (assumptions EZD-1605 Settled "Spec sheet PDF storage"); the spec
// sheet goes POST (size) → Storage upload → PUT (path); the texture is one multipart POST; a file not kept leaves the
// item saved and names that file.
describe('EZD-2117 item files', () => {
  const PDF = new TextEncoder().encode('%PDF-1.7\n');
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const sized = (head: Uint8Array, size: number) => {
    const blob = new Blob([head as Uint8Array<ArrayBuffer>]);
    Object.defineProperty(blob, 'size', { value: size });
    return blob;
  };
  const ITEM = { id: 'i1', name: 'Sink', category: 'plumbing_fixtures' };
  const NEW = {
    readId: 'r1',
    name: 'Sink',
    category: 'plumbing_fixtures',
    specSheet: new File([PDF], 'sheet.pdf', { type: 'application/pdf' }),
    texture: new File([PNG], 'photo.png', { type: 'image/png' }),
  } as unknown as NewCatalogItem;
  const UPLOAD = { bucket: 'media', path: 't/tenant/catalog/items/i1/u.pdf', token: 'tok', url: 'http://s/tus' };

  function filesFetch(fail: { texture?: boolean } = {}) {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body });
      if (url === '/api/catalog' && method === 'POST') return Response.json({ item: ITEM }, { status: 201 });
      if (url === '/api/catalog/i1/spec-sheet' && method === 'POST') return Response.json({ upload: UPLOAD });
      if (url === '/api/catalog/i1/spec-sheet' && method === 'PUT') {
        return Response.json({ item: { ...ITEM, specSheetUrl: 'http://s/sheet.pdf', thumbUrl: null } });
      }
      if (url === '/api/catalog/i1/texture' && method === 'POST') {
        if (fail.texture) return Response.json({ error: { code: 'file_type' } }, { status: 400 });
        return Response.json({ item: { ...ITEM, specSheetUrl: 'http://s/sheet.pdf', thumbUrl: 'http://s/t.webp' } });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    return { calls, fetchFn };
  }

  it('checks a picked file by its first bytes and size', async () => {
    expect(await checkItemFile('specSheet', sized(PDF, 52_428_800))).toBeNull();
    expect(await checkItemFile('specSheet', sized(PDF, 52_428_801))).toBe('size');
    expect(await checkItemFile('specSheet', sized(PNG, 100))).toBe('type');
    expect(await checkItemFile('texture', sized(PNG, 4_000_000))).toBeNull();
    expect(await checkItemFile('texture', sized(PNG, 4_000_001))).toBe('size');
    expect(await checkItemFile('texture', sized(PDF, 100))).toBe('type');
  });

  it('saves the item, then uploads the spec sheet and sends the texture; the item comes back with both', async () => {
    const { calls, fetchFn } = filesFetch();
    const uploads: { path: string; contentType: string }[] = [];
    const answer = await saveCatalogItem('p1', true, NEW, fetchFn, async (signed, _file, opts) => {
      uploads.push({ path: signed.path, contentType: opts.contentType });
    });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST /api/catalog',
      'POST /api/catalog/i1/spec-sheet',
      'PUT /api/catalog/i1/spec-sheet',
      'POST /api/catalog/i1/texture',
    ]);
    // The item save itself carries no files.
    expect(Object.keys(JSON.parse(String(calls[0]!.body)).item)).toEqual(['readId', 'name', 'category']);
    expect(JSON.parse(String(calls[1]!.body))).toEqual({ size: PDF.byteLength });
    expect(uploads).toEqual([{ path: UPLOAD.path, contentType: 'application/pdf' }]);
    expect(JSON.parse(String(calls[2]!.body))).toEqual({ path: UPLOAD.path });
    expect((calls[3]!.body as FormData).get('file')).toBeInstanceOf(Blob);
    expect(answer).toEqual({ item: { ...ITEM, thumbUrl: 'http://s/t.webp' } });
  });

  it('a file that is not kept leaves the item saved and names that file', async () => {
    const { fetchFn } = filesFetch({ texture: true });
    const answer = await saveCatalogItem('p1', true, NEW, fetchFn, async () => undefined);
    expect(answer).toEqual({ item: { ...ITEM, thumbUrl: null }, filesFailed: ['texture'] });
    const failedUpload = await saveItemFiles('i1', { specSheet: NEW.specSheet, texture: null }, fetchFn, async () => {
      throw new Error('offline');
    });
    expect(failedUpload).toEqual({ item: null, failed: ['specSheet'] });
  });

  it('with no files the save sends nothing more', async () => {
    const { calls, fetchFn } = filesFetch();
    const answer = await saveCatalogItem('p1', true, { ...NEW, specSheet: null, texture: null }, fetchFn);
    expect(calls).toHaveLength(1);
    expect(answer).toEqual({ item: ITEM });
  });
});
