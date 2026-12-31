// EZD-632 Code rules: NEC Art. 100-230 (3 of 4), AC-EZD-632-1..4. Expected values come from the catalog's check text
// (vault/spec/code-rules.json NE2-083 to NE2-116: 10 A circuits at the 2023 NEC; 80 percent (12 A on 15 A, 16 A on
// 20 A) and 50 percent (7.5 A, 10 A) limits; 24 A on 30 A; the 210.24 table 14/12/10/8/6 AWG on 15/20/30/40/50 A; 6 ft
// to an appliance; 5 ft 6 in.; 6 ft along the floor line; 2 ft wall space; 18 in. floor receptacles; 12 in. countertops;
// 24 in. along the countertop; 12 in. and 18 in. behind a sink; 9 and 18 sq ft; 2 ft from a peninsula end; 20 in.
// above and 12 in. below with 6 in. overhang; 3 ft from a basin; 10 ft hallways; 25 ft to HVAC equipment) and the
// fixtures the Settled rows of vault/build/assumptions/EZD-632.md give, never from running the code. Distances are
// worked by hand. Model inches, y up. A fixture of width w and depth d centered at (cx, cy) with axis (1, 0) covers
// x cx ± w/2 and y cy ± d/2.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F1, uid } from '../../../rooms/test-utils/fixtures';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject, type Point } from '../../../schema';
import { createWallData } from '../../../walls/wall';
import { createRuleRegistry, runCodeCheck, type CheckResult, type CodeRule } from '../../engine';
import { necRuleSets100230Part1 } from '../nec-100-230-1';
import { necRuleSets100230Part2 } from '../nec-100-230-2';
import {
  NEC_100_230_3_RULES,
  NINTH_EDITION_ONLY,
  NINTH_EDITION_REMINDER,
  NOT_CHECKED_IDS,
  necRuleSets100230Part3,
  necRules100230Part3,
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
// ticket owns": EZD-632 owns NE2-083 to NE2-116).
const CATALOG = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE2-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 83 && Number(r.id.slice(4)) <= 116);

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC8, FBC9];
const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Builders.

type Status = 'new' | 'existing' | 'demo';
const O = 100;
const at = (x: number, y: number): Point => ({ x: x + O, y: y + O });
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];

function room(id: string, boundary: Point[], roomType: string | null, status: Status = 'new', code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status,
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
      ...(code ? { code } : {}),
    },
  } as ModelObject;
}

type DevOpts = { status?: Status; circuit?: string; height?: number; protection?: 'gfci' };
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.height !== undefined) attributes.height = o.height;
  if (o.protection) attributes.protection = o.protection;
  return { id, type: 'device', data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes } } as ModelObject;
}
const rec = (id: string, point: Point, o: DevOpts = {}) => dev(id, 'receptacle_duplex', point, o);
const light = (id: string, point: Point, circuitId: string) => dev(id, 'recessed_light', point, { circuit: circuitId });

type CircuitOpts = { status?: Status; breaker?: number; poles?: 1 | 2; wire?: string; material?: string; dedicated?: boolean };
function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = {
    panel: uid(200),
    space: 1,
    poles: o.poles ?? 1,
    name: 'C',
    breaker: o.breaker ?? 20,
    protection: null,
    dedicated: o.dedicated ?? false,
    load: 0,
  };
  if (o.wire) attributes.wire = o.wire;
  if (o.material) attributes.material = o.material;
  return { id, type: 'circuit', data: { status: o.status ?? 'new', level: F1, attributes } } as ModelObject;
}

function fixture(id: string, kind: string, center: Point, width: number, depth: number, code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'fixture',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind, width, depth }, ...(code ? { code } : {}) },
  } as ModelObject;
}
function hvac(id: string, kind: string, center: Point, width: number, depth: number, code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'hvac',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind, width, depth }, ...(code ? { code } : {}) },
  } as ModelObject;
}
function electricPoint(id: string, serves: string, circuitId: string, amps: number | null): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: at(-30, -30) },
      status: 'new',
      level: F1,
      attributes: { kind: 'electric', volts: 120, amps, servesObjectId: serves, circuit: circuitId, protection: null },
    },
  } as ModelObject;
}
function door(id: string, center: Point, width: number): ModelObject {
  return {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: null, axis: null },
      status: 'existing',
      level: F1,
      attributes: { kind: 'door', width, height: 80, swing: 'in', hand: 'left' },
    },
  } as unknown as ModelObject;
}

type EdgeKind = 'exposed' | 'wall';
type CutoutSpec = { kind: 'sink' | 'cooktop'; center: Point; width: number; depth: number };
/** A countertop piece: outline in order, one edge kind per side (edge i from point i to i + 1). */
function piece(id: string, outline: Point[], kinds: EdgeKind[], o: { overhang?: number; cutouts?: CutoutSpec[] } = {}): ModelObject {
  return {
    id,
    type: 'countertop_piece',
    data: {
      geometry: { outline },
      status: 'new',
      level: F1,
      attributes: {
        label: 'A',
        name: '',
        materialItemId: null,
        thickness: 1.5,
        edges: kinds.map((kind) => ({ kind, overhang: kind === 'wall' ? 0 : (o.overhang ?? 1.5), backsplashHeight: kind === 'wall' ? 4 : null, profileId: null })),
        cutouts: (o.cutouts ?? []).map((c, i) => ({ id: uid(900 + i), kind: c.kind, center: c.center, axis: { x: 1, y: 0 }, width: c.width, depth: c.depth, fixtureId: null })),
      },
    },
  } as ModelObject;
}
/** A run of one base box off every wall: its front is the axis's left side, so the box covers x0 to x0 + w, y0 to y0 + d. */
function baseBox(runId: string, boxId: string, start: Point, w: number, d: number, height: number): ModelObject[] {
  return [
    {
      id: runId,
      type: 'cabinet_run',
      data: { geometry: { hostWallId: null, start, axis: { x: 1, y: 0 } }, level: F1, attributes: { name: 'Run', base: [boxId], upper: [] } },
    } as ModelObject,
    {
      id: boxId,
      type: 'cabinet_box',
      data: {
        status: 'new',
        level: F1,
        attributes: { code: 'B36', boxType: 'base', width: w, depth: d, height, faceLayout: 'doors_2', hingeSide: 'pair', finishedEnds: 'none', catalogItemId: null, finish: null },
      },
    } as ModelObject,
  ];
}

// Runs one rule alone (so no other rule's result replaces it), as the engine runs it.
const RULE = (id: string, edition = FBC9): CodeRule => {
  const r = necRules100230Part3(edition).find((x) => x.id === id);
  if (r === undefined) throw new Error(id);
  return r;
};
function results(id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}): CheckResult[] {
  const r = RULE(id, edition);
  const registry = createRuleRegistry([{ code: r.code, edition, rules: [r] }]);
  return runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project });
}
const one = (id: string, objects: ModelObject[], edition = FBC9) => {
  const list = results(id, objects, edition);
  expect(list, id).toHaveLength(1);
  return list[0]!;
};
const none = (id: string, objects: ModelObject[], edition = FBC9) => expect(results(id, objects, edition), id).toEqual([]);
const failsOn = (id: string, objectId: string, objects: ModelObject[], edition = FBC9) =>
  expect(one(id, objects, edition)).toMatchObject({ objectId, status: 'fail' });
const cannot = (id: string, need: string, objects: ModelObject[], edition = FBC9) =>
  expect(one(id, objects, edition)).toMatchObject({ status: 'cannot_check', need });

const R1 = uid(300);
const R2 = uid(301);
const D1 = uid(500);
const D2 = uid(501);
const D3 = uid(502);
const C1 = uid(400);
const C2 = uid(401);
const F = uid(600);
const U = uid(700);
const H = uid(800);
const P1 = uid(650);

// A 240 x 120 room, x 0 to 240, y 0 to 120. Its wall line starts at (0, 0) and runs (240, 0), (240, 120), (0, 120):
// s 0 to 240 along y 0, 240 to 360 along x 240, 360 to 600 along y 120 (x = 600 - s), 600 to 720 along x 0.
const ROOM = (type: string | null, status: Status = 'new', code?: Record<string, unknown>) => room(R1, rect(0, 0, 240, 120), type, status, code);
// Five receptacles 144 in. apart along the 720 in. wall line (s 0, 144, 288, 432, 576): every point is 72 in. or less
// from one (NE2-093's 6 ft).
const FIVE = (o: { d3?: ModelObject; d4?: ModelObject; d5?: ModelObject } = {}) => [
  rec(D1, at(0, 0)),
  rec(D2, at(144, 0)),
  o.d3 ?? rec(D3, at(240, 48)),
  o.d4 ?? rec(uid(503), at(168, 120)),
  o.d5 ?? rec(uid(504), at(24, 120)),
];

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-632 AC-EZD-632-4: every catalog id NE2-083 to NE2-116 has a registered rule', () => {
  it('reads 34 ids from the catalog: 31 Automatic, 2 Needs data, 1 Reminder', () => {
    expect(CATALOG).toHaveLength(34);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([31, 2, 1]);
  });

  it('registers each id once per edition, with its code, type, trigger, both sections and link from the catalog', () => {
    const reg = createRuleRegistry(necRuleSets100230Part3(EDITIONS));
    for (const edition of EDITIONS) {
      const ids = [...reg.ruleIds(edition)].sort();
      const expected = CATALOG.map((r) => r.id).filter((id) => edition === FBC9 || !NINTH_EDITION_ONLY.has(id));
      expect(ids, edition).toEqual([...expected].sort());
    }
    expect(reg.ruleIds(FBC9)).toHaveLength(34);
    expect(reg.ruleIds(FBC8)).toHaveLength(33);
    for (const edition of EDITIONS) {
      for (const c of CATALOG) {
        const r = necRules100230Part3(edition).find((x) => x.id === c.id);
        if (edition === FBC8 && NINTH_EDITION_ONLY.has(c.id)) continue;
        expect(r, c.id).toBeDefined();
        expect(r!.code, c.id).toBe(c.code);
        // NE2-103 runs as a Checklist item at the 9th Edition (Settled "NE2-103 and NE2-104 by edition").
        const type = edition === FBC9 && NINTH_EDITION_REMINDER.has(c.id) ? 'reminder' : TYPE[c.type];
        expect(r!.type, `${c.id} ${edition}`).toBe(type);
        expect(r!.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
        expect(r!.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
        expect(r!.url, c.id).toBe(c.url === '' ? null : c.url);
      }
    }
  });

  it('NE2-083 (section_now "none in 2020") is registered for the 9th Edition only', () => {
    expect([...NINTH_EDITION_ONLY]).toEqual(['NE2-083']);
    expect(CATALOG.find((c) => c.id === 'NE2-083')?.section_now).toBe('none in 2020');
    expect(necRules100230Part3(FBC8).map((r) => r.id)).not.toContain('NE2-083');
  });

  it('a missing id would fail: the registry is compared with the catalog list, not with itself', () => {
    const short = createRuleRegistry([{ code: 'NEC', edition: FBC9, rules: NEC_100_230_3_RULES.filter((r) => r.id !== 'NE2-099') }]);
    expect(CATALOG.map((c) => c.id).filter((id) => !short.ruleIds(FBC9).includes(id))).toEqual(['NE2-099']);
  });

  it('registers next to EZD-630 and EZD-631 with no id twice', () => {
    expect(() =>
      createRuleRegistry([...necRuleSets100230Part1(EDITIONS), ...necRuleSets100230Part2(EDITIONS), ...necRuleSets100230Part3(EDITIONS)]),
    ).not.toThrow();
  });
});

describe('EZD-632 AC-EZD-632-1 and AC-EZD-632-2: circuit loads (NE2-083 to 089)', () => {
  it('NE2-083 (9th only): a receptacle on a 10 A circuit warns; lights alone pass', () => {
    failsOn('NE2-083', C1, [ROOM('bedroom'), circuit(C1, { breaker: 10 }), rec(D1, at(60, 0), { circuit: C1 })]);
    none('NE2-083', [ROOM('bedroom'), circuit(C1, { breaker: 10 }), light(D1, at(60, 60), C1), light(D2, at(120, 60), C1)]);
    // Laundry equipment may not be on one either, even alone.
    failsOn('NE2-083', C1, [circuit(C1, { breaker: 10 }), fixture(F, 'washer', at(30, 30), 27, 27), electricPoint(U, F, C1, 8)]);
  });

  it('NE2-084: a 20 A circuit feeding a bathroom receptacle and a Bedroom receptacle warns; bathroom receptacles only pass', () => {
    const bath = [ROOM('bath'), fixture(uid(610), 'lavatory', at(200, 12), 20, 18), fixture(uid(611), 'toilet', at(200, 100), 20, 28)];
    const bed = room(R2, rect(240, 0, 480, 120), 'bedroom');
    failsOn('NE2-084', C1, [...bath, bed, circuit(C1), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(300, 0), { circuit: C1 })]);
    none('NE2-084', [...bath, bed, circuit(C1), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C1 })]);
  });

  it('AC-EZD-632-2 NE2-085 (Needs data): a 17 A refrigerator on a shared 20 A circuit (16 A most) warns; 16 A passes; nameplate missing is named', () => {
    // A 30 x 30 refrigerator centered at (60, 18): its back edge y 3; D1 at (60, 0) is 3 in. behind it.
    const on = (code?: Record<string, unknown>) => [
      ROOM('kitchen'),
      fixture(F, 'refrigerator', at(60, 18), 30, 30, code),
      circuit(C1),
      rec(D1, at(60, 0), { circuit: C1 }),
      rec(D2, at(200, 0), { circuit: C1 }),
    ];
    failsOn('NE2-085', F, on({ nameplate_amps: 17 }));
    none('NE2-085', on({ nameplate_amps: 16 }));
    cannot('NE2-085', 'Nameplate amperes', on());
    // On a 15 A circuit the most is 12 A.
    failsOn('NE2-085', F, [
      ROOM('kitchen'),
      fixture(F, 'refrigerator', at(60, 18), 30, 30, { nameplate_amps: 12.5 }),
      circuit(C1, { breaker: 15 }),
      rec(D1, at(60, 0), { circuit: C1 }),
      rec(D2, at(200, 0), { circuit: C1 }),
    ]);
  });

  it('AC-EZD-632-2 NE2-086 (Needs data): an 11 A dishwasher on a 20 A circuit with a light (10 A most) warns; 10 A passes; amps missing are named', () => {
    const on = (amps: number | null) => [
      ROOM('kitchen'),
      circuit(C1),
      fixture(F, 'dishwasher', at(100, 12), 24, 24),
      electricPoint(U, F, C1, amps),
      light(D1, at(60, 60), C1),
    ];
    failsOn('NE2-086', C1, on(11));
    none('NE2-086', on(10));
    cannot('NE2-086', 'Nameplate amperes', on(null));
  });

  it('NE2-087: a light on a 30 A circuit warns; a dryer receptacle alone passes', () => {
    failsOn('NE2-087', C1, [ROOM('laundry'), circuit(C1, { breaker: 30, poles: 2 }), light(D1, at(60, 60), C1)]);
    none('NE2-087', [ROOM('laundry'), circuit(C1, { breaker: 30, poles: 2 }), dev(D1, 'receptacle_240v', at(60, 0), { circuit: C1 })]);
  });

  it('NE2-088: a light on a 40 A circuit warns; a range point alone passes', () => {
    failsOn('NE2-088', C1, [ROOM('kitchen'), circuit(C1, { breaker: 40, poles: 2 }), light(D1, at(60, 60), C1)]);
    none('NE2-088', [ROOM('kitchen'), circuit(C1, { breaker: 40, poles: 2 }), fixture(F, 'range', at(60, 15), 30, 26), electricPoint(U, F, C1, 40)]);
  });

  it('NE2-089: 14 AWG on a 20 A circuit with two receptacles warns (the table gives 12 AWG); 12 AWG passes; no wire is named', () => {
    const two = (o: CircuitOpts) => [ROOM('bedroom'), circuit(C1, o), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C1 })];
    expect(one('NE2-089', two({ wire: '14' }))).toMatchObject({ objectId: C1, status: 'fail', values: { measure: 'wire_breaker', table: '12' } });
    none('NE2-089', two({ wire: '12' }));
    cannot('NE2-089', 'Wire', two({}));
    // 10 AWG on 40 A warns (8 AWG); 8 AWG passes.
    failsOn('NE2-089', C1, two({ breaker: 40, poles: 2, wire: '10' }));
    none('NE2-089', two({ breaker: 40, poles: 2, wire: '8' }));
  });
});

describe('EZD-632 AC-EZD-632-1: receptacle placement in rooms (NE2-091 to 099)', () => {
  it('NE2-091: a New refrigerator with a receptacle 72 in. from it passes; 72 1/16 in. warns', () => {
    // The refrigerator covers x 15 to 45, y 3 to 33; a receptacle at (117, 18) is 72 in. from its edge x 45.
    const fridge = fixture(F, 'refrigerator', at(30, 18), 30, 30);
    none('NE2-091', [ROOM('kitchen'), fridge, rec(D1, at(117, 18))]);
    failsOn('NE2-091', F, [ROOM('kitchen'), fridge, rec(D1, at(117.0625, 18))]);
  });

  it('NE2-093: five receptacles 144 in. apart along the wall line pass; moving one 1/16 in. leaves a point 72 1/16 in. away', () => {
    none('NE2-093', [ROOM('bedroom'), ...FIVE()]);
    // s 576.0625 (x 23.9375 on y 120): the gap 432 to 576.0625 is 144.0625, its middle 72.03 in. from each; the gap
    // 576.0625 to 720 is 143.9375. The farthest point is 72.03 in. > 72.
    expect(one('NE2-093', [ROOM('bedroom'), ...FIVE({ d5: rec(uid(504), at(23.9375, 120)) })])).toMatchObject({
      objectId: R1,
      status: 'fail',
      values: { measure: 'wall_spacing', required: 72 },
    });
  });

  it('NE2-093: a room typed Other names its room type; a Bath is not under the 6 ft rule', () => {
    cannot('NE2-093', 'Room type', [ROOM('other'), rec(D1, at(0, 0))]);
    cannot('NE2-093', 'Room type', [ROOM(null), rec(D1, at(0, 0))]);
    none('NE2-093', [ROOM('bath'), rec(D1, at(0, 0))]);
  });

  it('NE2-093: an existing room nothing alters is not checked', () => {
    none('NE2-093', [ROOM('bedroom', 'existing'), rec(D1, at(0, 0), { status: 'existing' })]);
  });

  it('NE2-092: a receptacle at 70 in. does not count (over 5 ft 6 in.), so the spacing it would close warns; at 66 in. it counts', () => {
    // D2 (s 144) out: the gap s 0 to 288 is 288, its middle 144 in. from a receptacle.
    failsOn('NE2-092', R1, [ROOM('bedroom'), ...FIVE().map((o) => (o.id === D2 ? rec(D2, at(144, 0), { height: 70 }) : o))]);
    none('NE2-092', [ROOM('bedroom'), ...FIVE().map((o) => (o.id === D2 ? rec(D2, at(144, 0), { height: 66 }) : o))]);
    // NE2-093 leaves the 70 in. case to NE2-092.
    none('NE2-093', [ROOM('bedroom'), ...FIVE().map((o) => (o.id === D2 ? rec(D2, at(144, 0), { height: 70 }) : o))]);
  });

  it('NE2-094: a door breaks the wall line, so a receptacle across it does not serve the wall beyond; with no door the room passes', () => {
    // Receptacles at s 150, 294, 438, 582 and 6 (x 150 y 0; x 240 y 54; x 162 y 120; x 18 y 120; x 6 y 0), 144 apart
    // round the room. A 36 in. door centered at x 120 on y 0 cuts s 102 to 138: the wall space s 6 to 102 left of it has
    // its end (s 102) 96 in. from s 6 and 48 in. from s 150 across the door.
    const recs = [rec(D1, at(150, 0)), rec(D2, at(240, 54)), rec(D3, at(162, 120)), rec(uid(503), at(18, 120)), rec(uid(504), at(6, 0))];
    failsOn('NE2-094', R1, [ROOM('bedroom'), door(uid(10), at(120, 0), 36), ...recs]);
    none('NE2-094', [ROOM('bedroom'), ...recs]);
    none('NE2-093', [ROOM('bedroom'), door(uid(10), at(120, 0), 36), ...recs]);
  });

  it('NE2-094: a wall 23 in. wide between a door and a corner is not wall space; 24 in. is', () => {
    // Doors cut the bottom wall from x w to 240, the whole top wall and the whole left wall, leaving the right wall
    // (s 240 to 360, served by D1 at its middle, s 300) and the corner stretch s 0 to w of the bottom wall.
    const doors = (w: number) => [door(uid(10), at(w + (240 - w) / 2, 0), 240 - w), door(uid(11), at(120, 120), 240), door(uid(12), at(0, 60), 120)];
    const r = [rec(D1, at(240, 60))];
    none('NE2-093', [ROOM('bedroom'), ...doors(23), ...r]);
    // At 24 in. the corner wall s 0 to 24 is wall space with no receptacle on it.
    expect(results('NE2-093', [ROOM('bedroom'), ...doors(24), ...r]).map((x) => x.status)).toEqual(['fail']);
  });

  it('NE2-095: a floor receptacle 20 in. from the wall does not count; at 18 in. it does', () => {
    // D3 at (220, 48) is 20 in. from the wall x 240 (it projects to s 288); at (222, 48) 18 in.
    failsOn('NE2-095', R1, [ROOM('living'), ...FIVE({ d3: rec(D3, at(220, 48)) })]);
    none('NE2-095', [ROOM('living'), ...FIVE({ d3: rec(D3, at(222, 48)) })]);
  });

  it('NE2-096: a receptacle serving a countertop (20 in. or less above it) does not count toward the wall spacing; 21 in. above counts', () => {
    // A top x 150 to 230, y 95 to 120, its wall edge on y 120 (s 370 to 450); with no box drawn under it its top is
    // 34 1/2 + 1 1/2 = 36 in. D4 at (168, 120) (s 432) sits on that wall line.
    const top = piece(P1, rect(150, 95, 230, 120), ['exposed', 'exposed', 'wall', 'exposed']);
    failsOn('NE2-096', R1, [ROOM('kitchen'), top, ...FIVE({ d4: rec(uid(503), at(168, 120), { height: 56 }) })]);
    none('NE2-096', [ROOM('kitchen'), top, ...FIVE({ d4: rec(uid(503), at(168, 120), { height: 57 }) })]);
  });

  it('NE2-097: a Kitchen receptacle on a 15 A circuit warns; on a 20 A circuit it passes; no circuit is named', () => {
    const on15 = results('NE2-097', [ROOM('kitchen'), circuit(C1, { breaker: 15 }), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C1 })]);
    expect(on15.map((r) => [r.objectId, r.status])).toEqual([
      [D1, 'fail'],
      [D2, 'fail'],
    ]);
    none('NE2-097', [ROOM('kitchen'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 })]);
    cannot('NE2-097', 'Circuit', [ROOM('kitchen'), rec(D1, at(60, 0))]);
    // The refrigerator exception: an individual 15 A circuit.
    none('NE2-097', [ROOM('kitchen'), circuit(C1, { breaker: 15, dedicated: true }), rec(D1, at(60, 0), { circuit: C1 })]);
  });

  it('NE2-098: a light on a small-appliance circuit warns; a dining (Living) receptacle on it passes', () => {
    const living = room(R2, rect(240, 0, 480, 120), 'living');
    failsOn('NE2-098', C1, [ROOM('kitchen'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 }), light(D2, at(60, 60), C1)]);
    none('NE2-098', [ROOM('kitchen'), living, circuit(C1), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(300, 0), { circuit: C1 })]);
  });

  it('NE2-099: countertop receptacles on one circuit warn; on two they pass; one also feeding another kitchen warns', () => {
    // A top x 0 to 120, y 95 to 120 along the wall y 120.
    const top = piece(P1, rect(0, 95, 120, 120), ['exposed', 'exposed', 'wall', 'exposed']);
    const base = [ROOM('kitchen'), top, circuit(C1), circuit(C2)];
    failsOn('NE2-099', R1, [...base, rec(D1, at(30, 120), { circuit: C1 }), rec(D2, at(90, 120), { circuit: C1 })]);
    none('NE2-099', [...base, rec(D1, at(30, 120), { circuit: C1 }), rec(D2, at(90, 120), { circuit: C2 })]);
    const k2 = room(R2, rect(240, 0, 480, 120), 'kitchen', 'existing');
    const list = results('NE2-099', [...base, k2, rec(D1, at(30, 120), { circuit: C1 }), rec(D2, at(90, 120), { circuit: C2 }), rec(D3, at(300, 0), { circuit: C2, status: 'existing' })]);
    expect(list.find((r) => r.objectId === R1)).toMatchObject({ status: 'fail', values: { measure: 'other_kitchen' } });
  });
});

describe('EZD-632 AC-EZD-632-1: countertops (NE2-100 to 105)', () => {
  const WALL_TOP = (o: { cutouts?: CutoutSpec[] } = {}, y0 = 95) => piece(P1, rect(0, y0, 120, 120), ['exposed', 'exposed', 'wall', 'exposed'], o);

  it('NE2-100: a kitchen countertop 25 in. deep with no receptacle warns; with one it passes; 11 in. deep needs none', () => {
    failsOn('NE2-100', P1, [ROOM('kitchen'), WALL_TOP()]);
    none('NE2-100', [ROOM('kitchen'), WALL_TOP(), rec(D1, at(60, 120))]);
    none('NE2-100', [ROOM('kitchen'), WALL_TOP({}, 109)]);
  });

  it('NE2-101: receptacles at 24, 72 and 96 in. along a 120 in. wall line pass; 95 15/16 in. leaves the end 24 1/16 in. away', () => {
    // The wall line runs from (120, 120) to (0, 120): s = 120 - x.
    const recs = (last: number) => [rec(D1, at(96, 120)), rec(D2, at(48, 120)), rec(D3, at(120 - last, 120))];
    none('NE2-101', [ROOM('kitchen'), WALL_TOP(), ...recs(96)]);
    failsOn('NE2-101', P1, [ROOM('kitchen'), WALL_TOP(), ...recs(95.9375)]);
  });

  it('NE2-101: a sink cutout breaks the run, so a receptacle across it does not serve the far side', () => {
    // Receptacles at s 24 and s 96 cover the line; a 30 in. sink cutout at x 45 to 75 (s 45 to 75) leaves s 75's
    // side served only by s 96 (21 in.) and s 45's by s 24 (21 in.): still passes. Move D2 to s 100: s 75 to 120 is
    // served from s 100 (25 and 20 in.): 25 > 24 warns.
    const sink: CutoutSpec = { kind: 'sink', center: at(60, 108), width: 30, depth: 20 };
    none('NE2-101', [ROOM('kitchen'), WALL_TOP({ cutouts: [sink] }), rec(D1, at(96, 120)), rec(D2, at(24, 120))]);
    failsOn('NE2-101', P1, [ROOM('kitchen'), WALL_TOP({ cutouts: [sink] }), rec(D1, at(96, 120)), rec(D2, at(20, 120))]);
  });

  it('NE2-102: a sink set 13 in. from the wall needs a receptacle for the space behind it; 11 in. needs none', () => {
    // A 40 in. deep top (y 80 to 120); a 30 x 20 sink cutout x 45 to 75. Centered at y 97 its back edge is y 107,
    // 13 in. from the wall; at y 99, 11 in.
    const top = (cy: number) => piece(P1, rect(0, 80, 120, 120), ['exposed', 'exposed', 'wall', 'exposed'], { cutouts: [{ kind: 'sink', center: at(60, cy), width: 30, depth: 20 }] });
    failsOn('NE2-102', P1, [ROOM('kitchen'), top(97), rec(D1, at(110, 120))]);
    none('NE2-102', [ROOM('kitchen'), top(99), rec(D1, at(110, 120))]);
    // Receptacles at x 80 and x 40 (s 40 and 80) serve the space behind it (s 45 to 75), each point within 24 in.
    none('NE2-102', [ROOM('kitchen'), top(97), rec(D1, at(80, 120)), rec(D2, at(40, 120))]);
  });

  it('NE2-105: a receptacle directly behind the sink does not count; the same space served from beside the sink passes', () => {
    const top = piece(P1, rect(0, 80, 120, 120), ['exposed', 'exposed', 'wall', 'exposed'], { cutouts: [{ kind: 'sink', center: at(60, 97), width: 30, depth: 20 }] });
    failsOn('NE2-105', P1, [ROOM('kitchen'), top, rec(D1, at(60, 120))]);
    none('NE2-105', [ROOM('kitchen'), top, rec(D1, at(80, 120)), rec(D2, at(40, 120))]);
    // NE2-102 leaves the blocked case to NE2-105.
    none('NE2-102', [ROOM('kitchen'), top, rec(D1, at(60, 120))]);
  });

  it('NE2-103 (8th): a 9 sq ft island with one receptacle passes; a 10 sq ft island with one warns (it needs 2)', () => {
    const island = (w: number) => piece(P1, rect(100, 30, 100 + w, 66), ['exposed', 'exposed', 'exposed', 'exposed']);
    // 36 x 36 = 1,296 sq in. = 9 sq ft; 40 x 36 = 1,440 sq in. = 10 sq ft.
    none('NE2-103', [ROOM('kitchen'), island(36), rec(D1, at(118, 48))], FBC8);
    expect(one('NE2-103', [ROOM('kitchen'), island(40), rec(D1, at(118, 48))], FBC8)).toMatchObject({
      status: 'fail',
      values: { measure: 'island_count', receptacles: 1, needs: 2 },
    });
    none('NE2-103', [ROOM('kitchen'), island(40), rec(D1, at(110, 48)), rec(D2, at(130, 48))], FBC8);
  });

  it('NE2-103 (8th): a peninsula needs a receptacle within 2 ft of its outer end', () => {
    // A 30 x 80 peninsula x 100 to 130, y 40 to 120, its wall edge the short end on y 120; its outer end y 40.
    // 2,400 sq in. = 16.7 sq ft needs 2.
    const pen = piece(P1, rect(100, 40, 130, 120), ['exposed', 'exposed', 'wall', 'exposed']);
    failsOn('NE2-103', P1, [ROOM('kitchen'), pen, rec(D1, at(115, 110)), rec(D2, at(115, 100))], FBC8);
    none('NE2-103', [ROOM('kitchen'), pen, rec(D1, at(115, 110)), rec(D2, at(115, 64))], FBC8);
  });

  it('NE2-100 (9th): an island may have no receptacle; it does not warn', () => {
    const island = piece(P1, rect(100, 30, 140, 66), ['exposed', 'exposed', 'exposed', 'exposed']);
    none('NE2-100', [ROOM('kitchen'), island]);
    failsOn('NE2-100', P1, [ROOM('kitchen'), island], FBC8);
  });

  it('NE2-104: a receptacle 10 in. below an island top with 6 in. overhang passes at 8th and warns at 9th; 13 in. below warns at 8th', () => {
    const island = piece(P1, rect(100, 30, 140, 66), ['exposed', 'exposed', 'exposed', 'exposed'], { overhang: 6 });
    // No box under it: the top is 36 in.; 26 in. is 10 in. below; 23 in. is 13 in. below. D1 sits on the cabinet side,
    // 6 in. in from the edge x 100.
    const at26 = [ROOM('kitchen'), island, rec(D1, at(106, 48), { height: 26 })];
    none('NE2-104', at26, FBC8);
    failsOn('NE2-104', D1, at26, FBC9);
    failsOn('NE2-104', D1, [ROOM('kitchen'), island, rec(D1, at(106, 48), { height: 23 })], FBC8);
    // With 7 in. of overhang the 2020 allowance is gone.
    failsOn('NE2-104', D1, [ROOM('kitchen'), piece(P1, rect(100, 30, 140, 66), ['exposed', 'exposed', 'exposed', 'exposed'], { overhang: 7 }), rec(D1, at(107, 48), { height: 26 })], FBC8);
  });

  it('NE2-104: the top height is the base box under it plus the piece thickness (30 + 1 1/2 = 31 1/2 in.)', () => {
    // A 36 x 24 base box 30 in. tall at x 102 to 138, y 36 to 60, under the island.
    const island = piece(P1, rect(100, 30, 140, 66), ['exposed', 'exposed', 'exposed', 'exposed'], { overhang: 6 });
    const box = baseBox(uid(20), uid(21), at(102, 36), 36, 24, 30);
    // 19 1/2 in. is 12 in. below 31 1/2: passes at 8th; 19 7/16 in. is 12 1/16 in. below: warns.
    none('NE2-104', [ROOM('kitchen'), island, ...box, rec(D1, at(102, 48), { height: 19.5 })], FBC8);
    failsOn('NE2-104', D1, [ROOM('kitchen'), island, ...box, rec(D1, at(102, 48), { height: 19.4375 })], FBC8);
  });
});

describe('EZD-632 AC-EZD-632-1: baths, laundry, garages, hallways, HVAC (NE2-106 to 116)', () => {
  it('NE2-106: a receptacle 36 in. from the basin passes; 36 1/16 in. warns', () => {
    // A 20 x 18 lavatory centered at (30, 12): x 20 to 40, y 3 to 21. A toilet makes the room a bathroom.
    const bath = [ROOM('bath'), fixture(F, 'lavatory', at(30, 12), 20, 18), fixture(uid(611), 'toilet', at(200, 100), 20, 28)];
    none('NE2-106', [...bath, rec(D1, at(76, 12))]);
    failsOn('NE2-106', F, [...bath, rec(D1, at(76.0625, 12))]);
  });

  // EZD-670 (Q-0791): NE2-108 and NE2-115 run on Porch or lanai and Foyer rooms (../../porch-sunroom-foyer.test.ts).
  it('NE2-107, 112, 113 (new dwellings only; accessory buildings, basements are not drawn) report not checked', () => {
    expect([...NOT_CHECKED_IDS].sort()).toEqual(['NE2-107', 'NE2-112', 'NE2-113']);
    for (const id of NOT_CHECKED_IDS) {
      expect(RULE(id).appliesTo, id).toEqual([]);
      none(id, [ROOM(null), rec(D1, at(60, 0))]);
    }
  });

  it('NE2-109: a laundry receptacle 72 in. from the washer passes; 72 1/16 in. warns', () => {
    // A 27 x 27 washer centered at (30, 20): x 16.5 to 43.5. The receptacle at (115.5, 20) is 72 in. from x 43.5.
    const laundry = [ROOM('laundry'), fixture(F, 'washer', at(30, 20), 27, 27)];
    none('NE2-109', [...laundry, rec(D1, at(115.5, 20))]);
    failsOn('NE2-109', R1, [...laundry, rec(D1, at(115.5625, 20))]);
    // The washer in a laundry area is this rule's, not NE2-091's.
    none('NE2-091', [...laundry, rec(D1, at(200, 20))]);
  });

  it('NE2-111: a 2-bay garage with 2 receptacles passes; with 1 it warns; Vehicle bays not set is named', () => {
    const garage = (bays?: number) => ROOM('garage', 'new', bays === undefined ? undefined : { vehicle_bays: bays });
    none('NE2-111', [garage(2), rec(D1, at(60, 0)), rec(D2, at(180, 0))]);
    failsOn('NE2-111', R1, [garage(2), rec(D1, at(60, 0))]);
    cannot('NE2-111', 'Vehicle bays', [garage(), rec(D1, at(60, 0))]);
    // Over 66 in. does not count.
    failsOn('NE2-111', R1, [garage(2), rec(D1, at(60, 0)), rec(D2, at(180, 0), { height: 67 })]);
  });

  it('NE2-110: a receptacle behind the water heater is in addition to the bay receptacles; a general one passes', () => {
    // A 22 x 22 water heater centered at (180, 14): back edge y 3; D2 at (180, 0) is 3 in. behind it.
    const garage = [ROOM('garage', 'new', { vehicle_bays: 2 }), fixture(F, 'water_heater', at(180, 14), 22, 22)];
    failsOn('NE2-110', R1, [...garage, rec(D1, at(60, 0)), rec(D2, at(180, 0))]);
    none('NE2-110', [...garage, rec(D1, at(60, 0)), rec(D2, at(120, 60))]);
    // The same short garage is not NE2-111's.
    none('NE2-111', [...garage, rec(D1, at(60, 0)), rec(D2, at(180, 0))]);
  });

  it('NE2-114: a hallway 120 in. long needs a receptacle; 119 15/16 in. needs none', () => {
    const hall = (len: number) => room(R1, rect(0, 0, len, 40), 'hallway');
    failsOn('NE2-114', R1, [hall(120)]);
    none('NE2-114', [hall(119.9375)]);
    none('NE2-114', [hall(120), rec(D1, at(60, 0))]);
  });

  it('NE2-116: a receptacle 300 in. from a New condenser passes; 300 1/16 in. warns; an attic air handler is a checklist item', () => {
    // A 30 x 30 condenser centered at (0, 0): x -15 to 15. The receptacle at (315, 0) is 300 in. from x 15.
    none('NE2-116', [hvac(H, 'condenser', at(0, 0), 30, 30), rec(D1, at(315, 0))]);
    failsOn('NE2-116', H, [hvac(H, 'condenser', at(0, 0), 30, 30), rec(D1, at(315.0625, 0))]);
    expect(one('NE2-116', [hvac(H, 'air_handler', at(0, 0), 30, 30, { equipment_location: 'attic' }), rec(D1, at(20, 0))])).toMatchObject({
      status: 'fail',
      values: { measure: 'attic' },
    });
  });
});

describe('EZD-632 AC-EZD-632-3: each Reminder appears when its trigger object exists and not otherwise', () => {
  const remind = (objects: ModelObject[], dwelling: string) => results('NE2-090', objects, FBC9, { dwelling_type: dwelling });

  it('NE2-090: once, with a New circuit, in a two-family or townhouse project; not single-family, not with no New circuit', () => {
    expect(remind([circuit(C1), circuit(C2)], 'two_family').map((r) => [r.status, r.objectId])).toEqual([['reminder', C1]]);
    expect(remind([circuit(C1)], 'townhouse')).toHaveLength(1);
    expect(remind([circuit(C1)], 'single_family')).toEqual([]);
    expect(remind([circuit(C1, { status: 'existing' })], 'two_family')).toEqual([]);
  });

  it('NE2-103 (9th, a Checklist item): with an island that has no receptacle; not once it has one', () => {
    const island = piece(P1, rect(100, 30, 140, 66), ['exposed', 'exposed', 'exposed', 'exposed']);
    expect(one('NE2-103', [ROOM('kitchen'), island])).toMatchObject({ status: 'reminder', objectId: P1 });
    none('NE2-103', [ROOM('kitchen'), island, rec(D1, at(120, 48))]);
    // A receptacle on the cabinet side below the top does not serve it at the 9th Edition.
    expect(one('NE2-103', [ROOM('kitchen'), island, rec(D1, at(102, 48), { height: 26 })])).toMatchObject({ status: 'reminder' });
  });
});

describe('EZD-632 one result for one defect (EZD-630 Settled grouping row)', () => {
  it('14 AWG on a 20 A circuit with two receptacles is listed once, under NE2-071 (EZD-631), not again under NE2-089', () => {
    const objects = [ROOM('bedroom'), circuit(C1, { wire: '14' }), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C1 })];
    const list = runCodeCheck({
      model: { objects } as never,
      edition: FBC9,
      registry: createRuleRegistry([...necRuleSets100230Part2([FBC9]), ...necRuleSets100230Part3([FBC9])]),
      verifiedRuleIds: new Set(),
      project: {},
    }).filter((r) => r.objectId === C1 && r.status === 'fail');
    expect(list.map((r) => r.ruleId)).toContain('NE2-071');
    expect(list.map((r) => r.ruleId)).not.toContain('NE2-089');
  });
});

// EZD-656 (Q-0789; phase-57 EZD-656 "Widens to gas furnaces: ... NE2-116"): the catalog's 25 ft (300 in.) to heating
// equipment, on a New gas furnace.
describe('EZD-656 NE2-116 on a New gas furnace', () => {
  it('a receptacle 300 in. from a New gas furnace passes; 300 1/16 in. warns; an oil furnace is not widened', () => {
    // A 22 x 30 furnace centered at (0, 0): x -11 to 11. The receptacle at (311, 0) is 300 in. from x 11.
    none('NE2-116', [hvac(H, 'gas_furnace', at(0, 0), 22, 30), rec(D1, at(311, 0))]);
    failsOn('NE2-116', H, [hvac(H, 'gas_furnace', at(0, 0), 22, 30), rec(D1, at(311.0625, 0))]);
    none('NE2-116', [hvac(H, 'oil_furnace', at(0, 0), 22, 30), rec(D1, at(311.0625, 0))]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// EZD-3115 AC-EZD-3115-3: the countertop tests above with their model in the new shapes. The room's four walls
// stand on its outline with their thickness outside, cabinets are hosted on a wall face or on an island or
// peninsula run (with the run listing them), and receptacles are hosted on a wall face or a run side at an offset
// and a height. Each hosted place is the old point read along its wall: the top wall runs west to east from (0, 120),
// its room face its right one, so a receptacle at (x, 120) is offset x on it. A run side's offset is from the run's
// start (front and back) or from its back toward its front (the ends). The old receptacles with no height are given
// 42 in. (6 in. over a 36 in. top, inside NE2-104's 20 in.). Expected results are the hand-worked ones above.
describe('EZD-3115 AC-EZD-3115-3: countertops (NE2-100 to 106) with hosted cabinets and hosted devices', () => {
  const W_SOUTH = uid(30);
  const W_EAST = uid(31);
  const W_NORTH = uid(32);
  const W_WEST = uid(33);
  const wall = (id: string, start: Point, end: Point, thicknessSide: 'left' | 'right'): ModelObject => {
    const made = createWallData({ start, end, level: F1, thicknessSide, status: 'existing' });
    if (!made.ok) throw new Error(id);
    return { id, type: 'wall', data: made.data } as ModelObject;
  };
  // South and east walls have the room on their left face, north and west on their right.
  const WALLS = [
    wall(W_SOUTH, at(0, 0), at(240, 0), 'right'),
    wall(W_EAST, at(240, 0), at(240, 120), 'right'),
    wall(W_NORTH, at(0, 120), at(240, 120), 'left'),
    wall(W_WEST, at(0, 0), at(0, 120), 'left'),
  ];
  const KITCHEN = [ROOM('kitchen'), ...WALLS];
  type HostOpts = { height?: number; protection?: 'gfci' };
  const hosted = (id: string, host: Record<string, unknown>, o: HostOpts = {}): ModelObject =>
    ({
      id,
      type: 'device',
      data: {
        geometry: { host: { ...host, height: o.height ?? 42 } },
        status: 'new',
        level: F1,
        attributes: { kind: 'receptacle_duplex', ...(o.protection ? { protection: o.protection } : {}) },
      },
    }) as ModelObject;
  const onNorth = (id: string, x: number, o: HostOpts = {}) => hosted(id, { kind: 'wall', wallId: W_NORTH, side: 'right', offset: x }, o);
  const onRun = (id: string, runId: string, side: string, offset: number, o: HostOpts = {}) => hosted(id, { kind: 'run_side', runId, side, offset }, o);

  type BoxSpec = { id: string; offset: number; width: number; depth?: number; height?: number; heightOverride?: number; boxType?: string };
  const box = (b: BoxSpec, host: Record<string, unknown>): ModelObject =>
    ({
      id: b.id,
      type: 'cabinet_box',
      data: {
        geometry: { host, offset: b.offset },
        status: 'new',
        level: F1,
        attributes: {
          code: 'B',
          boxType: b.boxType ?? 'base',
          width: b.width,
          depth: b.depth ?? 24,
          height: b.height ?? 34.5,
          faceLayout: 'doors_2',
          hingeSide: 'pair',
          finishedEnds: 'none',
          catalogItemId: null,
          finish: null,
          group: 'base',
          counter: true,
          ...(b.heightOverride === undefined ? {} : { heightOverride: b.heightOverride }),
        },
      },
    }) as ModelObject;
  /** Base boxes hosted on the north wall's room face, in a run hosted on that wall from its start. */
  const northRun = (boxes: BoxSpec[]): ModelObject[] => [
    {
      id: uid(40),
      type: 'cabinet_run',
      data: { geometry: { hostWallId: W_NORTH, start: at(0, 120), axis: { x: 1, y: 0 } }, level: F1, attributes: { name: 'Run', base: boxes.map((b) => b.id), upper: [] } },
    } as ModelObject,
    ...boxes.map((b) => box(b, { kind: 'wall', wallId: W_NORTH, side: 'right' })),
  ];
  /** An island or peninsula run from `start` along `axis`, its front on the axis's left, its boxes hosted on it. */
  const islandRun = (runId: string, start: Point, axis: Point, boxes: BoxSpec[], kind: 'island' | 'peninsula' = 'island', overhang = 0): ModelObject[] => [
    {
      id: runId,
      type: 'cabinet_run',
      data: {
        geometry: { hostWallId: null, start, axis },
        level: F1,
        attributes: {
          name: 'Island',
          base: boxes.map((b) => b.id),
          upper: [],
          kind,
          ...(kind === 'peninsula' ? { attachedWallId: W_NORTH } : {}),
          overhang: { front: overhang, back: overhang, left: overhang, right: overhang },
        },
      },
    } as ModelObject,
    ...boxes.map((b) => box(b, { kind: 'run', runId })),
  ];
  const WALL_TOP = (o: { cutouts?: CutoutSpec[] } = {}, y0 = 95) => piece(P1, rect(0, y0, 120, 120), ['exposed', 'exposed', 'wall', 'exposed'], o);
  // Boxes x 0 to 120 under the wall top (24 in. deep, y 96 to 120): its top stays 34 1/2 + 1 1/2 = 36 in.
  const UNDER = northRun([{ id: uid(41), offset: 0, width: 120 }]);

  it('the hosted fixtures are valid stored objects', () => {
    const all = [...WALLS, ...UNDER, ...islandRun(uid(50), at(100, 30), { x: 1, y: 0 }, [{ id: uid(51), offset: 0, width: 36, depth: 36 }]), onNorth(D1, 60), onRun(D2, uid(50), 'front', 18, { height: 26 })];
    for (const o of all) expect(parseStoredObject({ ...o, schema_version: CURRENT_SCHEMA_VERSION } as never).ok, `${o.type} ${o.id}`).toBe(true);
  });

  it('NE2-100: a kitchen countertop with no receptacle warns; with one hosted on its wall it passes; 11 in. deep needs none', () => {
    failsOn('NE2-100', P1, [...KITCHEN, ...UNDER, WALL_TOP()]);
    none('NE2-100', [...KITCHEN, ...UNDER, WALL_TOP(), onNorth(D1, 60)]);
    none('NE2-100', [...KITCHEN, WALL_TOP({}, 109)]);
  });

  it('NE2-101: hosted receptacles at offsets 96, 48 and 24 pass; 24 1/16 leaves the end 24 1/16 in. away', () => {
    none('NE2-101', [...KITCHEN, ...UNDER, WALL_TOP(), onNorth(D1, 96), onNorth(D2, 48), onNorth(D3, 24)]);
    failsOn('NE2-101', P1, [...KITCHEN, ...UNDER, WALL_TOP(), onNorth(D1, 96), onNorth(D2, 48), onNorth(D3, 24.0625)]);
  });

  it('NE2-101: a hosted sink base (x 45 to 75) breaks the run as the sink cutout did', () => {
    // Boxes 0-45, a 30 in. sink base 45-75, 75-120. Its plan outline (y 96 to 120) shadows x 45 to 75 (s 45 to 75)
    // of the wall line, as the 30 in. cutout at x 45 to 75 did: offsets 96 and 24 (s 24 and 96) pass, 96 and 20
    // (s 24 and 100: s 75 is 25 in. away) warn.
    const sinkRun = northRun([
      { id: uid(41), offset: 0, width: 45 },
      { id: uid(42), offset: 45, width: 30, boxType: 'sink_base' },
      { id: uid(43), offset: 75, width: 45 },
    ]);
    none('NE2-101', [...KITCHEN, ...sinkRun, WALL_TOP(), onNorth(D1, 96), onNorth(D2, 24)]);
    failsOn('NE2-101', P1, [...KITCHEN, ...sinkRun, WALL_TOP(), onNorth(D1, 96), onNorth(D2, 20)]);
    // Without the sink base the line is unbroken: the wall line runs from x 120 to x 0 (s = 120 - x), so offsets 96
    // and 24 are s 24 and 96, and the middle s 60 is 36 in. from each: it warns.
    failsOn('NE2-101', P1, [...KITCHEN, ...UNDER, WALL_TOP(), onNorth(D1, 96), onNorth(D2, 24)]);
  });

  it('NE2-102 and NE2-105: the space behind a sink set 13 in. from the wall, with hosted cabinets and receptacles', () => {
    const top = (cy: number) => piece(P1, rect(0, 80, 120, 120), ['exposed', 'exposed', 'wall', 'exposed'], { cutouts: [{ kind: 'sink', center: at(60, cy), width: 30, depth: 20 }] });
    const deep = northRun([{ id: uid(41), offset: 0, width: 120, depth: 39 }]);
    failsOn('NE2-102', P1, [...KITCHEN, ...deep, top(97), onNorth(D1, 110)]);
    none('NE2-102', [...KITCHEN, ...deep, top(99), onNorth(D1, 110)]);
    none('NE2-102', [...KITCHEN, ...deep, top(97), onNorth(D1, 80), onNorth(D2, 40)]);
    failsOn('NE2-105', P1, [...KITCHEN, ...deep, top(97), onNorth(D1, 60)]);
    none('NE2-105', [...KITCHEN, ...deep, top(97), onNorth(D1, 80), onNorth(D2, 40)]);
    none('NE2-102', [...KITCHEN, ...deep, top(97), onNorth(D1, 60)]);
  });

  it('NE2-103 (8th): a hosted island 9 sq ft with one receptacle passes; 10 sq ft with one warns; two pass', () => {
    // Island boxes x 100 to 100 + w, y 30 to 66 (36 deep), the run along x from (100, 30), front north (y 66). A
    // receptacle on the front at offset 18 is at (118, 66), 26 in. high: 10 in. under the 36 in. top with 1 1/2 in.
    // of overhang, so it serves at the 8th Edition.
    const island = (w: number) => [
      ...islandRun(uid(50), at(100, 30), { x: 1, y: 0 }, [{ id: uid(51), offset: 0, width: w, depth: 36 }]),
      piece(P1, rect(100, 30, 100 + w, 66), ['exposed', 'exposed', 'exposed', 'exposed']),
    ];
    const front = (id: string, offset: number) => onRun(id, uid(50), 'front', offset, { height: 26 });
    none('NE2-103', [...KITCHEN, ...island(36), front(D1, 18)], FBC8);
    expect(one('NE2-103', [...KITCHEN, ...island(40), front(D1, 18)], FBC8)).toMatchObject({
      status: 'fail',
      values: { measure: 'island_count', receptacles: 1, needs: 2 },
    });
    none('NE2-103', [...KITCHEN, ...island(40), front(D1, 10), front(D2, 30)], FBC8);
  });

  it('NE2-103 (8th): a hosted peninsula needs a receptacle within 2 ft of its outer end', () => {
    // Peninsula boxes along y from the north wall (y 120) south to y 40, x 100 to 130: the run starts at (100, 120)
    // with axis (0, -1), so its front (the axis's left) faces east, x 130. A front receptacle's offset runs from the
    // viewer's left end of the cabinets (EZD-3054), here the outer end, so offset t is at (130, 40 + t): offsets 70 and
    // 60 are 70 and 60 in. from the outer end y 40; offset 24 (y 64) is 24 in.
    const pen = [
      ...islandRun(uid(50), at(100, 120), { x: 0, y: -1 }, [{ id: uid(51), offset: 0, width: 80, depth: 30 }], 'peninsula'),
      piece(P1, rect(100, 40, 130, 120), ['exposed', 'exposed', 'wall', 'exposed']),
    ];
    const front = (id: string, offset: number) => onRun(id, uid(50), 'front', offset, { height: 26 });
    failsOn('NE2-103', P1, [...KITCHEN, ...pen, front(D1, 70), front(D2, 60)], FBC8);
    none('NE2-103', [...KITCHEN, ...pen, front(D1, 70), front(D2, 24)], FBC8);
  });

  it('NE2-100 (9th): a hosted island may have no receptacle; at the 8th it warns', () => {
    const island = [
      ...islandRun(uid(50), at(100, 30), { x: 1, y: 0 }, [{ id: uid(51), offset: 0, width: 40, depth: 36 }]),
      piece(P1, rect(100, 30, 140, 66), ['exposed', 'exposed', 'exposed', 'exposed']),
    ];
    none('NE2-100', [...KITCHEN, ...island]);
    failsOn('NE2-100', P1, [...KITCHEN, ...island], FBC8);
  });

  it('NE2-104: a receptacle on the island\'s end 10 in. below its top with 6 in. overhang passes at 8th and warns at 9th', () => {
    // Boxes x 106 to 134, y 36 to 60 under a top grown 6 in. each way (x 100 to 140, y 30 to 66). The run starts at
    // (106, 36); its left end (its start end, EZD-3054) is x 106, and a receptacle there at offset 12 from the front is
    // at (106, 48), 6 in. in from the top's edge x 100, as before.
    const island = (overhang: number) => {
      const x0 = 100 + overhang;
      return [
        ...islandRun(uid(50), at(x0, 30 + overhang), { x: 1, y: 0 }, [{ id: uid(51), offset: 0, width: 40 - 2 * overhang, depth: 36 - 2 * overhang }], 'island', overhang),
        piece(P1, rect(100, 30, 140, 66), ['exposed', 'exposed', 'exposed', 'exposed'], { overhang }),
      ];
    };
    const end = (h: number, overhang = 6) => onRun(D1, uid(50), 'left', 18 - overhang, { height: h });
    none('NE2-104', [...KITCHEN, ...island(6), end(26)], FBC8);
    failsOn('NE2-104', D1, [...KITCHEN, ...island(6), end(26)], FBC9);
    failsOn('NE2-104', D1, [...KITCHEN, ...island(6), end(23)], FBC8);
    // 7 in. of overhang: the receptacle at (107, 48) is 7 in. in, and the 2020 allowance is gone.
    failsOn('NE2-104', D1, [...KITCHEN, ...island(7), end(26, 7)], FBC8);
  });

  it('NE2-104: the hosted island\'s top is its 30 in. box plus the piece (31 1/2 in.)', () => {
    // A 36 x 24 box 30 in. tall at x 102 to 138, y 36 to 60; the receptacle on its start end at offset 12: (102, 48).
    const island = [
      ...islandRun(uid(50), at(102, 36), { x: 1, y: 0 }, [{ id: uid(51), offset: 0, width: 36, depth: 24, height: 30, heightOverride: 30 }]),
      piece(P1, rect(100, 30, 140, 66), ['exposed', 'exposed', 'exposed', 'exposed'], { overhang: 6 }),
    ];
    none('NE2-104', [...KITCHEN, ...island, onRun(D1, uid(50), 'left', 12, { height: 19.5 })], FBC8);
    failsOn('NE2-104', D1, [...KITCHEN, ...island, onRun(D1, uid(50), 'left', 12, { height: 19.4375 })], FBC8);
  });

  it('NE2-106: a receptacle hosted on the bath wall 36 in. from the basin passes; 36 1/16 in. warns', () => {
    // A 20 x 18 lavatory against the south wall, centred at (30, 9): x 20 to 40, y 0 to 18. A receptacle on the south
    // wall's room face at offset x is at (x, 0), x - 40 in. from the basin: 76 is 36 in., 76 1/16 is 36 1/16 in.
    const bath = [ROOM('bath'), ...WALLS, fixture(F, 'lavatory', at(30, 9), 20, 18), fixture(uid(611), 'toilet', at(200, 100), 20, 28)];
    const onSouth = (x: number) => hosted(D1, { kind: 'wall', wallId: W_SOUTH, side: 'left', offset: x }, { height: 16 });
    none('NE2-106', [...bath, onSouth(76)]);
    failsOn('NE2-106', F, [...bath, onSouth(76.0625)]);
  });
});
