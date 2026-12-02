// EZD-721 (AC-EZD-721-1 "Users without Export see no export entries"; 04 Header card "Export | Opens export menu";
// vault/build/assumptions/EZD-721.md Settled: "Permit set (PDF)" and "Cabinet schedule (CSV)", each hidden without
// Export). Desktop 1600 x 1000, untagged. Each test makes its own company (never tenant 1) with fixture S
// (app/test-harness/projects-fixture.ts). A member without Export sees no Export button and so no entries; a member
// with Export opens the menu and sees the two entries; Cabinet schedule (CSV) downloads "Cabinet schedule.csv".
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

const id = (page: Page, testId: string) => page.getByTestId(testId);

async function memberWith(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { ids, user };
}

async function openEditor(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
}

test.describe('EZD-721 Export menu', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-721 AC-1 @smoke a member without Export sees no export entries', async ({ page, signInAs }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'send_to_client']);
    await signInAs(user.email);
    await openEditor(page, ids.P1);
    // The header is drawn (Share shows for Send to client), with no Export button and no menu.
    await expect(id(page, 'header-share')).toBeVisible();
    await expect(id(page, 'header-export')).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Permit set (PDF)' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Cabinet schedule (CSV)' })).toHaveCount(0);
  });

  test('EZD-721 a member with Export opens the menu and downloads the cabinet schedule', async ({ page, signInAs }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'export']);
    await signInAs(user.email);
    await openEditor(page, ids.P1);
    const button = id(page, 'header-export');
    await expect(button).toHaveAccessibleName('Export');
    await button.click();
    const menu = page.getByRole('menu', { name: 'Export' });
    await expect(menu.getByRole('menuitem')).toHaveText(['Permit set (PDF)', 'Scope PDF', 'Cabinet schedule (CSV)']);
    // Escape closes the menu.
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await button.click();
    const download = page.waitForEvent('download');
    await menu.getByRole('menuitem', { name: 'Cabinet schedule (CSV)' }).click();
    expect((await download).suggestedFilename()).toBe('Cabinet schedule.csv');
    await expect(menu).toHaveCount(0);
  });
});
