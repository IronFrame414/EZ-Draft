// EZD-1606 (AC-EZD-1606-1 "An item saved with the box off appears only in this project"; S09 Controls "Checkbox: Save
// to company library | When on, item saves to the tenant catalog. Default on. | When off, item is saved to this project
// only", "Add to catalog | Saves the item; card closes; item appears in grid"; Decision 5; Q-0192;
// vault/build/assumptions/EZD-1606.md Settled rows), desktop. The recorded product page
// (server/ai/test-harness/recordings/product-page.ts) is served on 127.0.0.1 as in the EZD-1605 spec; Claude answers
// with the stub reply (CLAUDE.md rule 5). The member sees every project (scope all), so only the save's project, not
// their scope, keeps the item out of the other project.
// Add and place (S09 Controls "Add and place | Saves the item and starts placement on the plan at the cursor | Requires
// Edit model and edit lock in addition to Edit catalog"; Settled "Add and place"), desktop 1600 x 1200, in the editor
// on fixture S with board S04's back wall run seeded as catalog-place.spec.ts does (helpers copied from it): the read
// faucet is saved as a sink, and a click at model (50, 5) inside SB36 (x 42 to 78, 24" deep in front of the wall)
// places it centred on the sink base at (60, 12), the EZD-1602 snap (AC-EZD-1602-1).
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Locator, Page } from '@playwright/test';
import { PRODUCT_PAGE_HTML, PRODUCT_PAGE_PATH } from '../src/server/ai/test-harness/recordings/product-page';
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
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type View = { x: number; y: number; ppi: number };
type Window2 = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftPlan: { handle: { setView(v: View): void } };
  __ezdraftSelection: { ids(): string[] };
};

const railTool = (page: Page, t: string) =>
  page.locator(`[data-shell-region="rail"] [data-rail="top"] [data-rail-tool="${t}"]`);

async function seedRun(page: Page): Promise<void> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor.objects().find((x) => x.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 117.5, y: 0 }, level, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall data');
  const wallId = crypto.randomUUID();
  const codes = ['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21'];
  const ids: Record<string, string> = Object.fromEntries(codes.map((c) => [c, crypto.randomUUID()]));
  const v = (type: string, data: Record<string, unknown>) => ({ type, schemaVersion: CURRENT_SCHEMA_VERSION, data });
  const attrs = { catalogItemId: null, finish: null };
  const boxData = (code: string, boxType: string, width: number, faceLayout: string) => ({
    status: 'new',
    level,
    attributes: {
      code,
      boxType,
      width,
      depth: 24,
      height: 34.5,
      faceLayout,
      hingeSide: 'left',
      finishedEnds: 'none',
      ...attrs,
    },
  });
  const changes = [
    { id: wallId, value: v('wall', made.data as unknown as Record<string, unknown>) },
    {
      id: ids.F3,
      value: v('cabinet_filler', {
        status: 'new',
        level,
        attributes: { code: 'F3', width: 3, depth: 24, height: 34.5, scribe: 0.5, ...attrs },
      }),
    },
    { id: ids.B15, value: v('cabinet_box', boxData('B15', 'base', 15, 'drawer_door_1')) },
    { id: ids.DW24, value: v('cabinet_box', boxData('DW24', 'appliance_panel', 24, 'panel')) },
    { id: ids.SB36, value: v('cabinet_box', boxData('SB36', 'sink_base', 36, 'false_drawer_doors_2')) },
    { id: ids.B18, value: v('cabinet_box', boxData('B18', 'base', 18, 'drawer_door_1')) },
    { id: ids.B21, value: v('cabinet_box', boxData('B21', 'base', 21, 'drawer_door_1')) },
    {
      id: crypto.randomUUID(),
      value: v('cabinet_run', {
        geometry: { hostWallId: wallId, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
        level,
        attributes: { name: 'Back wall run', base: codes.map((c) => ids[c]), upper: [] },
      }),
    },
  ];
  const done = await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), changes);
  expect(done.length).toBeGreaterThan(0);
}

const tid = (page: Page, id: string): Locator => page.getByTestId(id);

let server: http.Server;
let base = '';

// The drawer of one project, on Plumbing fixtures (the recorded faucet's group).
async function openDrawer(page: Page, project: string): Promise<void> {
  await page.goto(`/dev/catalog?view=drawer&project=${project}`);
  await tid(page, 'catalog-drawer-category-plumbing_fixtures').click();
}

const card = (page: Page, name: string): Locator => tid(page, 'catalog-drawer-card').filter({ hasText: name });

// Reads the recorded page, names the item, confirms the amber and red rows, sets the box and presses Add to catalog.
async function saveRead(page: Page, name: string, library: boolean): Promise<void> {
  await tid(page, 'catalog-drawer-add-product').click();
  await tid(page, 'add-product-url').fill(`${base}${PRODUCT_PAGE_PATH}`);
  await tid(page, 'add-product-url').press('Enter');
  await expect(tid(page, 'add-product-status')).toHaveAttribute('data-state', 'done', { timeout: 30000 });
  await tid(page, 'add-product-value-name').fill(name);
  await tid(page, 'add-product-dot-size').click();
  await tid(page, 'add-product-dot-leadTime').click();
  const box = tid(page, 'add-product-library');
  await expect(box).toBeChecked();
  if (!library) await box.uncheck();
  await tid(page, 'add-product-add').click();
  await expect(tid(page, 'add-product-card')).toHaveCount(0);
}

test.describe('EZD-1606 Save and place', () => {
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

  test('EZD-1606 done when: An item saved with the box off appears only in this project', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const [here, there] = await createProjects(tenant, 2);
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_catalog']);
    await signInAs(member.email);

    await openDrawer(page, here!);
    await saveRead(page, 'One-off faucet', false);
    // The card closed and the item is in the grid, and in this project's collection.
    await expect(card(page, 'One-off faucet')).toHaveCount(1);
    await tid(page, 'catalog-drawer-collection-in_project').click();
    await expect(card(page, 'One-off faucet')).toHaveCount(1);

    // Read again from the server: still in this project, not in the other one.
    await openDrawer(page, here!);
    await expect(card(page, 'One-off faucet')).toHaveCount(1);
    await openDrawer(page, there!);
    await expect(card(page, 'One-off faucet')).toHaveCount(0);

    // With the box on (the default) the item joins the company library and shows in the other project too.
    await openDrawer(page, here!);
    await saveRead(page, 'Library faucet', true);
    await expect(card(page, 'Library faucet')).toHaveCount(1);
    await openDrawer(page, there!);
    await expect(card(page, 'Library faucet')).toHaveCount(1);
    await expect(card(page, 'One-off faucet')).toHaveCount(0);
  });

  test('EZD-1606 Add and place: the saved sink follows the cursor and a click places it on the sink base', async ({
    page,
    signInAs,
  }) => {
    await page.setViewportSize({ width: 1600, height: 1200 });
    const tenant = await createTenant();
    const project = await seedFixtureS(tenant);
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'edit_catalog']);
    await signInAs(m.email);
    await page.goto(`/projects/${project.P1}`);
    await expectEditorReady(page);
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await seedRun(page);

    await railTool(page, 'catalog').click();
    await tid(page, 'catalog-drawer-add-product').click();
    await tid(page, 'add-product-url').fill(`${base}${PRODUCT_PAGE_PATH}`);
    await tid(page, 'add-product-url').press('Enter');
    await expect(tid(page, 'add-product-status')).toHaveAttribute('data-state', 'done', { timeout: 30000 });
    await tid(page, 'add-product-value-name').fill('Placed sink');
    await tid(page, 'add-product-value-subcategory').selectOption('sink');
    await tid(page, 'add-product-dot-size').click();
    await tid(page, 'add-product-dot-leadTime').click();
    await tid(page, 'add-product-add-place').click();

    // The card closed, the drawer and its dim stepped aside, and the item is at the cursor.
    const placing = tid(page, 'catalog-placing');
    await expect(placing).toBeVisible();
    await expect(tid(page, 'add-product-card')).toHaveCount(0);
    await expect(tid(page, 'catalog-drawer')).toBeHidden();
    const [item] = await harnessSql()<{ id: string; project_id: string | null }[]>`
      select id, project_id from public.catalog_item where tenant_id = ${tenant}::uuid and name = 'Placed sink'`;
    expect(item!.project_id).toBeNull();

    const hostBox = (await tid(page, 'catalog-drawer-host').boundingBox())!;
    const ppi = 4;
    const px = Math.round(hostBox.width / 2);
    const py = Math.round(hostBox.height / 2);
    await page.evaluate((v) => (window as unknown as Window2).__ezdraftPlan.handle.setView(v), {
      x: 50 - px / ppi,
      y: 5 + py / ppi,
      ppi,
    });
    await page.mouse.move(hostBox.x + px - 40, hostBox.y + py - 40);
    await expect(placing).toContainText('Click the plan to place Placed sink. Esc cancels.');
    await placing.click({ position: { x: px, y: py } });

    const placed = async () =>
      page.evaluate(
        (id) =>
          (window as unknown as Window2).__ezdraftEditor
            .objects()
            .find(
              (o) => o.type === 'fixture' && (o.data.attributes as { catalogItemId?: string }).catalogItemId === id,
            ) ?? null,
        item!.id,
      );
    await expect.poll(placed).not.toBeNull();
    const sink = (await placed())!;
    expect((sink.data.geometry as { center: unknown }).center).toEqual({ x: 60, y: 12 });
    expect((sink.data.attributes as { kind: string }).kind).toBe('sink');
    expect(await page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids())).toEqual([sink.id]);
    // Placed: the layer goes and the drawer is back, with the new item in the grid.
    await expect(placing).toHaveCount(0);
    await expect(tid(page, 'catalog-drawer')).toBeVisible();
    await tid(page, 'catalog-drawer-category-plumbing_fixtures').click();
    await expect(tid(page, 'catalog-drawer-card').filter({ hasText: 'Placed sink' })).toHaveCount(1);
  });
});
