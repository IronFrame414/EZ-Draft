// EZD-2146 (Q-0932; S13 Controls "Rail: Viewport | Add or edit a viewport", "Rail: Title block | Opens title block
// fields", "Rail: Symbol key | ... sets placement for the set: On every sheet / On cover only"; S13 Decision 8; board
// S13Sheets rail; AC-EZD-2146-1, -2, -3): the sheet rail's Viewport, Title block and Symbol key buttons in the running
// app, pressed and by their keys (Shift+V, Shift+I, Shift+Y, vault/build/assumptions/EZD-2146.md). Desktop 1600 x 1000,
// untagged. Fixture S (P1) in its own company.
// AC-EZD-2146-3 ("Keyboard shortcuts and the existing left panel and Settings ways keep working; browser tests cover
// the three buttons"): the tests below press each of the three buttons; V and H still pick Select and Pan, the left
// panel's Add viewport still adds a row, and Settings > Title block still opens.
// AC-EZD-2146-4 ("The gate passes") is the gate itself, `node scripts/check.mjs`, which runs this spec, the unit file
// app/src/lazy/sheets-screen/sheet-rail-buttons.test.tsx and the unchanged suites.
import type { Locator, Page } from '@playwright/test';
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

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const rail = (page: Page, tool: string): Locator => page.locator(`[data-rail-tool="${tool}"]`);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function company(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { ids, user };
}

async function openSheets(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await tab(page, 'Sheets').click();
  await id(page, 'sheet-row-A3.0').click();
  await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A3.0');
}

test.describe('EZD-2146 Sheet rail: Title block, Symbol key and Viewport', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2146-1 the three buttons sit in the board order with their names', async ({ page, signInAs }) => {
    const { ids, user } = await company(['view_projects', 'edit_model', 'settings_title_block']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    const order = await page
      .locator('[data-rail-tool]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-rail-tool')));
    expect(order.filter((t) => t !== 'check' && t !== 'more-tools')).toEqual([
      'select',
      'pan',
      'viewport',
      'cloud',
      'keynote',
      'text',
      'callout',
      'title-block',
      'symbol-key',
    ]);
    await expect(rail(page, 'viewport')).toHaveAccessibleName('Viewport');
    await expect(rail(page, 'title-block')).toHaveAccessibleName('Title block');
    await expect(rail(page, 'symbol-key')).toHaveAccessibleName('Symbol key');
  });

  test('AC-EZD-2146-1 Title block opens the title block fields for a member with Title block, in a new tab', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await company(['view_projects', 'edit_model', 'settings_title_block']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    await expect(rail(page, 'title-block')).toBeEnabled();
    const [settings] = await Promise.all([page.context().waitForEvent('page'), rail(page, 'title-block').click()]);
    await settings.waitForLoadState();
    await expect(settings).toHaveURL(/\/settings\/title-block$/);
    await settings.close();
    // The editor stays on the Sheets screen behind it; the key opens the same page.
    await expect(id(page, 'sheet-preview')).toBeVisible();
    const [again] = await Promise.all([page.context().waitForEvent('page'), page.keyboard.press('Shift+I')]);
    await again.waitForLoadState();
    await expect(again).toHaveURL(/\/settings\/title-block$/);
    await again.close();
  });

  test('AC-EZD-2146-1 without Title block the button is disabled with the reason', async ({ page, signInAs }) => {
    const { ids, user } = await company(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    await expect(rail(page, 'title-block')).toBeDisabled();
    await expect(rail(page, 'title-block')).toHaveAccessibleName('Title block. Needs the Title block permission.');
  });

  test('AC-EZD-2146-2 Symbol key sets On every sheet or On cover only for the set, kept after reload', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await company(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    await rail(page, 'symbol-key').click();
    const menu = page.getByRole('menu', { name: 'Symbol key' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: 'On every sheet' })).toHaveAttribute('aria-checked', 'true');
    await expect(menu.getByRole('menuitemradio', { name: 'On cover only' })).toHaveAttribute('aria-checked', 'false');
    await menu.getByRole('menuitemradio', { name: 'On cover only' }).click();
    await expect(menu).toHaveCount(0);
    await saved(page);

    await openSheets(page, ids.P1);
    await page.keyboard.press('Shift+Y');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: 'On cover only' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(rail(page, 'symbol-key')).toBeFocused();
  });

  // EZD-2171 (audit 2026-12-17 N6; AC-EZD-2171-2): the Symbol key menu on the shared menu helper (WAI-ARIA APG Menu
  // Button): aria-expanded on its button, the arrow keys, Home and End move between the choices, Escape closes it.
  test('AC-EZD-2171-2 the Symbol key menu opens with aria-expanded, moves with the arrow keys and closes on Escape', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await company(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    const button = rail(page, 'symbol-key');
    await expect(button).toHaveAttribute('aria-haspopup', 'menu');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await button.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Symbol key' });
    await expect(menu).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const every = menu.getByRole('menuitemradio', { name: 'On every sheet' });
    const cover = menu.getByRole('menuitemradio', { name: 'On cover only' });
    // The checked choice (the set's placement, On every sheet) has the focus.
    await expect(every).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(cover).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(every).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(cover).toBeFocused();
    await page.keyboard.press('Home');
    await expect(every).toBeFocused();
    await page.keyboard.press('End');
    await expect(cover).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
    // Escape changed nothing: the sheet shown and the placement stay.
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A3.0');
    await button.click();
    await expect(menu.getByRole('menuitemradio', { name: 'On every sheet' })).toHaveAttribute('aria-checked', 'true');
  });

  test('AC-EZD-2146-2 Viewport starts the viewport tool: Add viewport comes into view with the focus', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await company(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    await rail(page, 'viewport').click();
    await expect(id(page, 'sheet-viewport-add')).toBeFocused();
    await expect(id(page, 'sheet-viewport-add')).toBeInViewport();
    // The left panel's way keeps working: Add viewport adds a row.
    const rows = id(page, 'sheet-viewports').locator('[data-testid^="sheet-viewport-"][data-testid$="-kind"]');
    const before = await rows.count();
    await id(page, 'sheet-viewport-add').click();
    await expect(rows).toHaveCount(before + 1);
    // The key does the same.
    await rail(page, 'select').click();
    await expect(rail(page, 'select')).toBeFocused();
    await page.keyboard.press('Shift+V');
    await expect(id(page, 'sheet-viewport-add')).toBeFocused();
  });

  test('AC-EZD-2146-3 view only: Viewport and Symbol key are disabled; V and H keep working', async ({ page, signInAs }) => {
    const { ids, user } = await company(['view_projects']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    await expect(rail(page, 'viewport')).toBeDisabled();
    await expect(rail(page, 'symbol-key')).toBeDisabled();
    await page.keyboard.press('Shift+Y');
    await expect(page.getByRole('menu', { name: 'Symbol key' })).toHaveCount(0);
    await page.keyboard.press('h');
    await expect(id(page, 'sheet-area')).toHaveAttribute('data-tool', 'pan');
    await page.keyboard.press('v');
    await expect(id(page, 'sheet-area')).toHaveAttribute('data-tool', 'select');
  });
});
