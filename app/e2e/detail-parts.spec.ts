// EZD-806 (AC-EZD-806-1 "An added part appears in the list with qty."; S10 Part row "Click selects the part on the
// canvas. Shows name, size note, qty."; vault/build/assumptions/EZD-806.md Settled "Part fields": selected shapes
// become the part's shapes, a row click selects them, qty a whole number ≥ 1 or existing). Local stack, real sign-in.
// A member with Edit model draws a rectangle, selects it, adds a company part, and the part is read back as saved
// (`detail` model object, service role).
import type { Page } from '@playwright/test';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

type Part = { name: string; size: string; qty: number; existing: boolean; shapeIds: string[] };
type Saved = { shapes: { id: string }[]; parts: Part[] };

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

const tid = (page: Page, id: string) => page.getByTestId(id);

test.describe('EZD-806 Parts', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-806-1: an added part appears in the list with qty and selects its shapes', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    await harnessSql()`insert into public.library_item (tenant_id, kind, name, data)
      values (${tenant}::uuid, 'part', 'Steel plate, 3/16"', '{"size":"4 1/8 × 44"}'::jsonb)`;
    const member = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_model']);
    await signInAs(member.email);

    await page.goto(`/projects/${ids.P1}/details/new`);
    await tid(page, 'detail-empty').getByRole('button', { name: '+ New detail' }).click();
    await tid(page, 'new-detail-title').fill('Floating shelf at range wall');
    await page
      .getByRole('dialog', { name: 'New detail' })
      .getByRole('button', { name: 'Create' })
      .click();
    const drawing = tid(page, 'detail-drawing');
    await expect(drawing).toBeVisible();

    // A 10" × 1 3/4" rectangle by typed lengths (12 px per inch, down and right of the click), then selected.
    await page
      .getByRole('toolbar', { name: 'Detail tools' })
      .getByRole('button', { name: 'Rectangle', exact: true })
      .click();
    await drawing.click({ position: { x: 200, y: 150 } });
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(drawing).not.toHaveAttribute('data-tool');
    await drawing.click({ position: { x: 260, y: 160 } });
    await expect(drawing).toHaveAttribute('data-selected', '1');

    await tid(page, 'detail-add-part').click();
    await tid(page, 'detail-add-part-list')
      .getByRole('button', { name: /Steel plate/ })
      .click();

    const row = tid(page, 'detail-part-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Steel plate, 3/16"');
    await expect(row).toContainText('4 1/8 × 44');
    await expect(tid(page, 'detail-part-qty')).toHaveText('1');
    await expect
      .poll(async () => (await saved(ids.P1))?.parts.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const first = (await saved(ids.P1))!;
    expect(first.parts[0]).toMatchObject({
      name: 'Steel plate, 3/16"',
      size: '4 1/8 × 44',
      qty: 1,
      existing: false,
      shapeIds: [first.shapes[0]!.id],
    });

    // Clear the selection on empty canvas; the row click selects the part's shape again.
    await drawing.click({ position: { x: 60, y: 400 } });
    await expect(drawing).toHaveAttribute('data-selected', '0');
    await row.getByRole('button').first().click();
    await expect(drawing).toHaveAttribute('data-selected', '1');
    await expect(row.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');

    // The picked row takes a qty (Settled: whole number ≥ 1); 0 is refused and goes back.
    const qty = tid(page, 'detail-part-qty-input');
    await qty.fill('0');
    await qty.press('Enter');
    await expect(qty).toHaveValue('1');
    await qty.fill('3');
    await qty.press('Enter');
    await expect
      .poll(async () => (await saved(ids.P1))?.parts[0]?.qty, { timeout: 15_000 })
      .toBe(3);
  });
});
