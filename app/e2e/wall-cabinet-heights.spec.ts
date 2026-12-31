// EZD-3063 (AC-EZD-3063-1, -3, -4; 2.5D build spec "Input and editing > Inspector fields", Wall: "base cabinet height,
// wall cabinet top, open elevation"). Desktop 1600 x 1000, untagged. Each test makes its own company with fixture S and
// its own member; the whole sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts) is seeded on the
// project's floor through the `__ezdraftEditor` test hook as e2e/open-elevation.spec.ts seeds it (walls numbered north
// 1, east 2), and saved. The north wall is selected by a click on the Plan in its thickness; the fields are typed and
// the button pressed with the mouse. Expected values: the AC rows (90 moves the north wall cabinets' top; "abc" is
// refused with the inspector's length message; one click shows the wall's elevation). The cabinet spans the wall's
// values give are checked in src/editor/inspector/kinds/wall-cabinet-heights.test.tsx. No import.meta or __dirname
// (L-017).
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import type { Page } from '@playwright/test';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Point = { x: number; y: number };
type Change = { id: string; value: { type: string; schemaVersion: number; data: unknown } };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Change[]): string[] };
  __ezdraftPlan: { handle: { modelToScreen(p: Point): Point } };
  __ezdraftSelection: { ids(): string[] };
};

const tid = (page: Page, testId: string) => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const slow = { timeout: 30_000 };
const W = 145.5;
const D = 169.5;
type Line = { start: Point; end: Point };
const NUMBER_OF: [Line, number][] = [
  [{ start: { x: 0, y: D }, end: { x: W, y: D } }, 1],
  [{ start: { x: W, y: 0 }, end: { x: W, y: D } }, 2],
  [{ start: { x: 90, y: 0 }, end: { x: W, y: 0 } }, 3],
  [{ start: { x: 0, y: 0 }, end: { x: 90, y: 0 } }, 4],
  [{ start: { x: 0, y: 0 }, end: { x: 0, y: D } }, 5],
];
const NORTH = 'Wall 1 · Kitchen';

async function open(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', slow);
  const made = await seedKitchen(page);
  // The plan framed on the kitchen (the zoom stack's Fit).
  await tid(page, 'zoom-stack').getByRole('button').nth(2).click();
  return made;
}

// The whole sample kitchen with new ids on the open floor, walls numbered; returns the new ids by old id once saved.
async function seedKitchen(page: Page): Promise<Map<string, string>> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const model = sampleKitchenModel();
  const newId = new Map(model.map((o) => [o.id, crypto.randomUUID()]));
  const remap = (data: unknown): Record<string, unknown> => {
    let s = JSON.stringify(data);
    for (const [from, to] of newId) s = s.split(from).join(to);
    return JSON.parse(s) as Record<string, unknown>;
  };
  const changes: Change[] = [];
  const want: Record<string, number> = {};
  for (const o of model) {
    if (o.type === 'floor') continue;
    const data: Record<string, unknown> = { ...remap(o.data), level };
    const objectId = newId.get(o.id)!;
    if (o.type === 'wall') {
      const g = data.geometry as Line;
      const n = NUMBER_OF.find(([l]) => JSON.stringify(l) === JSON.stringify({ start: g.start, end: g.end }))![1];
      data.attributes = { ...(data.attributes as object), number: n };
      want[objectId] = n;
    }
    changes.push({ id: objectId, value: { type: o.type, schemaVersion: o.schema_version, data } });
  }
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), changes);
  await expect
    .poll(
      () =>
        page.evaluate((w) => {
          const objects = (window as unknown as Win).__ezdraftEditor.objects();
          return Object.entries(w).every(([wallId, n]) => {
            const o = objects.find((x) => x.id.toLowerCase() === wallId.toLowerCase());
            return (o?.data.attributes as { number?: unknown } | undefined)?.number === n;
          });
        }, want),
      slow,
    )
    .toBe(true);
  return newId;
}

// The kitchen's objects as the page holds them (new ids).
const objects = (page: Page) => page.evaluate(() => (window as unknown as Win).__ezdraftEditor.objects());
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraftSelection.ids().map((x) => x.toLowerCase()));

async function clickPlan(page: Page, p: Point) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate((q) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(q), p);
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

// Selects the object by a click on the Plan at `p` (Escape first drops the last selection).
async function selectOnPlan(page: Page, p: Point, id: string, kind: string) {
  await page.keyboard.press('Escape');
  await clickPlan(page, p);
  await expect.poll(() => selected(page), slow).toEqual([id.toLowerCase()]);
  if (kind === 'cabinet') await expect(tid(page, 'cabinet-fields')).toBeVisible();
  else await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', kind);
}

const openButton = (page: Page) => page.getByRole('button', { name: 'Open elevation', exact: true });

async function openAndExpect(page: Page, title: string, id: string) {
  await openButton(page).click();
  await expect(tid(page, 'elevation-title')).toHaveText(title, slow);
  await expect(tab(page, 'Plan')).not.toHaveAttribute('aria-current', 'page');
  // The item stays selected.
  expect(await selected(page)).toEqual([id.toLowerCase()]);
}

const REFUSED = 'Use 12\'6", 12\' 6 1/2", 150" or 12.5\'';
const heightsOf = (o: Obj) => (o.data.attributes as { cabinetHeights?: unknown }).cabinetHeights;

test.describe('EZD-3063 wall inspector cabinet heights and Open elevation', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3063-1, AC-EZD-3063-3, AC-EZD-3063-4: the north wall shows 34 1/2" and 84"; 90 sets its wall cabinet top; "abc" is refused; one click opens its elevation', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    await open(page, signInAs);
    const wallAt = (all: Obj[], l: Line) =>
      all.find(
        (o) =>
          o.type === 'wall' &&
          JSON.stringify({ start: (o.data.geometry as Line).start, end: (o.data.geometry as Line).end }) ===
            JSON.stringify(l),
      )!;
    const north = wallAt(await objects(page), NUMBER_OF[0]![0]);
    const northNow = async () => wallAt(await objects(page), NUMBER_OF[0]![0]);

    // Clicked in its thickness clear of the window.
    await selectOnPlan(page, { x: 30, y: D + 2.25 }, north.id, 'wall');
    const base = tid(page, 'inspector-base-cabinet-height');
    const top = tid(page, 'inspector-wall-cabinet-top');
    await expect(base).toHaveValue('34 1/2"');
    await expect(top).toHaveValue('84"');
    await expect(base).toHaveAccessibleName('Base cabinet height');
    await expect(top).toHaveAccessibleName('Wall cabinet top');

    // AC-3: "abc" is refused with the inspector's message; the wall is unchanged.
    await top.fill('abc');
    await top.press('Enter');
    await expect(tid(page, 'inspector-wall-cabinet-top-error')).toHaveText(REFUSED);
    expect(heightsOf(await northNow())).toBeUndefined();

    // AC-1: 90 sets the north wall's wall cabinet top (its base height kept).
    await top.fill('90');
    await top.press('Enter');
    await expect.poll(async () => heightsOf(await northNow()), slow).toEqual({ base: 34.5, wallTop: 90 });
    await expect(top).toHaveValue('90"');
    await expect(tid(page, 'inspector-wall-cabinet-top-error')).toHaveCount(0);

    // AC-3: 2'10 1/2 is 34 1/2 in the base field.
    await base.fill("2'10 1/2");
    await base.press('Enter');
    await expect.poll(async () => heightsOf(await northNow()), slow).toEqual({ base: 34.5, wallTop: 90 });
    await expect(base).toHaveValue('34 1/2"');

    // AC-4: one click shows the Elevation screen on the north wall, still selected.
    await openAndExpect(page, NORTH, north.id);
  });
});
