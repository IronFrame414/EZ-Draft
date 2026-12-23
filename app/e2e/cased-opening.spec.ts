// EZD-3062 (AC-EZD-3062-3, -4; 2.5D build spec "Input and editing > Placement behavior", "Model data > Opening" kind
// cased opening; vault/build/assumptions/EZD-3062.md). Desktop, untagged. The test makes its own company with fixture S
// and its own member; helpers are copies of garage-door.spec.ts. The drawing (no leaf, no arc) and the placement numbers
// are checked by packages/geometry/src/openings/click-placement.test.ts and app/src/editor/tools/cased-opening-tool.test.ts;
// here a cased opening is placed from the rail on a wall, taken back by one undo, placed again, and reloaded.
// No import.meta or __dirname (L-017).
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

const offsetOf = (o: Obj) => (o.data as { geometry: { offset: number } }).geometry.offset;

test.describe('EZD-3062 cased openings', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3062-3, -4: a cased opening placed from the rail centres at the click, is one undo step and survives reload', async ({
    page,
    signInAs,
  }) => {
    // The Cased opening tool sits just before Garage door at the end of the rail; the window is tall enough to show it.
    await page.setViewportSize({ width: 1600, height: 1300 });
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const wallId = await addGarage(page);
    await view(page);

    await expect(tool(page, 'cased-opening')).toHaveAttribute('aria-label', 'Cased opening');
    await tool(page, 'cased-opening').click();
    await expect(tool(page, 'cased-opening')).toHaveAttribute('aria-pressed', 'true');
    const p = await at(page, 100, 2);
    await page.mouse.move(p.x, p.y);
    await expect(id(page, 'opening-preview')).toBeVisible();
    await page.mouse.click(p.x, p.y);
    await expect.poll(async () => (await openings(page)).length).toBe(1);
    const [first] = await openings(page);
    expect(geometry(first!).hostWallId).toBe(wallId);
    expect(offsetOf(first!)).toBeCloseTo(100, 3);
    expect(attrs(first!)).toMatchObject({ kind: 'cased_opening', width: 36, swing: null, hand: null, sillHeight: 0 });

    // One undo takes the placement back.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await openings(page)).length).toBe(0);

    await tool(page, 'cased-opening').click();
    await page.mouse.move(p.x, p.y);
    await expect(id(page, 'opening-preview')).toBeVisible();
    await page.mouse.click(p.x, p.y);
    await expect.poll(async () => (await openings(page)).length).toBe(1);
    const [placed] = await openings(page);
    await expect(id(page, 'inspector')).toHaveAttribute('data-opening-kind', 'cased_opening');

    await saved(page);
    await page.reload();
    await openReady(page, ids.P1);
    await expect.poll(async () => (await openings(page)).length).toBe(1);
    const [again] = await openings(page);
    expect(again!.id).toBe(placed!.id);
    expect(offsetOf(again!)).toBeCloseTo(100, 3);
    expect(attrs(again!)).toMatchObject({ kind: 'cased_opening', width: 36, swing: null, hand: null, sillHeight: 0 });
  });
});
