// EZD-631 Code rules: NEC Art. 100-230 (2 of 4), AC-EZD-631-1..4. Expected values come from the catalog's check text
// (vault/spec/code-rules.json NE2-048 to NE2-082: 6 ft GFCI reach, 25 ft service receptacle, 20 A required circuits,
// 15/20 A AFCI circuits and 10 A at the 2023 NEC, the standard ratings 15 to 50 A, 14 AWG on 15 A, 12 AWG on 20 A,
// 10 AWG on 30 A, 8.75 kW ranges on 40 A, Table 210.21(B)(2) 12/16/24 A and Table 210.21(B)(3)), the 09b voltage-drop
// test value (20 A, 12 AWG copper, 58 ft, 120 V gives 3.1%; 56 ft 2.95%) and the fixtures the Settled rows of
// vault/build/assumptions/EZD-631.md give (a refrigerator receptacle 8 ft from the sink warns at 9th and passes at 8th;
// an unprotected dryer warns at 9th and not at 8th, a dishwasher at both; 8,750 W on 30 A warns and on 40 A passes;
// 2,500 VA on a 20 A 1-pole circuit warns and 2,400 VA passes), never from running the code. Distances are worked by
// hand. Model inches, y up. A fixture of width w and depth d centered at (cx, cy) with axis (1, 0) covers x cx ± w/2
// and y cy ± d/2.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F1, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult, type CodeRule } from '../../engine';
import { necRuleSets100230Part1 } from '../nec-100-230-1';
import {
  NEC_100_230_2_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  necRuleSets100230Part2,
  necRules100230Part2,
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
// ticket owns": EZD-631 owns NE2-048 to NE2-082).
const CATALOG = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE2-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 48 && Number(r.id.slice(4)) <= 82);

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

function room(id: string, boundary: Point[], roomType: string | null, code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'existing',
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
      ...(code ? { code } : {}),
    },
  } as ModelObject;
}

const P = uid(200);
function panel(status: Status = 'new'): ModelObject {
  return {
    id: P,
    type: 'panel',
    data: {
      geometry: { point: at(-50, -50) },
      status,
      level: F1,
      attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 },
    },
  } as ModelObject;
}

type DevOpts = { status?: Status; circuit?: string; protection?: 'gfci' | 'afci' | 'dual'; code?: Record<string, unknown> };
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.protection) attributes.protection = o.protection;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}
const rec = (id: string, point: Point, o: DevOpts = {}) => dev(id, 'receptacle_duplex', point, o);

type CircuitOpts = {
  status?: Status;
  space?: number;
  poles?: 1 | 2;
  name?: string;
  breaker?: number;
  wire?: string;
  material?: 'copper' | 'aluminum';
  protection?: 'gfci' | 'afci' | 'dual' | null;
  dedicated?: boolean;
  load?: number;
  runLength?: number;
  code?: Record<string, unknown>;
};
function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = {
    panel: P,
    space: o.space ?? 1,
    poles: o.poles ?? 1,
    name: o.name ?? 'C',
    breaker: o.breaker ?? 20,
    protection: o.protection ?? null,
    dedicated: o.dedicated ?? false,
    load: o.load ?? 0,
  };
  if (o.wire) attributes.wire = o.wire;
  if (o.material) attributes.material = o.material;
  if (o.runLength !== undefined) attributes.runLength = o.runLength;
  return { id, type: 'circuit', data: { status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) } } as ModelObject;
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
type PointOpts = { serves?: string | null; circuit?: string | null; protection?: 'gfci' | 'afci' | null; volts?: 120 | 240; amps?: number; point?: Point };
function electricPoint(id: string, o: PointOpts = {}): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: o.point ?? at(-30, -30) },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'electric',
        volts: o.volts ?? 240,
        amps: o.amps ?? 20,
        servesObjectId: o.serves ?? null,
        circuit: o.circuit ?? null,
        protection: o.protection ?? null,
      },
    },
  } as ModelObject;
}
function gasPoint(id: string, serves: string): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: { geometry: { point: at(-30, -30) }, status: 'new', level: F1, attributes: { kind: 'gas', volts: null, amps: null, servesObjectId: serves } },
  } as ModelObject;
}
function top(id: string, outline: Point[]): ModelObject {
  return { id, type: 'countertop_piece', data: { geometry: { outline }, status: 'new', level: F1, attributes: {} } } as ModelObject;
}
function opening(id: string, wallId: string, center: Point, width: number): ModelObject {
  return {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: wallId, axis: null },
      status: 'existing',
      level: F1,
      attributes: { kind: 'door', width, height: 80, swing: null, hand: null },
    },
  } as unknown as ModelObject;
}

// Runs one rule alone (so no other rule's result replaces it), as the engine runs it.
const RULE = (id: string, edition = FBC9): CodeRule => {
  const r = necRules100230Part2(edition).find((x) => x.id === id);
  if (r === undefined) throw new Error(id);
  return r;
};
function results(id: string, objects: ModelObject[], edition = FBC9): CheckResult[] {
  const r = RULE(id, edition);
  const registry = createRuleRegistry([{ code: r.code, edition, rules: [r] }]);
  return runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project: {} });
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
const reminds = (id: string, objects: ModelObject[], edition = FBC9) =>
  expect(one(id, objects, edition)).toMatchObject({ status: 'reminder' });

// This slot's rules alone, every one, as the app registers them; and with EZD-630's (NE2-001 to 047) before them.
const slotRun = (objects: ModelObject[], edition = FBC9) =>
  runCodeCheck({ model: { objects } as never, edition, registry: createRuleRegistry(necRuleSets100230Part2([edition])), verifiedRuleIds: new Set(), project: {} });
const withPart1 = (objects: ModelObject[], edition = FBC9) =>
  runCodeCheck({
    model: { objects } as never,
    edition,
    registry: createRuleRegistry([...necRuleSets100230Part1([edition]), ...necRuleSets100230Part2([edition])]),
    verifiedRuleIds: new Set(),
    project: {},
  });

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

// A 240 x 120 room x 0 to 240, y 0 to 120, and a second one to its right, x 240 to 480.
const ROOM = (type: string | null, code?: Record<string, unknown>) => room(R1, rect(0, 0, 240, 120), type, code);
const ROOM2 = (type: string | null, code?: Record<string, unknown>) => room(R2, rect(240, 0, 480, 120), type, code);
// A 30 x 22 sink centered at (30, 12): x 15 to 45, y 1 to 23.
const SINK = (id = F) => fixture(id, 'sink', at(30, 12), 30, 22);
// A bathroom: a lavatory and a toilet in the room.
const BATH_FIXTURES = [fixture(uid(610), 'lavatory', at(200, 12), 20, 18), fixture(uid(611), 'toilet', at(200, 100), 20, 28)];

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-631 AC-EZD-631-4: every catalog id NE2-048 to NE2-082 has a registered rule', () => {
  it('reads 35 ids from the catalog: 26 Automatic, 6 Needs data, 3 Reminder', () => {
    expect(CATALOG).toHaveLength(35);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([26, 6, 3]);
  });

  it('registers each id once per edition, with its code, type, trigger, both sections and link from the catalog', () => {
    const reg = createRuleRegistry(necRuleSets100230Part2(EDITIONS));
    for (const edition of EDITIONS) {
      const ids = [...reg.ruleIds(edition)].sort();
      const expected = CATALOG.map((r) => r.id).filter((id) => edition === FBC9 || !NINTH_EDITION_ONLY.has(id));
      expect(ids, edition).toEqual([...expected].sort());
    }
    expect(reg.ruleIds(FBC9)).toHaveLength(35);
    expect(reg.ruleIds(FBC8)).toHaveLength(34);
    for (const c of CATALOG) {
      const r = NEC_100_230_2_RULES.find((x) => x.id === c.id);
      expect(r, c.id).toBeDefined();
      expect(r!.code, c.id).toBe(c.code);
      expect(r!.type, c.id).toBe(TYPE[c.type]);
      expect(r!.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r!.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(r!.url, c.id).toBe(c.url === '' ? null : c.url);
    }
  });

  it('NE2-051 (section_now "none in 2020") is registered for the 9th Edition only', () => {
    expect([...NINTH_EDITION_ONLY]).toEqual(['NE2-051']);
    expect(CATALOG.find((c) => c.id === 'NE2-051')?.section_now).toBe('none in 2020');
    expect(necRules100230Part2(FBC8).map((r) => r.id)).not.toContain('NE2-051');
  });

  it('a missing id would fail: the registry is compared with the catalog list, not with itself', () => {
    const short = createRuleRegistry([{ code: 'NEC', edition: FBC9, rules: NEC_100_230_2_RULES.filter((r) => r.id !== 'NE2-066') }]);
    expect(CATALOG.map((c) => c.id).filter((id) => !short.ruleIds(FBC9).includes(id))).toEqual(['NE2-066']);
  });

  it('registers next to EZD-630 with no id twice', () => {
    expect(() => createRuleRegistry([...necRuleSets100230Part1(EDITIONS), ...necRuleSets100230Part2(EDITIONS)])).not.toThrow();
  });
});

describe('EZD-631 AC-EZD-631-1 and AC-EZD-631-2: Automatic and Needs data rules, a failing and a passing fixture each', () => {
  it('NE2-048, 049, 053, 058 (crawl spaces, basements, boathouses are not drawn) report not checked: they never run', () => {
    expect([...NOT_CHECKED_IDS].sort()).toEqual(['NE2-048', 'NE2-049', 'NE2-053', 'NE2-058']);
    const objects = [ROOM(null), rec(D1, at(60, 0)), dev(D2, 'recessed_light', at(60, 60))];
    for (const id of NOT_CHECKED_IDS) {
      expect(RULE(id).appliesTo, id).toEqual([]);
      none(id, objects);
    }
  });

  it('NE2-050 (9th Edition): a Kitchen refrigerator receptacle 8 ft from the sink without GFCI warns; GFCI passes', () => {
    // Receptacle at (141, 0): 96 in. from the sink's corner (45, 1).
    const base = [ROOM('kitchen'), SINK()];
    failsOn('NE2-050', D1, [...base, rec(D1, at(141, 0))]);
    none('NE2-050', [...base, rec(D1, at(141, 0), { protection: 'gfci' })]);
  });

  it('NE2-050 (8th Edition): the same receptacle passes; one serving the countertop or within 6 ft of the sink warns', () => {
    const base = [ROOM('kitchen'), SINK()];
    none('NE2-050', [...base, rec(D1, at(141, 0))], FBC8);
    // A countertop x 120 to 200, y 0 to 25; the receptacle at (160, 0) is on its edge.
    failsOn('NE2-050', D1, [...base, top(uid(650), rect(120, 0, 200, 25)), rec(D1, at(160, 0))], FBC8);
    // 60 in. from the sink's edge x 45.
    failsOn('NE2-050', D1, [...base, rec(D1, at(105, 12))], FBC8);
  });

  it('NE2-051 (9th only): a wet bar (a sink and a refrigerator in a Living room) needs GFCI; a sink alone does not make one', () => {
    failsOn('NE2-051', D1, [ROOM('living'), SINK(), fixture(uid(601), 'refrigerator', at(100, 15), 30, 30), rec(D1, at(200, 120))]);
    none('NE2-051', [ROOM('living'), SINK(), rec(D1, at(200, 120))]);
    none('NE2-051', [ROOM('living'), SINK(), fixture(uid(601), 'refrigerator', at(100, 15), 30, 30), rec(D1, at(200, 120), { protection: 'gfci' })]);
  });

  it('NE2-052: a receptacle 72 in. from a sink needs GFCI; 72 1/16 in. does not', () => {
    // The sink's edge is x 45 at y 12.
    failsOn('NE2-052', D1, [ROOM('living'), SINK(), rec(D1, at(117, 12))]);
    none('NE2-052', [ROOM('living'), SINK(), rec(D1, at(117.0625, 12))]);
  });

  it('NE2-052: a wall between breaks the path; a doorway in it keeps the sink in reach (57 in. through the door)', () => {
    // A wall along y = 60; the receptacle at (30, 80) is 57 in. straight from the sink's top edge y 23.
    const w = wallObj(uid(1), at(0, 60), at(240, 60), 'right');
    const base = [ROOM('living'), SINK(), w as ModelObject, rec(D1, at(30, 80))];
    none('NE2-052', base);
    failsOn('NE2-052', D1, [...base, opening(uid(2), uid(1), at(30, 60), 32)]);
  });

  it('NE2-054: a receptacle 50 in. from a tub in a Bedroom needs GFCI; in a bathroom it is NE2-045\'s, not this rule\'s', () => {
    // A 60 x 30 tub centered at (30, 30): x 0 to 60.
    const tub = fixture(uid(620), 'tub', at(30, 30), 60, 30);
    failsOn('NE2-054', D1, [ROOM('bedroom'), tub, rec(D1, at(110, 30))]);
    none('NE2-054', [ROOM('bedroom'), tub, rec(D1, at(140, 30))]);
    none('NE2-054', [ROOM('bath'), tub, fixture(uid(610), 'lavatory', at(200, 12), 20, 18), rec(D1, at(110, 30))]);
  });

  it('NE2-055: every Laundry receptacle needs GFCI; a GFCI breaker protects it', () => {
    failsOn('NE2-055', D1, [ROOM('laundry'), rec(D1, at(60, 0))]);
    none('NE2-055', [ROOM('laundry'), circuit(C1, { protection: 'gfci' }), rec(D1, at(60, 0), { circuit: C1 })]);
  });

  it('NE2-056: a receptacle in a room marked damp needs GFCI; dry passes; Location not set in an Other room is named', () => {
    failsOn('NE2-056', D1, [ROOM('other', { location_class: 'damp' }), rec(D1, at(60, 0))]);
    none('NE2-056', [ROOM('other', { location_class: 'dry' }), rec(D1, at(60, 0))]);
    cannot('NE2-056', 'Location', [ROOM('other'), rec(D1, at(60, 0))]);
    cannot('NE2-056', 'Location', [ROOM(null), rec(D1, at(60, 0))]);
    // A typed Bedroom is not asked.
    none('NE2-056', [ROOM('bedroom'), rec(D1, at(60, 0))]);
  });

  it('NE2-059: an unprotected dishwasher warns at both editions; its point\'s GFCI passes; no electric point is named', () => {
    const dw = fixture(F, 'dishwasher', at(60, 12), 24, 24);
    for (const edition of EDITIONS) {
      failsOn('NE2-059', F, [ROOM('kitchen'), dw, electricPoint(U, { serves: F, volts: 120, amps: 10 })], edition);
      none('NE2-059', [ROOM('kitchen'), dw, electricPoint(U, { serves: F, volts: 120, amps: 10, protection: 'gfci' })], edition);
      cannot('NE2-059', 'Electric point', [ROOM('kitchen'), dw], edition);
    }
    none('NE2-059', [ROOM('kitchen'), dw, circuit(C1, { protection: 'gfci' }), electricPoint(U, { serves: F, circuit: C1 })]);
  });

  it('NE2-059: an unprotected dryer warns at the 9th Edition and not at the 8th; a gas range is not electric', () => {
    const dryer = fixture(F, 'dryer', at(60, 15), 27, 30);
    failsOn('NE2-059', F, [ROOM('laundry'), dryer, electricPoint(U, { serves: F, volts: 240, amps: 30 })]);
    none('NE2-059', [ROOM('laundry'), dryer, electricPoint(U, { serves: F, volts: 240, amps: 30 })], FBC8);
    none('NE2-059', [ROOM('kitchen'), fixture(F, 'range', at(60, 15), 30, 26), gasPoint(U, F)]);
  });

  it('NE2-060: the receptacle nearest an air handler, within 25 ft, needs GFCI; a GFCI one passes; a farther one is not it', () => {
    // Air handler 24 x 24 centered at (60, 60): its edge y 48; D1 at (60, 0) is 48 in. away, D2 at (230, 0) farther.
    const ah = hvac(H, 'air_handler', at(60, 60), 24, 24);
    const objects = [ROOM('closet'), ah, rec(D1, at(60, 0)), rec(D2, at(230, 0))];
    failsOn('NE2-060', D1, objects);
    none('NE2-060', [ROOM('closet'), ah, rec(D1, at(60, 0), { protection: 'gfci' }), rec(D2, at(230, 0))]);
    // 330 in. away (more than 25 ft): no service receptacle.
    none('NE2-060', [ROOM('closet'), ah, rec(D1, at(60, 60 - 12 - 330))]);
  });

  it('NE2-061: an unlisted outdoor condenser without GFCI warns; listed passes; Listed HVAC equipment not set is named', () => {
    const cond = (code?: Record<string, unknown>) => hvac(H, 'condenser', at(400, 400), 30, 30, code);
    failsOn('NE2-061', H, [ROOM('living'), cond({ listed_hvac: false }), electricPoint(U, { serves: H })]);
    none('NE2-061', [ROOM('living'), cond({ listed_hvac: true }), electricPoint(U, { serves: H })]);
    none('NE2-061', [ROOM('living'), cond({ listed_hvac: false }), electricPoint(U, { serves: H, protection: 'gfci' })]);
    cannot('NE2-061', 'Listed HVAC equipment', [ROOM('living'), cond(), electricPoint(U, { serves: H })]);
  });

  it('NE2-061: an outdoor hardwired outlet on a 20 A circuit needs GFCI; on a 60 A circuit (over 50 A) it does not', () => {
    const outside = at(400, 400);
    failsOn('NE2-061', U, [ROOM('living'), circuit(C1, { breaker: 20 }), electricPoint(U, { point: outside, circuit: C1 })]);
    none('NE2-061', [ROOM('living'), circuit(C1, { breaker: 60, poles: 2 }), electricPoint(U, { point: outside, circuit: C1 })]);
    // Inside a room it is not outdoors.
    none('NE2-061', [ROOM('living'), circuit(C1), electricPoint(U, { point: at(60, 60), circuit: C1 })]);
  });

  it('NE2-063: Kitchen receptacles on one 20 A circuit warn; on two 20 A circuits pass; a receptacle on no circuit is named', () => {
    const k = [ROOM('kitchen'), circuit(C1), circuit(C2, { space: 3 })];
    failsOn('NE2-063', R1, [...k, rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C1 })]);
    none('NE2-063', [...k, rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C2 })]);
    // The second circuit at 15 A is not a small-appliance circuit.
    failsOn('NE2-063', R1, [ROOM('kitchen'), circuit(C1), circuit(C2, { space: 3, breaker: 15 }), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C2 })]);
    cannot('NE2-063', 'Circuit', [...k, rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0))]);
  });

  it('NE2-064: a laundry receptacle circuit that also feeds the laundry light warns; one feeding only laundry receptacles passes', () => {
    const base = [ROOM('laundry'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 })];
    failsOn('NE2-064', R1, [...base, dev(D2, 'recessed_light', at(60, 60), { circuit: C1 })]);
    none('NE2-064', [...base, rec(D2, at(120, 0), { circuit: C1 })]);
    // A receptacle outside the laundry on it warns; a 15 A circuit warns.
    failsOn('NE2-064', R1, [...base, ROOM2('bedroom'), rec(D2, at(300, 0), { circuit: C1 })]);
    failsOn('NE2-064', R1, [ROOM('laundry'), circuit(C1, { breaker: 15 }), rec(D1, at(60, 0), { circuit: C1 })]);
  });

  it('NE2-065: a bath receptacle circuit that feeds a Bedroom receptacle warns; other baths\' receptacles or its own light pass', () => {
    const bath = [ROOM('bath'), ...BATH_FIXTURES, circuit(C1), rec(D1, at(60, 0), { circuit: C1 })];
    failsOn('NE2-065', R1, [...bath, ROOM2('bedroom'), rec(D2, at(300, 0), { circuit: C1 })]);
    const bath2 = [ROOM2('bath'), fixture(uid(612), 'lavatory', at(440, 12), 20, 18), fixture(uid(613), 'toilet', at(440, 100), 20, 28)];
    none('NE2-065', [...bath, ...bath2, rec(D2, at(300, 0), { circuit: C1 })]);
    none('NE2-065', [...bath, dev(D2, 'recessed_light', at(60, 60), { circuit: C1 }), dev(D3, 'ceiling_fan', at(120, 60), { circuit: C1 })]);
    // Another bath's light on it: neither reading holds.
    const both = results('NE2-065', [...bath, ...bath2, rec(D2, at(300, 0), { circuit: C1 }), dev(D3, 'recessed_light', at(300, 60), { circuit: C1 })]);
    expect(both.find((r) => r.objectId === R1)).toMatchObject({ status: 'fail' });
    failsOn('NE2-065', R1, [ROOM('bath'), ...BATH_FIXTURES, circuit(C1, { breaker: 15 }), rec(D1, at(60, 0), { circuit: C1 })]);
  });

  it('NE2-064 to 066: a switch assigned to the circuit is not another outlet', () => {
    // NE2-065: one bath's receptacle, recessed light, ceiling fan and their switch on a 20 A circuit pass.
    const bath = [
      ROOM('bath'),
      ...BATH_FIXTURES,
      circuit(C1),
      rec(D1, at(60, 0), { circuit: C1 }),
      dev(D2, 'recessed_light', at(60, 60), { circuit: C1 }),
      dev(D3, 'ceiling_fan', at(120, 60), { circuit: C1 }),
      dev(uid(503), 'switch_single', at(0, 60), { circuit: C1 }),
    ];
    none('NE2-065', bath);
    // The same circuit with a Bedroom receptacle still warns.
    failsOn('NE2-065', R1, [...bath, ROOM2('bedroom'), rec(uid(504), at(300, 0), { circuit: C1 })]);
    // Several baths' receptacles with a dimmer on the circuit pass too.
    none('NE2-065', [ROOM('bath'), ...BATH_FIXTURES, circuit(C1), rec(D1, at(60, 0), { circuit: C1 }), dev(D2, 'switch_dimmer', at(0, 60), { circuit: C1 })]);
    // NE2-064 and NE2-066: a switch on the laundry or garage receptacle circuit does not fail it; a light still does (8th).
    none('NE2-064', [ROOM('laundry'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 }), dev(D2, 'switch_single', at(0, 60), { circuit: C1 })]);
    none('NE2-066', [ROOM('garage'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 }), dev(D2, 'switch_3way', at(0, 60), { circuit: C1 })]);
    failsOn(
      'NE2-066',
      R1,
      [ROOM('garage'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 }), dev(D2, 'switch_single', at(0, 60), { circuit: C1 }), dev(D3, 'recessed_light', at(60, 60), { circuit: C1 })],
      FBC8,
    );
  });

  it('NE2-066: a garage receptacle circuit that feeds a Bedroom receptacle warns; alone or with an outdoor receptacle it passes', () => {
    const garage = [ROOM('garage'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 })];
    failsOn('NE2-066', R1, [...garage, ROOM2('bedroom'), rec(D2, at(300, 0), { circuit: C1 })]);
    none('NE2-066', garage);
    none('NE2-066', [...garage, rec(D2, at(60, -50), { circuit: C1 })]);
  });

  it('NE2-066: a garage light on it passes at the 9th Edition with one vehicle bay; two bays warn; not set names Vehicle bays', () => {
    const withLight = (code?: Record<string, unknown>) => [
      ROOM('garage', code),
      circuit(C1),
      rec(D1, at(60, 0), { circuit: C1 }),
      dev(D2, 'recessed_light', at(60, 60), { circuit: C1 }),
    ];
    none('NE2-066', withLight({ vehicle_bays: 1 }));
    failsOn('NE2-066', R1, withLight({ vehicle_bays: 2 }));
    cannot('NE2-066', 'Vehicle bays', withLight());
    // The 8th Edition has no single-bay exception.
    failsOn('NE2-066', R1, withLight({ vehicle_bays: 1 }), FBC8);
  });

  it('NE2-067 (AC-2 exception: protection reads none when empty): a Bedroom circuit with protection none warns; afci passes', () => {
    failsOn('NE2-067', C1, [ROOM('bedroom'), circuit(C1, { protection: null }), rec(D1, at(60, 0), { circuit: C1 })]);
    none('NE2-067', [ROOM('bedroom'), circuit(C1, { protection: 'afci' }), rec(D1, at(60, 0), { circuit: C1 })]);
    none('NE2-067', [ROOM('bedroom'), circuit(C1, { protection: 'dual' }), rec(D1, at(60, 0), { circuit: C1 })]);
  });

  it('NE2-068: a 10 A Bedroom circuit needs AFCI at the 9th Edition, not at the 8th; a bath-only circuit does not', () => {
    const ten = [ROOM('bedroom'), circuit(C1, { breaker: 10 }), dev(D1, 'recessed_light', at(60, 60), { circuit: C1 })];
    failsOn('NE2-068', C1, ten);
    none('NE2-068', ten, FBC8);
    none('NE2-068', [ROOM('bath'), ...BATH_FIXTURES, circuit(C1), rec(D1, at(60, 0), { circuit: C1 })]);
    // An outlet branch-circuit AFCI on the circuit protects it.
    none('NE2-068', [ROOM('bedroom'), circuit(C1), rec(D1, at(60, 0), { circuit: C1, protection: 'afci' }), rec(D2, at(120, 0), { circuit: C1 })]);
    for (const edition of EDITIONS) failsOn('NE2-068', C1, [ROOM('bedroom'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 })], edition);
  });

  it('NE2-068: a circuit serving a room with no type cannot be told: Room type is named', () => {
    cannot('NE2-068', 'Room type', [ROOM('other'), circuit(C1), rec(D1, at(60, 0), { circuit: C1 })]);
  });

  it('NE2-069: an existing Bedroom circuit extended 10 ft warns; 5 ft with no outlet added passes; values missing are named', () => {
    const existing = (code?: Record<string, unknown>) => circuit(C1, { status: 'existing', code });
    const old = rec(D1, at(60, 0), { circuit: C1, status: 'existing' });
    failsOn('NE2-069', C1, [ROOM('bedroom'), existing({ circuit_extended: true, extension_length: 10 }), old]);
    none('NE2-069', [ROOM('bedroom'), existing({ circuit_extended: true, extension_length: 5 }), old]);
    none('NE2-069', [ROOM('bedroom'), existing({ circuit_extended: false }), old]);
    // A New receptacle on it is an added outlet, so 5 ft does not pass.
    failsOn('NE2-069', C1, [ROOM('bedroom'), existing({ circuit_extended: true, extension_length: 5 }), old, rec(D2, at(120, 0), { circuit: C1 })]);
    cannot('NE2-069', 'Existing circuit extended', [ROOM('bedroom'), existing(), old, rec(D2, at(120, 0), { circuit: C1 })]);
    cannot('NE2-069', 'Extension length', [ROOM('bedroom'), existing({ circuit_extended: true }), old]);
    none('NE2-069', [ROOM('bedroom'), circuit(C1, { status: 'existing', protection: 'afci', code: { circuit_extended: true, extension_length: 10 } }), old]);
  });

  it('NE2-070: a 10 A circuit with two outlets warns at the 8th Edition and passes at the 9th; 25 A warns; one outlet passes', () => {
    const two = (breaker: number) => [ROOM('living'), circuit(C1, { breaker }), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C1 })];
    failsOn('NE2-070', C1, two(10), FBC8);
    none('NE2-070', two(10), FBC9);
    for (const edition of EDITIONS) {
      failsOn('NE2-070', C1, two(25), edition);
      none('NE2-070', two(20), edition);
    }
    none('NE2-070', [ROOM('living'), circuit(C1, { breaker: 25 }), rec(D1, at(60, 0), { circuit: C1 })]);
  });

  it('NE2-071: 14 AWG on a 20 A breaker warns; 12 AWG passes; no wire or aluminum cannot check', () => {
    failsOn('NE2-071', C1, [circuit(C1, { wire: '14' })]);
    none('NE2-071', [circuit(C1, { wire: '12' })]);
    none('NE2-071', [circuit(C1, { wire: '10', breaker: 30 })]);
    failsOn('NE2-071', C1, [circuit(C1, { wire: '12', breaker: 30 })]);
    cannot('NE2-071', 'Wire', [circuit(C1)]);
    cannot('NE2-071', 'Wire ampacity (Table 310.16)', [circuit(C1, { wire: '12', material: 'aluminum' })]);
  });

  it('NE2-072: 20 A, 12 AWG copper, 58 ft at 120 V is 3.1% (an advisory note); 56 ft is 2.95% and passes', () => {
    const r = one('NE2-072', [circuit(C1, { wire: '12', runLength: 58 })]);
    expect(r).toMatchObject({ objectId: C1, status: 'fail', severity: 'note', values: { measure: 'voltage_drop', percent: 3.1 } });
    none('NE2-072', [circuit(C1, { wire: '12', runLength: 56 })]);
    // No run length: no drop to give.
    none('NE2-072', [circuit(C1, { wire: '12' })]);
  });

  it('NE2-073: two receptacles on a 20 A circuit of 14 AWG warn; 12 AWG passes; one receptacle is not this rule\'s', () => {
    const two = (wire: string) => [ROOM('living'), circuit(C1, { wire }), rec(D1, at(60, 0), { circuit: C1 }), rec(D2, at(120, 0), { circuit: C1 })];
    failsOn('NE2-073', C1, two('14'));
    none('NE2-073', two('12'));
    none('NE2-073', [ROOM('living'), circuit(C1, { wire: '14' }), rec(D1, at(60, 0), { circuit: C1 })]);
  });

  it('NE2-074: an 8,750 W range on a 30 A circuit warns; on 40 A it passes; no electric point is named', () => {
    const range = fixture(F, 'range', at(60, 15), 30, 26);
    const pt = electricPoint(U, { serves: F, circuit: C1, volts: 240, amps: 8750 / 240 });
    failsOn('NE2-074', F, [ROOM('kitchen'), range, circuit(C1, { breaker: 30, poles: 2 }), pt]);
    none('NE2-074', [ROOM('kitchen'), range, circuit(C1, { breaker: 40, poles: 2 }), pt]);
    // A smaller range (7,200 W) on 30 A passes.
    none('NE2-074', [ROOM('kitchen'), range, circuit(C1, { breaker: 30, poles: 2 }), electricPoint(U, { serves: F, circuit: C1, volts: 240, amps: 30 })]);
    cannot('NE2-074', 'Electric point', [ROOM('kitchen'), range]);
  });

  it('NE2-075: 14 AWG copper carrying 2,400 VA at 120 V (20 A, over its 15 A) warns; 1,200 VA (10 A) passes', () => {
    failsOn('NE2-075', C1, [circuit(C1, { wire: '14', breaker: 15, load: 2400 })]);
    none('NE2-075', [circuit(C1, { wire: '14', breaker: 15, load: 1200 })]);
    cannot('NE2-075', 'Wire', [circuit(C1, { load: 1200 })]);
  });

  it('NE2-076: 2,500 VA on a 20 A 1-pole circuit warns; 2,400 VA passes', () => {
    failsOn('NE2-076', C1, [circuit(C1, { load: 2500 })]);
    none('NE2-076', [circuit(C1, { load: 2400 })]);
    // At 240 V on 2 poles, 4,800 VA is 20 A.
    none('NE2-076', [circuit(C1, { load: 4800, poles: 2 })]);
  });

  it('NE2-077: a light on a 30 A circuit warns; on a 20 A circuit it passes', () => {
    failsOn('NE2-077', D1, [ROOM('living'), circuit(C1, { breaker: 30 }), dev(D1, 'recessed_light', at(60, 60), { circuit: C1 })]);
    none('NE2-077', [ROOM('living'), circuit(C1, { breaker: 20 }), dev(D1, 'recessed_light', at(60, 60), { circuit: C1 })]);
  });

  it('NE2-078: a single 15 A receptacle on a 20 A individual circuit warns; 20 A passes; values missing are named', () => {
    const on = (code?: Record<string, unknown>) => [ROOM('kitchen'), circuit(C1, { dedicated: true }), rec(D1, at(60, 0), { circuit: C1, code })];
    failsOn('NE2-078', D1, on({ receptacle_config: 'single', receptacle_amps: 'a15' }));
    none('NE2-078', on({ receptacle_config: 'single', receptacle_amps: 'a20' }));
    none('NE2-078', on({ receptacle_config: 'duplex' }));
    cannot('NE2-078', 'Single or duplex', on());
    cannot('NE2-078', 'Receptacle rating', on({ receptacle_config: 'single' }));
  });

  it('NE2-079: a 13 A refrigerator on a 15 A receptacle (12 A most) warns; on a 20 A receptacle (16 A) passes; nameplate named', () => {
    // A 30 x 30 refrigerator centered at (60, 18): its back edge y 3; D1 at (60, 0) is 3 in. behind it.
    const fridge = (code?: Record<string, unknown>) => fixture(F, 'refrigerator', at(60, 18), 30, 30, code);
    const on = (amps: string, code?: Record<string, unknown>) => [
      ROOM('kitchen'),
      fridge(code),
      circuit(C1),
      rec(D1, at(60, 0), { circuit: C1, code: { receptacle_amps: amps } }),
      rec(D2, at(200, 0), { circuit: C1 }),
    ];
    failsOn('NE2-079', D1, on('a15', { nameplate_amps: 13 }));
    none('NE2-079', on('a20', { nameplate_amps: 13 }));
    cannot('NE2-079', 'Nameplate amperes', on('a15'));
  });

  it('NE2-080: a 20 A receptacle on a 15 A circuit with two receptacles warns; 15 A passes; a 240 V one not rated is named', () => {
    const two = (breaker: number, first: ModelObject) => [ROOM('living'), circuit(C1, { breaker }), first, rec(D2, at(200, 0), { circuit: C1 })];
    failsOn('NE2-080', D1, two(15, rec(D1, at(60, 0), { circuit: C1, code: { receptacle_amps: 'a20' } })));
    none('NE2-080', two(15, rec(D1, at(60, 0), { circuit: C1, code: { receptacle_amps: 'a15' } })));
    // A 15 A duplex (not typed) on a 30 A circuit warns.
    expect(results('NE2-080', two(30, rec(D1, at(60, 0), { circuit: C1 }))).map((r) => r.objectId).sort()).toEqual([D1, D2].sort());
    const r = results('NE2-080', two(30, dev(D1, 'receptacle_240v', at(60, 0), { circuit: C1 }))).find((x) => x.objectId === D1);
    expect(r).toMatchObject({ status: 'cannot_check', need: 'Receptacle rating' });
  });

  it('NE2-082: 2,500 VA on a 20 A individual circuit warns; 2,400 VA passes; a shared circuit is not this rule\'s', () => {
    failsOn('NE2-082', C1, [circuit(C1, { dedicated: true, load: 2500 })]);
    none('NE2-082', [circuit(C1, { dedicated: true, load: 2400 })]);
    none('NE2-082', [circuit(C1, { load: 2500 })]);
  });
});

describe('EZD-631 one result for one defect (EZD-630 Settled grouping row)', () => {
  it('a Laundry receptacle 50 in. from a laundry sink is listed once, under NE2-052, naming NE2-055', () => {
    const list = slotRun([ROOM('laundry'), SINK(), rec(D1, at(95, 12))]).filter((r) => r.objectId === D1 && r.status === 'fail');
    expect(list.map((r) => r.ruleId)).toEqual(['NE2-052']);
    expect(list[0]!.values).toMatchObject({ measure: 'gfci', also: 'NE2-055 210.8(A)(11)' });
    const eighth = slotRun([ROOM('laundry'), SINK(), rec(D1, at(95, 12))], FBC8).filter((r) => r.objectId === D1 && r.status === 'fail');
    expect(eighth[0]!.values).toMatchObject({ also: 'NE2-055 210.8(A)(10)' });
  });

  it('with EZD-630\'s rules, a Kitchen receptacle 30 in. from the sink is listed once, under NE2-043', () => {
    const list = withPart1([ROOM('kitchen'), SINK(), rec(D1, at(75, 12))]).filter((r) => r.objectId === D1 && r.status === 'fail');
    expect(list.map((r) => r.ruleId)).toEqual(['NE2-043']);
  });

  it('an unprotected Bedroom circuit is listed once, under NE2-067', () => {
    const list = slotRun([ROOM('bedroom'), circuit(C1, { wire: '12' }), rec(D1, at(60, 0), { circuit: C1 })]).filter((r) => r.objectId === C1);
    expect(list.map((r) => r.ruleId)).toEqual(['NE2-067']);
  });

  it('14 AWG on a 20 A circuit with two receptacles is listed once, under NE2-071', () => {
    const list = slotRun([ROOM('bath'), circuit(C1, { wire: '14' }), rec(D1, at(60, 0), { circuit: C1, protection: 'gfci' }), rec(D2, at(120, 0), { circuit: C1, protection: 'gfci' })]).filter(
      (r) => r.objectId === C1,
    );
    expect(list.map((r) => r.ruleId)).toEqual(['NE2-071']);
  });

  it('2,500 VA on a 20 A individual circuit is listed once, under NE2-076', () => {
    const list = slotRun([circuit(C1, { dedicated: true, load: 2500, wire: '10' })]).filter((r) => r.objectId === C1);
    expect(list.map((r) => r.ruleId)).toEqual(['NE2-076']);
  });
});

describe('EZD-631 AC-EZD-631-3: each Reminder appears when its trigger object exists and not otherwise', () => {
  it('NE2-057: with a New receptacle in a GFCI location (a Laundry); not with one in a Bedroom only', () => {
    reminds('NE2-057', [ROOM('laundry'), rec(D1, at(60, 0)), rec(D2, at(120, 0))]);
    none('NE2-057', [ROOM('bedroom'), rec(D1, at(60, 0))]);
    none('NE2-057', [ROOM('laundry'), rec(D1, at(60, 0), { status: 'existing' })]);
  });

  it('NE2-062: with a New panel, or a panel with a New circuit; not an existing panel with existing circuits', () => {
    reminds('NE2-062', [panel('new')]);
    reminds('NE2-062', [panel('existing'), circuit(C1)]);
    none('NE2-062', [panel('existing'), circuit(C1, { status: 'existing' })]);
  });

  it('NE2-081: with a New 240 V receptacle in a Kitchen or behind a range; not one in a Laundry', () => {
    reminds('NE2-081', [ROOM('kitchen'), dev(D1, 'receptacle_240v', at(60, 0))]);
    reminds('NE2-081', [ROOM('other'), fixture(F, 'range', at(60, 15), 30, 26), dev(D1, 'receptacle_240v', at(60, 0))]);
    none('NE2-081', [ROOM('laundry'), dev(D1, 'receptacle_240v', at(60, 0))]);
    none('NE2-081', [ROOM('kitchen'), rec(D1, at(60, 0))]);
  });
});

// EZD-3115 AC-EZD-3115-3: NE2-050's tests with the model in the new shapes. The room's south wall runs west to east
// on y 0 with its thickness outside, so its room face is its left one and a receptacle at (x, 0) is offset x on it.
// Base boxes x 120 to 200 (34 1/2 in.) are hosted on that face in a run on the wall: the hosted facts give a counter
// run 120 to 200 with a 36 in. top, with no countertop piece drawn.
describe('EZD-3115 AC-EZD-3115-3: NE2-050 with hosted cabinets and hosted devices', () => {
  const WS = uid(30);
  const SOUTH = wallObj(WS, at(0, 0), at(240, 0), 'right');
  const onSouth = (offset: number, height: number, protection?: 'gfci'): ModelObject =>
    ({
      id: D1,
      type: 'device',
      data: {
        geometry: { host: { kind: 'wall', wallId: WS, side: 'left', offset, height } },
        status: 'new',
        level: F1,
        attributes: { kind: 'receptacle_duplex', ...(protection ? { protection } : {}) },
      },
    }) as ModelObject;
  const COUNTER: ModelObject[] = [
    {
      id: uid(40),
      type: 'cabinet_run',
      data: { geometry: { hostWallId: WS, start: at(0, 0), axis: { x: 1, y: 0 } }, level: F1, attributes: { name: 'Run', base: [uid(41)], upper: [] } },
    } as ModelObject,
    {
      id: uid(41),
      type: 'cabinet_box',
      data: {
        geometry: { host: { kind: 'wall', wallId: WS, side: 'left' }, offset: 120 },
        status: 'new',
        level: F1,
        attributes: { code: 'B80', boxType: 'base', width: 80, depth: 24, height: 34.5, faceLayout: 'doors_2', hingeSide: 'pair', finishedEnds: 'none', catalogItemId: null, finish: null, group: 'base', counter: true },
      },
    } as ModelObject,
  ];
  const base = () => [ROOM('kitchen'), SOUTH, SINK()];

  it('9th Edition: a hosted Kitchen receptacle 96 in. from the sink without GFCI warns; GFCI passes', () => {
    // Offset 141: (141, 0), 96 in. from the sink's corner (45, 1).
    failsOn('NE2-050', D1, [...base(), onSouth(141, 16)]);
    none('NE2-050', [...base(), onSouth(141, 16, 'gfci')]);
  });

  it('8th Edition: the same passes; one on the hosted counter run (42 in., 6 in. over its 36 in. top) or 60 in. from the sink warns', () => {
    none('NE2-050', [...base(), onSouth(141, 16)], FBC8);
    // Offset 160 lies in the counter run 120 to 200.
    failsOn('NE2-050', D1, [...base(), ...COUNTER, onSouth(160, 42)], FBC8);
    // At 16 in. it is under the top, not serving it, and 115 in. from the sink's corner (45, 1): it passes.
    none('NE2-050', [...base(), ...COUNTER, onSouth(160, 16)], FBC8);
    // Offset 105: (105, 0) is 60.01 in. from the sink's corner (45, 1), inside 6 ft.
    failsOn('NE2-050', D1, [...base(), onSouth(105, 16)], FBC8);
  });
});
