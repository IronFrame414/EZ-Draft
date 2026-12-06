// EZD-662 (AC-EZD-662-3 "Each kind draws the valve mark with its tag ... and survives reload"; phase-57 EZD-662 "A
// Valves section in the Fixtures panel ... with serves (potable, irrigation) for backflow devices"; wording:
// vault/build/assumptions/EZD-662.md Settled "Layer and wording"). Local stack, real sign-in (as pool-spa.spec.ts). The
// test makes its own company with fixture S and its own member. An RPZ set to serve irrigation is clicked at (24,-24)
// and an air admittance valve at (96,-24), both in the View's status; after reload both are there with their kind,
// serves and point (to the nearest inch: presses land on screen pixels, 1/2 px per inch at this view). The RPZ then
// picks, its inspector shows its type, and Delete removes it. Helpers are copies of pool-spa.spec.ts.
import type { Point } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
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

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[] };
  __ezdraftSelection: { ids(): string[] };
};
type ValveData = {
  geometry: { point: Point };
  status: string;
  level: string;
  attributes: { kind: string; serves: string | null };
};

const editorState = (page: Page) => page.getByTestId('editor-state');
const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

// Model (0,0) at region px (96, 96), 2 px per inch: the valves sit beside the docked panel.
async function view(page: Page) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 48, ppi: 2 }),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
      ),
    )
    .toEqual({ x: 96, y: 96 });
}

async function at(page: Page, x: number, y: number): Promise<Point> {
  const box = await canvasRegion(page).boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: box.x + s.x, y: box.y + s.y };
}
const clickAt = async (page: Page, x: number, y: number) => {
  const p = await at(page, x, y);
  await page.mouse.click(p.x, p.y);
};
const objects = (page: Page): Promise<Obj[]> =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
const valves = async (page: Page) =>
  (await objects(page))
    .filter((o) => o.type === 'valve')
    .map((o) => ({ id: o.id, data: o.data as unknown as ValveData }));
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());

function expectPoint(got: Point, want: Point) {
  expect(got.x).toBeCloseTo(want.x, 0);
  expect(got.y).toBeCloseTo(want.y, 0);
}

test.describe('EZD-662 Valves', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-662-3 an irrigation RPZ and an air admittance valve place, survive reload, pick and delete', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await view(page);
    const floor = (await objects(page)).find((o) => o.type === 'floor')!.id;

    await page.keyboard.press('f');
    const panel = id(page, 'fixtures-panel');
    const section = id(page, 'valves-section');
    await expect(section.getByText('Valves', { exact: true })).toBeVisible();
    await section.getByRole('button', { name: 'RPZ', exact: true }).click();
    await section.getByTestId('valve-serves').selectOption('irrigation');
    await clickAt(page, 24, -24);
    await expect.poll(async () => (await valves(page)).length).toBe(1);
    await panel.getByRole('button', { name: 'Air admittance valve' }).click();
    await expect(section.getByTestId('valve-serves')).toHaveCount(0);
    await clickAt(page, 96, -24);
    await expect.poll(async () => (await valves(page)).length).toBe(2);
    await saved(page);

    await page.reload();
    await expect(editorState(page)).toHaveAttribute('data-editor-state', 'ready');
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    const after = await valves(page);
    const rpz = after.find((o) => o.data.attributes.kind === 'rpz')!;
    const aav = after.find((o) => o.data.attributes.kind === 'aav')!;
    expect(rpz.data.attributes.serves).toBe('irrigation');
    expect(rpz.data.level).toBe(floor);
    expectPoint(rpz.data.geometry.point, { x: 24, y: -24 });
    expect(aav.data.attributes.serves).toBeNull();
    expect(aav.data.level).toBe(floor);
    expectPoint(aav.data.geometry.point, { x: 96, y: -24 });
    expect(aav.data.status).toBe(rpz.data.status);

    // The RPZ picks at its point and shows its inspector; Delete removes it, the AAV stays.
    await view(page);
    await page.keyboard.press('Escape');
    await clickAt(page, 24, -24);
    await expect.poll(() => selected(page)).toEqual([rpz.id]);
    const inspector = page.locator('[data-inspector-kind="valve"]');
    await expect(inspector.getByTestId('inspector-title')).toHaveText('Backflow preventer, RPZ');
    await expect(inspector.getByTestId('valve-serves')).toHaveValue('irrigation');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await valves(page)).map((o) => o.id)).toEqual([aav.id]);
    await saved(page);
  });
});
