// EZD-3149 (AC-EZD-3149-2 "the Settings Render models page is not linked and answers not found"; server/renders/
// ai-switch.ts). With AI client renders off: the page is not found (before the session or permissions are read), the
// Settings nav has no Render models link, and /settings does not open it as the first section. With the switch on (as
// every other settings test runs) the page, the link and the first-section choice are as before.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PermissionKey } from '../../../../lib/permissions/catalog';
import type { PermissionContext } from '../../../../server/permissions';

const nav = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  redirect: vi.fn((href: string) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
}));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  notFound: nav.notFound,
  redirect: nav.redirect,
  usePathname: () => '/settings/company',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));
vi.mock('next/server', () => ({ connection: async () => {} }));
const session = vi.hoisted(() => ({
  requireSession: vi.fn(async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'josh@example.com' })),
}));
vi.mock('../../../../server/auth/session', () => session);
vi.mock('../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../server/settings/shell-data', async (orig) => ({
  ...(await orig<typeof import('../../../../server/settings/shell-data')>()),
  settingsPermissionContext: vi.fn(),
  loadSettingsShellData: vi.fn(async () => ({
    companyName: 'Worth Properties',
    initials: 'JB',
    userName: 'Josh',
    activeMembers: 1,
    catalogItems: null,
    billed: false,
  })),
}));
vi.mock('../../../../server/render-settings/render-settings', async (orig) => ({
  ...(await orig<typeof import('../../../../server/render-settings/render-settings')>()),
  loadRenderModelsSettings: vi.fn(async () => null),
}));
vi.mock('../../../../server/errors/report', () => ({ reportError: vi.fn(async () => {}) }));

import { MessagesProvider } from '../../../../lib/messages';
import { catalogFor } from '../../../../server/messages/catalog';
import { settingsPermissionContext } from '../../../../server/settings/shell-data';
import { SettingsRoot } from '../../../../server/settings/settings-root';
import SettingsIndex from '../page';
import Page from './page';

const ctx = vi.mocked(settingsPermissionContext);

const ctxWith = (keys: readonly PermissionKey[]): PermissionContext => ({
  appUserId: 'u1',
  membershipId: 'm1',
  scope: 'all',
  permissions: new Set<PermissionKey>(keys),
  listedProjectIds: new Set(),
});

const navHtml = async () =>
  renderToStaticMarkup((await SettingsRoot({ children: <p>page</p> })) as ReactElement);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('EZD-3149 Settings > Render models with AI client renders off', () => {
  it('AC-EZD-3149-2 the page answers not found, before the session is read', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    ctx.mockResolvedValue(ctxWith(['settings_render_models', 'see_company_costs']));
    await expect(Page()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(nav.notFound).toHaveBeenCalledTimes(1);
    expect(session.requireSession).not.toHaveBeenCalled();
  });

  it('with the switch on the page is not refused as not found', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    ctx.mockResolvedValue(ctxWith(['settings_render_models']));
    await Page();
    expect(nav.notFound).not.toHaveBeenCalled();
  });

  it('AC-EZD-3149-2 the Settings nav has no Render models link while off, and has it with the switch on', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_company', 'settings_render_models']));
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    const off = await navHtml();
    expect(off).toContain('href="/settings/company"');
    expect(off).not.toContain('href="/settings/render-models"');
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    expect(await navHtml()).toContain('href="/settings/render-models"');
  });

  it('AC-EZD-3149-2 /settings never opens Render models as the first section while off', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_render_models']));
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    // EZD-2240 (AC-EZD-2240-1): the same switch now opens Settings > Render worker, which stays while off; Render models
    // is still never the first section.
    await expect(SettingsIndex()).rejects.toThrow('NEXT_REDIRECT /settings/render-worker');
    expect(nav.redirect).not.toHaveBeenCalledWith('/settings/render-models');
    // With no Settings switch at all, the no-access line as before.
    ctx.mockResolvedValue(ctxWith(['view_projects']));
    nav.redirect.mockClear();
    const html = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
        {(await SettingsIndex()) as ReactElement}
      </MessagesProvider>,
    );
    expect(nav.redirect).not.toHaveBeenCalled();
    expect(html).toContain('data-testid="no-access"');
    ctx.mockResolvedValue(ctxWith(['settings_render_models']));
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    await expect(SettingsIndex()).rejects.toThrow('NEXT_REDIRECT /settings/render-models');
  });
});
