// EZD-1616 (AC-EZD-1616-1 "Pressing P on the 3D tab opens the catalog drawer"; S09 Entry points "Left rail Catalog
// tool (P) ... opens this drawer over the canvas"; S09 Controls "Catalog rail button (P) | Opens/closes the catalog
// drawer. | Shortcut P. Pressed state while drawer open", "Close catalog (x) ... Esc also closes"; S09 Layout "status bar
// adds Catalog count and In project count"; S05: P is the ceiling rail's Access panel key). Untagged, so desktop
// 1600 x 1000. Its own company with fixture S (P1) and two catalog items (a sink and a faucet), a member with View
// projects and Edit model. Expected: "Catalog 2 products" and "In project 0 placed" (nothing on P1 links an item).
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const tid = (page: Page, id: string) => page.getByTestId(id);
const railTool = (page: Page, t: string) =>
  page.locator(`[data-shell-region="rail"] [data-rail="top"] [data-rail-tool="${t}"]`);
const topIds = (page: Page) =>
  page
    .locator('[data-shell-region="rail"] [data-rail="top"] [data-rail-tool]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-rail-tool')));
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

async function openP1(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  await harnessSql()`insert into public.catalog_item (tenant_id, category, subcategory, name)
    values (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink'),
           (${tenant}::uuid, 'plumbing_fixtures', 'faucet', 'Pull-down faucet')`;
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model'] as never);
  await signInAs(m.email);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

test.describe('EZD-1616 Catalog on the standard rail', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('the Catalog button (P) follows Ceiling, opens and closes the drawer, shows pressed and the counts', async ({
    page,
    signInAs,
  }) => {
    // 18 top tools fit a 1200 px tall window; at 1000 px the last two are in More tools (Q-0038 (b)).
    // EZD-3040b: with Devices the rail needs 1300 (as the cased-opening and garage-door specs use).
    // EZD-3061: the Ceiling light and Floor and ceiling items tools add two 42 px rail slots, so 1300 + 84.
    await page.setViewportSize({ width: 1600, height: 1384 });
    await openP1(page, signInAs);
    const button = railTool(page, 'catalog');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    const ids = await topIds(page);
    expect(ids.indexOf('ceiling')).toBeGreaterThan(-1);
    expect(ids.indexOf('catalog')).toBe(ids.indexOf('ceiling') + 1);
    const drawer = tid(page, 'catalog-drawer');
    await expect(drawer).toHaveCount(0);

    await button.click();
    await expect(drawer).toBeVisible();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'catalog-drawer-category-plumbing_fixtures')).toContainText('2');
    await expect(tid(page, 'catalog-status-products')).toHaveText('Catalog 2 products');
    await expect(tid(page, 'catalog-status-placed')).toHaveText('In project 0 placed');
    await button.click();
    await expect(drawer).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(tid(page, 'catalog-status-products')).toHaveCount(0);

    // At 1600 x 1000 Ceiling is the last tool shown; Catalog leads the More tools flyout and opens the drawer from it.
    // EZD-3060: the Room line tool adds one 42 px rail slot (40 px button, 2 px gap), so 1000 + 42 keeps this layout.
    await page.setViewportSize({ width: 1600, height: 1042 });
    const more = railTool(page, 'more-tools');
    await expect(more).toBeVisible();
    const shown = await topIds(page);
    expect(shown.indexOf('ceiling')).toBe(shown.indexOf('more-tools') - 1);
    await more.click();
    const flyout = page.locator('[data-rail-more] [data-rail-tool]');
    // EZD-3061: and the Ceiling light and Floor and ceiling items tools, after Devices.
    await expect(flyout).toHaveCount(9); // EZD-3040b: and Devices; EZD-650: Catalog, Detail and the Garage door tool, the last tool; EZD-922a: and Reference; EZD-3062: and Cased opening; EZD-3057: and Cabinet
    await expect(flyout.nth(0)).toHaveAttribute('data-rail-tool', 'catalog');
    await expect(flyout.nth(0)).toHaveText('CatalogP');
    await flyout.nth(0).click();
    await expect(drawer).toBeVisible();
    await expect(more).toHaveAttribute('aria-pressed', 'true');
    await tid(page, 'catalog-drawer-close').click();
    await expect(drawer).toHaveCount(0);
    await expect(more).toHaveAttribute('aria-pressed', 'false');

    // P on the Plan tab opens it; P again closes it; Esc and the close button close it too.
    await page.keyboard.press('p');
    await expect(drawer).toBeVisible();
    await page.keyboard.press('p');
    await expect(drawer).toHaveCount(0);
    await page.keyboard.press('p');
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await page.keyboard.press('p');
    await tid(page, 'catalog-drawer-close').click();
    await expect(drawer).toHaveCount(0);

    // Typing a p in the drawer's search does not close it.
    await page.keyboard.press('p');
    await tid(page, 'catalog-drawer-search').fill('p');
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    // On the Ceiling view P is the Access panel key: it does not open the catalog.
    await railTool(page, 'ceiling').click();
    await expect(tid(page, 'surface-ceiling')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('p');
    await expect(railTool(page, 'access-panel')).toHaveAttribute('aria-pressed', 'true');
    await expect(drawer).toHaveCount(0);
  });

  test('AC-EZD-1616-1 pressing P on the 3D tab opens the catalog drawer', async ({ page, signInAs }) => {
    await openP1(page, signInAs);
    await tab(page, '3D').click();
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
    const drawer = tid(page, 'catalog-drawer');
    await expect(drawer).toHaveCount(0);
    await page.keyboard.press('p');
    await expect(drawer).toBeVisible();
    await expect(tid(page, 'catalog-drawer-category-plumbing_fixtures')).toContainText('2');
    await page.keyboard.press('p');
    await expect(drawer).toHaveCount(0);
  });
});
