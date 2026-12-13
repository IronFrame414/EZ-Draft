// EZD-650 (AC-EZD-650-1; phase-57 EZD-650 "Garage door as a third kind in the door and window tool, hosted on a wall
// like a door, with no swing. Inspector ... under Code: glazed, design pressure, product approval number, automatic
// opener"; vault/build/assumptions/EZD-650.md). Desktop, untagged. The test makes its own company with fixture S and
// its own member; helpers are copies of door-window-tools.spec.ts. The drawing list items (the wall gap and the dashed
// line, no arc) are checked by packages/geometry/src/drawing/garage-door-drawing.test.ts; here the garage door is
// placed from the rail on a wall, given its Code values, and reloaded. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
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

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  return { ids, user };
}

const id = (page: Page, testId: string) => page.getByTestId(testId);
const tool = (page: Page, which: string) => page.locator(`[data-rail-tool="${which}"]`);

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

// Model (0, 0) at region px (128, 600); 2 px per inch, so the 24 ft wall is 576 px long.
async function view(page: Page) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -64, y: 300, ppi: 2 }),
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 })),
    )
    .toEqual({ x: 128, y: 600 });
}

async function at(page: Page, x: number, y: number): Promise<Point> {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: box.x + s.x, y: box.y + s.y };
}

// A closed 24 by 20 foot garage: walls (0,0) (288,0) (288,240) (0,240); returns the first wall's id.
async function addGarage(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const pts: Point[] = [
    { x: 0, y: 0 },
    { x: 288, y: 0 },
    { x: 288, y: 240 },
    { x: 0, y: 240 },
  ];
  const changes = pts.map((start, i) => {
    const made = createWallData({ start, end: pts[(i + 1) % 4]!, level, thicknessSide: 'right' });
    if (!made.ok) throw new Error('wall data');
    return {
      id: crypto.randomUUID(),
      value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
    };
  });
  await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), changes);
  return changes[0]!.id;
}

const openings = async (page: Page) =>
  (await page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects())).filter(
    (o) => o.type === 'opening',
  );
const attrs = (o: Obj) => (o.data as { attributes: Record<string, unknown> }).attributes;
const geometry = (o: Obj) => (o.data as { geometry: { center: Point; hostWallId: string } }).geometry;
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

test.describe('EZD-650 garage doors', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-650-1: a 16 ft garage door placed from the rail hosts on the wall, takes its Code values and survives reload', async ({
    page,
    signInAs,
  }) => {
    // The Garage door tool is the last rail tool; at 1600 x 1000 it is under More tools, so the window is tall enough
    // to show it.
    await page.setViewportSize({ width: 1600, height: 1300 });
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const wallId = await addGarage(page);
    await view(page);

    // The rail's Garage door tool, the last tool, with no key.
    await expect(tool(page, 'garage-door')).toHaveAttribute('aria-label', 'Garage door');
    await tool(page, 'garage-door').click();
    await expect(tool(page, 'garage-door')).toHaveAttribute('aria-pressed', 'true');
    const p = await at(page, 144, 2);
    await page.mouse.move(p.x, p.y);
    await expect(id(page, 'opening-preview')).toBeVisible();
    await page.mouse.click(p.x, p.y);
    await expect.poll(async () => (await openings(page)).length).toBe(1);
    const [placed] = await openings(page);
    expect(geometry(placed!).hostWallId).toBe(wallId);
    expect(attrs(placed!)).toMatchObject({ kind: 'garage_door', width: 192, swing: null, hand: null, number: 1 });

    // Its inspector: the opening's, titled in the door series, then its Code fields.
    await expect(id(page, 'inspector')).toHaveAttribute('data-opening-kind', 'garage_door');
    await expect(id(page, 'inspector-title')).toHaveText('Garage door 1');
    await expect(id(page, 'garage-door-code')).toContainText('Automatic opener');
    await id(page, 'garage-door-glazed').selectOption('yes');
    await id(page, 'garage-door-opener').selectOption('yes');
    await expect
      .poll(async () => {
        const a = attrs((await openings(page))[0]!);
        return [a.glazed, a.opener];
      })
      .toEqual([true, true]);

    await saved(page);
    await page.reload();
    await openReady(page, ids.P1);
    await expect.poll(async () => (await openings(page)).length).toBe(1);
    const [again] = await openings(page);
    expect(again!.id).toBe(placed!.id);
    expect(attrs(again!)).toMatchObject({ kind: 'garage_door', width: 192, glazed: true, opener: true, number: 1 });
  });
});
