// EZD-803 (AC-EZD-803-1 "A rectangle drawn by typed lengths has exact size."; AC-EZD-803-2 "Each of the five tools
// draws its shape"; AC-EZD-803-3 "mirror and undo work."; S10 Controls; vault/build/assumptions/EZD-803.md Settled
// "Shape tools", "Mirror, copy, align, select, undo", "Numbers for AC-EZD-803-1": typed 10" × 1 3/4"). Local stack,
// real sign-in. A member with Edit model makes a blank detail, draws on its canvas with the shape tools and the typed
// bar, and the shapes are read back as saved (`detail` model object, service role).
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
import type { Page } from '@playwright/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

const EDITOR = ['view_projects', 'edit_model'];
type Pt = { x: number; y: number };
type Shape = { id: string; kind: string; role: string } & Record<string, unknown>;

async function savedShapes(projectId: string): Promise<Shape[] | null> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  const rows = data as { data: { shapes: Shape[] } }[];
  return rows[0]?.data.shapes ?? null;
}

async function newDetail(page: Page, projectId: string): Promise<void> {
  await page.goto(`/projects/${projectId}/details/new`);
  await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
  await page.getByTestId('new-detail-title').fill('Floating shelf profile');
  await page
    .getByRole('dialog', { name: 'New detail' })
    .getByRole('button', { name: 'Create' })
    .click();
  await expect(page.getByTestId('detail-drawing')).toBeVisible();
}

const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Detail tools' }).getByRole('button', { name, exact: true });

test.describe('EZD-803 Drawing tools', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function setUp(page: Page, signInAs: (email: string) => Promise<unknown>) {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);
    await newDetail(page, ids.P1);
    return ids.P1;
  }

  test('AC-EZD-803-1 a rectangle drawn by typed lengths has exact size', async ({
    page,
    signInAs,
  }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    await tool(page, 'Rectangle').click();
    await drawing.click({ position: { x: 200, y: 150 } });
    // The typed bar (EZD-209): a digit opens the box; Tab moves to Height; Enter draws.
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');

    await expect
      .poll(async () => (await savedShapes(project))?.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const [rect] = (await savedShapes(project))!;
    expect(rect).toMatchObject({ kind: 'rectangle', role: 'cut' });
    const a = rect!.a as Pt;
    const b = rect!.b as Pt;
    // Exact: 10" across and 1 3/4" up and down, with no rounding left over.
    expect(Math.abs(b.x - a.x)).toBe(10);
    expect(Math.abs(b.y - a.y)).toBe(1.75);
    // Drawn on screen through the shared renderer (the canvas is up).
    await expect(drawing).toHaveAttribute('data-ready', '');
  });

  test('AC-EZD-803-2 each of the five tools draws its shape', async ({ page, signInAs }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    const at = (x: number, y: number) => drawing.click({ position: { x, y } });

    await tool(page, 'Line').click();
    await at(100, 100);
    await at(220, 100);

    await tool(page, 'Polyline').click();
    await at(100, 160);
    await at(220, 160);
    await at(220, 220);
    await page.keyboard.press('Enter');

    await tool(page, 'Rectangle').click();
    await at(260, 100);
    await at(340, 160);

    await tool(page, 'Circle').click();
    await at(420, 140);
    await page.keyboard.type('2');
    await page.keyboard.press('Enter');

    await tool(page, 'Arc').click();
    await at(260, 260);
    await at(380, 260);
    await at(320, 220);

    await expect
      .poll(async () => (await savedShapes(project))?.map((s) => s.kind), { timeout: 15_000 })
      .toEqual(['line', 'polyline', 'rectangle', 'circle', 'arc']);
    const shapes = (await savedShapes(project))!;
    expect(shapes[1]).toMatchObject({ closed: false });
    expect((shapes[1]!.points as Pt[]).length).toBe(3);
    expect(shapes[3]).toMatchObject({ radius: 2 });
    // Every stored number is on the 1/16" grain (Q-0207).
    const onGrain = (v: number) => Number.isInteger(v * 16);
    for (const s of shapes.filter((x) => x.kind !== 'arc')) {
      const pts = [s.a, s.b, s.center, ...((s.points as Pt[] | undefined) ?? [])].filter(
        (p): p is Pt => p !== undefined,
      );
      for (const p of pts) expect(onGrain(p.x) && onGrain(p.y)).toBe(true);
    }
  });

  test('a shape started before a tool change is dropped, not finished later', async ({
    page,
    signInAs,
  }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    const at = (x: number, y: number) => drawing.click({ position: { x, y } });

    // One Line point, then another tool and back; then one Line point, the tool off and on again.
    await tool(page, 'Line').click();
    await at(100, 100);
    await tool(page, 'Rectangle').click();
    await tool(page, 'Line').click();
    await at(220, 100);
    await tool(page, 'Line').click();
    await expect(drawing).not.toHaveAttribute('data-tool');
    await tool(page, 'Line').click();
    // Each return starts fresh: this click is a first point only, and the next one ends a line from it.
    await at(220, 220);
    await at(220, 160);

    await expect
      .poll(async () => (await savedShapes(project))?.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const [line] = (await savedShapes(project))!;
    expect(line).toMatchObject({ kind: 'line' });
    // Both ends from the last two clicks: one x, 5" apart (60 px at 12 px per inch).
    const a = line!.a as Pt;
    const b = line!.b as Pt;
    expect(a.x).toBe(b.x);
    expect(Math.abs(a.y - b.y)).toBe(5);
  });

  test('Shift+click selects two shapes and Align lines them up', async ({ page, signInAs }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    const rect = async (x: number, y: number, w: string, h: string) => {
      await drawing.click({ position: { x, y } });
      await page.keyboard.type(w);
      await page.keyboard.press('Tab');
      await page.keyboard.type(h);
      await page.keyboard.press('Enter');
    };
    await tool(page, 'Rectangle').click();
    await rect(200, 150, '10', '1 3/4');
    await rect(300, 250, '4', '2');
    await expect
      .poll(async () => (await savedShapes(project))?.length ?? 0, { timeout: 15_000 })
      .toBe(2);
    const minX = (s: Shape) => Math.min((s.a as Pt).x, (s.b as Pt).x);
    const [first, second] = (await savedShapes(project))!;
    expect(minX(second!)).not.toBe(minX(first!));

    // 12 px per inch: a click inside each (the first 10" × 1 3/4", the second 4" × 2", both down and right of the
    // clicked corner), the second with Shift; a right-click on a selected shape keeps both.
    await page.keyboard.press('Escape');
    await expect(drawing).not.toHaveAttribute('data-tool');
    await drawing.click({ position: { x: 260, y: 160 } });
    await drawing.click({ position: { x: 324, y: 262 }, modifiers: ['Shift'] });
    await drawing.click({ button: 'right', position: { x: 324, y: 262 } });
    await page
      .getByRole('menu', { name: 'Object actions' })
      .getByRole('menuitem', { name: 'Align left' })
      .click();

    await expect
      .poll(async () => (await savedShapes(project))?.map(minX), { timeout: 15_000 })
      .toEqual([minX(first!), minX(first!)]);
    // The first shape is the left edge already and does not move.
    expect((await savedShapes(project))![0]).toEqual(first);
  });

  test('AC-EZD-803-3 mirror and undo work', async ({ page, signInAs }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    await tool(page, 'Rectangle').click();
    await drawing.click({ position: { x: 200, y: 150 } });
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await savedShapes(project))?.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const [drawn] = (await savedShapes(project))!;

    // Esc ends the tool; a right-click inside the rectangle selects it and opens the menu; Mirror flips it about
    // the middle of its box, so its two x values trade places.
    await page.keyboard.press('Escape');
    await expect(drawing).not.toHaveAttribute('data-tool');
    // 12 px per inch at 1 1/2" = 1'-0" (100% zoom): 5" right and 7/8" down from the clicked corner is inside.
    await drawing.click({ button: 'right', position: { x: 260, y: 160 } });
    await page
      .getByRole('menu', { name: 'Object actions' })
      .getByRole('menuitem', { name: 'Mirror' })
      .click();
    const a = drawn!.a as Pt;
    const b = drawn!.b as Pt;
    await expect
      .poll(async () => (await savedShapes(project))?.[0], { timeout: 15_000 })
      .toMatchObject({ id: drawn!.id, a: { x: b.x, y: a.y }, b: { x: a.x, y: b.y } });

    // Undo puts it back, then removes it; Redo draws it again.
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(async () => (await savedShapes(project))?.[0], { timeout: 15_000 })
      .toEqual(drawn);
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(async () => (await savedShapes(project))?.length, { timeout: 15_000 })
      .toBe(0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect
      .poll(async () => (await savedShapes(project))?.[0], { timeout: 15_000 })
      .toEqual(drawn);
  });
});
