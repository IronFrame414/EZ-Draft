// EZD-3109 (AC-EZD-3109-4; vault/build/assumptions/EZD-3109.md): on Settings > Defaults the Header table row reads Not
// set, Edit opens the table, rows are added and typed, a row with no size and widths not rising are refused with their
// messages (Save stays off), rows in rising width save and read back after a reload. Untagged, so desktop only. The
// test makes its own tenant and member and never touches seeded rows.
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
const rowError = (page: Page) =>
  page.locator('[data-testid="defaults-row-error"][data-key="header_table"]');

async function stored(tenant: string): Promise<Record<string, unknown>> {
  return (await harnessSql()`select defaults from public.tenant where id = ${tenant}::uuid`)[0]
    .defaults as Record<string, unknown>;
}

test.describe('EZD-3109 Settings > Defaults header table', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3109-4: edit, refuse no size and falling widths, save in rising width, reload', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_defaults'] as never);
    await signInAs(member.email);
    await page.goto('/settings/defaults');

    await expect(tid(page, 'defaults-value-header_table')).toHaveText('Not set');
    await tid(page, 'defaults-edit-header_table').click();
    await expect(tid(page, 'header-table-empty')).toBeVisible();
    await tid(page, 'header-table-add').click();
    await tid(page, 'header-table-width-0').fill('36');
    await expect(rowError(page)).toHaveText('Enter a header size for each row');
    await expect(tid(page, 'defaults-save')).toBeDisabled();
    await tid(page, 'header-table-size-0').fill('2-2x6');
    await tid(page, 'header-table-add').click();
    await tid(page, 'header-table-width-1').fill('30');
    await tid(page, 'header-table-size-1').fill('2-2x10');
    await expect(rowError(page)).toHaveText('Each row must be wider than the row above');
    await expect(tid(page, 'defaults-save')).toBeDisabled();
    await tid(page, 'header-table-width-1').fill('72');
    await expect(rowError(page)).toHaveCount(0);
    await tid(page, 'defaults-save').click();
    await expect(tid(page, 'defaults-unsaved')).toBeHidden();
    expect(await stored(tenant)).toEqual({
      header_table: [
        { width: 36, size: '2-2x6' },
        { width: 72, size: '2-2x10' },
      ],
    });

    await page.reload();
    await expect(tid(page, 'defaults-value-header_table')).toHaveText('2 rows');
    await tid(page, 'defaults-edit-header_table').click();
    await expect(tid(page, 'header-table-width-1')).toHaveValue(`6' 0"`);
    await expect(tid(page, 'header-table-size-1')).toHaveValue('2-2x10');
  });
});
