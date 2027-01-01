// EZD-1613 (AC-EZD-1613-1 "Clicking a line highlights its objects on the plan"; S19 Decision 1 "Takeoff opens from a
// Takeoff item in the header Export menu"; S19 Permissions; EZD-3068: Takeoff is the header's last tab, not a left
// panel tab;
// vault/build/assumptions/EZD-1613.md Settled "Where it opens", "Line click", "Unit cost and Cost columns"). Desktop
// 1600 x 1000, untagged. Each test makes its own company with fixture S and its own member; the model is seeded through
// the `__ezdraftEditor` test hook and the plan's selection read through `__ezdraftSelection` (as rcp-make-options and
// the selection specs). No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
import { cleanup, closeHarness, createMember, createTenant, expect, setPermissions, test } from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __ezdraftSelection: { ids(): string[] };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
// EZD-3068: a header tab by its label.
const headerTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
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
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
}

// A closed 144 x 120 Kitchen with its four walls, New unless `status` says otherwise, in one edit, saved.
async function seedRoom(page: Page, status: 'new' | 'existing' = 'new'): Promise<string> {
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
    const made = createWallData({ start, end: ring[(i + 1) % 4]!, level, thicknessSide: 'right', status });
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
        status,
        level,
        attributes: newRoomAttributes('Kitchen'),
        closureOverride: null,
      },
    },
  };
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), [...walls, room]);
  // EZD-2220 (AC-EZD-2220-1 the cause, AC-EZD-2220-2 wait on the real condition, AC-EZD-2220-3 every test here that
  // seeds a room): the seed's walls go in without a number; the autosave sends them 2,000 ms after the edit and its answer
  // puts the server's wall numbers into the open model (model-store applySavedNumbers). Return only once that answer
  // is in, so a test that reads, compares or selects the model starts from the settled one, not a model that changes
  // under it partway through.
  const wallIds = walls.map((w) => w.id.toLowerCase());
  await expect
    .poll(
      () =>
        page.evaluate((want) => {
          const objects = (window as unknown as Win).__ezdraftEditor.objects();
          return want.every((w) => {
            const o = objects.find((x) => x.id.toLowerCase() === w);
            const attrs = o?.data.attributes as { number?: unknown } | undefined;
            return typeof attrs?.number === 'number';
          });
        }, wallIds),
      { timeout: 30_000 },
    )
    .toBe(true);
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

    await headerTab(page, 'Takeoff').click();
    await expect(id(page, 'left-panel-tab-takeoff')).toHaveCount(0);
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

    // Show on plan (EZD-3068): the Plan tab with the line's objects still selected; the Takeoff tab brings the table
    // back.
    await id(page, 'takeoff-show-on-plan').click();
    await expect(id(page, 'takeoff-table')).toHaveCount(0);
    await expect(headerTab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'plan-canvas')).toBeVisible();
    expect(await selected(page)).toEqual(sources.map((s) => s.toLowerCase()).sort());
    await headerTab(page, 'Takeoff').click();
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
    await expect(headerTab(page, 'Takeoff')).toHaveAttribute('aria-current', 'page');
    await expect(id(page, 'takeoff-panel')).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'takeoff-line').first()).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'takeoff-table')).toContainText('Unit cost');
    await expect(id(page, 'takeoff-cost-note')).toBeVisible();
  });

  // EZD-3097 (AC-EZD-3097-4; audit decision 7: "new work only" stays as a view option): an all-Existing Kitchen has
  // lines in all work (where the screen starts) and none in new work only; the choice never changes the model.
  // EZD-2220 (AC-EZD-2220-4: every assertion kept, no time limit raised, no retry; AC-EZD-2220-5: this file passed 20
  // runs in a row with the browser CPU slowed 6x, times in the EZD-2220 commit): `before` is read after seedRoom has
  // waited for the seed's save answer, so the only thing compared is what the scope switch could change.
  test('AC-EZD-3097-4: All work | New work only switches the table and back, and leaves the model alone', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedRoom(page, 'existing');
    const model = () =>
      page.evaluate(() => JSON.stringify((window as unknown as Win).__ezdraftEditor.objects()));
    const before = await model();

    await headerTab(page, 'Takeoff').click();
    await expect(id(page, 'takeoff-table')).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'takeoff-scope-all')).toHaveAttribute('aria-checked', 'true');
    await expect(id(page, 'takeoff-line').first()).toBeVisible({ timeout: 30_000 });

    await id(page, 'takeoff-scope-new').click();
    await expect(id(page, 'takeoff-scope-new')).toHaveAttribute('aria-checked', 'true');
    await expect(id(page, 'takeoff-empty')).toBeVisible({ timeout: 30_000 });
    await expect(id(page, 'takeoff-line')).toHaveCount(0);

    await id(page, 'takeoff-scope-all').click();
    await expect(id(page, 'takeoff-scope-all')).toHaveAttribute('aria-checked', 'true');
    await expect(id(page, 'takeoff-line').first()).toBeVisible({ timeout: 30_000 });
    expect(await model()).toBe(before);
  });
});
