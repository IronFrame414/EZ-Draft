// EZD-1215 (AC-EZD-1215-1; S18b Step indicator "Order set by the contractor"; vault/build/assumptions/EZD-1215.md
// Settled "Where the composer lives", "Finish offers", "Test for AC-EZD-1215-1"). Desktop 1600 x 1000, untagged. Each
// test makes its own company (never tenant 1) with fixture S (app/test-harness/projects-fixture.ts: P1 "bravo",
// client "Zed Co"). From the Sheets screen the Send dialog's composer lists the permit set's sheets, all ticked, and
// the project's finish offers; the contractor leaves two sheets ticked, adds a third finish offer in the dialog (group
// Hardware, label prefilled "Hardware", two items), moves it to the top, and sends. The client page's Selections card
// shows the three rows in that order. (The Plans tab listing the two sheets is EZD-1205's browser check.)
import type { Page } from '@playwright/test';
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
import { harnessSql, signIn } from '../test-harness/rls/fixtures';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const SENDER = ['view_projects', 'edit_model', 'send_to_client'];

const id = (page: Page, testId: string) => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

async function fixture() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, user.membershipId, SENDER as never);
  const sql = harnessSql();
  const item = async (category: string, name: string) =>
    (
      await sql<{ id: string }[]>`
        insert into public.catalog_item (tenant_id, category, name) values (${tenant}::uuid, ${category}, ${name})
        returning id`
    )[0]!.id;
  const shaker = await item('cabinets', 'Shaker door');
  const slab = await item('cabinets', 'Slab door');
  await item('hardware', 'Bar pull');
  await item('hardware', 'Cup pull');
  const tile = await item('tile', 'Subway tile');
  const s = await signIn(user.email);
  for (const [label, items] of [
    ['Cabinet doors', [shaker, slab]],
    ['Backsplash', [tile]],
  ] as const) {
    const r = await s.serverDb.rpc('save_finish_offer', {
      p_project: ids.P1,
      p_offer: null as never,
      p_label: label,
      p_items: [...items],
    });
    if (r.error) throw new Error(r.error.message);
  }
  return { ids, user };
}

test.describe('EZD-1215 Send to client composer', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-1215 AC-1 two sheets and three ordered groups reach the client page in that order', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixture();
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await tab(page, 'Sheets').click();
    await expect(id(page, 'sheets-inspector')).toBeVisible();
    await id(page, 'header-share').click();
    await expect(id(page, 'send-composer')).toHaveAttribute('data-state', 'ready');

    // Opened from the Sheets tab: the permit set's sheets, all ticked. Keep A1.0 and A3.0.
    const sheets = id(page, 'send-sheet');
    const count = await sheets.count();
    expect(count).toBeGreaterThan(2);
    for (let i = 0; i < count; i++) {
      const box = sheets.nth(i);
      await expect(box).toBeChecked();
      const n = await box.getAttribute('data-number');
      if (n !== 'A1.0' && n !== 'A3.0') await box.uncheck();
    }

    // The finish offers already on the project, not ticked until chosen.
    const rows = id(page, 'send-offer-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Cabinet doors');
    await expect(rows.nth(1)).toContainText('Backsplash');
    await rows.nth(0).getByTestId('send-offer').check();

    // A new finish offer: group Hardware prefills the label; two items.
    await id(page, 'send-add-finish').click();
    await id(page, 'send-finish-group').selectOption('hardware');
    await expect(id(page, 'send-finish-label')).toHaveValue('Hardware');
    const picks = id(page, 'send-finish-item');
    await expect(picks).toHaveCount(2);
    await picks.nth(0).check();
    await picks.nth(1).check();
    await id(page, 'send-finish-save').click();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2)).toContainText('Hardware');
    await expect(rows.nth(2).getByTestId('send-offer')).toBeChecked();
    // Hardware first, then Backsplash (ticked) and Cabinet doors.
    await rows.nth(2).getByTestId('send-offer-up').click();
    await rows.nth(1).getByTestId('send-offer-up').click();
    await rows.nth(2).getByTestId('send-offer').check();
    await expect(rows.nth(0)).toContainText('Hardware');
    await expect(rows.nth(1)).toContainText('Cabinet doors');
    await expect(rows.nth(2)).toContainText('Backsplash');

    await id(page, 'send-submit').click();
    await expect(id(page, 'send-dialog')).toHaveAttribute('data-send-state', 'sent');
    await expect(id(page, 'send-label')).toHaveText('Permit set · Version 1');
    const link = (await id(page, 'send-copy-link').getAttribute('data-link')) as string;

    await page.goto(new URL(link).pathname);
    const card = id(page, 'client-selections');
    await expect(card).toBeVisible();
    const items = card.locator('li[data-offer-id]');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('Hardware');
    await expect(items.nth(1)).toContainText('Cabinet doors');
    await expect(items.nth(2)).toContainText('Backsplash');
  });
});
