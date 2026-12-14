// EZD-2156 U6-U8 (AC-EZD-2156-3). Expected values: the touch runs in the callback given to Next.js after(), not
// during the request; at most once per membership per 15 minutes = 15 x 60 x 1,000 = 900,000 ms (the interval
// public.touch_last_active() holds, Q-0695); it goes out as touch_last_active on a client made from the request's
// access token (createTokenClient: token-client.test.ts); a failure never rejects and lets the next request try.
// next/server and the client maker are stubs; no database.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const afterCallbacks = vi.hoisted(() => [] as (() => unknown)[]);
const afterMode = vi.hoisted(() => ({ throws: false }));
const touchRpc = vi.hoisted(() => vi.fn());
const createClient = vi.hoisted(() => vi.fn());

vi.mock('next/server', () => ({
  after: (callback: () => unknown) => {
    if (afterMode.throws) throw new Error('after() outside a request');
    afterCallbacks.push(callback);
  },
}));
vi.mock('../auth/supabase-server', () => ({ createTokenClient: createClient }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => ({})) }));

import { LAST_ACTIVE_INTERVAL_MS, noteLastActive, resetLastActiveMemory } from './last-active';

const M1 = '11111111-1111-4111-8111-111111111111';
const M2 = '22222222-2222-4222-8222-222222222222';
const T0 = 1_800_000_000_000;

const getSession = vi.fn();
const requestClient = { auth: { getSession }, rpc: vi.fn() } as never;

beforeEach(() => {
  resetLastActiveMemory();
  afterCallbacks.length = 0;
  afterMode.throws = false;
  touchRpc.mockReset();
  touchRpc.mockImplementation(async () => ({ data: true, error: null }));
  createClient.mockReset();
  createClient.mockImplementation(() => ({ rpc: touchRpc }));
  getSession.mockReset();
  getSession.mockImplementation(async () => ({ data: { session: { access_token: 'token-1' } } }));
});

describe('EZD-2156 last active', () => {
  it('U6 the interval is 15 minutes', () => {
    expect(LAST_ACTIVE_INTERVAL_MS).toBe(900_000);
  });

  it('U7 the touch runs after the response, on a client made from the request token', async () => {
    await noteLastActive(requestClient, M1, T0);
    // During the request: scheduled, nothing sent.
    expect(afterCallbacks).toHaveLength(1);
    expect(touchRpc).not.toHaveBeenCalled();
    expect((requestClient as { rpc: ReturnType<typeof vi.fn> }).rpc).not.toHaveBeenCalled();

    await afterCallbacks[0]();
    expect(touchRpc).toHaveBeenCalledTimes(1);
    expect(touchRpc.mock.calls[0]?.[0]).toBe('touch_last_active');
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient.mock.calls[0]).toEqual(['token-1']);
  });

  it('U8 at most once per membership per 900,000 ms; a failed attempt lets the next request try', async () => {
    await noteLastActive(requestClient, M1, T0);
    await noteLastActive(requestClient, M1, T0 + 1);
    await noteLastActive(requestClient, M1, T0 + 899_999);
    expect(afterCallbacks).toHaveLength(1);
    // Another member is not held back by the first.
    await noteLastActive(requestClient, M2, T0 + 1);
    expect(afterCallbacks).toHaveLength(2);
    // The interval has passed.
    await noteLastActive(requestClient, M1, T0 + 900_000);
    expect(afterCallbacks).toHaveLength(3);

    // A touch that fails in the callback never rejects.
    touchRpc.mockImplementation(async () => {
      throw new Error('touch down');
    });
    await expect(Promise.resolve(afterCallbacks[2]())).resolves.toBeUndefined();

    // No token, or no request to run after: nothing scheduled, nothing thrown, and the next request tries again.
    resetLastActiveMemory();
    afterCallbacks.length = 0;
    getSession.mockImplementationOnce(async () => ({ data: { session: null } }));
    await expect(noteLastActive(requestClient, M1, T0)).resolves.toBeUndefined();
    expect(afterCallbacks).toHaveLength(0);
    afterMode.throws = true;
    await expect(noteLastActive(requestClient, M1, T0 + 1)).resolves.toBeUndefined();
    expect(afterCallbacks).toHaveLength(0);
    afterMode.throws = false;
    await noteLastActive(requestClient, M1, T0 + 2);
    expect(afterCallbacks).toHaveLength(1);
  });
});
