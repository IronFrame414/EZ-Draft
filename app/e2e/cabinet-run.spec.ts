// EZD-404 (S04 Layout; S04 Controls "Click box (plan strip or elevation) | Selects that box; same box highlights in both
// views"; S04 Permissions "View projects: view runs, plan strip, elevation"; AC-EZD-404-1, -2). Desktop 1600 x 1000.
// Each test makes its own company (never tenant 1) with fixture S and its own member. Board S04's back wall run (a 3"
// filler, B15, DW24, SB36, B18, B21 = 117"; two uppers) on a 117 1/2" wall is seeded through the editor hook. Helpers
// are copies of measure.spec.ts. No import.meta or __dirname (L-017).
// EZD-406 (S04 Controls (inspector); AC-EZD-406-1, -2): the box inspector, with the company's R23 Generic line and
// one priced Shaker sink base in its catalog.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const EDITOR = ['view_projects', 'edit_model'];
const VIEWER = ['view_projects'];

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, EDITOR as never);
  return { tenant, ids, user };
}

type Obj = { id: string; type: string; data: Record<string, unknown> };
type View = { x: number; y: number; ppi: number };
type Window2 = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftPlan: {
    handle: {
      setView(v: View): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
  __ezdraftSelection: { ids(): string[] };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const tool = (page: Page, which: string) => page.locator(`[data-rail-tool="${which}"]`);
const box = (page: Page, cabinetId: string, view: 'plan' | 'elevation') =>
  page.locator(`[data-cabinet-id="${cabinetId}"][data-view="${view}"]`);
const selectedIn = (page: Page, view: 'plan' | 'elevation') =>
  page
    .locator(`[data-view="${view}"][data-selected="true"]`)
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-cabinet-id')));

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

// Clicks the plan at a model point (view: model (0,0) at region px (128, 384), 8/3 px per inch; as measure.spec.ts).
async function clickPlan(page: Page, x: number, y: number) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
  const region = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!region) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  await page.mouse.move(region.x + s.x, region.y + s.y);
  await page.mouse.click(region.x + s.x, region.y + s.y);
}
const planSelection = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());
const countOf = (page: Page, type: string) =>
  page.evaluate(
    (t) =>
      (window as unknown as Window2).__ezdraftEditor.objects().filter((o) => o.type === t).length,
    type,
  );

const CODES = ['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21', 'W1530', 'W3030'];

// Seeds the wall and the run; returns the member ids by code.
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
  const boxData = (code: string, boxType: string, width: number, faceLayout: string) => ({
    status: 'new',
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
        status: 'new',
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

test.describe('EZD-404 Plan strip and elevation', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-404-1, -2 a box clicked in either view is drawn selected in both; the chain adds to 117"', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(tool(page, 'cabinets')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');
    await expect(id(page, 'cabinet-run-counts')).toHaveText('5 boxes · 1 filler');
    await expect(id(page, 'status-cabinet-view')).toHaveText('Plan + elevation A');

    // AC-EZD-404-2: the chain widths in order, adding to the run total.
    const chain = await page
      .locator('[data-chain-id]')
      .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-width'))));
    expect(chain).toEqual([3, 15, 24, 36, 18, 21]);
    expect(chain.reduce((a, b) => a + b, 0)).toBe(117);

    // AC-EZD-404-1: a click in the plan strip marks the box in both views.
    await box(page, ids.SB36, 'plan').click();
    await expect.poll(() => selectedIn(page, 'plan')).toEqual([ids.SB36]);
    await expect.poll(() => selectedIn(page, 'elevation')).toEqual([ids.SB36]);
    // Drawn blue: the selected outline takes the cobalt stroke, the others keep theirs.
    const stroke = (cabinetId: string) =>
      box(page, cabinetId, 'elevation')
        .locator('rect')
        .first()
        .evaluate((e) => getComputedStyle(e).stroke);
    expect(await stroke(ids.SB36)).not.toBe(await stroke(ids.B15));

    // ... and a click in the elevation moves it, in both views.
    await box(page, ids.B18, 'elevation').click();
    await expect.poll(() => selectedIn(page, 'plan')).toEqual([ids.B18]);
    await expect.poll(() => selectedIn(page, 'elevation')).toEqual([ids.B18]);
    // A click on B15 in the plan strip, near the wall where W1530 lies over it, picks B15, not the upper.
    const b15 = await box(page, ids.B15, 'plan').boundingBox();
    if (!b15) throw new Error('B15 has no box');
    await page.mouse.click(b15.x + b15.width / 2, b15.y + 3);
    await expect.poll(() => selectedIn(page, 'plan')).toEqual([ids.B15]);
    await expect.poll(() => selectedIn(page, 'elevation')).toEqual([ids.B15]);
    await box(page, ids.W3030, 'elevation').click();
    await expect.poll(() => selectedIn(page, 'plan')).toEqual([ids.W3030]);

    // Esc clears the selection, then ends the tool.
    await page.keyboard.press('Escape');
    await expect.poll(() => selectedIn(page, 'elevation')).toEqual([]);
    await expect(tool(page, 'cabinets')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'cabinet-run')).toHaveCount(0);
  });

  test('the plan under the screen is never edited: a selected wall survives C, Delete, Ctrl+A, Backspace', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    await seedRun(page);
    await saved(page);
    expect(await countOf(page, 'wall')).toBe(1);

    await clickPlan(page, 60, 0);
    await expect.poll(() => planSelection(page)).toHaveLength(1);
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');
    await expect.poll(() => planSelection(page)).toEqual([]);
    await page.keyboard.press('Delete');
    await page.keyboard.press('ControlOrMeta+a');
    await expect.poll(() => planSelection(page)).toEqual([]);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('ControlOrMeta+v');
    expect(await countOf(page, 'wall')).toBe(1);
    expect(await countOf(page, 'cabinet_box')).toBe(7);
    expect(await countOf(page, 'cabinet_run')).toBe(1);
  });

  test('a view-only user opens the cabinet run screen from the rail', async ({
    page,
    signInAs,
  }) => {
    const { tenant, ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);
    await setPermissions(tenant, user.membershipId, VIEWER as never);
    await page.reload();
    await openReady(page, project.P1);

    await expect(tool(page, 'wall')).toHaveCount(0);
    await tool(page, 'cabinets').click();
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');
    await box(page, ids.B15, 'elevation').click();
    await expect.poll(() => selectedIn(page, 'plan')).toEqual([ids.B15]);
  });
});

// EZD-405 (AC-EZD-405-1 "Dragging a B15 edge one step relabels it B18"; S04 Controls "Drag box side edge | Resizes width
// in the run increment (3") | Code updates (e.g. B15 to B18)", "Shift+click box", "Drag box | Reorders within the run",
// "Chain dimension text | Click to type an exact width", "Delete / Backspace", "Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z"). Board
// S04's run as above; the drawing is in inches, so B15's elevation box is 15" wide on screen and one step is a fifth of it.
const objOf = (page: Page, objectId: string) =>
  page.evaluate(
    (i) =>
      (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.id === i)?.data
        .attributes ?? null,
    objectId,
  ) as Promise<{ code: string; width: number } | null>;
const chainWidths = (page: Page) =>
  page
    .locator('[data-chain-id]')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-width'))));

test.describe('EZD-405 Box editing on canvas', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-405-1 dragging the B15 right edge one 3" step relabels it B18; undo and redo', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');

    const b15 = await box(page, ids.B15, 'elevation').boundingBox();
    const edge = await page.locator(`[data-edge-of="${ids.B15}"][data-edge="right"]`).boundingBox();
    if (!b15 || !edge) throw new Error('B15 has no box');
    const step = (b15.width / 15) * 3;
    const y = edge.y + edge.height / 2;
    await page.mouse.move(edge.x + edge.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width / 2 + step / 2, y, { steps: 4 });
    await page.mouse.move(edge.x + edge.width / 2 + step, y, { steps: 4 });
    // Live while dragging: the plan strip already reads B18.
    await expect(box(page, ids.B15, 'plan').locator('text')).toHaveText('B18');
    await page.mouse.up();

    await expect(box(page, ids.B15, 'plan').locator('text')).toHaveText('B18');
    await expect.poll(() => objOf(page, ids.B15)).toMatchObject({ code: 'B18', width: 18 });
    expect(await chainWidths(page)).toEqual([3, 18, 24, 36, 18, 21]);
    await expect.poll(() => selectedIn(page, 'elevation')).toEqual([ids.B15]);
    await saved(page);

    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => objOf(page, ids.B15)).toMatchObject({ code: 'B15', width: 15 });
    expect(await chainWidths(page)).toEqual([3, 15, 24, 36, 18, 21]);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => objOf(page, ids.B15)).toMatchObject({ code: 'B18', width: 18 });
    await saved(page);
    // Saved: the relabelled box comes back after a reload.
    await page.reload();
    await openReady(page, project.P1);
    expect(await objOf(page, ids.B15)).toMatchObject({ code: 'B18', width: 18 });
  });

  test('typed chain width, drag to reorder, Shift+click and Delete', async ({ page, signInAs }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');

    // The 21" chain text: type 24 and Enter; B21 becomes B24.
    await page.locator(`[data-chain-id="${ids.B21}"] text`).click();
    await expect(id(page, 'cabinet-dim-input')).toBeFocused();
    await id(page, 'cabinet-dim-input').fill('24');
    await page.keyboard.press('Enter');
    await expect.poll(() => objOf(page, ids.B21)).toMatchObject({ code: 'B24', width: 24 });
    await expect(id(page, 'cabinet-dim-entry')).toHaveCount(0);

    // B15 dragged onto the middle of SB36's right half lands after SB36; the others shift.
    const b15 = await box(page, ids.B15, 'elevation').boundingBox();
    const sb36 = await box(page, ids.SB36, 'elevation').boundingBox();
    if (!b15 || !sb36) throw new Error('no boxes');
    await page.mouse.move(b15.x + b15.width / 2, b15.y + b15.height / 2);
    await page.mouse.down();
    await page.mouse.move(sb36.x + sb36.width * 0.8, b15.y + b15.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => chainWidths(page)).toEqual([3, 24, 36, 15, 18, 24]);

    // Shift+click takes two boxes; Delete removes both, and the run total drops by 33".
    await box(page, ids.B15, 'elevation').click();
    await box(page, ids.B18, 'elevation').click({ modifiers: ['Shift'] });
    await expect.poll(() => selectedIn(page, 'elevation')).toEqual([ids.B15, ids.B18]);
    await page.keyboard.press('Delete');
    await expect.poll(() => chainWidths(page)).toEqual([3, 24, 36, 24]);
    await expect(id(page, 'cabinet-run-counts')).toHaveText('3 boxes · 1 filler');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => chainWidths(page)).toEqual([3, 24, 36, 15, 18, 24]);
    await saved(page);
  });

  test('a view-only user gets no edge handles and no edits', async ({ page, signInAs }) => {
    const { tenant, ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);
    await setPermissions(tenant, user.membershipId, VIEWER as never);
    await page.reload();
    await openReady(page, project.P1);
    await tool(page, 'cabinets').click();
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');
    await expect(page.locator('[data-edge]')).toHaveCount(0);
    await box(page, ids.B15, 'elevation').click();
    await page.keyboard.press('Delete');
    expect(await chainWidths(page)).toEqual([3, 15, 24, 36, 18, 21]);
  });
});

// EZD-410 (AC-EZD-410-1 "A wall move that strands a cabinet flags it red"; S04 Validation "Hosted cabinet left off a
// wall after a wall move: red 'Not on a wall' flag"). Board S04's run as above, its start on the wall line at (0,0).
// The wall is moved 6" with the Move tool (as move.spec.ts B1); the run stays where it stands, off the wall.
const resolved = (page: Page, prop: 'color' | 'stroke', token: string) =>
  page.evaluate(
    ([p, tk]) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      el.style.setProperty(p, `var(${tk})`);
      document.querySelector('svg')!.appendChild(el);
      const v = getComputedStyle(el).getPropertyValue(p);
      el.remove();
      return v;
    },
    [prop, token] as const,
  );
// Moves the pointer to a model point (the view clickPlan sets) without clicking.
async function hoverPlan(page: Page, x: number, y: number) {
  const region = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!region) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  await page.mouse.move(region.x + s.x, region.y + s.y, { steps: 4 });
}
const wallStartY = (page: Page) =>
  page.evaluate(() => {
    const w = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'wall');
    return (w?.data.geometry as { start: { y: number } } | undefined)?.start.y ?? null;
  });

test.describe('EZD-410 Cabinet flags and states', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-410-1 moving the host wall 6" away flags the run red: Not on a wall; undo clears it', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);

    // On its wall: no flag, no box flagged.
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');
    await expect(id(page, 'cabinet-run-not-on-wall')).toHaveCount(0);
    await expect(page.locator('[data-flagged="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(id(page, 'cabinet-run')).toHaveCount(0);

    // Move the wall 6" off the run.
    await page.keyboard.press('m');
    await expect(tool(page, 'move')).toHaveAttribute('aria-pressed', 'true');
    await clickPlan(page, 60, 0);
    await expect.poll(() => planSelection(page)).toHaveLength(1);
    await clickPlan(page, 60, 0);
    await hoverPlan(page, 60, 40);
    await page.keyboard.type('6"');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => Math.abs((await wallStartY(page)) ?? 0), { timeout: 15_000 })
      .toBeCloseTo(6, 9);
    await saved(page);

    await page.keyboard.press('Escape');
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');
    const flag = id(page, 'cabinet-run-not-on-wall');
    await expect(flag).toHaveText('Not on a wall');
    // Red: the flag text and the boxes' outlines take the red tokens.
    expect(await flag.evaluate((e) => getComputedStyle(e).color)).toBe(
      await resolved(page, 'color', '--ez-red-text'),
    );
    const red = await resolved(page, 'stroke', '--ez-red');
    for (const code of ['B15', 'SB36', 'W3030']) {
      for (const v of ['plan', 'elevation'] as const) {
        await expect(box(page, ids[code]!, v)).toHaveAttribute('data-flagged', 'true');
        expect(
          await box(page, ids[code]!, v)
            .locator('rect')
            .first()
            .evaluate((e) => getComputedStyle(e).stroke),
        ).toBe(red);
      }
    }

    // Undo puts the wall back: the run is on it again.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => wallStartY(page)).toBe(0);
    await expect(flag).toHaveCount(0);
    await expect(page.locator('[data-flagged="true"]')).toHaveCount(0);
  });
});

test.describe('EZD-406 Box inspector', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function withCatalog(permissions: string[]) {
    const tenant = await createTenant();
    const project = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, permissions as never);
    await harnessSql()`select private.seed_catalog_generic_line(${tenant}::uuid)`;
    await harnessSql()`insert into public.catalog_item
      (tenant_id, category, subcategory, line, name, brand, model, width, depth, height, finish, unit_cost)
      values (${tenant}::uuid, 'cabinets', 'sink_base', 'Shaker', 'Sink base', 'Supplier', 'SB36-SH',
              36, 24, 34.5, 'Shaker, Midnight', 1.25)`;
    return { project, user };
  }

  test('AC-EZD-406-1, -2 the inspector shows the box; swap keeps its run position; cost with See company costs', async ({
    page,
    signInAs,
  }) => {
    const { project, user } = await withCatalog([...EDITOR, 'see_company_costs']);
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await box(page, ids.SB36, 'elevation').click();
    await expect(id(page, 'box-inspector-title')).toHaveText('SB36 · Sink base');
    await expect(id(page, 'box-inspector-position')).toHaveText('Box 3 of 5 in back wall run');
    await expect(id(page, 'box-inspector-width')).toHaveValue('36"');
    await expect(id(page, 'box-inspector-height')).toHaveValue('34 1/2"');

    const runOrder = () =>
      page.evaluate(() => {
        const run = (window as unknown as Window2).__ezdraftEditor
          .objects()
          .find((o) => o.type === 'cabinet_run');
        return (run?.data.attributes as { base: string[] }).base;
      });
    const before = await runOrder();

    await id(page, 'box-inspector-swap').click();
    await id(page, 'box-inspector-swap-list')
      .locator('[data-testid="box-inspector-swap-item"]', { hasText: 'SB36-SH' })
      .click();
    await expect(id(page, 'box-inspector-title')).toHaveText('SB36-SH · Sink base');
    // AC-EZD-406-1: same place in the run.
    await expect(id(page, 'box-inspector-position')).toHaveText('Box 3 of 5 in back wall run');
    expect(await runOrder()).toEqual(before);
    await expect.poll(() => selectedIn(page, 'elevation')).toEqual([ids.SB36]);
    await expect(id(page, 'box-inspector-item')).toHaveText('[Supplier] SB36-SH');
    // AC-EZD-406-2: with See company costs the Cost row shows.
    await expect(id(page, 'box-inspector-cost')).toHaveText('$1.25 · internal');
    await saved(page);

    // A typed width updates the code, as on the canvas (B15 to B18).
    await box(page, ids.B15, 'elevation').click();
    await id(page, 'box-inspector-width').fill('18');
    await id(page, 'box-inspector-width').press('Enter');
    await expect(id(page, 'box-inspector-title')).toHaveText('B18 · Base');
  });

  test('AC-EZD-406-2 without See company costs the Cost row is absent', async ({ page, signInAs }) => {
    const { project, user } = await withCatalog(EDITOR);
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await box(page, ids.SB36, 'elevation').click();
    await id(page, 'box-inspector-swap').click();
    await id(page, 'box-inspector-swap-list')
      .locator('[data-testid="box-inspector-swap-item"]', { hasText: 'SB36-SH' })
      .click();
    await expect(id(page, 'box-inspector-item')).toHaveText('[Supplier] SB36-SH');
    await expect(id(page, 'box-inspector-cost')).toHaveCount(0);
    await expect(id(page, 'box-inspector')).not.toContainText('internal');
  });
});

// EZD-409 (S04 Controls "Cabinet schedule | Inspector footer | Opens the schedule: code, qty, finish, notes"; S04
// Permissions "Export: export the cabinet schedule (CSV/PDF) from the schedule view"; AC-EZD-409-1, -2). Expected
// values: board S04's run, one of each of its 8 codes; after the B15 is duplicated the plan holds two B15.
test.describe('EZD-409 Cabinet schedule', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const scheduleCounts = (page: Page) =>
    page
      .locator('[data-testid="cabinet-schedule-row"]')
      .evaluateAll((rows) =>
        rows.map((r) => [
          r.getAttribute('data-code'),
          r.querySelector('[data-testid="cabinet-schedule-qty"]')?.textContent,
        ]),
      );

  test('AC-EZD-409-1, -2 the schedule counts the plan; Export CSV downloads one row per code', async ({
    page,
    signInAs,
  }) => {
    const { tenant, ids: project, user } = await fixtureS();
    await setPermissions(tenant, user.membershipId, [...EDITOR, 'export'] as never);
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    // A second B15: Duplicate from the box's context menu.
    await box(page, ids.B15!, 'elevation').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await saved(page);

    await box(page, ids.SB36!, 'elevation').click();
    await id(page, 'box-inspector-schedule').click();
    await expect(id(page, 'cabinet-schedule')).toBeVisible();
    // AC-EZD-409-1: counts match the plan.
    await expect
      .poll(() => scheduleCounts(page))
      .toEqual([
        ['B15', '2'],
        ['B18', '1'],
        ['B21', '1'],
        ['DW24', '1'],
        ['F3', '1'],
        ['SB36', '1'],
        ['W1530', '1'],
        ['W3030', '1'],
      ]);

    // AC-EZD-409-2: the CSV has one row per code.
    const download = page.waitForEvent('download');
    await id(page, 'cabinet-schedule-export').click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Cabinet schedule.csv');
    const stream = await file.createReadStream();
    let csv = '';
    for await (const chunk of stream) csv += String(chunk);
    expect(csv.split('\r\n')).toEqual([
      'Code,Qty,Finish,Notes',
      'B15,2,,Back wall run',
      'B18,1,,Back wall run',
      'B21,1,,Back wall run',
      'DW24,1,,Back wall run',
      'F3,1,,Back wall run',
      'SB36,1,,Back wall run',
      'W1530,1,,Back wall run',
      'W3030,1,,Back wall run',
      '',
    ]);

    await id(page, 'cabinet-schedule-close').click();
    await expect(id(page, 'cabinet-schedule')).toHaveCount(0);
  });

  test('without Export the schedule opens with no Export CSV', async ({ page, signInAs }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await box(page, ids.SB36!, 'elevation').click();
    await id(page, 'box-inspector-schedule').click();
    await expect(id(page, 'cabinet-schedule-row')).toHaveCount(8);
    await expect(id(page, 'cabinet-schedule-export')).toHaveCount(0);
  });
});

// EZD-407 (AC-EZD-407-1 "A 117" run with 1/2" scribe on a 117 1/2" wall shows green"; S04 Controls "Fit chip"; board
// S04Cabinets): the seeded board run on its 117 1/2" wall, with the Defaults fit tolerance not set.
test.describe('EZD-407 Fit chip', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-407-1 the 117" run with 1/2" scribe on a 117 1/2" wall shows green; a click picks the filler', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    const chip = id(page, 'cabinet-fit-chip');
    await expect(chip).toHaveAttribute('data-fit', 'fits');
    await expect(chip).toHaveText('Run 117" fits wall 117 1/2" · 1/2" scribe');
    // Drawn green, as the board's chip.
    expect(await chip.evaluate((e) => getComputedStyle(e).color)).toBe(
      await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--ez-green)';
        document.body.appendChild(probe);
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
      }),
    );

    await chip.click();
    await expect.poll(() => selectedIn(page, 'plan')).toEqual([ids.F3]);
    await expect.poll(() => selectedIn(page, 'elevation')).toEqual([ids.F3]);
  });
});

// EZD-408 (AC-EZD-408-1 "a 117 1/2" empty wall returns boxes whose widths are multiples of 3" plus fillers, with the
// total inside the scribe allowance"; 12 Acceptance · Cabinets "Auto-fill of a 117 1/2" wall yields boxes in 3"
// increments plus filler, total shown vs wall"; S04 Controls "Auto-fill run ... Existing boxes are replaced only after
// confirm"). Expected values worked by hand from the seeded line (B9 to B36, F3): F3, B36, B36, B36, F6 with 1/2"
// scribe = 117" on the 117 1/2" wall, board S04's chip text.
async function seedEmptyRun(page: Page): Promise<void> {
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
  const v = (type: string, data: Record<string, unknown>) => ({
    type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data,
  });
  const changes = [
    { id: wallId, value: v('wall', made.data as unknown as Record<string, unknown>) },
    {
      id: crypto.randomUUID(),
      value: v('cabinet_run', {
        geometry: { hostWallId: wallId, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
        level,
        attributes: { name: 'Back wall run', base: [], upper: [] },
      }),
    },
  ];
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    changes,
  );
  expect(done.length).toBeGreaterThan(0);
}

const baseCodes = (page: Page) =>
  page.evaluate(() => {
    const objects = (window as unknown as Window2).__ezdraftEditor.objects();
    const run = objects.find((o) => o.type === 'cabinet_run');
    const base = ((run?.data.attributes as { base?: string[] } | undefined)?.base ?? []) as string[];
    return base.map(
      (id) =>
        (objects.find((o) => o.id === id)?.data.attributes as { code?: string } | undefined)?.code ??
        null,
    );
  });

test.describe('EZD-408 Auto-fill run', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-408-1 Auto-fill of the empty 117 1/2" wall: preview, cancel, confirm; fits within the scribe; one undo', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    await seedEmptyRun(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    const fill = id(page, 'cabinet-auto-fill');
    await expect(fill).toBeEnabled();

    // The result is shown first; the model is unchanged until Confirm.
    await fill.click();
    await expect(id(page, 'cabinet-auto-fill-bar')).toBeVisible();
    const chip = id(page, 'cabinet-fit-chip');
    await expect(chip).toHaveAttribute('data-fit', 'fits');
    await expect(chip).toHaveText('Run 117" fits wall 117 1/2" · 1/2" scribe');
    expect(await countOf(page, 'cabinet_box')).toBe(0);
    await id(page, 'cabinet-auto-fill-cancel').click();
    await expect(id(page, 'cabinet-auto-fill-bar')).toHaveCount(0);
    expect(await baseCodes(page)).toEqual([]);

    await fill.click();
    await id(page, 'cabinet-auto-fill-confirm').click();
    await expect(id(page, 'cabinet-auto-fill-bar')).toHaveCount(0);
    await expect.poll(() => baseCodes(page)).toEqual(['F3', 'B36', 'B36', 'B36', 'F6']);
    expect(await countOf(page, 'cabinet_box')).toBe(3);
    expect(await countOf(page, 'cabinet_filler')).toBe(2);
    await expect(id(page, 'cabinet-run-counts')).toHaveText('3 boxes · 2 fillers');
    await expect(chip).toHaveText('Run 117" fits wall 117 1/2" · 1/2" scribe');
    await saved(page);

    // One undo step takes the whole fill back.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => baseCodes(page)).toEqual([]);
    expect(await countOf(page, 'cabinet_box')).toBe(0);
  });
});

// EZD-403 (S04 Controls (left panel); AC-EZD-403-1 "Dragging a B24 row into a run inserts a box at the drop position").
// Board S04's run: a drop on the plan strip just inside SB36's left side (about 43" along the run, left of SB36's
// middle at 60") places the new box between DW24 and SB36. Width typed after the drop keeps to the row's 3" steps.
test.describe('EZD-403 Cabinet library panel', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-403-1 dragging the B24 row onto the plan strip inserts B24 between DW24 and SB36', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user, tenant } = await fixtureS();
    // R23's Generic line (EZD-401): its B24 is the item the placed box takes.
    await harnessSql()`select private.seed_catalog_generic_line(${tenant}::uuid)`;
    const [generic] = await harnessSql()<{ id: string }[]>`select id from public.catalog_item
      where tenant_id = ${tenant}::uuid and line = 'Generic' and subcategory = 'base' and width = 24`;
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');

    // The library takes the left panel: Boxes tab, search, the Generic line, rows.
    await expect(id(page, 'cabinet-library-line')).toHaveText('Line: Generic');
    await expect(id(page, 'cabinet-library')).toBeVisible();
    await expect(id(page, 'cabinet-library-tab-boxes')).toHaveAttribute('aria-selected', 'true');
    await id(page, 'cabinet-library-search').fill('B24');
    const rows = page.getByTestId('cabinet-library-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute('data-code', 'B24');

    const sb36 = await box(page, ids.SB36, 'plan').boundingBox();
    if (!sb36) throw new Error('SB36 has no box');
    await rows.first().dragTo(box(page, ids.SB36, 'plan'), {
      targetPosition: { x: 2, y: sb36.height / 2 },
    });

    await expect
      .poll(() => baseCodes(page))
      .toEqual(['F3', 'B15', 'DW24', 'B24', 'SB36', 'B18', 'B21']);
    expect(await chainWidths(page)).toEqual([3, 15, 24, 24, 36, 18, 21]);
    await expect(id(page, 'cabinet-run-counts')).toHaveText('6 boxes · 1 filler');
    const added = await page.evaluate(() => {
      const objects = (window as unknown as Window2).__ezdraftEditor.objects();
      return objects.find(
        (o) => o.type === 'cabinet_box' && (o.data.attributes as { code: string }).code === 'B24',
      );
    });
    expect(added?.data.attributes).toMatchObject({
      boxType: 'base',
      width: 24,
      depth: 24,
      height: 34.5,
      catalogItemId: generic?.id,
    });
    expect(added?.data.status).toBe('new');
    await expect.poll(() => selectedIn(page, 'plan')).toEqual([added?.id]);

    // The width is typed in the dimension bar: 3" steps from 9" to 24" only.
    const input = id(page, 'cabinet-dim-input');
    await expect(input).toBeFocused();
    await input.fill('20');
    await input.press('Enter');
    await expect(id(page, 'cabinet-dim-entry').getByRole('alert')).toHaveText(
      'Type a width from 9" to 24" in 3" steps',
    );
    await input.fill('18');
    await input.press('Enter');
    await expect
      .poll(() => baseCodes(page))
      .toEqual(['F3', 'B15', 'DW24', 'B18', 'SB36', 'B18', 'B21']);
    await saved(page);

    // Each is one undo step: the width, then the insert.
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(() => baseCodes(page))
      .toEqual(['F3', 'B15', 'DW24', 'B24', 'SB36', 'B18', 'B21']);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => baseCodes(page)).toEqual(['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21']);
  });

  test('a view-only user sees the library with no draggable rows', async ({ page, signInAs }) => {
    const { ids: project, user, tenant } = await fixtureS();
    await setPermissions(tenant, user.membershipId, VIEWER as never);
    await signInAs(user.email);
    await openReady(page, project.P1);
    await tool(page, 'cabinets').click();
    await expect(id(page, 'cabinet-library')).toBeVisible();
    await expect(page.getByTestId('cabinet-library-row')).toHaveCount(10);
    await expect(page.locator('[data-testid="cabinet-library-row"][draggable="true"]')).toHaveCount(0);
  });
});

// EZD-2178 (AC-EZD-2178-1, -2; S04 Controls "Right-click box | Context menu: Swap box, Duplicate, Delete, Save as
// group", "Tab: Saved | Lists saved groups / runs from the company library; drag to place a copy | Copy is independent
// of the library version"; audit 2026-12-17 N5). Board S04's run: B15 is saved as "Corner base" through the Plan
// editor's Save as group dialog, listed on the Saved tab, and dragged onto the plan strip just inside SB36's left side
// (left of SB36's middle at 60"), so its copy stands between DW24 and SB36, as a library row does (EZD-403).
// AC-EZD-2178-3 ("The gate passes"): this spec, cabinet-groups.test.ts, saved-groups.test.tsx and the route's
// EZD-2178 cases are the ticket's tests; scripts/check.mjs runs them all (e2e and unit steps), so the gate passing on
// this branch is the proof.
test.describe('EZD-2178 Cabinet saved groups', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2178-1, -2 Save as group on a box, then place it from the Saved tab', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user, tenant } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const ids = await seedRun(page);
    await saved(page);
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Back wall run');

    // Before any save the Saved tab is empty.
    await id(page, 'cabinet-library-tab-saved').click();
    await expect(id(page, 'cabinet-library-saved-empty')).toHaveText('No saved groups yet');

    await box(page, ids.B15!, 'elevation').click({ button: 'right' });
    await expect(
      id(page, 'cabinet-menu').getByRole('menuitem'),
    ).toHaveText(['Swap box', 'Duplicate', 'Delete', 'Save as group']);
    await page.getByRole('menuitem', { name: 'Save as group' }).click();
    await expect(id(page, 'save-group-dialog')).toBeVisible();
    await id(page, 'save-group-name').fill('Corner base');
    await id(page, 'save-group-save').click();
    await expect(id(page, 'save-group-dialog')).toHaveCount(0);
    await expect(id(page, 'cabinet-group-notice')).toHaveText('Saved to Saved groups.');

    // Stored in the company's saved groups: the box and its run listing only it.
    const [row] = await harnessSql()<{ data: { items: { id: string; type: string }[] } }[]>`
      select data from public.library_item
      where tenant_id = ${tenant}::uuid and kind = 'saved_group' and name = 'Corner base'`;
    expect(row?.data.items.map((i) => i.type)).toEqual(['cabinet_box', 'cabinet_run']);
    expect(row?.data.items[0]?.id).toBe(ids.B15);

    // The Saved tab lists it.
    const group = id(page, 'cabinet-library-saved-group');
    await expect(group).toHaveCount(1);
    await expect(group).toContainText('Corner base');
    await expect(group).toContainText('1 box');
    await expect(group).toHaveAttribute('draggable', 'true');

    const sb36 = await box(page, ids.SB36!, 'plan').boundingBox();
    if (!sb36) throw new Error('SB36 has no box');
    await group.dragTo(box(page, ids.SB36!, 'plan'), {
      targetPosition: { x: 2, y: sb36.height / 2 },
    });
    await expect
      .poll(() => baseCodes(page))
      .toEqual(['F3', 'B15', 'DW24', 'B15', 'SB36', 'B18', 'B21']);
    expect(await chainWidths(page)).toEqual([3, 15, 24, 15, 36, 18, 21]);
    // A copy with its own id, selected; the original B15 is still there.
    const copies = await page.evaluate(() =>
      (window as unknown as Window2).__ezdraftEditor
        .objects()
        .filter((o) => o.type === 'cabinet_box' && (o.data.attributes as { code: string }).code === 'B15')
        .map((o) => o.id),
    );
    expect(copies).toHaveLength(2);
    expect(copies).toContain(ids.B15);
    const copy = copies.find((c) => c !== ids.B15);
    await expect.poll(() => selectedIn(page, 'plan')).toEqual([copy]);
    await saved(page);

    // One undo step takes the placed copy away.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => baseCodes(page)).toEqual(['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21']);
  });
});
