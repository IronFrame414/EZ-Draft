// EZD-624 slot · Code rules: Mechanical (1 of 2): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-624 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/fbc-mechanical-1';
import { slot } from './fbc-mechanical-1';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-624 rule set slot', () => {
  it('is EZD-624\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-624');
    expect(NOT_CHECKED.ticket).toBe('EZD-624');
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
// EZD-624 (AC-EZD-624-1 to -4; vault/build/assumptions/EZD-624.md; EZD-616 to EZD-629 Settled rows in
// vault/build/assumptions/EZD-616.md): Florida Residential mechanical catalog rules M-001 to M-057. Expected numbers come
// only from each rule's catalog check text (vault/spec/code-rules.json), its note where the check text has none, and the
// Settled rows: M-004 30 x 30 in.; M-005 3 in. at sides and back, 12 in. wider; M-006 24 in. and not narrower than the
// unit; M-007 20 x 30 in. and the appliance's size; M-008 20 ft; M-016 18 in.; M-050 the 4 in. duct (a 2x4's 3.5 in.
// stud fails, a 2x6's 5.5 in. passes, catalog note); M-053 35 ft less 5 ft per elbow (mitered 90 deg).
//
// The house: room A (0,0)-(120,120) with walls 1 to 4 drawn around it (wall 1 along y = 0, its body y -4.5 to 0); the
// other rooms have no walls unless a test draws one.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { chain, roomObj, uid, wallObj, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../../server/messages/catalogs/en';
import { notCheckedRuleIds } from '../not-checked';
import { appRuleRegistry } from '../registry';
import { FBC_M1_META, FBC_M1_NEED as NEED, FBC_M1_RULES } from './fbc-mechanical-1';

type CatalogRule = { id: string; code: string; type: string; trigger: string; section_now: string; section_next: string; url: string };
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^M-0([0-4]\d|5[0-7])$/.test(r.id));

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
const ROOM_C = uid(102);
const W1 = uid(1);
const AH = uid(300);
const CU_ID = uid(301);
const WH = uid(302);
const FAN = uid(303);
const DRYER = uid(304);
const HOOD = uid(305);
const HATCH = uid(501);
const DOOR = uid(502);
const CLOSET_WALL = uid(503);

const withCode = <T extends ModelObject>(o: T, code?: Values): T =>
  (code === undefined ? o : ({ ...o, data: { ...o.data, code } } as T));
const room = (id: string, ring: Point[], roomType: string, status = 'existing'): ModelObject => {
  const r = roomObj(id, ring, 'Room', F1);
  return { ...r, data: { ...r.data, status, attributes: { ...r.data.attributes, roomType } } } as ModelObject;
};
function house(o: { wall1Code?: Values; wall1Layers?: Values[]; aType?: string } = {}): ModelObject[] {
  const ws = chain(1, rect(120, 120)).map((w) => {
    if (w.id !== W1) return { ...w, data: { ...w.data, status: 'existing' } } as ModelObject;
    const attributes =
      o.wall1Layers === undefined
        ? w.data.attributes
        : { ...w.data.attributes, layers: o.wall1Layers, thickness: o.wall1Layers.reduce((s, l) => s + (l.thickness as number), 0) };
    return withCode({ ...w, data: { ...w.data, status: 'existing', attributes } } as ModelObject, o.wall1Code);
  });
  return [...ws, room(ROOM_A, rect(120, 120), o.aType ?? 'living')];
}

const IN_A: Point = { x: 60, y: 60 };
type UnitOpts = { status?: string; code?: Values; at?: Point; width?: number; depth?: number };
// Width along x; its back is +y, so it faces -y (the fixture/hvac axis rule).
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
const ah = (o: UnitOpts = {}) => hvac(AH, 'air_handler', o);
const dryer = (code?: Values, o: UnitOpts = {}) => fixture(DRYER, 'dryer', { ...o, code });
const hatch = (width: number, depth: number) =>
  ({
    id: HATCH,
    type: 'access',
    data: { geometry: { center: { x: 30, y: 90 }, axis: { x: 1, y: 0 } }, status: 'existing', level: F1, attributes: { kind: 'attic_hatch', width, depth } },
  }) as unknown as ModelObject;
const door = (hostWallId: string, center: Point, code?: Values, width = 32) =>
  withCode(
    {
      id: DOOR,
      type: 'opening',
      data: {
        geometry: { center, hostWallId, axis: null },
        status: 'existing',
        level: F1,
        attributes: {
          kind: 'door',
          width,
          height: 80,
          roughOpening: { width: width + 2, height: 82 },
          sillHeight: 0,
          swing: 'left',
          hand: 'left',
          impactRating: 'not_rated',
          shutterType: null,
          roughOpeningMode: 'auto',
        },
      },
    } as unknown as ModelObject,
    code,
  );
// A closet x 240 to 280 (40 wide), y 0 to 60, with its front wall along y = 0 (body y -4.5 to 0).
const closet = (status = 'new', withWall = true): ModelObject[] => [
  room(ROOM_C, rect(40, 60, 240, 0), 'closet', status),
  ...(withWall ? [{ ...wallObj(CLOSET_WALL, { x: 240, y: 0 }, { x: 280, y: 0 }), data: { ...wallObj(CLOSET_WALL, { x: 240, y: 0 }, { x: 280, y: 0 }).data, status: 'existing' } } as ModelObject] : []),
];
const IN_C: Point = { x: 260, y: 33 };
const garage = (type = 'garage'): ModelObject => room(ROOM_B, rect(120, 120, 240, 200), type);
const IN_B: Point = { x: 300, y: 260 };

const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };

describe('EZD-624 Mechanical (1 of 2): every catalog rule is registered (AC-EZD-624-4)', () => {
  it('the range is M-001 to M-057: 5 Automatic, 10 Needs data and 42 Reminders, every id registered', () => {
    expect(RANGE.map((r) => r.id)).toEqual(Array.from({ length: 57 }, (_, i) => `M-${String(i + 1).padStart(3, '0')}`));
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([5, 10, 42]);
    const app = appRuleRegistry();
    const eighth = new Set(app.ruleIds(FBC8));
    const ninth = new Set(app.ruleIds(FBC9));
    expect(RANGE.map((r) => r.id).filter((id) => !ninth.has(id))).toEqual([]);
    // M-042 is "(none in 8th Edition)" (EZD-616 Settled "Edition sentinels").
    expect(RANGE.map((r) => r.id).filter((id) => !eighth.has(id))).toEqual(['M-042']);
  });

  it('a test fails when a catalog id in the range has no registered rule', () => {
    const missingFrom = (ids: readonly string[]) => RANGE.map((r) => r.id).filter((id) => !ids.includes(id));
    const without = createRuleRegistry(sets.map((s) => ({ ...s, rules: s.rules.filter((r) => r.id !== 'M-053') })));
    expect(missingFrom(without.ruleIds(FBC9))).toEqual(['M-053']);
    expect(missingFrom(registry.ruleIds(FBC9))).toEqual([]);
  });

  it('each rule copies its catalog code, type, trigger, sections for both editions and url', () => {
    expect(Object.keys(FBC_M1_META)).toEqual(RANGE.map((r) => r.id));
    const byId = new Map(FBC_M1_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const rule = byId.get(c.id);
      expect(rule?.code, c.id).toBe(c.code);
      expect(rule?.type, c.id).toBe(TYPE[c.type]);
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.url, c.id).toBe(c.url);
      const sections = c.id === 'M-042' ? { [FBC9]: c.section_next } : { [FBC8]: c.section_now, [FBC9]: c.section_next };
      expect(rule?.sections, c.id).toEqual(sections);
    }
    expect(RANGE.find((r) => r.id === 'M-042')?.section_now).toBe('(none in 8th Edition)');
    // M-031 to M-041 are renumbered in the 9th Edition.
    expect(byId.get('M-031')?.sections).toEqual({ [FBC8]: 'M1411.3', [FBC9]: 'M1411.9' });
  });

  it('every rule starts not yet verified', () => {
    expect(of(run([...house(), hvac(CU_ID, 'condenser')]), 'M-040')[0]?.unverified).toBe(true);
  });

  it('the not-checked ids are the rules whose object is not in the model, listed in the closing line and never shown', () => {
    // EZD-657 (Q-0789): M-025, M-029, M-030 and M-043 run on the oil and solid-fuel kinds and leave the list.
    expect([...NOT_CHECKED.ruleIds]).toEqual(['M-010', 'M-026', 'M-027', 'M-028', 'M-033', 'M-037', 'M-039', 'M-052']);
    for (const edition of [FBC8, FBC9]) {
      const listed = new Set(notCheckedRuleIds(edition));
      for (const id of NOT_CHECKED.ruleIds) expect(listed.has(id), id).toBe(true);
    }
    const results = run([
      ...house(),
      ah({ code: { equipment_location: 'attic' } }),
      hvac(CU_ID, 'condenser', { at: { x: 30, y: 30 } }),
      fixture(WH, 'water_heater', { at: { x: 90, y: 90 } }),
      dryer({ dryer_type: 'vented', exhaust_duct_length: 40, exhaust_elbows: 2 }, { at: { x: 30, y: 90 } }),
    ]);
    for (const id of NOT_CHECKED.ruleIds) expect(of(results, id), id).toEqual([]);
  });

  it('every value a rule names is a field the inspector or project settings show by those words', () => {
    const words = en as Record<string, unknown>;
    const project: Record<string, string> = { floodZone: 'flood_zone', designFloodElevation: 'design_flood_elevation' };
    const object: Record<string, string> = {
      equipmentElevation: 'equipment_elevation',
      equipmentLocation: 'equipment_location',
      distanceToAccess: 'distance_to_access',
      ignitionHeight: 'ignition_height',
      impactProtection: 'impact_protection',
      termination: 'exhaust_termination',
      dryerType: 'dryer_type',
      ductInWall: 'dryer_duct_in_wall',
      ductLength: 'exhaust_duct_length',
      elbows: 'exhaust_elbows',
      clearWidth: 'clear_width',
    };
    expect(Object.keys(NEED).sort()).toEqual([...Object.keys(project), ...Object.keys(object)].sort());
    for (const [k, f] of Object.entries(object))
      expect(words[`office.code_object.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
    for (const [k, f] of Object.entries(project))
      expect(words[`office.code_project.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
  });
});

describe('EZD-624 Automatic and Needs data rules: a failing and a passing fixture (AC-EZD-624-1); a value not set gives cannot-check naming it (AC-EZD-624-2)', () => {
  it('M-001: in a flood zone, New equipment below the design flood elevation fails; at it passes; zone X passes', () => {
    const flood = { flood_zone: 'ae', design_flood_elevation: 9 };
    const at = (code: Values | undefined, project: Values) => of(run([...house(), ah({ code })], project), 'M-001');
    expect(at({ equipment_elevation: 8.5 }, flood)[0]).toMatchObject({
      status: 'fail',
      objectId: AH,
      values: { elevationFt: 8.5, requiredFt: 9 },
    });
    expect(at({ equipment_elevation: 9 }, flood)).toEqual([]);
    expect(at({ equipment_elevation: 1 }, { flood_zone: 'x' })).toEqual([]);
    expect(at({ equipment_elevation: 9 }, {})[0]).toMatchObject({ status: 'cannot_check', need: NEED.floodZone, objectId: ROOM_A });
    expect(at({ equipment_elevation: 9 }, { flood_zone: 'ae' })[0]).toMatchObject({ need: NEED.designFloodElevation, objectId: ROOM_A });
    expect(at(undefined, flood)[0]).toMatchObject({ status: 'cannot_check', need: NEED.equipmentElevation, objectId: AH });
  });

  it('M-004: a New air handler whose 30 x 30 in. front space crosses a wall fails; one with it clear passes', () => {
    // At (60, 30), 20 deep: its front face is y = 20 and the space runs to y = -10, across wall 1.
    expect(of(run([...house(), ah({ at: { x: 60, y: 30 } })]), 'M-004')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: AH, values: { blockedBy: 1 } }),
    ]);
    expect(of(run([...house(), ah()]), 'M-004')).toEqual([]);
    // A washer in front of a New water heater blocks it too.
    const wh = fixture(WH, 'water_heater');
    expect(of(run([...house(), wh, fixture(uid(700), 'washer', { at: { x: 60, y: 30 } })]), 'M-004')[0]).toMatchObject({
      status: 'fail',
      objectId: WH,
    });
  });

  it('M-004: the space may slide along the front: a unit 2 in. off a side wall passes; a wall straight across still fails', () => {
    // 20 wide at x = 14 (x 4 to 24), wall 4 along x = 0: the space x 4 to 34 is clear of it.
    expect(of(run([...house(), ah({ at: { x: 14, y: 60 } })]), 'M-004')).toEqual([]);
    // A wall across the whole front (along y = 40 from x 0 to 120, body y 35.5 to 40): blocked wherever the space slides.
    const across = { ...wallObj(uid(41), { x: 0, y: 40 }, { x: 120, y: 40 }), data: { ...wallObj(uid(41), { x: 0, y: 40 }, { x: 120, y: 40 }).data, status: 'existing' } } as ModelObject;
    expect(of(run([...house(), across, ah()]), 'M-004')[0]).toMatchObject({ status: 'fail', objectId: AH });
  });

  it('M-004: in a New closet the space is 30 in. deep and as wide as the unit: a 24 in. unit behind a 28 in. door passes; facing a blank wall fails', () => {
    const unit = ah({ at: IN_C, width: 24, depth: 24 });
    const plan = [...house(), ...closet(), door(CLOSET_WALL, { x: 260, y: -2 }, { clear_width: 28 }, 28), unit];
    expect(of(run(plan), 'M-004')).toEqual([]);
    expect(of(run(plan), 'M-006')).toEqual([]);
    // No door: the closet's front wall (y -4.5 to 0) lies within 30 in. of the unit's front face (y = 21).
    expect(of(run([...house(), ...closet(), unit]), 'M-004')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: AH }),
    ]);
    // A washer in front of it inside the closet blocks it too.
    expect(of(run([...plan, fixture(uid(700), 'washer', { at: { x: 260, y: 10 } })]), 'M-004')[0]).toMatchObject({ status: 'fail' });
    // An Existing closet (a replacement in its compartment) is not flagged.
    expect(of(run([...house(), ...closet('existing'), unit]), 'M-004')).toEqual([]);
  });

  it('M-005: an air handler in a New closet needs 3 in. at the sides and back and a closet 12 in. wider than it', () => {
    const at = (o: UnitOpts) => of(run([...house(), ...closet('new', false), ah({ at: IN_C, ...o })]), 'M-005');
    // 24 wide in the 40 in. closet: 8 in. a side, back 60 - 45 = 15 in., 40 >= 36.
    expect(at({ width: 24, depth: 24 })).toEqual([]);
    // 36 wide: 2 in. a side.
    expect(at({ width: 36 })[0]).toMatchObject({ status: 'fail', values: { measure: 'side', measured: 2, required: 3 } });
    // At y = 49, 24 deep: its back is y = 61, past the closet's y = 60.
    expect(at({ at: { x: 260, y: 47 }, depth: 24 })[0]).toMatchObject({ values: { measure: 'back', measured: 1, required: 3 } });
    // 30 wide: 5 in. a side, but 40 < 42.
    expect(at({ width: 30 })[0]).toMatchObject({ values: { measure: 'width', measured: 40, required: 42 } });
    // An Existing closet (a replacement in its compartment) is not flagged.
    expect(of(run([...house(), ...closet('existing', false), ah({ at: IN_C, width: 36 })]), 'M-005')).toEqual([]);
  });

  it('M-006: the closet door\'s clear width at least 24 in. and not narrower than the unit; not set names it on the door', () => {
    const at = (code: Values | undefined, o: UnitOpts = {}, status = 'new') =>
      of(run([...house(), ...closet(status), door(CLOSET_WALL, { x: 260, y: -2 }, code), ah({ at: IN_C, ...o })]), 'M-006');
    expect(at({ clear_width: 24 })).toEqual([]);
    expect(at({ clear_width: 22 })[0]).toMatchObject({ status: 'fail', objectId: AH, values: { measured: 22, required: 24 } });
    expect(at({ clear_width: 28 }, { width: 30 })[0]).toMatchObject({ values: { measured: 28, required: 30 } });
    expect(at(undefined)).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.clearWidth, objectId: DOOR })]);
    expect(at({ clear_width: 22 }, {}, 'existing')).toEqual([]);
    // A closet with no door drawn is open to the room beside it (assumptions EZD-624).
    expect(of(run([...house(), ...closet('new', false), ah({ at: IN_C })]), 'M-006')).toEqual([]);
  });

  it('M-007: an attic appliance needs a hatch at least 20 x 30 in. and not smaller than the appliance', () => {
    const attic = { equipment_location: 'attic', distance_to_access: 10 };
    const at = (h: ModelObject[], o: UnitOpts = {}) => of(run([...house(), ...h, ah({ code: attic, ...o })]), 'M-007');
    expect(at([hatch(20, 30)])).toEqual([]);
    expect(at([hatch(30, 20)])).toEqual([]);
    expect(at([hatch(19, 30)])[0]).toMatchObject({ status: 'fail', objectId: AH, values: { measure: 'short_side', measured: 19, required: 20 } });
    expect(at([hatch(20, 29)])[0]).toMatchObject({ values: { measure: 'long_side', measured: 29, required: 30 } });
    // A 24 x 24 unit does not pass a 22 x 30 hatch.
    expect(at([hatch(22, 30)], { width: 24, depth: 24 })[0]).toMatchObject({ values: { measured: 22, required: 24 } });
    // No hatch drawn: no access opening is shown, so it fails.
    expect(at([])[0]).toMatchObject({ status: 'fail', objectId: AH, values: { measure: 'no_hatch' } });
    // Runs only when the appliance is in the attic.
    expect(of(run([...house(), ah({ code: { equipment_location: 'closet' } })]), 'M-007')).toEqual([]);
    expect(of(run([...house(), ah()]), 'M-007')).toEqual([]);
  });

  it('M-008: an attic appliance\'s passage from the opening at most 20 ft', () => {
    const at = (code?: Values) => of(run([...house(), hatch(22, 30), ah({ code })]), 'M-008');
    expect(at({ equipment_location: 'attic', distance_to_access: 20 })).toEqual([]);
    expect(at({ equipment_location: 'attic', distance_to_access: 21 })[0]).toMatchObject({
      status: 'fail',
      values: { lengthFt: 21, maxFt: 20 },
    });
    expect(at({ equipment_location: 'conditioned' })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.equipmentLocation });
    expect(at({ equipment_location: 'attic' })[0]).toMatchObject({ need: NEED.distanceToAccess });
  });

  it('M-009: an attic appliance warns for its light, switch and receptacle; elsewhere it passes', () => {
    const at = (code?: Values) => of(run([...house(), ah({ code })]), 'M-009');
    expect(at({ equipment_location: 'attic' })[0]).toMatchObject({ status: 'fail', objectId: AH });
    expect(at({ equipment_location: 'garage' })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.equipmentLocation });
  });

  it('M-016: a water heater, dryer or air handler in a garage: ignition source at least 18 in. up unless FVIR', () => {
    const at = (code?: Values) => of(run([...house(), garage(), fixture(WH, 'water_heater', { at: IN_B, code })]), 'M-016');
    expect(at({ ignition_height: 18 })).toEqual([]);
    expect(at({ ignition_height: 17 })[0]).toMatchObject({ status: 'fail', values: { measured: 17, required: 18 } });
    expect(at({ fvir: true })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.ignitionHeight });
    // Not in a garage: not checked; an air handler whose location is set to garage counts.
    expect(of(run([...house(), garage('other'), fixture(WH, 'water_heater', { at: IN_B })]), 'M-016')).toEqual([]);
    expect(of(run([...house(), ah({ code: { equipment_location: 'garage', ignition_height: 6 } })]), 'M-016')[0]).toMatchObject({
      status: 'fail',
    });
  });

  it('M-016: a Laundry room that opens to the garage by a door counts as garage', () => {
    // Garage x 240 to 360; laundry x 364.5 to 420; the wall between along x = 360 (body x 360 to 364.5), a door in it.
    const wall = { ...wallObj(uid(40), { x: 360, y: 200 }, { x: 360, y: 320 }), data: { ...wallObj(uid(40), { x: 360, y: 200 }, { x: 360, y: 320 }).data, status: 'existing' } } as ModelObject;
    const laundry = room(ROOM_C, rect(55.5, 120, 364.5, 200), 'laundry');
    const wh = fixture(WH, 'water_heater', { at: { x: 390, y: 260 }, code: { ignition_height: 10 } });
    const withDoor = [...house(), garage(), laundry, wall, door(uid(40), { x: 362, y: 260 }), wh];
    expect(of(run(withDoor), 'M-016')[0]).toMatchObject({ status: 'fail', objectId: WH });
    expect(of(run(withDoor.filter((o) => o.id !== DOOR)), 'M-016')).toEqual([]);
  });

  it('M-017: an appliance in a garage is protected from vehicles', () => {
    const at = (code?: Values) => of(run([...house(), garage(), dryer(code, { at: IN_B })]), 'M-017');
    expect(at({ impact_protection: true })).toEqual([]);
    expect(at({ impact_protection: false })[0]).toMatchObject({ status: 'fail', objectId: DRYER });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.impactProtection });
    expect(of(run([...house(), dryer()]), 'M-017')).toEqual([]);
    // EZD-651 (Q-0789): widened to an appliance in a Carport room.
    const carport = (code?: Values) => of(run([...house(), garage('carport'), dryer(code, { at: IN_B })]), 'M-017');
    expect(carport({ impact_protection: false })[0]).toMatchObject({ status: 'fail', objectId: DRYER });
    expect(carport({ impact_protection: true })).toEqual([]);
    expect(carport()[0]).toMatchObject({ status: 'cannot_check', need: NEED.impactProtection });
  });

  it('M-044: a New exhaust fan, hood or vented dryer discharges outdoors; a soffit fails', () => {
    const fan = (code?: Values) => of(run([...house(), hvac(FAN, 'exhaust_fan', { code })]), 'M-044');
    expect(fan({ exhaust_termination: 'roof_cap' })).toEqual([]);
    expect(fan({ exhaust_termination: 'soffit' })[0]).toMatchObject({ status: 'fail', values: { termination: 'soffit' } });
    expect(fan()[0]).toMatchObject({ status: 'cannot_check', need: NEED.termination });
    expect(of(run([...house(), fixture(HOOD, 'hood', { code: { hood_type: 'recirculating' } })]), 'M-044')).toEqual([]);
    expect(of(run([...house(), fixture(HOOD, 'hood', { code: { exhaust_termination: 'none' } })]), 'M-044')[0]).toMatchObject({
      status: 'fail',
    });
    expect(of(run([...house(), dryer({ dryer_type: 'condensing' })]), 'M-044')).toEqual([]);
  });

  it('M-045: a dryer\'s exhaust is its own to the outdoors: condensing passes, vented with no termination fails', () => {
    const at = (code?: Values) => of(run([...house(), dryer(code)]), 'M-045');
    expect(at({ dryer_type: 'condensing' })).toEqual([]);
    expect(at({ dryer_type: 'vented', exhaust_termination: 'wall_cap' })).toEqual([]);
    expect(at({ dryer_type: 'vented', exhaust_termination: 'none' })[0]).toMatchObject({ status: 'fail' });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.dryerType });
  });

  it('M-046: a vented dryer terminates on a wall or roof, not in a soffit', () => {
    const at = (code?: Values) => of(run([...house(), dryer(code)]), 'M-046');
    expect(at({ exhaust_termination: 'wall_cap' })).toEqual([]);
    expect(at({ exhaust_termination: 'soffit' })[0]).toMatchObject({ status: 'fail', values: { termination: 'soffit' } });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.termination });
    expect(at({ dryer_type: 'condensing' })).toEqual([]);
  });

  it('M-050: the wall the dryer duct rises in holds a 4 in. duct: a 2x4 (3.5 in.) fails, a 2x6 (5.5 in.) passes', () => {
    const d = dryer({ dryer_type: 'vented' }, { at: { x: 60, y: 15 } });
    const at = (o: Parameters<typeof house>[0]) => of(run([...house(o), d]), 'M-050');
    expect(at({ wall1Code: { dryer_duct_in_wall: true } })[0]).toMatchObject({
      status: 'fail',
      objectId: DRYER,
      values: { measured: 3.5, required: 4 },
    });
    const twoBySix = [
      { material: 'drywall', thickness: 0.5 },
      { material: 'stud', thickness: 5.5 },
      { material: 'drywall', thickness: 0.5 },
    ];
    expect(at({ wall1Code: { dryer_duct_in_wall: true }, wall1Layers: twoBySix })).toEqual([]);
    expect(at({ wall1Code: { dryer_duct_in_wall: false } })).toEqual([]);
    // No wall marked: the wall nearest the dryer (wall 1) is asked.
    expect(at({})).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.ductInWall, objectId: W1 })]);
  });

  it('M-053: the dryer duct\'s length plus 5 ft per elbow at most 35 ft', () => {
    const at = (code?: Values) => of(run([...house(), dryer(code)]), 'M-053');
    expect(at({ exhaust_duct_length: 25, exhaust_elbows: 2 })).toEqual([]);
    expect(at({ exhaust_duct_length: 26, exhaust_elbows: 2 })[0]).toMatchObject({
      status: 'fail',
      values: { lengthFt: 36, maxFt: 35 },
    });
    expect(at({ exhaust_elbows: 2 })[0]).toMatchObject({ status: 'cannot_check', need: NEED.ductLength });
    expect(at({ exhaust_duct_length: 25 })[0]).toMatchObject({ need: NEED.elbows });
  });

  it('M-056: a New dryer has an exhaust duct: condensing passes, a vented one with termination "none" fails', () => {
    const at = (code?: Values) => of(run([...house(), dryer(code)]), 'M-056');
    expect(at({ dryer_type: 'condensing' })).toEqual([]);
    expect(at({ dryer_type: 'vented', exhaust_termination: 'roof_cap' })).toEqual([]);
    expect(at({ dryer_type: 'vented', exhaust_termination: 'none' })[0]).toMatchObject({ status: 'fail', objectId: DRYER });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.dryerType });
    expect(at({ dryer_type: 'vented' })[0]).toMatchObject({ need: NEED.termination });
  });
});

describe('EZD-624 Reminders: each appears once when its trigger is in the model and not otherwise (AC-EZD-624-3)', () => {
  type Case = { ids: string[]; on: () => CheckResult[]; off: () => CheckResult[] };
  const gasPoint = (serves: string) =>
    ({
      id: uid(800),
      type: 'utility_point',
      data: { geometry: { point: { x: 10, y: 10 } }, status: 'existing', level: F1, attributes: { kind: 'gas', servesObjectId: serves } },
    }) as unknown as ModelObject;
  const cases: Case[] = [
    {
      ids: ['M-002', 'M-012', 'M-013', 'M-014'],
      on: () => run([...house(), fixture(WH, 'water_heater')]),
      off: () => run([...house(), fixture(WH, 'water_heater', { status: 'existing' }), fixture(uid(701), 'toilet')]),
    },
    {
      ids: ['M-003'],
      on: () => run([...house(), fixture(uid(702), 'range'), gasPoint(uid(702))]),
      off: () => run([...house(), fixture(uid(702), 'range')]),
    },
    {
      ids: ['M-011', 'M-022', 'M-024', 'M-038', 'M-040', 'M-041', 'M-042'],
      on: () => run([...house(), hvac(CU_ID, 'condenser')]),
      off: () => run([...house(), hvac(CU_ID, 'condenser', { status: 'existing' }), hvac(FAN, 'exhaust_fan')]),
    },
    {
      ids: ['M-015', 'M-018'],
      on: () => run([...house(), fixture(WH, 'water_heater')]),
      off: () => run([...house(), dryer()]),
    },
    {
      ids: ['M-019'],
      on: () => run([...house(), hvac(FAN, 'exhaust_fan')]),
      off: () => run([...house(), fixture(WH, 'water_heater')]),
    },
    {
      ids: ['M-020', 'M-022', 'M-031', 'M-034', 'M-035'],
      on: () => run([...house(), ah()]),
      off: () => run([...house(), ah({ status: 'existing' }), fixture(WH, 'water_heater')]),
    },
    {
      ids: ['M-021', 'M-032', 'M-036'],
      on: () => run([...house(), ah({ code: { equipment_location: 'attic' } })]),
      off: () => run([...house(), ah({ code: { equipment_location: 'conditioned' } })]),
    },
    {
      ids: ['M-023'],
      on: () => run([...house(), ah()]),
      off: () => run([...house(), fixture(WH, 'water_heater')]),
    },
    {
      ids: ['M-023'],
      on: () => run([...house(), fixture(WH, 'water_heater')], { adds_conditioned_space: true }),
      off: () => run([...house(), fixture(WH, 'water_heater')], { adds_conditioned_space: false }),
    },
    {
      ids: ['M-024'],
      on: () => run([...house(), fixture(WH, 'water_heater', { code: { equipment_location: 'outdoors' } })]),
      off: () => run([...house(), fixture(WH, 'water_heater', { code: { equipment_location: 'garage' } })]),
    },
    {
      ids: ['M-032', 'M-036'],
      on: () => run([...house(), ...closet('existing', false), ah({ at: IN_C })]),
      off: () => run([...house(), ah()]),
    },
    {
      ids: ['M-036'],
      on: () => run([...house(), fixture(WH, 'water_heater', { code: { drain_pan: true } })]),
      off: () => run([...house(), fixture(WH, 'water_heater', { code: { drain_pan: false } })]),
    },
    {
      ids: ['M-047', 'M-048', 'M-049', 'M-051'],
      on: () => run([...house(), dryer({ dryer_type: 'vented' })]),
      off: () => run([...house(), dryer({ dryer_type: 'condensing' })]),
    },
    {
      ids: ['M-054', 'M-055'],
      on: () => run([...house(), dryer({ exhaust_duct_length: 26, exhaust_elbows: 2 })]),
      off: () => run([...house(), dryer({ exhaust_duct_length: 25, exhaust_elbows: 2 })]),
    },
    // EZD-657 (Q-0789): the oil furnace, oil wall furnace, wood or pellet stove and fireplace stove.
    {
      ids: ['M-025'],
      on: () => run([...house(), hvac(uid(710), 'oil_furnace')]),
      off: () => run([...house(), hvac(uid(710), 'gas_furnace')]),
    },
    {
      ids: ['M-029'],
      on: () => run([...house(), hvac(uid(710), 'oil_wall_furnace')]),
      off: () => run([...house(), hvac(uid(710), 'oil_wall_furnace', { status: 'existing' })]),
    },
    {
      ids: ['M-030'],
      on: () => run([...house(), hvac(uid(710), 'solid_fuel_stove')]),
      off: () => run([...house(), hvac(uid(710), 'fireplace_stove')]),
    },
    {
      ids: ['M-043'],
      on: () => run([...house(), hvac(uid(710), 'fireplace_stove')]),
      off: () => run([...house(), hvac(uid(710), 'solid_fuel_stove')]),
    },
    {
      ids: ['M-057'],
      on: () => run(house({ wall1Code: { dryer_duct_in_wall: true } })),
      off: () => run(house({ wall1Code: { dryer_duct_in_wall: false } })),
    },
  ];

  it.each(cases.map((c) => [c.ids.join(', '), c] as const))('%s', (_label, c) => {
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
    const reminders = FBC_M1_RULES.filter((r) => r.type === 'reminder').map((r) => r.id);
    const covered = new Set([...cases.flatMap((c) => c.ids), ...NOT_CHECKED.ruleIds]);
    expect(reminders.filter((id) => !covered.has(id))).toEqual([]);
    expect(reminders).toHaveLength(42);
  });

  it('M-042 is shown only for a 9th Edition permit', () => {
    expect(of(run([...house(), hvac(CU_ID, 'condenser')], {}, FBC8), 'M-042')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// EZD-656 (Q-0789; phase-57 EZD-656 "Widens to gas furnaces: ... M-004, M-005"): the same numbers as the air handler's
// (M-004 30 x 30 in.; M-005 3 in. at the sides and back and the closet 12 in. wider), on a New gas furnace.
describe('EZD-656 M-004 and M-005 on a New gas furnace', () => {
  const FURN = uid(656);
  const furnace = (o: UnitOpts = {}, kind = 'gas_furnace') => hvac(FURN, kind, o);

  it('M-004: a gas furnace whose front space crosses a wall fails; one with it clear passes; an oil furnace is not this ticket\'s', () => {
    expect(of(run([...house(), furnace({ at: { x: 60, y: 30 } })]), 'M-004')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: FURN, values: { blockedBy: 1 } }),
    ]);
    expect(of(run([...house(), furnace()]), 'M-004')).toEqual([]);
    expect(of(run([...house(), furnace({ at: { x: 60, y: 30 } }, 'oil_furnace')]), 'M-004')).toEqual([]);
    expect(of(run([...house(), furnace({ at: { x: 60, y: 30 }, status: 'existing' })]), 'M-004')).toEqual([]);
  });

  it('M-005: a gas furnace in a New closet needs 3 in. at the sides and a closet 12 in. wider than it', () => {
    const at = (o: UnitOpts) => of(run([...house(), ...closet('new', false), furnace({ at: IN_C, ...o })]), 'M-005');
    // 24 wide in the 40 in. closet: 8 in. a side; 36 wide: 2 in. a side; 30 wide: 40 < 42.
    expect(at({ width: 24, depth: 24 })).toEqual([]);
    expect(at({ width: 36 })[0]).toMatchObject({ status: 'fail', objectId: FURN, values: { measure: 'side', measured: 2, required: 3 } });
    expect(at({ width: 30 })[0]).toMatchObject({ values: { measure: 'width', measured: 40, required: 42 } });
  });
});
