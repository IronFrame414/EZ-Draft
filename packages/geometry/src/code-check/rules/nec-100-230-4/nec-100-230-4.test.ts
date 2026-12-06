// EZD-633 Code rules: NEC Art. 100-230 (4 of 4), AC-EZD-633-1..4 for the rules kept in the geometry package (NE2-127,
// 128 and 157 read the load calculation and are tested app-side in app/src/lib/code-check/rule-sets/
// nec-100-230-4.test.ts). Expected values come from the catalog's check text (vault/spec/code-rules.json NE2-117 to
// NE2-161: a 4-wire feeder; Type 1 or Type 2 SPD, 10 kA at the 2023 NEC; one to six service disconnects; the 310.12
// sizes of NE3-055: 200 A = 2/0 Cu or 4/0 Al, 100 A = 4 Cu or 2 Al) and the Settled rows of
// vault/build/assumptions/EZD-633.md and EZD-630.md, never from running the code. Model inches, y up.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F1, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult, type CodeRule } from '../../engine';
import {
  APP_RULE_IDS,
  NEC_100_230_4_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  conductorSize,
  necRuleSets100230Part4,
  necRules100230Part4,
} from './index';

type CatalogRule = {
  id: string;
  code: string;
  section_now: string;
  section_next: string;
  type: 'Automatic' | 'Needs data' | 'Reminder';
  trigger: string;
  url: string;
};
// AC-4: the range's ids are read from the catalog, never generated in sequence (EZD-630 Settled "Which rule ids each
// ticket owns": EZD-633 owns NE2-117 to NE2-161).
const CATALOG = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE2-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 117 && Number(r.id.slice(4)) <= 161);

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC8, FBC9];
const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Builders. Everything sits 100 in. off the origin.

type Status = 'new' | 'existing' | 'demo';
const O = 100;
const at = (x: number, y: number): Point => ({ x: x + O, y: y + O });
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];

function room(id: string, boundary: Point[], roomType: string | null, status: Status = 'new'): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status,
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
    },
  } as ModelObject;
}
function wall(id: string, a: Point, b: Point, code?: Record<string, unknown>): ModelObject {
  const w = wallObj(id, a, b, 'right') as ModelObject;
  if (code) (w.data as { code?: Record<string, unknown> }).code = code;
  return w;
}
const T = (wallObj(uid(9999), at(0, 0), at(10, 0)).data.attributes as { thickness: number }).thickness;

// A 120 x 120 room (x 0 to 120, y 0 to 120), walled all round, each wall's thickness outside the room.
const R1 = uid(100);
const W_BOTTOM = uid(1);
function walledRoom(roomType: string | null = 'living', status: Status = 'new', bottomCode?: Record<string, unknown>): ModelObject[] {
  return [
    room(R1, rect(0, 0, 120, 120), roomType, status),
    wall(W_BOTTOM, at(0, 0), at(120, 0), bottomCode),
    wall(uid(2), at(120, 0), at(120, 120)),
    wall(uid(3), at(120, 120), at(0, 120)),
    wall(uid(4), at(0, 120), at(0, 0)),
  ];
}

type DevOpts = { status?: Status; zone?: string; code?: Record<string, unknown> };
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.zone) attributes.zone = o.zone;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}
function zone(id: string, roomId: string, boundary: Point[]): ModelObject {
  return { id, type: 'switch_zone', data: { geometry: { roomId, boundary }, status: 'new', level: F1, attributes: { dimmer: false } } } as ModelObject;
}
const Z = uid(300);
const SW = uid(301);
// A switch on the left wall controlling a zone over the middle of the room, with a light in it.
const switchedLight = (code?: Record<string, unknown>, kind = 'switch_single'): ModelObject[] => [
  zone(Z, R1, rect(40, 40, 80, 80)),
  dev(SW, kind, at(1, 60), { zone: Z, ...(code ? { code } : {}) }),
  dev(uid(302), 'recessed_light', at(60, 60)),
];
// The same zone run out to the bottom wall, holding only a receptacle there (a switched receptacle).
const switchedReceptacle = (): ModelObject[] => [
  zone(Z, R1, rect(40, 0, 80, 30)),
  dev(SW, 'switch_single', at(1, 60), { zone: Z }),
  dev(uid(303), 'receptacle_duplex', at(60, 0)),
];

function fixture(id: string, kind: string, center: Point, code?: Record<string, unknown>, status: Status = 'new'): ModelObject {
  return {
    id,
    type: 'fixture',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status, level: F1, attributes: { kind, width: 24, depth: 24 }, ...(code ? { code } : {}) },
  } as ModelObject;
}
function hvac(id: string, kind: string, center: Point, code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'hvac',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind, width: 24, depth: 24 }, ...(code ? { code } : {}) },
  } as ModelObject;
}
function door(id: string, wallId: string, center: Point, kind: 'door' | 'garage_door' = 'door'): ModelObject {
  return {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: wallId, axis: null },
      status: 'new',
      level: F1,
      attributes: { kind, width: 36, height: 80, swing: null, hand: null },
    },
  } as unknown as ModelObject;
}

type PanelOpts = {
  status?: Status;
  point?: Point;
  parent?: string | null;
  code?: Record<string, unknown>;
  mainBreaker?: number | null;
  serviceSize?: number | null;
  loadCalc?: Record<string, unknown>;
};
const P = uid(200);
const SUB = uid(201);
function panel(o: PanelOpts = {}, id = P): ModelObject {
  return {
    id,
    type: 'panel',
    data: {
      // On the bottom wall, half an inch behind its room face (y = 0): it faces the room.
      geometry: { point: o.point ?? at(60, -0.5) },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        name: id === P ? 'Panel A' : 'Panel B',
        parentPanel: o.parent ?? null,
        serviceSize: o.serviceSize === undefined ? 200 : o.serviceSize,
        mainBreaker: o.mainBreaker === undefined ? 200 : o.mainBreaker,
        spaces: 40,
        ...(o.loadCalc ? { loadCalc: o.loadCalc } : {}),
      },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
const sub = (o: PanelOpts = {}) => panel({ parent: P, point: at(20, -0.5), serviceSize: null, mainBreaker: null, ...o }, SUB);
// Half an inch inside the bottom wall's outside face: the panel faces outdoors.
const OUTSIDE = () => at(60, -T + 0.5);
const calc = (o: Record<string, unknown> = {}) => ({
  method: 'standard',
  floorAreaSqFt: 1000,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  loads: [],
  overrides: {},
  ...o,
});

function circuit(id: string, o: { panel?: string; breaker?: number; status?: Status } = {}): ModelObject {
  return {
    id,
    type: 'circuit',
    data: {
      status: o.status ?? 'new',
      level: F1,
      attributes: { panel: o.panel ?? P, space: 1, poles: 1, name: 'C', breaker: o.breaker ?? 20, protection: null, dedicated: true, load: 0 },
    },
  } as ModelObject;
}
function electricPoint(id: string, serves: string, circuitId: string, amps: number | null): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: at(30, 30) },
      status: 'new',
      level: F1,
      attributes: { kind: 'electric', volts: 120, amps, servesObjectId: serves, circuit: circuitId, protection: null },
    },
  } as ModelObject;
}

// Runs one rule alone (so no other rule's result replaces it), as the engine runs it.
const RULE = (id: string, edition = FBC9): CodeRule => {
  const r = necRules100230Part4(edition).find((x) => x.id === id);
  if (r === undefined) throw new Error(`${id} is not registered for ${edition}`);
  return r;
};
function results(id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}): CheckResult[] {
  const r = RULE(id, edition);
  const registry = createRuleRegistry([{ code: r.code, edition, rules: [r] }]);
  return runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project });
}
const one = (id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) => {
  const list = results(id, objects, edition, project);
  expect(list, id).toHaveLength(1);
  return list[0]!;
};
const none = (id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
  expect(results(id, objects, edition, project), id).toEqual([]);
const failsOn = (id: string, objectId: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
  expect(one(id, objects, edition, project)).toMatchObject({ objectId, status: 'fail' });
const cannot = (id: string, need: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
  expect(one(id, objects, edition, project)).toMatchObject({ status: 'cannot_check', need });
const reminds = (id: string, objectId: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
  expect(one(id, objects, edition, project)).toMatchObject({ objectId, status: 'reminder', type: 'reminder' });

// ---------------------------------------------------------------------------------------------------------------
// AC-4 and the catalog columns.

describe('EZD-633 AC-EZD-633-4 every catalog id NE2-117 to NE2-161 is registered', () => {
  it('reads 45 ids from the catalog: 13 Automatic, 13 Needs data and 19 Reminders', () => {
    expect(CATALOG).toHaveLength(45);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([13, 13, 19]);
  });

  it('every catalog id has a rule, here or app-side (NE2-127, 128, 157), and no rule is outside the range', () => {
    const ids = new Set([...NEC_100_230_4_RULES.map((r) => r.id), ...APP_RULE_IDS]);
    const missingIds = CATALOG.filter((r) => !ids.has(r.id)).map((r) => r.id);
    expect(missingIds).toEqual([]);
    expect(ids.size).toBe(CATALOG.length);
    expect(APP_RULE_IDS).toEqual(['NE2-127', 'NE2-128', 'NE2-157']);
  });

  it('each rule carries the catalog type, code, trigger, url and section for each edition it is registered for', () => {
    for (const c of CATALOG) {
      const r = NEC_100_230_4_RULES.find((x) => x.id === c.id);
      if (r === undefined) continue;
      expect(r.code, c.id).toBe(c.code);
      expect(r.type, c.id).toBe(TYPE[c.type]);
      expect(r.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r.url, c.id).toBe(c.url === '' ? null : c.url);
      expect(r.sections[FBC9], c.id).toBe(c.section_next);
      if (c.section_now === 'none in 2020') expect(r.sections[FBC8], c.id).toBeUndefined();
      else expect(r.sections[FBC8], c.id).toBe(c.section_now);
    }
  });

  it('the 9th-Edition-only rules are the catalog\'s "none in 2020" ids, left out of the 8th Edition', () => {
    expect([...NINTH_EDITION_ONLY].sort()).toEqual(CATALOG.filter((c) => c.section_now === 'none in 2020').map((c) => c.id));
    const app = APP_RULE_IDS.map((id) => ({ id }) as CodeRule);
    const ids = (e: string) => necRuleSets100230Part4([e], app).flatMap((s) => s.rules.map((r) => r.id));
    expect(ids(FBC9)).toHaveLength(45);
    expect(ids(FBC8)).toHaveLength(41);
    for (const id of NINTH_EDITION_ONLY) expect(ids(FBC8)).not.toContain(id);
    // The app's rules join in catalog order.
    expect(ids(FBC9)).toEqual(CATALOG.map((c) => c.id));
  });

  it('registers in one registry with no clash for both editions', () => {
    expect(() => createRuleRegistry(necRuleSets100230Part4(EDITIONS))).not.toThrow();
  });
});

describe('EZD-633 AC-EZD-633-1 the rules the model cannot draw report not checked', () => {
  // EZD-646 (Q-0789): NE2-124 runs on the stair (below).
  it('NE2-117 (commercial) and NE2-136 to 141 (detached buildings) never run', () => {
    expect(NOT_CHECKED_IDS).toEqual(['NE2-117', 'NE2-136', 'NE2-137', 'NE2-138', 'NE2-139', 'NE2-140', 'NE2-141']);
    const everything = [...walledRoom('hallway'), ...switchedLight(), panel(), sub(), door(uid(10), W_BOTTOM, at(60, 0))];
    for (const id of NOT_CHECKED_IDS) for (const e of EDITIONS) none(id, everything, e);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-1: lighting outlets (Settled "NE2-119 to 126 lighting outlets").

describe('EZD-633 AC-EZD-633-1 NE2-119 and NE2-120 switched light in each room', () => {
  it('NE2-119: a new Living room with no light warns; a light on a switch leg passes; a switched receptacle stands in', () => {
    for (const e of EDITIONS) {
      failsOn('NE2-119', R1, walledRoom('living'), e);
      none('NE2-119', [...walledRoom('living'), ...switchedLight()], e);
      none('NE2-119', [...walledRoom('living'), ...switchedReceptacle()], e);
    }
  });

  it('NE2-119: a light not on any switch leg does not count', () => {
    failsOn('NE2-119', R1, [...walledRoom('bedroom'), dev(uid(302), 'recessed_light', at(60, 60))]);
  });

  it('NE2-119 by edition: a Laundry with no light warns at the 9th Edition (laundry areas added) and is not checked at the 8th', () => {
    failsOn('NE2-119', R1, walledRoom('laundry'), FBC9);
    none('NE2-119', walledRoom('laundry'), FBC8);
  });

  it('NE2-120: a Kitchen lit only by a switched receptacle warns under NE2-120, not NE2-119; a switched light passes', () => {
    for (const e of EDITIONS) {
      failsOn('NE2-120', R1, [...walledRoom('kitchen'), ...switchedReceptacle()], e);
      none('NE2-119', [...walledRoom('kitchen'), ...switchedReceptacle()], e);
      none('NE2-120', [...walledRoom('kitchen'), ...switchedLight()], e);
      // A Living room may use the switched receptacle.
      none('NE2-120', [...walledRoom('living'), ...switchedReceptacle()], e);
    }
  });

  it('NE2-120 by edition: a Laundry lit only by a switched receptacle warns at the 9th Edition and passes at the 8th', () => {
    failsOn('NE2-120', R1, [...walledRoom('laundry'), ...switchedReceptacle()], FBC9);
    none('NE2-120', [...walledRoom('laundry'), ...switchedReceptacle()], FBC8);
    none('NE2-119', [...walledRoom('laundry'), ...switchedReceptacle()], FBC8);
  });

  it('an existing room nothing alters is not looked at', () => {
    none('NE2-119', walledRoom('living', 'existing'));
  });
});

describe('EZD-633 AC-EZD-633-1 NE2-122 halls and garages', () => {
  it('a Hallway or Garage with no light on a switch leg warns, with one it passes, at both editions', () => {
    for (const e of EDITIONS) {
      failsOn('NE2-122', R1, walledRoom('hallway'), e);
      failsOn('NE2-122', R1, walledRoom('garage'), e);
      none('NE2-122', [...walledRoom('hallway'), ...switchedLight()], e);
      none('NE2-122', [...walledRoom('garage'), ...switchedLight()], e);
      // A switched receptacle does not stand in here.
      failsOn('NE2-122', R1, [...walledRoom('hallway'), ...switchedReceptacle()], e);
      // Another room type is not NE2-122's.
      none('NE2-122', walledRoom('living'), e);
    }
  });
});

// EZD-646 (Q-0789; vault/build/assumptions/EZD-646.md Settled "Other rules that name stairs", "R3-045 and NE2-124
// switches at top and bottom"): an interior stair is a stairway. A 14-riser stair of 10 in. treads going up +y from
// (60, 10): its outline is x 42 to 78, y 10 to 140, in room R1 (0 to 120 square).
const ST = uid(500);
function stair(o: { riserCount?: number; status?: Status; location?: string } = {}): ModelObject {
  return {
    id: ST,
    type: 'stair',
    data: {
      geometry: { point: at(60, 10), axis: { x: 0, y: 1 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        shape: 'straight',
        width: 36,
        riserCount: o.riserCount ?? 14,
        riserHeight: 7.75,
        treadDepth: 10,
        solidRisers: true,
        handrails: 'one_side',
        headroom: 80,
        topLanding: 36,
        bottomLanding: 36,
        location: o.location ?? 'interior',
        nosingProjection: null,
        handrailHeight: null,
        handrailProfile: null,
        underStairEnclosed: null,
        existingHandrailSound: null,
      },
    },
  } as ModelObject;
}

describe('EZD-646 NE2-122 a stair is a stairway', () => {
  it('a New interior stair with no light on a switch leg in its room warns; with one it passes, at both editions', () => {
    for (const e of EDITIONS) {
      failsOn('NE2-122', ST, [...walledRoom('living'), stair()], e);
      none('NE2-122', [...walledRoom('living'), stair(), ...switchedLight()], e);
      // A light that is on no switch does not count.
      failsOn('NE2-122', ST, [...walledRoom('living'), stair(), dev(uid(302), 'recessed_light', at(60, 60))], e);
    }
  });
  it('an exterior stair, and an Existing stair in an untouched room, are not checked', () => {
    none('NE2-122', [...walledRoom('living'), stair({ location: 'exterior' })]);
    none('NE2-122', [...walledRoom('living', 'existing'), stair({ status: 'existing' })]);
  });
});

describe('EZD-646 NE2-124 stair switches at each level', () => {
  it('six or more risers with no switch in the stair room warns; a switch there passes; five risers is not checked', () => {
    for (const e of EDITIONS) {
      expect(one('NE2-124', [...walledRoom('living'), stair({ riserCount: 6 })], e)).toMatchObject({
        objectId: ST,
        status: 'fail',
        values: { measure: 'switch', risers: 6 },
      });
      none('NE2-124', [...walledRoom('living'), stair({ riserCount: 6 }), dev(SW, 'switch_3way', at(1, 60))], e);
      none('NE2-124', [...walledRoom('living'), stair({ riserCount: 5 })], e);
    }
  });
});

describe('EZD-633 AC-EZD-633-1 NE2-123 exterior light at each door', () => {
  const D = uid(10);
  const outsideLight = () => dev(uid(11), 'recessed_light', at(90, -T - 2));
  it('a new door in an exterior wall with no light outside on that wall warns; a light on its outside face passes', () => {
    failsOn('NE2-123', D, [...walledRoom('living'), door(D, W_BOTTOM, at(60, 0))]);
    none('NE2-123', [...walledRoom('living'), door(D, W_BOTTOM, at(60, 0)), outsideLight()]);
  });

  it('a light inside the room, or outside on another wall, does not count', () => {
    failsOn('NE2-123', D, [...walledRoom('living'), door(D, W_BOTTOM, at(60, 0)), dev(uid(11), 'recessed_light', at(60, 10))]);
    failsOn('NE2-123', D, [...walledRoom('living'), door(D, W_BOTTOM, at(60, 0)), dev(uid(11), 'recessed_light', at(-T - 2, 60))]);
  });

  it('an interior door (rooms on both sides) and a garage vehicle door are not checked', () => {
    const second = room(uid(101), rect(0, -150, 120, -T), 'living');
    none('NE2-123', [...walledRoom('living'), second, door(D, W_BOTTOM, at(60, 0))]);
    none('NE2-123', [...walledRoom('garage'), door(D, W_BOTTOM, at(60, 0), 'garage_door')]);
  });

  it('the wall\'s Exterior wall value decides when set', () => {
    const second = room(uid(101), rect(0, -150, 120, -T), 'living');
    failsOn('NE2-123', D, [...walledRoom('living', 'new', { exterior_wall: true }), second, door(D, W_BOTTOM, at(60, 0))]);
    none('NE2-123', [...walledRoom('living', 'new', { exterior_wall: false }), door(D, W_BOTTOM, at(60, 0))]);
  });
});

describe('EZD-633 AC-EZD-633-1 NE2-126 light at equipment needing service', () => {
  const WH = uid(20);
  it('a new water heater or air handler in a room with no switched light warns; a light on a switch leg passes', () => {
    failsOn('NE2-126', WH, [...walledRoom('closet'), fixture(WH, 'water_heater', at(60, 60))]);
    failsOn('NE2-126', WH, [...walledRoom('closet'), hvac(WH, 'air_handler', at(60, 60))]);
    none('NE2-126', [...walledRoom('closet'), fixture(WH, 'water_heater', at(60, 60)), ...switchedLight()]);
  });

  it('a switched receptacle does not satisfy it', () => {
    failsOn('NE2-126', WH, [...walledRoom('closet'), fixture(WH, 'water_heater', at(90, 90)), ...switchedReceptacle()]);
  });

  it('an attic unit (Equipment location attic) is a Checklist item', () => {
    expect(
      one('NE2-126', [...walledRoom('closet'), ...switchedLight(), hvac(WH, 'air_handler', at(60, 60), { equipment_location: 'attic' })]),
    ).toMatchObject({ status: 'fail', values: { measure: 'attic' } });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-1 and AC-2: the switch Needs data rules.

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-118, NE2-121, NE2-125 controls', () => {
  it('NE2-118 (9th only): a battery-only control warns, a wired one passes, an unset one cannot be checked', () => {
    failsOn('NE2-118', SW, [...walledRoom(), ...switchedLight({ battery_control: true })]);
    none('NE2-118', [...walledRoom(), ...switchedLight({ battery_control: false })]);
    cannot('NE2-118', 'Battery-powered control', [...walledRoom(), ...switchedLight()]);
    expect(necRules100230Part4(FBC8).some((r) => r.id === 'NE2-118')).toBe(false);
  });

  it('NE2-121: an occupancy sensor alone warns; with a wall switch on the same zone it passes; a switch passes', () => {
    const sensor = { control_type: 'occupancy_sensor' };
    failsOn('NE2-121', SW, [...walledRoom(), ...switchedLight(sensor)]);
    const both = [...walledRoom(), ...switchedLight(sensor), dev(uid(310), 'switch_single', at(119, 60), { zone: Z, code: { control_type: 'switch' } })];
    expect(results('NE2-121', both)).toEqual([]);
    none('NE2-121', [...walledRoom(), ...switchedLight({ control_type: 'switch' })]);
    none('NE2-121', [...walledRoom(), ...switchedLight({ control_type: 'vacancy_sensor' })]);
    cannot('NE2-121', 'Control type', [...walledRoom(), ...switchedLight()]);
  });

  it('NE2-125: a fan speed control on exterior-entrance lighting warns, a lighting dimmer passes, unset cannot be checked', () => {
    const EZ = uid(320);
    const DIM = uid(321);
    const entrance = (code?: Record<string, unknown>) => [
      ...walledRoom(),
      zone(EZ, R1, rect(80, -T - 10, 100, -T + 1)),
      dev(DIM, 'switch_dimmer', at(1, 30), { zone: EZ, ...(code ? { code } : {}) }),
      dev(uid(322), 'recessed_light', at(90, -T - 2)),
    ];
    failsOn('NE2-125', DIM, entrance({ dimmer_type: 'fan' }));
    none('NE2-125', entrance({ dimmer_type: 'led' }));
    cannot('NE2-125', 'Dimmer type', entrance());
    // A dimmer on indoor lighting only is not NE2-125's.
    none('NE2-125', [...walledRoom(), ...switchedLight({}, 'switch_dimmer')]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Feeders.

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-129, NE2-131 feeders; AC-EZD-633-3 NE2-130 Reminder', () => {
  it('NE2-129: a 3-wire feeder or a bonded neutral warns, a 4-wire feeder with the neutral isolated passes', () => {
    failsOn('NE2-129', SUB, [panel({ status: 'existing' }), sub({ code: { feeder_conductors: 3, neutral_isolated: true } })]);
    failsOn('NE2-129', SUB, [panel({ status: 'existing' }), sub({ code: { feeder_conductors: 4, neutral_isolated: false } })]);
    none('NE2-129', [panel({ status: 'existing' }), sub({ code: { feeder_conductors: 4, neutral_isolated: true } })]);
    cannot('NE2-129', 'Feeder conductors', [panel({ status: 'existing' }), sub({ code: { neutral_isolated: true } })]);
    cannot('NE2-129', 'Neutral isolated', [panel({ status: 'existing' }), sub({ code: { feeder_conductors: 4 } })]);
  });

  it('NE2-130 appears on a new subpanel, or one with a new circuit, and not on an untouched one', () => {
    reminds('NE2-130', SUB, [panel({ status: 'existing' }), sub()]);
    reminds('NE2-130', SUB, [panel({ status: 'existing' }), sub({ status: 'existing' }), circuit(uid(30), { panel: SUB })]);
    none('NE2-130', [panel({ status: 'existing' }), sub({ status: 'existing' })]);
    none('NE2-130', [panel()]);
  });

  it('NE2-131 (9th only): a new subpanel needs a Type 1 or 2 SPD of at least 10 kA', () => {
    const with_ = (code: Record<string, unknown>) => [panel({ status: 'existing' }), sub({ code })];
    failsOn('NE2-131', SUB, with_({ spd: 'none' }));
    failsOn('NE2-131', SUB, with_({ spd: 'type_2', spd_ka: 5 }));
    none('NE2-131', with_({ spd: 'type_2', spd_ka: 10 }));
    cannot('NE2-131', 'Surge protective device', with_({}));
    cannot('NE2-131', 'SPD rating', with_({ spd: 'type_1' }));
    expect(necRules100230Part4(FBC8).some((r) => r.id === 'NE2-131')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Load calculation Reminders and NE2-133.

describe('EZD-633 AC-EZD-633-3 NE2-132, 134, 135 load calc Reminders', () => {
  it('appear once on a new panel, or one with a new load or the Service upgrade case, and not otherwise', () => {
    for (const id of ['NE2-132', 'NE2-135']) {
      reminds(id, P, [panel()]);
      reminds(id, P, [panel({ status: 'existing', loadCalc: calc({ loads: [{ id: 'ev', name: 'EV', kind: 'ev_charger', va: 7200, existing: false }] }) })]);
      reminds(id, P, [panel({ status: 'existing', loadCalc: calc({ case: 'service_upgrade' }) })]);
      none(id, [panel({ status: 'existing', loadCalc: calc() })]);
      // Once, on the first such panel.
      expect(results(id, [panel(), sub()])).toHaveLength(1);
    }
  });

  it('NE2-134 appears only when the project\'s change of use is yes', () => {
    reminds('NE2-134', P, [panel()], FBC9, { change_of_use: true });
    none('NE2-134', [panel()], FBC9, { change_of_use: false });
    none('NE2-134', [panel()]);
  });
});

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-133 specific appliance outlets', () => {
  const DW = uid(40);
  const C = uid(41);
  it('the appliance\'s circuit rated at least its amperes passes; a smaller one warns; no amperes cannot be checked', () => {
    none('NE2-133', [panel(), circuit(C, { breaker: 15 }), fixture(DW, 'dishwasher', at(30, 30)), electricPoint(uid(42), DW, C, 10)]);
    failsOn('NE2-133', DW, [panel(), circuit(C, { breaker: 15 }), fixture(DW, 'dishwasher', at(30, 30)), electricPoint(uid(42), DW, C, 20)]);
    cannot('NE2-133', 'Nameplate amperes', [panel(), circuit(C, { breaker: 15 }), fixture(DW, 'dishwasher', at(30, 30)), electricPoint(uid(42), DW, C, null)]);
    // The typed nameplate amperes stand in for the point's.
    none('NE2-133', [
      panel(),
      circuit(C, { breaker: 20 }),
      fixture(DW, 'dishwasher', at(30, 30), { nameplate_amps: 12 }),
      electricPoint(uid(42), DW, C, null),
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Services.

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-142, NE2-143 feeder-supplied dwellings (9th only)', () => {
  it('NE2-142: a feeder-supplied dwelling with no outdoor emergency disconnect warns; with one it passes', () => {
    failsOn('NE2-142', P, [...walledRoom(), panel()], FBC9, { feeder_supplied: true, emergency_disconnect: 'none' });
    none('NE2-142', [...walledRoom(), panel()], FBC9, { feeder_supplied: true, emergency_disconnect: 'outdoor_main_breaker' });
    none('NE2-142', [...walledRoom(), panel()], FBC9, { feeder_supplied: false });
    cannot('NE2-142', 'Dwelling is feeder-supplied', [...walledRoom(), panel()]);
    cannot('NE2-142', 'Outdoor emergency disconnect', [...walledRoom(), panel()], FBC9, { feeder_supplied: true });
  });

  it('NE2-143: an outside feeder supplying the dwelling needs an SPD', () => {
    failsOn('NE2-143', P, [panel({ code: { spd: 'none' } })], FBC9, { feeder_supplied: true });
    none('NE2-143', [panel({ code: { spd: 'type_1' } })], FBC9, { feeder_supplied: true });
    cannot('NE2-143', 'Surge protective device', [panel()], FBC9, { feeder_supplied: true });
    none('NE2-143', [panel({ code: { spd: 'none' } })], FBC9, { feeder_supplied: false });
  });

  it('neither is registered at the 8th Edition', () => {
    for (const id of ['NE2-142', 'NE2-143']) expect(necRules100230Part4(FBC8).some((r) => r.id === id)).toBe(false);
  });
});

describe('EZD-633 AC-EZD-633-3 service Reminders', () => {
  const SERVICE = ['NE2-144', 'NE2-145', 'NE2-146', 'NE2-147', 'NE2-148', 'NE2-149', 'NE2-153', 'NE2-155', 'NE2-158', 'NE2-161'];
  it('appear on a new main panel or the Service upgrade or Like-for-like case, and not on an untouched panel or a subpanel', () => {
    for (const id of SERVICE)
      for (const e of EDITIONS) {
        reminds(id, P, [panel()], e);
        reminds(id, P, [panel({ status: 'existing', loadCalc: calc({ case: 'service_upgrade' }) })], e);
        reminds(id, P, [panel({ status: 'existing', loadCalc: calc({ case: 'like_for_like' }) })], e);
        none(id, [panel({ status: 'existing', loadCalc: calc({ case: 'circuits_added' }) })], e);
        none(id, [panel({ status: 'existing' }), sub()], e);
      }
  });

  it('NE2-156 appears only for a two-family or townhouse dwelling', () => {
    reminds('NE2-156', P, [panel()], FBC9, { dwelling_type: 'two_family' });
    reminds('NE2-156', P, [panel()], FBC9, { dwelling_type: 'townhouse' });
    none('NE2-156', [panel()], FBC9, { dwelling_type: 'single_family' });
    none('NE2-156', [panel()]);
    none('NE2-156', [panel({ status: 'existing' })], FBC9, { dwelling_type: 'two_family' });
  });
});

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-150 surge protection at the service', () => {
  it('no SPD warns at both editions; a Type 2 SPD of 5 kA passes at the 8th and warns at the 9th (10 kA added)', () => {
    for (const e of EDITIONS) failsOn('NE2-150', P, [panel({ code: { spd: 'none' } })], e);
    none('NE2-150', [panel({ code: { spd: 'type_2', spd_ka: 5 } })], FBC8);
    failsOn('NE2-150', P, [panel({ code: { spd: 'type_2', spd_ka: 5 } })], FBC9);
    none('NE2-150', [panel({ code: { spd: 'type_2', spd_ka: 10 } })], FBC9);
    cannot('NE2-150', 'Surge protective device', [panel()]);
    cannot('NE2-150', 'SPD rating', [panel({ code: { spd: 'type_1' } })], FBC9);
    none('NE2-150', [panel({ status: 'existing', code: { spd: 'none' } })]);
  });
});

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-151, NE2-152, NE2-154 service disconnect', () => {
  it('NE2-151: outdoors passes; indoors at the entry (0 ft) passes; a 6 ft interior run warns; unset cannot be checked', () => {
    none('NE2-151', [...walledRoom(), panel({ point: OUTSIDE() })]);
    none('NE2-151', [...walledRoom(), panel({ code: { service_entry_distance: 0 } })]);
    expect(one('NE2-151', [...walledRoom(), panel({ code: { service_entry_distance: 6 } })])).toMatchObject({
      status: 'fail',
      values: { measure: 'interior_run', feet: 6 },
    });
    cannot('NE2-151', 'Service entry to main disconnect', [...walledRoom(), panel()]);
  });

  it('NE2-152: a main panel facing a bathroom warns; one facing a Living room or outdoors passes; not placed cannot be checked', () => {
    failsOn('NE2-152', P, [...walledRoom('bath'), panel()]);
    failsOn('NE2-152', P, [...walledRoom('other'), fixture(uid(50), 'lavatory', at(30, 30)), fixture(uid(51), 'toilet', at(90, 30)), panel()]);
    none('NE2-152', [...walledRoom('living'), panel()]);
    none('NE2-152', [...walledRoom('bath'), panel({ point: OUTSIDE() })]);
    cannot('NE2-152', 'Panel position', [...walledRoom('bath'), panel({ point: at(-100, -100) })]);
    // A subpanel is not the service disconnect.
    none('NE2-152', [...walledRoom('bath'), panel({ status: 'existing', point: OUTSIDE() }), sub({ point: at(60, -0.5) })]);
  });

  it('NE2-154: one to six disconnects pass; seven warn; unset cannot be checked', () => {
    none('NE2-154', [panel({ code: { service_disconnects: 1 } })]);
    none('NE2-154', [panel({ code: { service_disconnects: 6 } })]);
    failsOn('NE2-154', P, [panel({ code: { service_disconnects: 7 } })]);
    cannot('NE2-154', 'Service disconnects', [panel()]);
  });
});

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-159 outdoor emergency disconnect', () => {
  it('a new service with no outdoor emergency disconnect warns at both editions; one shown passes; unset cannot be checked', () => {
    for (const e of EDITIONS) {
      failsOn('NE2-159', P, [panel()], e, { emergency_disconnect: 'none' });
      none('NE2-159', [panel()], e, { emergency_disconnect: 'outdoor_main_breaker' });
      cannot('NE2-159', 'Outdoor emergency disconnect', [panel()], e);
    }
  });

  it('by edition: a like-for-like replacement warns at the 9th Edition; at the 8th it is the AHJ\'s call and not checked', () => {
    const replaced = [panel({ loadCalc: calc({ case: 'like_for_like' }) })];
    failsOn('NE2-159', P, replaced, FBC9, { emergency_disconnect: 'none' });
    none('NE2-159', replaced, FBC8, { emergency_disconnect: 'none' });
  });
});

describe('EZD-633 AC-EZD-633-1 NE2-160 service overcurrent protection', () => {
  const svc = (conductors: string, material: string, mainBreaker = 200) =>
    [panel({ mainBreaker, code: { service_conductors: conductors, service_conductor_material: material } })];
  it('a 200 A main on 2/0 copper or 4/0 aluminum passes; on 1 copper or 2/0 aluminum it warns', () => {
    none('NE2-160', svc('2/0', 'copper'));
    none('NE2-160', svc('4/0 AWG', 'aluminum'));
    expect(one('NE2-160', svc('1', 'copper'))).toMatchObject({
      status: 'fail',
      values: { measure: 'service_conductors', size: '1', rating: 200, required: '2/0' },
    });
    failsOn('NE2-160', P, svc('2/0', 'aluminum'));
  });

  it('100 A: 4 copper passes, 6 copper warns', () => {
    none('NE2-160', svc('4', 'copper', 100));
    failsOn('NE2-160', P, svc('6', 'copper', 100));
  });

  it('cannot check with no conductors, no material, or a rating outside the 310.12 rows', () => {
    cannot('NE2-160', 'Service conductors', [panel()]);
    cannot('NE2-160', 'Service conductor material', [panel({ code: { service_conductors: '2/0' } })]);
    cannot('NE2-160', 'Table 310.12', svc('2/0', 'copper', 175));
  });

  it('leads the service conductors group: its failure drops NE3-055\'s on the same panel', () => {
    const r = NEC_100_230_4_RULES.find((x) => x.id === 'NE2-160')!;
    expect(r.replaces).toEqual([{ ruleId: 'NE3-055', measure: 'service_conductors' }]);
  });

  it('reads typed sizes as wire sizes', () => {
    expect(conductorSize('#4')).toBe('4');
    expect(conductorSize(' 2/0 awg ')).toBe('2/0');
    expect(conductorSize('250 kcmil')).toBeNull();
  });
});
