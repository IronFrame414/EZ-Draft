// EZD-813 (AC-EZD-813-1 "A 10" × 1 3/4" closed profile extruded 48" gives a mesh with a 10 × 1 3/4 × 48 bounding box,
// saved with the detail"; AC-EZD-813-2 "an open profile leaves the button disabled"; S10 Extrude to 3D; vault/build/
// assumptions/EZD-813.md Settled "Which profile; default length", "The 3D viewer"). Local stack, real sign-in. A member
// with Edit model makes a blank detail, draws a typed 10" × 1 3/4" rectangle, extrudes it 48", and the extrusion is
// read back as saved (`detail` model object, service role); the small 3D viewer card shows. A detail with only an
// open line keeps Extrude to 3D off. (The mesh's 10 × 1 3/4 × 48 box from the saved detail is
// app/src/editor/details/detail-extrude.test.ts.)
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
  shapes: { id: string; kind: string }[];
  extrusions: { id: string; profileShapeId: string; length: number }[];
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

test.describe('EZD-813 Extrude to 3D', () => {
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
    await page.getByTestId('new-detail-title').fill('Floating shelf section');
    await page
      .getByRole('dialog', { name: 'New detail' })
      .getByRole('button', { name: 'Create' })
      .click();
    await expect(page.getByTestId('detail-drawing')).toBeVisible();
    return ids.P1;
  }

  test('AC-EZD-813-1 a 10" × 1 3/4" profile extruded 48" is saved with the detail', async ({ page, signInAs }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    const extrude = page.getByTestId('detail-extrude');
    // Nothing drawn: no closed profile, so off.
    await expect(extrude).toBeDisabled();

    await tool(page, 'Rectangle').click();
    await drawing.click({ position: { x: 200, y: 150 } });
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await saved(project))?.shapes.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const rect = (await saved(project))!.shapes[0]!;
    expect(rect.kind).toBe('rectangle');

    await expect(extrude).toBeEnabled();
    await extrude.click();
    const length = page.getByTestId('detail-extrude-length');
    await expect(length).toBeVisible();
    await length.fill('48');
    await page.getByTestId('detail-extrude-confirm').click();

    await expect
      .poll(async () => (await saved(project))?.extrusions ?? [], { timeout: 15_000 })
      .toEqual([{ id: expect.any(String), profileShapeId: rect.id, length: 48 }]);
    await expect(page.getByTestId('detail-solid')).toBeVisible();
    await expect(page.getByTestId('detail-extrude-box')).toHaveCount(0);
  });

  test('AC-EZD-813-2 an open profile leaves Extrude to 3D disabled', async ({ page, signInAs }) => {
    const project = await setUp(page, signInAs);
    const drawing = page.getByTestId('detail-drawing');
    await tool(page, 'Line').click();
    await drawing.click({ position: { x: 100, y: 100 } });
    await drawing.click({ position: { x: 220, y: 100 } });
    await expect
      .poll(async () => (await saved(project))?.shapes.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    await expect(page.getByTestId('detail-extrude')).toBeDisabled();
    await expect(page.getByTestId('detail-extrude')).toHaveAttribute('title', 'Select a closed shape');
  });
});
