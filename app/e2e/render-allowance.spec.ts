// EZD-1117 (AC-EZD-1117-1 "Spending past the allowance refills it, notifies the owner, and Generate stays enabled.";
// board S15f refilled banner, "This period", Refill history; vault/build/assumptions/EZD-1117.md Settled worked example:
// balance $0.04, a $0.06 render -> $49.98). Untagged, so desktop only. The charge is the database's own
// (private.charge_render_allowance, called as the render trigger calls it at completion); the render job itself is
// covered by app/src/server/renders/allowance.db.test.ts. Each test makes its own tenant and members.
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

test.describe('EZD-1117 Render allowance', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1117-1: a charge past the allowance refills it, notifies the owner and shows on Render models', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, ['settings_render_models', 'see_company_costs']);
    await harnessSql()`
      update public.app_user set role_preset = 'owner', name = 'Josh Bishop' where id = ${owner.appUserId}::uuid`;
    await harnessSql()`
      insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd)
      values (${tenant}::uuid, 50.00, 0.04, 50.00)`;
    await harnessSql()`select private.charge_render_allowance(${tenant}::uuid, 0.06, gen_random_uuid())`;

    const [row] = await harnessSql()<{ balance: string }[]>`
      select balance_usd::text as balance from public.render_allowance where tenant_id = ${tenant}::uuid`;
    expect(row!.balance).toBe('49.98');
    const notes = await harnessSql()<{ link: string }[]>`
      select link from public.notification
      where user_id = ${owner.appUserId}::uuid and kind = 'render_allowance_refilled'`;
    expect(notes).toEqual([{ link: '/settings/render-models' }]);

    await signInAs(owner.email);
    await page.goto('/settings/render-models');
    const banner = tid(page, 'render-models-refilled');
    await expect(banner).toContainText('Allowance refilled');
    await expect(banner).toContainText(
      '+$50.00 added when the balance reached $0.00. Josh Bishop notified in app and by email.',
    );
    await expect(tid(page, 'render-models-allowance-use')).toContainText('$49.98 left');
    await expect(tid(page, 'render-models-refill-history')).toContainText('+$50.00');
    await expect(tid(page, 'render-models-fast-period')).toHaveText('0 · $0.00');

    // Closed, it stays closed for that refill.
    await tid(page, 'render-models-refilled-close').click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(tid(page, 'render-models-form')).toBeVisible();
    await expect(tid(page, 'render-models-refilled')).toHaveCount(0);
  });

  test('without See company costs no allowance figure is drawn', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_render_models']);
    await harnessSql()`
      insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd)
      values (${tenant}::uuid, 50.00, 0.04, 50.00)`;
    await harnessSql()`select private.charge_render_allowance(${tenant}::uuid, 0.06, gen_random_uuid())`;
    await signInAs(member.email);
    await page.goto('/settings/render-models');
    await expect(tid(page, 'render-models-form')).toBeVisible();
    await expect(tid(page, 'render-models-refilled')).toHaveCount(0);
    await expect(tid(page, 'render-models-refill-history')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('This period');
  });
});
