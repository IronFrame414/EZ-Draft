// EZD-1603 (AC-EZD-1603-1 "A recorded product page served by the fixture server fills the fields with confidence
// dots"; S09 Controls "Add product", "Product page URL", "Image found on page", "Confidence dot", "Pending product
// card"; board S09Catalog), desktop. A fixture server on 127.0.0.1 serves the recorded product page and its og:image
// (server/ai/test-harness/recordings/product-page.ts); the app server reaches it through the test loopback allowance
// (AI_MODE=stub, never production) and Claude answers with the built-in stub reply, so no live site or model is
// called (CLAUDE.md rule 5). Expected values from that recording: all eight rows filled ("8 fields filled"); W x D x H
// "2 1/4 × 9 3/4 × 17 1/2" amber (check: "Depth read as spout reach"), Lead time red (guess: "From banner, not spec
// table"), the other six green; Price $289.00 for a member with See company costs. The drawer opens inside a project
// on /dev/catalog?view=drawer&project=<id> (EZD-1616 mounts it in the editor), as the read job carries the project.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import type { Locator, Page } from '@playwright/test';
import {
  PRODUCT_IMAGE_PATH,
  PRODUCT_PAGE_HTML,
  PRODUCT_PAGE_PATH,
} from '../src/server/ai/test-harness/recordings/product-page';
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

let server: http.Server;
let base = '';

test.describe('EZD-1603 Add product: link', () => {
  test.beforeAll(async () => {
    const png = await sharp({ create: { width: 480, height: 480, channels: 3, background: '#1f1f1f' } })
      .png()
      .toBuffer();
    server = http.createServer((req, res) => {
      if (req.url === PRODUCT_PAGE_PATH) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(PRODUCT_PAGE_HTML);
      } else if (req.url === PRODUCT_IMAGE_PATH) {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(png);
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

  test('EZD-1603 done when: the recorded product page fills the fields with confidence dots', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const [project] = await createProjects(tenant, 1);
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_catalog', 'see_company_costs']);
    await signInAs(member.email);
    await page.goto(`/dev/catalog?view=drawer&project=${project}`);
    await expect(tid(page, 'catalog-drawer')).toBeVisible();

    await tid(page, 'catalog-drawer-add-product').click();
    const card = tid(page, 'add-product-card');
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Add product' })).toBeVisible();
    await expect(tid(page, 'add-product-mode-link')).toHaveAttribute('aria-pressed', 'true');

    const link = `${base}${PRODUCT_PAGE_PATH}`;
    await tid(page, 'add-product-url').fill(link);
    await tid(page, 'add-product-url').press('Enter');
    await expect(tid(page, 'catalog-drawer-pending-title')).toHaveText('Reading 127.0.0.1 page');

    await expect(tid(page, 'add-product-status')).toHaveAttribute('data-state', 'done', { timeout: 30000 });
    await expect(tid(page, 'add-product-status')).toContainText('Reading page... done');
    await expect(tid(page, 'add-product-filled')).toHaveText('8 fields filled');
    await expect(tid(page, 'add-product-seconds')).toHaveText(/^\d+\.\d s$/);

    const value = (row: string) => tid(page, `add-product-value-${row}`);
    const dot = (row: string) => tid(page, `add-product-dot-${row}`);
    // EZD-1605: each value is an input (S09 "editable inline").
    await expect(value('name')).toHaveValue('Pull-down kitchen faucet, 1 handle');
    await expect(value('brand')).toHaveValue('Larkspur');
    await expect(value('model')).toHaveValue('7594-MB');
    await expect(value('size')).toHaveValue('2 1/4 × 9 3/4 × 17 1/2');
    await expect(value('finish')).toHaveValue('Matte black');
    await expect(value('price')).toHaveValue('$289.00');
    await expect(value('leadTime')).toHaveValue('Ships in 2–4 days');
    await expect(value('category').locator('option:checked')).toHaveText('Plumbing fixtures');
    await expect(value('subcategory').locator('option:checked')).toHaveText('Faucets');
    for (const row of ['name', 'brand', 'model', 'finish', 'price', 'category']) {
      await expect(dot(row)).toHaveAttribute('data-level', 'high');
    }
    await expect(dot('size')).toHaveAttribute('data-level', 'check');
    await expect(dot('size')).toHaveAttribute('title', 'Check: Depth read as spout reach');
    await expect(dot('leadTime')).toHaveAttribute('data-level', 'guess');
    await expect(dot('leadTime')).toHaveAttribute('title', 'Low confidence: From banner, not spec table');
    // The dots are colored: green, amber and red differ.
    const colors = await Promise.all(
      ['name', 'size', 'leadTime'].map((row) => dot(row).evaluate((el) => getComputedStyle(el).backgroundColor)),
    );
    expect(new Set(colors).size).toBe(3);
    await expect(tid(page, 'add-product-legend')).toHaveText(/Read from spec table\s*Check\s*Guess/);

    // The found image is the thumbnail, a 256 px WebP.
    const thumb = tid(page, 'add-product-thumb');
    await expect(thumb).toBeVisible();
    await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(256);
    await expect(tid(page, 'add-product-image')).toContainText(
      'Used as the catalog thumbnail. 3D uses a generic faucet at these dimensions.',
    );

    // The pending card names the product once read; closing the card discards the read.
    await expect(tid(page, 'catalog-drawer-pending-product')).toHaveText('Pull-down kitchen faucet, 1 handle');
    const reads = async () =>
      (
        await harnessSql()<{ n: number }[]>`
          select count(*)::int as n from public.catalog_read where tenant_id = ${tenant}::uuid`
      )[0]!.n;
    expect(await reads()).toBe(1);
    await tid(page, 'add-product-close').click();
    await expect(card).toBeHidden();
    await expect(tid(page, 'catalog-drawer-pending')).toHaveCount(0);
    await expect.poll(reads).toBe(0);
  });

  test('EZD-1603 closing the card while the page is read leaves no read behind', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const [project] = await createProjects(tenant, 1);
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_catalog']);
    await signInAs(member.email);
    await page.goto(`/dev/catalog?view=drawer&project=${project}`);
    await tid(page, 'catalog-drawer-add-product').click();
    await tid(page, 'add-product-url').fill(`${base}${PRODUCT_PAGE_PATH}`);
    const started = page.waitForResponse(
      (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/catalog/read-link',
    );
    await tid(page, 'add-product-url').press('Enter');
    await started;
    await tid(page, 'add-product-close').click();
    await expect(tid(page, 'add-product-card')).toBeHidden();
    // The job ends (done) and its row is discarded.
    await expect
      .poll(
        async () =>
          (
            await harnessSql()<{ done: number; reads: number }[]>`
              select (select count(*)::int from public.job
                       where tenant_id = ${tenant}::uuid and status = 'done') as done,
                     (select count(*)::int from public.catalog_read where tenant_id = ${tenant}::uuid) as reads`
          )[0],
        { timeout: 30000 },
      )
      .toEqual({ done: 1, reads: 0 });
  });
});
