// EZD-2071 (AC-EZD-2071-2): the storage-state waits end on what Storage answers, not on elapsed time. A stub
// fetch stands in for the lane's Storage status call; nothing here reaches a live service. Expected values: the
// stub's own answers below (status, Date header) and the number of calls each wait needs.
import { describe, expect, it } from 'vitest';
import {
  readResumableUploadState,
  readStorageState,
  waitForResumableUploadOffset,
  waitForStorageClock,
  waitForStorageReady,
  type StorageState,
} from './storage-state';

const BASE = 'http://storage.example.test';
// Sun, 01 Nov 2026 00:00:00 GMT.
const T0 = 1793491200;

type Answer = { status: number; clock?: number; offset?: string } | 'throw';

function stubFetch(answers: Answer[]) {
  const urls: string[] = [];
  const inits: Array<RequestInit | undefined> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(input));
    inits.push(init);
    const answer = answers[Math.min(urls.length, answers.length) - 1];
    if (answer === 'throw') throw new TypeError('fetch failed');
    const headers = new Headers();
    if (answer.clock !== undefined) headers.set('date', new Date(answer.clock * 1000).toUTCString());
    if (answer.offset !== undefined) headers.set('upload-offset', answer.offset);
    return new Response(null, { status: answer.status, headers });
  }) as typeof fetch;
  return { fetchImpl, urls, inits };
}

describe('EZD-2071 storage state', () => {
  it('AC-EZD-2071-2 reads ready and the clock from the status call', async () => {
    const { fetchImpl, urls } = stubFetch([{ status: 200, clock: T0 }]);
    const state = await readStorageState({ baseUrl: `${BASE}/`, fetchImpl });
    expect(state).toEqual<StorageState>({ ready: true, status: 200, clockSeconds: T0 });
    expect(urls).toEqual([`${BASE}/storage/v1/status`]);
  });

  it('AC-EZD-2071-2 a failed call or a gateway error is not ready', async () => {
    const down = stubFetch(['throw']);
    expect(await readStorageState({ baseUrl: BASE, fetchImpl: down.fetchImpl })).toEqual<StorageState>({
      ready: false,
      status: null,
      clockSeconds: null,
    });
    const gateway = stubFetch([{ status: 503 }]);
    expect(await readStorageState({ baseUrl: BASE, fetchImpl: gateway.fetchImpl })).toEqual<StorageState>({
      ready: false,
      status: 503,
      clockSeconds: null,
    });
  });

  it('AC-EZD-2071-2 the ready wait ends on the first 200, however many calls that takes', async () => {
    const { fetchImpl, urls } = stubFetch(['throw', { status: 503 }, { status: 502 }, { status: 200, clock: T0 }]);
    const state = await waitForStorageReady({ baseUrl: BASE, fetchImpl, withinMs: 5000, pollMs: 1 });
    expect(state.ready).toBe(true);
    expect(urls).toHaveLength(4);
  });

  it('AC-EZD-2071-2 the clock wait ends when the Storage clock reaches the second, not before', async () => {
    const { fetchImpl, urls } = stubFetch([
      { status: 200, clock: T0 },
      { status: 200, clock: T0 + 1 },
      { status: 503, clock: T0 + 2 },
      { status: 200, clock: T0 + 2 },
      { status: 200, clock: T0 + 3 },
    ]);
    const state = await waitForStorageClock(T0 + 2, { baseUrl: BASE, fetchImpl, withinMs: 5000, pollMs: 1 });
    // The third answer has the clock but not a ready Storage; the fourth is the first that has both.
    expect(state).toEqual<StorageState>({ ready: true, status: 200, clockSeconds: T0 + 2 });
    expect(urls).toHaveLength(4);
  });

  it('AC-EZD-2071-2 a clock already past the second needs one call', async () => {
    const { fetchImpl, urls } = stubFetch([{ status: 200, clock: T0 + 9 }]);
    await waitForStorageClock(T0 + 2, { baseUrl: BASE, fetchImpl, withinMs: 5000, pollMs: 1 });
    expect(urls).toHaveLength(1);
  });

  it('AC-EZD-2071-2 a state never reached fails with what Storage last answered', async () => {
    const { fetchImpl } = stubFetch([{ status: 503, clock: T0 }]);
    await expect(
      waitForStorageReady({ baseUrl: BASE, fetchImpl, withinMs: 20, pollMs: 5 }),
    ).rejects.toThrow(`storage_state_not_reached: Storage ready; last status 503, clock ${T0}`);
  });

  it('AC-EZD-2071-2 reads a resumable upload with a signed HEAD on its own address', async () => {
    const { fetchImpl, urls, inits } = stubFetch([{ status: 200, offset: '6291456' }]);
    const state = await readResumableUploadState(`${BASE}/upload/abc`, 'tok', { fetchImpl });
    expect(state).toEqual({ status: 200, offset: 6291456 });
    expect(urls).toEqual([`${BASE}/upload/abc`]);
    expect(inits[0]?.method).toBe('HEAD');
    expect(inits[0]?.headers).toEqual({ 'Tus-Resumable': '1.0.0', 'x-signature': 'tok' });
  });

  it('AC-EZD-2071-2 the upload wait ends when Storage holds the offset: not while locked, failing or short', async () => {
    const { fetchImpl, urls } = stubFetch([
      { status: 423 },
      'throw',
      { status: 503 },
      { status: 200, offset: '0' },
      { status: 200, offset: '6291456' },
      { status: 200, offset: '7340155' },
    ]);
    const state = await waitForResumableUploadOffset(`${BASE}/upload/abc`, 'tok', 6291456, {
      fetchImpl,
      withinMs: 5000,
      pollMs: 1,
    });
    expect(state).toEqual({ status: 200, offset: 6291456 });
    expect(urls).toHaveLength(5);
  });

  it('AC-EZD-2071-2 an upload that never gets there fails with what Storage last answered', async () => {
    const { fetchImpl } = stubFetch([{ status: 423 }]);
    await expect(
      waitForResumableUploadOffset(`${BASE}/upload/abc`, 'tok', 6291456, { fetchImpl, withinMs: 20, pollMs: 5 }),
    ).rejects.toThrow('storage_state_not_reached: upload at offset 6291456; last status 423, offset unknown');
  });
});
