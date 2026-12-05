// EZD-645 (AC-EZD-645-1, -2, -3; phase-57 EZD-645; gesture and starting values: vault/build/assumptions/EZD-645.md).
// Local stack, real sign-in (as pool-spa.spec.ts, whose helpers these are copies of). The test makes its own company
// with fixture S and its own member. Expected values worked by hand: model (0,0) at region px (96, 96), 2 px per inch.
// Stair chosen, a click at (60,-200) then one at (60,-20) places a stair with its bottom nosing middle at (60,-200)
// going up +y (axis (0,1)); 14 risers with 10" treads make its outline x 42 to 78, y -200 to -70 (130" run), so a
// click at (60,-150) picks it. Clicks land on screen pixels, so points are checked to the nearest inch. A drag from
// (60,-150) to (84,-150) moves it 24" east: its nosing to (84,-200).
import type { Point } from '@ezdraft/geometry';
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
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[] };
  __ezdraftSelection: { ids(): string[] };
};
type StairData = {
  geometry: { point: Point; axis: Point };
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
const stairs = async (page: Page) =>
  (await objects(page))
    .filter((o) => o.type === 'stair')
    .map((o) => ({ id: o.id, data: o.data as unknown as StairData }));
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());

function expectNear(got: Point, want: Point) {
  expect(got.x).toBeCloseTo(want.x, 0);
  expect(got.y).toBeCloseTo(want.y, 0);
}

const START = {
  shape: 'straight',
  width: 36,
  riserCount: 14,
  riserHeight: 7.75,
  treadDepth: 10,
  solidRisers: true,
  handrails: 'one_side',
  headroom: 80,
  topLanding: 36,
  bottomLanding: 36,
  location: 'interior',
  nosingProjection: null,
  handrailHeight: null,
  handrailProfile: null,
  underStairEnclosed: null,
  existingHandrailSound: null,
};

// Every value changed once, as the inspector writes it.
const EDITED = {
  shape: 'winder',
  width: 42,
  riserCount: 13,
  riserHeight: 7.5,
  treadDepth: 11,
  solidRisers: false,
  handrails: 'both_sides',
  headroom: 84,
  topLanding: 40,
  bottomLanding: 48,
  location: 'exterior',
  nosingProjection: 1,
  handrailHeight: 36,
  handrailProfile: 'type_1_non_round',
  underStairEnclosed: true,
  existingHandrailSound: false,
};

test.describe('EZD-645 Stair tool', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-645-1, AC-EZD-645-2, AC-EZD-645-3 a stair places, every inspector value is one undo step and survives reload; it moves and deletes', async ({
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

    // AC-1: Stairs and rails, Stair; click the bottom nosing, then the direction going up.
    await page.keyboard.press('f');
    const panel = id(page, 'fixtures-panel');
    await expect(panel.getByText('Stairs and rails')).toBeVisible();
    await panel.getByRole('button', { name: 'Stair', exact: true }).click();
    await expect(panel.getByTestId('stair-hint')).toBeVisible();
    await clickAt(page, 60, -200);
    await clickAt(page, 60, -20);
    await expect.poll(async () => (await stairs(page)).length).toBe(1);
    await saved(page);

    await page.reload();
    await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    const [placed] = await stairs(page);
    expectNear(placed!.data.geometry.point, { x: 60, y: -200 });
    expectNear(placed!.data.geometry.axis, { x: 0, y: 1 });
    expect(placed!.data.level).toBe(floor);
    expect(placed!.data.attributes).toEqual(START);

    // AC-2: select it; each field is one undo step.
    await view(page);
    await page.keyboard.press('Escape');
    await clickAt(page, 60, -150);
    await expect.poll(() => selected(page)).toEqual([placed!.id]);
    const inspector = page.locator('[data-inspector-kind="stair"]');
    await expect(inspector.getByTestId('inspector-title')).toHaveText('Stair');
    const now = async () => (await stairs(page)).find((o) => o.id === placed!.id)!.data.attributes;
    const typeIn = async (testId: string, text: string) => {
      const box = inspector.getByTestId(testId);
      await box.fill(text);
      await box.press('Enter');
    };

    await typeIn('stair-width', '42');
    await inspector.getByTestId('stair-handrails').selectOption('both_sides');
    await inspector.getByTestId('stair-handrail-profile').selectOption('type_1_non_round');
    await expect
      .poll(now)
      .toMatchObject({ width: 42, handrails: 'both_sides', handrailProfile: 'type_1_non_round' });
    // Undo is not taken while a field has focus (isTypingTarget).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(now)
      .toMatchObject({ width: 42, handrails: 'both_sides', handrailProfile: null });
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(now).toMatchObject({ width: 42, handrails: 'one_side', handrailProfile: null });
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(now).toEqual(START);

    // Every field, then save and reload.
    await inspector.getByTestId('stair-shape').selectOption('winder');
    await typeIn('stair-width', '42');
    await typeIn('stair-risers', '13');
    await typeIn('stair-riser-height', '7 1/2');
    await typeIn('stair-tread-depth', '11');
    await inspector.getByTestId('stair-solid-risers').uncheck();
    await inspector.getByTestId('stair-handrails').selectOption('both_sides');
    await typeIn('stair-headroom', `7'`);
    await typeIn('stair-top-landing', '40');
    await typeIn('stair-bottom-landing', `4'`);
    await inspector.getByTestId('stair-location').selectOption('exterior');
    await typeIn('stair-nosing-projection', '1');
    await typeIn('stair-handrail-height', '36');
    await inspector.getByTestId('stair-handrail-profile').selectOption('type_1_non_round');
    await inspector.getByTestId('stair-under-enclosed').selectOption('yes');
    await inspector.getByTestId('stair-existing-handrail-sound').selectOption('no');
    await expect.poll(now).toEqual(EDITED);
    await saved(page);

    await page.reload();
    await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    const [reloaded] = await stairs(page);
    expect(reloaded!.data.attributes).toEqual(EDITED);
    expectNear(reloaded!.data.geometry.point, { x: 60, y: -200 });

    // AC-3: it moves by a drag as a fixture does. With 13 risers of 11" its outline is x 39 to 81, y -200 to -68.
    await view(page);
    await clickAt(page, 60, -150);
    await expect.poll(() => selected(page)).toEqual([placed!.id]);
    await dragFrom(page, { x: 60, y: -150 }, { x: 84, y: -150 });
    await expect
      .poll(async () => (await stairs(page))[0]!.data.geometry.point.x, { timeout: 5_000 })
      .toBeGreaterThan(80);
    const [moved] = await stairs(page);
    expectNear(moved!.data.geometry.point, { x: 84, y: -200 });
    expect(moved!.data.attributes).toEqual(EDITED);

    // AC-3: Delete removes it like a fixture.
    await clickAt(page, 84, -150);
    await expect.poll(() => selected(page)).toEqual([placed!.id]);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await stairs(page)).length).toBe(0);
    await saved(page);
  });
});
