// EZD-810 (AC-EZD-810-1 "The detail appears on A-4 with its callout after preview."; S10 Place on sheet; vault/build/
// assumptions/EZD-810.md Settled "Print preview", "Placement; Sheet select", "Creates the callout"). Local stack, real
// sign-in. A member with Edit model makes a blank detail, draws a 10" × 1 3/4" rectangle by typed lengths, presses
// Place on sheet, sees the print preview at actual size (24x36: 36 × 96 = 3456 px wide; Phone: 390/72 × 96 = 520 px),
// presses Place, and the detail is stored on A-4 at the drawing area's corner, one margin (paper height / 48) in: the
// permit set is 11x17 by default since EZD-3088a, so 11/48" (it was 24/48 = 1/2" on 24x36); on the Sheets tab
// A-4 draws the detail with its title bubble ("1" over "A-4", the title in capitals).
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Saved = { id: string; data: { number: number; sheet: string; placement: unknown; shapes: unknown[] } };

async function savedDetail(projectId: string): Promise<Saved | null> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('object_id, data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  const rows = data as { object_id: string; data: Saved['data'] }[];
  return rows[0] === undefined ? null : { id: rows[0].object_id, data: rows[0].data };
}

async function newDetail(page: Page, projectId: string): Promise<void> {
  await page.goto(`/projects/${projectId}/details/new`);
  await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
  await page.getByTestId('new-detail-title').fill('Floating shelf profile');
  await page.getByRole('dialog', { name: 'New detail' }).getByRole('button', { name: 'Create' }).click();
  await expect(page.getByTestId('detail-drawing')).toBeVisible();
}

test.describe('EZD-810 Place on sheet', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-810-1 the detail appears on A-4 with its callout after preview', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    await newDetail(page, ids.P1);

    const drawing = page.getByTestId('detail-drawing');
    await page
      .getByRole('toolbar', { name: 'Detail tools' })
      .getByRole('button', { name: 'Rectangle', exact: true })
      .click();
    await drawing.click({ position: { x: 200, y: 150 } });
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await savedDetail(ids.P1))?.data.shapes.length ?? 0, { timeout: 15_000 }).toBe(1);
    await page.keyboard.press('Escape');

    // The preview first: nothing is placed until Place.
    await page.getByTestId('detail-place-on-sheet').click();
    const preview = page.getByTestId('place-preview');
    await expect(preview).toBeVisible();
    const sheetPage = page.getByTestId('place-preview-page');
    await expect(sheetPage).toHaveAttribute('width', '3456');
    await expect(sheetPage).toHaveAttribute('height', '2304');
    await preview.getByRole('tab', { name: 'Phone' }).click();
    await expect(sheetPage).toHaveAttribute('width', '520');
    await expect(page.getByTestId('place-preview-sheet')).toHaveText('Places on A-4');
    expect((await savedDetail(ids.P1))?.data.placement).toBeNull();

    await page.getByTestId('place-preview-place').click();
    await expect(preview).toHaveCount(0);
    await expect
      .poll(async () => (await savedDetail(ids.P1))?.data.placement, { timeout: 15_000 })
      .toEqual({ sheet: 'A-4', position: { x: 11 / 48, y: 11 / 48 } });
    const saved = (await savedDetail(ids.P1))!;
    expect(saved.data.sheet).toBe('A-4');
    // The editor's title bubble reads the callout's sheet.
    await expect(page.getByTestId('detail-title-bubble')).toContainText('A-4');

    // A-4 on the Sheets tab draws the detail and its title bubble.
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Sheets', exact: true }).click();
    await page.getByTestId('sheet-row-A-4').click();
    await expect(page.getByTestId('sheet-preview')).toHaveAttribute('data-sheet', 'A-4');
    const placed = page.getByTestId('sheet-drawing').locator(`g[data-detail-id="${saved.id}"]`);
    await expect(placed).toBeAttached({ timeout: 15_000 });
    const texts = await placed.locator('text').allTextContents();
    expect(texts).toEqual(
      expect.arrayContaining([String(saved.data.number), 'A-4', 'FLOATING SHELF PROFILE', `SCALE: 1 1/2" = 1'-0"`]),
    );
    // The 10" side at 1 1/2" = 1'-0" is 10 × 1.5 / 12 = 1.25 paper inches long.
    const lengths = await placed
      .locator('line[data-role="cut"]')
      .evaluateAll((els) => els.map((e) => Math.abs(Number(e.getAttribute('x2')) - Number(e.getAttribute('x1')))));
    expect(lengths.some((l) => Math.abs(l - 1.25) < 1e-4)).toBe(true);
  });
});
