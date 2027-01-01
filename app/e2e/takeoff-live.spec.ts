// EZD-3113 (2.5D build spec "Takeoff": "computed from the model on every change and never typed in"; AC-EZD-3113-2,
// AC-EZD-3113-3; vault/build/assumptions/EZD-3113.md). Desktop 1600 x 1000, untagged. The model is seeded through the
// `__ezdraftEditor` test hook, as takeoff-screen.spec.ts does. Floor area is the room's inside area (2.5D build spec
// "Finish and fixture quantities"): 144" x 120" = 17,280 sq in = 120.0 SF; 144" x 96" = 13,824 sq in = 96.0 SF;
// 144" x 72" = 10,368 sq in = 72.0 SF. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
import { cleanup, closeHarness, createMember, createTenant, expect, setPermissions, test } from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __floorAreaSeen?: string[];
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
// EZD-3068: Takeoff and Plan are header tabs.
const headerTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

const ring = (depth: number): Point[] => [
  { x: 0, y: 0 },
  { x: 144, y: 0 },
  { x: 144, y: depth },
  { x: 0, y: depth },
];

const roomValue = (level: string, depth: number) => ({
  type: 'room',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { boundary: ring(depth) },
    status: 'new',
    level,
    attributes: newRoomAttributes('Kitchen'),
    closureOverride: null,
  },
});

async function levelOf(page: Page): Promise<string> {
  return page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
}

const edit = (page: Page, changes: Array<{ id: string; value: unknown }>) =>
  page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), changes);

/** The Floor area line's quantity cell. */
const floorArea = (page: Page) =>
  id(page, 'takeoff-line').filter({ hasText: 'Floor area' }).locator('td').nth(2);

test.describe('EZD-3113 Takeoff, current on every change', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3113-2, -3: the open table follows a change; a change made on Plan is there when Takeoff opens', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });

    const level = await levelOf(page);
    const walls = ring(120).map((start, i, all) => {
      const made = createWallData({ start, end: all[(i + 1) % 4]!, level, thicknessSide: 'right', status: 'new' });
      if (!made.ok) throw new Error('wall data');
      return { id: crypto.randomUUID(), value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } };
    });
    const roomId = crypto.randomUUID();
    await edit(page, [...walls, { id: roomId, value: roomValue(level, 120) }]);

    // AC-2: with the table open, a change shows with no further action.
    await headerTab(page, 'Takeoff').click();
    await expect(floorArea(page)).toHaveText('120.0', { timeout: 30_000 });
    await edit(page, [{ id: roomId, value: roomValue(level, 96) }]);
    await expect(floorArea(page)).toHaveText('96.0');

    // AC-3: back on the Plan tab (the plan shows, no table), the room changes; when Takeoff opens again its first
    // Floor area is the new one.
    await headerTab(page, 'Plan').click();
    await expect(id(page, 'takeoff-table')).toHaveCount(0);
    await edit(page, [{ id: roomId, value: roomValue(level, 72) }]);
    // The run is in the worker, with no table to show it; give it time to end (well over the 100 ms target).
    await page.waitForTimeout(1_000);
    await page.evaluate(() => {
      const w = window as unknown as Win;
      w.__floorAreaSeen = [];
      const look = () => {
        for (const row of document.querySelectorAll('[data-testid="takeoff-line"]')) {
          const cells = row.querySelectorAll('td');
          if (cells[0]?.textContent === 'Floor area') w.__floorAreaSeen!.push(cells[2]?.textContent ?? '');
        }
      };
      new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await headerTab(page, 'Takeoff').click();
    await expect(floorArea(page)).toHaveText('72.0');
    const seen = await page.evaluate(() => (window as unknown as Win).__floorAreaSeen ?? []);
    expect(seen.length).toBeGreaterThan(0);
    expect([...new Set(seen)]).toEqual(['72.0']);
  });
});
