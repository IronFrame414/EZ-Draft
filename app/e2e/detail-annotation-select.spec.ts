// EZD-2115 (AC-EZD-2115-1 "A click on a text, leader, dimension or keynote bubble on the detail canvas selects it; a
// keynote bubble click also highlights its row in Keynotes"; AC-EZD-2115-2 "A drag moves the selected annotation and
// Delete or Backspace removes it, each one undo step ... deleting a keynote renumbers the rest in order and their rows";
// AC-EZD-2115-3 "The detail canvas pans with the Pan tool, a middle-button drag and a two-finger drag"). Local stack,
// real sign-in. A blank detail at 1 1/2" = 1'-0" opens at 100%: 12 px per detail inch.
// - A note is clicked, dragged 24 px right and 24 px down (2" right, 2" down), undone in one step, then deleted with
//   Delete and the delete undone in one step.
// - Two keynotes; a click on keynote 1's bubble marks its row; Backspace deletes it and keynote 2 becomes 1.
// - A note placed at the same screen point after a 24 px Pan tool drag right lands 2" left of one placed before; after
//   a 24 px middle-button drag down, 2" higher; after a two-finger drag 24 px right, 2" further left; after a
//   one-finger drag 24 px down on a note with the Pan tool on, 2" higher again, the note unmoved.
// AC-EZD-2115-4 (the gate passes): the gate's e2e stage runs this file; its test step runs detail-select.test.ts and
// detail-pan.test.tsx.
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
type Saved = {
  texts: { text: string; position: Pt }[];
  keynotes: { number: number; text: string; bubble: Pt | null }[];
  leaders: { keynoteId: string | null }[];
};

async function saved(projectId: string): Promise<Saved | null> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return (data as { data: Saved }[])[0]?.data ?? null;
}

const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Detail tools' }).getByRole('button', { name, exact: true });

const textAt = async (projectId: string, text: string) =>
  (await saved(projectId))?.texts.find((t) => t.text === text)?.position ?? null;

test.describe('EZD-2115 Select, move, delete annotations; pan', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2115-1..3 annotations select, move and delete; the canvas pans', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);
    const project = ids.P1;
    await page.goto(`/projects/${project}/details/new`);
    await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
    await page.getByTestId('new-detail-title').fill('Shelf bracket section');
    await page
      .getByRole('dialog', { name: 'New detail' })
      .getByRole('button', { name: 'Create' })
      .click();
    const drawing = page.getByTestId('detail-drawing');
    await expect(drawing).toHaveAttribute('data-ready', '');

    const note = async (at: Pt, text: string) => {
      await drawing.click({ position: at });
      const box = page.getByTestId('detail-text-box');
      await expect(box).toBeFocused();
      await box.fill(text);
      await box.press('Enter');
      await expect.poll(() => textAt(project, text), { timeout: 15_000 }).not.toBeNull();
      return (await textAt(project, text))!;
    };

    // ---- A note: select, drag, undo; Delete, undo ----
    await tool(page, 'Text').click();
    const start = await note({ x: 300, y: 200 }, 'SEALANT');
    await page.keyboard.press('Escape');
    await expect(drawing).not.toHaveAttribute('data-tool');
    await drawing.click({ position: { x: 300, y: 200 } });
    await expect(drawing).toHaveAttribute('data-selected', '1');

    const r = (await drawing.boundingBox())!;
    await page.mouse.move(r.x + 300, r.y + 200);
    await page.mouse.down();
    await page.mouse.move(r.x + 312, r.y + 212, { steps: 4 });
    await page.mouse.move(r.x + 324, r.y + 224, { steps: 4 });
    await page.mouse.up();
    await expect
      .poll(() => textAt(project, 'SEALANT'), { timeout: 15_000 })
      .toEqual({ x: start.x + 2, y: start.y - 2 });
    // One undo step puts it back.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => textAt(project, 'SEALANT'), { timeout: 15_000 }).toEqual(start);

    await drawing.click({ position: { x: 300, y: 200 } });
    await expect(drawing).toHaveAttribute('data-selected', '1');
    await page.keyboard.press('Delete');
    await expect.poll(() => textAt(project, 'SEALANT'), { timeout: 15_000 }).toBeNull();
    await expect(drawing).toHaveAttribute('data-texts', '0');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => textAt(project, 'SEALANT'), { timeout: 15_000 }).toEqual(start);

    // ---- Keynotes: a bubble click marks its row; Backspace deletes it and the rest renumber ----
    await tool(page, 'Keynote').click();
    await drawing.click({ position: { x: 200, y: 320 } });
    await drawing.click({ position: { x: 260, y: 360 } });
    await drawing.click({ position: { x: 420, y: 320 } });
    await drawing.click({ position: { x: 480, y: 360 } });
    await expect
      .poll(async () => (await saved(project))?.keynotes.map((k) => k.number), { timeout: 15_000 })
      .toEqual([1, 2]);
    const rows = page.getByTestId('detail-keynotes').getByRole('listitem');
    await rows.nth(1).getByRole('textbox').fill('Steel angle');
    await rows.nth(1).getByRole('textbox').press('Enter');
    await expect
      .poll(async () => (await saved(project))?.keynotes.map((k) => k.text), { timeout: 15_000 })
      .toEqual(['', 'Steel angle']);
    await tool(page, 'Keynote').click();
    await expect(drawing).not.toHaveAttribute('data-tool');

    await drawing.click({ position: { x: 260, y: 360 } });
    await expect(rows.nth(0)).toHaveAttribute('aria-current', 'true');
    await expect(rows.nth(1)).not.toHaveAttribute('aria-current');
    await page.keyboard.press('Backspace');
    await expect
      .poll(async () => (await saved(project))?.keynotes.map((k) => [k.number, k.text]), {
        timeout: 15_000,
      })
      .toEqual([[1, 'Steel angle']]);
    await expect(rows).toHaveCount(1);
    expect((await saved(project))!.leaders.filter((l) => l.keynoteId !== null)).toHaveLength(1);

    // ---- Pan: the Pan tool, then the middle button ----
    await tool(page, 'Text').click();
    const before = await note({ x: 500, y: 120 }, 'A');
    await tool(page, 'Pan').click();
    await expect(drawing).toHaveAttribute('data-tool', 'pan');
    await page.mouse.move(r.x + 600, r.y + 250);
    await page.mouse.down();
    await page.mouse.move(r.x + 612, r.y + 250, { steps: 4 });
    await page.mouse.move(r.x + 624, r.y + 250, { steps: 4 });
    await page.mouse.up();
    // The Pan tool's drag moved no note.
    expect(await textAt(project, 'A')).toEqual(before);
    await tool(page, 'Text').click();
    const panned = await note({ x: 500, y: 120 }, 'B');
    expect(panned).toEqual({ x: before.x - 2, y: before.y });

    await page.mouse.move(r.x + 600, r.y + 250);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(r.x + 600, r.y + 262, { steps: 4 });
    await page.mouse.move(r.x + 600, r.y + 274, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    const middle = await note({ x: 500, y: 120 }, 'C');
    expect(middle).toEqual({ x: before.x - 2, y: before.y + 2 });

    // Two fingers on empty canvas, each moved 24 px right (the same distance apart: no zoom): 2" left again.
    const finger = (type: string, pointerId: number, x: number, y: number) =>
      drawing.dispatchEvent(type, {
        pointerType: 'touch',
        pointerId,
        isPrimary: pointerId === 11,
        button: 0,
        clientX: r.x + x,
        clientY: r.y + y,
      });
    await finger('pointerdown', 11, 600, 300);
    await finger('pointerdown', 12, 700, 300);
    for (const dx of [8, 16, 24]) {
      await finger('pointermove', 11, 600 + dx, 300);
      await finger('pointermove', 12, 700 + dx, 300);
    }
    await finger('pointerup', 11, 624, 300);
    await finger('pointerup', 12, 724, 300);
    const touched = await note({ x: 500, y: 120 }, 'D');
    expect(touched).toEqual({ x: before.x - 4, y: before.y + 2 });

    // One finger with the Pan tool on, pressed on note D and moved 24 px down: the view pans 2" up and the note stays
    // where it is in the detail (the Pan tool never moves the drawing).
    await tool(page, 'Pan').click();
    await expect(drawing).toHaveAttribute('data-tool', 'pan');
    const all = (await saved(project))!.texts;
    await finger('pointerdown', 11, 500, 120);
    for (const dy of [8, 16, 24]) await finger('pointermove', 11, 500, 120 + dy);
    await finger('pointerup', 11, 500, 144);
    await tool(page, 'Text').click();
    const oneFinger = await note({ x: 500, y: 120 }, 'E');
    expect(oneFinger).toEqual({ x: before.x - 4, y: before.y + 4 });
    expect((await saved(project))!.texts.filter((t) => t.text !== 'E')).toEqual(all);
  });
});
