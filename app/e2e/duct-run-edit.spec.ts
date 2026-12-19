// EZD-2114 (AC-EZD-2114-1, -2, -3; vault/build/assumptions/EZD-743.md, EZD-2114.md). Local stack, real sign-in (as
// duct-runs.spec.ts). Expected values worked by hand: the view puts model (0, 0) at canvas (128, 384) at 8/3 px per
// inch (y up), so model (x, y) is canvas ((x + 48) * 8/3, (144 - y) * 8/3). Every point sits on the 12" grid.
// A 22" x 22" air handler at (144, 24) and a 10" x 4" supply register at (240, 96); a duct run pressed on the air
// handler, at (240, 24) and on the register runs (144, 24) -> (240, 24) -> (240, 96), tied at both ends, so only its
// corner (240, 24) has a handle. At the starting 8" round size its first segment's sides are at y = 20 and y = 28.
// Dragging the corner to (144, 96) gives (144, 24) -> (144, 96) -> (240, 96).
// - Old line patch: model x 162 to 167.25, y 27.4 to 28.5 is canvas x 560 to 574, y 308 to 311: only the y = 28 side
//   of the first segment before the drag, and nothing drawn after it (the 12" grid line x 168 is canvas 576).
// - New line patch: model x 147.4 to 148.5, y 50.25 to 54 is canvas x 521 to 524, y 240 to 250: the x = 148 side of the
//   new first segment after the drag, and nothing before it.
// A click at (192, 26) is inside the first segment's band, away from the air handler and register.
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
  __ezdraftPlan: {
    handle: { setView(v: View): void; modelToScreen(p: Point): Point };
    stats(): { frames: number };
  };
  __ezdraftEditor: { objects(): Obj[] };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');
const objects = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
const ofType = async (page: Page, type: string) =>
  (await objects(page)).filter((o) => o.type === type);
const runPoints = async (page: Page) => {
  const [r] = await ofType(page, 'duct_run');
  return (r?.data.geometry as { points: Point[] } | undefined)?.points ?? null;
};

async function screenAt(page: Page, x: number, y: number) {
  const box = await canvasRegion(page).boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: box.x + s.x, y: box.y + s.y };
}

async function clickAt(page: Page, x: number, y: number) {
  const p = await screenAt(page, x, y);
  await page.mouse.click(p.x, p.y);
}

async function patch(page: Page, x: number, y: number, width: number, height: number) {
  const box = await canvasRegion(page).boundingBox();
  if (!box) throw new Error('canvas region has no box');
  return page.screenshot({ clip: { x: box.x + x, y: box.y + y, width, height } });
}

const oldLine = (page: Page) => patch(page, 560, 308, 14, 3);
const newLine = (page: Page) => patch(page, 521, 240, 3, 10);

test.describe('EZD-2114 Duct runs selected, reshaped and deleted', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-2114 a placed duct run is selected, shows its inspector, is reshaped by its corner and deleted in one undo step', async ({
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

    await id(page, 'layer-row-mechanical').hover();
    const emptyOld = await oldLine(page);
    const emptyNew = await newLine(page);

    // Place the air handler, the register and the run (EZD-743).
    await page.keyboard.press('f');
    await id(page, 'mechanical-kind-air_handler').click();
    await clickAt(page, 144, 24);
    await id(page, 'mechanical-kind-supply').click();
    await clickAt(page, 240, 96);
    await expect.poll(async () => (await ofType(page, 'hvac')).length).toBe(2);
    await id(page, 'duct-run').click();
    await clickAt(page, 144, 24);
    await clickAt(page, 240, 24);
    await clickAt(page, 240, 96);
    await expect.poll(async () => (await ofType(page, 'duct_run')).length).toBe(1);
    await page.keyboard.press('Escape');
    expect(await runPoints(page)).toEqual([
      { x: 144, y: 24 },
      { x: 240, y: 24 },
      { x: 240, y: 96 },
    ]);
    await id(page, 'layer-row-mechanical').hover();
    await expect.poll(async () => (await oldLine(page)).equals(emptyOld)).toBe(false);

    // AC-EZD-2114-1: a click on the run selects it; the inspector shows its kind, size and ends.
    await clickAt(page, 192, 26);
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'duct_run');
    await expect(id(page, 'inspector-title')).toHaveText('Duct run');
    // EZD-2181: with Edit model and the lock, Kind is a choice and Size a box (the size as typed, 8").
    await expect(id(page, 'duct-run-kind-input')).toHaveValue('supply');
    await expect(id(page, 'duct-run-size-input')).toHaveValue('8"');
    await expect(id(page, 'duct-run-start')).toHaveText('Air handler');
    await expect(id(page, 'duct-run-end')).toHaveText('Supply register');

    // AC-EZD-2114-2: drag the corner to (144, 96); the run redraws there and stays tied at both ends.
    const from = await screenAt(page, 240, 24);
    const to = await screenAt(page, 144, 96);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let k = 1; k <= 8; k++)
      await page.mouse.move(from.x + ((to.x - from.x) * k) / 8, from.y + ((to.y - from.y) * k) / 8);
    await page.mouse.up();
    await expect
      .poll(() => runPoints(page))
      .toEqual([
        { x: 144, y: 24 },
        { x: 144, y: 96 },
        { x: 240, y: 96 },
      ]);
    const [run] = await ofType(page, 'duct_run');
    const hvacs = await ofType(page, 'hvac');
    const kindOf = (o: Obj) => (o.data.attributes as { kind: string }).kind;
    expect(run!.data.attributes).toMatchObject({
      startId: hvacs.find((o) => kindOf(o) === 'air_handler')!.id,
      endId: hvacs.find((o) => kindOf(o) === 'supply')!.id,
    });
    await id(page, 'layer-row-mechanical').hover();
    await expect.poll(async () => (await oldLine(page)).equals(emptyOld)).toBe(true);
    await expect.poll(async () => (await newLine(page)).equals(emptyNew)).toBe(false);

    // AC-EZD-2114-2: Delete removes the run in one undo step; its air handler and register stay.
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'duct_run');
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await ofType(page, 'duct_run')).length).toBe(0);
    expect((await ofType(page, 'hvac')).length).toBe(2);
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(() => runPoints(page))
      .toEqual([
        { x: 144, y: 24 },
        { x: 144, y: 96 },
        { x: 240, y: 96 },
      ]);

    // AC-EZD-2114-3: with the Mechanical layer locked a click on the run selects nothing.
    await page.keyboard.press('Escape');
    await id(page, 'layer-lock-mechanical').click();
    await clickAt(page, 146, 60);
    await expect(page.locator('[data-inspector-kind="duct_run"]')).toHaveCount(0);
    await id(page, 'layer-lock-mechanical').click();
    await clickAt(page, 146, 60);
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'duct_run');

    // AC-EZD-2181-4: with DuctRunPanel.test.tsx, the duct kind and size item's test; AC-EZD-2181-5: it runs in the gate's
    // e2e step.
    // EZD-2181 (AC-EZD-2181-3; audit N15): Kind and Size change in the inspector; the run keeps its ends (last, as the
    // pixel checks above are drawn at 8").
    await id(page, 'duct-run-kind-input').selectOption('return');
    await id(page, 'duct-run-size-input').fill('14" x 8"');
    await id(page, 'duct-run-size-input').press('Enter');
    await expect
      .poll(async () => (await ofType(page, 'duct_run'))[0]?.data.attributes)
      .toMatchObject({ kind: 'return', size: { shape: 'rectangular', width: 14, height: 8 } });
    await expect(id(page, 'duct-run-size-input')).toHaveValue('14" x 8"');
    const [edited] = await ofType(page, 'duct_run');
    const ends = run!.data.attributes as { startId: string; endId: string };
    expect(edited!.data.attributes).toMatchObject({ startId: ends.startId, endId: ends.endId });
  });
});
