// EZD-919 (AC-EZD-919-1 "Update plan to match swaps the box and refreshes the fit chip"; S12 Controls Comparison table,
// Mismatch row, Update plan to match; vault/build/assumptions/EZD-919.md Settled "Update plan to match", "Numbers for
// tests" (b)). Untagged, so desktop 1600 x 1000. The test makes its own company (never tenant 1); its stored objects
// and company are removed in afterAll.
// Fixture: EZD-404's board run (test-utils/board-run.ts: F3 (1/2" scribe) + B15 + DW24 + SB36 + B18 + B21 = 117" on the
// 117 1/2" back wall), a supplier rendering, and an order report whose line #9 is B24 (24"). The B24 tag is linked to
// the B21 box with line #9. Expected (Settled (b)): before, the fit chip reads "Run 117" fits wall 117 1/2" · 1/2"
// scribe" and the code row differs (B24 vs B21); after Update plan to match the B21 box is B24 and the chip turns amber:
// "Run 120" is 2 1/2" over wall 117 1/2"" (EZD-407 wording).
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

test.describe('EZD-919 Compare and resolve mismatches', () => {
  let tenant = '';

  test.afterAll(async () => {
    try {
      if (tenant) {
        await harnessSql()`delete from public.markup where tenant_id = ${tenant}::uuid`;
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

  test('AC-EZD-919-1: Update plan to match swaps the box and refreshes the fit chip', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const project = ids.P1;
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'upload_references',
      'see_company_costs',
      'add_markup',
      'edit_model',
      'flag_to_supplier',
    ]);
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch)
      values (${project}::uuid, ${tenant}::uuid, null, 4)
      on conflict (project_id) do update set holder_app_user_id = null, lock_epoch = 4`;
    for (const [id, v] of boardModel()) {
      await harnessSql()`
        insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
          updated_by, deleted)
        values (${project}::uuid, ${id}::uuid, ${tenant}::uuid, ${v.type}, ${harnessSql().json(v.data as never)},
          ${v.schemaVersion}, 1, ${m.appUserId}::uuid, false)`;
    }
    const image = await seedFile(tenant, project, m.appUserId, 'image', 'rendering.png');
    const report = await seedFile(tenant, project, m.appUserId, 'order_report', '2020_order_report.pdf');
    const [line] = await harnessSql()<{ id: string }[]>`
      insert into public.order_line (tenant_id, project_id, source_file_id, line_no, code, width)
      values (${tenant}::uuid, ${project}::uuid, ${report}::uuid, 9, 'B24', 24)
      returning id`;
    await harnessSql()`
      insert into public.markup (tenant_id, project_id, target, target_id, kind, geometry, author_app_user_id,
        source_file_id, file_view, code, tag_status, linked_object_id, order_line_id)
      values (${tenant}::uuid, ${project}::uuid, 'supplier_image', ${image}::uuid, 'cabinet_tag',
        '{"x": 0.8, "y": 0.6}'::jsonb, ${m.appUserId}::uuid, ${image}::uuid, 1, 'B24', 'mismatch', ${B21}::uuid,
        ${line!.id}::uuid)`;
    await signInAs(m.email);

    await page.goto(`/projects/${project}/supplier`);
    await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
    await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
    await expect(tid(page, 'supplier-mismatch-row')).toHaveCount(1);
    await expect(tid(page, 'supplier-tool-compare')).toBeEnabled();
    // S12 "Mismatch callout on plan" (board form) at the B21 box.
    await expect(tid(page, 'supplier-plan-callout')).toHaveCount(1);
    await expect(tid(page, 'supplier-plan-callout')).toHaveText('2020: B24plan: B21');
    await tid(page, 'supplier-tool-compare').click();

    await expect(tid(page, 'supplier-compare-code')).toHaveAttribute('data-ok', 'false');
    await expect(tid(page, 'supplier-compare-width')).toHaveAttribute('data-ok', 'false');
    await expect(tid(page, 'supplier-info-note')).toHaveText('Wall measured 117 1/2". The plan run has a 1/2" scribe.');
    const chip = tid(page, 'supplier-fit-chip');
    await expect(chip).toHaveAttribute('data-fit', 'fits');
    await expect(chip).toHaveText('Run 117" fits wall 117 1/2" · 1/2" scribe');

    await expect(tid(page, 'supplier-update-plan')).toBeEnabled();
    await tid(page, 'supplier-update-plan').click();

    await expect(chip).toHaveAttribute('data-fit', 'mismatch');
    await expect(chip).toHaveText('Run 120" is 2 1/2" over wall 117 1/2"');
    await expect(tid(page, 'supplier-inspector-status')).toHaveAttribute('data-status', 'linked');
    await expect(tid(page, 'supplier-mismatch-row')).toHaveCount(0);
    await expect(tid(page, 'supplier-plan-callout')).toHaveCount(0);
    await expect(tid(page, 'supplier-info-note')).toHaveCount(0);
    const [box] = await harnessSql()<{ code: string; width: number }[]>`
      select data -> 'attributes' ->> 'code' as code, (data -> 'attributes' ->> 'width')::numeric::float8 as width
      from public.model_object where project_id = ${project}::uuid and object_id = ${B21}::uuid`;
    expect(box).toEqual({ code: 'B24', width: 24 });
  });
});
