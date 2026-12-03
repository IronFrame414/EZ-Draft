// EZD-908 (AC-EZD-908-1 "A second upload becomes Arch rev C of the same reference"; S11 Upload new version; S11
// Decisions 1 "Keep Arch rev B stores the new version but leaves Arch rev B current"; vault/build/assumptions/EZD-908.md
// Settled "AC test": "Upload the fixture DXF as B, then upload again through "Upload new version" with the prefilled
// letter C. The result has one reference_id with two rows, version 2 reading "Arch rev C", B still current, and one
// open reference_revision item"). Untagged, so desktop 1600 x 1000. The test makes its own company (never tenant 1);
// its jobs, stored objects and company are removed in afterAll.
// Also: the Files tab lists the versions newest first with "Current" on B and "New rev" on C, the From line, and after
// a reload the plan still draws B (the current version), not the newer C.
// No import.meta or __dirname (L-017).
import type { Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';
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

const tid = (page: Page, id: string) => page.getByTestId(id);

function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

const ARCH = path.join(repoRoot(), 'fixtures/synthetic/architect-plan.dxf');
const DAY = /[A-Z][a-z]{2} \d{1,2}/;

test.describe('EZD-908 Reference versions', () => {
  let tenant = '';

  test.afterAll(async () => {
    try {
      if (tenant) {
        const outs = await harnessSql()<{ manifest_path: string | null }[]>`
          select manifest_path from public.reference_drawing where tenant_id = ${tenant}::uuid`;
        for (const o of outs) {
          if (!o.manifest_path) continue;
          const dir = o.manifest_path.slice(0, o.manifest_path.lastIndexOf('/'));
          const { data } = await adminDb().storage.from('jobs').list(dir, { limit: 1000 });
          const names = (data ?? []).map((f) => `${dir}/${f.name}`);
          if (names.length > 0) await adminDb().storage.from('jobs').remove(names);
        }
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

  test('a second upload becomes Arch rev C of the same reference, B stays current (AC-EZD-908-1)', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(300_000);
    tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
      'upload_references',
    ]);
    await signInAs(m.email);
    await page.goto('/');

    // The first upload, typed B, kept as reference only.
    await tid(page, 'projects-new').click();
    await tid(page, 'projects-new-file').click();
    await tid(page, 'new-project-type').selectOption({ label: 'Kitchen' });
    await tid(page, 'new-project-address').fill('8 Version Way');
    await tid(page, 'new-project-next').click();
    await tid(page, 'upload-input').setInputFiles([ARCH]);
    await tid(page, 'upload-file-tag').selectOption('dxf');
    await tid(page, 'new-project-create').click();
    await expect(tid(page, 'dxf-conversion')).toBeVisible({ timeout: 60_000 });
    await tid(page, 'dxf-rev-label').fill('B');
    await tid(page, 'dxf-conversion-none').check();
    await tid(page, 'dxf-conversion-continue').click();

    await expect
      .poll(
        async () => {
          const rows = await harnessSql()<{ status: string; rev_label: string | null }[]>`
            select status, rev_label from public.reference_drawing where tenant_id = ${tenant}::uuid`;
          return rows.map((r) => `${r.status}:${r.rev_label}`);
        },
        { timeout: 120_000 },
      )
      .toEqual(['ready:B']);
    const [first] = await harnessSql()<{ id: string; project_id: string }[]>`
      select id, project_id from public.reference_drawing where tenant_id = ${tenant}::uuid`;
    const projectId = first!.project_id;

    const openFiles = async () => {
      await page.goto(`/projects/${projectId}`);
      await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
        timeout: 30_000,
      });
      await expect(
        page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
      ).toBeAttached({ timeout: 60_000 });
      // With Edit model the rail is full, so Reference may sit in the rail's more-tools flyout.
      const reference = page.locator('[data-rail-tool="reference"]');
      if (!(await reference.isVisible()))
        await page.locator('[data-rail-tool="more-tools"]').click();
      await reference.click();
      await expect(tid(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
      await tid(page, 'reference-tab-files').click();
    };
    await openFiles();

    const rows = tid(page, 'reference-version-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute('data-current', 'true');
    await expect(rows.first().getByTestId('reference-version-label')).toHaveText(
      new RegExp(`^Arch rev B · ${DAY.source}$`),
    );
    await expect(rows.first().getByTestId('reference-version-current')).toHaveText('Current');
    await expect(rows.first().getByTestId('reference-version-received')).toHaveText(
      /^Received today \d{1,2}:\d{2} [AP]M$/,
    );

    // Upload new version: the dialog starts at the next letter, C.
    await tid(page, 'reference-upload-input').setInputFiles([ARCH]);
    const dialog = tid(page, 'reference-upload-dialog');
    await expect(dialog).toBeVisible();
    await expect(tid(page, 'reference-upload-file')).toHaveText('architect-plan.dxf');
    await expect(tid(page, 'reference-upload-rev')).toHaveValue('C');
    await expect(tid(page, 'reference-upload-from')).toHaveValue('');
    await tid(page, 'reference-upload-from').fill('Smith Architects');
    await tid(page, 'reference-upload-go').click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });

    // AC-EZD-908-1: one reference with two rows; version 2 is C and not current; B stays current; one open item.
    await expect
      .poll(
        async () => {
          const r = await harnessSql()<
            {
              reference_id: string;
              version_no: number;
              rev_label: string | null;
              is_current: boolean;
              status: string;
            }[]
          >`select reference_id, version_no, rev_label, is_current, status from public.reference_drawing
              where tenant_id = ${tenant}::uuid order by version_no`;
          return r.map((x) => [x.reference_id, x.version_no, x.rev_label, x.is_current, x.status]);
        },
        { timeout: 120_000 },
      )
      .toEqual([
        [first!.id, 1, 'B', true, 'ready'],
        [first!.id, 2, 'C', false, 'ready'],
      ]);
    const items = await harnessSql()<{ source: string }[]>`
      select source from public.review_item where project_id = ${projectId}::uuid and resolved_at is null`;
    expect(items).toEqual([{ source: 'reference_revision' }]);

    // The Files tab reads the list again when the conversion ends: C on top with "New rev", B current.
    await expect(rows).toHaveCount(2, { timeout: 60_000 });
    await expect(rows.nth(0)).toHaveAttribute('data-version', '2');
    await expect(rows.nth(0).getByTestId('reference-version-label')).toHaveText(
      new RegExp(`^Arch rev C · ${DAY.source}$`),
    );
    await expect(rows.nth(0).getByTestId('reference-new-rev')).toHaveText('New rev');
    await expect(rows.nth(0).getByTestId('reference-version-received')).toHaveText(
      /^From Smith Architects · received today \d{1,2}:\d{2} [AP]M$/,
    );
    await expect(rows.nth(1)).toHaveAttribute('data-current', 'true');
    await expect(rows.nth(1).getByTestId('reference-version-label')).toHaveText(/^Arch rev B · /);

    // After a reload the plan still draws B, the current version.
    await openFiles();
    await expect(tid(page, 'reference-file-row')).toHaveText(/ · Arch rev B · /);
    await expect(tid(page, 'review-pill')).toBeVisible();
  });
});
