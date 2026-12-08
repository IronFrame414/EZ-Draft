// EZD-625 slot · Code rules: Mechanical (2 of 2): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-625 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/fbc-mechanical-2';
import { slot } from './fbc-mechanical-2';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-625 rule set slot', () => {
  it('is EZD-625\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-625');
    expect(NOT_CHECKED.ticket).toBe('EZD-625');
  });

  it('gives sets only for the editions asked, each rule under its set\'s code and each rule id once per edition', () => {
    for (const set of sets) {
      expect(CODE_EDITIONS).toContain(set.edition);
      for (const rule of set.rules) expect(rule.code, rule.id).toBe(set.code);
    }
    for (const edition of CODE_EDITIONS) {
      const ids = idsOf(sets, edition);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('every not-checked id is one of its own rules, for each edition it is listed for', () => {
    const ninthOnly = new Set(NOT_CHECKED.ninthEditionOnly ?? []);
    for (const edition of CODE_EDITIONS) {
      const ids = new Set(idsOf(sets, edition));
      const listed = NOT_CHECKED.ruleIds.filter((id) => edition === 'fbc9_nec2023' || !ninthOnly.has(id));
      expect(listed.filter((id) => !ids.has(id))).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// EZD-625 (AC-EZD-625-1 to -4; vault/build/assumptions/EZD-625.md; EZD-616 to EZD-629 Settled rows in
// vault/build/assumptions/EZD-616.md): Florida Residential mechanical catalog rules M-058 to M-108. Expected numbers come
// only from each rule's catalog check text (vault/spec/code-rules.json) and the Settled rows: M-058 100 sq in.; M-061
// 100 cfm; M-062 400 and 800 cfm; M-066 Table M1506.2's listed rows less 15 ft per elbow; M-067 3 ft; M-070 0.01 x floor
// area + 7.5 x (bedrooms + 1), x4 at 25 percent run time; M-071 50 cfm bath, 100 cfm kitchen; M-086 and M-088 10 ft
// (120 in.); M-100 30 in. (an upper box hangs 34.5 + 1.5 + 18 = 54 in. up over a base row, board S04).
//
// The house: room A (0,0)-(120,120) with walls 1 to 4 drawn around it (wall 1 along y = 0, its body y -4.5 to 0); room
// B (240,200)-(360,320) and the long room L (240,200)-(540,320) have no walls.
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chain, roomObj, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../../server/messages/catalogs/en';
import { FBC_R_CH3_NEED } from '../fbc-residential-ch3-rules';
import { notCheckedRuleIds } from '../not-checked';
import { appRuleRegistry } from '../registry';
import { FBC_M2_META, FBC_M2_NEED as NEED, FBC_M2_RULES } from './fbc-mechanical-2';

type CatalogRule = { id: string; code: string; type: string; trigger: string; section_now: string; section_next: string; url: string };
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^M-(05[89]|0[6-9]\d|10[0-8])$/.test(r.id));

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(sets);
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const ROOM_A = uid(100);
const ROOM_B = uid(101);
const W1 = uid(1);
const FAN = uid(300);
const HOOD = uid(301);
const DRYER = uid(302);
const WH = uid(303);
const RANGE_ID = uid(304);
const RET = uid(305);
const SUP = uid(306);
const DUCT = uid(307);
const DOOR = uid(308);

const withCode = <T extends ModelObject>(o: T, code?: Values): T =>
  (code === undefined ? o : ({ ...o, data: { ...o.data, code } } as T));
const room = (id: string, ring: Point[], roomType: string | null, status = 'existing'): ModelObject => {
  const r = roomObj(id, ring, 'Room', F1);
  return { ...r, data: { ...r.data, status, attributes: { ...r.data.attributes, roomType } } } as ModelObject;
};
const house = (aType = 'living'): ModelObject[] => [
  ...chain(1, rect(120, 120)).map((w) => ({ ...w, data: { ...w.data, status: 'existing' } }) as ModelObject),
  room(ROOM_A, rect(120, 120), aType),
];
const roomB = (type: string | null, status = 'existing') => room(ROOM_B, rect(120, 120, 240, 200), type, status);
const longRoom = (type: string) => room(ROOM_B, rect(300, 120, 240, 200), type);
const IN_A: Point = { x: 60, y: 60 };
const IN_B: Point = { x: 300, y: 260 };

type UnitOpts = { status?: string; code?: Values; at?: Point; width?: number; depth?: number };
const rectObj = (id: string, type: string, kind: string, o: UnitOpts = {}) =>
  withCode(
    {
      id,
      type,
      data: {
        geometry: { center: o.at ?? IN_A, axis: { x: 1, y: 0 } },
        status: o.status ?? 'new',
        level: F1,
        attributes: { kind, width: o.width ?? 20, depth: o.depth ?? 20 },
      },
    } as unknown as ModelObject,
    o.code,
  );
const hvac = (id: string, kind: string, o: UnitOpts = {}) => rectObj(id, 'hvac', kind, o);
const fixture = (id: string, kind: string, o: UnitOpts = {}) => rectObj(id, 'fixture', kind, o);
const fan = (code?: Values, o: UnitOpts = {}) => hvac(FAN, 'exhaust_fan', { ...o, code });
const hood = (code?: Values, o: UnitOpts = {}) => fixture(HOOD, 'hood', { ...o, code });
// EZD-667: a 30 x 15 in. microwave with its Mount.
const microwave = (mount: string) => {
  const f = fixture(uid(720), 'microwave', { width: 30, depth: 15 }) as Extract<ModelObject, { type: 'fixture' }>;
  return { ...f, data: { ...f.data, attributes: { ...f.data.attributes, mount } } } as unknown as ModelObject;
};
const dryer = (code?: Values, o: UnitOpts = {}) => fixture(DRYER, 'dryer', { ...o, code });
const wh = (code?: Values, o: UnitOpts = {}) => fixture(WH, 'water_heater', { ...o, code });
// A 10 x 10 in. return or supply register.
const ret = (o: UnitOpts = {}) => hvac(RET, 'return', { width: 10, depth: 10, ...o });
const sup = (o: UnitOpts = {}) => hvac(SUP, 'supply', { width: 10, depth: 10, ...o });
const duct = (o: { status?: string; code?: Values; points?: Point[] } = {}) =>
  withCode(
    {
      id: DUCT,
      type: 'duct_run',
      data: {
        geometry: { points: o.points ?? [{ x: 10, y: 10 }, { x: 100, y: 10 }] },
        status: o.status ?? 'new',
        level: F1,
        attributes: { kind: 'supply', size: { shape: 'round', diameter: 8 }, startId: null, endId: null },
      },
    } as unknown as ModelObject,
    o.code,
  );
const door = (hostWallId: string, center: Point) =>
  ({
    id: DOOR,
    type: 'opening',
    data: {
      geometry: { center, hostWallId, axis: null },
      status: 'existing',
      level: F1,
      attributes: {
        kind: 'door', width: 32, height: 80, roughOpening: { width: 34, height: 82 }, sillHeight: 0, swing: 'left',
        hand: 'left', impactRating: 'not_rated', shutterType: null, roughOpeningMode: 'auto',
      },
    },
  }) as unknown as ModelObject;
const cabinetBox = (n: number, boxType: string, width: number, depth: number, height: number, status = 'new') =>
  ({
    id: uid(n),
    type: 'cabinet_box',
    data: {
      status,
      level: F1,
      attributes: {
        code: 'X', boxType, width, depth, height, faceLayout: 'door_1', hingeSide: 'left', finishedEnds: 'none',
        catalogItemId: null, finish: null,
      },
    },
  }) as unknown as ModelObject;
// A run off every wall from (0, 0) along +x, its front +y: base B30 (x 0 to 30) and upper W30 (x 0 to 30, 12 deep),
// hanging 54 in. up.
const cabinets = (upperStatus = 'new'): ModelObject[] => [
  {
    id: uid(60),
    type: 'cabinet_run',
    data: {
      geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
      level: F1,
      attributes: { name: 'Run', base: [uid(61)], upper: [uid(62)] },
    },
  } as unknown as ModelObject,
  cabinetBox(61, 'base', 30, 24, 34.5),
  cabinetBox(62, 'wall', 30, 12, 30, upperStatus),
];
// A 30 x 26 range at (15, 13): under the W30.
const range = (code?: Values, o: UnitOpts = {}) =>
  fixture(RANGE_ID, 'range', { at: { x: 15, y: 13 }, width: 30, depth: 26, ...o, code });

const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
// EZD-651 (Q-0789): M-102 runs on a New electric sauna heater in a Sauna room and leaves the list.
// EZD-657 (Q-0789): M-090 to M-099 and M-104 run on the oil and solid-fuel kinds and the boiler and leave the list.
// EZD-658 (Q-0789): M-103 runs on a New standby generator and leaves the list.
// EZD-667 (Q-0791): M-064 runs on a New Over the range microwave and leaves the list.
const NOT_CHECKED_IDS = ['M-065', 'M-081', 'M-083', 'M-085', 'M-108'];

describe('EZD-625 Mechanical (2 of 2): every catalog rule is registered (AC-EZD-625-4)', () => {
  it('the range is M-058 to M-108: 5 Automatic, 12 Needs data and 34 Reminders, every id registered', () => {
    expect(RANGE.map((r) => r.id)).toEqual(Array.from({ length: 51 }, (_, i) => `M-${String(i + 58).padStart(3, '0')}`));
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([5, 12, 34]);
    const app = appRuleRegistry();
    const eighth = new Set(app.ruleIds(FBC8));
    const ninth = new Set(app.ruleIds(FBC9));
    expect(RANGE.map((r) => r.id).filter((id) => !ninth.has(id))).toEqual([]);
    // M-058 is "(none in 8th Edition; ...)" (EZD-616 Settled "Edition sentinels").
    expect(RANGE.map((r) => r.id).filter((id) => !eighth.has(id))).toEqual(['M-058']);
  });

  it('a test fails when a catalog id in the range has no registered rule', () => {
    const missingFrom = (ids: readonly string[]) => RANGE.map((r) => r.id).filter((id) => !ids.includes(id));
    const without = createRuleRegistry(sets.map((s) => ({ ...s, rules: s.rules.filter((r) => r.id !== 'M-100') })));
    expect(missingFrom(without.ruleIds(FBC9))).toEqual(['M-100']);
    expect(missingFrom(registry.ruleIds(FBC9))).toEqual([]);
  });

  it('each rule copies its catalog code, type, trigger, sections for both editions and url', () => {
    expect(Object.keys(FBC_M2_META)).toEqual(RANGE.map((r) => r.id));
    const byId = new Map(FBC_M2_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const rule = byId.get(c.id);
      expect(rule?.code, c.id).toBe(c.code);
      expect(rule?.type, c.id).toBe(TYPE[c.type]);
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.url, c.id).toBe(c.url);
      const sections = c.id === 'M-058' ? { [FBC9]: c.section_next } : { [FBC8]: c.section_now, [FBC9]: c.section_next };
      expect(rule?.sections, c.id).toEqual(sections);
    }
    expect(RANGE.find((r) => r.id === 'M-058')?.section_now).toBe('(none in 8th Edition; gas dryers see G2439.5)');
  });

  it('every rule starts not yet verified', () => {
    expect(of(run([...house(), wh()]), 'M-105')[0]?.unverified).toBe(true);
  });

  it('the not-checked ids are the rules whose object is not in the model, listed in the closing line and never shown', () => {
    expect([...NOT_CHECKED.ruleIds]).toEqual(NOT_CHECKED_IDS);
    for (const edition of [FBC8, FBC9]) {
      const listed = new Set(notCheckedRuleIds(edition));
      for (const id of NOT_CHECKED.ruleIds) expect(listed.has(id), id).toBe(true);
    }
    const results = run([
      ...house('kitchen'),
      ...cabinets(),
      range({ cooking_surface_height: 36 }),
      hood({ hood_type: 'ducted', hood_cfm: 900 }, { at: { x: 90, y: 90 } }),
      wh({ fuel: 'natural_gas' }, { at: { x: 90, y: 30 } }),
      duct({ code: { duct_location: 'attic' } }),
    ]);
    for (const id of NOT_CHECKED.ruleIds) expect(of(results, id), id).toEqual([]);
  });

  it('every value a rule names is a field the inspector or project settings show by those words', () => {
    const words = en as Record<string, unknown>;
    const project: Record<string, string> = { naturalDraftInside: 'natural_draft_appliance_inside' };
    const object: Record<string, string> = {
      makeupAir: 'makeup_air_area',
      hoodType: 'hood_type',
      hoodCfm: 'hood_cfm',
      termination: 'exhaust_termination',
      fanCfm: 'fan_cfm',
      ductDiameter: 'exhaust_duct_diameter',
      ductType: 'exhaust_duct_type',
      ductLength: 'exhaust_duct_length',
      elbows: 'exhaust_elbows',
      lotLine: 'termination_to_lot_line',
      wholeHouse: 'whole_house_ventilation',
      control: 'ventilation_control',
      naturalDraft: 'natural_draft',
      householdListed: 'household_listed',
      fuel: 'fuel',
      directVent: 'direct_vent',
      cookingHeight: 'cooking_surface_height',
    };
    expect(Object.keys(NEED).sort()).toEqual([...Object.keys(project), ...Object.keys(object)].sort());
    for (const [k, f] of Object.entries(object))
      expect(words[`office.code_object.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
    for (const [k, f] of Object.entries(project))
      expect(words[`office.code_project.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
  });
});

describe('EZD-625 Automatic and Needs data rules: a failing and a passing fixture (AC-EZD-625-1); a value not set gives cannot-check naming it (AC-EZD-625-2)', () => {
  it('M-058 (9th Edition): a vented dryer in a Closet room needs at least 100 sq in. of makeup air openings', () => {
    const at = (code: Values, edition = FBC9) =>
      of(run([...house(), roomB('closet'), dryer(code, { at: IN_B })], {}, edition), 'M-058');
    expect(at({ makeup_air_area: 100 })).toEqual([]);
    expect(at({ makeup_air_area: 99 })[0]).toMatchObject({ status: 'fail', objectId: DRYER, values: { areaSqIn: 99, minSqIn: 100 } });
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.makeupAir, objectId: DRYER });
    expect(at({ makeup_air_area: 99 }, FBC8)).toEqual([]);
    // Not in a closet, or a condensing dryer: not checked.
    expect(of(run([...house(), dryer({ makeup_air_area: 10 })]), 'M-058')).toEqual([]);
    expect(at({ dryer_type: 'condensing' })).toEqual([]);
  });

  it('M-059: a range hood discharges outdoors; a recirculating hood passes; a soffit fails', () => {
    const at = (code?: Values) => of(run([...house(), hood(code)]), 'M-059');
    expect(at({ hood_type: 'recirculating' })).toEqual([]);
    expect(at({ hood_type: 'ducted', exhaust_termination: 'wall_cap' })).toEqual([]);
    expect(at({ hood_type: 'ducted', exhaust_termination: 'soffit' })[0]).toMatchObject({ status: 'fail', values: { termination: 'soffit' } });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.hoodType });
    expect(at({ hood_type: 'ducted' })[0]).toMatchObject({ status: 'cannot_check', need: NEED.termination });
  });

  it('M-061: a ducted hood at least 100 cfm', () => {
    const at = (code?: Values) => of(run([...house(), hood(code)]), 'M-061');
    expect(at({ hood_type: 'ducted', hood_cfm: 100 })).toEqual([]);
    expect(at({ hood_type: 'ducted', hood_cfm: 99 })[0]).toMatchObject({ status: 'fail', values: { cfm: 99, minCfm: 100 } });
    expect(at({ hood_type: 'ducted' })[0]).toMatchObject({ status: 'cannot_check', need: NEED.hoodCfm });
    expect(at({ hood_type: 'recirculating', hood_cfm: 50 })).toEqual([]);
  });

  it('M-062: over 400 cfm needs makeup air, waived up to 800 cfm with no natural draft appliance inside', () => {
    const at = (cfm: number | undefined, project: Values = {}) =>
      of(run([...house(), hood(cfm === undefined ? { hood_type: 'ducted' } : { hood_type: 'ducted', hood_cfm: cfm })], project), 'M-062');
    expect(at(400)).toEqual([]);
    expect(at(401, { natural_draft_appliance_inside: true })[0]).toMatchObject({ status: 'fail', objectId: HOOD, values: { cfm: 401, maxCfm: 400 } });
    expect(at(401, { natural_draft_appliance_inside: false })).toEqual([]);
    expect(at(800, { natural_draft_appliance_inside: false })).toEqual([]);
    expect(at(801, { natural_draft_appliance_inside: false })[0]).toMatchObject({ status: 'fail', values: { cfm: 801, maxCfm: 800 } });
    // The project value, asked once on the anchor room.
    expect(at(401)).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.naturalDraftInside, objectId: ROOM_A })]);
    expect(at(undefined)[0]).toMatchObject({ status: 'cannot_check', need: NEED.hoodCfm, objectId: HOOD });
  });

  it('M-066: the fan duct within Table M1506.2 less 15 ft per elbow (the listed rows; the next higher airflow row)', () => {
    const at = (code: Values) => of(run([...house(), fan(code)]), 'M-066');
    const d = (cfm: number, diameter: number, type: string, length: number, elbows: number) => ({
      fan_cfm: cfm,
      exhaust_duct_diameter: diameter,
      exhaust_duct_type: type,
      exhaust_duct_length: length,
      exhaust_elbows: elbows,
    });
    // 50 cfm, 4 in. flex: 56 ft.
    expect(at(d(50, 4, 'flex', 26, 2))).toEqual([]);
    expect(at(d(50, 4, 'flex', 27, 2))[0]).toMatchObject({ status: 'fail', objectId: FAN, values: { lengthFt: 57, maxFt: 56 } });
    // 60 cfm takes the 80 cfm row: 4 in. smooth 31 ft.
    expect(at(d(60, 4, 'smooth', 1, 2))).toEqual([]);
    expect(at(d(60, 4, 'smooth', 2, 2))[0]).toMatchObject({ values: { lengthFt: 32, maxFt: 31 } });
    // 100 cfm with 4 in. flex is not allowed; 3 in. only for 50 cfm smooth, 5 ft; 6 in. smooth has no limit.
    expect(at(d(100, 4, 'flex', 1, 0))[0]).toMatchObject({ status: 'fail', values: { allowed: false } });
    expect(at(d(80, 3, 'smooth', 1, 0))[0]).toMatchObject({ status: 'fail', values: { allowed: false } });
    expect(at(d(50, 3, 'smooth', 5, 0))).toEqual([]);
    expect(at(d(50, 3, 'smooth', 6, 0))[0]).toMatchObject({ values: { lengthFt: 6, maxFt: 5 } });
    expect(at(d(100, 6, 'smooth', 500, 4))).toEqual([]);
    // An unlisted diameter is not checked.
    expect(at(d(50, 7, 'flex', 500, 4))).toEqual([]);
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.fanCfm });
    expect(at({ fan_cfm: 50 })[0]).toMatchObject({ need: NEED.ductDiameter });
    expect(at({ fan_cfm: 50, exhaust_duct_diameter: 4 })[0]).toMatchObject({ need: NEED.ductType });
    expect(at({ fan_cfm: 50, exhaust_duct_diameter: 4, exhaust_duct_type: 'flex' })[0]).toMatchObject({ need: NEED.ductLength });
    expect(at({ fan_cfm: 50, exhaust_duct_diameter: 4, exhaust_duct_type: 'flex', exhaust_duct_length: 5 })[0]).toMatchObject({
      need: NEED.elbows,
    });
  });

  it('M-067: an exhaust that ends outdoors is at least 3 ft from the property line', () => {
    const at = (code?: Values) => of(run([...house(), fan(code)]), 'M-067');
    expect(at({ exhaust_termination: 'wall_cap', termination_to_lot_line: 3 })).toEqual([]);
    expect(at({ exhaust_termination: 'wall_cap', termination_to_lot_line: 2.5 })[0]).toMatchObject({
      status: 'fail',
      values: { distanceFt: 2.5, minFt: 3 },
    });
    expect(at({ exhaust_termination: 'none' })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.termination });
    expect(at({ exhaust_termination: 'roof_cap' })[0]).toMatchObject({ status: 'cannot_check', need: NEED.lotLine });
    // A dryer counts too; a recirculating hood does not.
    expect(of(run([...house(), dryer({ exhaust_termination: 'wall_cap', termination_to_lot_line: 1 })]), 'M-067')[0]).toMatchObject({
      status: 'fail',
      objectId: DRYER,
    });
    expect(of(run([...house(), hood({ hood_type: 'recirculating' })]), 'M-067')).toEqual([]);
  });

  it('M-068: a bathroom exhaust fan exhausts directly outdoors', () => {
    const at = (code?: Values) => of(run([...house(), roomB('bath'), fan(code, { at: IN_B })]), 'M-068');
    expect(at({ exhaust_termination: 'roof_cap' })).toEqual([]);
    expect(at({ exhaust_termination: 'soffit' })[0]).toMatchObject({ status: 'fail', values: { termination: 'soffit' } });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.termination });
    expect(of(run([...house(), fan({ exhaust_termination: 'soffit' })]), 'M-068')).toEqual([]);
  });

  it('M-070: the whole-house fan at least 0.01 x floor area + 7.5 x (bedrooms + 1); a timer counts a quarter', () => {
    // Rooms A (living) and B (bedroom), 100 sq ft each: 0.01 x 200 + 7.5 x 2 = 17 cfm.
    const at = (code?: Values) => of(run([...house(), roomB('bedroom'), fan(code)]), 'M-070');
    const whole = (fan_cfm: number, ventilation_control: string) => ({ whole_house_ventilation: true, fan_cfm, ventilation_control });
    expect(at(whole(17, 'continuous'))).toEqual([]);
    expect(at(whole(16, 'continuous'))[0]).toMatchObject({ status: 'fail', objectId: FAN, values: { cfm: 16, requiredCfm: 17 } });
    expect(at(whole(68, 'timer'))).toEqual([]);
    expect(at(whole(67, 'timer'))[0]).toMatchObject({ status: 'fail', values: { cfm: 16.75, requiredCfm: 17 } });
    expect(at(whole(100, 'manual'))[0]).toMatchObject({ status: 'fail', values: { cfm: 0 } });
    expect(at({ whole_house_ventilation: false })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.wholeHouse });
    expect(at({ whole_house_ventilation: true })[0]).toMatchObject({ need: NEED.fanCfm });
    expect(at({ whole_house_ventilation: true, fan_cfm: 20 })[0]).toMatchObject({ need: NEED.control });
  });

  it('M-071: a bath fan at least 50 cfm, a kitchen fan at least 100 cfm', () => {
    const at = (type: string, code?: Values) => of(run([...house(), roomB(type), fan(code, { at: IN_B })]), 'M-071');
    expect(at('bath', { fan_cfm: 50 })).toEqual([]);
    expect(at('bath', { fan_cfm: 49 })[0]).toMatchObject({ status: 'fail', objectId: FAN, values: { cfm: 49, minCfm: 50 } });
    expect(at('kitchen', { fan_cfm: 100 })).toEqual([]);
    expect(at('kitchen', { fan_cfm: 99 })[0]).toMatchObject({ status: 'fail', values: { cfm: 99, minCfm: 100 } });
    expect(at('bath')[0]).toMatchObject({ status: 'cannot_check', need: NEED.fanCfm });
    expect(at('laundry', { fan_cfm: 10 })).toEqual([]);
  });

  it('M-084: no supply register or return in a garage', () => {
    expect(of(run([...house(), roomB('garage'), sup({ at: IN_B })]), 'M-084')[0]).toMatchObject({ status: 'fail', objectId: SUP });
    expect(of(run([...house(), roomB('garage'), ret({ at: IN_B })]), 'M-084')[0]).toMatchObject({ status: 'fail', objectId: RET });
    expect(of(run([...house(), sup()]), 'M-084')).toEqual([]);
    // A New room of type Other cannot be told from a garage: Room type not set, on that room.
    expect(of(run([...house(), roomB('other', 'new'), sup({ at: IN_B })]), 'M-084')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: FBC_R_CH3_NEED.roomType, objectId: ROOM_B }),
    ]);
  });

  it('M-086: a return at least 10 ft from a natural draft gas appliance in its room', () => {
    // Return x 240 to 250; water heater 20 wide, so its left edge is 10 in. left of its center.
    const at = (whX: number, code: Values) =>
      of(run([...house(), longRoom('laundry'), ret({ at: { x: 245, y: 260 } }), wh({ fuel: 'natural_gas', ...code }, { at: { x: whX, y: 260 }, status: 'existing' })]), 'M-086');
    expect(at(380, { natural_draft: true })).toEqual([]);
    expect(at(379, { natural_draft: true })[0]).toMatchObject({ status: 'fail', objectId: RET, values: { measured: 119, required: 120 } });
    expect(at(300, { natural_draft: false })).toEqual([]);
    expect(at(300, {})).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.naturalDraft, objectId: WH })]);
    // No gas appliance in the room: not checked.
    expect(of(run([...house(), longRoom('laundry'), ret({ at: { x: 245, y: 260 } }), wh({ fuel: 'electric', natural_draft: true }, { at: { x: 300, y: 260 } })]), 'M-086')).toEqual([]);
  });

  it('M-088: no return in a closet, kitchen (within 10 ft of the range) or garage; a bathroom only in the 8th Edition', () => {
    const inB = (type: string | null, edition = FBC9, status = 'existing') =>
      of(run([...house(), roomB(type, status), ret({ at: IN_B })], {}, edition), 'M-088');
    expect(inB('closet')[0]).toMatchObject({ status: 'fail', objectId: RET, values: { room: 'closet' } });
    expect(inB('garage')[0]).toMatchObject({ status: 'fail', values: { room: 'garage' } });
    expect(inB('bath', FBC8)[0]).toMatchObject({ status: 'fail', values: { room: 'bath' } });
    expect(inB('bath', FBC9)).toEqual([]);
    expect(inB('bedroom')).toEqual([]);
    expect(inB('other')).toEqual([expect.objectContaining({ status: 'cannot_check', need: FBC_R_CH3_NEED.roomType, objectId: ROOM_B })]);
    // Kitchen: the return x 240 to 250; the 30 in. range's left edge 120 in. away passes, 119 fails.
    const kitchen = (rangeX: number) =>
      of(run([...house(), longRoom('kitchen'), ret({ at: { x: 245, y: 260 } }), range({}, { at: { x: rangeX, y: 260 }, status: 'existing' })]), 'M-088');
    expect(kitchen(385)).toEqual([]);
    expect(kitchen(384)[0]).toMatchObject({ status: 'fail', values: { room: 'kitchen', measured: 119, required: 120 } });
  });

  it('M-089: a bedroom or living room with a door and a New supply but no return warns, when the project has a return', () => {
    const base = [...house('bedroom'), door(W1, { x: 60, y: -2 }), sup()];
    const elsewhere = ret({ at: IN_B, status: 'existing' });
    expect(of(run([...base, roomB('hallway'), elsewhere]), 'M-089')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A }),
    ]);
    expect(of(run([...base, ret({ at: { x: 30, y: 30 } })]), 'M-089')).toEqual([]);
    // No return anywhere, or no door: not checked.
    expect(of(run(base), 'M-089')).toEqual([]);
    expect(of(run([...house('bedroom'), sup(), roomB('hallway'), elsewhere]), 'M-089')).toEqual([]);
    // The transfer sizing is named in the Check list's closing lines (CheckResultsPanel.test.tsx).
    const words = en as Record<string, unknown>;
    expect(words['office.check_panel.return_sizing']).toContain('1.5 times the supply duct area');
    expect(words['office.check_panel.return_sizing']).toContain('50 sq in. per 100 cfm');
  });

  it('M-100: at least 30 in. from the cooking surface to the wall cabinet over it (54 in. up): 29 15/16 in. fails', () => {
    const at = (code?: Values, o: UnitOpts = {}, upper = 'new') => of(run([...house('kitchen'), ...cabinets(upper), range(code, o)]), 'M-100');
    expect(at({ cooking_surface_height: 24 })).toEqual([]);
    expect(at({ cooking_surface_height: 24.0625 })[0]).toMatchObject({
      status: 'fail',
      objectId: RANGE_ID,
      values: { measured: 29.9375, required: 30 },
    });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.cookingHeight });
    // No cabinet over it, or an Existing range under an Existing cabinet: not checked.
    expect(at({ cooking_surface_height: 36 }, { at: { x: 90, y: 60 } })).toEqual([]);
    expect(at({ cooking_surface_height: 36 }, { status: 'existing' }, 'existing')).toEqual([]);
    expect(at({ cooking_surface_height: 36 }, { status: 'existing' }, 'new')[0]).toMatchObject({ status: 'fail' });
  });

  it('M-101: a range or cooktop is listed for household use', () => {
    const at = (code?: Values) => of(run([...house(), range(code, { at: IN_A })]), 'M-101');
    expect(at({ household_listed: true })).toEqual([]);
    expect(at({ household_listed: false })[0]).toMatchObject({ status: 'fail', objectId: RANGE_ID });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.householdListed });
  });

  it('M-106: no fuel-fired water heater in a closet; in a bedroom or bathroom only direct-vent; electric is not restricted', () => {
    const at = (type: string, code?: Values) => of(run([...house(), roomB(type), wh(code, { at: IN_B })]), 'M-106');
    expect(at('closet', { fuel: 'natural_gas' })[0]).toMatchObject({ status: 'fail', objectId: WH, values: { room: 'closet' } });
    expect(at('closet', { fuel: 'electric' })).toEqual([]);
    expect(at('bedroom', { fuel: 'propane', direct_vent: false })[0]).toMatchObject({ status: 'fail', values: { room: 'bedroom' } });
    expect(at('bath', { fuel: 'propane', direct_vent: true })).toEqual([]);
    expect(at('bath', { fuel: 'propane' })[0]).toMatchObject({ status: 'cannot_check', need: NEED.directVent });
    expect(at('laundry', { fuel: 'natural_gas' })).toEqual([]);
    expect(at('closet')[0]).toMatchObject({ status: 'cannot_check', need: NEED.fuel });
  });
});

describe('EZD-625 Reminders: each appears once when its trigger is in the model and not otherwise (AC-EZD-625-3)', () => {
  type Case = { ids: string[]; on: () => CheckResult[]; off: () => CheckResult[] };
  const DUCT_IDS = ['M-072', 'M-073', 'M-074', 'M-075', 'M-076', 'M-077', 'M-078', 'M-079'];
  // EZD-651 (Q-0789; AC-EZD-651-2): a New electric sauna heater in a Sauna room; a gas-fired one is G-082's.
  const saunaHeater = (fuel: string): ModelObject => {
    const o = rectObj(uid(398), 'hvac', 'sauna_heater', { width: 16, depth: 12 }) as Extract<ModelObject, { type: 'hvac' }>;
    return { ...o, data: { ...o.data, attributes: { ...o.data.attributes, fuel } } } as ModelObject;
  };
  // EZD-657: an appliance with a vent terminal on wall 1's outside face, and a fireplace with a masonry chimney.
  const withVent = (o: ModelObject) =>
    ({
      ...o,
      data: { ...o.data, attributes: { ...(o.data as { attributes: object }).attributes, ventTerminal: { point: { x: 30, y: -4.5 }, hostWallId: W1 } } },
    }) as ModelObject;
  const fireplace = () =>
    ({
      id: uid(711),
      type: 'fireplace',
      data: {
        geometry: { center: { x: 100, y: 100 }, axis: { x: 1, y: 0 } },
        status: 'existing',
        level: F1,
        attributes: { construction: 'masonry', fuel: 'wood', chimney: 'masonry' },
      },
    }) as unknown as ModelObject;
  const cases: Case[] = [
    {
      ids: ['M-102'],
      on: () => run([...house('sauna'), saunaHeater('electric')]),
      off: () => run([...house('sauna'), saunaHeater('natural_gas')]),
    },
    {
      ids: ['M-060'],
      on: () => run([...house(), hood({ hood_type: 'ducted' })]),
      off: () => run([...house(), hood({ hood_type: 'recirculating' })]),
    },
    {
      ids: ['M-063'],
      on: () => run([...house(), hood({ hood_cfm: 401 })]),
      off: () => run([...house(), hood({ hood_cfm: 400 })]),
    },
    {
      ids: ['M-069'],
      on: () => run([...house(), fan({ whole_house_ventilation: true })]),
      off: () => run([...house(), fan({ whole_house_ventilation: false })]),
    },
    {
      ids: DUCT_IDS,
      on: () => run([...house(), duct()]),
      off: () => run([...house(), duct({ status: 'existing' })]),
    },
    {
      ids: ['M-080'],
      on: () => run([...house(), duct({ code: { duct_location: 'attic' } })]),
      off: () => run([...house(), duct({ code: { duct_location: 'conditioned' } })]),
    },
    {
      ids: ['M-082'],
      on: () => run([...house(), duct({ code: { duct_location: 'garage' } })]),
      off: () => run([...house(), duct({ code: { duct_location: 'attic' } })]),
    },
    {
      ids: ['M-082'],
      on: () => run([...house(), roomB('garage'), duct({ points: [{ x: 250, y: 210 }, { x: 300, y: 210 }] })]),
      off: () => run([...house(), roomB('laundry'), duct({ points: [{ x: 250, y: 210 }, { x: 300, y: 210 }] })]),
    },
    {
      ids: ['M-087'],
      on: () => run([...house(), ret()]),
      off: () => run([...house(), ret({ status: 'existing' }), sup()]),
    },
    // EZD-657 (Q-0789): the oil and solid-fuel appliances and the boiler (the rules are oil-solid-fuel-rules.test.ts's).
    {
      ids: ['M-090', 'M-091', 'M-092', 'M-093', 'M-094', 'M-095', 'M-096'],
      on: () => run([...house(), hvac(uid(710), 'oil_furnace')]),
      off: () => run([...house(), hvac(uid(710), 'gas_furnace')]),
    },
    {
      ids: ['M-097'],
      on: () => run([...house(), withVent(hvac(uid(710), 'oil_furnace'))]),
      off: () => run([...house(), hvac(uid(710), 'oil_furnace')]),
    },
    {
      ids: ['M-099'],
      on: () => run([...house(), fireplace(), hvac(uid(710), 'oil_furnace')]),
      off: () => run([...house(), hvac(uid(710), 'oil_furnace')]),
    },
    {
      ids: ['M-104'],
      on: () => run([...house(), hvac(uid(710), 'boiler')]),
      off: () => run([...house(), hvac(uid(710), 'boiler', { status: 'existing' })]),
    },
    {
      // EZD-658: a New standby generator; an Existing one does not.
      ids: ['M-103'],
      on: () => run([...house(), hvac(uid(710), 'generator')]),
      off: () => run([...house(), hvac(uid(710), 'generator', { status: 'existing' })]),
    },
    {
      // EZD-667 (Q-0791): a New Over the range microwave; a New Countertop one does not.
      ids: ['M-064'],
      on: () => run([...house(), microwave('over_range')]),
      off: () => run([...house(), microwave('countertop')]),
    },
    {
      ids: ['M-105'],
      on: () => run([...house(), wh()]),
      off: () => run([...house(), wh(undefined, { status: 'existing' })]),
    },
    {
      ids: ['M-107'],
      on: () => run([...house(), wh({ equipment_location: 'attic' })]),
      off: () => run([...house(), wh({ equipment_location: 'garage' })]),
    },
  ];

  it.each(cases.map((c, i) => [`${i}: ${c.ids.join(', ')}`, c] as const))('%s', (_label, c) => {
    const on = c.on();
    const off = c.off();
    for (const id of c.ids) {
      const shown = of(on, id);
      expect(shown, id).toHaveLength(1);
      expect(shown[0], id).toMatchObject({ status: 'reminder' });
      expect(of(off, id), id).toEqual([]);
    }
  });

  it('every Reminder has a trigger case or is not checked', () => {
    const reminders = FBC_M2_RULES.filter((r) => r.type === 'reminder').map((r) => r.id);
    const covered = new Set([...cases.flatMap((c) => c.ids), ...NOT_CHECKED.ruleIds]);
    expect(reminders.filter((id) => !covered.has(id))).toEqual([]);
    expect(reminders).toHaveLength(34);
  });

  it('a Reminder with two trigger objects is shown once', () => {
    const results = run([...house(), duct(), { ...duct(), id: uid(399) } as ModelObject]);
    expect(of(results, 'M-072')).toHaveLength(1);
  });
});
