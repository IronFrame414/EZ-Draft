// EZD-3067 (AC-EZD-3067-1 to -3; 2.5D build spec "Screen layout": "Status bar: snap, cursor position in feet and
// inches, model counts", "Behavior": "While a wall is being drawn, the hint bar shows the typed or measured length
// live"). Desktop 1600 x 1000. Every test makes its own company (never tenant 1) with fixture S and its own member,
// as status-bar.spec.ts. The canvas is driven through the `__ezdraftPlan` and `__ezdraftEditor` test hooks. No
// import.meta or __dirname (L-017).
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
import { commitsAfter, stableCommits, traceCommits } from '../test-harness/e2e/commits';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const EDITOR = ['view_projects', 'edit_model'];

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, EDITOR as never);
  return { ids, user };
}

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[] };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');
const counts = (page: Page) => id(page, 'status-counts');
const measured = (page: Page) => id(page, 'typed-bar-measured');

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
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
const moveTo = async (page: Page, x: number, y: number) => {
  const p = await at(page, x, y);
  await page.mouse.move(p.x, p.y);
};
const walls = async (page: Page): Promise<Obj[]> =>
  (await page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects())).filter(
    (o) => o.type === 'wall',
  );

// The counts item's walls, openings, cabinets and devices.
async function readCounts(page: Page): Promise<number[]> {
  const v = await counts(page).getAttribute('data-counts');
  return (v ?? '').split(',').map(Number);
}

// A clear part of the plan, at 4 px per inch; the 1/2" snap increment, so 34 1/2" is a snapped point.
async function startWall(page: Page) {
  await page.evaluate((v) => (window as unknown as Window2).__ezdraftPlan.handle.setView(v), {
    x: -48,
    y: 400,
    ppi: 4,
  });
  await id(page, 'status-snap').click();
  await id(page, 'status-snap-popover').locator('[role="radio"][data-value="0.5"]').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('w');
  await expect(id(page, 'typed-bar-label')).toHaveText('Length');
  await clickAt(page, 0, 360);
}

test.describe('EZD-3067 status bar counts and the live length', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3067-1 the wall count rises by one on a new wall and falls by one on undo', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await expect(counts(page)).toBeVisible();
    const before = await readCounts(page);
    expect(before[0]).toBe((await walls(page)).length);
    await startWall(page);
    await clickAt(page, 150, 360);
    await page.keyboard.press('Escape');
    await expect(counts(page)).toHaveAttribute(
      'data-counts',
      [before[0]! + 1, ...before.slice(1)].join(','),
    );
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(counts(page)).toHaveAttribute('data-counts', before.join(','));
  });

  test('AC-EZD-3067-2 the bar shows the measured length live, with no React commit', async ({
    page,
    signInAs,
  }) => {
    await traceCommits(page);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await startWall(page);
    await moveTo(page, 150, 360);
    await expect(measured(page)).toHaveText(`12' 6"`);
    await moveTo(page, 34.5, 360);
    await expect(measured(page)).toHaveText(`2' 10 1/2"`);
    const before = await stableCommits(page);
    for (let i = 1; i <= 4; i++) await moveTo(page, 34.5 + 12 * i, 360);
    await expect(measured(page)).toHaveText(`6' 10 1/2"`);
    const after = await stableCommits(page);
    expect(await commitsAfter(page, before)).toEqual([]);
    expect(after).toBe(before);
  });

  test('AC-EZD-3067-3 typed 12\'6 shows in the bar and Enter places the corner 150" along the cursor', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const start = (await walls(page)).length;
    await startWall(page);
    await moveTo(page, 40, 360);
    await expect(measured(page)).toHaveText(`3' 4"`);
    await page.keyboard.type("12'6");
    await expect(id(page, 'typed-bar-typed')).toHaveText("12'6");
    await expect(measured(page)).toBeHidden();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await walls(page)).length).toBe(start + 1);
    const made = (await walls(page)).find((w) => {
      const g = w.data.geometry as { start: Point };
      return Math.abs(g.start.x) < 1e-9 && Math.abs(g.start.y - 360) < 1e-9;
    })!;
    const g = made.data.geometry as { start: Point; end: Point };
    expect(g.end.x).toBeCloseTo(150, 9);
    expect(g.end.y).toBeCloseTo(360, 9);
    await expect(id(page, 'typed-bar-typed')).toHaveCount(0);
  });
});
