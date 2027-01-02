// EZD-612 (AC-EZD-612-1 "Check runs from the Plan and RCP tabs and Go to zooms to the device"; AC-EZD-612-2 "A
// bath-clearance warning (EZD-228) and a fan-clearance warning (EZD-515) appear in the same list"; AC-EZD-612-3
// "accepting a warning with a note removes it from the open count and stores the note"). Desktop 1600 x 1000. Each
// test makes its own company with fixture S and its own member; the model is seeded through the `__ezdraftEditor`
// test hook (as ceiling-devices.spec.ts). Expected values: EZD-228 (a toilet 14 1/2" from a side wall against the
// 15" code minimum) and EZD-515 (a 52" fan 40" off a wall face leaves 14" against the owner's 18" clearance, set as
// fixture input). No import.meta or __dirname (L-017).
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: {
    drawn(): { surface: string };
    handle: { modelToScreen(p: Point): Point; getView(): View; setView(v: View): void };
  };
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
  __ezdraftSelection: { ids(): string[] };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const rail = (page: Page) => page.locator('[data-shell-region="rail"]');
const tool = (page: Page, t: string) => rail(page).locator(`[data-rail-tool="${t}"]`);
const drawn = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.drawn());
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());
const view = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.handle.getView());
const item = (page: Page, ruleId: string) =>
  id(page, 'check-item').and(page.locator(`[data-rule-id="${ruleId}"]`));
const warnings = (page: Page) => id(page, 'check-group-warnings').getByTestId('check-item');
// EZD-2061 (AC-EZD-2061-3): the tests assert on the rules they test, not the whole list, so a rule set added later
// does not change them. Counts are read from the panel and checked against the pill and the list.
const scopeWarnings = (page: Page) => warnings(page).and(page.locator('[data-rule-id^="SW-"]'));
const openCount = async (page: Page) => Number(await id(page, 'check-open-count').textContent());
const pillText = (n: number) => (n === 1 ? '1 warning' : `${n} warnings`);

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

const BATH: Point[] = [
  { x: 0, y: 0 },
  { x: 60, y: 0 },
  { x: 60, y: 96 },
  { x: 0, y: 96 },
];
const BED: Point[] = [
  { x: 200, y: 0 },
  { x: 344, y: 0 },
  { x: 344, y: 120 },
  { x: 200, y: 120 },
];

// A 5' x 8' bath with a New toilet 14 1/2" off its side wall, and a 12' x 10' bedroom; Existing walls and rooms.
async function seedRooms(page: Page): Promise<{ toilet: string }> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const walls = [BATH, BED].flatMap((ring) =>
    ring.map((start, i) => {
      const made = createWallData({
        start,
        end: ring[(i + 1) % 4]!,
        level,
        thicknessSide: 'right',
        status: 'existing',
      });
      if (!made.ok) throw new Error('wall data');
      return {
        id: crypto.randomUUID(),
        value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
      };
    }),
  );
  const room = (ring: Point[], name: string) => ({
    id: crypto.randomUUID(),
    value: {
      type: 'room',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { boundary: ring },
        status: 'existing',
        level,
        attributes: newRoomAttributes(name),
        closureOverride: null,
      },
    },
  });
  const toilet = crypto.randomUUID();
  await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [
      ...walls,
      room(BATH, 'Bath 2'),
      room(BED, 'Bedroom'),
      {
        id: toilet,
        value: {
          type: 'fixture',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { center: { x: 14.5, y: 82 }, axis: { x: 1, y: 0 } },
            status: 'new',
            level,
            attributes: { kind: 'toilet', width: 20, depth: 28 },
          },
        },
      },
      // EZD-627: the toilet's drain, so P-010 (a fixture with no drain connection) does not warn as well.
      {
        id: crypto.randomUUID(),
        value: {
          type: 'utility_point',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { point: { x: 14.5, y: 88 } },
            status: 'new',
            level,
            attributes: { kind: 'drain', volts: null, amps: null, servesObjectId: toilet },
          },
        },
      },
    ],
  );
  return { toilet };
}

const floorId = (page: Page) =>
  page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });

// EZD-641: the project's ticked scope boxes (project.scope_trades, EZD-739), set as fixture input.
const tickScope = async (projectId: string, trades: string[]) => {
  await harnessSql()`update public.project set scope_trades = ${trades}::text[] where id = ${projectId}::uuid`;
};

test.describe('EZD-612 Check button and results', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-612-1, -2, -3: Check from Plan and RCP, Go to zooms, both clearances in one list, accept with a note', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, [
      'view_projects',
      'edit_model',
      'run_code_check',
    ] as never);
    await harnessSql()`update public.tenant
      set defaults = coalesce(defaults, '{}'::jsonb) || '{"fan_blade_clearance": 18}'::jsonb
      where id = ${tenant}::uuid`;
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await expect(id(page, 'check-pill')).toHaveText('Check not run');
    const { toilet } = await seedRooms(page);
    // EZD-641: the scope boxes are ticked to match the work drawn at each step, so this list holds the clearance
    // warnings only (the scope of work match has its own test below).
    await tickScope(ids.P1, ['plumbing']);

    // Plan tab: Check runs and lists the bath clearance warning; Go to selects the toilet and zooms to it. EZD-627: at
    // the 15" code minimum it is listed as the catalog's P-025, which replaces EZD-228's BC-001 on the same toilet.
    await tool(page, 'check').click();
    await expect(item(page, 'P-025')).toBeVisible({ timeout: 15_000 });
    // EZD-611c: the catalog's R3-061 (R307.1, 15" side) is listed beside P-025 (P2705.1): each cites its own section
    // (assumptions EZD-612 "Two catalog rules that test the same thing").
    await expect(item(page, 'R3-061')).toBeVisible();
    // EZD-2061: scoped to the bath clearance rules; EZD-228's BC-001 is not listed beside them ("Double results").
    await expect(item(page, 'BC-001')).toHaveCount(0);
    const before = await view(page);
    await item(page, 'P-025').getByTestId('check-go-to').click();
    await expect.poll(() => selected(page)).toEqual([toilet]);
    expect(await view(page)).not.toEqual(before);
    await id(page, 'check-close').click();

    // RCP: a fan 40" off the bedroom's south wall; Check from the ceiling rail lists both warnings in one list.
    await id(page, 'surface-ceiling').click();
    await expect.poll(async () => (await drawn(page)).surface).toBe('ceiling');
    // The fan is seeded New through the edit hook: the project's phase view is Existing, so a tool-placed fan would
    // be Existing work and give a note, not a warning (AC-EZD-611a-4).
    const fan = crypto.randomUUID();
    await page.evaluate(
      ({ fan, level, version }) =>
        (window as unknown as Window2).__ezdraftEditor.edit([
          {
            id: fan,
            value: {
              type: 'device',
              schemaVersion: version,
              data: {
                geometry: { point: { x: 260, y: 40 } },
                status: 'new',
                level,
                attributes: { kind: 'ceiling_fan' },
              },
            },
          },
        ]),
      { fan, level: await floorId(page), version: CURRENT_SCHEMA_VERSION },
    );
    await expect(id(page, 'check-pill')).toHaveText('Check not run');
    await tickScope(ids.P1, ['electrical', 'plumbing']);
    await tool(page, 'check').click();
    await expect(item(page, 'FC-001')).toBeVisible({ timeout: 15_000 });
    await expect(item(page, 'P-025')).toBeVisible();
    await expect(item(page, 'R3-061')).toBeVisible();
    await expect(item(page, 'BC-001')).toHaveCount(0);
    // EZD-2061: the open count is every warning listed (three of them the ones above), and the pill says the same.
    const open = await openCount(page);
    expect(open).toBeGreaterThanOrEqual(3);
    await expect(warnings(page)).toHaveCount(open);
    await expect(id(page, 'check-pill')).toContainText(pillText(open));

    // Go to on the RCP zooms to the fan.
    await page.evaluate(() => {
      const h = (window as unknown as Window2).__ezdraftPlan.handle;
      h.setView({ x: 100000, y: 100000, ppi: h.getView().ppi });
    });
    const away = await view(page);
    await item(page, 'FC-001').getByTestId('check-go-to').click();
    await expect.poll(() => selected(page)).toEqual([fan]);
    expect(await view(page)).not.toEqual(away);
    expect((await drawn(page)).surface).toBe('ceiling');

    // Accept the fan warning with a note: it leaves the open count, and the note is stored.
    const note = 'Low-profile fan; owner accepts the clearance.';
    await item(page, 'FC-001').getByTestId('check-accept').click();
    await id(page, 'check-note').fill(note);
    await id(page, 'check-accept-save').click();
    await expect(item(page, 'FC-001')).toHaveAttribute('data-accepted', 'true');
    await expect(item(page, 'FC-001').getByTestId('check-accepted-note')).toHaveText(note);
    await expect(id(page, 'check-open-count')).toHaveText(String(open - 1));
    await expect(id(page, 'check-pill')).toContainText(pillText(open - 1));

    await page.reload();
    await expectEditorReady(page);
    await expect(id(page, 'check-pill')).toContainText(pillText(open - 1));
    await id(page, 'check-pill').click();
    await expect(item(page, 'FC-001').getByTestId('check-accepted-note')).toHaveText(note);
    const [row] = await harnessSql()`
      select accepted_notes from public.code_check_run where project_id = ${ids.P1}::uuid
      order by created_at desc limit 1`;
    expect(row?.accepted_notes).toEqual([
      expect.objectContaining({ ruleId: 'FC-001', objectId: fan, note }),
    ]);
  });

  // EZD-641 (AC-EZD-641-1..3; Q-0764 "a mismatch is a Check warning that can be accepted with a note"; wording:
  // vault/build/assumptions/EZD-641.md). Fixture S has no New or Demo trade work and no box ticked.
  test('EZD-641: the scope boxes and the work drawn are compared both ways, and a mismatch is accepted with a note', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, [
      'view_projects',
      'edit_model',
      'run_code_check',
    ] as never);
    await signInAs(user.email);
    await openReady(page, ids.P1);

    // Nothing ticked and nothing drawn: no scope of work warning (EZD-2061: scoped to the SW- rules).
    await tool(page, 'check').click();
    await expect(id(page, 'check-open-count')).toBeVisible({ timeout: 15_000 });
    await expect(scopeWarnings(page)).toHaveCount(0);

    // AC-EZD-641-2: a new receptacle with Electrical unticked.
    const receptacle = crypto.randomUUID();
    await page.evaluate(
      ({ receptacle, level, version }) =>
        (window as unknown as Window2).__ezdraftEditor.edit([
          {
            id: receptacle,
            value: {
              type: 'device',
              schemaVersion: version,
              data: {
                geometry: { point: { x: 40, y: 40 } },
                status: 'new',
                level,
                attributes: { kind: 'receptacle_duplex' },
              },
            },
          },
        ]),
      { receptacle, level: await floorId(page), version: CURRENT_SCHEMA_VERSION },
    );
    await expect(id(page, 'check-pill')).toHaveText('Check not run');
    await id(page, 'check-run-again').click();
    await expect(item(page, 'SW-002')).toBeVisible({ timeout: 15_000 });
    await expect(item(page, 'SW-002').getByTestId('check-item-title')).toHaveText(
      'Electrical work is drawn but Electrical is not ticked.',
    );
    await expect(item(page, 'SW-002').getByTestId('check-go-to')).toHaveCount(0);
    await expect(scopeWarnings(page)).toHaveCount(1);
    await expect(id(page, 'check-pill')).toContainText(pillText(await openCount(page)));

    // Ticked to match, the warning is gone. Mechanical ticked with no mechanical work drawn (EZD-3090b: the
    // Reflected ceiling plan box and its SW-007 are gone, so the accept flow uses SW-005).
    await tickScope(ids.P1, ['electrical', 'mechanical']);
    await id(page, 'check-run-again').click();
    await expect(item(page, 'SW-005')).toBeVisible({ timeout: 15_000 });
    await expect(item(page, 'SW-005').getByTestId('check-item-title')).toHaveText(
      'Mechanical is ticked but no mechanical work is drawn.',
    );
    await expect(item(page, 'SW-002')).toHaveCount(0);
    await expect(scopeWarnings(page)).toHaveCount(1);

    // Accepted with a note, the mismatch leaves the open count.
    const open = await openCount(page);
    const note = 'Mechanical is under a separate permit.';
    await item(page, 'SW-005').getByTestId('check-accept').click();
    await id(page, 'check-note').fill(note);
    await id(page, 'check-accept-save').click();
    await expect(item(page, 'SW-005')).toHaveAttribute('data-accepted', 'true');
    await expect(id(page, 'check-open-count')).toHaveText(String(open - 1));
    const [row] = await harnessSql()`
      select accepted_notes from public.code_check_run where project_id = ${ids.P1}::uuid
      order by created_at desc limit 1`;
    expect(row?.accepted_notes).toEqual([
      expect.objectContaining({ ruleId: 'SW-005', objectId: ids.P1, note }),
    ]);
  });

  test('without Run code check there is no Check button and no pill', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await expect(tool(page, 'help')).toBeVisible();
    await expect(tool(page, 'check')).toHaveCount(0);
    await expect(id(page, 'check-pill')).toHaveCount(0);
  });
});
