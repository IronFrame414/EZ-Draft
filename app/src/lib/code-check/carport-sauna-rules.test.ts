// EZD-651 (AC-EZD-651-1 to -3; phase-57 EZD-651; vault/build/assumptions/EZD-651.md): Carport and Sauna rooms and
// their code rules, run through the app's own registry. Expected numbers come from the acceptance criteria and each
// rule's catalog check text (vault/spec/code-rules.json): R3-076 "open on at least two sides"; R3-070 60 in.
// The carport is 20 ft x 20 ft (240" x 240"), outline corners (0,0), (240,0), (240,240), (0,240).
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  ROOM_TYPES,
  parseStoredObject,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { roomObj, uid, wallObj, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../server/messages/catalogs/en';
import { CARPORT_MIN_OPEN_SIDES, carportOpenSides } from './carport-sauna-rules';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
type Values = Record<string, unknown>;
type RoomObject = Extract<ModelObject, { type: 'room' }>;

function run(objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const RING: Point[] = [
  { x: 0, y: 0 },
  { x: 240, y: 0 },
  { x: 240, y: 240 },
  { x: 0, y: 240 },
];
const ROOM = uid(100);
const HEATER = uid(300);

// Wall n (1 to 4) runs along outline edge n: 1 south, 2 east, 3 north, 4 west.
const wall = (n: number, status = 'existing'): ModelObject => {
  const w = wallObj(uid(n), RING[n - 1] as Point, RING[n % 4] as Point, 'right');
  return { ...w, data: { ...w.data, status } } as ModelObject;
};
function room(roomType: string | null, o: { status?: string; code?: Values; ring?: Point[] } = {}): RoomObject {
  const r = roomObj(ROOM, o.ring ?? RING, 'Room');
  return {
    ...r,
    data: {
      ...r.data,
      status: o.status ?? 'existing',
      attributes: { ...r.data.attributes, roomType },
      ...(o.code ? { code: o.code } : {}),
    },
  } as RoomObject;
}
const saunaHeater = (fuel: string | null | undefined, status = 'new'): ModelObject =>
  ({
    id: HEATER,
    type: 'hvac',
    data: {
      geometry: { center: { x: 120, y: 120 }, axis: { x: 1, y: 0 } },
      status,
      level: F1,
      attributes: { kind: 'sauna_heater', width: 16, depth: 12, ...(fuel === undefined ? {} : { fuel }) },
    },
  }) as unknown as ModelObject;
const gasPoint = (serves: string): ModelObject =>
  ({
    id: uid(301),
    type: 'utility_point',
    data: {
      geometry: { point: { x: 100, y: 100 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'gas', volts: null, amps: null, servesObjectId: serves },
    },
  }) as unknown as ModelObject;

describe('EZD-651 AC-EZD-651-1 R3-076 carport enclosure becomes a garage', () => {
  // The carport being enclosed: its third wall is the New one.
  const threeWalls = () => [wall(1), wall(2), wall(3, 'new'), room('carport')];
  const twoWalls = () => [wall(1), wall(2), room('carport')];
  const yes = { change_of_use: true };

  it('the number is the catalog check text: open on at least two sides', () => {
    expect(CARPORT_MIN_OPEN_SIDES).toBe(2);
  });

  it('with change of use yes, walls along three of four edges (one open side) warns', () => {
    expect(of(run(threeWalls(), yes), 'R3-076')).toEqual([
      expect.objectContaining({
        status: 'fail',
        severity: 'warning',
        objectId: ROOM,
        values: { openSides: 1, required: 2 },
        section: 'R309.2',
      }),
    ]);
    expect(of(run(threeWalls(), yes, FBC8), 'R3-076')).toHaveLength(1);
  });

  it('with change of use yes, walls along two edges (two open sides) passes', () => {
    expect(of(run(twoWalls(), yes), 'R3-076')).toEqual([]);
  });

  it('with change of use no or not set, R3-076 does not run', () => {
    expect(of(run(threeWalls(), { change_of_use: false }), 'R3-076')).toEqual([]);
    expect(of(run(threeWalls()), 'R3-076')).toEqual([]);
  });

  it('runs only on Carport rooms', () => {
    expect(of(run([wall(1), wall(2), wall(3, 'new'), room('garage')], yes), 'R3-076')).toEqual([]);
    expect(of(run([wall(1), wall(2), wall(3, 'new'), room(null)], yes), 'R3-076')).toEqual([]);
  });

  it('open sides are the outline sides with no Existing or New wall along them, worked out', () => {
    const count = (objects: ModelObject[]) => carportOpenSides(room('carport'), { objects });
    expect(count([])).toBe(4);
    expect(count([wall(1)])).toBe(3);
    expect(count([wall(1), wall(2)])).toBe(2);
    expect(count([wall(1), wall(2), wall(3, 'new')])).toBe(1);
    expect(count([wall(1), wall(2), wall(3), wall(4)])).toBe(0);
    // A Demo wall is not a wall along the edge.
    expect(count([wall(1), wall(2), wall(3, 'demo'), wall(4, 'demo')])).toBe(2);
    // A wall on another floor does not count.
    const upstairs = wallObj(uid(9), RING[2] as Point, RING[3] as Point, 'right', uid(999)) as ModelObject;
    expect(count([wall(1), wall(2), upstairs])).toBe(2);
    // A wall that only crosses a corner (perpendicular to the edge) is not along it.
    const stub = wallObj(uid(8), { x: 0, y: 240 }, { x: 0, y: 300 }, 'right') as ModelObject;
    expect(count([wall(1), wall(2), stub])).toBe(2);
  });

  it('an edge drawn as two segments in one line is one side', () => {
    const ring: Point[] = [RING[0] as Point, { x: 120, y: 0 }, ...RING.slice(1)];
    const carport = room('carport', { ring });
    expect(carportOpenSides(carport, { objects: [] })).toBe(4);
    // A wall along half of the south side closes that side.
    const half = wallObj(uid(7), { x: 0, y: 0 }, { x: 120, y: 0 }, 'right') as ModelObject;
    expect(carportOpenSides(carport, { objects: [half] })).toBe(3);
  });
});

describe('EZD-651 AC-EZD-651-2 M-102 and G-082 sauna heaters', () => {
  const sauna = (...more: ModelObject[]) => [wall(1), wall(2), wall(3), wall(4), room('sauna'), ...more];
  const reminders = (r: CheckResult[], id: string) => of(r, id).filter((x) => x.status === 'reminder');

  it('M-102 appears once for a New electric sauna heater in a Sauna room, and G-082 does not', () => {
    for (const edition of [FBC8, FBC9]) {
      const r = run(sauna(saunaHeater('electric')), {}, edition);
      expect(reminders(r, 'M-102')).toEqual([
        expect.objectContaining({ objectId: HEATER, section: 'M1902.1', type: 'reminder' }),
      ]);
      expect(of(r, 'G-082')).toEqual([]);
    }
  });

  it('G-082 appears once for a New gas-fired sauna heater (natural gas or LP), and M-102 does not', () => {
    for (const fuel of ['natural_gas', 'lp']) {
      const r = run(sauna(saunaHeater(fuel)));
      expect(reminders(r, 'G-082'), fuel).toEqual([
        expect.objectContaining({ objectId: HEATER, section: 'G2440.1', type: 'reminder' }),
      ]);
      expect(of(r, 'M-102'), fuel).toEqual([]);
    }
    expect(reminders(run(sauna(saunaHeater('natural_gas')), {}, FBC8), 'G-082')).toHaveLength(1);
  });

  it('neither appears with no sauna heater', () => {
    const r = run(sauna());
    expect(of(r, 'M-102')).toEqual([]);
    expect(of(r, 'G-082')).toEqual([]);
  });

  it('neither appears for an Existing sauna heater', () => {
    for (const fuel of ['electric', 'natural_gas']) {
      const r = run(sauna(saunaHeater(fuel, 'existing')));
      expect(of(r, 'M-102'), fuel).toEqual([]);
      expect(of(r, 'G-082'), fuel).toEqual([]);
    }
  });

  it('M-102 needs the Sauna room: an electric sauna heater in a Bath room brings none', () => {
    const bath = [wall(1), wall(2), wall(3), wall(4), room('bath'), saunaHeater('electric')];
    expect(of(run(bath), 'M-102')).toEqual([]);
  });

  it('a sauna heater with no fuel set is gas-fired only when a gas utility point serves it', () => {
    for (const fuel of [null, undefined]) {
      const bare = run(sauna(saunaHeater(fuel)));
      expect(of(bare, 'M-102')).toEqual([]);
      expect(of(bare, 'G-082')).toEqual([]);
      const served = run(sauna(saunaHeater(fuel), gasPoint(HEATER)));
      expect(reminders(served, 'G-082')).toHaveLength(1);
      expect(of(served, 'M-102')).toEqual([]);
    }
  });

  it('none of the three ids is in the Not checked line', () => {
    for (const edition of [FBC8, FBC9]) {
      const ids = notCheckedRuleIds(edition);
      for (const id of ['R3-076', 'M-102', 'G-082']) expect(ids, `${id} ${edition}`).not.toContain(id);
    }
  });
});

describe('EZD-651 AC-EZD-651-3 Carport and Sauna room types', () => {
  it('are in the room type list, before Other, with their names', () => {
    expect(ROOM_TYPES).toContain('carport');
    expect(ROOM_TYPES).toContain('sauna');
    // EZD-665 (Q-0791): Porch or lanai, Sunroom and Foyer come after them, still before Other.
    expect(ROOM_TYPES.slice(-6)).toEqual(['carport', 'sauna', 'porch_lanai', 'sunroom', 'foyer', 'other']);
    expect(en['office.left_panel.room_type.carport']).toBe('Carport');
    expect(en['office.left_panel.room_type.sauna']).toBe('Sauna');
  });

  it('are saved and reloaded on the room', () => {
    for (const roomType of ['carport', 'sauna'] as const) {
      const made = room(roomType);
      // Saved as the stored row's JSON, then read back the way a project loads.
      const stored = JSON.parse(
        JSON.stringify({ id: made.id, type: made.type, schema_version: CURRENT_SCHEMA_VERSION, data: made.data }),
      ) as Parameters<typeof parseStoredObject>[0];
      const reloaded = parseStoredObject(stored);
      expect(reloaded.ok, roomType).toBe(true);
      if (!reloaded.ok || reloaded.object.type !== 'room') throw new Error('not a room');
      expect(reloaded.object.data.attributes.roomType).toBe(roomType);
      expect(reloaded.object).toEqual(made);
    }
  });
});

describe('EZD-651 rules widened to saunas and carports', () => {
  const opening = (kind: 'window' | 'door', sill: number, code?: Values): ModelObject =>
    ({
      id: uid(200),
      type: 'opening',
      data: {
        geometry: { center: { x: 120, y: -2 }, hostWallId: uid(1), axis: null },
        status: 'new',
        level: F1,
        attributes: {
          kind,
          width: 36,
          height: 48,
          roughOpening: { width: 38, height: 50 },
          sillHeight: sill,
          swing: kind === 'door' ? 'left' : null,
          hand: kind === 'door' ? 'left' : null,
          impactRating: 'not_rated',
          shutterType: null,
          roughOpeningMode: 'auto',
        },
        ...(code ? { code } : {}),
      },
    }) as unknown as ModelObject;
  const walled = (roomType: string, ...more: ModelObject[]) => [
    wall(1),
    wall(2),
    wall(3),
    wall(4),
    room(roomType, { status: 'new' }),
    ...more,
  ];

  it('R3-070: a New window in a Sauna room wall with its bottom edge under 60 in. needs safety glazing', () => {
    const at = (roomType: string, sill: number, glazing?: string) =>
      of(run(walled(roomType, opening('window', sill, glazing ? { glazing_type: glazing } : undefined))), 'R3-070');
    expect(at('sauna', 36, 'annealed')).toEqual([expect.objectContaining({ status: 'fail', objectId: uid(200) })]);
    expect(at('sauna', 36, 'tempered')).toEqual([]);
    expect(at('sauna', 36)).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazing type' })]);
    // 60 in. above the floor is not "less than 60 in.".
    expect(at('sauna', 60, 'annealed')).toEqual([]);
    // No tub, shower or sauna: not a wet location.
    expect(at('living', 36, 'annealed')).toEqual([]);
  });

  it('R3-077: a Carport room in the work in a flood hazard area, with change of use yes', () => {
    const flood = { change_of_use: true, flood_zone: 'ae', base_flood_elevation: 8 };
    const at = (code: Values, project: Values) => of(run(walled('carport').map((o) => (o.id === ROOM ? room('carport', { status: 'new', code }) : o)), project), 'R3-077');
    expect(at({ floor_elevation: 7 }, flood)).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM, values: { floorFt: 7, baseFloodFt: 8 } }),
    ]);
    expect(at({ floor_elevation: 8 }, flood)).toEqual([]);
    expect(at({}, flood)).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Floor elevation' })]);
    // Its catalog trigger is change-of-use: with change of use no it does not run.
    expect(at({ floor_elevation: 7 }, { ...flood, change_of_use: false })).toEqual([]);
    expect(at({ floor_elevation: 7 }, { flood_zone: 'ae', base_flood_elevation: 8 })).toEqual([]);
  });

  it('M-017: a New appliance in a Carport room is protected from vehicles', () => {
    const dryer = (code?: Values): ModelObject =>
      ({
        id: uid(400),
        type: 'fixture',
        data: {
          geometry: { center: { x: 120, y: 120 }, axis: { x: 1, y: 0 } },
          status: 'new',
          level: F1,
          attributes: { kind: 'dryer', width: 27, depth: 30 },
          ...(code ? { code } : {}),
        },
      }) as unknown as ModelObject;
    const at = (roomType: string, code?: Values) => of(run(walled(roomType, dryer(code))), 'M-017');
    expect(at('carport', { impact_protection: false })).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(400) }),
    ]);
    expect(at('carport', { impact_protection: true })).toEqual([]);
    expect(at('carport')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Vehicle impact protection' }),
    ]);
    expect(at('laundry', { impact_protection: false })).toEqual([]);
  });
});
