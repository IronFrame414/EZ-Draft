// EZD-1014 (AC-EZD-1014-1 "The GLB passes glTF validation and loads in a model-viewer test page"; AC-EZD-1014-2 "the
// USDZ file is written and is a valid archive"; vault/build/assumptions/EZD-1014.md Settled "AC-EZD-1014-1 tools": the
// e2e waits for model-viewer's load event, its Draco decoder the local copy, never the online default; "Units, axes":
// metres; "model.exported payload and download": the menu offers both files as signed downloads). Desktop, untagged.
// The validator half of AC-1 and the archive checks of AC-2 are unit tests (lazy/exporters/glb.test.ts, usdz.test.ts).
// Worked by hand: one default wall 120" long, 96" high, 4.5" thick is 3.048 x 2.4384 x 0.1143 m.
// The GLB holds what the editor has: a wall drawn and not yet saved is in it, since the export drains the outbox first.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { IfcAPI, IFCWALL } from 'web-ifc';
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

const id = (page: Page, testId: string) => page.getByTestId(testId);

type EditorHook = {
  __ezdraftEditor: {
    objects(): { id: string; type: string }[];
    edit(changes: { id: string; value: unknown }[]): void;
  };
};

// One New wall 120" along plan x on the open floor, through the editor's test hook (as phase-view.spec.ts does).
async function seedWall(page: Page): Promise<void> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as EditorHook).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level, thicknessSide: 'left', status: 'new' });
  if (!made.ok) throw new Error('wall data');
  const change = { id: crypto.randomUUID(), value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } };
  await page.evaluate((c) => (window as unknown as EditorHook).__ezdraftEditor.edit([c]), change);
}

// The X extent of every POSITION accessor in a GLB's JSON chunk, in metres.
function xExtent(glb: Buffer): [number, number] {
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as {
    meshes?: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[] }[];
  };
  const xs = (json.meshes ?? []).flatMap((m) =>
    m.primitives.map((p) => json.accessors[p.attributes.POSITION]!).flatMap((a) => [a.min[0]!, a.max[0]!]),
  );
  return [Math.min(...xs), Math.max(...xs)];
}

test.describe('EZD-1014 GLB and USDZ export', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-1014 AC-1 the exported GLB loads in model-viewer at true size, with the local Draco decoder', async ({
    page,
    baseURL,
    signInAs,
  }) => {
    // Signed in, as for a real export (the /dev pages are behind the request gate).
    const tenant = await createTenant();
    const user = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'export'] as never);
    await signInAs(user.email);
    const requested: string[] = [];
    page.on('request', (r) => requested.push(r.url()));
    await page.goto('/dev/model-viewer');
    const probe = id(page, 'model-viewer-probe');
    await expect(probe).toHaveAttribute('data-state', 'loaded', { timeout: 60000 });
    // Draco stores positions quantised (14 bits over the model's box), so the decoded size is true to the millimetre.
    const size = ((await probe.getAttribute('data-size')) ?? '').split(' ').map(Number);
    expect(size).toHaveLength(3);
    expect(size[0]).toBeCloseTo(3.048, 3);
    expect(size[1]).toBeCloseTo(2.4384, 3);
    expect(size[2]).toBeCloseTo(0.1143, 3);
    const origin = new URL(baseURL!).origin;
    expect(requested.filter((u) => !u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([]);
    expect(requested).toContain(`${origin}/draco/draco_encoder.wasm`);
    expect(requested).toContain(`${origin}/draco/draco_wasm_wrapper.js`);
    expect(requested).toContain(`${origin}/draco/draco_decoder.wasm`);
  });

  test('EZD-1014 AC-2 the Export menu writes both files and offers them as downloads', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model', 'export'] as never);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await seedWall(page);

    await id(page, 'header-export').click();
    await page.getByRole('menuitem', { name: '3D model (GLB, USDZ)' }).click();
    const list = id(page, 'export-files');
    await expect(list).toBeVisible({ timeout: 60000 });
    await expect(list).toContainText('2 files');
    const links = list.getByTestId('export-file');
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toHaveAttribute('download', /\.glb$/);
    await expect(links.nth(1)).toHaveAttribute('download', /\.usdz$/);

    const glb = await page.request.get((await links.nth(0).getAttribute('href'))!);
    expect(glb.ok()).toBe(true);
    const glbBytes = await glb.body();
    expect(glbBytes.subarray(0, 4).toString('latin1')).toBe('glTF');
    expect(glbBytes.toString('latin1')).toContain('KHR_draco_mesh_compression');
    // The 120" wall: 0 to 3.048 m along X.
    const [x0, x1] = xExtent(glbBytes);
    expect(x0).toBeCloseTo(0, 4);
    expect(x1).toBeCloseTo(3.048, 4);
    const usdz = await page.request.get((await links.nth(1).getAttribute('href'))!);
    expect(usdz.ok()).toBe(true);
    const usdzBytes = await usdz.body();
    // A zip whose first entry is the .usda (local file header 'PK\x03\x04'; its name at byte 30).
    expect(usdzBytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    expect(usdzBytes.subarray(30, 30 + usdzBytes.readUInt16LE(26)).toString('latin1')).toMatch(/\.usd[ac]$/);
  });

  // EZD-1021 (AC-EZD-1021-1; vault/build/assumptions/EZD-1021.md Settled "parsed with web-ifc"; "a 120" wall is 3048
  // mm"): the Export menu's IFC entry downloads a file web-ifc opens, with the wall just drawn at its true length.
  test('EZD-1021 AC-1 the Export menu downloads an IFC file that opens with the model\'s wall', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model', 'export'] as never);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    const wallsBefore = await page.evaluate(
      () => (window as unknown as EditorHook).__ezdraftEditor.objects().filter((o) => o.type === 'wall').length,
    );
    await seedWall(page);

    await id(page, 'header-export').click();
    const downloading = page.waitForEvent('download', { timeout: 60000 });
    await page.getByRole('menuitem', { name: 'BIM model (IFC)' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('Model.ifc');
    const bytes = readFileSync(await download.path());
    expect(bytes.subarray(0, 13).toString('latin1')).toBe('ISO-10303-21;');

    const api = new IfcAPI();
    await api.Init();
    const model = api.OpenModel(new Uint8Array(bytes));
    expect(api.GetModelSchema(model)).toBe('IFC4');
    const walls = api.GetLineIDsWithType(model, IFCWALL);
    // The seeded wall, and any wall the project already had that is not Demo.
    expect(walls.size()).toBeGreaterThanOrEqual(1);
    expect(walls.size()).toBeLessThanOrEqual(wallsBefore + 1);
    // The new wall's profile: 120" = 3048 mm along its own x.
    expect(bytes.toString('latin1')).toContain('IFCCARTESIANPOINT((3048.,0.))');
    api.CloseModel(model);
  });
});
