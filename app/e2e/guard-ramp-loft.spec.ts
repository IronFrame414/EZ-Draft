// EZD-647 (AC-EZD-647-1, -2, -3; phase-57 EZD-647; gestures and starting values: vault/build/assumptions/EZD-647.md).
// Local stack, real sign-in (helpers are copies of stair.spec.ts). The test makes its own company with fixture S and
// its own member. Expected values worked by hand: model (0,0) at region px (96, 96), 2 px per inch.
// - R, a click at (0,0) and 12'6" by 10' draw the room x 0 to 150, y -120 to 0 (pool-spa.spec.ts).
// - Guard: clicks at (200,-20), (260,-20), (260,-80), then a double-click on (260,-80): one guard through those three
//   points.
// - Ramp: a drag from (300,-20) to (336,-20) draws the bottom edge; a click at (310,-92) is 72" below it, so the ramp
//   is (300,-20), (336,-20), (336,-92), (300,-92): 36" wide, 72" run, rise 72 / 12 = 6" (1:12).
// - Loft: a drag from (24,-24) to (108,-84) inside the room: (24,-84), (108,-84), (108,-24), (24,-24), over the room.
// Clicks land on screen pixels, so points are checked to the nearest inch.
// EZD-2075: this test failed on the GitHub runner at the ramp count (CI run 47584426789); the fault was the app's
// (app/src/editor/plan/input.ts), so nothing here changed but this note.
// - AC-EZD-2075-3: this is the test that must pass in the CI gate on the ticket's commit (Linux Chromium, where the
//   guard's double-click made the ramp's drag a browser drag) and 10 runs in a row on the Mac with one busy process
//   per core (--repeat-each=10 --workers=1).
// - AC-EZD-2075-4 (the gate passes): the gate's e2e stage runs this test.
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

type Data = {
  geometry: { points?: Point[]; boundary?: Point[] };
  status: string;
  level: string;
  attributes: Record<string, unknown>;
};
type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[] };
  __ezdraftSelection: { ids(): string[] };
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
const ofType = async (page: Page, type: string) =>
  (await objects(page))
    .filter((o) => o.type === type)
    .map((o) => ({ id: o.id, data: o.data as unknown as Data }));
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());

function expectNear(got: Point, want: Point) {
  expect(got.x).toBeCloseTo(want.x, 0);
  expect(got.y).toBeCloseTo(want.y, 0);
}

const near = (got: Point[] | undefined, want: Point[]) => {
  expect(got).toHaveLength(want.length);
  want.forEach((w, k) => expectNear(got![k]!, w));
};

test.describe('EZD-647 Guard, ramp and loft tools', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-647-1, AC-EZD-647-2, AC-EZD-647-3 a guard, a ramp and a loft place and survive reload; loft edits undo one at a time', async ({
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

    // The room.
    await page.keyboard.press('r');
    await expect(page.locator('[data-rail-tool="room-rect"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await clickAt(page, 0, 0);
    await page.keyboard.type('12\'6"');
    await page.keyboard.press('Tab');
    await page.keyboard.type("10'");
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await ofType(page, 'room')).length).toBe(1);
    const room = (await ofType(page, 'room'))[0]!.id;
    await page.keyboard.press('Escape');

    // AC-1: Guard, three clicks and a double-click.
    await page.keyboard.press('f');
    const panel = id(page, 'fixtures-panel');
    await expect(panel.getByText('Stairs and rails')).toBeVisible();
    await panel.getByRole('button', { name: 'Guard', exact: true }).click();
    await expect(panel.getByTestId('guard-hint')).toBeVisible();
    await clickAt(page, 200, -20);
    await clickAt(page, 260, -20);
    await clickAt(page, 260, -80);
    const end = await at(page, 260, -80);
    await page.mouse.dblclick(end.x, end.y);
    await expect.poll(async () => (await ofType(page, 'guard')).length).toBe(1);

    // AC-2: Ramp, the bottom edge by drag, then its run.
    await panel.getByRole('button', { name: 'Ramp', exact: true }).click();
    await expect(panel.getByTestId('ramp-hint')).toBeVisible();
    await dragFrom(page, { x: 300, y: -20 }, { x: 336, y: -20 });
    await clickAt(page, 310, -92);
    await expect.poll(async () => (await ofType(page, 'ramp')).length).toBe(1);

    // AC-3: Loft, dragged inside the room.
    await panel.getByRole('button', { name: 'Loft', exact: true }).click();
    await expect(panel.getByTestId('loft-hint')).toBeVisible();
    await dragFrom(page, { x: 24, y: -24 }, { x: 108, y: -84 });
    await expect.poll(async () => (await ofType(page, 'loft')).length).toBe(1);
    await saved(page);

    await page.reload();
    await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    const [guard] = await ofType(page, 'guard');
    near(guard!.data.geometry.points, [
      { x: 200, y: -20 },
      { x: 260, y: -20 },
      { x: 260, y: -80 },
    ]);
    expect(guard!.data.level).toBe(floor);
    expect(guard!.data.attributes).toEqual({
      height: 36,
      infill: 'balusters',
      largestOpening: null,
      dropHeight: null,
      existingSound: null,
    });
    const [ramp] = await ofType(page, 'ramp');
    near(ramp!.data.geometry.boundary, [
      { x: 300, y: -20 },
      { x: 336, y: -20 },
      { x: 336, y: -92 },
      { x: 300, y: -92 },
    ]);
    expect(ramp!.data.attributes).toMatchObject({ servesEgressDoor: false, handrails: 'none' });
    expect(ramp!.data.attributes.width as number).toBeCloseTo(36, 0);
    expect(ramp!.data.attributes.run as number).toBeCloseTo(72, 0);
    expect(ramp!.data.attributes.rise as number).toBeCloseTo(6, 1);
    const [loft] = await ofType(page, 'loft');
    near(loft!.data.geometry.boundary, [
      { x: 24, y: -84 },
      { x: 108, y: -84 },
      { x: 108, y: -24 },
      { x: 24, y: -24 },
    ]);
    expect(loft!.data.attributes).toEqual({
      roomId: room,
      clearHeightAbove: 84,
      clearHeightBelow: 84,
      access: 'stair',
      sleepingLoft: false,
    });

    // AC-3: select the loft; each inspector edit is one undo step.
    await view(page);
    await page.keyboard.press('Escape');
    await clickAt(page, 66, -54);
    await expect.poll(() => selected(page)).toEqual([loft!.id]);
    const inspector = page.locator('[data-inspector-kind="loft"]');
    await expect(inspector.getByTestId('inspector-title')).toHaveText('Loft');
    const now = async () =>
      (await ofType(page, 'loft')).find((o) => o.id === loft!.id)!.data.attributes;
    await inspector.getByTestId('loft-access').selectOption('ladder');
    await inspector.getByTestId('loft-sleeping').check();
    const box = inspector.getByTestId('loft-clear-above');
    await box.fill('36');
    await box.press('Enter');
    await expect
      .poll(now)
      .toMatchObject({ access: 'ladder', sleepingLoft: true, clearHeightAbove: 36 });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(now)
      .toMatchObject({ access: 'ladder', sleepingLoft: true, clearHeightAbove: 84 });
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(now)
      .toMatchObject({ access: 'ladder', sleepingLoft: false, clearHeightAbove: 84 });
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(now)
      .toMatchObject({ access: 'stair', sleepingLoft: false, clearHeightAbove: 84 });
    await saved(page);
  });
});
