// EZD-3152 (AC-EZD-3152-1, -2, -3; decision "Spec Q3. Layout import": "a review step where the user confirms or
// corrects before it becomes the model"). Untagged, so desktop 1600 x 1000. Each test makes its own company (never
// tenant 1); the layout import is written directly (job and import_session rows, as import-finish.spec.ts does).
// Items: the conflicting rectangle of EZD-3151 (opposite sides written 10' and 9'), with its 8' side written and a
// door on the top wall; and a rectangle with only its 10' top written, whose sides are estimated. Expected lengths
// come from the written dimensions (10' is 120 in., 8' is 96 in.).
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

const rectangle = (written: Record<string, [string, number]>): SketchLayout => ({
  corners: [
    { id: 'a', x: 40, y: 40 },
    { id: 'b', x: 440, y: 40 },
    { id: 'c', x: 440, y: 360 },
    { id: 'd', x: 40, y: 360 },
  ],
  walls: [
    { id: 'top', from: 'a', to: 'b' },
    { id: 'right', from: 'b', to: 'c' },
    { id: 'bottom', from: 'c', to: 'd' },
    { id: 'left', from: 'd', to: 'a' },
  ],
  openings: [{ kind: 'door', wall: 'top', at: 0.5, widthText: null, widthIn: null }],
  dimensions: Object.entries(written).map(([wall, [text, inches]]) => ({
    text,
    inches,
    measures: { wall },
  })),
});

const tenants: string[] = [];

async function layoutImport(tenant: string, project: string, by: string, read: SketchLayout) {
  const fileId = randomUUID();
  const file = await adminDb()
    .from('source_file')
    .insert({
      id: fileId,
      tenant_id: tenant,
      project_id: project,
      kind: 'plan_image',
      storage_path: `${tenant}/${project}/${fileId}`,
      original_name: 'kitchen-sketch.png',
      content_type: 'image/png',
      size_bytes: 10,
      uploaded_at: new Date().toISOString(),
    });
  if (file.error) throw file.error;
  const job = await adminDb()
    .from('job')
    .insert({
      tenant_id: tenant,
      project_id: project,
      kind: 'import',
      payload: { sourceFileIds: [fileId] },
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
    items: layoutItems(read) as never,
    summary: { walls: 4, openings: 1, rooms: 0 },
  });
  if (s.error) throw s.error;
  return jobId;
}

async function setup() {
  const tenant = await createTenant();
  tenants.push(tenant);
  const [project] = await createProjects(tenant, 1);
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model']);
  return { tenant, project: project!, m };
}

const modelTypes = async (project: string): Promise<string[]> => {
  const rows = await harnessSql()<{ type: string }[]>`
    select type from public.model_object where project_id = ${project}::uuid and not deleted order by type`;
  return rows.map((r) => r.type);
};

const wallRow = (page: Page, wall: string) =>
  page.locator(`[data-testid="layout-wall"][data-wall="${wall}"]`);

const saved = (page: Page, jobId: string) =>
  page.waitForResponse(
    (r) => r.url().endsWith(`/imports/${jobId}`) && r.request().method() === 'PATCH',
    { timeout: 30_000 },
  );

test.describe('EZD-3152 Review the detected layout', () => {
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

  test("AC-EZD-3152-1, -2, -3: the conflict blocks Confirm; a refused value changes nothing; 10' solves it; a reload keeps it; Cancel imports nothing", async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    const { tenant, project, m } = await setup();
    const jobId = await layoutImport(
      tenant,
      project,
      m.appUserId,
      rectangle({ top: ["10'", 120], right: ["8'", 96], bottom: ["9'", 108] }),
    );
    await signInAs(m.email);
    await page.goto(`/projects/${project}/import/${jobId}`);
    await expect(tid(page, 'layout-review')).toBeVisible({ timeout: 60_000 });

    // AC-1: the conflict is listed and Confirm is disabled.
    const confirm = tid(page, 'import-review-finish');
    await expect(confirm).toHaveText('Confirm');
    await expect(confirm).toBeDisabled();
    await expect(tid(page, 'layout-unresolved-item')).toHaveText([
      "Written lengths do not close: Wall 1 (10'), Wall 3 (9')",
    ]);
    // AC-2: each wall shows its length and its source.
    await expect(page.getByTestId('layout-wall-length')).toHaveText([
      `10' 0"`,
      `8' 0"`,
      `9' 0"`,
      `8' 0"`,
    ]);
    await expect(page.getByTestId('layout-wall-source')).toHaveText([
      'Written',
      'Written',
      'Written',
      'Computed',
    ]);

    // AC-2: a value that is not feet and inches is refused with a message, and nothing changes.
    const w3 = wallRow(page, 'w3');
    await w3.getByTestId('layout-length-input').fill('ten feet');
    await w3.getByTestId('layout-set-length').click();
    await expect(w3.getByTestId('layout-refused')).toHaveText(`Use 12'6", 12' 6 1/2", 150" or 12.5'`);
    await expect(w3.getByTestId('layout-wall-length')).toHaveText(`9' 0"`);
    await expect(confirm).toBeDisabled();

    // AC-1: typing 10' on the wall written 9' solves the layout again, empties the list and enables Confirm.
    const patch = saved(page, jobId);
    await w3.getByTestId('layout-length-input').fill("10'");
    await w3.getByTestId('layout-length-input').press('Enter');
    await expect(w3.getByTestId('layout-wall-length')).toHaveText(`10' 0"`);
    await expect(w3).toHaveAttribute('data-source', 'written');
    await expect(w3.getByTestId('layout-refused')).toHaveCount(0);
    await expect(tid(page, 'layout-unresolved-item')).toHaveCount(0);
    await expect(tid(page, 'layout-unresolved-none')).toHaveText('Nothing to resolve');
    await expect(confirm).toBeEnabled();
    // The door becomes a cased opening.
    await tid(page, 'layout-opening-kind').selectOption('cased_opening');
    expect((await patch).status()).toBe(200);
    await expect
      .poll(
        async () =>
          (await harnessSql()<{ item_id: string }[]>`
            select item_id from public.import_review_item where job_id = ${jobId}::uuid order by item_id`).map(
            (r) => r.item_id,
          ),
        { timeout: 30_000 },
      )
      .toEqual(['o1', 'w3']);

    // AC-3: reloading mid-review shows the same corrections.
    await page.reload();
    await expect(tid(page, 'layout-review')).toBeVisible({ timeout: 60_000 });
    await expect(wallRow(page, 'w3').getByTestId('layout-wall-length')).toHaveText(`10' 0"`);
    await expect(wallRow(page, 'w3')).toHaveAttribute('data-source', 'written');
    await expect(tid(page, 'layout-opening')).toHaveAttribute('data-kind', 'cased_opening');
    await expect(tid(page, 'layout-unresolved-item')).toHaveCount(0);
    await expect(tid(page, 'import-review-finish')).toBeEnabled();

    // AC-3: Cancel discards the session and leaves the model with no new object.
    const before = await modelTypes(project);
    await tid(page, 'import-review-cancel').click();
    const dialog = page.locator('[data-confirm]');
    await expect(dialog).toContainText('Cancel this import?');
    await dialog.getByRole('button', { name: 'Cancel import' }).click();
    await page.waitForURL(new RegExp(`/projects/${project}$`), { timeout: 60_000 });
    expect(await modelTypes(project)).toEqual(before);
    const sessions = await harnessSql()<{ status: string }[]>`
      select status from public.import_session where job_id = ${jobId}::uuid`;
    expect(sessions.map((s) => s.status)).toEqual(['cancelled']);
  });

  test('AC-EZD-3152-2: typing a length on an estimated wall marks it written; a deleted wall can be restored', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { tenant, project, m } = await setup();
    const jobId = await layoutImport(tenant, project, m.appUserId, rectangle({ top: ["10'", 120] }));
    await signInAs(m.email);
    await page.goto(`/projects/${project}/import/${jobId}`);
    await expect(tid(page, 'layout-review')).toBeVisible({ timeout: 60_000 });

    await expect(wallRow(page, 'w2')).toHaveAttribute('data-source', 'estimated');
    await expect(tid(page, 'layout-unresolved-item')).toHaveText([
      'Wall 2 needs a length',
      'Wall 4 needs a length',
    ]);
    await expect(tid(page, 'import-review-finish')).toBeDisabled();

    await wallRow(page, 'w2').getByTestId('layout-length-input').fill("8'");
    await wallRow(page, 'w2').getByTestId('layout-set-length').click();
    await expect(wallRow(page, 'w2')).toHaveAttribute('data-source', 'written');
    await expect(wallRow(page, 'w2').getByTestId('layout-wall-length')).toHaveText(`8' 0"`);
    await expect(wallRow(page, 'w4')).toHaveAttribute('data-source', 'computed');
    await expect(tid(page, 'layout-unresolved-item')).toHaveCount(0);
    await expect(tid(page, 'import-review-finish')).toBeEnabled();

    // Deleting a wall opens the room again; Restore brings it back.
    await wallRow(page, 'w4').getByTestId('layout-wall-delete').click();
    await expect(wallRow(page, 'w4')).toHaveAttribute('data-source', 'deleted');
    await expect(page.getByTestId('layout-canvas-wall')).toHaveCount(3);
    await wallRow(page, 'w4').getByTestId('layout-wall-restore').click();
    await expect(wallRow(page, 'w4')).toHaveAttribute('data-source', 'computed');
    await expect(page.getByTestId('layout-canvas-wall')).toHaveCount(4);
    expect(await modelTypes(project)).toEqual(['floor']);
  });
});
