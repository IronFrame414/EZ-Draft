// EZD-804 (AC-EZD-804-1 "A closed region takes the active hatch"; S10 Tool: Hatch "Click a closed region to fill with
// the active hatch", Line role row "Sets role of selected or next lines"; vault/build/assumptions/EZD-804.md Settled
// "Closed region for Hatch and Extrude"). Local stack, real sign-in. A member with Edit model makes a blank detail,
// draws a typed 10" × 1 3/4" rectangle, picks Steel, and with the Hatch tool clicks inside it; the hatch is read back
// as saved (`detail` model object, service role). Then a selected line takes the Hidden role.
// (AC-EZD-804-2 "Hidden lines print dashed" is proven on the printed drawing list and the PDF: geometry
// drawing/detail-hatch.test.ts and sheet-svg.test.ts, app server/jobs/pdf-export/write-pdf.test.ts.)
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
type Saved = {
  shapes: { id: string; kind: string; role: string }[];
  hatches: { pattern: string; shapeId: string }[];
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

test.describe('EZD-804 Line roles and hatches', () => {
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
    await page.goto(`/projects/${ids.P1}/details/new`);
    await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
    await page.getByTestId('new-detail-title').fill('Shelf bracket section');
    await page
      .getByRole('dialog', { name: 'New detail' })
      .getByRole('button', { name: 'Create' })
      .click();
    await expect(page.getByTestId('detail-drawing')).toBeVisible();
    return ids.P1;
  }

  test('AC-EZD-804-1 a closed region takes the active hatch', async ({ page, signInAs }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    await tool(page, 'Rectangle').click();
    await drawing.click({ position: { x: 200, y: 150 } });
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await saved(project))?.shapes.length ?? 0, { timeout: 15_000 })
      .toBe(1);

    // Steel is the active hatch; the Hatch tool fills the region under the click (12 px per inch: inside the
    // rectangle, which grows right and down from its corner).
    const steel = page
      .getByRole('radiogroup', { name: 'Hatch' })
      .getByRole('radio', { name: 'Steel' });
    await steel.click();
    await expect(steel).toHaveAttribute('aria-checked', 'true');
    await tool(page, 'Hatch').click();
    await expect(drawing).toHaveAttribute('data-tool', 'hatch');
    // A click outside every closed region fills nothing.
    await drawing.click({ position: { x: 100, y: 300 } });
    await drawing.click({ position: { x: 260, y: 160 } });

    await expect
      .poll(async () => (await saved(project))?.hatches.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const d = (await saved(project))!;
    expect(d.hatches[0]).toMatchObject({ pattern: 'steel', shapeId: d.shapes[0]!.id });
    await expect(drawing).toHaveAttribute('data-hatches', '1');
    // The status bar counts it (board "Parts 8 · 3 hatches").
    await expect(page.getByText('0 · 1 hatches')).toBeVisible();
  });

  test('a selected line takes the picked line role', async ({ page, signInAs }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    await tool(page, 'Line').click();
    await drawing.click({ position: { x: 100, y: 100 } });
    await drawing.click({ position: { x: 280, y: 100 } });
    await expect
      .poll(async () => (await saved(project))?.shapes.map((s) => s.role), { timeout: 15_000 })
      .toEqual(['cut']);
    await page.keyboard.press('Escape');
    await expect(drawing).not.toHaveAttribute('data-tool');
    await drawing.click({ position: { x: 190, y: 100 } });
    await expect(drawing).toHaveAttribute('data-selected', '1');
    await page
      .getByRole('radiogroup', { name: 'Line role' })
      .getByRole('radio', { name: /^Hidden/ })
      .click();
    await expect
      .poll(async () => (await saved(project))?.shapes.map((s) => s.role), { timeout: 15_000 })
      .toEqual(['hidden']);
  });
});
