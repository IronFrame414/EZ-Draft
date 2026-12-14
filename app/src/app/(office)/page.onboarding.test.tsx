// EZD-1713 (AC-EZD-1713-1; vault/build/assumptions/EZD-1713.md Settled "Onboarding steps": after the first sign-in
// the owner does the steps, then Projects; an owner who leaves part way resumes at the first unfinished step). The
// Projects page with stubbed session, permissions and database reads: a company with a step left sends its owner
// (Company settings switch) to /onboarding; a company with none, a member without the switch, and a failed step
// read all show Projects. With billing off sign-up is closed, so the step is not read at all.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PermissionKey } from '../../lib/permissions/catalog';

const h = vi.hoisted(() => ({
  keys: [] as string[],
  step: null as string | null | Error,
  stepReads: 0,
  started: [] as string[],
  // While set, every read waits on it after it has started.
  hold: null as Promise<void> | null,
}));

class Redirected extends Error {
  constructor(readonly to: string) {
    super(`redirect:${to}`);
  }
}

vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirected(to);
  },
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../../server/auth/session', () => ({
  requireSession: async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'dana@harbor.example' }),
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
vi.mock('../../server/settings/shell-data', () => ({
  settingsPermissionContext: async () => {
    h.started.push('permissions');
    await (h.hold ?? Promise.resolve());
    return { permissions: new Set(h.keys), scope: 'all', listedProjectIds: new Set() };
  },
}));
vi.mock('../../server/projects/account', () => ({
  loadProjectsAccount: async () => {
    h.started.push('account');
    await (h.hold ?? Promise.resolve());
    return { name: 'Dana Reyes', email: 'dana@harbor.example', initials: 'DR' };
  },
}));
vi.mock('../../server/onboarding/onboarding', () => ({
  loadOnboardingStep: async () => {
    h.started.push('step');
    h.stepReads += 1;
    await (h.hold ?? Promise.resolve());
    if (h.step instanceof Error) throw h.step;
    return h.step;
  },
}));
vi.mock('../../components/projects/ProjectsView', async () => {
  const { createElement } = await import('react');
  return {
    ProjectsView: () => createElement('div', { 'data-testid': 'projects-view' }),
    ProjectsNoAccessView: () => createElement('div', { 'data-testid': 'projects-no-access' }),
  };
});

import { reportError } from '../../server/errors/report';
import Page from './page';

const OWNER: PermissionKey[] = ['view_projects', 'create_projects', 'settings_company', 'settings_users'];

const open = async (): Promise<{ redirect: string | null; html: string }> => {
  try {
    return { redirect: null, html: renderToStaticMarkup((await Page()) as ReactElement) };
  } catch (e) {
    if (e instanceof Redirected) return { redirect: e.to, html: '' };
    throw e;
  }
};

describe('EZD-1713 Projects sends a new company\'s owner to onboarding', () => {
  beforeEach(() => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
    vi.stubEnv('STRIPE_MODE', 'stub');
    h.keys = [...OWNER];
    h.step = null;
    h.stepReads = 0;
    h.started = [];
    h.hold = null;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('with a step left, the owner goes to /onboarding (either step)', async () => {
    for (const step of ['company', 'team']) {
      h.step = step;
      expect((await open()).redirect, step).toBe('/onboarding');
    }
  });

  it('with onboarding finished, the owner lands on Projects', async () => {
    const r = await open();
    expect(r.redirect).toBeNull();
    expect(r.html).toContain('data-testid="projects-view"');
  });

  it('a member without the Company settings switch sees Projects even while a step is left', async () => {
    h.step = 'team';
    h.keys = ['view_projects'];
    const r = await open();
    expect(r.redirect).toBeNull();
    expect(r.html).toContain('data-testid="projects-view"');
  });

  it('a failed step read is reported by code and Projects still shows', async () => {
    h.step = new Error('boom: secret detail');
    const r = await open();
    expect(r.redirect).toBeNull();
    expect(r.html).toContain('data-testid="projects-view"');
    expect(reportError).toHaveBeenCalledTimes(1);
    expect((vi.mocked(reportError).mock.calls[0][0] as Error).message).toBe('onboarding_step_load_failed');
  });

  it('with billing off (sign-up closed) the step is never read', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
    vi.stubEnv('STRIPE_MODE', '');
    h.step = 'company';
    const r = await open();
    expect(r.redirect).toBeNull();
    expect(h.stepReads).toBe(0);
  });

  it('the step is read together with the permissions and the account (CLAUDE.md rule 11)', async () => {
    let release = (): void => {};
    h.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const page = Page();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // All three have started while none of them has answered.
    expect(h.started).toEqual(['permissions', 'account', 'step']);
    release();
    await page;
  });
});
