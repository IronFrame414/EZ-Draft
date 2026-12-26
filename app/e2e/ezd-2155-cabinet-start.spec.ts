// EZD-2155 (S04 States "Empty wall: no boxes; prompt 'Drag boxes or Auto-fill run'"; S04 Controls "Library row ... |
// Drag ... to insert a box", "Auto-fill run | Fills the selected wall run ... shows result for confirmation"; S04
// Permissions "Edit model: place ... Auto-fill run ... Also requires the edit lock"; AC-EZD-2155-1 to -5). Desktop
// 1600 x 1000. Each test makes its own company (never tenant 1) with fixture S and its own member; the project gets
// one 117 1/2" wall from (0, 0) to (117.5, 0) through the editor hook and no cabinet run. Expected values by hand:
// - "Base, 1 door" (B9–B24) places B24; let go on the wall at 60" along it, the box's middle is there, so the run
//   starts 60 - 12 = 48" along the wall.
// - Auto-fill of the 117 1/2" wall (EZD-408's worked row): F3, B36, B36, B36, F6 = 117" with 1/2" scribe.
// Helpers are copies of cabinet-run.spec.ts. No import.meta or __dirname (L-017).
// AC-EZD-2155-6 (the gate passes): the gate's e2e step runs this file, after its test step ran
// src/editor/cabinets/cabinet-start.test.ts.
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

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
const objects = (page: Page, type: string) =>
  page.evaluate(
    (t) => (window as unknown as Window2).__ezdraftEditor.objects().filter((o) => o.type === t),
    type,
  );
const countOf = async (page: Page, type: string) => (await objects(page, type)).length;
const counts = async (page: Page) => [
  await countOf(page, 'cabinet_run'),
  await countOf(page, 'cabinet_box'),
  await countOf(page, 'cabinet_filler'),
];
const planSelection = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());
const chainWidths = (page: Page) =>
  page
    .locator('[data-chain-id]')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-width'))));

// Seeds the one wall; returns its id.
async function seedWall(page: Page): Promise<string> {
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
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [{ id: wallId, value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } }],
  );
  expect(done.length).toBeGreaterThan(0);
  return wallId;
}

// The page point of a model point (view: model (0,0) at region px (128, 384), 8/3 px per inch; as measure.spec.ts).
async function planPoint(page: Page, x: number, y: number) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
  const region = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!region) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: region.x + s.x, y: region.y + s.y };
}

// Drags the library's first row and lets it go on the empty cabinet screen at a model point of the plan under it.
async function dropRowAt(page: Page, x: number, y: number) {
  const at = await planPoint(page, x, y);
  const screen = id(page, 'cabinet-run');
  const box = await screen.boundingBox();
  if (!box) throw new Error('cabinet screen has no box');
  await page
    .getByTestId('cabinet-library-row')
    .first()
    .dragTo(screen, { targetPosition: { x: at.x - box.x, y: at.y - box.y } });
}

test.describe('EZD-2155 start a cabinet run on an empty wall', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2155-1, -3, -5 dragging "Base, 1 door" onto a wall makes a run with that box; it is there after reload', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const wallId = await seedWall(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(tool(page, 'cabinets')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'cabinet-run-empty')).toHaveText('Drag boxes or Auto-fill run');
    const row = page.getByTestId('cabinet-library-row').first();
    await expect(row).toContainText('Base, 1 door');

    // A drop that lands on no wall (80" off it) adds nothing.
    await dropRowAt(page, 60, 80);
    await expect(id(page, 'cabinet-run-empty')).toBeVisible();
    expect(await counts(page)).toEqual([0, 0, 0]);

    // On the wall, 60" along it: a run on that wall with the one B24, its middle at the drop.
    await dropRowAt(page, 60, 0);
    await expect(id(page, 'cabinet-run-empty')).toHaveCount(0);
    await expect(id(page, 'cabinet-run-name')).toHaveText('Run 1');
    await expect(id(page, 'cabinet-run-counts')).toHaveText('1 box · 0 fillers');
    await expect(id(page, 'cabinet-plan-strip')).toBeVisible();
    await expect(id(page, 'cabinet-elevation')).toBeVisible();
    await expect(id(page, 'cabinet-fit-chip')).toBeVisible();
    await expect(id(page, 'status-cabinet-view')).toHaveText('Plan + elevation A');
    expect(await chainWidths(page)).toEqual([24]);
    expect(await counts(page)).toEqual([1, 1, 0]);
    const [run] = await objects(page, 'cabinet_run');
    const [box] = await objects(page, 'cabinet_box');
    const geometry = run?.data.geometry as { hostWallId: string; start: { x: number; y: number } };
    expect(geometry.hostWallId).toBe(wallId);
    expect(geometry.start.x).toBeCloseTo(48, 1);
    expect(geometry.start.y).toBeCloseTo(0, 9);
    expect((run?.data.attributes as { base: string[] }).base).toEqual([box?.id]);
    expect(box?.data.attributes).toMatchObject({ code: 'B24', boxType: 'base', width: 24 });
    // The width is offered to type, as for a drop on a run; Esc leaves it at 24".
    await expect(id(page, 'cabinet-dim-input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(id(page, 'cabinet-dim-entry')).toHaveCount(0);
    await saved(page);

    // AC-EZD-2155-3: one undo removes the run and its box; redo puts them back.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(id(page, 'cabinet-run-empty')).toBeVisible();
    expect(await counts(page)).toEqual([0, 0, 0]);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(id(page, 'cabinet-run-name')).toHaveText('Run 1');
    expect(await counts(page)).toEqual([1, 1, 0]);
    await saved(page);

    // AC-EZD-2155-5: still there after reload.
    await page.reload();
    await openReady(page, project.P1);
    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-name')).toHaveText('Run 1');
    await expect(id(page, 'cabinet-run-counts')).toHaveText('1 box · 0 fillers');
    expect(await chainWidths(page)).toEqual([24]);
    expect(await counts(page)).toEqual([1, 1, 0]);
  });

  test('AC-EZD-2155-2, -3, -5 Auto-fill run fills the selected wall after Confirm; one undo removes the run', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    const wallId = await seedWall(page);
    await saved(page);

    await page.keyboard.press('y'); // EZD-3057: Cabinets screen (C is Cabinet)
    await expect(id(page, 'cabinet-run-empty')).toHaveText('Drag boxes or Auto-fill run');
    const fill = id(page, 'cabinet-auto-fill');
    await expect(fill).toBeEnabled();
    await expect(fill).toHaveText('Auto-fill run');

    // With no wall selected it adds nothing and says to select one.
    await fill.click();
    await expect(id(page, 'cabinet-start-need-wall')).toHaveText('Select a wall, then Auto-fill run');
    await expect(id(page, 'cabinet-auto-fill-bar')).toHaveCount(0);
    expect(await counts(page)).toEqual([0, 0, 0]);

    // A click on the wall selects it on the plan under the screen.
    const at = await planPoint(page, 60, -2);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => planSelection(page)).toEqual([wallId]);
    await expect(id(page, 'cabinet-start-need-wall')).toHaveCount(0);
    // The plan under the screen is still not edited: Delete and Backspace leave the selected wall.
    await page.keyboard.press('Delete');
    await page.keyboard.press('Backspace');
    expect(await countOf(page, 'wall')).toBe(1);
    await expect.poll(() => planSelection(page)).toEqual([wallId]);

    // The result is shown first; the model is unchanged until Confirm, and Cancel adds nothing.
    await fill.click();
    await expect(id(page, 'cabinet-auto-fill-bar')).toBeVisible();
    const chip = id(page, 'cabinet-fit-chip');
    await expect(chip).toHaveText('Run 117" fits wall 117 1/2" · 1/2" scribe');
    expect(await chainWidths(page)).toEqual([3, 36, 36, 36, 6]);
    expect(await counts(page)).toEqual([0, 0, 0]);
    await id(page, 'cabinet-auto-fill-cancel').click();
    await expect(id(page, 'cabinet-auto-fill-bar')).toHaveCount(0);
    await expect(id(page, 'cabinet-run-empty')).toBeVisible();
    expect(await counts(page)).toEqual([0, 0, 0]);

    await id(page, 'cabinet-auto-fill').click();
    await id(page, 'cabinet-auto-fill-confirm').click();
    await expect(id(page, 'cabinet-auto-fill-bar')).toHaveCount(0);
    await expect(id(page, 'cabinet-run-name')).toHaveText('Run 1');
    await expect(id(page, 'cabinet-run-counts')).toHaveText('3 boxes · 2 fillers');
    await expect(chip).toHaveAttribute('data-fit', 'fits');
    expect(await chainWidths(page)).toEqual([3, 36, 36, 36, 6]);
    expect(await counts(page)).toEqual([1, 3, 2]);
    const [run] = await objects(page, 'cabinet_run');
    expect((run?.data.geometry as { hostWallId: string }).hostWallId).toBe(wallId);
    await saved(page);

    // One undo removes the run and every box in it; redo puts them back.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(id(page, 'cabinet-run-empty')).toBeVisible();
    expect(await counts(page)).toEqual([0, 0, 0]);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(id(page, 'cabinet-run-counts')).toHaveText('3 boxes · 2 fillers');
    expect(await counts(page)).toEqual([1, 3, 2]);
  });

  test('AC-EZD-2155-4 a view-only user cannot drop a box or Auto-fill on the empty wall', async ({
    page,
    signInAs,
  }) => {
    const { tenant, ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    await seedWall(page);
    await saved(page);
    await setPermissions(tenant, user.membershipId, VIEWER as never);
    await page.reload();
    await openReady(page, project.P1);

    await tool(page, 'cabinets').click();
    await expect(id(page, 'cabinet-run-empty')).toHaveText('Drag boxes or Auto-fill run');
    await expect(id(page, 'cabinet-auto-fill')).toBeDisabled();
    await expect(
      page.locator('[data-testid="cabinet-library-row"][draggable="true"]'),
    ).toHaveCount(0);
    // A click on the wall selects nothing, and nothing is written.
    const at = await planPoint(page, 60, -2);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => planSelection(page)).toEqual([]);
    // Auto-fill stays off and no run shows (the editor's edit hook is not there for a viewer, so the screen is read).
    await id(page, 'cabinet-auto-fill').click({ force: true });
    await expect(id(page, 'cabinet-start-need-wall')).toHaveCount(0);
    await expect(id(page, 'cabinet-auto-fill-bar')).toHaveCount(0);
    await expect(id(page, 'cabinet-run-empty')).toBeVisible();
    await expect(id(page, 'cabinet-run-name')).toHaveCount(0);
  });
});
