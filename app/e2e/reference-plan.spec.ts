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
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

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
  __ezdraftEditor: {
    objects(): Array<{ id: string; type: string; data: Record<string, unknown> }>;
  };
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

    // EZD-2214 (AC-EZD-2214-1, -2): P2 is read on a page of its own, as P1 is. The sign-in page is left on "/", whose
    // own lazy chunks can still be loading when the next goto starts; a recorder on that page caught one of them, the
    // goto cut its body off, and its res.text() never settled, so Promise.all below waited out the 120 s test time
    // (release PR #103, run 51014848607: one "Get response body" open 117.8 s). A new page asks only for P2's scripts,
    // and each of them is read whole.
    const page2 = await page.context().newPage();
    const without = recordScripts(page2);
    const listed = page2.waitForResponse((r) =>
      r.url().endsWith(`/api/projects/${s.ids.P2}/references`),
    );
    await page2.goto(`/projects/${s.ids.P2}`);
    await expect(id(page2, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 30_000,
    });
    expect((await listed).status()).toBe(200);
    // Not a wait for readiness: the window in which a chunk asked for after the empty list would be seen.
    await page2.waitForTimeout(1500);
    const bodies2 = await Promise.all(without.bodies);
    expect(without.urls.length).toBeGreaterThan(0);
    expect(without.urls.filter((u) => u.includes('reference.worker'))).toEqual([]);
    expect(bodies2.filter((b) => b.includes(CHUNK_MARK))).toHaveLength(0);
    await expect(id(page2, 'reference-drawing')).toHaveCount(0);
    await expect(id(page2, 'status-reference-units')).toHaveCount(0);
    await page2.close();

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
    expect(
      await options.evaluateAll((os) => os.slice(1).map((o) => o.getAttribute('data-count'))),
    ).toEqual(['6', '5']);
    const stats = () => page.evaluate(() => (window as unknown as Win).__ezdraftReference!.stats());
    await select.selectOption({ label: 'A1.0 Floor plan' });
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-space="1"]'),
    ).toHaveAttribute('data-reference-state', 'ready', { timeout: 60_000 });
    await page.evaluate(() => (window as unknown as Win).__ezdraftPlan.handle.setZoomPercent(100));
    expect(await stats()).toEqual({ layers: 1, drawCalls: 2, detail: true });
    await select.selectOption({ label: 'Model' });
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-space="0"]'),
    ).toHaveAttribute('data-reference-state', 'ready', { timeout: 60_000 });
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
    await expectEditorReady(page);
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    // Model (0, 0) at region px (200, 700), 8/3 px per inch: the drawing (x -24 to 240, y -24 to 180) is in view.
    await page.evaluate(() =>
      (window as unknown as Win).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
    );
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as Win).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
        ),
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
      readFileSync(
        path.join(findRepoRoot(), 'fixtures/synthetic/architect-plan.dxf.expected.json'),
        'utf8',
      ),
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

    // AC-1: the Dimension tool (its key Shift+N since EZD-3069) snaps both points to the reference ends and keeps them
    // as fixed points.
    await page.keyboard.press('Shift+N');
    await expect(page.locator('[data-rail-tool="dimension"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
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

// EZD-904 (AC-EZD-904-1, AC-EZD-904-2; S11 Controls, left panel; vault/build/assumptions/EZD-904.md Settled "Test for
// AC-1/-2", "Layer colours under the model", "Reference mode shell"): a View projects member on P1. The Reference rail
// button opens reference mode. Expected numbers: the fixture's 10 layers (fixtures/synthetic/architect-plan.dxf
// .expected.json `layers`, every one on in the file) and the draw calls counted by hand in
// app/src/editor/plan/reference.test.ts: 11 objects at 100%, A-DOOR lines only (1), A-ANNO-DIMS lines, fills and text
// (3). A-DOOR is ACI 3 (green) and draws at its readable shade, 0.655 green (reference-color.test.ts).
// AC-2: the uploaded DXF's bytes (sha-256), the converted files' bytes, the reference_drawing and source_file rows
// are the same after every change, and the page sends nothing but reads to the reference routes.
test.describe('EZD-904 reference layers panel', () => {
  let own: SeededReference | null = null;

  test.afterAll(async () => {
    try {
      if (own) await removeSeededReference(adminDb(), own);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-904-1 and -2 hiding a layer dims its row and removes it from the canvas; the file is unchanged', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { createHash } = await import('node:crypto');
    const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
    const s = await setup(['view_projects']);
    own = s.seeded;
    const admin = adminDb();
    const fixtureBytes = new Uint8Array(
      readFileSync(path.join(findRepoRoot(), 'fixtures/synthetic/architect-plan.dxf')),
    );
    const expected = JSON.parse(
      readFileSync(
        path.join(findRepoRoot(), 'fixtures/synthetic/architect-plan.dxf.expected.json'),
        'utf8',
      ),
    ) as { layers: Array<{ name: string }> };
    const total = expected.layers.length;
    // The upload's own bytes, where the upload keeps them.
    const sf = await admin.from('source_file').select('*').eq('id', s.seeded.sourceFileId).single();
    if (sf.error) throw sf.error;
    const storagePath = (sf.data as { storage_path: string }).storage_path;
    const up = await admin.storage
      .from('sources')
      .upload(storagePath, fixtureBytes, { contentType: 'image/vnd.dxf', upsert: true });
    if (up.error) throw up.error;
    const snapshot = async () => {
      const ref = await admin
        .from('reference_drawing')
        .select('*')
        .eq('id', s.seeded.referenceId)
        .single();
      if (ref.error) throw ref.error;
      const src = await admin
        .from('source_file')
        .select('*')
        .eq('id', s.seeded.sourceFileId)
        .single();
      if (src.error) throw src.error;
      const hashes: Record<string, string> = {};
      for (const [bucket, p] of [
        ['sources', storagePath] as const,
        ...s.seeded.files.map((f) => ['jobs', f] as const),
      ]) {
        const d = await admin.storage.from(bucket).download(p);
        if (d.error) throw d.error;
        hashes[`${bucket}/${p}`] = sha(new Uint8Array(await d.data.arrayBuffer()));
      }
      return { ref: ref.data, src: src.data, hashes };
    };
    const before = await snapshot();
    expect(before.hashes[`sources/${storagePath}`]).toBe(sha(fixtureBytes));
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.method() !== 'GET' && /\/references(\/|\?|$)/.test(new URL(r.url()).pathname)) {
        writes.push(`${r.method()} ${r.url()}`);
      }
    });

    await signInAs(s.user.email);
    await page.goto(`/projects/${s.ids.P1}`);
    await expectEditorReady(page);
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    const stats = () => page.evaluate(() => (window as unknown as Win).__ezdraftReference!.stats());
    const layer = (name: string) =>
      page.evaluate(
        (n) =>
          (
            window as unknown as {
              __ezdraftReference: {
                layer(n: string): {
                  drawCalls: number;
                  color: { r: number; g: number; b: number } | null;
                  opacity: number;
                };
              };
            }
          ).__ezdraftReference.layer(n),
        name,
      );
    await expect.poll(async () => (await stats()).drawCalls, { timeout: 30_000 }).toBe(11);

    // The Reference rail button (Shift+R) opens reference mode: the S11 tabs and the status bar's File and Layers.
    const button = page.locator('[data-rail-tool="reference"]');
    await expect(button).toBeVisible();
    await button.click();
    // Off the rail, so the button's tooltip does not cover the panel rows (EZD-907's Markup row moves them down).
    await page.mouse.move(800, 500);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
    await expect(id(page, 'reference-tab-layers')).toHaveText('Layers');
    await expect(id(page, 'reference-tab-files')).toHaveText('Files');
    await expect(id(page, 'reference-layer-counts')).toHaveText(`${total} · ${total} shown`);
    await expect(id(page, 'status-reference-file')).toHaveText('architect-plan.dxf');
    await expect(id(page, 'status-reference-layers')).toHaveText(
      `${total} · ${total} shown · 0 converted`,
    );

    // ACI 3 draws green (no red, no blue) at its readable shade.
    const green = (await layer('A-DOOR')).color!;
    expect(green.r).toBeCloseTo(0, 2);
    expect(green.b).toBeCloseTo(0, 2);
    expect(green.g).toBeCloseTo(0.655, 2);

    // AC-1: the eye dims the row (visibility_off) and takes the layer's objects off the canvas.
    const row = id(page, 'reference-layer-A-DOOR');
    await id(page, 'reference-eye-A-DOOR').click();
    await expect(row).toHaveAttribute('data-visible', 'false');
    await expect(row).toHaveClass(/off/);
    await expect(id(page, 'reference-eye-A-DOOR')).toHaveAttribute('data-on', 'false');
    await expect(id(page, 'reference-eye-A-DOOR').locator('use')).toHaveAttribute(
      'href',
      /visibility_off$/,
    );
    await expect.poll(async () => (await stats()).drawCalls).toBe(10);
    expect((await layer('A-DOOR')).drawCalls).toBe(0);
    await expect(id(page, 'reference-layer-counts')).toHaveText(`${total} · ${total - 1} shown`);
    await id(page, 'reference-eye-A-ANNO-DIMS').click();
    await expect.poll(async () => (await stats()).drawCalls).toBe(7);
    await id(page, 'reference-eye-A-ANNO-DIMS').click();
    await id(page, 'reference-eye-A-DOOR').click();
    await expect(row).toHaveAttribute('data-visible', 'true');
    await expect.poll(async () => (await stats()).drawCalls).toBe(11);

    // Recolour, then Reset color: green again.
    await id(page, 'reference-swatch-A-DOOR').click();
    await id(page, 'reference-color-red').click();
    await expect.poll(async () => (await layer('A-DOOR')).color!.r).toBeGreaterThan(0.5);
    await id(page, 'reference-select-A-DOOR').click();
    await expect(id(page, 'reference-action-title')).toHaveText('A-DOOR · 2 objects');
    await id(page, 'reference-options').click();
    await id(page, 'reference-reset-color').click();
    await expect.poll(async () => (await layer('A-DOOR')).color!.g).toBeCloseTo(0.655, 2);
    expect((await layer('A-DOOR')).color!.r).toBeCloseTo(0, 2);

    // Isolate layer leaves A-DOOR's 1 object; Show all brings back 11.
    await id(page, 'reference-options').click();
    await id(page, 'reference-isolate').click();
    await expect.poll(async () => (await stats()).drawCalls).toBe(1);
    await expect(id(page, 'reference-layer-counts')).toHaveText(`${total} · 1 shown`);
    await id(page, 'reference-options').click();
    await id(page, 'reference-show-all').click();
    await expect.poll(async () => (await stats()).drawCalls).toBe(11);

    // Opacity: 35%.
    await expect(id(page, 'reference-opacity-value')).toHaveText('60%');
    await id(page, 'reference-opacity').fill('35');
    await expect(id(page, 'reference-opacity-value')).toHaveText('35%');
    await expect.poll(async () => (await layer('A-DOOR')).opacity).toBeCloseTo(0.35, 5);

    // Shift+R closes the mode: the floor tabs again (away from the slider, where keys type).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Shift+R');
    await expect(id(page, 'left-panel')).not.toHaveAttribute('data-mode', 'reference');
    await expect(button).toHaveAttribute('aria-pressed', 'false');

    // AC-2: nothing was written.
    expect(writes).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });
});

// EZD-903 (AC-EZD-903-1 "After alignment a reference corner sits on the model corner"; S11 Decisions 2; S11 "Aligned
// readout"; vault/build/assumptions/EZD-903.md Settled). A member with Upload references and Edit model on P1 adds one
// wall M1 (-60, -20) to M2 (-60, 220), 240" long (left of the drawing, inside the canvas), then picks the fixture's A-WALL LINE 102 ends (0, 180) and (240, 180)
// (the expected JSON's measure, 240") and the wall's two ends in the Files tab. Hand-worked: (1, 0) turns to (0, 1), so
// the rotation is 90°; the offset is M1 - R(90°)(0, 180) = (-60, -20) - (-180, 0) = (120, -20); the residual is 0".
test.describe('EZD-903 reference alignment', () => {
  let own: SeededReference | null = null;

  test.afterAll(async () => {
    try {
      if (own) await removeSeededReference(adminDb(), own);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-903-1 after a two-point alignment the reference corner sits on the model corner', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    const s = await setup(['view_projects', 'edit_model', 'upload_references']);
    own = s.seeded;
    await signInAs(s.user.email);
    const M1 = { x: -60, y: -20 };
    const M2 = { x: -60, y: 220 };
    type Cand = { point: { x: number; y: number }; dist: number } | null;
    type AlignWin = {
      __ezdraftPlan: {
        handle: {
          setView(v: { x: number; y: number; ppi: number }): void;
          modelToScreen(p: { x: number; y: number }): { x: number; y: number };
          referenceSnap(): {
            candidates(
              c: { x: number; y: number },
              r: number,
              k: { endpoints: boolean; midpoints: boolean; faces: boolean },
            ): { endpoint: Cand };
          } | null;
        };
      };
      __ezdraftEditor: {
        objects(): Array<{ id: string; type: string }>;
        edit(changes: unknown[]): string[];
      };
    };
    const open = async () => {
      await page.goto(`/projects/${s.ids.P1}`);
      await expectEditorReady(page);
      await expect(
        page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
      ).toBeAttached({ timeout: 60_000 });
      // Model (0, 0) at region px (200, 700), 8/3 px per inch: the drawing and the wall are in view.
      // Set again until it holds (the first fit may come after the first set).
      await expect
        .poll(async () => {
          await page.evaluate(() =>
            (window as unknown as AlignWin).__ezdraftPlan.handle.setView({
              x: -75,
              y: 262.5,
              ppi: 8 / 3,
            }),
          );
          return page.evaluate(() =>
            (window as unknown as AlignWin).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 }),
          );
        })
        .toEqual({ x: 200, y: 700 });
    };
    const cornerSnap = (p: { x: number; y: number }) =>
      page.evaluate(
        (q) =>
          (window as unknown as AlignWin).__ezdraftPlan.handle
            .referenceSnap()
            ?.candidates(q, 2, { endpoints: true, midpoints: false, faces: false }).endpoint ??
          null,
        p,
      );
    const near = (a: { x: number; y: number } | undefined, b: { x: number; y: number }) =>
      a !== undefined && Math.hypot(a.x - b.x, a.y - b.y) <= 1 / 64;

    await open();
    // The model wall, saved like any edit.
    const level = await page.evaluate(
      () =>
        (window as unknown as AlignWin).__ezdraftEditor.objects().find((o) => o.type === 'floor')!
          .id,
    );
    const wall = createWallData({ start: M1, end: M2, level, thicknessSide: 'center' });
    if (!wall.ok) throw new Error('wall data');
    await page.evaluate(
      (c) => (window as unknown as AlignWin).__ezdraftEditor.edit(c),
      [
        {
          id: crypto.randomUUID(),
          value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: wall.data },
        },
      ],
    );
    const region = page.locator('[data-shell-region="canvas"]');
    const clickAt = async (x: number, y: number) => {
      const box = await region.boundingBox();
      if (!box) throw new Error('canvas region has no box');
      const p = await page.evaluate(
        (m) => (window as unknown as AlignWin).__ezdraftPlan.handle.modelToScreen(m),
        { x, y },
      );
      await page.mouse.move(box.x + p.x, box.y + p.y);
      await page.mouse.click(box.x + p.x, box.y + p.y);
    };
    const expected = JSON.parse(
      readFileSync(
        path.join(findRepoRoot(), 'fixtures/synthetic/architect-plan.dxf.expected.json'),
        'utf8',
      ),
    ) as { measures: Array<{ from: [number, number]; to: [number, number] }> };
    const [fx, fy] = expected.measures[0]!.from;
    const [tx, ty] = expected.measures[0]!.to;
    // Before: the reference corner is not on the model corner.
    expect(near((await cornerSnap(M1))?.point, M1)).toBe(false);

    // Reference mode, Files tab: "Not aligned".
    // With Edit model the rail is full, so Reference may sit in the rail's more-tools flyout.
    const reference = page.locator('[data-rail-tool="reference"]');
    if (!(await reference.isVisible())) await page.locator('[data-rail-tool="more-tools"]').click();
    await reference.click();
    await id(page, 'reference-tab-files').click();
    await expect(id(page, 'status-reference-aligned')).toHaveText('Not aligned');
    await expect(id(page, 'reference-align-readout')).toHaveText('Not aligned');

    // Pick points: two on the reference, then two on the model, each a fraction of an inch off.
    await id(page, 'reference-align-pick').click();
    await expect(id(page, 'reference-align-prompt')).toContainText(
      'Click point 1 on the reference',
    );
    await clickAt(fx + 0.4, fy - 0.3);
    await expect(id(page, 'reference-align-prompt')).toContainText(
      'Click point 2 on the reference',
    );
    await clickAt(tx - 0.4, ty + 0.3);
    await expect(id(page, 'reference-align-prompt')).toContainText('Click point 1 on the model');
    await clickAt(M1.x + 0.4, M1.y + 0.3);
    await expect(id(page, 'reference-align-prompt')).toContainText('Click point 2 on the model');
    await clickAt(M2.x - 0.3, M2.y - 0.4);
    await expect(id(page, 'reference-align-prompt')).toHaveCount(0);
    await expect(id(page, 'status-reference-aligned')).toHaveText('2 points · 0" offset');

    // Saved on the reference: rotation 90°, offset (120, -20), residual 0, on the open floor.
    await expect
      .poll(async () => {
        const r = await adminDb()
          .from('reference_drawing')
          .select('alignment, floor_id')
          .eq('id', s.seeded.referenceId)
          .single();
        return r.data as {
          alignment: Record<string, number | string> | null;
          floor_id: string | null;
        };
      })
      .toMatchObject({ alignment: { method: 'two_point', rotation_deg: 90 }, floor_id: level });
    const row = await adminDb()
      .from('reference_drawing')
      .select('alignment')
      .eq('id', s.seeded.referenceId)
      .single();
    const a = (
      row.data as { alignment: { offset_x: number; offset_y: number; residual_in: number } }
    ).alignment;
    expect(Math.abs(a.offset_x - 120)).toBeLessThanOrEqual(1 / 64);
    expect(Math.abs(a.offset_y + 20)).toBeLessThanOrEqual(1 / 64);
    expect(a.residual_in).toBeLessThanOrEqual(1 / 64);

    // AC-1: the reference's corners now sit on the model's corners.
    expect(near((await cornerSnap(M1))?.point, M1)).toBe(true);
    expect(near((await cornerSnap(M2))?.point, M2)).toBe(true);

    // After a reload the saved alignment places it again.
    await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
    await open();
    await expect.poll(async () => near((await cornerSnap(M1))?.point, M1)).toBe(true);
    expect(near((await cornerSnap(M2))?.point, M2)).toBe(true);
  });
});

// EZD-906 (S11 Convert layer, Tool: Convert; AC-EZD-906-1 "A converted layer's walls arrive in Import review";
// vault/build/assumptions/EZD-906.md Settled "The action box's result line", "Convert tool", "How a conversion
// starts"): an editor (View projects, Edit model; the editor takes the free lock at open) on P1. A-WALL's action box
// reads "Converts to walls. Original layer stays as reference."; the Convert tool's click on LINE 100 (A-WALL record 0,
// the fixture's expected JSON `convert.firstRecord`, from (0, 0) to (240, 0)) picks one entity, and Send to Import
// review queues one import job naming record 0 and opens Import review. The action box's Convert queues A-WALL whole.
// The job's detection itself is proven against the database (server/references/reference-convert.db.test.ts).
test.describe('EZD-906 Convert layers', () => {
  let own: SeededReference | null = null;

  test.afterAll(async () => {
    try {
      if (own) await removeSeededReference(adminDb(), own);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-906-1 the action box and the Convert tool send A-WALL to Import review', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const s = await setup(['view_projects', 'edit_model']);
    own = s.seeded;
    const expected = JSON.parse(
      readFileSync(
        path.join(findRepoRoot(), 'fixtures/synthetic/architect-plan.dxf.expected.json'),
        'utf8',
      ),
    ) as { convert: { firstRecord: { index: number; from: [number, number]; to: [number, number] } } };
    const { index, from, to } = expected.convert.firstRecord;
    const importJobs = async () => {
      const { data, error } = await adminDb()
        .from('job')
        .select('id, payload')
        .eq('project_id', s.ids.P1)
        .eq('kind', 'import')
        .order('created_at');
      if (error) throw error;
      return data as Array<{ id: string; payload: { reference?: unknown } }>;
    };

    await signInAs(s.user.email);
    const open = async () => {
      await page.goto(`/projects/${s.ids.P1}`);
      await expectEditorReady(page);
      await expect(
        page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
      ).toBeAttached({ timeout: 60_000 });
      // Model (0, 0) at region px (200, 700), 8/3 px per inch: the drawing is in view.
      await page.evaluate(() =>
        (window as unknown as Win).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
      );
      await page.keyboard.press('Shift+R');
      await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
    };

    // The Convert tool: a click on LINE 100's middle picks it.
    await open();
    const tool = id(page, 'markup-tool-convert');
    await expect(tool).toBeEnabled({ timeout: 30_000 });
    await tool.click();
    await expect(id(page, 'convert-hint')).toHaveText('Click or drag a box around linework to convert');
    const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
    if (!box) throw new Error('canvas region has no box');
    const mid = await page.evaluate(
      (m) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(m),
      { x: (from[0] + to[0]) / 2 + 30, y: (from[1] + to[1]) / 2 },
    );
    await page.mouse.move(box.x + mid.x, box.y + mid.y);
    await page.mouse.click(box.x + mid.x, box.y + mid.y);
    await expect(id(page, 'convert-hint')).toHaveText('1 entity picked');
    await id(page, 'convert-send').click();
    await page.waitForURL(new RegExp(`/projects/${s.ids.P1}/import/[0-9a-f-]{36}`), { timeout: 30_000 });
    let jobs = await importJobs();
    expect(jobs).toHaveLength(1);
    expect(page.url()).toContain(`/import/${jobs[0]!.id}`);
    expect(jobs[0]!.payload.reference).toEqual({
      sourceFileId: s.seeded.sourceFileId,
      referenceDrawingId: s.seeded.referenceId,
      layers: [],
      picks: [{ layer: 'A-WALL', role: 'walls', ranges: [[index, index]] }],
    });

    // The action box: A-WALL reads as walls; Convert sends the whole layer.
    await open();
    await id(page, 'reference-select-A-WALL').click();
    await expect(id(page, 'reference-convert-result')).toHaveText(
      'Converts to walls. Original layer stays as reference.',
    );
    await id(page, 'reference-convert-role').selectOption('doors');
    await expect(id(page, 'reference-convert-result')).toHaveText(
      'Converts to doors. Original layer stays as reference.',
    );
    await id(page, 'reference-convert-role').selectOption('walls');
    await id(page, 'reference-convert').click();
    await page.waitForURL(new RegExp(`/projects/${s.ids.P1}/import/[0-9a-f-]{36}`), { timeout: 30_000 });
    jobs = await importJobs();
    expect(jobs).toHaveLength(2);
    expect(jobs[1]!.payload.reference).toEqual({
      sourceFileId: s.seeded.sourceFileId,
      referenceDrawingId: s.seeded.referenceId,
      layers: [{ name: 'A-WALL', role: 'walls' }],
      picks: [],
    });
  });

  // Settled "Convert all and Convert none": the Files tab's Convert… opens EZD-306's dialog without the revision field.
  // Keep as reference only queues nothing; Convert all queues the layers whose names suggest a role (dxf-layers.ts
  // keywords, worked by hand over the fixture's layers: A-WALL walls, A-DOOR doors, A-GLAZ windows; no name suggests
  // rooms).
  test('EZD-906 the Files tab Convert… keeps the reference or converts every suggested layer', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const s = await setup(['view_projects', 'edit_model']);
    const importJobs = async () => {
      const { data, error } = await adminDb()
        .from('job')
        .select('id, payload')
        .eq('project_id', s.ids.P1)
        .eq('kind', 'import');
      if (error) throw error;
      return data as Array<{ id: string; payload: { reference?: { layers: unknown[] } } }>;
    };
    try {
      await signInAs(s.user.email);
      await page.goto(`/projects/${s.ids.P1}`);
      await expectEditorReady(page);
      await expect(
        page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
      ).toBeAttached({ timeout: 60_000 });
      await page.keyboard.press('Shift+R');
      await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
      await id(page, 'reference-tab-files').click();

      await id(page, 'reference-convert-files').click();
      await expect(id(page, 'dxf-conversion')).toBeVisible();
      await expect(id(page, 'dxf-rev-label')).toHaveCount(0);
      await id(page, 'dxf-conversion-none').check();
      await id(page, 'dxf-conversion-continue').click();
      await expect(id(page, 'dxf-conversion')).toHaveCount(0);
      expect(await importJobs()).toEqual([]);

      await id(page, 'reference-convert-files').click();
      await id(page, 'dxf-conversion-all').check();
      await id(page, 'dxf-conversion-continue').click();
      await page.waitForURL(new RegExp(`/projects/${s.ids.P1}/import/[0-9a-f-]{36}`), {
        timeout: 30_000,
      });
      const jobs = await importJobs();
      expect(jobs).toHaveLength(1);
      const layers = [...(jobs[0]!.payload.reference?.layers ?? [])] as Array<{ name: string }>;
      expect(layers.sort((p, q) => p.name.localeCompare(q.name))).toEqual([
        { name: 'A-DOOR', role: 'doors' },
        { name: 'A-GLAZ', role: 'windows' },
        { name: 'A-WALL', role: 'walls' },
      ]);
    } finally {
      await removeSeededReference(adminDb(), s.seeded);
    }
  });

  test('EZD-906 without Edit model there is no Convert', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const s = await setup(['view_projects']);
    await signInAs(s.user.email);
    await page.goto(`/projects/${s.ids.P1}`);
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    await page.keyboard.press('Shift+R');
    await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
    await id(page, 'reference-select-A-WALL').click();
    await expect(id(page, 'reference-action-box')).toBeVisible();
    await expect(id(page, 'reference-convert')).toHaveCount(0);
    await expect(id(page, 'markup-tool-convert')).toHaveCount(0);
    await removeSeededReference(adminDb(), s.seeded);
  });
});
