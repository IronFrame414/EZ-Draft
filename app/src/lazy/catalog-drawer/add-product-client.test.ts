// EZD-1603 (S09 Controls "Product page URL"; 11 rule 11 "Push, not poll"; vault/build/assumptions/EZD-1603.md Settled
// "Live updates for the read job", "Retries"): the browser side of one link read, with a fake project channel and
// fetch. Expected: a read that finished before the subscription is still answered (the ready check); a failed job
// answers its error code; the read is fetched from GET /api/catalog/read-link after the job is done; one answer only.
import { describe, expect, it } from 'vitest';
import type { CatalogRead } from '../../lib/catalog/catalog-read';
import { startLinkRead, watchLinkRead, type Channel } from './add-product-client';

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
