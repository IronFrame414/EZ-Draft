// EZD-1001a (AC-EZD-1001a-1, -2, -3; phase-10.md EZD-1001a; 11 Budgets "first open of 3D within 1 second"; 11 rules
// 4 and 7; S07 Layout footer). Untagged, so desktop 1600 x 1000. The benchmark project (POST /api/benchmark/project,
// EZD-237) in its own company, opened by a member with View projects, Edit model and System status.
// AC-3 (the 1,000 ms budget, from the click on the 3D tab to the first frame of the 3D scene) is timed in
// e2e/perf-scene-3d-first-open.spec.ts since EZD-2009: the perf project runs alone with one worker.
// EZD-1001c (AC-EZD-1001c-1, -2, -3; S07 States "Loading: progressive load; geometry first, textures after"): the 3D
// test kitchen (packages/geometry/src/scene3d/fixtures/kitchen-3d.md) put into an empty project through the editor's
// store, with the catalog answered by a stub (CLAUDE.md rule 5).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { benchmarkObjectId } from '@ezdraft/geometry/benchmark';
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  signedInJsContents,
  test,
} from '../test-harness/e2e/test';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import { seedFixtureS } from '../test-harness/projects-fixture';

// The same wall the EZD-237 benchmark run drags.
const WALL = benchmarkObjectId(562);
// The 3D scene's files: none may be in the editor route's first download (AC-EZD-1001a-2).
const SCENE_FILES = [
  'app:lazy/scene-3d/index.ts',
  'app:lazy/scene-3d/scene.ts',
  'app:lazy/scene-3d/Scene3dOverlay.tsx',
  // EZD-1005: the Layers rows and the scan mesh reader.
  'app:lazy/scene-3d/Layers3d.tsx',
  'app:lazy/scene-3d/layers.ts',
  'app:lazy/scene-3d/scan-mesh.ts',
  'geometry:scene3d/wall-face.ts',
  // EZD-1001b: the ceiling, soffit, tray and beam meshes.
  'geometry:scene3d/ceiling-mesh.ts',
  // EZD-1001c: the cabinet, countertop, fixture, device and shower solids, and the catalog finishes.
  'geometry:scene3d/object-solids.ts',
  'app:lazy/scene-3d/finishes.ts',
  // EZD-1015: the low-memory warning, the memory guard and Plan's context-lost error.
  'app:lazy/scene-3d/MemoryWarning.tsx',
  'app:lazy/scene-3d/memory.ts',
  'app:lazy/scene-3d/PlanContextLost.tsx',
  // EZD-1001c: the beam heights, warnings and new-set code (the first download takes beam-layout.ts only; EZD-1009).
  'geometry:ceiling/beams.ts',
];

// EZD-1001c: the 3D test kitchen, and its three catalog items (c…01 a texture, c…02 a thumbnail only, c…03 a
// height of 40" and no picture).
const REPO = existsSync(path.join(process.cwd(), 'packages')) ? process.cwd() : path.join(process.cwd(), '..');
const KITCHEN = JSON.parse(
  readFileSync(path.join(REPO, 'packages/geometry/src/scene3d/fixtures/kitchen-3d.model.json'), 'utf8'),
) as { objects: { id: string; type: string; schema_version: number; data: Record<string, unknown> }[] };
const CATALOG_ID = /c0000000-0000-4000-8000-00000000000([123])$/;
// A 1 x 1 PNG.
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const KITCHEN_ITEMS: Record<string, { height: number | null; textureUrl: string | null; thumbUrl: string | null }> = {
  '1': { height: null, textureUrl: PIXEL, thumbUrl: PIXEL },
  '2': { height: null, textureUrl: null, thumbUrl: PIXEL },
  '3': { height: 40, textureUrl: null, thumbUrl: null },
};

type Stats = {
  walls: number;
  floors: number;
  cabinets: number;
  tops: number;
  fixtures: number;
  devices: number;
  showers: number;
  textured: number;
  built: number;
  lastRebuilt: string[];
  frames: number;
  contexts: number;
  shown: boolean;
};
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraft3d?: { stats(): Stats };
  __ezdraftPlan: {
    stats(): { contexts: number; frames: number };
    handle: { getView(): { x: number; y: number; ppi: number }; setView(v: { x: number; y: number; ppi: number }): void };
  };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const stats3d = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d?.stats() ?? null);

async function openBenchmark(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'settings_system_status']);
  await signInAs(m.email);
  const made = await page.request.post('/api/benchmark/project', { headers: appOriginHeaders() });
  expect([200, 201]).toContain(made.status());
  const projectId = ((await made.json()) as { project: { id: string } }).project.id;
  await page.goto(`/projects/${projectId}`);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', { timeout: 30_000 });
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
  return projectId;
}

test.describe('EZD-1001a 3D scene core', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1001a-2 the editor route holds no 3D scene code; it loads on the first press of 3D', async ({
    page,
    browser,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const projectId = await openBenchmark(page, signInAs);
    const state = await page.context().storageState();
    const contents = await signedInJsContents(browser, state, `/projects/${projectId}`, 'editor');
    expect('error' in contents).toBe(false);
    const modules = Object.keys(
      (contents.details as { modules?: Record<string, number> }).modules ?? {},
    );
    expect(modules).toContain('app:editor/ProjectEditor.tsx');
    for (const file of SCENE_FILES) expect(modules).not.toContain(file);
    // Not loaded before 3D is pressed.
    expect(await stats3d(page)).toBeNull();
    await tab(page, '3D').click();
    await expect.poll(async () => (await stats3d(page))?.frames ?? 0).toBeGreaterThan(0);
    await page.goto('about:blank');
  });

  test('AC-EZD-1001a-1 3D opens in the plan\'s one renderer and a moved wall shows at once', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openBenchmark(page, signInAs);
    await expect(tab(page, '3D')).toBeVisible();

    // EZD-2009: the 1,000 ms timing is taken in e2e/perf-scene-3d-first-open.spec.ts (the perf project, one
    // worker). Here 3D is opened and its first frame waited for.
    await tab(page, '3D').click();
    await expect.poll(async () => (await stats3d(page))?.frames ?? 0).toBeGreaterThan(0);

    const first = (await stats3d(page))!;
    expect(first.walls).toBeGreaterThan(0);
    // 11 rule 4: drawn into the plan's one renderer.
    expect(first.contexts).toBe(1);
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
    await expect(tid(page, 'scene-3d-sync')).toHaveText('Model synced with plan');
    await expect(tid(page, 'scene-3d-empty')).toHaveCount(0);

    // AC-EZD-1001a-1 in the browser: one wall moved 12" east through the editor's store is rebuilt alone and a new
    // frame is drawn, in the same task as the edit (before any save could answer).
    const after = await page.evaluate((id) => {
      const w = window as unknown as Win;
      const wall = w.__ezdraftEditor.objects().find((o) => o.id === id)!;
      const g = wall.data.geometry as { start: { x: number; y: number }; end: { x: number; y: number } };
      const before = w.__ezdraft3d!.stats();
      const { id: _drop, ...value } = wall;
      void _drop;
      w.__ezdraftEditor.edit([
        {
          id,
          value: {
            ...value,
            data: {
              ...wall.data,
              geometry: {
                start: { x: g.start.x + 12, y: g.start.y },
                end: { x: g.end.x + 12, y: g.end.y },
              },
            },
          },
        },
      ]);
      const now = w.__ezdraft3d!.stats();
      return { rebuilt: now.lastRebuilt, built: now.built - before.built, frames: before.frames };
    }, WALL);
    expect(after.rebuilt).toEqual([WALL]);
    expect(after.built).toBe(1);
    await expect.poll(async () => (await stats3d(page))!.frames).toBeGreaterThan(after.frames);

    // Plan and back: the same scene and the same one WebGL context.
    await tab(page, 'Plan').click();
    await expect(tid(page, 'scene-3d-sync')).toHaveCount(0);
    await expect.poll(async () => (await stats3d(page))!.shown).toBe(false);
    // The plan is drawn again and the 3D scene is not: a pan draws plan frames and no 3D frame.
    const mark = await page.evaluate(() => {
      const w = window as unknown as Win;
      const v = w.__ezdraftPlan.handle.getView();
      const out = { plan: w.__ezdraftPlan.stats().frames, scene: w.__ezdraft3d!.stats().frames };
      w.__ezdraftPlan.handle.setView({ ...v, x: v.x + 24 });
      return out;
    });
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Win).__ezdraftPlan.stats().frames))
      .toBeGreaterThan(mark.plan);
    expect((await stats3d(page))!.frames).toBe(mark.scene);
    await tab(page, '3D').click();
    await expect.poll(async () => (await stats3d(page))!.shown).toBe(true);
    const again = (await stats3d(page))!;
    expect(again.contexts).toBe(1);
    expect(again.built).toBe(first.built + 1);
    await page.goto('about:blank');
  });
});

test.describe('EZD-1001c 3D cabinets, fixtures, devices and finishes', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1001c-1, -2, -3 the kitchen in 3D: a group per object, textures after the geometry, one wall rebuilt per move', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(m.email);

    // The catalog stub: each item's answer is held until the test lets it go, so "geometry first" can be seen.
    const asked: string[] = [];
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/catalog/c0000000-*', async (route) => {
      const n = CATALOG_ID.exec(new URL(route.request().url()).pathname)?.[1];
      asked.push(n ?? '?');
      await held;
      if (n === undefined) await route.fulfill({ status: 404, json: { error: 'not_found' } });
      else await route.fulfill({ status: 200, json: { item: KITCHEN_ITEMS[n] } });
    });

    await page.goto(`/projects/${ids.P1}`);
    await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', { timeout: 30_000 });
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });

    // The kitchen goes into the editor's store on the project's own floor, under ids of its own.
    const wallId = await page.evaluate((kitchen) => {
      const w = window as unknown as Win;
      const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
      const fresh = new Map(kitchen.objects.map((o) => [o.id, crypto.randomUUID()]));
      const kitchenFloor = kitchen.objects.find((o) => o.type === 'floor')!.id;
      if (floor !== undefined) fresh.set(kitchenFloor, floor.id);
      let text = JSON.stringify(kitchen.objects.filter((o) => floor === undefined || o.type !== 'floor'));
      for (const [from, to] of fresh) text = text.split(from).join(to);
      // The editor opens on the Existing view, which hides New objects: here the kitchen is existing work.
      text = text.split('"status":"new"').join('"status":"existing"');
      const objects = JSON.parse(text) as typeof kitchen.objects;
      w.__ezdraftEditor.edit(
        objects.map((o) => ({ id: o.id, value: { type: o.type, schemaVersion: o.schema_version, data: o.data } })),
      );
      // The east wall of the kitchen (…12), under its new id.
      return fresh.get('00000000-0000-4000-8000-000000000012')!;
    }, KITCHEN);

    await tab(page, '3D').click();
    await expect.poll(async () => (await stats3d(page))?.frames ?? 0).toBeGreaterThan(0);

    // AC-EZD-1001c-1: one group per cabinet, top, fixture, device and shower; the catalog is asked once per item and
    // nothing is textured while its answers are out.
    const first = (await stats3d(page))!;
    expect([first.cabinets, first.tops, first.fixtures, first.devices, first.showers]).toEqual([5, 1, 4, 4, 1]);
    expect(first.walls).toBe(7);
    await expect.poll(() => [...asked].sort()).toEqual(['1', '2', '3']);
    expect((await stats3d(page))!.textured).toBe(0);
    await expect(tid(page, 'scene-3d-sync')).toHaveText('Model synced with plan');

    // AC-EZD-1001c-2: the cabinet with a texture and the top with a thumbnail are textured; the rest stay generic.
    release();
    await expect.poll(async () => (await stats3d(page))!.textured).toBe(2);
    const textured = (await stats3d(page))!;
    expect([textured.cabinets, textured.tops, textured.fixtures, textured.devices, textured.showers]).toEqual([
      5, 1, 4, 4, 1,
    ]);
    expect(asked).toHaveLength(3);

    // AC-EZD-1001c-3: one wall moved 12" east through the store is rebuilt alone, in the same task as the edit
    // (before any save could answer), and a new frame is drawn.
    const after = await page.evaluate((id) => {
      const w = window as unknown as Win;
      const wall = w.__ezdraftEditor.objects().find((o) => o.id === id)!;
      const g = wall.data.geometry as { start: { x: number; y: number }; end: { x: number; y: number } };
      const before = w.__ezdraft3d!.stats();
      const { id: _drop, ...value } = wall;
      void _drop;
      w.__ezdraftEditor.edit([
        {
          id,
          value: {
            ...value,
            data: {
              ...wall.data,
              geometry: {
                start: { x: g.start.x + 12, y: g.start.y },
                end: { x: g.end.x + 12, y: g.end.y },
              },
            },
          },
        },
      ]);
      const now = w.__ezdraft3d!.stats();
      return { rebuilt: now.lastRebuilt, built: now.built - before.built, frames: before.frames };
    }, wallId);
    expect(after.rebuilt).toEqual([wallId]);
    expect(after.built).toBe(1);
    await expect.poll(async () => (await stats3d(page))!.frames).toBeGreaterThan(after.frames);
    await page.goto('about:blank');
  });
});
