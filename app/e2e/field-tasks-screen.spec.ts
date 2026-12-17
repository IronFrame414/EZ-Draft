// EZD-1420 (AC-EZD-1420-1 "AI drafts for a kitchen appear grouped by phase and stay hidden from crew until
// published"; AC-EZD-1420-2 as settled in vault/build/assumptions/EZD-1420.md: "Publish makes them eligible; after the
// next field pack issue they show in the Tasks tab (EZD-1409)" — the test publishes, then seeds a field_pack_issue
// listing them, as Issue field pack is EZD-1421; S22 Field tasks; board S22FieldTasks). Desktop 1600 x 1000, untagged;
// the crew's phone is a second context with the phone project's device (iPhone 13, 390 x 844). Every test makes its
// own company (never tenant 1). Draft tasks with AI runs the real field_task_draft job with AI_MODE=stub: Claude
// answers the built-in stub (server/jobs/handlers/field-task-draft-recording.ts DRAFT_STUB_TASKS: room r1, the
// Kitchen, one task in each default phase and two in Rough-in), so no live model is called (CLAUDE.md rule 5).
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION, newRoomAttributes } from '@ezdraft/geometry';
import { devices, type Browser, type Page } from '@playwright/test';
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
import { signInAs } from '../test-harness/e2e/sign-in-as';
import { seedFieldPack } from './fixtures/field-pack';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const OFFICE = ['view_projects', 'edit_field_tasks'];
const CREW = ['view_projects', 'check_off_tasks'];

/** A project whose working model holds one floor and a Kitchen (room type kitchen), with an issued pack of no tasks. */
async function setup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  const floor = randomUUID();
  const kitchen = randomUUID();
  const add = (id: string, type: string, data: unknown, seq: number) =>
    sql`insert into public.model_object
      (project_id, object_id, tenant_id, type, data, schema_version, updated_seq, deleted)
      values (${project}::uuid, ${id}::uuid, ${tenant}::uuid, ${type}, ${sql.json(data as never)},
        ${CURRENT_SCHEMA_VERSION}, ${seq}, false)`;
  await add(floor, 'floor', { name: 'Floor 1', order: 1 }, 1);
  await add(
    kitchen,
    'room',
    {
      geometry: {
        boundary: [
          { x: 0, y: 0 },
          { x: 156, y: 0 },
          { x: 156, y: 156 },
          { x: 0, y: 156 },
        ],
      },
      status: 'new',
      level: floor,
      attributes: { ...newRoomAttributes('Kitchen'), roomType: 'kitchen' },
      closureOverride: null,
    },
    2,
  );
  const pack = await seedFieldPack(sql, {
    tenantId: tenant,
    projectId: project,
    rooms: ['Kitchen'],
  });
  const office = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, office.membershipId, OFFICE as never);
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, CREW as never);
  return { tenant, project, kitchen, versionId: pack.versionId, office, crew };
}

/** Issue field pack as EZD-1421 will: a new field_pack_issue listing the project's published tasks. */
async function issue(tenant: string, project: string, versionId: string, ids?: string[]) {
  const sql = harnessSql();
  const taskIds =
    ids ??
    (
      await sql<{ id: string }[]>`select id from public.field_task
        where project_id = ${project}::uuid and status = 'published'`
    ).map((r) => r.id);
  await sql`insert into public.field_pack_issue (tenant_id, project_id, model_version_id, task_ids, issued_at)
    values (${tenant}::uuid, ${project}::uuid, ${versionId}::uuid, ${taskIds}::uuid[], now())`;
}

async function openTasks(page: Page, project: string) {
  await page.goto(`/projects/${project}`);
  await expectEditorReady(page);
  await page.getByTestId('left-panel-tab-tasks').click();
  await expect(page.getByTestId('field-tasks-panel')).toBeVisible();
}

async function crewPhone(browser: Browser, email: string) {
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await signInAs(page, email);
  return { context, page };
}

async function phoneTasks(page: Page, project: string) {
  await page.goto(`/projects/${project}/field`);
  await page.getByRole('tab', { name: /Tasks/ }).click();
  await expect(page.getByTestId('field-pack')).toHaveAttribute('data-tab', 'tasks');
}

const phase = (page: Page, name: string) =>
  page.locator(`[data-testid="field-tasks-phase"][data-phase="${name}"]`);
const rows = (page: Page) => page.getByTestId('field-task-row');

test.describe('EZD-1420 Field tasks screen', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1420-1 AI drafts for the kitchen show grouped by phase and stay hidden from crew', async ({
    page,
    browser,
    signInAs: signInOffice,
  }) => {
    test.setTimeout(120_000);
    const { tenant, project, versionId, office, crew } = await setup();
    await signInOffice(office.email);
    await openTasks(page, project);
    await expect(page.getByTestId('field-tasks-board')).toContainText(
      'Draft tasks with AI or add a task',
    );

    await page.getByTestId('field-tasks-draft').click();
    // The Kitchen's five default phases with the stub's drafts: one each, two in Rough-in.
    await expect(phase(page, 'Rough-in')).toContainText('2', { timeout: 60_000 });
    for (const [name, count] of [
      ['Demo', '1'],
      ['Rough-in', '2'],
      ['Inspection', '1'],
      ['Drywall', '1'],
      ['Finish', '1'],
    ] as const)
      await expect(phase(page, name)).toHaveText(new RegExp(`· ${name}${count}$`));
    await expect(page.getByTestId('field-tasks-room')).toHaveAttribute('data-room', 'Kitchen');

    await phase(page, 'Rough-in').click();
    await expect(page.getByTestId('field-tasks-title')).toHaveText('Kitchen · Rough-in');
    await expect(rows(page)).toHaveText([
      /Move the sink drain to the new island/,
      /Run a 20 A circuit for the dishwasher/,
    ]);
    await expect(rows(page).first()).toHaveAttribute('data-status', 'draft');
    await expect(page.getByTestId('field-tasks-counts')).toContainText('Drafts6');
    await expect(page.getByTestId('field-tasks-unpublished')).toHaveText('6 drafts not published');

    // Crew: the list route holds no drafts, and a pack that names them still shows none on the phone.
    await issue(
      tenant,
      project,
      versionId,
      (
        await harnessSql()<
          { id: string }[]
        >`select id from public.field_task where project_id = ${project}::uuid`
      ).map((r) => r.id),
    );
    const phone = await crewPhone(browser, crew.email);
    try {
      const listed = await phone.page.request.get(`/api/projects/${project}/field-tasks`);
      expect(listed.status()).toBe(200);
      expect(((await listed.json()) as { tasks: unknown[] }).tasks).toEqual([]);
      await phoneTasks(phone.page, project);
      await expect(phone.page.getByTestId('tasks-empty')).toHaveText(
        'No tasks in this field pack yet.',
      );
    } finally {
      await phone.context.close();
    }
  });

  test('AC-EZD-1420-2 published tasks show in the crew Tasks tab after the next issue', async ({
    page,
    browser,
    signInAs: signInOffice,
  }) => {
    test.setTimeout(120_000);
    const { tenant, project, kitchen, versionId, office, crew } = await setup();
    const sql = harnessSql();
    for (const [text, ph, phPos, pos] of [
      ['Remove the base cabinets', 'Demo', 0, 0],
      ['Move the sink drain', 'Rough-in', 1, 0],
      ['Run the dishwasher circuit', 'Rough-in', 1, 1],
    ] as const)
      await sql`insert into public.field_task
        (tenant_id, project_id, room_id, room, phase, phase_position, position, text_en, status)
        values (${tenant}::uuid, ${project}::uuid, ${kitchen}::uuid, 'Kitchen', ${ph}, ${phPos}, ${pos}, ${text}, 'draft')`;

    await signInOffice(office.email);
    await openTasks(page, project);
    await phase(page, 'Rough-in').click();
    // Publish to crew on one task, then Publish all drafts for the rest.
    // EZD-2134: the row's drag handle is a button too; the task text is the row's last button.
    await rows(page)
      .filter({ hasText: 'Move the sink drain' })
      .getByRole('button')
      .last()
      .click();
    await expect(page.getByTestId('field-task-inspector')).toContainText('task 1 of 2');
    await page.getByTestId('field-task-publish').click();
    await expect(rows(page).first()).toHaveAttribute('data-status', 'published');
    await page.getByTestId('field-tasks-publish-all').click();
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(1)).toHaveAttribute('data-status', 'published');
    // Publish all drafts is the shown phase's: the Demo draft, never opened, stays a draft.
    await expect(page.getByTestId('field-tasks-counts')).toContainText('Published2');
    await expect(page.getByTestId('field-tasks-unpublished')).toHaveText('1 draft not published');

    const phone = await crewPhone(browser, crew.email);
    try {
      // Published, but the pack on the phone is the last issue, which holds none of them.
      await phoneTasks(phone.page, project);
      await expect(phone.page.getByTestId('tasks-empty')).toHaveText(
        'No tasks in this field pack yet.',
      );
      // The next issue carries them: grouped by phase on the phone.
      await issue(tenant, project, versionId);
      await phoneTasks(phone.page, project);
      const phases = phone.page.getByTestId('tasks').locator('section');
      await expect(phases.locator('h2')).toHaveText(['Rough-in']);
      await expect(phases.nth(0).locator('li')).toHaveText([
        /Move the sink drain/,
        /Run the dishwasher circuit/,
      ]);
    } finally {
      await phone.context.close();
    }
  });

  // EZD-1421 (S22 Controls "Issue field pack"; Validation "issuing with unpublished drafts asks to confirm"; Decisions 4;
  // AC-EZD-1421-1 "After Issue, a Crew user assigned to the project gets the notification and sees the new tasks";
  // AC-EZD-1421-2 "an unassigned user gets nothing"; assumptions EZD-1421 wording "{n} drafts aren't published. Crews
  // won't see them. Issue anyway?", toast "Field pack issued" with "Copy link").
  test('AC-EZD-1421-1 Issue field pack notifies the assigned crew, who see the new tasks; AC-EZD-1421-2 others get nothing', async ({
    page,
    browser,
    signInAs: signInOffice,
  }) => {
    test.setTimeout(120_000);
    const { tenant, project, kitchen, office, crew } = await setup();
    const [elsewhere] = (await createProjects(tenant, 1)) as [string];
    const unassigned = await createMember({
      tenantId: tenant,
      scope: 'listed',
      listed: [elsewhere],
    });
    await setPermissions(tenant, unassigned.membershipId, CREW as never);
    const sql = harnessSql();
    for (const [text, status, pos] of [
      ['Move the sink drain', 'published', 0],
      ['Run the dishwasher circuit', 'draft', 1],
    ] as const)
      await sql`insert into public.field_task
        (tenant_id, project_id, room_id, room, phase, phase_position, position, text_en, status)
        values (${tenant}::uuid, ${project}::uuid, ${kitchen}::uuid, 'Kitchen', 'Rough-in', 1, ${pos}, ${text}, ${status})`;

    await signInOffice(office.email);
    await openTasks(page, project);
    await phase(page, 'Rough-in').click();
    // EZD-1411: Issue waits for the responsibility box.
    await page.getByTestId('field-tasks-issue-acknowledge').check();
    await page.getByTestId('field-tasks-issue').click();
    // One draft is left unpublished: Issue asks first.
    const ask = page.getByTestId('field-tasks-issue-confirm');
    await expect(ask).toContainText("1 draft isn't published. Crews won't see it. Issue anyway?");
    await ask.getByRole('button', { name: 'Issue anyway' }).click();
    await expect(page.getByText('Field pack issued')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();

    const kinds = async (userId: string) =>
      (
        await sql<{ kind: string }[]>`select kind from public.notification
          where user_id = ${userId}::uuid and project_id = ${project}::uuid`
      ).map((r) => r.kind);
    await expect.poll(() => kinds(crew.appUserId)).toEqual(['field_pack_issued']);
    expect(await kinds(unassigned.appUserId)).toEqual([]);
    expect(await kinds(office.appUserId)).toEqual([]);

    const phone = await crewPhone(browser, crew.email);
    try {
      await phoneTasks(phone.page, project);
      const phases = phone.page.getByTestId('tasks').locator('section');
      await expect(phases.locator('h2')).toHaveText(['Rough-in']);
      await expect(phases.nth(0).locator('li')).toHaveText([/Move the sink drain/]);
    } finally {
      await phone.context.close();
    }
  });
  // EZD-1502 (assumptions EZD-1502 Settled "Issue field pack while Spanish is not ready" and its wording): a published
  // task with no Spanish yet while an assigned crew member reads Spanish asks before Issue. Cancel waits; Issue anyway
  // issues.
  test('EZD-1502 Issue asks when Spanish is not ready for an assigned Spanish reader; Cancel waits, Issue anyway issues', async ({
    page,
    signInAs: signInOffice,
  }) => {
    test.setTimeout(120_000);
    const { tenant, project, kitchen, office, crew } = await setup();
    const sql = harnessSql();
    await sql`update public.app_user set language = 'es' where id = ${crew.appUserId}::uuid`;
    await sql`insert into public.field_task
      (tenant_id, project_id, room_id, room, phase, phase_position, position, text_en, status)
      values (${tenant}::uuid, ${project}::uuid, ${kitchen}::uuid, 'Kitchen', 'Rough-in', 1, 0, 'Move the sink drain',
        'published')`;
    const issues = async () =>
      (await sql<{ n: number }[]>`select count(*)::int as n from public.field_pack_issue
        where project_id = ${project}::uuid`)[0]!.n;
    const before = await issues();

    await signInOffice(office.email);
    await openTasks(page, project);
    await page.getByTestId('field-tasks-issue-acknowledge').check();
    await page.getByTestId('field-tasks-issue').click();
    const ask = page.getByTestId('field-tasks-spanish-confirm');
    await expect(ask).toContainText(
      "Spanish isn't ready for 1 task yet. Spanish-speaking crew will see the English for those until it is. Issue anyway?",
    );
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toBeHidden();
    expect(await issues()).toBe(before);

    await page.getByTestId('field-tasks-issue').click();
    await page.getByTestId('field-tasks-spanish-confirm').getByRole('button', { name: 'Issue anyway' }).click();
    await expect(page.getByText('Field pack issued')).toBeVisible();
    await expect.poll(issues).toBe(before + 1);
  });
});
