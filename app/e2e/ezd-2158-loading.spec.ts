// EZD-2158 (AC-EZD-2158-3): Projects and an editor route show their loading screen before the page, and it is gone
// once the page shows.
//
// How the server read is delayed: as the Settings loading rows do (screen-states-projects-settings.spec.ts), the
// navigation's RSC request is held, which is the page's server reads not having answered yet (a browser cannot hold
// one database read on the server). The loading screen is in the browser before the click, as it is for a person:
// the Settings "back to Projects" link prefetches on intent (EZD-2066); a project card does not prefetch (EZD-120c),
// so the test asks the router for the same prefetch (vault/build/assumptions/EZD-2158.md).
// AC-EZD-2158-4 (no route over its download budget, no budget raised): with a loading screen on the office root, a
// prefetch of Projects carries the Projects page code. The last test holds the two screens that did prefetch it on
// load (the editor through the wordmark, Field measure through its back link) to asking for nothing of Projects
// until the person reaches for the link. The sizes themselves are measured by entries.spec.ts B1 (every size row of
// scripts/perf against its budget) and ezd-2080-editor-room.spec.ts R1; scripts/perf/budgets.mjs is not changed.
// AC-EZD-2158-5 (the gate passes): the gate's e2e stage runs this file.
// Every case makes its own company (never tenant 1). Untagged, so desktop.
import type { Page } from '@playwright/test';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { cleanup, closeHarness, createTenant, expect, test } from '../test-harness/e2e/test';
import { ownerMember, seedFixtureH } from '../test-harness/projects-search-fixture';

const isPrefetch = (h: Record<string, string>) => h['next-router-prefetch'] !== undefined;

// Holds the navigation (not the prefetch) RSC request for `target` until the returned release is called.
async function holdNavigation(page: Page, target: string) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === target,
    async (route) => {
      const h = route.request().headers();
      if (h['rsc'] !== undefined && !isPrefetch(h)) await gate;
      await route.continue();
    },
  );
  return release;
}

const prefetchOf = (page: Page, target: string) =>
  page.waitForResponse(
    (r) => new URL(r.url()).pathname === target && isPrefetch(r.request().headers()),
  );

test.describe('EZD-2158 loading screens', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2158-3 Projects shows its loading screen while the server reads, then the page', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    await seedFixtureH(tenant);
    const owner = await ownerMember(tenant);
    await signInAs(owner.email);
    await page.goto('/settings/company');
    await expect(page.getByTestId('company-form')).toBeVisible();
    const back = page.locator('[data-settings-back]');
    const prefetched = prefetchOf(page, '/');
    await back.hover();
    await prefetched;
    await page.waitForLoadState('networkidle');
    const release = await holdNavigation(page, '/');
    await back.click();
    const loading = page.getByTestId('office-loading');
    await expect(loading).toBeVisible();
    await expect(loading.locator('[data-skeleton]').first()).toBeVisible();
    await expect(page.getByTestId('projects-title')).toHaveCount(0);
    await expect(page.getByTestId('company-form')).toHaveCount(0);
    release();
    await expect(page.getByTestId('projects-title')).toBeVisible();
    await expect(loading).toHaveCount(0);
  });

  test('AC-EZD-2158-3 the editor shows its loading screen while the server reads, then the page', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureH(tenant);
    const owner = await ownerMember(tenant);
    await signInAs(owner.email);
    await page.goto('/');
    const target = `/projects/${ids.kitchen}`;
    const card = page.locator(`[data-testid="project-card"][data-project-id="${ids.kitchen}"]`);
    await expect(card).toBeVisible();
    const prefetched = prefetchOf(page, target);
    await page.evaluate((href) => {
      (
        window as unknown as { next: { router: { prefetch: (href: string) => void } } }
      ).next.router.prefetch(href);
    }, target);
    await prefetched;
    await page.waitForLoadState('networkidle');
    const release = await holdNavigation(page, target);
    await card.click();
    const loading = page.getByTestId('editor-loading');
    await expect(loading).toBeVisible();
    await expect(loading.locator('[data-skeleton]').first()).toBeVisible();
    await expect(page.getByTestId('editor-state')).toHaveCount(0);
    await expect(page.getByTestId('projects-title')).toHaveCount(0);
    release();
    await expectEditorReady(page);
    await expect(loading).toHaveCount(0);
  });

  test('AC-EZD-2158-4 the editor and Field measure ask for nothing of Projects until its link is reached for', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureH(tenant);
    const owner = await ownerMember(tenant);
    await signInAs(owner.email);
    const projectsRequests: string[] = [];
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.pathname === '/' && r.headers()['rsc'] !== undefined) projectsRequests.push(r.url());
    });

    await page.goto(`/projects/${ids.kitchen}`);
    await expectEditorReady(page);
    await page.waitForLoadState('networkidle');
    expect(projectsRequests).toEqual([]);

    await page.goto(`/projects/${ids.kitchen}/field-measure`);
    await expect(page.getByTestId('field-measure')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(projectsRequests).toEqual([]);

    // Reaching for the back link fetches Projects ahead, so the tap still switches at once.
    const prefetched = prefetchOf(page, '/');
    await page.getByTestId('field-measure').locator('header a[href="/"]').hover();
    await prefetched;
  });
});
