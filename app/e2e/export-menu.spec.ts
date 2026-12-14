// EZD-721 (AC-EZD-721-1 "Users without Export see no export entries"; 04 Header card "Export | Opens export menu";
// vault/build/assumptions/EZD-721.md Settled: "Permit set (PDF)" and "Cabinet schedule (CSV)", each hidden without
// Export). Desktop 1600 x 1000, untagged. Each test makes its own company (never tenant 1) with fixture S
// (app/test-harness/projects-fixture.ts). A member without Export sees no Export button and so no entries; a member
// with Export opens the menu and sees the two entries; Cabinet schedule (CSV) downloads "Cabinet schedule.csv".
import type { Page, Route } from '@playwright/test';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const id = (page: Page, testId: string) => page.getByTestId(testId);
const fulfil = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const SENTENCE =
  'I understand EZ Draft does not guarantee code compliance or acceptance by any building department. All responsibility for these drawings and calculations is mine.';

async function memberWith(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { ids, user };
}

async function openEditor(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
}

test.describe('EZD-721 Export menu', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-721 AC-1 @smoke a member without Export sees no export entries', async ({ page, signInAs }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'send_to_client']);
    await signInAs(user.email);
    await openEditor(page, ids.P1);
    // The header is drawn (Share shows for Send to client), with no Export button and no menu.
    await expect(id(page, 'header-share')).toBeVisible();
    await expect(id(page, 'header-export')).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Permit set (PDF)' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Cabinet schedule (CSV)' })).toHaveCount(0);
  });

  test('EZD-721 a member with Export opens the menu and downloads the cabinet schedule', async ({ page, signInAs }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'export']);
    await signInAs(user.email);
    await openEditor(page, ids.P1);
    const button = id(page, 'header-export');
    await expect(button).toHaveAccessibleName('Export');
    await button.click();
    const menu = page.getByRole('menu', { name: 'Export' });
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Permit set (PDF)',
      'Scope PDF',
      'CAD (DXF)',
      '3D model (GLB, USDZ)', // EZD-1014
      'BIM model (IFC)', // EZD-1021
      'Cabinet schedule (CSV)',
      'Takeoff', // EZD-1613
    ]);
    // Escape closes the menu.
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await button.click();
    const download = page.waitForEvent('download');
    await menu.getByRole('menuitem', { name: 'Cabinet schedule (CSV)' }).click();
    expect((await download).suggestedFilename()).toBe('Cabinet schedule.csv');
    await expect(menu).toHaveCount(0);
  });

  // EZD-736 (Q-0209 "Before every PDF export ... the user ticks: '...'"; AC-EZD-736-1 "Export and Issue stay disabled
  // until the box is ticked."; assumptions EZD-736 Settled "Export: a PDF entry opens a short dialog with the box and an
  // Export button"; "The box starts unticked every time"): Permit set (PDF) opens its dialog with the sentence and the
  // box unticked; Export is disabled until it is ticked, then sends acknowledged: true and saves the file. Opened again,
  // the box is unticked. The job and its signed link are stubbed in the browser (CLAUDE.md rule 5).
  test('EZD-736 AC-1 Permit set (PDF) stays disabled until the responsibility box is ticked', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'export']);
    const JOB = '00000000-0000-4000-8000-000000000736';
    const NAME = '336 Golfview Rd buildingplans.pdf';
    const bodies: unknown[] = [];
    await page.route(`**/api/projects/${ids.P1}/exports`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return fulfil(route, { jobId: JOB }, 202);
    });
    await page.route(`**/api/jobs/${JOB}`, (route) => fulfil(route, { job: { id: JOB, status: 'done' } }));
    await page.route(`**/api/projects/${ids.P1}/exports?job=${JOB}`, (route) =>
      fulfil(route, { files: [{ name: NAME, url: '/e2e-736/permit.pdf' }] }),
    );
    await page.route('**/e2e-736/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF\n' }),
    );
    await signInAs(user.email);
    await openEditor(page, ids.P1);
    const button = id(page, 'header-export');
    await button.click();
    await page.getByRole('menu', { name: 'Export' }).getByRole('menuitem', { name: 'Permit set (PDF)' }).click();

    const dialog = page.getByRole('dialog', { name: 'Permit set (PDF)' });
    await expect(dialog).toBeVisible();
    const box = dialog.getByRole('checkbox', { name: SENTENCE });
    await expect(box).not.toBeChecked();
    const exportButton = dialog.getByRole('button', { name: 'Export' });
    await expect(exportButton).toBeDisabled();
    await box.check();
    await expect(exportButton).toBeEnabled();
    await box.uncheck();
    await expect(exportButton).toBeDisabled();
    expect(bodies).toEqual([]);

    await box.check();
    const download = page.waitForEvent('download');
    await exportButton.click();
    expect((await download).suggestedFilename()).toBe(NAME);
    expect(bodies).toEqual([{ acknowledged: true, set: 'permit' }]);
    await expect(dialog).toHaveCount(0);

    // Opened again, the box starts unticked.
    await button.click();
    await page.getByRole('menu', { name: 'Export' }).getByRole('menuitem', { name: 'Permit set (PDF)' }).click();
    await expect(dialog.getByRole('checkbox', { name: SENTENCE })).not.toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  // EZD-913 (08 Exports "CAD | DXF | Model and sheets as DXF | Export"; assumptions EZD-913 Settled "Export menu entry
  // 'CAD (DXF)' ... No responsibility tick ... Offline: disabled with 'Needs connection'"): CAD (DXF) runs the export at
  // once (no dialog, no box), sends `cad`, and saves "{address} CAD.dxf". Offline the entry is disabled and says Needs
  // connection. The job and its signed link are stubbed in the browser (CLAUDE.md rule 5).
  test('EZD-913 CAD (DXF) downloads the DXF, and is disabled offline with Needs connection', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'export']);
    const JOB = '00000000-0000-4000-8000-000000000913';
    const NAME = '336 Golfview Rd CAD.dxf';
    const bodies: unknown[] = [];
    await page.route(`**/api/projects/${ids.P1}/exports`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return fulfil(route, { jobId: JOB }, 202);
    });
    await page.route(`**/api/jobs/${JOB}`, (route) => fulfil(route, { job: { id: JOB, status: 'done' } }));
    await page.route(`**/api/projects/${ids.P1}/exports?job=${JOB}`, (route) =>
      fulfil(route, { files: [{ name: NAME, url: '/e2e-913/cad.dxf' }] }),
    );
    await page.route('**/e2e-913/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/dxf', body: '0\nEOF\n' }),
    );
    await signInAs(user.email);
    await openEditor(page, ids.P1);
    const button = id(page, 'header-export');
    await button.click();
    const menu = page.getByRole('menu', { name: 'Export' });
    const cad = menu.getByRole('menuitem', { name: 'CAD (DXF)' });
    await expect(cad).toBeEnabled();
    const download = page.waitForEvent('download');
    await cad.click();
    expect((await download).suggestedFilename()).toBe(NAME);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ acknowledged: true, cad: {} });
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.context().setOffline(true);
    await button.click();
    const offlineEntry = menu.locator('[data-export="cad_dxf"]');
    await expect(offlineEntry).toBeDisabled();
    await expect(offlineEntry).toContainText('Needs connection');
    await page.context().setOffline(false);
    await expect(offlineEntry).toBeEnabled();
  });

  // EZD-2147 (Josh Q-0933; AC-EZD-2147-2 "the Export menu hides or disables the item with the usual reason for a member
  // who cannot download it"): a member with Send to client but without See sell prices, on a project whose newest
  // approved send has the allowance summary, sees Selections PDF disabled with the reason; no dialog opens and nothing
  // is posted. The route's answer is stubbed in the browser here; the real answer per member and send is proven in
  // src/server/sends/selections-pdf-sell-prices.db.test.ts.
  test('EZD-2147 AC-2 Selections PDF is disabled with the reason when it needs See sell prices', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'export', 'send_to_client']);
    const posts: unknown[] = [];
    await page.route(`**/api/projects/${ids.P1}/selections-pdf`, (route) => {
      if (route.request().method() !== 'GET') {
        posts.push(route.request().postDataJSON());
        return fulfil(route, { error: { code: 'permission_denied', message_key: 'error.not_authorized' } }, 403);
      }
      return fulfil(route, { sellPricesRequired: true });
    });
    await signInAs(user.email);
    await openEditor(page, ids.P1);
    await id(page, 'header-export').click();
    const entry = page.getByRole('menu', { name: 'Export' }).locator('[data-export="selections_pdf"]');
    await expect(entry).toBeDisabled();
    await expect(entry).toContainText('Selections PDF');
    await expect(entry).toContainText(
      'This selections PDF has the allowance summary. It needs the See sell prices permission.',
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(posts).toEqual([]);
  });

  // EZD-2147 (AC-EZD-2147-1, AC-EZD-2147-2): asked of the real route, a project with no approved send needs nothing, so
  // the item is enabled as today for the same member.
  test('EZD-2147 Selections PDF stays enabled when nothing needs See sell prices', async ({ page, signInAs }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'export', 'send_to_client']);
    await signInAs(user.email);
    await openEditor(page, ids.P1);
    await id(page, 'header-export').click();
    const entry = page.getByRole('menu', { name: 'Export' }).locator('[data-export="selections_pdf"]');
    await expect(entry).toBeEnabled();
    await expect(entry).not.toContainText('See sell prices');
  });
});
