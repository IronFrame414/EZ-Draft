// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1, -2, -5). Local stack, real sign-in (as fixtures-tool.spec.ts). Expected
// values worked by hand: the view puts model (0, 0) at canvas (128, 384) at 8/3 px per inch, so the 10 px capture is
// 3.75". A 10' wall drawn from (150, 0) to (270, 0) lies right of the panel. A click 1.5" off its line places the
// shower head or handle on it, centred under the click along the wall (x 180 and 240) with its axis along the wall;
// a click 60" away places nothing. Deleting the wall leaves both where they stand with no host (flagged).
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const EDITOR = ['view_projects', 'edit_model'];

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[] };
};
type Geometry = { center: Point; axis: Point; hostWallId: string | null };

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');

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
const moveTo = async (page: Page, x: number, y: number) => {
  const p = await at(page, x, y);
  await page.mouse.move(p.x, p.y);
};
const ofType = async (page: Page, type: string) =>
  (await page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects())).filter(
    (o) => o.type === type,
  );
const geometry = (o: Obj) => o.data.geometry as Geometry;
const kindOf = (o: Obj) => (o.data.attributes as { kind: string }).kind;

test.describe('EZD-2044 Shower head and shower handle', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2044-1, AC-EZD-2044-2, AC-EZD-2044-5 each places on its own on a wall, never in open floor, and stays when its wall is deleted', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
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

    await page.keyboard.press('w');
    await clickAt(page, 150, 0);
    await moveTo(page, 210, 0);
    await page.keyboard.type("10'");
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await ofType(page, 'wall')).length).toBe(1);
    const [wall] = await ofType(page, 'wall');

    await page.keyboard.press('f');
    const panel = id(page, 'fixtures-panel');
    await panel.getByRole('button', { name: 'Shower head' }).click();
    await expect(id(page, 'fixture-height')).toHaveValue(`6' 8"`);
    await expect(id(page, 'fixture-facing')).toHaveCount(0);
    await clickAt(page, 180, 1.5);
    await expect.poll(async () => (await ofType(page, 'fixture')).length).toBe(1);

    // Open floor: nothing is placed.
    await panel.getByRole('button', { name: 'Shower handle' }).click();
    await expect(id(page, 'fixture-height')).toHaveValue(`4' 0"`);
    await clickAt(page, 240, 60);
    await clickAt(page, 240, -1.5);
    await expect.poll(async () => (await ofType(page, 'fixture')).length).toBe(2);

    const fixtures = await ofType(page, 'fixture');
    const head = fixtures.find((o) => kindOf(o) === 'shower_head')!;
    const handle = fixtures.find((o) => kindOf(o) === 'shower_handle')!;
    expect(head.data.attributes).toMatchObject({ height: 80, width: 6, depth: 6 });
    expect(handle.data.attributes).toMatchObject({ height: 48 });
    for (const [o, x] of [
      [head, 180],
      [handle, 240],
    ] as const) {
      const g = geometry(o);
      expect(g.hostWallId).toBe(wall.id);
      expect(g.center.x).toBeCloseTo(x, 6);
      expect(Math.abs(g.axis.x)).toBeCloseTo(1, 9);
    }
    // On opposite faces: one above the wall line, one below.
    expect(geometry(head).center.y).toBeGreaterThan(0);
    expect(geometry(handle).center.y).toBeLessThan(0);
    const before = { head: geometry(head).center, handle: geometry(handle).center };

    // Delete the wall: both stay where they stand, flagged.
    await page.keyboard.press('Escape');
    await clickAt(page, 165, 0);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await ofType(page, 'wall')).length).toBe(0);
    const after = await ofType(page, 'fixture');
    expect(after).toHaveLength(2);
    for (const o of after) {
      expect(geometry(o).hostWallId).toBeNull();
      expect(geometry(o).center).toEqual(kindOf(o) === 'shower_head' ? before.head : before.handle);
    }
  });
});
