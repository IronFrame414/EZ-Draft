// EZD-2134 (A11y audit 2026-12-11 A17; 11 Accessibility; S22 Field tasks "drag handle"; S18b "Order set by the
// contractor"). AC-EZD-2134-1: with a task row handle focused in Field tasks, ArrowUp and ArrowDown move the task one
// place, the new order is saved the same way a drag saves it (the phase's positions, read here from the database and
// after a reload), and focus stays on the moved row's handle; the first row does not move up and the last does not
// move down. AC-EZD-2134-2: the same move on the Send composer's selections, and the new order is the order sent (read
// on the client page). AC-EZD-2134-3: without Edit field tasks there is no handle and the keys move nothing.
// AC-EZD-2134-4 (the gate passes): the gate's e2e step runs this file, after its test step ran
// src/editor/send/arrow-move.test.ts and src/editor/field-tasks/FieldTasks.test.tsx (as ezd-2132-ipad-touch-targets
// names AC-EZD-2132-4).
// Desktop 1600 x 1000, untagged. Every test makes its own company (never tenant 1). Seeds are copies of
// field-tasks-screen.spec.ts and send-composer.spec.ts. No live service is called (CLAUDE.md rule 5).
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION, newRoomAttributes } from '@ezdraft/geometry';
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
import { seedFixtureS } from '../test-harness/projects-fixture';
import { signIn } from '../test-harness/rls/fixtures';
import { seedFieldPack } from './fixtures/field-pack';

const id = (page: Page, testId: string) => page.getByTestId(testId);

const TASKS = ['Move the sink drain', 'Run the dishwasher circuit', 'Add blocking for wall cabinets'];

/** A project with a Kitchen and three Rough-in tasks at positions 0, 1, 2 in the order of TASKS. */
async function taskProject(status: 'draft' | 'published') {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  const floor = randomUUID();
  const kitchen = randomUUID();
  const add = (objectId: string, type: string, data: unknown, seq: number) =>
    sql`insert into public.model_object
      (project_id, object_id, tenant_id, type, data, schema_version, updated_seq, deleted)
      values (${project}::uuid, ${objectId}::uuid, ${tenant}::uuid, ${type}, ${sql.json(data as never)},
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
  await seedFieldPack(sql, { tenantId: tenant, projectId: project, rooms: ['Kitchen'] });
  for (const [pos, text] of TASKS.entries())
    await sql`insert into public.field_task
      (tenant_id, project_id, room_id, room, phase, phase_position, position, text_en, status)
      values (${tenant}::uuid, ${project}::uuid, ${kitchen}::uuid, 'Kitchen', 'Rough-in', 1, ${pos}, ${text},
        ${status})`;
  return { tenant, project };
}

async function savedOrder(project: string): Promise<string[]> {
  const rows = await harnessSql()<{ text_en: string }[]>`
    select text_en from public.field_task where project_id = ${project}::uuid order by position, id`;
  return rows.map((r) => r.text_en);
}

async function openRoughIn(page: Page, project: string) {
  await page.goto(`/projects/${project}`);
  await expectEditorReady(page);
  await id(page, 'left-panel-tab-tasks').click();
  await expect(id(page, 'field-tasks-panel')).toBeVisible();
  await page.locator('[data-testid="field-tasks-phase"][data-phase="Rough-in"]').click();
  await expect(id(page, 'field-task-row')).toHaveCount(3);
}

const isTaskSave = (project: string) => (r: { url(): string; request(): { method(): string } }) =>
  r.request().method() === 'PUT' && new URL(r.url()).pathname.includes(project);

test.describe('EZD-2134 order with the arrow keys', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2134-1 Field tasks: the arrow keys on a row handle move the task, save the order and keep the focus', async ({
    page,
    signInAs,
  }) => {
    const { tenant, project } = await taskProject('draft');
    const office = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, office.membershipId, ['view_projects', 'edit_field_tasks'] as never);
    await signInAs(office.email);
    await openRoughIn(page, project);
    const [sink, dishwasher, blocking] = TASKS as [string, string, string];
    const rows = id(page, 'field-task-row');
    const handles = id(page, 'field-task-handle');
    const texts = () => rows.locator('td:nth-child(3) button');
    await expect(texts()).toHaveText([sink, dishwasher, blocking]);
    // One handle a row, each with a name for a screen reader.
    await expect(handles).toHaveCount(3);
    await expect(handles.nth(1)).toHaveAccessibleName(
      `Move ${dishwasher}. Drag, or use the up and down arrow keys.`,
    );
    const puts: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'PUT') puts.push(r.url());
    });

    // ArrowUp on the second row's handle: it is first, saved, and its handle still has the focus.
    let saved = page.waitForResponse(isTaskSave(project));
    await handles.nth(1).focus();
    await page.keyboard.press('ArrowUp');
    expect((await saved).ok()).toBe(true);
    await expect(texts()).toHaveText([dishwasher, sink, blocking]);
    await expect(handles.nth(0)).toBeFocused();
    await expect(handles.nth(0)).toHaveAccessibleName(
      `Move ${dishwasher}. Drag, or use the up and down arrow keys.`,
    );
    expect(await savedOrder(project)).toEqual([dishwasher, sink, blocking]);

    // The first row does not move up: nothing is sent and the order holds.
    const before = puts.length;
    await page.keyboard.press('ArrowUp');
    // The last row does not move down.
    await handles.nth(2).focus();
    await page.keyboard.press('ArrowDown');
    await expect(handles.nth(2)).toBeFocused();
    await expect(texts()).toHaveText([dishwasher, sink, blocking]);
    expect(puts.length).toBe(before);

    // ArrowDown twice on the first row's handle takes it to the end, one place a key.
    await handles.nth(0).focus();
    saved = page.waitForResponse(isTaskSave(project));
    await page.keyboard.press('ArrowDown');
    expect((await saved).ok()).toBe(true);
    await expect(texts()).toHaveText([sink, dishwasher, blocking]);
    await expect(handles.nth(1)).toBeFocused();
    saved = page.waitForResponse(isTaskSave(project));
    await page.keyboard.press('ArrowDown');
    expect((await saved).ok()).toBe(true);
    await expect(texts()).toHaveText([sink, blocking, dishwasher]);
    await expect(handles.nth(2)).toBeFocused();
    expect(await savedOrder(project)).toEqual([sink, blocking, dishwasher]);

    // Saved: the order is there after a reload.
    await openRoughIn(page, project);
    await expect(texts()).toHaveText([sink, blocking, dishwasher]);
  });

  test('AC-EZD-2134-3 Field tasks: without Edit field tasks there is no handle and the keys move nothing', async ({
    page,
    signInAs,
  }) => {
    const { tenant, project } = await taskProject('published');
    const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
    await setPermissions(tenant, crew.membershipId, ['view_projects', 'check_off_tasks'] as never);
    await signInAs(crew.email);
    await openRoughIn(page, project);
    const texts = id(page, 'field-task-row').locator('td:nth-child(3) button');
    await expect(texts).toHaveText(TASKS);
    await expect(id(page, 'field-task-handle')).toHaveCount(0);
    const puts: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'PUT') puts.push(r.url());
    });
    await texts.nth(1).focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(texts).toHaveText(TASKS);
    expect(puts).toEqual([]);
    expect(await savedOrder(project)).toEqual(TASKS);
  });

  test('AC-EZD-2134-2 Send to client: the arrow keys on a selection handle set the order that is sent', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, user.membershipId, [
      'view_projects',
      'edit_model',
      'send_to_client',
    ] as never);
    const sql = harnessSql();
    const item = async (category: string, name: string) =>
      (
        await sql<{ id: string }[]>`
          insert into public.catalog_item (tenant_id, category, name)
          values (${tenant}::uuid, ${category}, ${name}) returning id`
      )[0]!.id;
    const offers = [
      ['Cabinet doors', [await item('cabinets', 'Shaker door'), await item('cabinets', 'Slab door')]],
      ['Backsplash', [await item('tile', 'Subway tile')]],
      ['Hardware', [await item('hardware', 'Bar pull'), await item('hardware', 'Cup pull')]],
    ] as const;
    const s = await signIn(user.email);
    for (const [label, items] of offers) {
      const r = await s.serverDb.rpc('save_finish_offer', {
        p_project: ids.P1,
        p_offer: null as never,
        p_label: label,
        p_items: [...items],
      });
      if (r.error) throw new Error(r.error.message);
    }

    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await id(page, 'header-share').click();
    await expect(id(page, 'send-composer')).toHaveAttribute('data-state', 'ready');
    const rows = id(page, 'send-offer-row');
    const labels = async () =>
      (await rows.locator('label > span:last-child > span:first-child').allTextContents()).map((x) =>
        x.trim(),
      );
    await expect(rows).toHaveCount(3);
    expect(await labels()).toEqual(['Cabinet doors', 'Backsplash', 'Hardware']);
    const handles = id(page, 'send-offer-handle');
    await expect(handles).toHaveCount(3);
    await expect(handles.nth(2)).toHaveAccessibleName(
      'Move Hardware. Drag, or use the up and down arrow keys.',
    );

    // Hardware up twice: one place a key, the focus stays on its handle.
    await handles.nth(2).focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(labels).toEqual(['Cabinet doors', 'Hardware', 'Backsplash']);
    await expect(handles.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect.poll(labels).toEqual(['Hardware', 'Cabinet doors', 'Backsplash']);
    await expect(handles.nth(0)).toBeFocused();
    // The first row does not move up; the last does not move down.
    await page.keyboard.press('ArrowUp');
    await handles.nth(2).focus();
    await page.keyboard.press('ArrowDown');
    await expect(handles.nth(2)).toBeFocused();
    expect(await labels()).toEqual(['Hardware', 'Cabinet doors', 'Backsplash']);
    // Cabinet doors down one: Hardware, Backsplash, Cabinet doors.
    await handles.nth(1).focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(labels).toEqual(['Hardware', 'Backsplash', 'Cabinet doors']);
    await expect(handles.nth(2)).toBeFocused();

    // The order sent is that order.
    for (let i = 0; i < 3; i++) await rows.nth(i).getByTestId('send-offer').check();
    await id(page, 'send-submit').click();
    await expect(id(page, 'send-dialog')).toHaveAttribute('data-send-state', 'sent');
    const link = (await id(page, 'send-copy-link').getAttribute('data-link')) as string;
    await page.goto(new URL(link).pathname);
    const items = id(page, 'client-selections').locator('li[data-offer-id]');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('Hardware');
    await expect(items.nth(1)).toContainText('Backsplash');
    await expect(items.nth(2)).toContainText('Cabinet doors');
  });
});
