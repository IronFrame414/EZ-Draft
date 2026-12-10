// EZD-1011 (AC-EZD-1011-1 "Three beam options open in 3D from the RCP"; S05 Controls "Make options A / B / C |
// Inspector, bottom | Creates design options from the current ceiling ... Opens options in 3D (07). | Edit model.
// Maximum three options."; S05 States "Locked / view-only ... Make options disabled"; S05 Events "design_option.created
// when Make options A/B/C runs"; board S05Ceiling "Make options A / B / C"; vault/build/assumptions/EZD-1011.md Settled
// "What Make options creates": A empty, B and C the same replace of the set, "Then the 3D tab opens with B selected. If
// the room already has a group, it opens that group"). Desktop 1600 x 1000, untagged. Each test makes its own company
// with fixture S and its own member; the model is seeded and read through the `__ezdraftEditor` and `__ezdraftPlan`
// test hooks (as ceiling-beam-finish.spec.ts). No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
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
import { seedFixtureS } from '../test-harness/projects-fixture';
import { showCeilingSurface } from './helpers/plan-surface';
import { scene3dReady } from './helpers/scene-3d';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftPlan: { drawn(): { surface: string }; handle: { modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __ezdraft3d?: { stats(): { frames: number } };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const tool = (page: Page, t: string) =>
  page.locator('[data-shell-region="rail"]').locator(`[data-rail-tool="${t}"]`);
const surface = (page: Page) => page.evaluate(() => (window as unknown as Win).__ezdraftPlan.drawn().surface);
const objectsOf = (page: Page, type: string) =>
  page.evaluate((t) => (window as unknown as Win).__ezdraftEditor.objects().filter((o) => o.type === t), type);
const saved = (page: Page) => expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function fixtureS(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { ids, user };
}

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', { timeout: 30_000 });
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
}

async function clickModel(page: Page, p: Point) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate((q) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(q), p);
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

// A closed 144 x 120 Family room with its four Existing walls and a flat ceiling, in one edit.
async function seedRoom(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const ring: Point[] = [
    { x: 0, y: 0 },
    { x: 144, y: 0 },
    { x: 144, y: 120 },
    { x: 0, y: 120 },
  ];
  const walls = ring.map((start, i) => {
    const made = createWallData({ start, end: ring[(i + 1) % 4]!, level, thicknessSide: 'right', status: 'existing' });
    if (!made.ok) throw new Error('wall data');
    return { id: crypto.randomUUID(), value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } };
  });
  const roomId = crypto.randomUUID();
  const room = {
    id: roomId,
    value: {
      type: 'room',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { boundary: ring },
        status: 'existing',
        level,
        attributes: newRoomAttributes('Family room'),
        closureOverride: null,
      },
    },
  };
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), [...walls, room]);
  return roomId;
}

// On the Ceiling view (the RCP), the Beam key places a set with a click in the room; V ends the tool.
async function placeBeams(page: Page) {
  // EZD-2085: the wait for the lazy RCP code, as scene-3d-rail.spec.ts.
  await showCeilingSurface(page);
  await expect.poll(() => surface(page)).toBe('ceiling');
  await page.keyboard.press('b');
  await expect(tool(page, 'beam')).toHaveAttribute('aria-pressed', 'true');
  await clickModel(page, { x: 72, y: 60 });
  await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
  await expect.poll(async () => (await objectsOf(page, 'beam')).length).toBe(1);
  await page.keyboard.press('v');
  await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
}

test.describe('EZD-1011 Make options from the RCP', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1011-1: three beam options open in 3D from the RCP', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const roomId = await seedRoom(page);
    await placeBeams(page);

    const make = id(page, 'beam-make-options');
    await expect(make).toHaveText('Make options A / B / C');
    await expect(make).toBeEnabled();
    await make.click();

    // The 3D tab opens with the group's three options and B selected.
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page', { timeout: 30_000 });
    await scene3dReady(page);
    await expect(id(page, 'scene-3d-options')).toBeVisible();
    await expect(id(page, 'scene-3d-options-group')).toHaveText('Family room · faux beams');
    for (const label of ['A', 'B', 'C']) await expect(id(page, `scene-3d-option-select-${label}`)).toBeVisible();
    await expect(id(page, 'scene-3d-option-select-B')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'scene-3d-option-status')).toHaveText('B of 3');

    // In the model: one group (the room's), A with no patches, B and C each a replace of the set as it was.
    const [beam] = await objectsOf(page, 'beam');
    const options = (await objectsOf(page, 'design_option')).sort((a, b) =>
      String(a.data['label']).localeCompare(String(b.data['label'])),
    );
    expect(options.map((o) => o.data['label'])).toEqual(['A', 'B', 'C']);
    expect(new Set(options.map((o) => o.data['groupId']))).toEqual(new Set([roomId]));
    expect(options[0]!.data['modelDelta']).toEqual([]);
    const replace = [{ op: 'replace', object: { id: beam!.id, type: 'beam', data: beam!.data } }];
    expect(options[1]!.data['modelDelta']).toEqual(replace);
    expect(options[2]!.data['modelDelta']).toEqual(replace);

    // Saved, with one design_option.created per option (S05 Events).
    await saved(page);
    await expect
      .poll(
        async () =>
          (
            await harnessSql()<{ n: number }[]>`
              select count(*)::int as n from public.event_log
              where object_id = ${ids.P1}::uuid and action = 'design_option.created'`
          )[0]!.n,
        { timeout: 15_000 },
      )
      .toBe(3);

    // Back on the RCP, a second press opens the room's group again and makes nothing new.
    await tab(page, 'Plan').click();
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'beam');
    await id(page, 'beam-make-options').click();
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'scene-3d-option-status')).toHaveText('B of 3');
    expect(await objectsOf(page, 'design_option')).toHaveLength(3);
  });
});
