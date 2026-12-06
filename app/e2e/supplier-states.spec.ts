// EZD-922b (AC-EZD-922b-1..5; S12 States Empty, Loading, View-only, Offline; S12 Validation "Tag code must match a
// cabinet code in the library or a typed size"; vault/build/assumptions/EZD-922b.md Settled "View-only", "Offline",
// "Numbers for tests"). Untagged, so desktop 1600 x 1000. Each test makes its own company (never tenant 1); stored
// objects, jobs and companies are removed in afterAll.
// Fixture (as supplier-mismatch.spec.ts): EZD-404's board run, a supplier rendering with the supplier's email, and an
// order report whose line #9 is B24; the B24 tag is linked to the B21 box, so it is an open mismatch.
// Expected values: AC-1 the panel's "No supplier files yet. Upload the supplier's renderings, PDF drawings, DXF and
// order report." (EZD-914) and the canvas's "Upload the supplier files to start."; AC-2 a held import job of the
// report (running, leased for an hour, so no runner takes it) at 40 shows a bar at 40 and "40%", then 70 after the
// job's progress is set to 70 (job_broadcast pushes it), then "Review lines" when it is done; AC-3 Tag, Link, Read
// codes and Update plan off while Compare and selection work, for a member without Add markup and for one whose lock
// is held by someone else, and the server refuses the tag (403); AC-4 offline turns Read codes and Flag off with
// "Needs connection" and Upload off; AC-5 "HD30" and "X1" are refused with "Use a cabinet code or a size like 24 x 30 x
// 12." and write nothing, "24 x 30 x 12" is tagged.
import type { Page } from '@playwright/test';
import sharp from 'sharp';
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
import { boardModel, cabId } from '../src/editor/cabinets/test-utils/board-run';

const tid = (page: Page, id: string) => page.getByTestId(id);
const B21 = cabId(6);
const tenants: string[] = [];

async function seedFile(
  tenant: string,
  project: string,
  appUserId: string,
  kind: 'image' | 'order_report',
  name: string,
): Promise<string> {
  const bytes =
    kind === 'image'
      ? await sharp({ create: { width: 240, height: 240, channels: 3, background: '#d9d4c7' } })
          .png()
          .toBuffer()
      : Buffer.from('%PDF-1.4 2020 order report');
  const [{ id }] = await harnessSql()<{ id: string }[]>`select gen_random_uuid()::text as id`;
  const path = `${tenant}/${project}/${id}`;
  const up = await adminDb()
    .storage.from('sources')
    .upload(path, bytes, { contentType: kind === 'image' ? 'image/png' : 'application/pdf' });
  if (up.error) throw up.error;
  await harnessSql()`
    insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
      size_bytes, uploaded_by, uploaded_at, supplier_name, supplier_contact_email)
    values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, ${kind}, ${path}, ${name},
      ${kind === 'image' ? 'image/png' : 'application/pdf'}, ${bytes.length}, ${appUserId}::uuid, now(), '2020 Design',
      'orders@supplier.example.test')`;
  return id;
}

// A company, its project and one member with `permissions`.
async function company(permissions: Parameters<typeof setPermissions>[2]) {
  const tenant = await createTenant();
  tenants.push(tenant);
  const ids = await seedFixtureS(tenant);
  const project = ids.P1;
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, permissions);
  return { tenant, project, m };
}

// The lock: free at epoch 4 (the screen takes it), or held by `holder`.
async function setLock(tenant: string, project: string, holder: string | null): Promise<void> {
  await harnessSql()`
    insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
    values (${project}::uuid, ${tenant}::uuid, ${holder}::uuid, 4, case when ${holder}::uuid is null then null else now() end)
    on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id, lock_epoch = 4,
      since = excluded.since`;
}

// The board run, a rendering and a report whose B24 line is tagged on the B21 box: one open mismatch.
async function seedMismatch(tenant: string, project: string, appUserId: string): Promise<string> {
  for (const [id, v] of boardModel()) {
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        updated_by, deleted)
      values (${project}::uuid, ${id}::uuid, ${tenant}::uuid, ${v.type}, ${harnessSql().json(v.data as never)},
        ${v.schemaVersion}, 1, ${appUserId}::uuid, false)`;
  }
  const image = await seedFile(tenant, project, appUserId, 'image', 'rendering.png');
  const report = await seedFile(
    tenant,
    project,
    appUserId,
    'order_report',
    '2020_order_report.pdf',
  );
  const [line] = await harnessSql()<{ id: string }[]>`
    insert into public.order_line (tenant_id, project_id, source_file_id, line_no, code, width)
    values (${tenant}::uuid, ${project}::uuid, ${report}::uuid, 9, 'B24', 24)
    returning id`;
  await harnessSql()`
    insert into public.markup (tenant_id, project_id, target, target_id, kind, geometry, author_app_user_id,
      source_file_id, file_view, code, tag_status, linked_object_id, order_line_id)
    values (${tenant}::uuid, ${project}::uuid, 'supplier_image', ${image}::uuid, 'cabinet_tag',
      '{"x": 0.8, "y": 0.6}'::jsonb, ${appUserId}::uuid, ${image}::uuid, 1, 'B24', 'mismatch', ${B21}::uuid,
      ${line!.id}::uuid)`;
  return image;
}

const tagRows = (project: string) =>
  harnessSql()<{ code: string }[]>`
    select code from public.markup where project_id = ${project}::uuid and kind = 'cabinet_tag' order by created_at`;

async function openRendering(page: Page, project: string): Promise<void> {
  await page.goto(`/projects/${project}/supplier`);
  await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
  await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
}

// AC-3: tagging and Update plan are off; Compare and selection still work.
async function expectViewOnly(page: Page, hint: string): Promise<void> {
  await expect(tid(page, 'supplier-tool-tag')).toBeDisabled();
  await expect(tid(page, 'supplier-tool-link')).toBeDisabled();
  await expect(tid(page, 'supplier-tool-read-codes')).toBeDisabled();
  await expect(tid(page, 'supplier-tool-hint')).toHaveText(hint);
  await expect(tid(page, 'supplier-tool-compare')).toBeEnabled();
  await tid(page, 'supplier-tool-compare').click();
  await expect(tid(page, 'supplier-tag').filter({ hasText: 'B24' })).toHaveAttribute(
    'data-selected',
    'true',
  );
  await expect(tid(page, 'supplier-mismatch-row')).toHaveCount(1);
  await expect(tid(page, 'supplier-update-plan')).toBeDisabled();
  // A click on the rendering places nothing.
  const box = await tid(page, 'supplier-rendering-canvas').boundingBox();
  if (box === null) throw new Error('rendering canvas not shown');
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await expect(tid(page, 'supplier-code-input')).toHaveCount(0);
}

test.describe('EZD-922b Supplier markup states', () => {
  test.afterAll(async () => {
    try {
      for (const tenant of tenants) {
        await harnessSql()`delete from public.markup where tenant_id = ${tenant}::uuid`;
        await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
        const rows = await harnessSql()<{ storage_path: string }[]>`
          select storage_path from public.source_file where tenant_id = ${tenant}::uuid`;
        if (rows.length > 0)
          await adminDb()
            .storage.from('sources')
            .remove(rows.map((r) => r.storage_path));
      }
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-922b-1: with no supplier file the prompt shows', async ({ page, signInAs }) => {
    const { project, m } = await company([
      'view_projects',
      'upload_references',
      'see_company_costs',
    ]);
    await signInAs(m.email);
    await page.goto(`/projects/${project}/supplier`);
    await expect(tid(page, 'supplier-files-empty')).toHaveText(
      "No supplier files yet. Upload the supplier's renderings, PDF drawings, DXF and order report.",
    );
    await expect(tid(page, 'supplier-canvas')).toHaveText('Upload the supplier files to start.');
    await expect(tid(page, 'supplier-upload')).toBeEnabled();
  });

  test('AC-EZD-922b-2: reading an order report shows progress', async ({ page, signInAs }) => {
    test.setTimeout(90_000);
    const { tenant, project, m } = await company([
      'view_projects',
      'upload_references',
      'see_company_costs',
      'edit_model',
    ]);
    const report = await seedFile(
      tenant,
      project,
      m.appUserId,
      'order_report',
      '2020_order_report.pdf',
    );
    // The held job: running at 40, leased for an hour, so no runner claims or sweeps it.
    const [job] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, progress, run_id,
        lease_expires_at, started_at)
      values (${tenant}::uuid, ${project}::uuid, 'import', ${harnessSql().json({ sourceFileIds: [report] })},
        'running', 3, 40, gen_random_uuid(), now() + interval '1 hour', now())
      returning id`;
    await signInAs(m.email);
    await page.goto(`/projects/${project}/supplier`);
    await tid(page, 'supplier-file').filter({ hasText: '2020_order_report.pdf' }).click();

    await expect(tid(page, 'supplier-reading-report')).toHaveText('Reading the order report…');
    await expect(tid(page, 'supplier-report-progress')).toHaveAttribute('value', '40');
    await expect(tid(page, 'supplier-report-percent')).toHaveText('40%');

    // The job moves: the bar follows it (job.progress on the project channel).
    await harnessSql()`update public.job set progress = 70 where id = ${job!.id}::uuid`;
    await expect(tid(page, 'supplier-report-progress')).toHaveAttribute('value', '70', {
      timeout: 20_000,
    });
    await expect(tid(page, 'supplier-report-percent')).toHaveText('70%');

    // Done: the lines are confirmed in Import review.
    await harnessSql()`
      update public.job set status = 'done', progress = 100, finished_at = now(), run_id = null, lease_expires_at = null
      where id = ${job!.id}::uuid`;
    await expect(tid(page, 'supplier-report-review')).toHaveAttribute(
      'href',
      `/projects/${project}/import/${job!.id}`,
      { timeout: 20_000 },
    );
    await expect(tid(page, 'supplier-report-progress')).toHaveCount(0);
  });

  test('AC-EZD-922b-3: a view-only user cannot tag', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    // Without Add markup.
    const a = await company([
      'view_projects',
      'see_company_costs',
      'edit_model',
      'flag_to_supplier',
    ]);
    await setLock(a.tenant, a.project, null);
    await seedMismatch(a.tenant, a.project, a.m.appUserId);
    await signInAs(a.m.email);
    await openRendering(page, a.project);
    await expectViewOnly(page, 'View only. Tagging needs the Add markup permission.');
    // Flag needs only Flag to supplier (Settled "View-only").
    await expect(tid(page, 'supplier-flag')).toBeEnabled();
    const image = (
      await harnessSql()<{ id: string }[]>`
        select id::text from public.source_file where project_id = ${a.project}::uuid and kind = 'image'`
    )[0]!.id;
    const refused = await page.request.post(`/api/projects/${a.project}/supplier-tags`, {
      data: { sourceFileId: image, view: 1, x: 0.3, y: 0.3, code: 'B24', lockEpoch: 4 },
    });
    expect(refused.status()).toBe(403);
    expect(await tagRows(a.project)).toEqual([{ code: 'B24' }]);

    // With Add markup, but the lock is held by someone else.
    const b = await company([
      'view_projects',
      'see_company_costs',
      'edit_model',
      'add_markup',
      'flag_to_supplier',
    ]);
    const holder = await createMember({ tenantId: b.tenant, scope: 'all' });
    await setPermissions(b.tenant, holder.membershipId, ['view_projects', 'edit_model']);
    await setLock(b.tenant, b.project, holder.appUserId);
    await seedMismatch(b.tenant, b.project, b.m.appUserId);
    await signInAs(b.m.email);
    await openRendering(page, b.project);
    await expectViewOnly(
      page,
      'Someone else is editing this project now, so Tag and Link are off.',
    );
    await expect(tid(page, 'supplier-flag')).toBeEnabled();
    expect(await tagRows(b.project)).toEqual([{ code: 'B24' }]);
  });

  test('AC-EZD-922b-4: offline disables Read codes and Flag', async ({
    page,
    context,
    signInAs,
  }) => {
    test.setTimeout(90_000);
    const { tenant, project, m } = await company([
      'view_projects',
      'upload_references',
      'see_company_costs',
      'edit_model',
      'add_markup',
      'flag_to_supplier',
    ]);
    await setLock(tenant, project, null);
    await seedMismatch(tenant, project, m.appUserId);
    await signInAs(m.email);
    await openRendering(page, project);
    await tid(page, 'supplier-tool-compare').click();
    await expect(tid(page, 'supplier-tool-read-codes')).toBeEnabled();
    await expect(tid(page, 'supplier-flag')).toBeEnabled();
    await expect(tid(page, 'supplier-upload')).toBeEnabled();

    await context.setOffline(true);
    await expect(tid(page, 'supplier-tool-read-codes')).toBeDisabled();
    await expect(tid(page, 'supplier-read-codes-offline')).toHaveText('Needs connection');
    await expect(tid(page, 'supplier-flag')).toBeDisabled();
    await expect(tid(page, 'supplier-flag-note')).toHaveText('Needs connection');
    await expect(tid(page, 'supplier-upload')).toBeDisabled();

    await context.setOffline(false);
    await expect(tid(page, 'supplier-tool-read-codes')).toBeEnabled();
    await expect(tid(page, 'supplier-flag')).toBeEnabled();
    await expect(tid(page, 'supplier-flag-note')).toHaveCount(0);
  });

  test('AC-EZD-922b-5: an invalid tag code is refused', async ({ page, signInAs }) => {
    test.setTimeout(90_000);
    const { tenant, project, m } = await company([
      'view_projects',
      'see_company_costs',
      'edit_model',
      'add_markup',
    ]);
    await setLock(tenant, project, null);
    await seedFile(tenant, project, m.appUserId, 'image', 'rendering.png');
    await signInAs(m.email);
    await openRendering(page, project);
    await tid(page, 'supplier-tool-tag').click();
    const box = await tid(page, 'supplier-rendering-canvas').boundingBox();
    if (box === null) throw new Error('rendering canvas not shown');
    const tagAt = async (code: string) => {
      await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
      await tid(page, 'supplier-code-input').fill(code);
      await tid(page, 'supplier-code-input').press('Enter');
    };

    for (const code of ['HD30', 'X1']) {
      await tagAt(code);
      await expect(tid(page, 'supplier-code-error')).toHaveText(
        'Use a cabinet code or a size like 24 x 30 x 12.',
      );
      await tid(page, 'supplier-code-input').press('Escape');
      expect(await tagRows(project)).toEqual([]);
    }
    await tagAt('24 x 30 x 12');
    await expect(tid(page, 'supplier-tag')).toHaveCount(1);
    await expect.poll(() => tagRows(project)).toEqual([{ code: '24 x 30 x 12' }]);
  });
});
