// EZD-3116 (AC-EZD-3116-1, AC-EZD-3116-2, AC-EZD-3116-3, AC-EZD-3116-4; 2.5D build spec "Code checks > Behavior": "A failing check shows a marker on the item
// in Plan ... and lists in the check results"; audit decision "Code checks (reversal 7)": markers after a run the user
// starts). Desktop 1600 x 1000. Its own company with fixture S and its own member; the model is seeded through the
// `__ezdraftEditor` hook as code-check.spec.ts seeds it: a 5' x 8' bath with a New toilet 14 1/2" off its side wall
// (EZD-228: under the 15" code minimum, so P-025 and R3-061 fail on it). One marker per object with a failing result
// (the Warnings and Notes groups; a project result has no object on the plan), at the object's plan point: the toilet
// at its centre (14.5, 82). React commits are counted through the perf hooks (scripts/perf/page-hooks.browser.js), as
// plan-canvas.spec.ts counts them. No import.meta or __dirname (L-017).
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { modelToScreen(p: Point): Point; getView(): View } };
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
  __EZD_PERF__: { commits: number };
  // EZD-3117: the 3D scene's check markers (scene.ts devHook).
  __ezdraft3d?: { checkMarkers(): { objectId: string }[] };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const rail = (page: Page) => page.locator('[data-shell-region="rail"]');
const tool = (page: Page, t: string) => rail(page).locator(`[data-rail-tool="${t}"]`);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const item = (page: Page, ruleId: string) =>
  id(page, 'check-item').and(page.locator(`[data-rule-id="${ruleId}"]`));
const markers = (page: Page) => id(page, 'check-marker');
const marker = (page: Page, objectId: string) =>
  page.locator(`[data-testid="check-marker"][data-object-id="${objectId}"]`);
const marks3d = (page: Page) =>
  page.evaluate(() => {
    const hook = (window as unknown as Window2).__ezdraft3d;
    // Null until the 3D scene is up and its hook installed.
    return hook === undefined ? null : hook.checkMarkers().map((m) => m.objectId.toLowerCase()).sort();
  });
const commits = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__EZD_PERF__.commits);

function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

// The objects the list shows a failing result for (Warnings and Notes), the project's own result left out.
async function failingObjects(page: Page, projectId: string): Promise<string[]> {
  const ids = await page
    .locator(
      '[data-testid="check-group-warnings"] [data-testid="check-item"], [data-testid="check-group-notes"] [data-testid="check-item"]',
    )
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-object-id') ?? ''));
  return [...new Set(ids.map((s) => s.toLowerCase()))]
    .filter((s) => s !== '' && s !== projectId.toLowerCase())
    .sort();
}
const markerIds = async (page: Page) =>
  (
    await markers(page).evaluateAll((els) =>
      els.map((e) => (e.getAttribute('data-object-id') ?? '').toLowerCase()),
    )
  ).sort();

// The marker's foot (bottom centre) in page pixels, and where the object's plan point is drawn.
async function markerFoot(page: Page, objectId: string): Promise<Point> {
  const box = await marker(page, objectId).boundingBox();
  if (!box) throw new Error('marker has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height };
}
async function planPoint(page: Page, p: Point): Promise<Point> {
  const layer = await id(page, 'check-markers').boundingBox();
  if (!layer) throw new Error('marker layer has no box');
  const s = await page.evaluate(
    (q) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(q),
    p,
  );
  return { x: layer.x + s.x, y: layer.y + s.y };
}

const BATH: Point[] = [
  { x: 0, y: 0 },
  { x: 60, y: 0 },
  { x: 60, y: 96 },
  { x: 0, y: 96 },
];
const TOILET_AT: Point = { x: 14.5, y: 82 };

async function floorId(page: Page): Promise<string> {
  return page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
}

async function seedBath(page: Page): Promise<{ toilet: string }> {
  const level = await floorId(page);
  const walls = BATH.map((start, i) => {
    const made = createWallData({
      start,
      end: BATH[(i + 1) % 4]!,
      level,
      thicknessSide: 'right',
      status: 'existing',
    });
    if (!made.ok) throw new Error('wall data');
    return {
      id: crypto.randomUUID(),
      value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
    };
  });
  const toilet = crypto.randomUUID();
  await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [
      ...walls,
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
            geometry: { center: TOILET_AT, axis: { x: 1, y: 0 } },
            status: 'new',
            level,
            attributes: { kind: 'toilet', width: 20, depth: 28 },
          },
        },
      },
      // EZD-627: the toilet's drain, so P-010 (a fixture with no drain connection) does not warn as well.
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
    ],
  );
  return { toilet };
}

test.describe('EZD-3116 check markers on Plan', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3116-1, AC-EZD-3116-2, AC-EZD-3116-3, AC-EZD-3116-4: markers after a run, named, kept after an edit, gone with their object, off the sheet, and a pan makes no commit', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(90_000);
    await page.addInitScript({
      path: path.join(repoRoot(), 'scripts', 'perf', 'page-hooks.browser.js'),
    });
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, [
      'view_projects',
      'edit_model',
      'run_code_check',
    ] as never);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    const { toilet } = await seedBath(page);
    await harnessSql()`update public.project set scope_trades = ${['plumbing']}::text[] where id = ${ids.P1}::uuid`;

    // No run yet: no marker.
    await expect(markers(page)).toHaveCount(0);

    // AC-1: after the run, one marker per object with a failing result, the toilet's at its centre.
    await tool(page, 'check').click();
    await expect(item(page, 'P-025')).toBeVisible({ timeout: 15_000 });
    await expect(item(page, 'R3-061')).toBeVisible();
    const failing = await failingObjects(page, ids.P1);
    expect(failing).toContain(toilet.toLowerCase());
    await expect.poll(() => markerIds(page)).toEqual(failing);
    const toiletFails = await page
      .locator(
        `[data-testid="check-group-warnings"] [data-testid="check-item"][data-object-id="${toilet}"], [data-testid="check-group-notes"] [data-testid="check-item"][data-object-id="${toilet}"]`,
      )
      .count();
    expect(toiletFails).toBeGreaterThanOrEqual(2);
    // EZD-3037a: every phase is drawn whatever the View, so the New toilet's marker shows at once; Go to keeps it.
    await expect(marker(page, toilet)).toBeVisible();
    await item(page, 'P-025').getByTestId('check-go-to').click();
    await id(page, 'check-close').click();
    await expect(marker(page, toilet)).toBeVisible();
    // AC-3: its accessible name names the object and its count of warnings.
    await expect(
      page.getByRole('img', { name: `Toilet: ${toiletFails} warnings`, exact: true }),
    ).toHaveCount(1);
    const foot = await markerFoot(page, toilet);
    const at = await planPoint(page, TOILET_AT);
    expect(foot.x).toBeCloseTo(at.x, 0);
    expect(foot.y).toBeCloseTo(at.y, 0);

    // AC-EZD-3116-4: a pan with the markers shown makes no React commit, and the markers move with the plan.
    const region = await page.locator('[data-shell-region="canvas"]').boundingBox();
    if (!region) throw new Error('no canvas region');
    const from = { x: region.x + region.width / 2, y: region.y + region.height / 2 };
    // As plan-canvas.spec.ts B3: wait until nothing commits (Go to's select retries, the inspector loading), then pan.
    await expect
      .poll(
        async () => {
          const a = await commits(page);
          await page.waitForTimeout(500);
          return (await commits(page)) === a;
        },
        { intervals: [100], timeout: 10_000 },
      )
      .toBe(true);
    const before = await commits(page);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(from.x + 120, from.y + 60, { steps: 20 });
    await page.mouse.up({ button: 'right' });
    expect((await commits(page)) - before).toBe(0);
    const moved = await markerFoot(page, toilet);
    expect(moved.x - foot.x).toBeCloseTo(120, 0);
    expect(moved.y - foot.y).toBeCloseTo(60, 0);

    // AC-2: an edit keeps the markers; the pill reads "Check not run".
    const level = await floorId(page);
    const far = createWallData({
      start: { x: 400, y: 0 },
      end: { x: 500, y: 0 },
      level,
      status: 'existing',
    });
    if (!far.ok) throw new Error('wall data');
    await page.evaluate(
      (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
      [
        {
          id: crypto.randomUUID(),
          value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: far.data },
        },
      ],
    );
    await expect(id(page, 'check-pill')).toHaveText('Check not run');
    expect(await markerIds(page)).toEqual(failing);

    // AC-3: the floor's sheet shows no marker (and no marker is drawn over another tab).
    await tab(page, 'Sheets').click();
    await id(page, 'sheet-row-A-1').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A-1');
    await expect(id(page, 'sheet-drawing').locator('line').first()).toBeAttached();
    await expect(id(page, 'sheet-drawing').locator('[data-testid="check-marker"]')).toHaveCount(0);
    await expect(markers(page)).toHaveCount(0);
    // EZD-3117 AC-EZD-3117-2: on 3D a marker object stands at each marked object the scene draws, the toilet's among
    // them, and none for an object it does not draw.
    await tab(page, '3D').click();
    await expect.poll(async () => (await marks3d(page)) ?? [], { timeout: 15_000 }).toContain(toilet.toLowerCase());
    for (const m of (await marks3d(page)) ?? []) expect(failing).toContain(m);
    // EZD-3117 AC-EZD-3117-1: the Elevation draws markers only on items hosted on the face shown; the bath's marked
    // toilet stands on the floor and a marked wall or room draws none, so no bath face has one.
    await tab(page, 'Elevation').click();
    await expect(id(page, 'elevation-drawing')).toBeVisible();
    await expect(markers(page)).toHaveCount(0);
    await tab(page, 'Plan').click();
    await expect.poll(() => markerIds(page)).toEqual(failing);

    // AC-2: deleting the toilet removes its marker; the next run replaces the markers with its own.
    await page.evaluate(
      (t) => (window as unknown as Window2).__ezdraftEditor.edit([{ id: t, value: null }]),
      toilet,
    );
    await expect(marker(page, toilet)).toHaveCount(0);
    await tool(page, 'check').click();
    await expect(id(page, 'check-pill')).not.toHaveText('Check not run', { timeout: 15_000 });
    await expect(id(page, 'check-open-count')).toBeVisible();
    await expect(item(page, 'P-025')).toHaveCount(0);
    const after = await failingObjects(page, ids.P1);
    // The toilet was the only object with a failing result: the new run has none, and no marker is left.
    expect(failing).toEqual([toilet.toLowerCase()]);
    expect(after).toEqual([]);
    await expect(markers(page)).toHaveCount(0);
    await expect(id(page, 'check-markers')).toHaveCount(0);
    // EZD-3117 AC-EZD-3117-3: the new run with no failures leaves no marker in 3D either.
    await tab(page, '3D').click();
    await expect.poll(() => marks3d(page), { timeout: 15_000 }).toEqual([]);
  });
});
