// EZD-1010 (AC-EZD-1010-1 "Selecting option B shows B in the viewport"; AC-EZD-1010-2 "cost is absent without the
// permission"; S07 Controls "Option card A / B / C"; S07 Permissions "See option cost deltas: See company costs. Without
// it, the cost value is hidden; the 'Internal' label stays."; board S07ThreeD status bar "Option B of 3"). Desktop 1600 x
// 1000, untagged. Each test makes its own company with fixture S and one member. The model, put in through the editor's
// test hook, is a 120" x 96" vaulted room (ridge east-west at 112", 96" plate) with one Level-in-vault beam set 6" wide
// and 8" high: the working copy (option A) has its bottom at 100", so the set is drawn from z 100 to 108; option B's
// patch moves it to 90", so 90 to 98. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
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

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __ezdraft3d?: { stats(): { frames: number }; heightsOf(id: string): [number, number] | null };
};

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

const ROOM = '40000000-0000-4000-8000-000000001010';
const BEAM = '50000000-0000-4000-8000-000000001010';
const GROUP = '70000000-0000-4000-8000-000000001010';
const OPT_A = '80000000-0000-4000-8000-00000000101a';
const OPT_B = '80000000-0000-4000-8000-00000000101b';

function walls(): { data: Record<string, unknown> }[] {
  const ring: Point[] = [
    { x: 0, y: 0 },
    { x: 0, y: 96 },
    { x: 120, y: 96 },
    { x: 120, y: 0 },
  ];
  return ring.map((start, i) => {
    const made = createWallData({ start, end: ring[(i + 1) % 4]!, level: crypto.randomUUID(), thicknessSide: 'right' });
    if (!made.ok) throw new Error('wall data');
    return { data: made.data as unknown as Record<string, unknown> };
  });
}

const beamData = (heightAff: number) => ({
  geometry: { roomId: ROOM, shift: { x: 0, y: 0 } },
  // Existing, so the project's Existing view (fixture S) draws it.
  status: 'existing',
  attributes: {
    placement: 'level_in_vault',
    heightAff,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: { by: 'count', count: 1 },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
  },
});

async function setUp(page: Page, signInAs: (email: string) => Promise<unknown>, permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', { timeout: 30_000 });
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
  await page.evaluate(
    ({ version, wallData, room, beamA, beamB, ROOM, BEAM, GROUP, OPT_A, OPT_B }) => {
      const w = window as unknown as Win;
      const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
      if (!floor) throw new Error('no floor');
      const v = (type: string, data: Record<string, unknown>) => ({ type, schemaVersion: version, data });
      const option = (label: string, name: string, modelDelta: unknown[]) =>
        v('design_option', { groupId: GROUP, groupName: 'Family room · faux beams', label, name, status: 'draft', modelDelta });
      w.__ezdraftEditor.edit([
        ...wallData.map((d) => ({ id: crypto.randomUUID(), value: v('wall', { ...d.data, level: floor.id }) })),
        { id: ROOM, value: v('room', { ...room, level: floor.id }) },
        { id: BEAM, value: v('beam', { ...beamA, level: floor.id }) },
        { id: OPT_A, value: option('A', 'Ridge only', []) },
        {
          id: OPT_B,
          value: option('B', 'Lower beams', [
            { op: 'replace', object: { id: BEAM, type: 'beam', data: { ...beamB, level: floor.id } } },
          ]),
        },
      ]);
    },
    {
      version: CURRENT_SCHEMA_VERSION,
      wallData: walls(),
      room: {
        geometry: {
          boundary: [
            { x: 0, y: 0 },
            { x: 0, y: 96 },
            { x: 120, y: 96 },
            { x: 120, y: 0 },
          ],
        },
        status: 'existing',
        attributes: {
          ...newRoomAttributes('Family room'),
          ceilingType: 'vaulted',
          ceiling: {
            heightsBy: 'pitch',
            wallHeights: [],
            pointHeights: [],
            pitch: 4,
            ridge: { start: { x: 0, y: 48 }, end: { x: 120, y: 48 }, height: 112 },
          },
        },
        closureOverride: null,
      },
      beamA: beamData(100),
      beamB: beamData(90),
      ROOM,
      BEAM,
      GROUP,
      OPT_A,
      OPT_B,
    },
  );
  await tab(page, '3D').click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Win).__ezdraft3d?.stats().frames ?? 0))
    .toBeGreaterThan(0);
}

const heights = (page: Page) =>
  page.evaluate((id) => (window as unknown as Win).__ezdraft3d?.heightsOf(id) ?? null, BEAM);

test.describe('EZD-1010 Options inspector', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1010-1: selecting option B shows B in the viewport', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await setUp(page, signInAs, ['view_projects', 'edit_model', 'see_company_costs']);
    await expect(tid(page, 'scene-3d-options')).toBeVisible();
    await expect(tid(page, 'scene-3d-options-group')).toHaveText('Family room · faux beams');
    await expect(tid(page, 'scene-3d-option-status')).toHaveText('A of 2');
    await expect.poll(() => heights(page)).toEqual([100, 108]);

    await tid(page, 'scene-3d-option-select-B').click();
    await expect(tid(page, 'scene-3d-option-select-B')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => heights(page)).toEqual([90, 98]);
    await expect(tid(page, 'scene-3d-option-status')).toHaveText('B of 2');
    // With See company costs, A shows "Base" and B its delta (no lines yet: +$0.00).
    await expect(tid(page, 'scene-3d-option-cost-A')).toHaveText('Base');
    await expect(tid(page, 'scene-3d-option-cost-B')).toHaveText('+$0.00');

    // Plan keeps the working copy.
    const working = await page.evaluate(
      (id) => (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.id === id)!.data,
      BEAM,
    );
    expect((working.attributes as { heightAff: number }).heightAff).toBe(100);

    await tid(page, 'scene-3d-option-select-A').click();
    await expect.poll(() => heights(page)).toEqual([100, 108]);
  });

  test('AC-EZD-1010-2: without See company costs the cost is absent; "Internal · not shown to client" stays', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const answered = page.waitForResponse((r) => r.url().includes('/design-options/cost-lines'), { timeout: 60_000 });
    await setUp(page, signInAs, ['view_projects', 'edit_model']);
    expect((await answered).status()).toBe(403);
    await expect(tid(page, 'scene-3d-option-internal-A')).toHaveText('Internal · not shown to client');
    await expect(tid(page, 'scene-3d-option-internal-B')).toHaveText('Internal · not shown to client');
    await expect(tid(page, 'scene-3d-options')).not.toContainText('$');
    await expect(tid(page, 'scene-3d-option-cost-A')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-option-cost-B')).toHaveCount(0);
    // Selecting still works.
    await tid(page, 'scene-3d-option-select-B').click();
    await expect.poll(() => heights(page)).toEqual([90, 98]);
  });
});
