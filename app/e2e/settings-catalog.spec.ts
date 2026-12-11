// EZD-1609 (S15e Settings: Catalog; board S15eCatalog; AC-EZD-1609-1 "A custom category in use cannot be removed";
// vault/build/assumptions/EZD-1609.md Settled rows). Untagged, so desktop only (1600 x 1000). Each test makes its own
// tenant and member. Expected values: the Settled rows ("Shelving + brackets" with one item is refused, with the count;
// after the item moves to Cabinets it is removed; wording "{n} items use this category. Move them first."; lead time
// "3 wk"), the board ("Open catalog" with the item count, the Catalog nav badge) and S15e ("Save ... Disabled with no
// edits"). The item is added to the custom category and moved out of it in the app (Open catalog: Add product typed by
// hand, then the item detail's Category), never by SQL.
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

const tid = (page: Page, id: string) => page.getByTestId(id);

test.describe('EZD-1609 Settings > Catalog', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1609-1: a custom category in use cannot be removed; once unused it is', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_catalog', 'view_projects', 'edit_catalog'] as never);
    await signInAs(member.email);
    await page.goto('/settings/catalog');

    await expect(tid(page, 'catalog-settings-count')).toHaveText('0');
    await expect(tid(page, 'appliance-ratings-save')).toBeDisabled();
    // Ten standard categories, none removable.
    await expect(tid(page, 'catalog-category-row')).toHaveCount(10);
    await expect(tid(page, 'catalog-category-remove')).toHaveCount(0);

    await tid(page, 'catalog-category-add').click();
    await tid(page, 'catalog-category-name').fill('Shelving + brackets');
    await tid(page, 'appliance-ratings-save').click();
    await expect(tid(page, 'appliance-ratings-unsaved')).toHaveCount(0);
    const custom = page.locator('[data-testid="catalog-category-row"][data-custom]');
    await expect(custom).toHaveCount(1);
    const key = await custom.getAttribute('data-key');
    expect(key).toMatch(/^custom_/);

    // The member adds an item to the custom category in the app: Open catalog, Add product (typed by hand, since this
    // page has no project for a read), Category "Shelving + brackets".
    await tid(page, 'catalog-settings-open').click();
    await expect(tid(page, 'company-catalog')).toBeVisible();
    const customNav = page.locator(`[data-testid="catalog-drawer-category-custom"][data-key="${key}"]`);
    await expect(customNav).toContainText('Shelving + brackets');
    await expect(customNav).toContainText('0');
    await tid(page, 'catalog-drawer-add-product').click();
    await expect(tid(page, 'add-product-add')).toBeDisabled();
    await tid(page, 'add-product-value-name').fill('Wall bracket 12in');
    await tid(page, 'add-product-value-category').selectOption({ label: 'Shelving + brackets' });
    await tid(page, 'add-product-add').click();
    await expect(tid(page, 'add-product-card')).toHaveCount(0);
    await expect(customNav).toContainText('1');
    await customNav.click();
    const card = page.locator('[data-testid="catalog-drawer-card"]', { hasText: 'Wall bracket 12in' });
    await expect(card).toBeVisible();
    const saved = await harnessSql()<{ category: string; project_id: string | null }[]>`
      select category, project_id from public.catalog_item where tenant_id = ${tenant}::uuid`;
    expect(saved).toEqual([{ category: key, project_id: null }]);

    await tid(page, 'catalog-drawer-close').click();
    await expect(page).toHaveURL(/\/settings\/catalog$/);
    await expect(custom.getByTestId('catalog-category-items')).toHaveText('1');
    await expect(tid(page, 'catalog-settings-count')).toHaveText('1');
    await expect(page.locator('[data-settings-badge="catalog"]')).toHaveText('1');

    await custom.getByTestId('catalog-category-remove').click();
    await expect(tid(page, 'catalog-category-in-use')).toHaveText('1 item uses this category. Move it first.');
    await expect(custom).toHaveCount(1);
    await expect(tid(page, 'appliance-ratings-save')).toBeDisabled();

    // "Move it first": the member moves the item to Cabinets on its item detail.
    await tid(page, 'catalog-settings-open').click();
    await customNav.click();
    await card.click();
    await expect(tid(page, 'item-detail-card')).toBeVisible();
    await expect(tid(page, 'add-product-value-category')).toHaveValue(key!);
    await tid(page, 'add-product-value-category').selectOption('cabinets');
    await tid(page, 'item-detail-save').click();
    await expect(customNav).toContainText('0');
    await expect(tid(page, 'catalog-drawer-category-cabinets')).toContainText('1');
    await tid(page, 'catalog-drawer-close').click();
    await expect(page).toHaveURL(/\/settings\/catalog$/);
    await expect(custom.getByTestId('catalog-category-items')).toHaveText('0');
    await custom.getByTestId('catalog-category-remove').click();
    await expect(custom).toHaveCount(0);
    await tid(page, 'appliance-ratings-save').click();
    await expect(tid(page, 'appliance-ratings-unsaved')).toHaveCount(0);
    const rows = await harnessSql()`
      select 1 from public.catalog_category where tenant_id = ${tenant}::uuid and is_custom`;
    expect(rows).toHaveLength(0);
  });

  test('a supplier is added with its lead time; Open catalog shows the company catalog', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_catalog', 'view_projects'] as never);
    await signInAs(member.email);
    await page.goto('/settings/catalog');

    await expect(tid(page, 'catalog-suppliers-empty')).toHaveText('No suppliers yet.');
    await tid(page, 'catalog-supplier-add').click();
    await tid(page, 'catalog-supplier-name').fill('Coastal Cabinets');
    await tid(page, 'catalog-supplier-contact').fill('Dana');
    await tid(page, 'catalog-supplier-lead-input').fill('3');
    await tid(page, 'catalog-supplier-lead-unit').selectOption('weeks');
    await tid(page, 'appliance-ratings-save').click();
    await expect(tid(page, 'appliance-ratings-unsaved')).toHaveCount(0);
    await expect(tid(page, 'catalog-supplier-lead')).toHaveText('3 wk');
    const [s] = await harnessSql()<{ default_lead_time_days: number }[]>`
      select default_lead_time_days from public.supplier where tenant_id = ${tenant}::uuid`;
    expect(s?.default_lead_time_days).toBe(21);

    await tid(page, 'catalog-settings-open').click();
    await expect(page).toHaveURL(/\/settings\/catalog\/items$/);
    await expect(tid(page, 'company-catalog')).toBeVisible();
  });
});
