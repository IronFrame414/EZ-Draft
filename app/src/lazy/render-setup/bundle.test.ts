// EZD-3137 AC-EZD-3137-1 (2.5D build spec "Flow of one render" step 2: "the model exported as glTF, a materials file
// (each slot's selection, image and real size)"; vault/build/assumptions/EZD-3137.md). The bundle of the sample kitchen
// (packages/geometry/src/fixtures/sample-kitchen.ts). Expected values are worked by hand:
// - Its materials file has 84 entries (EZD-3133's count: 5 room slots, 16 boxes x 4 slots, 3 counter runs, 4 light
//   bodies, 8 wall face zones). Room trim (base, casing, crown) and cabinet hardware have no shape in the model, so the
//   bundle has 84 - 3 - 16 = 65 surfaces: the floor and ceiling, 16 x 3 box surfaces (box, fronts, end panels), 3
//   counter runs, 4 light bodies and 8 zones.
// - The north wall runs (0, 169.5) to (145.5, 169.5) with its thickness outside (its left), so its right face is the
//   room's inside face: one zone 145.5" along the wall, 145.5 x 0.0254 = 3.6957 m along glTF X.
// - The demo wall (the south wall's west 90") is in neither file.
import {
  parseModelDocument,
  withMaterialSlot,
  type StoredObject,
  type WallData,
} from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { Objects } from '../../editor/model/patches';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MaterialSelection, SelectionInput } from '../../lib/selections/kinds';
import { materialsFileKey, type MaterialsFile } from '../../lib/selections/materials-file';
import { installFileReader } from '../exporters/model-export.fixture';
import { createFakeTus } from '../../../test-utils/storage/fake-tus';
import { createValueStore } from '../../editor/shared/value-store';
import { chooseAngle, INITIAL_SETUP, type Angle, type RenderSetupState } from './angle';
import { buildRenderBundle, readProjectSelections, renderBundleFor } from './bundle';
import { createGenerate, type BundleSource } from './generate';
import type { SetupData } from './setup-data';

installFileReader();

// The Khronos validator (as glb.test.ts); it ships no types.
const validator = createRequire(import.meta.url)('gltf-validator') as {
  validateBytes(data: Uint8Array): Promise<{ issues: { numErrors: number } }>;
};

const PROJECT = '99999999-9999-4999-8999-999999999999';
const COLOR_ID = '11111111-1111-4111-8111-111111111111';
const IMAGE_ID = '22222222-2222-4222-8222-222222222222';

function row(id: string, input: SelectionInput): MaterialSelection {
  return {
    ...input,
    id,
    projectId: PROJECT,
    sourceSelectionId: null,
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  } as MaterialSelection;
}

const COLOR = row(COLOR_ID, {
  kind: 'color',
  name: 'Navy fronts',
  data: { brand: 'Sherwin-Williams', code: 'SW 6244', hex: '#2F3D4C', sheen: 'satin' },
});
const IMAGE = row(IMAGE_ID, {
  kind: 'product_image',
  name: 'Floor tile photo',
  data: {
    imagePath: 'company/floor.jpg',
    width: 24,
    height: 24,
    productName: 'Porcelain 24x24',
    link: 'https://supplier.example/item/42',
  },
});

type GltfJson = {
  meshes: { name?: string; primitives: { attributes: { POSITION: number } }[] }[];
  nodes: { name?: string; mesh?: number }[];
  accessors: { min?: number[]; max?: number[] }[];
  images?: unknown[];
  textures?: unknown[];
  buffers: { uri?: string }[];
};

function glbJson(glb: Uint8Array): GltfJson {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  expect(view.getUint32(0, true)).toBe(0x46546c67); // 'glTF'
  expect(view.getUint32(4, true)).toBe(2);
  const length = view.getUint32(12, true);
  expect(view.getUint32(16, true)).toBe(0x4e4f534a); // 'JSON'
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as GltfJson;
}

function kitchen() {
  const stored: StoredObject[] = sampleKitchenModel();
  const box = stored.find((o) => o.type === 'cabinet_box')!;
  const room = stored.find((o) => o.type === 'room')!;
  box.data = withMaterialSlot(box.data as { attributes: object }, 'fronts', COLOR_ID);
  room.data = withMaterialSlot(room.data as { attributes: object }, 'floor', IMAGE_ID);
  const parsed = parseModelDocument({ objects: stored });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  const objects: Objects = new Map<string, ObjectValue>(
    parsed.document.objects.map((o) => [
      o.id,
      {
        type: o.type,
        schemaVersion: stored.find((s) => s.id === o.id)!.schema_version,
        data: o.data as unknown as Record<string, unknown>,
      },
    ]),
  );
  const walls = parsed.document.objects.filter((o) => o.type === 'wall');
  const north = walls.find((w) => {
    const g = (w.data as WallData).geometry;
    return g.start.x === 0 && g.start.y === 169.5 && g.end.x === 145.5 && g.end.y === 169.5;
  })!;
  const demo = walls.find((w) => (w.data as WallData).status === 'demo')!;
  return { objects, boxId: box.id, roomId: room.id, northId: north.id, demoId: demo.id };
}

// EZD-3138: the press's camera and size (scene.json; its own tests are lib/renders/scene.test.ts).
const SCENE_ASK = {
  camera: { position: [0, 0, 60] as const, target: [100, 100, 48] as const, fov: 50 },
  output: { width: 1920, height: 1440 },
};

describe('EZD-3137 AC-EZD-3137-1 the bundle of the sample kitchen', async () => {
  const k = kitchen();
  const bundle = await buildRenderBundle(k.objects, [COLOR, IMAGE], SCENE_ASK);
  const json = glbJson(bundle.gltf);
  const file = JSON.parse(new TextDecoder().decode(bundle.materials)) as MaterialsFile;
  const keys = file.entries.map(materialsFileKey);
  const meshNames = json.meshes.map((m) => m.name);

  // EZD-3138: the third file. The sample kitchen's four recessed lights hang at its 96" ceiling (2.4384 m).
  it('scene.json holds the four recessed lights at the ceiling, the camera in metres and the size asked for', () => {
    const scene = JSON.parse(new TextDecoder().decode(bundle.scene)) as typeof bundle.sceneFile;
    expect(scene).toEqual(bundle.sceneFile);
    expect(scene.lights.map((l) => l.type)).toEqual(Array(4).fill('recessed_light'));
    for (const l of scene.lights) expect(l.position[1]).toBeCloseTo(2.4384, 9);
    expect(scene.camera.position[1]).toBeCloseTo(60 * 0.0254, 9);
    expect(scene.output).toEqual({ width: 1920, height: 1440 });
  });

  it('the glTF mesh names are exactly the keys of its materials file, one mesh per surface', () => {
    expect(keys).toHaveLength(65);
    expect(new Set(keys).size).toBe(65);
    expect(json.meshes).toHaveLength(65);
    expect([...meshNames].sort()).toEqual([...keys].sort());
    // Each mesh is drawn by one node of the same name.
    const nodeNames = json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name);
    expect([...nodeNames].sort()).toEqual([...keys].sort());
    expect(bundle.file).toEqual(file);
  });

  it('the surfaces are the floor and ceiling, 3 per box, 3 counter runs, 4 light bodies and 8 zones', () => {
    const roomSlots = file.entries.filter((e) => e.objectId === k.roomId).map((e) => e.slot);
    expect(roomSlots.sort()).toEqual(['ceiling', 'floor']);
    const boxSlots = file.entries.filter((e) => ['box', 'fronts', 'end_panels'].includes(e.slot));
    expect(boxSlots).toHaveLength(48);
    expect(file.entries.filter((e) => e.slot === 'counter')).toHaveLength(3);
    expect(file.entries.filter((e) => e.slot === 'body')).toHaveLength(4);
    expect(file.entries.filter((e) => e.zone !== null)).toHaveLength(8);
    expect(file.entries.some((e) => e.slot === 'hardware' || e.slot.startsWith('trim_'))).toBe(false);
  });

  it('the glTF passes the Khronos validator with no errors', async () => {
    const report = await validator.validateBytes(bundle.gltf);
    expect(report.issues.numErrors).toBe(0);
  });

  it('has no demo object', () => {
    expect(file.entries.some((e) => e.objectId.toLowerCase() === k.demoId.toLowerCase())).toBe(false);
    expect(meshNames.some((n) => n!.toLowerCase().includes(k.demoId.toLowerCase()))).toBe(false);
  });

  it('a wall 145 1/2 in. long measures 3.6957 m (145.5 x 0.0254) along glTF X', () => {
    const key = materialsFileKey({ objectId: k.northId, slot: 'faces.right', partId: null });
    const at = meshNames.indexOf(key);
    expect(at).toBeGreaterThanOrEqual(0);
    const a = json.accessors[json.meshes[at]!.primitives[0]!.attributes.POSITION]!;
    expect(a.max![0]! - a.min![0]!).toBeCloseTo(3.6957, 4);
    // Up Y: the wall's 96" height is 2.4384 m.
    expect(a.max![1]! - a.min![1]!).toBeCloseTo(2.4384, 4);
  });

  it('images stay storage paths in the materials file and none is embedded in the glTF', () => {
    const floor = file.entries.find((e) => e.objectId === k.roomId && e.slot === 'floor')!;
    expect(floor.material).toEqual({ type: 'image', imagePath: 'company/floor.jpg', width: 24, height: 24 });
    expect(json.images).toBeUndefined();
    expect(json.textures).toBeUndefined();
    expect(json.buffers.every((b) => b.uri === undefined)).toBe(true);
    const fronts = file.entries.find((e) => e.objectId === k.boxId && e.slot === 'fronts')!;
    expect(fronts.material).toEqual({ type: 'color', hex: '#2F3D4C', sheen: 'satin' });
  });
});

describe('EZD-3137 the press reads the project selections first', () => {
  it('reads the project selections route and refuses to build without them', async () => {
    const ok = vi.fn(async () => Response.json({ selections: [COLOR] }));
    expect(await readProjectSelections(PROJECT, ok)).toEqual([COLOR]);
    expect(ok).toHaveBeenCalledWith(`/api/projects/${PROJECT}/material-selections`, expect.anything());
    await expect(readProjectSelections(PROJECT, async () => new Response(null, { status: 500 }))).rejects.toThrow();
    await expect(renderBundleFor(PROJECT, new Map(), SCENE_ASK, async () => new Response(null, { status: 403 }))).rejects.toThrow();
  });
});

// EZD-3137 AC-EZD-3137-2 (browser side) and AC-EZD-3137-4: the Render press with a bundle source.
describe('EZD-3137 the Render press of a bundle render', () => {
  const VIEW_ID = '11111111-1111-4111-8111-111111111111';
  const GLB_BYTES = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 1, 2, 3]);
  const MAT_BYTES = new TextEncoder().encode('{"version":1,"entries":[]}');
  const SCENE_BYTES = new TextEncoder().encode('{"version":1,"lights":[]}');

  async function press(angle: Angle, bundle: BundleSource | null) {
    const order: string[] = [];
    const calls: Record<string, unknown>[] = [];
    const gltfTus = createFakeTus();
    const materialsTus = createFakeTus();
    const sceneTus = createFakeTus();
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://storage.test/gltf')) {
        order.push('upload:gltf');
        return gltfTus.fetchImpl(input, init);
      }
      if (url.startsWith('https://storage.test/materials')) {
        order.push('upload:materials');
        return materialsTus.fetchImpl(input, init);
      }
      if (url.startsWith('https://storage.test/scene')) {
        order.push('upload:scene');
        return sceneTus.fetchImpl(input, init);
      }
      if (init?.method === undefined || init.method === 'GET')
        return Response.json({ tiers: [{ tier: 'standard', hasModel: true, outputSize: '2k', costUsd: 0.06 }] });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push(body);
      order.push(String(body.step));
      if (body.step === 'start')
        return Response.json(
          {
            renders: [
              {
                id: 'r-1',
                renderNo: 1,
                ...(body.bundle === true
                  ? {
                      bundleUpload: {
                        gltf: { bucket: 'renders', path: 't/p/r-1/bundle/model.glb', token: 'a', url: 'https://storage.test/gltf' },
                        materials: {
                          bucket: 'renders',
                          path: 't/p/r-1/bundle/materials.json',
                          token: 'b',
                          url: 'https://storage.test/materials',
                        },
                        scene: {
                          bucket: 'renders',
                          path: 't/p/r-1/bundle/scene.json',
                          token: 'c',
                          url: 'https://storage.test/scene',
                        },
                      },
                    }
                  : {}),
              },
            ],
          },
          { status: 201 },
        );
      return Response.json({ renders: [{ id: 'r-1', jobId: 'job-1' }] }, { status: 202 });
    }) as typeof fetch;
    const data = {
      get: () => ({
        views: { status: 'ready', list: [{ id: VIEW_ID, name: 'Kitchen', thumbUrl: null }] },
        photos: { status: 'ready', list: [], canUpload: true },
        upload: { status: 'idle' },
      }),
      subscribe: () => () => {},
      loadViews: async () => {},
      loadPhotos: async () => {},
      upload: async () => {},
      refreshPhoto: async () => {},
    } as unknown as SetupData;
    const g = createGenerate({
      projectId: 'p1',
      setup: createValueStore<RenderSetupState>(chooseAngle(INITIAL_SETUP, angle)),
      data,
      fetchImpl,
      retryDelaysMs: [],
    });
    g.setBundle(bundle);
    await g.loadTiers();
    await g.run();
    return { g, order, calls, gltfTus, materialsTus, sceneTus };
  }

  it('builds the bundle once, uploads both files to the render folder, then queues it as a bundle render', async () => {
    const source = vi.fn(async () => ({ gltf: GLB_BYTES, materials: MAT_BYTES, scene: SCENE_BYTES }));
    const r = await press({ kind: 'view', cameraViewId: VIEW_ID, name: 'Kitchen' }, source);
    expect(r.g.get().result).toEqual({ status: 'queued', renderNos: [1] });
    expect(source).toHaveBeenCalledTimes(1);
    expect(r.calls[0]).toMatchObject({ step: 'start', bundle: true, cameraViewId: VIEW_ID });
    expect(r.calls[1]).toMatchObject({ step: 'queue', renderIds: ['r-1'], bundle: true });
    expect(r.gltfTus.stored()).toEqual(GLB_BYTES);
    expect(r.materialsTus.stored()).toEqual(MAT_BYTES);
    expect(r.sceneTus.stored()).toEqual(SCENE_BYTES);
    // Both files are up before the queue step is sent.
    const queueAt = r.order.indexOf('queue');
    expect(r.order.lastIndexOf('upload:gltf')).toBeLessThan(queueAt);
    expect(r.order.lastIndexOf('upload:materials')).toBeLessThan(queueAt);
    expect(r.order.lastIndexOf('upload:scene')).toBeLessThan(queueAt);
  });

  it('a bundle that cannot be built fails the press before anything is started', async () => {
    const r = await press({ kind: 'view', cameraViewId: VIEW_ID, name: 'Kitchen' }, async () => {
      throw new Error('render_bundle.selections_500');
    });
    expect(r.g.get().result).toEqual({ status: 'failed' });
    expect(r.calls).toEqual([]);
  });

  it('a site photo press and a press with no bundle source are not bundle renders', async () => {
    const source = vi.fn(async () => ({ gltf: GLB_BYTES, materials: MAT_BYTES, scene: SCENE_BYTES }));
    const photo = await press(
      {
        kind: 'photo',
        sitePhotoId: '22222222-2222-4222-8222-222222222222',
        name: 'IMG.HEIC',
        displayUrl: 'https://media.test/p1.jpg',
        createdAt: '2026-10-02T15:00:00Z',
      },
      source,
    );
    expect(source).not.toHaveBeenCalled();
    expect(photo.calls[0]!.bundle).toBeUndefined();
    const none = await press({ kind: 'view', cameraViewId: VIEW_ID, name: 'Kitchen' }, null);
    expect(none.calls[0]!.bundle).toBeUndefined();
    expect(none.calls[1]!.bundle).toBeUndefined();
  });
});

// AC-EZD-3137-4: the exporter and the bundle code are reached only by import() at the press, so neither the editor's
// nor the Render view's first load takes them (their budgets are the gate's page-size check, EZD-2000, unchanged).
describe('EZD-3137 AC-EZD-3137-4 the bundle code loads only when Render is pressed', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = (f: string) => readFileSync(path.join(here, f), 'utf8');
  const staticImports = (text: string) =>
    [...text.matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gms)].map((m) => m[1]!);

  it('the Render view chunk imports no bundle, exporter or 3D scene code statically', () => {
    for (const f of ['index.ts', 'RenderPart.tsx', 'generate.ts']) {
      const imports = staticImports(src(f));
      for (const banned of ['./bundle', './bundle-gltf', '../exporters', '../scene-3d/scene', 'three'])
        expect(imports.filter((i) => i === banned || i.startsWith(`${banned}/`)), `${f} ${banned}`).toEqual([]);
      expect(imports.some((i) => i.includes('GLTFExporter')), f).toBe(false);
    }
    // RenderPart loads the bundle builder inside the press's source only.
    expect(src('RenderPart.tsx')).toMatch(/setBundle\(async \(quality\) => \{\n[^\n]*\n[^\n]*\n\s*const \{ renderBundleFor \} = await import\('\.\/bundle'\);/);
  });

  it('bundle.ts reaches the glTF writer, and it the scene and exporter, only by import()', () => {
    expect(staticImports(src('bundle.ts')).filter((i) => i.startsWith('./') || i.startsWith('../lazy'))).toEqual([]);
    expect(src('bundle.ts')).toContain("import('./bundle-gltf')");
    const gltf = staticImports(src('bundle-gltf.ts'));
    for (const banned of ['../scene-3d/scene', '../exporters/model-export', '../scene-3d/selection-materials'])
      expect(gltf).not.toContain(banned);
    expect(gltf.some((i) => i.includes('GLTFExporter'))).toBe(false);
  });
});
