// EZD-2121 (S01 States "Offline: show cached projects that were opened on this device; New project disabled; banner
// \"Offline\""; AC-EZD-2121-1 to -3). Its own company (never tenant 1) with fixture S (six active projects and one
// archived) and one member who may view, edit and create. Expected values: after the member opens bravo (P1) and
// Alpha (P2) online, an offline load of Projects lists exactly those two (the other four were never opened on this
// device), with the "Offline" banner and New project disabled; back online the full list returns. The lost-access
// half of AC-EZD-2121-3 is proved in lib/projects/device-projects.test.ts and api/projects/visible/route.test.ts.
// AC-EZD-2121-4 (the gate passes) is the gate itself, `node scripts/check.mjs`: its e2e stage runs this spec, and its
// test step runs lib/projects/device-projects.test.ts and api/projects/visible/route.test.ts.
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const MEMBER = ['view_projects', 'edit_model', 'create_projects'];

// True once a worker controls the page and the page and every same-origin static file it loaded are cached
// (device-storage.spec.ts).
const shellCached = (page: Page) =>
  page.evaluate(async () => {
    if (!navigator.serviceWorker.controller) return false;
    const held = await (
      await caches.open('ezdraft-shell')
    ).match(location.href, { ignoreVary: true });
    if (!held) return false;
    const files = [
      ...new Set(
        performance
          .getEntriesByType('resource')
          .map((e) => new URL(e.name))
          .filter((u) => u.origin === location.origin && u.pathname.startsWith('/_next/static/'))
          .map((u) => u.href),
      ),
    ];
    const stat = await caches.open('ezdraft-static');
    const hits = await Promise.all(files.map((f) => stat.match(f)));
    return files.length > 0 && hits.every((h) => h !== undefined);
  });

// The cards the Projects page kept for offline use (lib/projects/device-projects.ts).
const keptCards = (page: Page) =>
  page.evaluate(async () => {
    const held = await (
      await caches.open('ezdraft-projects')
    ).match(new URL('/device/project-cards', location.origin).href, { ignoreVary: true });
    if (!held) return 0;
    return ((await held.json()) as { cards: unknown[] }).cards.length;
  });

// The editor's stored model answer for the project (project-cache.ts).
const modelStored = (page: Page, id: string) =>
  page.evaluate(
    async (pid) =>
      !!(await (
        await caches.open('ezdraft-projects')
      ).match(new URL(`/api/projects/${pid}/model`, location.origin).href, { ignoreVary: true })),
    id,
  );

async function open(page: Page, id: string) {
  await page.goto(`/projects/${id}`);
  await expectEditorReady(page);
  await expect.poll(() => modelStored(page, id), { timeout: 20_000 }).toBe(true);
}

const cardIds = (page: Page) =>
  page
    .getByTestId('project-card')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-project-id')).sort());

test.describe('EZD-2121 the Projects list offline', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'EZD-2121 done when: offline, Projects lists the two projects opened on this device, with the Offline banner and New project disabled (AC-EZD-2121-1, -2, -3)',
    { tag: ['@desktop'] },
    async ({ page, signInAs, network }) => {
      const tenant = await createTenant();
      const ids = await seedFixtureS(tenant);
      const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
      await setPermissions(tenant, m.membershipId, MEMBER as never);
      await signInAs(m.email);

      await page.goto('/');
      await expect(page.getByTestId('project-card')).toHaveCount(6);
      await expect.poll(() => shellCached(page), { timeout: 20_000 }).toBe(true);
      await expect.poll(() => keptCards(page), { timeout: 20_000 }).toBe(6);

      await open(page, ids.P1);
      await open(page, ids.P2);

      await network.set(page, 'off');
      await page.goto('/');
      const opened = [ids.P1, ids.P2].sort();
      // The stored page first shows the server's old list; the device's list replaces it.
      await expect.poll(() => cardIds(page), { timeout: 20_000 }).toEqual(opened);
      await expect(
        page.getByTestId('projects-tab-all').getByTestId('projects-tab-count'),
      ).toHaveText('2');
      await expect(page.getByTestId('project-card-name')).toHaveText(['bravo', 'Alpha']);
      // AC-EZD-2121-2.
      await expect(page.locator('[role="status"][data-state="offline"]')).toHaveText('Offline');
      await expect(page.getByTestId('projects-new')).toBeDisabled();
      await expect(page.getByTestId('projects-error')).toHaveCount(0);

      // Back online the list is read from the server again.
      await network.set(page, 'on');
      await expect(page.getByTestId('project-card')).toHaveCount(6);
      await expect(page.getByTestId('projects-new')).toBeEnabled();
    },
  );
});
