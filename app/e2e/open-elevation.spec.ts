// EZD-3055 (AC-EZD-3055-1, -2, -4; 2.5D build spec "UI requirements > Behavior": "one click from any selected item to
// its elevation"; "Inspector fields", Wall: "open elevation"). Desktop 1600 x 1000, untagged. Each test makes its own
// company with fixture S and its own member. The whole sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts:
// 145 1/2" x 169 1/2" inside; the window on the north wall from 90" to 126"; the north wall run's boxes on its right
// face; four GFCI receptacles on the north wall; the refrigerator receptacle on the east wall, 42 3/4" from its north
// inside end; recessed lights on the ceiling) is seeded on the project's floor through the `__ezdraftEditor` test hook,
// every id made new, walls numbered north 1, east 2, south 3, the south wall's demo part 4, west 5 (as
// elevation-view.spec.ts), and saved. Items are selected by a click on the Plan or in 3D; the button is pressed with
// the mouse. Expected faces: the AC rows and the fixture. AC-EZD-3055-3 (a wall between two rooms) is in
// src/editor/inspector/open-elevation.test.tsx. No import.meta or __dirname (L-017).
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
import { open3dTab } from './helpers/scene-3d';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Point = { x: number; y: number };
type Change = { id: string; value: { type: string; schemaVersion: number; data: unknown } };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Change[]): string[] };
  __ezdraftPlan: { handle: { modelToScreen(p: Point): Point } };
  __ezdraftSelection: { ids(): string[] };
  __ezdraft3d?: { ndcOf(p: [number, number, number]): [number, number] };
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
const EAST = 'Wall 2 · Kitchen';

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

async function backToPlan(page: Page) {
  await tab(page, 'Plan').click();
  await expect(tid(page, 'plan-canvas')).toBeVisible(slow);
}

test.describe('EZD-3055 Open elevation', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3055-1, AC-EZD-3055-2, AC-EZD-3055-4: from the Plan, the north wall, its window, a north cabinet and a north receptacle open the north face selected; the east receptacle opens the east face; a ceiling light has no button', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    await open(page, signInAs);
    const all = await objects(page);
    const wallAt = (l: Line) =>
      all.find((o) => o.type === 'wall' && JSON.stringify({ start: (o.data.geometry as Line).start, end: (o.data.geometry as Line).end }) === JSON.stringify(l))!;
    const north = wallAt(NUMBER_OF[0]![0]);
    const east = wallAt(NUMBER_OF[1]![0]);
    const hostOf = (o: Obj) => (o.data.geometry as { host?: { kind: string; wallId?: string } }).host;
    const window = all.find((o) => o.type === 'opening' && (o.data.attributes as { kind: string }).kind === 'window')!;
    const northDevices = all.filter((o) => o.type === 'device' && hostOf(o)?.wallId === north.id);
    const eastDevice = all.find((o) => o.type === 'device' && hostOf(o)?.wallId === east.id)!;
    const ceiling = all.find((o) => o.type === 'device' && hostOf(o)?.kind === 'ceiling')!;
    // A north base box (base boxes are 24" deep, uppers 12", so 18" off the wall is the base box alone).
    const northBase = all
      .filter((o) => o.type === 'cabinet_box' && hostOf(o)?.wallId === north.id)
      .map((o) => ({ o, g: o.data.geometry as { offset: number }, a: o.data.attributes as { width: number; depth: number } }))
      .find((b) => b.a.depth === 24)!;

    // AC-1: the north wall, clicked in its thickness clear of the window, opens the north face.
    await selectOnPlan(page, { x: 30, y: D + 2.25 }, north.id, 'wall');
    await expect(openButton(page)).toBeVisible();
    await openAndExpect(page, NORTH, north.id);

    // AC-2: the window.
    await backToPlan(page);
    // In the wall's thickness at the window's centre (its stored centre is on the inside face line).
    const winAt = (window.data.geometry as { center: Point }).center;
    await selectOnPlan(page, { x: winAt.x, y: D + 2.25 }, window.id, 'opening');
    await openAndExpect(page, NORTH, window.id);

    // AC-2: a north-wall cabinet.
    await backToPlan(page);
    await selectOnPlan(page, { x: northBase.g.offset + northBase.a.width / 2, y: D - 18 }, northBase.o.id, 'cabinet');
    await openAndExpect(page, NORTH, northBase.o.id);

    // AC-2: a receptacle on the north wall, drawn selected in the elevation.
    const receptacle = northDevices[0]!;
    await backToPlan(page);
    await selectOnPlan(page, (receptacle.data.geometry as { point: Point }).point, receptacle.id, 'device');
    await openAndExpect(page, NORTH, receptacle.id);
    await expect(
      page.locator(`[data-testid="elevation-device"][data-selected="true"]`),
    ).toHaveCount(1);

    // Not the first face: the east wall's receptacle opens wall 2.
    await backToPlan(page);
    await selectOnPlan(page, (eastDevice.data.geometry as { point: Point }).point, eastDevice.id, 'device');
    await openAndExpect(page, EAST, eastDevice.id);

    // AC-4: a ceiling light shows no Open elevation button (its point, on the Ceiling surface).
    await backToPlan(page);
    await page.keyboard.press('Escape');
    await tid(page, 'surface-ceiling').click();
    await clickPlan(page, (ceiling.data.geometry as { point: Point }).point);
    await expect.poll(() => selected(page), slow).toEqual([ceiling.id.toLowerCase()]);
    await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'device');
    await expect(openButton(page)).toHaveCount(0);
  });

  test('AC-EZD-3055-4: from 3D, the north wall picked shows the button, and one click opens its face with it selected', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    await open(page, signInAs);
    const north = (await objects(page)).find(
      (o) => o.type === 'wall' && (o.data.attributes as { number?: number }).number === 1,
    )!;
    await open3dTab(page);
    // EZD-3072: selections show only with finishes on.
    await tid(page, 'scene-3d-finishes').click();
    await expect(tid(page, 'scene-3d-finishes')).toHaveAttribute('aria-pressed', 'true');
    // The Ceiling layer off (the kitchen's ceiling covers the room from above), then a point on the north wall's inside
    // face (y = D), high and clear of the window and the upper cabinets, as scene-3d-finish.spec.ts picks a wall.
    await tid(page, 'scene-3d-layer-eye-ceiling').click();
    await expect(tid(page, 'scene-3d-layer-ceiling')).toHaveAttribute('data-visible', 'false');
    const rect = await tid(page, 'scene-3d-surface').boundingBox();
    if (!rect) throw new Error('no 3D surface');
    const [x, y] = await page.evaluate(
      (q) => (window as unknown as Win).__ezdraft3d!.ndcOf(q),
      [40, D - 0.5, 92] as [number, number, number],
    );
    await page.mouse.click(rect.x + ((x + 1) / 2) * rect.width, rect.y + ((1 - y) / 2) * rect.height);
    await expect.poll(() => selected(page), slow).toEqual([north.id.toLowerCase()]);
    await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'wall');
    const button = openButton(page);
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('type', 'button');
    await openAndExpect(page, NORTH, north.id);
  });
});
