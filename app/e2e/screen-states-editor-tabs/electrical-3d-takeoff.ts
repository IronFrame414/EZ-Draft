// EZD-1709b (AC-EZD-1709b-1): the States rows of S06 Electrical + edit lock, S07 3D view and S19 Takeoff, one case
// per row, each expecting the decided and built result. Expected values: the S06, S07 and S19 States rows; Q-0214
// (controls hidden, not greyed); Q-0501 (the office editor's offline banner wording); en.ts keys and the wording rows
// of the tickets that built each state, as their own specs pin them: EZD-601/604/608/609/612 (electrical), EZD-126
// (lock banner, request, Available toast), EZD-1403 (offline holder), EZD-1001a/c, EZD-1015, EZD-1006, EZD-1007,
// EZD-1010, EZD-1118, EZD-1206, EZD-1214 (3D), EZD-1613 (Takeoff Settled "States").
// How each state is reached: loading by holding the request (the model load, or the lazy code's chunk downloads);
// another holder of the edit lock by a second browser (sessions); offline by the network helper; a sent version and a
// stored takeoff, and a signed approval, by rows written with the harness's SQL (as option-choice.spec.ts).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import { expect, harnessSql } from '../../test-harness/e2e/test';
import { open3dTab } from '../helpers/scene-3d';
import {
  EDITOR,
  VIEWER,
  company,
  edit,
  hold,
  member,
  objects,
  openEditor,
  savedJustNow,
  tid,
  tool,
  type Case,
  type Fx,
} from './shared';

type Page = Fx['page'];

const NOTE = 'Editing tools paused while view only';
const OFFLINE = 'Offline. Changes are saved on this device and will sync.';
const BANNER = (name: string) =>
  new RegExp(`^${name} is editing since \\d{1,2}:\\d\\d [AP]M · view onlyYou can pan, zoom and measure`);
const canvasToasts = (page: Page) =>
  page.locator('[data-toast-viewport][data-placement="canvas"] [data-toast]');
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

const v = (type: string, data: unknown) => ({ type, schemaVersion: CURRENT_SCHEMA_VERSION, data });

async function floorId(page: Page): Promise<string> {
  await page.waitForFunction(() => '__ezdraftEditor' in window);
  const floor = (await objects(page)).find((o) => o.type === 'floor');
  if (!floor) throw new Error('no floor');
  return floor.id;
}

const RING: Point[] = [
  { x: 0, y: 0 },
  { x: 144, y: 0 },
  { x: 144, y: 120 },
  { x: 0, y: 120 },
];

// A closed 144" x 120" room named `name` with its four walls, all `status`.
async function roomWithWalls(page: Page, name = 'Kitchen', status: 'new' | 'existing' = 'existing') {
  const level = await floorId(page);
  const walls = RING.map((start, i) => {
    const made = createWallData({ start, end: RING[(i + 1) % 4]!, level, thicknessSide: 'right', status });
    if (!made.ok) throw new Error('wall data');
    return { id: crypto.randomUUID(), value: v('wall', made.data) };
  });
  const roomId = crypto.randomUUID();
  await edit(page, [
    ...walls,
    {
      id: roomId,
      value: v('room', {
        geometry: { boundary: RING },
        status,
        level,
        attributes: newRoomAttributes(name),
        closureOverride: null,
      }),
    },
  ]);
  return { roomId, wallIds: walls.map((w) => w.id) };
}

// ---------------------------------------------------------------- S06 Electrical

// A panel (as electrical.spec.ts, the board's "Panel A · 200A main"), with `attrs` over its attributes.
async function panel(page: Page, attrs: Record<string, unknown> = {}): Promise<string> {
  const level = await floorId(page);
  const id = crypto.randomUUID();
  await edit(page, [
    {
      id,
      value: v('panel', {
        geometry: { point: { x: 5, y: 5 } },
        status: 'existing',
        level,
        attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40, ...attrs },
      }),
    },
  ]);
  return id;
}

async function circuit(page: Page, panelId: string, space: number, name: string) {
  const level = await floorId(page);
  await edit(page, [
    {
      id: crypto.randomUUID(),
      value: v('circuit', {
        status: 'new',
        level,
        attributes: { panel: panelId, space, poles: 1, name, breaker: 20, protection: null, dedicated: false, load: 1500 },
      }),
    },
  ]);
}

async function electrical(page: Page) {
  await page.keyboard.press('e');
  await expect(tool(page, 'electrical')).toHaveAttribute('aria-pressed', 'true');
  await expect(tid(page, 'electrical-panel')).toBeVisible();
}

// The 09a worked example's inputs stored on the panel (copied from electrical.spec.ts EZD-608): 35,868 VA, 149.5 A.
const LOAD_09A = {
  method: 'standard',
  floorAreaSqFt: 2450,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  loads: [
    { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
    { id: 'disp', name: 'Disposal', kind: 'fixed_appliance', va: 960, motor: true },
    { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 },
    { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
    { id: 'dry', name: 'Dryer', kind: 'dryer', va: 4000 },
    { id: 'rng', name: 'Range', kind: 'range', va: 12000 },
    { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
    { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true },
  ],
  overrides: {},
};

// Two people: Alex holds the lock (opened first), Bea (`bPermissions`) opens second.
async function twoPeople(fx: Fx, bPermissions: string[] = EDITOR) {
  const c = await company(EDITOR, 'Alex Holder');
  const b = await member(c.tenant, bPermissions, 'Bea Editor');
  const [A, B] = await fx.sessions.open([c.user.email, b.email]);
  await openEditor(A!.page, c.ids.P1);
  await expect(tid(A!.page, 'stop-editing')).toBeVisible();
  return { ...c, A: A!.page, B: B!.page };
}

const s06: Case[] = [
  {
    screen: 'S06',
    row: 'Empty',
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await electrical(page);
      // No devices: the circuit list's line (EZD-601 wording "Place devices or add a circuit").
      await expect(tid(page, 'electrical-no-panel')).toHaveText('Place devices or add a circuit');
      await expect(tid(page, 'electrical-footer-counts')).toHaveText('0 circuits · 0 spaces');
      // A panel and a room, no devices: the load calc shows general lighting and the required small appliance and
      // laundry lines only (assumptions EZD-608 "A panel with no stored load calc").
      await panel(page);
      await roomWithWalls(page);
      await expect(tid(page, 'electrical-empty')).toHaveText('Place devices or add a circuit');
      await expect(tid(page, 'load-calc-inspector')).toHaveAttribute('data-state', 'done');
      const lines = tid(page, 'load-calc-line');
      await expect(lines.filter({ hasText: 'General lighting' })).toHaveCount(1);
      await expect(lines.filter({ hasText: 'Small appliance' })).toHaveCount(1);
      await expect(lines.filter({ hasText: 'Laundry' })).toHaveCount(1);
      for (const other of ['Fixed appl.', 'Dryer', 'Range', 'HVAC, larger of', 'EV charger', 'Other loads'])
        await expect(lines.filter({ hasText: other })).toHaveCount(0);
    },
  },
  {
    screen: 'S06',
    row: 'Loading',
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      // The model load held: the canvas skeleton, every tool disabled (as S03 Loading, EZD-225).
      const releaseModel = await hold(page, '**/api/projects/*/model');
      await page.goto(`/projects/${ids.P1}`);
      await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'loading');
      await expect(tid(page, 'editor-state').locator('[data-skeleton]').first()).toBeVisible();
      releaseModel();
      await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
      await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
      // Electrical's code held: the circuit list shows skeleton rows (built by EZD-1709b, Q-0790) and the load calc
      // says "Calculating" (assumptions EZD-608 "When Calculating shows").
      const releaseCode = await hold(page, '**/_next/static/chunks/**');
      await page.keyboard.press('e');
      await expect(tid(page, 'load-calc-calculating')).toHaveText('Calculating');
      await expect(tid(page, 'electrical-panel-loading').locator('[data-skeleton]')).toHaveCount(4);
      releaseCode();
      await expect(tid(page, 'load-calc-inspector')).toBeVisible();
      await expect(tid(page, 'load-calc-calculating')).toHaveCount(0);
      await expect(tid(page, 'electrical-panel-loading')).toHaveCount(0);
    },
  },
  {
    screen: 'S06',
    row: 'Error',
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await electrical(page);
      // A panel with no rooms: the floor area is missing, named (en.ts load_calc.error.missing_floor_area).
      await panel(page);
      await expect(tid(page, 'load-calc-inspector')).toHaveAttribute('data-state', 'error');
      await expect(tid(page, 'load-calc-error')).toHaveText('Missing input: square footage. Draw the rooms.');
    },
  },
  {
    screen: 'S06',
    row: 'Locked / view-only',
    timeout: 180_000,
    run: async (fx) => {
      const { A, B, ids } = await twoPeople(fx, [...EDITOR, 'run_code_check']);
      await panel(A);
      await savedJustNow(A);
      await openEditor(B, ids.P1);
      await electrical(B);
      // Amber banner with Request edit; the status bar's View only.
      await expect(tid(B, 'lock-banner')).toHaveText(BANNER('Alex Holder'));
      await expect(tid(B, 'lock-request-edit')).toBeVisible();
      await expect(tid(B, 'lock-view-only')).toBeVisible();
      // Tools paused (assumptions EZD-602 "Toolbar hidden vs paused"), New circuit disabled, the note says why.
      await expect(tid(B, 'device-toolbar-paused')).toBeVisible();
      await expect(tid(B, 'electrical-new-circuit')).toBeDisabled();
      await expect(tid(B, 'tools-paused-note')).toHaveText(NOTE);
      // The inspector (the load calc) is read only.
      await expect(tid(B, 'load-calc-inspector')).toBeVisible();
      const fields = tid(B, 'load-calc-inspector').locator('input, select, textarea');
      for (let i = 0; i < (await fields.count()); i += 1) await expect(fields.nth(i)).toBeDisabled();
      await expect(tid(B, 'load-calc-add-load')).toHaveCount(0);
      // Measuring and running Check are allowed.
      await expect(tool(B, 'measure')).toBeEnabled();
      await expect(tool(B, 'check')).toBeEnabled();
      await tool(B, 'check').click();
      await expect(tid(B, 'check-pill')).not.toHaveText('Check not run', { timeout: 15_000 });
    },
  },
  {
    screen: 'S06',
    row: 'Request pending',
    timeout: 180_000,
    run: async (fx) => {
      const { A, B, ids } = await twoPeople(fx);
      await openEditor(B, ids.P1);
      await electrical(B);
      await tid(B, 'lock-request-edit').click();
      // Pending: "Requested [time]" with Cancel; the holder's prompt counts down from the 5-minute default (EZD-126).
      await expect(tid(B, 'lock-requested')).toHaveText(/^Requested \d{1,2}:\d\d [AP]M$/);
      await expect(tid(B, 'lock-cancel-request')).toBeVisible();
      await expect(tid(A, 'holder-prompt')).toContainText('Bea Editor wants to edit');
      const countdown = tid(A, 'holder-prompt-countdown');
      await expect(countdown).toHaveText(/^[45]:[0-5]\d$/);
      const first = await countdown.textContent();
      await expect.poll(() => countdown.textContent()).not.toBe(first);
    },
  },
  {
    screen: 'S06',
    row: 'Available',
    timeout: 180_000,
    run: async (fx) => {
      const { A, B, ids } = await twoPeople(fx);
      await openEditor(B, ids.P1);
      await electrical(B);
      await tid(A, 'stop-editing').click();
      // Green toast with Start editing (EZD-126 wording); the first press takes the lock.
      const toast = canvasToasts(B);
      await expect(toast).toContainText('Available to edit · Alex Holder left the plan');
      await toast.getByRole('button', { name: 'Start editing' }).click();
      await expect(tid(B, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
      await B.mouse.move(700, 400);
      await expect(tid(B, 'stop-editing')).toBeVisible();
    },
  },
  {
    screen: 'S06',
    row: 'Offline (lock holder)',
    run: async ({ page, signInAs, network }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await electrical(page);
      await expect(tid(page, 'stop-editing')).toBeVisible();
      // Editing continues offline under the Q-0501 banner; the lock holds; the change syncs on reconnect.
      await network.set(page, 'off');
      await expect(page.locator('[data-state="offline"]')).toHaveText(OFFLINE);
      const p = await panel(page);
      await expect(tid(page, 'electrical-panel-name')).toHaveText('Panel A · 200A main');
      await expect(tid(page, 'stop-editing')).toBeVisible();
      await expect(tid(page, 'electrical-new-circuit')).toBeEnabled();
      await expect(tid(page, 'device-toolbar-paused')).toHaveCount(0);
      const stored = async () =>
        (await harnessSql()<{ n: number }[]>`select count(*)::int as n from public.model_object
          where project_id = ${ids.P1}::uuid and object_id = ${p}::uuid and not deleted`)[0]!.n;
      expect(await stored()).toBe(0);
      await network.set(page, 'on');
      await expect(page.locator('[data-state="offline"]')).toHaveCount(0);
      await expect.poll(stored, { timeout: 20_000 }).toBe(1);
    },
  },
  {
    screen: 'S06',
    row: 'Offline (viewer)',
    timeout: 180_000,
    run: async (fx) => {
      const { A, B, ids } = await twoPeople(fx);
      await panel(A);
      await savedJustNow(A);
      await openEditor(B, ids.P1);
      await electrical(B);
      await expect(tid(B, 'lock-request-edit')).toBeEnabled();
      await fx.network.set(B, 'off');
      // The last loaded version stays on screen; Request edit is disabled.
      await expect(tid(B, 'electrical-panel-name')).toHaveText('Panel A · 200A main');
      await expect(tid(B, 'lock-request-edit')).toBeDisabled();
      await fx.network.set(B, 'on');
    },
  },
  {
    screen: 'S06',
    row: 'Permission-denied',
    timeout: 180_000,
    run: async (fx) => {
      const { A, B, ids } = await twoPeople(fx, VIEWER);
      await panel(A);
      await savedJustNow(A);
      await openEditor(B, ids.P1);
      await tool(B, 'electrical').click();
      await expect(tid(B, 'electrical-panel')).toBeVisible();
      // Hidden, not greyed (Q-0214): no Request edit, no device tools or New circuit, no Check without Run code check.
      await expect(tid(B, 'lock-banner')).toBeVisible();
      await expect(tid(B, 'lock-request-edit')).toHaveCount(0);
      await expect(tid(B, 'device-toolbar')).toHaveCount(0);
      await expect(tid(B, 'electrical-new-circuit')).toHaveCount(0);
      await expect(tool(B, 'check')).toHaveCount(0);
      await expect(tid(B, 'check-pill')).toHaveCount(0);
    },
  },
  {
    screen: 'S06',
    row: 'Check not run since last change',
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company([...EDITOR, 'run_code_check']);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await electrical(page);
      await expect(tid(page, 'check-pill')).toHaveText('Check not run');
      await tool(page, 'check').click();
      await expect(tid(page, 'check-pill')).not.toHaveText('Check not run', { timeout: 15_000 });
      await expect(tid(page, 'check-pill')).toContainText('Last check');
      // A change since the run: the pill reads "Check not run" again (assumptions EZD-612 "Pill states").
      await panel(page);
      await expect(tid(page, 'check-pill')).toHaveText('Check not run');
    },
  },
  {
    screen: 'S06',
    row: 'Service over capacity',
    run: async ({ page, signInAs }) => {
      const { tenant, ids, user } = await company(EDITOR);
      await harnessSql()`update public.tenant set defaults = defaults || '{"load_warning_threshold": 75}'::jsonb
        where id = ${tenant}::uuid`;
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await electrical(page);
      // The 09a house: 149.5 A is 75% of 200 A, at the company's 75% warning: amber (EZD-608 pill "{s}A · {x}%").
      const id = await panel(page, { loadCalc: LOAD_09A });
      await expect(tid(page, 'load-calc-amps')).toHaveText('149.5 A');
      await expect(tid(page, 'load-calc-bar')).toHaveAttribute('data-level', 'amber');
      await expect(tid(page, 'load-calc-pill')).toHaveText('200A · 75%');
      // On a 125 A service it is over 100%: red ("{s}A over").
      const p = (await objects(page)).find((o) => o.id === id)!;
      const data = p.data as { attributes: Record<string, unknown> };
      await edit(page, [{ id, value: v('panel', { ...data, attributes: { ...data.attributes, serviceSize: 125 } }) }]);
      await expect(tid(page, 'load-calc-bar')).toHaveAttribute('data-level', 'red');
      await expect(tid(page, 'load-calc-pill')).toHaveText('125A over');
    },
  },
  {
    screen: 'S06',
    row: 'No spaces left',
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await electrical(page);
      // A 2-space panel with both spaces taken: New circuit disabled; the schedule says "No spaces left" (EZD-609).
      const p = await panel(page, { spaces: 2 });
      await circuit(page, p, 1, 'Small appl. 1');
      await expect(tid(page, 'electrical-new-circuit')).toBeEnabled();
      await circuit(page, p, 2, 'Small appl. 2');
      await expect(tid(page, 'electrical-new-circuit')).toBeDisabled();
      await tid(page, 'electrical-tab-panel').click();
      await expect(tid(page, 'panel-schedule-left')).toHaveText('No spaces left');
    },
  },
];

// ---------------------------------------------------------------- S19 Takeoff

async function openTakeoff(page: Page) {
  await tid(page, 'left-panel-tab-takeoff').click();
  await expect(tid(page, 'takeoff-table')).toBeVisible({ timeout: 30_000 });
}

const s19: Case[] = [
  {
    screen: 'S19',
    row: 'empty model',
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await openTakeoff(page);
      await expect(tid(page, 'takeoff-empty')).toHaveText(
        'No quantities yet. Draw rooms and finishes to see them here.',
      );
      await expect(tid(page, 'takeoff-line')).toHaveCount(0);
    },
  },
  {
    screen: 'S19',
    row: 'recomputing after change',
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await openTakeoff(page);
      await expect(tid(page, 'takeoff-empty')).toBeVisible();
      // Every text the header time line shows is recorded from here on.
      await page.evaluate(() => {
        const el = document.querySelector('[data-testid="takeoff-summary"]')!;
        const seen: string[] = [];
        (window as unknown as { __summary: string[] }).__summary = seen;
        new MutationObserver(() => seen.push(el.textContent ?? '')).observe(el, {
          childList: true,
          characterData: true,
          subtree: true,
        });
      });
      await roomWithWalls(page, 'Kitchen', 'new');
      // The change: "Recomputing…" (EZD-1613 wording), then the lines with "recomputed {time}".
      await expect(tid(page, 'takeoff-line').first()).toBeVisible({ timeout: 30_000 });
      await expect(tid(page, 'takeoff-summary')).toContainText('recomputed');
      const seen = await page.evaluate(() => (window as unknown as { __summary: string[] }).__summary);
      expect(seen).toContain('Recomputing…');
    },
  },
  {
    screen: 'S19',
    row: 'stale vs current model version',
    run: async ({ page, signInAs }) => {
      const { tenant, ids, user } = await company(EDITOR);
      // A sent Version 1 whose stored takeoff has one line; the working copy has none.
      const sql = harnessSql();
      const [ver] = await sql<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
        values (${ids.P1}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
      const line = { roomId: null, roomName: null, trade: 'paint', item: 'paint_walls', key: null, unit: 'sq ft', qty: 100 };
      await sql`insert into public.takeoff (tenant_id, project_id, model_version_id, lines, schema_version)
        values (${tenant}::uuid, ${ids.P1}::uuid, ${ver!.id}::uuid, ${sql.json([line])}, 1)`;
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await openTakeoff(page);
      // EZD-1613 wording "1 line differs from {label}"; the label of a version with no name is "Version {n}".
      await expect(tid(page, 'takeoff-differ')).toHaveText('1 line differs from Version 1');
      // Picking the stored version shows it, with no difference line.
      await tid(page, 'takeoff-source').selectOption({ label: 'Version 1' });
      await expect(tid(page, 'takeoff-panel')).toContainText('Showing Version 1.');
      await expect(tid(page, 'takeoff-line')).toHaveCount(1);
      await expect(tid(page, 'takeoff-differ')).toHaveCount(0);
    },
  },
  {
    screen: 'S19',
    row: 'offline',
    run: async ({ page, signInAs, network }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await openTakeoff(page);
      await expect(tid(page, 'takeoff-empty')).toBeVisible();
      await tid(page, 'left-panel-tab-layers').click();
      await network.set(page, 'off');
      // Offline the takeoff still works out in the browser; the snapshots need a connection (EZD-1613 Settled).
      await roomWithWalls(page, 'Kitchen', 'new');
      await openTakeoff(page);
      await expect(tid(page, 'takeoff-line').first()).toBeVisible({ timeout: 30_000 });
      await expect(tid(page, 'takeoff-panel')).toContainText('Snapshots need a connection.');
      await network.set(page, 'on');
    },
  },
];


// ---------------------------------------------------------------- S07 3D view

// The 3D test kitchen (packages/geometry/src/scene3d/fixtures/kitchen-3d.md) and its catalog answers, as
// scene-3d.spec.ts and scene-3d-memory.spec.ts.
const REPO = existsSync(path.join(process.cwd(), 'packages')) ? process.cwd() : path.join(process.cwd(), '..');
const KITCHEN = JSON.parse(
  readFileSync(path.join(REPO, 'packages/geometry/src/scene3d/fixtures/kitchen-3d.model.json'), 'utf8'),
) as { objects: { id: string; type: string; schema_version: number; data: Record<string, unknown> }[] };
const CATALOG_ID = /c0000000-0000-4000-8000-00000000000([123])$/;
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const KITCHEN_ITEMS: Record<string, { height: number | null; textureUrl: string | null; thumbUrl: string | null }> = {
  '1': { height: null, textureUrl: PIXEL, thumbUrl: PIXEL },
  '2': { height: null, textureUrl: null, thumbUrl: PIXEL },
  '3': { height: 40, textureUrl: null, thumbUrl: null },
};
// EZD-1015 wording (vault/build/assumptions/EZD-1015.md).
const LOW_MEMORY = 'Low memory. 3D is in a lighter mode: plain colors, no scan mesh.';

type Win3d = {
  __ezdraft3d?: {
    stats(): { textured: number; walls: number; shown: boolean };
    memory(): { lighter: boolean; contextLost: boolean };
    lowMemory(): void;
    ndcOf(p: [number, number, number]): [number, number];
  };
};
const stats3d = (page: Page) => page.evaluate(() => (window as unknown as Win3d).__ezdraft3d!.stats());

// The kitchen into the editor's store on the project's own floor, as existing work (the editor opens on Existing).
async function kitchen(page: Page) {
  const floor = await floorId(page);
  await page.evaluate(
    ({ k, floor }) => {
      const fresh = new Map(k.objects.map((o) => [o.id, crypto.randomUUID()]));
      fresh.set(k.objects.find((o) => o.type === 'floor')!.id, floor);
      let text = JSON.stringify(k.objects.filter((o) => o.type !== 'floor'));
      for (const [from, to] of fresh) text = text.split(from).join(to);
      text = text.split('"status":"new"').join('"status":"existing"');
      const list = JSON.parse(text) as typeof k.objects;
      (window as unknown as { __ezdraftEditor: { edit(c: unknown[]): string[] } }).__ezdraftEditor.edit(
        list.map((o) => ({ id: o.id, value: { type: o.type, schemaVersion: o.schema_version, data: o.data } })),
      );
    },
    { k: KITCHEN, floor },
  );
}

async function catalogStub(page: Page, held?: Promise<void>) {
  await page.route('**/api/catalog/c0000000-*', async (route) => {
    const n = CATALOG_ID.exec(new URL(route.request().url()).pathname)?.[1];
    if (held) await held;
    if (n === undefined) await route.fulfill({ status: 404, json: { error: 'not_found' } });
    else await route.fulfill({ status: 200, json: { item: KITCHEN_ITEMS[n] } });
  });
}

const GROUP_NAME = 'Ceiling beams';
// A room with its four walls and one option group A, B, C (as send-options.spec.ts); returns the option ids.
async function optionsModel(page: Page) {
  await roomWithWalls(page, 'Family room');
  const groupId = crypto.randomUUID();
  const opts = { A: crypto.randomUUID(), B: crypto.randomUUID(), C: crypto.randomUUID() };
  const names = { A: 'Box beams', B: 'Solid beams', C: 'Faux beams' };
  await edit(
    page,
    (['A', 'B', 'C'] as const).map((l) => ({
      id: opts[l],
      value: v('design_option', { groupId, groupName: GROUP_NAME, label: l, name: names[l], status: 'draft', modelDelta: [] }),
    })),
  );
  return { groupId, opts };
}

// A point on the inside face of the room's north wall (y 120), as scene-3d-finish.spec.ts NORTH_INSIDE.
async function northWallPoint(page: Page) {
  const rect = await tid(page, 'scene-3d-surface').boundingBox();
  if (!rect) throw new Error('no 3D surface');
  const [x, y] = await page.evaluate(
    (q) => (window as unknown as Win3d).__ezdraft3d!.ndcOf(q),
    [72, 115.5, 80] as [number, number, number],
  );
  return { x: rect.x + ((x + 1) / 2) * rect.width, y: rect.y + ((1 - y) / 2) * rect.height };
}

const SENDER = [...EDITOR, 'send_to_client', 'run_standard_renders'];

// Send options to client through the Send dialog (as send-options.spec.ts); the pill then reads Sent · Version n.
async function sendOptions(page: Page, n: number) {
  await tid(page, 'scene-3d-option-send').click();
  await expect(tid(page, 'send-composer')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  await expect(tid(page, 'send-option-group')).toBeChecked();
  await tid(page, 'send-submit').click();
  await expect(tid(page, 'send-dialog')).toHaveAttribute('data-send-state', 'sent', { timeout: 60_000 });
  await tid(page, 'send-cancel').click();
  await expect(tid(page, 'scene-3d-options-status')).toHaveText(`Sent · Version ${n}`, { timeout: 30_000 });
}

async function optionsSaved(projectId: string) {
  await expect
    .poll(
      async () =>
        (
          await harnessSql()<{ n: number }[]>`select count(*)::int as n from public.model_object
            where project_id = ${projectId}::uuid and type = 'design_option' and not deleted`
        )[0]?.n,
      { timeout: 30_000 },
    )
    .toBe(3);
}

const s07: Case[] = [
  {
    screen: 'S07',
    row: 'Empty',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await open3dTab(page);
      await expect(tid(page, 'scene-3d-empty')).toHaveText('Draw walls in Plan to see 3D');
    },
  },
  {
    screen: 'S07',
    row: 'Loading',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      let release: () => void = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await catalogStub(page, held);
      await openEditor(page, ids.P1);
      await kitchen(page);
      await open3dTab(page);
      // Geometry first: the walls are drawn while the textures' reads are out (EZD-1001c).
      expect((await stats3d(page)).walls).toBeGreaterThan(0);
      expect((await stats3d(page)).textured).toBe(0);
      // Textures after: the two catalog items with a picture are textured once the reads answer.
      release();
      await expect.poll(async () => (await stats3d(page)).textured).toBe(2);
    },
  },
  {
    screen: 'S07',
    row: 'Error',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await catalogStub(page);
      await openEditor(page, ids.P1);
      await kitchen(page);
      await open3dTab(page);
      await expect(tid(page, 'scene-3d-memory')).toHaveCount(0);
      // Out of memory (the EZD-1015 test hook takes the context-loss path): the message and the lighter mode.
      await page.evaluate(() => (window as unknown as Win3d).__ezdraft3d!.lowMemory());
      const warning = tid(page, 'scene-3d-memory');
      await expect(warning).toHaveAttribute('role', 'alert');
      await expect(warning).toContainText(LOW_MEMORY);
      await expect
        .poll(() => page.evaluate(() => (window as unknown as Win3d).__ezdraft3d!.memory().lighter))
        .toBe(true);
      await expect(warning.getByRole('button', { name: 'Full detail' })).toBeVisible();
    },
  },
  {
    screen: 'S07',
    row: 'Model out of sync',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(EDITOR);
      await signInAs(user.email);
      await page.goto(`/projects/${ids.P1}`);
      await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
      await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
      // The 3D code held (it loads on the first input, which is the press of 3D here): "Updating from plan" until
      // the scene is made from the current model, then "Model synced with plan" (en.ts office.scene3d.*).
      const release = await hold(page, '**/_next/static/chunks/**');
      await tab(page, '3D').click();
      await expect(tid(page, 'scene-3d-sync')).toHaveText('Updating from plan');
      release();
      await expect(tid(page, 'scene-3d-sync')).toHaveText('Model synced with plan', { timeout: 30_000 });
    },
  },
  {
    screen: 'S07',
    row: 'Locked / view-only',
    timeout: 240_000,
    run: async (fx) => {
      const { A, B, ids } = await twoPeople(fx, SENDER);
      await optionsModel(A);
      await optionsSaved(ids.P1);
      await savedJustNow(A);
      await openEditor(B, ids.P1);
      await expect(tid(B, 'lock-banner')).toBeVisible();
      await open3dTab(B);
      // Camera, layers, views list, Save view, Send and Render usable.
      await expect(tid(B, 'scene-3d-home')).toBeEnabled();
      await expect(tid(B, 'scene-3d-panel')).toBeVisible();
      await expect(tid(B, 'scene-3d-views')).toBeVisible();
      await expect(tid(B, 'scene-3d-save-view')).toBeEnabled();
      await expect(tid(B, 'scene-3d-option-send')).toBeEnabled();
      await expect(tid(B, 'scene-3d-option-render')).toBeEnabled();
      // Option editing off: Duplicate option disabled; options can still be selected (assumptions EZD-1010).
      await expect(tid(B, 'scene-3d-option-duplicate')).toBeDisabled();
      await tid(B, 'scene-3d-option-select-B').click();
      await expect(tid(B, 'scene-3d-option-select-B')).toHaveAttribute('aria-pressed', 'true');
      // Apply finish needs the lock: the right-click menu has no Apply finish (assumptions EZD-1007 Settled "Right-click
      // menu and lock": hidden without it).
      const at = await northWallPoint(B);
      await B.mouse.click(at.x, at.y, { button: 'right' });
      await expect(tid(B, 'scene-3d-menu').getByRole('menuitem')).toHaveText(['Edit in plan', 'Hide']);
    },
  },
  {
    screen: 'S07',
    row: 'Offline',
    timeout: 180_000,
    run: async ({ page, signInAs, network }) => {
      const { ids, user } = await company(SENDER);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      await optionsModel(page);
      await open3dTab(page);
      await expect(tid(page, 'scene-3d-option-send')).toBeEnabled();
      await expect(tid(page, 'scene-3d-option-render')).toBeEnabled();
      await network.set(page, 'off');
      // The last loaded version stays viewable; Send options is disabled (assumptions EZD-1206 "offline").
      await expect(tid(page, 'scene-3d-options')).toBeVisible();
      await expect(tid(page, 'scene-3d-sync')).toHaveText('Model synced with plan');
      await expect(tid(page, 'scene-3d-option-send')).toBeDisabled();
      // S07 States Offline "Send options and Render disabled": Render A/B/C too (built by EZD-1709b, Q-0790).
      await expect(tid(page, 'scene-3d-option-render')).toBeDisabled();
      await network.set(page, 'on');
      await expect(tid(page, 'scene-3d-option-render')).toBeEnabled();
    },
  },
  {
    screen: 'S07',
    row: 'Permission-denied',
    timeout: 240_000,
    run: async (fx) => {
      const { A, B, ids } = await twoPeople(fx, VIEWER);
      await optionsModel(A);
      await optionsSaved(ids.P1);
      await savedJustNow(A);
      await openEditor(B, ids.P1);
      await open3dTab(B);
      await expect(tid(B, 'scene-3d-options')).toBeVisible();
      // Hidden, not greyed (Q-0214): cost values, Send, Copy link and Render.
      await expect(tid(B, 'scene-3d-option-internal-A')).toHaveText('Internal · not shown to client');
      await expect(tid(B, 'scene-3d-option-cost-A')).toHaveCount(0);
      await expect(tid(B, 'scene-3d-options')).not.toContainText('$');
      await expect(tid(B, 'scene-3d-option-send')).toHaveCount(0);
      await expect(tid(B, 'scene-3d-option-copy-link')).toHaveCount(0);
      await expect(tid(B, 'scene-3d-option-render')).toHaveCount(0);
      await expect(tid(B, 'scene-3d-option-duplicate')).toHaveCount(0);
    },
  },
  {
    screen: 'S07',
    row: 'Options sent',
    timeout: 300_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(SENDER);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      const { wallIds } = await roomWithWalls(page, 'Kitchen');
      const groupId = crypto.randomUUID();
      await edit(
        page,
        (['A', 'B', 'C'] as const).map((l) => ({
          id: crypto.randomUUID(),
          value: v('design_option', { groupId, groupName: GROUP_NAME, label: l, name: `Option ${l}`, status: 'draft', modelDelta: [] }),
        })),
      );
      await optionsSaved(ids.P1);
      await open3dTab(page);
      await expect(tid(page, 'scene-3d-options-status')).toHaveText('Draft');
      await sendOptions(page, 1);
      const sent = () => harnessSql()<{ version_no: number; model_json: unknown }[]>`
        select version_no, model_json from public.model_version
        where project_id = ${ids.P1}::uuid and is_sent order by version_no`;
      const first = await sent();
      expect(first.map((r) => r.version_no)).toEqual([1]);
      // Editing continues on the working copy: a wall moved is saved, and Version 1 stays as it was sent.
      const wall = (await objects(page)).find((o) => o.id === wallIds[0])!;
      const g = wall.data.geometry as { start: Point; end: Point };
      await edit(page, [
        {
          id: wall.id,
          value: v('wall', {
            ...wall.data,
            geometry: { ...g, start: { x: g.start.x, y: g.start.y - 12 }, end: { x: g.end.x, y: g.end.y - 12 } },
          }),
        },
      ]);
      await savedJustNow(page);
      expect((await sent())[0]!.model_json).toEqual(first[0]!.model_json);
      // The next send makes a new version, for a new signature.
      await sendOptions(page, 2);
      expect((await sent()).map((r) => r.version_no)).toEqual([1, 2]);
    },
  },
  {
    screen: 'S07',
    row: 'Option approved',
    timeout: 240_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(SENDER);
      await signInAs(user.email);
      await openEditor(page, ids.P1);
      const { opts } = await optionsModel(page);
      await optionsSaved(ids.P1);
      await open3dTab(page);
      await sendOptions(page, 1);
      // The client chose B and signed (rows as option-choice.spec.ts AC-EZD-1207-5).
      const sql = harnessSql();
      const [s] = await sql<{ id: string; offer: string }[]>`
        select sp.id, g ->> 'offerId' as offer from public.sent_package sp,
          jsonb_array_elements(sp.shared -> 'optionGroups') g
        where sp.project_id = ${ids.P1}::uuid and sp.kind = 'client'`;
      await sql`insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
        select sp.tenant_id, sp.project_id, sp.id, ${s!.offer}::uuid, ${opts.B} from public.sent_package sp
        where sp.id = ${s!.id}::uuid`;
      const setId = crypto.randomUUID();
      await sql`insert into public.selection_set (id, tenant_id, project_id, sent_package_id, model_version_id, items,
          printed_name, verified_email, signature_path, approved_tz)
        select ${setId}::uuid, sp.tenant_id, sp.project_id, sp.id, sp.model_version_id, '[]'::jsonb, 'Jo Client',
          'jo@example.test', sp.tenant_id::text || '/' || sp.project_id::text || '/approvals/' || ${setId} || '.png',
          'America/New_York'
        from public.sent_package sp where sp.id = ${s!.id}::uuid`;
      await openEditor(page, ids.P1);
      await open3dTab(page);
      // B approved, A and C archived with it; the group is read only (assumptions EZD-1214 "After approval").
      await expect(tid(page, 'scene-3d-option-status-B')).toHaveText('Approved', { timeout: 30_000 });
      await expect(tid(page, 'scene-3d-option-status-A')).toHaveText('Archived');
      await expect(tid(page, 'scene-3d-option-status-C')).toHaveText('Archived');
      await expect(tid(page, 'scene-3d-option-duplicate')).toBeDisabled();
      await expect(tid(page, 'scene-3d-option-send')).toBeDisabled();
    },
  },
];

export const cases: Case[] = [...s06, ...s07, ...s19];
