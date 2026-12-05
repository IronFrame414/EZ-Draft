// EZD-911 (S11 Send markup back toggle "PDF overlay / DXF layer", Export markup "Runs export job; produces file for
// download or send. Requires Export"; S11 States "Permission denied", "Offline"; Q-0209; board S11 inspector footer;
// vault/build/assumptions/EZD-911.md Settled "Flow"). Untagged, so desktop 1600 x 1000. The test makes its own company
// (never tenant 1): one ready reference (Arch rev C, the EZD-901a fixture, a single version) with 2 clouds and 1
// comment. In reference mode a member with Export sees Send markup back in the inspector; the PDF overlay's Export
// markup waits for the responsibility tick, sends { acknowledged, markup: { versionId, format: 'pdf' } } and saves the
// file; the DXF layer needs no tick and sends format 'dxf'; offline the button is off. A member without Export sees no
// Send markup back. The job's start, its reads and the signed link are stubbed in the browser (tests never start a real
// export, CLAUDE.md rule 5; both files' contents are proven on the local stack by
// server/jobs/handlers/markup-export.db.test.ts).
import type { Page, Route } from '@playwright/test';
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
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../test-harness/reference/seed';

const tid = (page: Page, id: string) => page.getByTestId(id);
const JOB = '00000000-0000-4000-8000-000000000911';
const fulfil = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function openReferenceMode(page: Page, project: string) {
  await page.goto(`/projects/${project}`);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', { timeout: 30_000 });
  await expect(page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]')).toBeAttached({
    timeout: 60_000,
  });
  const reference = page.locator('[data-rail-tool="reference"]');
  if (!(await reference.isVisible())) await page.locator('[data-rail-tool="more-tools"]').click();
  await reference.click();
  await expect(tid(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
}

test.describe('EZD-911 Export markup', () => {
  let tenant = '';
  const seeded: SeededReference[] = [];

  test.afterAll(async () => {
    try {
      for (const s of seeded) await removeSeededReference(adminDb(), s);
      if (tenant) await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('Send markup back exports the PDF overlay after the tick and the DXF layer without it', async ({
    page,
    context,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'export']);
    const ref = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1, revLabel: 'C' });
    seeded.push(ref);
    const base = {
      tenant_id: tenant,
      project_id: ids.P1,
      target: 'reference',
      target_id: ref.referenceId,
      author_app_user_id: user.appUserId,
    };
    const { error } = await adminDb()
      .from('markup')
      .insert([
        { ...base, kind: 'cloud', geometry: { a: { x: 10, y: 10 }, b: { x: 40, y: 30 } } },
        { ...base, kind: 'cloud', geometry: { a: { x: 60, y: 10 }, b: { x: 90, y: 30 } } },
        { ...base, kind: 'comment', geometry: { at: { x: 50, y: 50 } }, text: 'Hold 42 aisle', number: 1 },
      ]);
    if (error) throw error;

    const bodies: unknown[] = [];
    await page.route(`**/api/projects/${ids.P1}/exports`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return fulfil(route, { jobId: JOB }, 202);
    });
    await page.route(`**/api/jobs/${JOB}`, (route) => fulfil(route, { job: { id: JOB, status: 'done' } }));
    let fileName = 'architect-plan markup.pdf';
    await page.route(`**/api/projects/${ids.P1}/exports?job=${JOB}`, (route) =>
      fulfil(route, { files: [{ name: fileName, url: '/e2e-911/markup' }] }),
    );
    await page.route('**/e2e-911/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/octet-stream', body: 'markup' }),
    );

    await signInAs(user.email);
    await openReferenceMode(page, ids.P1);

    const send = tid(page, 'send-markup-back');
    await expect(send).toBeVisible({ timeout: 30_000 });
    await expect(tid(page, 'send-markup-pdf')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'send-markup-info')).toHaveText(
      '2 clouds and 1 comment over Arch rev C, red, with a revision legend. DXF exports to layer Z-MARKUP-WP.',
      { timeout: 30_000 },
    );

    // PDF overlay: Export markup waits for the tick (Q-0209).
    const exportButton = tid(page, 'export-markup');
    await expect(exportButton).toBeDisabled();
    await tid(page, 'send-markup-acknowledge').getByRole('checkbox').check();
    await expect(exportButton).toBeEnabled();
    let download = page.waitForEvent('download');
    await exportButton.click();
    expect((await download).suggestedFilename()).toBe('architect-plan markup.pdf');
    expect(bodies).toEqual([{ acknowledged: true, markup: { versionId: ref.referenceId, format: 'pdf' } }]);
    // The tick starts unticked again.
    await expect(tid(page, 'send-markup-acknowledge').getByRole('checkbox')).not.toBeChecked();

    // DXF layer: no tick box.
    fileName = 'architect-plan markup.dxf';
    await tid(page, 'send-markup-dxf').click();
    await expect(send).toHaveAttribute('data-format', 'dxf');
    await expect(tid(page, 'send-markup-acknowledge')).toHaveCount(0);
    await expect(exportButton).toBeEnabled();
    download = page.waitForEvent('download');
    await exportButton.click();
    expect((await download).suggestedFilename()).toBe('architect-plan markup.dxf');
    expect(bodies.at(-1)).toEqual({ markup: { versionId: ref.referenceId, format: 'dxf' } });

    // Offline: export needs the network.
    await context.setOffline(true);
    await expect(exportButton).toBeDisabled();
    await context.setOffline(false);
    await expect(exportButton).toBeEnabled();
  });

  test('a member without Export sees no Send markup back', async ({ page, signInAs }) => {
    test.setTimeout(180_000);
    const t = await createTenant();
    const ids = await seedFixtureS(t);
    const user = await createMember({ tenantId: t, scope: 'all', listed: [] });
    await setPermissions(t, user.membershipId, ['view_projects']);
    const ref = await seedReadyReference(adminDb(), { tenantId: t, projectId: ids.P1, revLabel: 'C' });
    seeded.push(ref);
    await signInAs(user.email);
    await openReferenceMode(page, ids.P1);
    await expect(tid(page, 'reference-panel')).toBeVisible();
    await expect(tid(page, 'send-markup-back')).toHaveCount(0);
  });
});
