// EZD-2241 (AC-EZD-2241-1, -3, -4; spec readiness audit 2027-01-02 R2; 2.5D build spec "Model data > Catalog item" "a
// dishwasher adds a dedicated circuit and a supply and drain", behavior test 8): an appliance space placed with the
// Plan's Cabinet tool creates its appliance's items, through createdItems, as the catalog drawer's drop does.
// Expected values:
//   - The appliances are the seed's (20261222090000_standard_appliances.sql): Dishwasher (space DW24) 1200 VA at 120 V,
//     dedicated, creates circuit, water_supply, drain; Refrigerator (REF36) 780 VA at 120 V, circuit and ice_maker_box;
//     Range, electric (RNG30) 11 700 VA at 240 V, circuit; Range, gas (RNG30) no electrical data, circuit and gas.
//   - The boxes are the EZD-3031 seed's spaces: DW24 24 x 24 x 34 1/2, RNG30 30 x 26 x 34 1/2, REF36 36 x 30 x 70.
//   - The wall: east to west at y = 96, its stored line the room (inside) face, the room to the south (cabinet-tool.test
//     .ts). DW24 clicked 10" off the face 60" along is hosted at offset 48 (EZD-3057), so its footprint runs 48 to 72
//     along the wall and its centre is 60" along: the receptacle sits at offset 60 on the same face at 48" (the spec's
//     dedicated receptacle default, electrical/mounting.ts), the water and drain points on the face at (60, 96).
//   - Circuit sizes (created-items.ts, the code rule catalog): a breaker not less than the appliance's rating and at
//     least 15 A (NE4-014 / 422.10(A)): 1200 / 120 = 10 A gives 15 A, 1 pole, 14 AWG (NE2-071); a range of 8.75 kW or
//     more at least 40 A (NE2-074 / 210.19(A)(3)): 11 700 / 240 = 48.75 A gives the next standard size, 50 A, 2 poles
//     at 240 V; with no electrical data (the gas range's igniter) EZD-604's new circuit, 20 A, 1 pole.
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
  type WallObject,
} from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { countTakeoff } from '@ezdraft/geometry/takeoff';
import { describe, expect, it } from 'vitest';
import { deleteChanges } from '../edit/edit-changes';
import { wallDeleteChanges } from '../edit/wall-delete';
import { cabinetFieldEdit } from '../inspector/kinds/cabinet-fields';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { cabinetChoices } from '../tools/parts/pieces/cabinet-picker';
import {
  currentSpaceAppliance,
  parsedModel,
  spaceFollowChanges,
  swapSpaceApplianceChanges,
  type SpaceAppliance,
} from './appliance-space';
import { cabinetToolClick, type CabinetChoice } from './cabinet-tool';

const F1 = '11111111-1111-4111-8111-111111111111';
const WALL = '22222222-2222-4222-8222-222222222222';
const PANEL = '33333333-3333-4333-8333-333333333333';
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const DISHWASHER: SpaceAppliance = {
  id: uid(0xd1),
  name: 'Dishwasher',
  subcategory: 'dishwasher',
  creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
  electrical: { va: 1200, volts: 120, dedicated: true },
};
const REFRIGERATOR: SpaceAppliance = {
  id: uid(0xd3),
  name: 'Refrigerator',
  subcategory: 'refrigerator',
  creates: [{ kind: 'circuit' }, { kind: 'ice_maker_box' }],
  electrical: { va: 780, volts: 120, dedicated: true },
};
const RANGE_ELECTRIC: SpaceAppliance = {
  id: uid(0xd4),
  name: 'Range, electric',
  subcategory: 'range_electric',
  creates: [{ kind: 'circuit' }],
  electrical: { va: 11700, volts: 240, dedicated: true },
};
const RANGE_GAS: SpaceAppliance = {
  id: uid(0xd6),
  name: 'Range, gas',
  subcategory: 'range_gas',
  creates: [{ kind: 'circuit' }, { kind: 'gas' }],
  electrical: null,
};

// The catalog read's rows (GET /api/catalog?view=cabinets), the gas range listed after the electric one.
const row = (
  model: string,
  w: number,
  d: number,
  h: number,
  counter: boolean,
  appliances: SpaceAppliance[],
) => ({
  id: uid(0x900 + w),
  name: 'Appliance space',
  subcategory: 'appliance',
  model,
  width: w,
  depth: d,
  height: h,
  installSpecs: { group: 'appliance', counter },
  appliances,
});
const [DW24, RNG30, REF36] = cabinetChoices([
  row('DW24', 24, 24, 34.5, true, [DISHWASHER]),
  row('RNG30', 30, 26, 34.5, false, [RANGE_ELECTRIC, RANGE_GAS]),
  row('REF36', 36, 30, 70, false, [REFRIGERATOR]),
]) as [CabinetChoice, CabinetChoice, CabinetChoice];

function northWall(): WallObject {
  const r = createWallData({
    start: { x: 120, y: 96 },
    end: { x: 0, y: 96 },
    level: F1,
    thicknessSide: 'right',
  });
  if (!r.ok) throw new Error(r.reason);
  return { id: WALL, type: 'wall', data: r.data } as WallObject;
}

const panel = {
  id: PANEL,
  type: 'panel',
  data: {
    geometry: { point: { x: 0, y: 0 } },
    status: 'existing',
    level: F1,
    attributes: {
      name: 'Panel A',
      parentPanel: null,
      serviceSize: 200,
      mainBreaker: 200,
      spaces: 20,
    },
  },
} as unknown as ModelObject;

const stored = (
  o: ModelObject,
): [string, Objects extends ReadonlyMap<string, infer V> ? V : never] => [
  o.id,
  {
    type: o.type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
];

function ids() {
  let n = 0;
  return () => `e0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

// A point `along` inches from the wall's start (x = 120) and `off` inches into the room from its inside face.
const at = (along: number, off: number) => ({ x: 120 - along, y: 96 - off });

type Attrs = Record<string, unknown>;
const attrsOf = (v: { data: unknown }): Attrs =>
  (v.data as { attributes?: Attrs }).attributes ?? {};
const createdOf = (objects: Objects, source: string) =>
  [...objects].filter(([, v]) => attrsOf(v).sourceCabinetId === source);

function place(
  choice: CabinetChoice,
  opts: { panel?: boolean; defaults?: Record<string, unknown> } = {},
) {
  const model = [northWall(), ...(opts.panel === false ? [] : [panel])];
  const store = createModelStore({ objects: new Map(model.map(stored)) });
  const newId = ids();
  const all = parsedModel(store.getState().objects);
  const r = cabinetToolClick({
    objects: all.filter((o) => o.type === 'wall'),
    model: all,
    at: at(60, 10),
    choice,
    level: F1,
    status: 'new',
    newId,
    ...(opts.defaults === undefined ? {} : { defaults: opts.defaults }),
  });
  if (r.kind !== 'placed') throw new Error(r.kind);
  const before = store.getState().past.length;
  store.applyEdit(r.changes);
  // AC-EZD-2241-3: placing is one undo step.
  expect(store.getState().past.length).toBe(before + 1);
  return { store, id: r.changes[0]!.id, newId };
}

describe('EZD-2241 an appliance space placed with the Plan Cabinet tool', () => {
  it('AC-EZD-2241-1: DW24 creates one dedicated circuit, one water supply and one drain at the box, each naming the box', () => {
    const { store, id } = place(DW24);
    const objects = store.getState().objects;
    const box = objects.get(id)!;
    expect(box.type).toBe('cabinet_box');
    const host = box.data.geometry as { host: { wallId: string; side: string }; offset: number };
    expect(host.offset).toBe(48);
    const created = createdOf(objects, id);
    expect(created.map(([, v]) => v.type).sort()).toEqual([
      'circuit',
      'device',
      'utility_point',
      'utility_point',
    ]);
    const [circuitId, circuit] = created.find(([, v]) => v.type === 'circuit')!;
    expect(attrsOf(circuit)).toMatchObject({
      panel: PANEL,
      space: 1,
      poles: 1,
      breaker: 15,
      wire: '14',
      load: 1200,
      dedicated: true,
      name: 'Dishwasher',
    });
    const [deviceId, device] = created.find(([, v]) => v.type === 'device')!;
    expect(attrsOf(circuit).order).toEqual([deviceId]);
    expect(attrsOf(device)).toMatchObject({ kind: 'receptacle_dedicated', circuit: circuitId });
    expect((device.data.geometry as { host: unknown }).host).toEqual({
      kind: 'wall',
      wallId: WALL,
      side: host.host.side,
      offset: 60,
      height: 48,
    });
    const points = created.filter(([, v]) => v.type === 'utility_point').map(([, v]) => v);
    expect(points.map((p) => attrsOf(p).kind).sort()).toEqual(['drain', 'water']);
    for (const p of points) {
      expect((p.data.geometry as { point: unknown }).point).toEqual({ x: 60, y: 96 });
      expect(attrsOf(p).servesObjectId).toBe(id);
    }
    // Every created object is valid model data.
    for (const [k, v] of created)
      expect(
        parseStoredObject({ id: k, type: v.type, schema_version: v.schemaVersion, data: v.data })
          .ok,
      ).toBe(true);
    // Undo takes the box and its items back together.
    store.undo();
    expect(store.getState().objects.has(id)).toBe(false);
    expect(createdOf(store.getState().objects, id)).toEqual([]);
  });

  it("the project's Defaults set the created receptacle's height", () => {
    const { store, id } = place(DW24, { defaults: { mounting_dedicated_receptacle: 24 } });
    const [, device] = createdOf(store.getState().objects, id).find(
      ([, v]) => v.type === 'device',
    )!;
    expect((device.data.geometry as { host: { height: number } }).host.height).toBe(24);
  });

  it('with no panel the box gets its receptacle, supply and drain and no circuit', () => {
    const { store, id } = place(DW24, { panel: false });
    const created = createdOf(store.getState().objects, id);
    expect(created.map(([, v]) => v.type).sort()).toEqual([
      'device',
      'utility_point',
      'utility_point',
    ]);
  });

  it('AC-EZD-2241-1: RNG30 is the electric range by default: a 50 A 2-pole dedicated circuit and no gas point', () => {
    const { store, id } = place(RNG30);
    const created = createdOf(store.getState().objects, id);
    expect(created.map(([, v]) => v.type).sort()).toEqual(['circuit', 'device']);
    const [, circuit] = created.find(([, v]) => v.type === 'circuit')!;
    expect(attrsOf(circuit)).toMatchObject({
      breaker: 50,
      poles: 2,
      load: 11700,
      name: 'Range, electric',
    });
    expect(
      currentSpaceAppliance(store.getState().objects, id, [RANGE_ELECTRIC, RANGE_GAS])?.id,
    ).toBe(RANGE_ELECTRIC.id);
  });

  it("AC-EZD-2241-1: choosing the gas range replaces the range's items, as one undo step", () => {
    const { store, id, newId } = place(RNG30);
    const old = createdOf(store.getState().objects, id).map(([k]) => k);
    const changes = swapSpaceApplianceChanges(store.getState().objects, id, RANGE_GAS, {
      newId,
      status: 'new',
    });
    const before = store.getState().past.length;
    store.applyEdit(changes);
    expect(store.getState().past.length).toBe(before + 1);
    const objects = store.getState().objects;
    for (const k of old) expect(objects.has(k)).toBe(false);
    const created = createdOf(objects, id);
    expect(created.map(([, v]) => v.type).sort()).toEqual(['circuit', 'device', 'utility_point']);
    const [, circuit] = created.find(([, v]) => v.type === 'circuit')!;
    expect(attrsOf(circuit)).toMatchObject({ breaker: 20, poles: 1, name: 'Range, gas' });
    const [, gas] = created.find(([, v]) => v.type === 'utility_point')!;
    expect(attrsOf(gas).kind).toBe('gas');
    expect(currentSpaceAppliance(objects, id, [RANGE_ELECTRIC, RANGE_GAS])?.id).toBe(RANGE_GAS.id);
    store.undo();
    for (const k of old) expect(store.getState().objects.has(k)).toBe(true);
  });

  it('AC-EZD-2241-1: REF36 creates what its catalog entry lists: a dedicated receptacle and an ice maker box', () => {
    const { store, id } = place(REF36, { panel: false });
    const created = createdOf(store.getState().objects, id).map(([, v]) => attrsOf(v).kind);
    expect(created).toEqual(['receptacle_dedicated', 'ice_maker_box']);
  });

  it('a box that is not an appliance space places only itself', () => {
    const [B24] = cabinetChoices([
      {
        id: uid(0xb24),
        name: 'Base',
        subcategory: 'base',
        model: 'B24',
        width: 24,
        depth: 24,
        height: 34.5,
        installSpecs: { group: 'base', counter: true },
      },
    ]);
    const all = [northWall(), panel];
    const r = cabinetToolClick({
      objects: [northWall()],
      model: all,
      at: at(60, 10),
      choice: B24!,
      level: F1,
      status: 'new',
      newId: ids(),
    });
    expect(r.kind === 'placed' ? r.changes : null).toHaveLength(1);
  });
});

describe('EZD-2241 moving and deleting the box', () => {
  it('AC-EZD-2241-3: moving the box 12" along the wall moves its receptacle, supply and drain 12"; the circuit stays', () => {
    const { store, id } = place(DW24);
    const objects = store.getState().objects;
    const box = parsedModel(objects).find((o) => o.id === id)!;
    const moved = {
      ...box,
      data: {
        ...box.data,
        geometry: { ...(box.data as { geometry: object }).geometry, offset: 60 },
      },
    } as ModelObject;
    const changes = spaceFollowChanges(objects, [moved]);
    const byKind = new Map(
      changes.map((c) => [String(attrsOf(c.value!).kind ?? c.value!.type), c.value!]),
    );
    expect(changes.every((c) => c.value?.type !== 'circuit')).toBe(true);
    expect(
      (byKind.get('receptacle_dedicated')!.data.geometry as { host: { offset: number } }).host
        .offset,
    ).toBe(72);
    expect((byKind.get('water')!.data.geometry as { point: unknown }).point).toEqual({
      x: 48,
      y: 96,
    });
    expect((byKind.get('drain')!.data.geometry as { point: unknown }).point).toEqual({
      x: 48,
      y: 96,
    });
  });

  it("AC-EZD-2241-3: the inspector's From wall start edit moves the items in the same change set", () => {
    const { store, id } = place(DW24);
    const r = cabinetFieldEdit(store.getState().objects, id, {
      field: 'fromWallStart',
      text: "5'",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const device = r.changes.find((c) => c.value?.type === 'device')!;
    expect((device.value!.data.geometry as { host: { offset: number } }).host.offset).toBe(72);
  });

  it('AC-EZD-2241-3: deleting the box deletes its circuit, receptacle, supply and drain in the same step', () => {
    const { store, id, newId } = place(DW24);
    const kept = createdOf(store.getState().objects, id).map(([k]) => k);
    expect(kept).toHaveLength(4);
    const changes = deleteChanges(store.getState().objects, F1, [id], newId);
    const before = store.getState().past.length;
    store.applyEdit(changes);
    expect(store.getState().past.length).toBe(before + 1);
    for (const k of [id, ...kept]) expect(store.getState().objects.has(k)).toBe(false);
    store.undo();
    for (const k of [id, ...kept]) expect(store.getState().objects.has(k)).toBe(true);
  });

  it('deleting the wall that hosts the box takes the box and all its items', () => {
    const { store, id, newId } = place(DW24);
    const kept = createdOf(store.getState().objects, id).map(([k]) => k);
    const changes = wallDeleteChanges(store.getState().objects, F1, [WALL], newId);
    const gone = new Set(changes.filter((c) => c.value === null).map((c) => c.id));
    for (const k of [WALL, id, ...kept]) expect(gone.has(k)).toBe(true);
  });

  it('AC-EZD-2241-3: an existing project is not changed on opening: the sample kitchen DW24 has no created items', () => {
    const objects = new Map(
      sampleKitchenModel().map((o: StoredObject) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    );
    const store = createModelStore({ objects });
    expect(store.getState().objects.size).toBe(objects.size);
    const dw = [...objects].find(([, v]) => v.type === 'cabinet_box' && attrsOf(v).code === 'DW24');
    expect(dw).toBeDefined();
    expect(createdOf(store.getState().objects, dw![0])).toEqual([]);
  });
});

describe('EZD-2241 the takeoff', () => {
  it('AC-EZD-2241-4: counts each created receptacle and point once per takeoff item', () => {
    const { store, id } = place(DW24);
    const objects = store.getState().objects;
    const lines = countTakeoff(parsedModel(objects), {
      countertopWaste: null,
      wireSlack: null,
    }).filter((l) => l.item !== 'wire');
    const created = createdOf(objects, id)
      .filter(([, v]) => v.type !== 'circuit')
      .map(([k]) => k);
    expect(created).toHaveLength(3);
    for (const k of created) {
      // One line per takeoff item (the receptacle is a device and, EZD-3111, an electrical box), its id in it once.
      const holding = lines.filter((l) => l.sourceIds.includes(k));
      expect(holding.length).toBeGreaterThan(0);
      expect(new Set(holding.map((l) => l.item)).size).toBe(holding.length);
      for (const l of holding) expect(l.sourceIds.filter((x) => x === k)).toHaveLength(1);
    }
    const receptacles = lines.filter((l) => l.key === 'receptacle_dedicated');
    expect(receptacles.reduce((s, l) => s + l.qty, 0)).toBe(1);
  });
});
