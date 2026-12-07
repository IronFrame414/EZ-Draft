// EZD-1012 (AC-EZD-1012-1 "A measured wall length matches the plan"; S07 Controls "Measure"; 04 Tool rail "Measure |
// Shift+L | ... no model change | Every editor tab"; S06 Measure "Allowed in view only"; vault/build/assumptions/
// EZD-1012.md Settled "The rail Measure (Shift+L) works on 3D with snaps to mesh vertices and edges", "Wall 12' 6" end
// to end reads 12' 6", as on Plan"). Desktop 1600 x 1000. Each test makes its own company (never tenant 1) with
// fixture S and its own member. One 12' 6" wall (150", from the AC) is seeded through the editor hook, as in
// measure.spec.ts. In 3D the TOP view is snapped and the wall's two top corners are found by projecting them with the
// camera the 3D dev hook reports; a click a pixel or two inside the wall's top near each corner snaps to the corner.
// No import.meta or __dirname (L-017).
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

const EDITOR = ['view_projects', 'edit_model'];
const VIEWER = ['view_projects'];

type Xyz = [number, number, number];
type Cam = {
  view: number[];
  projectionMatrix: number[];
  bounds: { min: Xyz; max: Xyz } | null;
};
type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraft3d?: { camera(): Cam; stats(): { frames: number } };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const railTool = (page: Page, which: string) =>
  page.locator(`[data-shell-region="rail"] [data-rail-tool="${which}"]`);
const readout3d = (page: Page) => id(page, 'scene-3d-measure-readout');

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, EDITOR as never);
  return { tenant, ids, user };
}

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
    timeout: 30_000,
  });
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
}

const objects = async (page: Page): Promise<Obj[]> =>
  (await page.evaluate(() => (window as unknown as Win).__ezdraftEditor.objects())).sort((a, b) =>
    a.id.localeCompare(b.id),
  );

// One 150" wall from (0,0) to (150,0) on the open floor.
async function seedWall(page: Page) {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((x) => x.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 150, y: 0 },
    level,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall data');
  const change = {
    id: crypto.randomUUID(),
    value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
  };
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), [change]);
  await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
}

// Plan: model (0,0) at region px (128, 384), 8/3 px per inch; a click a pixel or so off each end snaps to it.
async function measureOnPlan(page: Page) {
  await page.evaluate(() =>
    (window as unknown as Win).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
  const box = (await page.locator('[data-shell-region="canvas"]').boundingBox())!;
  for (const m of [
    { x: 0.4, y: 0.3 },
    { x: 149.6, y: -0.3 },
  ]) {
    const s = await page.evaluate(
      (p) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(p),
      m,
    );
    await page.mouse.move(box.x + s.x, box.y + s.y);
    await page.mouse.click(box.x + s.x, box.y + s.y);
  }
}

async function open3dTop(page: Page) {
  await tab(page, '3D').click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Win).__ezdraft3d?.stats().frames ?? 0))
    .toBeGreaterThan(0);
  await id(page, 'scene-3d-cube-top').click();
  await expect(id(page, 'scene-3d-cube-top')).toHaveAttribute('aria-pressed', 'true');
}

// Projects a point with the camera's column-major view and projection matrices to normalised device coordinates.
function ndc(c: Cam, p: Xyz): [number, number] {
  const mul = (m: number[], v: number[]) =>
    [0, 1, 2, 3].map((r) => m[r]! * v[0]! + m[4 + r]! * v[1]! + m[8 + r]! * v[2]! + m[12 + r]! * v[3]!);
  const clip = mul(c.projectionMatrix, mul(c.view, [p[0], p[1], p[2], 1]));
  return [clip[0]! / clip[3]!, clip[1]! / clip[3]!];
}

// Clicks a pixel or two inside the wall's top face near each end of its face line at y 0.
async function measureIn3d(page: Page) {
  const cam = await page.evaluate(() => (window as unknown as Win).__ezdraft3d!.camera());
  const { min, max } = cam.bounds!;
  expect(max[0] - min[0]).toBe(150);
  const lineY = Math.abs(min[1]) < 1e-6 ? min[1] : max[1];
  const box = (await id(page, 'scene-3d-surface').boundingBox())!;
  const px = (p: Xyz) => {
    const [x, y] = ndc(cam, p);
    return { x: box.x + ((x + 1) / 2) * box.width, y: box.y + ((1 - y) / 2) * box.height };
  };
  const mid = px([75, (min[1] + max[1]) / 2, max[2]]);
  const atEnd = async (x: number, dx: number) => {
    const end = px([x, lineY, max[2]]);
    const p = { x: end.x + dx, y: end.y + 2 * Math.sign(mid.y - end.y) };
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
  };
  await atEnd(0, 2);
  await atEnd(150, -2);
}

test.describe('EZD-1012 Measure in 3D', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1012-1 a wall measured in 3D reads what Plan reads, 12\' 6"; the model is unchanged', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedWall(page);
    const before = await objects(page);

    // Plan first: the Plan tool's reading.
    await railTool(page, 'measure').click();
    await measureOnPlan(page);
    await expect(id(page, 'measure-readout')).toHaveText('12\' 6"');
    const planReads = await id(page, 'measure-readout').textContent();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await open3dTop(page);
    const measure = railTool(page, 'measure');
    await expect(measure).toBeEnabled();
    await expect(railTool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
    await measure.click();
    await expect(measure).toHaveAttribute('aria-pressed', 'true');
    await measureIn3d(page);
    await expect(readout3d(page)).toHaveText('12\' 6"');
    expect(await readout3d(page).textContent()).toBe(planReads);
    expect(await objects(page)).toEqual(before);

    // Esc drops the measure, a second Esc ends the tool (Select again), as on Plan.
    await page.keyboard.press('Escape');
    await expect(readout3d(page)).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(railTool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
    expect(await objects(page)).toEqual(before);
  });

  test('AC-EZD-1012-1 a view-only user measures the wall in 3D with Shift+L', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { tenant, ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedWall(page);
    await setPermissions(tenant, user.membershipId, VIEWER as never);
    await page.reload();
    await openReady(page, ids.P1);

    await open3dTop(page);
    await page.keyboard.press('Shift+L');
    await expect(railTool(page, 'measure')).toHaveAttribute('aria-pressed', 'true');
    await measureIn3d(page);
    await expect(readout3d(page)).toHaveText('12\' 6"');
  });
});
