// EZD-702a (AC-EZD-702a-1 "Sheets open from the list and the strip"; S13 Entry points "Header tab Sheets"; S13
// Layout, Controls; S13 Decision 1 set order: A-2 Floor plan is the 3rd sheet, D-1 comes before E-1; EZD-3075a numbers).
// Desktop 1600 x 1000, untagged. Its own company with fixture S and a member with View projects, as phase-view.spec.ts.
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

test.describe('EZD-702a Sheets screen', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-702a AC-1 sheets open from the list and the strip', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects']);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);

    await tab(page, 'Sheets').click();
    await expect(tab(page, 'Sheets')).toHaveAttribute('aria-current', 'page');
    // The permit set opens on its first sheet.
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A-0');

    // From the list.
    await id(page, 'sheet-row-A-2').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A-2');
    await expect(id(page, 'sheet-row-A-2')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'sheet-thumb-A-2')).toHaveAttribute('aria-current', 'page');
    // EZD-3090a: no RCP sheet, so the set is the ten default sheets whatever the Reflected ceiling plan box says.
    await expect(id(page, 'sheets-position')).toHaveText(/^3 of 10$/);
    await expect(id(page, 'status-sheet')).toHaveText(/^A-2 · 3 of 10$/);

    // From the strip.
    await id(page, 'sheet-thumb-E-1').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'E-1');
    await expect(id(page, 'sheet-row-E-1')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'sheet-thumb-E-1')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'sheet-row-A-2')).not.toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'sheets-label')).toContainText('Electrical');

    // Previous walks back one sheet in set order: D-1 comes before E-1.
    await id(page, 'sheets-previous').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'D-1');

    // Back to Plan and to Sheets again: the open sheet is kept.
    await tab(page, 'Plan').click();
    await expect(id(page, 'sheets-canvas')).toHaveCount(0);
    await tab(page, 'Sheets').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'D-1');
  });
});
