// EZD-921 (AC-EZD-921-1 "never "Rev C""; S11 Decisions 9 "Architect versions are labeled "Arch rev" plus the
// architect's letter (reference_drawing.rev_label) so they never read like permit "Rev N""; R31 "The architect's
// revision letter is typed at upload, prefilled with the next letter"; vault/build/assumptions/EZD-921.md Settled
// "Where the letter is typed", "One label", "AC-EZD-921-1 is pointer only" proposed AC-2 and AC-3). Untagged, so
// desktop 1600 x 1000. The test makes its own company (never tenant 1); its jobs, stored objects and company are
// removed in afterAll.
// - AC-2: a new project from the fixture architect DXF; the conversion dialog's Architect revision starts at "A"; the
//   user types "c" and keeps the drawing as reference only. The reference is stored with rev_label "C" and the Files
//   tab row reads "architect-plan.dxf · Arch rev C · {received date}".
// - AC-3: no DOM text in reference mode (Layers tab, Files tab, status bar) matches "Rev {X}" without "Arch " before
//   it. DOM text only: "REV C" drawn inside the DXF is drawing content, not app wording.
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
// A permit-style revision ("Rev C", "REV 2") not led by "Arch ". Case-sensitive on "Rev": app wording only.
const BARE_REV = /(?<!Arch )\bRev [A-Z0-9]{1,3}\b/;

test.describe('EZD-921 Architect revision labels', () => {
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

  test('a DXF typed C is stored as rev_label C and reads "Arch rev C", never "Rev C" (AC-EZD-921-1 pointer; proposed AC-2, AC-3)', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
    ]);
    await signInAs(m.email);
    await page.goto('/');

    await tid(page, 'projects-new').click();
    await tid(page, 'projects-new-file').click();
    await tid(page, 'new-project-type').selectOption({ label: 'Kitchen' });
    await tid(page, 'new-project-address').fill('21 Revision Rd');
    await tid(page, 'new-project-next').click();
    await tid(page, 'upload-input').setInputFiles([ARCH]);
    await tid(page, 'upload-file-tag').selectOption('dxf');
    await expect(tid(page, 'upload-file')).toHaveAttribute('data-kind', 'dxf');
    await tid(page, 'new-project-create').click();

    const dialog = tid(page, 'dxf-conversion');
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog).toContainText('Architect revision');
    const rev = tid(page, 'dxf-rev-label');
    await expect(rev).toHaveValue('A');
    // Blank is refused: Continue is off and the field is marked invalid. Other characters never enter the field.
    await rev.fill('');
    await expect(tid(page, 'dxf-conversion-continue')).toBeDisabled();
    await expect(rev).toHaveAttribute('aria-invalid', 'true');
    await rev.fill('c-');
    await expect(rev).toHaveValue('C');
    await expect(rev).toHaveAttribute('aria-invalid', 'false');
    await rev.fill('c');
    await expect(rev).toHaveValue('C');
    await tid(page, 'dxf-conversion-none').check();
    expect(await dialog.innerText()).not.toMatch(BARE_REV);
    await tid(page, 'dxf-conversion-continue').click();

    // AC-2: the reference is stored with the typed letter.
    await expect
      .poll(
        async () => {
          const rows = await harnessSql()<{ status: string; rev_label: string | null }[]>`
            select status, rev_label from public.reference_drawing where tenant_id = ${tenant}::uuid`;
          return rows.map((r) => `${r.status}:${r.rev_label}`);
        },
        { timeout: 120_000 },
      )
      .toEqual(['ready:C']);
    const [project] = await harnessSql()<{ project_id: string }[]>`
      select project_id from public.reference_drawing where tenant_id = ${tenant}::uuid`;

    // Reference mode as a View projects member (as reference-plan.spec.ts): the rail then shows the Reference button
    // itself rather than in its overflow menu.
    await setPermissions(tenant, m.membershipId, ['view_projects']);
    await page.goto(`/projects/${project.project_id}`);
    await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
      timeout: 30_000,
    });
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    const button = page.locator('[data-rail-tool="reference"]');
    await button.click();
    await expect(tid(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
    await expect(tid(page, 'reference-layers')).toBeVisible();
    expect(await page.locator('body').innerText()).not.toMatch(BARE_REV);

    await tid(page, 'reference-tab-files').click();
    await expect(tid(page, 'reference-file-row')).toHaveText(
      /^architect-plan\.dxf · Arch rev C · [A-Z][a-z]{2} \d{1,2}, \d{4}$/,
    );
    // AC-3: nothing the app writes reads like a permit revision.
    const body = await page.locator('body').innerText();
    expect(body).toContain('Arch rev C');
    expect(body).not.toMatch(BARE_REV);
  });
});
