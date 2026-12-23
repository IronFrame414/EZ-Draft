// EZD-3034 (AC-EZD-3034-1, -3, -4; 2.5D build spec "Model data > Catalog item" "Items it creates on other sheets (a
// dishwasher adds a dedicated circuit and a supply and drain)", "Model data > Device and fixture" sourceCabinetId; audit
// decision row "Spec Q8"; build spec "Device mounting defaults (editable)": dedicated receptacle 48", ice maker box 12").
// The model: one wall (0,0) to (144,0), 4 1/2" thick to its right, so its left face is its stored line and the room is
// north of it. A 24" x 24" dishwasher stands against it centred at x 60 (centre (60, 12)), its back to the wall: its axis
// is (-1, 0), so its back (the axis's left) points south. The receptacle goes on the wall's left face at offset 60 and
// 48"; the supply and drain on that face at (60, 0). The dishwasher's electrical data is the seed's (EZD-3033, 09s row
// 7): 1200 VA at 120 V, dedicated, so 10 A: the smallest standard breaker not below its rating and 15 A (NE4-014) is
// 15 A, 1 pole, 14 AWG (NE2-071). A panel of 20 spaces whose space 1 is taken gives it space 2.
import { describe, expect, it } from 'vitest';
import { devicePlanPoint } from '../electrical/device-place';
import { moveSelection } from '../moves/selection';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject } from '../schema';
import { LEVEL_1, wallObj } from '../walls/test-utils/fixtures';
import {
  createdCircuitSize,
  createdItemIds,
  createdItems,
  createdItemsFollow,
  type CreatedItemsInput,
} from './created-items';

const WALL = '00000000-0000-4000-8000-000000003401';
const DW = '00000000-0000-4000-8000-000000003402';
const PANEL = '00000000-0000-4000-8000-000000003403';
const CIRCUIT_1 = '00000000-0000-4000-8000-000000003404';
const REF = '00000000-0000-4000-8000-000000003405';

type Fixture = Extract<ModelObject, { type: 'fixture' }>;

const wall = wallObj(WALL, { x: 0, y: 0 }, { x: 144, y: 0 }, { thicknessSide: 'right' });

const fixture = (
  id: string,
  kind: 'dishwasher' | 'refrigerator',
  x: number,
  width: number,
  depth: number,
): Fixture => ({
  id,
  type: 'fixture',
  data: {
    geometry: { center: { x, y: depth / 2 }, axis: { x: -1, y: 0 } },
    status: 'new',
    level: LEVEL_1,
    attributes: { kind, width, depth, catalogItemId: null },
  },
});

const panel: ModelObject = {
  id: PANEL,
  type: 'panel',
  data: {
    geometry: { point: { x: 0, y: -40 } },
    status: 'existing',
    level: LEVEL_1,
    attributes: {
      name: 'Panel A',
      parentPanel: null,
      serviceSize: 200,
      mainBreaker: 200,
      spaces: 20,
    },
  },
} as ModelObject;

const lights: ModelObject = {
  id: CIRCUIT_1,
  type: 'circuit',
  data: {
    status: 'existing',
    level: LEVEL_1,
    attributes: {
      panel: PANEL,
      space: 1,
      poles: 1,
      name: 'Lights',
      breaker: 15,
      protection: null,
      dedicated: false,
      load: 0,
    },
  },
} as ModelObject;

function ids() {
  let n = 0;
  return () => `00000000-0000-4000-8000-0000000035${String(++n).padStart(2, '0')}`;
}

const DISHWASHER = { va: 1200, volts: 120, dedicated: true } as const;

function input(over: Partial<CreatedItemsInput> = {}): CreatedItemsInput {
  return {
    appliance: fixture(DW, 'dishwasher', 60, 24, 24),
    creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
    electrical: DISHWASHER,
    objects: [wall, panel, lights],
    circuitName: 'Dishwasher',
    newId: ids(),
    status: 'new',
    ...over,
  };
}

const parses = (o: ModelObject) =>
  parseStoredObject({
    id: o.id,
    type: o.type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data: o.data,
  }).ok;

const attrs = (o: ModelObject) => o.data as unknown as { attributes: Record<string, unknown> };

describe('EZD-3034 createdItems', () => {
  it('AC-EZD-3034-1: the dishwasher with a panel makes one dedicated receptacle, one dedicated circuit, one water and one drain point', () => {
    const made = createdItems(input());
    expect(made.map((o) => o.type).sort()).toEqual([
      'circuit',
      'device',
      'utility_point',
      'utility_point',
    ]);
    for (const o of made) {
      expect(parses(o), o.type).toBe(true);
      expect(attrs(o).attributes.sourceCabinetId).toBe(DW);
    }
    const circuit = made.find((o) => o.type === 'circuit')!;
    expect(attrs(circuit).attributes).toMatchObject({
      panel: PANEL,
      space: 2,
      poles: 1,
      breaker: 15,
      dedicated: true,
      load: 1200,
      wire: '14',
      name: 'Dishwasher',
    });
    const r = made.find((o) => o.type === 'device')! as Extract<ModelObject, { type: 'device' }>;
    expect(r.data.attributes.kind).toBe('receptacle_dedicated');
    expect(r.data.attributes.circuit).toBe(circuit.id);
    expect(attrs(circuit).attributes.order).toEqual([r.id]);
    expect(r.data.geometry.host).toEqual({
      kind: 'wall',
      wallId: WALL,
      side: 'left',
      offset: 60,
      height: 48,
    });
    expect(devicePlanPoint(r, [wall])).toEqual({ x: 60, y: 0 });
    const points = made.filter(
      (o): o is Extract<ModelObject, { type: 'utility_point' }> => o.type === 'utility_point',
    );
    expect(points.map((p) => p.data.attributes.kind)).toEqual(['water', 'drain']);
    for (const p of points) {
      expect(p.data.geometry.point).toEqual({ x: 60, y: 0 });
      expect(p.data.attributes.servesObjectId).toBe(DW);
      expect(p.data.level).toBe(LEVEL_1);
      expect(p.data.status).toBe('new');
    }
  });

  it('AC-EZD-3034-3: with no panel the dishwasher makes the receptacle, supply and drain and no circuit', () => {
    const made = createdItems(input({ objects: [wall] }));
    expect(made.map((o) => o.type).sort()).toEqual(['device', 'utility_point', 'utility_point']);
    const r = made.find((o) => o.type === 'device')! as Extract<ModelObject, { type: 'device' }>;
    expect(r.data.attributes.kind).toBe('receptacle_dedicated');
    expect(r.data.attributes.circuit ?? null).toBeNull();
    expect(parses(r)).toBe(true);
  });

  it('AC-EZD-3034-3: the refrigerator makes a dedicated receptacle and an ice maker box at 12" to centre', () => {
    const made = createdItems(
      input({
        appliance: fixture(REF, 'refrigerator', 100, 36, 30),
        creates: [{ kind: 'circuit' }, { kind: 'ice_maker_box' }],
        electrical: { va: 780, volts: 120, dedicated: true },
        objects: [wall],
      }),
    );
    const devices = made.filter(
      (o): o is Extract<ModelObject, { type: 'device' }> => o.type === 'device',
    );
    expect(devices.map((d) => d.data.attributes.kind)).toEqual([
      'receptacle_dedicated',
      'ice_maker_box',
    ]);
    const box = devices[1]!;
    expect(box.data.geometry.host).toEqual({
      kind: 'wall',
      wallId: WALL,
      side: 'left',
      offset: 100,
      height: 12,
    });
    expect(box.data.attributes.sourceCabinetId).toBe(REF);
    expect(made.every(parses)).toBe(true);
  });

  it('gas gives a gas point; the project Defaults set the receptacle height', () => {
    const made = createdItems(
      input({
        creates: [{ kind: 'gas' }, { kind: 'circuit' }],
        defaults: { mounting_dedicated_receptacle: 24 },
      }),
    );
    const gas = made.find((o) => o.type === 'utility_point')!;
    expect(attrs(gas).attributes.kind).toBe('gas');
    const r = made.find((o) => o.type === 'device')! as Extract<ModelObject, { type: 'device' }>;
    expect(r.data.geometry.host).toMatchObject({ height: 24 });
  });

  it('a 240 V appliance takes 2 poles in the next space whose one two on is free too', () => {
    // Spaces 1 (lights) and 4 taken: a 2-pole circuit cannot take 2 (needs 4), so it takes 3 (and 5).
    const lightsData = lights.data as unknown as { attributes: Record<string, unknown> };
    const taken4 = {
      ...lights,
      id: '00000000-0000-4000-8000-000000003406',
      data: { ...lightsData, attributes: { ...lightsData.attributes, space: 4 } },
    } as unknown as ModelObject;
    const made = createdItems(
      input({
        creates: [{ kind: 'circuit' }],
        electrical: { va: 5400, volts: 240, dedicated: true },
        objects: [wall, panel, lights, taken4],
      }),
    );
    const c = made.find((o) => o.type === 'circuit')!;
    // 5400 / 240 = 22.5 A: the smallest standard size not below it is 25 A (NE4-014).
    expect(attrs(c).attributes).toMatchObject({ space: 3, poles: 2, breaker: 25 });
  });
});

describe('EZD-3034 createdCircuitSize', () => {
  it('a range of 11,700 VA at 240 V: 48.75 A takes 50 A; a 7,392 VA cooktop at 30.8 A takes 35 A; 8.75 kW or more at least 40 A', () => {
    expect(createdCircuitSize({ va: 11700, volts: 240, dedicated: true }, 'range')).toMatchObject({
      breaker: 50,
      poles: 2,
    });
    expect(createdCircuitSize({ va: 7392, volts: 240, dedicated: true }, 'cooktop')).toMatchObject({
      breaker: 35,
    });
    expect(
      createdCircuitSize({ va: 8750, volts: 240, dedicated: true }, 'wall_oven'),
    ).toMatchObject({ breaker: 40 });
  });

  it('an electric water heater is a continuous load: 4,500 VA at 240 V is 18.75 A, at 125 % 23.4 A, so 25 A (NE4-014)', () => {
    expect(
      createdCircuitSize({ va: 4500, volts: 240, dedicated: true }, 'water_heater'),
    ).toMatchObject({
      breaker: 25,
      poles: 2,
      load: 4500,
    });
  });

  it('no electrical data gives the 20 A, 1-pole new circuit with no load', () => {
    expect(createdCircuitSize(null, 'range')).toEqual({
      breaker: 20,
      poles: 1,
      load: 0,
      wire: '12',
    });
  });
});

describe('EZD-3034 createdItemIds', () => {
  it('AC-EZD-3034-2: names every object whose sourceCabinetId is a deleted id, ignoring case', () => {
    const made = createdItems(input());
    const entries = [wall, panel, lights, input().appliance, ...made].map(
      (o) => [o.id, o] as const,
    );
    expect(createdItemIds(entries, [DW.toUpperCase()]).sort()).toEqual(
      made.map((o) => o.id).sort(),
    );
    expect(createdItemIds(entries, [WALL])).toEqual([]);
    expect(createdItemIds(entries, [])).toEqual([]);
  });
});

describe('EZD-3034 createdItemsFollow', () => {
  it('AC-EZD-3034-4: moving the dishwasher 24" along its wall moves its receptacle, supply and drain 24" the same way', () => {
    const dw = input().appliance;
    const made = createdItems(input());
    const before = [wall, panel, lights, dw, ...made];
    const r = moveSelection(before, [DW], { x: 24, y: 0 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const follow = createdItemsFollow(before, r.changed);
    expect(follow.map((o) => o.type).sort()).toEqual(['device', 'utility_point', 'utility_point']);
    const rec = follow.find((o) => o.type === 'device')! as Extract<
      ModelObject,
      { type: 'device' }
    >;
    expect(rec.data.geometry.host).toMatchObject({ wallId: WALL, offset: 84, height: 48 });
    expect(devicePlanPoint(rec, [wall])).toEqual({ x: 84, y: 0 });
    for (const p of follow.filter((o) => o.type === 'utility_point'))
      expect((p as Extract<ModelObject, { type: 'utility_point' }>).data.geometry.point).toEqual({
        x: 84,
        y: 0,
      });
    expect(follow.every(parses)).toBe(true);
  });

  it('a created item the user deleted by hand stays deleted; one moved with the appliance is left as moved', () => {
    const dw = input().appliance;
    const made = createdItems(input());
    const water = made.find((o) => o.type === 'utility_point')!;
    const before = [wall, panel, lights, dw, ...made.filter((o) => o.id !== water.id)];
    const r = moveSelection(before, [DW], { x: 24, y: 0 });
    if (!r.ok) throw new Error('move refused');
    const follow = createdItemsFollow(before, r.changed);
    expect(follow.some((o) => o.id === water.id)).toBe(false);
    const drain = made.filter((o) => o.type === 'utility_point')[1]!;
    expect(
      createdItemsFollow(before, r.changed, new Set([drain.id])).some((o) => o.id === drain.id),
    ).toBe(false);
  });
});
