// EZD-2240 (AC-EZD-2240-1 "Settings has a "Render worker" section ... that issues the connect token, shows the worker's
// status, last heartbeat and GPU label, and revokes it"; AC-EZD-2240-2 "With them on, the worker card is shown in one
// place only"; AC-EZD-2240-4 "a member without the permission ... can neither see nor issue nor revoke a token").
// Untagged, so desktop only. The test web server runs with AI client renders on (app/playwright.config.ts); the
// switch-off case is proved in vitest (app/src/app/(office)/settings/render-worker/page.test.tsx). The worker routes
// are called as the worker program calls them (JSON, Authorization: Bearer <key>), from a context with no session.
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
import { appOriginHeaders } from '../test-harness/e2e/same-origin';

const tid = (page: import('@playwright/test').Page, id: string) => page.getByTestId(id);

async function member(keys: string[]) {
  const tenant = await createTenant();
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, keys as never);
  return { tenant, email: m.email };
}

test.describe('EZD-2240 Settings > Render worker', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2240-1 connect, see the heartbeat and GPU label, then revoke', async ({
    page,
    signInAs,
    playwright,
    baseURL,
  }) => {
    const c = await member(['view_projects', 'settings_render_models']);
    await signInAs(c.email);
    await page.goto('/settings/render-worker');
    await expect(page.locator('main[data-settings-page="render_worker"] h1')).toHaveText(
      'Render worker',
    );
    await expect(page.locator('[data-settings-nav="render_worker"]')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(tid(page, 'render-worker-status')).toHaveAttribute('data-status', 'not_connected');
    await expect(tid(page, 'render-worker-revoke')).toHaveCount(0);

    // Connect worker issues the one-time token, shown here once.
    await tid(page, 'render-worker-connect').click();
    const tokenBox = page.locator('#render-worker-token-text');
    await expect(tokenBox).toBeVisible();
    const token = await tokenBox.inputValue();
    expect(token.length).toBeGreaterThan(20);

    // The worker trades it for its key and sends a heartbeat with its GPU label.
    const worker = await playwright.request.newContext({ baseURL });
    try {
      const ex = await worker.post('/api/worker/exchange', { data: { token, name: 'Office Mac' } });
      expect(ex.status()).toBe(200);
      const { key } = (await ex.json()) as { key: string };
      const beat = () =>
        worker.post('/api/worker/heartbeat', {
          headers: { authorization: `Bearer ${key}` },
          data: {
            gpuLabel: 'Apple M4 Max',
            runner: 'stub',
            tiers: ['standard'],
            workerVersion: '1.0',
          },
        });
      expect((await beat()).status()).toBe(200);

      await page.reload();
      // Connected (or "Connected · stub runner" where a stub may not take production renders).
      await expect(tid(page, 'render-worker-status')).toHaveAttribute('data-status', /^connected/);
      await expect(tid(page, 'render-worker-row')).toContainText('Office Mac');
      await expect(tid(page, 'render-worker-row')).toContainText('Apple M4 Max');
      await expect(tid(page, 'render-worker-heartbeat')).toHaveText('just now');

      // Revoke asks first; Cancel keeps the worker.
      await tid(page, 'render-worker-revoke').click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toContainText('Revoke this worker?');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      expect((await beat()).status()).toBe(200);

      await tid(page, 'render-worker-revoke').click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke' }).click();
      await expect(tid(page, 'render-worker-status')).toHaveAttribute(
        'data-status',
        'not_connected',
      );
      await expect(tid(page, 'render-worker-revoke')).toHaveCount(0);
      // The revoked key gets 401.
      expect((await beat()).status()).toBe(401);
      const live = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.render_worker where tenant_id = ${c.tenant}::uuid and revoked_at is null`;
      expect(live[0]!.n).toBe(0);
    } finally {
      await worker.dispose();
    }
  });

  test('AC-EZD-2240-2 with AI client renders on, the card is on Render worker only, not on Render models', async ({
    page,
    signInAs,
  }) => {
    const c = await member(['view_projects', 'settings_render_models']);
    await signInAs(c.email);
    await page.goto('/settings/render-models');
    await expect(tid(page, 'render-models-form')).toBeVisible();
    await expect(tid(page, 'render-worker-card')).toHaveCount(0);
    await page.locator('[data-settings-nav="render_worker"]').click();
    await expect(tid(page, 'render-worker-card')).toHaveCount(1);
  });

  test('AC-EZD-2240-4 a member without the permission can neither see, issue nor revoke a token', async ({
    page,
    signInAs,
  }) => {
    const c = await member(['view_projects', 'see_company_costs', 'settings_company']);
    await signInAs(c.email);
    const res = await page.goto('/settings/render-worker');
    expect(res?.status()).toBe(200);
    await expect(tid(page, 'no-access')).toBeVisible();
    await expect(tid(page, 'render-worker-card')).toHaveCount(0);
    await expect(page.locator('[data-settings-nav="render_worker"]')).toHaveCount(0);
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      const r = await page.request.fetch('/api/settings/render-models/worker', {
        method,
        headers: appOriginHeaders(),
      });
      expect(r.status(), method).toBe(403);
    }
    const tokens = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render_worker_token where tenant_id = ${c.tenant}::uuid`;
    expect(tokens[0]!.n).toBe(0);
  });
});
