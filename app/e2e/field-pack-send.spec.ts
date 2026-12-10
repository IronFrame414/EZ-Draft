// EZD-1407 (AC-EZD-1407-1 "A flagged conflict notifies the office"; AC-EZD-1407-2 "a sent measurement does not change
// the model"; S17 Controls "Send measurement ... Toast "Sent to office for approval" ... Queued offline", "Flag
// conflict to office ... notifies office. Queued offline"; Permissions "Controls the user lacks are hidden";
// Decision 5 "Crew ticks all but Send field measurement"; board S17Field; vault/build/assumptions/EZD-1407.md Settled
// "Who the office is", "Offline", "Permissions", "Wording"). Members of a company of its own (never tenant 1) open a
// pack whose kitchen has SB36 on the back wall (field-pack/measure-test-model.ts: its front corners (15, 24) and
// (51, 24) are 36" apart), tap the two corners on the Measure tab and type 36 1/4" (36.25, a delta of 0.25).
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
import { M_SB36, measureObjects } from '../src/field-pack/measure-test-model';
import { seedFieldPack } from './fixtures/field-pack';

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

async function setup(phone: string[]) {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const floor = crypto.randomUUID();
  const seeded = await seedFieldPack(harnessSql(), {
    tenantId: tenant,
    projectId: project,
    rooms: ['Kitchen'],
    floor,
    objects: measureObjects(floor),
  });
  await harnessSql()`update public.tenant set defaults = ${harnessSql().json({ measurement_tolerance: 0.125 })}
    where id = ${tenant}::uuid`;
  const member = async (permissions: string[]) => {
    const m = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
    await setPermissions(tenant, m.membershipId, permissions as never);
    return m;
  };
  const crew = await member(phone);
  // The office: one member who edits the model, one who approves field measurements.
  const editor = await member(['view_projects', 'edit_model']);
  const approver = await member(['view_projects', 'approve_field_measurements']);
  return { project, crew, editor, approver, issueId: seeded.issueId, versionId: seeded.versionId };
}

// A tap on the Measure canvas at model inches (x, y up), a little off the point so the snap has work to do.
async function tapAt(page: Page, x: number, y: number) {
  const at = await page.getByTestId('measure-svg').evaluate(
    (svg, p) => {
      const s = svg as SVGSVGElement;
      const pt = s.createSVGPoint();
      pt.x = p.x;
      pt.y = -p.y;
      const m = s.getScreenCTM();
      if (m === null) throw new Error('no screen matrix');
      const out = pt.matrixTransform(m);
      return { x: out.x, y: out.y };
    },
    { x, y },
  );
  await page.mouse.click(at.x + 2, at.y - 2);
}

async function measureSb36(page: Page, project: string) {
  await page.goto(`/projects/${project}/field`);
  await expect(page.getByTestId('offline-icon')).toHaveAttribute('data-state', 'cached', { timeout: 20_000 });
  await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: 'Kitchen', exact: true }).click();
  await page.getByRole('tab', { name: 'Measure' }).click();
  await expect(page.getByTestId('measure-svg')).toBeVisible();
  await tapAt(page, 15, 24);
  await expect(page.getByTestId('measure-point-a')).toHaveAttribute('data-x', '15');
  await tapAt(page, 51, 24);
  await expect(page.getByTestId('measure-point-b')).toHaveAttribute('data-x', '51');
  await page.getByTestId('measured-field').fill('36 1/4"');
  await expect(page.getByTestId('measure-value')).toHaveText('36 1/4"');
}

const notes = async (project: string, userId: string, kind: string) =>
  (
    await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.notification
      where project_id = ${project}::uuid and user_id = ${userId}::uuid and kind = ${kind}`
  )[0]!.n;

const model = async (project: string) => ({
  objects: await harnessSql()`
    select object_id, data, updated_seq, deleted, updated_at from public.model_object
    where project_id = ${project}::uuid order by object_id`,
  versions: await harnessSql()`
    select id, model_json, version_no from public.model_version where project_id = ${project}::uuid order by id`,
});

test.describe('EZD-1407 Send measurement and Flag conflict', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-1407-2 a sent measurement reaches the office and does not change the model',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      const s = await setup([...CREW, 'send_field_measurement']);
      const before = await model(s.project);
      await signInAs(s.crew.email);
      await measureSb36(page, s.project);

      const send = page.getByRole('button', { name: 'Send measurement' });
      const flag = page.getByRole('button', { name: 'Flag conflict' });
      await expect(send).toBeVisible();
      await expect(flag).toBeVisible();
      await page.getByLabel('Note (optional)').fill('Wide at the top');
      await send.click();
      await expect(page.getByText('Sent to office for approval')).toBeVisible();
      // The note is cleared for the next one.
      await expect(page.getByLabel('Note (optional)')).toHaveValue('');

      const rows = () => harnessSql()<
        {
          status: string;
          object_id: string | null;
          measured_value: string;
          drawing_value: string;
          note: string | null;
          submitted_by: string;
          base_version_id: string;
          field_pack_issue_id: string;
          point_a: { x: number; y: number };
          point_b: { x: number; y: number };
        }[]
      >`select status, object_id, measured_value, drawing_value, note, submitted_by, base_version_id,
          field_pack_issue_id, point_a, point_b
        from public.field_measurement where project_id = ${s.project}::uuid`;
      await expect.poll(async () => (await rows()).length, { timeout: 20_000 }).toBe(1);
      const [m] = await rows();
      expect(m).toMatchObject({
        status: 'pending',
        object_id: M_SB36,
        note: 'Wide at the top',
        submitted_by: s.crew.appUserId,
        base_version_id: s.versionId,
        field_pack_issue_id: s.issueId,
        point_a: { x: 15, y: 24 },
        point_b: { x: 51, y: 24 },
      });
      expect(Number(m!.measured_value)).toBe(36.25);
      expect(Number(m!.drawing_value)).toBe(36);

      // The model is exactly as it was; no conflict pin was made (the two buttons are separate).
      expect(await model(s.project)).toEqual(before);
      expect(await harnessSql()`select id from public.field_pin where project_id = ${s.project}::uuid`).toEqual([]);
      // The office member who approves measurements is notified; the sender is not.
      expect(await notes(s.project, s.approver.appUserId, 'field_measurements_received')).toBe(1);
      expect(await notes(s.project, s.crew.appUserId, 'field_measurements_received')).toBe(0);
      expect(await notes(s.project, s.editor.appUserId, 'field_conflict')).toBe(0);
    },
  );

  test(
    'AC-EZD-1407-1 a conflict flagged offline by a crew member notifies the office on reconnect',
    { tag: ['@phone'] },
    async ({ page, signInAs, network }) => {
      test.setTimeout(120_000);
      // The Crew preset: Flag conflict, no Send field measurement.
      const s = await setup(CREW);
      const before = await model(s.project);
      await signInAs(s.crew.email);
      await measureSb36(page, s.project);
      await expect(page.getByRole('button', { name: 'Send measurement' })).toHaveCount(0);
      const flag = page.getByRole('button', { name: 'Flag conflict' });
      await expect(flag).toBeVisible();

      const pins = () => harnessSql()<
        {
          kind: string;
          status: string;
          object_id: string | null;
          measured: string;
          drawing: string;
          delta: string;
          note: string | null;
          created_by: string;
          xy: { x: number; y: number };
        }[]
      >`select kind, status, object_id, measured, drawing, delta, note, created_by, xy
        from public.field_pin where project_id = ${s.project}::uuid`;

      await network.set(page, 'off');
      await page.getByLabel('Note (optional)').fill('Sink base does not fit');
      await flag.click();
      await expect(page.getByText("Saved on this phone. It will send when you're back online.")).toBeVisible();
      expect(await pins()).toEqual([]);
      expect(await notes(s.project, s.editor.appUserId, 'field_conflict')).toBe(0);

      await network.set(page, 'on');
      await expect.poll(async () => (await pins()).length, { timeout: 30_000 }).toBe(1);
      const [pin] = await pins();
      expect(pin).toMatchObject({
        kind: 'conflict',
        status: 'open',
        object_id: M_SB36,
        note: 'Sink base does not fit',
        created_by: s.crew.appUserId,
        xy: { x: 33, y: 24 },
      });
      expect(Number(pin!.measured)).toBe(36.25);
      expect(Number(pin!.drawing)).toBe(36);
      expect(Number(pin!.delta)).toBe(0.25);
      // The office member who edits the model is notified once; the sender and the approver are not.
      expect(await notes(s.project, s.editor.appUserId, 'field_conflict')).toBe(1);
      expect(await notes(s.project, s.crew.appUserId, 'field_conflict')).toBe(0);
      expect(await notes(s.project, s.approver.appUserId, 'field_conflict')).toBe(0);
      // The review pill counts it.
      expect(
        await harnessSql()`select open_items_count from public.project where id = ${s.project}::uuid`,
      ).toEqual([{ open_items_count: 1 }]);
      expect(await model(s.project)).toEqual(before);
    },
  );

  test(
    'a member with neither switch sees neither button',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const s = await setup(['view_projects']);
      await signInAs(s.crew.email);
      await measureSb36(page, s.project);
      await expect(page.getByRole('button', { name: 'Save PDF' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Send measurement' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Flag conflict' })).toHaveCount(0);
      await expect(page.getByLabel('Note (optional)')).toHaveCount(0);
    },
  );
});
