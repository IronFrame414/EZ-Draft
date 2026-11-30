// EZD-640 (AC-EZD-640-1 "A new tenant has the default set", AC-EZD-640-2 "An added load appears in the load calc
// picker"; Q-0181 "the user can add new ones and edit existing ones in Settings"; Q-0766; Q-0770). Untagged, so desktop
// only (1600 x 1000). The test makes its own company, seeds it as a new company is seeded (private.seed_common_loads)
// and never touches seeded rows of other companies. Expected values: the 16 rows of 09s (row 7 dishwasher 120 V, 10 A;
// row 14 EV charger, 32 A), and the Settings list the load calc picker reads (GET /api/settings/appliance-ratings).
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

test.describe('EZD-640 the common loads list in Settings > Catalog', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('a new company sees the seeded list; an edited value and an added load are saved and read back for the picker', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    await harnessSql()`select private.seed_common_loads(${tenant}::uuid)`;
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_catalog'] as never);
    await signInAs(member.email);
    await page.goto('/settings/catalog');

    const rows = page.getByTestId('appliance-rating-row');
    await expect(rows).toHaveCount(16);
    const dw = page.locator('[data-testid="appliance-rating-row"][data-type="dishwasher"]');
    await expect(dw.getByTestId('appliance-rating-name')).toHaveValue('Dishwasher');
    await expect(dw.getByTestId('appliance-rating-volts')).toHaveValue('120');
    await expect(dw.getByTestId('appliance-rating-amps')).toHaveValue('10');
    const ev = page.locator('[data-testid="appliance-rating-row"][data-type="ev_charger_32"]');
    await expect(ev.getByTestId('appliance-rating-name')).toHaveValue('EV charger, 32 A');
    await expect(ev.getByTestId('appliance-rating-amps')).toHaveValue('32');

    // Edit one and add a load of the company's own.
    await dw.getByTestId('appliance-rating-amps').fill('12');
    await page.getByTestId('appliance-ratings-add').selectOption('custom');
    const custom = page.locator('[data-testid="appliance-rating-row"][data-type^="custom_"]');
    await expect(custom.getByTestId('appliance-rating-name')).toHaveValue('Other load');
    await custom.getByTestId('appliance-rating-name').fill('Hot tub');
    await custom.getByTestId('appliance-rating-volts').selectOption('240');
    await custom.getByTestId('appliance-rating-amps').fill('30');
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/settings/appliance-ratings') && r.request().method() === 'PUT',
    );
    await page.getByTestId('appliance-ratings-save').click();
    expect((await saved).status()).toBe(200);
    await expect(page.getByTestId('appliance-ratings-save')).toBeDisabled();

    // What the load calc picker reads: the list with the added load and the edited value.
    const res = await page.request.get('/api/settings/appliance-ratings');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      rows: { applianceType: string; name: string; volts: number; amps: number }[];
    };
    expect(body.rows).toHaveLength(17);
    expect(body.rows.find((r) => r.applianceType === 'dishwasher')).toEqual({
      applianceType: 'dishwasher',
      name: 'Dishwasher',
      volts: 120,
      amps: 12,
    });
    expect(body.rows.find((r) => r.applianceType.startsWith('custom_'))).toEqual({
      applianceType: expect.stringMatching(/^custom_[a-z0-9]{10}$/),
      name: 'Hot tub',
      volts: 240,
      amps: 30,
    });
  });
});
