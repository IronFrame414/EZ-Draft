// EZD-629 slot · Code rules: Plumbing (3 of 3): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-629 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/fbc-plumbing-3';
import { slot } from './fbc-plumbing-3';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-629 rule set slot', () => {
  it('is EZD-629\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-629');
    expect(NOT_CHECKED.ticket).toBe('EZD-629');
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
// EZD-629 (AC-EZD-629-1 to -4; vault/build/assumptions/EZD-629.md; EZD-616 to EZD-629 Settled rows in
// vault/build/assumptions/EZD-616.md): Florida Residential plumbing catalog rules P-109 to P-174. Expected numbers come
// only from each rule's catalog check text (vault/spec/code-rules.json): P-114 100 ft; P-126 lavatory 1, bathtub 2,
// water closet 3; P-139 1/4 in. per ft (2-1/2 in. and smaller), 1/8 in. per ft (3 in. and larger); P-140 1-1/2 in.
// branch 3, 2 in. branch 6, no water closets under 3 in.; P-141 3 in. at 1/4 in. per ft 42, at 1/8 in. per ft 36, no
// water closets under 3 in.; P-152 1-1/4 in. trap 5 ft, 2 in. 8 ft; P-174 lavatory 1-1/4 in., bathtub 1-1/2 in.,
// washer 2 in., shower 5.7 gpm or less 1-1/2 in., over 5.7 to 12.3 gpm 2 in. Rules with no number (P-116, P-122, P-164)
// take the present / missing or yes / no pair (EZD-616 Settled "Rules with no pass or fail number of their own").
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { roomObj, uid, wallObj, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../../server/messages/catalogs/en';
import { notCheckedRuleIds } from '../not-checked';
import { appRuleRegistry } from '../registry';
import { FBC_P3_AS_REMINDER, FBC_P3_META, FBC_P3_NEED as NEED, FBC_P3_RULES } from './fbc-plumbing-3';

type CatalogRule = { id: string; code: string; type: string; trigger: string; section_now: string; section_next: string; url: string };
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^P-(109|1[1-6]\d|17[0-4])$/.test(r.id));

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
const FIX = uid(300);
const POINT = uid(302);
const WALL = uid(303);
const SHOWER = uid(304);

const withCode = <T extends ModelObject>(o: T, code?: Values): T =>
  (code === undefined ? o : ({ ...o, data: { ...o.data, code } } as T));
// Room A (0,0)-(240,240), a bath.
const roomA = () => {
  const r = roomObj(ROOM_A, rect(240, 240), 'Room', F1);
  return { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType: 'bath' } } } as ModelObject;
};
const IN_A: Point = { x: 60, y: 60 };

type Opts = { id?: string; status?: string; code?: Values; at?: Point; axis?: Point; width?: number; depth?: number };
let next = 400;
const fixture = (kind: string, o: Opts = {}) =>
  withCode(
    {
      id: o.id ?? FIX,
      type: 'fixture',
      data: {
        geometry: { center: o.at ?? IN_A, axis: o.axis ?? { x: 1, y: 0 } },
        status: o.status ?? 'new',
        level: F1,
        attributes: { kind, width: o.width ?? 20, depth: o.depth ?? 20 },
      },
    } as unknown as ModelObject,
    o.code,
  );
// Another fixture in room A, with an id of its own.
const other = (kind: string, o: Opts = {}) => fixture(kind, { id: uid(next++), at: { x: 150, y: 150 }, ...o });
const utility = (kind: 'water' | 'drain') =>
  ({
    id: POINT,
    type: 'utility_point',
    data: {
      geometry: { point: { x: 10, y: 10 } },
      status: 'new',
      level: F1,
      attributes: { kind, volts: null, amps: null, servesObjectId: null },
    },
  }) as unknown as ModelObject;
// A 36 x 36 tile shower in room A.
const tileShower = (code?: Values) =>
  withCode(
    {
      id: SHOWER,
      type: 'tile_shower',
      data: {
        geometry: { footprint: rect(36, 36, 180, 20) },
        status: 'new',
        level: F1,
        attributes: { curb: null, panSlope: 0.25, glass: [] },
      },
    } as unknown as ModelObject,
    code,
  );
const wall = (start: Point, end: Point, status = 'existing') => {
  const w = wallObj(WALL, start, end);
  return { ...w, data: { ...w.data, status } } as ModelObject;
};

const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
// EZD-662 (Q-0789): P-143, P-165, P-166 and P-167 run on the valves (../valve-rules.test.ts) and leave the list.
const NOT_CHECKED_IDS = [
  'P-109', 'P-113', 'P-121', 'P-130', 'P-135', 'P-136', 'P-137', 'P-138', 'P-142', 'P-144', 'P-145', 'P-148',
  'P-149', 'P-150', 'P-159', 'P-160', 'P-161',
];

describe('EZD-629 Plumbing (3 of 3): every catalog rule is registered (AC-EZD-629-4)', () => {
  it('the range is P-109 to P-174: 3 Automatic, 11 Needs data and 52 Reminders, every id registered', () => {
    expect(RANGE.map((r) => r.id)).toEqual(Array.from({ length: 66 }, (_, i) => `P-${String(i + 109).padStart(3, '0')}`));
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([3, 11, 52]);
    const app = appRuleRegistry();
    const eighth = new Set(app.ruleIds(FBC8));
    const ninth = new Set(app.ruleIds(FBC9));
    // P-113: no 8th Edition section (EZD-616 Settled "Edition sentinels").
    expect(RANGE.map((r) => r.id).filter((id) => !ninth.has(id))).toEqual([]);
    expect(RANGE.map((r) => r.id).filter((id) => !eighth.has(id))).toEqual(['P-113']);
  });

  it('a test fails when a catalog id in the range has no registered rule', () => {
    const missingFrom = (ids: readonly string[]) => RANGE.map((r) => r.id).filter((id) => !ids.includes(id));
    const without = createRuleRegistry(sets.map((s) => ({ ...s, rules: s.rules.filter((r) => r.id !== 'P-140') })));
    expect(missingFrom(without.ruleIds(FBC9))).toEqual(['P-140']);
    expect(missingFrom(registry.ruleIds(FBC9))).toEqual([]);
  });

  it('each rule copies its catalog code, type, trigger, sections for both editions and url', () => {
    expect(Object.keys(FBC_P3_META)).toEqual(RANGE.map((r) => r.id));
    const byId = new Map(FBC_P3_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const rule = byId.get(c.id);
      expect(rule?.code, c.id).toBe(c.code);
      expect(FBC_P3_META[c.id]?.type, c.id).toBe(TYPE[c.type]);
      expect(rule?.type, c.id).toBe(FBC_P3_AS_REMINDER.includes(c.id) ? 'reminder' : TYPE[c.type]);
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.url, c.id).toBe(c.url);
      const sections = c.id === 'P-113' ? { [FBC9]: c.section_next } : { [FBC8]: c.section_now, [FBC9]: c.section_next };
      expect(rule?.sections, c.id).toEqual(sections);
    }
    expect(RANGE.find((r) => r.id === 'P-113')?.section_now).toBe('');
    expect([...FBC_P3_AS_REMINDER]).toEqual(['P-111', 'P-173']);
  });

  it('every rule starts not yet verified', () => {
    expect(of(run([roomA(), fixture('toilet')]), 'P-129')[0]?.unverified).toBe(true);
  });

  it('the not-checked ids are the rules whose object is not in the model, listed in the closing line and never shown', () => {
    expect([...NOT_CHECKED.ruleIds]).toEqual(NOT_CHECKED_IDS);
    expect(NOT_CHECKED.ninthEditionOnly).toEqual(['P-113']);
    expect(notCheckedRuleIds(FBC9)).toEqual(expect.arrayContaining(NOT_CHECKED_IDS));
    expect(notCheckedRuleIds(FBC8)).toEqual(expect.arrayContaining(NOT_CHECKED_IDS.filter((id) => id !== 'P-113')));
    const results = run([
      roomA(),
      fixture('toilet'),
      other('lavatory'),
      other('sink', { at: { x: 120, y: 120 } }),
      other('floor_drain', { width: 4, depth: 4 }),
      other('water_heater'),
      utility('drain'),
      wall({ x: 0, y: 0 }, { x: 240, y: 0 }, 'new'),
    ]);
    for (const id of NOT_CHECKED.ruleIds) expect(of(results, id), id).toEqual([]);
  });

  it('every value a rule names is a field the inspector or project settings show by those words', () => {
    const words = en as Record<string, unknown>;
    const project: Record<string, string> = {
      waterPipeMaterial: 'water_pipe_material',
      fireSprinklers: 'fire_sprinklers',
      buildingDrainSize: 'building_drain_size',
      buildingDrainSlope: 'building_drain_slope',
    };
    const object: Record<string, string> = {
      hotWaterRun: 'hot_water_run_length',
      drainRunLength: 'drain_run_length',
      availableFall: 'available_fall',
      branchSize: 'branch_size',
      trapToVent: 'trap_to_vent_distance',
      trapSize: 'trap_size',
      ventMethod: 'vent_method',
      showerFlow: 'shower_total_gpm',
    };
    for (const [k, words_] of Object.entries(NEED)) {
      const key = project[k] !== undefined ? `office.code_project.field.${project[k]}` : `office.code_object.field.${object[k]}`;
      expect(words[key], k).toBe(words_);
    }
  });
});

describe('EZD-629 Automatic rules: a failing and a passing fixture each (AC-EZD-629-1)', () => {
  it('P-126: no New fixture adds no load; a New lavatory adds 1 d.f.u., shown once as an information note', () => {
    expect(of(run([roomA(), fixture('lavatory', { status: 'existing' })]), 'P-126')).toEqual([]);
    const one = of(run([roomA(), fixture('lavatory')]), 'P-126');
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ status: 'fail', severity: 'note', values: { dfu: 1 } });
    // Water closet 3, lavatory 1, bathtub 2; the existing lavatory and the water heater (no d.f.u.) add nothing.
    const bath = of(
      run([
        roomA(),
        fixture('toilet'),
        other('lavatory'),
        other('tub'),
        other('lavatory', { status: 'existing' }),
        other('water_heater'),
      ]),
      'P-126',
    );
    expect(bath).toHaveLength(1);
    expect(bath[0]).toMatchObject({ severity: 'note', values: { dfu: 6 } });
  });

  it('P-126 has a title in the Check list', () => {
    expect((en as Record<string, unknown>)['office.check_panel.rule.p_126']).toBe('Added drainage load');
  });

  it('P-111 (Checklist item): each New fixture with a supply stop, tubs and showers left out, existing ones not', () => {
    const results = run([roomA(), fixture('toilet'), other('lavatory'), other('tub'), other('sink', { status: 'existing' })]);
    const shown = of(results, 'P-111');
    expect(shown).toHaveLength(2);
    expect(shown.every((r) => r.status === 'reminder')).toBe(true);
    expect(of(run([roomA(), fixture('tub'), tileShower()]), 'P-111')).toEqual([]);
  });

  it('P-173 (Checklist item): a room with two lavatories or two sinks, one New, and not with one', () => {
    const two = of(run([roomA(), fixture('lavatory'), other('lavatory', { status: 'existing' })]), 'P-173');
    expect(two).toHaveLength(1);
    expect(two[0]).toMatchObject({ status: 'reminder', objectId: ROOM_A });
    expect(of(run([roomA(), fixture('sink'), other('sink')]), 'P-173')).toHaveLength(1);
    expect(of(run([roomA(), fixture('lavatory'), other('sink')]), 'P-173')).toEqual([]);
    expect(of(run([roomA(), fixture('lavatory', { status: 'existing' }), other('lavatory', { status: 'existing' })]), 'P-173')).toEqual([]);
  });
});

describe('EZD-629 Needs data rules: a failing and a passing fixture, and the value named when missing (AC-EZD-629-1, AC-EZD-629-2)', () => {
  type Case = {
    id: string;
    make: (code?: Values) => ModelObject[];
    pass: Values;
    fail: Values;
    // The value not set, and the need it names.
    unset: Values | undefined;
    need: string;
    project?: boolean;
    // The object the missing value is listed on, when not the fixture (a project value: the anchor room).
    at?: string;
  };
  const one = (kind: string, extra: ModelObject[] = []) => (code?: Values) => [roomA(), ...extra, fixture(kind, { code })];
  const shower = (code?: Values) => [roomA(), tileShower(code)];
  // n toilets (3 d.f.u. each) for the building drain.
  const B2 = { branch_size: 2 };
  const toilets = (n: number) => () => [roomA(), ...Array.from({ length: n }, (_, i) => fixture('toilet', { id: uid(500 + i) }))];
  const cases: Case[] = [
    // 100 ft passes, 101 fails.
    { id: 'P-114', make: one('lavatory'), pass: { hot_water_run_length: 100 }, fail: { hot_water_run_length: 101 }, unset: undefined, need: NEED.hotWaterRun },
    { id: 'P-114', make: shower, pass: { hot_water_run_length: 100 }, fail: { hot_water_run_length: 101 }, unset: undefined, need: NEED.hotWaterRun, at: SHOWER },
    // PEX passes; PVC (service only) fails.
    { id: 'P-116', make: one('lavatory'), pass: { water_pipe_material: 'pex' }, fail: { water_pipe_material: 'pvc' }, unset: undefined, need: NEED.waterPipeMaterial, project: true },
    // Walls moved: no sprinklers passes; sprinklers warn.
    {
      id: 'P-122',
      make: () => [roomA(), wall({ x: 0, y: 0 }, { x: 240, y: 0 }, 'new')],
      pass: { fire_sprinklers: false },
      fail: { fire_sprinklers: true },
      unset: undefined,
      need: NEED.fireSprinklers,
      project: true,
    },
    // A lavatory (2-1/2 in. and smaller, 1/4 in. per ft): 10 ft needs 2-1/2 in. of fall; 2.4 fails.
    { id: 'P-139', make: one('lavatory'), pass: { drain_run_length: 10, available_fall: 2.5 }, fail: { drain_run_length: 10, available_fall: 2.4 }, unset: undefined, need: NEED.drainRunLength },
    // A water closet (3 in., 1/8 in. per ft): 10 ft needs 1-1/4 in.; 1.2 fails.
    { id: 'P-139', make: one('toilet'), pass: { drain_run_length: 10, available_fall: 1.25 }, fail: { drain_run_length: 10, available_fall: 1.2 }, unset: { drain_run_length: 10 }, need: NEED.availableFall },
    // New lavatory 1 + tub 2 + sink 2 + lavatory 1 = 6 d.f.u.: a 2 in. branch (6) passes, 1-1/2 in. (3) fails (the
    // others typed 2 in.).
    {
      id: 'P-140',
      make: one('lavatory', [other('tub', { code: B2 }), other('sink', { code: B2 }), other('lavatory', { code: B2 })]),
      pass: { branch_size: 2 },
      fail: { branch_size: 1.5 },
      unset: undefined,
      need: NEED.branchSize,
    },
    // A water closet on a 3 in. branch passes, on a 2-1/2 in. branch fails.
    { id: 'P-140', make: one('toilet'), pass: { branch_size: 3 }, fail: { branch_size: 2.5 }, unset: undefined, need: NEED.branchSize },
    // 14 water closets = 42 d.f.u.: a 3 in. drain at 1/4 in. per ft passes (42); at 1/8 in. per ft fails (36).
    {
      id: 'P-141',
      make: toilets(14),
      pass: { building_drain_size: 3, building_drain_slope: 0.25 },
      fail: { building_drain_size: 3, building_drain_slope: 0.125 },
      unset: undefined,
      need: NEED.buildingDrainSize,
      project: true,
    },
    // 12 water closets = 36 d.f.u. at 1/8 in. per ft passes; on a 2-1/2 in. drain fails (no water closets under 3 in.).
    {
      id: 'P-141',
      make: toilets(12),
      pass: { building_drain_size: 3, building_drain_slope: 0.125 },
      fail: { building_drain_size: 2.5, building_drain_slope: 0.25 },
      unset: { building_drain_size: 3 },
      need: NEED.buildingDrainSlope,
      project: true,
    },
    // A 1-1/4 in. trap: 5 ft passes, 5.5 fails.
    { id: 'P-152', make: one('lavatory'), pass: { trap_to_vent_distance: 5, trap_size: 1.25 }, fail: { trap_to_vent_distance: 5.5, trap_size: 1.25 }, unset: undefined, need: NEED.trapToVent },
    // A 2 in. trap: 8 ft passes, 8.5 fails.
    { id: 'P-152', make: one('washer'), pass: { trap_to_vent_distance: 8, trap_size: 2 }, fail: { trap_to_vent_distance: 8.5, trap_size: 2 }, unset: { trap_to_vent_distance: 8 }, need: NEED.trapSize },
    { id: 'P-164', make: one('lavatory'), pass: { vent_method: 'conventional' }, fail: { vent_method: 'aav' }, unset: undefined, need: NEED.ventMethod },
    // Bathtub 1-1/2 in. passes, 1-1/4 fails.
    { id: 'P-174', make: one('tub'), pass: { trap_size: 1.5 }, fail: { trap_size: 1.25 }, unset: undefined, need: NEED.trapSize },
    // Clothes washer standpipe 2 in. passes, 1-1/2 fails.
    { id: 'P-174', make: one('washer'), pass: { trap_size: 2 }, fail: { trap_size: 1.5 }, unset: undefined, need: NEED.trapSize },
    // Shower 5.7 gpm: 1-1/2 in. passes; over 5.7 gpm with 1-1/2 in. fails.
    { id: 'P-174', make: one('shower_prefab'), pass: { trap_size: 1.5, shower_total_gpm: 5.7 }, fail: { trap_size: 1.5, shower_total_gpm: 5.8 }, unset: { trap_size: 1.5 }, need: NEED.showerFlow },
    // Shower 12.3 gpm: 2 in. passes; over 12.3 gpm with 2 in. fails.
    { id: 'P-174', make: shower, pass: { trap_size: 2, shower_total_gpm: 12.3 }, fail: { trap_size: 2, shower_total_gpm: 12.4 }, unset: undefined, need: NEED.trapSize, at: SHOWER },
  ];

  it.each(cases.map((c, i) => [`${c.id} (${i})`, c] as const))('%s', (_label, c) => {
    const go = (v?: Values) => (c.project ? run(c.make(), v ?? {}) : run(c.make(v)));
    expect(of(go(c.pass), c.id), 'pass').toEqual([]);
    expect(of(go(c.fail), c.id)[0], 'fail').toMatchObject({ status: 'fail' });
    const missing = of(go(c.unset), c.id).filter((r) => r.status === 'cannot_check');
    expect(missing, 'missing').toHaveLength(1);
    expect(missing[0]).toMatchObject({ status: 'cannot_check', need: c.need });
    // A project value not set is named once, on the anchor room; an object value on the object.
    expect(missing[0]?.objectId).toBe(c.project ? ROOM_A : (c.at ?? FIX));
  });

  it('every Needs data rule in the range has a case or is not checked', () => {
    const needs = FBC_P3_RULES.filter((r) => r.type === 'needs_data').map((r) => r.id);
    const covered = new Set([...cases.map((c) => c.id), ...NOT_CHECKED.ruleIds]);
    expect(needs.filter((id) => !covered.has(id))).toEqual([]);
    expect(needs).toHaveLength(11);
  });

  it('P-136 (cleanouts) and P-150 (vent terminals) are registered as Needs data and report not checked', () => {
    for (const id of ['P-136', 'P-150']) {
      expect(FBC_P3_RULES.find((r) => r.id === id)?.type, id).toBe('needs_data');
      expect(notCheckedRuleIds(FBC9), id).toContain(id);
    }
  });

  it('measured lengths are given in inches, as the Check list prints them', () => {
    expect(of(run(one('lavatory')({ hot_water_run_length: 101 })), 'P-114')[0]?.values).toEqual({ measured: 1212, required: 1200 });
    expect(of(run(one('lavatory')({ trap_to_vent_distance: 5.5, trap_size: 1.25 })), 'P-152')[0]?.values).toEqual({ measured: 66, required: 60 });
    expect(of(run(one('lavatory')({ drain_run_length: 10, available_fall: 2.4 })), 'P-139')[0]?.values).toEqual({ measured: 2.4, required: 2.5 });
    expect(of(run(one('tub')({ trap_size: 1.25 })), 'P-174')[0]?.values).toEqual({ measured: 1.25, required: 1.5 });
  });

  it('P-140: the New d.f.u. on the floor against the typed branch: 7 d.f.u. on a 2 in. branch fails', () => {
    const seven = [roomA(), fixture('lavatory', { code: { branch_size: 2 } }), other('tub'), other('sink'), other('lavatory'), other('lavatory')];
    expect(of(run(seven), 'P-140').find((r) => r.objectId === FIX)).toMatchObject({ status: 'fail', values: { dfu: 7, maxDfu: 6 } });
    // Existing fixtures add no load.
    const existing = [roomA(), fixture('lavatory', { code: { branch_size: 1.5 } }), other('tub', { status: 'existing' }), other('toilet', { status: 'existing' })];
    expect(of(run(existing), 'P-140').find((r) => r.objectId === FIX)).toBeUndefined();
  });

  it('P-141: every live fixture counts after the remodel, existing ones too; a 2 in. drain at 1/8 in. per ft is not in the table', () => {
    const mixed = [roomA(), fixture('lavatory'), other('tub', { status: 'existing' })];
    expect(of(run(mixed, { building_drain_size: 2, building_drain_slope: 0.25 }), 'P-141')).toEqual([]);
    expect(of(run(mixed, { building_drain_size: 2, building_drain_slope: 0.125 }), 'P-141')[0]).toMatchObject({ status: 'fail' });
    // Only work that drains asks for the building drain.
    expect(of(run([roomA(), fixture('water_heater')]), 'P-141')).toEqual([]);
  });

  it('P-174: a trap larger than the typed branch it enters fails; a water closet is not asked', () => {
    expect(of(run(one('lavatory')({ trap_size: 2, branch_size: 1.5 })), 'P-174')[0]).toMatchObject({ status: 'fail', values: { trapIn: 2, drainIn: 1.5 } });
    expect(of(run(one('lavatory')({ trap_size: 1.25 })), 'P-174')).toEqual([]);
    expect(of(run(one('toilet')()), 'P-174')).toEqual([]);
    expect(of(run(one('toilet')()), 'P-152')).toEqual([]);
  });

  it('P-122 asks only when walls are moved (a New or Demo wall)', () => {
    expect(of(run([roomA(), fixture('lavatory')], { fire_sprinklers: true }), 'P-122')).toEqual([]);
    const demo = [roomA(), wall({ x: 0, y: 0 }, { x: 240, y: 0 }, 'demo')];
    expect(of(run(demo, { fire_sprinklers: true }), 'P-122')[0]).toMatchObject({ status: 'fail', objectId: ROOM_A });
  });

  it('existing fixtures are not asked about', () => {
    const results = run([roomA(), fixture('lavatory', { status: 'existing' })]);
    for (const id of ['P-114', 'P-139', 'P-140', 'P-152', 'P-164', 'P-174']) expect(of(results, id), id).toEqual([]);
  });
});

describe('EZD-629 Reminders: each appears when its trigger is in the model and not otherwise (AC-EZD-629-3)', () => {
  type Case = { ids: string[]; on: () => CheckResult[]; off: () => CheckResult[] };
  const single = (kind: string) => () => run([roomA(), fixture(kind)]);
  const existing = (kind: string) => () => run([roomA(), fixture(kind, { status: 'existing' })]);
  // Two toilets back to back across a wall: backs at (60, 64), facing opposite ways.
  const toiletPair = (axis: Point) => () =>
    run([
      roomA(),
      fixture('toilet', { at: { x: 60, y: 50 }, depth: 28 }),
      other('toilet', { at: { x: 60, y: 78 }, depth: 28, axis }),
    ]);
  // A 30 x 22 sink at (60, 60): its back edge at y = 71; a wall along y = 72, or far off at y = 200.
  const sinkBy = (wallY: number) => () =>
    run([roomA(), fixture('sink', { width: 30, depth: 22 }), wall({ x: 0, y: wallY }, { x: 240, y: wallY })]);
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
    // EZD-662 (Q-0789): a New backwater valve; a New air admittance valve (P-167 for the dwelling; a Demo one is gone).
    { ids: ['P-143'], on: () => run([roomA(), valve('backwater')]), off: () => run([roomA(), valve('backwater', 'existing')]) },
    { ids: ['P-165', 'P-166'], on: () => run([roomA(), valve('aav')]), off: () => run([roomA(), valve('aav', 'existing')]) },
    { ids: ['P-167'], on: () => run([roomA(), valve('aav')]), off: () => run([roomA(), fixture('toilet'), valve('aav', 'demo')]) },
    { ids: ['P-110', 'P-112', 'P-115', 'P-118'], on: single('toilet'), off: existing('toilet') },
    { ids: ['P-110', 'P-112', 'P-115', 'P-118'], on: () => run([roomA(), utility('water')]), off: () => run([roomA(), fixture('range')]) },
    {
      ids: ['P-119'],
      on: () => run([roomA(), fixture('lavatory')], { water_pipe_material: 'cpvc' }),
      off: () => run([roomA(), fixture('lavatory')], { water_pipe_material: 'pex' }),
    },
    { ids: ['P-120'], on: single('lavatory'), off: existing('lavatory') },
    {
      ids: ['P-123', 'P-124', 'P-125', 'P-127', 'P-131', 'P-132', 'P-133', 'P-134', 'P-147', 'P-163'],
      on: single('lavatory'),
      off: single('water_heater'),
    },
    { ids: ['P-123', 'P-133', 'P-147'], on: () => run([roomA(), utility('drain')]), off: existing('lavatory') },
    { ids: ['P-117'], on: single('refrigerator'), off: existing('refrigerator') },
    { ids: ['P-128'], on: toiletPair({ x: -1, y: 0 }), off: toiletPair({ x: 1, y: 0 }) },
    { ids: ['P-129'], on: single('toilet'), off: existing('toilet') },
    { ids: ['P-146', 'P-151', 'P-172'], on: single('toilet'), off: single('water_heater') },
    { ids: ['P-153', 'P-154', 'P-168', 'P-169', 'P-171'], on: single('lavatory'), off: single('toilet') },
    // EZD-661: trap seal protection on a New floor drain.
    { ids: ['P-170'], on: single('floor_drain'), off: existing('floor_drain') },
    {
      ids: ['P-155'],
      on: () => run([roomA(), fixture('lavatory'), other('lavatory')]),
      off: () => run([roomA(), fixture('lavatory'), other('sink')]),
    },
    {
      ids: ['P-156', 'P-157', 'P-158'],
      on: () => run([roomA(), fixture('toilet'), other('lavatory'), tileShower()]),
      off: () => run([roomA(), fixture('toilet'), other('lavatory')]),
    },
    { ids: ['P-162'], on: sinkBy(200), off: sinkBy(72) },
  ];

  it.each(cases.map((c, i) => [`${i}: ${c.ids.join(', ')}`, c] as const))('%s', (_label, c) => {
    const on = c.on();
    const off = c.off();
    for (const id of c.ids) {
      const shown = of(on, id);
      expect(shown.length, id).toBeGreaterThanOrEqual(1);
      expect(shown[0], id).toMatchObject({ status: 'reminder' });
      expect(of(off, id), id).toEqual([]);
    }
  });

  it('every Reminder has a trigger case or is not checked', () => {
    const reminders = FBC_P3_RULES.filter((r) => r.type === 'reminder' && !FBC_P3_AS_REMINDER.includes(r.id)).map((r) => r.id);
    const covered = new Set([...cases.flatMap((c) => c.ids), ...NOT_CHECKED.ruleIds]);
    expect(reminders.filter((id) => !covered.has(id))).toEqual([]);
    expect(reminders).toHaveLength(52);
  });

  it('a Reminder about plumbing work as a whole is shown once; one about an object on each New one', () => {
    const results = run([roomA(), fixture('toilet'), other('toilet')]);
    expect(of(results, 'P-123')).toHaveLength(1);
    expect(of(results, 'P-146')).toHaveLength(1);
    expect(of(results, 'P-129')).toHaveLength(2);
  });

  it('P-162 gives none when no wall is drawn on the sink\'s floor', () => {
    expect(of(run([roomA(), fixture('sink', { width: 30, depth: 22 })]), 'P-162')).toEqual([]);
  });

  it('P-113 (9th Edition only) is not registered in the 8th', () => {
    expect(registry.ruleIds(FBC8)).not.toContain('P-113');
    expect(registry.ruleIds(FBC9)).toContain('P-113');
  });
});
