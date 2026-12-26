// EZD-1104b: the worker's calls match the EZD-1104a routes (app/src/app/api/worker/*): exchange with the token and
// name and no key; heartbeat, claim and complete with `Authorization: Bearer <key>`; the upload is a PUT of the image to
// the claim's signed upload. A stub fetch records the requests (CLAUDE.md rule 5).
import { describe, expect, it } from 'vitest';
import { createWorkerClient, WorkerHttpError } from './client.ts';

const KEY = 'k'.repeat(43);
const ORIGIN = 'http://127.0.0.1:3000';

function stubFetch(answer: (url: string, init?: RequestInit) => Response) {
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, init });
    return answer(url, init);
  }) as typeof fetch;
  return { f, seen };
}

describe('EZD-1104b worker client', () => {
  it('exchanges the token with the name and no key', async () => {
    const s = stubFetch(() => Response.json({ key: KEY, workerId: 'w', company: 'c' }));
    const c = createWorkerClient({ url: ORIGIN, fetch: s.f });
    expect(await c.exchange('t'.repeat(43), 'Office workstation')).toEqual({ key: KEY, workerId: 'w' });
    expect(s.seen[0]!.url).toBe(`${ORIGIN}/api/worker/exchange`);
    expect(s.seen[0]!.init?.method).toBe('POST');
    expect(JSON.parse(String(s.seen[0]!.init?.body))).toEqual({ token: 't'.repeat(43), name: 'Office workstation' });
    expect(new Headers(s.seen[0]!.init?.headers).has('authorization')).toBe(false);
  });

  it('sends heartbeat, claim and complete with the bearer key', async () => {
    const s = stubFetch((url) =>
      url.endsWith('/claim')
        ? Response.json({ job: null })
        : url.endsWith('/complete')
          ? Response.json({ renderId: 'r' })
          : Response.json({ timeoutSeconds: 120, leaseExtended: true }),
    );
    const c = createWorkerClient({ url: ORIGIN, key: KEY, fetch: s.f });
    const hb = {
      gpuLabel: null,
      gpuMemoryGb: null,
      workerVersion: '1.0.0',
      runner: 'stub',
      tiers: ['fast' as const],
      jobId: 'j',
      runId: 'r',
    };
    expect(await c.heartbeat(hb)).toEqual({ timeoutSeconds: 120, leaseExtended: true });
    expect(await c.claim()).toBeNull();
    expect(await c.complete('j', 'r')).toEqual({ renderId: 'r' });
    expect(s.seen.map((x) => x.url)).toEqual([
      `${ORIGIN}/api/worker/heartbeat`,
      `${ORIGIN}/api/worker/claim`,
      `${ORIGIN}/api/worker/complete`,
    ]);
    for (const x of s.seen) expect(new Headers(x.init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(s.seen[0]!.init?.body))).toEqual(hb);
    expect(JSON.parse(String(s.seen[2]!.init?.body))).toEqual({ jobId: 'j', runId: 'r' });
  });

  it("answers the route's status and error code as a WorkerHttpError", async () => {
    const s = stubFetch(() =>
      Response.json({ error: { code: 'worker_key_invalid', message_key: 'error.not_authorized' } }, { status: 401 }),
    );
    const c = createWorkerClient({ url: ORIGIN, key: KEY, fetch: s.f });
    const e = await c.claim().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(WorkerHttpError);
    expect(e).toMatchObject({ status: 401, code: 'worker_key_invalid' });
  });

  it('downloads a signed link, skips an absent one, and PUTs the image to the signed upload', async () => {
    const s = stubFetch((url, init) =>
      init?.method === 'PUT' ? Response.json({ Key: 'renders/x' }) : new Response(new Uint8Array([1, 2, 3])),
    );
    const c = createWorkerClient({ url: ORIGIN, key: KEY, fetch: s.f });
    expect(await c.download(null)).toBeNull();
    expect(await c.download('http://storage.test/guide')).toEqual(new Uint8Array([1, 2, 3]));
    const png = new Uint8Array([0x89, 0x50]);
    await c.upload('http://storage.test/upload?token=t', png, 'image/png');
    const put = s.seen[1]!;
    expect(put.url).toBe('http://storage.test/upload?token=t');
    expect(put.init?.method).toBe('PUT');
    expect(new Headers(put.init?.headers).get('content-type')).toBe('image/png');
    expect(put.init?.body).toBe(png);
    // The signed upload carries its own token: the worker key never goes to storage.
    expect(new Headers(put.init?.headers).has('authorization')).toBe(false);
  });
});

describe('EZD-3143 worker client: fail', () => {
  it('reports a failed claim with its job, run and code, with the bearer key', async () => {
    const s = stubFetch(() => Response.json({ status: 'queued' }));
    const c = createWorkerClient({ url: ORIGIN, key: KEY, fetch: s.f });
    expect(await c.fail('j', 'r', 'runner_failed')).toEqual({ status: 'queued' });
    expect(s.seen[0]!.url).toBe(`${ORIGIN}/api/worker/fail`);
    expect(s.seen[0]!.init?.method).toBe('POST');
    expect(new Headers(s.seen[0]!.init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(s.seen[0]!.init?.body))).toEqual({ jobId: 'j', runId: 'r', code: 'runner_failed' });
  });
});
