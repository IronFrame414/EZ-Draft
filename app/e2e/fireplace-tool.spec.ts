// EZD-653 (AC-EZD-653-1, -2, -3; phase-57 EZD-653; placement and starting values: vault/build/assumptions/EZD-653.md).
// Local stack, real sign-in (as stair.spec.ts, whose helpers these are copies of). The test makes its own company with
// fixture S and its own member, and adds one Existing wall (0, 0) to (240, 0), 4 1/2" thick on its right, so its left
// face is y = 0. Expected values worked by hand: model (0,0) at region px (96, 96), 2 px per inch, so the snap reach
// is 10 / 2 = 5". Masonry fireplace chosen, a click at (120, 2) is on the wall's left: the fireplace backs onto y = 0,
// 28" behind its opening (20" firebox drawn, 8" masonry), so its opening middle is (120, 28) and its axis (-1, 0). Its
// pick box runs y 0 to 48 (the 20" hearth extension), so a click at (120, 40) picks it; with the edited 16" hearth it
// runs to y 44, still under (120, 40). A drag from (120, 40) to (144, 40) moves it 24" east: its opening middle to
// (144, 28).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Change = { id: string; value: { type: string; schemaVersion: number; data: unknown } };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Change[]): void };
  __ezdraftSelection: { ids(): string[] };
};
type FireplaceData = {
  geometry: { center: Point; axis: Point };
  status: string;
  level: string;
  attributes: Record<string, unknown>;
};

const editorState = (page: Page) => page.getByTestId('editor-state');
const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

async function view(page: Page) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 48, ppi: 2 }),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
      ),
    )
    .toEqual({ x: 96, y: 96 });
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
const clickAt = async (page: Page, x: number, y: number) => {
  const p = await at(page, x, y);
  await page.mouse.click(p.x, p.y);
};
async function dragFrom(page: Page, a: Point, b: Point) {
  const s = await at(page, a.x, a.y);
  const e = await at(page, b.x, b.y);
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move((s.x + e.x) / 2, (s.y + e.y) / 2);
  await page.mouse.move(e.x, e.y);
  await page.mouse.up();
}

const objects = (page: Page): Promise<Obj[]> =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
const fireplaces = async (page: Page) =>
  (await objects(page))
    .filter((o) => o.type === 'fireplace')
    .map((o) => ({ id: o.id, data: o.data as unknown as FireplaceData }));
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());

function expectNear(got: Point, want: Point) {
  expect(got.x).toBeCloseTo(want.x, 0);
  expect(got.y).toBeCloseTo(want.y, 0);
}

async function seedWall(page: Page, level: string) {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 240, y: 0 },
    level,
    thicknessSide: 'right',
    status: 'existing',
  });
  if (!made.ok) throw new Error('wall data');
  const change: Change = {
    id: crypto.randomUUID(),
    value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
  };
  await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), [change]);
}

const START = {
  construction: 'masonry',
  fuel: 'wood',
  openingWidth: 36,
  openingHeight: 24,
  hearthFront: 20,
  hearthSides: 12,
  chimney: 'masonry',
  surround: 'masonry_veneer',
  glassDoors: false,
  exteriorAir: true,
  fireboxDepth: null,
  rumford: null,
  hearthThickness: null,
  extensionThickness: null,
  fireboxFloorAbove: null,
  mantelHeight: null,
  mantelProjection: null,
  nearestTrim: null,
  manufacturerModel: null,
};

// Every value changed once, as the inspector writes it.
const EDITED = {
  construction: 'factory_built',
  fuel: 'vented_gas',
  openingWidth: 30,
  openingHeight: 22,
  hearthFront: 16,
  hearthSides: 8,
  chimney: 'factory_built',
  surround: 'tile',
  glassDoors: true,
  exteriorAir: false,
  fireboxDepth: 20,
  rumford: false,
  hearthThickness: 4,
  extensionThickness: 2,
  fireboxFloorAbove: 8,
  mantelHeight: 12,
  mantelProjection: 6,
  nearestTrim: 12,
  manufacturerModel: 'Acme FP-36',
};

test.describe('EZD-653 Fireplace tool', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-653-1, AC-EZD-653-2, AC-EZD-653-3 a fireplace places on a wall, every inspector value is one undo step and survives reload; it moves and deletes', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await view(page);
    const floor = (await objects(page)).find((o) => o.type === 'floor')!.id;
    await seedWall(page, floor);

    // AC-1: Fireplaces, Masonry fireplace; click on the wall.
    await page.keyboard.press('f');
    const panel = id(page, 'fixtures-panel');
    await expect(panel.getByText('Fireplaces', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Masonry fireplace', exact: true }).click();
    await expect(panel.getByTestId('fireplace-hint')).toBeVisible();
    await clickAt(page, 120, 2);
    await expect.poll(async () => (await fireplaces(page)).length).toBe(1);
    await saved(page);

    await page.reload();
    await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    const [placed] = await fireplaces(page);
    expectNear(placed!.data.geometry.center, { x: 120, y: 28 });
    expectNear(placed!.data.geometry.axis, { x: -1, y: 0 });
    expect(placed!.data.level).toBe(floor);
    expect(placed!.data.attributes).toEqual(START);

    // AC-2: select it; each field is one undo step.
    await view(page);
    await page.keyboard.press('Escape');
    await clickAt(page, 120, 40);
    await expect.poll(() => selected(page)).toEqual([placed!.id]);
    const inspector = page.locator('[data-inspector-kind="fireplace"]');
    await expect(inspector.getByTestId('inspector-title')).toHaveText('Masonry fireplace');
    const now = async () =>
      (await fireplaces(page)).find((o) => o.id === placed!.id)!.data.attributes;
    const typeIn = async (testId: string, text: string) => {
      const box = inspector.getByTestId(testId);
      await box.fill(text);
      await box.press('Enter');
    };

    await typeIn('fireplace-opening-width', '30');
    await inspector.getByTestId('fireplace-fuel').selectOption('vented_gas');
    await inspector.getByTestId('fireplace-rumford').selectOption('no');
    await expect.poll(now).toMatchObject({ openingWidth: 30, fuel: 'vented_gas', rumford: false });
    // Undo is not taken while a field has focus (isTypingTarget).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(now).toMatchObject({ openingWidth: 30, fuel: 'vented_gas', rumford: null });
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(now).toMatchObject({ openingWidth: 30, fuel: 'wood', rumford: null });
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(now).toEqual(START);

    // Every field, then save and reload.
    await inspector.getByTestId('fireplace-construction').selectOption('factory_built');
    await expect(inspector.getByTestId('inspector-title')).toHaveText('Factory-built fireplace');
    await inspector.getByTestId('fireplace-fuel').selectOption('vented_gas');
    await typeIn('fireplace-opening-width', '30');
    await typeIn('fireplace-opening-height', '22');
    await typeIn('fireplace-hearth-front', '16');
    await typeIn('fireplace-hearth-sides', '8');
    await inspector.getByTestId('fireplace-chimney').selectOption('factory_built');
    await inspector.getByTestId('fireplace-surround').selectOption('tile');
    await inspector.getByTestId('fireplace-glass-doors').check();
    await inspector.getByTestId('fireplace-exterior-air').uncheck();
    await typeIn('fireplace-firebox-depth', '20');
    await inspector.getByTestId('fireplace-rumford').selectOption('no');
    await typeIn('fireplace-hearth-thickness', '4');
    await typeIn('fireplace-extension-thickness', '2');
    await typeIn('fireplace-firebox-floor-above', '8');
    await typeIn('fireplace-mantel-height', `1'`);
    await typeIn('fireplace-mantel-projection', '6');
    await typeIn('fireplace-nearest-trim', '12');
    await typeIn('fireplace-manufacturer-model', 'Acme FP-36');
    await expect.poll(now).toEqual(EDITED);
    // A Code box emptied is Not set again, as its own undo step.
    await typeIn('fireplace-nearest-trim', '');
    await expect.poll(now).toEqual({ ...EDITED, nearestTrim: null });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(now).toEqual(EDITED);
    await saved(page);

    await page.reload();
    await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    const [reloaded] = await fireplaces(page);
    expect(reloaded!.data.attributes).toEqual(EDITED);
    expectNear(reloaded!.data.geometry.center, { x: 120, y: 28 });

    // AC-3: it moves by a drag as a fixture does.
    await view(page);
    await clickAt(page, 120, 40);
    await expect.poll(() => selected(page)).toEqual([placed!.id]);
    await dragFrom(page, { x: 120, y: 40 }, { x: 144, y: 40 });
    await expect
      .poll(async () => (await fireplaces(page))[0]!.data.geometry.center.x, { timeout: 5_000 })
      .toBeGreaterThan(140);
    const [moved] = await fireplaces(page);
    expectNear(moved!.data.geometry.center, { x: 144, y: 28 });
    expect(moved!.data.attributes).toEqual(EDITED);

    // AC-3: Delete removes it like a fixture.
    await clickAt(page, 144, 40);
    await expect.poll(() => selected(page)).toEqual([placed!.id]);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await fireplaces(page)).length).toBe(0);
    await saved(page);
  });
});
