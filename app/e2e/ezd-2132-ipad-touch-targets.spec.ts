// EZD-2132 (AC-EZD-2132-1, AC-EZD-2132-2, AC-EZD-2132-3; a11y audit 2026-12-11 A15; 11 Non-functional requirements
// "iPad touch targets at least 44 px"): on the iPad profile (1180 x 820, touch) every control of the office Field
// tasks, Field measurements, Field conflicts, Electrical, Detail editor, Sheets, Cleanup and user dialog panels named
// in the ticket has a tap area of at least 44 x 44 px, measured with the repo's expectTouchTargets over each panel
// (a panel taller than the screen is checked region by region, as EZD-2003's spec does). The Field tasks, Cleanup and
// Detail editor tick boxes and the Detail editor NTS switch keep their drawn size and take taps in an invisible
// 44 px area on touch only.
// The desktop test reads a few of the same controls with a mouse; the sizes are worked out from the style files as
// they were before this ticket (each is written out where it is checked).
// Every test makes its own company (never tenant 1). AI runs in stub mode (CLAUDE.md rule 5). Seeds are copies of
// field-tasks-screen, field-measurements-review, field-conflicts, version-cleanup, electrical, detail-editor,
// sheets-screen and settings-users specs. No import.meta or __dirname (L-017).
// AC-EZD-2132-4 (the gate passes): the gate's e2e step runs this file on the ipad-landscape and desktop projects,
// after its test step ran src/styles/ezd-2132-touch-css.test.ts.
import { randomUUID } from 'node:crypto';
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { signIn } from '../test-harness/rls/fixtures';
import { addUser } from '../test-harness/users/fixtures';
import { TOUCH_TARGET_SELECTOR } from '../test-harness/touch-targets';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { seedFieldPack } from './fixtures/field-pack';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftPlan: {
    handle: { modelToScreen(p: { x: number; y: number }): { x: number; y: number }; fit(): void };
  };
};

const tid = (page: Page, id: string): Locator => page.getByTestId(id);
const REGION_ATTR = 'data-ezd2132-region';
// A region is at most this tall, so centred in the shortest scrolling list here (the Electrical panel's, about 370 px
// on the iPad screen with a circuit picked) it is whole on the screen.
const REGION_MAX = 300;

// Checks every visible control under `root` with expectTouchTargets, region by region; returns the count checked
// (ezd-2003-ipad-touch-targets.spec.ts's helper, with one addition). A control that sits straight inside a box taller
// than a region (a row of a long scrolling list, say) has no region that can be brought whole onto the screen; it is
// brought to the middle of the screen and measured on its own: on screen, a box of at least 44 x 44 px, found at its
// centre and 21.5 px from the centre to the left, right, top and bottom (a 44 px area reaches 22 px each way).
const LONE_ATTR = 'data-ezd2132-lone';
async function expectAllTouchTargets(page: Page, root: Locator): Promise<number> {
  const { total, regions, lone } = await root.evaluate(
    (rootEl, { selector, attr, loneAttr, max }) => {
      const visible = (el: Element) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return !(
          cs.display === 'none' ||
          cs.visibility === 'hidden' ||
          r.width <= 0 ||
          r.height <= 0
        );
      };
      const targets = Array.from(rootEl.querySelectorAll(selector)).filter(visible);
      // A box's height with what scrolls inside it: a short box with a long scrolling list is not one region.
      const tall = (el: Element) => Math.max(el.getBoundingClientRect().height, el.scrollHeight);
      const chosen = new Set<Element>();
      const alone: Element[] = [];
      for (const t of targets) {
        let region: Element = t.parentElement ?? rootEl;
        if (tall(region) > max) {
          alone.push(t);
          continue;
        }
        let up = region.parentElement;
        while (up && rootEl.contains(up) && tall(up) <= max) {
          region = up;
          up = up.parentElement;
        }
        chosen.add(region);
      }
      // Keep the outermost regions only, so no control is checked twice.
      const outer = [...chosen].filter((r) => ![...chosen].some((o) => o !== r && o.contains(r)));
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
      document.querySelectorAll(`[${loneAttr}]`).forEach((e) => e.removeAttribute(loneAttr));
      outer.forEach((r, i) => r.setAttribute(attr, String(i)));
      // A lone control inside a region is measured with the region; the rest on their own.
      const single = alone.filter((t) => !outer.some((r) => r.contains(t)));
      single.forEach((t, i) => t.setAttribute(loneAttr, String(i)));
      return { total: targets.length, regions: outer.length, lone: single.length };
    },
    { selector: TOUCH_TARGET_SELECTOR, attr: REGION_ATTR, loneAttr: LONE_ATTR, max: REGION_MAX },
  );
  expect(total, 'controls on the panel').toBeGreaterThan(0);
  let checked = 0;
  for (let i = 0; i < regions; i++) {
    const region = page.locator(`[${REGION_ATTR}="${i}"]`);
    await region.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    // Right after a scroll the touch browser draws the list's scroll bar over its right edge for a moment, and a
    // point under it finds the list, not the control (a 44 px button read 43). The same full check is repeated
    // until the bar has faded; a control that is really too small still fails when the time is up.
    await expect(async () => {
      checked += await expectTouchTargets(page, region);
    }).toPass({ timeout: 5000 });
  }
  for (let i = 0; i < lone; i++) {
    const failure = await page.locator(`[${LONE_ATTR}="${i}"]`).evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      const name = el.getAttribute('aria-label') || (el.textContent ?? '').trim().slice(0, 20);
      const what = `${el.tagName} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`;
      if (r.left < 0 || r.top < 0 || r.right > window.innerWidth || r.bottom > window.innerHeight)
        return `${what} outside viewport`;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const hit = (x: number, y: number) => {
        const found = document.elementFromPoint(x, y);
        return found !== null && el.contains(found);
      };
      if (!hit(cx, cy)) return `${what} covered at center`;
      // Its box is at least 44 px each way and nothing covers it up to half a pixel from each edge of a 44 px area
      // (elementFromPoint rounds a point at the very edge onto the neighbour; EZD-1936).
      const reach = 21.5;
      const ok =
        r.width >= 44 &&
        r.height >= 44 &&
        hit(cx - reach, cy) &&
        hit(cx + reach, cy) &&
        hit(cx, cy - reach) &&
        hit(cx, cy + reach);
      return ok ? '' : `${what} tap area under 44 px`;
    });
    expect(failure, 'touch target').toBe('');
    checked += 1;
  }
  expect(checked, 'every control was checked').toBe(total);
  return checked;
}

// On a touch screen the left panel starts folded and, open, lies over the canvas (EZD-2029).
async function openLeftPanel(page: Page, open: boolean): Promise<void> {
  const toggle = tid(page, 'left-panel-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', String(open));
}

const sizeOf = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
// Whether a point `dx` px right of an element's centre (and `dy` px below it) finds the element.
const tapFinds = (l: Locator, dx: number, dy: number) =>
  l.evaluate(
    (el, d) => {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      const found = document.elementFromPoint(
        r.left + r.width / 2 + d.dx,
        r.top + r.height / 2 + d.dy,
      );
      return found !== null && el.contains(found);
    },
    { dx, dy },
  );
// A 44 px area reaches 22 px from the centre; 20 px is inside it and outside every drawn tick box and switch here.
const AROUND = [
  [0, 20],
  [0, -20],
  [20, 0],
  [-20, 0],
] as const;

// AC-2: the control keeps its drawn size (under 44 px) and takes a tap 20 px from its centre in each direction.
// A null size is a box drawn by the browser (no size in our CSS): it only has to be under 44 px.
async function expectHitArea(
  l: Locator,
  width: number | null,
  height: number | null,
  what: string,
) {
  const size = await sizeOf(l);
  if (width === null) expect(size.width, `${what} width`).toBeLessThan(44);
  else expect(size.width, `${what} width`).toBe(width);
  if (height === null) expect(size.height, `${what} height`).toBeLessThan(44);
  else expect(size.height, `${what} height`).toBe(height);
  for (const [dx, dy] of AROUND)
    expect(await tapFinds(l, dx, dy), `${what} tap at ${dx},${dy}`).toBe(true);
}
// AC-3: with a mouse the control has the same drawn size and takes no tap outside it.
async function expectNoHitArea(l: Locator, width: number, height: number, what: string) {
  const size = await sizeOf(l);
  expect(size.width, `${what} width`).toBe(width);
  expect(size.height, `${what} height`).toBe(height);
  expect(await tapFinds(l, 0, 0), `${what} tap at its centre`).toBe(true);
  for (const [dx, dy] of AROUND)
    expect(await tapFinds(l, dx, dy), `${what} tap at ${dx},${dy}`).toBe(false);
}

// ---- Field tasks: a Kitchen with three draft tasks (two in Rough-in) and one published, and an issued pack.
async function tasksCompany() {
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
  await seedFieldPack(sql, { tenantId: tenant, projectId: project, rooms: ['Kitchen'] });
  for (const [text, ph, phPos, pos, status] of [
    ['Remove the base cabinets', 'Demo', 0, 0, 'published'],
    ['Move the sink drain', 'Rough-in', 1, 0, 'draft'],
    ['Run the dishwasher circuit', 'Rough-in', 1, 1, 'draft'],
  ] as const)
    await sql`insert into public.field_task
      (tenant_id, project_id, room_id, room, phase, phase_position, position, text_en, status)
      values (${tenant}::uuid, ${project}::uuid, ${kitchen}::uuid, 'Kitchen', ${ph}, ${phPos}, ${pos}, ${text},
        ${status})`;
  const office = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, office.membershipId, ['view_projects', 'edit_field_tasks'] as never);
  return { project, email: office.email };
}

async function openTasks(page: Page, project: string, touch: boolean) {
  await page.goto(`/projects/${project}`);
  await expectEditorReady(page);
  if (touch) await openLeftPanel(page, true);
  await tid(page, 'left-panel-tab-tasks').click();
  await expect(tid(page, 'field-tasks-panel')).toBeVisible();
  await page.locator('[data-testid="field-tasks-phase"][data-phase="Rough-in"]').click();
  await expect(tid(page, 'field-tasks-title')).toHaveText('Kitchen · Rough-in');
}

// ---- Field measurements and conflicts: fixture S with a drawn room, one measurement and one conflict pin.
const ROOM = { w: 141.5, h: 120 };
function wall(start: Point, end: Point, level: string) {
  const r = createWallData({ start, end, level });
  if (!r.ok) throw new Error(r.reason);
  return r.data;
}

async function reviewCompany() {
  const tenant = await createTenant();
  const project = (await seedFixtureS(tenant)).P1;
  const office = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, office.membershipId, [
    'view_projects',
    'edit_model',
    'approve_field_measurements',
  ] as never);
  const foreman = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, foreman.membershipId, [
    'view_projects',
    'send_field_measurement',
    'flag_conflict',
  ] as never);
  const sql = harnessSql();
  const [pin] = await sql<{ id: string }[]>`
    insert into public.field_pin (tenant_id, project_id, xy, kind, note, measured, drawing, delta, created_by,
      created_at)
    values (${tenant}::uuid, ${project}::uuid, ${sql.json({ x: 120, y: 48 })}, 'conflict',
      'Sink base is wider than drawn', 36.25, 36, 0.25, ${foreman.appUserId}::uuid, now())
    returning id`;
  await sql`select private.add_review_item(${project}::uuid, 'field_conflict', ${pin!.id})`;
  return { tenant, project, email: office.email, foreman: foreman.appUserId };
}

// The room is drawn through the editor's edit hook and saved; its south wall is then measured 3/8" short.
async function drawRoomAndMeasure(
  page: Page,
  c: { tenant: string; project: string; foreman: string },
) {
  await page.goto(`/projects/${c.project}`);
  await expectEditorReady(page);
  const floor = (
    await page.evaluate(() => (window as unknown as Win).__ezdraftEditor.objects())
  ).find((o) => o.type === 'floor')!.id;
  const { w, h } = ROOM;
  const south = randomUUID();
  const room = {
    geometry: {
      boundary: [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
      ],
    },
    status: 'existing',
    level: floor,
    attributes: newRoomAttributes('Kitchen'),
    closureOverride: null,
  };
  const changes = [
    [south, 'wall', wall({ x: 0, y: 0 }, { x: w, y: 0 }, floor)],
    [randomUUID(), 'wall', wall({ x: w, y: 0 }, { x: w, y: h }, floor)],
    [randomUUID(), 'wall', wall({ x: w, y: h }, { x: 0, y: h }, floor)],
    [randomUUID(), 'wall', wall({ x: 0, y: h }, { x: 0, y: 0 }, floor)],
    [randomUUID(), 'room', room],
  ].map(([id, type, data]) => ({
    id,
    value: { type, schemaVersion: CURRENT_SCHEMA_VERSION, data },
  }));
  await page.evaluate((ch) => (window as unknown as Win).__ezdraftEditor.edit(ch), changes);
  await expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
  const sql = harnessSql();
  const [row] = await sql<{ id: string }[]>`
    insert into public.field_measurement
      (tenant_id, project_id, object_id, point_a, point_b, measured_value, drawing_value, submitted_by,
        submitted_at)
    values (${c.tenant}::uuid, ${c.project}::uuid, ${south}::uuid, '{"x":0,"y":0}',
      ${sql.json({ x: 141.125, y: 0 })}, 141.125, ${w}, ${c.foreman}::uuid, now())
    returning id`;
  await sql`
    insert into public.review_item (tenant_id, project_id, source, source_ref)
    values (${c.tenant}::uuid, ${c.project}::uuid, 'field_measure', ${'measurement:' + row!.id})`;
}

// ---- Cleanup sheet: fixture S with three working versions due for cleanup.
async function cleanupCompany() {
  const tenant = await createTenant();
  const project = (await seedFixtureS(tenant)).P1;
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  for (const days of [40, 35, 31])
    await harnessSql()`
      insert into public.model_version
        (project_id, tenant_id, model_json, schema_version, cause, created_at, cleanup_shown_at)
      values (${project}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1, 'stop_editing',
        now() - make_interval(days => ${days}), now() - interval '2 days')`;
  return { project, email: user.email };
}

// ---- Electrical: fixture S with two rooms, Panel A (with a load calc), two circuits and two devices, written
// through the editor's edit hook (a copy of electrical.spec.ts).
const EL = {
  panel: '6a012132-0000-4000-8000-000000000001',
  kitchen: '6a012132-0000-4000-8000-000000000002',
  family: '6a012132-0000-4000-8000-000000000003',
  device: '6a012132-0000-4000-8000-000000000011',
  device2: '6a012132-0000-4000-8000-000000000012',
  c12: '6a012132-0000-4000-8000-000000000112',
  c24: '6a012132-0000-4000-8000-000000000124',
};
const DEVICE_AT = { x: 70, y: 80 };

async function electricalCompany() {
  const tenant = await createTenant();
  const project = (await seedFixtureS(tenant)).P1;
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  return { project, email: user.email };
}

async function seedElectrical(page: Page) {
  await page.evaluate(
    ({ v, ids, at }) => {
      const hook = (window as unknown as Win).__ezdraftEditor;
      const floor = hook.objects().find((o) => o.type === 'floor')!.id;
      const value = (type: string, data: Record<string, unknown>) => ({
        type,
        schemaVersion: v,
        data,
      });
      const room = (name: string, x: number) =>
        value('room', {
          geometry: {
            boundary: [
              { x, y: 0 },
              { x: x + 140, y: 0 },
              { x: x + 140, y: 168 },
              { x, y: 168 },
            ],
          },
          status: 'existing',
          level: floor,
          attributes: {
            name,
            floorLevel: 0,
            photos: [],
            roomType: null,
            floorFinish: '',
            ceilingType: null,
            ceiling: null,
          },
          closureOverride: null,
        });
      const device = (x: number, kind: string, circuit: string | null) =>
        value('device', {
          geometry: { point: { x, y: at.y } },
          // Existing, so the plan's Existing view (the one a project opens in) draws them.
          status: 'existing',
          level: floor,
          attributes: { kind, circuit, protection: null },
        });
      const circuit = (space: number, name: string, breaker: number, load: number) =>
        value('circuit', {
          status: 'new',
          level: floor,
          attributes: {
            panel: ids.panel,
            space,
            poles: 1,
            name,
            breaker,
            protection: null,
            dedicated: false,
            load,
          },
        });
      hook.edit([
        { id: ids.kitchen, value: room('Kitchen', 0) },
        { id: ids.family, value: room('Family room', 140) },
        {
          id: ids.panel,
          value: value('panel', {
            geometry: { point: { x: 5, y: 5 } },
            status: 'existing',
            level: floor,
            attributes: {
              name: 'Panel A',
              parentPanel: null,
              serviceSize: 200,
              mainBreaker: 200,
              spaces: 40,
              loadCalc: {
                method: 'standard',
                floorAreaSqFt: 2450,
                smallApplianceCircuits: 2,
                laundryCircuits: 1,
                loads: [
                  { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
                  { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
                  { id: 'rng', name: 'Range', kind: 'range', va: 12000 },
                ],
                overrides: {},
              },
            },
          }),
        },
        { id: ids.c12, value: circuit(12, 'Small appl. 1', 20, 1500) },
        { id: ids.c24, value: circuit(24, 'Kitchen lighting', 15, 171) },
        { id: ids.device, value: device(at.x, 'smoke_co_detector', ids.c24) },
        { id: ids.device2, value: device(210, 'co_detector', null) },
      ]);
    },
    { v: CURRENT_SCHEMA_VERSION, ids: EL, at: DEVICE_AT },
  );
}

async function openElectrical(page: Page, project: string) {
  await page.goto(`/projects/${project}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  // EZD-3060: with the Room line tool after Wall, Electrical is past the last tool an iPad's rail shows, so it opens
  // from More tools (Q-0038 (b)); More tools then shows pressed for it.
  await page.locator('[data-rail-tool="more-tools"]').click();
  await page.locator('[data-rail-more] [data-rail-tool="electrical"]').click();
  await expect(page.locator('[data-rail-tool="more-tools"]')).toHaveAttribute('aria-pressed', 'true');
  await seedElectrical(page);
  await expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
}

// ---- Detail editor: fixture S with one company library part; the detail is made on the screen.
async function detailCompany() {
  const tenant = await createTenant();
  const project = (await seedFixtureS(tenant)).P1;
  await harnessSql()`insert into public.library_item (tenant_id, kind, name, data)
    values (${tenant}::uuid, 'part', 'Steel plate, 3/16"', '{"size":"4 1/8 × 44"}'::jsonb)`;
  const member = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_model']);
  return { project, email: member.email };
}

async function newDetail(page: Page, project: string) {
  await page.goto(`/projects/${project}/details/new`);
  await tid(page, 'detail-empty').getByRole('button', { name: '+ New detail' }).click();
  await tid(page, 'new-detail-title').fill('Floating shelf at range wall');
  await page
    .getByRole('dialog', { name: 'New detail' })
    .getByRole('button', { name: 'Create' })
    .click();
  await expect(tid(page, 'detail-drawing')).toBeVisible();
}

// ---- Sheets: a project issued as Rev 0 and edited after, so Rev 1 is a draft with two clouds on A3.0 (a copy of
// revisions.spec.ts). The seed's edit lock is then released, so the browser takes it.
async function sheetsCompany() {
  const tenant = await createTenant();
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, [
    'view_projects',
    'create_projects',
    'edit_model',
    'send_to_client',
    'issue_permit_sets',
    'issue_revisions',
  ]);
  const s = await signIn(member.email);
  const made = await s.serverDb.rpc('create_project', {
    p_name: 'Touch targets e2e',
    p_address: '336 Golfview Rd',
    p_type: 'kitchen',
    p_customer_id: null as never,
    p_scope_of_work: null as never,
  });
  if (made.error) throw new Error(made.error.message);
  const project = (made.data as { project_id: string }[])[0]!.project_id;
  const sql = harnessSql();
  const [c] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email)
    values (${tenant}::uuid, 'Zed Co', 'zedco@example.test') returning id`;
  await sql`update public.project set customer_id = ${c!.id}::uuid where id = ${project}::uuid`;
  const [floor] = await sql<{ object_id: string }[]>`
    select object_id::text from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
  const lock = await s.serverDb.rpc('acquire_edit_lock', {
    p_project: project,
    p_device_id: 'dev-2132',
  });
  if (lock.error) throw new Error(lock.error.message);
  const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
  const walls = [randomUUID(), randomUUID(), randomUUID()];
  const save = async (changes: { id: string; base: number; y: number; length: number }[]) => {
    const r = await s.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epoch,
      p_changes: changes.map((ch) => ({
        id: ch.id,
        base_seq: ch.base,
        deleted: false,
        type: 'wall',
        schema_version: CURRENT_SCHEMA_VERSION,
        data: wall({ x: 0, y: ch.y }, { x: ch.length, y: ch.y }, floor!.object_id),
      })),
    });
    if (r.error) throw new Error(r.error.message);
  };
  await save(walls.map((w, i) => ({ id: w, base: 0, y: i * 96, length: 144 })));
  const issued = await s.serverDb.rpc('issue_permit_set', {
    p_project: project,
    p_description: null as never,
    p_electrical: null as never,
    p_ip: null as never,
  });
  if (issued.error) throw new Error(issued.error.message);
  await save([
    { id: walls[0]!, base: 1, y: 0, length: 168 },
    { id: walls[1]!, base: 1, y: 96, length: 180 },
  ]);
  await sql`update public.edit_lock set holder_app_user_id = null where project_id = ${project}::uuid`;
  return { project, email: member.email };
}

async function openSheets(page: Page, project: string) {
  await page.goto(`/projects/${project}`);
  await expectEditorReady(page);
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('button', { name: 'Sheets', exact: true })
    .click();
  await expect(tid(page, 'sheet-preview')).toBeVisible();
}

// ---- User dialogs: an Owner in a company with two projects.
async function usersCompany() {
  const tenant = await createTenant();
  await createProjects(tenant, 2);
  const owner = await addUser(tenant, { preset: 'owner', name: 'Ada Owner' });
  return { email: owner.email };
}

test.describe('EZD-2132 office panels: touch targets of at least 44 px on iPad', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2132-1, -2 Field tasks: the rows, chips, buttons, boxes and Issue field pack are at least 44 px; the tick boxes keep their size with a 44 px tap area @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const c = await tasksCompany();
      await signInAs(c.email);
      await openTasks(page, c.project, true);

      // The Tasks tab: Draft tasks with AI, the room row, its phase rows and the template link.
      const panel = tid(page, 'field-tasks-panel');
      await expect(tid(page, 'field-tasks-draft')).toBeVisible();
      await expect(tid(page, 'field-tasks-phase').first()).toBeVisible();
      await expectAllTouchTargets(page, panel);
      await openLeftPanel(page, false);

      // The task list: Add task, Publish all, the phase chips, the two draft rows (tick box and text) and the pack
      // bar's Issue field pack.
      const board = tid(page, 'field-tasks-board');
      await expect(tid(page, 'field-task-row')).toHaveCount(2);
      await expect(tid(page, 'field-tasks-add')).toBeVisible();
      await expect(tid(page, 'field-tasks-publish-all')).toBeVisible();
      await expect(tid(page, 'field-tasks-issue')).toBeVisible();
      const boxes = board.locator('table input[type="checkbox"]');
      await expect(boxes).toHaveCount(2);
      await expectAllTouchTargets(page, board);
      // AC-2: a tick box is drawn 16 x 16 (FieldTasks.module.css .check) and takes taps in a 44 px area.
      for (const box of await boxes.all()) await expectHitArea(box, 16, 16, 'task tick box');
      const at = (await boxes.first().boundingBox())!;
      await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2 + 20);
      await expect(boxes.first()).toBeChecked();
      // One ticked: Publish selected takes Publish all's place.
      await expect(tid(page, 'field-tasks-publish-selected')).toBeVisible();
      await expectAllTouchTargets(page, board);

      // Issue field pack (its responsibility box ticked) with drafts left: the question's two buttons.
      await tid(page, 'field-tasks-pack').locator('input[type="checkbox"]').check();
      await tid(page, 'field-tasks-issue').click();
      await expect(tid(page, 'field-tasks-issue-confirm')).toBeVisible();
      await expectAllTouchTargets(page, tid(page, 'field-tasks-pack'));
      await tid(page, 'field-tasks-issue-confirm').getByRole('button').first().click();
      await expect(tid(page, 'field-tasks-issue-confirm')).toHaveCount(0);

      // A task open: the inspector's text box, Pick on plan, Delete and Publish.
      // EZD-2134: the row's drag handle is a button too; the task text is the row's last button.
      await tid(page, 'field-task-row').first().getByRole('button').last().click();
      const inspector = tid(page, 'field-task-inspector');
      await expect(tid(page, 'field-task-text')).toBeVisible();
      await expect(tid(page, 'field-task-delete')).toBeVisible();
      await expectAllTouchTargets(page, inspector);
      await expectAllTouchTargets(page, board);

      // Add task: the new task box.
      await tid(page, 'field-tasks-add').click();
      await expect(tid(page, 'field-tasks-new')).toBeVisible();
      await tid(page, 'field-tasks-new').scrollIntoViewIfNeeded();
      expect(await expectTouchTargets(page, tid(page, 'field-tasks-new').locator('xpath=..'))).toBe(
        1,
      );
      await tid(page, 'field-tasks-new').press('Escape');
    },
  );

  test(
    'AC-EZD-2132-1 Field measurements and Field conflicts: the icon buttons, filters, links, the two main buttons and the conflict buttons are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const c = await reviewCompany();
      await signInAs(c.email);
      await drawRoomAndMeasure(page, c);

      // Field measurements: back, the filters, the row and the Conflicts link in the left panel.
      await page.goto(`/projects/${c.project}?review=field-measurements`);
      await expectEditorReady(page);
      await openLeftPanel(page, true);
      const panel = tid(page, 'field-measurements-panel');
      await expect(tid(page, 'field-measurement-row')).toHaveCount(1);
      await expect(tid(page, 'field-measurements-back')).toBeVisible();
      await expect(tid(page, 'field-measurements-filter-pending')).toBeVisible();
      await expect(tid(page, 'field-measurements-conflicts-link')).toBeVisible();
      await expectAllTouchTargets(page, panel);
      await tid(page, 'field-measurement-row').click();
      await openLeftPanel(page, false);

      // The inspector: previous and next, the note box, Reject and Approve, Open in plan.
      const inspector = tid(page, 'field-measurements-inspector');
      await expect(tid(page, 'field-measurement-approve')).toBeVisible();
      await expect(tid(page, 'field-measurement-reject')).toBeVisible();
      await expect(tid(page, 'field-measurement-open-in-plan')).toBeVisible();
      await expectAllTouchTargets(page, inspector);

      // Field conflicts: back, Show on plan and Mark resolved.
      await page.goto(`/projects/${c.project}?review=field-conflicts`);
      await expectEditorReady(page);
      await openLeftPanel(page, true);
      await expect(tid(page, 'field-conflict-row')).toHaveCount(1);
      await expect(tid(page, 'field-conflicts-back')).toBeVisible();
      await expect(tid(page, 'field-conflict-show')).toBeVisible();
      await expect(tid(page, 'field-conflict-resolve')).toBeVisible();
      await expectAllTouchTargets(page, tid(page, 'field-conflicts-panel'));
    },
  );

  test(
    'AC-EZD-2132-1, -2 Cleanup sheet: every control is at least 44 px; the Keep tick boxes keep their size with a 44 px tap area @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      const c = await cleanupCompany();
      await signInAs(c.email);
      await page.goto(`/projects/${c.project}`);
      await expectEditorReady(page);
      const sheet = tid(page, 'cleanup-sheet');
      await expect(sheet).toBeVisible();
      await expect(tid(page, 'cleanup-row')).toHaveCount(3);
      await expectAllTouchTargets(page, sheet);
      // AC-2: a Keep tick box is drawn 20 x 20 (CleanupSheet.module.css .box) and takes taps in a 44 px area.
      const boxes = tid(page, 'cleanup-keep');
      for (const box of await boxes.all()) await expectHitArea(box, 20, 20, 'Keep tick box');
      const at = (await boxes.first().boundingBox())!;
      await page.touchscreen.tap(at.x + at.width / 2 - 20, at.y + at.height / 2);
      await expect(boxes.first()).toBeChecked();
      // A kept row shows its Snapshot name box.
      await expect(tid(page, 'cleanup-name')).toHaveCount(1);
      await expectAllTouchTargets(page, sheet);
    },
  );
  test(
    'AC-EZD-2132-1 Electrical: the panel, the circuit selects and boxes, the load calc boxes and the device menu rows are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const c = await electricalCompany();
      await signInAs(c.email);
      await openElectrical(page, c.project);

      // The load calc inspector: the lines, the toggle and selects; a line open shows its load boxes.
      const inspector = tid(page, 'load-calc-inspector');
      await expect(inspector).toHaveAttribute('data-state', 'done');
      await page
        .locator('[data-testid="load-calc-line"][data-line="fixed_appliances"]')
        .getByRole('button')
        .click();
      await expect(tid(page, 'load-calc-rating').first()).toBeVisible();
      await expectAllTouchTargets(page, inspector);

      // The device menu (right-click or long-press over a device) and its Assign to circuit rows.
      await page.evaluate(() => (window as unknown as Win).__ezdraftPlan.handle.fit());
      const canvas = (await page.locator('[data-shell-region="canvas"]').boundingBox())!;
      const where = () =>
        page.evaluate(
          (p) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(p),
          DEVICE_AT,
        );
      // The view has stopped moving when the device is at the same place twice in a row.
      let at = await where();
      await expect
        .poll(async () => {
          const next = await where();
          const still = next.x === at.x && next.y === at.y;
          at = next;
          return still;
        })
        .toBe(true);
      await page.mouse.click(canvas.x + at.x, canvas.y + at.y, { button: 'right' });
      const menu = tid(page, 'device-menu');
      await expect(menu).toBeVisible();
      await expectAllTouchTargets(page, menu);
      await tid(page, 'menu-assign-circuit').click();
      await expect(tid(page, 'menu-circuit-12')).toBeVisible();
      await expectAllTouchTargets(page, menu);
      await page.keyboard.press('Escape');

      // The left panel: the Circuits tab with a circuit picked (its selects and the run box), a circuit being renamed,
      // the Devices tab and the Panel tab.
      await openLeftPanel(page, true);
      const panel = tid(page, 'electrical-panel');
      await expect(tid(page, 'circuit-row')).toHaveCount(2);
      const row = page.locator('[data-testid="circuit-row"]', { hasText: 'Small appl. 1' });
      await row.click();
      await expect(tid(page, 'circuit-fields')).toBeVisible();
      await expect(tid(page, 'circuit-breaker')).toBeVisible();
      await expectAllTouchTargets(page, panel);
      await row.dblclick();
      await expect(tid(page, 'circuit-rename')).toBeVisible();
      await expectAllTouchTargets(page, panel);
      await tid(page, 'circuit-rename').press('Escape');
      await tid(page, 'electrical-tab-devices').click();
      await expect(tid(page, 'device-row')).toHaveCount(2);
      await expectAllTouchTargets(page, panel);
      await tid(page, 'electrical-tab-panel').click();
      await expectAllTouchTargets(page, panel);
    },
  );

  test(
    'AC-EZD-2132-1, -2 Detail editor: the left panel, the inspector and the shape menu are at least 44 px; the tick boxes and the NTS switch keep their size with a 44 px tap area @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const c = await detailCompany();
      await signInAs(c.email);
      await newDetail(page, c.project);
      const drawing = tid(page, 'detail-drawing');
      const left = tid(page, 'detail-left-panel');

      // A 10" x 1 3/4" rectangle by typed lengths (12 px per inch, down and right of the click), then selected and
      // made a part from the library.
      await page
        .getByRole('toolbar', { name: 'Detail tools' })
        .getByRole('button', { name: 'Rectangle', exact: true })
        .click();
      await drawing.click({ position: { x: 200, y: 150 } });
      await page.keyboard.type('10');
      await page.keyboard.press('Tab');
      await page.keyboard.type('1 3/4');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await expect(drawing).not.toHaveAttribute('data-tool');

      // The shape menu (right-click or long-press on a shape).
      await drawing.click({ button: 'right', position: { x: 260, y: 160 } });
      const menu = page.getByRole('menu', { name: 'Object actions' });
      await expect(menu.getByRole('menuitem', { name: 'Mirror' })).toBeVisible();
      // The menu is on the screen whole where it opened (it is not scrolled: it lies in the drawing).
      expect(await expectTouchTargets(page, menu)).toBeGreaterThan(0);
      await page.keyboard.press('Escape');
      await drawing.click({ position: { x: 20, y: 20 } });
      await expect(menu).toHaveCount(0);

      await drawing.click({ position: { x: 260, y: 160 } });
      await expect(drawing).toHaveAttribute('data-selected', '1');
      await openLeftPanel(page, true);
      await tid(page, 'detail-add-part').click();
      await expect(tid(page, 'detail-add-part-item')).toHaveCount(1);
      // The Parts tab with the library list open: the tabs, Add part, the library row, the line roles and the hatch
      // swatches.
      await expectAllTouchTargets(page, left);
      await tid(page, 'detail-add-part-item').click();
      await expect(tid(page, 'detail-part-row')).toHaveCount(1);
      // The part row picked: its qty box and "ex." tick box.
      await tid(page, 'detail-part-row').getByRole('button').click();
      await expect(tid(page, 'detail-part-qty-input')).toBeVisible();
      await expectAllTouchTargets(page, left);
      const ex = tid(page, 'detail-part-row').locator('input[type="checkbox"]');
      await expectHitArea(ex, null, null, '"ex." tick box');

      // The Layers tab: each layer's tick box, name and active mark, and Add layer.
      await left.getByRole('tab', { name: 'Layers' }).click();
      const layers = tid(page, 'detail-layers');
      await expect(layers.locator('input[type="checkbox"]').first()).toBeVisible();
      await expectAllTouchTargets(page, left);
      for (const box of await layers.locator('input[type="checkbox"], input[type="radio"]').all())
        await expectHitArea(box, null, null, 'layer tick box');
      // A tap in the tap area, 20 px under the tick box's centre, hides the layer.
      const show = layers.locator('input[type="checkbox"]').first();
      await expect(show).toBeChecked();
      const at = (await show.boundingBox())!;
      await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2 + 20);
      await expect(show).not.toBeChecked();

      // The Library tab.
      await left.getByRole('tab', { name: 'Library' }).click();
      await expect(tid(page, 'detail-project-list')).toBeVisible();
      await expectAllTouchTargets(page, left);

      await openLeftPanel(page, false);

      // The inspector: the title box, the scale, a keynote row and a step row, and the foot buttons.
      const inspector = tid(page, 'detail-inspector');
      await inspector.getByRole('button', { name: '+ Add' }).click();
      await expect(inspector.getByRole('textbox', { name: 'Keynote 1' })).toBeVisible();
      await inspector.getByRole('button', { name: 'Add step' }).click();
      await expect(inspector.getByRole('textbox', { name: 'Step 1' })).toBeVisible();
      await expect(tid(page, 'detail-title')).toBeVisible();
      await expectAllTouchTargets(page, inspector);

      // AC-2: the NTS switch is drawn 32 x 18 (DetailEditor.module.css .switch) and takes taps in a 44 px area.
      const nts = tid(page, 'detail-nts-switch');
      await expectTouchTargets(page, tid(page, 'detail-nts'));
      await expectHitArea(nts, 32, 18, 'NTS switch');
      const before = await nts.getAttribute('aria-checked');
      const sw = (await nts.boundingBox())!;
      await page.touchscreen.tap(sw.x + sw.width / 2, sw.y + sw.height / 2 + 20);
      await expect(nts).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
    },
  );

  test(
    'AC-EZD-2132-1 Sheets: the set menu rows, the Add sheet rows, the revision note box, the Clouds button and Remove are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const c = await sheetsCompany();
      await signInAs(c.email);
      await openSheets(page, c.project);

      // The left panel: the set menu and the Add sheet menu, each open.
      await openLeftPanel(page, true);
      await tid(page, 'sheets-set-selector').click();
      const sets = page.getByRole('menu', { name: 'Sheet set' });
      await expect(sets.getByRole('menuitemradio').first()).toBeVisible();
      await expectAllTouchTargets(page, sets);
      await tid(page, 'sheets-set-selector').click();
      await expect(sets).toHaveCount(0);
      await tid(page, 'sheets-add').click();
      await expect(tid(page, 'sheets-add-picker')).toBeVisible();
      await expectAllTouchTargets(page, tid(page, 'sheets-add-picker'));
      await tid(page, 'sheets-add').click();
      await tid(page, 'sheet-row-A3.0').click();
      await openLeftPanel(page, false);

      // The Clouds tool on the canvas bar: the button and each cloud's Remove.
      await expect(tid(page, 'sheet-clouds-tool')).toHaveText('Clouds 2');
      await tid(page, 'sheet-clouds-tool').click();
      await expect(tid(page, 'sheet-cloud-remove')).toHaveCount(2);
      await expectAllTouchTargets(page, tid(page, 'sheet-clouds-tool').locator('xpath=..'));
      await tid(page, 'sheet-clouds-tool').click();

      // The revision log's draft row: its note box.
      const note = tid(page, 'revision-note');
      await expect(note).toBeVisible();
      await expect(note).toHaveJSProperty('tagName', 'INPUT');
      await expectAllTouchTargets(page, tid(page, 'revision-draft'));
    },
  );

  test(
    'AC-EZD-2132-1 Invite, New role and project access: the boxes, rows and buttons are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      const c = await usersCompany();
      await signInAs(c.email);
      await page.goto('/settings/users');

      // Invite: the email and name boxes, the role box, the language and access segments, and with Listed projects
      // the project search box and the project rows.
      await tid(page, 'users-invite').click();
      const invite = tid(page, 'invite-dialog');
      await expect(invite).toBeVisible();
      await tid(page, 'invite-role').selectOption({ label: 'Foreman' });
      await expect(tid(page, 'invite-access-listed')).toHaveAttribute('aria-pressed', 'true');
      await tid(page, 'invite-access-choose').click();
      const picker = tid(page, 'invite-access-picker');
      await expect(picker.locator('input[type="checkbox"]')).toHaveCount(2);
      await expectAllTouchTargets(page, invite);
      await page.keyboard.press('Escape');
      await expect(invite).toHaveCount(0);

      // New role: the name box, the start chips and the buttons.
      await tid(page, 'role-new').click();
      const role = tid(page, 'new-role-dialog');
      await expect(tid(page, 'new-role-name')).toBeVisible();
      await expectAllTouchTargets(page, role);
    },
  );

  // AC-EZD-2132-3: with a mouse the controls keep the sizes their CSS gave before this ticket, and the tick boxes
  // and the switch take no tap outside their drawn shape.
  test('AC-EZD-2132-3 desktop: Field tasks, Field measurements, Field conflicts and Cleanup controls keep their desktop sizes', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tasks = await tasksCompany();
    await signInAs(tasks.email);
    await openTasks(page, tasks.project, false);
    // FieldTasks.module.css .roomRow, .phaseRow: min-height 32px (their text is shorter).
    expect((await sizeOf(tid(page, 'field-tasks-room').getByRole('button').first())).height).toBe(
      32,
    );
    expect((await sizeOf(tid(page, 'field-tasks-phase').first())).height).toBe(32);
    // .check: 16 x 16.
    const boxes = tid(page, 'field-tasks-board').locator('table input[type="checkbox"]');
    await expect(boxes).toHaveCount(2);
    for (const box of await boxes.all()) await expectNoHitArea(box, 16, 16, 'task tick box');
    for (const box of await boxes.all())
      expect(await box.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');

    const review = await reviewCompany();
    await signInAs(review.email);
    await drawRoomAndMeasure(page, review);
    await page.goto(`/projects/${review.project}?review=field-measurements`);
    await expectEditorReady(page);
    // FieldMeasurements.module.css .iconButton: min-width 32px, min-height 32px (an 18 px icon and a 1 px border).
    expect(await sizeOf(tid(page, 'field-measurements-back'))).toEqual({ width: 32, height: 32 });
    await tid(page, 'field-measurement-row').click();
    // .primary, .secondary: min-height 40px.
    expect((await sizeOf(tid(page, 'field-measurement-approve'))).height).toBe(40);
    expect((await sizeOf(tid(page, 'field-measurement-reject'))).height).toBe(40);
    await page.goto(`/projects/${review.project}?review=field-conflicts`);
    await expectEditorReady(page);
    // FieldConflicts.module.css .iconButton: 32 x 32; .button: min-height 32px.
    expect(await sizeOf(tid(page, 'field-conflicts-back'))).toEqual({ width: 32, height: 32 });
    expect((await sizeOf(tid(page, 'field-conflict-show'))).height).toBe(32);
    expect((await sizeOf(tid(page, 'field-conflict-resolve'))).height).toBe(32);

    const clean = await cleanupCompany();
    await signInAs(clean.email);
    await page.goto(`/projects/${clean.project}`);
    await expectEditorReady(page);
    await expect(tid(page, 'cleanup-row')).toHaveCount(3);
    // CleanupSheet.module.css .box: 20 x 20.
    for (const box of await tid(page, 'cleanup-keep').all())
      await expectNoHitArea(box, 20, 20, 'Keep tick box');
  });

  test('AC-EZD-2132-3 desktop: Detail editor, Sheets and Invite controls keep their desktop sizes', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const detail = await detailCompany();
    await signInAs(detail.email);
    await newDetail(page, detail.project);
    // DetailEditor.module.css .switch: 32 x 18, and no tap area outside it.
    await expectNoHitArea(tid(page, 'detail-nts-switch'), 32, 18, 'NTS switch');
    expect(
      await tid(page, 'detail-nts-switch').evaluate(
        (el) => getComputedStyle(el, '::before').content,
      ),
    ).toBe('none');
    // .input: 14 px text (line 20 px as the page sets it is not assumed: the box is read against the title box's own
    // padding 9px + 9px and border 1px + 1px, so it is under 44 px).
    expect((await sizeOf(tid(page, 'detail-title'))).height).toBeLessThan(44);
    // .layerName: padding 4px + 4px and border 1px + 1px around 14 px text: under 44 px.
    await tid(page, 'detail-left-panel').getByRole('tab', { name: 'Layers' }).click();
    const layers = tid(page, 'detail-layers');
    expect((await sizeOf(layers.locator('input:not([type])').first())).height).toBeLessThan(32);
    for (const box of await layers.locator('input[type="checkbox"]').all()) {
      expect(await box.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');
      for (const [dx, dy] of AROUND) expect(await tapFinds(box, dx, dy)).toBe(false);
    }

    const sheets = await sheetsCompany();
    await signInAs(sheets.email);
    await openSheets(page, sheets.project);
    // SheetsScreen.module.css .menuItem: min-height 36px; .cloudsButton: min-height 32px; .revisionNote (an input,
    // content-box): min-height 32px + border 1px + 1px = 34 px.
    await tid(page, 'sheets-set-selector').click();
    const item = page.getByRole('menu', { name: 'Sheet set' }).getByRole('menuitemradio').first();
    expect((await sizeOf(item)).height).toBe(36);
    await tid(page, 'sheets-set-selector').click();
    await tid(page, 'sheet-row-A3.0').click();
    await expect(tid(page, 'sheet-clouds-tool')).toHaveText('Clouds 2');
    expect((await sizeOf(tid(page, 'sheet-clouds-tool'))).height).toBe(32);
    expect((await sizeOf(tid(page, 'revision-note'))).height).toBe(34);

    const users = await usersCompany();
    await signInAs(users.email);
    await page.goto('/settings/users');
    await tid(page, 'users-invite').click();
    await expect(tid(page, 'invite-dialog')).toBeVisible();
    // Roles.module.css .input (border-box): 14 px text with padding 9px + 9px and border 1px + 1px: under 44 px.
    expect((await sizeOf(tid(page, 'invite-email'))).height).toBeLessThan(44);
    expect((await sizeOf(tid(page, 'invite-name'))).height).toBeLessThan(44);
  });
});
