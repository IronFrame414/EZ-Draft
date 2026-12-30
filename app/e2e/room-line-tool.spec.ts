// EZD-3060 (AC-EZD-3060-1 to -3; 2.5D build spec "Tools by view" Plan "Room line"; "Rooms and areas": "a room boundary
// can be closed with a non-wall room line the user draws"; vault/build/assumptions/EZD-3060.md). Desktop, untagged. The
// test makes its own company with fixture S and its own member; helpers are copies of cased-opening.spec.ts. The steps
// and room numbers are checked in app/src/editor/tools/room-line-tool.test.ts; here, in a real browser, the Room line
// button is a labeled rail button with a focus ring, a line is drawn by I, a click and a typed length (the Wall tool's
// keyboard path), it splits the 240" x 120" room into two of 100.0 SF (120 x 120 / 144), one undo takes it back, Esc
// after the first click changes nothing, and selecting the line and pressing Delete gives back one room of 200.0 SF
// (240 x 120 / 144).
// No import.meta or __dirname (L-017).
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  roomAreaTenthsSqFt,
  type Point,
} from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  return { ids, user };
}

const id = (page: Page, testId: string) => page.getByTestId(testId);
const tool = (page: Page, which: string) => page.locator(`[data-rail-tool="${which}"]`);

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

// Model (0, 0) at region px (128, 600); 2 px per inch, so the 240" wall is 480 px long.
async function view(page: Page) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -64, y: 300, ppi: 2 }),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
      ),
    )
    .toEqual({ x: 128, y: 600 });
}

async function at(page: Page, x: number, y: number): Promise<Point> {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: box.x + s.x, y: box.y + s.y };
}

// A closed 240" x 120" room, drawn counter-clockwise with the thickness outside, so the wall lines are the inside
// faces; one wall edit with its room, as a drawn room is.
async function addRoom(page: Page): Promise<void> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const pts: Point[] = [
    { x: 0, y: 0 },
    { x: 240, y: 0 },
    { x: 240, y: 120 },
    { x: 0, y: 120 },
  ];
  const changes: unknown[] = pts.map((start, i) => {
    const made = createWallData({ start, end: pts[(i + 1) % 4]!, level, thicknessSide: 'right' });
    if (!made.ok) throw new Error('wall data');
    return {
      id: crypto.randomUUID(),
      value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
    };
  });
  changes.push({
    id: crypto.randomUUID(),
    value: {
      type: 'room',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { boundary: pts },
        status: 'existing',
        level,
        attributes: newRoomAttributes('Room'),
        closureOverride: null,
      },
    },
  });
  await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), changes);
}

const all = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
const roomLines = async (page: Page) => (await all(page)).filter((o) => o.type === 'room_line');
const areas = async (page: Page) =>
  (await all(page))
    .filter((o) => o.type === 'room')
    .map((o) =>
      roomAreaTenthsSqFt((o.data as { geometry: { boundary: Point[] } }).geometry.boundary),
    )
    .sort((a, b) => a - b);

test.describe('EZD-3060 the Room line tool', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3060-1 to -3: a labeled button with a focus ring; drawn by keyboard it splits the room, one undo; Delete gives it back', async ({
    page,
    signInAs,
  }) => {
    await page.setViewportSize({ width: 1600, height: 1300 });
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await addRoom(page);
    await view(page);
    await expect.poll(() => areas(page)).toEqual([200]);

    // AC-EZD-3060-3: a labeled button next to Wall, with its key, and a visible focus ring from the keyboard.
    const button = tool(page, 'room-line');
    await expect(button).toHaveAccessibleName('Room line');
    await expect(button).toHaveAttribute('aria-keyshortcuts', 'I');
    await tool(page, 'wall').focus();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    const ring = await button.evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.outlineStyle, width: s.outlineWidth };
    });
    expect(ring).toEqual({ style: 'solid', width: '2px' });
    await page.keyboard.press('Escape');

    // AC-EZD-3060-2: Esc after the first click leaves the model unchanged.
    const start = await at(page, 120, 0);
    await page.mouse.move(start.x, start.y - 40);
    await page.keyboard.press('i');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.click(start.x, start.y);
    await page.keyboard.press('Escape');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(await roomLines(page)).toEqual([]);
    expect(await areas(page)).toEqual([200]);

    // AC-EZD-3060-3 and AC-EZD-3060-1: the Wall tool's keyboard path: the first point, then a typed length and Enter, toward the pointer.
    await page.mouse.click(start.x, start.y);
    const toward = await at(page, 120, 60);
    await page.mouse.move(toward.x, toward.y);
    await page.keyboard.type("10'");
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await roomLines(page)).length).toBe(1);
    const [line] = await roomLines(page);
    const g = (line!.data as { geometry: { start: Point; end: Point } }).geometry;
    expect(g.start.x).toBeCloseTo(120, 6);
    expect(g.start.y).toBeCloseTo(0, 6);
    expect(g.end.x).toBeCloseTo(120, 6);
    expect(g.end.y).toBeCloseTo(120, 6);
    await expect.poll(() => areas(page)).toEqual([100, 100]);

    // AC-EZD-3060-2: one undo takes the line and the split back; redo puts them back.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await roomLines(page)).length).toBe(0);
    await expect.poll(() => areas(page)).toEqual([200]);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(async () => (await roomLines(page)).length).toBe(1);
    await expect.poll(() => areas(page)).toEqual([100, 100]);

    // AC-EZD-3060-1: a click on the line selects it; Delete gives back one room of 200.0 SF.
    const mid = await at(page, 120, 60);
    await page.mouse.click(mid.x, mid.y);
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as { __ezdraftSelection: { ids(): string[] } }
          ).__ezdraftSelection.ids(),
        ),
      )
      .toEqual([line!.id]);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await roomLines(page)).length).toBe(0);
    await expect.poll(() => areas(page)).toEqual([200]);
    await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
    await page.goto('about:blank');
  });
});
