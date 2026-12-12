// EZD-237 B2 (vault/plans/EZD-237.md section 4 T26; AC-EZD-237-2): the Run button is at least 44 px on the iPad
// (11 Accessibility).
// EZD-2088: B1 (Run benchmark plays in the card and writes one benchmark_run row) is in perf-benchmark-run.spec.ts,
// where the perf project runs it alone with one worker.
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  expectTouchTargets,
  setPermissions,
  test,
} from '../test-harness/e2e/test';

const tid = (page: Page, id: string) => page.getByTestId(id);

test.describe('EZD-237 benchmark run', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-237 B2 the Run button is a touch target @ipad', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'edit_model',
      'settings_system_status',
    ]);
    await signInAs(m.email);
    await page.goto('/settings/system-status');
    await expect(tid(page, 'benchmark-empty')).toBeVisible();
    await tid(page, 'benchmark-run').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    expect(await expectTouchTargets(page, tid(page, 'benchmark-card'))).toBe(1);
    await page.waitForLoadState('networkidle');
  });
});
