// EZD-1602 (AC-EZD-1602-1 "A dragged sink snaps to the sink base"; S09 Controls "Product card drag | Grid to canvas |
// Drag onto plan places the item. Size snaps to the nearest cabinet or wall. | Requires Edit model and edit lock. New
// object takes the phase from the status-bar toggle."; vault/build/assumptions/EZD-1602.md Settled rows). Desktop
// 1600 x 1200. Its own company with fixture S, a member with View projects and Edit model, and one catalog sink
// 33 x 22 x 9. Board S04's back wall run (a 3" filler, B15, DW24, SB36, B18, B21) on a 117 1/2" wall from (0,0) is
// seeded through the editor hook, as cabinet-run.spec.ts does. SB36 stands from x 42 to 78 and 24" deep in front of
// the wall (+y), so a sink dropped at model (50, 5) lands centred at (60, 12). Helpers are copies of cabinet-run.spec.ts.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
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
import { seedFixtureS } from '../test-harness/projects-fixture';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type View = { x: number; y: number; ppi: number };
type Window2 = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftPlan: { handle: { setView(v: View): void } };
  __ezdraftSelection: { ids(): string[] };
};

const tid = (page: Page, id: string) => page.getByTestId(id);
const railTool = (page: Page, t: string) =>
  page.locator(`[data-shell-region="rail"] [data-rail="top"] [data-rail-tool="${t}"]`);

async function seedRun(page: Page): Promise<void> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((x) => x.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 117.5, y: 0 },
    level,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall data');
  const wallId = crypto.randomUUID();
  const codes = ['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21'];
  const ids: Record<string, string> = Object.fromEntries(
    codes.map((c) => [c, crypto.randomUUID()]),
  );
  const v = (type: string, data: Record<string, unknown>) => ({
    type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data,
  });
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
    {
      id: ids.SB36,
      value: v('cabinet_box', boxData('SB36', 'sink_base', 36, 'false_drawer_doors_2')),
    },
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
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    changes,
  );
  expect(done.length).toBeGreaterThan(0);
}

test.describe('EZD-1602 Place from catalog', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1602-1: a sink dragged from the drawer onto the sink base lands centred on it, linked', async ({
    page,
    signInAs,
  }) => {
    await page.setViewportSize({ width: 1600, height: 1200 });
    const tenant = await createTenant();
    const project = await seedFixtureS(tenant);
    const [sink] = await harnessSql()<{ id: string }[]>`insert into public.catalog_item
      (tenant_id, category, subcategory, name, width, depth, height)
      values (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink', 33, 22, 9),
             (${tenant}::uuid, 'plumbing_fixtures', 'faucet', 'Pull-down faucet', null, null, null),
             (${tenant}::uuid, 'windows_doors', 'door', 'Interior door', 32, null, 80)
      returning id`;
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(m.email);
    await page.goto(`/projects/${project.P1}`);
    await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await seedRun(page);
    // The new object's status follows the status-bar toggle.
    await page.locator('[data-testid="status-phase"] [data-value="existing"]').click();

    await railTool(page, 'catalog').click();
    await tid(page, 'catalog-drawer-category-plumbing_fixtures').click();
    const card = page.locator(`[data-testid="catalog-drawer-card"][data-item="${sink!.id}"]`);
    await expect(card).toHaveAttribute('draggable', 'true');
    // A faucet has no fixture kind: its card does not drag.
    await expect(
      page.locator('[data-testid="catalog-drawer-card"]').filter({ hasText: 'Pull-down faucet' }),
    ).not.toHaveAttribute('draggable', 'true');
    await expect(tid(page, 'catalog-status-placed')).toHaveText('In project 0 placed');

    // Model (50, 5) put midway between the drawer card's right edge and the canvas's right edge, at 4 px an inch.
    const host = tid(page, 'catalog-drawer-host');
    const hostBox = (await host.boundingBox())!;
    const cardBox = (await page
      .locator('[data-testid="catalog-drawer-host"] > div')
      .nth(1)
      .boundingBox())!;
    const ppi = 4;
    const px = Math.round((cardBox.x + cardBox.width - hostBox.x + hostBox.width) / 2);
    const py = Math.round(hostBox.height / 2);
    await page.evaluate((v) => (window as unknown as Window2).__ezdraftPlan.handle.setView(v), {
      x: 50 - px / ppi,
      y: 5 + py / ppi,
      ppi,
    });
    await card.dragTo(host, { targetPosition: { x: px, y: py } });

    await expect
      .poll(async () =>
        page.evaluate(
          (item) =>
            (window as unknown as Window2).__ezdraftEditor
              .objects()
              .find(
                (o) =>
                  o.type === 'fixture' &&
                  (o.data.attributes as { catalogItemId?: string }).catalogItemId === item,
              ) ?? null,
          sink!.id,
        ),
      )
      .not.toBeNull();
    const placed = await page.evaluate(
      (item) =>
        (window as unknown as Window2).__ezdraftEditor
          .objects()
          .find(
            (o) =>
              o.type === 'fixture' &&
              (o.data.attributes as { catalogItemId?: string }).catalogItemId === item,
          )!,
      sink!.id,
    );
    expect((placed.data.geometry as { center: unknown }).center).toEqual({ x: 60, y: 12 });
    expect(placed.data.attributes).toEqual({
      kind: 'sink',
      width: 33,
      depth: 22,
      catalogItemId: sink!.id,
    });
    // The status-bar toggle was set to Existing before the drag.
    expect(placed.data.status).toBe('existing');
    expect(
      await page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids()),
    ).toEqual([placed.id]);
    await expect(tid(page, 'catalog-status-placed')).toHaveText('In project 1 placed');
    await expect(card.getByTestId('catalog-drawer-in-plan')).toBeVisible();

    // A door dropped far from every wall places nothing and says where doors go.
    await page.evaluate((v) => (window as unknown as Window2).__ezdraftPlan.handle.setView(v), {
      x: 5000 - px / ppi,
      y: 5000 + py / ppi,
      ppi,
    });
    await tid(page, 'catalog-drawer-category-windows_doors').click();
    const door = page
      .locator('[data-testid="catalog-drawer-card"]')
      .filter({ hasText: 'Interior door' });
    await expect(door).toHaveAttribute('draggable', 'true');
    await door.dragTo(host, { targetPosition: { x: px, y: py } });
    await expect(
      page.getByText('Drop doors and windows on a wall, and cabinets on a cabinet run.'),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as Window2).__ezdraftEditor
            .objects()
            .filter(
              (o) =>
                o.type === 'opening' &&
                typeof (o.data.attributes as { catalogItemId?: unknown }).catalogItemId ===
                  'string',
            ).length,
      ),
    ).toBe(0);
  });

  test('a view-only member sees the cards, but they do not drag', async ({ page, signInAs }) => {
    await page.setViewportSize({ width: 1600, height: 1200 });
    const tenant = await createTenant();
    const project = await seedFixtureS(tenant);
    await harnessSql()`insert into public.catalog_item (tenant_id, category, subcategory, name, width, depth, height)
      values (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink', 33, 22, 9)`;
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects'] as never);
    await signInAs(m.email);
    await page.goto(`/projects/${project.P1}`);
    await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await railTool(page, 'catalog').click();
    await tid(page, 'catalog-drawer-category-plumbing_fixtures').click();
    const card = tid(page, 'catalog-drawer-card');
    await expect(card).toHaveCount(1);
    await expect(card).not.toHaveAttribute('draggable', 'true');
  });
});
