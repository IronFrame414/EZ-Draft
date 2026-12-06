// EZD-815 (AC-EZD-815-1 "... and the entry is absent without Export"; 08 Exports "Detail | On sheet A5.0 and as PDF |
// Print preview at 24×36, 11×17, phone | Export"; vault/build/assumptions/EZD-815.md Settled "Export entry and job":
// "The Export menu gains 'Detail (PDF)' while a detail is open, with 24x36, 11x17 and Phone; hidden without Export ...
// after the EZD-736 responsibility tick"). Local stack, real sign-in, desktop. A member without Export opens a detail
// and sees no Export button and so no Detail (PDF); a member with Export opens a detail, presses Export, sees Detail
// (PDF), picks 11x17, ticks the box (Q-0209 sentence) and presses Export: the real exports route takes the detail PDF
// export (202), and the file it names downloads. The job's progress and file link are stubbed (the PDF itself is
// checked in server/jobs/pdf-export/detail-pdf.test.ts).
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

const NAME = '336 Golfview Rd Detail 1 11x17.pdf';
const SENTENCE =
  'I understand EZ Draft does not guarantee code compliance or acceptance by any building department. All responsibility for these drawings and calculations is mine.';

const fulfil = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function memberWith(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { ids, user };
}

async function newDetail(page: Page, projectId: string): Promise<void> {
  await page.goto(`/projects/${projectId}/details/new`);
  await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
  await page.getByTestId('new-detail-title').fill('Floating shelf profile');
  await page
    .getByRole('dialog', { name: 'New detail' })
    .getByRole('button', { name: 'Create' })
    .click();
  await expect(page.getByTestId('detail-drawing')).toBeVisible();
}

test.describe('EZD-815 Detail (PDF) export', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-815-1 the entry is absent without Export', async ({ page, signInAs }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await newDetail(page, ids.P1);
    await expect(page.getByTestId('header-export')).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Detail (PDF)' })).toHaveCount(0);
  });

  test('AC-EZD-815-1 with Export, Detail (PDF) exports the open detail on 11x17 after the tick', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await memberWith(['view_projects', 'edit_model', 'export']);
    await signInAs(user.email);
    await newDetail(page, ids.P1);

    // The browser's POST goes to the real route; only the queued job's progress and file link are stubbed.
    const posted = page.waitForResponse(
      (r) => r.url().endsWith(`/api/projects/${ids.P1}/exports`) && r.request().method() === 'POST',
    );
    await page.route('**/api/jobs/*', (route) => fulfil(route, { job: { status: 'done' } }));
    await page.route(`**/api/projects/${ids.P1}/exports?job=*`, (route) =>
      fulfil(route, { files: [{ name: NAME, url: '/e2e-815/detail.pdf' }] }),
    );
    await page.route('**/e2e-815/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF\n' }),
    );

    await page.getByTestId('header-export').click();
    const entry = page.getByRole('menuitem', { name: 'Detail (PDF)' });
    await expect(entry).toBeVisible();
    await entry.click();
    const dialog = page.getByTestId('export-panel');
    await expect(dialog).toBeVisible();
    const pages = dialog.getByTestId('scope-pdf-version');
    await expect(pages.locator('option')).toHaveText(['24x36', '11x17', 'Phone']);
    await pages.selectOption({ label: '11x17' });
    const exportButton = dialog.getByTestId('scope-pdf-download');
    await expect(exportButton).toHaveText('Export');
    await expect(exportButton).toBeDisabled();
    await expect(dialog).toContainText(SENTENCE);
    await dialog.getByTestId('scope-pdf-acknowledge').check();
    const download = page.waitForEvent('download');
    await exportButton.click();
    expect((await download).suggestedFilename()).toBe(NAME);

    const res = await posted;
    expect(res.status()).toBe(202);
    const body = res.request().postDataJSON() as {
      acknowledged: boolean;
      detail: { detailId: string; page: string };
    };
    expect(body.acknowledged).toBe(true);
    expect(body.detail.page).toBe('11x17');
    expect(body.detail.detailId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
