// EZD-723 (AC-EZD-723-1 "A 10-sheet set downloads as 10 named PDFs at 24x36, each with the version in its name"; S13
// Data shown "Output readout ... A Download one page at a time option is also offered"; board S13Sheets inspector
// "Output  1 PDF per set · One page at a time"; assumptions EZD-723 Settled rows). Desktop 1600 x 1000, untagged. Its
// own company: a new project with no submittal profile (so the Output default, read from the real route, is 1 PDF per
// set) and a member who may export. On the Sheets inspector One page at a time is picked; the header's Export, Permit
// set (PDF) then sends split "sheet". The export job's start, its reads and the signed links are stubbed in the browser
// (tests never start a real export, CLAUDE.md rule 5; the 10 PDFs at 24x36 are proven on the local stack by
// pdf-export-per-sheet.db.test.ts): the menu lists the 10 files, each a link saved under its name, and Download all
// saves the 10 in turn.
import type { Locator, Page, Route } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { signIn, type Session } from '../test-harness/rls/fixtures';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

// EZD-3090a: the RCP sheet (A-6) is gone, so the set with the Reflected ceiling plan box ticked has 10 sheets.
const RCP_SET_SHEETS = ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1'];
const NAMES = RCP_SET_SHEETS.map((n) => `336 Golfview Rd buildingplans ${n} Rev 0.pdf`);
const JOB = '00000000-0000-4000-8000-000000000723';

async function newProject(s: Session): Promise<string> {
  const made = await s.serverDb.rpc('create_project', {
    p_name: 'One page at a time e2e',
    p_address: '336 Golfview Rd',
    p_type: 'kitchen',
    p_customer_id: null as never,
    p_scope_of_work: null as never,
  });
  if (made.error) throw new Error(made.error.message);
  return (made.data as { project_id: string }[])[0].project_id;
}

const fulfil = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.describe('EZD-723 Download one page at a time', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-723 AC-1 One page at a time lists 10 named PDFs with the version and Download all saves them', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'create_projects', 'edit_model', 'export']);
    const project = await newProject(await signIn(member.email));

    const bodies: unknown[] = [];
    await page.route(`**/api/projects/${project}/exports`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return fulfil(route, { jobId: JOB }, 202);
    });
    await page.route(`**/api/jobs/${JOB}`, (route) => fulfil(route, { job: { id: JOB, status: 'done' } }));
    await page.route(`**/api/projects/${project}/exports?job=${JOB}`, (route) =>
      fulfil(route, { files: RCP_SET_SHEETS.map((n, i) => ({ name: NAMES[i], url: `/e2e-723/${n}.pdf` })) }),
    );
    await page.route('**/e2e-723/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF\n' }),
    );

    await signInAs(member.email);
    await page.goto(`/projects/${project}`);
    await expectEditorReady(page);
    await tab(page, 'Sheets').click();

    // The Output row: no profile, so 1 PDF per set is in force and One page at a time is offered.
    const output = id(page, 'sheets-output');
    await expect(output).toContainText('Output');
    const group = output.getByRole('group', { name: 'Output' });
    await expect(group.getByRole('button', { name: '1 PDF per set' })).toHaveAttribute('aria-pressed', 'true');
    const onePage = group.getByRole('button', { name: 'One page at a time' });
    await expect(onePage).toHaveAttribute('aria-pressed', 'false');
    await onePage.click();
    await expect(onePage).toHaveAttribute('aria-pressed', 'true');
    await expect(group.getByRole('button', { name: '1 PDF per set' })).toHaveAttribute('aria-pressed', 'false');

    // Export, Permit set (PDF): one export with split "sheet", its 10 files (EZD-3090a: the set with the box ticked has 10 sheets) listed under their names.
    await id(page, 'header-export').click();
    await page.getByRole('menuitem', { name: 'Permit set (PDF)' }).click();
    // EZD-736: the Permit set dialog's responsibility box is ticked before Export.
    const dialog = id(page, 'permit-pdf-dialog');
    await dialog.getByRole('checkbox').check();
    await id(page, 'permit-pdf-export').click();
    const list = id(page, 'export-files');
    await expect(list).toBeVisible({ timeout: 15000 });
    expect(bodies).toEqual([{ acknowledged: true, set: 'permit', split: 'sheet' }]);
    await expect(list).toContainText('10 files');
    const links = list.getByTestId('export-file');
    await expect(links).toHaveText(NAMES);
    for (const [i, name] of NAMES.entries()) await expect(links.nth(i)).toHaveAttribute('download', name);

    // Download all: the 10 files saved one after another, each under its own name.
    const saved: string[] = [];
    page.on('download', (d) => saved.push(d.suggestedFilename()));
    await id(page, 'export-download-all').click();
    await expect.poll(() => saved.length, { timeout: 15000 }).toBe(RCP_SET_SHEETS.length);
    expect(saved).toEqual(NAMES);
  });
});
