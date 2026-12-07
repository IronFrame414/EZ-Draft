// EZD-626 slot · Code rules: Fuel gas (1 of 1): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-626 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/fbc-fuel-gas';
import { slot } from './fbc-fuel-gas';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-626 rule set slot', () => {
  it('is EZD-626\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-626');
    expect(NOT_CHECKED.ticket).toBe('EZD-626');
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
// EZD-626 (AC-EZD-626-1 to -4; vault/build/assumptions/EZD-626.md; EZD-616 to EZD-629 Settled rows in
// vault/build/assumptions/EZD-616.md): Florida Residential fuel gas catalog rules G-001 to G-094. Expected numbers come
// only from each rule's catalog check text (vault/spec/code-rules.json) and the Settled rows: G-009 100 sq in.; G-013
// 50 cu ft per 1,000 Btu/h; G-014 1 sq in. per 1,000 Btu/h, not less than 100 sq in.; G-015 1 sq in. per 4,000 Btu/h
// (vertical) or 2,000 (horizontal); G-016 1 sq in. per 3,000 Btu/h; G-021 18 in.; G-022 6 ft (72 in.); G-049 and G-054
// 6 ft (72 in.); G-078 100 sq in.; G-081 35 ft less 5 ft per elbow (M-053's table); G-090 30 in., 24 in. protected (an
// upper box hangs 34.5 + 1.5 + 18 = 54 in. up over a base row, board S04).
//
// The house: room A (0,0)-(120,120) with walls 1 to 4 drawn around it, 96 in. high (wall 1 along y = 0, its body
// y -4.5 to 0; wall 2 along x = 120, its body x 120 to 124.5); room A is 100 sq ft, so 800 cu ft. Room B
// (240,200)-(360,320) has no walls; room C (124.5,0)-(184.5,60) stands against wall 2.
import { createRuleRegistry, doorSymbol, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chain, roomObj, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../../server/messages/catalogs/en';
import { notCheckedRuleIds } from '../not-checked';
import { appRuleRegistry } from '../registry';
import { FBC_G_META, FBC_G_NEED as NEED, FBC_G_RULES } from './fbc-fuel-gas';

type CatalogRule = { id: string; code: string; type: string; trigger: string; section_now: string; section_next: string; url: string };
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^G-0\d\d$/.test(r.id));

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
const W2 = uid(2);
const WH = uid(300);
const DRYER = uid(301);
const RANGE_ID = uid(302);
const FAN = uid(303);
const PT = uid(304);
const DOOR = uid(305);

const withCode = <T extends ModelObject>(o: T, code?: Values): T =>
  (code === undefined ? o : ({ ...o, data: { ...o.data, code } } as T));
const room = (id: string, ring: Point[], roomType: string | null, status = 'existing'): ModelObject => {
  const r = roomObj(id, ring, 'Room', F1);
  return { ...r, data: { ...r.data, status, attributes: { ...r.data.attributes, roomType } } } as ModelObject;
};
const walls = (code: Record<string, Values> = {}): ModelObject[] =>
  chain(1, rect(120, 120)).map((w) =>
    withCode(
      { ...w, data: { ...w.data, status: 'existing', attributes: { ...w.data.attributes, height: 96 } } } as ModelObject,
      code[w.id],
    ),
  );
const house = (aType = 'living', wallCode: Record<string, Values> = {}): ModelObject[] => [
  ...walls(wallCode),
  room(ROOM_A, rect(120, 120), aType),
];
const roomB = (type: string | null, status = 'existing') => room(ROOM_B, rect(120, 120, 240, 200), type, status);
const IN_A: Point = { x: 60, y: 60 };
const IN_B: Point = { x: 300, y: 260 };
const OUTSIDE: Point = { x: 600, y: -300 };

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
const GAS = { fuel: 'natural_gas' };
const fixture = (id: string, kind: string, code: Values | undefined, o: UnitOpts = {}) =>
  rectObj(id, 'fixture', kind, { ...o, code });
// A 20 x 20 in. water heater and dryer, gas-fired by their Fuel unless the code says otherwise.
const wh = (code?: Values, o: UnitOpts = {}) => fixture(WH, 'water_heater', { ...GAS, ...code }, o);
const dryer = (code?: Values, o: UnitOpts = {}) => fixture(DRYER, 'dryer', { ...GAS, ...code }, o);
const fan = (o: UnitOpts = {}) => rectObj(FAN, 'hvac', 'exhaust_fan', o);
const point = (at: Point, servesObjectId: string | null, status = 'new') =>
  ({
    id: PT,
    type: 'utility_point',
    data: { geometry: { point: at }, status, level: F1, attributes: { kind: 'gas', volts: null, amps: null, servesObjectId } },
  }) as unknown as ModelObject;
const door = (hostWallId: string, center: Point, code?: Values) =>
  withCode(
    {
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
    } as unknown as ModelObject,
    code,
  );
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
const cabinets = (): ModelObject[] => [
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
  cabinetBox(62, 'wall', 30, 12, 30),
];
// A 30 x 26 range at (15, 13): under the W30.
const range = (code?: Values, o: UnitOpts = {}) =>
  fixture(RANGE_ID, 'range', { ...GAS, ...code }, { at: { x: 15, y: 13 }, width: 30, depth: 26, ...o });

// EZD-654: a New masonry fireplace of the given fuel.
const fireplace = (fuel: string): ModelObject =>
  ({
    id: uid(654),
    type: 'fireplace',
    data: {
      geometry: { center: { x: 60, y: 28 }, axis: { x: -1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: {
        construction: 'masonry',
        fuel,
        openingWidth: 36,
        openingHeight: 24,
        hearthFront: 20,
        hearthSides: 12,
        chimney: 'masonry',
        surround: 'other',
        glassDoors: false,
        exteriorAir: false,
        fireboxDepth: null,
        rumford: null,
        hearthThickness: null,
        extensionThickness: null,
        fireboxFloorAbove: null,
        mantelHeight: null,
        mantelProjection: null,
        nearestTrim: null,
        manufacturerModel: null,
      },
    },
  }) as ModelObject;

const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
// EZD-654 (Q-0789): G-050, G-059, G-070, G-071 and G-072 run on a New gas log or vented gas fireplace and leave the list.
// EZD-651 (Q-0789): G-082 runs on a New gas-fired sauna heater and leaves the list.
// EZD-656 (Q-0789): G-004, G-007, G-026, G-067, G-073, G-083 to G-087 and G-093 run on the gas furnaces and heaters and
// leave the list.
// EZD-658 (Q-0789): G-002, G-010 and G-023 run on a New gas outdoor standby generator and leave the list.
// EZD-662 (Q-0789): G-052 runs on a New gas pressure regulator (../valve-rules.test.ts) and leaves the list.
const NOT_CHECKED_IDS = [
  'G-017', 'G-019', 'G-031', 'G-032', 'G-039', 'G-040', 'G-042',
  'G-051', 'G-056', 'G-063', 'G-066', 'G-068', 'G-092', 'G-094',
];

describe('EZD-626 Fuel gas: every catalog rule is registered (AC-EZD-626-4)', () => {
  it('the range is G-001 to G-094: 7 Automatic, 19 Needs data and 68 Reminders, every id registered in both editions', () => {
    expect(RANGE.map((r) => r.id)).toEqual(Array.from({ length: 94 }, (_, i) => `G-${String(i + 1).padStart(3, '0')}`));
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([7, 19, 68]);
    const app = appRuleRegistry();
    for (const edition of [FBC8, FBC9]) {
      const ids = new Set(app.ruleIds(edition));
      expect(RANGE.map((r) => r.id).filter((id) => !ids.has(id)), edition).toEqual([]);
    }
  });

  it('a test fails when a catalog id in the range has no registered rule', () => {
    const missingFrom = (ids: readonly string[]) => RANGE.map((r) => r.id).filter((id) => !ids.includes(id));
    const without = createRuleRegistry(sets.map((s) => ({ ...s, rules: s.rules.filter((r) => r.id !== 'G-049') })));
    expect(missingFrom(without.ruleIds(FBC9))).toEqual(['G-049']);
    expect(missingFrom(registry.ruleIds(FBC9))).toEqual([]);
    expect(missingFrom(registry.ruleIds(FBC8))).toEqual([]);
  });

  it('each rule copies its catalog code, type, trigger, sections for both editions and url', () => {
    expect(Object.keys(FBC_G_META)).toEqual(RANGE.map((r) => r.id));
    const byId = new Map(FBC_G_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const rule = byId.get(c.id);
      expect(rule?.code, c.id).toBe(c.code);
      expect(rule?.type, c.id).toBe(TYPE[c.type]);
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.url, c.id).toBe(c.url);
      expect(rule?.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
    }
  });

  it('every rule starts not yet verified', () => {
    expect(of(run([...house(), wh()]), 'G-001')[0]?.unverified).toBe(true);
  });

  it('the not-checked ids are the rules whose object is not in the model, listed in the closing line and never shown', () => {
    expect([...NOT_CHECKED.ruleIds]).toEqual(NOT_CHECKED_IDS);
    for (const edition of [FBC8, FBC9]) {
      const listed = new Set(notCheckedRuleIds(edition));
      for (const id of NOT_CHECKED.ruleIds) expect(listed.has(id), id).toBe(true);
    }
    const results = run(
      [
        ...house('kitchen'),
        ...cabinets(),
        range({ cooking_surface_height: 36 }),
        wh({ equipment_location: 'outdoors', natural_draft: true, direct_vent: false, vent_terminal_location: 'side wall' }, { at: { x: 90, y: 90 } }),
        dryer({ dryer_type: 'vented' }, { at: { x: 90, y: 30 } }),
        point({ x: 60, y: 100 }, WH),
      ],
      { gas_piping: 'csst' },
    );
    for (const id of NOT_CHECKED.ruleIds) expect(of(results, id), id).toEqual([]);
  });

  it('every value a rule names is a field the inspector or project settings show by those words', () => {
    const words = en as Record<string, unknown>;
    const project: Record<string, string> = {
      floodZone: 'flood_zone',
      designFloodElevation: 'design_flood_elevation',
      gasPiping: 'gas_piping',
    };
    const object: Record<string, string> = {
      equipmentElevation: 'equipment_elevation',
      directVent: 'direct_vent',
      selfClosing: 'door_self_closing',
      doorConstruction: 'door_construction',
      combustionOutdoors: 'combustion_air_outdoors',
      openingArea: 'combustion_opening_area',
      openingTo: 'combustion_opening_to',
      inputBtuh: 'input_btuh',
      ductDirection: 'combustion_duct_direction',
      ignitionHeight: 'ignition_height',
      impactProtection: 'impact_protection',
      listedClearances: 'listed_clearances',
      makeupAir: 'makeup_air_area',
      ductLength: 'exhaust_duct_length',
      elbows: 'exhaust_elbows',
      householdListed: 'household_listed',
      dryerType: 'dryer_type',
      termination: 'exhaust_termination',
      cookingHeight: 'cooking_surface_height',
    };
    // Not code fields: the room's ceiling height (as R3-052 names it) and the plan's gas utility point.
    const other = ['ceilingHeight', 'gasPoint'];
    expect(Object.keys(NEED).sort()).toEqual([...Object.keys(project), ...Object.keys(object), ...other].sort());
    for (const [k, f] of Object.entries(object))
      expect(words[`office.code_object.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
    for (const [k, f] of Object.entries(project))
      expect(words[`office.code_project.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
    expect(NEED.ceilingHeight).toBe('Ceiling height');
  });
});

describe('EZD-626 Automatic and Needs data rules: a failing and a passing fixture (AC-EZD-626-1); a value not set gives cannot-check naming it (AC-EZD-626-2)', () => {
  it('G-003: in a flood zone other than X, a gas water heater or dryer at or above the design flood elevation', () => {
    const flood = { flood_zone: 'ae', design_flood_elevation: 10 };
    const at = (code: Values, project: Values = flood) => of(run([...house(), wh(code)], project), 'G-003');
    expect(at({ equipment_elevation: 10 })).toEqual([]);
    expect(at({ equipment_elevation: 9.5 })[0]).toMatchObject({ status: 'fail', objectId: WH, values: { elevationFt: 9.5, requiredFt: 10 } });
    expect(at({ equipment_elevation: 1 }, { flood_zone: 'x' })).toEqual([]);
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.equipmentElevation, objectId: WH });
    // The project values, asked once on the anchor room.
    expect(at({ equipment_elevation: 1 }, {})).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.floodZone, objectId: ROOM_A })]);
    expect(at({ equipment_elevation: 1 }, { flood_zone: 'ae' })[0]).toMatchObject({ need: NEED.designFloodElevation, objectId: ROOM_A });
    // An electric water heater is not a gas appliance.
    expect(at({ fuel: 'electric', equipment_elevation: 1 })).toEqual([]);
  });

  it('G-006: no gas appliance in a bedroom, bathroom or storage closet unless direct-vent', () => {
    const at = (type: string, code?: Values) => of(run([...house(), roomB(type), wh(code, { at: IN_B })]), 'G-006');
    expect(at('bedroom', { direct_vent: true })).toEqual([]);
    expect(at('bedroom', { direct_vent: false })[0]).toMatchObject({ status: 'fail', objectId: WH, values: { room: 'bedroom' } });
    expect(at('closet', { direct_vent: false })[0]).toMatchObject({ status: 'fail', values: { room: 'closet' } });
    expect(at('bath')[0]).toMatchObject({ status: 'cannot_check', need: NEED.directVent, objectId: WH });
    expect(at('laundry', { direct_vent: false })).toEqual([]);
    // A gas dryer in a bathroom is G-009's case.
    expect(of(run([...house(), roomB('bath'), dryer({ direct_vent: false }, { at: IN_B })]), 'G-006')).toEqual([]);
  });

  it('G-008: a gas appliance in a room that opens only into a bedroom: solid, self-closing door and outdoor combustion air', () => {
    // Room C is a closet against wall 2; its one door, on wall 2, opens into room A.
    const thickness = (walls()[1] as Extract<ModelObject, { type: 'wall' }>).data.attributes.thickness;
    const roomC = room(ROOM_C, rect(60, 60, 120 + thickness, 0), 'laundry');
    const at = (aType: string, doorCode: Values | undefined, code?: Values) =>
      of(run([...house(aType), roomC, door(W2, { x: 120 + thickness / 2, y: 30 }, doorCode), wh(code, { at: { x: 120 + thickness + 30, y: 30 } })]), 'G-008');
    const good = { door_self_closing: true, door_construction: 'solid_core' };
    expect(at('bedroom', good, { combustion_air_outdoors: true })).toEqual([]);
    expect(at('bedroom', { ...good, door_self_closing: false }, { combustion_air_outdoors: true })[0]).toMatchObject({ status: 'fail', objectId: WH });
    expect(at('bedroom', { ...good, door_construction: 'hollow_core' }, { combustion_air_outdoors: true })[0]).toMatchObject({ status: 'fail' });
    expect(at('bedroom', good, { combustion_air_outdoors: false })[0]).toMatchObject({ status: 'fail', values: { combustionAirOutdoors: false } });
    expect(at('bedroom', good)[0]).toMatchObject({ status: 'cannot_check', need: NEED.combustionOutdoors, objectId: WH });
    // The door's values are asked on the door.
    expect(at('bedroom', undefined, { combustion_air_outdoors: true })).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: NEED.selfClosing, objectId: DOOR }),
    ]);
    expect(at('bedroom', { door_self_closing: true }, { combustion_air_outdoors: true })[0]).toMatchObject({ need: NEED.doorConstruction, objectId: DOOR });
    // Opening into a living room, or a direct-vent appliance: not this case.
    expect(at('living', { door_self_closing: false }, { combustion_air_outdoors: false })).toEqual([]);
    expect(at('bedroom', { door_self_closing: false }, { direct_vent: true })).toEqual([]);
  });

  it('G-009: a gas dryer in a bathroom has a 100 sq in. opening to a room that is not a bedroom, bathroom or closet', () => {
    const at = (code?: Values) => of(run([...house(), roomB('bath'), dryer(code, { at: IN_B })]), 'G-009');
    expect(at({ combustion_opening_area: 100, combustion_opening_to: 'Hallway' })).toEqual([]);
    expect(at({ combustion_opening_area: 99, combustion_opening_to: 'Hallway' })[0]).toMatchObject({
      status: 'fail',
      objectId: DRYER,
      values: { areaSqIn: 99, minSqIn: 100 },
    });
    expect(at({ combustion_opening_area: 100, combustion_opening_to: 'Bedroom 2' })[0]).toMatchObject({ status: 'fail' });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.openingArea });
    expect(at({ combustion_opening_area: 100 })[0]).toMatchObject({ status: 'cannot_check', need: NEED.openingTo });
    expect(of(run([...house(), roomB('laundry'), dryer({}, { at: IN_B })]), 'G-009')).toEqual([]);
  });

  it('G-013: the room holds 50 cu ft per 1,000 Btu/h of its indoor-air gas appliances (room A: 800 cu ft, 16,000 Btu/h)', () => {
    const at = (code?: Values) => of(run([...house(), wh(code)]), 'G-013');
    expect(at({ input_btuh: 16000 })).toEqual([]);
    expect(at({ input_btuh: 16001 })[0]).toMatchObject({
      status: 'fail',
      objectId: ROOM_A,
      values: { volumeCuFt: 800, requiredCuFt: 800.05 },
    });
    // The input is asked on the appliance; a direct-vent or outdoor-air appliance does not count.
    expect(at()).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.inputBtuh, objectId: WH })]);
    expect(at({ input_btuh: 40000, direct_vent: true })).toEqual([]);
    expect(at({ input_btuh: 40000, combustion_air_outdoors: true })).toEqual([]);
    // Room B has no walls, so no ceiling height.
    expect(of(run([...house(), roomB('laundry'), wh({ input_btuh: 1000 }, { at: IN_B })]), 'G-013')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: NEED.ceilingHeight, objectId: ROOM_B }),
    ]);
  });

  it('G-014: a closet appliance on indoor air: each opening 1 sq in. per 1,000 Btu/h and at least 100 sq in.', () => {
    const at = (code?: Values) => of(run([...house(), roomB('closet'), wh(code, { at: IN_B })]), 'G-014');
    expect(at({ input_btuh: 150000, combustion_opening_area: 150 })).toEqual([]);
    expect(at({ input_btuh: 150000, combustion_opening_area: 149 })[0]).toMatchObject({
      status: 'fail',
      objectId: WH,
      values: { areaSqIn: 149, minSqIn: 150 },
    });
    expect(at({ input_btuh: 50000, combustion_opening_area: 100 })).toEqual([]);
    expect(at({ input_btuh: 50000, combustion_opening_area: 99 })[0]).toMatchObject({ status: 'fail', values: { minSqIn: 100 } });
    expect(at({ combustion_opening_area: 200 })[0]).toMatchObject({ status: 'cannot_check', need: NEED.inputBtuh });
    expect(at({ input_btuh: 50000 })[0]).toMatchObject({ status: 'cannot_check', need: NEED.openingArea });
    expect(at({ input_btuh: 50000, combustion_air_outdoors: true })).toEqual([]);
  });

  it('G-015: two outdoor openings, 1 sq in. per 4,000 Btu/h vertical or direct, per 2,000 horizontal', () => {
    const at = (code: Values) => of(run([...house(), wh({ combustion_air_outdoors: true, input_btuh: 40000, ...code })]), 'G-015');
    expect(at({ combustion_opening_area: 10, combustion_duct_direction: 'vertical' })).toEqual([]);
    expect(at({ combustion_opening_area: 9.5, combustion_duct_direction: 'vertical' })[0]).toMatchObject({
      status: 'fail',
      objectId: WH,
      values: { areaSqIn: 9.5, minSqIn: 10 },
    });
    expect(at({ combustion_opening_area: 20, combustion_duct_direction: 'horizontal' })).toEqual([]);
    expect(at({ combustion_opening_area: 19, combustion_duct_direction: 'horizontal' })[0]).toMatchObject({ values: { minSqIn: 20 } });
    expect(at({ input_btuh: undefined })[0]).toMatchObject({ status: 'cannot_check', need: NEED.inputBtuh });
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.openingArea });
    expect(at({ combustion_opening_area: 10 })[0]).toMatchObject({ status: 'cannot_check', need: NEED.ductDirection });
    expect(of(run([...house(), wh({ combustion_air_outdoors: false, input_btuh: 40000 })]), 'G-015')).toEqual([]);
  });

  it('G-016: one outdoor opening, 1 sq in. per 3,000 Btu/h', () => {
    const at = (code: Values) => of(run([...house(), wh({ combustion_air_outdoors: true, ...code })]), 'G-016');
    expect(at({ input_btuh: 30000, combustion_opening_area: 10 })).toEqual([]);
    expect(at({ input_btuh: 30000, combustion_opening_area: 9.9 })[0]).toMatchObject({
      status: 'fail',
      objectId: WH,
      values: { areaSqIn: 9.9, minSqIn: 10 },
    });
    expect(at({ combustion_opening_area: 10 })[0]).toMatchObject({ status: 'cannot_check', need: NEED.inputBtuh });
    expect(at({ input_btuh: 30000 })[0]).toMatchObject({ status: 'cannot_check', need: NEED.openingArea });
  });

  it('G-021: a gas appliance in a garage has its ignition source at least 18 in. up, unless FVIR', () => {
    const at = (code?: Values, type = 'garage') => of(run([...house(), roomB(type), wh(code, { at: IN_B })]), 'G-021');
    expect(at({ ignition_height: 18 })).toEqual([]);
    expect(at({ ignition_height: 17 })[0]).toMatchObject({ status: 'fail', objectId: WH, values: { measured: 17, required: 18 } });
    expect(at({ fvir: true })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.ignitionHeight });
    expect(at({ ignition_height: 1 }, 'laundry')).toEqual([]);
  });

  it('G-022: a gas appliance in a private garage is protected from vehicles or mounted at least 6 ft up', () => {
    const at = (code?: Values) => of(run([...house(), roomB('garage'), wh(code, { at: IN_B })]), 'G-022');
    expect(at({ impact_protection: true })).toEqual([]);
    expect(at({ ignition_height: 72 })).toEqual([]);
    expect(at({ impact_protection: false, ignition_height: 71 })[0]).toMatchObject({
      status: 'fail',
      objectId: WH,
      values: { measured: 71, required: 72 },
    });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.impactProtection });
    expect(at({ impact_protection: false })[0]).toMatchObject({ status: 'cannot_check', need: NEED.ignitionHeight });
  });

  it('G-024: a gas appliance keeps its listed side and back clearances to the room outline', () => {
    // At (12, 60) the 20 in. water heater stands 2 in. from the room's left side; at (60, 108) 2 in. from its back.
    const at = (code: Values, center: Point = { x: 12, y: 60 }) => of(run([...house(), wh(code, { at: center })]), 'G-024');
    expect(at({ listed_clearances: 'sides 2 in., back 0, front 24 in.' })).toEqual([]);
    expect(at({ listed_clearances: 'sides 3 in., back 0' })[0]).toMatchObject({ status: 'fail', objectId: WH, values: { sideIn: 2, listedSideIn: 3 } });
    expect(at({ listed_clearances: 'back 3' }, { x: 60, y: 108 })[0]).toMatchObject({ status: 'fail', values: { backIn: 2, listedBackIn: 3 } });
    expect(at({ listed_clearances: 'back 2' }, { x: 60, y: 108 })).toEqual([]);
    // One number with no side or back word applies to both; no number is nothing to measure.
    expect(at({ listed_clearances: '3 in.' })[0]).toMatchObject({ status: 'fail' });
    expect(at({ listed_clearances: 'zero clearance' })).toEqual([]);
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.listedClearances });
  });

  it('G-029: with new gas work, CSST that is not arc-resistant warns for its bonding; the piping is asked once', () => {
    const at = (project: Values) => of(run([...house(), point(IN_A, null)], project), 'G-029');
    expect(at({ gas_piping: 'csst_arc_resistant' })).toEqual([]);
    expect(at({ gas_piping: 'black_iron' })).toEqual([]);
    expect(at({ gas_piping: 'csst' })).toEqual([expect.objectContaining({ status: 'fail', objectId: PT, values: { piping: 'csst' } })]);
    expect(at({})).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.gasPiping, objectId: ROOM_A })]);
    expect(of(run([...house(), point(IN_A, null, 'existing')], { gas_piping: 'csst' }), 'G-029')).toEqual([]);
  });

  it('G-044: the gas outlet in the same room as its appliance and not behind a door', () => {
    const at = (p: Point) => of(run([...house(), roomB('laundry'), door(W1, { x: 60, y: -2 }), wh(), point(p, WH)]), 'G-044');
    expect(at({ x: 60, y: 90 })).toEqual([]);
    expect(at(IN_B)[0]).toMatchObject({ status: 'fail', objectId: WH, values: { sameRoom: false } });
    // A point halfway along the door's swing, inside the quarter circle its leaf sweeps.
    const walls1 = walls();
    const s = doorSymbol(door(W1, { x: 60, y: -2 }) as never, walls1[0] as never);
    expect(s).not.toBeNull();
    const mid = ((s!.startAngle + 45) * Math.PI) / 180;
    const behind = { x: s!.hinge.x + (s!.radius / 2) * Math.cos(mid), y: s!.hinge.y + (s!.radius / 2) * Math.sin(mid) };
    expect(behind.y).toBeGreaterThan(0);
    expect(at(behind)[0]).toMatchObject({ status: 'fail', values: { behindDoor: true } });
  });

  it('G-049: the shutoff (gas point) in the same room and within 6 ft of the appliance; none drawn cannot be checked', () => {
    // The water heater at (20, 60) spans x 10 to 30: a point at x 102 is 72 in. from it, at x 103 73 in.
    const at = (p: Point) => of(run([...house(), roomB('laundry'), wh({}, { at: { x: 20, y: 60 } }), point(p, WH)]), 'G-049');
    expect(at({ x: 102, y: 60 })).toEqual([]);
    expect(at({ x: 103, y: 60 })[0]).toMatchObject({ status: 'fail', objectId: WH, values: { distanceIn: 73, maxIn: 72 } });
    expect(at(IN_B)[0]).toMatchObject({ status: 'fail', values: { sameRoom: false } });
    expect(of(run([...house(), wh()]), 'G-049')).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.gasPoint, objectId: WH })]);
    // An existing appliance on an existing point is not new work; an electric one with no point is not gas.
    expect(of(run([...house(), wh({}, { status: 'existing' }), point({ x: 110, y: 110 }, WH, 'existing')]), 'G-049')).toEqual([]);
    expect(of(run([...house(), wh({ fuel: 'electric' })]), 'G-049')).toEqual([]);
  });

  it('G-054: the appliance connector not over 6 ft: the outlet within 72 in. of the appliance', () => {
    const at = (x: number) => of(run([...house(), wh({}, { at: { x: 20, y: 60 } }), point({ x, y: 60 }, WH)]), 'G-054');
    expect(at(102)).toEqual([]);
    expect(at(103)[0]).toMatchObject({ status: 'fail', objectId: WH, values: { distanceIn: 73, maxIn: 72 } });
  });

  it('G-055: the connector does not pass through a wall: the outlet in the appliance\'s room', () => {
    const at = (p: Point) => of(run([...house(), roomB('laundry'), wh(), point(p, WH)]), 'G-055');
    expect(at({ x: 60, y: 90 })).toEqual([]);
    expect(at(IN_B)[0]).toMatchObject({ status: 'fail', objectId: WH, values: { sameRoom: false } });
  });

  it('G-075: a gas dryer exhausts outdoors: never condensing, its termination not none', () => {
    const at = (code?: Values) => of(run([...house(), dryer(code)]), 'G-075');
    expect(at({ dryer_type: 'vented', exhaust_termination: 'wall_cap' })).toEqual([]);
    expect(at({ dryer_type: 'condensing' })[0]).toMatchObject({ status: 'fail', objectId: DRYER, values: { dryerType: 'condensing' } });
    expect(at({ dryer_type: 'vented', exhaust_termination: 'none' })[0]).toMatchObject({ status: 'fail', values: { termination: 'none' } });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.dryerType });
    expect(at({ dryer_type: 'vented' })[0]).toMatchObject({ status: 'cannot_check', need: NEED.termination });
    expect(at({ fuel: 'electric', dryer_type: 'condensing' })).toEqual([]);
  });

  it('G-078: a gas dryer in a closet has an opening of at least 100 sq in.', () => {
    const at = (code?: Values, type = 'closet') => of(run([...house(), roomB(type), dryer(code, { at: IN_B })]), 'G-078');
    expect(at({ makeup_air_area: 100 })).toEqual([]);
    expect(at({ makeup_air_area: 99 })[0]).toMatchObject({ status: 'fail', objectId: DRYER, values: { areaSqIn: 99, minSqIn: 100 } });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.makeupAir });
    expect(at({ makeup_air_area: 1 }, 'laundry')).toEqual([]);
  });

  it('G-081: the gas dryer duct at most 35 ft less 5 ft per elbow', () => {
    const at = (code?: Values) => of(run([...house(), dryer(code)]), 'G-081');
    expect(at({ exhaust_duct_length: 25, exhaust_elbows: 2 })).toEqual([]);
    expect(at({ exhaust_duct_length: 26, exhaust_elbows: 2 })[0]).toMatchObject({ status: 'fail', objectId: DRYER, values: { lengthFt: 36, maxFt: 35 } });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.ductLength });
    expect(at({ exhaust_duct_length: 10 })[0]).toMatchObject({ status: 'cannot_check', need: NEED.elbows });
  });

  it('G-088: a gas range or cooktop is listed for household use', () => {
    const at = (code?: Values) => of(run([...house(), range(code, { at: IN_A })]), 'G-088');
    expect(at({ household_listed: true })).toEqual([]);
    expect(at({ household_listed: false })[0]).toMatchObject({ status: 'fail', objectId: RANGE_ID });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.householdListed });
    expect(at({ fuel: 'electric' })).toEqual([]);
  });

  it('G-090: 30 in. from a gas cooking top to the cabinet over it (54 in. up), 24 in. with its protection typed', () => {
    const at = (code?: Values) => of(run([...house('kitchen'), ...cabinets(), range(code)]), 'G-090');
    expect(at({ cooking_surface_height: 24 })).toEqual([]);
    expect(at({ cooking_surface_height: 24.0625 })[0]).toMatchObject({
      status: 'fail',
      objectId: RANGE_ID,
      values: { measured: 29.9375, required: 30 },
    });
    expect(at({ cooking_surface_height: 24.0625, cooking_top_protection: 'none' })[0]).toMatchObject({ values: { required: 30 } });
    for (const protection of ['millboard', 'metal_hood', 'listed_appliance_above']) {
      expect(at({ cooking_surface_height: 30, cooking_top_protection: protection }), protection).toEqual([]);
      expect(at({ cooking_surface_height: 30.0625, cooking_top_protection: protection })[0], protection).toMatchObject({
        status: 'fail',
        values: { measured: 23.9375, required: 24 },
      });
    }
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.cookingHeight });
    expect(at({ fuel: 'electric', cooking_surface_height: 36 })).toEqual([]);
  });
});

describe('EZD-626 Reminders: each appears once when its trigger is in the model and not otherwise (AC-EZD-626-3)', () => {
  type Case = { ids: string[]; on: () => CheckResult[]; off: () => CheckResult[] };
  const electricWh = () => wh({ fuel: 'electric' });
  const newPoint = () => run([...house(), point(IN_A, null)]);
  const oldPoint = () => run([...house(), point(IN_A, null, 'existing')]);
  // EZD-651 (Q-0789; AC-EZD-651-2): a New gas-fired sauna heater; an electric one is M-102's.
  const saunaHeater = (fuel: string): ModelObject => {
    const o = rectObj(uid(398), 'hvac', 'sauna_heater', { width: 16, depth: 12 }) as Extract<ModelObject, { type: 'hvac' }>;
    return { ...o, data: { ...o.data, attributes: { ...o.data.attributes, fuel } } } as ModelObject;
  };
  // EZD-656 (Q-0789; AC-EZD-656-4): a New gas furnace or heater of a kind, its attributes as given.
  const gasHvac = (kind: string, attributes: Values = {}, status = 'new'): ModelObject => {
    const o = rectObj(uid(656), 'hvac', kind, { width: 22, depth: 30, status }) as Extract<ModelObject, { type: 'hvac' }>;
    return { ...o, data: { ...o.data, attributes: { ...o.data.attributes, ...attributes } } } as ModelObject;
  };
  // EZD-662 (Q-0789): a valve at (60, 60), New unless given; backflow kinds serve potable unless given.
  const valve = (kind: string, status = 'new', serves: string | null = null): ModelObject =>
    ({
      id: uid(390),
      type: 'valve',
      data: {
        geometry: { point: { x: 60, y: 60 } },
        status,
        level: F1,
        attributes: { kind, serves: ['rpz', 'double_check', 'pvb', 'avb'].includes(kind) ? (serves ?? 'potable') : null },
      },
    }) as ModelObject;
  const cases: Case[] = [
    // EZD-662 (Q-0789): a New gas pressure regulator; an Existing one gives none.
    { ids: ['G-052'], on: () => run([...house(), valve('gas_regulator')]), off: () => run([...house(), valve('gas_regulator', 'existing')]) },
    {
      // EZD-658 (Q-0789): a New gas outdoor standby generator; a diesel one gives none of them.
      ids: ['G-002', 'G-010', 'G-023', 'G-030'],
      on: () => run([...house(), gasHvac('generator', { fuel: 'natural_gas', outdoor: true })]),
      off: () => run([...house(), gasHvac('generator', { fuel: 'diesel', outdoor: true })]),
    },
    {
      ids: ['G-004'],
      on: () => run([...house(), gasHvac('gas_furnace', { condensing: true })]),
      off: () => run([...house(), gasHvac('gas_furnace', { condensing: false })]),
    },
    {
      ids: ['G-026', 'G-084'],
      on: () => run([...house(), gasHvac('gas_furnace')]),
      off: () => run([...house(), gasHvac('gas_furnace', {}, 'existing')]),
    },
    {
      ids: ['G-026'],
      on: () => run([...house(), gasHvac('boiler', { fuel: 'natural_gas' })]),
      off: () => run([...house(), gasHvac('boiler', { fuel: 'oil' })]),
    },
    {
      ids: ['G-073'],
      on: () => run([...house(), gasHvac('gas_wall_furnace')]),
      off: () => run([...house(), gasHvac('oil_wall_furnace')]),
    },
    {
      ids: ['G-085'],
      on: () => run([...house(), gasHvac('gas_unit_heater')]),
      off: () => run([...house(), gasHvac('gas_furnace')]),
    },
    {
      ids: ['G-086'],
      on: () => run([...house(), gasHvac('unvented_gas_heater', { inputBtuh: 45000 })]),
      off: () => run([...house(), gasHvac('gas_wall_furnace')]),
    },
    {
      ids: ['G-093'],
      on: () => run([...house(), gasHvac('infrared_heater', { fuel: 'lp' })]),
      off: () => run([...house(), gasHvac('infrared_heater', { fuel: 'electric' })]),
    },
    {
      ids: ['G-047', 'G-058', 'G-060'],
      on: () => run([...house(), gasHvac('gas_furnace')]),
      off: () => run([...house(), gasHvac('oil_furnace')]),
    },
    {
      ids: ['G-082'],
      on: () => run([...house('sauna'), saunaHeater('natural_gas')]),
      off: () => run([...house('sauna'), saunaHeater('electric')]),
    },
    { ids: ['G-001', 'G-020', 'G-030', 'G-053'], on: () => run([...house(), wh()]), off: () => run([...house(), electricWh()]) },
    {
      ids: ['G-047', 'G-058', 'G-060', 'G-061', 'G-062', 'G-064', 'G-065', 'G-091'],
      on: () => run([...house(), wh()]),
      off: () => run([...house(), electricWh(), dryer()]),
    },
    {
      ids: ['G-005'],
      on: () => run([...house(), wh({ equipment_location: 'attic' })]),
      off: () => run([...house(), wh({ equipment_location: 'garage' })]),
    },
    {
      ids: ['G-011', 'G-069'],
      on: () => run([...house(), wh({ natural_draft: true })]),
      off: () => run([...house(), wh({ natural_draft: false })]),
    },
    {
      ids: ['G-012'],
      on: () => run([...house(), wh(), fan()]),
      off: () => run([...house(), electricWh(), fan()]),
    },
    {
      ids: ['G-018'],
      on: () => run([...house(), wh({ combustion_opening_area: 50 })]),
      off: () => run([...house(), wh()]),
    },
    {
      ids: ['G-025'],
      on: () => run([...house(), wh({ listed_clearances: 'sides 3' }, { at: { x: 12, y: 60 } })]),
      off: () => run([...house(), wh({ listed_clearances: 'sides 2' }, { at: { x: 12, y: 60 } })]),
    },
    { ids: ['G-027', 'G-033', 'G-034', 'G-036', 'G-045', 'G-046', 'G-048'], on: newPoint, off: oldPoint },
    {
      ids: ['G-028'],
      on: () => run([...house(), point(IN_A, null)], { gas_piping: 'black_iron' }),
      off: () => run([...house(), point(IN_A, null)], { gas_piping: 'csst' }),
    },
    {
      ids: ['G-035'],
      on: () => run([...house('living', { [W1]: { masonry_wall: true } }), point({ x: 60, y: 5 }, null)]),
      off: () => run([...house('living', { [W1]: { masonry_wall: false } }), point({ x: 60, y: 5 }, null)]),
    },
    {
      ids: ['G-037', 'G-041'],
      on: () => run([...house(), point(OUTSIDE, null)]),
      off: () => run([...house(), point(IN_A, null)]),
    },
    {
      ids: ['G-038'],
      on: () => run([...house(), point(IN_A, null)], { gas_piping: 'csst' }),
      off: () => run([...house(), point(IN_A, null)], { gas_piping: 'black_iron' }),
    },
    {
      ids: ['G-043'],
      on: () => run([...house(), range({}, { status: 'demo' }), point(IN_A, RANGE_ID, 'existing')]),
      off: () => run([...house(), range({}, { status: 'existing' }), point(IN_A, RANGE_ID, 'existing')]),
    },
    {
      ids: ['G-057', 'G-089'],
      on: () => run([...house(), range()]),
      off: () => run([...house(), range({ fuel: 'electric' })]),
    },
    {
      ids: ['G-074'],
      on: () => run([...house(), dryer()]),
      off: () => run([...house(), dryer({ fuel: 'electric' })]),
    },
    {
      ids: ['G-076'],
      on: () => run([...house(), roomB('garage'), dryer({}, { at: IN_B })]),
      off: () => run([...house(), roomB('laundry'), dryer({}, { at: IN_B })]),
    },
    {
      ids: ['G-077', 'G-079', 'G-080'],
      on: () => run([...house(), dryer({ dryer_type: 'vented' })]),
      off: () => run([...house(), dryer({ dryer_type: 'condensing' })]),
    },
    // EZD-654 (Q-0789; Settled "Reminder triggers and RC-051"): gas logs and the vented gas fireplace.
    {
      ids: ['G-050', 'G-059', 'G-070', 'G-071'],
      on: () => run([...house(), fireplace('gas_logs')]),
      off: () => run([...house(), fireplace('vented_gas')]),
    },
    {
      ids: ['G-072'],
      on: () => run([...house(), fireplace('vented_gas')]),
      off: () => run([...house(), fireplace('wood')]),
    },
  ];

  it('the cases cover every Reminder that can appear', () => {
    const reminders = RANGE.filter((r) => r.type === 'Reminder').map((r) => r.id);
    const covered = new Set(cases.flatMap((c) => c.ids));
    expect(reminders.filter((id) => !covered.has(id) && !NOT_CHECKED_IDS.includes(id))).toEqual([]);
  });

  for (const c of cases) {
    it(`${c.ids.join(', ')}: shown once with the trigger, not without it`, () => {
      const on = c.on();
      const off = c.off();
      for (const id of c.ids) {
        expect(of(on, id), id).toEqual([expect.objectContaining({ status: 'reminder' })]);
        expect(of(off, id), id).toEqual([]);
      }
    });
  }

  it('G-089 is a range\'s, not a cooktop\'s; G-043 also takes a new gas point serving nothing', () => {
    expect(of(run([...house(), fixture(RANGE_ID, 'cooktop', GAS)]), 'G-089')).toEqual([]);
    expect(of(run([...house(), fixture(RANGE_ID, 'cooktop', GAS)]), 'G-057')).toHaveLength(1);
    expect(of(newPoint(), 'G-043')).toHaveLength(1);
    expect(of(oldPoint(), 'G-043')).toEqual([]);
  });
});
