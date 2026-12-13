// EZD-811 (AC-EZD-811-1 "A section line across the fixture wall opens a new detail holding one closed region per wall
// layer."; S03 Detail callout; S10 Entry points; vault/build/assumptions/EZD-811.md Settled "X on the plan both places a
// callout (S03) and opens the editor (S10)", "What the cut makes", "Plan bubble data"). Desktop 1600 x 1000. The test
// makes its own company (never tenant 1) with fixture S and its own member, and seeds one default wall (drywall 1/2",
// stud 3 1/2", drywall 1/2"; 96" high) through the `__ezdraftEditor` hook. X arms the Detail callout tool; a press,
// drag and lift across the wall opens New detail with Cut from model chosen; Create stores a detail holding three
// closed cut rectangles (1/2", 3 1/2", 1/2" by 96") and the plan callout naming it. Back on the plan a click on the
// bubble opens that detail, and for a member without Edit model it opens it too (read-only) while a click away
// places nothing. Helpers are copies of revision-cloud.spec.ts. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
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
const TITLE = 'Section at fixture wall';

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: {
    handle: { setView(v: View): void; modelToScreen(p: Point): Point };
    drawn(): { batches: Array<{ key: string }> };
  };
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');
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

// view: model (0,0) at region px (128, 384); 8/3 px per inch.
async function view(page: Page) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
      ),
    )
    .toEqual({ x: 128, y: 384 });
}

async function at(page: Page, x: number, y: number): Promise<Point> {
  const box = await canvasRegion(page).boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: box.x + s.x, y: box.y + s.y };
}

// One default wall from (0,0) to (120,0) on the floor, its thickness to the south (faces at y = 0 and y = -4 1/2").
async function seedWall(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level });
  if (!made.ok) throw new Error('wall data');
  const change = {
    id: crypto.randomUUID(),
    value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
  };
  await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit([c]), change);
  return level;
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

test.describe('EZD-811 Cut from model and callouts', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-811-1 a section line across the wall opens a new detail with one closed region per layer', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);

    await openReady(page, ids.P1);
    await view(page);
    const level = await seedWall(page);
    await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

    // X arms the Detail callout tool; its hint line offers Open details.
    await page.keyboard.press('x');
    await expectDetailPressed(page);
    await expect(id(page, 'detail-callout-hint')).toContainText('Open details');

    // A press 24" north of the wall, a drag and the lift 24" south of it: a section line across the wall.
    const a = await at(page, 60, 24);
    const b = await at(page, 60, -24);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x, (a.y + b.y) / 2);
    await page.mouse.move(b.x, b.y);
    await page.mouse.up();

    // New detail opens with Cut from model chosen.
    await expect(page).toHaveURL(/\/details\/new\?callout=section/);
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await expect(dialog.getByRole('radio', { name: 'Cut from model' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByTestId('new-detail-title').fill(TITLE);
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('detail-badge')).toHaveText('From model');

    // Saved: the detail holds one closed cut rectangle per wall layer, and the plan callout names it.
    await expect.poll(async () => (await rows(ids.P1, 'detail')).length, { timeout: 15_000 }).toBe(1);
    await expect
      .poll(async () => (await rows(ids.P1, 'detail_callout')).length, { timeout: 15_000 })
      .toBe(1);
    const [detail] = await rows(ids.P1, 'detail');
    const [callout] = await rows(ids.P1, 'detail_callout');
    expect(detail!.data).toMatchObject({ start: 'cut', title: TITLE, hatches: [] });
    const shapes = detail!.data.shapes as Shape[];
    expect(shapes.map((s) => [s.kind, s.role])).toEqual([
      ['rectangle', 'cut'],
      ['rectangle', 'cut'],
      ['rectangle', 'cut'],
    ]);
    const widths = shapes.map((s) => Math.round(Math.abs(s.b.x - s.a.x) * 1e4) / 1e4);
    expect(widths).toEqual([0.5, 3.5, 0.5]);
    for (const s of shapes) expect(Math.abs(s.b.y - s.a.y)).toBe(96);
    expect(callout!.data).toMatchObject({
      level,
      attributes: { kind: 'section', detailId: detail!.object_id },
    });
    await expect(page).toHaveURL(new RegExp(`/details/${detail!.object_id}$`));

    // Back on the plan, a click on the callout's bubble opens its detail.
    await openReady(page, ids.P1);
    await view(page);
    // The callout is drawn on the annotation layer (the dimensions' line weight).
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as Window2).__ezdraftPlan
            .drawn()
            .batches.some((b) => b.key === 'dimensions:segments:dimension'),
        ),
      )
      .toBe(true);
    await page.keyboard.press('x');
    await expectDetailPressed(page);
    const bubble = await at(page, 60, 24);
    await page.mouse.click(bubble.x, bubble.y);
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}/details/${detail!.object_id}$`));
    await expect(page.getByTestId('detail-title')).toHaveValue(TITLE);

    // A member without Edit model: X still arms the tool and a click on the bubble opens the detail, read-only
    // (Settled "read-only where editing is not allowed"; S10 Permissions "View: View projects").
    const viewer = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, viewer.membershipId, ['view_projects'] as never);
    await signInAs(viewer.email);
    await openReady(page, ids.P1);
    await view(page);
    await page.keyboard.press('x');
    await expectDetailPressed(page);
    const seen = await at(page, 60, 24);
    await page.mouse.click(seen.x, seen.y);
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}/details/${detail!.object_id}$`));
    await expect(page.getByTestId('detail-title')).toHaveValue(TITLE);
    // A click away from the bubble places nothing for this member.
    await openReady(page, ids.P1);
    await view(page);
    await page.keyboard.press('x');
    const away = await at(page, 20, 60);
    await page.mouse.click(away.x, away.y);
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}$`));
    expect(await rows(ids.P1, 'detail_callout')).toHaveLength(1);
  });
});
