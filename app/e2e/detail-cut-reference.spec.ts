// EZD-912 (AC-EZD-912-1 "A section started on reference linework opens a detail."; AC-EZD-912-2 "A section line across
// a reference wall makes a detail whose "Architect reference" layer holds the reference lines within 24 in. of the cut
// and none farther away; hiding the layer removes them from the detail's print (Q-0786)."; S11 "Cut section / callout
// from reference"; vault/build/assumptions/EZD-912.md Settled "What 'from reference' means", "AC test", "The gray copy
// of the architect's linework (Q-0786)"). Desktop 1600 x 1000. Its own company (never tenant 1) with fixture S; P1
// gets the fixture architect DXF as a ready reference (test-harness/reference/seed.ts) and one default model wall
// (drywall 1/2", stud 3 1/2", drywall 1/2") over the fixture's partition, from (120, 0) to (120, 100), its thickness to
// the east. X arms the Detail callout tool; a press on the end of reference line 104 at (6, 6) and a lift on its other
// end at (234, 6) (scripts/fixtures/generate-architect.mjs) draws a section line across that wall, each point snapped
// to the reference. New detail opens with Cut from model; Create stores the three EZD-811 cut rectangles (1/2", 3 1/2",
// 1/2") and a locked "Architect reference" layer. In the detail, x is the distance along the cut from (6, 6) and
// y = (offset to the line's left, north here) − 24 (Open row "Where the strip sits"), so every kept line lies in
// 0 ≤ x ≤ 228, −48 ≤ y ≤ 0; line 100 (y = 0) shows as (0, −30)-(228, −30) and line 104 (on the cut) as
// (0, −24)-(228, −24); line 102 (y = 180, 174" away) and the dimension line (y = −24, 30" away) are not kept. Hiding
// the layer in the Layers tab is saved on the detail (its print list is tested in detail-reference-copy.test.ts).
// Then the reference is aligned (EZD-903) at (30, 0) turned 90°: a file point (x, y) sits at (30 − y, x) (scene.ts
// placeReferencePoint), so line 104 runs from (24, 6) to (24, 234) and line 100 from (30, 0) to (30, 240). With
// reference mode on (Shift+R; EZD-904 Settled "other rail tools keep working while the reference panel is open"), a
// section from (24, 6) to (24, 234) runs north, its left to the west: line 100 is 6" to its right, so the copy again
// holds (0, −30)-(228, −30) and (0, −24)-(228, −24).
// Text (Settled "Text and hatches are kept as lines and text"): with the alignment taken off again, a section up the
// west edge of the fixture's bed block (INSERT BED at (150, 110) turned 90°: its 60 x 80 outline runs x 70 to 150,
// y 110 to 170), from (70, 110) to (70, 170), keeps the two texts whose middles are within 24": 'SEE NOTE 3' (TEXT at
// (70, 124), 4" high: ten characters at 0.6 em are 24" wide, so its middle is (82, 124 + 0.35 × 4 = 125.4)) and 'BATH'
// (TEXT centred on (60, 150), 6" high: middle (60, 152.1)). The cut runs north, its left to the west: x = y − 110,
// y = (70 − x) − 24, turned −90°: (15.4, −36) and (42.1, −14). 'BEDROOM 2' and 'MASTER SUITE' are farther away.
// Helpers are copies of detail-cut.spec.ts and reference-plan.spec.ts. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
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
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../test-harness/reference/seed';

const EDITOR = ['view_projects', 'edit_model'];
const TITLE = 'Section at the architect partition';

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: {
    handle: {
      setView(v: View): void;
      modelToScreen(p: Point): Point;
    };
  };
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');

async function at(page: Page, x: number, y: number): Promise<Point> {
  const box = await canvasRegion(page).boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: box.x + s.x, y: box.y + s.y };
}

type Row = { object_id: string; type: string; data: Record<string, unknown> };
async function rows(projectId: string, type: string): Promise<Row[]> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('object_id, type, data')
    .eq('project_id', projectId)
    .eq('type', type)
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return data as Row[];
}

type Shape = { kind: string; role: string; layer: string; a: Point; b: Point };
type Text = { text: string; layer: string; position: Point; rotationDeg?: number; heightIn?: number };
type Layer = { id: string; name: string; visible: boolean; locked: boolean; reference?: true };

const near = (v: number, want: number) => Math.abs(v - want) < 1e-3;
const isLine = (s: Shape, a: Point, b: Point) =>
  (near(s.a.x, a.x) && near(s.a.y, a.y) && near(s.b.x, b.x) && near(s.b.y, b.y)) ||
  (near(s.a.x, b.x) && near(s.a.y, b.y) && near(s.b.x, a.x) && near(s.b.y, a.y));

test.describe('EZD-912 Section from reference', () => {
  let seeded: SeededReference | null = null;

  test.afterAll(async () => {
    try {
      if (seeded) await removeSeededReference(adminDb(), seeded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-912-1 and -2 a section between two reference line ends opens a detail with the cut and the gray copy', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    seeded = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });
    await signInAs(user.email);

    await page.goto(`/projects/${ids.P1}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
      timeout: 30_000,
    });
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    // Model (0, 0) at region px (200, 700), 8/3 px per inch: the drawing (x −24 to 240, y −24 to 180) is in view.
    await page.evaluate(() =>
      (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
    );
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
        ),
      )
      .toEqual({ x: 200, y: 700 });

    // The model wall over the fixture's partition.
    const level = await page.evaluate(() => {
      const floor = (window as unknown as Window2).__ezdraftEditor
        .objects()
        .find((o) => o.type === 'floor');
      if (!floor) throw new Error('no floor');
      return floor.id;
    });
    const made = createWallData({ start: { x: 120, y: 0 }, end: { x: 120, y: 100 }, level });
    if (!made.ok) throw new Error('wall data');
    const wall = {
      id: crypto.randomUUID(),
      value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
    };
    await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit([c]), wall);
    await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

    // X arms the Detail callout tool; press near one end of line 104 and lift near its other end (a pixel off each:
    // the tool snaps to the reference's ends).
    await page.keyboard.press('x');
    const a = await at(page, 6, 6);
    const b = await at(page, 234, 6);
    await page.mouse.move(a.x + 1, a.y - 1);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, a.y);
    await page.mouse.move(b.x - 1, b.y + 1);
    await page.mouse.up();

    // AC-1: New detail opens with Cut from model chosen, and makes the detail.
    await expect(page).toHaveURL(/\/details\/new\?callout=section/);
    await expect(page).toHaveURL(/[?&]ref=[0-9a-f-]{36}/);
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await expect(dialog.getByRole('radio', { name: 'Cut from model' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByTestId('new-detail-title').fill(TITLE);
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('detail-badge')).toHaveText('From model');

    await expect.poll(async () => (await rows(ids.P1, 'detail')).length, { timeout: 15_000 }).toBe(1);
    const [detail] = await rows(ids.P1, 'detail');
    const layers = detail!.data.layers as Layer[];
    const shapes = detail!.data.shapes as Shape[];
    const ref = layers.find((l) => l.reference === true);
    expect(ref).toMatchObject({ name: 'Architect reference', visible: true, locked: true });

    // The EZD-811 cut: three rectangles, 1/2", 3 1/2", 1/2" wide.
    const cut = shapes.filter((s) => s.layer !== ref!.id);
    expect(cut.map((s) => [s.kind, s.role])).toEqual([
      ['rectangle', 'cut'],
      ['rectangle', 'cut'],
      ['rectangle', 'cut'],
    ]);
    expect(cut.map((s) => Math.round(Math.abs(s.b.x - s.a.x) * 1e4) / 1e4)).toEqual([0.5, 3.5, 0.5]);

    // AC-2: the copy holds lines 100 and 104, every kept point within 24" of the cut, none farther.
    const copy = shapes.filter((s) => s.layer === ref!.id);
    expect(copy.length).toBeGreaterThan(0);
    for (const s of copy) {
      expect(s).toMatchObject({ kind: 'line', role: 'beyond' });
      for (const p of [s.a, s.b]) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-3);
        expect(p.x).toBeLessThanOrEqual(228 + 1e-3);
        expect(p.y).toBeGreaterThanOrEqual(-48 - 1e-3);
        expect(p.y).toBeLessThanOrEqual(1e-3);
      }
    }
    expect(copy.some((s) => isLine(s, { x: 0, y: -30 }, { x: 228, y: -30 }))).toBe(true);
    expect(copy.some((s) => isLine(s, { x: 0, y: -24 }, { x: 228, y: -24 }))).toBe(true);
    // The copy is drawn under the cut: its lines come first.
    expect(shapes.findIndex((s) => s.layer !== ref!.id)).toBe(copy.length);

    // Hiding the layer in the Layers tab is saved on the detail.
    await page.getByRole('tab', { name: 'Layers' }).click();
    const list = page.getByTestId('detail-layers');
    await expect(list.locator('li[title="Copied from the architect\'s drawing"]')).toHaveCount(1);
    await list.getByRole('checkbox', { name: 'Show Architect reference' }).uncheck();
    await expect
      .poll(
        async () => {
          const [d] = await rows(ids.P1, 'detail');
          return (d!.data.layers as Layer[]).find((l) => l.reference === true)?.visible;
        },
        { timeout: 15_000 },
      )
      .toBe(false);

    // Aligned and in reference mode: the copy follows the alignment (stored as the alignment route stores it).
    const aligned0 = await adminDb()
      .from('reference_drawing')
      .update({
        alignment: { method: 'one_point', offset_x: 30, offset_y: 0, rotation_deg: 90, residual_in: 0 },
      })
      .eq('id', seeded.referenceId);
    if (aligned0.error) throw new Error(`alignment write failed: ${aligned0.error.code}`);
    await page.goto(`/projects/${ids.P1}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
      timeout: 30_000,
    });
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    await page.evaluate(() =>
      (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
    );
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
        ),
      )
      .toEqual({ x: 200, y: 700 });
    await page.keyboard.press('Shift+R');
    await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
    await page.keyboard.press('x');
    const c = await at(page, 24, 6);
    const d = await at(page, 24, 234);
    await page.mouse.move(c.x + 1, c.y - 1);
    await page.mouse.down();
    await page.mouse.move(c.x, (c.y + d.y) / 2);
    await page.mouse.move(d.x - 1, d.y + 1);
    await page.mouse.up();
    await expect(page).toHaveURL(/\/details\/new\?callout=section.*[?&]ref=[0-9a-f-]{36}/);
    await page.getByTestId('new-detail-title').fill('Aligned');
    await page.getByRole('dialog', { name: 'New detail' }).getByRole('button', { name: 'Create' }).click();
    await expect.poll(async () => (await rows(ids.P1, 'detail')).length, { timeout: 15_000 }).toBe(2);
    const aligned = (await rows(ids.P1, 'detail')).find((r) => r.data.title === 'Aligned')!;
    const alignedRef = (aligned.data.layers as Layer[]).find((l) => l.reference === true)!;
    const alignedCopy = (aligned.data.shapes as Shape[]).filter((s) => s.layer === alignedRef.id);
    expect(alignedCopy.some((s) => isLine(s, { x: 0, y: -30 }, { x: 228, y: -30 }))).toBe(true);
    expect(alignedCopy.some((s) => isLine(s, { x: 0, y: -24 }, { x: 228, y: -24 }))).toBe(true);
    for (const s of alignedCopy)
      for (const p of [s.a, s.b]) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-3);
        expect(p.x).toBeLessThanOrEqual(228 + 1e-3);
        expect(p.y).toBeGreaterThanOrEqual(-48 - 1e-3);
        expect(p.y).toBeLessThanOrEqual(1e-3);
      }

    // Text: the alignment off again, a section up the bed's west edge keeps the two notes beside it as text.
    const cleared = await adminDb()
      .from('reference_drawing')
      .update({ alignment: null })
      .eq('id', seeded.referenceId);
    if (cleared.error) throw new Error(`alignment clear failed: ${cleared.error.code}`);
    await page.goto(`/projects/${ids.P1}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
      timeout: 30_000,
    });
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    await page.evaluate(() =>
      (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
    );
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
        ),
      )
      .toEqual({ x: 200, y: 700 });
    await page.keyboard.press('x');
    const e = await at(page, 70, 110);
    const f = await at(page, 70, 170);
    await page.mouse.move(e.x + 1, e.y - 1);
    await page.mouse.down();
    await page.mouse.move(e.x, (e.y + f.y) / 2);
    await page.mouse.move(f.x - 1, f.y + 1);
    await page.mouse.up();
    await expect(page).toHaveURL(/\/details\/new\?callout=section.*[?&]ref=[0-9a-f-]{36}/);
    await page.getByTestId('new-detail-title').fill('Notes');
    await page.getByRole('dialog', { name: 'New detail' }).getByRole('button', { name: 'Create' }).click();
    await expect.poll(async () => (await rows(ids.P1, 'detail')).length, { timeout: 15_000 }).toBe(3);
    const notes = (await rows(ids.P1, 'detail')).find((r) => r.data.title === 'Notes')!;
    const notesRef = (notes.data.layers as Layer[]).find((l) => l.reference === true)!;
    const texts = (notes.data.texts as Text[]).sort((p, q) => p.position.x - q.position.x);
    expect(texts.map((t) => [t.text, t.layer, t.heightIn])).toEqual([
      ['SEE NOTE 3', notesRef.id, 4],
      ['BATH', notesRef.id, 6],
    ]);
    const want = [
      { x: 15.4, y: -36 },
      { x: 42.1, y: -14 },
    ];
    texts.forEach((t, n) => {
      expect(Math.abs(t.position.x - want[n]!.x)).toBeLessThan(0.01);
      expect(Math.abs(t.position.y - want[n]!.y)).toBeLessThan(0.01);
      expect(Math.abs((t.rotationDeg ?? 0) + 90)).toBeLessThan(0.01);
    });
    // The canvas draws them (the detail page's drawing counts its text).
    await expect(page.locator('[data-texts="2"]')).toHaveCount(1);
  });
});
