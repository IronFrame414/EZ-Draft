// EZD-638 Code rules: NEC Art. 422-820 (1 of 2), AC-EZD-638-1..4. Expected values come from the catalog's check text
// and notes (vault/spec/code-rules.json NE4-007 to NE4-062: the 4,500 W / 240 V water heater of 18.75 A, 125 percent
// 23.4 A, 150 percent with the next standard size up, 20 A at 13.3 A or less, 80 and 50 percent of a 15 or 20 A
// circuit, the 36 in. disposer cord, the 3 ft tub zone, 50 ft within sight, the 60 C pairs 12 AWG 20 A and 10 AWG
// 30 A) and the fixtures the Settled rows of vault/build/assumptions/EZD-638.md and EZD-630.md give (18.75 A allows
// 30 A and 35 A warns; a 20 A breaker warns and 25 A passes; a receptacle in the dishwasher's bay warns and one in the
// cabinet beside passes), never from running the code. Distances are worked by hand. Model inches, y up. A fixture of
// width w and depth d centered at (cx, cy) with axis (1, 0) covers x cx ± w/2 and y cy ± d/2; its back is at +y.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F1, F2, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult, type CodeRule } from '../../engine';
import { necRuleSets100230Part1 } from '../nec-100-230-1';
import {
  NEC_422_820_1_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  necRuleSets422820Part1,
  necRules422820Part1,
  nonMotorMaxBreaker,
} from './index';

type CatalogRule = {
  id: string;
  code: string;
  section_now: string;
  section_next: string;
  type: 'Automatic' | 'Needs data' | 'Reminder';
  trigger: string;
  url: string;
  edition_difference: string;
};
// AC-4: the range's ids are read from the catalog, never generated in sequence (Settled "Which rule ids each ticket
// owns": EZD-638 owns NE4-007 to NE4-062).
const CATALOG = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE4-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 7 && Number(r.id.slice(4)) <= 62);

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC8, FBC9];
const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Builders. Everything sits 100 in. off the origin, so a panel left at the origin (not placed) is on no wall.

type Status = 'new' | 'existing' | 'demo';
const O = 100;
const at = (x: number, y: number): Point => ({ x: x + O, y: y + O });
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];

function room(id: string, boundary: Point[], roomType: string | null): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'existing',
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
    },
  } as ModelObject;
}
function wall(id: string, a: Point, b: Point): ModelObject {
  const w = wallObj(id, a, b, 'right');
  (w.data.attributes as { height: number }).height = 96;
  return w as ModelObject;
}
// A 120 x 120 kitchen x 0 to 120, y 0 to 120, walled all round, each wall's thickness outside the room.
function walledRoom(): ModelObject[] {
  return [
    room(uid(100), rect(0, 0, 120, 120), 'kitchen'),
    wall(uid(1), at(0, 0), at(120, 0)),
    wall(uid(2), at(120, 0), at(120, 120)),
    wall(uid(3), at(120, 120), at(0, 120)),
    wall(uid(4), at(0, 120), at(0, 0)),
  ];
}

const P = uid(200);
type PanelOpts = { status?: Status; point?: Point; level?: string; loads?: { kind: string; existing?: boolean }[]; case?: string };
function panel(o: PanelOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 };
  if (o.loads || o.case) {
    attributes.loadCalc = {
      method: 'standard',
      floorAreaSqFt: null,
      smallApplianceCircuits: 2,
      laundryCircuits: 1,
      loads: (o.loads ?? []).map((l, i) => ({ id: `l${i}`, name: `Load ${i}`, kind: l.kind, va: 1000, ...(l.existing ? { existing: true } : {}) })),
      overrides: {},
      ...(o.case ? { case: o.case } : {}),
    };
  }
  return {
    id: P,
    type: 'panel',
    // On the bottom wall, half an inch behind its room face (y = 0): placed, facing the room.
    data: { geometry: { point: o.point ?? at(60, -0.5) }, status: o.status ?? 'existing', level: o.level ?? F1, attributes },
  } as ModelObject;
}

type CircuitOpts = { breaker?: number; wire?: string; material?: 'copper' | 'aluminum'; protection?: 'gfci' | 'afci' | 'dual' | null; code?: Record<string, unknown> };
function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = {
    panel: P,
    space: 1,
    poles: 1,
    name: 'C',
    breaker: o.breaker ?? 20,
    protection: o.protection ?? null,
    dedicated: false,
    load: 0,
  };
  if (o.wire) attributes.wire = o.wire;
  if (o.material) attributes.material = o.material;
  return { id, type: 'circuit', data: { status: 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) } } as ModelObject;
}

type DevOpts = { status?: Status; circuit?: string; code?: Record<string, unknown>; bladeSpan?: number | null };
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.bladeSpan !== undefined) attributes.bladeSpan = o.bladeSpan;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}
const rec = (id: string, point: Point, o: DevOpts = {}) => dev(id, 'receptacle_duplex', point, o);

type FixOpts = { status?: Status; code?: Record<string, unknown>; level?: string };
function fixture(id: string, kind: string, center: Point, width: number, depth: number, o: FixOpts = {}): ModelObject {
  return {
    id,
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: o.level ?? F1,
      attributes: { kind, width, depth },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
function hvac(id: string, kind: string, center: Point, width: number, depth: number, o: FixOpts = {}): ModelObject {
  return {
    id,
    type: 'hvac',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: o.level ?? F1,
      attributes: { kind, width, depth },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
type PointOpts = { circuit?: string | null; protection?: 'gfci' | 'dual' | null; amps?: number; volts?: 120 | 240 };
function epoint(id: string, serves: string, o: PointOpts = {}): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: at(300, 10) },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'electric',
        volts: o.volts ?? 240,
        amps: o.amps ?? 20,
        servesObjectId: serves,
        circuit: o.circuit === undefined ? C1 : o.circuit,
        protection: o.protection ?? null,
      },
    },
  } as ModelObject;
}

// Runs one rule alone (so no other rule's result replaces it), as the engine runs it.
const RULE = (id: string, edition = FBC9): CodeRule => {
  const r = necRules422820Part1(edition).find((x) => x.id === id);
  if (r === undefined) throw new Error(id);
  return r;
};
function results(id: string, objects: ModelObject[], edition = FBC9): CheckResult[] {
  const registry = createRuleRegistry([{ code: 'NEC', edition, rules: [RULE(id, edition)] }]);
  return runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set() });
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

const fullRun = (objects: ModelObject[], edition = FBC9, sets = necRuleSets422820Part1([edition])) =>
  runCodeCheck({ model: { objects } as never, edition, registry: createRuleRegistry(sets), verifiedRuleIds: new Set() });

const C1 = uid(400);
const C2 = uid(401);
const DW = uid(500);
const AP = uid(600);
const AP2 = uid(601);
const R1 = uid(700);
const R2 = uid(701);
const AH = uid(800);
const CO = uid(801);

// A 24 x 24 dishwasher against the top wall: x 18 to 42, y 96 to 120; its back is the wall face y = 120.
const dishwasher = (o: FixOpts = {}) => fixture(DW, 'dishwasher', at(30, 108), 24, 24, o);
// A receptacle in the top wall 1 in. behind the dishwasher's back: in its bay. One 25 in. along: in the cabinet beside.
const BEHIND_DW = at(30, 121);
const BESIDE_DW = at(55, 121);
// A 4,500 W, 240 V water heater (NE4-018 note): 18.75 A on its electric point.
const heater = (o: FixOpts = {}) => fixture(AP, 'water_heater', at(60, 60), 22, 22, o);
const heaterPoint = (o: PointOpts = {}) => epoint(AP2, AP, { amps: 18.75, volts: 240, ...o });

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-638 AC-EZD-638-4: every catalog id NE4-007 to NE4-062 has a registered rule', () => {
  it('reads 56 ids from the catalog: 11 Automatic, 19 Needs data, 26 Reminder', () => {
    expect(CATALOG).toHaveLength(56);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([11, 19, 26]);
  });

  it('registers each id once per edition, with its code, type, trigger, both sections and link from the catalog', () => {
    const reg = createRuleRegistry(necRuleSets422820Part1(EDITIONS));
    for (const edition of EDITIONS) {
      const ids = [...reg.ruleIds(edition)].sort();
      const expected = CATALOG.map((r) => r.id).filter((id) => edition === FBC9 || !NINTH_EDITION_ONLY.has(id));
      expect(ids, edition).toEqual([...expected].sort());
    }
    for (const c of CATALOG) {
      const r = NEC_422_820_1_RULES.find((x) => x.id === c.id);
      expect(r, c.id).toBeDefined();
      expect(r!.code, c.id).toBe(c.code);
      expect(r!.type, c.id).toBe(TYPE[c.type]);
      expect(r!.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r!.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(r!.url, c.id).toBe(c.url === '' ? null : c.url);
    }
  });

  it('NE4-007, 029, 047 and 061 carry their 9th Edition section (220.45, 422.18(A), 110.3(B) added)', () => {
    const sec = (id: string) => NEC_422_820_1_RULES.find((r) => r.id === id)!.sections;
    expect(sec('NE4-007')).toEqual({ [FBC8]: '220.42, Table 220.42', [FBC9]: '220.45, Table 220.45' });
    expect(sec('NE4-029')).toEqual({ [FBC8]: '422.18', [FBC9]: '422.18(A)' });
    expect(sec('NE4-061')[FBC9]).toBe('440.4(B), 110.3(B)');
  });

  it('NE4-030, NE4-055 and NE4-062 (new in the 2023 NEC) are registered for the 9th Edition only', () => {
    expect([...NINTH_EDITION_ONLY].sort()).toEqual(['NE4-030', 'NE4-055', 'NE4-062']);
    for (const id of NINTH_EDITION_ONLY) expect(CATALOG.find((c) => c.id === id)?.edition_difference, id).toMatch(/New in 2023|Not in 2020|not addressed in 2020/);
    const eighth = necRules422820Part1(FBC8).map((r) => r.id);
    expect(eighth).toHaveLength(53);
    for (const id of NINTH_EDITION_ONLY) expect(eighth).not.toContain(id);
    expect(necRules422820Part1(FBC9)).toHaveLength(56);
  });

  it('one NEC rule set per edition; the slot sits beside EZD-630\'s with no id twice', () => {
    const sets = necRuleSets422820Part1(EDITIONS);
    expect(sets.map((s) => [s.code, s.edition])).toEqual([
      ['NEC', FBC8],
      ['NEC', FBC9],
    ]);
    expect(() => createRuleRegistry([...sets, ...necRuleSets100230Part1(EDITIONS)])).not.toThrow();
  });

  it('a missing id would fail: the registry is compared with the catalog list, not with itself', () => {
    const short = createRuleRegistry([{ code: 'NEC', edition: FBC9, rules: NEC_422_820_1_RULES.filter((r) => r.id !== 'NE4-028') }]);
    expect(CATALOG.map((c) => c.id).filter((id) => !short.ruleIds(FBC9).includes(id))).toEqual(['NE4-028']);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-638 AC-EZD-638-1 and AC-EZD-638-2: Automatic and Needs data rules, a failing and a passing fixture each', () => {
  it('NE4-011: a New dishwasher whose electric point has no GFCI warns; GFCI at the point or the breaker passes; no point is named', () => {
    expect(one('NE4-011', [dishwasher(), epoint(AP2, DW), circuit(C1)])).toMatchObject({
      objectId: DW,
      status: 'fail',
      values: { measure: 'gfci' },
    });
    none('NE4-011', [dishwasher(), epoint(AP2, DW, { protection: 'gfci' }), circuit(C1)]);
    none('NE4-011', [dishwasher(), epoint(AP2, DW), circuit(C1, { protection: 'gfci' })]);
    cannot('NE4-011', 'Electric point', [dishwasher(), circuit(C1)]);
    none('NE4-011', [dishwasher({ status: 'existing' }), epoint(AP2, DW), circuit(C1)]);
  });

  it('NE4-012: a receptacle in the dishwasher bay as its GFCI device warns; Breaker passes; not set is named', () => {
    const r = (code?: Record<string, unknown>) => rec(R1, BEHIND_DW, { circuit: C1, ...(code ? { code } : {}) });
    expect(one('NE4-012', [dishwasher(), r({ gfci_location: 'receptacle' }), circuit(C1)])).toMatchObject({
      objectId: R1,
      status: 'fail',
      values: { measure: 'gfci_accessible' },
    });
    none('NE4-012', [dishwasher(), r({ gfci_location: 'breaker' }), circuit(C1)]);
    // The circuit's value, then the dishwasher's, are read when the receptacle has none.
    none('NE4-012', [dishwasher(), r(), circuit(C1, { code: { gfci_location: 'dead_front' } })]);
    failsOn('NE4-012', R1, [dishwasher({ code: { gfci_location: 'receptacle' } }), r(), circuit(C1)]);
    cannot('NE4-012', 'GFCI device location', [dishwasher(), r(), circuit(C1)]);
    // A receptacle in the cabinet beside is not behind the dishwasher.
    none('NE4-012', [dishwasher(), rec(R1, BESIDE_DW, { code: { gfci_location: 'receptacle' } })]);
  });

  it('NE4-014: an appliance alone on a circuit under its marked rating warns (16 A on 15 A); 10 A passes; values missing are named', () => {
    expect(one('NE4-014', [dishwasher(), epoint(AP2, DW, { amps: 16, volts: 120 }), circuit(C1, { breaker: 15 })])).toMatchObject({
      objectId: DW,
      status: 'fail',
      values: { measure: 'circuit_rating', breaker: 15, amps: 16 },
    });
    none('NE4-014', [dishwasher(), epoint(AP2, DW, { amps: 10, volts: 120 }), circuit(C1, { breaker: 15 })]);
    // Sharing the circuit is NE4-015's case.
    none('NE4-014', [dishwasher(), epoint(AP2, DW, { amps: 16, volts: 120 }), circuit(C1, { breaker: 15 }), rec(R2, at(100, 60), { circuit: C1 })]);
    cannot('NE4-014', 'Nameplate amps', [dishwasher()]);
    cannot('NE4-014', 'Electric point', [dishwasher({ code: { nameplate_amps: 10 } })]);
    cannot('NE4-014', 'Electric point', [dishwasher({ code: { nameplate_watts: 1200, nameplate_volts: 120 } })]);
    cannot('NE4-014', 'Circuit', [dishwasher(), epoint(AP2, DW, { circuit: null })]);
    // A range or cooktop may be sized by Table 220.55: not checked here.
    none('NE4-014', [fixture(AP, 'range', at(60, 60), 30, 26), epoint(AP2, AP, { amps: 50 }), circuit(C1, { breaker: 40 })]);
  });

  it('NE4-015: on a 20 A circuit with a receptacle, a dishwasher may draw 10 A (50%), a refrigerator 16 A (80%)', () => {
    const shared = (kind: string, amps: number, breaker = 20) => [
      fixture(AP, kind, at(60, 60), 24, 24),
      epoint(AP2, AP, { amps, volts: 120 }),
      circuit(C1, { breaker }),
      rec(R2, at(100, 60), { circuit: C1 }),
    ];
    expect(one('NE4-015', shared('dishwasher', 12))).toMatchObject({ objectId: AP, status: 'fail', values: { measure: 'shared_circuit', limit: 10 } });
    none('NE4-015', shared('dishwasher', 10));
    expect(one('NE4-015', shared('refrigerator', 17))).toMatchObject({ status: 'fail', values: { limit: 16 } });
    none('NE4-015', shared('refrigerator', 16));
    // 15 A circuit: 7.5 A fastened in place.
    failsOn('NE4-015', AP, shared('dishwasher', 8, 15));
    none('NE4-015', shared('dishwasher', 7.5, 15));
    // Fastened in place with no lighting or receptacle on the circuit, a 30 A circuit, or alone: no limit here.
    none('NE4-015', [fixture(AP, 'dishwasher', at(60, 60), 24, 24), epoint(AP2, AP, { amps: 12, volts: 120 }), circuit(C1), epoint(uid(602), DW, { amps: 5 }), dishwasher()]);
    none('NE4-015', shared('dishwasher', 20, 30));
    none('NE4-015', [fixture(AP, 'dishwasher', at(60, 60), 24, 24), epoint(AP2, AP, { amps: 18, volts: 120 }), circuit(C1)]);
    cannot('NE4-015', 'Nameplate amps', [fixture(AP, 'dishwasher', at(60, 60), 24, 24)]);
  });

  it('NE4-016: a breaker over the marked maximum warns (40 A on a 30 A maximum); 30 A passes; no maximum is named', () => {
    const m = (breaker: number, code: Record<string, unknown> = { max_breaker: 30 }) => [heater({ code }), heaterPoint(), circuit(C1, { breaker })];
    expect(one('NE4-016', m(40))).toMatchObject({ objectId: AP, status: 'fail', values: { measure: 'max_breaker', breaker: 40, max: 30 } });
    none('NE4-016', m(30));
    cannot('NE4-016', 'Nameplate maximum breaker', m(30, {}));
    cannot('NE4-016', 'Electric point', [heater({ code: { max_breaker: 30 } })]);
  });

  it('NE4-018: 18.75 A allows 30 A (150% is 28.1 A, next size up) and 35 A warns; 13.3 A or less allows 20 A', () => {
    expect(nonMotorMaxBreaker(18.75, FBC9)).toBe(30);
    expect(nonMotorMaxBreaker(13.3, FBC9)).toBe(20);
    for (const edition of EDITIONS) {
      none('NE4-018', [heater(), heaterPoint(), circuit(C1, { breaker: 30 })], edition);
      expect(one('NE4-018', [heater(), heaterPoint(), circuit(C1, { breaker: 35 })], edition)).toMatchObject({
        objectId: AP,
        status: 'fail',
        values: { measure: 'non_motor_breaker', breaker: 35, max: 30 },
      });
    }
    none('NE4-018', [heater(), heaterPoint({ amps: 13 }), circuit(C1, { breaker: 20 })]);
    failsOn('NE4-018', AP, [heater(), heaterPoint({ amps: 13 }), circuit(C1, { breaker: 25 })]);
    // A marked maximum wins: 25 A marked, 30 A breaker warns.
    expect(one('NE4-018', [heater({ code: { max_breaker: 25 } }), heaterPoint(), circuit(C1, { breaker: 30 })])).toMatchObject({
      values: { measure: 'max_breaker' },
    });
    cannot('NE4-018', 'Nameplate amps', [heater()]);
    cannot('NE4-018', 'Circuit', [heater(), heaterPoint({ circuit: null })]);
  });

  it('NE4-020: an air handler\'s circuit feeding a receptacle too warns; a condenser on it passes; values missing are named', () => {
    const ah = () => hvac(AH, 'air_handler', at(60, 60), 24, 24);
    expect(one('NE4-020', [ah(), epoint(AP2, AH), circuit(C1), rec(R1, at(100, 60), { circuit: C1 })])).toMatchObject({
      objectId: AH,
      status: 'fail',
      values: { measure: 'individual_circuit', others: 1 },
    });
    failsOn('NE4-020', AH, [ah(), epoint(AP2, AH), circuit(C1), dishwasher(), epoint(uid(602), DW)]);
    none('NE4-020', [ah(), epoint(AP2, AH), circuit(C1), hvac(CO, 'condenser', at(300, 60), 30, 30), epoint(uid(602), CO)]);
    none('NE4-020', [ah(), epoint(AP2, AH), circuit(C1), rec(R1, at(100, 60), { circuit: C2 }), circuit(C2)]);
    cannot('NE4-020', 'Electric point', [ah()]);
    cannot('NE4-020', 'Circuit', [ah(), epoint(AP2, AH, { circuit: null })]);
  });

  it('NE4-021: 125% of 18.75 A is 23.4 A, so a 20 A breaker warns and 25 A passes; 12 AWG (20 A) warns, 10 AWG passes', () => {
    expect(one('NE4-021', [heater(), heaterPoint(), circuit(C1, { breaker: 20 })])).toMatchObject({
      objectId: AP,
      status: 'fail',
      values: { measure: 'continuous', breaker: 20, required: 23.44 },
    });
    none('NE4-021', [heater(), heaterPoint(), circuit(C1, { breaker: 25 })]);
    failsOn('NE4-021', AP, [heater(), heaterPoint(), circuit(C1, { breaker: 25, wire: '12' })]);
    none('NE4-021', [heater(), heaterPoint(), circuit(C1, { breaker: 30, wire: '10' })]);
    cannot('NE4-021', 'Wire ampacity (Table 310.16)', [heater(), heaterPoint(), circuit(C1, { breaker: 30, wire: '10', material: 'aluminum' })]);
    cannot('NE4-021', 'Nameplate amps', [heater()]);
  });

  it('NE4-024: a cord-connected disposer needs a receptacle within its 36 in. cord; 17 in. passes, 40 in. warns', () => {
    // An 8 x 8 disposer under the sink: x 56 to 64, y 96 to 104.
    const disp = (code: Record<string, unknown> = { cord_connected: true }) => fixture(AP, 'disposal', at(60, 100), 8, 8, { code });
    none('NE4-024', [disp(), rec(R1, at(60, 121))]);
    expect(one('NE4-024', [disp(), rec(R1, at(104, 100))])).toMatchObject({ objectId: AP, status: 'fail', values: { measure: 'cord_length' } });
    failsOn('NE4-024', AP, [disp()]);
    none('NE4-024', [disp({ cord_connected: false })]);
    cannot('NE4-024', 'Cord-connected', [disp({})]);
  });

  it('NE4-025: a receptacle in the dishwasher bay warns; one in the cabinet beside passes (Settled row)', () => {
    expect(one('NE4-025', [dishwasher(), rec(R1, BEHIND_DW)])).toMatchObject({
      objectId: DW,
      status: 'fail',
      values: { measure: 'receptacle_behind' },
    });
    none('NE4-025', [dishwasher(), rec(R1, BESIDE_DW)]);
    // An Existing dishwasher with a New receptacle put behind it is new work.
    failsOn('NE4-025', DW, [dishwasher({ status: 'existing' }), rec(R1, BEHIND_DW)]);
    none('NE4-025', [dishwasher({ status: 'existing' }), rec(R1, BEHIND_DW, { status: 'existing' })]);
  });

  it('NE4-028: a receptacle above a hood must be alone on its circuit; shared warns; no circuit is named; hard-wired passes', () => {
    // A 30 x 20 hood against the top wall: x 45 to 75, y 100 to 120.
    const hood = () => fixture(AP, 'hood', at(60, 110), 30, 20);
    none('NE4-028', [hood(), rec(R1, at(60, 121), { circuit: C1 }), circuit(C1)]);
    expect(one('NE4-028', [hood(), rec(R1, at(60, 121), { circuit: C1 }), circuit(C1), rec(R2, at(10, 60), { circuit: C1 })])).toMatchObject({
      objectId: AP,
      status: 'fail',
      values: { measure: 'individual_circuit' },
    });
    cannot('NE4-028', 'Circuit', [hood(), rec(R1, at(60, 121))]);
    // The hood's own electric point on the receptacle's circuit is the hood, not another load.
    const own = [hood(), epoint(AP2, AP, { amps: 3, volts: 120 }), rec(R1, at(60, 121), { circuit: C1 }), circuit(C1)];
    none('NE4-028', own);
    failsOn('NE4-028', AP, [...own, rec(R2, at(10, 60), { circuit: C1 })]);
    // Nor is the receptacle it plugs into another load for NE4-014 and NE4-015: 3 A alone on 20 A passes both.
    none('NE4-014', own);
    none('NE4-015', own);
    failsOn('NE4-014', AP, [hood(), epoint(AP2, AP, { amps: 16, volts: 120 }), rec(R1, at(60, 121), { circuit: C1 }), circuit(C1, { breaker: 15 })]);
    none('NE4-028', [hood()]);
  });

  it('NE4-029: a New ceiling fan on a box that is not fan-rated warns; fan-rated passes; not set is named', () => {
    const fan = (code?: Record<string, unknown>) => dev(R1, 'ceiling_fan', at(60, 60), code ? { code } : {});
    failsOn('NE4-029', R1, [fan({ fan_rated_box: false })]);
    none('NE4-029', [fan({ fan_rated_box: true })]);
    cannot('NE4-029', 'Fan-rated box', [fan()]);
    none('NE4-029', [dev(R1, 'ceiling_fan', at(60, 60), { status: 'existing' })]);
  });

  it('NE4-030 (9th Edition): 52 in. blades 60 in. from a tub reach 34 in. and warn; 66 in. off (40 in.) passes; no Blade span is named', () => {
    // A 60 x 30 tub: x 0 to 60, y 15 to 45.
    const tub = fixture(uid(900), 'tub', at(30, 30), 60, 30);
    const fan = (y: number, bladeSpan: number | null = 52) => dev(R1, 'ceiling_fan', at(30, y), { bladeSpan });
    const bath = room(uid(100), rect(0, 0, 120, 120), 'bath');
    expect(one('NE4-030', [bath, tub, fan(105)])).toMatchObject({ objectId: R1, status: 'fail', values: { measure: 'tub_zone' } });
    none('NE4-030', [bath, tub, fan(111)]);
    cannot('NE4-030', 'Blade span', [bath, tub, fan(111, null)]);
    none('NE4-030', [bath, fan(105)]);
    // No Blade span and no tub or shower in the fan's room: the rule cannot apply, so nothing is asked for.
    none('NE4-030', [bath, fan(105, null)]);
    none('NE4-030', [room(uid(100), rect(0, 0, 120, 120), 'bedroom'), fan(105, null)]);
    none('NE4-030', [fan(105, null)]);
    // A fan in the adjoining room: the bath ends at y 50, the fan at y 90 is 45 in. from the tub (19 in. at the blade
    // tips), but it is not in the bathroom.
    const smallBath = room(uid(100), rect(0, 0, 120, 50), 'bath');
    const next = room(uid(101), rect(0, 50, 120, 170), 'bedroom');
    none('NE4-030', [smallBath, next, tub, fan(90)]);
    none('NE4-030', [smallBath, next, tub, fan(90, null)]);
    failsOn('NE4-030', R1, [room(uid(100), rect(0, 0, 120, 170), 'bath'), tub, fan(90)]);
    expect(necRules422820Part1(FBC8).some((r) => r.id === 'NE4-030')).toBe(false);
  });

  it('NE4-037: an in-sight panel 60 in. from a water heater passes; 643 in. (over 50 ft) or another floor warns; not set is named', () => {
    const m = (center: Point, code: Record<string, unknown> = { disconnect_method: 'in_sight_panel' }, p = panel()) => [
      ...walledRoom(),
      p,
      fixture(AP, 'water_heater', center, 22, 22, { code }),
      heaterPoint(),
      circuit(C1, { breaker: 30 }),
    ];
    none('NE4-037', m(at(60, 60)));
    expect(one('NE4-037', m(at(700, 60)))).toMatchObject({ objectId: AP, status: 'fail', values: { measure: 'disconnect' } });
    failsOn('NE4-037', AP, m(at(60, 60), undefined, panel({ level: F2 })));
    none('NE4-037', m(at(700, 60), { disconnect_method: 'breaker_lock' }));
    none('NE4-037', m(at(700, 60), { disconnect_method: 'local_switch' }));
    cannot('NE4-037', 'Disconnect method', m(at(60, 60), {}));
    cannot('NE4-037', 'Panel position', m(at(60, 60), undefined, panel({ point: { x: 0, y: 0 } })));
    // A cord-connected dishwasher is NE4-039's; a hard-wired one is checked here.
    none('NE4-037', [dishwasher({ code: { cord_connected: true } })]);
    cannot('NE4-037', 'Disconnect method', [dishwasher({ code: { cord_connected: false } })]);
  });

  it('NE4-038: a hard-wired disposer with an in-sight panel over 50 ft away warns; a breaker lock passes; not set is named', () => {
    const m = (code: Record<string, unknown>) => [
      ...walledRoom(),
      panel(),
      fixture(AP, 'disposal', at(700, 60), 8, 8, { code: { cord_connected: false, ...code } }),
      epoint(AP2, AP),
      circuit(C1),
    ];
    failsOn('NE4-038', AP, m({ disconnect_method: 'in_sight_panel' }));
    none('NE4-038', m({ disconnect_method: 'breaker_lock' }));
    cannot('NE4-038', 'Disconnect method', m({}));
    none('NE4-038', [fixture(AP, 'disposal', at(60, 60), 8, 8, { code: { cord_connected: true } })]);
  });

  it('NE4-039: a receptacle behind a dishwasher that is not accessible warns; accessible passes; not set is named', () => {
    failsOn('NE4-039', R1, [dishwasher(), rec(R1, BEHIND_DW, { code: { accessible: false } })]);
    none('NE4-039', [dishwasher(), rec(R1, BEHIND_DW, { code: { accessible: true } })]);
    cannot('NE4-039', 'Receptacle is accessible', [dishwasher(), rec(R1, BEHIND_DW)]);
    none('NE4-039', [dishwasher(), rec(R1, BESIDE_DW)]);
  });

  it('NE4-043: a breaker under the nameplate current warns (16 A on 15 A); 20 A passes; no nameplate is named', () => {
    const m = (breaker: number) => [dishwasher(), epoint(AP2, DW, { amps: 16, volts: 120 }), circuit(C1, { breaker })];
    expect(one('NE4-043', m(15))).toMatchObject({ objectId: DW, status: 'fail', values: { measure: 'circuit_rating' } });
    none('NE4-043', m(20));
    cannot('NE4-043', 'Nameplate amps', [dishwasher()]);
  });

  it('NE4-048: an air handler with Cord and plug as its heat-strip disconnect warns; a breaker lock passes; not set is named', () => {
    const ah = (code: Record<string, unknown>) => hvac(AH, 'air_handler', at(60, 60), 24, 24, { code });
    failsOn('NE4-048', AH, [ah({ disconnect_method: 'cord_and_plug' })]);
    none('NE4-048', [ah({ disconnect_method: 'breaker_lock' })]);
    cannot('NE4-048', 'Disconnect method', [ah({})]);
  });

  it('NE4-061: breaker over MOCP warns; 60 C ampacity under MCA warns; both met passes; values missing are named', () => {
    const m = (breaker: number, wire: string | undefined, code: Record<string, unknown> = { mca: 25, mocp: 40 }) => [
      hvac(CO, 'condenser', at(300, 60), 30, 30, { code }),
      epoint(AP2, CO),
      circuit(C1, { breaker, ...(wire ? { wire } : {}) }),
    ];
    expect(one('NE4-061', m(45, '8'))).toMatchObject({ objectId: CO, status: 'fail', values: { measure: 'nameplate', breaker: 45, mocp: 40 } });
    expect(one('NE4-061', m(40, '12'))).toMatchObject({ status: 'fail', values: { wire: '12', ampacity: 20, mca: 25 } });
    none('NE4-061', m(40, '10'));
    cannot('NE4-061', 'Minimum circuit ampacity (MCA)', m(40, '10', { mocp: 40 }));
    cannot('NE4-061', 'Maximum overcurrent protection (MOCP)', m(40, '10', { mca: 25 }));
    cannot('NE4-061', 'Wire', m(40, undefined));
    cannot('NE4-061', 'Electric point', [hvac(CO, 'condenser', at(300, 60), 30, 30, { code: { mca: 25, mocp: 40 } })]);
  });

  it('NE4-062 (9th Edition): an air handler 30 in. from a tub warns; 40 in. passes; a condenser alike', () => {
    const tub = fixture(uid(900), 'tub', at(30, 30), 60, 30);
    // 24 x 24 unit centered 42 in. above the tub's top edge (y 45): its near edge is 30 in. away.
    const bath = room(uid(100), rect(0, 0, 120, 120), 'bath');
    failsOn('NE4-062', AH, [bath, tub, hvac(AH, 'air_handler', at(30, 87), 24, 24)]);
    none('NE4-062', [bath, tub, hvac(AH, 'air_handler', at(30, 97), 24, 24)]);
    failsOn('NE4-062', CO, [bath, tub, hvac(CO, 'condenser', at(30 + 30 + 30 + 15, 30), 30, 30)]);
    none('NE4-062', [bath, hvac(AH, 'air_handler', at(30, 87), 24, 24)]);
    // An outdoor condenser 12 in. from the tub through the exterior wall (x -42 to -12; the tub starts at x 0): in no room.
    none('NE4-062', [bath, tub, hvac(CO, 'condenser', at(-27, 30), 30, 30)]);
    // An air handler in the closet backing the tub wall (the bath ends at y 50; the unit is 10 in. from the tub).
    none('NE4-062', [room(uid(100), rect(0, 0, 120, 50), 'bath'), room(uid(101), rect(0, 50, 120, 100), 'closet'), tub, hvac(AH, 'air_handler', at(30, 67), 24, 24)]);
    expect(necRules422820Part1(FBC8).some((r) => r.id === 'NE4-062')).toBe(false);
  });

  it('the not-checked rules (objects the model cannot draw) report not checked: registered, never run', () => {
    expect(NOT_CHECKED_IDS).toEqual([
      'NE4-022',
      'NE4-026',
      'NE4-044',
      'NE4-045',
      'NE4-046',
      'NE4-047',
      'NE4-049',
      'NE4-051',
      'NE4-052',
      'NE4-053',
      'NE4-054',
      'NE4-055',
      'NE4-056',
      'NE4-057',
    ]);
    const everything = [
      ...walledRoom(),
      panel({ status: 'new', loads: [{ kind: 'heating' }] }),
      dishwasher(),
      heater(),
      fixture(uid(901), 'disposal', at(60, 100), 8, 8),
      hvac(AH, 'air_handler', at(60, 60), 24, 24),
      dev(R1, 'ceiling_fan', at(60, 60), { bladeSpan: 52 }),
      rec(R2, BEHIND_DW),
      circuit(C1),
    ];
    const ran = new Set(fullRun(everything).map((r) => r.ruleId));
    for (const id of NOT_CHECKED_IDS) {
      expect(ran.has(id), id).toBe(false);
      expect(NEC_422_820_1_RULES.find((r) => r.id === id)?.appliesTo, id).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-638 AC-EZD-638-3: each Reminder appears when its trigger object exists and not otherwise', () => {
  const disposal = (status: Status, cord: boolean) => fixture(AP, 'disposal', at(60, 100), 8, 8, { status, code: { cord_connected: cord } });
  // Each Reminder: a model with its trigger, and the same model without it.
  const CASES: Record<string, [ModelObject[], ModelObject[]]> = {
    'NE4-007': [[panel({ loads: [{ kind: 'fixed_appliance' }] })], [panel({ loads: [{ kind: 'fixed_appliance', existing: true }] })]],
    'NE4-008': [[panel({ loads: [{ kind: 'ev_charger' }] })], [panel({ loads: [{ kind: 'ev_charger', existing: true }, { kind: 'dryer' }] })]],
    'NE4-009': [[panel({ status: 'new' })], [panel()]],
    'NE4-010': [[fixture(AP, 'disposal', at(60, 60), 8, 8)], [fixture(AP, 'disposal', at(60, 60), 8, 8, { status: 'existing' }), fixture(uid(902), 'toilet', at(10, 10), 20, 28)]],
    'NE4-013': [[fixture(AP, 'refrigerator', at(60, 60), 36, 30)], [fixture(uid(902), 'toilet', at(10, 10), 20, 28)]],
    'NE4-017': [[fixture(AP, 'cooktop', at(60, 60), 30, 21)], [fixture(AP, 'cooktop', at(60, 60), 30, 21, { status: 'existing' })]],
    'NE4-019': [[heater()], [heater({ status: 'existing' })]],
    'NE4-023': [[dishwasher()], [fixture(AP, 'refrigerator', at(60, 60), 36, 30)]],
    'NE4-027': [[fixture(AP, 'cooktop', at(60, 60), 30, 21)], [fixture(AP, 'range', at(60, 60), 30, 26)]],
    'NE4-031': [[dev(R1, 'ceiling_fan', at(60, 60))], [dev(R1, 'recessed_light', at(60, 60))]],
    'NE4-032': [[dev(R1, 'ceiling_fan', at(60, 60))], [dev(R1, 'ceiling_fan', at(60, 60), { status: 'existing' })]],
    'NE4-033': [[dev(R1, 'ceiling_fan', at(60, 60))], [dev(R1, 'recessed_light', at(60, 60))]],
    'NE4-034': [[dev(R1, 'ceiling_fan', at(60, 60))], [dev(R1, 'recessed_light', at(60, 60))]],
    'NE4-035': [[hvac(AH, 'air_handler', at(60, 60), 24, 24)], [hvac(AH, 'supply', at(60, 60), 10, 10)]],
    'NE4-036': [[hvac(AH, 'exhaust_fan', at(60, 60), 10, 10)], [hvac(AH, 'exhaust_fan', at(60, 60), 10, 10, { status: 'existing' })]],
    'NE4-040': [[fixture(AP, 'range', at(60, 60), 30, 26)], [fixture(AP, 'cooktop', at(60, 60), 30, 21)]],
    'NE4-041': [[dishwasher()], [dishwasher({ status: 'existing' })]],
    'NE4-042': [[hvac(CO, 'condenser', at(300, 60), 30, 30)], [hvac(CO, 'condenser', at(300, 60), 30, 30, { status: 'existing' })]],
    'NE4-050': [[hvac(AH, 'air_handler', at(60, 60), 24, 24)], [hvac(CO, 'condenser', at(300, 60), 30, 30)]],
    'NE4-058': [[disposal('new', false)], [disposal('new', true)]],
    'NE4-059': [[disposal('new', false)], [disposal('existing', false)]],
    'NE4-060': [[panel({ case: 'service_upgrade' })], [panel({ case: 'circuits_added' })]],
  };
  const reminders = CATALOG.filter((c) => c.type === 'Reminder').map((c) => c.id);

  it('every Reminder of the range is either listed here with its trigger or not checked', () => {
    const notChecked = new Set(NOT_CHECKED_IDS);
    expect(reminders.filter((id) => CASES[id] === undefined && !notChecked.has(id))).toEqual([]);
  });

  for (const [id, [withTrigger, without]] of Object.entries(CASES)) {
    it(`${id}: one checklist item with its trigger, none without`, () => {
      expect(one(id, withTrigger)).toMatchObject({ status: 'reminder', ruleId: id });
      none(id, without);
    });
  }

  it('a Reminder appears once however many objects meet its trigger', () => {
    const fans = [dev(R1, 'ceiling_fan', at(60, 60)), dev(R2, 'ceiling_fan', at(30, 30))];
    expect(results('NE4-031', fans)).toHaveLength(1);
    expect(one('NE4-031', fans).objectId).toBe(R1);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-638 one result for one defect (Settled grouping rows)', () => {
  it('NE4-014 replaces NE4-043 on the same appliance: 16 A alone on 15 A gives the NE4-014 result only', () => {
    const ids = fullRun([dishwasher(), epoint(AP2, DW, { amps: 16, volts: 120 }), circuit(C1, { breaker: 15 })])
      .filter((r) => r.status === 'fail')
      .map((r) => r.ruleId);
    expect(ids).toContain('NE4-014');
    expect(ids).not.toContain('NE4-043');
  });

  it('NE4-016 replaces NE4-018 when the marked maximum is what the breaker exceeds', () => {
    const ids = fullRun([heater({ code: { max_breaker: 25 } }), heaterPoint(), circuit(C1, { breaker: 30 })])
      .filter((r) => r.status === 'fail')
      .map((r) => r.ruleId);
    expect(ids).toContain('NE4-016');
    expect(ids).not.toContain('NE4-018');
  });

  it('NE2-012 (EZD-630) replaces NE4-012 on the same receptacle behind a dishwasher (measure gfci_accessible)', () => {
    const objects = [
      ...walledRoom(),
      dishwasher(),
      rec(R1, BEHIND_DW, { circuit: C1, code: { gfci_location: 'receptacle' } }),
      circuit(C1, { protection: 'gfci' }),
    ];
    const sets = [...necRuleSets100230Part1([FBC9]), ...necRuleSets422820Part1([FBC9])];
    const fails = fullRun(objects, FBC9, sets).filter((r) => r.objectId === R1 && r.status === 'fail').map((r) => r.ruleId);
    expect(fails).toContain('NE2-012');
    expect(fails).not.toContain('NE4-012');
  });
});
