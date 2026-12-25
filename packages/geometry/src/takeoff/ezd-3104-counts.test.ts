// EZD-3104 (2.5D build spec "Takeoff > Finish and fixture quantities": "Cabinets: count by code, with where each sits",
// "Devices and connections: count by type, including those created by appliances", "Plumbing fixtures: count by type";
// AC-EZD-3104-1 to -4; vault/build/assumptions/EZD-3104.md). Expected counts are the ACs' and the sample model's
// ("North wall run: B18, RNG30, B18, DW24, SB36, B18, with wall cabinets W1830, W1830, W2430, W1830. East wall: REF36
// with W3615 over it, and T2484. Island: B24, DB24, B24.").
import { describe, expect, it } from 'vitest';
import { createdItemIds, createdItems } from '../cabinets/created-items';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
} from '../schema';
import { LEVEL_1, wallObj } from '../walls/test-utils/fixtures';
import {
  countTakeoff,
  takeoffCabinetKey,
  type TakeoffCountLine,
  type TakeoffCountSettings,
} from './counts';

const SETTINGS: TakeoffCountSettings = { countertopWaste: null, wireSlack: 15 };
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const parse = (stored: readonly StoredObject[]): ModelObject[] =>
  stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`fixture object ${o.id} does not parse`);
    return r.object;
  });
const stored = (o: ModelObject): StoredObject =>
  ({
    id: o.id,
    type: o.type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data: o.data,
  }) as StoredObject;
const valid = (objects: readonly ModelObject[]) => parse(objects.map(stored));

const qtyOf = (lines: readonly TakeoffCountLine[], item: string, key: string) =>
  lines.filter((l) => l.item === item && l.key === key).reduce((s, l) => s + l.qty, 0);

describe('EZD-3104 AC-EZD-3104-1: cabinets count by code and where each sits', () => {
  const objects = parse(sampleKitchenModel());
  const runs = objects.filter(
    (o): o is Extract<ModelObject, { type: 'cabinet_run' }> => o.type === 'cabinet_run',
  );
  const runNamed = (name: string) => runs.find((r) => r.data.attributes.name === name)!;
  const north = runNamed('North wall').data.geometry.hostWallId!;
  const east = runNamed('Refrigerator').data.geometry.hostWallId!;
  const island = runNamed('Island').id;

  it('the sample kitchen gives one line per code on each wall or run, naming that wall or run', () => {
    const lines = countTakeoff(objects, SETTINGS).filter((l) => l.item === 'cabinet');
    const got = lines.map((l) => [l.key, l.qty]).sort();
    const want: [string, number][] = [
      [takeoffCabinetKey('B18', 'north', north), 3],
      [takeoffCabinetKey('RNG30', 'north', north), 1],
      [takeoffCabinetKey('DW24', 'north', north), 1],
      [takeoffCabinetKey('SB36', 'north', north), 1],
      [takeoffCabinetKey('W1830', 'north', north), 3],
      [takeoffCabinetKey('W2430', 'north', north), 1],
      [takeoffCabinetKey('REF36', 'east', east), 1],
      [takeoffCabinetKey('W3615', 'east', east), 1],
      [takeoffCabinetKey('T2484', 'east', east), 1],
      [takeoffCabinetKey('B24', 'island', island), 2],
      [takeoffCabinetKey('DB24', 'island', island), 1],
    ];
    expect(got).toEqual(want.sort());
    // The east wall's two runs (the refrigerator and the pantry) are one wall: one line per code on it.
    expect(runNamed('Pantry').data.geometry.hostWallId).toBe(east);
    for (const l of lines) expect(l.trade).toBe('cabinets');
  });

  it('the key reads code|where:host id', () => {
    expect(takeoffCabinetKey('B18', 'north', north.toUpperCase())).toBe(
      `B18|north:${north.toLowerCase()}`,
    );
  });

  it('the same code on a wall and on the island gives two lines', () => {
    const lines = countTakeoff(objects, SETTINGS).filter((l) => l.item === 'cabinet');
    const b = lines.filter((l) => l.key.split('|')[0] === 'B18' || l.key.split('|')[0] === 'B24');
    expect(b.map((l) => l.key.split('|')[1]!.split(':')[0]).sort()).toEqual(['island', 'north']);
  });
});

// One wall (0,0) to (144,0), 4 1/2" thick to its right, so its left face is its line and the room side is north; the
// dishwasher stands against it, centred at x 60 (as created-items.test.ts).
const WALL = uid(0x3104_01);
const DW = uid(0x3104_02);
const PANEL = uid(0x3104_03);
const wall = wallObj(WALL, { x: 0, y: 0 }, { x: 144, y: 0 }, { thicknessSide: 'right' });
const panel = {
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
const fixture = (id: string, kind: string, x: number, y: number) =>
  ({
    id,
    type: 'fixture',
    data: {
      geometry: { center: { x, y }, axis: { x: -1, y: 0 } },
      status: 'new',
      level: LEVEL_1,
      attributes: { kind, width: 24, depth: 24, catalogItemId: null },
    },
  }) as ModelObject;
const device = (
  n: number,
  kind: string,
  host: 'wall' | 'floor',
  x: number,
  status: 'new' | 'existing' | 'demo' = 'new',
) =>
  ({
    id: uid(n),
    type: 'device',
    data: {
      geometry: {
        point: { x, y: host === 'wall' ? 0 : 60 },
        host:
          host === 'wall'
            ? { kind: 'wall', wallId: WALL, side: 'left', offset: x, height: 16 }
            : { kind: 'floor' },
      },
      status,
      level: LEVEL_1,
      attributes: { kind },
    },
  }) as ModelObject;

describe('EZD-3104 AC-EZD-3104-2: an appliance’s created items count like any other', () => {
  it('placing one dishwasher adds 1 to the dedicated connection, supply and drain lines; removing it takes all three away', () => {
    // A dedicated receptacle and a water and drain point drawn by hand are already there.
    const hand = (n: number, kind: 'water' | 'drain') =>
      ({
        id: uid(n),
        type: 'utility_point',
        data: {
          geometry: { point: { x: 120, y: 0 } },
          status: 'new',
          level: LEVEL_1,
          attributes: { kind, volts: null, amps: null, servesObjectId: null },
        },
      }) as ModelObject;
    const base = valid([
      wall,
      panel,
      device(0x10, 'receptacle_dedicated', 'wall', 110),
      hand(0x11, 'water'),
      hand(0x12, 'drain'),
    ]);
    let n = 0;
    const appliance = fixture(DW, 'dishwasher', 60, 12) as Extract<
      ModelObject,
      { type: 'fixture' }
    >;
    const made = createdItems({
      appliance,
      creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
      electrical: { va: 1200, volts: 120, dedicated: true },
      objects: base,
      circuitName: 'Dishwasher',
      newId: () => uid(0x20 + ++n),
      status: 'new',
    });
    const placed = valid([...base, appliance, ...made]);
    const before = countTakeoff(base, SETTINGS);
    const after = countTakeoff(placed, SETTINGS);
    expect(qtyOf(before, 'device', 'receptacle_dedicated')).toBe(1);
    expect(qtyOf(after, 'device', 'receptacle_dedicated')).toBe(2);
    expect(qtyOf(before, 'connection', 'water')).toBe(1);
    expect(qtyOf(after, 'connection', 'water')).toBe(2);
    expect(qtyOf(before, 'connection', 'drain')).toBe(1);
    expect(qtyOf(after, 'connection', 'drain')).toBe(2);
    // The supply and drain are the plumber's; the dedicated receptacle the electrician's.
    expect(after.find((l) => l.item === 'connection' && l.key === 'water')!.trade).toBe('fixtures');
    expect(after.find((l) => l.item === 'device' && l.key === 'receptacle_dedicated')!.trade).toBe(
      'electrical',
    );

    const gone = new Set([
      DW,
      ...createdItemIds(
        placed.map((o) => [o.id, o] as const),
        [DW],
      ),
    ]);
    const removed = countTakeoff(
      placed.filter((o) => !gone.has(o.id)),
      SETTINGS,
    );
    expect(qtyOf(removed, 'device', 'receptacle_dedicated')).toBe(1);
    expect(qtyOf(removed, 'connection', 'water')).toBe(1);
    expect(qtyOf(removed, 'connection', 'drain')).toBe(1);
  });

  it('an ice maker box an appliance creates is a device line', () => {
    let n = 0;
    const appliance = fixture(DW, 'refrigerator', 60, 12) as Extract<
      ModelObject,
      { type: 'fixture' }
    >;
    const made = createdItems({
      appliance,
      creates: [{ kind: 'ice_maker_box' }, { kind: 'gas' }],
      electrical: null,
      objects: [wall],
      circuitName: 'Refrigerator',
      newId: () => uid(0x40 + ++n),
      status: 'new',
    });
    const lines = countTakeoff(valid([wall, appliance, ...made]), SETTINGS);
    expect(qtyOf(lines, 'device', 'ice_maker_box')).toBe(1);
    expect(qtyOf(lines, 'connection', 'gas')).toBe(1);
  });
});

describe('EZD-3104 AC-EZD-3104-3: devices count by type, Demo not counted', () => {
  it('two GFCI receptacles, a receptacle, a wall sconce and a floor receptacle give four lines of 2, 1, 1 and 1', () => {
    const objects = valid([
      wall,
      device(0x51, 'receptacle_gfci', 'wall', 20),
      device(0x52, 'receptacle_gfci', 'wall', 40),
      device(0x53, 'receptacle_duplex', 'wall', 60),
      device(0x54, 'wall_sconce', 'wall', 80),
      device(0x55, 'receptacle_floor', 'floor', 70),
      device(0x56, 'receptacle_duplex', 'wall', 100, 'demo'),
    ]);
    const lines = countTakeoff(objects, SETTINGS).filter((l) => l.item === 'device');
    expect(lines.map((l) => [l.key, l.qty, l.sourceIds.length]).sort()).toEqual(
      [
        ['receptacle_gfci', 2, 2],
        ['receptacle_duplex', 1, 1],
        ['wall_sconce', 1, 1],
        ['receptacle_floor', 1, 1],
      ].sort(),
    );
    expect(lines.flatMap((l) => l.sourceIds)).not.toContain(uid(0x56));
  });
});

describe('EZD-3104 AC-EZD-3104-4: plumbing fixtures count by type', () => {
  it('a sink and a toilet give two fixture lines of 1 each', () => {
    const objects = valid([
      wall,
      fixture(uid(0x61), 'sink', 30, 12),
      fixture(uid(0x62), 'toilet', 100, 14),
    ]);
    const lines = countTakeoff(objects, SETTINGS).filter((l) => l.item === 'fixture');
    expect(lines.map((l) => [l.key, l.qty]).sort()).toEqual([
      ['sink', 1],
      ['toilet', 1],
    ]);
    for (const l of lines) expect(l.trade).toBe('fixtures');
  });
});
