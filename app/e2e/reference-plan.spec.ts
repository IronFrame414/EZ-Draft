// EZD-901b (AC-EZD-901b-1, AC-EZD-901b-2; S11 Canvas; 11 rules 3, 5, 7; vault/build/assumptions/EZD-901b.md Settled
// "Test numbers", "One draw call per layer", "Units readout"). Untagged, so desktop 1600 x 1000. Fixture S in its own
// company with a View projects member; P1 gets the fixture architect DXF as a ready reference (the conversion job's
// own output, test-harness/reference/seed.ts), P2 has none.
// - AC-1: from the plan's ready state until the "Loading layers" readout is gone, the page is traced; no top-level
//   main-thread task in the trace takes over 50 ms of CPU (the AC's 50 ms; scripts/perf/trace-tasks.mjs categories).
// - AC-2: every script the page asks for is read; on P2 none holds the reference chunk's mark or the reference worker,
//   on P1 (the control) both are asked for.
// - Drawn: 11 reference objects at 100% and 7 below 25% (counted by hand in app/src/editor/plan/reference.test.ts from
//   the fixture generator's declarations), and the Units readout "inches · 1 unit = 1"" (board S11).
// EZD-902 (AC-EZD-902-1 to -4; S11 "Snap to reference", States "Read-only reference"; S03 "Overlay: Architect DXF";
// vault/build/assumptions/EZD-902.md Settled): an editor (View projects, Edit model) on P1, which has no walls, so
// every snap is the reference's. The measure is the fixture's expected JSON `measures` entry (A-WALL LINE 102's ends,
// hand-worked in scripts/fixtures/generate-architect.mjs).
// No import.meta or __dirname (L-017).
import type { Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../test-harness/reference/seed';

const TASK_LIMIT_MS = 50;
const CHUNK_MARK = 'ezd-reference-chunk';

type TraceEvent = {
  name?: string;
  ph?: string;
  cat?: string;
  ts: number;
  dur?: number;
  tdur?: number;
  pid: number;
  tid: number;
};
type RefStats = { layers: number; drawCalls: number; detail: boolean };
type Win = {
  __ezdraftReference?: { stats(): RefStats };
  __ezdraftPlan: {
    handle: {
      setZoomPercent(p: number): void;
      setView(v: { x: number; y: number; ppi: number }): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
  __ezdraftEditor: { objects(): Array<{ id: string; type: string; data: Record<string, unknown> }> };
};

function findRepoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

async function traceTools(): Promise<{
  TRACE_CATEGORIES: string[];
  PAN_START_MARK: string;
  readTraceEvents(buf: Buffer): TraceEvent[];
}> {
  return import(pathToFileURL(path.join(findRepoRoot(), 'scripts/perf/trace-tasks.mjs')).href);
}

const id = (page: Page, testId: string) => page.getByTestId(testId);

async function setup(permissions: string[] = ['view_projects']) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  const seeded = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });
  return { ids, user, seeded };
}

// Every script the page asks for, with its body.
function recordScripts(page: Page): { urls: string[]; bodies: Promise<string>[] } {
  const urls: string[] = [];
  const bodies: Promise<string>[] = [];
  page.on('response', (res) => {
    const type = res.request().resourceType();
    const url = res.url();
    if (type !== 'script' && !/\.(m?js)(\?|$)/.test(new URL(url).pathname)) return;
    urls.push(url);
    bodies.push(res.text().catch(() => ''));
  });
  return { urls, bodies };
}

test.describe('EZD-901b reference drawing in Plan', () => {
  let seeded: SeededReference | null = null;

  test.afterAll(async () => {
    try {
      if (seeded) await removeSeededReference(adminDb(), seeded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-901b-1 the plan stays interactive while the reference layers load: no main-thread task over 50 ms', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const s = await setup();
    seeded = s.seeded;
    await signInAs(s.user.email);
    const { TRACE_CATEGORIES, PAN_START_MARK, readTraceEvents } = await traceTools();
    // The reference list waits until the trace runs, so the whole load is inside it.
    let releaseList: () => void = () => {};
    const listHeld = new Promise<void>((r) => (releaseList = r));
    await page.route(`**/api/projects/${s.ids.P1}/references`, async (route) => {
      await listHeld;
      await route.continue();
    });
    await page.goto(`/projects/${s.ids.P1}`);
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 30_000,
    });
    const browser = page.context().browser()!;
    await browser.startTracing(page, { categories: TRACE_CATEGORIES });
    await page.evaluate((mark) => performance.mark(mark), PAN_START_MARK);
    releaseList();
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({
      timeout: 60_000,
    });
    await expect(id(page, 'status-reference-loading')).toHaveCount(0);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const events = readTraceEvents(await browser.stopTracing());

    const anchor = events.find((e) => e.name === PAN_START_MARK);
    expect(anchor, 'the trace holds the start mark').toBeDefined();
    const main = events.filter(
      (e) =>
        e.pid === anchor!.pid &&
        e.tid === anchor!.tid &&
        e.ph === 'X' &&
        (e.cat ?? '').split(',').includes('toplevel'),
    );
    expect(main.length).toBeGreaterThan(0);
    const long = main
      .filter((e) => e.ts >= anchor!.ts)
      .map((e) => ({
        name: e.name,
        ms: Math.round((typeof e.tdur === 'number' ? e.tdur : (e.dur ?? 0)) / 1000),
      }))
      .filter((t) => t.ms > TASK_LIMIT_MS);
    expect(long, JSON.stringify(long)).toEqual([]);
    // The plan answered input the whole time: the reference arrived through the worker.
    expect(
      await page.evaluate(() => (window as unknown as Win).__ezdraftReference?.stats().layers),
    ).toBe(8);
  });

  test('AC-EZD-901b-2 the reference chunk is not requested on a project with no reference (P1 is the control)', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const s = await setup();
    seeded = s.seeded;
    await signInAs(s.user.email);

    const without = recordScripts(page);
    const listed = page.waitForResponse((r) =>
      r.url().endsWith(`/api/projects/${s.ids.P2}/references`),
    );
    await page.goto(`/projects/${s.ids.P2}`);
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 30_000,
    });
    expect((await listed).status()).toBe(200);
    await page.waitForTimeout(1500);
    const bodies2 = await Promise.all(without.bodies);
    expect(without.urls.length).toBeGreaterThan(0);
    expect(without.urls.filter((u) => u.includes('reference.worker'))).toEqual([]);
    expect(bodies2.filter((b) => b.includes(CHUNK_MARK))).toHaveLength(0);
    await expect(id(page, 'reference-drawing')).toHaveCount(0);
    await expect(id(page, 'status-reference-units')).toHaveCount(0);

    const page1 = await page.context().newPage();
    const withRef = recordScripts(page1);
    await page1.goto(`/projects/${s.ids.P1}`);
    await expect(
      page1.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({
      timeout: 60_000,
    });
    const bodies1 = await Promise.all(withRef.bodies);
    expect(bodies1.filter((b) => b.includes(CHUNK_MARK)).length).toBeGreaterThan(0);
    // The worker is a module script of its own (pool worker).
    expect(withRef.urls.length).toBeGreaterThan(without.urls.length);
    await page1.close();
  });

  test('EZD-901b the fixture draws one object per visible layer and kind, text and hatches hidden below 25%, with its units', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const s = await setup();
    seeded = s.seeded;
    await signInAs(s.user.email);
    await page.goto(`/projects/${s.ids.P1}`);
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({
      timeout: 60_000,
    });
    // en.ts office.reference.units_value '{unit} · 1 unit = {length}' (board S11 "inches · 1 unit = 1"").
    await expect(id(page, 'status-reference-units')).toHaveText('inches · 1 unit = 1"');
    const stats = () => page.evaluate(() => (window as unknown as Win).__ezdraftReference!.stats());
    await page.evaluate(() => (window as unknown as Win).__ezdraftPlan.handle.setZoomPercent(100));
    expect(await stats()).toEqual({ layers: 8, drawCalls: 11, detail: true });
    await page.evaluate(() => (window as unknown as Win).__ezdraftPlan.handle.setZoomPercent(20));
    expect(await stats()).toEqual({ layers: 8, drawCalls: 7, detail: false });
  });

  // AC-EZD-905-1 (S11 "Paper-space layout selector"; vault/build/assumptions/EZD-905.md Settled): the select at the
  // top of the canvas lists Model, then the fixture's two layouts by name, each with the expected JSON's count
  // (6 and 5, counted from the generator's declarations); choosing A1.0 draws its sheet (A-TTLB only: its border
  // lines and its two texts, 1 layer and 2 objects at 100%); Model draws the model space again.
  test('AC-EZD-905-1 the layout select lists Model and each layout; a layout draws its own sheet', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const s = await setup();
    seeded = s.seeded;
    await signInAs(s.user.email);
    await page.goto(`/projects/${s.ids.P1}`);
    const ready = page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]');
    await expect(ready).toBeAttached({ timeout: 60_000 });
    const select = id(page, 'reference-layout');
    await expect(select).toHaveAttribute('aria-label', 'Layout');
    await expect(select).toHaveValue('0');
    const options = select.locator('option');
    await expect(options).toHaveText(['Model', 'A1.0 Floor plan', 'A2.0 Notes']);
    expect(await options.evaluateAll((os) => os.slice(1).map((o) => o.getAttribute('data-count')))).toEqual([
      '6',
      '5',
    ]);
    const stats = () => page.evaluate(() => (window as unknown as Win).__ezdraftReference!.stats());
    await select.selectOption({ label: 'A1.0 Floor plan' });
    await expect(page.locator('[data-testid="reference-drawing"][data-reference-space="1"]')).toHaveAttribute(
      'data-reference-state',
      'ready',
      { timeout: 60_000 },
    );
    await page.evaluate(() => (window as unknown as Win).__ezdraftPlan.handle.setZoomPercent(100));
    expect(await stats()).toEqual({ layers: 1, drawCalls: 2, detail: true });
    await select.selectOption({ label: 'Model' });
    await expect(page.locator('[data-testid="reference-drawing"][data-reference-space="0"]')).toHaveAttribute(
      'data-reference-state',
      'ready',
      { timeout: 60_000 },
    );
    expect(await stats()).toEqual({ layers: 8, drawCalls: 11, detail: true });
  });
  test('AC-EZD-902-1 to -4 snap, measure and dimension on the reference; Select leaves it alone; its eye hides it', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const s = await setup(['view_projects', 'edit_model']);
    seeded = s.seeded;
    await signInAs(s.user.email);
    await page.goto(`/projects/${s.ids.P1}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
      timeout: 30_000,
    });
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    // Model (0, 0) at region px (200, 700), 8/3 px per inch: the drawing (x -24 to 240, y -24 to 180) is in view.
    await page.evaluate(() =>
      (window as unknown as Win).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
    );
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 })),
      )
      .toEqual({ x: 200, y: 700 });
    const region = page.locator('[data-shell-region="canvas"]');
    const clickAt = async (x: number, y: number) => {
      const box = await region.boundingBox();
      if (!box) throw new Error('canvas region has no box');
      const p = await page.evaluate(
        (m) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(m),
        { x, y },
      );
      await page.mouse.move(box.x + p.x, box.y + p.y);
      await page.mouse.click(box.x + p.x, box.y + p.y);
    };

    const expected = JSON.parse(
      readFileSync(path.join(findRepoRoot(), 'fixtures/synthetic/architect-plan.dxf.expected.json'), 'utf8'),
    ) as { measures: Array<{ from: [number, number]; to: [number, number]; reads: string }> };
    const m = expected.measures[0]!;
    const [fx, fy] = m.from;
    const [tx, ty] = m.to;

    // AC-3: Measure between the measure's two reference ends, each pressed about a pixel off.
    await page.locator('[data-rail-tool="measure"]').click();
    await clickAt(fx + 0.4, fy - 0.3);
    await clickAt(tx - 0.4, ty + 0.3);
    await expect(id(page, 'measure-readout')).toHaveText(m.reads);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // AC-1: the Dimension tool snaps both points to the reference ends and keeps them as fixed points.
    await page.keyboard.press('l');
    await expect(page.locator('[data-rail-tool="dimension"]')).toHaveAttribute('aria-pressed', 'true');
    await clickAt(fx + 0.4, fy - 0.3);
    await clickAt(tx - 0.4, ty + 0.3);
    await clickAt((fx + tx) / 2, fy + 24);
    const dims = () =>
      page.evaluate(() =>
        (window as unknown as Win).__ezdraftEditor
          .objects()
          .filter(
            (o) => o.type === 'dimension' && (o.data.attributes as { auto?: unknown }).auto == null,
          ),
      );
    await expect.poll(async () => (await dims()).length).toBe(1);
    expect((await dims())[0]!.data.geometry).toEqual({
      kind: 'points',
      from: { x: fx, y: fy },
      to: { x: tx, y: ty },
    });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // AC-2: a Select click on A-WALL LINE 100 (y = 0) selects nothing and shows the read-only notice (board S11),
    // over the canvas: the canvas region keeps its box.
    const boxBefore = await region.boundingBox();
    await clickAt(150, 0);
    await expect(id(page, 'reference-read-only')).toHaveText(
      'Reference is read only. Convert a layer to edit it.',
    );
    expect(await region.boundingBox()).toEqual(boxBefore);
    await expect(id(page, 'reference-read-only')).toHaveCSS('pointer-events', 'none');
    await expect(id(page, 'inspector-empty')).toBeAttached();

    // AC-4: the Architect DXF overlay row's eye removes the reference's draw calls and the notice; on again, back.
    const stats = () => page.evaluate(() => (window as unknown as Win).__ezdraftReference!.stats());
    const row = id(page, 'layer-row-reference');
    await expect(row).toContainText('Architect DXF');
    await expect(row).toContainText('REF');
    const before = (await stats()).drawCalls;
    expect(before).toBeGreaterThan(0);
    await id(page, 'layer-eye-reference').click();
    await expect(id(page, 'layer-eye-reference')).toHaveAttribute('data-on', 'false');
    await expect.poll(async () => (await stats()).drawCalls).toBe(0);
    await expect(id(page, 'reference-read-only')).toHaveCount(0);
    await id(page, 'layer-eye-reference').click();
    await expect.poll(async () => (await stats()).drawCalls).toBe(before);
  });
});
