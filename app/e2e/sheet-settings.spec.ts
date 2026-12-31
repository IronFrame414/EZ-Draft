// EZD-2175 (S13 Controls "Sheet size toggle 24x36 / 11x17 | Inspector | Sets PDF sheet size", "Title block readout |
// Inspector | 'Company standard'; Edit link opens title block fields"; S13 Decision 8; EZD-3088a: either set is
// 8.5 × 11, 11 × 17 (the default) or 24 × 36, spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper",
// AC-EZD-3088a-2; board S13Sheets inspector "Sheet size | Title block | Key | Output"; AC-EZD-2175-1, AC-EZD-2175-2): the Sheets
// inspector's Sheet size, Title block and Key rows in the running app. Desktop 1600 x 1000, untagged. Fixture S (P1)
// in its own company. The markup and store are covered by app/src/lazy/sheets-screen/sheet-settings.test.tsx.
// AC-EZD-2175-3 ("The gate passes") is the gate itself, `node scripts/check.mjs`.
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
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
const size = (page: Page, label: string) => id(page, 'sheets-size').getByRole('button', { name: label, exact: true });
const key = (page: Page, label: string) => id(page, 'sheets-key').getByRole('button', { name: label, exact: true });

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
  await expect(id(page, 'sheets-settings')).toBeVisible();
}

async function chooseSet(page: Page, name: 'Permit set' | 'Client set') {
  await id(page, 'sheets-set-selector').click();
  await page.getByRole('menuitemradio', { name }).click();
}

test.describe('EZD-2175 Sheets inspector: Sheet size, Title block and Key', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  // EZD-3088a: the permit set starts at 11 × 17 and is no longer held to 24 × 36 (audit decision 4).
  test('AC-EZD-2175-1 AC-EZD-3088a-2 the rows sit above Output in the board order; the permit set offers three sizes', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await company(['view_projects', 'edit_model', 'settings_title_block']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    const settings = id(page, 'sheets-settings');
    await expect(settings).toContainText('Sheet size');
    await expect(id(page, 'sheets-title-block')).toContainText('Title block');
    await expect(id(page, 'sheets-title-block')).toContainText('Company standard');
    await expect(settings).toContainText('Key');
    await expect(size(page, '11 × 17')).toHaveAttribute('aria-pressed', 'true');
    await expect(size(page, '24 × 36')).toHaveAttribute('aria-pressed', 'false');
    await expect(size(page, '8.5 × 11')).toHaveAttribute('aria-pressed', 'false');
    for (const label of ['24 × 36', '11 × 17', '8.5 × 11']) await expect(size(page, label)).toBeEnabled();
    await expect(key(page, 'Every sheet')).toHaveAttribute('aria-pressed', 'true');
    await expect(key(page, 'Cover only')).toHaveAttribute('aria-pressed', 'false');
    // Sheet size, Title block, Key top to bottom.
    const top = async (l: Locator) => (await l.boundingBox())?.y ?? -1;
    expect(await top(id(page, 'sheets-size'))).toBeLessThan(await top(id(page, 'sheets-title-block')));
    expect(await top(id(page, 'sheets-title-block'))).toBeLessThan(await top(id(page, 'sheets-key')));
    // Edit opens Settings > Title block in a new tab.
    const [tb] = await Promise.all([page.context().waitForEvent('page'), id(page, 'sheets-title-block-edit').click()]);
    await tb.waitForLoadState();
    await expect(tb).toHaveURL(/\/settings\/title-block$/);
    await tb.close();
  });

  test('AC-EZD-2175-1 the client set size changes to 24 × 36 and back, laid out again and kept after reload', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await company(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    await chooseSet(page, 'Client set');
    await expect(size(page, '11 × 17')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'sheet-preview')).toHaveAttribute('viewBox', '0 0 17 11');
    await expect(id(page, 'status-sheet-size')).toHaveText('11 × 17');

    await size(page, '24 × 36').click();
    await expect(size(page, '24 × 36')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'sheet-preview')).toHaveAttribute('viewBox', '0 0 36 24');
    await expect(id(page, 'status-sheet-size')).toHaveText('24 × 36');
    await saved(page);

    await openSheets(page, ids.P1);
    await chooseSet(page, 'Client set');
    await expect(size(page, '24 × 36')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'sheet-preview')).toHaveAttribute('viewBox', '0 0 36 24');
    // The permit set is not changed by it (EZD-3088a: it starts at 11 × 17).
    await chooseSet(page, 'Permit set');
    await expect(size(page, '11 × 17')).toHaveAttribute('aria-pressed', 'true');

    await chooseSet(page, 'Client set');
    await size(page, '11 × 17').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('viewBox', '0 0 17 11');
    await expect(id(page, 'status-sheet-size')).toHaveText('11 × 17');
  });

  test('AC-EZD-3088a-2 the permit set changes to 8.5 × 11, is laid out on 11 x 8.5 and keeps it after reload', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await company(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    await expect(size(page, '11 × 17')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'sheet-preview')).toHaveAttribute('viewBox', '0 0 17 11');

    await size(page, '8.5 × 11').click();
    await expect(size(page, '8.5 × 11')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'sheet-preview')).toHaveAttribute('viewBox', '0 0 11 8.5');
    await expect(id(page, 'status-sheet-size')).toHaveText('8.5 × 11');
    await saved(page);

    await openSheets(page, ids.P1);
    await expect(size(page, '8.5 × 11')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'sheet-preview')).toHaveAttribute('viewBox', '0 0 11 8.5');
    // The client set is not changed by it.
    await chooseSet(page, 'Client set');
    await expect(size(page, '11 × 17')).toHaveAttribute('aria-pressed', 'true');
  });

  test('AC-EZD-2175-1 Key writes the placement the rail Symbol key menu shows', async ({ page, signInAs }) => {
    const { ids, user } = await company(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    await key(page, 'Cover only').click();
    await expect(key(page, 'Cover only')).toHaveAttribute('aria-pressed', 'true');
    await saved(page);
    await openSheets(page, ids.P1);
    await expect(key(page, 'Cover only')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-rail-tool="symbol-key"]').click();
    const menu = page.getByRole('menu', { name: 'Symbol key' });
    await expect(menu.getByRole('menuitemradio', { name: 'On cover only' })).toHaveAttribute('aria-checked', 'true');
  });

  test('AC-EZD-2175-1 view only: the toggles are disabled and there is no Edit without the Title block permission', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await company(['view_projects']);
    await signInAs(user.email);
    await openSheets(page, ids.P1);
    for (const label of ['24 × 36', '11 × 17', '8.5 × 11']) await expect(size(page, label)).toBeDisabled();
    await expect(key(page, 'Every sheet')).toBeDisabled();
    await expect(key(page, 'Cover only')).toBeDisabled();
    await expect(id(page, 'sheets-title-block')).toContainText('Company standard');
    await expect(id(page, 'sheets-title-block-edit')).toHaveCount(0);
  });
});
