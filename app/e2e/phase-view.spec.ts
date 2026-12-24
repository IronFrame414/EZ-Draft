// EZD-214 (AC-EZD-214-1 to -7, -9; S03 Controls — status bar "View"; S03 Decisions; 09m Phase switch rows 1-7;
// Q-0664; Q-0667; Q-0671 (a)). Desktop 1600 x 1000, untagged. Every test makes its own company (never tenant 1) with
// fixture S and its own member, as status-bar.spec.ts. The canvas is read and driven through the `__ezdraftPlan` and
// `__ezdraftEditor` test hooks. No import.meta or __dirname (L-017).
// EZD-3037a (AC-EZD-3037a-1, -2; audit reversal 5): every phase is drawn at once and the View only sets what new work is
// drawn as; the Demo layer's eye (model-layer-eye-demo) hides Demo objects.
// EZD-3037b (AC-EZD-3037b-1, AC-EZD-3037b-2): no view switch changes what is drawn and the left panel has no Phase eyes; the
// status-phase control is the one for what new work is drawn as.
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import type { Locator, Page, Request } from '@playwright/test';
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
const VIEWER = ['view_projects'];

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
const viewButton = (page: Page, v: 'existing' | 'proposed') =>
  id(page, 'status-phase').locator(`button[data-value="${v}"]`);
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

function phaseRequests(page: Page): Request[] {
  const seen: Request[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/phase-default')) seen.push(r);
  });
  return seen;
}

test.describe('EZD-214 status and phase switch', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-214 B1 (EZD-3037a) every phase draws in either View; the Demo layer hides Demo; the View is kept', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);

    // 09m row 7: a new project opens in Existing (what new work is drawn as).
    await expect(id(page, 'status-phase')).toHaveAttribute('aria-label', 'What new work is drawn as');
    await expect(viewButton(page, 'existing')).toHaveAttribute('aria-pressed', 'true');
    await expect(viewButton(page, 'proposed')).toHaveAttribute('aria-pressed', 'false');
    await expect(viewButton(page, 'proposed')).toHaveText('New');

    const [a, b, c] = await seedWalls(page, [
      { y: 0, status: 'existing' },
      { y: 48, status: 'new' },
      { y: 96, status: 'demo' },
    ]);
    // AC-EZD-3037a-1: all three drawn at once.
    await expect.poll(() => wallAt(page, body(0))).toBe(a);
    expect(await wallAt(page, body(48))).toBe(b);
    expect(await wallAt(page, body(96))).toBe(c);

    const answer = page.waitForResponse(
      (r) => r.url().includes('/phase-default') && r.request().method() === 'PUT',
    );
    await viewButton(page, 'proposed').click();
    const res = await answer;
    expect(res.status()).toBe(200);
    expect(res.request().postData()).toBe('{"phase":"proposed"}');
    await expect(viewButton(page, 'proposed')).toHaveAttribute('aria-pressed', 'true');
    // The View changes nothing drawn.
    expect(await wallAt(page, body(0))).toBe(a);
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

    // AC-1: a wall drawn in Proposed is New.
    await page.keyboard.press('w');
    await clickAt(page, 0, 144);
    await clickAt(page, 96, 144);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect
      .poll(async () => (await objects(page)).filter((o) => o.type === 'wall').length)
      .toBe(4);
    const drawn = (await objects(page)).find(
      (o) => o.type === 'wall' && ![a, b, c].includes(o.id),
    )!;
    expect((drawn.data as { status: string }).status).toBe('new');
    await saved(page);

    // The View is kept on the project (phase_default) and survives a reload; AC-EZD-3037a-2: a project that stored
    // 'proposed' opens with all three phases drawn.
    await page.reload();
    await openReady(page, ids.P1);
    await expect(viewButton(page, 'proposed')).toHaveAttribute('aria-pressed', 'true');
    await expect(demoEye(page)).toHaveAttribute('data-on', 'true');
    await expect.poll(() => wallAt(page, body(48))).toBe(b);
    expect(await wallAt(page, body(0))).toBe(a);
    expect(await wallAt(page, body(96))).toBe(c);
    expect(await statusOf(page, drawn.id)).toBe('new');

    // AC-EZD-3037b-1: the left panel has no Phase eyes (the Demo layer's eye is the only one for a phase), and the
    // new-work control set back to Existing makes the next wall drawn Existing.
    for (const s of ['existing', 'new', 'demo']) await expect(id(page, `layer-eye-${s}`)).toHaveCount(0);
    await expect(demoEye(page)).toHaveCount(1);
    await viewButton(page, 'existing').click();
    await expect(viewButton(page, 'existing')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('w');
    await clickAt(page, 0, -48);
    await clickAt(page, 96, -48);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect
      .poll(async () => (await objects(page)).filter((o) => o.type === 'wall').length)
      .toBe(5);
    const next = (await objects(page)).find(
      (o) => o.type === 'wall' && ![a, b, c, drawn.id].includes(o.id),
    )!;
    expect((next.data as { status: string }).status).toBe('existing');
    await saved(page);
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
    // EZD-3037a: Demo is shown in Existing and in Proposed.
    await expect.poll(() => wallAt(page, body(0))).toBe(a);
    await viewButton(page, 'proposed').click();
    expect(await wallAt(page, body(0))).toBe(a);
  });

  test('EZD-214 B3 a view-only user switches the display and nothing is saved', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS(VIEWER);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const requests = phaseRequests(page);
    await expect(viewButton(page, 'existing')).toHaveAttribute('aria-pressed', 'true');
    await viewButton(page, 'proposed').click();
    await expect(viewButton(page, 'proposed')).toHaveAttribute('aria-pressed', 'true');
    expect(requests).toHaveLength(0);

    await page.reload();
    await openReady(page, ids.P1);
    await expect(viewButton(page, 'existing')).toHaveAttribute('aria-pressed', 'true');
    expect(requests).toHaveLength(0);
  });
});
