// EZD-1015 (AC-EZD-1015-1 "Calling the test hook, or firing a WebGL context-lost event, shows the warning and switches
// to the lighter mode"; S07 States "Error: ... out of memory (iPad Safari limits); show message and a lighter display
// mode"; vault/build/assumptions/EZD-1015.md Settled "What 'lighter mode' is": "Generic materials (textures released),
// pixel ratio 1, Scan mesh off, X-ray and Lines kept; a control switches back; kept for the session"). The scene's
// lighter mode on the 3D test kitchen (packages/geometry/src/scene3d/fixtures/kitchen-3d.md) with a stub catalog
// (rule 5): c…01 has a texture, c…02 a thumbnail, c…03 a 40" height and no picture, so two objects wear a texture
// (scene-3d.objects.test.ts AC-EZD-1001c-2). The editor's memory guard is the real one (context-guard.ts).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import {
  BoxGeometry,
  Box3,
  Mesh,
  MeshBasicMaterial,
  type MeshLambertMaterial,
  type Object3D,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { createContextGuard } from './memory';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createScene3d, type Finish3d } from './scene';

const model = JSON.parse(
  readFileSync(
    path.join(process.cwd(), '..', 'packages', 'geometry', 'src', 'scene3d', 'fixtures', 'kitchen-3d.model.json'),
    'utf8',
  ),
) as { objects: { id: string; type: string; data: Record<string, unknown> }[] };

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const CAT1 = 'c0000000-0000-4000-8000-000000000001';
const CAT2 = 'c0000000-0000-4000-8000-000000000002';
const CAT3 = 'c0000000-0000-4000-8000-000000000003';
const B36 = uid(0x41);
const SB36 = uid(0x42);
const TOP = uid(0x61);
const RANGE = uid(0x72);

const kitchen = () =>
  new Map<string, ObjectValue>(
    model.objects.map((o) => [o.id, { type: o.type, schemaVersion: CURRENT_SCHEMA_VERSION, data: o.data }]),
  );
const materialOf = (o: Object3D | undefined) => (o!.children[0] as Mesh).material as MeshLambertMaterial;
const boxOf = (o: Object3D | undefined) => {
  const b = new Box3();
  for (const m of o!.children as Mesh[])
    b.union(new Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as never));
  return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((n) => Math.round(n * 1e6) / 1e6 + 0);
};
const settle = () => new Promise((r) => setTimeout(r, 0));

// The stub catalog, answering at once.
function stubCatalog() {
  const texture = { name: 'texture', width: 512, height: 512 };
  const thumb = { name: 'thumb', width: 256, height: 256 };
  const items: Record<string, Finish3d> = {
    [CAT1]: { image: texture, height: null },
    [CAT2]: { image: thumb, height: null },
    [CAT3]: { image: null, height: 40 },
  };
  const asked: string[] = [];
  const finishes = (id: string) => {
    asked.push(id);
    return Promise.resolve(items[id] ?? null);
  };
  return { finishes, asked, texture };
}

function underlay() {
  return new Mesh(new BoxGeometry(1000, 1000, 1000), new MeshBasicMaterial({ transparent: true, opacity: 0.35 }));
}

describe('EZD-1015 the 3D lighter mode', () => {
  it('a memory warning puts every object back in its generic material and releases the catalog textures', async () => {
    const catalog = stubCatalog();
    const guard = createContextGuard();
    const scene = createScene3d({
      store: createModelStore({ objects: kitchen() }),
      finishes: catalog.finishes,
      memory: guard,
    });
    // EZD-3072: selections show only with finishes on.
    scene.display.setFinishes(true);
    await settle();
    const worn = materialOf(scene.meshOf(B36));
    const texture = worn.map!;
    expect(texture.image).toBe(catalog.texture);
    expect(scene.stats().textured).toBe(2);
    expect(scene.lighter.on()).toBe(false);
    const generic = materialOf(scene.meshOf(SB36));
    const disposedTexture = vi.fn();
    const disposedMaterial = vi.fn();
    texture.addEventListener('dispose', disposedTexture);
    worn.addEventListener('dispose', disposedMaterial);
    const invalidate = vi.fn();
    const told = vi.fn();
    scene.setInvalidate(invalidate);
    scene.lighter.subscribe(told);

    guard.contextLost();

    expect(scene.lighter.on()).toBe(true);
    expect(scene.stats().lighter).toBe(true);
    expect(scene.stats().textured).toBe(0);
    expect(materialOf(scene.meshOf(B36))).toBe(generic);
    expect(materialOf(scene.meshOf(TOP)).map).toBeNull();
    expect(disposedTexture).toHaveBeenCalledTimes(1);
    expect(disposedMaterial).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalled();
    expect(told).toHaveBeenCalledTimes(1);
    // The catalog heights stay: the range is still 40" high (scene-3d.objects.test.ts).
    expect(boxOf(scene.meshOf(RANGE))).toEqual([105, 95, 0, 135, 120, 40]);
    scene.dispose();
  });

  it('a context loss takes the same path; Lines and X-ray, the section and the layers still work', async () => {
    const guard = createContextGuard();
    const scene = createScene3d({
      store: createModelStore({ objects: kitchen() }),
      finishes: stubCatalog().finishes,
      memory: guard,
    });
    await settle();
    guard.contextLost();
    expect(scene.lighter.on()).toBe(true);
    expect(scene.stats().textured).toBe(0);
    scene.display.set('lines');
    expect(scene.display.mode()).toBe('lines');
    scene.display.set('xray');
    expect(scene.display.mode()).toBe('xray');
    expect(materialOf(scene.meshOf(B36)).opacity).toBeCloseTo(0.3, 9);
    scene.layers.set('base_cabinets', { visible: false });
    expect(scene.meshOf(B36)!.visible).toBe(false);
    // The restore keeps the lighter mode (kept for the session).
    guard.contextRestored();
    expect(scene.lighter.on()).toBe(true);
    scene.dispose();
  });

  it('a texture that arrives while lighter is not made, and its height still counts', async () => {
    const catalog = stubCatalog();
    const guard = createContextGuard();
    guard.contextLost();
    const scene = createScene3d({
      store: createModelStore({ objects: kitchen() }),
      finishes: catalog.finishes,
      memory: guard,
    });
    // A scene made after the warning starts lighter.
    expect(scene.lighter.on()).toBe(true);
    await settle();
    expect([...catalog.asked].sort()).toEqual([CAT1, CAT2, CAT3]);
    expect(scene.stats().textured).toBe(0);
    expect(materialOf(scene.meshOf(B36)).map).toBeNull();
    expect(boxOf(scene.meshOf(RANGE))).toEqual([105, 95, 0, 135, 120, 40]);
    scene.dispose();
  });

  it('Full detail switches back: the session leaves the lighter mode and the textures are asked for again', async () => {
    const catalog = stubCatalog();
    const guard = createContextGuard();
    const scene = createScene3d({
      store: createModelStore({ objects: kitchen() }),
      finishes: catalog.finishes,
      memory: guard,
    });
    // EZD-3072: selections show only with finishes on.
    scene.display.setFinishes(true);
    await settle();
    guard.contextLost();
    expect(catalog.asked).toHaveLength(3);
    scene.lighter.set(false);
    expect(guard.lighter()).toBe(false);
    expect(scene.lighter.on()).toBe(false);
    await settle();
    // The two items with a picture are asked for again; the one without is not.
    expect(catalog.asked.slice(3).sort()).toEqual([CAT1, CAT2]);
    expect(scene.stats().textured).toBe(2);
    expect(materialOf(scene.meshOf(B36)).map?.image).toBe(catalog.texture);
    scene.dispose();
  });

  it('the scan mesh is released and its row turned off, and stays off while lighter', async () => {
    const mesh = underlay();
    const scan = vi.fn(() => Promise.resolve(mesh as Object3D));
    const guard = createContextGuard();
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }), scan, memory: guard });
    scene.layers.set('scan', { visible: true });
    await settle();
    expect(mesh.parent).toBe(scene.object);
    expect(scene.stats().scanLoaded).toBe(true);
    const disposed = vi.fn();
    mesh.geometry.addEventListener('dispose', disposed);

    guard.contextLost();

    expect(mesh.parent).toBeNull();
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(scene.stats().scanLoaded).toBe(false);
    expect(scene.layers.list().at(-1)).toEqual({ id: 'scan', visible: false, opacity: 1 });
    scene.layers.set('scan', { visible: true });
    expect(scene.layers.list().at(-1)!.visible).toBe(false);
    expect(scan).toHaveBeenCalledTimes(1);
    // After Full detail the row can be turned on again, and the scan is read again.
    scene.lighter.set(false);
    scene.layers.set('scan', { visible: true });
    expect(scan).toHaveBeenCalledTimes(2);
    scene.dispose();
  });

  it('the dev hook: lowMemory takes the guard\'s context-loss path, and memory reads the state', () => {
    const guard = createContextGuard();
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }), memory: guard });
    const hook = scene.devHook();
    // No frame drawn yet: no pixel ratio.
    expect(hook.memory()).toEqual({ lighter: false, pixelRatio: 0, contextLost: false });
    hook.lowMemory();
    expect([guard.lost(), guard.lighter()]).toEqual([true, true]);
    expect(hook.memory()).toEqual({ lighter: true, pixelRatio: 0, contextLost: true });
    guard.contextRestored();
    expect(hook.memory()).toEqual({ lighter: true, pixelRatio: 0, contextLost: false });
    scene.dispose();
  });

  it('pixel ratio 1 while lighter and shown; the renderer gets its own ratio back when the scene is not shown or at Full detail', async () => {
    const guard = createContextGuard();
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }), memory: guard });
    // The shared renderer, as far as the scene uses it: a device ratio of 2.
    const gl = {
      ratio: 2,
      getPixelRatio() {
        return this.ratio;
      },
      setPixelRatio(r: number) {
        this.ratio = r;
      },
    };
    const probe = scene.object.children.find((c) => (c as Mesh).isMesh && !c.frustumCulled)!;
    const frame = async () => {
      (probe.onAfterRender as unknown as (r: unknown) => void)(gl);
      await settle();
    };
    const invalidate = vi.fn();
    scene.setInvalidate(invalidate);
    await frame();
    expect(gl.ratio).toBe(2);

    guard.contextLost();
    expect(gl.ratio).toBe(1);
    expect(invalidate).toHaveBeenCalled();
    // A resize: the renderer sets its own ratio, then tells the scene the size (render-root.ts applySize).
    gl.ratio = 2;
    scene.setSize({ width: 800, height: 600 });
    expect(gl.ratio).toBe(1);
    // Plan is shown: the renderer's own ratio; 3D again: 1.
    scene.setInvalidate(null);
    expect(gl.ratio).toBe(2);
    scene.setInvalidate(invalidate);
    expect(gl.ratio).toBe(1);
    expect(scene.devHook().memory().pixelRatio).toBe(1);
    // Full detail.
    scene.lighter.set(false);
    expect(gl.ratio).toBe(2);
    scene.dispose();
  });

  it('a scene that starts lighter learns its renderer at its first frame and asks for the next at ratio 1', async () => {
    const guard = createContextGuard();
    guard.contextLost();
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }), memory: guard });
    const gl = { ratio: 2, getPixelRatio: () => gl.ratio, setPixelRatio: (r: number) => void (gl.ratio = r) };
    const probe = scene.object.children.find((c) => (c as Mesh).isMesh && !c.frustumCulled)!;
    const invalidate = vi.fn();
    scene.setInvalidate(invalidate);
    expect(gl.ratio).toBe(2);
    (probe.onAfterRender as unknown as (r: unknown) => void)(gl);
    await settle();
    expect(gl.ratio).toBe(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
    scene.dispose();
  });

  it('without the editor guard the scene keeps its own lighter mode', () => {
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }) });
    scene.lighter.set(true);
    expect(scene.lighter.on()).toBe(true);
    scene.lighter.set(false);
    scene.dispose();
  });
});
