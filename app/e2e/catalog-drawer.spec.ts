// EZD-1601 (AC-EZD-1601-1 "Search filters within the active category"; S09 Controls; board S09Catalog), desktop.
// A fresh company, seeded with the generic line (145 cabinets since EZD-3031, ten of them "Sink base" SB9 … SB36), gets four
// plumbing fixtures: two sinks (one with a 7-day lead time), a faucet and a disposal. One member holding View
// projects opens the drawer on /dev/catalog?view=drawer. Expected values: Plumbing fixtures 4, Cabinets 145; "sink"
// finds the 2 sinks under Plumbing fixtures, the 10 sink bases under Cabinets and nothing under Tile; the company
// has 1 member with View projects ("shared with 1 user"); 149 products, 0 placed.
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

test.describe('EZD-1601 catalog drawer', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-1601 done when: search filters within the active category', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    await harnessSql()`select private.seed_catalog_generic_line(${tenant}::uuid)`;
    await harnessSql()`insert into public.catalog_item
      (tenant_id, category, subcategory, name, brand, finish, lead_time_days)
      values (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink', 'Kraus', 'stainless', 7),
             (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Prep sink, bar', null, null, null),
             (${tenant}::uuid, 'plumbing_fixtures', 'faucet', 'Pull-down faucet', null, 'matte black', 21),
             (${tenant}::uuid, 'plumbing_fixtures', 'disposal', 'Disposal, 3/4 hp', null, null, null)`;
    const [company] = await harnessSql()<{ name: string }[]>`select name from public.tenant
      where id = ${tenant}::uuid`;
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects']);
    await signInAs(member.email);
    await page.goto('/dev/catalog?view=drawer');

    const drawer = page.getByTestId('catalog-drawer');
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('catalog-drawer-library')).toHaveText(
      `${company!.name} library · shared with 1 user`,
    );
    await expect(page.getByTestId('catalog-status-products')).toHaveText('Catalog 149 products');
    await expect(page.getByTestId('catalog-status-placed')).toHaveText('In project 0 placed');

    const plumbing = page.getByTestId('catalog-drawer-category-plumbing_fixtures');
    await expect(plumbing).toContainText('4');
    await expect(page.getByTestId('catalog-drawer-category-cabinets')).toContainText('145');
    await plumbing.click();
    await expect(plumbing).toHaveAttribute('aria-pressed', 'true');
    const cards = page.getByTestId('catalog-drawer-card');
    await expect(cards).toHaveCount(4);
    await expect(page.getByTestId('catalog-drawer-results')).toHaveText('4 results');

    const search = page.getByTestId('catalog-drawer-search');
    await search.fill('sink');
    await expect(cards).toHaveCount(2);
    await expect(cards.locator('span[title]')).toHaveText(['Prep sink, bar', 'Undermount sink']);
    await expect(page.getByTestId('catalog-drawer-results')).toHaveText('2 results');
    await expect(page.getByTestId('catalog-drawer-shown')).toHaveText(
      'Plumbing fixtures · 2 of 4 shown',
    );

    // The same search, within Cabinets: only the sink bases.
    await page.getByTestId('catalog-drawer-category-cabinets').click();
    await expect(search).toHaveValue('sink');
    await expect(cards).toHaveCount(10);
    await expect(cards.locator('span[title]')).toHaveText(Array(10).fill('Sink base'));
    await expect(page.getByTestId('catalog-drawer-shown')).toHaveText('Cabinets · 10 of 145 shown');

    await page.getByTestId('catalog-drawer-category-tile').click();
    await expect(cards).toHaveCount(0);
    await expect(page.getByTestId('catalog-drawer-results')).toHaveText('0 results');

    // Chips combine with the search: Lead time under 2 wk keeps the 7-day sink.
    await plumbing.click();
    await expect(page.getByTestId('catalog-drawer-chip-faucet')).toBeVisible();
    await page.getByTestId('catalog-drawer-chip-lead-time').click();
    await expect(cards.locator('span[title]')).toHaveText(['Undermount sink']);
    await expect(page.getByTestId('catalog-drawer-results')).toHaveText('1 result');
    await page.getByTestId('catalog-drawer-chip-all').click();
    await search.fill('');
    await page.getByTestId('catalog-drawer-chip-faucet').click();
    await expect(cards.locator('span[title]')).toHaveText(['Pull-down faucet']);

    // Esc closes the drawer.
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
  });
});
