// EZD-2169 (accessibility audit 2026-12-17 N4; AC-EZD-2169-1, AC-EZD-2169-2, AC-EZD-2169-3;
// vault/build/assumptions/EZD-2169.md): on the
// iPad profile (1180 x 820, touch) the Countertops screen shows the tablet edit bar with Undo, Redo and Delete, and its
// Delete removes the picked piece, seam or cutout as the Delete key does (EZD-2113), each one undo step. Every pick
// and press is a tap. Each test makes its own company (never tenant 1) with fixture S and its own member. The EZD-412
// two-run L kitchen is seeded through the editor hook and traced: A 144 x 25 1/2 and B 25 1/2 x 63. Hand counts
// (EZD-413, as countertops-delete.spec.ts): a seam tapped on A at x = 100.2 makes A 100 x 25 1/2, B 44 x 25 1/2 and
// C 25 1/2 x 63; deleting it gives back A 144 x 25 1/2 and B. Helpers are copies of countertops-delete.spec.ts, with
// taps for clicks. No import.meta or __dirname (L-017).
// AC-EZD-2169-4 (the gate passes): the gate's e2e step runs this file on the iPad project.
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

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, EDITOR as never);
  return { tenant, ids, user };
}

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = { __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] } };

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

type Piece = { label: string; name: string; outline: { x: number; y: number }[] };
const pieces = (page: Page): Promise<Piece[]> =>
  page.evaluate(() =>
    (window as unknown as Window2).__ezdraftEditor
      .objects()
      .filter((o) => o.type === 'countertop_piece')
      .map((o) => {
        const d = o.data as {
          geometry: { outline: { x: number; y: number }[] };
          attributes: { label: string; name: string };
        };
        return { label: d.attributes.label, name: d.attributes.name, outline: d.geometry.outline };
      }),
  );
const size = (outline: { x: number; y: number }[]) => {
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
};

// Taps the countertop plan at a model point (the SVG's y is the model's y turned over).
async function tapTop(page: Page, x: number, y: number) {
  const s = await id(page, 'countertop-plan').evaluate(
    (svg, p) => {
      const m = (svg as SVGSVGElement).getScreenCTM();
      if (m === null) throw new Error('no CTM');
      const q = new DOMPoint(p.x, -p.y).matrixTransform(m);
      return { x: q.x, y: q.y };
    },
    { x, y },
  );
  await page.touchscreen.tap(s.x, s.y);
}

async function seedKitchen(page: Page) {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((x) => x.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const v = (type: string, data: unknown) => ({
    type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: data as Record<string, unknown>,
  });
  const wall = (start: { x: number; y: number }, end: { x: number; y: number }) => {
    const made = createWallData({ start, end, level, thicknessSide: 'right' });
    if (!made.ok) throw new Error('wall data');
    return { id: crypto.randomUUID(), value: v('wall', made.data) };
  };
  const back = wall({ x: 0, y: 0 }, { x: 144, y: 0 });
  const left = wall({ x: 0, y: 96 }, { x: 0, y: 0 });
  const right = wall({ x: 144, y: 0 }, { x: 144, y: 96 });
  const box = (code: string, width: number) => ({
    id: crypto.randomUUID(),
    value: v('cabinet_box', {
      status: 'new',
      level,
      attributes: {
        code,
        boxType: 'base',
        width,
        depth: 24,
        height: 34.5,
        faceLayout: 'drawer_door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
      },
    }),
  });
  const run = (
    name: string,
    hostWallId: string,
    start: { x: number; y: number },
    axis: { x: number; y: number },
    boxes: { id: string }[],
  ) => ({
    id: crypto.randomUUID(),
    value: v('cabinet_run', {
      geometry: { hostWallId, start, axis },
      level,
      attributes: { name, base: boxes.map((b) => b.id), upper: [] },
    }),
  });
  const backBoxes = [box('B36', 36), box('B36', 36), box('SB36', 36), box('B36', 36)];
  const leftBoxes = [box('B30', 30), box('B33', 33)];
  const changes = [
    back,
    left,
    right,
    ...backBoxes,
    ...leftBoxes,
    run('Back wall', back.id, { x: 0, y: 0 }, { x: 1, y: 0 }, backBoxes),
    run('Left return', left.id, { x: 0, y: 24 }, { x: 0, y: 1 }, leftBoxes),
  ];
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    changes,
  );
  expect(done.length).toBeGreaterThan(0);
}

type Cut = { kind: string; width: number; depth: number; center: { x: number; y: number } };
const cutouts = (page: Page): Promise<Cut[]> =>
  page.evaluate(() =>
    (window as unknown as Window2).__ezdraftEditor
      .objects()
      .filter((o) => o.type === 'countertop_piece')
      .flatMap((o) => (o.data as { attributes: { cutouts?: Cut[] } }).attributes.cutouts ?? []),
  );

async function tracedKitchen(page: Page) {
  await seedKitchen(page);
  await saved(page);
  await page.keyboard.press('k');
  await expect(id(page, 'countertops')).toBeVisible();
  await id(page, 'countertop-trace').tap();
  await expect(id(page, 'countertop-piece')).toHaveCount(2);
}

const sorted = async (page: Page) =>
  (await pieces(page))
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((p) => [p.label, size(p.outline)]);

const bar = (page: Page) => id(page, 'edit-bar');
const barButton = (page: Page, name: 'undo' | 'redo' | 'delete') =>
  bar(page).getByTestId(`edit-${name}`);

test.describe('EZD-2169 tablet edit bar on the Countertops screen', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2169-1 AC-EZD-2169-2 AC-EZD-2169-3 the bar shows Undo, Redo and Delete; Delete removes a picked seam; Undo brings it back',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      const { ids: project, user } = await fixtureS();
      await signInAs(user.email);
      await openReady(page, project.P1);
      await seedKitchen(page);
      await saved(page);
      await page.keyboard.press('k');
      await expect(id(page, 'countertops')).toBeVisible();

      // One bar, the plan editor's (S03dTablet), now with Undo, Redo and Delete; Delete greyed with nothing picked.
      await expect(bar(page)).toHaveCount(1);
      await expect(barButton(page, 'undo')).toHaveText('Undo');
      await expect(barButton(page, 'redo')).toHaveText('Redo');
      await expect(barButton(page, 'delete')).toHaveText('Delete');
      await expect(barButton(page, 'undo')).toBeEnabled();
      await expect(barButton(page, 'redo')).toBeDisabled();
      await expect(barButton(page, 'delete')).toBeDisabled();
      // The bar sits clear of the screen's own tool bar card.
      const b = (await bar(page).boundingBox())!;
      const tools = (await id(page, 'countertop-trace').boundingBox())!;
      expect(b.y + b.height).toBeLessThanOrEqual(tools.y);

      // Trace selects the first new top, so Delete is live.
      await id(page, 'countertop-trace').tap();
      await expect(id(page, 'countertop-piece')).toHaveCount(2);
      await expect(barButton(page, 'delete')).toBeEnabled();

      await id(page, 'countertop-seam-tool').tap();
      await tapTop(page, 100.2, 12);
      await expect(id(page, 'countertop-piece')).toHaveCount(3);
      await id(page, 'countertop-seam-tool').tap();
      await expect(id(page, 'countertop-seam-tool')).toHaveAttribute('aria-pressed', 'false');

      // A tap on the seam picks it; Delete on the bar joins the two pieces, as the Delete key does.
      await tapTop(page, 100, 12);
      await expect(id(page, 'countertop-seam')).toHaveAttribute('data-selected', 'true');
      await expect(barButton(page, 'delete')).toBeEnabled();
      await barButton(page, 'delete').tap();
      await expect(id(page, 'countertop-piece')).toHaveCount(2);
      await expect(id(page, 'countertop-seam')).toHaveCount(0);
      expect(await sorted(page)).toEqual([
        ['A', [144, 25.5]],
        ['B', [25.5, 63]],
      ]);
      await saved(page);

      // One Undo on the bar brings the seam back; Redo then takes it away again.
      await barButton(page, 'undo').tap();
      await expect(id(page, 'countertop-piece')).toHaveCount(3);
      await expect(id(page, 'countertop-seam')).toHaveCount(1);
      expect(await sorted(page)).toEqual([
        ['A', [100, 25.5]],
        ['B', [44, 25.5]],
        ['C', [25.5, 63]],
      ]);
      await expect(barButton(page, 'redo')).toBeEnabled();
      await barButton(page, 'redo').tap();
      await expect(id(page, 'countertop-seam')).toHaveCount(0);
      await expect(id(page, 'countertop-piece')).toHaveCount(2);
    },
  );

  test(
    'AC-EZD-2169-2 AC-EZD-2169-3 Delete on the bar removes a picked cutout, then a selected piece; Undo brings the piece back',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      const { ids: project, user } = await fixtureS();
      await signInAs(user.email);
      await openReady(page, project.P1);
      await tracedKitchen(page);

      await id(page, 'countertop-cutout-tool').tap();
      await id(page, 'countertop-cutout-sink').tap();
      await id(page, 'countertop-cutout-width').fill('30');
      await id(page, 'countertop-cutout-depth').fill('16');
      await tapTop(page, 60, 12);
      await expect(id(page, 'countertop-cutout')).toHaveCount(1);
      await id(page, 'countertop-cutout-tool').tap();
      await expect(id(page, 'countertop-cutout-tool')).toHaveAttribute('aria-pressed', 'false');

      // With no tool on, a tap on the cutout picks it; Delete on the bar removes the cutout only.
      await tapTop(page, 60, 12);
      await expect(id(page, 'countertop-cutout')).toHaveAttribute('data-selected', 'true');
      await barButton(page, 'delete').tap();
      await expect(id(page, 'countertop-cutout')).toHaveCount(0);
      expect(await cutouts(page)).toEqual([]);
      expect(await sorted(page)).toEqual([
        ['A', [144, 25.5]],
        ['B', [25.5, 63]],
      ]);
      await saved(page);

      // A tap on top A selects it; Delete on the bar removes it with its edges.
      await tapTop(page, 60, 12);
      await expect(
        page.locator('[data-testid="countertop-piece"][data-selected="true"]'),
      ).toHaveAttribute('data-label', 'A');
      const chips = await id(page, 'countertop-overhang-chip').count();
      await barButton(page, 'delete').tap();
      await expect(id(page, 'countertop-piece')).toHaveCount(1);
      expect(await sorted(page)).toEqual([['A', [25.5, 63]]]);
      expect(await id(page, 'countertop-overhang-chip').count()).toBeLessThan(chips);
      // Nothing is picked now: Delete is greyed again.
      await expect(barButton(page, 'delete')).toBeDisabled();
      await saved(page);

      await barButton(page, 'undo').tap();
      await expect(id(page, 'countertop-piece')).toHaveCount(2);
      expect(await id(page, 'countertop-overhang-chip').count()).toBe(chips);
    },
  );
});
