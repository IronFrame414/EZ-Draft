// EZD-135b U5 (vault/plans/EZD-135b.md section 4; AC-EZD-135-1; Q-0225; S15i System status board). Mocks as in
// app/src/app/(office)/settings/company/page.test.tsx. Expected values: without the System status switch the
// no-access line in place; with it the page title "System status" (en.ts office.settings.section.system_status),
// the approved subtitle (S15i W2), Refresh (W4) and the four cards in iPad order (backup and restore drill first,
// S15i iPad), each showing a 3-line skeleton (no server data load); a failed context load returns null.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PERMISSION_KEYS, type PermissionKey } from '../../../../lib/permissions/catalog';
import type { PermissionContext } from '../../../../server/permissions';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/system-status',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));
vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('../../../../server/auth/session', () => ({
  requireSession: async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'josh@example.com' }),
}));
vi.mock('../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../server/settings/shell-data', async (orig) => ({
  ...(await orig<typeof import('../../../../server/settings/shell-data')>()),
  settingsPermissionContext: vi.fn(),
}));

import { MessagesProvider } from '../../../../lib/messages';
import { catalogFor } from '../../../../server/messages/catalog';
import { settingsPermissionContext } from '../../../../server/settings/shell-data';
import Page from './page';

const ctx = vi.mocked(settingsPermissionContext);

const ctxWith = (keys: readonly PermissionKey[]): PermissionContext => ({
  appUserId: 'u1',
  membershipId: 'm1',
  scope: 'all',
  permissions: new Set<PermissionKey>(keys),
  listedProjectIds: new Set(),
});

const render = async () => {
  const el = (await Page()) as ReactElement;
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {el}
    </MessagesProvider>,
  );
};

const count = (html: string, s: string) => html.split(s).length - 1;

describe('EZD-135b system status page', () => {
  it('U5 (a) without the switch, NoAccess in place', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_company']));
    const html = await render();
    expect(html).toContain('data-testid="no-access"');
    expect(html).not.toMatch(/data-settings-page="[^"]+"/);
    expect(html).not.toContain('system-status-panel');
  });

  it('U5 (b) with the switch, four cards loading', async () => {
    ctx.mockResolvedValue(ctxWith(PERMISSION_KEYS));
    const html = await render();
    expect(html).toContain('data-settings-page="system_status"');
    expect(html).toMatch(/<h1[^>]*>System status<\/h1>/);
    expect(html).toContain(
      'Failed background work, backups and how fast the plan editor runs. Only people with the System status switch see this page.',
    );
    expect(html).toContain('data-testid="system-status-refresh"');
    expect(html).toContain('Refresh');
    expect(html).toContain('system-status-panel');
    const order = ['backups', 'drill', 'webhooks', 'jobs'].map((id) =>
      html.indexOf(`data-testid="system-status-${id}"`),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const id of ['backups', 'drill', 'webhooks', 'jobs']) {
      const start = html.indexOf(`data-testid="system-status-${id}-body"`);
      const end = html.indexOf('</section>', start);
      expect(count(html.slice(start, end), 'data-skeleton-group=""')).toBe(1);
    }
    // EZD-237: the Benchmark card adds a fifth 3-line skeleton (its history loading).
    expect(count(html, 'data-skeleton=""')).toBe(15);
  });

  it('U5 (c) context load failed returns null', async () => {
    ctx.mockResolvedValue('failed');
    expect(await Page()).toBeNull();
  });
});

// EZD-237 (vault/plans/EZD-237.md D-Who; Q-0664 "Run benchmark needs System status and Edit model"; S15i: the
// Benchmark card under Job failures, last in the iPad order): the card shows with System status; its Run button
// only with Edit model too.
describe('EZD-237 system status page: Benchmark card', () => {
  it('EZD-237 the card with Run for System status and Edit model', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_system_status', 'edit_model']));
    const html = await render();
    expect(html).toContain('data-testid="benchmark-card"');
    expect(html).toContain('data-testid="benchmark-run"');
    expect(html.indexOf('data-testid="benchmark-card"')).toBeGreaterThan(
      html.indexOf('data-testid="system-status-jobs"'),
    );
  });

  it('EZD-237 the card without Run when Edit model is off; none without System status', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_system_status']));
    const html = await render();
    expect(html).toContain('data-testid="benchmark-card"');
    expect(html).not.toContain('data-testid="benchmark-run"');
    ctx.mockResolvedValue(ctxWith(['edit_model']));
    expect(await render()).not.toContain('benchmark-card');
  });
});

// EZD-2167 (external security audit 2026-12-17 X7; AC-EZD-2167-2): the page reads the version a benchmark run
// names on the server (the deploy's 40-hex commit, D-Version) and hands it to the Benchmark card as a prop.
describe('EZD-2167 system status page: the version comes from the server', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  type Node = { type?: unknown; props?: Record<string, unknown> };
  const find = (node: unknown, test: (n: Node) => boolean): Node | null => {
    if (node === null || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = find(n, test);
        if (hit !== null) return hit;
      }
      return null;
    }
    const n = node as Node;
    if (test(n)) return n;
    return find(n.props?.children, test);
  };

  it('the panel gets the commit for the Benchmark card', async () => {
    const commit = '422b10519b553e1eda2e5101561841633b6c5412';
    vi.stubEnv('EZD_APP_COMMIT', commit);
    ctx.mockResolvedValue(ctxWith(['settings_system_status', 'edit_model']));
    const el = await Page();
    const panel = find(el, (n) => n.props?.benchmark !== undefined);
    expect(panel?.props?.benchmark).toEqual({ canRun: true, appVersion: commit });
  });

  it('without a commit the version is dev and the build number', async () => {
    vi.stubEnv('EZD_APP_COMMIT', '');
    vi.stubEnv('EZD_APP_BUILD', '2000000060');
    ctx.mockResolvedValue(ctxWith(['settings_system_status']));
    const panel = find(await Page(), (n) => n.props?.benchmark !== undefined);
    expect(panel?.props?.benchmark).toEqual({ canRun: false, appVersion: 'dev-2000000060' });
  });
});
