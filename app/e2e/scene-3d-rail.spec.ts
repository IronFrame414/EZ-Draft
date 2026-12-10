// EZD-1008 (AC-EZD-1008-1 "Pressing Wall in 3D opens Plan with the Wall tool"; S07 Layout "Tool rail: standard rail
// plus the code Check button. Drawing tools switch to the Plan tab with that tool active"; S07 Controls "Rail drawing
// tools"; 04 Tool rail "Shown on"; vault/build/assumptions/EZD-1008.md Settled "Rail on 3D", "Check results on 3D").
// Desktop 1600 x 1000. Each test makes its own company (never tenant 1) with fixture S and its own member. The bath
// and toilet for the check are seeded through the editor hook as in code-check.spec.ts (a toilet 14 1/2" off its side
// wall against the 15" minimum gives P-025, EZD-612/EZD-627). No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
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
import { showCeilingSurface } from './helpers/plan-surface';
import { open3dTab } from './helpers/scene-3d';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftPlan: {
    drawn(): { surface: string };
    handle: { getView(): { x: number; y: number; ppi: number } };
  };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftSelection: { ids(): string[] };
  __ezdraft3d?: { stats(): { frames: number } };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const railTool = (page: Page, t: string) =>
  page.locator(`[data-shell-region="rail"] [data-rail-tool="${t}"]`);
const railIds = (page: Page) =>
  page
    .locator('[data-shell-region="rail"] [data-rail-tool]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-rail-tool')));
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraftSelection.ids());
const planView = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraftPlan.handle.getView());

async function openAs(page: Page, signInAs: (email: string) => Promise<unknown>, perms: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, perms as never);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
    timeout: 30_000,
  });
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
}

async function open3d(page: Page) {
  await open3dTab(page);
  await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
}

const BATH: Point[] = [
  { x: 0, y: 0 },
  { x: 60, y: 0 },
  { x: 60, y: 96 },
  { x: 0, y: 96 },
];

// A 5' x 8' bath with a New toilet 14 1/2" off its side wall (and its drain), as code-check.spec.ts.
async function seedBath(page: Page, vault = false): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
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
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), [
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
          attributes: vault
            ? {
                ...newRoomAttributes('Bath 2'),
                ceilingType: 'vaulted',
                ceiling: {
                  heightsBy: 'pitch',
                  wallHeights: [],
                  pointHeights: [],
                  pitch: null,
                  ridge: { start: { x: 30, y: 0 }, end: { x: 30, y: 96 }, height: 120 },
                },
              }
            : newRoomAttributes('Bath 2'),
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
          geometry: { center: { x: 14.5, y: 82 }, axis: { x: 1, y: 0 } },
          status: 'new',
          level,
          attributes: { kind: 'toilet', width: 20, depth: 28 },
        },
      },
    },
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
  ]);
  await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
  return toilet;
}

test.describe('EZD-1008 Rail on the 3D tab', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1008-1 pressing Wall in 3D opens Plan with the Wall tool', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects', 'edit_model', 'run_code_check']);
    await open3d(page);

    // 04 Tool rail: the standard rail's Plan-and-3D tools and the every-tab ones; the Plan-only ones are not there.
    const ids = await railIds(page);
    for (const t of ['select', 'move', 'wall', 'room-rect', 'door', 'window', 'cabinets', 'countertops'])
      expect(ids).toContain(t);
    for (const t of ['fixtures', 'electrical', 'ceiling', 'catalog', 'dimension', 'measure', 'check', 'help'])
      expect(ids).toContain(t);
    for (const t of ['text', 'sketch', 'revision-cloud', 'detail-callout', 'reference'])
      expect(ids).not.toContain(t);
    await expect(railTool(page, 'select')).toHaveAttribute('aria-pressed', 'true');

    // Measure and Select stay on 3D.
    await railTool(page, 'measure').click();
    await expect(railTool(page, 'measure')).toHaveAttribute('aria-pressed', 'true');
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
    await railTool(page, 'select').click();
    await expect(railTool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');

    // Wall: Plan, with the Wall tool on.
    await railTool(page, 'wall').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'plan-canvas')).toBeVisible();
    await expect(railTool(page, 'wall')).toHaveAttribute('aria-pressed', 'true');
    // And the Plan-only tools are back on Plan's rail.
    await expect(railTool(page, 'text')).toHaveCount(1);

    // With Wall still on from Plan, 3D shows Select, and Wall there opens Plan with Wall still on.
    await open3d(page);
    await expect(railTool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
    await railTool(page, 'wall').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect(railTool(page, 'wall')).toHaveAttribute('aria-pressed', 'true');
  });

  // AC-EZD-2085-2: what this test checks is as EZD-1008 wrote it (Plan left on Ceiling; Wall on the 3D rail opens
  // Plan on Floor with Wall pressed); only the wait after the Ceiling press changed (helpers/plan-surface.ts).
  // AC-EZD-2085-4: the gate's e2e step runs this test and the slowed one below.
  test('AC-EZD-1008-1 with Plan left on Ceiling, Wall in 3D opens Plan on Floor with the Wall tool', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects', 'edit_model']);
    const surface = () =>
      page.evaluate(() => (window as unknown as Win).__ezdraftPlan.drawn().surface);
    // EZD-2085: the press on Ceiling starts the lazy RCP code; the helper waits for the ceiling to be drawn.
    await showCeilingSurface(page);
    await expect.poll(surface).toBe('ceiling');
    await open3d(page);
    await railTool(page, 'wall').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect.poll(surface).toBe('floor');
    await expect(railTool(page, 'wall')).toHaveAttribute('aria-pressed', 'true');
  });

  // AC-EZD-2085-3: the same steps with the page's CPU slowed 4x (CDP Emulation.setCPUThrottlingRate), to stand in
  // for the GitHub runner. The ten runs in a row are this test with `--repeat-each 10`.
  test('AC-EZD-2085-3 with the CPU slowed 4x, Plan left on Ceiling, Wall in 3D opens Plan on Floor with the Wall tool', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await openAs(page, signInAs, ['view_projects', 'edit_model']);
    const surface = () =>
      page.evaluate(() => (window as unknown as Win).__ezdraftPlan.drawn().surface);
    await showCeilingSurface(page);
    await expect.poll(surface).toBe('ceiling');
    await open3d(page);
    await railTool(page, 'wall').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect.poll(surface).toBe('floor');
    await expect(railTool(page, 'wall')).toHaveAttribute('aria-pressed', 'true');
  });

  test('Catalog on the 3D rail opens the drawer over the 3D canvas and shows pressed', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects', 'edit_model']);
    await open3d(page);
    await railTool(page, 'catalog').click();
    await expect(id(page, 'catalog-drawer')).toBeVisible();
    await expect(railTool(page, 'catalog')).toHaveAttribute('aria-pressed', 'true');
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
    await railTool(page, 'catalog').click();
    await expect(id(page, 'catalog-drawer')).toHaveCount(0);
    // P on the 3D tab opens the drawer over the 3D canvas, which stays shown.
    await page.keyboard.press('p');
    await expect(id(page, 'catalog-drawer')).toBeVisible();
    await expect(railTool(page, 'catalog')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'scene-3d-surface')).toBeVisible();
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
  });

  test('Check on 3D lists the results there; Go to opens Plan with the object selected', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects', 'edit_model', 'run_code_check']);
    const toilet = await seedBath(page);
    const before = await planView(page);
    await open3d(page);
    await railTool(page, 'check').click();
    const p025 = id(page, 'check-item').and(page.locator('[data-rule-id="P-025"]'));
    await expect(p025).toBeVisible({ timeout: 15_000 });
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
    await p025.getByTestId('check-go-to').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => selected(page)).toEqual([toilet]);
    // Plan shows the object (zoomed to it, EZD-612 Go to).
    await expect.poll(() => planView(page)).not.toEqual(before);
  });

  test('a view-only member sees no drawing tools on the 3D rail; Measure still works', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects']);
    await open3d(page);
    const ids = await railIds(page);
    for (const t of ['wall', 'room-rect', 'door', 'window', 'move', 'dimension']) expect(ids).not.toContain(t);
    expect(ids).toContain('measure');
    await railTool(page, 'measure').click();
    await expect(railTool(page, 'measure')).toHaveAttribute('aria-pressed', 'true');
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
  });

  // vault/build/assumptions/EZD-1008.md Settled "Status bar": the default walls are 96" (8' 0", the plate) and the
  // vault's ridge is seeded at 120" (10' 0"); the Home view's target is the model's middle, inside the bath.
  test('the 3D status bar shows Target, Ridge and the frame rate', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects', 'edit_model']);
    await seedBath(page, true);
    await open3d(page);
    await expect(id(page, 'scene-3d-target-status')).toHaveText('Bath 2');
    await expect(id(page, 'scene-3d-ridge-status')).toHaveText('10\' 0" · plate 8\' 0"');
    // The frame rate shows once the camera has moved for a quarter second.
    await expect(id(page, 'scene-3d-fps-item')).toBeHidden();
    const box = (await id(page, 'scene-3d-surface').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) {
      await page.mouse.move(box.x + box.width / 2 + i * 4, box.y + box.height / 2);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect(id(page, 'scene-3d-fps-item')).toBeVisible();
    await expect(id(page, 'scene-3d-fps-status')).toHaveText(/^\d+ fps$/);
  });

  test('outside every room the Target reads "Outside rooms" and there is no Ridge', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects']);
    await open3d(page);
    await expect(id(page, 'scene-3d-target-status')).toHaveText('Outside rooms');
    await expect(id(page, 'scene-3d-ridge-status')).toHaveCount(0);
  });
});
