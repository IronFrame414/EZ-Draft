// EZD-1610 (AC-EZD-1610-1 "Offline, Add product is disabled with the note."; S09 States "Offline: browsing cached
// catalog; Add product and Refresh prices disabled with a 'Needs connection' note"), desktop. A fresh company's member
// holding View projects and Edit catalog opens the drawer inside a project on /dev/catalog?view=drawer&project=<id>;
// the browser goes offline: Add product stays in the header, disabled, with "Needs connection" under it, and the grid
// still shows. Back online, Add product works again.
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';

test.describe('EZD-1610 catalog states', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-1610 done when: offline, Add product is disabled with the note', async ({
    page,
    context,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const [project] = await createProjects(tenant, 1);
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_catalog']);
    await signInAs(member.email);
    await page.goto(`/dev/catalog?view=drawer&project=${project}`);

    const drawer = page.getByTestId('catalog-drawer');
    await expect(drawer).toBeVisible();
    const add = page.getByTestId('catalog-drawer-add-product');
    await expect(add).toBeEnabled();
    await expect(page.getByTestId('catalog-drawer-needs-connection')).toHaveCount(0);

    await context.setOffline(true);
    await expect(add).toBeDisabled();
    const note = page.getByTestId('catalog-drawer-needs-connection');
    await expect(note).toHaveText('Needs connection');
    await expect(add).toHaveAccessibleDescription('Needs connection');
    await expect(drawer).toBeVisible();
    await add.click({ force: true });
    await expect(page.getByTestId('add-product-card')).toHaveCount(0);

    await context.setOffline(false);
    await expect(add).toBeEnabled();
    await expect(note).toHaveCount(0);
    await add.click();
    await expect(page.getByTestId('add-product-card')).toBeVisible();
  });
});
