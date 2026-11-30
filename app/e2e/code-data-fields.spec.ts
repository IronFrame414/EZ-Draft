// EZD-620 (AC-EZD-620-1, -2; phase-06 EZD-620; vault/build/assumptions/EZD-620.md Settled rows 1, 2, 6). Desktop.
// A company of its own (never tenant 1) and a member with View projects, Create projects and Edit model. Expected
// values: Palm Beach County gives climate zone 1 and no HVHZ flag (Settled row 1); the Code section is in the wizard
// and Project settings (phase-06 EZD-620); a project with no reconfigured room is alteration Level 1 (Settled row 2).
// The second test sets a window's code values in the inspector's Code section (Settled row 3: per-object needs in the
// inspector) and reads them back after a reload, so they go through the real save. Helpers from inspector.spec.ts.
import {
  CURRENT_SCHEMA_VERSION,
  createOpeningData,
  createWallData,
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

const tid = (page: Page, id: string) => page.getByTestId(id);
const field = (page: Page, prefix: string, key: string) =>
  page.locator(`[data-testid="${prefix}-code-field"][data-key="${key}"]`);

async function openSettings(page: Page, name: string) {
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
  // The name button becomes the switcher once the lock UI has loaded (as project-settings.spec.ts).
  await page.mouse.move(800, 500);
  await page.mouse.move(810, 510);
  await page.getByRole('button', { name, exact: true }).click();
  await expect(tid(page, 'project-switcher')).toBeVisible();
  await tid(page, 'project-switcher-settings').click();
  await expect(tid(page, 'project-settings-dialog')).toBeVisible();
}

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
}

async function clickAt(page: Page, p: Point) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (q) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(q),
    p,
  );
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

// One wall (0,0)->(144,0) with a window at (72,0); returns the window's id.
async function addWindow(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const wall = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 144, y: 0 },
    level,
    thicknessSide: 'right',
  });
  if (!wall.ok) throw new Error('wall data');
  const w = crypto.randomUUID();
  const n = crypto.randomUUID();
  const opening = createOpeningData({
    kind: 'window',
    host: { id: w, type: 'wall', data: wall.data },
    center: { x: 72, y: 0 },
  });
  await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [
      { id: w, value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: wall.data } },
      { id: n, value: { type: 'opening', schemaVersion: CURRENT_SCHEMA_VERSION, data: opening } },
    ],
  );
  return n;
}

const saved = (page: Page) =>
  expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
const inspectorField = (page: Page, key: string) =>
  page.locator(`[data-testid="inspector-code-field"][data-key="${key}"]`);

const storedCode = async (id: string) =>
  (await harnessSql()`select code_fields from public.project where id = ${id}::uuid`)[0]
    .code_fields as Record<string, unknown>;

test.describe('EZD-620 code data fields', () => {
  test.use({ serviceWorkers: 'block' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-620 the wizard sets the county (Palm Beach: climate zone 1, no HVHZ); Project settings shows and saves the fields (AC-1, AC-2)', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
    ]);
    await signInAs(m.email);

    await page.goto('/');
    await tid(page, 'projects-new').click();
    await tid(page, 'projects-new-standalone').click();
    await expect(tid(page, 'new-project-dialog')).toBeVisible();
    await tid(page, 'new-project-type').selectOption({ label: 'Kitchen' });
    await tid(page, 'new-project-address').fill('12 Oak Ave');

    // AC-1: the Code section, opened, with the county's climate zone and HVHZ flag.
    await tid(page, 'new-project-code').locator('summary').click();
    await field(page, 'new-project', 'county').selectOption('Palm Beach');
    await expect(tid(page, 'new-project-code-county-facts')).toHaveText(
      'Climate zone 1 · Not in the High-Velocity Hurricane Zone',
    );
    await field(page, 'new-project', 'year_built').fill('1972');
    await field(page, 'new-project', 'sewer_or_septic').selectOption({ label: 'Septic' });
    await tid(page, 'new-project-next').click();
    await tid(page, 'new-project-create').click();
    const created = () => harnessSql()`select id from public.project
      where tenant_id = ${tenant}::uuid and name = 'Kitchen remodel'`;
    await expect.poll(async () => (await created()).length).toBe(1);
    const id = (await created())[0].id as string;
    await expect
      .poll(() => storedCode(id))
      .toEqual({ county: 'Palm Beach', year_built: 1972, sewer_or_septic: 'septic' });

    // Project settings: the stored fields, the alteration level of the plan, and a change saved.
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/projects/${id}`);
    await openSettings(page, 'Kitchen remodel');
    await tid(page, 'project-settings-code').locator('summary').click();
    await expect(field(page, 'project-settings', 'county')).toHaveValue('Palm Beach');
    await expect(field(page, 'project-settings', 'year_built')).toHaveValue('1972');
    await expect(tid(page, 'project-settings-code-alteration-level')).toHaveText(
      'Alteration level: Level 1',
    );
    await field(page, 'project-settings', 'county').selectOption('Broward');
    await expect(tid(page, 'project-settings-code-county-facts')).toHaveText(
      'Climate zone 1 · High-Velocity Hurricane Zone',
    );
    await field(page, 'project-settings', 'flood_zone').selectOption({ label: 'AE' });
    await tid(page, 'project-settings-save').click();
    await expect(tid(page, 'project-settings-dialog')).toHaveCount(0);
    await expect
      .poll(() => storedCode(id))
      .toEqual({
        county: 'Broward',
        year_built: 1972,
        sewer_or_septic: 'septic',
        flood_zone: 'ae',
      });
  });

  test("EZD-620 a window's code values set in the inspector are saved and read back after a reload", async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model']);
    await signInAs(m.email);

    await openReady(page, ids.P1);
    const n = await addWindow(page);
    await saved(page);
    await clickAt(page, { x: 72, y: -2.25 });
    await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'opening');
    await tid(page, 'inspector-code').locator('summary').click();
    await inspectorField(page, 'replacement_in_existing_opening').selectOption({ label: 'Yes' });
    await inspectorField(page, 'net_clear_opening').fill('5.7');
    await inspectorField(page, 'net_clear_opening').press('Enter');
    const code = () =>
      page.evaluate(
        (oid) =>
          (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.id === oid)?.data
            .code,
        n,
      );
    await expect
      .poll(code)
      .toEqual({ replacement_in_existing_opening: true, net_clear_opening: 5.7 });
    await saved(page);

    await openReady(page, ids.P1);
    await expect
      .poll(code)
      .toEqual({ replacement_in_existing_opening: true, net_clear_opening: 5.7 });
    await clickAt(page, { x: 72, y: -2.25 });
    await tid(page, 'inspector-code').locator('summary').click();
    await expect(inspectorField(page, 'replacement_in_existing_opening')).toHaveValue('yes');
    await expect(inspectorField(page, 'net_clear_opening')).toHaveValue('5.7');
  });
});
