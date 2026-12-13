// EZD-743 (AC-EZD-743-1, -2; vault/build/assumptions/EZD-743.md). Local stack, real sign-in (as
// mechanical-layout.spec.ts). Expected values worked by hand: the view puts model (0, 0) at canvas (128, 384) at 8/3 px
// per inch (y up). A 22" × 22" air handler at (150, 27) covers x 139 to 161; a 10" × 4" supply register at (240, 27)
// covers x 235 to 245, y 25 to 29. A duct run pressed on the air handler and then on the register runs (150, 27) →
// (240, 27); at the starting 8" round size its two lines are at y = 23 and y = 31. The patch x 171 to 176.25, y 30.4
// to 31.5 (canvas 584 to 598, 300 to 303) holds only the y = 31 line: clear of the 12" grid (x 168 and 180, y 24 and
// 36), of the air handler and register, and of the 8"Ø label at the run's middle (195, 27). Moving the register 24"
// east puts its centre, and the run's end, at (264, 27).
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
const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.stats().frames);
const objects = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
const ofType = async (page: Page, type: string) =>
  (await objects(page)).filter((o) => o.type === type);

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

async function moveTo(page: Page, x: number, y: number) {
  const p = await screenAt(page, x, y);
  await page.mouse.move(p.x, p.y);
}

async function patch(page: Page, x: number, y: number, width: number, height: number) {
  const box = await canvasRegion(page).boundingBox();
  if (!box) throw new Error('canvas region has no box');
  return page.screenshot({ clip: { x: box.x + x, y: box.y + y, width, height } });
}

async function afterFrame(page: Page, before: number) {
  await expect.poll(() => frames(page), { intervals: [100], timeout: 5000 }).toBeGreaterThan(before);
}

const ductLine = (page: Page) => patch(page, 584, 300, 14, 3);

test.describe('EZD-743 Duct runs', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-743 a duct run from the air handler to a supply register shows on the Mechanical layer and follows the register', async ({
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

    const empty = await ductLine(page);
    await page.keyboard.press('f');
    await id(page, 'mechanical-kind-air_handler').click();
    await clickAt(page, 150, 27);
    await id(page, 'mechanical-kind-supply').click();
    await clickAt(page, 240, 27);
    await expect.poll(async () => (await ofType(page, 'hvac')).length).toBe(2);
    const hvacs = await ofType(page, 'hvac');
    const kindOf = (o: Obj) => (o.data.attributes as { kind: string }).kind;
    const ah = hvacs.find((o) => kindOf(o) === 'air_handler')!;
    const reg = hvacs.find((o) => kindOf(o) === 'supply')!;

    // AC-EZD-743-1: the run, drawn with the Duct run tool at the starting 8" round size.
    await expect(id(page, 'duct-size')).toHaveValue('8"');
    await id(page, 'duct-run').click();
    await expect(id(page, 'fixtures-panel')).toHaveCount(0);
    await clickAt(page, 150, 27);
    await clickAt(page, 240, 27);
    await expect.poll(async () => (await ofType(page, 'duct_run')).length).toBe(1);
    const [run] = await ofType(page, 'duct_run');
    expect(run!.data).toMatchObject({
      geometry: {
        points: [
          { x: 150, y: 27 },
          { x: 240, y: 27 },
        ],
      },
      attributes: {
        kind: 'supply',
        size: { shape: 'round', diameter: 8 },
        startId: ah.id,
        endId: reg.id,
      },
    });
    await page.keyboard.press('Escape');

    // Off the canvas, so no hover highlight is drawn over it.
    await id(page, 'layer-row-mechanical').hover();
    await expect.poll(async () => (await ductLine(page)).equals(empty)).toBe(false);
    const drawn = await ductLine(page);

    let before = await frames(page);
    await id(page, 'layer-eye-mechanical').click();
    await expect(id(page, 'layer-eye-mechanical')).toHaveAttribute('data-on', 'false');
    await afterFrame(page, before);
    await expect.poll(async () => (await ductLine(page)).equals(empty)).toBe(true);

    before = await frames(page);
    await id(page, 'layer-eye-mechanical').click();
    await afterFrame(page, before);
    await expect.poll(async () => (await ductLine(page)).equals(drawn)).toBe(true);

    // AC-EZD-743-2: move the register 24" east with the Move tool; the run's end follows it.
    await clickAt(page, 243, 28);
    await page.keyboard.press('m');
    await clickAt(page, 243, 28);
    await moveTo(page, 280, 28);
    await page.keyboard.type('24"');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => {
        const r = (await objects(page)).find((o) => o.id === reg.id);
        return (r?.data.geometry as { center: Point } | undefined)?.center;
      })
      .toEqual({ x: 264, y: 27 });
    await expect
      .poll(async () => {
        const [r] = await ofType(page, 'duct_run');
        return (r?.data.geometry as { points: Point[] }).points;
      })
      .toEqual([
        { x: 150, y: 27 },
        { x: 264, y: 27 },
      ]);
  });
});
