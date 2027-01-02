// EZD-2240 (AC-EZD-2240-1 "With AI_CLIENT_RENDERS unset, Settings has a "Render worker" section, for the same
// permission as the worker card has today, that issues the connect token, shows the worker's status, last heartbeat and
// GPU label, and revokes it. It uses the existing WorkerCard, not a copy."; AC-EZD-2240-2 "The Render models page stays
// not found while AI client renders are off. With them on, the worker card is shown in one place only.";
// AC-EZD-2240-4 "a member without the permission ... can neither see nor issue nor revoke a token"). The server page
// with the session, permissions and the card's read stubbed (CLAUDE.md rule 5).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PermissionKey } from '../../../../lib/permissions/catalog';
import type { WorkerSummary } from '../../../../lib/render-settings/models';
import type { PermissionContext } from '../../../../server/permissions';

const nav = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  notFound: nav.notFound,
  usePathname: () => '/settings/render-worker',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));
vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('../../../../server/auth/session', () => ({
  requireSession: vi.fn(async () => ({
    authUserId: 'a1',
    appUserId: 'u1',
    email: 'josh@example.com',
  })),
}));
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
vi.mock('../../../../server/renders/worker-card', () => ({ loadWorkerCard: vi.fn() }));
vi.mock('../../../../server/errors/report', () => ({ reportError: vi.fn(async () => {}) }));

import { MessagesProvider } from '../../../../lib/messages';
import { catalogFor } from '../../../../server/messages/catalog';
import { reportError } from '../../../../server/errors/report';
import { loadWorkerCard } from '../../../../server/renders/worker-card';
import { SettingsRoot } from '../../../../server/settings/settings-root';
import { settingsPermissionContext } from '../../../../server/settings/shell-data';
import { StateHost } from '../../../../components/states/StateHost';
import RenderModelsPage from '../render-models/page';
import Loading from './loading';
import Page from './page';

const ctx = vi.mocked(settingsPermissionContext);
const card = vi.mocked(loadWorkerCard);

const ctxWith = (keys: readonly PermissionKey[]): PermissionContext => ({
  appUserId: 'u1',
  membershipId: 'm1',
  scope: 'all',
  permissions: new Set<PermissionKey>(keys),
  listedProjectIds: new Set(),
});

// A worker whose last heartbeat was a moment ago (the card reads its age against the browser's clock).
const CONNECTED: WorkerSummary = {
  worker: {
    name: 'Office Mac',
    gpuLabel: 'Apple M4 Max',
    gpuMemoryGb: 48,
    workerVersion: '1.2',
    runner: 'blender',
    tiers: ['standard'],
    routable: true,
    lastHeartbeatAt: new Date(Date.now() - 5_000).toISOString(),
    connected: true,
  },
  company: 'Worth Properties',
  localFirst: true,
  timeoutMinutes: 2,
  lastJob: null,
  queue: 0,
  localJobs: 0,
  periodRenders: 0,
  cloudRuns: 0,
};

const html = (el: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <StateHost>{el}</StateHost>
    </MessagesProvider>,
  );
const text = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ');
const navHtml = async () =>
  renderToStaticMarkup((await SettingsRoot({ children: <p>page</p> })) as ReactElement);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('EZD-2240 Settings > Render worker', () => {
  it('AC-EZD-2240-1 with AI_CLIENT_RENDERS unset the section is in the nav and the page draws the worker card', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    ctx.mockResolvedValue(ctxWith(['settings_render_models']));
    card.mockResolvedValue(CONNECTED);

    const links = await navHtml();
    expect(links).toContain('href="/settings/render-worker"');
    expect(links).toContain('Render worker');
    expect(links).not.toContain('href="/settings/render-models"');

    const out = html((await Page()) as ReactElement);
    expect(out).toContain('data-settings-page="render_worker"');
    expect(out).toContain('<h1');
    expect(text(out)).toContain('Render worker');
    // The existing WorkerCard: its status pill, worker row with the GPU label, Last heartbeat, Connect and Revoke.
    expect(out).toContain('data-testid="render-worker-card"');
    expect(out).toMatch(/data-testid="render-worker-status"[^>]*data-status="connected"/);
    expect(text(out)).toContain('Apple M4 Max');
    expect(text(out)).toContain('Last heartbeat');
    expect(
      text(/data-testid="render-worker-heartbeat"[^>]*>(.*?)<\/dd>/.exec(out)?.[1] ?? ''),
    ).toBe('just now');
    expect(out).toContain('data-testid="render-worker-connect"');
    expect(out).toContain('data-testid="render-worker-revoke"');
  });

  it('AC-EZD-2240-2 Render models stays not found while off; Render worker is open with the switch on or off', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_render_models']));
    card.mockResolvedValue(CONNECTED);
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    await expect(RenderModelsPage()).rejects.toThrow('NEXT_NOT_FOUND');
    for (const value of ['', 'on']) {
      vi.stubEnv('AI_CLIENT_RENDERS', value);
      expect(html((await Page()) as ReactElement)).toContain('data-testid="render-worker-card"');
    }
    expect(nav.notFound).toHaveBeenCalledTimes(1);
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    const both = await navHtml();
    expect(both).toContain('href="/settings/render-models"');
    expect(both).toContain('href="/settings/render-worker"');
  });

  it('AC-EZD-2240-4 without settings_render_models: no-access in place, the card is never read, no nav link', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    ctx.mockResolvedValue(ctxWith(['view_projects', 'see_company_costs', 'settings_company']));
    const out = html((await Page()) as ReactElement);
    expect(out).toContain('data-testid="no-access"');
    expect(out).not.toContain('render-worker-card');
    expect(card).not.toHaveBeenCalled();
    expect(await navHtml()).not.toContain('href="/settings/render-worker"');
  });

  it('Cloud fallback dollars only with See company costs', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_render_models']));
    card.mockResolvedValue({ ...CONNECTED, cloudRuns: 2, cloudUsd: 0.28 });
    expect(text(html((await Page()) as ReactElement))).not.toContain('$0.28');
    ctx.mockResolvedValue(ctxWith(['settings_render_models', 'see_company_costs']));
    expect(text(html((await Page()) as ReactElement))).toContain('$0.28');
  });

  it('a failed read is reported by code and shows the inline error with Retry; loading shows skeletons', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_render_models']));
    card.mockRejectedValue(new Error('boom'));
    const out = html((await Page()) as ReactElement);
    expect(out).toContain('data-testid="render-worker-load-error"');
    expect(text(out)).toContain("Couldn't load the render worker. Try again.");
    expect(vi.mocked(reportError).mock.calls[0]?.[0]).toEqual(
      new Error('render_worker_load_failed'),
    );
    expect(html(<Loading />)).toContain('data-testid="render-worker-loading"');
  });

  it('with no worker connected: Not connected, no worker row, no heartbeat and no Revoke', async () => {
    ctx.mockResolvedValue(ctxWith(['settings_render_models']));
    card.mockResolvedValue({ ...CONNECTED, worker: null });
    const out = html((await Page()) as ReactElement);
    expect(out).toMatch(/data-testid="render-worker-status"[^>]*data-status="not_connected"/);
    expect(out).not.toContain('render-worker-heartbeat');
    expect(out).not.toContain('render-worker-revoke');
    expect(out).toContain('data-testid="render-worker-connect"');
  });
});
