// EZD-659 (AC-EZD-659-1, -2, -3; phase-57 EZD-659; gesture: vault/build/assumptions/EZD-659.md). Local stack, real
// sign-in (as tile-shower.spec.ts and revision-cloud.spec.ts). The test makes its own company with fixture S and its
// own member. Expected values worked by hand: R, a click at (0,0) and 12'6" by 10' draw the room x 0 to 150,
// y -120 to 0 (editor-drawing-lazy.spec.ts A4). A spa dragged from (24,-24) to (108,-84) is inside it: its inside
// wall is (24,-84), (108,-84), (108,-24), (24,-24) and it starts Indoor. A pool dragged from (216,-24) to (408,-216)
// is outside every room: (216,-216), (408,-216), (408,-24), (216,-24), Outdoor. Both are on the open floor. Presses
// land on screen pixels, so each corner is checked to the nearest inch (1/2 px per inch at this view). Helpers are
// copies of tile-shower.spec.ts.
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
type PoolData = {
  geometry: { boundary: Point[] };
  status: string;
  level: string;
  attributes: {
    kind: string;
    indoor: boolean;
    selfContained: boolean;
    integralGfci: boolean | null;
  };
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

// Model (0,0) at region px (96, 96), 2 px per inch: the room and the pool fit beside the docked panel.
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
const pools = async (page: Page) =>
  (await objects(page))
    .filter((o) => o.type === 'pool')
    .map((o) => ({ id: o.id, data: o.data as unknown as PoolData }));
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());

function expectBoundary(got: Point[], want: Point[]) {
  expect(got).toHaveLength(4);
  got.forEach((p, i) => {
    expect(p.x).toBeCloseTo(want[i]!.x, 0);
    expect(p.y).toBeCloseTo(want[i]!.y, 0);
  });
}

const p = (x: number, y: number) => ({ x, y });
const SPA = [p(24, -84), p(108, -84), p(108, -24), p(24, -24)];
const POOL = [p(216, -216), p(408, -216), p(408, -24), p(216, -24)];

test.describe('EZD-659 Pool and spa tool', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-659-1, AC-EZD-659-2, AC-EZD-659-3 a spa in a room and a pool outside persist; inspector edits undo one at a time; it deletes', async ({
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
    await expect
      .poll(async () => (await objects(page)).filter((o) => o.type === 'room').length)
      .toBe(1);
    await page.keyboard.press('Escape');

    // AC-1: a spa dragged inside the room.
    await page.keyboard.press('f');
    const panel = id(page, 'fixtures-panel');
    await expect(panel.getByText('Pools and spas')).toBeVisible();
    await panel.getByRole('button', { name: 'Spa or hot tub' }).click();
    await dragFrom(page, p(24, -24), p(108, -84));
    await expect.poll(async () => (await pools(page)).length).toBe(1);

    // AC-2: a pool dragged outside every room.
    await panel.getByRole('button', { name: 'Pool', exact: true }).click();
    await dragFrom(page, p(216, -24), p(408, -216));
    await expect.poll(async () => (await pools(page)).length).toBe(2);
    await saved(page);

    await page.reload();
    await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    const after = await pools(page);
    const spa = after.find((o) => o.data.attributes.kind === 'spa')!;
    const pool = after.find((o) => o.data.attributes.kind === 'pool')!;
    expectBoundary(spa.data.geometry.boundary, SPA);
    expect(spa.data.level).toBe(floor);
    expect(spa.data.attributes).toMatchObject({
      indoor: true,
      selfContained: false,
      integralGfci: null,
    });
    expectBoundary(pool.data.geometry.boundary, POOL);
    expect(pool.data.level).toBe(floor);
    expect(pool.data.attributes.indoor).toBe(false);

    // AC-3: select the spa; each inspector edit is one undo step.
    await view(page);
    await clickAt(page, 66, -54);
    await expect.poll(() => selected(page)).toEqual([spa.id]);
    const inspector = page.locator('[data-inspector-kind="pool"]');
    await expect(inspector.getByTestId('inspector-title')).toHaveText('Spa or hot tub');
    await inspector.getByTestId('pool-integral-gfci').selectOption('yes');
    await inspector.getByTestId('pool-self-contained').check();
    const spaNow = async () => (await pools(page)).find((o) => o.id === spa.id)!.data;
    await expect
      .poll(async () => (await spaNow()).attributes)
      .toMatchObject({ integralGfci: true, selfContained: true });
    // Undo is not taken while a field has focus (isTypingTarget).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(async () => (await spaNow()).attributes)
      .toMatchObject({ integralGfci: true, selfContained: false });
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(async () => (await spaNow()).attributes)
      .toMatchObject({ integralGfci: null, selfContained: false });

    // AC-3: Delete removes it like a fixture; the pool stays.
    await clickAt(page, 66, -54);
    await expect.poll(() => selected(page)).toEqual([spa.id]);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await pools(page)).map((o) => o.id)).toEqual([pool.id]);
    await saved(page);
  });
});
