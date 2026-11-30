// EZD-704 (AC-EZD-704-1 "A keynote placed on a sheet persists after reload"; S13 Rail: Keynote "Places keynote";
// vault/build/assumptions/EZD-704.md Settled "Keynote (number + typed text, listed in the sheet's KEYNOTES block)").
// Desktop 1600 x 1000, untagged. Fixture S (P1 starts with "Floor 1") in its own company with a member who may edit
// the model. The first keynote on a sheet is numbered 1.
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

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
const NOTE = 'Undermount sink, new faucet.';

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  return { ids, user };
}

async function openSheet(page: Page, projectId: string, sheet: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
  await tab(page, 'Sheets').click();
  await id(page, `sheet-row-${sheet}`).click();
  await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', sheet);
}

async function expectKeynote(page: Page) {
  const mark = id(page, 'sheet-annotations').locator('[data-kind="keynote"]');
  await expect(mark).toHaveCount(1);
  await expect(mark.getByTestId('sheet-keynote-mark')).toHaveText('1');
  const rows = id(page, 'sheet-keynotes').getByTestId('sheet-keynote-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.getByTestId('sheet-keynote-number')).toHaveText('1');
  await expect(rows.getByTestId('sheet-keynote-text')).toHaveText(NOTE);
}

test.describe('EZD-704 Sheet annotation tools', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-704 AC-1 a keynote placed on a sheet persists after reload', async ({ page, signInAs }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openSheet(page, ids.P1, 'A3.0');

    await page.locator('[data-rail-tool="keynote"]').click();
    await expect(id(page, 'sheet-area')).toHaveAttribute('data-tool', 'keynote');
    // A press in the drawing area, left of the notes column.
    const box = (await id(page, 'sheet-preview').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await id(page, 'sheet-place-text').fill(NOTE);
    await id(page, 'sheet-place-ok').click();
    await expect(id(page, 'sheet-place-form')).toHaveCount(0);
    await expectKeynote(page);
    await saved(page);

    await page.reload();
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await tab(page, 'Sheets').click();
    await id(page, 'sheet-row-A3.0').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A3.0');
    await expectKeynote(page);

    // Only on its sheet.
    await id(page, 'sheet-row-A2.0').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A2.0');
    await expect(id(page, 'sheet-keynotes')).toHaveCount(0);
  });

  test('EZD-704 a manual cloud dragged on the sheet is kept; Select and Delete remove it', async ({ page, signInAs }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openSheet(page, ids.P1, 'A3.0');

    await page.locator('[data-rail-tool="cloud"]').click();
    const box = (await id(page, 'sheet-preview').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.5, { steps: 5 });
    await page.mouse.up();
    const cloud = id(page, 'sheet-annotations').locator('[data-kind="cloud"]');
    await expect(cloud).toHaveCount(1);
    await saved(page);

    // V is Select (S13 Keyboard V, H, T).
    await page.keyboard.press('v');
    await expect(id(page, 'sheet-area')).toHaveAttribute('data-tool', 'select');
    await cloud.locator('polygon').click();
    await page.keyboard.press('Delete');
    await expect(cloud).toHaveCount(0);
  });
});
