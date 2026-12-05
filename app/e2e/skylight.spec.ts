// EZD-649 (AC-EZD-649-1 "A skylight placed on the RCP is in the drawing list of the plan and the RCP ... and survives
// reload"; phase-57 EZD-649 "Skylight and Tubular skylight placed on the RCP tab beside the attic hatch"; Settled
// wording "Skylight, Tubular skylight"). Desktop 1600 x 1000, untagged. The test makes its own company with fixture S
// and its own member; helpers are copies of ceiling-devices.spec.ts. The drawing list items themselves are checked by
// src/editor/tools/skylight-tool.test.ts; here the skylight is placed, edited, reloaded and picked on the floor plan.
// No import.meta or __dirname (L-017).
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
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

type Drawn = { surface: string };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { drawn(): Drawn; handle: { modelToScreen(p: Point): Point } };
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
};

async function fixtureS(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { ids, user, tenant };
}

const id = (page: Page, testId: string) => page.getByTestId(testId);
const rail = (page: Page) => page.locator('[data-shell-region="rail"]');
const tool = (page: Page, t: string) => rail(page).locator(`[data-rail-tool="${t}"]`);
const drawn = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.drawn());

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

// A closed 144 x 120 room with its four Existing walls, in one edit (as ceiling-devices.spec.ts).
async function seedRoom(page: Page) {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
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
    const made = createWallData({
      start,
      end: ring[(i + 1) % 4]!,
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
  const room = {
    id: crypto.randomUUID(),
    value: {
      type: 'room',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { boundary: ring },
        status: 'existing',
        level,
        attributes: newRoomAttributes('Family room'),
        closureOverride: null,
      },
    },
  };
  await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [...walls, room],
  );
}

const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function clickModel(page: Page, p: Point) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (q) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(q),
    p,
  );
  await page.mouse.click(box.x + s.x, box.y + s.y);
}


const skylights = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Window2).__ezdraftEditor
      .objects()
      .filter((o) => o.type === 'skylight')
      .map((o) => ({
        id: o.id,
        kind: (o.data.attributes as { kind: string }).kind,
        glazing: (o.data.attributes as { glazing: string | null }).glazing,
        center: (o.data.geometry as { center: Point }).center,
      })),
  );

test.describe('EZD-649 skylights', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-649-1: a skylight placed on the RCP persists after reload and is the same object on the plan', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedRoom(page);
    await id(page, 'surface-ceiling').click();
    await expect.poll(async () => (await drawn(page)).surface).toBe('ceiling');

    // The Access panel tool offers Skylight and Tubular skylight beside the attic hatch.
    await tool(page, 'access-panel').click();
    await expect(id(page, 'ceiling-device-attic_hatch')).toBeVisible();
    await expect(id(page, 'ceiling-device-skylight')).toHaveText('Skylight');
    await expect(id(page, 'ceiling-device-tubular')).toHaveText('Tubular skylight');
    await id(page, 'ceiling-device-skylight').click();
    await expect(id(page, 'ceiling-device-skylight')).toHaveAttribute('aria-pressed', 'true');
    await clickModel(page, { x: 72, y: 60 });
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'skylight');
    await expect(id(page, 'inspector-title')).toHaveText('Skylight');
    await id(page, 'skylight-glazing').selectOption('laminated');
    await expect.poll(async () => (await skylights(page)).map((s) => s.glazing)).toEqual(['laminated']);
    const [placed] = await skylights(page);
    expect(placed!.kind).toBe('skylight');

    // Persist: after the save, a reload brings it back under the same id with its glazing.
    await saved(page);
    await page.reload();
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await expect.poll(async () => (await skylights(page)).length).toBe(1);
    expect(await skylights(page)).toEqual([placed]);

    // On the floor plan: a click on it selects the one skylight.
    await expect.poll(async () => (await drawn(page)).surface).toBe('floor');
    await clickModel(page, placed!.center);
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'skylight');
    await expect(id(page, 'skylight-glazing')).toHaveValue('laminated');
  });
});
