// EZD-1613 (AC-EZD-1613-1 "Clicking a line highlights its objects on the plan"; S19 Decision 1 "Takeoff opens from a
// Takeoff item in the header Export menu and a Takeoff tab in the left panel on the Plan view"; S19 Permissions;
// vault/build/assumptions/EZD-1613.md Settled "Where it opens", "Line click", "Unit cost and Cost columns"). Desktop
// 1600 x 1000, untagged. Each test makes its own company with fixture S and its own member; the model is seeded through
// the `__ezdraftEditor` test hook and the plan's selection read through `__ezdraftSelection` (as rcp-make-options and
// the selection specs). No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
import { cleanup, closeHarness, createMember, createTenant, expect, setPermissions, test } from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __ezdraftSelection: { ids(): string[] };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const selected = (page: Page) =>
  page.evaluate(() => [...(window as unknown as Win).__ezdraftSelection.ids()].map((s) => s.toLowerCase()).sort());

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

// A closed 144 x 120 Kitchen with its four New walls, in one edit: the takeoff counts New objects only.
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
    const made = createWallData({ start, end: ring[(i + 1) % 4]!, level, thicknessSide: 'right', status: 'new' });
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
        status: 'new',
        level,
        attributes: newRoomAttributes('Kitchen'),
        closureOverride: null,
      },
    },
  };
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), [...walls, room]);
  return roomId;
}

test.describe('EZD-1613 Takeoff screen', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1613-1: clicking a line highlights its objects on the plan', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedRoom(page);

    await id(page, 'left-panel-tab-takeoff').click();
    await expect(id(page, 'left-panel-tab-takeoff')).toHaveText('Takeoff');
    await expect(id(page, 'takeoff-table')).toBeVisible({ timeout: 30_000 });
    const line = id(page, 'takeoff-line').first();
    await expect(line).toBeVisible({ timeout: 30_000 });
    // Without See company costs the table has no cost columns.
    await expect(id(page, 'takeoff-table')).not.toContainText('Unit cost');

    const sources = ((await line.getAttribute('data-source-ids')) ?? '').split(' ').filter(Boolean);
    expect(sources.length).toBeGreaterThan(0);
    await line.click();
    await expect(line).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => selected(page)).toEqual(sources.map((s) => s.toLowerCase()).sort());
    await expect(id(page, 'takeoff-inspector-line')).toBeVisible();
    // The plan is hidden behind the table: Delete pressed there removes nothing.
    await page.keyboard.press('Delete');
    const left = await page.evaluate(() =>
      (window as unknown as Win).__ezdraftEditor.objects().map((o) => o.id.toLowerCase()),
    );
    for (const s of sources) expect(left).toContain(s.toLowerCase());

    // Show on plan: the plan comes back in the table's place with the line's objects still selected.
    await id(page, 'takeoff-show-on-plan').click();
    await expect(id(page, 'takeoff-table')).toHaveCount(0);
    await expect(id(page, 'plan-canvas')).toBeVisible();
    expect(await selected(page)).toEqual(sources.map((s) => s.toLowerCase()).sort());
    await id(page, 'takeoff-back').click();
    await expect(id(page, 'takeoff-table')).toBeVisible();
  });

  test('the Export menu Takeoff entry opens the Takeoff tab; cost columns with See company costs', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS(['view_projects', 'edit_model', 'export', 'see_company_costs']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedRoom(page);

    await id(page, 'header-export').click();
    await id(page, 'export-menu').getByRole('menuitem', { name: 'Takeoff' }).click();
    await expect(id(page, 'left-panel')).toHaveAttribute('data-tab', 'takeoff');
    await expect(id(page, 'takeoff-line').first()).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'takeoff-table')).toContainText('Unit cost');
    await expect(id(page, 'takeoff-cost-note')).toBeVisible();
  });
});
