// EZD-2099 (AC-EZD-2099-3; S12 States "Loading: progress bar ... while reading the order report"): the steps of
// supplier-states.spec.ts AC-EZD-922b-2 "reading an order report shows progress", which is left unchanged, with the
// page's CPU slowed 4x (CDP Emulation.setCPUThrottlingRate), to stand in for a loaded lane. The ten runs in a row
// are this test and that one with `--repeat-each 10`. Untagged, so desktop. The test makes its own company (never
// tenant 1); its job, stored file and company are removed in afterAll.
// Expected values (as AC-EZD-922b-2): a held import job of the report (running, leased for an hour, so no runner
// takes it) at 40 shows a bar at 40 and "40%", then 70 after the job's progress is set to 70, then "Review lines"
// when it is done.
import type { Page } from '@playwright/test';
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

const tid = (page: Page, id: string) => page.getByTestId(id);
const tenants: string[] = [];

test.describe('EZD-2099 order report progress on a slow page', () => {
  test.afterAll(async () => {
    try {
      for (const tenant of tenants) {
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

  test('AC-EZD-2099-3 with the CPU slowed 4x, reading an order report shows progress', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

    const tenant = await createTenant();
    tenants.push(tenant);
    const project = (await seedFixtureS(tenant)).P1;
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'upload_references',
      'see_company_costs',
      'edit_model',
    ]);
    const [{ id: report }] = await harnessSql()<
      { id: string }[]
    >`select gen_random_uuid()::text as id`;
    const storagePath = `${tenant}/${project}/${report}`;
    const bytes = Buffer.from('%PDF-1.4 2020 order report');
    const up = await adminDb()
      .storage.from('sources')
      .upload(storagePath, bytes, { contentType: 'application/pdf' });
    if (up.error) throw up.error;
    await harnessSql()`
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes, uploaded_by, uploaded_at, supplier_name, supplier_contact_email)
      values (${report}::uuid, ${tenant}::uuid, ${project}::uuid, 'order_report', ${storagePath},
        '2020_order_report.pdf', 'application/pdf', ${bytes.length}, ${m.appUserId}::uuid, now(), '2020 Design',
        'orders@supplier.example.test')`;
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

    // The job moves: the bar follows it (a job.progress message, or the read made when the channel joins).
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
});
