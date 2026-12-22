// EZD-3154 (AC-EZD-3154-1, -2; spec "Starting a model" item 2). Untagged, so desktop 1600 x 1000. Each test makes its
// own company (never tenant 1); the layout import is written directly as import-layout-review.spec.ts does, with the
// session summary's scale that a Drawn to scale start stores: 2 pixels per inch (0.5 in. per pixel). The rectangle
// is drawn 240 x 192 pixels, so it measures 120 in. (10' 0") by 96 in. (8' 0"); its top wall has 10'-6" (126 in.)
// written, which differs from the measured 10' 0" by more than the 1/2 in. tolerance (Not set).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { layoutItems } from '../src/lib/imports/layout-review';
import type { SketchLayout } from '../src/lib/sketch/sketch-read';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';

const tid = (page: Page, id: string) => page.getByTestId(id);

const READ: SketchLayout = {
  corners: [
    { id: 'a', x: 40, y: 40 },
    { id: 'b', x: 280, y: 40 },
    { id: 'c', x: 280, y: 232 },
    { id: 'd', x: 40, y: 232 },
  ],
  walls: [
    { id: 'top', from: 'a', to: 'b' },
    { id: 'right', from: 'b', to: 'c' },
    { id: 'bottom', from: 'c', to: 'd' },
    { id: 'left', from: 'd', to: 'a' },
  ],
  openings: [],
  dimensions: [{ text: `10'-6"`, inches: 126, measures: { wall: 'top' } }],
};

const tenants: string[] = [];

async function toScaleImport(tenant: string, project: string, by: string) {
  const fileId = randomUUID();
  const file = await adminDb().from('source_file').insert({
    id: fileId,
    tenant_id: tenant,
    project_id: project,
    kind: 'plan_image',
    storage_path: `${tenant}/${project}/${fileId}`,
    original_name: 'scan.png',
    content_type: 'image/png',
    size_bytes: 10,
    uploaded_at: new Date().toISOString(),
    scale_calibration: { page: 1, a: [0, 0], b: [100, 0], lengthIn: 50 },
  });
  if (file.error) throw file.error;
  const job = await adminDb()
    .from('job')
    .insert({
      tenant_id: tenant,
      project_id: project,
      kind: 'import',
      payload: { sourceFileIds: [fileId], toScaleIds: [fileId] },
      status: 'done',
      max_attempts: 3,
      run_after: '2099-01-01T00:00:00Z',
      created_by: by,
      finished_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (job.error) throw job.error;
  const jobId = (job.data as { id: string }).id;
  const s = await adminDb().from('import_session').insert({
    tenant_id: tenant,
    project_id: project,
    source_file_id: fileId,
    job_id: jobId,
    source_kind: 'layout',
    status: 'ready',
    items: layoutItems(READ) as never,
    summary: { walls: 4, openings: 0, rooms: 0, scale: { inchesPerPixel: 0.5 } },
  });
  if (s.error) throw s.error;
  return jobId;
}

const wallRow = (page: Page, wall: string) =>
  page.locator(`[data-testid="layout-wall"][data-wall="${wall}"]`);

test.describe('EZD-3154 Detection on a to-scale scan', () => {
  test.afterAll(async () => {
    try {
      for (const tenant of tenants) {
        await harnessSql()`delete from public.import_session where tenant_id = ${tenant}::uuid`;
        await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
      }
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(`AC-EZD-3154-2: 10'-6" written is listed against 10' 0" measured; Use measured is saved and survives a reload`, async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    const tenant = await createTenant();
    tenants.push(tenant);
    const [project] = await createProjects(tenant, 1);
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model']);
    const jobId = await toScaleImport(tenant, project!, m.appUserId);
    await signInAs(m.email);
    await page.goto(`/projects/${project}/import/${jobId}`);
    await expect(tid(page, 'layout-review')).toBeVisible({ timeout: 60_000 });

    // The written 10'-6" is used; the other walls follow from it and the scale; nothing blocks Confirm.
    await expect(page.getByTestId('layout-wall-length')).toHaveText([`10' 6"`, `8' 0"`, `10' 6"`, `8' 0"`]);
    await expect(wallRow(page, 'w1')).toHaveAttribute('data-source', 'written');
    await expect(wallRow(page, 'w2')).toHaveAttribute('data-source', 'measured');
    await expect(tid(page, 'layout-mismatch-text')).toHaveText([`Wall 1: written 10'-6", measured 10' 0"`]);
    await expect(tid(page, 'layout-unresolved-none')).toBeVisible();
    await expect(tid(page, 'import-review-finish')).toBeEnabled();

    const patch = page.waitForResponse(
      (r) => r.url().endsWith(`/imports/${jobId}`) && r.request().method() === 'PATCH',
      { timeout: 30_000 },
    );
    await tid(page, 'layout-use-measured').click();
    await expect(wallRow(page, 'w1').getByTestId('layout-wall-length')).toHaveText(`10' 0"`);
    await expect(wallRow(page, 'w1')).toHaveAttribute('data-source', 'measured');
    await expect(tid(page, 'layout-mismatch')).toHaveAttribute('data-use', 'measured');
    expect((await patch).status()).toBe(200);
    await expect
      .poll(
        async () =>
          await harnessSql()<{ item_id: string; fix: unknown }[]>`
            select item_id, fix from public.import_review_item where job_id = ${jobId}::uuid`,
        { timeout: 30_000 },
      )
      .toEqual([{ item_id: 'w1', fix: { use: 'measured' } }]);

    await page.reload();
    await expect(tid(page, 'layout-review')).toBeVisible({ timeout: 60_000 });
    await expect(wallRow(page, 'w1').getByTestId('layout-wall-length')).toHaveText(`10' 0"`);
    await expect(tid(page, 'layout-mismatch')).toHaveAttribute('data-use', 'measured');
  });
});
