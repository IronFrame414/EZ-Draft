// EZD-2159 (AC-EZD-2159-3 "A browser test follows two of the changed hops (for example a Projects card menu item and
// an editor detail callout) and checks the page changes without a full reload (a value set on window before the click
// is still there after it)."). Each test makes its own company (never tenant 1). Hop 1: the Projects card menu's
// Field measure opens /projects/<id>/field-measure (EZD-1419). Hop 2: on the plan, X arms the Detail callout tool and
// its hint line's Open details opens /projects/<id>/details/new, the detail editor's Empty state (EZD-811, EZD-801;
// no detail was opened on this device). A full reload would make a new window object and lose the mark.
// Review fixes: (1) a second callout placed after coming back to the plan through the app still reaches New detail with
// its request (the detail editor's code is already loaded then, so it draws before the browser's address changes; the
// request is read from the router). Cut from model is the chosen start only when the callout arrived (EZD-811).
// (2) Go to in the code check results over a sheet shows the Plan tab: Sheets and Plan are one page, so a router hop
// to the same address would change nothing. The bath and toilet (P-025: a toilet 14 1/2" off its side wall against the
// 15" minimum, EZD-612/EZD-627) are seeded as in scene-3d-rail.spec.ts. Desktop 1600 x 1000.
// AC-EZD-2159-5 ("The gate passes") is the gate itself, `node scripts/check.mjs`: its e2e stage runs this spec, and its
// unit stage runs the conventions tests (app/src/conventions) and lib/nav/app-navigate.test.ts.
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { seedFixtureS } from '../test-harness/projects-fixture';

const MARK = 'ezd-2159-not-reloaded';
type Marked = { __ezd2159?: string };

const mark = (page: Page) =>
  page.evaluate((m) => {
    (window as unknown as Marked).__ezd2159 = m;
  }, MARK);
const marked = (page: Page) => page.evaluate(() => (window as unknown as Marked).__ezd2159 ?? null);

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Editor = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

async function openPlan(
  page: Page,
  signInAs: (email: string) => Promise<unknown>,
  perms: string[],
): Promise<string> {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, perms as never);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await planReady(page);
  return ids.P1;
}

async function planReady(page: Page) {
  await expectEditorReady(page);
  await expect(page.getByTestId('plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
}

const floorOf = (page: Page) =>
  page.evaluate(() => {
    const floor = (window as unknown as Editor).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
const wall = (start: Point, end: Point, level: string, more: object = {}) => {
  const made = createWallData({ start, end, level, ...more });
  if (!made.ok) throw new Error('wall data');
  return {
    id: crypto.randomUUID(),
    value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
  };
};
const saved = (page: Page) =>
  expect(page.getByTestId('save-state')).toHaveText('Saved just now', { timeout: 15_000 });

// The plan view of detail-cut.spec.ts: model (0,0) at region px (128, 384); 8/3 px per inch.
async function setView(page: Page) {
  await page.evaluate(() =>
    (window as unknown as Editor).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as Editor).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
      ),
    )
    .toEqual({ x: 128, y: 384 });
}

// A press 24" north of the wall at model x, a drag and the lift 24" south of it: a section line across the wall.
async function cutAcross(page: Page, x: number) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const at = async (y: number) => {
    const s = await page.evaluate(
      (p) => (window as unknown as Editor).__ezdraftPlan.handle.modelToScreen(p),
      { x, y },
    );
    return { x: box.x + s.x, y: box.y + s.y };
  };
  const a = await at(24);
  const b = await at(-24);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x, (a.y + b.y) / 2);
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();
}

const BATH: Point[] = [
  { x: 0, y: 0 },
  { x: 60, y: 0 },
  { x: 60, y: 96 },
  { x: 0, y: 96 },
];

test.describe('EZD-2159 in-app hops do not reload the app', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test("AC-EZD-2159-3 the card menu's Field measure opens without a full reload", async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const [project] = (await createProjects(tenant, 1)) as [string];
    const measurer = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, measurer.membershipId, ['view_projects', 'send_field_measurement']);
    await signInAs(measurer.email);
    await page.goto('/');
    const wrap = page.locator(`[data-testid="project-card-wrap"][data-project-id="${project}"]`);
    await wrap.hover();
    await wrap.getByTestId('project-card-menu').click();
    await mark(page);
    await page.getByTestId('project-card-field-measure').click();
    await expect(page).toHaveURL(new RegExp(`/projects/${project}/field-measure$`));
    await expect(page.getByTestId('field-measure')).toHaveAttribute('data-state', 'empty');
    expect(await marked(page)).toBe(MARK);
  });

  test("AC-EZD-2159-3 the Detail callout tool's Open details opens without a full reload", async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await expect(page.getByTestId('plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await page.keyboard.press('x');
    const hint = page.getByTestId('detail-callout-hint');
    await expect(hint).toContainText('Open details');
    await mark(page);
    await hint.getByRole('button', { name: 'Open details' }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}/details/new$`));
    await expect(page.getByTestId('detail-empty')).toBeVisible();
    expect(await marked(page)).toBe(MARK);
  });

  test('a second callout, placed after coming back to the plan through the app, still opens New detail with Cut from model', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const project = await openPlan(page, signInAs, ['view_projects', 'edit_model']);
    await setView(page);
    const level = await floorOf(page);
    await page.evaluate(
      (c) => (window as unknown as Editor).__ezdraftEditor.edit([c]),
      wall({ x: 0, y: 0 }, { x: 120, y: 0 }, level),
    );
    await saved(page);
    await mark(page);

    // First callout: the detail editor's code is loaded on the way.
    await page.keyboard.press('x');
    await expect(page.getByTestId('detail-callout-hint')).toBeVisible();
    await cutAcross(page, 60);
    await expect(page).toHaveURL(/\/details\/new\?callout=section/);
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await expect(dialog.getByRole('radio', { name: 'Cut from model' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);

    // Back to the project by the header's Sheets tab (a hop made by the router), then its Plan tab, then a second
    // callout.
    await tab(page, 'Sheets').click();
    await expect(page).toHaveURL(new RegExp(`/projects/${project}\\?view=sheets$`));
    await expect(tab(page, 'Sheets')).toHaveAttribute('aria-current', 'page');
    await tab(page, 'Plan').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await planReady(page);
    await setView(page);
    await page.keyboard.press('x');
    await expect(page.getByTestId('detail-callout-hint')).toBeVisible();
    await cutAcross(page, 90);
    await expect(page).toHaveURL(/\/details\/new\?callout=section/);
    await expect(dialog.getByRole('radio', { name: 'Cut from model' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // No hop reloaded the app, so the second visit drew with the code already loaded.
    expect(await marked(page)).toBe(MARK);
  });

  test('Go to in the code check results over a sheet shows the Plan tab', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await openPlan(page, signInAs, ['view_projects', 'edit_model', 'run_code_check']);
    const level = await floorOf(page);
    const toilet = crypto.randomUUID();
    await page.evaluate((c) => (window as unknown as Editor).__ezdraftEditor.edit(c), [
      ...BATH.map((start, i) =>
        wall(start, BATH[(i + 1) % 4]!, level, { thicknessSide: 'right', status: 'existing' }),
      ),
      {
        id: crypto.randomUUID(),
        value: {
          type: 'room',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { boundary: BATH },
            status: 'existing',
            level,
            attributes: newRoomAttributes('Bath 2'),
            closureOverride: null,
          },
        },
      },
      {
        id: toilet,
        value: {
          type: 'fixture',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { center: { x: 14.5, y: 82 }, axis: { x: 1, y: 0 } },
            status: 'new',
            level,
            attributes: { kind: 'toilet', width: 20, depth: 28 },
          },
        },
      },
      {
        id: crypto.randomUUID(),
        value: {
          type: 'utility_point',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { point: { x: 14.5, y: 88 } },
            status: 'new',
            level,
            attributes: { kind: 'drain', volts: null, amps: null, servesObjectId: toilet },
          },
        },
      },
    ]);
    await saved(page);

    await tab(page, 'Sheets').click();
    await expect(tab(page, 'Sheets')).toHaveAttribute('aria-current', 'page');
    await mark(page);
    await page.locator('[data-shell-region="rail"] [data-rail-tool="check"]').click();
    const p025 = page.getByTestId('check-item').and(page.locator('[data-rule-id="P-025"]'));
    await expect(p025).toBeVisible({ timeout: 30_000 });
    await p025.getByTestId('check-go-to').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('plan-canvas')).toBeVisible();
    expect(await marked(page)).toBe(MARK);
  });
});
