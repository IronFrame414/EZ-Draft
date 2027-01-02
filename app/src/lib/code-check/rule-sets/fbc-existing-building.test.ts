// EZD-618 slot · Code rules: Existing Building (1 of 1): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-618 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { RuleSet } from '@ezdraft/geometry';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../../server/messages/catalogs/en';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { notCheckedRuleIds } from '../not-checked';
import { NOT_CHECKED } from '../not-checked/fbc-existing-building';
import { appRuleRegistry } from '../registry';
import {
  FBC_EB_AS_REMINDER,
  FBC_EB_META,
  FBC_EB_NEED as NEED,
  FBC_EB_RULES,
  slot,
} from './fbc-existing-building';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-618 rule set slot', () => {
  it('is EZD-618\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-618');
    expect(NOT_CHECKED.ticket).toBe('EZD-618');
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
// EZD-618 (AC-EZD-618-1 to -4; vault/build/assumptions/EZD-618.md; EZD-616 to EZD-629 Settled rows in
// vault/build/assumptions/EZD-616.md): Florida Existing Building catalog rules EB-001 to EB-060. Expected numbers come
// only from each rule's catalog check text (vault/spec/code-rules.json), its note where the check text has none, and
// the Settled rows: EB-003/010/023 50 percent; EB-016 1.6 gpf; EB-025 24 in. and 72 in.; EB-032/033 25 percent, EB-032
// 2002 (note), EB-033 September 1, 1994; EB-038 7 ft (84 in.); EB-047 two duplex or one plus a light, EB-048 two, EB-049
// one on its own circuit; EB-054 R3-038's 4 percent; EB-060 4 sq ft, 22 in., 20 in. Levels (EZD-620 Settled row): 50 %
// exactly is Level 2, 50 % + 1 SF is Level 3.
//
// The house: room A (0,0)-(120,120), 100 SF, with walls 1 to 4 (wall 1 along y = 0, outward to y < 0), 96" high; room B
// (240,0), 100 SF (Level 2 when A is the work area) or 120" x 118.8" = 99 SF (Level 3). Level 1: no wall, door or
// window New or Demo.

type CatalogRule = {
  id: string;
  code: string;
  type: string;
  trigger: string;
  section_now: string;
  section_next: string;
  url: string;
};
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^EB-0\d\d$/.test(r.id));

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(sets);
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

// Fixtures.
const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const ROOM_A = uid(100);
const ROOM_B = uid(101);
const W1 = uid(1);
const W3 = uid(3);
const WIN = uid(200);
const WIN2 = uid(201);
const DOOR = uid(202);
const DEV = uid(300);
const DEV2 = uid(301);
const FIX = uid(400);
const PANEL = uid(500);
const C1 = uid(600);
const C2 = uid(601);

const withCode = <T extends ModelObject>(o: T, code?: Values): T =>
  (code === undefined ? o : ({ ...o, data: { ...o.data, code } } as T));

type Level = 1 | 2 | 3;
type HouseOpts = {
  level?: Level;
  a?: string | null;
  b?: string | null;
  height?: number;
  bearing1?: boolean;
  wall1?: string;
};
// Level 2 and 3 make wall 1 New (room A is the work area); Level 3 makes room B 99 SF.
function house(o: HouseOpts = {}): ModelObject[] {
  const level = o.level ?? 2;
  const ws = chain(1, rect(120, 120), 'right').map((w) => {
    const first = w.id === W1;
    return {
      ...w,
      data: {
        ...w.data,
        status: first ? (o.wall1 ?? (level === 1 ? 'existing' : 'new')) : 'existing',
        attributes: { ...w.data.attributes, height: o.height ?? 96, bearing: first ? (o.bearing1 ?? false) : false },
      },
    } as ModelObject;
  });
  const room = (id: string, ring: Point[], roomType: string | null): ModelObject => {
    const r = roomObj(id, ring, 'Room');
    return { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType } } } as ModelObject;
  };
  return [
    ...ws,
    room(ROOM_A, rect(120, 120), o.a === undefined ? 'bedroom' : o.a),
    room(ROOM_B, level === 3 ? rect(120, 118.8, 240, 0) : rect(120, 120, 240, 0), o.b === undefined ? 'living' : o.b),
  ];
}

const device = (id: string, kind: string, point: Point, o: { status?: string; circuit?: string | null; code?: Values } = {}) =>
  withCode(
    {
      id,
      type: 'device',
      data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes: { kind, circuit: o.circuit ?? null } },
    } as unknown as ModelObject,
    o.code,
  );
const IN_A: Point = { x: 30, y: 60 };
const IN_A2: Point = { x: 90, y: 60 };
const IN_B: Point = { x: 300, y: 60 };

const fixture = (id: string, kind: string, o: { status?: string; code?: Values; at?: Point } = {}) =>
  withCode(
    {
      id,
      type: 'fixture',
      data: {
        geometry: { center: o.at ?? { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
        status: o.status ?? 'new',
        level: F1,
        attributes: { kind, width: 20, depth: 20 },
      },
    } as unknown as ModelObject,
    o.code,
  );
const hvac = (id: string, kind: string, status = 'new') =>
  ({
    id,
    type: 'hvac',
    data: { geometry: { center: { x: 60, y: 60 }, axis: { x: 1, y: 0 } }, status, level: F1, attributes: { kind } },
  }) as unknown as ModelObject;

function opening(
  id: string,
  kind: 'door' | 'window',
  host: string,
  center: Point,
  o: { status?: string; code?: Values; sill?: number; height?: number; impact?: string } = {},
): ModelObject {
  return withCode(
    {
      id,
      type: 'opening',
      data: {
        geometry: { center, hostWallId: host, axis: null },
        status: o.status ?? 'new',
        level: F1,
        attributes: {
          kind,
          width: 36,
          height: o.height ?? (kind === 'door' ? 80 : 48),
          roughOpening: { width: 38, height: 50 },
          sillHeight: o.sill ?? (kind === 'door' ? 0 : 36),
          swing: kind === 'door' ? 'left' : null,
          hand: kind === 'door' ? 'left' : null,
          impactRating: o.impact ?? 'not_rated',
          shutterType: null,
          roughOpeningMode: 'auto',
        },
      },
    } as unknown as ModelObject,
    o.code,
  );
}
// A window in room A's south wall (wall 1, outward), and one in its north wall (wall 3).
const windowA = (o: Parameters<typeof opening>[4] = {}) => opening(WIN, 'window', W1, { x: 60, y: -2 }, o);
const northWindow = (o: Parameters<typeof opening>[4] = {}) =>
  opening(WIN2, 'window', W3, { x: 60, y: 122 }, { status: 'existing', ...o });

const pin = (kind: string) =>
  ({
    id: uid(700),
    type: 'pin',
    data: { geometry: { point: IN_A }, status: 'existing', level: F1, attributes: { kind, photoFileId: null } },
  }) as unknown as ModelObject;
const circuit = (id: string, status = 'new') =>
  ({
    id,
    type: 'circuit',
    data: {
      status,
      level: F1,
      attributes: { panel: PANEL, space: 1, poles: 1, name: 'C', breaker: 20, protection: null, dedicated: false, load: 0 },
    },
  }) as unknown as ModelObject;
const panel = (status = 'new') =>
  ({
    id: PANEL,
    type: 'panel',
    data: {
      geometry: { point: IN_A },
      status,
      level: F1,
      attributes: { name: 'Panel', parentPanel: null, serviceSize: null, mainBreaker: null, spaces: null },
    },
  }) as unknown as ModelObject;
const beam = () =>
  ({
    id: uid(800),
    type: 'beam',
    data: {
      geometry: { roomId: ROOM_A, shift: { x: 0, y: 0 } },
      status: 'new',
      level: F1,
      attributes: {
        placement: 'on_flat',
        heightAff: 84,
        match: 'custom',
        matchRoomId: null,
        width: 6,
        height: 8,
        layout: { by: 'spacing', spacing: 24 },
        length: null,
        direction: 'across_ridge',
        endDetail: 'square',
      },
    },
  }) as unknown as ModelObject;

const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };

describe('EZD-618 Existing Building: every catalog rule is registered (AC-EZD-618-4)', () => {
  it('the range is EB-001 to EB-060: 16 Automatic, 14 Needs data and 30 Reminders, every id registered', () => {
    expect(RANGE.map((r) => r.id)).toEqual(Array.from({ length: 60 }, (_, i) => `EB-${String(i + 1).padStart(3, '0')}`));
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([16, 14, 30]);
    const app = appRuleRegistry();
    const eighth = new Set(app.ruleIds(FBC8));
    const ninth = new Set(app.ruleIds(FBC9));
    expect(RANGE.map((r) => r.id).filter((id) => !eighth.has(id))).toEqual([]);
    // EB-015 is deleted in the 9th Edition (its edition_difference), so it is registered for the 8th only.
    expect(RANGE.map((r) => r.id).filter((id) => !ninth.has(id))).toEqual(['EB-015']);
  });

  it('each rule copies its catalog code, type, trigger, sections and url', () => {
    expect(Object.keys(FBC_EB_META)).toEqual(RANGE.map((r) => r.id));
    const byId = new Map(FBC_EB_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const meta = FBC_EB_META[c.id];
      const rule = byId.get(c.id);
      expect(meta?.type, c.id).toBe(TYPE[c.type]);
      expect(rule?.code, c.id).toBe(c.code);
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.url, c.id).toBe(c.url);
      const sections = c.id === 'EB-015' ? { [FBC8]: c.section_now } : { [FBC8]: c.section_now, [FBC9]: c.section_next };
      expect(rule?.sections, c.id).toEqual(sections);
      // The engine lists only a Reminder in the Checklist group: the classifier and checklist rules are registered so.
      expect(rule?.type, c.id).toBe(FBC_EB_AS_REMINDER.includes(c.id) ? 'reminder' : TYPE[c.type]);
    }
    expect([...FBC_EB_AS_REMINDER]).toEqual(['EB-004', 'EB-017', 'EB-018', 'EB-019', 'EB-020', 'EB-050', 'EB-053']);
    expect(FBC_EB_AS_REMINDER.every((id) => FBC_EB_META[id]?.type === 'automatic')).toBe(true);
  });

  it('every rule starts not yet verified', () => {
    const r = of(run([...house({ level: 2 }), fixture(FIX, 'toilet', { code: { gallons_per_flush: 3 } })]), 'EB-016');
    expect(r[0]?.unverified).toBe(true);
  });

  it('the not-checked ids are the rules whose object cannot be drawn, listed in the closing line and never shown', () => {
    // EZD-646 (Q-0789): EB-041 runs on the Existing stair (stair-rules.test.ts).
    // EZD-648 (Q-0789): EB-039 and EB-042 run on guards, lofts and stairs.
    // EZD-670 (Q-0791): EB-034 appears on a Porch or lanai or Sunroom room (Reminder cases), so the list is empty.
    expect([...NOT_CHECKED.ruleIds]).toEqual([]);
    const listed = new Set(notCheckedRuleIds(FBC9));
    for (const id of NOT_CHECKED.ruleIds) expect(listed.has(id), id).toBe(true);
    const results = run([...house({ level: 3 }), windowA(), device(DEV, 'receptacle_duplex', IN_A)], {
      change_of_use: true,
    });
    for (const id of NOT_CHECKED.ruleIds) expect(of(results, id), id).toEqual([]);
  });

  it('every value a rule names is a field the inspector or project settings show by those words', () => {
    const words = en as Record<string, unknown>;
    const object: Record<string, string> = {
      alarmPower: 'alarm_power',
      gallonsPerFlush: 'gallons_per_flush',
      replacement: 'replacement_in_existing_opening',
      sillAboveGrade: 'sill_height_above_grade',
      requiredDesignPressure: 'required_design_pressure',
      designPressureRating: 'design_pressure_rating',
      productApproval: 'product_approval',
      glazedArea: 'glazed_area',
      netClearOpening: 'net_clear_opening',
      netClearHeight: 'net_clear_height',
      netClearWidth: 'net_clear_width',
    };
    const project: Record<string, string> = {
      floodZone: 'flood_zone',
      renovationCost: 'renovation_cost',
      assessedValue: 'assessed_value',
      yearBuilt: 'year_built',
      windBorneDebris: 'wind_borne_debris',
      county: 'county',
      priorGlazing: 'glazing_replaced_prior_12_months',
    };
    for (const [k, f] of Object.entries(object))
      expect(words[`office.code_object.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
    for (const [k, f] of Object.entries(project))
      expect(words[`office.code_project.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
    expect(words['office.electrical.schedule.col.circuit']).toBe(NEED.circuit);
  });
});

describe('EZD-618 alteration level and work area (EB-004, EB-017 to EB-020): on either side of the boundary (AC-EZD-618-1)', () => {
  const shown = (objects: ModelObject[]) => {
    const results = run(objects);
    return ['EB-004', 'EB-017', 'EB-018', 'EB-019', 'EB-020'].filter((id) => of(results, id).length > 0);
  };

  it('Level 1 (a New toilet only) shows EB-018; no work area, so no EB-004 or EB-017', () => {
    expect(shown([...house({ level: 1 }), fixture(FIX, 'toilet')])).toEqual(['EB-018']);
  });

  it('a work area of 50 % exactly is Level 2 (EB-019); 50 % + 1 SF is Level 3 (EB-020)', () => {
    expect(shown(house({ level: 2 }))).toEqual(['EB-004', 'EB-017', 'EB-019']);
    expect(shown(house({ level: 3 }))).toEqual(['EB-004', 'EB-017', 'EB-020']);
  });

  it('nothing altered shows none of them', () => {
    expect(shown(house({ level: 1 }))).toEqual([]);
  });

  it('each is one Checklist item on the anchor room, never a warning', () => {
    const r = of(run(house({ level: 2 })), 'EB-019');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'reminder', objectId: ROOM_A });
  });
});

describe('EZD-618 Automatic and Needs data rules: a failing and a passing fixture (AC-EZD-618-1); a value not set gives cannot-check naming it (AC-EZD-618-2)', () => {
  const flood = (project: Values) => run(house({ level: 2 }), project);

  it('EB-003, EB-010, EB-023: in a flood zone, cost 50 % of the structure value warns; less passes; zone X passes', () => {
    const base = { flood_zone: 'ae', renovation_cost: 50000, assessed_value: 100000 };
    for (const id of ['EB-003', 'EB-010', 'EB-023']) {
      expect(of(flood(base), id), id).toEqual([
        expect.objectContaining({ status: 'fail', severity: 'warning', objectId: ROOM_A }),
      ]);
      expect(of(flood({ ...base, renovation_cost: 49999 }), id), id).toEqual([]);
      expect(of(flood({ ...base, flood_zone: 'x' }), id), id).toEqual([]);
      expect(of(flood({}), id)[0], id).toMatchObject({ status: 'cannot_check', need: NEED.floodZone });
      expect(of(flood({ flood_zone: 'ae' }), id)[0]?.need, id).toBe(NEED.renovationCost);
      expect(of(flood({ flood_zone: 'ae', renovation_cost: 1 }), id)[0]?.need, id).toBe(NEED.assessedValue);
    }
    // EB-003 excludes historic structures that keep the designation; R322 still applies under EB-010 and EB-023.
    const historic = flood({ ...base, historic_designation: true });
    expect(of(historic, 'EB-003')).toEqual([]);
    expect(of(historic, 'EB-010')).toHaveLength(1);
  });

  it('EB-011: replacement glass over 9 sq ft low in the wall is safety glazing (R3-068); jalousies are excepted', () => {
    const glass = (code: Values) => of(run([...house(), windowA({ sill: 10, code })]), 'EB-011');
    const replaced = { replacement_in_existing_opening: true, glazed_area: 10 };
    expect(glass({ ...replaced, glazing_type: 'annealed' })[0]).toMatchObject({
      status: 'fail',
      values: { glazingType: 'annealed', location: 'R3-068' },
    });
    expect(glass({ ...replaced, glazing_type: 'tempered' })).toEqual([]);
    expect(glass({ ...replaced, glazing_type: 'annealed', window_type: 'jalousie' })).toEqual([]);
    expect(glass(replaced)[0]).toMatchObject({ status: 'cannot_check', need: 'Glazing type' });
    // Not flagged as a replacement: EB-011 does not ask (R3-068 does).
    expect(glass({ glazed_area: 10, glazing_type: 'annealed' })).toEqual([]);
  });

  it('EB-012: a New sealed-battery smoke alarm warns on a Level 2 project and passes on Level 1; hard-wired passes', () => {
    const alarm = (level: Level, power?: string) =>
      of(
        run([
          ...house({ level }),
          device(DEV, 'smoke_detector', IN_A, { code: power === undefined ? undefined : { alarm_power: power } }),
        ]),
        'EB-012',
      );
    expect(alarm(2, 'sealed_10_year_battery')[0]).toMatchObject({ status: 'fail', values: { level: 2 } });
    expect(alarm(1, 'sealed_10_year_battery')).toEqual([]);
    expect(alarm(2, 'hardwired_battery_backup')).toEqual([]);
    expect(alarm(1)[0]).toMatchObject({ status: 'cannot_check', need: NEED.alarmPower });
  });

  it('EB-016: a New water closet over 1.6 gpf warns; 1.6 passes', () => {
    const wc = (gpf?: number) =>
      of(run([...house(), fixture(FIX, 'toilet', { code: gpf === undefined ? undefined : { gallons_per_flush: gpf } })]), 'EB-016');
    expect(wc(1.6)).toEqual([]);
    expect(wc(1.7)[0]).toMatchObject({ status: 'fail', values: { gallonsPerFlush: 1.7, maxGallonsPerFlush: 1.6 } });
    expect(wc()[0]).toMatchObject({ status: 'cannot_check', need: NEED.gallonsPerFlush });
  });

  it('EB-025: a replacement window under 24 in. off the floor and more than 72 in. above grade warns; 72 in. passes', () => {
    const fall = (code: Values, sill = 18) => of(run([...house(), windowA({ sill, code })]), 'EB-025');
    const replaced = { replacement_in_existing_opening: true, window_type: 'casement' };
    expect(fall({ ...replaced, sill_height_above_grade: 73 })[0]).toMatchObject({
      status: 'fail',
      values: { sillHeight: 18, aboveGrade: 73 },
    });
    expect(fall({ ...replaced, sill_height_above_grade: 72 })).toEqual([]);
    expect(fall({ ...replaced, sill_height_above_grade: 73 }, 24)).toEqual([]);
    expect(fall({ ...replaced, window_type: 'fixed', sill_height_above_grade: 73 })).toEqual([]);
    expect(fall(replaced)[0]).toMatchObject({ status: 'cannot_check', need: NEED.sillAboveGrade });
    expect(fall({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.replacement });
  });

  it('EB-026: a replacement bedroom window of another operating style warns; the same style passes', () => {
    const escape = (code: Values) => of(run([...house({ a: 'bedroom' }), windowA({ code })]), 'EB-026');
    const replaced = { replacement_in_existing_opening: true, old_window_type: 'double_hung' };
    expect(escape({ ...replaced, window_type: 'casement' })[0]).toMatchObject({
      status: 'fail',
      values: { oldType: 'double_hung', newType: 'casement' },
    });
    expect(escape({ ...replaced, window_type: 'double_hung' })).toEqual([]);
    expect(escape({ replacement_in_existing_opening: true })[0]).toMatchObject({
      status: 'cannot_check',
      need: 'Old window type',
    });
  });

  it('EB-031: a replacement window rated under its required design pressure warns; equal with an approval passes', () => {
    const wind = (code: Values) => of(run([...house(), windowA({ code })]), 'EB-031');
    expect(wind({ required_design_pressure: 40, design_pressure_rating: 35 })[0]).toMatchObject({
      status: 'fail',
      values: { ratingPsf: 35, requiredPsf: 40 },
    });
    expect(wind({ required_design_pressure: 40, design_pressure_rating: 40, product_approval: 'FL1234' })).toEqual([]);
    expect(wind({ required_design_pressure: 40, design_pressure_rating: 40 })[0]?.need).toBe(NEED.productApproval);
    expect(wind({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.requiredDesignPressure });
  });

  // A New replacement window of 10 sq ft with an existing 20 or 30 sq ft window: 10 / 30 = 33 % warns, 10 / 40 = 25 %
  // passes ("25 percent or less").
  const glazing = (existingSqFt: number | undefined, project: Values, o: { impact?: string; flagged?: boolean } = {}) =>
    run(
      [
        ...house(),
        windowA({
          impact: o.impact,
          code: { replacement_in_existing_opening: o.flagged ?? true, glazed_area: 10 },
        }),
        northWindow({ code: existingSqFt === undefined ? {} : { glazed_area: existingSqFt } }),
      ],
      project,
    );

  it('EB-032: pre-FBC, wind-borne debris region: replaced glazing over 25 % without protection warns; 25 % passes', () => {
    const p = { year_built: 1990, wind_borne_debris: true, glazing_replaced_prior_12_months: 0 };
    expect(of(glazing(20, p), 'EB-032')).toEqual([
      expect.objectContaining({
        status: 'fail',
        objectId: ROOM_A,
        values: { replacedSqFt: 10, totalSqFt: 30, percent: 33.33 },
      }),
    ]);
    expect(of(glazing(30, p), 'EB-032')).toEqual([]);
    expect(of(glazing(20, p, { impact: 'impact_rated' }), 'EB-032')).toEqual([]);
    expect(of(glazing(20, { ...p, glazing_replaced_prior_12_months: 5 }), 'EB-032')[0]?.values).toMatchObject({
      replacedSqFt: 15,
    });
    expect(of(glazing(20, { ...p, year_built: 2002 }), 'EB-032')).toEqual([]);
    expect(of(glazing(20, { ...p, wind_borne_debris: false }), 'EB-032')).toEqual([]);
    expect(of(glazing(20, { ...p, county: 'Broward' }), 'EB-032')).toEqual([]);
    expect(of(glazing(20, p, { flagged: false }), 'EB-032')).toEqual([]);
  });

  it('AC-EZD-618-2 EB-032: each value not set is named, an opening’s on the opening', () => {
    const p = { year_built: 1990, wind_borne_debris: true, glazing_replaced_prior_12_months: 0 };
    expect(of(glazing(20, {}), 'EB-032')[0]).toMatchObject({ status: 'cannot_check', need: NEED.yearBuilt });
    expect(of(glazing(20, { year_built: 1990 }), 'EB-032')[0]?.need).toBe(NEED.windBorneDebris);
    expect(of(glazing(20, { ...p, glazing_replaced_prior_12_months: undefined }), 'EB-032')[0]?.need).toBe(
      NEED.priorGlazing,
    );
    expect(of(glazing(undefined, p), 'EB-032')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: NEED.glazedArea, objectId: WIN2 }),
    ]);
  });

  it('EB-033: HVHZ, built before September 1, 1994: replaced glazing over 25 % warns; 25 % passes; 1994 or later passes', () => {
    const p = { county: 'Miami-Dade', year_built: 1993, glazing_replaced_prior_12_months: 0 };
    expect(of(glazing(20, p), 'EB-033')[0]).toMatchObject({ status: 'fail', values: { percent: 33.33 } });
    expect(of(glazing(30, p), 'EB-033')).toEqual([]);
    expect(of(glazing(20, { ...p, year_built: 1994 }), 'EB-033')).toEqual([]);
    expect(of(glazing(20, { ...p, county: 'Lee' }), 'EB-033')).toEqual([]);
    expect(of(glazing(20, {}), 'EB-033')[0]).toMatchObject({ status: 'cannot_check', need: NEED.county });
    expect(of(glazing(20, { county: 'Broward' }), 'EB-033')[0]?.need).toBe(NEED.yearBuilt);
  });

  it('EB-038: a newly created bedroom on a Level 2 project with an 83 in. ceiling warns; 84 in. passes', () => {
    const ceiling = (height: number, a: string | null = 'bedroom', level: Level = 2) =>
      of(run(house({ level, a, height })), 'EB-038');
    expect(ceiling(83)[0]).toMatchObject({ status: 'fail', values: { measured: 83, required: 84 } });
    expect(ceiling(84)).toEqual([]);
    expect(ceiling(83, null)[0]).toMatchObject({ status: 'cannot_check', need: NEED.roomType });
    expect(ceiling(83, 'bath')).toEqual([]);
    // Level 1: no New wall, so no newly created room.
    expect(ceiling(83, 'bedroom', 1)).toEqual([]);
  });

  it('EB-040: on a Level 2 project a bedroom with no smoke alarm warns; one with an alarm passes; Level 1 does not ask', () => {
    expect(of(run(house({ level: 2, a: 'living', b: 'bedroom' })), 'EB-040')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_B, severity: 'warning' }),
    ]);
    expect(
      of(run([...house({ level: 2, a: 'living', b: 'bedroom' }), device(DEV, 'smoke_detector', IN_B)]), 'EB-040'),
    ).toEqual([]);
    expect(of(run([...house({ level: 1, b: 'bedroom' }), fixture(FIX, 'toilet')]), 'EB-040')).toEqual([]);
    // With no bedroom typed, the dwelling has one alarm or not (on the anchor room).
    expect(of(run(house({ level: 2, a: 'living', b: 'living' })), 'EB-040')[0]?.objectId).toBe(ROOM_A);
    expect(
      of(run([...house({ level: 2, a: 'living', b: 'living' }), device(DEV, 'smoke_co_detector', IN_B)]), 'EB-040'),
    ).toEqual([]);
  });

  it('EB-047: a work-area bedroom with one duplex receptacle warns; two, or one and a light, pass', () => {
    const outlets = (objects: ModelObject[], a: string | null = 'bedroom', level: Level = 2) =>
      of(run([...house({ level, a }), ...objects]), 'EB-047');
    const one = device(DEV, 'receptacle_duplex', IN_A);
    expect(outlets([one])[0]).toMatchObject({ status: 'fail', values: { receptacles: 1, lights: 0 } });
    expect(outlets([one, device(DEV2, 'receptacle_duplex', IN_A2)])).toEqual([]);
    expect(outlets([one, device(DEV2, 'recessed_light', IN_A2)])).toEqual([]);
    expect(outlets([one], null)[0]).toMatchObject({ status: 'cannot_check', need: NEED.roomType });
    expect(outlets([one], 'bedroom', 1)).toEqual([]);
    // Room B is not in the work area.
    expect(of(run([...house({ level: 2, b: 'bedroom' })]), 'EB-047').map((r) => r.objectId)).toEqual([ROOM_A]);
  });

  it('EB-048: a work-area kitchen with one duplex receptacle warns; two pass', () => {
    const kitchen = (n: number) =>
      of(
        run([
          ...house({ a: 'kitchen' }),
          ...[DEV, DEV2].slice(0, n).map((id, i) => device(id, 'receptacle_duplex', i === 0 ? IN_A : IN_A2)),
        ]),
        'EB-048',
      );
    expect(kitchen(1)[0]).toMatchObject({ status: 'fail', values: { receptacles: 1, required: 2 } });
    expect(kitchen(2)).toEqual([]);
  });

  it('EB-049: a work-area laundry receptacle on its own circuit passes; any other device on the circuit warns; none warns', () => {
    const laundry = (objects: ModelObject[]) => of(run([...house({ a: 'laundry' }), ...objects]), 'EB-049');
    expect(laundry([])[0]).toMatchObject({ status: 'fail', values: { receptacles: 0 } });
    expect(laundry([circuit(C1), device(DEV, 'receptacle_duplex', IN_A, { circuit: C1 })])).toEqual([]);
    expect(
      laundry([
        circuit(C1),
        device(DEV, 'receptacle_duplex', IN_A, { circuit: C1 }),
        device(DEV2, 'receptacle_duplex', IN_B, { circuit: C1 }),
      ])[0],
    ).toMatchObject({ status: 'fail', values: { independentCircuit: false } });
    // A light in the laundry itself on the receptacle's circuit: the circuit is not independent (Settled row 4).
    expect(
      laundry([
        circuit(C1),
        device(DEV, 'receptacle_duplex', IN_A, { circuit: C1 }),
        device(DEV2, 'recessed_light', IN_A, { circuit: C1 }),
      ])[0],
    ).toMatchObject({ status: 'fail', values: { independentCircuit: false } });
    expect(laundry([device(DEV, 'receptacle_duplex', IN_A)])).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: NEED.circuit, objectId: DEV }),
    ]);
  });

  it('EB-051: a work-area bath with no lighting outlet warns; one passes', () => {
    const bath = (objects: ModelObject[]) => of(run([...house({ a: 'bath' }), ...objects]), 'EB-051');
    expect(bath([])[0]).toMatchObject({ status: 'fail', values: { lights: 0 } });
    expect(bath([device(DEV, 'recessed_light', IN_A)])).toEqual([]);
  });

  it('EB-052: a work-area closet holding a water heater with no lighting outlet warns; a light passes; no equipment, none', () => {
    const closet = (objects: ModelObject[]) => of(run([...house({ a: 'closet' }), ...objects]), 'EB-052');
    const wh = fixture(FIX, 'water_heater', { status: 'existing' });
    expect(closet([wh])[0]).toMatchObject({ status: 'fail', values: { lights: 0 } });
    expect(closet([wh, device(DEV, 'recessed_light', IN_A)])).toEqual([]);
    expect(closet([])).toEqual([]);
  });

  it('EB-054: a reconfigured bedroom with 3 sq ft openable (under 4 % of 100 SF) warns; 4 sq ft or an exhaust fan passes', () => {
    const vent = (code: Values, objects: ModelObject[] = []) =>
      of(run([...house({ a: 'bedroom' }), windowA({ code }), ...objects]), 'EB-054');
    expect(vent({ openable_area: 3 })[0]).toMatchObject({ status: 'fail', objectId: ROOM_A });
    expect(vent({ openable_area: 4 })).toEqual([]);
    expect(vent({ openable_area: 3 }, [hvac(uid(900), 'exhaust_fan')])).toEqual([]);
    // R3-038 asks the window for its openable area; EB-054 names it there too.
    expect(vent({})).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Openable area', objectId: WIN }),
    ]);
    // Not habitable: R3-038 does not check a bath, and neither does EB-054.
    expect(of(run([...house({ a: 'bath' }), windowA({ code: { openable_area: 0 } })]), 'EB-054')).toEqual([]);
  });

  it('EB-060: under a change of occupancy an existing bedroom window of 3.9 sq ft warns; 4 sq ft, 22 in. by 20 in. passes', () => {
    const escape = (code: Values, project: Values = { change_of_use: true }) =>
      of(run([...house({ level: 1, a: 'bedroom' }), northWindow({ code })], project), 'EB-060');
    const full = { net_clear_opening: 4, net_clear_height: 22, net_clear_width: 20 };
    expect(escape({ ...full, net_clear_opening: 3.9 })[0]).toMatchObject({
      status: 'fail',
      values: { netClearSqFt: 3.9, requiredSqFt: 4 },
    });
    expect(escape({ ...full, net_clear_height: 21 })[0]?.status).toBe('fail');
    expect(escape(full)).toEqual([]);
    expect(escape({ net_clear_opening: 4 })).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: NEED.netClearHeight, objectId: WIN2 }),
    ]);
    expect(escape({})[0]?.need).toBe(NEED.netClearOpening);
    expect(escape({ ...full, net_clear_opening: 3.9 }, {})).toEqual([]);
  });

  // EZD-646 (Q-0789): EB-041 runs on the Existing stair (stair-rules.test.ts). EZD-648 (Q-0789): the guards' EB-039
  // and EB-042 run (guard-ramp-loft-rules.test.ts); with no guard, loft or stair drawn they give nothing.
  it('EB-039, EB-042 (guards) run since EZD-648: no result without a guard, loft or stair, not named as not checked', () => {
    const results = run(house({ level: 3 }), { change_of_use: true });
    for (const id of ['EB-039', 'EB-042']) {
      expect(of(results, id), id).toEqual([]);
      expect(notCheckedRuleIds(FBC9), id).not.toContain(id);
    }
  });
});

describe('EZD-618 Reminders appear when their trigger object exists and not otherwise (AC-EZD-618-3)', () => {
  const newWork = () => [...house({ level: 1 }), device(DEV, 'switch_single', IN_A)];
  const nothing = () => house({ level: 1 });
  type Case = {
    ids: string[];
    with: () => ModelObject[];
    without: () => ModelObject[];
    project?: Values;
    withoutProject?: Values;
    edition?: string;
  };
  const cases: Case[] = [
    { ids: ['EB-001', 'EB-005', 'EB-022', 'EB-028', 'EB-029', 'EB-035'], with: newWork, without: nothing },
    { ids: ['EB-006', 'EB-008', 'EB-027'], with: newWork, without: nothing },
    // Parts of the house left as they are: room B beside a work-area room A; a house with only room A, altered.
    {
      ids: ['EB-002', 'EB-007'],
      with: () => house({ level: 2 }),
      without: () => house({ level: 2 }).filter((o) => o.id !== ROOM_B),
    },
    // EZD-670 (Q-0791): room A typed Porch or lanai with its New wall brings EB-034; with every wall Existing, not.
    { ids: ['EB-034'], with: () => house({ level: 2, a: 'porch_lanai' }), without: () => house({ level: 1, a: 'porch_lanai' }) },
    { ids: ['EB-009', 'EB-013'], with: () => [...nothing(), pin('damage_moisture')], without: () => [...nothing(), pin('protect')] },
    {
      ids: ['EB-014'],
      with: () => [...nothing(), circuit(C1)],
      without: () => [...nothing(), fixture(FIX, 'toilet')],
    },
    {
      ids: ['EB-015'],
      edition: FBC8,
      with: () => [...nothing(), circuit(C1, 'existing'), device(DEV, 'receptacle_duplex', IN_A, { circuit: C1 })],
      without: () => [...nothing(), circuit(C2), device(DEV, 'receptacle_duplex', IN_A, { circuit: C2 })],
    },
    {
      ids: ['EB-021', 'EB-059'],
      with: nothing,
      without: nothing,
      project: { change_of_use: true },
      withoutProject: { change_of_use: false },
    },
    {
      ids: ['EB-024'],
      with: () => house({ level: 2 }),
      without: newWork,
    },
    {
      ids: ['EB-030'],
      with: () => [...nothing(), fixture(FIX, 'water_heater')],
      without: () => [...nothing(), fixture(FIX, 'toilet')],
    },
    { ids: ['EB-036'], with: () => house({ level: 2 }), without: newWork },
    {
      ids: ['EB-037'],
      with: () => [...house({ level: 2 }), windowA()],
      without: () => [...house({ level: 2 }), windowA({ code: { replacement_in_existing_opening: true } })],
    },
    {
      ids: ['EB-043'],
      with: () => house({ level: 2, bearing1: true }),
      without: () => house({ level: 2 }),
    },
    {
      ids: ['EB-044'],
      with: () => [...house({ level: 1, bearing1: true }), windowA()],
      without: () => [...house({ level: 1 }), opening(DOOR, 'door', uid(2), { x: 122, y: 60 })],
    },
    {
      ids: ['EB-045'],
      with: () => [...house({ level: 1 }), windowA()],
      without: newWork,
    },
    {
      ids: ['EB-046'],
      with: () => [...house({ level: 2 }), device(DEV, 'switch_single', IN_A)],
      without: newWork,
    },
    {
      ids: ['EB-050'],
      with: () => [...nothing(), device(DEV, 'receptacle_duplex', IN_A)],
      without: newWork,
    },
    {
      ids: ['EB-053'],
      with: () => [...house({ level: 2 }), panel('existing')],
      without: () => [...house({ level: 1 }), panel('new')],
    },
    {
      ids: ['EB-055'],
      with: () => [...house({ level: 2 }), fixture(FIX, 'range')],
      without: () => [...house({ level: 1 }), fixture(FIX, 'range')],
    },
    { ids: ['EB-056'], with: () => house({ level: 3 }), without: () => house({ level: 2 }) },
    {
      ids: ['EB-057'],
      with: () => house({ level: 3 }),
      without: () => house({ level: 3 }),
      project: { dwelling_type: 'townhouse' },
      withoutProject: { dwelling_type: 'single_family' },
    },
    {
      ids: ['EB-058'],
      with: () => [...house({ level: 3 }), beam()],
      without: () => house({ level: 3 }),
    },
  ];

  for (const c of cases) {
    it(`${c.ids.join(', ')}: once with the trigger, never without`, () => {
      const withR = run(c.with(), c.project ?? {}, c.edition ?? FBC9);
      const withoutR = run(c.without(), c.withoutProject ?? {}, c.edition ?? FBC9);
      for (const id of c.ids) {
        expect(of(withR, id), id).toEqual([expect.objectContaining({ status: 'reminder', type: 'reminder' })]);
        expect(of(withoutR, id), id).toEqual([]);
      }
    });
  }

  it('every Reminder in the range is covered above or not checked', () => {
    const covered = new Set([...cases.flatMap((c) => c.ids), ...NOT_CHECKED.ruleIds]);
    const reminders = RANGE.filter((r) => r.type === 'Reminder').map((r) => r.id);
    expect(reminders.filter((id) => !covered.has(id))).toEqual([]);
  });

  it('EB-015 is not registered for the 9th Edition, so it never shows there', () => {
    const objects = [...nothing(), circuit(C1, 'existing'), device(DEV, 'receptacle_duplex', IN_A, { circuit: C1 })];
    expect(of(run(objects), 'EB-015')).toEqual([]);
  });

  it('EB-044 and EB-045 also show for a room a Demo bearing or outer wall bordered', () => {
    const demo = house({ level: 2, wall1: 'demo', bearing1: true });
    const results = run(demo);
    expect(of(results, 'EB-044')).toEqual([expect.objectContaining({ objectId: ROOM_A, status: 'reminder' })]);
    expect(of(results, 'EB-045')).toEqual([expect.objectContaining({ objectId: ROOM_A, status: 'reminder' })]);
  });

  it('the Reminders and checks run under the 8th Edition too, with its sections', () => {
    const results = run(house({ level: 2 }), {}, FBC8);
    expect(of(results, 'EB-019')[0]).toMatchObject({ section: '603.1', edition: FBC8 });
    expect(of(results, 'EB-001')[0]).toMatchObject({ section: 'R101.2', code: 'FBC-R' });
  });
});

// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle. From
// the check text (vault/spec/code-rules.json): EB-015 "Replacing two-prong receptacles" (any receptacle); EB-047 and
// EB-048 "duplex receptacle(s)": a floor receptacle is a duplex, a dedicated one serves its appliance; EB-049 "a duplex
// receptacle near the laundry equipment on an independent circuit": the floor and the washer's 125 V dedicated
// receptacle, not a 240 V (2-pole) dryer one; EB-050 "New receptacle outlets". Never from running the code.
describe('EZD-2243 Existing Building rules on dedicated and floor receptacles', () => {
  const twoPole = (id: string) => {
    const c = circuit(id) as unknown as { data: { attributes: { poles: number; breaker: number } } };
    c.data.attributes.poles = 2;
    c.data.attributes.breaker = 30;
    return c as unknown as ModelObject;
  };

  it('EB-047: a bedroom with a duplex and a floor receptacle passes; with a duplex and a dedicated one it warns', () => {
    const outlets = (kind: string) =>
      of(run([...house({ a: 'bedroom' }), device(DEV, 'receptacle_duplex', IN_A), device(DEV2, kind, IN_A2)]), 'EB-047');
    expect(outlets('receptacle_floor')).toEqual([]);
    expect(outlets('receptacle_dedicated')[0]).toMatchObject({ status: 'fail', values: { receptacles: 1, lights: 0 } });
  });

  it('EB-048: a kitchen with a duplex and a floor receptacle passes; with a duplex and a dedicated one it warns', () => {
    const kitchen = (kind: string) =>
      of(run([...house({ a: 'kitchen' }), device(DEV, 'receptacle_duplex', IN_A), device(DEV2, kind, IN_A2)]), 'EB-048');
    expect(kitchen('receptacle_floor')).toEqual([]);
    expect(kitchen('receptacle_dedicated')[0]).toMatchObject({ status: 'fail', values: { receptacles: 1, required: 2 } });
  });

  it('EB-049: a floor or a washer\'s 125 V dedicated receptacle on its own circuit passes; a 240 V dryer one is not the laundry receptacle', () => {
    const laundry = (objects: ModelObject[]) => of(run([...house({ a: 'laundry' }), ...objects]), 'EB-049');
    expect(laundry([circuit(C1), device(DEV, 'receptacle_floor', IN_A, { circuit: C1 })])).toEqual([]);
    expect(laundry([circuit(C1), device(DEV, 'receptacle_dedicated', IN_A, { circuit: C1 })])).toEqual([]);
    expect(laundry([twoPole(C1), device(DEV, 'receptacle_dedicated', IN_A, { circuit: C1 })])[0]).toMatchObject({
      status: 'fail',
      values: { receptacles: 0 },
    });
  });

  it('EB-015 and EB-050: the Reminders appear on a New dedicated or floor receptacle', () => {
    for (const kind of ['receptacle_dedicated', 'receptacle_floor']) {
      const onExisting = [...house({ level: 1 }), circuit(C1, 'existing'), device(DEV, kind, IN_A, { circuit: C1 })];
      expect(of(run(onExisting, {}, FBC8), 'EB-015'), kind).toEqual([expect.objectContaining({ status: 'reminder' })]);
      expect(of(run([...house({ level: 1 }), device(DEV, kind, IN_A)]), 'EB-050'), kind).toEqual([
        expect.objectContaining({ status: 'reminder' }),
      ]);
    }
  });
});
