// EZD-3040b AC-EZD-3040b-1, -2 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers":
// lights and fans are on the Lighting layer; "Input and editing > Tools by view"; audit reversal 5 "modes become
// layers"; decision row 2 "keep all of them"): on the Plan, E turns on the Devices tool and its device toolbar
// without entering Electrical mode (the left panel keeps its layers, no electrical panel, load calc or status items);
// Receptacle and a click place one duplex receptacle, and one undo takes it back; choosing Light with the Lighting
// layer off turns it on. Electrical mode (Shift+J) still opens its panel, load calc and Panel, Switch leg and Circuit
// tools. Untagged, so desktop 1600 x 1000. Each test makes its own company with fixture S.
import { CURRENT_SCHEMA_VERSION, newRoomAttributes } from '@ezdraft/geometry';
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

const EDITOR = ['view_projects', 'edit_model'];

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Hook = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftPlan: {
    handle: { modelToScreen(p: { x: number; y: number }): { x: number; y: number }; fit(): void };
  };
};

const tid = (page: Page, testId: string) => page.getByTestId(testId);
const tool = (page: Page, which: string) => page.locator(`[data-rail-tool="${which}"]`);

const ROOM = '6a010000-0000-4000-8000-000000003040';

async function openWithRoom(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  // One room, so the plan has something to fit to.
  await page.evaluate(
    ({ v, id, attributes }) => {
      const hook = (window as unknown as Hook).__ezdraftEditor;
      const floor = hook.objects().find((o) => o.type === 'floor')!.id;
      hook.edit([
        {
          id,
          value: {
            type: 'room',
            schemaVersion: v,
            data: {
              geometry: {
                boundary: [
                  { x: 0, y: 0 },
                  { x: 140, y: 0 },
                  { x: 140, y: 168 },
                  { x: 0, y: 168 },
                ],
              },
              status: 'existing',
              level: floor,
              // A full room record (the shape the Room tool saves), so the save is accepted.
              attributes,
              closureOverride: null,
            },
          },
        },
      ]);
      (window as unknown as Hook).__ezdraftPlan.handle.fit();
    },
    { v: CURRENT_SCHEMA_VERSION, id: ROOM, attributes: newRoomAttributes('Kitchen') },
  );
}

async function clickModel(page: Page, p: { x: number; y: number }) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (q) => (window as unknown as Hook).__ezdraftPlan.handle.modelToScreen(q),
    p,
  );
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

const devices = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Hook).__ezdraftEditor
      .objects()
      .filter((o) => o.type === 'device')
      .map((o) => (o.data.attributes as { kind: string }).kind),
  );

test.describe('EZD-3040b device tools on the Plan rail', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-1, AC-2: E opens the device tools on the Plan; a receptacle places as one undo step; Light turns Lighting on', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);
    // Devices is last on the rail; a window tall enough for the whole rail shows it on the rail, not under More tools.
    // EZD-3061: the Ceiling light and Floor and ceiling items tools add two 42 px rail slots, so 1300 + 84.
    await page.setViewportSize({ width: 1600, height: 1384 });
    await openWithRoom(page, ids.P1);

    // E: the Devices tool, pressed on the rail; its toolbar over the plan with the placing items only.
    await expect(page.getByText("Couldn't save")).toHaveCount(0);
    await page.keyboard.press('e');
    await expect(tool(page, 'devices')).toHaveAttribute('aria-pressed', 'true');
    await expect(tool(page, 'electrical')).toHaveAttribute('aria-pressed', 'false');
    await expect(tid(page, 'device-toolbar')).toBeVisible();
    for (const item of ['receptacle', 'switch', 'light', 'fan', 'low-voltage'])
      await expect(tid(page, `device-tool-${item}`)).toBeVisible();
    for (const item of ['panel', 'switch-leg', 'circuit'])
      await expect(tid(page, `device-tool-${item}`)).toHaveCount(0);
    // Not Electrical mode: the left panel keeps the plan's layers; no electrical panel, load calc or status items.
    await expect(tid(page, 'electrical-panel')).toHaveCount(0);
    await expect(tid(page, 'load-calc-inspector')).toHaveCount(0);
    await expect(tid(page, 'status-electrical-code')).toHaveCount(0);
    await expect(tid(page, 'model-layer-eye-lighting')).toBeVisible();

    // Receptacle, then a click on the plan: one duplex receptacle; one undo takes it back.
    expect(await devices(page)).toEqual([]);
    await tid(page, 'device-tool-receptacle').click();
    await expect(tid(page, 'device-tool-receptacle')).toHaveAttribute('aria-pressed', 'true');
    await clickModel(page, { x: 70, y: 84 });
    await expect.poll(() => devices(page)).toEqual(['receptacle_duplex']);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => devices(page)).toEqual([]);
    // Undo ends the tool first, as for every tool (Q-0647 (a)); E brings the device tools back.
    await expect(tool(page, 'devices')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('e');
    await expect(tool(page, 'devices')).toHaveAttribute('aria-pressed', 'true');

    // AC-2: Lighting off, then Light chosen: Lighting is on again.
    await tid(page, 'model-layer-eye-lighting').click();
    await expect(tid(page, 'model-layer-eye-lighting')).toHaveAttribute('data-on', 'false');
    await tid(page, 'device-tool-light').click();
    await expect(tid(page, 'device-tool-light')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'model-layer-eye-lighting')).toHaveAttribute('data-on', 'true');

    // AC-2: Electrical mode still opens its panel (with the panel schedule), load calc, status items and its own tools.
    await page.keyboard.press('Escape');
    await expect(tool(page, 'devices')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Shift+J');
    await expect(tool(page, 'electrical')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'electrical-panel')).toBeVisible();
    await expect(tid(page, 'load-calc-inspector')).toBeVisible();
    await expect(tid(page, 'status-electrical-code')).toBeVisible();
    for (const item of ['panel', 'switch-leg', 'circuit'])
      await expect(tid(page, `device-tool-${item}`)).toBeVisible();
  });
});
