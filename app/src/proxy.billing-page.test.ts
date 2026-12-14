// EZD-2158: the request gate answers Settings > Billing as "not found" (the app's not-found page, HTTP 404) for a
// company billing does not apply to, before the page is streamed behind the office loading screen.
// Expected values: AC-EZD-1711-2 ("every billing route is not found" for a company billing does not apply to) and
// the Billing page's own rule (billing off, a failed billing read, or applies false is not found; a billed company
// gets the page); EZD-1711 B3 (a locked company's pages go to /).
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxy } from './proxy';

const h = vi.hoisted(() => ({ make: null as null | (() => unknown) }));

vi.mock('./server/auth/supabase-server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./server/auth/supabase-server')>();
  return {
    ...actual,
    createSessionClient: vi.fn(() => {
      if (!h.make) throw new Error('test did not set a client');
      return h.make();
    }),
  };
});

const REWRITE = 'x-middleware-rewrite';
const NEXT = 'x-middleware-next';

function signedIn(answer: { data: unknown; error: unknown }) {
  const rpc = vi.fn<(fn: string) => Promise<typeof answer>>(async () => answer);
  h.make = () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) },
    rpc,
  });
  return rpc;
}

const billingOn = () => {
  vi.stubEnv('STRIPE_MODE', 'stub');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
};

const get = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`));

const isNotFound = (res: Response) =>
  new URL(res.headers.get(REWRITE) ?? 'http://none/').pathname === '/_not-found';

describe('EZD-2158 Settings > Billing in the request gate', () => {
  afterEach(() => {
    h.make = null;
    vi.unstubAllEnvs();
  });

  it('billing off: the Billing page is not found, with no billing read', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
    const rpc = signedIn({ data: { applies: true, mode: 'full' }, error: null });
    for (const path of ['/settings/billing', '/settings/billing/', '/settings/%62illing']) {
      expect(isNotFound(await get(path)), path).toBe(true);
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it('billing on, not applying to the company: the Billing page is not found, with one billing read', async () => {
    billingOn();
    const rpc = signedIn({ data: { applies: false }, error: null });
    expect(isNotFound(await get('/settings/billing'))).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('billing_gate');
  });

  it('billing on, a failed billing read: the Billing page is not found', async () => {
    billingOn();
    signedIn({ data: null, error: { code: 'XX000', message: 'boom' } });
    expect(isNotFound(await get('/settings/billing'))).toBe(true);
  });

  it('billing on and applying: the Billing page passes, with one billing read', async () => {
    billingOn();
    const rpc = signedIn({ data: { applies: true, mode: 'full', status: 'active' }, error: null });
    const res = await get('/settings/billing');
    expect(res.headers.get(REWRITE)).toBeNull();
    expect(res.headers.get(NEXT)).toBe('1');
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('billing on and locked: the Billing page still goes to /', async () => {
    billingOn();
    signedIn({ data: { applies: true, mode: 'locked', status: 'unpaid' }, error: null });
    const res = await get('/settings/billing');
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe('/');
  });

  it('other Settings pages are not touched: billing off, no read and no rewrite', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
    const rpc = signedIn({ data: { applies: false }, error: null });
    for (const path of ['/settings/company', '/settings/billing-history', '/settings']) {
      const res = await get(path);
      expect(res.headers.get(REWRITE), path).toBeNull();
      expect(res.headers.get(NEXT), path).toBe('1');
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it('signed out: the Billing page goes to sign-in as before', async () => {
    h.make = () => ({ auth: { getClaims: async () => ({ data: null, error: null }) } });
    const res = await get('/settings/billing');
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe('/sign-in');
  });
});
