// EZD-663 (AC-EZD-663-2 "Each phase 57 object with 3D yields one mesh group with its id under the layer row listed in
// the scope; floor drains and valves yield none"; AC-EZD-663-3 "Hiding Fixtures + appliances hides a fireplace, a gas
// furnace and a spa, and hiding Walls + openings hides a stair and a guard"; Q-0775 rows; phase-57 EZD-663 scope:
// stairs, guards, ramps, lofts, garage doors and glass block in Walls + openings; skylights in Ceiling; fireplaces,
// appliances, pools and spas in Fixtures + appliances). The objects are the phase 57 samples of
// packages/geometry/src/schema/samples/v8.json (EZD-644), put on one floor.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import samples from '../../../../packages/geometry/src/schema/samples/v8.json';
import { Mesh, type MeshLambertMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createScene3d } from './scene';
import type { LayerId } from './layers';

type Sample = { id: string; type: string; data: Record<string, unknown> };
const all = (samples as { objects: Sample[] }).objects;
const FLOOR = '10000000-0000-4000-8000-000000000001';
const sample = (id: string) => all.find((o) => o.id === id)!;

const STAIR = '6a44e644-0001-4e00-8a00-000000000001';
const GUARD = '6a44e644-0002-4e00-8a00-000000000002';
const RAMP = '6a44e644-0003-4e00-8a00-000000000003';
const LOFT = '6a44e644-0004-4e00-8a00-000000000004';
const SKYLIGHT = '6a44e644-0005-4e00-8a00-000000000005';
const FIREPLACE = '6a44e644-0006-4e00-8a00-000000000006';
const SPA = '6a44e644-0007-4e00-8a00-000000000007';
const VALVE = '6a44e644-0008-4e00-8a00-000000000008';
const GARAGE = '6a44e644-0009-4e00-8a00-000000000009';
const DRAIN = '6a44e644-0010-4e00-8a00-000000000010';
const FURNACE = '6a44e644-0011-4e00-8a00-000000000011';
const GENERATOR = '6a44e644-0022-4e00-8a00-000000000022';
const HOST = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
const GLASS_WALL = '6a44e644-0025-4e00-8a00-000000000025';
const GLASS_WINDOW = '6a44e644-0099-4e00-8a00-000000000099';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});
const onFloor = (id: string, patch: Record<string, unknown> = {}): [string, ObjectValue] => {
  const o = sample(id);
  return [id, v(o.type, { ...o.data, level: FLOOR, ...patch })];
};

function model() {
  const garage = sample(GARAGE).data;
  const glassWindow = {
    ...garage,
    level: FLOOR,
    geometry: { ...(garage.geometry as object), center: { x: 30, y: 0 } },
    attributes: {
      ...(garage.attributes as object),
      kind: 'window',
      width: 32,
      height: 48,
      roughOpening: { width: 32.5, height: 48.5 },
      sillHeight: 36,
      glazed: null,
      designPressure: null,
      productApproval: null,
      opener: null,
      infill: 'glass_block',
      glassBlockUnit: { unitType: 'standard', thickness: 3.875 },
    },
  };
  return new Map<string, ObjectValue>([
    [FLOOR, v('floor', { name: 'Floor 1', order: 1 })],
    onFloor(HOST),
    onFloor(GLASS_WALL),
    onFloor(STAIR),
    onFloor(GUARD),
    onFloor(RAMP),
    onFloor(LOFT),
    onFloor(SKYLIGHT),
    onFloor(FIREPLACE),
    onFloor(SPA),
    onFloor(VALVE),
    onFloor(GARAGE),
    [GLASS_WINDOW, v('opening', glassWindow)],
    onFloor(DRAIN),
    onFloor(FURNACE),
    onFloor(GENERATOR),
  ]);
}

// The row of each object with 3D (phase-57 EZD-663 scope, Q-0775). EZD-3042: openings are on Doors and windows (the
// spec's Layers table); the old Fixtures + appliances objects on Plumbing (vault/build/assumptions/EZD-3042.md).
const ROW: Record<string, LayerId> = {
  [STAIR]: 'walls',
  [GUARD]: 'walls',
  [RAMP]: 'walls',
  [LOFT]: 'walls',
  [GARAGE]: 'doors_windows',
  [GLASS_WINDOW]: 'doors_windows',
  [SKYLIGHT]: 'ceiling',
  [FIREPLACE]: 'plumbing',
  [FURNACE]: 'plumbing',
  [GENERATOR]: 'plumbing',
  [SPA]: 'plumbing',
};
const ROWS: LayerId[] = ['walls', 'doors_windows', 'ceiling', 'plumbing'];

describe('EZD-663 3D massing for code-rule objects', () => {
  it('AC-EZD-663-2: each phase 57 object with 3D is one group with its id under its row; drains and valves none', () => {
    const scene = createScene3d({ store: createModelStore({ objects: model() }) });
    for (const id of Object.keys(ROW)) {
      const group = scene.meshOf(id);
      expect(group, id).toBeDefined();
      expect(group!.name).toBe(id);
      expect(group!.children.length).toBeGreaterThan(0);
    }
    expect(scene.meshOf(DRAIN)).toBeUndefined();
    expect(scene.meshOf(VALVE)).toBeUndefined();
    expect(scene.stats().massing).toBe(Object.keys(ROW).length);
    // Each row's eye hides its own objects only.
    for (const row of ROWS) {
      scene.layers.set(row, { visible: false });
      for (const [id, own] of Object.entries(ROW))
        expect(scene.meshOf(id)!.visible, `${id} with ${row} off`).toBe(own !== row);
      scene.layers.set(row, { visible: true });
    }
    scene.dispose();
  });

  // EZD-3042: the Fixtures + appliances row is now Plumbing, Walls + openings is Walls.
  it('AC-EZD-663-3: hiding Plumbing hides a fireplace, a gas furnace and a spa; Walls a stair and a guard', () => {
    const scene = createScene3d({ store: createModelStore({ objects: model() }) });
    for (const id of [FIREPLACE, FURNACE, SPA, STAIR, GUARD]) expect(scene.meshOf(id)!.visible).toBe(true);
    scene.layers.set('plumbing', { visible: false });
    for (const id of [FIREPLACE, FURNACE, SPA]) expect(scene.meshOf(id)!.visible).toBe(false);
    expect(scene.meshOf(STAIR)!.visible).toBe(true);
    expect(scene.meshOf(GUARD)!.visible).toBe(true);
    scene.layers.set('walls', { visible: false });
    expect(scene.meshOf(STAIR)!.visible).toBe(false);
    expect(scene.meshOf(GUARD)!.visible).toBe(false);
    scene.dispose();
  });

  it('draws a glass block wall translucent and the stair to 100 3/4 in.', () => {
    const scene = createScene3d({ store: createModelStore({ objects: model() }) });
    const wall = scene.meshOf(GLASS_WALL) as Mesh;
    const host = scene.meshOf(HOST) as Mesh;
    expect((wall.material as MeshLambertMaterial).transparent).toBe(true);
    expect((wall.material as MeshLambertMaterial).opacity).toBeLessThan(1);
    expect((host.material as MeshLambertMaterial).transparent).toBe(false);
    const stair = scene.meshOf(STAIR)!;
    const mesh = stair.children[0] as Mesh;
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.max.z).toBeCloseTo(100.75, 9);
    scene.dispose();
  });
});
