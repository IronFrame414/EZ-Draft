// EZD-2113 (S04b Controls "Delete / Backspace | Global | Deletes selected piece, seam or cutout"; S04b Permissions
// "Edit model ... Requires the edit lock"; AC-EZD-2113-1 to -3; vault/build/assumptions/EZD-2113.md). Desktop
// 1600 x 1000. Each test makes its own company (never tenant 1) with fixture S and its own members. The EZD-412
// two-run L kitchen is seeded through the editor hook and traced: A 144 x 25 1/2 and B 25 1/2 x 63. Hand counts
// (EZD-413): a seam clicked on A at x = 100.2 makes A 100 x 25 1/2, B 44 x 25 1/2 and C 25 1/2 x 63; deleting it
// gives back A 144 x 25 1/2 (3672 sq in) and B. Helpers are copies of countertops-seam-cutout.spec.ts. No
// import.meta or __dirname (L-017).
// AC-EZD-2113-4 (the gate passes): the gate's e2e step runs this file, after its test step ran
// src/editor/countertops/delete-tool.test.ts.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  adminDb,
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

async function fixtureS(permissions: string[] = EDITOR) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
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

// Clicks the countertop plan at a model point (the SVG's y is the model's y turned over).
async function clickTop(page: Page, x: number, y: number) {
  const s = await id(page, 'countertop-plan').evaluate(
    (svg, p) => {
      const m = (svg as SVGSVGElement).getScreenCTM();
      if (m === null) throw new Error('no CTM');
      const q = new DOMPoint(p.x, -p.y).matrixTransform(m);
      return { x: q.x, y: q.y };
    },
    { x, y },
  );
  await page.mouse.move(s.x, s.y);
  await page.mouse.click(s.x, s.y);
}

async function seedKitchen(page: Page, withCabinets = true) {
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
  const changes = withCabinets
    ? [
        back,
        left,
        right,
        ...backBoxes,
        ...leftBoxes,
        run('Back wall', back.id, { x: 0, y: 0 }, { x: 1, y: 0 }, backBoxes),
        run('Left return', left.id, { x: 0, y: 24 }, { x: 0, y: 1 }, leftBoxes),
      ]
    : [back, left, right];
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
      .flatMap((o) => ((o.data as { attributes: { cutouts?: Cut[] } }).attributes.cutouts ?? [])),
  );

async function tracedKitchen(page: Page) {
  await seedKitchen(page);
  await saved(page);
  await page.keyboard.press('k');
  await expect(id(page, 'countertops')).toBeVisible();
  await id(page, 'countertop-trace').click();
  await expect(id(page, 'countertop-piece')).toHaveCount(2);
}


const sorted = async (page: Page) =>
  (await pieces(page)).sort((a, b) => a.label.localeCompare(b.label)).map((p) => [p.label, size(p.outline)]);

test.describe('EZD-2113 Delete on the countertop screen', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2113-1 Delete on a picked seam joins the two pieces; one undo brings the seam back', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    await tracedKitchen(page);
    await id(page, 'countertop-seam-tool').click();
    await clickTop(page, 100.2, 12);
    await expect(id(page, 'countertop-piece')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(id(page, 'countertop-seam-tool')).toHaveAttribute('aria-pressed', 'false');

    // A click on the seam picks it.
    await clickTop(page, 100, 12);
    await expect(id(page, 'countertop-seam')).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Delete');
    await expect(id(page, 'countertop-piece')).toHaveCount(2);
    await expect(id(page, 'countertop-seam')).toHaveCount(0);
    expect(await sorted(page)).toEqual([
      ['A', [144, 25.5]],
      ['B', [25.5, 63]],
    ]);
    await saved(page);

    await page.keyboard.press('Control+z');
    await expect(id(page, 'countertop-piece')).toHaveCount(3);
    await expect(id(page, 'countertop-seam')).toHaveCount(1);
    expect(await sorted(page)).toEqual([
      ['A', [100, 25.5]],
      ['B', [44, 25.5]],
      ['C', [25.5, 63]],
    ]);
  });

  test('AC-EZD-2113-2 Backspace on a picked cutout removes it; one undo brings it back', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    await tracedKitchen(page);
    await id(page, 'countertop-cutout-tool').click();
    await id(page, 'countertop-cutout-sink').click();
    await id(page, 'countertop-cutout-width').fill('30');
    await id(page, 'countertop-cutout-depth').fill('16');
    // Backspace in the W x D field edits the field only.
    await id(page, 'countertop-cutout-depth').press('Backspace');
    await id(page, 'countertop-cutout-depth').fill('16');
    await clickTop(page, 60, 12);
    await expect(id(page, 'countertop-cutout')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(id(page, 'countertop-cutout-tool')).toHaveAttribute('aria-pressed', 'false');

    // With no tool on, a click on the cutout picks it.
    await clickTop(page, 60, 12);
    await expect(id(page, 'countertop-cutout')).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Backspace');
    await expect(id(page, 'countertop-cutout')).toHaveCount(0);
    expect(await cutouts(page)).toEqual([]);
    expect(await sorted(page)).toEqual([
      ['A', [144, 25.5]],
      ['B', [25.5, 63]],
    ]);
    await saved(page);

    await page.keyboard.press('Control+z');
    await expect(id(page, 'countertop-cutout')).toHaveCount(1);
    expect(await cutouts(page)).toEqual([
      expect.objectContaining({ kind: 'sink', width: 30, depth: 16, center: { x: 60, y: 12 } }),
    ]);
  });

  test('AC-EZD-2113-3 Delete on a selected piece removes it and its edges; one undo brings it back', async ({
    page,
    signInAs,
  }) => {
    const { ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    await tracedKitchen(page);
    await clickTop(page, 60, 12);
    await expect(page.locator('[data-testid="countertop-piece"][data-selected="true"]')).toHaveAttribute(
      'data-label',
      'A',
    );
    const chips = await id(page, 'countertop-overhang-chip').count();
    await page.keyboard.press('Delete');
    await expect(id(page, 'countertop-piece')).toHaveCount(1);
    expect(await sorted(page)).toEqual([['A', [25.5, 63]]]);
    expect(await id(page, 'countertop-overhang-chip').count()).toBeLessThan(chips);
    await saved(page);

    await page.keyboard.press('Control+z');
    await expect(id(page, 'countertop-piece')).toHaveCount(2);
    expect(await id(page, 'countertop-overhang-chip').count()).toBe(chips);
  });

  test('AC-EZD-2113-3 without Edit model, or while another user holds the edit lock, Delete removes nothing', async ({
    page,
    signInAs,
    sessions,
  }) => {
    test.setTimeout(180_000);
    const { tenant, ids: project, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, project.P1);
    await tracedKitchen(page);
    // Both traced tops are stored before the other members open the project.
    const stored = async () => {
      const { data, error } = await adminDb()
        .from('model_object')
        .select('type')
        .eq('project_id', project.P1)
        .eq('type', 'countertop_piece');
      if (error) throw new Error(`model_object read failed: ${error.code}`);
      return data.length;
    };
    await expect.poll(stored, { timeout: 15_000 }).toBe(2);

    const other = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, other.membershipId, EDITOR as never);
    const viewer = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, viewer.membershipId, VIEWER as never);
    const [B, C] = await sessions.open([other.email, viewer.email]);
    for (const s of [B!, C!]) {
      await openReady(s.page, project.P1);
      await s.page.keyboard.press('k');
      await expect(id(s.page, 'countertops')).toBeVisible();
      await expect(id(s.page, 'countertop-piece')).toHaveCount(2);
      await clickTop(s.page, 60, 12);
      // B has Edit model but the first member holds the lock; C may only view.
      if (s === B) await expect(id(s.page, 'lock-banner')).toBeVisible();
      await expect(s.page.locator('[data-testid="countertop-piece"][data-selected="true"]')).toHaveCount(1);
      await s.page.keyboard.press('Delete');
      await s.page.keyboard.press('Backspace');
      await expect(id(s.page, 'countertop-piece')).toHaveCount(2);
    }
    expect((await pieces(page)).length).toBe(2);
    expect(await stored()).toBe(2);
  });
});
