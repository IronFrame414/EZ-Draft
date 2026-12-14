// EZD-2156 U5 (AC-EZD-2156-1): one signed-in page render makes exactly one database call to learn the user, the
// company, the membership and the permissions. The render here is the real (office) layout (its outbox actor)
// followed by the reads a page under it makes: getSession, getPermissionContext and currentTenantId.
// React's cache() keeps one answer per server render and is a pass-through outside one, so this test stands in
// for it with one answer per module load; each "render" below is a fresh module load (vi.resetModules).
// The client is a fake `{ auth, rpc, from }`; no database.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const perRender = <T,>(fn: () => Promise<T>) => {
    let answer: Promise<T> | undefined;
    return () => (answer ??= fn());
  };
  return { ...real, default: real, cache: perRender };
});
vi.mock('../auth/supabase-server', () => ({
  API_GATE_HEADER: 'x-ezd-api-gate',
  createSessionClient: () => ({
    auth: {
      getClaims: async () => ({
        data: { claims: { sub: 'auth-1', email: 'a@example.test', exp: 4102444800 } },
        error: null,
      }),
    },
    rpc,
    from,
  }),
}));
vi.mock('./last-active', () => ({ noteLastActive: vi.fn(async () => undefined) }));
vi.mock('../billing/state', () => ({ getBillingState: async () => null }));
vi.mock('../billing/billing-text', () => ({
  BillingNotice: () => null,
  BillingPaywall: () => null,
  isLocked: () => false,
}));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => ({})) }));
vi.mock('../../components/outbox/OutboxDrain', () => ({
  OutboxDrain: ({ actor, children }: { actor: unknown; children: unknown }) => (
    <div data-actor={JSON.stringify(actor)}>{children as never}</div>
  ),
}));
vi.mock('../../components/pwa/ReloadPrompt', () => ({ ReloadPrompt: () => null }));

const ROW = {
  app_user_id: 'user-1',
  tenant_id: 'tenant-1',
  membership_id: 'membership-1',
  project_scope: 'all',
  permission_keys: ['view_projects'],
  listed_project_ids: [],
};

async function renderOnce() {
  vi.resetModules();
  const { default: OfficeLayout } = await import('../../app/(office)/layout');
  const { getSession } = await import('../auth/session');
  const { getPermissionContext } = await import('../permissions');
  const { currentTenantId } = await import('../company/company');
  const html = renderToStaticMarkup(
    (await OfficeLayout({ children: <i data-testid="kid" /> })) as ReactElement,
  );
  const [session, ctx, tenantId] = await Promise.all([
    getSession(),
    getPermissionContext(),
    currentTenantId(),
  ]);
  return { html, session, ctx, tenantId, again: await getPermissionContext() };
}

describe('EZD-2156 one context call per page render', () => {
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
    rpc.mockImplementation(async () => ({ data: [ROW], error: null }));
  });

  it('U5 the layout and the page reads share exactly one request_context call', async () => {
    const r = await renderOnce();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]).toEqual(['request_context']);
    expect(from).not.toHaveBeenCalled();

    expect(r.html).toContain('data-testid="kid"');
    expect(r.html).toContain('user-1');
    expect(r.html).toContain('tenant-1');
    expect(r.html).toContain('membership-1');
    expect(r.session).toEqual({
      authUserId: 'auth-1',
      appUserId: 'user-1',
      email: 'a@example.test',
    });
    expect(r.ctx?.membershipId).toBe('membership-1');
    expect(r.again).toBe(r.ctx);
    expect(r.tenantId).toBe('tenant-1');
  });

  it('U5 the next render reads again: nothing is kept between requests', async () => {
    await renderOnce();
    await renderOnce();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
