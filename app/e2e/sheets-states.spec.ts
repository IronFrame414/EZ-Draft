// EZD-722 (AC-EZD-722-1 "Browser test: the progress bar shows during export"; S13 States "Generating PDF: background
// job; Issue button shows progress until the PDF link appears", "Offline: Issue disabled with a 'Needs connection'
// note", "Empty: default set listed with blank viewports and a note to draw or import first"). Desktop 1600 x 1000,
// untagged. Its own company: a new project (its floor only) and a member who may issue. The issue checklist answer,
// the issue POST and the PDF job's reads are stubbed in the browser (tests never start a real export, CLAUDE.md
// rule 5); the screen, its store and the button are the real ones.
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

async function newProject(s: Session): Promise<string> {
  const made = await s.serverDb.rpc('create_project', {
    p_name: 'Sheets states e2e',
    p_address: '336 Golfview Rd',
    p_type: 'kitchen',
    p_customer_id: null as never,
    p_scope_of_work: null as never,
  });
  if (made.error) throw new Error(made.error.message);
  return (made.data as { project_id: string }[])[0].project_id;
}

// Every gate passes: title block complete, code check run with nothing open, no orphan flags.
const PASSING = {
  facts: {
    sheets: ['A0.0', 'A1.0', 'A2.0', 'A3.0'],
    titleBlockMissing: [],
    codeCheck: { state: 'run', at: '2026-09-29T14:00:00Z', open: 0, accepted: 0 },
    orphans: [],
    engineerLettersMissing: 0,
    rendersAwaiting: 0,
    edition: 'fbc9_nec2023',
  },
  checklist: { rows: [], blocked: false, gates: [] },
};

const fulfil = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.describe('EZD-722 Sheets states', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-722 AC-1 the progress bar shows during export; offline and empty notes', async ({
    page,
    context,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const issuer = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, issuer.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
      'issue_permit_sets',
      'issue_revisions',
    ]);
    const project = await newProject(await signIn(issuer.email));

    await page.route(`**/api/projects/${project}/code-check?checklist=1`, (route) =>
      fulfil(route, PASSING),
    );
    let posts = 0;
    let finished = false;
    await page.route(`**/api/projects/${project}/issue`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      posts++;
      // EZD-736: the issue says the responsibility box was ticked.
      expect(route.request().postDataJSON()).toEqual({ acknowledged: true });
      return fulfil(
        route,
        { revNo: 0, jobId: 'job-722', modelVersionId: '00000000-0000-4000-8000-0000000007a0' },
        201,
      );
    });
    await page.route(`**/api/projects/${project}/issue?rev=0`, (route) =>
      fulfil(route, {
        pdf: finished
          ? {
              revNo: 0,
              status: 'done',
              progress: 100,
              file: { name: '336 Golfview Rd buildingplans Rev 0.pdf' },
            }
          : { revNo: 0, status: 'running', progress: 40, file: null },
      }),
    );

    await signInAs(issuer.email);
    await page.goto(`/projects/${project}`);
    await expectEditorReady(page);
    await tab(page, 'Sheets').click();

    // Empty: the default set is listed and open, with the note to draw or import first.
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A0.0');
    await expect(id(page, 'sheet-row-A1.0')).toBeVisible();
    await expect(id(page, 'sheets-empty')).toHaveText(
      'Nothing drawn yet. Draw or import the plan first; the sheets fill in from it.',
    );

    const button = id(page, 'issue-button');
    await expect(button).toHaveText('Issue Rev 0');
    // EZD-736 (AC-EZD-736-1): Issue waits on the responsibility box; ticked, it is enabled.
    const box = id(page, 'issue-acknowledge').getByRole('checkbox');
    await expect(button).toBeDisabled();
    await box.check();
    await expect(button).toBeEnabled();

    // Offline: Issue disabled with "Needs connection"; back online it is enabled again.
    await context.setOffline(true);
    await expect(id(page, 'issue-offline')).toHaveText('Needs connection');
    await expect(button).toBeDisabled();
    await context.setOffline(false);
    await expect(id(page, 'issue-offline')).toHaveCount(0);
    await expect(button).toBeEnabled();

    // Generating PDF: the progress bar shows while the job runs, then the PDF link takes its place.
    await button.click();
    const progress = id(page, 'issue-progress');
    await expect(progress).toBeVisible();
    await expect(progress).toHaveAttribute('value', '40');
    await expect(button).toHaveText('Generating PDF · 40%');
    await expect(button).toBeDisabled();
    expect(posts).toBe(1);

    finished = true;
    await expect(id(page, 'issue-pdf-link')).toHaveText('336 Golfview Rd buildingplans Rev 0.pdf');
    await expect(progress).toHaveCount(0);
    // EZD-736: the box starts unticked for the next issue.
    await expect(box).not.toBeChecked();
  });
});
