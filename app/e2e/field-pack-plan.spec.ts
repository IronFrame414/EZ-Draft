// EZD-1405 (AC-EZD-1405-1 "Tapping a detail bubble opens the detail read-only"; AC-EZD-1405-2 "The room plan shows its
// dimensions, and each layer toggle hides its objects"; S17 Tab: Plan, Tab: 3D, Layers button; vault/build/
// assumptions/EZD-1405.md Settled rows). A crew member (the Crew preset's permissions, S17 Decision 5) of a company of
// its own (never tenant 1) opens a pack seeded with a 12' 6" x 10' 6" kitchen (field-pack/plan/test-model.ts): its
// dimensions read 12' 6" and 10' 6" (03g, Q-0568), the Layers switches hide and show their objects, detail 3's bubble
// opens the detail read only (with its extruded piece in the small orbit viewer), the 3D tab shows the viewer in its
// field mode, and the parts that load on a tap open with the network off.
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { DEMO_WALL, F1, seededStored } from '../src/field-pack/plan/test-model';
import { seedFieldPack } from './fixtures/field-pack';

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

async function setup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  await seedFieldPack(harnessSql(), {
    tenantId: tenant,
    projectId: project,
    rooms: [],
    floor: F1,
    // The fixture writes the floor itself.
    objects: seededStored().filter((o) => o.id !== F1),
  });
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, CREW as never);
  return { project, crew };
}

// True once the worker's static cache holds every file the page loaded and every file those name, and so on down
// (the tap-loaded parts: lib/pwa/sw-rules.mjs warmFieldParts stores them after the page's own files).
const partsCached = (page: Page) =>
  page.evaluate(async () => {
    const cache = await caches.open('ezdraft-static');
    const seen = new Set(
      performance
        .getEntriesByType('resource')
        .map((e) => new URL(e.name))
        .filter((u) => u.origin === location.origin && u.pathname.startsWith('/_next/static/chunks/'))
        .map((u) => u.href),
    );
    if (seen.size === 0) return false;
    let round = [...seen];
    while (round.length > 0) {
      const next: string[] = [];
      for (const href of round) {
        const held = await cache.match(href);
        if (held === undefined) return false;
        if (!href.endsWith('.js')) continue;
        for (const name of (await held.text()).match(/static\/chunks\/[A-Za-z0-9._~-]+\.(?:js|css)/g) ?? []) {
          const part = new URL(`/_next/${name}`, location.origin).href;
          if (!seen.has(part)) {
            seen.add(part);
            next.push(part);
          }
        }
      }
      round = next;
    }
    return true;
  });

const plan = (page: Page) => page.getByTestId('field-plan-svg');
const layer = (page: Page, name: string) => page.getByTestId('layers-sheet').getByRole('switch', { name });

test.describe('EZD-1405 Plan and 3D tabs', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-1405-2 the room plan shows its dimensions and each layer toggle hides its objects',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: 'Kitchen', exact: true }).click();
      await expect(plan(page)).toBeVisible();
      await expect(plan(page).getByText(`12' 6"`).first()).toBeAttached();
      await expect(plan(page).getByText(`10' 6"`).first()).toBeAttached();

      await page.getByTestId('layers-button').click();
      await expect(layer(page, 'Demo')).toHaveAttribute('aria-checked', 'false');
      await expect(plan(page).locator(`[data-object-id="${DEMO_WALL}"]`)).toHaveCount(0);

      await layer(page, 'Dimensions').click();
      await expect(layer(page, 'Dimensions')).toHaveAttribute('aria-checked', 'false');
      await expect(plan(page).getByText(`12' 6"`)).toHaveCount(0);
      await layer(page, 'Dimensions').click();
      await expect(plan(page).getByText(`12' 6"`).first()).toBeAttached();

      await layer(page, 'Demo').click();
      await expect(plan(page).locator(`[data-object-id="${DEMO_WALL}"]`).first()).toBeAttached();
      await layer(page, 'Demo').click();
      await expect(plan(page).locator(`[data-object-id="${DEMO_WALL}"]`)).toHaveCount(0);

      await layer(page, 'Electrical').click();
      await layer(page, 'New').click();
      await layer(page, 'Existing').click();
      await expect(plan(page).locator('[data-layer="new"]')).toHaveCount(0);
      await expect(plan(page).locator('[data-layer="existing"]')).toHaveCount(0);
      await page.getByTestId('layers-close').click();
      await expect(page.getByTestId('layers-sheet')).toHaveCount(0);
    },
  );

  test(
    'AC-EZD-1405-1 tapping a detail bubble opens the detail read only',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(plan(page)).toBeVisible();
      await page.getByRole('button', { name: 'Detail 3' }).click();
      const view = page.getByTestId('detail-view');
      await expect(view).toBeVisible();
      await expect(view).toHaveAttribute('data-readonly', 'true');
      await expect(view.getByRole('heading', { name: 'Detail 3' })).toBeVisible();
      await expect(view.getByText('Sink base blocking')).toBeVisible();
      await expect(view.getByTestId('detail-svg')).toBeVisible();
      // Settled "Detail bubbles": the detail's extruded piece shows in its small orbit viewer, read only.
      await expect(view.getByRole('region', { name: '3D piece' })).toBeVisible();
      await expect(view.getByTestId('detail-solid-canvas')).toBeVisible();
      await expect(view.locator('input, textarea, [contenteditable="true"]')).toHaveCount(0);
      await view.getByRole('button', { name: 'Close' }).click();
      await expect(view).toHaveCount(0);

      // The room's finishes and elevations are listed under the plan.
      await expect(page.getByRole('heading', { name: 'Finishes' })).toBeVisible();
      await expect(page.getByTestId('field-plan-finishes').getByText('LVP')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Elevations' })).toBeVisible();

      // The 3D tab: the phone viewer inside the tab, with no header or saved views of its own.
      await page.getByRole('tab', { name: /3D/ }).click();
      const viewer = page.getByTestId('phone-3d');
      await expect(viewer).toHaveAttribute('data-mode', 'field');
      await expect(page.getByTestId('phone-3d-back')).toHaveCount(0);
      await expect(page.getByTestId('phone-3d-sheet')).toHaveCount(0);
      await expect(page.getByTestId('phone-3d-measure')).toBeVisible();
    },
  );

  test(
    'S17 Offline "fully usable after first load": the parts that load on a tap open with the network off',
    { tag: ['@phone'] },
    async ({ page, signInAs, network }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(plan(page)).toBeVisible();
      // First load stores the pack and its page (the icon turns green), and the worker stores the page's tap-loaded
      // parts behind it.
      await expect(page.getByTestId('offline-icon')).toHaveAttribute('data-state', 'cached', { timeout: 30_000 });
      await expect.poll(() => partsCached(page), { timeout: 30_000 }).toBe(true);

      await network.set(page, 'off');
      await page.reload();
      await expect(plan(page)).toBeVisible();
      // None of these was opened while the phone was online.
      await page.getByTestId('layers-button').click();
      await expect(layer(page, 'Dimensions')).toHaveAttribute('aria-checked', 'true');
      await page.getByTestId('layers-close').click();
      await page.getByRole('button', { name: 'Detail 3' }).click();
      await expect(page.getByTestId('detail-view').getByTestId('detail-svg')).toBeVisible();
      await expect(page.getByTestId('detail-solid-canvas')).toBeVisible();
      await page.getByTestId('detail-view').getByRole('button', { name: 'Close' }).click();
      await page.getByRole('tab', { name: /Tasks/ }).click();
      await expect(page.getByTestId('field-pack')).toHaveAttribute('data-tab', 'tasks');
      await expect(page.getByTestId('lazy-part-failed')).toHaveCount(0);
      await page.getByRole('tab', { name: /3D/ }).click();
      await expect(page.getByTestId('phone-3d')).toHaveAttribute('data-mode', 'field');
      await expect(page.getByTestId('phone-3d-measure')).toBeVisible();
      await network.set(page, 'on');
    },
  );
});
