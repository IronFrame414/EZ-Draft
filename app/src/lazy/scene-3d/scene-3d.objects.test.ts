// EZD-1001c (AC-EZD-1001c-1 "The fixture kitchen yields one mesh group per cabinet, top, fixture and device id";
// AC-EZD-1001c-2 "an object with a catalog finish uses its texture and one without uses the generic material";
// AC-EZD-1001c-3 "moving one wall rebuilds only that wall's meshes and shows in 3D without a save"; S07 States
// "Loading: progressive load; geometry first, textures after"; vault/build/assumptions/EZD-1001c.md Settled rows).
// The model is the 3D test kitchen (packages/geometry/src/scene3d/fixtures/kitchen-3d.md). Expected boxes are worked
// by hand from it and the S04 board's heights (34 1/2" boxes, 1 1/2" top, 18" gap). The catalog is a stub (rule 5):
// c…01 has a texture, c…02 a thumbnail, c…03 a 40" height and no picture. The store has no save hook.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CURRENT_SCHEMA_VERSION, type Point } from '@ezdraft/geometry';
import { Box3, Group, type Mesh, type MeshLambertMaterial, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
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
const EAST_WALL = uid(0x12);
const HOST_WALL = uid(0x13);
const B36 = uid(0x41);
const SB36 = uid(0x42);
const TALL = uid(0x43);
const UPPER_1 = uid(0x44);
const UPPER_2 = uid(0x45);
const RUN = uid(0x51);
const TOP = uid(0x61);
const SINK = uid(0x71);
const RANGE = uid(0x72);
const FRIDGE = uid(0x73);
const DISHWASHER = uid(0x74);
const DEVICES = [uid(0x81), uid(0x82), uid(0x83), uid(0x84)];
const LIGHT = uid(0x84);
// EZD-3014b: the receptacle at 42" is hosted on the north wall (HOST_WALL).
const RECEPTACLE_ON_HOST = uid(0x81);
const SHOWER = uid(0x91);
const CABINETS = [B36, SB36, TALL, UPPER_1, UPPER_2];
const FIXTURES = [SINK, RANGE, FRIDGE, DISHWASHER];
const OBJECT_IDS = [...CABINETS, TOP, ...FIXTURES, ...DEVICES, SHOWER];

const kitchen = () =>
  new Map<string, ObjectValue>(
    model.objects.map((o) => [o.id, { type: o.type, schemaVersion: CURRENT_SCHEMA_VERSION, data: o.data }]),
  );

const groupsOf = (o: Object3D) => o.children.filter((c): c is Group => c instanceof Group);
const meshesOf = (o: Object3D | undefined) => (o?.children ?? []) as Mesh[];
const materialOf = (o: Object3D | undefined) => meshesOf(o)[0]!.material as MeshLambertMaterial;
const boxOf = (o: Object3D | undefined) => {
  const b = new Box3();
  for (const m of meshesOf(o)) b.union(new Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as never));
  return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((n) => Math.round(n * 1e6) / 1e6 + 0);
};

// The stub catalog: each answer is held until the test lets it go, so "geometry first" can be seen.
function stubCatalog() {
  const texture = { name: 'texture', width: 512, height: 512 };
  const thumb = { name: 'thumb', width: 256, height: 256 };
  const items: Record<string, Finish3d> = {
    [CAT1]: { image: texture, height: null },
    [CAT2]: { image: thumb, height: null },
    [CAT3]: { image: null, height: 40 },
  };
  const asked: string[] = [];
  const waiting: (() => void)[] = [];
  const finishes = (id: string) => {
    asked.push(id);
    return new Promise<Finish3d | null>((resolve) => waiting.push(() => resolve(items[id] ?? null)));
  };
  const arrive = async () => {
    for (const go of waiting.splice(0)) go();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { finishes, asked, arrive, texture, thumb };
}

describe('EZD-1001c 3D cabinets, tops, fixtures and devices', () => {
  it('AC-EZD-1001c-1: the kitchen yields one group per cabinet, top, fixture, device and shower id', () => {
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }) });
    const groups = groupsOf(scene.object);
    expect(groups.map((g) => g.name).sort()).toEqual([...OBJECT_IDS].sort());
    for (const id of OBJECT_IDS) {
      expect(scene.meshOf(id)).toBeInstanceOf(Group);
      expect(scene.meshOf(id)!.name).toBe(id);
      expect(meshesOf(scene.meshOf(id)).length).toBeGreaterThan(0);
    }
    // The run places its members and has no group of its own.
    expect(scene.meshOf(RUN)).toBeUndefined();
    const s = scene.stats();
    expect([s.cabinets, s.tops, s.fixtures, s.devices, s.showers]).toEqual([5, 1, 4, 4, 1]);
    expect(s.textured).toBe(0);
    scene.dispose();
    expect(groupsOf(scene.object)).toEqual([]);
  });

  it('the groups stand where the model puts them', () => {
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }) });
    expect(boxOf(scene.meshOf(B36))).toEqual([0, 96, 0, 36, 120, 34.5]);
    expect(boxOf(scene.meshOf(TALL))).toEqual([72, 96, 0, 96, 120, 84]);
    expect(boxOf(scene.meshOf(UPPER_2))).toEqual([36, 108, 54, 72, 120, 84]);
    expect(boxOf(scene.meshOf(TOP))).toEqual([0, 94.5, 34.5, 72, 120, 36]);
    // The recessed light hangs from the kitchen's flat 96" ceiling above (72, 60).
    const light = boxOf(scene.meshOf(LIGHT));
    expect(light[5]).toBe(96);
    expect([(light[0]! + light[3]!) / 2, (light[1]! + light[4]!) / 2]).toEqual([72, 60]);
    // The shower: its boxes (curb, bench, niche) and its glass, two meshes in the one group.
    expect(meshesOf(scene.meshOf(SHOWER))).toHaveLength(2);
    scene.dispose();
  });

  it('AC-EZD-1001c-2: geometry first in the generic material, then each catalog finish on the objects that use it', async () => {
    const catalog = stubCatalog();
    const scene = createScene3d({
      store: createModelStore({ objects: kitchen() }),
      finishes: catalog.finishes,
    });
    // EZD-3072: selections show only with finishes on.
    scene.display.setFinishes(true);
    const invalidate = vi.fn();
    scene.setInvalidate(invalidate);
    // Each catalog item is asked for once, and every object is already drawn, untextured.
    expect([...catalog.asked].sort()).toEqual([CAT1, CAT2, CAT3]);
    expect(scene.stats().textured).toBe(0);
    const generic = materialOf(scene.meshOf(SB36));
    expect(generic.map).toBeNull();
    expect(materialOf(scene.meshOf(B36))).toBe(generic);
    const untouched = new Map([SB36, TALL, UPPER_1, SINK, FRIDGE, SHOWER].map((id) => [id, scene.meshOf(id)]));

    await catalog.arrive();

    // With a catalog finish: its texture. The cabinet's is the item's texture, the top's the item's thumbnail.
    const worn = materialOf(scene.meshOf(B36));
    expect(worn).not.toBe(generic);
    expect(worn.map?.image).toBe(catalog.texture);
    expect(materialOf(scene.meshOf(TOP)).map?.image).toBe(catalog.thumb);
    expect(meshesOf(scene.meshOf(B36))[0]!.geometry.getAttribute('uv').count).toBe(36);
    // Without one: the generic material, the same one as before.
    expect(materialOf(scene.meshOf(SB36))).toBe(generic);
    // EZD-3042: a tall cabinet is on Tall cabinets, so it draws that row's copy of the generic material.
    expect(materialOf(scene.meshOf(TALL)).map).toBeNull();
    expect(materialOf(scene.meshOf(TALL)).color.equals(generic.color)).toBe(true);
    expect(materialOf(scene.meshOf(SINK)).map).toBeNull();
    // A catalog item with no picture: the generic material at the item's size (the range is 40" high).
    expect(materialOf(scene.meshOf(RANGE)).map).toBeNull();
    expect(boxOf(scene.meshOf(RANGE))).toEqual([105, 95, 0, 135, 120, 40]);
    expect(scene.stats().textured).toBe(2);
    // Only the objects that use an item were rebuilt, and a frame was asked for.
    for (const [id, group] of untouched) expect(scene.meshOf(id)).toBe(group);
    expect(invalidate).toHaveBeenCalled();
    // Nothing is asked for twice.
    expect(catalog.asked).toHaveLength(3);
    scene.dispose();
  });

  it('with no catalog to ask, every object keeps the generic material', () => {
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }) });
    expect(materialOf(scene.meshOf(B36)).map).toBeNull();
    expect(materialOf(scene.meshOf(B36))).toBe(materialOf(scene.meshOf(SB36)));
    scene.dispose();
  });

  it('a catalog that cannot be read leaves the generic material', async () => {
    const scene = createScene3d({
      store: createModelStore({ objects: kitchen() }),
      finishes: () => Promise.reject(new Error('offline')),
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(scene.stats().textured).toBe(0);
    expect(materialOf(scene.meshOf(B36)).map).toBeNull();
    scene.dispose();
  });

  it('AC-EZD-1001c-3: moving one wall rebuilds only that wall, and it shows without a save', () => {
    const store = createModelStore({ objects: kitchen() });
    const scene = createScene3d({ store });
    const invalidate = vi.fn();
    scene.setInvalidate(invalidate);
    const before = new Map(OBJECT_IDS.map((id) => [id, scene.meshOf(id)]));
    const built = scene.stats().built;

    const move = (id: string, d: Point) => {
      const w = store.getState().objects.get(id)!;
      const g = w.data.geometry as { start: Point; end: Point };
      store.applyEdit([
        {
          id,
          value: {
            ...w,
            data: {
              ...w.data,
              geometry: {
                start: { x: g.start.x + d.x, y: g.start.y + d.y },
                end: { x: g.end.x + d.x, y: g.end.y + d.y },
              },
            },
          },
        },
      ]);
    };
    // The east wall moves 12" east.
    move(EAST_WALL, { x: 12, y: 0 });
    expect(scene.stats().lastRebuilt).toEqual([EAST_WALL]);
    expect(scene.stats().built).toBe(built + 1);
    // The wall the cabinet run stands against moves 6" north: the run keeps its own start, so the wall is rebuilt, and
    // (EZD-3014b) the receptacle hosted on it (EZD-3008), which stands on the wall's face.
    move(HOST_WALL, { x: 0, y: 6 });
    expect(scene.stats().lastRebuilt).toEqual([HOST_WALL, RECEPTACLE_ON_HOST]);
    expect(scene.stats().built).toBe(built + 3);
    for (const id of OBJECT_IDS)
      if (id !== RECEPTACLE_ON_HOST) expect(scene.meshOf(id)).toBe(before.get(id));
    expect(scene.meshOf(RECEPTACLE_ON_HOST)).not.toBe(before.get(RECEPTACLE_ON_HOST));
    // Shown from the in-memory store (it has no save hook): one frame asked for per move.
    expect(invalidate).toHaveBeenCalledTimes(2);
    scene.dispose();
  });

  it('moving a run rebuilds its members only, and a removed object leaves the scene', () => {
    const store = createModelStore({ objects: kitchen() });
    const scene = createScene3d({ store });
    const run = store.getState().objects.get(RUN)!;
    const g = run.data.geometry as { start: Point };
    store.applyEdit([
      { id: RUN, value: { ...run, data: { ...run.data, geometry: { ...g, start: { x: 12, y: 120 } } } } },
    ]);
    expect([...scene.stats().lastRebuilt].sort()).toEqual([...CABINETS].sort());
    expect(boxOf(scene.meshOf(B36))).toEqual([12, 96, 0, 48, 120, 34.5]);
    store.applyEdit([{ id: FRIDGE, value: null }]);
    expect(scene.meshOf(FRIDGE)).toBeUndefined();
    expect(scene.stats().fixtures).toBe(3);
    scene.dispose();
  });

  it('follows the phase view: hidden objects have no group', () => {
    let hideNew = true;
    const listeners = new Set<() => void>();
    const phase = {
      version: () => (hideNew ? 1 : 2),
      shown: (status: unknown) => !(hideNew && status === 'new'),
      subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
    };
    const scene = createScene3d({ store: createModelStore({ objects: kitchen() }), phase });
    // Every object of the test kitchen is New.
    expect(groupsOf(scene.object)).toEqual([]);
    hideNew = false;
    for (const l of listeners) l();
    expect(groupsOf(scene.object)).toHaveLength(OBJECT_IDS.length);
    scene.dispose();
  });
});
