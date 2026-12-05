// EZD-1604 (AC-EZD-1604-1 "A blocked page falls back to pasted text and fills fields"; AC-EZD-1604-2 "A pasted
// screenshot fills fields from the stub"; S09 Controls "Mode toggle: Paste text", "Mode toggle: Screenshot", "Chip:
// Paste text ... keeps the URL as source"; Decision 2 "Screenshot accepts a file upload or a clipboard paste";
// vault/build/assumptions/EZD-1604.md Settled "Numbers for the ACs": the fixture server answers 403 for the blocked
// page; the read_text and read_screenshot stub recordings hold the expected fields), desktop. Claude answers with the
// built-in stub reply (server/ai/test-harness/recordings/product-page.ts PRODUCT_PAGE_REPLY), so no live site or model
// is called (CLAUDE.md rule 5). Expected values from that recording: all eight rows read ("8 fields filled"); Name
// "Pull-down kitchen faucet, 1 handle", Brand Larkspur, Model 7594-MB, W x D x H "2 1/4 × 9 3/4 × 17 1/2" (amber,
// check), Finish Matte black, Price $289.00 (See company costs), Lead time "Ships in 2–4 days" (red, guess), Category
// "Plumbing fixtures › Faucets". The drawer opens inside a project on /dev/catalog?view=drawer&project=<id>.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import type { Locator, Page } from '@playwright/test';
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

const tid = (page: Page, id: string): Locator => page.getByTestId(id);

const BLOCKED_PATH = '/kitchen/faucets/pull-down-kitchen-faucet-7594-mb';
// What a user copies from the product page (the recorded page's words).
const PAGE_TEXT = [
  'Ships in 2-4 days',
  'Pull-down kitchen faucet, 1 handle',
  'Larkspur · Model 7594-MB · Matte black',
  '$289.00',
  'Brand Larkspur',
  'Spout reach 9 3/4 in',
  'Base width 2 1/4 in',
  'Overall height 17 1/2 in',
].join('\n');

let server: http.Server;
let base = '';

async function expectStubFields(page: Page): Promise<void> {
  await expect(tid(page, 'add-product-status')).toHaveAttribute('data-state', 'done', { timeout: 30000 });
  await expect(tid(page, 'add-product-filled')).toHaveText('8 fields filled');
  // EZD-1605: each value is an input (S09 "editable inline").
  const value = (row: string) => tid(page, `add-product-value-${row}`);
  await expect(value('name')).toHaveValue('Pull-down kitchen faucet, 1 handle');
  await expect(value('brand')).toHaveValue('Larkspur');
  await expect(value('model')).toHaveValue('7594-MB');
  await expect(value('size')).toHaveValue('2 1/4 × 9 3/4 × 17 1/2');
  await expect(value('finish')).toHaveValue('Matte black');
  await expect(value('price')).toHaveValue('$289.00');
  await expect(value('leadTime')).toHaveValue('Ships in 2–4 days');
  await expect(value('category').locator('option:checked')).toHaveText('Plumbing fixtures');
  await expect(value('subcategory').locator('option:checked')).toHaveText('Faucets');
  await expect(tid(page, 'add-product-dot-size')).toHaveAttribute('data-level', 'check');
  await expect(tid(page, 'add-product-dot-leadTime')).toHaveAttribute('data-level', 'guess');
  await expect(tid(page, 'add-product-dot-name')).toHaveAttribute('data-level', 'high');
}

async function openCard(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_catalog', 'see_company_costs']);
  await signInAs(member.email);
  await page.goto(`/dev/catalog?view=drawer&project=${project}`);
  await expect(tid(page, 'catalog-drawer')).toBeVisible();
  await tid(page, 'catalog-drawer-add-product').click();
  await expect(tid(page, 'add-product-card')).toBeVisible();
  return { tenant };
}

const readsOf = async (tenant: string) =>
  harnessSql()<{ mode: string; source_url: string | null }[]>`
    select mode, source_url from public.catalog_read where tenant_id = ${tenant}::uuid`;

test.describe('EZD-1604 Add product: paste text and screenshot', () => {
  test.beforeAll(async () => {
    server = http.createServer((req, res) => {
      // Every page is blocked, as a large retail site that refuses readers (S09 Validation).
      res.writeHead(req.url === BLOCKED_PATH ? 403 : 404, { 'content-type': 'text/html' });
      res.end('<h1>Access Denied</h1>');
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

  test('AC-EZD-1604-1: a blocked page falls back to pasted text and fills fields', async ({ page, signInAs }) => {
    const { tenant } = await openCard(page, signInAs);
    const link = `${base}${BLOCKED_PATH}`;
    await tid(page, 'add-product-url').fill(link);
    await tid(page, 'add-product-url').press('Enter');

    // The page answers 403: the error and the fallback chips.
    await expect(tid(page, 'add-product-status')).toHaveAttribute('data-state', 'failed', { timeout: 30000 });
    await expect(tid(page, 'add-product-error')).toHaveText("Couldn't read this page.");
    await expect(tid(page, 'add-product-fallback')).toContainText("Page didn't read right?");

    // Paste text switches mode and keeps the link as source.
    await tid(page, 'add-product-fallback-text').click();
    await expect(tid(page, 'add-product-mode-text')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'add-product-source')).toHaveText(`Source: ${link}`);
    await expect(tid(page, 'add-product-read-text')).toBeDisabled();
    await tid(page, 'add-product-text').fill(PAGE_TEXT);
    await tid(page, 'add-product-read-text').click();

    await expectStubFields(page);
    await expect.poll(() => readsOf(tenant)).toEqual([{ mode: 'text', source_url: link }]);
  });

  test('AC-EZD-1604-2: a pasted screenshot fills fields from the stub', async ({ page, signInAs }) => {
    const { tenant } = await openCard(page, signInAs);
    await tid(page, 'add-product-mode-screenshot').click();
    await expect(tid(page, 'add-product-mode-screenshot')).toHaveAttribute('aria-pressed', 'true');
    const target = tid(page, 'add-product-screenshot-target');
    await expect(target).toBeVisible();

    const png = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#f4f4f4' } })
      .png()
      .toBuffer();
    await target.focus();
    // A clipboard paste of an image onto the focused target.
    await target.evaluate((el, bytes) => {
      const file = new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' });
      const data = new DataTransfer();
      data.items.add(file);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, [...png]);

    await expectStubFields(page);
    // No link was read: the source stays empty.
    await expect.poll(() => readsOf(tenant)).toEqual([{ mode: 'screenshot', source_url: null }]);
  });

  test('Upload screenshot after a blocked page reads a chosen file and keeps the link', async ({ page, signInAs }) => {
    const { tenant } = await openCard(page, signInAs);
    const link = `${base}${BLOCKED_PATH}`;
    await tid(page, 'add-product-url').fill(link);
    await tid(page, 'add-product-url').press('Enter');
    await expect(tid(page, 'add-product-status')).toHaveAttribute('data-state', 'failed', { timeout: 30000 });

    const jpeg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#dddddd' } })
      .jpeg()
      .toBuffer();
    const chooser = page.waitForEvent('filechooser');
    await tid(page, 'add-product-fallback-screenshot').click();
    await (await chooser).setFiles({ name: 'faucet.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(tid(page, 'add-product-mode-screenshot')).toHaveAttribute('aria-pressed', 'true');

    await expectStubFields(page);
    await expect.poll(() => readsOf(tenant)).toEqual([{ mode: 'screenshot', source_url: link }]);
  });
});
