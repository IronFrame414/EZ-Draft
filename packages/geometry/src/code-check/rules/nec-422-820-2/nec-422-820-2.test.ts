// EZD-639 Code rules: NEC Art. 422-820 (2 of 2), AC-EZD-639-1..4 for the rules kept in the geometry package (NE4-121
// to 123 are the app's: app/src/lib/code-check/rule-sets/nec-422-820-2.test.ts). Expected values come from the
// catalog's check text and notes (vault/spec/code-rules.json NE4-063 to NE4-137: 6 ft of a hydromassage tub, an
// individual GFCI-protected tub circuit, 3 percent voltage drop) and the fixtures the Settled rows of vault/build/
// assumptions/EZD-639.md and EZD-630.md give (20 A, 12 AWG Cu, 120 V, 58 ft gives 3.1% and the note, 56 ft gives
// 2.95% and none; 72 in. is within 6 ft and 72 1/16 in. is not), never from running the code. Distances are worked by
// hand. Model inches, y up. A fixture of width w and depth d centered at (cx, cy) with axis (1, 0) covers x cx ± w/2
// and y cy ± d/2.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F1, roomObj, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult, type CodeRule } from '../../engine';
import { necRuleSets100230Part1 } from '../nec-100-230-1';
import { necRuleSets100230Part2 } from '../nec-100-230-2';
import { necRuleSets422820Part1 } from '../nec-422-820-1';
import {
  APP_RULE_IDS,
  AS_REMINDER,
  NEC_422_820_2_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  necRuleSets422820Part2,
  necRules422820Part2,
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
// AC-4: the range's ids are read from the catalog, never generated in sequence (EZD-630 Settled "Which rule ids each
// ticket owns": EZD-639 owns NE4-063 to NE4-137, and NE4-124 does not exist).
const CATALOG = (
  JSON.parse(
    readFileSync(path.resolve(__dirname, '../../../../../../vault/spec/code-rules.json'), 'utf8'),
  ) as CatalogRule[]
).filter(
  (r) => /^NE4-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 63 && Number(r.id.slice(4)) <= 137,
);
const GEOMETRY_IDS = CATALOG.map((c) => c.id).filter((id) => !APP_RULE_IDS.includes(id));

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC8, FBC9];
const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Builders. Everything sits 100 in. off the origin.

type Status = 'new' | 'existing' | 'demo';
const O = 100;
const at = (x: number, y: number): Point => ({ x: x + O, y: y + O });

const P = uid(200);
type PanelOpts = {
  status?: Status;
  parent?: string | null;
  loads?: { kind: string; existing?: boolean }[];
  case?: string;
  code?: Record<string, unknown>;
};
function panel(o: PanelOpts = {}, id = P): ModelObject {
  const attributes: Record<string, unknown> = {
    name: 'Panel A',
    parentPanel: o.parent ?? null,
    serviceSize: 200,
    mainBreaker: 200,
    spaces: 40,
  };
  if (o.loads || o.case) {
    attributes.loadCalc = {
      method: 'standard',
      floorAreaSqFt: null,
      smallApplianceCircuits: 2,
      laundryCircuits: 1,
      loads: (o.loads ?? []).map((l, i) => ({
        id: `l${i}`,
        name: `Load ${i}`,
        kind: l.kind,
        va: 1000,
        ...(l.existing ? { existing: true } : {}),
      })),
      overrides: {},
      ...(o.case ? { case: o.case } : {}),
    };
  }
  return {
    id,
    type: 'panel',
    data: {
      geometry: { point: at(0, -0.5) },
      status: o.status ?? 'existing',
      level: F1,
      attributes,
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}

type CircuitOpts = {
  status?: Status;
  name?: string;
  space?: number;
  poles?: 1 | 2;
  breaker?: number;
  wire?: string;
  protection?: 'gfci' | 'afci' | 'dual' | null;
  runLength?: number;
  dedicated?: boolean;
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
    load: 0,
  };
  if (o.wire) attributes.wire = o.wire;
  if (o.runLength !== undefined) attributes.runLength = o.runLength;
  return {
    id,
    type: 'circuit',
    data: { status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}

type DevOpts = { status?: Status; circuit?: string; protection?: 'gfci' | 'dual' | null };
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.protection !== undefined) attributes.protection = o.protection;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes },
  } as ModelObject;
}
const rec = (id: string, point: Point, o: DevOpts = {}) => dev(id, 'receptacle_duplex', point, o);

type FixOpts = { status?: Status; code?: Record<string, unknown> };
function fixture(
  id: string,
  kind: string,
  center: Point,
  width: number,
  depth: number,
  o: FixOpts = {},
): ModelObject {
  return {
    id,
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, width, depth },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
function hvac(
  id: string,
  kind: string,
  center: Point,
  width: number,
  depth: number,
  o: FixOpts = {},
): ModelObject {
  return {
    id,
    type: 'hvac',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, width, depth },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
type PointOpts = {
  circuit?: string | null;
  protection?: 'gfci' | 'dual' | null;
  amps?: number | null;
  volts?: 120 | 240;
};
function epoint(id: string, serves: string | null, o: PointOpts = {}): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: at(300, 10) },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'electric',
        volts: o.volts ?? 120,
        amps: o.amps === undefined ? 15 : o.amps,
        servesObjectId: serves,
        circuit: o.circuit === undefined ? C1 : o.circuit,
        protection: o.protection ?? null,
      },
    },
  } as ModelObject;
}

const RULE = (id: string, edition = FBC9): CodeRule => {
  const r = necRules422820Part2(edition).find((x) => x.id === id);
  if (r === undefined) throw new Error(id);
  return r;
};
// Runs one rule alone (so no other rule's result replaces it), as the engine runs it.
function results(id: string, objects: ModelObject[], edition = FBC9): CheckResult[] {
  const rule = RULE(id, edition);
  const registry = createRuleRegistry([{ code: rule.code, edition, rules: [rule] }]);
  return runCodeCheck({
    model: { objects } as never,
    edition,
    registry,
    verifiedRuleIds: new Set(),
  });
}
const one = (id: string, objects: ModelObject[], edition = FBC9) => {
  const list = results(id, objects, edition);
  expect(list, id).toHaveLength(1);
  return list[0]!;
};
const none = (id: string, objects: ModelObject[], edition = FBC9) =>
  expect(results(id, objects, edition), id).toEqual([]);
const cannot = (id: string, need: string, objects: ModelObject[], edition = FBC9) =>
  expect(one(id, objects, edition)).toMatchObject({ status: 'cannot_check', need });
const fullRun = (
  objects: ModelObject[],
  edition = FBC9,
  sets = necRuleSets422820Part2([edition]),
) =>
  runCodeCheck({
    model: { objects } as never,
    edition,
    registry: createRuleRegistry(sets),
    verifiedRuleIds: new Set(),
  });

const C1 = uid(400);
const C2 = uid(401);
const TUB = uid(500);
const EP = uid(600);
const R1 = uid(700);
const R2 = uid(701);
const AH = uid(800);
const CO = uid(801);

// A 60 x 30 tub: x 30 to 90, y 45 to 75. Hydromassage ticked unless told otherwise.
const tub = (o: FixOpts & { jetted?: boolean | null } = {}) =>
  fixture(TUB, 'tub', at(60, 60), 60, 30, {
    status: o.status,
    code: o.jetted === null ? o.code : { hydromassage: o.jetted ?? true, ...o.code },
  });
const tubPoint = (o: PointOpts = {}) => epoint(EP, TUB, o);

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-639 AC-EZD-639-4: every catalog id NE4-063 to NE4-137 has a registered rule', () => {
  it('reads 74 ids from the catalog, with no NE4-124: 16 Automatic, 8 Needs data, 50 Reminder', () => {
    expect(CATALOG).toHaveLength(74);
    expect(CATALOG.map((c) => c.id)).not.toContain('NE4-124');
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([16, 8, 50]);
  });

  it('the geometry rules are every catalog id but the three smoke alarm rules the app builds', () => {
    expect([...APP_RULE_IDS].sort()).toEqual(['NE4-121', 'NE4-122', 'NE4-123']);
    const reg = createRuleRegistry(necRuleSets422820Part2(EDITIONS));
    for (const edition of EDITIONS) {
      const ids = [...reg.ruleIds(edition)].sort();
      expect(ids, edition).toEqual(
        GEOMETRY_IDS.filter((id) => edition === FBC9 || !NINTH_EDITION_ONLY.has(id)).sort(),
      );
    }
  });

  it('each rule carries its code, type, trigger, both sections and link from the catalog (NE4-101 runs as a Checklist item)', () => {
    for (const id of GEOMETRY_IDS) {
      const c = CATALOG.find((x) => x.id === id)!;
      const r = NEC_422_820_2_RULES.find((x) => x.id === id);
      expect(r, id).toBeDefined();
      expect(r!.code, id).toBe(c.code);
      expect(r!.type, id).toBe(AS_REMINDER.has(id) ? 'reminder' : TYPE[c.type]);
      expect(r!.trigger, id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r!.sections, id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(r!.url, id).toBe(c.url === '' ? null : c.url);
    }
    // EZD-672 (Settled "NE4-091 and NE4-089"): NE4-089's Checklist item "Label the adjusted rating durably".
    expect([...AS_REMINDER]).toEqual(['NE4-101', 'NE4-089']);
    expect(CATALOG.find((c) => c.id === 'NE4-101')?.type).toBe('Automatic');
  });

  it('NE4-064 (a sentence new in the 2023 NEC) is registered for the 9th Edition only', () => {
    expect([...NINTH_EDITION_ONLY]).toEqual(['NE4-064']);
    expect(CATALOG.find((c) => c.id === 'NE4-064')?.edition_difference).toMatch(
      /added in 2023; not in 2020/,
    );
    expect(necRules422820Part2(FBC8).map((r) => r.id)).not.toContain('NE4-064');
    expect(necRules422820Part2(FBC9).map((r) => r.id)).toContain('NE4-064');
  });

  it('NE4-085 is an FBC-R rule, so each edition has an NEC set and an FBC-R set; no id clashes with EZD-630 to 638', () => {
    const sets = necRuleSets422820Part2(EDITIONS);
    expect(sets.map((s) => [s.code, s.edition])).toEqual([
      ['NEC', FBC8],
      ['FBC-R', FBC8],
      ['NEC', FBC9],
      ['FBC-R', FBC9],
    ]);
    expect(sets.find((s) => s.code === 'FBC-R')?.rules.map((r) => r.id)).toEqual(['NE4-085']);
    expect(() =>
      createRuleRegistry([
        ...sets,
        ...necRuleSets100230Part1(EDITIONS),
        ...necRuleSets100230Part2(EDITIONS),
        ...necRuleSets422820Part1(EDITIONS),
      ]),
    ).not.toThrow();
  });

  it('a missing id would fail: the registry is compared with the catalog list, not with itself', () => {
    const short = createRuleRegistry([
      {
        code: 'NEC',
        edition: FBC9,
        rules: NEC_422_820_2_RULES.filter((r) => r.id !== 'NE4-098' && r.code === 'NEC'),
      },
    ]);
    expect(
      GEOMETRY_IDS.filter((id) => id !== 'NE4-085' && !short.ruleIds(FBC9).includes(id)),
    ).toEqual(['NE4-098']);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-639 AC-EZD-639-1 and AC-EZD-639-2: Automatic and Needs data rules, a failing and a passing fixture each', () => {
  it('NE4-098: a jetted tub alone on a GFCI circuit passes; another load on its circuit warns; no GFCI warns', () => {
    none('NE4-098', [tub(), tubPoint({ protection: 'gfci' }), circuit(C1)]);
    none('NE4-098', [tub(), tubPoint(), circuit(C1, { protection: 'gfci' })]);
    expect(
      one('NE4-098', [
        tub(),
        tubPoint({ protection: 'gfci' }),
        circuit(C1),
        rec(R1, at(200, 200), { circuit: C1 }),
      ]),
    ).toMatchObject({
      objectId: TUB,
      status: 'fail',
      values: { measure: 'individual_circuit', others: 1 },
    });
    expect(one('NE4-098', [tub(), tubPoint(), circuit(C1)])).toMatchObject({
      objectId: TUB,
      status: 'fail',
      values: { measure: 'gfci' },
    });
  });

  it('NE4-098: no electric point and a point on no circuit are named; an ordinary or existing tub is not checked', () => {
    cannot('NE4-098', 'Electric point', [tub(), circuit(C1)]);
    cannot('NE4-098', 'Circuit', [tub(), tubPoint({ circuit: null })]);
    none('NE4-098', [tub({ jetted: false }), tubPoint(), circuit(C1)]);
    none('NE4-098', [tub({ jetted: null }), tubPoint(), circuit(C1)]);
    none('NE4-098', [tub({ status: 'existing' }), tubPoint(), circuit(C1)]);
  });

  it('NE4-099: a receptacle 72 in. from a jetted tub without GFCI warns; with GFCI passes; 72 1/16 in. is not checked', () => {
    // The tub's top edge is y = 75; 72 in. above it is y = 147.
    expect(one('NE4-099', [tub(), rec(R1, at(60, 147))])).toMatchObject({
      objectId: R1,
      status: 'fail',
      values: { measure: 'gfci' },
    });
    none('NE4-099', [tub(), rec(R1, at(60, 147), { protection: 'gfci' })]);
    none('NE4-099', [
      tub(),
      rec(R1, at(60, 147), { circuit: C1 }),
      circuit(C1, { protection: 'gfci' }),
    ]);
    none('NE4-099', [tub(), rec(R1, at(60, 147.0625))]);
  });

  it('NE4-099: an ordinary tub, a 240 V receptacle, and an existing receptacle by an existing tub are not checked; a wall with no door blocks the path', () => {
    none('NE4-099', [tub({ jetted: false }), rec(R1, at(60, 120))]);
    none('NE4-099', [tub(), dev(R1, 'receptacle_240v', at(60, 120))]);
    none('NE4-099', [tub({ status: 'existing' }), rec(R1, at(60, 120), { status: 'existing' })]);
    expect(one('NE4-099', [tub({ status: 'existing' }), rec(R1, at(60, 120))])).toMatchObject({
      status: 'fail',
    });
    // A wall at y = 100 from x = -100 to 300 (thickness to its right, above it) and no door: the receptacle at y = 120
    // is 45 in. straight from the tub but its cord cannot pass.
    none('NE4-099', [tub(), wallObj(uid(1), at(300, 100), at(-100, 100)), rec(R1, at(60, 120))]);
  });

  it('NE4-135: 20 A, 12 AWG copper, 120 V, 58 ft gives 3.1% and an information note; 56 ft (2.95%) gives none', () => {
    expect(one('NE4-135', [circuit(C1, { wire: '12', runLength: 58 })])).toMatchObject({
      objectId: C1,
      status: 'fail',
      severity: 'note',
      values: { measure: 'voltage_drop', percent: 3.1 },
    });
    none('NE4-135', [circuit(C1, { wire: '12', runLength: 56 })]);
  });

  it("NE4-135: no run length, no wire, and a subpanel's Fed from circuit (NE2-128's) give none", () => {
    none('NE4-135', [circuit(C1, { wire: '12' })]);
    none('NE4-135', [circuit(C1, { runLength: 58 })]);
    const sub = panel({ parent: P, code: { fed_from_circuit: 'Sub feed' } }, uid(201));
    none('NE4-135', [panel(), sub, circuit(C1, { name: 'Sub feed', wire: '12', runLength: 58 })]);
  });

  it('the not-drawn Automatic and Needs data rules apply to nothing (they report not checked)', () => {
    const notRun = CATALOG.filter(
      (c) => c.type !== 'Reminder' && NOT_CHECKED_IDS.includes(c.id),
    ).map((c) => c.id);
    expect(notRun).toEqual([
      'NE4-070',
      'NE4-072',
      'NE4-076',
      'NE4-085',
    ]);
    for (const id of notRun)
      expect(NEC_422_820_2_RULES.find((r) => r.id === id)?.appliesTo, id).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------

// EZD-660: a pool or spa, 100 x 100, at x 500 to 600.
function poolObj(kind: 'pool' | 'spa', o: { status?: Status; indoor?: boolean } = {}): ModelObject {
  return {
    id: uid(902),
    type: 'pool',
    data: {
      geometry: { boundary: [at(500, 0), at(600, 0), at(600, 100), at(500, 100)] },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, indoor: o.indoor ?? true, selfContained: false, integralGfci: null, rimHeight: null },
    },
  } as ModelObject;
}

describe('EZD-639 AC-EZD-639-3: each Reminder appears when its trigger object exists and not otherwise', () => {
  const cond = (o: FixOpts = {}) => hvac(CO, 'condenser', at(300, 60), 30, 30, o);
  const ah = (o: FixOpts = {}) => hvac(AH, 'air_handler', at(60, 60), 24, 24, o);
  const lv = (kind: string, status: Status = 'new') => dev(R1, kind, at(60, 60), { status });
  const evCharger = (loadManagement: string): ModelObject => {
    const d = dev(R1, 'ev_charger', at(60, 60)) as { data: { attributes: Record<string, unknown> } };
    d.data.attributes.loadManagement = loadManagement;
    return d as unknown as ModelObject;
  };
  const evRoom = roomObj(uid(950), [at(0, 0), at(120, 0), at(120, 120), at(0, 120)], 'Garage') as ModelObject;
  const CASES: Record<string, [ModelObject[], ModelObject[]]> = {
    'NE4-063': [[cond()], [ah()]],
    'NE4-064': [[ah()], [ah({ status: 'existing' })]],
    'NE4-065': [[cond()], [cond({ status: 'existing' })]],
    'NE4-068': [[cond()], [cond({ code: { mocp: 40 } })]],
    'NE4-069': [[cond()], [cond({ status: 'existing' })]],
    'NE4-096': [
      [panel({ loads: [{ kind: 'ev_charger' }] })],
      [panel({ loads: [{ kind: 'ev_charger', existing: true }, { kind: 'dryer' }] })],
    ],
    // EZD-672: a New EV charger (NE4-089 with Load management set; NE4-093 inside a room outline).
    'NE4-089': [[evCharger('ems')], [evCharger('none')]],
    'NE4-093': [[evRoom, evCharger('none')], [evCharger('none')]],
    'NE4-097': [[tub()], [tub({ jetted: false })]],
    'NE4-100': [[tub()], [tub({ status: 'existing' })]],
    'NE4-101': [[tub()], [tub({ jetted: null })]],
    'NE4-102': [[tub()], [tub({ jetted: false })]],
    'NE4-103': [[tub()], [tub({ status: 'existing' })]],
    'NE4-115': [[lv('data')], [lv('data', 'existing')]],
    'NE4-116': [[lv('doorbell')], [lv('receptacle_duplex')]],
    'NE4-117': [[lv('speaker')], [lv('smoke_detector')]],
    'NE4-118': [[lv('tv')], [lv('tv', 'existing')]],
    'NE4-119': [[lv('data')], [lv('switch_single')]],
    'NE4-120': [[lv('tv')], [lv('recessed_light')]],
    'NE4-127': [[lv('data')], [lv('doorbell')]],
    'NE4-128': [[lv('tv')], [lv('speaker')]],
    'NE4-129': [[panel({ case: 'service_upgrade' })], [panel({ case: 'circuits_added' })]],
    'NE4-130': [[lv('tv')], [lv('data')]],
    'NE4-132': [
      [circuit(C1, { code: { wiring_method: 'emt' } })],
      [circuit(C1, { code: { wiring_method: 'nm_cable' } })],
    ],
    'NE4-133': [[circuit(C1, { wire: '12', runLength: 40 })], [circuit(C1, { wire: '12' })]],
    'NE4-134': [[circuit(C1, { wire: '12', runLength: 40 })], [circuit(C1, { wire: '12' })]],
    'NE4-136': [
      [panel({ loads: [{ kind: 'fixed_appliance' }] })],
      [panel({ loads: [{ kind: 'fixed_appliance', existing: true }] })],
    ],
    'NE4-137': [[panel({ status: 'new' })], [panel()]],
    // EZD-660: a New indoor spa (an outdoor one, or an Existing one, does not bring them); a pool, New or Existing.
    'NE4-104': [[poolObj('spa')], [poolObj('spa', { indoor: false })]],
    'NE4-109': [[poolObj('spa')], [poolObj('spa', { status: 'existing' })]],
    'NE4-111': [[poolObj('pool', { status: 'existing' })], [poolObj('spa')]],
    'NE4-112': [[poolObj('pool')], [poolObj('spa')]],
    'NE4-113': [[poolObj('pool')], [poolObj('spa')]],
    'NE4-114': [[poolObj('pool')], [poolObj('spa')]],
  };
  const reminders = CATALOG.filter((c) => c.type === 'Reminder' || AS_REMINDER.has(c.id)).map(
    (c) => c.id,
  );

  it("every Reminder of the range is listed here with its trigger, not checked, or one of the app's smoke alarm rules", () => {
    const notChecked = new Set(NOT_CHECKED_IDS);
    expect(
      reminders.filter(
        (id) => CASES[id] === undefined && !notChecked.has(id) && !APP_RULE_IDS.includes(id),
      ),
    ).toEqual([]);
    expect(Object.keys(CASES).filter((id) => notChecked.has(id))).toEqual([]);
  });

  for (const [id, [withTrigger, without]] of Object.entries(CASES)) {
    it(`${id}: one checklist item with its trigger, none without`, () => {
      expect(one(id, withTrigger)).toMatchObject({ status: 'reminder', ruleId: id });
      none(id, without);
    });
  }

  it('a once-only Reminder appears once however many objects meet its trigger; NE4-101 and NE4-132 appear on each', () => {
    const two = [lv('data'), dev(R2, 'tv', at(30, 30))];
    expect(results('NE4-115', two)).toHaveLength(1);
    expect(one('NE4-115', two).objectId).toBe(R1);
    expect(
      results('NE4-132', [
        circuit(C1, { code: { wiring_method: 'emt' } }),
        circuit(C2, { code: { wiring_method: 'pvc_conduit' } }),
      ]),
    ).toHaveLength(2);
  });

  it('NE4-064 is not listed at the 8th Edition', () => {
    expect(necRules422820Part2(FBC8).some((r) => r.id === 'NE4-064')).toBe(false);
  });

  it('the not-checked Reminders give nothing, even with a generator, pool, spa or EV load drawn', () => {
    const objects = [
      hvac(uid(900), 'generator', at(400, 400), 30, 30),
      {
        id: uid(901),
        type: 'pool',
        data: {
          geometry: { boundary: [at(500, 0), at(600, 0), at(600, 100), at(500, 100)] },
          status: 'new',
          level: F1,
          attributes: {
            kind: 'spa',
            indoor: true,
            selfContained: true,
            integralGfci: null,
            rimHeight: null,
          },
        },
      } as ModelObject,
      rec(R1, at(560, 120)),
    ];
    const ids = new Set(fullRun(objects).map((r) => r.ruleId));
    for (const id of NOT_CHECKED_IDS) expect(ids.has(id), id).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-639 one result for one defect (EZD-630 Settled grouping rows)', () => {
  it('NE2-072 (EZD-631) stands in for NE4-135 on the same circuit: one voltage-drop note', () => {
    const sets = [...necRuleSets100230Part2([FBC9]), ...necRuleSets422820Part2([FBC9])];
    const notes = fullRun([circuit(C1, { wire: '12', runLength: 58 })], FBC9, sets).filter(
      (r) => r.objectId === C1 && r.values?.measure === 'voltage_drop',
    );
    expect(notes.map((r) => r.ruleId)).toEqual(['NE2-072']);
  });

  it('the GFCI group (NE2-043 to 047, EZD-630) stands in for NE4-099 on the same receptacle', () => {
    const sets = [...necRuleSets100230Part1([FBC9]), ...necRuleSets422820Part2([FBC9])];
    const fails = fullRun([tub(), rec(R1, at(60, 110))], FBC9, sets)
      .filter((r) => r.objectId === R1 && r.status === 'fail')
      .map((r) => r.ruleId);
    expect(fails.length).toBeGreaterThan(0);
    expect(fails).not.toContain('NE4-099');
  });
});
