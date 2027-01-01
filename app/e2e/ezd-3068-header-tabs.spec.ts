// EZD-3068 (2.5D build spec "UI requirements > Screen layout": header view tabs "Plan, Elevation, 3D, Sheets, Render,
// Takeoff"; AC-EZD-3068-1 to -4). Desktop 1600 x 1000, untagged. Each test makes its own company with fixture S and its
// own member; the model is seeded through the `__ezdraftEditor` test hook (as takeoff-screen.spec.ts) and the plan's
// selection read through `__ezdraftSelection`. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  signedInJsContents,
  signedInJsSize,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __ezdraftSelection: { ids(): string[] };
};

const SPEC_TABS = ['Plan', 'Elevation', '3D', 'Sheets', 'Render', 'Takeoff'];

const id = (page: Page, testId: string) => page.getByTestId(testId);
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Views' }).locator('button, a');
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const selected = (page: Page) =>
  page.evaluate(() => [...(window as unknown as Win).__ezdraftSelection.ids()].map((s) => s.toLowerCase()).sort());

async function openSeeded(page: Page, signInAs: (email: string) => Promise<unknown>): Promise<string> {
  await openProject(page, signInAs);
  return seedKitchen(page);
}

// Signs a member with Edit model in and opens fixture S's P1, ready; returns its id.
async function openProject(page: Page, signInAs: (email: string) => Promise<unknown>): Promise<string> {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
  return ids.P1;
}

// A closed 144 x 120 Kitchen with its four New walls in one edit; returns once the save's wall numbers are in (as
// takeoff-screen.spec.ts seedRoom, EZD-2220), so the model does not change under the test.
async function seedKitchen(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const ring: Point[] = [
    { x: 0, y: 0 },
    { x: 144, y: 0 },
    { x: 144, y: 120 },
    { x: 0, y: 120 },
  ];
  const walls = ring.map((start, i) => {
    const made = createWallData({ start, end: ring[(i + 1) % 4]!, level, thicknessSide: 'right', status: 'new' });
    if (!made.ok) throw new Error('wall data');
    return { id: crypto.randomUUID(), value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } };
  });
  const roomId = crypto.randomUUID();
  const room = {
    id: roomId,
    value: {
      type: 'room',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { boundary: ring },
        status: 'new',
        level,
        attributes: newRoomAttributes('Kitchen'),
        closureOverride: null,
      },
    },
  };
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), [...walls, room]);
  const wallIds = walls.map((w) => w.id.toLowerCase());
  await expect
    .poll(
      () =>
        page.evaluate((want) => {
          const objects = (window as unknown as Win).__ezdraftEditor.objects();
          return want.every((w) => {
            const o = objects.find((x) => x.id.toLowerCase() === w);
            const attrs = o?.data.attributes as { number?: unknown } | undefined;
            return typeof attrs?.number === 'number';
          });
        }, wallIds),
      { timeout: 30_000 },
    )
    .toBe(true);
  return roomId;
}

test.describe('EZD-3068 header tabs', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3068-4: Elevation, then Takeoff, show each screen, and Plan returns to the plan with the selection kept', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const roomId = await openSeeded(page, signInAs);

    // AC-1: exactly the six tabs, in the spec's order, Plan the open one.
    await expect(tabs(page)).toHaveText(SPEC_TABS);
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    // AC-2: the left panel has no Takeoff tab.
    await expect(id(page, 'left-panel-tab-layers')).toBeVisible();
    await expect(id(page, 'left-panel-tab-takeoff')).toHaveCount(0);

    // Select the Kitchen on the plan (its Rooms row).
    await id(page, 'left-panel-tab-rooms').click();
    await id(page, 'room-row').filter({ hasText: 'Kitchen' }).click();
    await expect.poll(() => selected(page)).toEqual([roomId.toLowerCase()]);
    const planCheck = await page.locator('[data-rail-tool="check"]').count();

    await tab(page, 'Elevation').click();
    await expect(tab(page, 'Elevation')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'elevation-panel')).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'elevation-drawing')).toBeVisible({ timeout: 30_000 });

    // AC-2: Takeoff shows the takeoff table in the main area, with its own left panel part.
    await tab(page, 'Takeoff').click();
    await expect(tab(page, 'Takeoff')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'takeoff-table')).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'takeoff-line').first()).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'takeoff-panel')).toBeVisible();
    await expect(id(page, 'elevation-panel')).toHaveCount(0);
    // The rail: Select and Help, and Check where the Plan shows it; no drawing tools.
    await expect(page.locator('[data-rail-tool="select"]')).toHaveCount(1);
    await expect(page.locator('[data-rail-tool="help"]')).toHaveCount(1);
    await expect(page.locator('[data-rail-tool="check"]')).toHaveCount(planCheck);
    await expect(page.locator('[data-rail-tool="wall"]')).toHaveCount(0);

    await tab(page, 'Plan').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'takeoff-table')).toHaveCount(0);
    await expect(id(page, 'plan-canvas')).toBeVisible();
    await expect(id(page, 'left-panel')).toBeVisible();
    expect(await selected(page)).toEqual([roomId.toLowerCase()]);
  });

  test('AC-EZD-3068-3: keys 1 to 6 choose the six tabs in order; AC-EZD-3068-1: a focused tab shows its ring', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openSeeded(page, signInAs);

    for (const [k, name] of [
      ['2', 'Elevation'],
      ['6', 'Takeoff'],
      ['3', '3D'],
      ['4', 'Sheets'],
      ['5', 'Render'],
      ['1', 'Plan'],
    ] as const) {
      await page.keyboard.press(k);
      await expect(tab(page, name), `key ${k}`).toHaveAttribute('aria-current', 'page');
    }
    await expect(id(page, 'plan-canvas')).toBeVisible();

    // Reached by keyboard, a header tab draws a visible focus ring.
    await tab(page, 'Plan').focus();
    await page.keyboard.press('Tab');
    const elevation = tab(page, 'Elevation');
    await expect(elevation).toBeFocused();
    const ring = await elevation.evaluate((el) => {
      const s = getComputedStyle(el);
      return { visible: el.matches(':focus-visible'), style: s.outlineStyle, width: s.outlineWidth };
    });
    expect(ring).toEqual({ visible: true, style: 'solid', width: '2px' });
  });

  test('AC-EZD-3068-2: the takeoff screen is not in the editor first load, loads when Takeoff is chosen, and the route stays within 480,000 bytes', async ({
    page,
    browser,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    // No model change, so the live takeoff (which loads on the first change) does not load either.
    const projectId = await openProject(page, signInAs);
    const state = await page.context().storageState();
    const url = `/projects/${projectId}`;
    const contents = await signedInJsContents(browser, state, url, 'editor');
    expect('error' in contents).toBe(false);
    const modules = Object.keys((contents.details as { modules?: Record<string, number> }).modules ?? {});
    // The measure saw the editor's own code, so an absence below is not an empty list.
    expect(modules).toContain('app:editor/features/takeoff.tsx');
    expect(
      modules.filter((m) => m.startsWith('app:lazy/takeoff-screen/') || m.includes('takeoff-screen.messages')),
    ).toEqual([]);
    // EZD-2080 R1's limit for the editor route, not raised.
    const size = await signedInJsSize(browser, state, url);
    expect('error' in size).toBe(false);
    expect('value' in size ? size.value : Infinity).toBeLessThanOrEqual(480_000);

    // Chosen, the screen's code arrives and the table shows.
    await tab(page, 'Takeoff').click();
    await expect(id(page, 'takeoff-table')).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'left-panel-tab-takeoff')).toHaveCount(0);
  });
});
