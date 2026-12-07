// EZD-628 slot · Code rules: Plumbing (2 of 3): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-628 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/fbc-plumbing-2';
import { slot } from './fbc-plumbing-2';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-628 rule set slot', () => {
  it('is EZD-628\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-628');
    expect(NOT_CHECKED.ticket).toBe('EZD-628');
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
// EZD-628 (AC-EZD-628-1 to -4; vault/build/assumptions/EZD-628.md; EZD-616 to EZD-629 Settled rows in
// vault/build/assumptions/EZD-616.md): Florida Residential plumbing catalog rules P-053 to P-108. Expected numbers come
// only from each rule's catalog check text (vault/spec/code-rules.json): P-067 12 x 12 in., 18 x 18 in. beyond 2 ft;
// P-075 3/4 in.; P-079 30 in.; P-084 18 in.; P-101 and P-103 2.2 gpm; P-102 2.5 gpm; P-104 1.6 gpf; P-105 80 psi.
// Rules with no number (P-055, P-058, P-062, P-077, P-080, P-081, P-106) take the present / missing or yes / no pair
// (EZD-616 Settled "Rules with no pass or fail number of their own").
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { roomObj, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../../server/messages/catalogs/en';
import { notCheckedRuleIds } from '../not-checked';
import { appRuleRegistry } from '../registry';
import { FBC_P2_META, FBC_P2_NEED as NEED, FBC_P2_RULES, parseAccessSize } from './fbc-plumbing-2';

type CatalogRule = { id: string; code: string; type: string; trigger: string; section_now: string; section_next: string; url: string };
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^P-(05[3-9]|0[6-9]\d|10[0-8])$/.test(r.id));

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
const FIX = uid(300);
const SINK = uid(301);
const POINT = uid(302);
const HANDLE = uid(303);
const SHOWER = uid(304);

const withCode = <T extends ModelObject>(o: T, code?: Values): T =>
  (code === undefined ? o : ({ ...o, data: { ...o.data, code } } as T));
const room = (id: string, ring: Point[], roomType: string | null): ModelObject => {
  const r = roomObj(id, ring, 'Room', F1);
  return { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType } } } as ModelObject;
};
// Room A (0,0)-(120,120), a living room; room B (240,200)-(360,320) of the type given.
const roomA = () => room(ROOM_A, rect(120, 120), 'living');
const roomB = (type: string) => room(ROOM_B, rect(120, 120, 240, 200), type);
const IN_A: Point = { x: 60, y: 60 };
const IN_B: Point = { x: 300, y: 260 };

type Opts = { id?: string; status?: string; code?: Values; at?: Point; width?: number; depth?: number };
const fixture = (kind: string, o: Opts = {}) =>
  withCode(
    {
      id: o.id ?? FIX,
      type: 'fixture',
      data: {
        geometry: { center: o.at ?? IN_A, axis: { x: 1, y: 0 } },
        status: o.status ?? 'new',
        level: F1,
        attributes: { kind, width: o.width ?? 20, depth: o.depth ?? 20 },
      },
    } as unknown as ModelObject,
    o.code,
  );
const wallFixture = (kind: string, at: Point, id: string) =>
  ({
    id,
    type: 'fixture',
    data: {
      geometry: { center: at, axis: { x: 1, y: 0 }, hostWallId: null },
      status: 'new',
      level: F1,
      attributes: { kind, width: 4, depth: 4 },
    },
  }) as unknown as ModelObject;
const waterPoint = (serves: string, supply?: string) =>
  withCode(
    {
      id: POINT,
      type: 'utility_point',
      data: {
        geometry: { point: { x: 0, y: 0 } },
        status: 'new',
        level: F1,
        attributes: { kind: 'water', volts: null, amps: null, servesObjectId: serves },
      },
    } as unknown as ModelObject,
    supply === undefined ? undefined : { water_supply: supply },
  );
// A 36 x 36 tile shower at (200, 0).
const tileShower = () =>
  ({
    id: SHOWER,
    type: 'tile_shower',
    data: {
      geometry: { footprint: rect(36, 36, 200, 0) },
      status: 'new',
      level: F1,
      attributes: { curb: null, panSlope: 0.25, glass: [] },
    },
  }) as unknown as ModelObject;
const wh = (code?: Values, o: Opts = {}) => fixture('water_heater', { ...o, code });

const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
// EZD-662 (Q-0789): P-076, P-098 and P-099 run on the valves (../valve-rules.test.ts) and leave the list.
const NOT_CHECKED_IDS = [
  'P-057', 'P-060', 'P-068', 'P-069', 'P-070', 'P-071', 'P-074', 'P-090', 'P-091', 'P-097',
];

describe('EZD-628 Plumbing (2 of 3): every catalog rule is registered (AC-EZD-628-4)', () => {
  it('the range is P-053 to P-108: 4 Automatic, 14 Needs data and 38 Reminders, every id registered', () => {
    expect(RANGE.map((r) => r.id)).toEqual(Array.from({ length: 56 }, (_, i) => `P-${String(i + 53).padStart(3, '0')}`));
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([4, 14, 38]);
    const app = appRuleRegistry();
    const eighth = new Set(app.ruleIds(FBC8));
    const ninth = new Set(app.ruleIds(FBC9));
    // P-077: P2801.1 is Reserved in the 9th; P-092: no 8th Edition section (EZD-616 Settled "Edition sentinels").
    expect(RANGE.map((r) => r.id).filter((id) => !ninth.has(id))).toEqual(['P-077']);
    expect(RANGE.map((r) => r.id).filter((id) => !eighth.has(id))).toEqual(['P-092']);
  });

  it('a test fails when a catalog id in the range has no registered rule', () => {
    const missingFrom = (ids: readonly string[]) => RANGE.map((r) => r.id).filter((id) => !ids.includes(id) && id !== 'P-077');
    const without = createRuleRegistry(sets.map((s) => ({ ...s, rules: s.rules.filter((r) => r.id !== 'P-062') })));
    expect(missingFrom(without.ruleIds(FBC9))).toEqual(['P-062']);
    expect(missingFrom(registry.ruleIds(FBC9))).toEqual([]);
  });

  it('each rule copies its catalog code, type, trigger, sections for both editions and url', () => {
    expect(Object.keys(FBC_P2_META)).toEqual(RANGE.map((r) => r.id));
    const byId = new Map(FBC_P2_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const rule = byId.get(c.id);
      expect(rule?.code, c.id).toBe(c.code);
      expect(rule?.type, c.id).toBe(TYPE[c.type]);
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.url, c.id).toBe(c.url);
      const sections =
        c.id === 'P-077'
          ? { [FBC8]: c.section_now }
          : c.id === 'P-092'
            ? { [FBC9]: c.section_next }
            : { [FBC8]: c.section_now, [FBC9]: c.section_next };
      expect(rule?.sections, c.id).toEqual(sections);
    }
    expect(RANGE.find((r) => r.id === 'P-092')?.section_now).toBe('');
  });

  it('every rule starts not yet verified', () => {
    expect(of(run([wh()]), 'P-085')[0]?.unverified).toBe(true);
  });

  it('the not-checked ids are the rules whose object is not in the model, listed in the closing line and never shown', () => {
    expect([...NOT_CHECKED.ruleIds]).toEqual(NOT_CHECKED_IDS);
    for (const edition of [FBC8, FBC9]) {
      const listed = new Set(notCheckedRuleIds(edition));
      for (const id of NOT_CHECKED.ruleIds) expect(listed.has(id), id).toBe(true);
    }
    const results = run([
      roomA(),
      fixture('tub', { code: { jetted_tub: true } }),
      fixture('toilet', { id: uid(310), at: { x: 30, y: 30 } }),
      fixture('floor_drain', { id: uid(311), at: { x: 90, y: 90 }, width: 4, depth: 4 }),
      wh({ water_heater_type: 'tank' }, { id: uid(312), at: { x: 90, y: 30 } }),
      fixture('sink', { id: uid(313), at: { x: 30, y: 90 } }),
    ]);
    for (const id of NOT_CHECKED.ruleIds) expect(of(results, id), id).toEqual([]);
  });

  it('every value a rule names is a field the inspector or project settings show by those words', () => {
    const words = en as Record<string, unknown>;
    const project: Record<string, string> = { staticPressure: 'static_water_pressure', closedSystem: 'closed_water_system' };
    const object: Record<string, string> = {
      toiletMounting: 'toilet_mounting',
      tubFillerLimiter: 'tub_filler_limiter',
      jettedTub: 'jetted_tub',
      pumpAccessSize: 'pump_access_size',
      pumpAccessDistance: 'pump_access_distance',
      macerating: 'macerating',
      maceratingDischarge: 'macerating_discharge_size',
      serviceClearance: 'service_clearance',
      equipmentLocation: 'equipment_location',
      drainPan: 'drain_pan',
      fuel: 'fuel',
      fvir: 'fvir',
      platformHeight: 'platform_height',
      faucetGpm: 'faucet_gpm',
      headGpm: 'head_gpm',
      gallonsPerFlush: 'gallons_per_flush',
      waterSupply: 'water_supply',
    };
    for (const [k, words_] of Object.entries(NEED)) {
      const key = project[k] !== undefined ? `office.code_project.field.${project[k]}` : `office.code_object.field.${object[k]}`;
      expect(words[key], k).toBe(words_);
    }
  });
});

describe('EZD-628 Automatic rules: a failing and a passing fixture each (AC-EZD-628-1)', () => {
  // A 30 x 22 sink at (60, 60) in room A.
  const sink = () => fixture('sink', { id: SINK, width: 30, depth: 22 });

  it('P-062: a disposal under a sink (which has its EZD-729 supply) passes; a disposal under no sink fails', () => {
    const disposal = (at: Point) => fixture('disposal', { at, width: 8, depth: 8 });
    expect(of(run([roomA(), sink(), disposal({ x: 62, y: 58 })]), 'P-062')).toEqual([]);
    expect(of(run([roomA(), sink(), disposal({ x: 100, y: 100 })]), 'P-062')[0]).toMatchObject({
      status: 'fail',
      objectId: FIX,
      values: { sink: 'none' },
    });
  });

  it('P-077 (8th Edition): a New lavatory with a Hot water point passes, with only Cold fails, with the point not set asks on the point', () => {
    const lav = () => fixture('lavatory');
    const at = (supply?: string) => of(run([roomA(), lav(), waterPoint(FIX, supply)], {}, FBC8), 'P-077');
    expect(at('hot')).toEqual([]);
    expect(at('cold')[0]).toMatchObject({ status: 'fail', objectId: FIX, values: { hot: false } });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', objectId: POINT, need: NEED.waterSupply });
    expect(of(run([roomA(), lav()], {}, FBC8), 'P-077')[0]).toMatchObject({ status: 'fail', objectId: FIX });
    // Not registered for the 9th Edition.
    expect(of(run([roomA(), lav(), waterPoint(FIX, 'cold')]), 'P-077')).toEqual([]);
  });

  it('P-077: a sink has its EZD-729 hot location; a tile shower or tub with a shower handle within 12 in. has hot water', () => {
    expect(of(run([roomA(), sink()], {}, FBC8), 'P-077')).toEqual([]);
    // The shower spans x 200 to 236; a handle 12 in. past its edge serves it, 13 in. does not.
    const near = run([tileShower(), wallFixture('shower_handle', { x: 248, y: 18 }, HANDLE)], {}, FBC8);
    expect(of(near, 'P-077')).toEqual([]);
    const far = run([tileShower(), wallFixture('shower_handle', { x: 249, y: 18 }, HANDLE)], {}, FBC8);
    expect(of(far, 'P-077')[0]).toMatchObject({ status: 'fail', objectId: SHOWER });
  });

  it('P-080: a gas water heater in a closet fails, an electric one passes; until its fuel is set it cannot check', () => {
    const at = (code?: Values) => of(run([roomA(), roomB('closet'), wh(code, { at: IN_B })]), 'P-080');
    expect(at({ fuel: 'natural_gas' })[0]).toMatchObject({ status: 'fail', objectId: FIX, values: { room: 'closet', sameAs: 'M-106' } });
    expect(at({ fuel: 'electric' })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.fuel });
    const bedroom = (code: Values) => of(run([roomA(), roomB('bedroom'), wh(code, { at: IN_B })]), 'P-080');
    expect(bedroom({ fuel: 'propane', direct_vent: true })).toEqual([]);
    expect(bedroom({ fuel: 'propane', direct_vent: false })[0]).toMatchObject({ status: 'fail', values: { room: 'bedroom' } });
  });

  it('P-080 and M-106 (same section M2005.2): a failing heater is listed once in the app, by P-080 naming M-106', () => {
    const results = runCodeCheck({
      model: { objects: [roomA(), roomB('closet'), wh({ fuel: 'natural_gas' }, { at: IN_B })] },
      edition: FBC9,
      registry: appRuleRegistry(),
      verifiedRuleIds: new Set(),
    });
    expect(of(results, 'M-106')).toEqual([]);
    expect(of(results, 'P-080')).toHaveLength(1);
    expect(of(results, 'P-080')[0]?.values).toMatchObject({ sameAs: 'M-106' });
  });

  // EZD-661 (Q-0789): P-066 runs on the floor drain (its cases in ../floor-drain-rules.test.ts).
  it('P-066 (floor drains) is registered as Automatic and runs on a New floor drain', () => {
    expect(FBC_P2_RULES.find((r) => r.id === 'P-066')?.type).toBe('automatic');
    expect(notCheckedRuleIds(FBC9)).not.toContain('P-066');
    expect(of(run([fixture('floor_drain', { width: 4, depth: 4 })]), 'P-066')).toHaveLength(1);
  });
});

describe('EZD-628 Needs data rules: a failing and a passing fixture, and the value named when missing (AC-EZD-628-1, AC-EZD-628-2)', () => {
  type Case = {
    id: string;
    make: (code?: Values) => ModelObject[];
    pass: Values;
    fail: Values;
    // The value not set, and the need it names.
    unset: Values | undefined;
    need: string;
    project?: boolean;
  };
  const one = (kind: string, extra: ModelObject[] = []) => (code?: Values) => [roomA(), ...extra, fixture(kind, { code })];
  const showerHead = (code?: Values) => [roomA(), withCode(wallFixture('shower_head', IN_A, FIX), code)];
  const cases: Case[] = [
    { id: 'P-055', make: one('toilet'), pass: { toilet_mounting: 'floor' }, fail: { toilet_mounting: 'wall_hung' }, unset: undefined, need: NEED.toiletMounting },
    { id: 'P-058', make: one('tub'), pass: { tub_filler_limiter: true }, fail: { tub_filler_limiter: false }, unset: undefined, need: NEED.tubFillerLimiter },
    // 12 x 12 in. within 2 ft of the pump passes; 11 1/2 x 12 fails.
    {
      id: 'P-067',
      make: one('tub'),
      pass: { jetted_tub: true, pump_access_size: '12 x 12', pump_access_distance: 24 },
      fail: { jetted_tub: true, pump_access_size: '11.5 x 12', pump_access_distance: 24 },
      unset: undefined,
      need: NEED.jettedTub,
    },
    // More than 2 ft from the pump: 18 x 18 in. passes, 17 x 18 fails.
    {
      id: 'P-067',
      make: one('tub'),
      pass: { jetted_tub: true, pump_access_size: '18 x 18', pump_access_distance: 25 },
      fail: { jetted_tub: true, pump_access_size: '17 x 18', pump_access_distance: 25 },
      unset: { jetted_tub: true, pump_access_distance: 25 },
      need: NEED.pumpAccessSize,
    },
    {
      id: 'P-067',
      make: one('tub'),
      pass: { jetted_tub: false },
      fail: { jetted_tub: true, pump_access_size: '6 x 6', pump_access_distance: 6 },
      unset: { jetted_tub: true, pump_access_size: '12 x 12' },
      need: NEED.pumpAccessDistance,
    },
    // 3/4 in. passes, 1/2 in. fails.
    {
      id: 'P-075',
      make: one('toilet'),
      pass: { macerating: true, macerating_discharge_size: 0.75 },
      fail: { macerating: true, macerating_discharge_size: 0.5 },
      unset: undefined,
      need: NEED.macerating,
    },
    {
      id: 'P-075',
      make: one('toilet'),
      pass: { macerating: false },
      fail: { macerating: true, macerating_discharge_size: 0.5 },
      unset: { macerating: true },
      need: NEED.maceratingDischarge,
    },
    // 30 in. passes, 29 fails.
    { id: 'P-079', make: one('water_heater'), pass: { service_clearance: 30 }, fail: { service_clearance: 29 }, unset: undefined, need: NEED.serviceClearance },
    {
      id: 'P-081',
      make: one('water_heater'),
      pass: { equipment_location: 'attic', drain_pan: true },
      fail: { equipment_location: 'attic', drain_pan: false },
      unset: undefined,
      need: NEED.equipmentLocation,
    },
    {
      id: 'P-081',
      make: one('water_heater'),
      pass: { equipment_location: 'garage' },
      fail: { equipment_location: 'closet', drain_pan: false },
      unset: { equipment_location: 'conditioned' },
      need: NEED.drainPan,
    },
    // In a garage: 18 in. passes, 17 fails.
    {
      id: 'P-084',
      make: one('water_heater'),
      pass: { equipment_location: 'garage', fuel: 'natural_gas', fvir: false, platform_height: 18 },
      fail: { equipment_location: 'garage', fuel: 'natural_gas', fvir: false, platform_height: 17 },
      unset: { equipment_location: 'garage' },
      need: NEED.fuel,
    },
    {
      id: 'P-084',
      make: one('water_heater'),
      pass: { equipment_location: 'garage', fuel: 'propane', fvir: true },
      fail: { equipment_location: 'garage', fuel: 'propane', fvir: false, platform_height: 0 },
      unset: { equipment_location: 'garage', fuel: 'propane' },
      need: NEED.fvir,
    },
    {
      id: 'P-084',
      make: one('water_heater'),
      pass: { equipment_location: 'garage', fuel: 'electric' },
      fail: { equipment_location: 'garage', fuel: 'natural_gas', fvir: false, platform_height: 12 },
      unset: { equipment_location: 'garage', fuel: 'natural_gas', fvir: false },
      need: NEED.platformHeight,
    },
    // 2.2 gpm passes, 2.3 fails.
    { id: 'P-101', make: one('lavatory'), pass: { faucet_gpm: 2.2 }, fail: { faucet_gpm: 2.3 }, unset: undefined, need: NEED.faucetGpm },
    // 2.5 gpm passes, 2.6 fails.
    { id: 'P-102', make: showerHead, pass: { head_gpm: 2.5 }, fail: { head_gpm: 2.6 }, unset: undefined, need: NEED.headGpm },
    { id: 'P-103', make: one('sink'), pass: { faucet_gpm: 2.2 }, fail: { faucet_gpm: 2.3 }, unset: undefined, need: NEED.faucetGpm },
    // 1.6 gpf passes, 1.7 fails.
    { id: 'P-104', make: one('toilet'), pass: { gallons_per_flush: 1.6 }, fail: { gallons_per_flush: 1.7 }, unset: undefined, need: NEED.gallonsPerFlush },
    // 80 psi passes, 81 fails.
    { id: 'P-105', make: one('lavatory'), pass: { static_water_pressure: 80 }, fail: { static_water_pressure: 81 }, unset: undefined, need: NEED.staticPressure, project: true },
    { id: 'P-106', make: one('water_heater'), pass: { closed_water_system: false }, fail: { closed_water_system: true }, unset: undefined, need: NEED.closedSystem, project: true },
  ];

  it.each(cases.map((c, i) => [`${c.id} (${i})`, c] as const))('%s', (_label, c) => {
    const go = (v?: Values) => (c.project ? run(c.make(), v ?? {}) : run(c.make(v)));
    expect(of(go(c.pass), c.id), 'pass').toEqual([]);
    expect(of(go(c.fail), c.id)[0], 'fail').toMatchObject({ status: 'fail' });
    const missing = of(go(c.unset), c.id);
    expect(missing, 'missing').toHaveLength(1);
    expect(missing[0]).toMatchObject({ status: 'cannot_check', need: c.need });
    // A project value not set is named once, on the anchor room; an object value on the object.
    expect(missing[0]?.objectId).toBe(c.project ? ROOM_A : FIX);
  });

  it('every Needs data rule in the range has a case or is not checked', () => {
    const needs = FBC_P2_RULES.filter((r) => r.type === 'needs_data').map((r) => r.id);
    const covered = new Set([...cases.map((c) => c.id), ...NOT_CHECKED.ruleIds]);
    expect(needs.filter((id) => !covered.has(id))).toEqual([]);
    expect(needs).toHaveLength(14);
  });

  it('P-071 (bidets) is registered as Needs data and reports not checked', () => {
    expect(FBC_P2_RULES.find((r) => r.id === 'P-071')?.type).toBe('needs_data');
    expect(notCheckedRuleIds(FBC9)).toContain('P-071');
  });

  it('P-067 reads the access size as "W x H" in inches; a size it cannot read is asked for again', () => {
    expect(parseAccessSize('12 x 12')).toEqual([12, 12]);
    expect(parseAccessSize('18" x 24"')).toEqual([18, 24]);
    expect(parseAccessSize('14 by 16 in.')).toEqual([14, 16]);
    expect(parseAccessSize('big')).toBeNull();
    const r = of(run(one('tub')({ jetted_tub: true, pump_access_size: 'big', pump_access_distance: 6 })), 'P-067');
    expect(r[0]).toMatchObject({ status: 'cannot_check', need: NEED.pumpAccessSize });
  });

  it('P-081 and P-106 leave out a tankless water heater; P-084 runs only in a garage', () => {
    const tankless = { water_heater_type: 'tankless' };
    expect(of(run(one('water_heater')(tankless)), 'P-081')).toEqual([]);
    expect(of(run(one('water_heater')(tankless), { closed_water_system: true }), 'P-106')).toEqual([]);
    expect(of(run(one('water_heater')({ equipment_location: 'attic', fuel: 'natural_gas' })), 'P-084')).toEqual([]);
    // In a Garage room, with its location not set.
    const inRoom = run([roomA(), roomB('garage'), wh({ fuel: 'natural_gas', fvir: false, platform_height: 6 }, { at: IN_B })]);
    expect(of(inRoom, 'P-084')[0]).toMatchObject({ status: 'fail', values: { measured: 6, required: 18 } });
  });

  it('existing fixtures are not asked about', () => {
    const results = run([roomA(), fixture('toilet', { status: 'existing' })]);
    for (const id of ['P-055', 'P-075', 'P-104']) expect(of(results, id), id).toEqual([]);
  });
});

describe('EZD-628 Reminders: each appears when its trigger is in the model and not otherwise (AC-EZD-628-3)', () => {
  type Case = { ids: string[]; on: () => CheckResult[]; off: () => CheckResult[]; edition?: string };
  const single = (kind: string, code?: Values) => () => run([roomA(), fixture(kind, { code })]);
  const existing = (kind: string) => () => run([roomA(), fixture(kind, { status: 'existing' })]);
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
    // EZD-662 (Q-0789): a New mixing valve, a New backflow preventer, one serving irrigation.
    { ids: ['P-076'], on: () => run([roomA(), valve('mixing')]), off: () => run([roomA(), valve('mixing', 'existing')]) },
    { ids: ['P-099'], on: () => run([roomA(), valve('avb')]), off: () => run([roomA(), valve('avb', 'existing')]) },
    {
      ids: ['P-098'],
      on: () => run([roomA(), valve('pvb', 'new', 'irrigation')]),
      off: () => run([roomA(), valve('pvb', 'new', 'potable')]),
    },
    { ids: ['P-053', 'P-054', 'P-095'], on: single('toilet'), off: existing('toilet') },
    { ids: ['P-056'], on: single('tub'), off: existing('tub') },
    { ids: ['P-059', 'P-096'], on: single('sink'), off: existing('sink') },
    { ids: ['P-061'], on: single('disposal'), off: existing('disposal') },
    { ids: ['P-063', 'P-064'], on: single('dishwasher'), off: existing('dishwasher') },
    { ids: ['P-065'], on: single('washer'), off: existing('washer') },
    { ids: ['P-107'], on: single('washer'), off: single('lavatory') },
    { ids: ['P-107'], on: single('dishwasher'), off: existing('dishwasher') },
    { ids: ['P-094'], on: single('lavatory'), off: single('toilet') },
    { ids: ['P-072', 'P-093', 'P-100', 'P-108'], on: single('toilet'), off: () => run([roomA(), fixture('range')]) },
    { ids: ['P-093'], on: () => run([roomA(), waterPoint(FIX)]), off: () => run([roomA(), fixture('range')]) },
    { ids: ['P-073'], on: single('lavatory'), off: single('toilet') },
    { ids: ['P-078'], on: single('water_heater', { water_heater_type: 'tank' }), off: single('water_heater', { water_heater_type: 'tankless' }) },
    { ids: ['P-082', 'P-083'], on: single('water_heater', { drain_pan: true }), off: single('water_heater', { drain_pan: false }) },
    { ids: ['P-085', 'P-086', 'P-087', 'P-088', 'P-089', 'P-092'], on: single('water_heater'), off: existing('water_heater') },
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
    const reminders = FBC_P2_RULES.filter((r) => r.type === 'reminder').map((r) => r.id);
    const covered = new Set([...cases.flatMap((c) => c.ids), ...NOT_CHECKED.ruleIds]);
    expect(reminders.filter((id) => !covered.has(id))).toEqual([]);
    expect(reminders).toHaveLength(38);
  });

  it('a Reminder about plumbing work as a whole is shown once; one about an object on each New one', () => {
    const results = run([roomA(), fixture('toilet'), fixture('toilet', { id: uid(399), at: { x: 20, y: 20 } })]);
    expect(of(results, 'P-093')).toHaveLength(1);
    expect(of(results, 'P-053')).toHaveLength(2);
  });

  it('P-092 (9th Edition only) is not shown in the 8th', () => {
    expect(of(run([roomA(), wh()], {}, FBC8), 'P-092')).toEqual([]);
  });
});
