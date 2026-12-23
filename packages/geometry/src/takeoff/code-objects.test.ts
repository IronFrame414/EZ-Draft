// EZD-2033 (Q-0912, Q-0789; AC-EZD-2033-1, AC-EZD-2033-2; 09i "Cabinets, fixtures, devices | Counts by code or size,
// by type"; vault/build/assumptions/EZD-2033.md): the takeoff gives one EA count line for each phase 57 object type
// and kind that is placed New, split by room as fixtures are, and no line for a kind with nothing placed. Expected
// lines are counted by hand from the objects written here, never from running the code.
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
} from '../schema';
import samples from '../schema/samples/v8.json';
import { countTakeoff, takeoff, type TakeoffCountLine } from './index';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const L = uid(1);
const SETTINGS = { countertopWaste: null, wireSlack: null } as const;

type Raw = { id: string; type: string; schema_version: number; data: Record<string, unknown> };
const SAMPLES = (samples as unknown as { objects: Raw[] }).objects;
const template = (type: string, kind?: string): Raw => {
  const found = SAMPLES.find(
    (o) =>
      o.type === type &&
      (kind === undefined || (o.data.attributes as { kind?: string }).kind === kind),
  );
  if (found === undefined) throw new Error(`no sample ${type} ${kind ?? ''}`);
  return found;
};

type Status = 'new' | 'existing' | 'demo';
// A copy of the sample of `type` (and `kind`) with its own id, on level L, at `status`, with `geometry` and
// `attributes` merged over the sample's.
function obj(
  n: number,
  type: string,
  opts: {
    kind?: string;
    status?: Status;
    geometry?: Record<string, unknown>;
    attributes?: Record<string, unknown>;
  } = {},
): Raw {
  const t = template(type, opts.kind);
  const data = structuredClone(t.data) as {
    geometry: Record<string, unknown>;
    attributes: Record<string, unknown>;
  } & Record<string, unknown>;
  return {
    id: uid(n),
    type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      ...data,
      level: L,
      status: opts.status ?? 'new',
      geometry: { ...data.geometry, ...opts.geometry },
      attributes: { ...data.attributes, ...opts.attributes },
    },
  };
}

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const room = (n: number, name: string, boundary: { x: number; y: number }[]): Raw => {
  const r = obj(n, 'room', { status: 'existing', geometry: { boundary } });
  (r.data.attributes as Record<string, unknown>).name = name;
  return r;
};

const parse = (objects: Raw[]): ModelObject[] =>
  objects.map((o) => {
    const r = parseStoredObject(o as unknown as StoredObject);
    if (!r.ok) throw new Error(`${o.type} ${o.id} ${r.issue.issue}`);
    return r.object;
  });

const PHASE_57 = (l: { item: string }) => l.item === 'fixture' || l.item === 'code_object';
const ea = (l: TakeoffCountLine) => [l.roomName, l.item, l.key, l.unit, l.qty, l.sourceIds];

// Three rooms side by side: Bath (0,0)-(120,96), Laundry (200,0)-(320,96), Hall (400,0)-(640,96).
const BATH = room(0x10, 'Bath', rect(0, 0, 120, 96));
const LAUNDRY = room(0x11, 'Laundry', rect(200, 0, 320, 96));
const HALL = room(0x12, 'Hall', rect(400, 0, 640, 96));

describe('EZD-2033 phase 57 object count lines', () => {
  it('AC-EZD-2033-2: 2 stairs, 1 skylight and 3 floor drains (2 Bath, 1 Laundry) give Stair 2, Skylight 1 and Floor drain 3 by room, New only', () => {
    const drain = (n: number, x: number, status: Status = 'new') =>
      obj(n, 'fixture', { kind: 'floor_drain', status, geometry: { center: { x, y: 48 } } });
    const objects = parse([
      BATH,
      LAUNDRY,
      HALL,
      // New: counted.
      drain(0x20, 30),
      drain(0x21, 90),
      drain(0x22, 260),
      obj(0x30, 'stair', { geometry: { point: { x: 450, y: 20 } } }),
      obj(0x31, 'stair', { geometry: { point: { x: 560, y: 20 } } }),
      obj(0x40, 'skylight', { kind: 'skylight', geometry: { center: { x: 60, y: 30 } } }),
      // Existing and Demo: never counted, as fixtures (EZD-1611b counts New only).
      drain(0x23, 100, 'existing'),
      drain(0x24, 300, 'demo'),
      obj(0x32, 'stair', { status: 'existing', geometry: { point: { x: 600, y: 20 } } }),
      obj(0x33, 'stair', { status: 'demo', geometry: { point: { x: 620, y: 20 } } }),
      obj(0x41, 'skylight', { kind: 'skylight', status: 'existing', geometry: { center: { x: 250, y: 30 } } }),
    ]);
    const lines = countTakeoff(objects, SETTINGS, { scope: 'new' }).filter(PHASE_57);
    // Bath: floor drains 0x20 and 0x21, then (Fixtures, after the fixture kinds) the skylight. Laundry: drain 0x22.
    // Hall: stairs 0x30 and 0x31. Floor drain 2 + 1 = 3.
    expect(lines.map(ea)).toEqual([
      ['Bath', 'fixture', 'floor_drain', 'EA', 2, [uid(0x20), uid(0x21)]],
      ['Bath', 'code_object', 'skylight', 'EA', 1, [uid(0x40)]],
      ['Laundry', 'fixture', 'floor_drain', 'EA', 1, [uid(0x22)]],
      ['Hall', 'code_object', 'stair', 'EA', 2, [uid(0x30), uid(0x31)]],
    ]);
    for (const l of lines) {
      expect(l.trade).toBe('fixtures');
      expect(l.waste).toBeNull();
      expect(l.count).toBeNull();
      expect(l.total).toBe(l.qty);
    }
  });

  it('AC-EZD-2033-1: one EA line for every phase 57 type and kind placed, in the takeoff list order', () => {
    // One New object of each, all inside the Hall (400,0)-(640,96) on level L.
    const at = { x: 500, y: 48 };
    const hvacKinds = [
      'gas_furnace',
      'oil_furnace',
      'boiler',
      'gas_wall_furnace',
      'oil_wall_furnace',
      'unvented_gas_heater',
      'gas_unit_heater',
      'infrared_heater',
      'solid_fuel_stove',
      'fireplace_stove',
      'sauna_heater',
      'generator',
    ];
    const valveKinds = ['rpz', 'double_check', 'pvb', 'avb', 'mixing', 'gas_regulator', 'backwater', 'aav'];
    const backflow = ['rpz', 'double_check', 'pvb', 'avb'];
    // The Hall's bottom wall, (400,0)-(640,0), hosting the garage door and the glass block window.
    const hallWall = obj(0x50, 'wall', {
      status: 'existing',
      geometry: { start: { x: 400, y: 0 }, end: { x: 640, y: 0 } },
    });
    const window = obj(0x51, 'opening', { kind: 'window' });
    Object.assign(window.data.geometry as object, { center: { x: 420, y: 0 }, hostWallId: uid(0x50) });
    Object.assign(window.data.attributes as object, {
      infill: 'glass_block',
      glassBlockUnit: { unitType: 'standard', thickness: 3.875 },
    });
    const garage = obj(0x52, 'opening', { kind: 'garage_door' });
    Object.assign(garage.data.geometry as object, { center: { x: 560, y: 0 }, hostWallId: uid(0x50) });
    const placed: Raw[] = [
      HALL,
      hallWall,
      window,
      garage,
      // A glass block wall across the Hall, (450,0)-(450,96): its middle (450,48) is inside.
      obj(0x53, 'wall', {
        geometry: { start: { x: 450, y: 0 }, end: { x: 450, y: 96 } },
        attributes: {
          thickness: 3.875,
          layers: [{ material: 'glass_block', thickness: 3.875 }],
          glassBlockUnit: { unitType: 'standard', thickness: 3.875 },
        },
      }),
      obj(0x60, 'stair', { geometry: { point: at } }),
      obj(0x61, 'guard', { geometry: { points: [{ x: 420, y: 20 }, { x: 420, y: 80 }, { x: 600, y: 80 }] } }),
      obj(0x62, 'ramp', { geometry: { boundary: rect(500, 10, 536, 70) } }),
      obj(0x63, 'loft', { geometry: { boundary: rect(410, 10, 630, 90) } }),
      obj(0x64, 'skylight', { kind: 'skylight', geometry: { center: at } }),
      obj(0x65, 'skylight', { kind: 'skylight', geometry: { center: at }, attributes: { kind: 'tubular' } }),
      obj(0x66, 'fireplace', { geometry: { center: at }, attributes: { construction: 'masonry' } }),
      obj(0x67, 'fireplace', { geometry: { center: at }, attributes: { construction: 'factory_built' } }),
      obj(0x68, 'fireplace', { geometry: { center: at }, attributes: { construction: 'masonry_heater' } }),
      ...hvacKinds.map((k, i) => obj(0x70 + i, 'hvac', { kind: k, geometry: { center: at } })),
      obj(0x80, 'pool', { kind: 'spa', geometry: { boundary: rect(560, 10, 620, 70) }, attributes: { kind: 'pool' } }),
      obj(0x81, 'pool', { kind: 'spa', geometry: { boundary: rect(560, 10, 620, 70) } }),
      ...valveKinds.map((k, i) =>
        obj(0x90 + i, 'valve', {
          kind: 'rpz',
          geometry: { point: at },
          attributes: { kind: k, serves: backflow.includes(k) ? 'potable' : null },
        }),
      ),
      obj(0xa0, 'fixture', { kind: 'floor_drain', geometry: { center: at } }),
      // Not phase 57 kinds: a New supply register and a New plain window give no line here.
      obj(0xa1, 'hvac', { kind: 'supply', geometry: { center: at } }),
      (() => {
        const w = obj(0xa2, 'opening', { kind: 'window' });
        Object.assign(w.data.geometry as object, { center: { x: 600, y: 0 }, hostWallId: uid(0x50) });
        return w;
      })(),
    ];
    const lines = countTakeoff(parse(placed), SETTINGS, { scope: 'new' }).filter(PHASE_57);
    expect(lines.every((l) => l.roomName === 'Hall' && l.unit === 'EA' && l.qty === 1)).toBe(true);
    expect(lines.map((l) => [l.item, l.key])).toEqual([
      ['fixture', 'floor_drain'],
      ['code_object', 'stair'],
      ['code_object', 'guard'],
      ['code_object', 'ramp'],
      ['code_object', 'loft'],
      ['code_object', 'skylight'],
      ['code_object', 'tubular_skylight'],
      ['code_object', 'garage_door'],
      ['code_object', 'glass_block_wall'],
      ['code_object', 'glass_block_window'],
      ['code_object', 'masonry_fireplace'],
      ['code_object', 'factory_built_fireplace'],
      ['code_object', 'masonry_heater'],
      ...hvacKinds.map((k) => ['code_object', k]),
      ['code_object', 'pool'],
      ['code_object', 'spa'],
      ...valveKinds.map((k) => ['code_object', k]),
    ]);
    const byKey = new Map(lines.map((l) => [l.key, l.sourceIds]));
    expect(byKey.get('garage_door')).toEqual([uid(0x52)]);
    expect(byKey.get('glass_block_window')).toEqual([uid(0x51)]);
    expect(byKey.get('glass_block_wall')).toEqual([uid(0x53)]);
  });

  it('a wall-hosted garage door goes to the room beside its wall; a guard to the room halfway along it', () => {
    // The Bath's top wall (0,96)-(120,96), 4.5" thick, with the garage door's centre on its line at (60,96): the
    // point just off its left face, 96 + 2.25 + 1 = 99.25, is in no room, the one off its right face, 92.75, is in
    // the Bath. A guard (130,10)-(130,90)-(190,90) is 80 + 60 = 140" long; halfway, 70" along, is (130,80), between
    // the Bath and the Laundry: Not in a room.
    const wall = obj(0x50, 'wall', {
      status: 'existing',
      geometry: { start: { x: 0, y: 96 }, end: { x: 120, y: 96 } },
    });
    const door = obj(0x52, 'opening', { kind: 'garage_door' });
    Object.assign(door.data.geometry as object, { center: { x: 60, y: 96 }, hostWallId: uid(0x50) });
    const guard = obj(0x61, 'guard', {
      geometry: { points: [{ x: 130, y: 10 }, { x: 130, y: 90 }, { x: 190, y: 90 }] },
    });
    const lines = countTakeoff(parse([BATH, LAUNDRY, wall, door, guard]), SETTINGS, { scope: 'new' }).filter(PHASE_57);
    expect(lines.map((l) => [l.roomName, l.key, l.qty])).toEqual([
      ['Bath', 'garage_door', 1],
      [null, 'guard', 1],
    ]);
  });

  it('the whole takeoff carries the lines in the room’s Fixtures part', () => {
    const objects = parse([
      BATH,
      obj(0x20, 'fixture', { kind: 'floor_drain', geometry: { center: { x: 30, y: 48 } } }),
      obj(0x40, 'skylight', { kind: 'skylight', geometry: { center: { x: 60, y: 30 } } }),
    ]);
    const all = takeoff(objects, {
      ...SETTINGS,
      waste: { tile: null, drywall: null, paint: null, trim: null },
      pattern: { straight: null, diagonal: null, herringbone: null },
      tileBoxSqFt: 10,
      drywallSheetSqFt: 32,
      paintCoats: 2,
      paintSqFtPerGallon: 350,
    } as Parameters<typeof takeoff>[1], { scope: 'new' });
    const ours = all.filter(PHASE_57);
    expect(ours.map((l) => [l.roomId, l.trade, l.item, 'key' in l ? l.key : null, l.qty])).toEqual([
      [uid(0x10), 'fixtures', 'fixture', 'floor_drain', 1],
      [uid(0x10), 'fixtures', 'code_object', 'skylight', 1],
    ]);
  });
});
