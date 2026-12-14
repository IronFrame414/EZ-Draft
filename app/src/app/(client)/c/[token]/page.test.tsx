// EZD-2101 (AC-EZD-2101-1; external audit X14 (c); vault/build/assumptions/EZD-2101.md): the client page itself,
// GET /c/<token>, takes one slot of the client links' per-address count before any read of the link. Past the limit,
// or when the count cannot be taken (fail closed), no link is read and the page shows its failed-load state. The
// count and the reads are stubbed here (client-link-throttle.db.test.ts runs the count against the database).
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const REQUEST_HEADERS = new Headers({ 'x-forwarded-for': '203.0.113.7' });
const order: string[] = [];
const clientLinkAllows = vi.fn(async (_headers: Headers) => {
  order.push('slot');
  return true;
});
const loadSupplierNote = vi.fn(async () => {
  order.push('supplier-note');
  return null;
});
const loadClientPage = vi.fn(async () => {
  order.push('client-page');
  return { status: 'not_found' as const };
});
const resolveRenderLink = vi.fn(async () => {
  order.push('render-link');
  return { status: 'not_found' as const };
});
const reportRouteFailure = vi.fn(async () => {});

vi.mock('next/headers', () => ({ headers: async () => REQUEST_HEADERS }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('../../../../server/errors/client-link-throttle', () => ({ clientLinkAllows }));
vi.mock('../../../../server/errors/route-failure', () => ({ reportRouteFailure }));
vi.mock('../../../../server/sends/client-page', () => ({ loadClientPage }));
vi.mock('../../../../server/sends/resolve', () => ({ resolveRenderLink }));
vi.mock('../../../../server/sends/supplier-note', () => ({ loadSupplierNote }));

const TOKEN = 't'.repeat(43);

async function open(): Promise<ReactElement<{ token: string; initial: unknown }>> {
  const { default: Page } = await import('./page');
  return (await Page({ params: Promise.resolve({ token: TOKEN }) })) as ReactElement<{
    token: string;
    initial: unknown;
  }>;
}

describe('EZD-2101 the client page takes a slot of the client count', () => {
  beforeEach(() => {
    order.length = 0;
    clientLinkAllows.mockClear();
    loadSupplierNote.mockClear();
    loadClientPage.mockClear();
    resolveRenderLink.mockClear();
    reportRouteFailure.mockClear();
  });

  it('AC-EZD-2101-1 one slot is taken from the request address, before any read of the link', async () => {
    const page = await open();
    expect(clientLinkAllows).toHaveBeenCalledTimes(1);
    expect(clientLinkAllows.mock.calls[0][0]).toBe(REQUEST_HEADERS);
    expect(order[0]).toBe('slot');
    expect(order).toEqual(['slot', 'supplier-note', 'client-page', 'render-link']);
    expect(page.props).toEqual({ token: TOKEN, initial: { status: 'not_found' } });
  });

  it('past the limit nothing of the link is read and the page shows its failed-load state', async () => {
    clientLinkAllows.mockResolvedValueOnce(false);
    const page = await open();
    expect(page.props).toEqual({ token: TOKEN, initial: null });
    expect(loadSupplierNote).not.toHaveBeenCalled();
    expect(loadClientPage).not.toHaveBeenCalled();
    expect(resolveRenderLink).not.toHaveBeenCalled();
    expect(reportRouteFailure).not.toHaveBeenCalled();
  });

  it('AC-EZD-2101-3 a count that cannot be taken fails closed: nothing is read and the failure is reported', async () => {
    clientLinkAllows.mockRejectedValueOnce(new Error('client_link_throttle_unavailable'));
    const page = await open();
    expect(page.props).toEqual({ token: TOKEN, initial: null });
    expect(loadSupplierNote).not.toHaveBeenCalled();
    expect(loadClientPage).not.toHaveBeenCalled();
    expect(resolveRenderLink).not.toHaveBeenCalled();
    expect(reportRouteFailure).toHaveBeenCalledTimes(1);
  });
});
