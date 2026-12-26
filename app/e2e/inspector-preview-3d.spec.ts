// EZD-1017 (AC-EZD-1017-1 "Changing a box width updates the preview once"; AC-EZD-1017-2 "no frames are drawn while
// idle"; S03 "Open 3D | Live 3D preview | Opens the 3D tab focused on the selection"; vault/build/assumptions/EZD-1017.md
// Settled "Shared renderer while on Plan", "Test numbers"). Desktop 1600 x 1000. Each test makes its own company
// (never tenant 1) with fixture S and its own member. The back wall run of cabinet-run.spec.ts (a 3" filler, B15, DW24,
// SB36, B18, B21 from (0, 0) east; two uppers) is seeded through the editor hook, so SB36 spans x 42..78 and stands
// 34 1/2" high: its middle is x 60, z 17.25. Helpers are copies of cabinet-run.spec.ts, with the members Existing. No import.meta or __dirname.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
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

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Xyz = [number, number, number];
type Window2 = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftPlan: { stats(): { frames: number; contexts: number } };
  __ezdraft3d?: { camera(): { target: Xyz }; stats(): { shown: boolean } };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const box = (page: Page, cabinetId: string) =>
  page.locator(`[data-cabinet-id="${cabinetId}"][data-view="elevation"]`);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.stats().frames);

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, EDITOR as never);
  return { ids, user };
}

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

const CODES = ['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21', 'W1530', 'W3030'];

async function seedRun(page: Page): Promise<Record<string, string>> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((x) => x.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 117.5, y: 0 },
    level,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall data');
  const wallId = crypto.randomUUID();
  const ids: Record<string, string> = Object.fromEntries(
    CODES.map((c) => [c, crypto.randomUUID()]),
  );
  const v = (type: string, data: Record<string, unknown>) => ({
    type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data,
  });
  const attrs = { catalogItemId: null, finish: null };
  // Existing, so the plan's phase view (and the 3D scene, which follows it) shows them at once.
  const boxData = (code: string, boxType: string, width: number, faceLayout: string) => ({
    status: 'existing',
    level,
    attributes: {
      code,
      boxType,
      width,
      depth: boxType === 'wall' ? 12 : 24,
      height: boxType === 'wall' ? 30 : 34.5,
      faceLayout,
      hingeSide: 'left',
      finishedEnds: 'none',
      ...attrs,
    },
  });
  const changes = [
    { id: wallId, value: v('wall', made.data as unknown as Record<string, unknown>) },
    {
      id: ids.F3,
      value: v('cabinet_filler', {
        status: 'existing',
        level,
        attributes: { code: 'F3', width: 3, depth: 24, height: 34.5, scribe: 0.5, ...attrs },
      }),
    },
    { id: ids.B15, value: v('cabinet_box', boxData('B15', 'base', 15, 'drawer_door_1')) },
    { id: ids.DW24, value: v('cabinet_box', boxData('DW24', 'appliance_panel', 24, 'panel')) },
    {
      id: ids.SB36,
      value: v('cabinet_box', boxData('SB36', 'sink_base', 36, 'false_drawer_doors_2')),
    },
    { id: ids.B18, value: v('cabinet_box', boxData('B18', 'base', 18, 'drawer_door_1')) },
    { id: ids.B21, value: v('cabinet_box', boxData('B21', 'base', 21, 'drawer_door_1')) },
    { id: ids.W1530, value: v('cabinet_box', boxData('W1530', 'wall', 15, 'door_1')) },
    { id: ids.W3030, value: v('cabinet_box', boxData('W3030', 'wall', 30, 'doors_2')) },
    {
      id: crypto.randomUUID(),
      value: v('cabinet_run', {
        geometry: { hostWallId: wallId, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
        level,
        attributes: {
          name: 'Back wall run',
          base: ['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21'].map((c) => ids[c]),
          upper: [ids.W1530, ids.W3030],
        },
      }),
    },
  ];
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    changes,
  );
  expect(done.length).toBeGreaterThan(0);
  return ids;
}

// The still as a data URL and the number of distinct colours on it (a model drawn, not one flat fill).
const still = (page: Page) =>
  id(page, 'inspector-preview-3d-still').evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    const colours = new Set<number>();
    for (let i = 0; i < data.length; i += 4)
      colours.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
    return { url: c.toDataURL(), colours: colours.size, size: [c.width, c.height] };
  });

// The plan's frame count holds for a whole second.
async function idleFrames(page: Page): Promise<number> {
  await expect
    .poll(
      async () => {
        const a = await frames(page);
        await page.waitForTimeout(500);
        return (await frames(page)) === a;
      },
      { intervals: [100], timeout: 10_000 },
    )
    .toBe(true);
  return frames(page);
}

test.describe('EZD-1017 Inspector 3D preview', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1017-1, -2 a box width change updates the preview once; nothing is drawn while idle; Open 3D', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(90_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const run = await seedRun(page);
    await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await box(page, run.SB36).click();
    await expect(id(page, 'box-inspector-title')).toHaveText('SB36 · Sink base');
    const preview = id(page, 'inspector-preview-3d');
    // The first preview loads the 3D scene and draws once, as a still.
    await expect(preview).toHaveAttribute('data-state', 'drawn', { timeout: 15_000 });
    await expect(preview).toHaveAttribute('data-draws', '1');
    await expect(id(page, 'inspector-preview-3d-still')).toHaveCount(1);
    const first = await still(page);
    expect(first.size).toEqual([600, 360]);
    expect(first.colours).toBeGreaterThan(10);
    await expect(id(page, 'inspector-open-3d')).toHaveAttribute('aria-label', 'Open 3D');

    // AC-EZD-1017-2: idle, no frame is drawn and the preview is not drawn again.
    const idle = await idleFrames(page);
    await page.waitForTimeout(1000);
    expect(await frames(page)).toBe(idle);
    await expect(preview).toHaveAttribute('data-draws', '1');

    // AC-EZD-1017-1: one width change, one more preview draw.
    await id(page, 'box-inspector-width').fill('30');
    await id(page, 'box-inspector-width').press('Enter');
    await expect(preview).toHaveAttribute('data-draws', '2', { timeout: 5_000 });
    // The still shows the change.
    const second = await still(page);
    expect(second.colours).toBeGreaterThan(10);
    expect(second.url).not.toBe(first.url);
    const after = await idleFrames(page);
    await page.waitForTimeout(1000);
    expect(await frames(page)).toBe(after);
    await expect(preview).toHaveAttribute('data-draws', '2');
    // The shared renderer: still one WebGL context and one canvas.
    expect(
      await page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.stats().contexts),
    ).toBe(1);
    expect(
      await page.locator('canvas:not([data-testid="inspector-preview-3d-still"])').count(),
    ).toBe(1);

    // Open 3D: the 3D tab, its camera on the selected box (now 30" wide from x 42: middle x 57, z 17.25).
    await id(page, 'inspector-open-3d').click();
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
    const target = await page.evaluate(
      () => (window as unknown as Window2).__ezdraft3d!.camera().target,
    );
    expect(target[0]).toBeCloseTo(57, 3);
    expect(target[2]).toBeCloseTo(17.25, 3);
  });
});
