// EZD-1607 (AC-EZD-1607-1 "Starring an item lists it under Standard spec"; S09 Controls "Product card | Click: opens item
// detail/edit", "Collection row: Standard spec | Flagged with a star toggle on the item detail (Edit catalog; Decision
// 11)"; Decision 8; vault/build/assumptions/EZD-1607.md Settled rows), desktop, on /dev/catalog?view=drawer. A fresh
// company with two plumbing fixtures (a faucet and a sink) and nothing starred. Expected values: Standard spec 0, then 1
// after the star; the faucet is the one card under Standard spec; after Delete, Plumbing fixtures counts 1. The Delete
// question is the Settled wording.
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

test.describe('EZD-1607 item detail', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function company(): Promise<string> {
    const tenant = await createTenant();
    await harnessSql()`insert into public.catalog_item (tenant_id, category, subcategory, name, brand, finish)
      values (${tenant}::uuid, 'plumbing_fixtures', 'faucet', 'Pull-down faucet', 'Shop', 'Matte black'),
             (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink', null, 'Stainless')`;
    return tenant;
  }

  test('AC-EZD-1607-1: starring an item lists it under Standard spec; edits save; Delete asks, then hides it', async ({
    page,
    signInAs,
  }) => {
    const tenant = await company();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_catalog']);
    await signInAs(member.email);
    await page.goto('/dev/catalog?view=drawer');

    const standard = page.getByTestId('catalog-drawer-collection-standard');
    await expect(standard).toContainText('0');
    await page.getByTestId('catalog-drawer-category-plumbing_fixtures').click();
    await page.getByTestId('catalog-drawer-card').filter({ hasText: 'Pull-down faucet' }).click();
    const card = page.getByTestId('item-detail-card');
    await expect(page.getByTestId('item-detail-name')).toHaveText('Pull-down faucet');
    await expect(page.getByTestId('add-product-value-finish')).toHaveValue('Matte black');

    const star = page.getByTestId('item-detail-star');
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await expect(standard).toContainText('1');
    await standard.click();
    const cards = page.getByTestId('catalog-drawer-card');
    await expect(cards).toHaveCount(1);
    await expect(cards.locator('span[title]')).toHaveText(['Pull-down faucet']);

    // Saved for the company: a fresh read lists it under Standard spec too.
    await page.reload();
    await page.getByTestId('catalog-drawer-collection-standard').click();
    await expect(page.getByTestId('catalog-drawer-card').locator('span[title]')).toHaveText(['Pull-down faucet']);

    // An edit: Save changes waits for a change, then saves it.
    await page.getByTestId('catalog-drawer-card').first().click();
    const save = page.getByTestId('item-detail-save');
    await expect(save).toBeDisabled();
    await page.getByTestId('add-product-value-finish').fill('Brushed nickel');
    await save.click();
    await expect(save).toBeDisabled();
    await expect(page.getByTestId('add-product-value-finish')).toHaveValue('Brushed nickel');
    await expect
      .poll(async () => {
        const [row] = await harnessSql()<{ finish: string }[]>`select finish from public.catalog_item
          where tenant_id = ${tenant}::uuid and name = 'Pull-down faucet'`;
        return row?.finish;
      })
      .toBe('Brushed nickel');

    // Delete asks first; Cancel keeps it, Delete hides it.
    await page.getByTestId('catalog-drawer-category-plumbing_fixtures').click();
    await page.getByTestId('catalog-drawer-card').filter({ hasText: 'Undermount sink' }).click();
    await expect(page.getByTestId('item-detail-name')).toHaveText('Undermount sink');
    await page.getByTestId('item-detail-delete').click();
    await expect(page.getByTestId('item-detail-delete-confirm')).toHaveText(
      'Delete Undermount sink from the catalog? Items already placed keep their size.',
    );
    await page.getByTestId('item-detail-delete-cancel').click();
    await expect(page.getByTestId('item-detail-delete-confirm')).toHaveCount(0);
    await page.getByTestId('item-detail-delete').click();
    await page.getByTestId('item-detail-delete-yes').click();
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId('catalog-drawer-category-plumbing_fixtures')).toContainText('1');
    await expect(page.getByTestId('catalog-drawer-card').filter({ hasText: 'Undermount sink' })).toHaveCount(0);
  });

  test('without Edit catalog the item detail is read-only', async ({ page, signInAs }) => {
    const tenant = await company();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects']);
    await signInAs(member.email);
    await page.goto('/dev/catalog?view=drawer');
    await page.getByTestId('catalog-drawer-category-plumbing_fixtures').click();
    await page.getByTestId('catalog-drawer-card').filter({ hasText: 'Pull-down faucet' }).click();
    await expect(page.getByTestId('item-detail-name')).toHaveText('Pull-down faucet');
    await expect(page.getByTestId('item-detail-star')).toBeDisabled();
    await expect(page.getByTestId('add-product-value-finish')).toBeDisabled();
    await expect(page.getByTestId('item-detail-footer')).toHaveCount(0);
    await page.getByTestId('item-detail-close').click();
    await expect(page.getByTestId('item-detail-card')).toHaveCount(0);
  });
});
