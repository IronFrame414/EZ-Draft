// EZD-805 (AC-EZD-805-1 "Moving a part moves its attached leader."; S10 Tool: Leader "Draws a leader attached to an
// object; it follows the object when moved"; Canvas drag "Moves selection; attached leaders follow"; Tool: Keynote;
// vault/build/assumptions/EZD-805.md Settled "Leader and keynote"). Local stack, real sign-in. A member with Edit model
// makes a blank detail, draws a typed 10" × 1 3/4" rectangle, draws a leader from its top edge with a typed label,
// then drags the rectangle 2" right and 2" down: the saved leader's end moves the same 2" right and 2" down (12 px per
// inch at 100%), its label end stays. A keynote placed on the rectangle adds row 1 to Keynotes.
// (Moving a whole part is proven on the pure move: geometry drawing/detail-annotations.test.ts.)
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
  shapes: { id: string; kind: string }[];
  leaders: { points: Pt[]; attachedTo: string | null; text: string; keynoteId: string | null }[];
  keynotes: { number: number }[];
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

test.describe('EZD-805 Annotation tools', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-805-1 moving a shape moves its attached leader', async ({ page, signInAs }) => {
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
    await expect(drawing).toBeVisible();

    // A 10" × 1 3/4" rectangle from (200, 150), growing right and down: its top edge runs to x = 320.
    await tool(page, 'Rectangle').click();
    await drawing.click({ position: { x: 200, y: 150 } });
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await saved(project))?.shapes.length ?? 0, { timeout: 15_000 })
      .toBe(1);

    // Leader: the arrow end on the top edge, the label end up and right, then the typed label.
    await tool(page, 'Leader').click();
    await expect(drawing).toHaveAttribute('data-tool', 'leader');
    await drawing.click({ position: { x: 260, y: 150 } });
    await drawing.click({ position: { x: 380, y: 80 } });
    const box = page.getByTestId('detail-text-box');
    await expect(box).toBeFocused();
    await box.fill('Steel angle');
    await box.press('Enter');
    await expect
      .poll(async () => (await saved(project))?.leaders.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const before = (await saved(project))!;
    expect(before.leaders[0]).toMatchObject({
      attachedTo: before.shapes[0]!.id,
      text: 'Steel angle',
    });

    // Tool off, then drag the rectangle by its top edge 24 px right and 24 px down: 2" right, 2" down.
    await page.keyboard.press('Escape');
    await expect(drawing).not.toHaveAttribute('data-tool');
    const r = (await drawing.boundingBox())!;
    await page.mouse.move(r.x + 240, r.y + 150);
    await page.mouse.down();
    await page.mouse.move(r.x + 252, r.y + 162, { steps: 4 });
    await page.mouse.move(r.x + 264, r.y + 174, { steps: 4 });
    await page.mouse.up();

    const [end, label] = before.leaders[0]!.points as [Pt, Pt];
    await expect
      .poll(async () => (await saved(project))?.leaders[0]!.points, { timeout: 15_000 })
      .toEqual([{ x: end.x + 2, y: end.y - 2 }, label]);

    // Keynote: on the rectangle, then the bubble; row 1 joins Keynotes.
    await tool(page, 'Keynote').click();
    await drawing.click({ position: { x: 300, y: 185 } });
    await drawing.click({ position: { x: 420, y: 260 } });
    await expect
      .poll(async () => (await saved(project))?.keynotes.map((k) => k.number), { timeout: 15_000 })
      .toEqual([1]);
    await expect(page.getByTestId('detail-keynotes').getByRole('listitem')).toHaveCount(1);
  });
});
