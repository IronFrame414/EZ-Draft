// EZD-2159 (AC-EZD-2159-1 "uses the Next.js router ... so moving between those pages does not reload the whole app";
// AC-EZD-2159-2 "the same address with the same query and hash"). appNavigate hands the address it is given to the
// router's push unchanged and never to window.location while a router is mounted. Node environment: `window` is a stub.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importReviewPath, referenceConvert } from '../../lazy/reference/convert';
import { appNavigate, setAppRouter } from './app-navigate';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const J = '33333333-3333-4333-8333-333333333333';

const assign = vi.fn();
const router = { push: vi.fn(), refresh: vi.fn() };

beforeEach(() => {
  vi.stubGlobal('window', { location: { assign } });
  setAppRouter(router);
});
afterEach(() => {
  setAppRouter(null);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('EZD-2159 appNavigate', () => {
  it('pushes the address on the router, query and hash unchanged, with no full load', () => {
    const href = `/projects/${P}/details/new?from=callout&x=1%202#sheet-A1`;
    appNavigate(href);
    expect(router.push.mock.calls).toEqual([[href]]);
    expect(router.refresh).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('refresh: pushes, then reads the server data again', () => {
    appNavigate('/', { refresh: true });
    expect(router.push.mock.calls).toEqual([['/']]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.push.mock.invocationCallOrder[0]!).toBeLessThan(
      router.refresh.mock.invocationCallOrder[0]!,
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it('before the router is mounted the hop still happens, by the browser', () => {
    setAppRouter(null);
    appNavigate(`/projects/${P}?tool=check`);
    expect(assign.mock.calls).toEqual([[`/projects/${P}?tool=check`]]);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('does nothing on the server', () => {
    vi.unstubAllGlobals();
    expect(() => appNavigate('/')).not.toThrow();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("Convert's own hop (no `go` passed) reaches Import review through the router", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ projectId: P, jobId: J }, { status: 202 })),
    );
    const c = referenceConvert(P, { get: () => ({ referenceId: R }) }, true);
    await c.start({ layers: [{ name: 'A-WALL', role: 'walls' }], picks: [] });
    expect(importReviewPath(P, J)).toBe(`/projects/${P}/import/${J}`);
    expect(router.push.mock.calls).toEqual([[`/projects/${P}/import/${J}`]]);
    expect(assign).not.toHaveBeenCalled();
  });
});
