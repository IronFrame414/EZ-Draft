// EZD-516 (AC-EZD-516-1 "A finish picked from the catalog picker is stored on the beam set and shows in the inspector";
// AC-EZD-516-2 "Duplicate and Delete in More work"; AC-EZD-516-3 "a view-only user cannot drag a beam"; S05 Controls
// "Beam finish (client selection)", "More (…): Menu: Duplicate, Save as group, Show in 3D, Delete ... hidden without
// it", "Keyboard shortcuts"; S05 States "Locked / view-only"; 05-screens.md Q-0768 "Trim and beams"; board S05Ceiling
// "Client selections", "Beam finish", "Faux walnut, hand-hewn"; vault/build/assumptions/EZD-516.md Settled rows: Show
// in 3D hidden until the 3D view, B is the Beam key). Desktop 1600 x 1000, untagged. Each test makes its own company
// with fixture S and its own member; the model is seeded and read through the `__ezdraftEditor` and `__ezdraftPlan`
// test hooks. No import.meta or __dirname (L-017).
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
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { drawn(): { surface: string }; handle: { modelToScreen(p: Point): Point } };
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
const tool = (page: Page, t: string) =>
  page.locator('[data-shell-region="rail"]').locator(`[data-rail-tool="${t}"]`);
const surface = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.drawn().surface);
const beams = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Window2).__ezdraftEditor.objects().filter((o) => o.type === 'beam'),
  );
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

async function screenOf(page: Page, p: Point): Promise<Point> {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (q) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(q),
    p,
  );
  return { x: box.x + s.x, y: box.y + s.y };
}

async function clickModel(page: Page, p: Point) {
  const s = await screenOf(page, p);
  await page.mouse.click(s.x, s.y);
}

// A closed 144 x 120 room with its four Existing walls and a flat ceiling, in one edit (as ceiling-rcp.spec.ts).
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

// On the Ceiling view, the Beam key (B) turns the Beam tool on and a click in the room places a set and selects it.
async function placeBeams(page: Page) {
  await id(page, 'surface-ceiling').click();
  await expect.poll(() => surface(page)).toBe('ceiling');
  await page.keyboard.press('b');
  await expect(tool(page, 'beam')).toHaveAttribute('aria-pressed', 'true');
  await clickModel(page, { x: 72, y: 60 });
  await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
  await expect.poll(async () => (await beams(page)).length).toBe(1);
  // V ends the tool (S05 Decision 9 "V for Select stays").
  await page.keyboard.press('v');
  await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
}

test.describe('EZD-516 beam finish, More menu, canvas', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-516-1: a finish picked from the catalog picker is stored on the set and shows in the inspector', async ({
    page,
    signInAs,
  }) => {
    const { ids, user, tenant } = await fixtureS(['view_projects', 'edit_model']);
    const [walnut] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name)
      values (${tenant}::uuid, 'trim_beams', 'Faux walnut, hand-hewn') returning id`;
    await harnessSql()`insert into public.catalog_item (tenant_id, category, name)
      values (${tenant}::uuid, 'tile', 'Subway 3x6')`;
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedRoom(page);
    await placeBeams(page);

    // Client selections, with the Beam finish tile; nothing picked yet.
    await expect(id(page, 'beam-selections')).toContainText('Client selections');
    await expect(id(page, 'beam-finish')).toContainText('Beam finish');
    await expect(id(page, 'beam-finish-name')).toHaveText('Pick a finish');

    // The tile opens the catalog picker filtered to beam finishes: only the Trim and beams group.
    await id(page, 'beam-finish').click();
    await expect(id(page, 'catalog-picker')).toBeVisible();
    await expect(page.locator('[data-testid^="catalog-category-"]')).toHaveCount(1);
    await expect(id(page, 'catalog-category-trim_beams')).toContainText('Trim and beams');
    await expect(id(page, 'catalog-item')).toHaveCount(1);
    await id(page, 'catalog-item').click();

    // Stored on the beam set, shown on the tile, and the picker is closed.
    await expect(id(page, 'beam-finish-name')).toHaveText('Faux walnut, hand-hewn');
    await expect(id(page, 'catalog-picker')).toHaveCount(0);
    const [set] = await beams(page);
    expect((set!.data.attributes as { finishItemId?: string }).finishItemId).toBe(walnut!.id);

    // It is saved with the model: after a reload the set still names the finish.
    await saved(page);
    await page.reload();
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await id(page, 'surface-ceiling').click();
    await expect.poll(() => surface(page)).toBe('ceiling');
    await clickModel(page, { x: 72, y: 60 });
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
    await expect(id(page, 'beam-finish-name')).toHaveText('Faux walnut, hand-hewn');
  });

  test('AC-EZD-516-2: Duplicate and Delete in More work', async ({ page, signInAs }) => {
    const { ids, user } = await fixtureS(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedRoom(page);
    await placeBeams(page);
    const [first] = await beams(page);

    // More on the ceiling plan: Duplicate, Save as group, Show in 3D (EZD-1017, once the 3D module is in) and Delete.
    await id(page, 'inspector-more').click();
    const menu = id(page, 'more-menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveText(
      ['Duplicate', 'Save as group', 'Show in 3D', 'Delete'],
      { timeout: 15_000 },
    );

    // Duplicate: a second set with the same fields, selected, in one undo step.
    await id(page, 'menu-duplicate').click();
    await expect(menu).toHaveCount(0);
    await expect.poll(async () => (await beams(page)).length).toBe(2);
    const copy = (await beams(page)).find((b) => b.id !== first!.id)!;
    expect(copy.data.attributes).toEqual(first!.data.attributes);
    expect((copy.data.geometry as { roomId: string }).roomId).toBe(
      (first!.data.geometry as { roomId: string }).roomId,
    );
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await beams(page)).map((b) => b.id)).toEqual([first!.id]);

    // Delete: the selected set is removed.
    await clickModel(page, { x: 72, y: 60 });
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
    await id(page, 'inspector-more').click();
    await id(page, 'menu-delete').click();
    await expect.poll(async () => (await beams(page)).length).toBe(0);
  });

  test('AC-EZD-516-3: a view-only user cannot drag a beam', async ({ page, signInAs }) => {
    const { ids, user, tenant } = await fixtureS(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedRoom(page);
    await placeBeams(page);
    const [placed] = await beams(page);
    await saved(page);

    // The same member, now without Edit model.
    await setPermissions(tenant, user.membershipId, ['view_projects'] as never);
    await page.reload();
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await id(page, 'surface-ceiling').click();
    await expect.poll(() => surface(page)).toBe('ceiling');

    // Select still works; the inspector is read only, with no More and no finish button.
    await clickModel(page, { x: 72, y: 60 });
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
    await expect(id(page, 'inspector-view-only')).toBeVisible();
    await expect(id(page, 'inspector-more')).toHaveCount(0);
    await expect(id(page, 'beam-finish')).toContainText('Beam finish');
    await expect(page.locator('button[data-testid="beam-finish"]')).toHaveCount(0);

    // A press and drag on the set moves nothing: the spacing pill, which sits on the set's far edge, stays where it
    // is while the pointer is down and after it is let go.
    const pill = id(page, 'beam-spacing-pill');
    await expect(pill).toBeVisible();
    const at = await pill.boundingBox();
    const from = await screenOf(page, { x: 72, y: 60 });
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 10, { steps: 6 });
    await page.mouse.move(from.x + 60, from.y + 20, { steps: 6 });
    expect(await pill.boundingBox()).toEqual(at);
    await page.mouse.up();
    expect(await pill.boundingBox()).toEqual(at);

    // The Beam key turns no tool on, and Delete removes nothing.
    await page.keyboard.press('b');
    await expect(tool(page, 'beam')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Delete');
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');

    // The stored set is as it was placed.
    const stored = await harnessSql()<{ data: { geometry: unknown } }[]>`
      select data from public.model_object where object_id = ${placed!.id}::uuid`;
    expect(stored).toHaveLength(1);
    expect(stored[0]!.data.geometry).toEqual(placed!.data.geometry);
  });
});
