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
    // Eleven standard categories (EZD-3032 adds Electrical), none removable.
    await expect(tid(page, 'catalog-category-row')).toHaveCount(11);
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

// EZD-1617 (AC-EZD-1617-1 "Changing the Tile markup changes the sell price only for tile items"; S15e Pricing; board
// S15eCatalog "Default markup", "was 20%", "Unsaved: Counter markup 20% to 22%", "Edge profile library", "Custom
// profile"; vault/build/assumptions/EZD-1617.md Settled rows: a tile item and a cabinet item at cost 100.00 with no
// markup, Tile markup 30 → tile sell 130.00, cabinet unchanged; a custom profile added in Settings appears in the
// library Edit offered edges reads). The two items are seeded by SQL (their cost is not this page's).
test.describe('EZD-1617 Settings > Catalog markup and edge library', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1617-1: the Tile markup changes the sell price only for tile items', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, [
      'settings_catalog',
      'view_projects',
      'see_sell_prices',
    ] as never);
    const [tile] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, unit_cost)
      values (${tenant}::uuid, 'tile', 'Subway tile', 100) returning id`;
    const [cabinet] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, unit_cost)
      values (${tenant}::uuid, 'cabinets', 'Base 24', 100) returning id`;
    await signInAs(member.email);
    await page.goto('/settings/catalog');

    const tileRow = page.locator('[data-testid="catalog-category-row"][data-key="tile"]');
    const markup = tileRow.getByTestId('catalog-category-markup');
    await expect(markup).toHaveValue('');
    await markup.fill('-3');
    await expect(tileRow.getByTestId('catalog-category-markup-error')).toHaveText('Enter a markup of 0 or more');
    await expect(tid(page, 'appliance-ratings-save')).toBeDisabled();
    await markup.fill('30');
    await expect(tileRow.getByTestId('catalog-category-markup-was')).toHaveText('was none');
    await expect(tid(page, 'appliance-ratings-unsaved')).toHaveText('Unsaved: Tile markup none to 30%');
    await expect(tid(page, 'catalog-settings-footer-note')).toHaveText('Markup shown with See sell prices only');
    await tid(page, 'appliance-ratings-save').click();
    await expect(tid(page, 'appliance-ratings-unsaved')).toHaveCount(0);
    await expect(markup).toHaveValue('30');

    const sells = await harnessSql()<{ id: string; sell: string | null }[]>`
      select id, sell_price::text as sell from public.catalog_item where tenant_id = ${tenant}::uuid`;
    expect(sells.find((s) => s.id === tile!.id)?.sell).toBe('130.00');
    expect(sells.find((s) => s.id === cabinet!.id)?.sell).toBeNull();
  });

  test('without See sell prices the markup column is not shown', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_catalog', 'view_projects'] as never);
    await signInAs(member.email);
    await page.goto('/settings/catalog');
    await expect(tid(page, 'catalog-category-row')).toHaveCount(11);
    await expect(tid(page, 'catalog-category-markup')).toHaveCount(0);
    await expect(page.getByText('Default markup')).toHaveCount(0);
  });

  test('a custom edge profile is added, renamed and removed; the standard ones are fixed', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_catalog', 'view_projects'] as never);
    await signInAs(member.email);
    await page.goto('/settings/catalog');

    const rows = tid(page, 'edge-library-row');
    await expect(rows).toHaveCount(7);
    await expect(rows.first()).toContainText('Eased');
    await expect(rows.first()).toContainText('Standard');
    await expect(tid(page, 'edge-library-standard-name')).toHaveText('Eased');

    await tid(page, 'edge-library-add').click();
    await tid(page, 'edge-new-name').fill('Hendricks island');
    await tid(page, 'edge-new-thickness').fill('1 1/4"');
    await tid(page, 'edge-new-radius').fill('abc');
    await tid(page, 'edge-new-save').click();
    await expect(tid(page, 'edge-library-error')).toHaveText('Use 12\'6", 12\' 6 1/2", 150" or 12.5\'');
    await tid(page, 'edge-new-radius').fill('5/8');
    await tid(page, 'edge-new-save').click();
    await expect(rows).toHaveCount(8);
    const added = rows.last();
    await expect(added).toContainText('Hendricks island');
    await expect(added).toContainText('Custom');
    await expect(added).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'edge-thickness')).toHaveValue('1 1/4"');
    await expect(tid(page, 'edge-radius')).toHaveValue('5/8"');

    // Edit offered edges reads the same library.
    const lib = await harnessSql()<{ name: string; thickness: string }[]>`
      select name, thickness::text from public.edge_profile where tenant_id = ${tenant}::uuid and key like 'custom\\_%'`;
    expect(lib).toEqual([{ name: 'Hendricks island', thickness: '1.250' }]);

    await tid(page, 'edge-name').fill('Island bullnose');
    await tid(page, 'edge-save').click();
    await expect(added).toContainText('Island bullnose');
    await tid(page, 'edge-remove').click();
    await expect(rows).toHaveCount(7);
  });
});
