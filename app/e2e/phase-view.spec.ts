// EZD-214 (AC-EZD-214-1 to -7, -9; S03 Controls — status bar "View"; S03 Decisions; 09m Phase switch rows 1-7;
// Q-0664; Q-0667; Q-0671 (a)). Desktop 1600 x 1000, untagged. Every test makes its own company (never tenant 1) with
// fixture S and its own member, as status-bar.spec.ts. The canvas is read and driven through the `__ezdraftPlan` and
// `__ezdraftEditor` test hooks. No import.meta or __dirname (L-017).
// EZD-3037a (AC-EZD-3037a-1, -2; audit reversal 5): every phase is drawn at once and the View only sets what new work is
// drawn as; the Demo layer's eye (model-layer-eye-demo) hides Demo objects.
// EZD-3037b (AC-EZD-3037b-1, AC-EZD-3037b-2): no view switch changes what is drawn and the left panel has no Phase eyes; the
// status-phase control is the one for what new work is drawn as.
// EZD-3038b: the Original layout step replaces that control (original-layout.spec.ts); the steps that pressed it are
// gone from here.
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const EDITOR = ['view_projects', 'edit_model'];

async function fixtureS(permissions: string[] = EDITOR) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { ids, user };
}

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: {
    handle: {
      setView(v: View): void;
      modelToScreen(p: Point): Point;
      wallAt(screen: Point): string | null;
    };
    phase: { get(): { view: string } };
  };
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const canvasRegion = (page: Page) => page.locator('[data-shell-region="canvas"]');
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
}

const objects = (page: Page): Promise<Obj[]> =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
const statusOf = async (page: Page, oid: string) =>
  ((await objects(page)).find((o) => o.id === oid)?.data as { status?: string } | undefined)
    ?.status;
const demoEye = (page: Page) => id(page, 'model-layer-eye-demo');

// The wall the canvas finds at a model point (hover index), or null when nothing is drawn there.
const wallAt = (page: Page, p: Point) =>
  page.evaluate((q) => {
    const h = (window as unknown as Window2).__ezdraftPlan.handle;
    return h.wallAt(h.modelToScreen(q));
  }, p);

async function clickAt(page: Page, x: number, y: number) {
  const box = await canvasRegion(page).boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

// Walls (0,y)->(144,y), side right (body below the line), each with its status; one edit. Returns the ids in order.
async function seedWalls(page: Page, walls: Array<{ y: number; status: ObjectStatus }>) {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const changes = walls.map((w) => {
    const made = createWallData({
      start: { x: 0, y: w.y },
      end: { x: 144, y: w.y },
      level,
      thicknessSide: 'right',
      status: w.status,
    });
    if (!made.ok) throw new Error('wall data');
    return {
      id: crypto.randomUUID(),
      value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
    };
  });
  await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), changes);
  return changes.map((c) => c.id);
}

// The point inside a seeded wall's body.
const body = (y: number): Point => ({ x: 72, y: y - 2.25 });

test.describe('EZD-214 status and phase switch', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-214 B1 (EZD-3037a) every phase draws together; the Demo layer hides Demo; kept after a reload', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);

    // EZD-3038b: no View or new-work control in the status bar.
    await expect(id(page, 'status-phase')).toHaveCount(0);

    const [a, b, c] = await seedWalls(page, [
      { y: 0, status: 'existing' },
      { y: 48, status: 'new' },
      { y: 96, status: 'demo' },
    ]);
    // AC-EZD-3037a-1: all three drawn at once.
    await expect.poll(() => wallAt(page, body(0))).toBe(a);
    expect(await wallAt(page, body(48))).toBe(b);
    expect(await wallAt(page, body(96))).toBe(c);

    // AC-EZD-3037a-2: the Demo layer off hides Demo only; on again shows it.
    await demoEye(page).click();
    await expect(demoEye(page)).toHaveAttribute('data-on', 'false');
    await expect.poll(() => wallAt(page, body(96))).toBeNull();
    expect(await wallAt(page, body(0))).toBe(a);
    expect(await wallAt(page, body(48))).toBe(b);
    await demoEye(page).click();
    await expect.poll(() => wallAt(page, body(96))).toBe(c);

    // AC-EZD-3037a-2: after a reload all three phases are still drawn with the Demo layer on; AC-EZD-3037b-1: the
    // left panel has no Phase eyes (the Demo layer's eye is the only one for a phase).
    await saved(page);
    await page.reload();
    await openReady(page, ids.P1);
    await expect(demoEye(page)).toHaveAttribute('data-on', 'true');
    await expect.poll(() => wallAt(page, body(48))).toBe(b);
    expect(await wallAt(page, body(0))).toBe(a);
    expect(await wallAt(page, body(96))).toBe(c);
    for (const s of ['existing', 'new', 'demo']) await expect(id(page, `layer-eye-${s}`)).toHaveCount(0);
    await expect(demoEye(page)).toHaveCount(1);
  });

  test('EZD-214 B2 Status set in the inspector is saved and survives a reload', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const [a] = await seedWalls(page, [{ y: 0, status: 'existing' }]);
    await expect.poll(() => wallAt(page, body(0))).toBe(a);

    await clickAt(page, body(0).x, body(0).y);
    const select = id(page, 'inspector-status');
    await expect(select).toHaveValue('existing');
    await select.selectOption('demo');
    await expect.poll(() => statusOf(page, a)).toBe('demo');
    await expect(id(page, 'inspector-status-dot')).toHaveAttribute('data-status', 'demo');
    await saved(page);

    await page.reload();
    await openReady(page, ids.P1);
    expect(await statusOf(page, a)).toBe('demo');
    // EZD-3037a: Demo is drawn.
    await expect.poll(() => wallAt(page, body(0))).toBe(a);
  });
});
