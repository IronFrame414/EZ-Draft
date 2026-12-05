// EZD-1605 (AC-EZD-1605-1 "Add to catalog stays disabled until each amber and red field is confirmed"; S09 Decision 3
// "Amber and red fields each need a tap (or an edit) before Add to catalog and Add and place enable"; Permissions "sell
// and markup only with See sell prices"; vault/build/assumptions/EZD-1605.md Settled rows), desktop. The recorded
// product page (server/ai/test-harness/recordings/product-page.ts) is served on 127.0.0.1 as in the EZD-1603 spec;
// Claude answers with the stub reply (CLAUDE.md rule 5). Expected values from that recording: W × D × H amber, Lead
// time red, the other six green; cost $289.00. Sell from S09 Decision 4: 289.00 at 35% markup = $390.15.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Locator, Page } from '@playwright/test';
import type { PermissionKey } from '../src/lib/permissions/catalog';
import { PRODUCT_PAGE_HTML, PRODUCT_PAGE_PATH } from '../src/server/ai/test-harness/recordings/product-page';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';

const tid = (page: Page, id: string): Locator => page.getByTestId(id);

let server: http.Server;
let base = '';

async function readRecordedPage(
  page: Page,
  signInAs: (email: string) => Promise<unknown>,
  permissions: readonly PermissionKey[],
): Promise<void> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, permissions);
  await signInAs(member.email);
  await page.goto(`/dev/catalog?view=drawer&project=${project}`);
  await tid(page, 'catalog-drawer-add-product').click();
  await tid(page, 'add-product-url').fill(`${base}${PRODUCT_PAGE_PATH}`);
  await tid(page, 'add-product-url').press('Enter');
  await expect(tid(page, 'add-product-status')).toHaveAttribute('data-state', 'done', { timeout: 30000 });
}

test.describe('EZD-1605 Field confirmation', () => {
  test.beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === PRODUCT_PAGE_PATH) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(PRODUCT_PAGE_HTML);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    try {
      await new Promise<void>((done) => server.close(() => done()));
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-1605 done when: Add to catalog stays disabled until each amber and red field is confirmed', async ({
    page,
    signInAs,
  }) => {
    await readRecordedPage(page, signInAs, ['view_projects', 'edit_catalog', 'see_company_costs', 'see_sell_prices']);
    const add = tid(page, 'add-product-add');
    await expect(add).toHaveText('Add to catalog');
    await expect(add).toBeDisabled();
    await expect(tid(page, 'add-product-add-place')).toBeDisabled();
    await expect(tid(page, 'add-product-note')).toHaveText('Confirm 2 fields to add. Tap the dot or edit the field.');

    // A tap on the amber dot confirms W × D × H; the red Lead time still holds Add.
    await tid(page, 'add-product-dot-size').click();
    await expect(tid(page, 'add-product-dot-size')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'add-product-row-size')).toHaveAttribute('data-confirmed', 'true');
    await expect(add).toBeDisabled();
    await expect(tid(page, 'add-product-note')).toHaveText('Confirm 1 field to add. Tap the dot or edit the field.');

    // An edit confirms the red Lead time.
    await tid(page, 'add-product-value-leadTime').fill('Ships in 1–2 weeks');
    await expect(tid(page, 'add-product-row-leadTime')).toHaveAttribute('data-confirmed', 'true');
    await expect(add).toBeEnabled();
    await expect(tid(page, 'add-product-note')).toHaveCount(0);

    // A W × D × H that is not three lengths holds Add again.
    await tid(page, 'add-product-value-size').fill('2 1/4 × 9');
    await expect(tid(page, 'add-product-problem-size')).toBeVisible();
    await expect(add).toBeDisabled();
    await tid(page, 'add-product-value-size').fill('2 1/4 × 9 3/4 × 17 1/2');
    await expect(add).toBeEnabled();

    // Sell = cost × (1 + markup).
    await expect(tid(page, 'add-product-sell')).toHaveText('—');
    await tid(page, 'add-product-input-markup').fill('35');
    await expect(tid(page, 'add-product-sell')).toHaveText('$390.15');

    // The appliance rows come with a fixture-kind sub-category.
    await expect(tid(page, 'add-product-extra-volts')).toHaveCount(0);
    await tid(page, 'add-product-value-subcategory').selectOption('disposal');
    await expect(tid(page, 'add-product-extra-volts')).toBeVisible();
    await expect(tid(page, 'add-product-extra-drain')).toBeVisible();
  });

  test('EZD-1605 without the money switches: no Price, Sell price or Markup row; Add still waits for the dots', async ({
    page,
    signInAs,
  }) => {
    await readRecordedPage(page, signInAs, ['view_projects', 'edit_catalog']);
    await expect(tid(page, 'add-product-row-price')).toHaveCount(0);
    await expect(tid(page, 'add-product-extra-sell')).toHaveCount(0);
    await expect(tid(page, 'add-product-extra-markup')).toHaveCount(0);
    await expect(tid(page, 'add-product-add')).toBeDisabled();
    await tid(page, 'add-product-dot-size').click();
    await tid(page, 'add-product-dot-leadTime').click();
    await expect(tid(page, 'add-product-add')).toBeEnabled();
  });
});
