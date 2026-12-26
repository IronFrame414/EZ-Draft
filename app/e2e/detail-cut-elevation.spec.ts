// EZD-2035 (AC-EZD-2035-1 "On the cabinet run elevation ... the Detail callout tool draws a section line; a two-point
// line opens New detail with Cut from model chosen, as the plan cut does (EZD-811). Cutting needs Edit model and the
// edit lock"; AC-EZD-2035-2; AC-EZD-2035-3 "The elevation keeps a section callout linked to the new detail, '{n}'
// before placement ...; clicking it opens the detail, read-only where editing is not allowed. e2e covers the flow from
// the cabinet elevation"). Desktop 1600 x 1000. The test makes its own company (never tenant 1) with fixture S and its
// own member, and seeds through the `__ezdraftEditor` hook one default wall from (0,0) to (120,0) (drywall 1/2", stud
// 3 1/2", drywall 1/2"; 96" high) with a run on it: B15 (24" deep, 34 1/2") under W1530 (12" deep, 30"). C opens the
// cabinet run screen, X arms the section line on its elevation; a press, drag and lift down the elevation 10" along
// the run opens New detail with Cut from model chosen; Create stores a detail of five closed cut rectangles (the
// wall's 1/2", 3 1/2", 1/2" by 96", B15's 24" by 34 1/2", W1530's 12" by 30") and the elevation callout naming it.
// Back on the elevation its bubble reads "1" and a click opens the detail; a member without Edit model opens it too
// (read-only) and a drag there cuts nothing. A second test opens the Elevations sheet (A4.0): a stored elevation
// callout prints there with its number, and with Callout a drag down the wall's elevation opens New detail with Cut
// from model chosen while a click still opens the callout form (EZD-704). Helpers are copies of detail-cut.spec.ts,
// run-inspector.spec.ts and sheet-elevations.spec.ts.
import { CURRENT_SCHEMA_VERSION, createWallData, newDetailData, type Point } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const EDITOR = ['view_projects', 'edit_model'];
const TITLE = 'Section at sink wall';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const tool = (page: Page, which: string) => page.locator(`[data-rail-tool="${which}"]`);

// EZD-1616: with Catalog on the rail, at 1600 x 1000 a member with Edit model has Detail in the rail's More tools flyout
// (Q-0038 (b)); a view-only rail fits, so Detail is on it. Either way the Detail button shows pressed.
async function expectDetailPressed(page: Page) {
  if ((await tool(page, 'detail-callout').count()) > 0) {
    await expect(tool(page, 'detail-callout')).toHaveAttribute('aria-pressed', 'true');
    return;
  }
  await expect(tool(page, 'more-tools')).toHaveAttribute('aria-pressed', 'true');
  await tool(page, 'more-tools').click();
  await expect(page.locator('[data-rail-more] [data-rail-tool="detail-callout"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await tool(page, 'more-tools').click();
  await expect(page.locator('[data-rail-more]')).toHaveCount(0);
}

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

// The wall and its run; returns the floor id, the wall id and the two box ids.
async function seed(page: Page): Promise<{ level: string; wall: string; b15: string; w1530: string }> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level });
  if (!made.ok) throw new Error('wall data');
  const wall = crypto.randomUUID();
  const b15 = crypto.randomUUID();
  const w1530 = crypto.randomUUID();
  const box = (code: string, boxType: string, width: number, depth: number, height: number) => ({
    type: 'cabinet_box',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      status: 'new',
      level,
      attributes: {
        code,
        boxType,
        width,
        depth,
        height,
        faceLayout: 'door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
      },
    },
  });
  const changes = [
    { id: wall, value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } },
    { id: b15, value: box('B15', 'base', 15, 24, 34.5) },
    { id: w1530, value: box('W1530', 'wall', 15, 12, 30) },
    {
      id: crypto.randomUUID(),
      value: {
        type: 'cabinet_run',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: {
          geometry: { hostWallId: wall, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
          level,
          attributes: { name: 'Sink wall run', base: [b15], upper: [w1530] },
        },
      },
    },
  ];
  const done = await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), changes);
  expect(done.length).toBeGreaterThan(0);
  return { level, wall, b15, w1530 };
}

// The screen point of a place on the elevation: `x` inches along the run, `h` inches above the floor. The section
// catch spans the elevation from its top to the floor line, in the drawing's inches.
async function onElevation(page: Page, x: number, h: number): Promise<Point> {
  return page.evaluate(
    ({ x, h }) => {
      const svg = document.querySelector('[data-testid="cabinet-run-drawing"]') as SVGSVGElement | null;
      const catcher = document.querySelector('[data-testid="cabinet-section-catch"]') as SVGRectElement | null;
      const m = svg?.getScreenCTM();
      if (!svg || !m || !catcher) throw new Error('no section catch');
      // The catch's bottom edge is the floor line.
      const floorY = catcher.y.baseVal.value + catcher.height.baseVal.value;
      const p = new DOMPoint(x, floorY - h).matrixTransform(m);
      return { x: p.x, y: p.y };
    },
    { x, h },
  );
}

type Row = { object_id: string; type: string; data: Record<string, unknown> };
async function rows(projectId: string, type: string): Promise<Row[]> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('object_id, type, data')
    .eq('project_id', projectId)
    .eq('type', type)
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return data as Row[];
}

type Shape = { kind: string; role: string; a: Point; b: Point };

async function drag(page: Page, from: Point, to: Point) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}

test.describe('EZD-2035 Cut a section detail from an elevation', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2035-1, -2, -3 a section line on the cabinet elevation cuts a detail and keeps its callout', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);

    await openReady(page, ids.P1);
    const seeded = await seed(page);
    await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

    // C opens the cabinet run screen; X arms the section line on its elevation (the Detail button shows pressed and
    // the cabinet screen stays).
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Sink wall run');
    await page.keyboard.press('x');
    await expect(id(page, 'cabinet-section-hint')).toBeVisible();
    await expectDetailPressed(page);
    await expect(id(page, 'cabinet-run-name')).toBeVisible();

    // Esc turns it off and the screen stays; X again turns it on.
    await page.keyboard.press('Escape');
    await expect(id(page, 'cabinet-section-hint')).toHaveCount(0);
    await expect(id(page, 'cabinet-run-name')).toBeVisible();
    await page.keyboard.press('x');
    await expect(id(page, 'cabinet-section-catch')).toBeVisible();

    // A press 10" along the run at 70" high, a drag and the lift at 10" high: a vertical section line.
    await drag(page, await onElevation(page, 10, 70), await onElevation(page, 10, 10));

    // New detail opens with Cut from model chosen.
    await expect(page).toHaveURL(/\/details\/new\?callout=section.*&wall=.*&side=left/);
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await expect(dialog.getByRole('radio', { name: 'Cut from model' })).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('new-detail-title').fill(TITLE);
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('detail-badge')).toHaveText('From model');

    // Saved: the wall's three layers and one region per box crossed, and the elevation callout naming the detail.
    await expect.poll(async () => (await rows(ids.P1, 'detail')).length, { timeout: 15_000 }).toBe(1);
    await expect.poll(async () => (await rows(ids.P1, 'detail_callout')).length, { timeout: 15_000 }).toBe(1);
    const [detail] = await rows(ids.P1, 'detail');
    const [callout] = await rows(ids.P1, 'detail_callout');
    expect(detail!.data).toMatchObject({ start: 'cut', title: TITLE, hatches: [] });
    const shapes = detail!.data.shapes as Shape[];
    expect(shapes.every((s) => s.kind === 'rectangle' && s.role === 'cut')).toBe(true);
    const sizes = shapes
      .map((s) => [Math.round(Math.abs(s.b.x - s.a.x) * 1e4) / 1e4, Math.abs(s.b.y - s.a.y)])
      .sort((p, q) => p[0]! - q[0]! || p[1]! - q[1]!);
    expect(sizes).toEqual([
      [0.5, 96],
      [0.5, 96],
      [3.5, 96],
      [12, 30],
      [24, 34.5],
    ]);
    expect(callout!.data).toMatchObject({
      level: seeded.level,
      attributes: {
        kind: 'section',
        detailId: detail!.object_id,
        elevation: { wallId: seeded.wall, side: 'left' },
      },
    });
    const points = (callout!.data.geometry as { points: Point[] }).points;
    expect(points.map((p) => Math.round(p.x))).toEqual([10, 10]);
    await expect(page).toHaveURL(new RegExp(`/details/${detail!.object_id}$`));

    // Back on the elevation the callout reads its detail's number; a click on its bubble opens the detail.
    await openReady(page, ids.P1);
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-section-callout')).toHaveAttribute('data-label', '1');
    await id(page, 'cabinet-section-bubble').click();
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}/details/${detail!.object_id}$`));
    await expect(page.getByTestId('detail-title')).toHaveValue(TITLE);

    // A member without Edit model: a click on the bubble opens the detail (read-only); a drag cuts nothing.
    const viewer = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, viewer.membershipId, ['view_projects'] as never);
    await signInAs(viewer.email);
    await openReady(page, ids.P1);
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-section-callout')).toHaveAttribute('data-label', '1');
    await page.keyboard.press('x');
    await expect(id(page, 'cabinet-section-catch')).toBeVisible();
    await drag(page, await onElevation(page, 12, 70), await onElevation(page, 12, 10));
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}$`));
    await id(page, 'cabinet-section-bubble').click();
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}/details/${detail!.object_id}$`));
    await expect(page.getByTestId('detail-title')).toHaveValue(TITLE);
    expect(await rows(ids.P1, 'detail_callout')).toHaveLength(1);
  });

  test('AC-EZD-2035-1, -3 on the Elevations sheet the callout prints and a Callout drag cuts a section', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const seeded = await seed(page);
    // Detail 1 and its section callout 10" along the wall, as New detail's Create stores them.
    const detail = crypto.randomUUID();
    const callout = crypto.randomUUID();
    await page.evaluate(
      (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
      [
        {
          id: detail,
          value: {
            type: 'detail',
            schemaVersion: CURRENT_SCHEMA_VERSION,
            data: newDetailData({
              number: 1,
              title: TITLE,
              scale: '1-1/2',
              start: 'cut',
              layerId: crypto.randomUUID(),
              layerName: 'Layer 1',
            }),
          },
        },
        {
          id: callout,
          value: {
            type: 'detail_callout',
            schemaVersion: CURRENT_SCHEMA_VERSION,
            data: {
              geometry: { points: [{ x: 10, y: 70 }, { x: 10, y: 10 }] },
              level: seeded.level,
              attributes: {
                kind: 'section',
                detailId: detail,
                elevation: { wallId: seeded.wall, side: 'left' },
              },
            },
          },
        },
      ],
    );
    await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Sheets', exact: true }).click();
    await id(page, 'sheet-row-A4.0').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A4.0');
    const drawing = id(page, 'sheet-drawing');
    await expect(drawing.locator(`text[data-object-id="${callout}"]`)).toHaveText('1');
    await expect(drawing.locator(`g[data-elevation-wall="${seeded.wall}"][data-elevation-side="left"]`)).toBeAttached();

    // The screen point of `s` inches along the wall at `h` inches high on the wall's elevation.
    const onSheet = (s: number, h: number) =>
      page.evaluate(
        ({ wall, s, h }) => {
          const svg = document.querySelector('[data-testid="sheet-preview"]') as SVGSVGElement | null;
          const g = document.querySelector(`g[data-elevation-wall="${wall}"]`);
          const m = svg?.getScreenCTM();
          if (!svg || !g || !m) throw new Error('no elevation view');
          const [cx, cy, mx, my, k, offset, along] = g.getAttribute('data-elevation-map')!.split(' ').map(Number) as number[];
          const p = new DOMPoint(cx! + (offset! + along! * s - mx!) * k!, cy! - (h - my!) * k!).matrixTransform(m);
          return { x: p.x, y: p.y };
        },
        { wall: seeded.wall, s, h },
      );

    await tool(page, 'callout').click();
    // A click on the elevation still opens the callout form.
    const click = await onSheet(60, 50);
    await page.mouse.click(click.x, click.y);
    await expect(page.locator('[data-place-form]')).toBeVisible();
    await page.keyboard.press('Escape');
    await tool(page, 'select').click();
    await tool(page, 'callout').click();
    await expect(page.locator('[data-place-form]')).toHaveCount(0);
    // A drag down the elevation 40" along the wall is a section line.
    await drag(page, await onSheet(40, 70), await onSheet(40, 10));
    await expect(page).toHaveURL(new RegExp(`/details/new\\?callout=section.*&wall=${seeded.wall}&side=left`));
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await expect(dialog.getByRole('radio', { name: 'Cut from model' })).toHaveAttribute('aria-checked', 'true');
    const at = new URL(page.url()).searchParams.get('at')!.split(',').map(Number);
    expect(at.map((v) => Math.round(v))).toEqual([40, 70, 40, 10]);
  });
});
