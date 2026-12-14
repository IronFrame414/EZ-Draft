// EZD-2157 (AC-EZD-2157-1, -4; hand-test 2026-12-13). Expected values: AC-EZD-2157-1 (the server render reads the
// first page and the counts itself, both started together, and passes them to the client list); AC-EZD-2157-4
// (the server read keeps the routes' View projects check: both routes answer 403 without it, architecture
// "Projects page" Routes); page header (after a failed permission load the routes answer; a failed read is
// reported and the browser loads that part). All reads are held open here; all must have started before any
// answers.
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PermissionKey } from '../../lib/permissions/catalog';
import type { ProjectCounts, ProjectPage } from '../../lib/projects/projects';

vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('../../server/auth/session', () => ({
  requireSession: async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'josh@example.com' }),
}));
const CLIENT = { session: 'client' };
vi.mock('../../server/auth/supabase-server', () => ({ createSessionClient: () => CLIENT }));
vi.mock('../../server/errors/report', () => ({ reportError: vi.fn(async () => ({})) }));
vi.mock('../../server/settings/shell-data', () => ({ settingsPermissionContext: vi.fn() }));
vi.mock('../../server/projects/account', () => ({ loadProjectsAccount: vi.fn() }));
vi.mock('../../server/projects/projects', () => ({
  listProjects: vi.fn(),
  countProjects: vi.fn(),
}));
vi.mock('../../components/projects/ProjectsView', () => ({
  ProjectsView: () => null,
  ProjectsNoAccessView: () => null,
}));

import { ProjectsNoAccessView, ProjectsView } from '../../components/projects/ProjectsView';
import { reportError } from '../../server/errors/report';
import { loadProjectsAccount } from '../../server/projects/account';
import { countProjects, listProjects } from '../../server/projects/projects';
import { settingsPermissionContext } from '../../server/settings/shell-data';
import Page from './page';

function held<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

const ACCOUNT = { name: 'Josh Bishop', email: 'josh@example.com', initials: 'JB' };
const PAGE: ProjectPage = {
  items: [
    { id: 'p1', name: 'Alpha', clientName: null, address: '1 A St', status: 'draft', openItems: 0, hasThumbnail: false },
    { id: 'p2', name: 'Beta', clientName: 'Acme', address: '2 B St', status: 'approved', openItems: 3, hasThumbnail: true },
  ],
  next: 'cursor1',
};
const COUNTS: ProjectCounts = {
  all: 60,
  draft: 20,
  client_review: 10,
  permit_submitted: 10,
  approved: 10,
  in_build: 10,
  complete: 4,
  archived: 2,
};

const ctxWith = (keys: PermissionKey[]) =>
  ({
    appUserId: 'u1',
    membershipId: 'm1',
    scope: 'all',
    permissions: new Set<PermissionKey>(keys),
    listedProjectIds: new Set<string>(),
  }) as never;

/** The props of the first element of the given component type in a server-rendered tree. */
function propsOf(node: unknown, type: unknown): Record<string, unknown> | null {
  if (node === null || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = propsOf(child, type);
      if (found) return found;
    }
    return null;
  }
  const el = node as ReactElement<Record<string, unknown>>;
  if (el.type === type) return el.props;
  return propsOf(el.props?.children, type);
}

afterEach(() => {
  vi.mocked(reportError).mockClear();
  vi.mocked(loadProjectsAccount).mockReset();
  vi.mocked(settingsPermissionContext).mockReset();
  vi.mocked(listProjects).mockReset();
  vi.mocked(countProjects).mockReset();
});

describe('EZD-2157 the Projects page reads its first page and counts on the server', () => {
  it('AC-EZD-2157-1 the first page and the counts start together with the other reads, before any answers, and reach the list', async () => {
    const ctx = held<never>();
    const account = held<typeof ACCOUNT>();
    const list = held<ProjectPage>();
    const counts = held<ProjectCounts>();
    vi.mocked(settingsPermissionContext).mockReturnValue(ctx.promise);
    vi.mocked(loadProjectsAccount).mockReturnValue(account.promise);
    vi.mocked(listProjects).mockReturnValue(list.promise);
    vi.mocked(countProjects).mockReturnValue(counts.promise);

    let done = false;
    const page = Page().then((el) => {
      done = true;
      return el;
    });
    await tick();
    // Nothing has answered, and every read has started.
    expect(settingsPermissionContext).toHaveBeenCalledTimes(1);
    expect(loadProjectsAccount).toHaveBeenCalledTimes(1);
    expect(listProjects).toHaveBeenCalledTimes(1);
    expect(countProjects).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);
    // The client loader's first load: tab All, sort Last edited, first page, no search; through the session client.
    expect(vi.mocked(listProjects).mock.calls[0]).toEqual([
      CLIENT,
      { tab: 'all', sort: 'edited', after: null },
    ]);
    expect(vi.mocked(countProjects).mock.calls[0]).toEqual([CLIENT]);

    // The counts answer first: the page read was not waiting for them.
    counts.resolve(COUNTS);
    list.resolve(PAGE);
    account.resolve(ACCOUNT);
    await tick();
    expect(done).toBe(false);
    ctx.resolve(ctxWith(['view_projects']));

    const tree = await page;
    expect(propsOf(tree, ProjectsView)?.initial).toEqual({ page: PAGE, counts: COUNTS });
    expect(reportError).not.toHaveBeenCalled();
  });

  it('AC-EZD-2157-4 without View projects nothing that was read reaches the browser: No access, and no list', async () => {
    vi.mocked(settingsPermissionContext).mockResolvedValue(ctxWith(['check_off_tasks']));
    vi.mocked(loadProjectsAccount).mockResolvedValue(ACCOUNT);
    vi.mocked(listProjects).mockResolvedValue(PAGE);
    vi.mocked(countProjects).mockResolvedValue(COUNTS);
    const tree = await Page();
    expect(propsOf(tree, ProjectsView)).toBeNull();
    const noAccess = propsOf(tree, ProjectsNoAccessView);
    expect(noAccess).not.toBeNull();
    expect(JSON.stringify(noAccess)).not.toContain('Alpha');
    expect(noAccess).not.toHaveProperty('initial');
  });

  it('AC-EZD-2157-4 no membership (null context): No access, and no list', async () => {
    vi.mocked(settingsPermissionContext).mockResolvedValue(null);
    vi.mocked(loadProjectsAccount).mockResolvedValue(ACCOUNT);
    vi.mocked(listProjects).mockResolvedValue(PAGE);
    vi.mocked(countProjects).mockResolvedValue(COUNTS);
    const tree = await Page();
    expect(propsOf(tree, ProjectsView)).toBeNull();
    expect(propsOf(tree, ProjectsNoAccessView)).not.toHaveProperty('initial');
  });

  it('AC-EZD-2157-4 after a failed permission load the server list is not handed over: the routes answer, as before', async () => {
    vi.mocked(settingsPermissionContext).mockResolvedValue('failed');
    vi.mocked(loadProjectsAccount).mockResolvedValue(ACCOUNT);
    vi.mocked(listProjects).mockResolvedValue(PAGE);
    vi.mocked(countProjects).mockResolvedValue(COUNTS);
    const tree = await Page();
    const view = propsOf(tree, ProjectsView);
    expect(view).not.toBeNull();
    expect(view?.initial).toBeNull();
  });

  it('a failed list read is reported once and the browser loads that part: the counts still reach the list', async () => {
    vi.mocked(settingsPermissionContext).mockResolvedValue(ctxWith(['view_projects']));
    vi.mocked(loadProjectsAccount).mockResolvedValue(ACCOUNT);
    vi.mocked(listProjects).mockRejectedValue(new Error('db down'));
    vi.mocked(countProjects).mockResolvedValue(COUNTS);
    const tree = await Page();
    expect(propsOf(tree, ProjectsView)?.initial).toEqual({ page: null, counts: COUNTS });
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]?.[1]).toEqual({
      source: 'function',
      location: 'home.projects',
    });
  });

  it('a failed counts read is reported once and the first page still reaches the list', async () => {
    vi.mocked(settingsPermissionContext).mockResolvedValue(ctxWith(['view_projects']));
    vi.mocked(loadProjectsAccount).mockResolvedValue(ACCOUNT);
    vi.mocked(listProjects).mockResolvedValue(PAGE);
    vi.mocked(countProjects).mockRejectedValue(new Error('db down'));
    const tree = await Page();
    expect(propsOf(tree, ProjectsView)?.initial).toEqual({ page: PAGE, counts: null });
    expect(reportError).toHaveBeenCalledTimes(1);
  });
});
