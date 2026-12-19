// EZD-2173 (accessibility audit 2026-12-17 N5 and A17; AC-EZD-2173-1, AC-EZD-2173-2, AC-EZD-2173-3;
// vault/build/assumptions/EZD-2173.md). On the iPad profile (1180 x 820, touch):
// - AC-EZD-2173-1: with no cabinet run, a tap on a Boxes row with no wall selected adds nothing and says to select a
//   wall; with the wall selected (a tap on it), Enter on a row, and a tap on a row, start a run on that wall holding
//   that box, as a drag onto the wall does (EZD-2155). The project gets one 117 1/2" wall from (0, 0) to (117.5, 0),
//   its thickness to the right, and no room, so the run stands on its left face from the wall's start: the run starts
//   at (0, 0) and holds B24 ("Base, 1 door", 24" wide), 0 to 24 along it (worked by hand in
//   src/editor/cabinets/cabinet-start.test.ts).
// - AC-EZD-2173-2: the office Field tasks list shows up and down buttons on each row (Send to client's words, "Move
//   {task} up"), and a tap on one moves the task, saved as a drag saves it (the phase's positions in the database).
//   On the desktop profile the buttons are not shown.
// Each test makes its own company (never tenant 1). Seeds and helpers are copies of ezd-2155-cabinet-start.spec.ts,
// ezd-2134-arrow-key-order.spec.ts and ezd-2132-ipad-touch-targets.spec.ts. No live service is called (CLAUDE.md
// rule 5). No import.meta or __dirname (L-017).
// AC-EZD-2173-4 (the gate passes): the gate's e2e step runs this file on the iPad and desktop projects.
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  expectTouchTargets,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { seedFieldPack } from './fixtures/field-pack';

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);

type Obj = { id: string; type: string; data: Record<string, unknown> };
type View = { x: number; y: number; ppi: number };
type Window2 = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftPlan: {
    handle: {
      setView(v: View): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
  __ezdraftSelection: { ids(): string[] };
};

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
const objects = (page: Page, type: string) =>
  page.evaluate(
    (t) => (window as unknown as Window2).__ezdraftEditor.objects().filter((o) => o.type === t),
    type,
  );
const counts = async (page: Page) => [
  (await objects(page, 'cabinet_run')).length,
  (await objects(page, 'cabinet_box')).length,
];
const planSelection = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());

async function openLeftPanel(page: Page, open: boolean): Promise<void> {
  const toggle = id(page, 'left-panel-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.tap();
  await expect(toggle).toHaveAttribute('aria-expanded', String(open));
}

// Seeds the one wall; returns its id.
async function seedWall(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((x) => x.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 117.5, y: 0 },
    level,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall data');
  const wallId = crypto.randomUUID();
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [{ id: wallId, value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } }],
  );
  expect(done.length).toBeGreaterThan(0);
  return wallId;
}

// The page point of a model point (view: model (0,0) at region px (128, 384), 8/3 px per inch; as measure.spec.ts).
async function planPoint(page: Page, x: number, y: number) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
  const region = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!region) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: region.x + s.x, y: region.y + s.y };
}

// Taps the wall through the empty cabinet screen (the left panel closed, so nothing covers the plan), which selects it.
async function tapWall(page: Page, wallId: string) {
  await openLeftPanel(page, false);
  const at = await planPoint(page, 60, -2);
  await page.touchscreen.tap(at.x, at.y);
  await expect.poll(() => planSelection(page)).toEqual([wallId]);
  await openLeftPanel(page, true);
}

async function expectRunStarted(page: Page, wallId: string) {
  await expect(id(page, 'cabinet-run-empty')).toHaveCount(0);
  await expect(id(page, 'cabinet-run-name')).toHaveText('Run 1');
  await expect(id(page, 'cabinet-run-counts')).toHaveText('1 box · 0 fillers');
  expect(await counts(page)).toEqual([1, 1]);
  const [run] = await objects(page, 'cabinet_run');
  const [box] = await objects(page, 'cabinet_box');
  const geometry = run?.data.geometry as { hostWallId: string; start: { x: number; y: number } };
  expect(geometry.hostWallId).toBe(wallId);
  expect(geometry.start.x).toBeCloseTo(0, 9);
  expect(geometry.start.y).toBeCloseTo(0, 9);
  expect((run?.data.attributes as { base: string[] }).base).toEqual([box?.id]);
  expect(box?.data.attributes).toMatchObject({ code: 'B24', boxType: 'base', width: 24 });
  // The plan's wall selection is used up, as after a drop.
  await expect.poll(() => planSelection(page)).toEqual([]);
}

// ---- Field tasks: a Kitchen with three Rough-in drafts at positions 0, 1, 2 (ezd-2134-arrow-key-order.spec.ts).
const TASKS = ['Move the sink drain', 'Run the dishwasher circuit', 'Add blocking for wall cabinets'];

async function taskProject() {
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
        'draft')`;
  const office = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, office.membershipId, ['view_projects', 'edit_field_tasks'] as never);
  return { project, email: office.email };
}

async function savedOrder(project: string): Promise<string[]> {
  const rows = await harnessSql()<{ text_en: string }[]>`
    select text_en from public.field_task where project_id = ${project}::uuid order by position, id`;
  return rows.map((r) => r.text_en);
}

async function openRoughIn(page: Page, project: string, touch: boolean) {
  await page.goto(`/projects/${project}`);
  await expectEditorReady(page);
  if (touch) await openLeftPanel(page, true);
  await id(page, 'left-panel-tab-tasks').click();
  await expect(id(page, 'field-tasks-panel')).toBeVisible();
  await page.locator('[data-testid="field-tasks-phase"][data-phase="Rough-in"]').click();
  await expect(id(page, 'field-task-row')).toHaveCount(3);
  // On touch the left panel lies over the board; closed, the board's rows are clear to tap.
  if (touch) await openLeftPanel(page, false);
}

const isTaskSave = (project: string) => (r: { url(): string; request(): { method(): string } }) =>
  r.request().method() === 'PUT' && new URL(r.url()).pathname.includes(project);

test.describe('EZD-2173 library row tap and task up and down buttons', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2173-1 AC-EZD-2173-3 a Boxes row tap or Enter with the wall selected and no run starts a run on that wall',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const project = (await seedFixtureS(tenant)).P1;
      const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
      await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
      await signInAs(user.email);
      await openReady(page, project);
      const wallId = await seedWall(page);
      await saved(page);

      await page.locator('[data-rail-tool="cabinets"]').tap();
      await expect(id(page, 'cabinet-run-empty')).toHaveText('Drag boxes or Auto-fill run');
      await openLeftPanel(page, true);
      const row = id(page, 'cabinet-library-row').first();
      await expect(row).toContainText('Base, 1 door');

      // No wall selected: a tap adds nothing and says to select one.
      await row.tap();
      await expect(id(page, 'cabinet-library-need-wall')).toHaveText('Select a wall, then Auto-fill run');
      expect(await counts(page)).toEqual([0, 0]);
      // The rows a tap starts a run with are 44 px tap areas (11 Accessibility).
      await expectTouchTargets(page, id(page, 'cabinet-library-boxes'));

      // The wall tapped, Enter on the row: a run on that wall with the B24, one undo step.
      await tapWall(page, wallId);
      await expect(id(page, 'cabinet-library-need-wall')).toHaveCount(0);
      await row.focus();
      await page.keyboard.press('Enter');
      await expectRunStarted(page, wallId);
      await saved(page);
      await page.keyboard.press('ControlOrMeta+z');
      await expect(id(page, 'cabinet-run-empty')).toBeVisible();
      expect(await counts(page)).toEqual([0, 0]);

      // A tap on the row with the wall selected does the same.
      await tapWall(page, wallId);
      await id(page, 'cabinet-library-row').first().tap();
      await expectRunStarted(page, wallId);
      await saved(page);
    },
  );

  test(
    'AC-EZD-2173-2 AC-EZD-2173-3 on touch each task row has up and down buttons; a tap moves the task and saves the order',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      const { project, email } = await taskProject();
      await signInAs(email);
      await openRoughIn(page, project, true);
      const [sink, dishwasher, blocking] = TASKS as [string, string, string];
      const rows = id(page, 'field-task-row');
      const texts = () => rows.locator('td:nth-child(3) button');
      const up = id(page, 'field-task-up');
      const down = id(page, 'field-task-down');
      await expect(texts()).toHaveText([sink, dishwasher, blocking]);
      await expect(up).toHaveCount(3);
      await expect(down).toHaveCount(3);
      for (const b of [up, down]) for (let i = 0; i < 3; i++) await expect(b.nth(i)).toBeVisible();
      await expect(up.nth(1)).toHaveAccessibleName(`Move ${dishwasher} up`);
      await expect(down.nth(1)).toHaveAccessibleName(`Move ${dishwasher} down`);
      await expect(up.first()).toBeDisabled();
      await expect(down.last()).toBeDisabled();
      // Each is a 44 px tap area (11 Accessibility).
      for (let i = 0; i < 3; i++) await expectTouchTargets(page, id(page, 'field-task-move').nth(i));

      // Down on the first task: it is second, saved.
      let save = page.waitForResponse(isTaskSave(project));
      await down.first().tap();
      expect((await save).ok()).toBe(true);
      await expect(texts()).toHaveText([dishwasher, sink, blocking]);
      expect(await savedOrder(project)).toEqual([dishwasher, sink, blocking]);

      // Up on the last task: it is second, saved.
      save = page.waitForResponse(isTaskSave(project));
      await up.last().tap();
      expect((await save).ok()).toBe(true);
      await expect(texts()).toHaveText([dishwasher, blocking, sink]);
      expect(await savedOrder(project)).toEqual([dishwasher, blocking, sink]);

      // After a reload the saved order is shown.
      await openRoughIn(page, project, true);
      await expect(texts()).toHaveText([dishwasher, blocking, sink]);
    },
  );

  test('AC-EZD-2173-2 on desktop the task rows show no up and down buttons; the handle is as before', async ({
    page,
    signInAs,
  }) => {
    const { project, email } = await taskProject();
    await signInAs(email);
    await openRoughIn(page, project, false);
    await expect(id(page, 'field-task-handle')).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await expect(id(page, 'field-task-up').nth(i)).toBeHidden();
      await expect(id(page, 'field-task-down').nth(i)).toBeHidden();
    }
  });
});
