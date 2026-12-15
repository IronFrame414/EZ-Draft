// EZD-2118 AC-EZD-2118-1, -2, -3 (Q-0765; S06 Data shown "Status bar: ... code edition"; S13 title block "code
// edition"): on an automatic project (company default By permit date) the electrical status bar and the Sheets title
// block show the project's own edition, and moving the permit application date across 12/31/2026 in Project settings
// changes both without a reload. Expected values: Q-0765 (a date before 12/31/2026 gives FBC 8th ed. with NEC 2020,
// on or after it FBC 9th ed. with NEC 2023); status bar words from board S06Electrical ("NEC 2023 · FBC 9th ed.";
// "NEC 2020 · FBC 8th ed.", assumptions EZD-2118); title block words from EZD-2109 ("FBC 9th ed. · NEC 2023",
// "FBC 8th ed. · NEC 2020"). Untagged, so desktop 1600 x 1000; fixture S project P1 ("bravo").
// AC-EZD-2118-3 (changing the permit application date across 12/31/2026 on an automatic project changes the status
// bar and the title block preview without a reload): the test below saves the date both ways in Project settings and
// counts page loads (0).
// AC-EZD-2118-4 (the gate passes): the gate's e2e stage runs this file; its test step runs route.edition.test.ts,
// ElectricalStatus.edition.test.tsx, LoadCalcInspector.edition.test.tsx, title-block.edition.test.tsx and
// project-title-block.edition.test.ts.
import type { Page } from '@playwright/test';
import {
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const titleEdition = (page: Page) =>
  page.locator('[data-testid="sheet-preview"] [data-testid="title-block"] [data-field="code_edition"]');

async function setPermitDate(page: Page, date: string) {
  // The name button becomes the switcher once the lock UI has loaded (as project-settings.spec.ts).
  await page.mouse.move(800, 500);
  await page.mouse.move(810, 510);
  await page.getByRole('button', { name: 'bravo', exact: true }).click();
  await expect(tid(page, 'project-switcher')).toBeVisible();
  await tid(page, 'project-switcher-settings').click();
  const dialog = tid(page, 'project-settings-dialog');
  await expect(dialog).toBeVisible();
  await expect(tid(page, 'project-settings-code-edition')).toHaveValue('by_permit_date');
  await tid(page, 'project-settings-permit-date').fill(date);
  await tid(page, 'project-settings-save').click();
  await expect(dialog).toHaveCount(0);
}

test.describe('EZD-2118 the status bar and title block show the project code edition', () => {
  test.use({ serviceWorkers: 'block' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('a permit date moved across 12/31/2026 changes the status bar and the Sheets title block without a reload', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    await harnessSql()`update public.tenant set code_edition = 'by_permit_date' where id = ${tenant}::uuid`;
    const ids = await seedFixtureS(tenant);
    await harnessSql()`
      update public.project set code_edition_auto = true, permit_application_date = '2026-12-30'
      where id = ${ids.P1}::uuid`;
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model']);
    await signInAs(m.email);

    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    let loads = 0;
    page.on('load', () => (loads += 1));

    // AC-1: dated 12/30/2026, the 8th Edition.
    await page.locator('[data-rail-tool="electrical"]').click();
    await expect(tid(page, 'status-electrical-code')).toHaveText('NEC 2020 · FBC 8th ed.');

    // AC-3: dated 12/31/2026, the 9th Edition, with no reload.
    await setPermitDate(page, '2026-12-31');
    await expect(tid(page, 'status-electrical-code')).toHaveText('NEC 2023 · FBC 9th ed.');

    // AC-2: the Sheets title block shows the same edition.
    await tab(page, 'Sheets').click();
    await expect(tid(page, 'sheet-preview')).toHaveAttribute('data-sheet', /.+/);
    await expect(titleEdition(page)).toHaveText('FBC 9th ed. · NEC 2023');

    // AC-3: back to 12/30/2026 from the Sheets screen: the title block preview follows.
    await setPermitDate(page, '2026-12-30');
    await expect(titleEdition(page)).toHaveText('FBC 8th ed. · NEC 2020');

    // The status bar follows too, on the way back to the plan.
    await tab(page, 'Plan').click();
    await page.locator('[data-rail-tool="electrical"]').click();
    await expect(tid(page, 'status-electrical-code')).toHaveText('NEC 2020 · FBC 8th ed.');
    expect(loads).toBe(0);
  });
});
