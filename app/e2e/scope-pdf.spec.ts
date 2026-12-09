// EZD-735 (AC-EZD-735-1 "Downloading a Scope PDF for a revision gives one PDF with the scope text and both drawings";
// assumptions EZD-735 Settled "A 'Scope PDF' entry in the Export menu (EZD-721), needing Export permission: a small
// dialog with a Version select and Download"; "file name '{address} Scope {version}.pdf'"). Desktop 1600 x 1000,
// untagged. Its own company: a project with one issued revision (Rev 0, written as the issue writes it) and a member who
// may export. Export, Scope PDF opens the dialog; its Version select, read from the real route, lists Working copy then
// Rev 0; picking Rev 0 and Download sends { scope: { versionId } } and saves the one file. The job's start, its reads
// and the signed link are stubbed in the browser (tests never start a real export, CLAUDE.md rule 5; the PDF's scope
// text and both drawings are proven on the local stack by server/jobs/handlers/scope-pdf.db.test.ts).
// EZD-737 (AC-EZD-737-1 "Choosing an approved render puts it in the Scope PDF"; assumptions EZD-737 Settled "Which
// renders can be picked"; EZD-1111 wording "Before image", "After image", "Drawing"): the dialog's After image select,
// read from the real route, lists Drawing then the project's approved render (not the one still in review); picking it
// sends its id with the export. The PDF holding the render is proven by server/jobs/pdf-export/scope-renders.db.test.ts.
import type { Locator, Page, Route } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { harnessSql, signIn } from '../test-harness/rls/fixtures';

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const JOB = '00000000-0000-4000-8000-000000000735';
const NAME = '336 Golfview Rd Scope Rev 0.pdf';

const fulfil = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.describe('EZD-735 Scope PDF', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-735 AC-1 Export, Scope PDF, Rev 0, Download saves the Scope PDF of the revision', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'create_projects', 'edit_model', 'export']);
    const s = await signIn(member.email);
    const made = await s.serverDb.rpc('create_project', {
      p_name: 'Scope PDF e2e',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: 'Open the kitchen to the dining room.' as never,
    });
    if (made.error) throw new Error(made.error.message);
    const project = (made.data as { project_id: string }[])[0]!.project_id;
    const rev0 = randomUUID();
    const sql = harnessSql();
    await sql`
      insert into public.model_version (id, project_id, tenant_id, model_json, schema_version, label, is_snapshot, cause)
      values (${rev0}::uuid, ${project}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1, 'Rev 0', true, 'issue')`;
    await sql`
      insert into public.permit_revision (tenant_id, project_id, rev_no, model_version_id)
      values (${tenant}::uuid, ${project}::uuid, 0, ${rev0}::uuid)`;

    const bodies: unknown[] = [];
    await page.route(`**/api/projects/${project}/exports`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return fulfil(route, { jobId: JOB }, 202);
    });
    await page.route(`**/api/jobs/${JOB}`, (route) => fulfil(route, { job: { id: JOB, status: 'done' } }));
    await page.route(`**/api/projects/${project}/exports?job=${JOB}`, (route) =>
      fulfil(route, { files: [{ name: NAME, url: '/e2e-735/scope.pdf' }] }),
    );
    await page.route('**/e2e-735/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF\n' }),
    );

    await signInAs(member.email);
    await page.goto(`/projects/${project}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');

    await id(page, 'header-export').click();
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
    await menu.getByRole('menuitem', { name: 'Scope PDF' }).click();

    const dialog = page.getByRole('dialog', { name: 'Scope PDF' });
    await expect(dialog).toBeVisible({ timeout: 15000 });
    const select = dialog.getByLabel('Version');
    await expect(select.locator('option')).toHaveText(['Working copy', 'Rev 0']);
    await expect(select).toHaveValue('');
    await select.selectOption({ label: 'Rev 0' });

    // EZD-736 (AC-EZD-736-1): Download stays disabled until the responsibility box is ticked; the export says it was.
    const downloadButton = dialog.getByRole('button', { name: 'Download' });
    await expect(downloadButton).toBeDisabled();
    await dialog.getByRole('checkbox').check();
    await expect(downloadButton).toBeEnabled();
    const download = page.waitForEvent('download');
    await downloadButton.click();
    expect((await download).suggestedFilename()).toBe(NAME);
    expect(bodies).toEqual([{ acknowledged: true, scope: { versionId: rev0 } }]);
    await expect(dialog).toHaveCount(0);
  });

  test('EZD-737 AC-1 Export, Scope PDF, an approved render as the After image is sent with the export', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'create_projects', 'edit_model', 'export']);
    const s = await signIn(member.email);
    const made = await s.serverDb.rpc('create_project', {
      p_name: 'Scope PDF renders e2e',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: 'Open the kitchen to the dining room.' as never,
    });
    if (made.error) throw new Error(made.error.message);
    const project = (made.data as { project_id: string }[])[0]!.project_id;
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${project}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    const approved = randomUUID();
    const review = randomUUID();
    for (const [rid, no, code, name, status] of [
      [approved, 1, 'K01', 'Kitchen view', 'approved'],
      [review, 2, 'K02', 'Draft view', 'needs_review'],
    ] as const) {
      const dir = `${tenant}/${project}/${rid}`;
      await sql`
        insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, code, name, status,
          output_path, preview_path, thumb_path)
        values (${rid}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'standard', ${no}, ${code}, ${name},
          ${status}, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`})`;
    }

    const file = '336 Golfview Rd Scope Working copy.pdf';
    const bodies: unknown[] = [];
    await page.route(`**/api/projects/${project}/exports`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return fulfil(route, { jobId: JOB }, 202);
    });
    await page.route(`**/api/jobs/${JOB}`, (route) => fulfil(route, { job: { id: JOB, status: 'done' } }));
    await page.route(`**/api/projects/${project}/exports?job=${JOB}`, (route) =>
      fulfil(route, { files: [{ name: file, url: '/e2e-737/scope.pdf' }] }),
    );
    await page.route('**/e2e-737/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF\n' }),
    );

    await signInAs(member.email);
    await page.goto(`/projects/${project}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await id(page, 'header-export').click();
    await page.getByRole('menu', { name: 'Export' }).getByRole('menuitem', { name: 'Scope PDF' }).click();

    const dialog = page.getByRole('dialog', { name: 'Scope PDF' });
    await expect(dialog).toBeVisible({ timeout: 15000 });
    // No design options on this project: no Design option select.
    await expect(id(page, 'scope-pdf-design-option')).toHaveCount(0);
    await expect(dialog.getByLabel('Before image').locator('option')).toHaveText(['Drawing', 'K-01 · Kitchen view']);
    const after = dialog.getByLabel('After image');
    await expect(after.locator('option')).toHaveText(['Drawing', 'K-01 · Kitchen view']);
    await expect(after).toHaveValue('');
    await after.selectOption({ label: 'K-01 · Kitchen view' });

    await dialog.getByRole('checkbox').check();
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download' }).click();
    expect((await download).suggestedFilename()).toBe(file);
    expect(bodies).toEqual([{ acknowledged: true, scope: { versionId: null, after: approved } }]);
  });
});
