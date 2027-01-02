// EZD-1709a (AC-EZD-1709a-1): one case per States row of S01 Projects and S15 to S15h Settings, each expecting the
// decided and built result. Untagged, so desktop 1600 x 1000. Every case makes its own company (never tenant 1) and
// members and signs in with signInAs.
//
// Left out (vault/build/assumptions/EZD-1709a.md Settled): S16 (retired, Q-0234) and the EZ Binder sync-failure rows
// of S15 and S15a (no connection in v1, Q-0190). The "not connected" rows are tested as the sync controls being absent.
//
// Expected values: S01 and S15-S15h States; Q-0214 (empty line plus main button, failed load inline with Retry, no
// access "You don't have access to this. Ask your supervisor.", controls hidden, not greyed); the Settled rows of
// vault/build/assumptions/EZD-1709a.md; the wording rows of the tickets that built each screen (EZD-117b, EZD-104,
// EZD-106, EZD-112, EZD-709, EZD-712, EZD-116, EZD-1617, EZD-1102, EZD-1104a, EZD-1117, EZD-613, EZD-1710, EZD-131),
// as their own specs pin them; the Open rows of vault/build/assumptions/EZD-1709a.md (how a Settings "error" row is
// met in a browser, the Libraries offline line); the locked-card row is EZD-2148's (Q-0934: the editor's initials).
//
// How each kind of state is reached:
// - loading, browser-loaded (Projects list, Users list, Libraries tab, code rules list): the data request is held.
// - loading, server-loaded Settings pages: the page is opened from the Settings nav and the navigation's RSC request
//   is held, so the page's loading.tsx shows. EZD-2189: Company, Title block and Defaults (S15a, S15b, S15d) instead
//   hold the page's own server read of the company row (test-harness/e2e/server-read-hold.ts), so the navigation is
//   answered at once with the loading screen and the page follows on release, as on a slow read. Holding the whole
//   navigation left the old page up whenever the click came before the router had the prefetched loading screen.
// - error: a browser-loaded list is answered 500 (inline error with Retry); a server-loaded Settings page shows its
//   error on a failed save (the save request answered 500): inline error with Retry, edits kept.
// - offline: the network helper (EZD-015a).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page, Request, Route } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
  type Network,
} from '../test-harness/e2e/test';
import {
  noviewMember,
  ownerMember,
  seedFixtureH,
  viewerMember,
} from '../test-harness/projects-search-fixture';
import { holdPageRead } from '../test-harness/e2e/server-read-hold';
import { addUser } from '../test-harness/users/fixtures';

const NO_ACCESS = "You don't have access to this. Ask your supervisor.";
const SAVE_FAILED = "Couldn't save. Your changes are still here. Try again.";
const DB_DOWN = JSON.stringify({
  error: { code: 'db_unavailable', message_key: 'error.db_unavailable' },
});

type Fx = { page: Page; signInAs: (email: string) => Promise<unknown>; network: Network };
type Case = { screen: string; row: string; run: (fx: Fx) => Promise<void> };

const tid = (page: Page, id: string) => page.getByTestId(id);
const nav = (page: Page, id: string) => page.locator(`[data-settings-nav="${id}"]`);
const fail500 = (route: Route) =>
  route.fulfill({ status: 500, contentType: 'application/json', body: DB_DOWN });

// A company with one member holding `permissions`, signed in.
async function signedIn(fx: Fx, permissions: string[]) {
  const tenant = await createTenant();
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, permissions as never);
  await fx.signInAs(member.email);
  return { tenant, member };
}

// Holds every request whose path is `path` until the returned release is called.
async function hold(page: Page, match: (url: URL) => boolean) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(match, async (route) => {
    await gate;
    await route.continue();
  });
  return release;
}

const fromReady: Record<string, string> = {
  '/settings/company': 'company-form',
  '/settings/title-block': 'title-block-form',
};

// A Settings nav link prefetches on intent only (EZD-2066): the pointer rests on it and its prefetch (which carries
// the section's loading.tsx) finishes before the click, as when a person moves to a link and then clicks it.
// EZD-2196: Next 16 prefetches in two requests, the route tree (`next-router-segment-prefetch: /_tree`, no
// loading.tsx) and then the prefetch that carries the loading segment (no segment header). Waiting for the first
// response only let the click land while the second was still arriving: the router then opened the page with no
// loading segment and an empty content area until the held read ended (CI run 50281462300 attempt 1, S15a). So
// both requests are waited for until they end (the router cancels each body once it has read it, so a prefetch
// ends as finished or as aborted), then two frames for the router to store them.
async function intent(page: Page, section: string, target: string) {
  const ended = (segment: string | undefined) =>
    new Promise<void>((resolve) => {
      const on = (request: Request) => {
        const h = request.headers();
        if (
          new URL(request.url()).pathname !== target ||
          h['next-router-prefetch'] === undefined ||
          h['next-router-segment-prefetch'] !== segment
        )
          return;
        page.off('requestfinished', on);
        page.off('requestfailed', on);
        resolve();
      };
      page.on('requestfinished', on);
      page.on('requestfailed', on);
    });
  const prefetched = Promise.all([ended('/_tree'), ended(undefined)]);
  await nav(page, section).hover();
  await prefetched;
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await page.waitForLoadState('networkidle');
}

// EZD-2189: holds the company's server read of `tenant`.`column` (the target page's own read) while `run` goes;
// always let go after.
async function withPageRead(
  tenantId: string,
  column: string,
  run: (release: () => void) => Promise<void>,
) {
  const release = holdPageRead({ tenantId, table: 'tenant', column });
  try {
    await run(release);
  } finally {
    release();
  }
}

// Opens `from`, then the Settings nav item `section` with the navigation's RSC request held, or (EZD-2189, `read`
// given) the target page's own server read held: the target page's loading.tsx shows (`loading`), then the page
// (`ready`) once the request or read is let through.
async function navLoading(
  page: Page,
  from: string,
  section: string,
  target: string,
  loading: string,
  ready: string,
  read?: { tenantId: string; column: string },
) {
  await page.goto(from);
  await expect(tid(page, fromReady[from] as string)).toBeVisible();
  await intent(page, section, target);
  const shows = async (release: () => void) => {
    await nav(page, section).click();
    await expect(tid(page, loading)).toBeVisible();
    await expect(tid(page, loading).locator('[data-skeleton]').first()).toBeVisible();
    await expect(tid(page, ready)).toHaveCount(0);
    release();
    await expect(tid(page, ready)).toBeVisible();
    await expect(tid(page, loading)).toHaveCount(0);
  };
  if (read) {
    await withPageRead(read.tenantId, read.column, shows);
    return;
  }
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === target,
    async (route) => {
      const h = route.request().headers();
      if (h['rsc'] !== undefined && h['next-router-prefetch'] === undefined) await gate;
      await route.continue();
    },
  );
  await shows(release);
}

// A failed save of a server-loaded Settings page: the inline error with Retry, the edit kept; Retry saves.
async function saveFails(
  page: Page,
  o: {
    api: string;
    method: string;
    save: string;
    error: string;
    message?: string;
    check: () => Promise<void>;
  },
) {
  const match = (url: URL) => url.pathname === o.api || url.pathname.startsWith(`${o.api}/`);
  await page.route(match, (route) =>
    route.request().method() === o.method ? fail500(route) : route.continue(),
  );
  await tid(page, o.save).click();
  const error = tid(page, o.error);
  await expect(error.locator('[role="alert"][data-state="error"]')).toContainText(
    o.message ?? SAVE_FAILED,
  );
  await expect(error.getByRole('button', { name: 'Retry' })).toBeVisible();
  await o.check();
  await page.unroute(match);
  const saved = page.waitForResponse(
    (r) => match(new URL(r.url())) && r.request().method() === o.method,
  );
  await error.getByRole('button', { name: 'Retry' }).click();
  expect((await saved).status()).toBe(200);
  await expect(tid(page, o.error)).toHaveCount(0);
}

async function offlineBanner(page: Page, network: Network, id: string, text: string) {
  await network.set(page, 'off');
  const banner = tid(page, id).locator('[role="status"][data-state="offline"]');
  await expect(banner).toHaveText(text);
}

// Companies given an import job, removed before cleanup (as import-states.spec.ts does).
const jobTenants: string[] = [];

const S01: Case[] = [
  {
    screen: 'S01',
    row: 'Empty (no projects): message plus New project button (if Create projects)',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const owner = await ownerMember(tenant);
      await signInAs(owner.email);
      await page.goto('/');
      await expect(tid(page, 'projects-empty')).toContainText('No projects yet');
      await expect(tid(page, 'projects-empty-new')).toBeVisible();
    },
  },
  {
    screen: 'S01',
    row: 'Empty filter/search result: "No projects match" with clear-filter link',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      await seedFixtureH(tenant);
      await signInAs((await ownerMember(tenant)).email);
      await page.goto('/');
      await expect(tid(page, 'project-card')).toHaveCount(5);
      await tid(page, 'projects-search').fill('zzz');
      await expect(tid(page, 'projects-no-match')).toContainText('No projects match');
      await tid(page, 'projects-clear-filter').click();
      await expect(tid(page, 'project-card')).toHaveCount(5);
    },
  },
  {
    screen: 'S01',
    row: 'Loading: card skeletons (placeholder count 6)',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      await seedFixtureH(tenant);
      await signInAs((await ownerMember(tenant)).email);
      const release = await hold(page, (url) => url.pathname === '/api/projects');
      await page.goto('/');
      // EZD-2157: the first page comes with the page; a load made on the page (a tab change) shows the skeletons.
      await expect(tid(page, 'project-card')).toHaveCount(5);
      await tid(page, 'projects-tab-archived').click();
      await tid(page, 'projects-tab-all').click();
      await expect(tid(page, 'projects-skeleton')).toHaveCount(6);
      release();
      await expect(tid(page, 'projects-skeleton')).toHaveCount(0);
      await expect(tid(page, 'project-card')).toHaveCount(5);
    },
  },
  {
    screen: 'S01',
    row: 'Error: inline banner "Projects could not load" with Retry',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      await seedFixtureH(tenant);
      await signInAs((await ownerMember(tenant)).email);
      const isList = (url: URL) => url.pathname === '/api/projects';
      await page.route(isList, fail500);
      await page.goto('/');
      // EZD-2157: the first page comes with the page; a load made on the page (a tab change) fails here.
      await expect(tid(page, 'project-card')).toHaveCount(5);
      await tid(page, 'projects-tab-archived').click();
      await tid(page, 'projects-tab-all').click();
      const banner = tid(page, 'projects-error');
      await expect(banner).toContainText('Projects could not load');
      await page.unroute(isList);
      await banner.getByRole('button', { name: 'Retry' }).click();
      await expect(tid(page, 'project-card')).toHaveCount(5);
    },
  },
  {
    screen: 'S01',
    row: 'Offline: projects already shown stay; New project disabled; banner "Offline" (the cached list after an offline reload is not built; EZD-1709a Open row)',
    run: async ({ page, signInAs, network }) => {
      const tenant = await createTenant();
      await seedFixtureH(tenant);
      await signInAs((await ownerMember(tenant)).email);
      await page.goto('/');
      await expect(tid(page, 'project-card')).toHaveCount(5);
      await network.set(page, 'off');
      await expect(page.locator('[role="status"][data-state="offline"]')).toHaveText('Offline');
      await expect(tid(page, 'projects-new')).toBeDisabled();
      await expect(tid(page, 'project-card')).toHaveCount(5);
      await network.set(page, 'on');
      await expect(tid(page, 'projects-new')).toBeEnabled();
    },
  },
  {
    screen: 'S01',
    row: 'Permission-denied: without View projects the no-access line (Q-0214); New project hidden without Create projects',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      await seedFixtureH(tenant);
      await signInAs((await noviewMember(tenant)).email);
      await page.goto('/');
      await expect(tid(page, 'no-access')).toHaveText(NO_ACCESS);
      await expect(tid(page, 'projects-grid')).toHaveCount(0);

      await signInAs((await viewerMember(tenant)).email);
      await page.goto('/');
      await expect(tid(page, 'project-card')).toHaveCount(5);
      await expect(tid(page, 'projects-new')).toHaveCount(0);
    },
  },
  {
    screen: 'S01',
    row: 'Import in progress: card shows "Importing" in place of the open-items indicator',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const ids = await seedFixtureH(tenant);
      const owner = await ownerMember(tenant);
      await signInAs(owner.email);
      // An import of the kitchen project in progress: its import job is running (list_projects importing,
      // 20261118213141; job row shaped as import-states.spec.ts seeds it, never claimed: lease and run_after in 2099).
      await harnessSql()`
        insert into public.job (tenant_id, project_id, kind, payload, status, attempts, max_attempts, run_after, run_id,
          lease_expires_at, created_by)
        values (${tenant}::uuid, ${ids.kitchen}::uuid, 'import', '{"sourceFileIds": []}'::jsonb, 'running', 1, 3,
          '2099-01-01T00:00:00Z', gen_random_uuid(), '2099-01-01T00:00:00Z', ${owner.appUserId}::uuid)`;
      jobTenants.push(tenant);
      await page.goto('/');
      const card = page.locator(`[data-testid="project-card"][data-project-id="${ids.kitchen}"]`);
      await expect(card.getByTestId('project-card-importing')).toHaveText('Importing');
      await expect(card.getByTestId('project-card-open')).toHaveCount(0);
      const other = page.locator(`[data-testid="project-card"][data-project-id="${ids.hall}"]`);
      await expect(other.getByTestId('project-card-open')).toBeVisible();
    },
  },
  {
    screen: 'S01',
    row: "Locked by another editor: the card shows the editor's initials (EZD-2148, Q-0934)",
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const ids = await seedFixtureH(tenant);
      const owner = await ownerMember(tenant);
      const editor = await viewerMember(tenant);
      await harnessSql()`update public.app_user set name = 'Dana Reyes' where id = ${editor.appUserId}::uuid`;
      await harnessSql()`
        insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, since)
        values (${ids.kitchen}::uuid, ${tenant}::uuid, ${editor.appUserId}::uuid, now())
        on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id, since = now()`;
      await signInAs(owner.email);
      await page.goto('/');
      const card = page.locator(`[data-testid="project-card"][data-project-id="${ids.kitchen}"]`);
      await expect(card.getByTestId('project-card-name')).toHaveText('Kitchen remodel');
      await expect(card.getByTestId('project-card-open')).toBeVisible();
      await expect(card.getByRole('img', { name: 'Dana Reyes' })).toHaveText('DR');
      const other = page.locator(`[data-testid="project-card"][data-project-id="${ids.hall}"]`);
      await expect(other.getByTestId('project-card-name')).toBeVisible();
      await expect(other.getByTestId('project-card-lock-holder')).toHaveCount(0);
    },
  },
];

const S15: Case[] = [
  {
    screen: 'S15',
    row: 'Empty: only the owner exists; one row plus an "Invite your team" prompt',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const solo = await addUser(tenant, { preset: 'owner', name: 'Solo Owner' });
      await signInAs(solo.email);
      await page.goto('/settings/users');
      await expect(tid(page, 'user-row')).toHaveCount(1);
      await expect(tid(page, 'users-invite-team')).toHaveText('Invite your team');
    },
  },
  {
    screen: 'S15',
    row: 'Loading: table skeleton rows; inspector skeleton',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const v = await addUser(tenant, { preset: 'owner', name: 'Zed Owner' });
      await addUser(tenant, { preset: 'crew', name: 'Cal Crew' });
      await signInAs(v.email);
      const release = await hold(page, (url) => url.pathname === '/api/settings/users');
      await page.goto('/settings/users');
      await expect(
        page.locator('[data-testid="users-body"] [data-skeleton]').first(),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="users-inspector-loading"] [data-skeleton]').first(),
      ).toBeVisible();
      await expect(tid(page, 'users-inspector-empty')).toHaveCount(0);
      release();
      await expect(tid(page, 'user-row')).toHaveCount(2);
      await expect(tid(page, 'users-inspector-loading')).toHaveCount(0);
      await expect(tid(page, 'users-inspector-empty')).toHaveText('Select a user');
    },
  },
  {
    screen: 'S15',
    row: 'Error: save fails; inspector keeps edits, shows inline error and Retry',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const v = await addUser(tenant, { preset: 'owner', name: 'Zed Owner' });
      const c = await addUser(tenant, { preset: 'crew', name: 'Cal Crew' });
      await signInAs(v.email);
      await page.goto('/settings/users');
      await page.locator('[data-testid="user-row"]', { hasText: 'Cal Crew' }).click();
      await tid(page, 'user-switch-export').click();
      const api = `**/api/settings/users/${c.membershipId}`;
      await page.route(api, fail500);
      await tid(page, 'users-save').click();
      const error = tid(page, 'users-inspector-error');
      await expect(error).toContainText("Couldn't save. Your changes are still here.");
      await expect(tid(page, 'user-switch-export')).toHaveAttribute('aria-checked', 'true');
      await expect(tid(page, 'users-unsaved')).toBeVisible();
      await page.unroute(api);
      await error.getByRole('button', { name: 'Retry' }).click();
      await expect(tid(page, 'users-unsaved')).toHaveCount(0);
    },
  },
  {
    screen: 'S15',
    row: 'No selection: inspector shows "Select a user"',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const v = await addUser(tenant, { preset: 'owner', name: 'Zed Owner' });
      await addUser(tenant, { preset: 'crew', name: 'Cal Crew' });
      await signInAs(v.email);
      await page.goto('/settings/users');
      await expect(tid(page, 'user-row')).toHaveCount(2);
      await expect(tid(page, 'users-inspector-empty')).toHaveText('Select a user');
    },
  },
  {
    screen: 'S15',
    row: 'Pending invite selected: invite details, Resend, Copy link and Cancel invite; switches editable',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const v = await addUser(tenant, { preset: 'owner', name: 'Zed Owner' });
      const inv = await addUser(tenant, {
        status: 'invited',
        preset: 'owner',
        name: null,
        invitedAgo: '1 day',
      });
      await signInAs(v.email);
      await page.goto('/settings/users');
      await page.locator(`[data-membership-id="${inv.membershipId}"]`).click();
      await expect(tid(page, 'users-invite-details')).toContainText(`Invite sent to ${inv.email}`);
      await expect(tid(page, 'users-inspector-resend')).toBeVisible();
      // Q-0706: Copy link for Owner-preset invites.
      await expect(tid(page, 'users-inspector-copy-link')).toBeVisible();
      await expect(tid(page, 'users-inspector-cancel-invite')).toBeVisible();
      await expect(tid(page, 'user-switch-export')).toBeEnabled();
    },
  },
  {
    screen: 'S15',
    row: 'EZ Binder not connected: Sync item hidden from the status bar (Q-0190)',
    run: async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const v = await addUser(tenant, { preset: 'owner', name: 'Zed Owner' });
      await signInAs(v.email);
      await page.goto('/settings/users');
      const bar = page.locator('[data-settings-region="status-bar"]');
      await expect(bar.locator('[data-settings-status="users"]')).toBeVisible();
      await expect(bar).not.toContainText('Sync');
      await expect(bar).not.toContainText('EZ Binder');
    },
  },
  {
    screen: 'S15',
    row: 'Offline: settings are read-only; Save disabled with "Offline" note',
    run: async ({ page, signInAs, network }) => {
      const tenant = await createTenant();
      const v = await addUser(tenant, { preset: 'owner', name: 'Zed Owner' });
      await addUser(tenant, { preset: 'crew', name: 'Cal Crew' });
      await signInAs(v.email);
      await page.goto('/settings/users');
      await page.locator('[data-testid="user-row"]', { hasText: 'Cal Crew' }).click();
      await tid(page, 'user-switch-export').click();
      await network.set(page, 'off');
      await expect(tid(page, 'users-inspector-offline')).toHaveText(
        "Offline. Users can't be changed until you're back online.",
      );
      await expect(tid(page, 'users-save')).toBeDisabled();
      await expect(tid(page, 'user-switch-export')).toBeDisabled();
      await expect(tid(page, 'users-unsaved')).toBeVisible();
    },
  },
  {
    screen: 'S15',
    row: 'No permission: the nav link is hidden; a typed URL shows the no-access line in place (Q-0214)',
    run: async ({ page, signInAs }) => {
      await signedIn({ page, signInAs } as Fx, ['settings_company']);
      await page.goto('/settings/company');
      await expect(tid(page, 'company-form')).toBeVisible();
      await expect(nav(page, 'users')).toHaveCount(0);
      const res = await page.goto('/settings/users');
      expect(res?.status()).toBe(200);
      expect(new URL(page.url()).pathname).toBe('/settings/users');
      await expect(tid(page, 'no-access')).toHaveText(NO_ACCESS);
      await expect(tid(page, 'users-table')).toHaveCount(0);
    },
  },
];

const S15A: Case[] = [
  {
    screen: 'S15a',
    row: 'Loading',
    run: async (fx) => {
      const { tenant } = await signedIn(fx, ['settings_company', 'settings_title_block']);
      await fx.page.goto('/settings/title-block');
      await expect(tid(fx.page, 'title-block-form')).toBeVisible();
      await intent(fx.page, 'company', '/settings/company');
      // EZD-2189: the Company page's own read (server/company/company.ts loadCompany) is held, not the navigation.
      // AC-EZD-2189-2: this case shows the loading screen without the page, then the page once the read is let go.
      await withPageRead(tenant, 'license_no', async (release) => {
        await nav(fx.page, 'company').click();
        // Company's loading.tsx (EZD-112) has no test id of its own: its skeleton in main.
        await expect(fx.page.locator('main [data-skeleton]').first()).toBeVisible();
        await expect(tid(fx.page, 'company-form')).toHaveCount(0);
        release();
        await expect(tid(fx.page, 'company-form')).toBeVisible();
        await expect(fx.page.locator('main [data-skeleton]')).toHaveCount(0);
      });
    },
  },
  {
    screen: 'S15a',
    row: 'Error on save',
    run: async (fx) => {
      await signedIn(fx, ['settings_company']);
      await fx.page.goto('/settings/company');
      await tid(fx.page, 'company-address').fill('12 Failing Rd');
      await saveFails(fx.page, {
        api: '/api/settings/company',
        method: 'PATCH',
        save: 'company-save',
        error: 'company-save-error',
        check: async () => {
          await expect(tid(fx.page, 'company-address')).toHaveValue('12 Failing Rd');
          await expect(tid(fx.page, 'company-unsaved')).toBeVisible();
        },
      });
    },
  },
  {
    screen: 'S15a',
    row: 'Offline read-only',
    run: async (fx) => {
      await signedIn(fx, ['settings_company']);
      await fx.page.goto('/settings/company');
      await tid(fx.page, 'company-phone').fill('555-0199');
      await offlineBanner(
        fx.page,
        fx.network,
        'company-offline',
        "Offline. Company settings can't be changed until you're back online.",
      );
      await expect(tid(fx.page, 'company-name')).toHaveJSProperty('readOnly', true);
      await expect(tid(fx.page, 'company-save')).toBeDisabled();
      await expect(tid(fx.page, 'company-phone')).toHaveValue('555-0199');
    },
  },
  {
    screen: 'S15a',
    row: 'EZ Binder not connected (sync switches hidden; Q-0190)',
    run: async (fx) => {
      await signedIn(fx, ['settings_company']);
      await fx.page.goto('/settings/company');
      await expect(tid(fx.page, 'company-form')).toBeVisible();
      await expect(fx.page.locator('main')).not.toContainText('EZ Binder');
      await expect(fx.page.locator('main')).not.toContainText('Sync');
      await expect(fx.page.locator('main [role="switch"]')).toHaveCount(0);
    },
  },
];

const S15B: Case[] = [
  {
    screen: 'S15b',
    row: 'Loading',
    run: async (fx) => {
      const { tenant } = await signedIn(fx, ['settings_company', 'settings_title_block']);
      // EZD-2189: the page's own read (server/title-block/title-block.ts loadTitleBlockSettings) is held.
      // AC-EZD-2189-2: navLoading shows the loading screen without the page, then the page once the read is let go.
      await navLoading(
        fx.page,
        '/settings/company',
        'title_block',
        '/settings/title-block',
        'title-block-loading',
        'title-block-form',
        { tenantId: tenant, column: 'title_block' },
      );
    },
  },
  {
    screen: 'S15b',
    row: 'Error (a failed load, then a failed save)',
    run: async (fx) => {
      const { tenant } = await signedIn(fx, ['settings_title_block']);
      // A failed load for this company only: its logo path names a file that is not in storage, so the page's read
      // of the company block fails (Q-0214: inline message with Retry, never a blank screen).
      await harnessSql()`update public.tenant set logo_path = ${`${tenant}/tenant/logo/missing.png`} where id = ${tenant}::uuid`;
      await fx.page.goto('/settings/title-block');
      const loadError = tid(fx.page, 'title-block-load-error');
      await expect(loadError.locator('[role="alert"][data-state="error"]')).toContainText(
        "Couldn't load title block settings.",
      );
      await expect(tid(fx.page, 'title-block-form')).toHaveCount(0);
      await harnessSql()`update public.tenant set logo_path = null where id = ${tenant}::uuid`;
      await loadError.getByRole('button', { name: 'Retry' }).click();
      await expect(tid(fx.page, 'title-block-form')).toBeVisible();
      await tid(fx.page, 'title-block-show-company').click();
      await saveFails(fx.page, {
        api: '/api/settings/title-block',
        method: 'PATCH',
        save: 'title-block-save',
        error: 'title-block-save-error',
        check: () => expect(tid(fx.page, 'title-block-save')).toBeEnabled(),
      });
    },
  },
  {
    screen: 'S15b',
    row: 'Offline read-only',
    run: async (fx) => {
      await signedIn(fx, ['settings_title_block']);
      await fx.page.goto('/settings/title-block');
      await expect(tid(fx.page, 'title-block-form')).toBeVisible();
      await offlineBanner(
        fx.page,
        fx.network,
        'title-block-offline',
        "Offline. Title block settings can't be changed until you're back online.",
      );
      await expect(tid(fx.page, 'title-block-show-company')).toBeDisabled();
      await expect(tid(fx.page, 'title-block-save')).toBeDisabled();
    },
  },
];

async function presets(fx: Fx, permissions = ['settings_sheet_presets']) {
  const tenant = await createTenant();
  await harnessSql()`select private.seed_submittal_profile(${tenant}::uuid)`;
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, permissions as never);
  await fx.signInAs(member.email);
}

const S15C: Case[] = [
  {
    screen: 'S15c',
    row: 'Empty (only the default profile)',
    run: async (fx) => {
      await presets(fx);
      await fx.page.goto('/settings/sheet-presets');
      await expect(tid(fx.page, 'sheet-presets-row')).toHaveCount(1);
      await expect(tid(fx.page, 'sheet-presets-default-badge')).toHaveCount(1);
      await expect(tid(fx.page, 'sheet-presets-new')).toBeEnabled();
    },
  },
  {
    screen: 'S15c',
    row: 'Loading',
    run: async (fx) => {
      await presets(fx, ['settings_company', 'settings_sheet_presets']);
      await navLoading(
        fx.page,
        '/settings/company',
        'sheet_presets',
        '/settings/sheet-presets',
        'sheet-presets-loading',
        'sheet-presets',
      );
    },
  },
  {
    screen: 'S15c',
    row: 'Error',
    run: async (fx) => {
      await presets(fx);
      await fx.page.goto('/settings/sheet-presets');
      await tid(fx.page, 'sheet-presets-department').fill('Permit desk');
      await saveFails(fx.page, {
        api: '/api/settings/sheet-presets',
        method: 'PATCH',
        save: 'sheet-presets-save',
        error: 'sheet-presets-save-error',
        check: () => expect(tid(fx.page, 'sheet-presets-department')).toHaveValue('Permit desk'),
      });
    },
  },
  {
    screen: 'S15c',
    row: 'Offline read-only',
    run: async (fx) => {
      await presets(fx);
      await fx.page.goto('/settings/sheet-presets');
      await expect(tid(fx.page, 'sheet-presets')).toBeVisible();
      await offlineBanner(
        fx.page,
        fx.network,
        'sheet-presets-offline',
        "Offline. Sheet presets can't be changed until you're back online.",
      );
      await expect(tid(fx.page, 'sheet-presets-department')).toBeDisabled();
      await expect(tid(fx.page, 'sheet-presets-new')).toBeDisabled();
      await expect(tid(fx.page, 'sheet-presets-save')).toBeDisabled();
    },
  },
];

const S15D: Case[] = [
  {
    screen: 'S15d',
    row: 'Loading',
    run: async (fx) => {
      const { tenant } = await signedIn(fx, ['settings_company', 'settings_defaults']);
      // EZD-2189: the page's own read (server/defaults/defaults.ts loadTenantDefaults) is held.
      // AC-EZD-2189-2: navLoading shows the loading screen without the page, then the page once the read is let go.
      await navLoading(
        fx.page,
        '/settings/company',
        'defaults',
        '/settings/defaults',
        'defaults-loading',
        'defaults-form',
        { tenantId: tenant, column: 'defaults' },
      );
    },
  },
  {
    screen: 'S15d',
    row: 'Error',
    run: async (fx) => {
      await signedIn(fx, ['settings_defaults']);
      await fx.page.goto('/settings/defaults');
      await tid(fx.page, 'defaults-input-waste_tile').fill('9');
      await saveFails(fx.page, {
        api: '/api/settings/defaults',
        method: 'PATCH',
        save: 'defaults-save',
        error: 'defaults-save-error',
        check: () => expect(tid(fx.page, 'defaults-input-waste_tile')).toHaveValue('9'),
      });
    },
  },
  {
    screen: 'S15d',
    row: 'Offline read-only',
    run: async (fx) => {
      await signedIn(fx, ['settings_defaults']);
      await fx.page.goto('/settings/defaults');
      await tid(fx.page, 'defaults-input-waste_tile').fill('9');
      await offlineBanner(
        fx.page,
        fx.network,
        'defaults-offline',
        "Offline. Defaults can't be changed until you're back online.",
      );
      await expect(tid(fx.page, 'defaults-input-waste_tile')).toHaveJSProperty('readOnly', true);
      await expect(tid(fx.page, 'defaults-save')).toBeDisabled();
      await expect(tid(fx.page, 'defaults-input-waste_tile')).toHaveValue('9');
    },
  },
  {
    screen: 'S15d',
    row: 'Empty value: the row shows "Not set" (the features that need it show "Set in Defaults": countertops-support.spec.ts)',
    run: async (fx) => {
      await signedIn(fx, ['settings_defaults']);
      await fx.page.goto('/settings/defaults');
      await expect(tid(fx.page, 'defaults-input-measurement_tolerance')).toHaveValue('');
      await expect(tid(fx.page, 'defaults-input-measurement_tolerance')).toHaveAttribute(
        'placeholder',
        'Not set',
      );
    },
  },
];

const S15E: Case[] = [
  {
    screen: 'S15e',
    row: 'Loading (decided: the previous page stays until Catalog is ready, EZD-2042)',
    run: async (fx) => {
      // No loading file (assumptions EZD-2042: a skeleton swapped for the page left two catalog mains): on a click
      // from another Settings page, that page stays until Catalog is ready.
      await signedIn(fx, ['settings_company', 'settings_catalog']);
      await fx.page.goto('/settings/company');
      await expect(tid(fx.page, 'company-form')).toBeVisible();
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let held = false;
      await fx.page.route(
        (url) => url.pathname === '/settings/catalog',
        async (route) => {
          const h = route.request().headers();
          if (h['rsc'] !== undefined && h['next-router-prefetch'] === undefined) {
            held = true;
            await gate;
          }
          await route.continue();
        },
      );
      await nav(fx.page, 'catalog').click();
      await expect.poll(() => held).toBe(true);
      await expect(tid(fx.page, 'company-form')).toBeVisible();
      await expect(tid(fx.page, 'catalog-settings-page')).toHaveCount(0);
      release();
      await expect(tid(fx.page, 'catalog-settings-page')).toBeVisible();
      await expect(fx.page.locator('main[data-settings-page="catalog"]')).toHaveCount(1);
    },
  },
  {
    screen: 'S15e',
    row: 'Error',
    run: async (fx) => {
      await signedIn(fx, ['settings_catalog', 'see_sell_prices']);
      await fx.page.goto('/settings/catalog');
      const markup = fx.page
        .locator('[data-testid="catalog-category-row"][data-key="tile"]')
        .getByTestId('catalog-category-markup');
      await markup.fill('30');
      await saveFails(fx.page, {
        api: '/api/settings/catalog',
        method: 'PUT',
        save: 'appliance-ratings-save',
        error: 'appliance-ratings-save-error',
        check: () => expect(markup).toHaveValue('30'),
      });
    },
  },
  {
    screen: 'S15e',
    row: 'Offline read-only',
    run: async (fx) => {
      await signedIn(fx, ['settings_catalog', 'see_sell_prices']);
      await fx.page.goto('/settings/catalog');
      await expect(tid(fx.page, 'catalog-settings-page')).toBeVisible();
      await offlineBanner(
        fx.page,
        fx.network,
        'appliance-ratings-offline',
        "Offline. Catalog settings can't be changed until you're back online.",
      );
      await expect(tid(fx.page, 'catalog-category-markup').first()).toBeDisabled();
      await expect(tid(fx.page, 'appliance-ratings-save')).toBeDisabled();
    },
  },
  {
    screen: 'S15e',
    row: 'Cost rows hidden without See company costs',
    run: async (fx) => {
      await signedIn(fx, ['settings_catalog', 'see_sell_prices']);
      await fx.page.goto('/settings/catalog');
      await expect(tid(fx.page, 'catalog-settings-page')).toBeVisible();
      // The page has no cost field for anyone (costs are on the Catalog screen, S09): no cost control and no
      // dollar figure without See company costs.
      await expect(fx.page.locator('main [data-testid*="cost"]')).toHaveCount(0);
      await expect(fx.page.locator('main')).not.toContainText('$');
    },
  },
  {
    screen: 'S15e',
    row: 'Markup rows hidden without See sell prices',
    run: async (fx) => {
      await signedIn(fx, ['settings_catalog', 'view_projects']);
      await fx.page.goto('/settings/catalog');
      await expect(tid(fx.page, 'catalog-category-row')).toHaveCount(11);
      await expect(tid(fx.page, 'catalog-category-markup')).toHaveCount(0);
      await expect(fx.page.getByText('Default markup')).toHaveCount(0);
    },
  },
];

async function chooseModels(page: Page) {
  await tid(page, 'render-models-fast-model').selectOption('gemini-3.1-flash-lite-image-1k');
  await tid(page, 'render-models-standard-model').selectOption('gemini-3.1-flash-image-1k');
  await tid(page, 'render-models-photoreal-model').selectOption('gemini-3.1-flash-image-4k');
}

const S15F: Case[] = [
  {
    screen: 'S15f',
    row: 'Loading',
    run: async (fx) => {
      await signedIn(fx, ['settings_company', 'settings_render_models']);
      await navLoading(
        fx.page,
        '/settings/company',
        'render_models',
        '/settings/render-models',
        'render-models-loading',
        'render-models-form',
      );
    },
  },
  {
    screen: 'S15f',
    row: 'Error',
    run: async (fx) => {
      await signedIn(fx, ['settings_render_models', 'see_company_costs']);
      await fx.page.goto('/settings/render-models');
      await chooseModels(fx.page);
      await saveFails(fx.page, {
        api: '/api/settings/render-models',
        method: 'PATCH',
        save: 'render-models-save',
        error: 'render-models-save-error',
        check: () =>
          expect(tid(fx.page, 'render-models-photoreal-model')).toHaveValue(
            'gemini-3.1-flash-image-4k',
          ),
      });
    },
  },
  {
    screen: 'S15f',
    row: 'Offline read-only',
    run: async (fx) => {
      await signedIn(fx, ['settings_render_models', 'see_company_costs']);
      await fx.page.goto('/settings/render-models');
      await expect(tid(fx.page, 'render-models-form')).toBeVisible();
      await offlineBanner(
        fx.page,
        fx.network,
        'render-models-offline',
        "Offline. Render model settings can't be changed until you're back online.",
      );
      await expect(tid(fx.page, 'render-models-fast-model')).toBeDisabled();
      await expect(tid(fx.page, 'render-models-save')).toBeDisabled();
    },
  },
  {
    screen: 'S15f',
    row: "Worker offline: the Local render worker card's status reads Offline (EZD-1104a)",
    run: async (fx) => {
      const { tenant } = await signedIn(fx, ['settings_render_models', 'see_company_costs']);
      const keyHash = 'a'.repeat(56) + tenant.replace(/-/g, '').slice(0, 8);
      await harnessSql()`
        insert into public.render_worker (tenant_id, name, key_hash, tiers, routable, last_heartbeat_at)
        values (${tenant}::uuid, 'Office PC', ${keyHash}, array['fast','standard']::text[], true, now() - interval '1 day')`;
      // EZD-2240 (AC-EZD-2240-2): the card's one place is Settings > Render worker.
      await fx.page.goto('/settings/render-worker');
      const status = tid(fx.page, 'render-worker-status');
      await expect(status).toHaveAttribute('data-status', 'offline');
      await expect(status).toHaveText('Offline');
      await expect(tid(fx.page, 'render-worker-row')).toContainText('Office PC');
    },
  },
  {
    screen: 'S15f',
    row: 'Allowance refilled (banner with date; dollars, as for tenant 1)',
    run: async (fx) => {
      const { tenant, member } = await signedIn(fx, [
        'settings_render_models',
        'see_company_costs',
      ]);
      await harnessSql()`update public.app_user set name = 'Josh Bishop' where id = ${member.appUserId}::uuid`;
      await harnessSql()`
        insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd)
        values (${tenant}::uuid, 50.00, 0.04, 50.00)`;
      await harnessSql()`select private.charge_render_allowance(${tenant}::uuid, 0.06, gen_random_uuid())`;
      const [row] = await harnessSql()<{ at: string }[]>`
        select to_json(last_refilled_at)#>>'{}' as at from public.render_allowance where tenant_id = ${tenant}::uuid`;
      await fx.page.goto('/settings/render-models');
      // Board S15f "Allowance refilled Oct 9, 2026": the refill day in the browser's time zone.
      const day = await fx.page.evaluate(
        (iso) =>
          new Intl.DateTimeFormat('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }).format(new Date(iso)),
        row!.at,
      );
      const banner = tid(fx.page, 'render-models-refilled');
      await expect(banner).toContainText(`Allowance refilled ${day}`);
      await expect(banner).toContainText('+$50.00 added when the balance reached $0.00.');
    },
  },
];

const S15G: Case[] = [
  {
    screen: 'S15g',
    row: 'Loading',
    run: async (fx) => {
      await signedIn(fx, ['settings_company', 'settings_code_edition']);
      await navLoading(
        fx.page,
        '/settings/company',
        'code_edition',
        '/settings/code-edition',
        'code-edition-loading',
        'code-edition-form',
      );
    },
  },
  {
    screen: 'S15g',
    row: 'Error',
    run: async (fx) => {
      await signedIn(fx, ['settings_code_edition']);
      await fx.page.goto('/settings/code-edition');
      await tid(fx.page, 'code-edition-optional-load-calc').click();
      await saveFails(fx.page, {
        api: '/api/settings/code-edition',
        method: 'PATCH',
        save: 'code-edition-save',
        error: 'code-edition-save-error',
        check: () => expect(tid(fx.page, 'code-edition-save')).toBeEnabled(),
      });
    },
  },
  {
    screen: 'S15g',
    row: 'Offline read-only',
    run: async (fx) => {
      await signedIn(fx, ['settings_code_edition']);
      await fx.page.goto('/settings/code-edition');
      await expect(tid(fx.page, 'code-edition-form')).toBeVisible();
      await offlineBanner(
        fx.page,
        fx.network,
        'code-edition-offline',
        "Offline. Code edition settings can't be changed until you're back online.",
      );
      await expect(tid(fx.page, 'code-edition-default')).toBeDisabled();
      await expect(tid(fx.page, 'code-edition-save')).toBeDisabled();
    },
  },
  {
    screen: 'S15g',
    row: 'Rule list (EZD-1710): loading',
    run: async (fx) => {
      await signedIn(fx, ['settings_code_edition']);
      const release = await hold(fx.page, (url) => url.pathname === '/api/settings/code-rules');
      await fx.page.goto('/settings/code-edition');
      await expect(tid(fx.page, 'code-rules-loading')).toBeVisible();
      await expect(tid(fx.page, 'code-rules-loading')).toHaveAttribute('aria-busy', 'true');
      release();
      await expect(tid(fx.page, 'code-rules-list')).toBeVisible();
      await expect(tid(fx.page, 'code-rules-loading')).toHaveCount(0);
    },
  },
  {
    screen: 'S15g',
    row: 'Rule list (EZD-1710): error',
    run: async (fx) => {
      await signedIn(fx, ['settings_code_edition']);
      const isRules = (url: URL) => url.pathname === '/api/settings/code-rules';
      await fx.page.route(isRules, fail500);
      await fx.page.goto('/settings/code-edition');
      const error = tid(fx.page, 'code-rules-load-error');
      await expect(error).toContainText("Couldn't load the code rules. Try again.");
      await fx.page.unroute(isRules);
      await error.getByRole('button', { name: 'Retry' }).click();
      await expect(tid(fx.page, 'code-rules-list')).toBeVisible();
    },
  },
  {
    screen: 'S15g',
    row: 'Rule list (EZD-1710): offline read only',
    run: async (fx) => {
      await signedIn(fx, ['settings_code_edition']);
      await fx.page.goto('/settings/code-edition');
      await expect(tid(fx.page, 'code-rules-list')).toBeVisible();
      await tid(fx.page, 'code-rules-search').fill('R3-049');
      await fx.page.locator('[data-testid="code-rule-row"][data-rule-id="R3-049"]').click();
      await expect(tid(fx.page, 'code-rule-mark-verified')).toBeEnabled();
      await fx.network.set(fx.page, 'off');
      await expect(tid(fx.page, 'code-rule-mark-verified')).toBeDisabled();
      await expect(tid(fx.page, 'code-rule-edit')).toBeDisabled();
    },
  },
];

const LIBRARY_TABS: [string, string][] = [
  ['notes', 'No notes yet'],
  ['symbols', 'No company abbreviations yet'],
  ['details', 'No details yet'],
  ['hatches', 'No custom hatches yet'],
  ['parts', 'No parts yet'],
  ['saved_groups', 'No saved groups yet'],
];
const libTab = (page: Page, id: string) =>
  page.locator(`[data-testid="libraries-tab"][data-tab="${id}"]`);

const S15H: Case[] = [
  {
    screen: 'S15h',
    row: 'Empty per tab',
    run: async (fx) => {
      await signedIn(fx, ['settings_libraries']);
      await fx.page.goto('/settings/libraries');
      for (const [id, empty] of LIBRARY_TABS) {
        await libTab(fx.page, id).click();
        await expect(
          fx.page.locator(`[data-testid="libraries-empty"][data-tab="${id}"]`),
        ).toContainText(empty);
      }
    },
  },
  {
    screen: 'S15h',
    row: 'Loading',
    run: async (fx) => {
      await signedIn(fx, ['settings_libraries']);
      const release = await hold(fx.page, (url) => url.pathname === '/api/settings/libraries');
      await fx.page.goto('/settings/libraries');
      await libTab(fx.page, 'symbols').click();
      await expect(
        fx.page.locator('[data-testid="libraries-body"] [data-skeleton]').first(),
      ).toBeVisible();
      release();
      await expect(
        fx.page.locator('[data-testid="libraries-empty"][data-tab="symbols"]'),
      ).toBeVisible();
      await expect(fx.page.locator('[data-testid="libraries-body"] [data-skeleton]')).toHaveCount(
        0,
      );
    },
  },
  {
    screen: 'S15h',
    row: 'Error',
    run: async (fx) => {
      await signedIn(fx, ['settings_libraries']);
      const isLib = (url: URL) => url.pathname === '/api/settings/libraries';
      await fx.page.route(isLib, fail500);
      await fx.page.goto('/settings/libraries');
      await libTab(fx.page, 'symbols').click();
      const error = fx.page.locator(
        '[data-testid="libraries-body"] [role="alert"][data-state="error"]',
      );
      await expect(error).toContainText("Couldn't load the library.");
      await fx.page.unroute(isLib);
      await error.getByRole('button', { name: 'Retry' }).click();
      await expect(
        fx.page.locator('[data-testid="libraries-empty"][data-tab="symbols"]'),
      ).toBeVisible();
    },
  },
  {
    screen: 'S15h',
    row: 'Offline read-only',
    run: async (fx) => {
      await signedIn(fx, ['settings_libraries']);
      await fx.page.goto('/settings/libraries');
      await libTab(fx.page, 'symbols').click();
      await expect(tid(fx.page, 'libraries-add')).toBeEnabled();
      await offlineBanner(
        fx.page,
        fx.network,
        'libraries-offline',
        "Offline. Libraries can't be changed until you're back online.",
      );
      await expect(tid(fx.page, 'libraries-add')).toBeDisabled();
      await expect(fx.page.locator('[data-testid="libraries-empty-add"]')).toBeDisabled();
      await fx.network.set(fx.page, 'on');
      await expect(tid(fx.page, 'libraries-offline')).toHaveCount(0);
      await expect(tid(fx.page, 'libraries-add')).toBeEnabled();
    },
  },
];

export const CASES: Case[] = [
  ...S01,
  ...S15,
  ...S15A,
  ...S15B,
  ...S15C,
  ...S15D,
  ...S15E,
  ...S15F,
  ...S15G,
  ...S15H,
];

test.describe('EZD-1709a screen states: Projects and Settings', () => {
  test.afterAll(async () => {
    try {
      for (const tenant of jobTenants)
        await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  for (const c of CASES) {
    test(`AC-EZD-1709a-1 ${c.screen} States: ${c.row}`, async ({ page, signInAs, network }) => {
      await c.run({ page, signInAs, network });
    });
  }
});

// EZD-2189: the Settings Loading cases S15a, S15b and S15d hold the page's own server read (see the top of this file).
// AC-EZD-2189-4 ("The gate passes"): the gate's e2e stage (`node scripts/check.mjs`) runs this file, the three Loading
// cases above and the two tests below with it.
test.describe('EZD-2189 Settings Loading cases: cause recorded, limits and checks kept', () => {
  function repoRoot(): string {
    let dir = process.cwd();
    for (;;) {
      if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
      const up = path.dirname(dir);
      if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
      dir = up;
    }
  }

  test('AC-EZD-2189-1 the real cause is recorded in the ticket assumptions with its evidence', () => {
    const text = readFileSync(path.join(repoRoot(), 'vault/build/assumptions/EZD-2189.md'), 'utf8');
    const row = text.split('\n').find((l) => l.startsWith('| EZD-2189 | AC-EZD-2189-1:'));
    expect(row, 'the AC-EZD-2189-1 row').toBeDefined();
    // The cause, and the CI trace it was read from (the run and the timings of the prefetches and the click).
    expect(row).toMatch(/real cause/);
    expect(row).toMatch(/held the whole navigation request/);
    expect(row).toMatch(/run 49422623525/);
    expect(row).toMatch(/trace/);
    expect(row).toMatch(/23:58:54\.445/);
  });

  // Before EZD-2189 (commit d611b4a46^, counted there with git show) this file wrote no `timeout:` and no clock wait,
  // and had 157 `expect`s.
  test('AC-EZD-2189-3 no time limit is written or raised and no check is taken out', () => {
    const text = readFileSync(path.join(repoRoot(), 'app/e2e/screen-states-projects-settings.spec.ts'), 'utf8');
    const code = text.slice(0, text.indexOf("test.describe('EZD-2189 Settings Loading cases"));
    expect(code).not.toMatch(/timeout: [0-9]/);
    expect(code).not.toMatch(/waitForTimeout|setDefaultTimeout|setDefaultNavigationTimeout|test\.setTimeout/);
    expect((code.match(/\bexpect\b/g) ?? []).length).toBeGreaterThanOrEqual(157);
  });
});

// EZD-2196: the state of CI run 50281462300 attempt 1. The page has reached `networkidle` before the hover, so
// waiting for it again returns at once, and the prefetch that carries the loading segment (no segment header) arrives
// late, at the moment a click's navigation request would start. The case's own steps follow, with the same
// assertions and the default 5000 ms: Company's loading skeleton shows, then the page once the held read is let go.
// Before the fix the click came while that prefetch was still arriving and the content area stayed empty.
test.describe('EZD-2196 S15a Loading with a late loading prefetch', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2196-1 S15a Loading shows the skeleton when the loading prefetch arrives late', async ({
    page,
    signInAs,
    network,
  }) => {
    const { tenant } = await signedIn({ page, signInAs, network }, [
      'settings_company',
      'settings_title_block',
    ]);
    await page.goto('/settings/title-block');
    await expect(tid(page, 'title-block-form')).toBeVisible();
    await page.waitForLoadState('networkidle');
    // The loading prefetch goes on when the navigation's own request starts (as on CI, where it landed just as the
    // click's request went out), or after 1500 ms when no click comes first.
    let navigated: () => void = () => {};
    const navigation = new Promise<void>((started) => (navigated = started));
    await page.route(
      (url) => url.pathname === '/settings/company',
      async (route) => {
        const h = route.request().headers();
        if (h['next-router-prefetch'] === undefined) navigated();
        else if (h['next-router-segment-prefetch'] === undefined)
          await Promise.race([navigation, new Promise((late) => setTimeout(late, 1500))]);
        await route.continue();
      },
    );
    await intent(page, 'company', '/settings/company');
    await withPageRead(tenant, 'license_no', async (release) => {
      await nav(page, 'company').click();
      await expect(page.locator('main [data-skeleton]').first()).toBeVisible();
      await expect(tid(page, 'company-form')).toHaveCount(0);
      release();
      await expect(tid(page, 'company-form')).toBeVisible();
      await expect(page.locator('main [data-skeleton]')).toHaveCount(0);
    });
  });

  function repoFile(rel: string): string {
    let dir = process.cwd();
    while (!existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
      const up = path.dirname(dir);
      if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
      dir = up;
    }
    return path.join(dir, rel);
  }

  // AC-EZD-2196-2: the three Loading cases the 20-run repeat covers are each one case of this file (so the grep
  // `S15[abd] States: Loading` runs exactly S15a, S15b and S15d), and the run's result is recorded with the command.
  test('AC-EZD-2196-2 the S15a/b/d Loading cases ran 20 times in a row and the run is recorded', () => {
    for (const screen of ['S15a', 'S15b', 'S15d'])
      expect(CASES.filter((c) => c.screen === screen && c.row === 'Loading')).toHaveLength(1);
    expect(CASES.filter((c) => /^S15[abd]$/.test(c.screen) && c.row === 'Loading')).toHaveLength(3);
    const text = readFileSync(repoFile('vault/build/assumptions/EZD-2196.md'), 'utf8');
    const row = text.split('\n').find((l) => l.startsWith('| EZD-2196 | AC-EZD-2196-2:'));
    expect(row, 'the AC-EZD-2196-2 row').toBeDefined();
    expect(row).toContain('--repeat-each 20');
    expect(row).toContain('-g "S15[abd] States: Loading"');
    expect(row).toContain('CI=1');
    expect(row).toMatch(/60 passed/);
    expect(row).toMatch(/S15a 20, S15b 20 and S15d 20/);
  });

  // AC-EZD-2196-3: the fix is test-only. App code knows nothing of the read hold or of this ticket, and the changed
  // helper `intent()` only waits: it holds no request, asserts nothing and sets no time limit, so no case's checks
  // change.
  test('AC-EZD-2196-3 no other case changes behaviour and no app code changes', () => {
    const src = repoFile('app/src');
    const mentions: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/EZD-2196|server-read-hold|EZD_SERVER_READ_HOLD/.test(readFileSync(p, 'utf8')))
          mentions.push(p);
      }
    };
    walk(src);
    expect(mentions).toEqual([]);
    const spec = readFileSync(repoFile('app/e2e/screen-states-projects-settings.spec.ts'), 'utf8');
    const start = spec.indexOf('async function intent(');
    const body = spec.slice(start, spec.indexOf('\n}\n', start));
    expect(start).toBeGreaterThan(0);
    expect(body).not.toMatch(/\bexpect\b|\.route\(|timeout|setTimeout|waitForTimeout/i);
  });
});
