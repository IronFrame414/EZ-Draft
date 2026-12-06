// EZD-1608 (AC-EZD-1608-1 "The snapshot changes only after the user accepts the change"; S09 Controls "Refresh prices |
// Item detail and 'In this project' collection | ... shows a change list (price change, discontinued) before anything
// updates. User accepts or rejects each change", "Price snapshot indicator"; vault/build/assumptions/EZD-1608.md Settled
// rows), desktop, on /dev/catalog?view=drawer&project=<id>. A fresh company with one faucet (cost $200.00 at markup 35 %,
// sell $270.00) snapshotted to the project, and a finished price check that read $289.00, pending (written as the check
// job writes it; the job itself is proven in server/catalog/price-snapshot.db.test.ts). Expected values: the change
// reads Cost $200.00 → $289.00 and Sell $270.00 → $390.15 (Decision 4); the snapshot line stays $270.00 until Accept,
// then reads $390.15, and the stored snapshot follows.
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';

test.describe('EZD-1608 price snapshots and refresh', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function snapshotMoney(project: string) {
    const [row] = await harnessSql()<{ unit_cost: string; sell_price: string }[]>`
      select unit_cost::text, sell_price::text from public.project_price_snapshot where project_id = ${project}::uuid`;
    return row;
  }

  test('AC-EZD-1608-1: the change waits in the list; the snapshot changes only after Accept', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const [project] = await createProjects(tenant, 1);
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, [
      'view_projects',
      'edit_catalog',
      'see_company_costs',
      'see_sell_prices',
    ]);
    const [item] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, subcategory, name, brand, finish, unit_cost, markup_pct,
        sell_price, source_url)
      values (${tenant}::uuid, 'plumbing_fixtures', 'faucet', 'Pull-down faucet', 'Shop', 'Matte black', 200, 35, 270,
        'https://shop.example.com/p')
      returning id`;
    await harnessSql()`
      insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
      values (${tenant}::uuid, ${project!}::uuid, ${item!.id}::uuid, 200, 270)`;
    const [job] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
      values (${tenant}::uuid, ${project!}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${member.appUserId}::uuid)
      returning id`;
    await harnessSql()`
      insert into public.catalog_price_check (tenant_id, project_id, catalog_item_id, job_id, read_unit_cost)
      values (${tenant}::uuid, ${project!}::uuid, ${item!.id}::uuid, ${job!.id}::uuid, 289)`;

    await signInAs(member.email);
    await page.goto(`/dev/catalog?view=drawer&project=${project!}`);

    // In this project: the snapshotted faucet, Refresh all and the change list of every pending result.
    const inProject = page.getByTestId('catalog-drawer-collection-in_project');
    await expect(inProject).toContainText('1');
    await inProject.click();
    await expect(page.getByTestId('refresh-prices-all')).toBeEnabled();
    const drawerCheck = page.getByTestId('catalog-drawer').getByTestId('price-check');
    await expect(drawerCheck).toContainText('Price changed');
    await expect(drawerCheck).toContainText('Cost $200.00 → $289.00');
    await expect(drawerCheck).toContainText('Sell $270.00 → $390.15');
    const faucet = page.getByTestId('catalog-drawer-card').filter({ hasText: 'Pull-down faucet' });
    await expect(faucet.getByTestId('catalog-drawer-snapshot')).toContainText('Project price $270.00');

    // The item detail: the snapshot line is unchanged while the change waits.
    await faucet.click();
    const detail = page.getByTestId('item-detail-card');
    await expect(detail.getByTestId('price-snapshot-line')).toContainText('Project price $270.00');
    await expect(detail.getByTestId('refresh-prices-item')).toBeEnabled();
    expect(await snapshotMoney(project!)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });

    await detail.getByTestId('price-check-accept').click();
    await expect(detail.getByTestId('price-snapshot-line')).toContainText('Project price $390.15');
    await expect(page.getByTestId('price-check')).toHaveCount(0);
    await expect(faucet.getByTestId('catalog-drawer-snapshot')).toContainText('Project price $390.15');
    expect(await snapshotMoney(project!)).toEqual({ unit_cost: '289.00', sell_price: '390.15' });
  });
});
