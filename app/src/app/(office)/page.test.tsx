// EZD-117b E7 (vault/plans/EZD-117b.md section 4): the link is the header gear `projects-settings`, Sign out is
// the avatar menu; the header parts are stubs.
// Moved from app/src/app/page.test.tsx by EZD-117a E5 (vault/plans/EZD-117a.md section 4): the home page is now
// app/src/app/(office)/page.tsx; only the import and vi.mock paths changed, no assertion.
// EZD-289 U1–U5 (vault/plans/EZD-289.md sections 1, 3, 4; AC-EZD-289-1, -2). Expected values: plan Decided
// "Who sees the link", "Hidden, not disabled", "Load failure", "Order and place" and "Link text"; decisions/04
// row 2026-11-02 (the link, its text "Settings", to users who may open Settings); Q-0223 (presets: Owner all,
// Crew none); Q-0214 (hidden controls, never a blank page); P103a "used" row (can(null) is false). Owner is
// PERMISSION_KEYS; the Crew preset is copied from settings-pages.test.tsx lines 36–49 (migration
// 20261024100001_create_permission_catalog.sql, Q-0223). Mocks: plan section 4.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PERMISSION_KEYS, type PermissionKey } from '../../lib/permissions/catalog';
import type { PermissionContext } from '../../server/permissions';

vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../../server/auth/session', () => ({
  requireSession: async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'josh@example.com' }),
}));
vi.mock('../../server/permissions', async (orig) => ({
  ...(await orig<typeof import('../../server/permissions')>()),
  getPermissionContext: vi.fn(),
}));
vi.mock('../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../server/errors/report', () => ({ reportError: vi.fn(async () => ({})) }));
// EZD-2157: the page reads the first page of projects and the counts on the server; the stub client has no rpc.
vi.mock('../../server/projects/first-load', async (orig) => ({
  ...(await orig<typeof import('../../server/projects/first-load')>()),
  readFirstProjectPage: async () => ({ items: [], next: null }),
  readFirstProjectCounts: async () => ({
    all: 0,
    draft: 0,
    client_review: 0,
    permit_submitted: 0,
    approved: 0,
    in_build: 0,
    complete: 0,
    archived: 0,
  }),
}));
vi.mock('../../components/account/AvatarMenu', async () => {
  const { createElement } = await import('react');
  return { AvatarMenu: () => createElement('span', { 'data-testid': 'avatar-menu-trigger' }) };
});
vi.mock('../../components/notifications/NotificationBell', async () => {
  const { createElement } = await import('react');
  return {
    NotificationBell: () => createElement('button', { 'data-testid': 'notification-bell' }),
  };
});
vi.mock('../../server/projects/account', () => ({
  loadProjectsAccount: async () => ({
    name: 'Josh Bishop',
    email: 'josh@example.com',
    initials: 'JB',
  }),
}));
vi.mock('../../server/auth/actions', () => ({
  signOut: vi.fn(),
  requestSignIn: vi.fn(),
  verifySignInCode: vi.fn(),
  confirmSignInLink: vi.fn(),
  setSignInLanguage: vi.fn(),
  clearSignInEmail: vi.fn(),
}));

import { getPermissionContext } from '../../server/permissions';
import { reportError } from '../../server/errors/report';
import Page from './page';

const getCtx = vi.mocked(getPermissionContext);
const report = vi.mocked(reportError);

const CREW: PermissionKey[] = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

const ctxWith = (keys: readonly PermissionKey[]): PermissionContext => ({
  appUserId: 'u1',
  membershipId: 'm1',
  scope: 'all',
  permissions: new Set<PermissionKey>(keys),
  listedProjectIds: new Set(),
});

const renderHome = async () => renderToStaticMarkup((await Page()) as ReactElement);

// The Settings link element(s): every opening <a> tag carrying data-testid="projects-settings".
const settingsLinks = (html: string): string[] =>
  html.match(/<a\b[^>]*data-testid="projects-settings"[^>]*>/g) ?? [];

describe('EZD-289 home page Settings link', () => {
  afterEach(() => {
    getCtx.mockReset();
    report.mockClear();
  });

  it('U1 owner: one Settings link to /settings with the label Company settings, before the avatar menu; no report', async () => {
    getCtx.mockResolvedValue(ctxWith(PERMISSION_KEYS));
    const html = await renderHome();
    const links = settingsLinks(html);
    expect(links).toHaveLength(1);
    expect(links[0]).toContain('href="/settings"');
    expect(links[0]).toContain('aria-label="Company settings"');
    expect(html.indexOf('data-testid="projects-settings"')).toBeLessThan(
      html.indexOf('data-testid="avatar-menu-trigger"'),
    );
    expect(report).not.toHaveBeenCalled();
  });

  it('U2 crew: no Settings link; avatar menu present', async () => {
    getCtx.mockResolvedValue(ctxWith(CREW));
    const html = await renderHome();
    expect(html).not.toContain('data-testid="projects-settings"');
    expect(html).toContain('data-testid="avatar-menu-trigger"');
  });

  it('U3 no membership (null context): no Settings link; avatar menu present; no report', async () => {
    getCtx.mockResolvedValue(null);
    const html = await renderHome();
    expect(html).not.toContain('data-testid="projects-settings"');
    expect(html).toContain('data-testid="avatar-menu-trigger"');
    expect(report).not.toHaveBeenCalled();
  });

  it('U4 load failure: no Settings link; the avatar menu and the disclaimer render; reported once', async () => {
    getCtx.mockRejectedValue(new Error('x'));
    const html = await renderHome();
    expect(html).not.toContain('data-testid="projects-settings"');
    expect(html).toContain('data-testid="avatar-menu-trigger"');
    expect(html).toContain('data-testid="disclaimer"');
    expect(report).toHaveBeenCalledTimes(1);
    const [error, where] = report.mock.calls[0];
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('home_permissions_load_failed');
    expect(where).toEqual({ source: 'function', location: 'home.settings_link' });
  });

  it('U5 one Settings switch (System status) alone: one Settings link', async () => {
    getCtx.mockResolvedValue(ctxWith(['view_projects', 'settings_system_status']));
    const html = await renderHome();
    expect(settingsLinks(html)).toHaveLength(1);
  });
});
