// EZD-1413 Field measurements review (S21; AC-EZD-1413-1 "Approving updates the model and lists conflicts",
// AC-EZD-1413-2 "Reject notifies the Foreman with the note"; vault/build/assumptions/EZD-1413.md Settled "Where the
// screen opens", "What Approve changes", "Test numbers"). Local stack, real sign-in. Expected values come from the
// Settled rows and EZD-310's rules: an 11' 9 1/2" (141.5") by 10' (120") room whose back wall (south, +y north) is
// measured 11' 9 1/8" (141.125") keeps the wall's start and moves its end 3/8" back; the room walk then ends 3/8"
// short of the first corner: "Room no longer closes: 3/8" gap at the southwest corner". A Reject with a note sends the
// Foreman a bell item that carries the note.
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { signInAs as signInAsPage } from '../test-harness/e2e/sign-in-as';
import { seedFixtureS } from '../test-harness/projects-fixture';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = { __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] } };

const W = 141.5;
const H = 120;
const ids = {
  south: '7a0d4c55-1413-4e1b-9c33-000000000001',
  east: '7a0d4c55-1413-4e1b-9c33-000000000002',
  north: '7a0d4c55-1413-4e1b-9c33-000000000003',
  west: '7a0d4c55-1413-4e1b-9c33-000000000004',
  room: '7a0d4c55-1413-4e1b-9c33-000000000005',
};

const tid = (page: Page, id: string): Locator => page.getByTestId(id);

async function openReady(page: Page, path: string) {
  await page.goto(path);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
}

function wall(start: Point, end: Point, level: string) {
  const r = createWallData({ start, end, level });
  if (!r.ok) throw new Error(r.reason);
  return r.data;
}

async function measurement(
  tenant: string,
  project: string,
  objectId: string,
  measured: number,
  drawing: number,
  by: string,
): Promise<string> {
  const sql = harnessSql();
  const [row] = await sql<{ id: string }[]>`
    insert into public.field_measurement
      (tenant_id, project_id, object_id, point_a, point_b, measured_value, drawing_value, submitted_by, submitted_at)
    values (${tenant}::uuid, ${project}::uuid, ${objectId}::uuid, '{"x":0,"y":0}',
      ${sql.json({ x: measured, y: 0 })}, ${measured}, ${drawing}, ${by}::uuid, now())
    returning id`;
  await sql`
    insert into public.review_item (tenant_id, project_id, source, source_ref)
    values (${tenant}::uuid, ${project}::uuid, 'field_measure', ${'measurement:' + row!.id})`;
  return row!.id;
}

test.describe('EZD-1413 field measurements review', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-1413 Approve moves the wall and lists the gap; Reject sends the Foreman the note', async ({
    page,
    browser,
    baseURL,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    const fixture = await seedFixtureS(tenant);
    // Settled "Test numbers": tolerance 1/8" in Defaults.
    await harnessSql()`update public.tenant set defaults = ${harnessSql().json({ measurement_tolerance: 0.125 })}
      where id = ${tenant}::uuid`;
    const project = fixture.P1;
    const office = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, office.membershipId, [
      'view_projects',
      'edit_model',
      'approve_field_measurements',
    ] as never);
    const foreman = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, foreman.membershipId, ['view_projects', 'send_field_measurement'] as never);

    // The room is drawn through the editor's edit hook and saved.
    await signInAs(office.email);
    await openReady(page, `/projects/${project}`);
    const floor = (await page.evaluate(() => (window as unknown as Win).__ezdraftEditor.objects())).find(
      (o) => o.type === 'floor',
    )!.id;
    const room = {
      geometry: { boundary: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }] },
      status: 'existing',
      level: floor,
      attributes: newRoomAttributes('Kitchen'),
      closureOverride: null,
    };
    const changes = [
      [ids.south, 'wall', wall({ x: 0, y: 0 }, { x: W, y: 0 }, floor)],
      [ids.east, 'wall', wall({ x: W, y: 0 }, { x: W, y: H }, floor)],
      [ids.north, 'wall', wall({ x: W, y: H }, { x: 0, y: H }, floor)],
      [ids.west, 'wall', wall({ x: 0, y: H }, { x: 0, y: 0 }, floor)],
      [ids.room, 'room', room],
    ].map(([id, type, data]) => ({ id, value: { type, schemaVersion: CURRENT_SCHEMA_VERSION, data } }));
    await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), changes);
    await expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

    const approveId = await measurement(tenant, project, ids.south, 141.125, W, foreman.appUserId);

    // S21 Entry points "Notification when a measurement arrives": the bell (on the Projects page) opens S21 on the
    // editor's Plan view without a page load; its back arrow returns to the tabs and takes the ask off the address.
    await harnessSql()`
      insert into public.notification (tenant_id, user_id, kind, payload, link, project_id)
      values (${tenant}::uuid, ${office.appUserId}::uuid, 'field_measurements_received', '{}'::jsonb,
        ${`/projects/${project}?review=field-measurements`}, ${project}::uuid)`;
    await page.goto('/');
    await tid(page, 'notification-bell').click();
    await expect(tid(page, 'notification-item')).toHaveCount(1, { timeout: 30_000 });
    await tid(page, 'notification-item').click();
    await expect(page).toHaveURL(new RegExp(`/projects/${project}\\?review=field-measurements$`));
    await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await expect(tid(page, 'field-measurements-panel')).toBeVisible();
    await tid(page, 'field-measurements-back').click();
    await expect(tid(page, 'field-measurements-panel')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/projects/${project}$`));

    // The review list's line is the same address, opened as a page load.
    await openReady(page, `/projects/${project}?review=field-measurements`);
    await expect(tid(page, 'field-measurements-panel')).toBeVisible();
    const rows = tid(page, 'field-measurement-row');
    await expect(rows).toHaveCount(1);
    await expect(tid(page, 'field-measurement-delta')).toHaveText('−3/8"');
    await expect(rows.first()).toHaveAttribute('data-tolerance', 'outside');

    // AC-EZD-1413-1: Approve updates the model and lists the conflicts it creates.
    await rows.first().click();
    await expect(tid(page, 'field-measurement-field')).toHaveText('11\' 9 1/8"');
    await expect(tid(page, 'field-measurement-model')).toHaveText('11\' 9 1/2"');
    // S21 Layout: both values dimensioned on the plan, the difference in its tolerance colour.
    await expect(tid(page, 'field-measurement-dim-field-value')).toHaveText('11\' 9 1/8"');
    await expect(tid(page, 'field-measurement-dim-model-value')).toHaveText('dwg 11\' 9 1/2"');
    await expect(tid(page, 'field-measurement-dim-difference')).toHaveText('−3/8"');
    await expect(tid(page, 'field-measurement-dim-difference')).toHaveAttribute('data-tolerance', 'outside');
    // The field line runs from A to B on screen (a level line has no height, so its ends are read, not its box).
    const fieldLine = tid(page, 'field-measurement-dim-field');
    await expect(fieldLine).toHaveAttribute('x1', /^-?[0-9.]+$/);
    const ends = await fieldLine.evaluate((el) => ['x1', 'y1', 'x2', 'y2'].map((k) => Number(el.getAttribute(k))));
    expect(Math.hypot(ends[2]! - ends[0]!, ends[3]! - ends[1]!)).toBeGreaterThan(10);
    await expect(tid(page, 'field-measurements-tolerance')).toContainText('Measurement tolerance1/8"');
    await tid(page, 'field-measurement-approve').click();
    await expect(tid(page, 'field-measurement-conflicts')).toBeVisible({ timeout: 30_000 });
    await expect(tid(page, 'field-measurement-conflict').first()).toHaveAttribute('data-severity', 'error');
    await expect(tid(page, 'field-measurement-conflicts')).toContainText(
      'Room no longer closes: 3/8" gap at the southwest corner',
    );
    const [end] = await harnessSql()<{ x: number; y: number }[]>`
      select (data -> 'geometry' -> 'end' ->> 'x')::float8 as x, (data -> 'geometry' -> 'end' ->> 'y')::float8 as y
      from public.model_object where project_id = ${project}::uuid and object_id = ${ids.south}::uuid`;
    expect(end!.x).toBeCloseTo(141.125, 9);
    expect(end!.y).toBeCloseTo(0, 9);
    const [approved] = await harnessSql()<{ status: string }[]>`
      select status from public.field_measurement where id = ${approveId}::uuid`;
    expect(approved!.status).toBe('approved');

    // AC-EZD-1413-2: Reject needs a note and notifies the Foreman with it.
    const rejectId = await measurement(tenant, project, ids.east, 119.5, H, foreman.appUserId);
    await openReady(page, `/projects/${project}?review=field-measurements`);
    await expect(tid(page, 'field-measurement-row')).toHaveCount(1);
    await tid(page, 'field-measurement-row').first().click();
    await expect(tid(page, 'field-measurement-reject')).toBeDisabled();
    await tid(page, 'field-measurement-reject-note').fill('Recheck at the floor, not the ceiling.');
    await tid(page, 'field-measurement-reject').click();
    await expect(tid(page, 'field-measurements-filter-rejected')).toHaveText('Rejected 1', { timeout: 30_000 });
    const [rejected] = await harnessSql()<{ status: string }[]>`
      select status from public.field_measurement where id = ${rejectId}::uuid`;
    expect(rejected!.status).toBe('rejected');

    const context = await browser.newContext({ baseURL, viewport: { width: 1600, height: 1000 } });
    try {
      const foremanPage = await context.newPage();
      await signInAsPage(foremanPage, foreman.email);
      await foremanPage.goto('/');
      await tid(foremanPage, 'notification-bell').click();
      await expect(tid(foremanPage, 'notification-item')).toHaveCount(1, { timeout: 30_000 });
      await expect(tid(foremanPage, 'notification-item-title')).toHaveText(/^Field measurement rejected: /);
      await expect(tid(foremanPage, 'notification-item-note')).toHaveText('“Recheck at the floor, not the ceiling.”');
    } finally {
      await context.close();
    }
  });
});
