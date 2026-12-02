// EZD-1713 (AC-EZD-1713-1; vault/build/assumptions/EZD-1713.md Settled "Onboarding steps": (1) Company, the
// identity form with the name prefilled; (2) Invite your team, which can be skipped; an owner who leaves part way
// resumes at the first unfinished step; the wording row "Your company", "Invite your team", "Skip for now",
// "Continue"). The page with stubbed session, permissions and database reads. A company with no step left, and a
// member without the Company settings switch, are sent to Projects.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PermissionKey } from '../../../lib/permissions/catalog';

const h = vi.hoisted(() => ({
  keys: [] as string[],
  step: 'company' as string | null | Error,
  company: {
    name: 'Harbor Remodeling',
    logo: null,
    licenseNo: null,
    contact: {},
  } as Record<string, unknown> | null,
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
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('../../../server/auth/session', () => ({
  requireSession: async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'dana@harbor.example' }),
}));
vi.mock('../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../server/errors/report', () => ({ reportError: vi.fn(async () => ({})) }));
vi.mock('../../../server/settings/shell-data', () => ({
  settingsPermissionContext: async () => {
    h.started.push('permissions');
    await (h.hold ?? Promise.resolve());
    return { permissions: new Set(h.keys), scope: 'all', listedProjectIds: new Set() };
  },
}));
vi.mock('../../../server/onboarding/onboarding', () => ({
  loadOnboardingStep: async () => {
    h.started.push('step');
    await (h.hold ?? Promise.resolve());
    if (h.step instanceof Error) throw h.step;
    return h.step;
  },
}));
vi.mock('../../../server/company/company', () => ({
  loadCompany: async () => {
    h.started.push('company');
    await (h.hold ?? Promise.resolve());
    return h.company;
  },
}));

import { reportError } from '../../../server/errors/report';
import Page from './page';

const OWNER: PermissionKey[] = ['view_projects', 'settings_company', 'settings_users'];
const render = async () => renderToStaticMarkup((await Page()) as ReactElement);
const redirectOf = async (): Promise<string | null> => {
  try {
    await Page();
    return null;
  } catch (e) {
    if (e instanceof Redirected) return e.to;
    throw e;
  }
};

describe('EZD-1713 the onboarding page', () => {
  beforeEach(() => {
    h.keys = [...OWNER];
    h.step = 'company';
    h.company = { name: 'Harbor Remodeling', logo: null, licenseNo: null, contact: {} };
    h.started = [];
    h.hold = null;
  });
  afterEach(() => vi.clearAllMocks());

  it('step 1 is Your company, with the name from sign-up prefilled and Continue', async () => {
    const html = await render();
    expect(html).toContain('data-step="company"');
    expect(html).toContain('Step 1 of 2');
    expect(html).toMatch(/<h1[^>]*data-testid="onboarding-title"[^>]*>Your company<\/h1>/);
    expect(html).toMatch(/data-testid="onboarding-company-name"[^>]*value="Harbor Remodeling"/);
    for (const field of ['licenseNo', 'phone', 'email', 'website', 'address']) {
      expect(html, field).toContain(`data-testid="onboarding-company-${field}"`);
    }
    expect(html).toContain('data-testid="onboarding-logo-pick"');
    expect(html).toMatch(/data-testid="onboarding-continue"[^>]*>Continue</);
    expect(html).not.toContain('data-testid="onboarding-skip"');
    expect(html).toContain('data-testid="disclaimer"');
  });

  it('an owner who left after step 1 resumes at Invite your team, which can be skipped', async () => {
    h.step = 'team';
    const html = await render();
    expect(html).toContain('data-step="team"');
    expect(html).toContain('Step 2 of 2');
    expect(html).toMatch(/<h1[^>]*data-testid="onboarding-title"[^>]*>Invite your team<\/h1>/);
    expect(html).toMatch(/data-testid="onboarding-invite"[^>]*>.*Invite user</s);
    expect(html).toMatch(/data-testid="onboarding-skip"[^>]*>Skip for now</);
    expect(html).not.toContain('data-testid="onboarding-company-name"');
  });

  it('without the Users switch the Invite button is hidden, not greyed (Q-0214); Skip stays', async () => {
    h.step = 'team';
    h.keys = ['view_projects', 'settings_company'];
    const html = await render();
    expect(html).not.toContain('data-testid="onboarding-invite"');
    expect(html).toContain('data-testid="onboarding-skip"');
  });

  it('a company with no step left goes to Projects', async () => {
    h.step = null;
    expect(await redirectOf()).toBe('/');
  });

  it('a member without the Company settings switch goes to Projects', async () => {
    h.keys = ['view_projects', 'settings_users'];
    expect(await redirectOf()).toBe('/');
  });

  it('a failed step read is reported by code and goes to Projects, never a blank page', async () => {
    h.step = new Error('boom: secret detail');
    expect(await redirectOf()).toBe('/');
    expect(reportError).toHaveBeenCalledTimes(1);
    expect((vi.mocked(reportError).mock.calls[0][0] as Error).message).toBe('onboarding_load_failed');
  });

  it('starts its three reads together, not one after another (CLAUDE.md rule 11)', async () => {
    let release = (): void => {};
    h.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const page = Page();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // All three have started while none of them has answered.
    expect(h.started).toEqual(['permissions', 'step', 'company']);
    release();
    await page;
  });
});
