// EZD-739 (AC-EZD-739-1, -2; Q-0764; Q-0779; S01 Step 1). Desktop 1600 x 1000. A company of its own (never
// tenant 1) and a member with View projects, Create projects and Edit model. Expected values: Q-0764 and Q-0779
// (tick boxes under Scope of work in the wizard and Project settings, stored on the project, unticked by default;
// EZD-3090b, audit decision 2: three of them, Electrical, Plumbing and Mechanical, the Reflected ceiling plan box is
// gone and a stored 'rcp' is ignored); glossary 00i "Project switcher" (Project
// settings in the name menu); Q-0500 (Create opens the new project in the editor).
import type { Page } from '@playwright/test';
import {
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const tid = (page: Page, id: string) => page.getByTestId(id);
const box = (page: Page, prefix: string, trade: string) =>
  page.locator(`[data-testid="${prefix}-scope-trade"][data-trade="${trade}"]`);
const TRADES = ['electrical', 'plumbing', 'mechanical'];

async function expectTicked(page: Page, prefix: string, ticked: string[]) {
  await expect(page.getByTestId(`${prefix}-scope-trade`)).toHaveCount(3);
  for (const trade of TRADES) {
    if (ticked.includes(trade)) await expect(box(page, prefix, trade)).toBeChecked();
    else await expect(box(page, prefix, trade)).not.toBeChecked();
  }
}

async function openSettings(page: Page, name: string) {
  // EZD-2079 (AC-EZD-2079-2): the editor is ready when the model read is back, and the app sets no time limit on
  // that read. On the GitHub runner it took 4.6 s after the reload (CI run 48386529942), over the default 5 s with
  // the page load before it. The cause is in the test, not the app, so this waits the 30 s the other editor specs
  // give `data-editor-state` (since EZD-2089 through the shared helper, editor-ready.ts), and every assertion stays.
  // AC-EZD-2079-3 (the CI gate passes; this spec passes 10 runs in a row on the Mac under load) and AC-EZD-2079-4
  // (the gate passes): the test that turned CI red waits here, and the gate's e2e step runs this file.
  await expectEditorReady(page);
  // The name button becomes the switcher once the lock UI has loaded (as project-settings.spec.ts).
  await page.mouse.move(800, 500);
  await page.mouse.move(810, 510);
  await page.getByRole('button', { name, exact: true }).click();
  await expect(tid(page, 'project-switcher')).toBeVisible();
  await tid(page, 'project-switcher-settings').click();
  await expect(tid(page, 'project-settings-dialog')).toBeVisible();
  // EZD-2090 (plan Attempt 1): the dialog shows its loading state until the settings read is back, and that read
  // took over the default 5 s in a gate run under load, so this wait gets the same 30 s as the editor-ready wait
  // above. The expected value is unchanged.
  await expect(tid(page, 'project-settings-name')).toHaveValue(name, { timeout: 30_000 });
}

const storedTrades = async (id: string) =>
  (await harnessSql()`select scope_trades from public.project where id = ${id}::uuid`)[0]
    .scope_trades as string[];

test.describe('EZD-739 scope tick boxes', () => {
  test.use({ serviceWorkers: 'block' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-739 the three boxes start unticked; ticked ones are saved and still ticked after reload (AC-1, AC-2)', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const [existing] = await createProjects(tenant, 1);
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'create_projects', 'edit_model']);
    await signInAs(m.email);

    // AC-1: a project with none ticked shows the three boxes unticked in Project settings.
    const existingName = (
      await harnessSql()`select name from public.project where id = ${existing}::uuid`
    )[0].name as string;
    await page.goto(`/projects/${existing}`);
    await openSettings(page, existingName);
    await expectTicked(page, 'project-settings', []);
    const labels = tid(page, 'project-settings-scope-trades');
    await expect(labels).toContainText('Electrical');
    await expect(labels).toContainText('Plumbing');
    await expect(labels).toContainText('Mechanical');
    await expect(labels).not.toContainText('Reflected ceiling plan');
    await tid(page, 'project-settings-cancel').click();
    await expect(tid(page, 'project-settings-dialog')).toHaveCount(0);

    // AC-1: the wizard shows the three boxes unticked, under Scope of work (AC-EZD-3090b-1: no Reflected ceiling
    // plan box).
    await page.goto('/');
    await tid(page, 'projects-new').click();
    // With Edit model the button opens the menu (Standalone, Start from a file; EZD-301).
    await tid(page, 'projects-new-standalone').click();
    await expect(tid(page, 'new-project-dialog')).toBeVisible();
    await expectTicked(page, 'new-project', []);
    const text = await tid(page, 'new-project-dialog').innerText();
    const order = ['Scope of work', 'Electrical', 'Plumbing', 'Mechanical'].map((l) => text.indexOf(l));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(text).not.toContain('Reflected ceiling plan');
    expect([...order].sort((a, b) => a - b)).toEqual(order);

    // AC-2: ticked in the wizard, stored on the created project.
    await tid(page, 'new-project-type').selectOption({ label: 'Kitchen' });
    await tid(page, 'new-project-address').fill('12 Oak Ave');
    await page.getByLabel('Mechanical').check();
    await page.getByLabel('Electrical').check();
    await expectTicked(page, 'new-project', ['electrical', 'mechanical']);
    await tid(page, 'new-project-next').click();
    await tid(page, 'new-project-create').click();
    const created = () => harnessSql()`select id from public.project
      where tenant_id = ${tenant}::uuid and name = 'Kitchen remodel'`;
    await expect.poll(async () => (await created()).length).toBe(1);
    const rows = await created();
    const id = rows[0].id as string;
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/projects/${id}`);
    expect(await storedTrades(id)).toEqual(['electrical', 'mechanical']);

    // AC-2: still ticked after reload, in Project settings.
    await page.reload();
    await openSettings(page, 'Kitchen remodel');
    await expectTicked(page, 'project-settings', ['electrical', 'mechanical']);

    // AC-2: a box ticked in Project settings is saved and still ticked after reload.
    await box(page, 'project-settings', 'plumbing').check();
    await tid(page, 'project-settings-save').click();
    await expect(tid(page, 'project-settings-dialog')).toHaveCount(0);
    await expect.poll(() => storedTrades(id)).toEqual(['electrical', 'plumbing', 'mechanical']);
    await page.reload();
    await openSettings(page, 'Kitchen remodel');
    await expectTicked(page, 'project-settings', ['electrical', 'plumbing', 'mechanical']);
  });

  // AC-EZD-3090b-1: a project saved with the old Reflected ceiling plan box ticked still stores 'rcp'. It opens, its
  // settings show the three boxes with only Electrical ticked, and a save of the boxes goes through.
  test('AC-EZD-3090b-1 a project that still stores rcp loads and saves without error', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const [project] = await createProjects(tenant, 1);
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'create_projects', 'edit_model']);
    await signInAs(m.email);
    await harnessSql()`update public.project set scope_trades = '{electrical,rcp}' where id = ${project}::uuid`;
    const name = (await harnessSql()`select name from public.project where id = ${project}::uuid`)[0]
      .name as string;

    await page.goto(`/projects/${project}`);
    await openSettings(page, name);
    await expectTicked(page, 'project-settings', ['electrical']);
    await expect(tid(page, 'project-settings-dialog')).not.toContainText('Reflected ceiling plan');
    await box(page, 'project-settings', 'plumbing').check();
    await tid(page, 'project-settings-save').click();
    await expect(tid(page, 'project-settings-dialog')).toHaveCount(0);
    await expect.poll(() => storedTrades(project)).toEqual(['electrical', 'plumbing']);
  });

  // AC-EZD-2079-1 (the cause, found from the CI trace): the editor was only slow to load. In run 48386529942 the
  // model read after the reload waited 4.6 s on the server and answered 200; nothing was stuck and no save was in
  // flight. Here the model read is held 6 s, longer than the default 5 s wait that gave up on the runner: the editor
  // reads "loading" for all of that time, turns ready once the read is back, and Project settings opens as before.
  test('AC-EZD-2079-1 a model read that takes 6 s keeps the editor loading past 5 s, then it is ready', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const [project] = await createProjects(tenant, 1);
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'create_projects', 'edit_model']);
    await signInAs(m.email);
    const name = (await harnessSql()`select name from public.project where id = ${project}::uuid`)[0]
      .name as string;

    let held = 0;
    let stateAfterHold: string | null = null;
    await page.route(`**/api/projects/${project}/model`, async (route) => {
      if (route.request().method() !== 'GET' || held > 0) return route.fallback();
      held += 1;
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      stateAfterHold = await tid(page, 'editor-state').getAttribute('data-editor-state');
      await route.fallback();
    });
    await page.goto(`/projects/${project}`);
    await openSettings(page, name);
    expect(held).toBe(1);
    expect(stateAfterHold).toBe('loading');
    await expectTicked(page, 'project-settings', []);
  });
});
