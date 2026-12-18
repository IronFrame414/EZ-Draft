// EZD-1709b (AC-EZD-1709b-1): the States rows of S03 Plan editor, S05 Ceiling plan / RCP and S10 Detail editor, one
// case each. Setups are copied from the specs of the tickets that built each state: editor.spec.ts (EZD-120c),
// editor-states.spec.ts (EZD-225), edit-lock.spec.ts (EZD-126), sent-versions.spec.ts (EZD-121), resolve-gap.spec.ts
// (EZD-213c), ceiling-rcp.spec.ts (EZD-502, EZD-503, EZD-514), ceiling-beam-finish.spec.ts (EZD-516),
// rcp-make-options.spec.ts (EZD-1011), fixture-schedule.spec.ts (EZD-508) and the detail-*.spec.ts files (EZD-801 on).
// Expected values: the S03, S05 and S10 States rows; Q-0214 (failed load inline with Retry; no access text; controls
// hidden, not greyed); Q-0501 (the office editor offline banner "Offline. Changes are saved on this device and will
// sync.", which replaces S03's "Offline · changes will sync"); Q-0591 (the empty-plan hint names only the drawing
// tools); Q-0630 row 27 ("Not on a wall" in the inspector); Q-0700 05 "Versions labels"; the wording rows of EZD-126
// (board S06 banner and toasts), EZD-120c ("Changes not saved", "Not saved", "Couldn't load this project."), EZD-213c
// ('1/2" gap'), EZD-514 (Joists status), EZD-503 (summary), EZD-801 and EZD-814 (badges), EZD-809 (warnings) as en.ts
// holds them. The lock UI loads on the first input in the editor (11 rule 7), so each editor page moves the mouse.
import {
  CURRENT_SCHEMA_VERSION,
  createOpeningData,
  createWallData,
  newDetailData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
import { wallTopProfile } from '@ezdraft/geometry/ceiling';
import { adminDb, expect, harnessSql, type expectTouchTargets } from '../../test-harness/e2e/test';
import { freshStream } from '../../test-harness/e2e/realtime-stream';
import { showCeilingSurface } from '../helpers/plan-surface';
import { scene3dReady } from '../helpers/scene-3d';
import {
  aside,
  company,
  EDITOR,
  edit,
  editorReady,
  fail500,
  hold,
  member,
  NO_ACCESS,
  objects,
  rail,
  savedJustNow,
  saveSettled,
  tid,
  tool,
  VIEWER,
  type Case,
  type Fx,
} from './shared';
import { expectEditorReady } from '../../test-harness/e2e/editor-ready';

// Playwright's Page, read off the harness (only *.spec.ts files import @playwright/test: conventions C7).
type Page = Parameters<typeof expectTouchTargets>[0];

// The drawing tools of the plan rail (editor-states.spec.ts DRAWING); Select and Measure are not drawing tools.
const DRAWING = ['move', 'wall', 'room-rect', 'door', 'window', 'fixtures', 'sketch'];
// The ceiling rail in S05 order (ceiling-rcp.spec.ts CEILING_RAIL).
const CEILING_RAIL = [
  'select',
  'ceiling-type',
  'beam',
  'recessed-light',
  'ceiling-fan',
  'act-grid',
  'hvac',
  'detector',
  'low-voltage',
  'access-panel',
  'soffit',
  'tag',
];
const OFFLINE = 'Offline. Changes are saved on this device and will sync.';
const PAUSED = 'Editing tools paused while view only';
const LOAD_ROUTE = '**/api/projects/*/model';
const SAVE_ROUTE = '**/api/projects/*/objects';
const BANNER = (name: string) =>
  new RegExp(`^${name} is editing since \\d{1,2}:\\d\\d [AP]M · view onlyYou can pan, zoom and measure`);

type View = { x: number; y: number; ppi: number };
type PlanWin = {
  __ezdraftPlan: {
    handle: { setView(v: View): void; modelToScreen(p: Point): Point };
    drawn(): { surface: string };
  };
  __ezdraftSelection: { ids(): string[] };
};

const pt = (x: number, y: number): Point => ({ x, y });
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');
const toasts = (page: Page) => page.locator('[data-toast-viewport][data-placement="canvas"] [data-toast]');
const selectedIds = (page: Page) =>
  page.evaluate(() => (window as unknown as PlanWin).__ezdraftSelection.ids());
const make = (id: string, type: string, data: unknown) => ({
  id,
  value: { type, schemaVersion: CURRENT_SCHEMA_VERSION, data },
});

// The plan editor, ready, with its canvas drawn and the lock UI loaded.
async function openPlan(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
  await page.mouse.move(800, 500);
  await page.mouse.move(810, 510);
}

// view: model (0,0) at region px (128, 384); 8/3 px per inch (as editor-states.spec.ts).
async function view(page: Page) {
  await page.evaluate(() =>
    (window as unknown as PlanWin).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as PlanWin).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 })),
    )
    .toEqual({ x: 128, y: 384 });
}

async function clickModel(page: Page, p: Point) {
  const box = await canvasRegion(page).boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate((q) => (window as unknown as PlanWin).__ezdraftPlan.handle.modelToScreen(q), p);
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

async function floorId(page: Page): Promise<string> {
  await page.waitForFunction(() => '__ezdraftEditor' in window);
  const floor = (await objects(page)).find((o) => o.type === 'floor');
  if (!floor) throw new Error('no floor');
  return floor.id;
}

// Renames the floor through the editor hook (editor.spec.ts E).
async function rename(page: Page, name: string) {
  const id = await floorId(page);
  return edit(page, [{ id, value: { type: 'floor', schemaVersion: 1, data: { name, order: 1 } } }]);
}

async function dbFloorName(projectId: string): Promise<unknown> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('data')
    .eq('project_id', projectId)
    .eq('type', 'floor')
    .single();
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return (data.data as { name?: unknown }).name;
}

// The number of records in a store of the device database (editor.spec.ts IDB).
// The stored device rows of `projectId` (a recessed light is a `device` model object, EZD-507).
async function lights(projectId: string): Promise<number> {
  const rows = await harnessSql()<{ n: number }[]>`
    select count(*)::int as n from public.model_object
    where project_id = ${projectId}::uuid and type = 'device' and not deleted`;
  return rows[0]!.n;
}

const idb = (page: Page, store: 'outbox' | 'working_copy') =>
  page.evaluate(
    (s) =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('ezdraft-device');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains(s)) {
            db.close();
            resolve(0);
            return;
          }
          const count = db.transaction(s, 'readonly').objectStore(s).count();
          count.onerror = () => reject(count.error);
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
        };
      }),
    store,
  );

// One wall (0,0)->(144,0) through the editor hook; returns its id.
async function addWall(page: Page): Promise<string> {
  const level = await floorId(page);
  const w = createWallData({ start: pt(0, 0), end: pt(144, 0), level, thicknessSide: 'right' });
  if (!w.ok) throw new Error('wall data');
  const id = crypto.randomUUID();
  await edit(page, [make(id, 'wall', w.data)]);
  return id;
}

// A closed 144 x 120 Family room with four Existing walls (ceiling-rcp.spec.ts seedRoom); `vaulted` gives it a ridge
// east-west at 13' 0" (156") over the 8' 0" walls.
async function seedRoom(page: Page, vaulted = false): Promise<{ room: string; walls: string[] }> {
  const level = await floorId(page);
  const ring: Point[] = [pt(0, 0), pt(144, 0), pt(144, 120), pt(0, 120)];
  const walls = ring.map((start, i) => {
    const made = createWallData({ start, end: ring[(i + 1) % 4]!, level, thicknessSide: 'right', status: 'existing' });
    if (!made.ok) throw new Error('wall data');
    return make(crypto.randomUUID(), 'wall', made.data);
  });
  const room = make(crypto.randomUUID(), 'room', {
    geometry: { boundary: ring },
    status: 'existing',
    level,
    attributes: vaulted
      ? {
          ...newRoomAttributes('Family room'),
          ceilingType: 'vaulted',
          ceiling: {
            heightsBy: 'pitch',
            wallHeights: [],
            pointHeights: [],
            pitch: 9.4,
            ridge: { start: pt(0, 60), end: pt(144, 60), height: 156 },
          },
        }
      : newRoomAttributes('Family room'),
    closureOverride: null,
  });
  await edit(page, [...walls, room]);
  return { room: room.id, walls: walls.map((w) => w.id) };
}

// The GAP walls of resolve-gap.spec.ts: (0,0)->(144,0)->(144,120)->(0,120)->(0,0.5), a 1/2" gap.
async function addGap(page: Page) {
  const level = await floorId(page);
  const pts = [pt(0, 0), pt(144, 0), pt(144, 120), pt(0, 120), pt(0, 0.5)];
  const changes = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const made = createWallData({ start: pts[i]!, end: pts[i + 1]!, level, thicknessSide: 'right' });
    if (!made.ok) throw new Error('wall data');
    changes.push(make(crypto.randomUUID(), 'wall', made.data));
  }
  await edit(page, changes);
}

// On the Ceiling surface, the Beam key places a set in the room; V ends the tool (rcp-make-options.spec.ts).
async function placeBeams(page: Page) {
  await page.keyboard.press('b');
  await expect(tool(page, 'beam')).toHaveAttribute('aria-pressed', 'true');
  await clickModel(page, pt(72, 60));
  await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
  await expect.poll(async () => (await objects(page)).filter((o) => o.type === 'beam').length).toBe(1);
  await page.keyboard.press('v');
  await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
}

// Two members of one company in their own browsers: A (Alex Holder, Edit model) and B with `bPerms` (Bea Editor).
async function twoPeople(fx: Fx, bPerms: string[] = EDITOR) {
  const { tenant, ids, user } = await company(EDITOR, 'Alex Holder');
  const b = await member(tenant, bPerms, 'Bea Editor');
  const [A, B] = await fx.sessions.open([user.email, b.email]);
  return { tenant, ids, A: A!.page, B: B!.page };
}

// ---- S10 helpers -------------------------------------------------------------------------------------------------

async function savedDetails(projectId: string) {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('object_id, data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return data as { object_id: string; data: { title: string; shapes: unknown[]; parts: unknown[] } }[];
}

// A blank detail made from the Empty state's "+ New detail" (detail-shape-tools.spec.ts newDetail).
async function newBlankDetail(page: Page, projectId: string, title = 'Floating shelf profile') {
  await page.goto(`/projects/${projectId}/details/new`);
  await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
  await page.getByTestId('new-detail-title').fill(title);
  await page.getByRole('dialog', { name: 'New detail' }).getByRole('button', { name: 'Create' }).click();
  await expect(page.getByTestId('detail-drawing')).toBeVisible();
}

// A detail object through the plan editor's hook, saved; returns its id. `leaders` crossing gives a warning.
async function seedDetail(page: Page, projectId: string, crossing = false): Promise<string> {
  await openPlan(page, projectId);
  const id = crypto.randomUUID();
  const layer = crypto.randomUUID();
  const data = newDetailData({
    number: 1,
    title: 'Shower curb',
    scale: '1-1/2',
    start: 'blank',
    layerId: layer,
    layerName: 'Layer 1',
  });
  const leader = (n: number, points: Point[]) => ({
    id: crypto.randomUUID(),
    points,
    attachedTo: null,
    text: `Note ${n}`,
    partId: null,
    keynoteId: null,
    layer,
  });
  const leaders = crossing ? [leader(1, [pt(0, 0), pt(10, 10)]), leader(2, [pt(0, 10), pt(10, 0)])] : [];
  await edit(page, [make(id, 'detail', { ...data, leaders })]);
  await savedJustNow(page);
  return id;
}

async function openDetail(page: Page, projectId: string, detailId: string) {
  await page.goto(`/projects/${projectId}/details/${detailId}`);
  await expect(page.locator('[data-detail-state="ready"]')).toBeVisible({ timeout: 30_000 });
}

// ---- the cases ---------------------------------------------------------------------------------------------------

const all: Case[] = [
  // ======================================== S03 Plan editor ========================================
  {
    screen: 'S03',
    row: 'Empty',
    // S03 "grid only with a hint to pick a template or draw walls"; Q-0591: the hint names only the drawing tools
    // (templates are picked in New project) and shows only with Edit model; en.ts office.plan.empty_hint.
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await expect(tid(page, 'plan-empty-hint')).toHaveText('Draw walls with Wall (W) or Room rectangle (R).');
      await addWall(page);
      await expect(tid(page, 'plan-empty-hint')).toHaveCount(0);
    },
  },
  {
    screen: 'S03',
    row: 'Loading',
    // S03 "canvas skeleton; tools disabled until model loads" (EZD-225 E1).
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      const release = await hold(page, LOAD_ROUTE);
      await page.goto(`/projects/${ids.P1}`);
      await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'loading');
      await expect(tid(page, 'editor-state').locator('[data-skeleton]').first()).toBeVisible();
      const buttons = rail(page).locator('[data-rail-tool]');
      await expect(buttons.first()).toBeVisible();
      const n = await buttons.count();
      for (let i = 0; i < n; i += 1) await expect(buttons.nth(i)).toBeDisabled();
      release();
      await editorReady(page);
      for (const id of ['select', ...DRAWING]) await expect(tool(page, id)).toBeEnabled();
    },
  },
  {
    screen: 'S03',
    row: 'Saving / saved',
    // S03 '"Saving…", "Saved just now", "Saved N min ago"' (EZD-120c B3).
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await page.clock.install();
      await openPlan(page, ids.P1);
      await rename(page, 'Floor A');
      await expect(tid(page, 'save-state')).toHaveText('Saving…');
      // EZD-2152: the save (2 s after the edit, then the request) has ended before the word is read; on a busy lane
      // gate the word was still "Saving…" 5 s after the edit (EZD-2138, 2026-12-12).
      await saveSettled(page);
      await expect(tid(page, 'save-state')).toHaveText('Saved just now');
      await expect.poll(() => dbFloorName(ids.P1)).toBe('Floor A');
      await page.clock.fastForward(60_000);
      await expect(tid(page, 'save-state')).toHaveText('Saved 1 min ago');
    },
  },
  {
    screen: 'S03',
    row: 'Error saving',
    // S03 'banner "Changes not saved" with Retry; edits kept locally' (EZD-120c B5).
    timeout: 60_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await page.route(SAVE_ROUTE, fail500);
      await rename(page, 'Floor A');
      const banner = tid(page, 'save-failed-banner');
      await expect(banner).toContainText('Changes not saved', { timeout: 20_000 });
      await expect(tid(page, 'save-state')).toHaveText('Not saved');
      expect(await idb(page, 'outbox')).toBe(1);
      expect(await dbFloorName(ids.P1)).toBe('Floor 1');
      await page.unroute(SAVE_ROUTE);
      await banner.getByRole('button', { name: 'Retry' }).click();
      await expect(banner).toHaveCount(0);
      await expect.poll(() => dbFloorName(ids.P1)).toBe('Floor A');
    },
  },
  {
    screen: 'S03',
    row: 'Offline',
    // S03 "edits continue and save on the device"; Q-0501 banner wording; "edit lock is held" (Stop editing stays).
    run: async ({ page, signInAs, network }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await expect(tid(page, 'stop-editing')).toBeVisible();
      await network.set(page, 'off');
      await rename(page, 'Floor A');
      await expect(page.locator('[data-state="offline"]')).toHaveText(OFFLINE);
      await expect.poll(() => idb(page, 'outbox')).toBe(1);
      expect(await dbFloorName(ids.P1)).toBe('Floor 1');
      await expect(tid(page, 'stop-editing')).toBeVisible();
      await network.set(page, 'on');
      await expect(page.locator('[data-state="offline"]')).toHaveCount(0);
      await expect.poll(() => dbFloorName(ids.P1)).toBe('Floor A');
      await expect(tid(page, 'stop-editing')).toBeVisible();
    },
  },
  {
    screen: 'S03',
    row: 'Locked / view-only',
    // AC-EZD-2190-3: passes 10 runs in a row under another lane's gate; freshStream before each lock-event step.
    // S03 amber banner "<Name> is editing since <time>" with Request edit; edit tools disabled; green "Available to
    // edit" on release; the first Start editing gets the lock; Stop editing saves first (EZD-126 E3, EZD-225 E3).
    timeout: 180_000,
    run: async (fx) => {
      const { ids, A, B } = await twoPeople(fx);
      await openPlan(A, ids.P1);
      await expect(tid(A, 'stop-editing')).toBeVisible();
      await openPlan(B, ids.P1);
      await expect(tid(B, 'lock-banner')).toHaveText(BANNER('Alex Holder'));
      await expect(tid(B, 'lock-request-edit')).toBeVisible();
      for (const id of DRAWING) await expect(tool(B, id)).toBeDisabled();
      await expect(tid(B, 'tools-paused-note')).toHaveText(PAUSED);
      // The holder's last edit, then Stop editing: saved first, then released.
      await rename(A, 'Floor A');
      // B learns of the release and A of the next holder only from a lock event: the local stream must be live.
      await freshStream(harnessSql());
      await tid(A, 'stop-editing').click();
      await expect(tid(A, 'stop-editing')).toHaveCount(0);
      expect(await dbFloorName(ids.P1)).toBe('Floor A');
      await expect(tid(B, 'lock-banner')).toHaveCount(0);
      await expect(toasts(B)).toContainText('Available to edit · Alex Holder left the plan');
      await freshStream(harnessSql());
      await toasts(B).getByRole('button', { name: 'Start editing' }).click();
      await editorReady(B);
      await B.mouse.move(700, 400);
      await expect(tid(B, 'stop-editing')).toBeVisible();
      for (const id of DRAWING) await expect(tool(B, id)).toBeEnabled();
      await expect(tid(A, 'lock-banner')).toHaveText(BANNER('Bea Editor'));
    },
  },
  {
    screen: 'S03',
    row: 'Request edit pending',
    // AC-EZD-2190-3: passes 10 runs in a row under another lane's gate; freshStream before each lock-event step.
    // S03 "editor gets release / keep prompt; auto release after 5 minutes with the editor's work saved first"
    // (EZD-126 E1: the deadline is moved into the past and the holder's next save releases, 09o Auto-release row 1).
    timeout: 180_000,
    run: async (fx) => {
      const { ids, A, B } = await twoPeople(fx);
      await openPlan(A, ids.P1);
      await expect(tid(A, 'stop-editing')).toBeVisible();
      await openPlan(B, ids.P1);
      // A learns of the request and B of the auto release only from a lock event: the local stream must be live.
      await freshStream(harnessSql());
      await tid(B, 'lock-request-edit').click();
      await expect(tid(B, 'lock-requested')).toHaveText(/^Requested \d{1,2}:\d\d [AP]M$/);
      const prompt = tid(A, 'holder-prompt');
      await expect(prompt).toContainText('Bea Editor wants to edit');
      await expect(tid(A, 'holder-prompt-release')).toBeVisible();
      await expect(tid(A, 'holder-prompt-keep')).toBeVisible();
      await expect(tid(A, 'holder-prompt-countdown')).toHaveText(/^[45]:[0-5]\d$/);
      // The holder's work is saved as it is made (autosave), so it is in before the deadline.
      await rename(A, 'Floor A');
      await savedJustNow(A);
      // The deadline just past (it must stay after requested_at, edit_request_deadline); the holder's next lock read
      // or save releases at once (09o Auto-release row 1).
      await harnessSql()`
        update public.edit_request set deadline_at = now() - interval '1 millisecond'
        where project_id = ${ids.P1}::uuid and response is null and requested_at < now() - interval '1 millisecond'`;
      await freshStream(harnessSql());
      await rename(A, 'Floor B');
      await expect(prompt).toHaveCount(0);
      await expect(tid(A, 'lock-lost-banner')).toHaveAttribute('data-reason', 'auto');
      await expect(tid(A, 'stop-editing')).toHaveCount(0);
      expect(await dbFloorName(ids.P1)).toBe('Floor A');
      await expect(toasts(B)).toContainText('Available to edit · Alex Holder left the plan');
    },
  },
  {
    screen: 'S03',
    row: 'Permission-denied',
    // S03 "without Edit model, view-only without Request edit"; Q-0214 controls hidden (EZD-225 E2); a member without
    // View projects gets the no-access line (EZD-120c B7).
    timeout: 120_000,
    run: async (fx) => {
      const { tenant, ids, A, B } = await twoPeople(fx, VIEWER);
      await openPlan(A, ids.P1);
      await expect(tid(A, 'stop-editing')).toBeVisible();
      await openPlan(B, ids.P1);
      await expect(tid(B, 'lock-banner')).toBeVisible();
      await expect(tid(B, 'lock-request-edit')).toHaveCount(0);
      for (const id of DRAWING) await expect(tool(B, id)).toHaveCount(0);
      await expect(tool(B, 'select')).toBeEnabled();
      await expect(tid(B, 'save-state')).toHaveCount(0);
      const none = await member(tenant, [], 'Nia None');
      const [N] = await fx.sessions.open([none.email]);
      await N!.page.goto(`/projects/${ids.P1}`);
      await expect(tid(N!.page, 'no-access')).toHaveText(NO_ACCESS);
    },
  },
  {
    screen: 'S03',
    row: 'Sent or issued version',
    // S03 "that version is frozen; editing continues on a working copy"; Q-0700 05 "Versions labels" (header "Working
    // copy · Version N sent", EZD-121 S1); model_version documents never change (03b rule 7).
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company(['view_projects', 'edit_model', 'send_to_client']);
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await expect(tid(page, 'editor-version')).toHaveText('Working copy');
      await tid(page, 'header-share').click();
      await expect(tid(page, 'send-dialog')).toHaveAttribute('data-send-state', 'ready');
      await tid(page, 'send-submit').click();
      await expect(tid(page, 'send-dialog')).toHaveAttribute('data-send-state', 'sent');
      await tid(page, 'send-cancel').click();
      await expect(tid(page, 'editor-version')).toHaveText('Working copy · Version 1 sent');
      await rename(page, 'Floor A');
      await savedJustNow(page);
      await expect.poll(() => dbFloorName(ids.P1)).toBe('Floor A');
      const sent = await harnessSql()<{ model_json: unknown }[]>`
        select model_json from public.model_version where project_id = ${ids.P1}::uuid and is_sent`;
      expect(sent).toHaveLength(1);
      const doc = JSON.stringify(sent[0]!.model_json);
      expect(doc).toContain('"Floor 1"');
      expect(doc).not.toContain('"Floor A"');
      await expect(tid(page, 'editor-version')).toHaveText('Working copy · Version 1 sent');
    },
  },
  {
    screen: 'S03',
    row: 'Hosted item not on a wall',
    // S03 "red flag"; Q-0630 row 27: the object turns error red and the inspector says "Not on a wall" (EZD-225 E4).
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      const wallId = await addWall(page);
      const wall = (await objects(page)).find((o) => o.id === wallId)!;
      const door = createOpeningData({
        kind: 'door',
        host: { id: wallId, type: 'wall', data: wall.data as never },
        center: pt(72, 0),
      });
      const doorId = crypto.randomUUID();
      await edit(page, [
        make(doorId, 'opening', {
          ...door,
          geometry: { ...door.geometry, center: pt(72, -60), hostWallId: null, axis: pt(1, 0) },
        }),
      ]);
      await savedJustNow(page);
      await view(page);
      await clickModel(page, pt(72, -60));
      await expect.poll(() => selectedIds(page)).toEqual([doorId]);
      await expect(aside(page).getByTestId('inspector-not-on-wall')).toContainText('Not on a wall');
    },
  },
  {
    screen: 'S03',
    row: 'Room not closed',
    // S03 "gap shown": the gap marker with its size (EZD-213c, '1/2" gap').
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await addGap(page);
      await savedJustNow(page);
      await view(page);
      await expect(tid(page, 'gap-pill')).toBeVisible();
      await tid(page, 'gap-pill').click();
      await expect(tid(page, 'inspector-gap')).toBeVisible();
      await expect(tid(page, 'gap-size')).toHaveText('1/2" gap');
    },
  },

  // ======================================== S05 Ceiling plan / RCP ========================================
  {
    screen: 'S05',
    row: 'Empty',
    // S05 "room has no ceiling set; default is flat at the wall height. Fixture schedule shows 'No fixtures yet'"
    // (summary wording EZD-503).
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await seedRoom(page);
      await showCeilingSurface(page);
      await expect(tid(page, 'room-ceiling-type')).toHaveText('Flat');
      await expect(tid(page, 'room-ceiling-heights')).toHaveText('walls 8\' 0"');
      await expect(tid(page, 'fixture-schedule')).toContainText('No fixtures yet');
      await expect(tid(page, 'fixture-schedule-row')).toHaveCount(0);
    },
  },
  {
    screen: 'S05',
    row: 'Loading',
    // S05 "canvas skeleton while the model version loads": the RCP is a surface of the plan editor, so it opens from
    // the loaded editor; while the model loads the canvas skeleton shows and the surface switch is not there yet.
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      const release = await hold(page, LOAD_ROUTE);
      await page.goto(`/projects/${ids.P1}`);
      await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'loading');
      await expect(tid(page, 'editor-state').locator('[data-skeleton]').first()).toBeVisible();
      await expect(tid(page, 'surface-ceiling')).toHaveCount(0);
      release();
      await editorReady(page);
      await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
      await showCeilingSurface(page);
    },
  },
  {
    screen: 'S05',
    row: 'Error',
    // S05 "model failed to load or save; show retry; unsaved changes kept locally" (EZD-120c B5, B9 wording).
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await seedRoom(page);
      await savedJustNow(page);
      await showCeilingSurface(page);
      await page.route(SAVE_ROUTE, fail500);
      await tool(page, 'recessed-light').click();
      await clickModel(page, pt(36, 30));
      const banner = tid(page, 'save-failed-banner');
      await expect(banner).toContainText('Changes not saved', { timeout: 20_000 });
      expect(await idb(page, 'outbox')).toBe(1);
      await page.unroute(SAVE_ROUTE);
      await banner.getByRole('button', { name: 'Retry' }).click();
      await expect(banner).toHaveCount(0);
      await expect.poll(() => idb(page, 'outbox')).toBe(0);
      // A failed load: the message with Retry.
      await page.route(LOAD_ROUTE, fail500);
      await page.reload();
      await expect(page.getByText("Couldn't load this project.")).toBeVisible();
      await page.unroute(LOAD_ROUTE);
      await page.getByRole('button', { name: 'Retry' }).click();
      await editorReady(page);
    },
  },
  {
    screen: 'S05',
    row: 'Locked / view-only',
    // S05 "Amber banner (see 06). Rail tools other than Select disabled; inspector fields read only; Make options
    // disabled. Pan, zoom, select and measure allowed."
    timeout: 180_000,
    run: async (fx) => {
      const { ids, A, B } = await twoPeople(fx);
      await openPlan(A, ids.P1);
      await seedRoom(A);
      await showCeilingSurface(A);
      await placeBeams(A);
      await savedJustNow(A);
      await openPlan(B, ids.P1);
      await expect(tid(B, 'lock-banner')).toHaveText(BANNER('Alex Holder'));
      await showCeilingSurface(B);
      await expect(tool(B, 'select')).toBeEnabled();
      for (const t of CEILING_RAIL.slice(1)) await expect(tool(B, t)).toBeDisabled();
      await clickModel(B, pt(72, 60));
      await expect(tid(B, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
      await expect(tid(B, 'inspector-view-only')).toBeVisible();
      await expect(tid(B, 'beam-make-options')).toBeDisabled();
    },
  },
  {
    screen: 'S05',
    row: 'Offline',
    // S05 "editing continues if this user holds the lock; changes queue on device and sync on reconnect"; Q-0501.
    timeout: 90_000,
    run: async ({ page, signInAs, network }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await seedRoom(page);
      await savedJustNow(page);
      await showCeilingSurface(page);
      await view(page);
      // The light tool's code loads on its first press, so it is pressed once while online (the app-shell cache
      // keeps code already loaded; a tool never opened before cannot load offline).
      await tool(page, 'recessed-light').click();
      await expect(tool(page, 'recessed-light')).toHaveAttribute('aria-pressed', 'true');
      await network.set(page, 'off');
      // A ceiling edit offline: a recessed light placed in the room, listed in the fixture schedule at once.
      await clickModel(page, pt(36, 30));
      await expect(tid(page, 'fixture-schedule-row')).toHaveCount(1);
      await expect(page.locator('[data-state="offline"]')).toHaveText(OFFLINE);
      await expect.poll(() => idb(page, 'outbox')).toBe(1);
      expect(await lights(ids.P1)).toBe(0);
      await network.set(page, 'on');
      await expect.poll(() => idb(page, 'outbox')).toBe(0);
      await expect.poll(() => lights(ids.P1)).toBe(1);
    },
  },
  {
    screen: 'S05',
    row: 'Permission-denied',
    // S05 "user without Edit model sees view-only state without Request edit"; ceiling rail Select only.
    timeout: 120_000,
    run: async (fx) => {
      const { ids, A, B } = await twoPeople(fx, VIEWER);
      await openPlan(A, ids.P1);
      await expect(tid(A, 'stop-editing')).toBeVisible();
      await openPlan(B, ids.P1);
      await expect(tid(B, 'lock-banner')).toBeVisible();
      await expect(tid(B, 'lock-request-edit')).toHaveCount(0);
      await showCeilingSurface(B);
      await expect(tool(B, 'select')).toBeEnabled();
      for (const t of CEILING_RAIL.slice(1)) await expect(tool(B, t)).toBeDisabled();
    },
  },
  {
    screen: 'S05',
    row: 'Joists unknown',
    // S05 "keep-clear checks off; status bar says so"; board S05Ceiling footer, en.ts office.ceiling.status.joists_unknown.
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await seedRoom(page);
      await showCeilingSurface(page);
      await expect(tid(page, 'status-joists')).toHaveText('unknown · beam clash checks off');
    },
  },
  {
    screen: 'S05',
    row: 'Joists known',
    // S05 "keep-clear checks on" (EZD-514: Framing known Enter locations; en.ts office.ceiling.status.joists_entered).
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      await seedRoom(page);
      await showCeilingSurface(page);
      await clickModel(page, pt(72, 60));
      await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'room');
      await tid(page, 'framing-known-choice').selectOption('entered');
      await expect(tid(page, 'status-joists')).toHaveText('entered · beam clash checks on');
    },
  },
  {
    screen: 'S05',
    row: 'Ceiling slope changed',
    // S05 "walls under a slope get their top edge cut to match in plan, elevations and 3D". EZD-504 Settled: 3D walls
    // are cut by wallTopProfile; the plan is a horizontal cut below the ceiling, so it draws unchanged; elevations read
    // the same profile (EZD-707). A vaulted room (ridge 156" at y = 60, 8' 0" = 96" walls): each gable wall's top
    // rises from 96" at its ends to 156" at the ridge; the eave walls stay at 96"; the 3D scene draws the four walls.
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await openPlan(page, ids.P1);
      const { walls } = await seedRoom(page, true);
      await savedJustNow(page);
      const all = (await objects(page)).map((o) => ({ ...o, schemaVersion: CURRENT_SCHEMA_VERSION }));
      const profile = (id: string) => {
        const w = all.find((o) => o.id === id)!;
        return wallTopProfile({ id, data: w.data as never }, all as never);
      };
      // Ring order: north (y=0), east (x=144), south (y=120), west (x=0).
      for (const gable of [walls[1]!, walls[3]!]) {
        const p = profile(gable)!;
        expect(p[0]![1]).toBeCloseTo(96, 3);
        expect(p[p.length - 1]![1]).toBeCloseTo(96, 3);
        expect(Math.max(...p.map((q) => q[1]))).toBeCloseTo(156, 3);
      }
      for (const eave of [walls[0]!, walls[2]!]) {
        const p = profile(eave);
        for (const q of p ?? []) expect(q[1]).toBeCloseTo(96, 3);
      }
      await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: '3D', exact: true }).click();
      await scene3dReady(page);
      expect(
        await page.evaluate(
          () => (window as unknown as { __ezdraft3d: { stats(): { walls: number } } }).__ezdraft3d.stats().walls,
        ),
      ).toBe(4);
    },
  },

  // ======================================== S10 Detail editor ========================================
  {
    screen: 'S10',
    row: 'Empty (blank start)',
    // S10 "empty canvas, no parts" (Blank start, EZD-802).
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await newBlankDetail(page, ids.P1);
      await expect(tid(page, 'detail-parts').locator('li')).toHaveCount(0);
      await expect.poll(async () => (await savedDetails(ids.P1)).length, { timeout: 15_000 }).toBe(1);
      const [row] = await savedDetails(ids.P1);
      expect(row!.data.shapes).toEqual([]);
      expect(row!.data.parts).toEqual([]);
    },
  },
  {
    screen: 'S10',
    row: 'Loading',
    // S10 "as in 03 (canvas skeleton)" while the project's model loads.
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      const release = await hold(page, LOAD_ROUTE);
      await page.goto(`/projects/${ids.P1}/details/new`);
      await expect(tid(page, 'detail-loading')).toBeVisible();
      await expect(tid(page, 'detail-loading').locator('[data-skeleton]').first()).toBeVisible();
      release();
      await expect(tid(page, 'detail-loading')).toHaveCount(0);
      await expect(tid(page, 'detail-empty')).toBeVisible();
    },
  },
  {
    screen: 'S10',
    row: 'Error',
    // S10 "as in 03 (banner with Retry; edits kept locally)": a failed load shows the message with Retry (EZD-120c
    // B9 wording); a failed save shows "Changes not saved" with Retry and the edit stays on the device.
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await page.route(LOAD_ROUTE, fail500);
      await page.goto(`/projects/${ids.P1}/details/new`);
      await expect(page.getByText("Couldn't load this project.")).toBeVisible();
      await page.unroute(LOAD_ROUTE);
      await page.getByRole('button', { name: 'Retry' }).click();
      await expect(tid(page, 'detail-empty')).toBeVisible();
      await page.route(SAVE_ROUTE, fail500);
      await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
      await page.getByTestId('new-detail-title').fill('Floating shelf profile');
      await page.getByRole('dialog', { name: 'New detail' }).getByRole('button', { name: 'Create' }).click();
      await expect(tid(page, 'detail-drawing')).toBeVisible();
      const banner = tid(page, 'save-failed-banner');
      await expect(banner).toContainText('Changes not saved', { timeout: 20_000 });
      expect(await idb(page, 'outbox')).toBe(1);
      await page.unroute(SAVE_ROUTE);
      await banner.getByRole('button', { name: 'Retry' }).click();
      await expect(banner).toHaveCount(0);
      await expect.poll(async () => (await savedDetails(ids.P1)).length).toBe(1);
    },
  },
  {
    screen: 'S10',
    row: 'View-only',
    // S10 "(edit lock held by another user, or field pack): tools disabled; ... opens detail read-only".
    timeout: 180_000,
    run: async (fx) => {
      const { ids, A, B } = await twoPeople(fx);
      const detailId = await seedDetail(A, ids.P1);
      await expect(tid(A, 'stop-editing')).toBeVisible();
      await openDetail(B, ids.P1, detailId);
      await expect(B.locator('[data-detail-state="ready"]')).not.toHaveAttribute('data-may-edit', '');
      const tools = B.getByRole('toolbar', { name: 'Detail tools' }).getByRole('button');
      const n = await tools.count();
      for (let i = 0; i < n; i += 1) await expect(tools.nth(i)).toBeDisabled();
      await expect(tid(B, 'detail-title')).not.toBeEditable();
    },
  },
  {
    screen: 'S10',
    row: 'Permission denied',
    // S10 "no Edit model gives view-only"; Q-0214 no access without View projects.
    timeout: 90_000,
    run: async ({ page, signInAs, sessions }) => {
      const { tenant, ids, user } = await company();
      await signInAs(user.email);
      const detailId = await seedDetail(page, ids.P1);
      const viewer = await member(tenant, VIEWER, 'Vic Viewer');
      const none = await member(tenant, [], 'Nia None');
      const [V, N] = await sessions.open([viewer.email, none.email]);
      await openDetail(V!.page, ids.P1, detailId);
      await expect(V!.page.locator('[data-detail-state="ready"]')).not.toHaveAttribute('data-may-edit', '');
      await expect(tid(V!.page, 'detail-title')).not.toBeEditable();
      await expect(V!.page.getByRole('button', { name: '+ New detail' })).toHaveCount(0);
      await N!.page.goto(`/projects/${ids.P1}/details/${detailId}`);
      await expect(tid(N!.page, 'no-access')).toHaveText(NO_ACCESS);
    },
  },
  {
    screen: 'S10',
    row: 'Offline',
    // S10 "editing continues; saved on device and synced (Round 13)"; Q-0214 / Q-0501 office editor offline banner.
    timeout: 90_000,
    run: async ({ page, signInAs, network }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      await newBlankDetail(page, ids.P1);
      await expect.poll(async () => (await savedDetails(ids.P1)).length, { timeout: 15_000 }).toBe(1);
      await expect.poll(() => idb(page, 'outbox')).toBe(0);
      await network.set(page, 'off');
      const title = tid(page, 'detail-title');
      await title.fill('Shelf at range wall');
      await title.press('Enter');
      await expect(page.locator('[data-state="offline"]')).toHaveText(OFFLINE);
      // The banner sits under the tool bar, so the tools stay usable offline: the first one turns on.
      const first = page.getByRole('toolbar', { name: 'Detail tools' }).getByRole('button').first();
      await first.click();
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => idb(page, 'outbox')).toBe(1);
      expect((await savedDetails(ids.P1))[0]!.data.title).toBe('Floating shelf profile');
      await network.set(page, 'on');
      await expect
        .poll(async () => (await savedDetails(ids.P1))[0]!.data.title, { timeout: 15_000 })
        .toBe('Shelf at range wall');
    },
  },
  {
    screen: 'S10',
    row: 'Library copy',
    // S10 "shows that the detail is a project copy of a library item": the badge "Library copy" (EZD-814).
    run: async ({ page, signInAs }) => {
      const { tenant, ids, user } = await company();
      const content = newDetailData({
        number: 1,
        title: 'Shower curb',
        scale: '1-1/2',
        start: 'blank',
        layerId: crypto.randomUUID(),
        layerName: 'Layer 1',
      });
      await harnessSql()`
        insert into public.detail (tenant_id, title, scale, data)
        values (${tenant}::uuid, 'Shower curb', '1-1/2', ${harnessSql().json(content as never)})`;
      await signInAs(user.email);
      await page.goto(`/projects/${ids.P1}/details/new`);
      await page.getByRole('tab', { name: 'Library' }).click();
      await page.getByRole('button', { name: 'Copy Shower curb into this job' }).click();
      await expect(tid(page, 'detail-badge')).toHaveText('Library copy');
    },
  },
  {
    screen: 'S10',
    row: 'Warnings present',
    // S10 "count in status bar and inspector": two crossing leaders give one warning, "Leaders 1 and 2 cross" (EZD-809).
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      const { ids, user } = await company();
      await signInAs(user.email);
      const detailId = await seedDetail(page, ids.P1, true);
      await openDetail(page, ids.P1, detailId);
      await expect(tid(page, 'detail-warning-count')).toHaveText('1');
      await expect(tid(page, 'detail-warning')).toHaveCount(1);
      await expect(tid(page, 'detail-warning')).toContainText('Leaders 1 and 2 cross');
    },
  },
];

// The S05 Empty, S10 Error and S10 Offline states were missing; EZD-1709b built them (Q-0790): the fixture schedule's
// "No fixtures yet" line, and the detail editor's save-failed and offline banners as in the plan editor.
export const cases: Case[] = all;
