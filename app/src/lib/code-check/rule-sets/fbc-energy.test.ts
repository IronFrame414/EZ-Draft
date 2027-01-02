// EZD-623 slot · Code rules: Energy Conservation (1 of 1): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-623 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { RuleSet } from '@ezdraft/geometry';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1, F2 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../../server/messages/catalogs/en';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { notCheckedRuleIds } from '../not-checked';
import { NOT_CHECKED } from '../not-checked/fbc-energy';
import { appRuleRegistry } from '../registry';
import {
  FBC_EC_AS_REMINDER,
  FBC_EC_META,
  FBC_EC_NEED as NEED,
  FBC_EC_NOTES,
  FBC_EC_RULES,
  slot,
} from './fbc-energy';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-623 rule set slot', () => {
  it('is EZD-623\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-623');
    expect(NOT_CHECKED.ticket).toBe('EZD-623');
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
// EZD-623 (AC-EZD-623-1 to -4; vault/build/assumptions/EZD-623.md; EZD-616 to EZD-629 Settled rows in
// vault/build/assumptions/EZD-616.md): Florida Energy Conservation catalog rules EN-001 to EN-065. Expected numbers come
// only from each rule's catalog check text (vault/spec/code-rules.json), its note where the check text has none, and the
// Settled rows: EN-002 0.30 (0.30 is not renovated, 0.31 is); EN-007 zone 1 wall R-13, mass wall R-3, zone 2 ceiling
// R-38; EN-008 500 sq ft or 20 percent; EN-015 0.3 and 0.5 cfm per sq ft; EN-021 R-8 and R-6 in attics, R-6 and R-4.2
// elsewhere, 3 in.; EN-023 4 cfm per 100 sq ft; EN-024 40 ft; EN-026 6 ft; EN-034 2.8 and 3.5 cfm/W, 90 cfm; EN-041 45
// lm/W; EN-049 R-6; EN-056 0.40 and 0.65; EN-057 0.25; EN-061 10 percent (1 of 10 New fails, 1 of 11 passes). Zone 1
// counties from EZD-620: Palm Beach is zone 1, Leon zone 2.
//
// The house: room A (0,0)-(120,120), 100 SF, with walls 1 to 4 (wall 1 along y = 0, outward to y < 0), all outer walls;
// room B (240,0), 100 SF, with no walls drawn.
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
const RANGE = catalog.filter((r) => /^EN-0\d\d$/.test(r.id));

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(sets);
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const ZONE1 = { county: 'Palm Beach' };
const ZONE2 = { county: 'Leon' };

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
const WIN = uid(200);
const WIN2 = uid(201);
const DOOR = uid(202);
const AH = uid(300);
const CU_ID = uid(301);
const WH = uid(302);
const FAN = uid(303);
const REG = uid(304);
const DUCT = uid(400);
const DUCT2 = uid(401);
const OLD_DUCT = uid(402);
const TUB = uid(500);
const HATCH = uid(501);
const L = (n: number) => uid(600 + n);

const withCode = <T extends ModelObject>(o: T, code?: Values): T =>
  (code === undefined ? o : ({ ...o, data: { ...o.data, code } } as T));

type HouseOpts = { wall1?: string; wall1Code?: Values; a?: Partial<{ status: string; ceilingType: string; code: Values }>; level?: string };
// EZD-654: a New masonry fireplace of the given fuel against wall 1.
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

function house(o: HouseOpts = {}): ModelObject[] {
  const ws = chain(1, rect(120, 120), 'right', o.level ?? F1).map((w) => {
    const first = w.id === W1;
    return withCode(
      { ...w, data: { ...w.data, status: first ? (o.wall1 ?? 'existing') : 'existing' } } as ModelObject,
      first ? o.wall1Code : undefined,
    );
  });
  const room = (id: string, ring: Point[], over: HouseOpts['a'] = {}): ModelObject => {
    const r = roomObj(id, ring, 'Room', o.level ?? F1);
    return withCode(
      {
        ...r,
        data: {
          ...r.data,
          status: over.status ?? 'existing',
          attributes: { ...r.data.attributes, roomType: 'living', ceilingType: over.ceilingType ?? null },
        },
      } as ModelObject,
      over.code,
    );
  };
  return [...ws, room(ROOM_A, rect(120, 120), o.a), room(ROOM_B, rect(120, 120, 240, 0))];
}
// A house with work in room A (wall 1 New).
const altered = (o: HouseOpts = {}) => house({ wall1: 'new', ...o });

const IN_A: Point = { x: 60, y: 60 };
const rectObj = (id: string, type: string, kind: string, o: { status?: string; code?: Values; at?: Point; level?: string } = {}) =>
  withCode(
    {
      id,
      type,
      data: {
        geometry: { center: o.at ?? IN_A, axis: { x: 1, y: 0 } },
        status: o.status ?? 'new',
        level: o.level ?? F1,
        attributes: { kind, width: 20, depth: 20 },
      },
    } as unknown as ModelObject,
    o.code,
  );
const hvac = (id: string, kind: string, o: Parameters<typeof rectObj>[3] = {}) => rectObj(id, 'hvac', kind, o);
const fixture = (id: string, kind: string, o: Parameters<typeof rectObj>[3] = {}) => rectObj(id, 'fixture', kind, o);
const access = (o: Parameters<typeof rectObj>[3] = {}) => rectObj(HATCH, 'access', 'attic_hatch', { status: 'existing', ...o });
const tub = (at: Point, o: { status?: string } = {}) =>
  ({
    id: TUB,
    type: 'fixture',
    data: {
      geometry: { center: at, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind: 'tub', width: 60, depth: 30 },
    },
  }) as unknown as ModelObject;
const device = (id: string, kind: string, o: { status?: string; code?: Values; at?: Point; level?: string } = {}) =>
  withCode(
    {
      id,
      type: 'device',
      data: { geometry: { point: o.at ?? IN_A }, status: o.status ?? 'new', level: o.level ?? F1, attributes: { kind } },
    } as unknown as ModelObject,
    o.code,
  );
const light = (n: number, o: Parameters<typeof device>[2] = {}) => device(L(n), 'recessed_light', o);
const duct = (
  id: string,
  o: { status?: string; code?: Values; size?: Values; startId?: string | null } = {},
): ModelObject =>
  withCode(
    {
      id,
      type: 'duct_run',
      data: {
        geometry: { points: [{ x: 10, y: 10 }, { x: 100, y: 10 }] },
        status: o.status ?? 'new',
        level: F1,
        attributes: {
          kind: 'supply',
          size: o.size ?? { shape: 'round', diameter: 8 },
          startId: o.startId ?? null,
          endId: null,
        },
      },
    } as unknown as ModelObject,
    o.code,
  );
function opening(
  id: string,
  kind: 'door' | 'window',
  center: Point,
  o: { status?: string; code?: Values; impact?: string; width?: number; height?: number } = {},
): ModelObject {
  return withCode(
    {
      id,
      type: 'opening',
      data: {
        geometry: { center, hostWallId: W1, axis: null },
        status: o.status ?? 'new',
        level: F1,
        attributes: {
          kind,
          width: o.width ?? 36,
          height: o.height ?? (kind === 'door' ? 80 : 48),
          roughOpening: { width: 38, height: 50 },
          sillHeight: kind === 'door' ? 0 : 36,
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
const window1 = (o: Parameters<typeof opening>[3] = {}) => opening(WIN, 'window', { x: 30, y: -2 }, o);
const window2 = (o: Parameters<typeof opening>[3] = {}) => opening(WIN2, 'window', { x: 90, y: -2 }, o);
const door = (o: Parameters<typeof opening>[3] = {}) => opening(DOOR, 'door', { x: 60, y: -2 }, o);
const floor = (id: string, order: number) => ({ id, type: 'floor', data: { name: `Floor ${order}`, order } }) as unknown as ModelObject;

const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };

describe('EZD-623 Energy Conservation: every catalog rule is registered (AC-EZD-623-4)', () => {
  it('the range is EN-001 to EN-065: 11 Automatic, 19 Needs data and 35 Reminders, every id registered', () => {
    expect(RANGE.map((r) => r.id)).toEqual(Array.from({ length: 65 }, (_, i) => `EN-${String(i + 1).padStart(3, '0')}`));
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([11, 19, 35]);
    const app = appRuleRegistry();
    const eighth = new Set(app.ruleIds(FBC8));
    const ninth = new Set(app.ruleIds(FBC9));
    expect(RANGE.map((r) => r.id).filter((id) => !ninth.has(id))).toEqual([]);
    // EN-036 is "R403.6.3 (9th Edition only)" (EZD-616 Settled "Edition sentinels").
    expect(RANGE.map((r) => r.id).filter((id) => !eighth.has(id))).toEqual(['EN-036']);
  });

  it('a test fails when a catalog id in the range has no registered rule', () => {
    const missingFrom = (ids: readonly string[]) => RANGE.map((r) => r.id).filter((id) => !ids.includes(id));
    const without = createRuleRegistry(
      sets.map((s) => ({ ...s, rules: s.rules.filter((r) => r.id !== 'EN-041') })),
    );
    expect(missingFrom(without.ruleIds(FBC9))).toEqual(['EN-041']);
    expect(missingFrom(registry.ruleIds(FBC9))).toEqual([]);
  });

  it('each rule copies its catalog code, type, trigger, sections and url', () => {
    expect(Object.keys(FBC_EC_META)).toEqual(RANGE.map((r) => r.id));
    const byId = new Map(FBC_EC_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const rule = byId.get(c.id);
      expect(FBC_EC_META[c.id]?.type, c.id).toBe(TYPE[c.type]);
      expect(rule?.code, c.id).toBe(c.code);
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.url, c.id).toBe(c.url === '' ? null : c.url);
      const sections = c.id === 'EN-036' ? { [FBC9]: c.section_next } : { [FBC8]: c.section_now, [FBC9]: c.section_next };
      expect(rule?.sections, c.id).toEqual(sections);
      expect(rule?.type, c.id).toBe(FBC_EC_AS_REMINDER.includes(c.id) ? 'reminder' : TYPE[c.type]);
    }
    expect(FBC_EC_META['EN-036']?.now).toBeNull();
    expect(RANGE.find((r) => r.id === 'EN-036')?.section_now).toBe('R403.6.3 (9th Edition only)');
    expect([...FBC_EC_AS_REMINDER]).toEqual(['EN-018', 'EN-032', 'EN-037', 'EN-038', 'EN-039', 'EN-054', 'EN-062', 'EN-065']);
    expect([...FBC_EC_NOTES]).toEqual(['EN-001', 'EN-002', 'EN-045']);
  });

  it('every rule starts not yet verified', () => {
    const r = of(run([...altered(), fixture(WH, 'water_heater')]), 'EN-031');
    expect(r[0]?.unverified).toBe(true);
  });

  it('the not-checked ids are the rules whose object or trigger is not in the model, listed in the closing line and never shown', () => {
    // EZD-649: EN-058 runs on the skylight. EZD-654 (Q-0789): EN-014 runs on a New wood-burning fireplace.
    expect([...NOT_CHECKED.ruleIds]).toEqual(['EN-009', 'EN-028', 'EN-035', 'EN-036', 'EN-040', 'EN-042', 'EN-063']);
    expect(NOT_CHECKED.ninthEditionOnly).toEqual(['EN-036']);
    const ninth = new Set(notCheckedRuleIds(FBC9));
    for (const id of NOT_CHECKED.ruleIds) expect(ninth.has(id), id).toBe(true);
    expect(notCheckedRuleIds(FBC8)).not.toContain('EN-036');
    const results = run(
      [
        ...altered(),
        window1(),
        hvac(AH, 'air_handler'),
        hvac(FAN, 'exhaust_fan'),
        fixture(WH, 'water_heater'),
        light(1),
        duct(DUCT),
      ],
      { ...ZONE2, change_of_use: true, attic_present: true },
    );
    for (const id of NOT_CHECKED.ruleIds) expect(of(results, id), id).toEqual([]);
  });

  it('every value a rule names is a field the inspector or project settings show by those words', () => {
    const words = en as Record<string, unknown>;
    const project: Record<string, string> = {
      renovationCost: 'renovation_cost',
      assessedValue: 'assessed_value',
      addsConditioning: 'adds_conditioned_space',
      historic: 'historic_designation',
      county: 'county',
      atticPresent: 'attic_present',
      compliancePath: 'energy_compliance_path',
      ductLeakage: 'duct_leakage_test',
    };
    const object: Record<string, string> = {
      nfrcU: 'nfrc_u_factor',
      nfrcShgc: 'nfrc_shgc',
      airInfiltration: 'air_infiltration_rate',
      insulationR: 'insulation_r_value',
      reducedArea: 'reduced_insulation_area',
      ductLocation: 'duct_location',
      ductR: 'duct_r_value',
      ductLength: 'duct_length',
      equipmentLocation: 'equipment_location',
      distanceToAccess: 'distance_to_access',
      fanCfm: 'fan_cfm',
      fanWatts: 'fan_watts',
      wholeHouse: 'whole_house_ventilation',
      efficacy: 'efficacy',
      heatingType: 'heating_type',
      ahri: 'ahri_number',
    };
    expect(Object.keys(NEED).sort()).toEqual([...Object.keys(project), ...Object.keys(object)].sort());
    for (const [k, f] of Object.entries(object))
      expect(words[`office.code_object.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
    for (const [k, f] of Object.entries(project))
      expect(words[`office.code_project.field.${f}`], k).toBe(NEED[k as keyof typeof NEED]);
  });
});

describe('EZD-623 classifiers EN-001, EN-002 and EN-045: an information note on either side of the boundary (AC-EZD-623-1, -2)', () => {
  const hvacWork = () => [...house(), hvac(AH, 'air_handler')];

  it('EN-002: cost 31 % of the structure value is a renovated building (a note with the percent); 30 % exactly is not', () => {
    const r = of(run(hvacWork(), { renovation_cost: 31000, assessed_value: 100000 }), 'EN-002');
    expect(r).toEqual([
      expect.objectContaining({ status: 'fail', severity: 'note', objectId: ROOM_A, values: { percent: 31 } }),
    ]);
    expect(of(run(hvacWork(), { renovation_cost: 30000, assessed_value: 100000 }), 'EN-002')).toEqual([]);
  });

  it('EN-002 names the cost, then the structure value, when not set; it is not shown for work that changes no energy system', () => {
    expect(of(run(hvacWork()), 'EN-002')[0]).toMatchObject({ status: 'cannot_check', need: NEED.renovationCost });
    expect(of(run(hvacWork(), { renovation_cost: 1 }), 'EN-002')[0]).toMatchObject({ need: NEED.assessedValue });
    // A New interior light changes no insulation, HVAC, water heating or envelope.
    expect(of(run([...house(), light(1)], { renovation_cost: 90000, assessed_value: 100000 }), 'EN-002')).toEqual([]);
  });

  it('EN-001: the Energy code applies (a note) when renovated, under change of use or adding conditioning; otherwise exempt', () => {
    const at = (project: Values) => of(run(altered(), project), 'EN-001');
    expect(at({ renovation_cost: 31000, assessed_value: 100000, adds_conditioned_space: false })[0]).toMatchObject({
      status: 'fail',
      severity: 'note',
      values: { percent: 31 },
    });
    expect(at({ change_of_use: true })[0]).toMatchObject({ status: 'fail', severity: 'note' });
    expect(at({ adds_conditioned_space: true })[0]).toMatchObject({ status: 'fail', severity: 'note' });
    expect(at({ renovation_cost: 30000, assessed_value: 100000, adds_conditioned_space: false })).toEqual([]);
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.renovationCost });
    expect(at({ renovation_cost: 30000 })[0]).toMatchObject({ need: NEED.assessedValue });
    expect(at({ renovation_cost: 30000, assessed_value: 100000 })[0]).toMatchObject({ need: NEED.addsConditioning });
    // Nothing altered: no result.
    expect(of(run(house(), { change_of_use: true }), 'EN-001')).toEqual([]);
  });

  it('EN-045: a historic dwelling gives a note (relief by signed report); not historic passes; not set names it', () => {
    expect(of(run(altered(), { historic_designation: true }), 'EN-045')[0]).toMatchObject({
      status: 'fail',
      severity: 'note',
      objectId: ROOM_A,
    });
    expect(of(run(altered(), { historic_designation: false }), 'EN-045')).toEqual([]);
    expect(of(run(altered()), 'EN-045')[0]).toMatchObject({ status: 'cannot_check', need: NEED.historic });
  });
});

describe('EZD-623 Automatic and Needs data rules: a failing and a passing fixture (AC-EZD-623-1); a value not set gives cannot-check naming it (AC-EZD-623-2)', () => {
  it('EN-006: a New exterior window with its NFRC U-factor and SHGC passes; without, each is named', () => {
    const at = (code?: Values) => of(run([...house(), window1({ code })]), 'EN-006');
    expect(at({ nfrc_u_factor: 0.4, nfrc_shgc: 0.25 })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.nfrcU, objectId: WIN });
    expect(at({ nfrc_u_factor: 0.4 })[0]).toMatchObject({ need: NEED.nfrcShgc });
    // An Existing window is not checked.
    expect(of(run([...altered(), window1({ status: 'existing' })]), 'EN-006')).toEqual([]);
  });

  it('EN-007: a New outer wall needs R-13 (zone 1: R-11 fails); a masonry wall R-3; a New top-floor room\'s ceiling R-38 in zone 2', () => {
    const wall = (r: number | undefined, project: Values, extra: Values = {}) =>
      of(run(house({ wall1: 'new', wall1Code: { ...(r === undefined ? {} : { insulation_r_value: r }), ...extra } }), project), 'EN-007');
    expect(wall(11, ZONE1)[0]).toMatchObject({
      status: 'fail',
      objectId: W1,
      values: { rValue: 11, requiredRValue: 13, zone: 1 },
    });
    expect(wall(13, ZONE1)).toEqual([]);
    expect(wall(3, ZONE1, { masonry_wall: true })).toEqual([]);
    expect(wall(3, ZONE2, { masonry_wall: true })[0]).toMatchObject({ values: { requiredRValue: 4 } });
    expect(wall(undefined, ZONE1)[0]).toMatchObject({ status: 'cannot_check', need: NEED.insulationR, objectId: W1 });
    expect(wall(13, {})[0]).toMatchObject({ status: 'cannot_check', need: NEED.county });
    const ceiling = (r: number) =>
      of(run(house({ a: { status: 'new', code: { insulation_r_value: r } } }), ZONE2), 'EN-007');
    expect(ceiling(30)[0]).toMatchObject({ status: 'fail', objectId: ROOM_A, values: { requiredRValue: 38 } });
    expect(ceiling(38)).toEqual([]);
    expect(of(run(house({ a: { status: 'new', code: { insulation_r_value: 30 } } }), ZONE1), 'EN-007')).toEqual([]);
    // A New room on a lower floor has no ceiling under the roof.
    const lower = [floor(F1, 1), floor(F2, 2), ...house({ a: { status: 'new', code: { insulation_r_value: 30 } } })];
    expect(of(run(lower, ZONE2), 'EN-007')).toEqual([]);
  });

  it('EN-008: in zone 2 a sloped ceiling\'s reduced-insulation area is at most 20 % of 200 SF (40 SF); zone 1 is not limited', () => {
    const at = (area: number | undefined, project: Values = ZONE2) =>
      of(
        run(altered({ a: { ceilingType: 'vaulted', code: area === undefined ? undefined : { reduced_insulation_area: area } } }), project),
        'EN-008',
      );
    expect(at(41)[0]).toMatchObject({ status: 'fail', objectId: ROOM_A, values: { reducedSqFt: 41, maxSqFt: 40 } });
    expect(at(40)).toEqual([]);
    expect(at(41, ZONE1)).toEqual([]);
    expect(at(undefined)[0]).toMatchObject({ status: 'cannot_check', need: NEED.reducedArea });
    // A flat ceiling is not checked.
    expect(of(run(altered({ a: { code: { reduced_insulation_area: 41 } } }), ZONE2), 'EN-008')).toEqual([]);
  });

  it('EN-011: a New tub against an outer wall warns; one against a wall flagged not exterior passes', () => {
    const against = { x: 40, y: 15 };
    expect(of(run([...house(), tub(against)]), 'EN-011')[0]).toMatchObject({ status: 'fail', objectId: TUB });
    expect(of(run([...house({ wall1Code: { exterior_wall: false } }), tub(against)]), 'EN-011')).toEqual([]);
    expect(of(run([...house(), tub({ x: 60, y: 60 })]), 'EN-011')).toEqual([]);
    expect(of(run([...altered(), tub(against, { status: 'existing' })]), 'EN-011')).toEqual([]);
  });

  it('EN-015: a New window over 0.3 cfm per sq ft warns, a New exterior door over 0.5', () => {
    const at = (o: ModelObject) => of(run([...house(), o]), 'EN-015');
    expect(at(window1({ code: { air_infiltration_rate: 0.31 } }))[0]).toMatchObject({
      status: 'fail',
      values: { cfmPerSqFt: 0.31, maxCfmPerSqFt: 0.3 },
    });
    expect(at(window1({ code: { air_infiltration_rate: 0.3 } }))).toEqual([]);
    expect(at(door({ code: { air_infiltration_rate: 0.51 } }))[0]).toMatchObject({ values: { maxCfmPerSqFt: 0.5 } });
    expect(at(door({ code: { air_infiltration_rate: 0.5 } }))).toEqual([]);
    expect(at(window1())[0]).toMatchObject({ status: 'cannot_check', need: NEED.airInfiltration });
  });

  it('EN-016: a New recessed light under an attic is IC-rated and airtight; a flag off or not set warns; no attic passes', () => {
    const at = (code: Values | undefined, project: Values = { attic_present: true }) =>
      of(run([...house(), light(1, { code })], project), 'EN-016');
    expect(at({ ic_rated: true, airtight: false })[0]).toMatchObject({
      status: 'fail',
      objectId: L(1),
      values: { icRated: true, airtight: false },
    });
    expect(at({ ic_rated: false, airtight: true })[0]).toMatchObject({ status: 'fail' });
    expect(at({ ic_rated: true, airtight: true })).toEqual([]);
    expect(at({ ic_rated: false }, { attic_present: false })).toEqual([]);
    // Settled "EN-016": it fails unless both flags are set; a flag not set counts as off.
    expect(at({ airtight: true })[0]).toMatchObject({ status: 'fail', values: { icRated: false, airtight: true } });
    expect(at(undefined)[0]).toMatchObject({ status: 'fail', values: { icRated: false, airtight: false } });
    expect(at({ ic_rated: true, airtight: true }, {})[0]).toMatchObject({
      status: 'cannot_check',
      need: NEED.atticPresent,
      objectId: ROOM_A,
    });
    // A light on a lower floor is not under the attic.
    const lowerFloor = [floor(F1, 1), floor(F2, 2), ...house(), light(1, { code: { ic_rated: false } })];
    expect(of(run(lowerFloor, { attic_present: true }), 'EN-016')).toEqual([]);
  });

  it('EN-021: a New attic duct 3 in. and larger needs R-8 (R-6 warns), smaller R-6; elsewhere R-6 and R-4.2; conditioned is exempt', () => {
    const at = (code: Values, size?: Values) => of(run([...house(), duct(DUCT, { code, size })]), 'EN-021');
    expect(at({ duct_location: 'attic', duct_r_value: 6 })[0]).toMatchObject({
      status: 'fail',
      values: { rValue: 6, requiredRValue: 8 },
    });
    expect(at({ duct_location: 'attic', duct_r_value: 8 })).toEqual([]);
    expect(at({ duct_location: 'attic', duct_r_value: 6 }, { shape: 'round', diameter: 2 })).toEqual([]);
    expect(at({ duct_location: 'garage', duct_r_value: 6 })).toEqual([]);
    expect(at({ duct_location: 'garage', duct_r_value: 4.2 })[0]).toMatchObject({ values: { requiredRValue: 6 } });
    expect(at({ duct_location: 'garage', duct_r_value: 4.2 }, { shape: 'round', diameter: 2 })).toEqual([]);
    expect(at({ duct_location: 'conditioned' })).toEqual([]);
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.ductLocation });
    expect(at({ duct_location: 'attic' })[0]).toMatchObject({ status: 'cannot_check', need: NEED.ductR });
  });

  it('EN-023: New ducts outside the envelope leak at most 4 cfm per 100 SF of floor area (200 SF: 8 cfm)', () => {
    const attic = duct(DUCT, { code: { duct_location: 'attic', duct_length: 20 } });
    const at = (project: Values, objects: ModelObject[] = [...house(), attic]) => of(run(objects, project), 'EN-023');
    expect(at({ duct_leakage_test: 9 })[0]).toMatchObject({
      status: 'fail',
      objectId: ROOM_A,
      values: { leakageCfm: 9, maxCfm: 8 },
    });
    expect(at({ duct_leakage_test: 8 })).toEqual([]);
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.ductLeakage, objectId: ROOM_A });
    // All new ducts in conditioned space: not tested.
    expect(at({}, [...house(), duct(DUCT, { code: { duct_location: 'conditioned' } })])).toEqual([]);
    // Extending an existing system by under 40 ft in unconditioned space: not tested (EN-024).
    expect(at({}, [...house(), attic, hvac(AH, 'air_handler', { status: 'existing' })])).toEqual([]);
    expect(at({}, [...house(), duct(DUCT)])[0]).toMatchObject({ status: 'cannot_check', need: NEED.ductLocation, objectId: DUCT });
  });

  it('EN-024: extending an existing system, 40 ft of new duct in unconditioned space is flagged; 39 ft passes', () => {
    const existing = hvac(AH, 'air_handler', { status: 'existing' });
    const at = (feet: number[]) =>
      of(
        run([
          ...house(),
          existing,
          ...feet.map((f, i) => duct(i === 0 ? DUCT : DUCT2, { code: { duct_location: 'attic', duct_length: f } })),
        ]),
        'EN-024',
      );
    expect(at([25, 15])[0]).toMatchObject({ status: 'fail', objectId: ROOM_A, values: { lengthFt: 40, limitFt: 40 } });
    expect(at([39])).toEqual([]);
    expect(
      of(run([...house(), existing, duct(DUCT, { code: { duct_location: 'attic' } })]), 'EN-024')[0],
    ).toMatchObject({ status: 'cannot_check', need: NEED.ductLength, objectId: DUCT });
    // A new system (nothing existing to extend): EN-023 applies instead.
    expect(of(run([...house(), duct(DUCT, { code: { duct_location: 'attic', duct_length: 50 } })]), 'EN-024')).toEqual([]);
  });

  it('EN-026: a New air handler in the attic fails on the prescriptive path; on the performance path 6 ft from the access passes, 7 ft fails', () => {
    const at = (code: Values, project: Values) => of(run([...house(), hvac(AH, 'air_handler', { code })], project), 'EN-026');
    const attic = { equipment_location: 'attic' };
    expect(at(attic, { energy_compliance_path: 'prescriptive' })[0]).toMatchObject({ status: 'fail', objectId: AH });
    expect(at({ ...attic, distance_to_access: 6 }, { energy_compliance_path: 'performance' })).toEqual([]);
    expect(at({ ...attic, distance_to_access: 7 }, { energy_compliance_path: 'performance' })[0]).toMatchObject({
      values: { distanceFt: 7, maxFt: 6 },
    });
    expect(at({ equipment_location: 'closet' }, {})).toEqual([]);
    expect(at({}, {})[0]).toMatchObject({ status: 'cannot_check', need: NEED.equipmentLocation });
    expect(at(attic, {})[0]).toMatchObject({ status: 'cannot_check', need: NEED.compliancePath, objectId: ROOM_A });
    expect(at(attic, { energy_compliance_path: 'performance' })[0]).toMatchObject({ need: NEED.distanceToAccess });
  });

  it('EN-034: a whole-house ventilation fan under 90 cfm needs 2.8 cfm/W, at 90 cfm 3.5; an ordinary bath fan is not covered', () => {
    const at = (code: Values) => of(run([...house(), hvac(FAN, 'exhaust_fan', { code })]), 'EN-034');
    const whole = { whole_house_ventilation: true };
    expect(at({ ...whole, fan_cfm: 80, fan_watts: 30 })[0]).toMatchObject({
      status: 'fail',
      values: { cfmPerWatt: 2.67, minCfmPerWatt: 2.8 },
    });
    expect(at({ ...whole, fan_cfm: 84, fan_watts: 30 })).toEqual([]);
    expect(at({ ...whole, fan_cfm: 90, fan_watts: 30 })[0]).toMatchObject({ values: { minCfmPerWatt: 3.5 } });
    expect(at({ ...whole, fan_cfm: 105, fan_watts: 30 })).toEqual([]);
    expect(at({ whole_house_ventilation: false, fan_cfm: 80, fan_watts: 80 })).toEqual([]);
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.wholeHouse });
    expect(at(whole)[0]).toMatchObject({ need: NEED.fanCfm });
    expect(at({ ...whole, fan_cfm: 80 })[0]).toMatchObject({ need: NEED.fanWatts });
  });

  it('EN-041: a New light under 45 lm/W warns; 45 passes; an LED lamp passes, a halogen lamp warns; neither set names Efficacy', () => {
    const at = (code?: Values) => of(run([...house(), light(1, { code })]), 'EN-041');
    expect(at({ efficacy: 44 })[0]).toMatchObject({ status: 'fail', values: { lumensPerWatt: 44, minLumensPerWatt: 45 } });
    expect(at({ efficacy: 45 })).toEqual([]);
    expect(at({ lamp_type: 'led' })).toEqual([]);
    expect(at({ lamp_type: 'halogen' })[0]).toMatchObject({ status: 'fail', values: { lampType: 'halogen' } });
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.efficacy, objectId: L(1) });
  });

  it('EN-061: 1 of 10 lights New (10 %) at 40 lm/W warns on the room; 1 of 11 (9 %) passes and EN-041 does not ask', () => {
    const lights = (total: number) => [
      light(0, { code: { efficacy: 40 } }),
      ...Array.from({ length: total - 1 }, (_, i) => light(i + 1, { status: 'existing', at: { x: 10 + i * 10, y: 30 } })),
    ];
    const ten = run([...house(), ...lights(10)]);
    expect(of(ten, 'EN-061')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { newLights: 1, lights: 10, percent: 10 } }),
    ]);
    const eleven = run([...house(), ...lights(11)]);
    expect(of(eleven, 'EN-061')).toEqual([]);
    expect(of(eleven, 'EN-041')).toEqual([]);
    expect(of(ten, 'EN-041')).toHaveLength(1);
    // The New light's efficacy not set: named on the light.
    const unset = run([...house(), light(0), ...lights(10).slice(1)]);
    expect(of(unset, 'EN-061')[0]).toMatchObject({ status: 'cannot_check', need: NEED.efficacy, objectId: L(0) });
  });

  it('EN-047: a condenser replaced alone (the air handler stays) needs the AHRI certificate number; a full system does not', () => {
    const at = (code?: Values, ahStatus = 'existing') =>
      of(run([...house(), hvac(AH, 'air_handler', { status: ahStatus }), hvac(CU_ID, 'condenser', { code })]), 'EN-047');
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: NEED.ahri, objectId: CU_ID });
    expect(at({ ahri_number: '201234567' })).toEqual([]);
    expect(at(undefined, 'new')).toEqual([]);
  });

  it('EN-049: a New duct replacing one of R-8 at R-4.2 warns; R-6 is deemed sufficient', () => {
    const at = (code: Values, old: Values = { duct_r_value: 8 }) =>
      of(run([...house(), duct(OLD_DUCT, { status: 'demo', code: old }), duct(DUCT, { code })]), 'EN-049');
    expect(at({ duct_r_value: 4.2 })[0]).toMatchObject({ status: 'fail', values: { rValue: 4.2, removedRValue: 8 } });
    expect(at({ duct_r_value: 6 })).toEqual([]);
    expect(at({ duct_r_value: 4.2 }, { duct_r_value: 4.2 })).toEqual([]);
    expect(at({})[0]).toMatchObject({ status: 'cannot_check', need: NEED.ductR, objectId: DUCT });
    // No duct removed: not a replacement.
    expect(of(run([...house(), duct(DUCT, { code: { duct_r_value: 4.2 } })]), 'EN-049')).toEqual([]);
  });

  it('EN-051: a complete system replacement in zone 2 with electric resistance heat warns; a heat pump or zone 1 passes', () => {
    const at = (code: Values | undefined, project: Values, extra: ModelObject[] = []) =>
      of(run([...house(), hvac(AH, 'air_handler', { code }), ...extra], project), 'EN-051');
    expect(at({ heating_type: 'electric_resistance' }, ZONE2)[0]).toMatchObject({
      status: 'fail',
      objectId: AH,
      values: { heatingType: 'electric_resistance', zone: 2 },
    });
    expect(at({ heating_type: 'heat_pump' }, ZONE2)).toEqual([]);
    expect(at({ heating_type: 'electric_resistance' }, ZONE1)).toEqual([]);
    // An Existing condenser stays: not a complete replacement.
    expect(at({ heating_type: 'electric_resistance' }, ZONE2, [hvac(CU_ID, 'condenser', { status: 'existing' })])).toEqual([]);
    expect(at(undefined, ZONE2)[0]).toMatchObject({ status: 'cannot_check', need: NEED.heatingType });
    expect(at({ heating_type: 'electric_resistance' }, {})[0]).toMatchObject({ status: 'cannot_check', need: NEED.county });
  });

  it('EN-056: in zone 2 a New window over U 0.40 warns (0.65 if impact rated); zone 1 has no limit; area-weighted', () => {
    const at = (windows: ModelObject[], project: Values = ZONE2) => of(run([...house(), ...windows], project), 'EN-056');
    expect(at([window1({ code: { nfrc_u_factor: 0.41 } })])[0]).toMatchObject({
      status: 'fail',
      objectId: ROOM_A,
      values: { uFactor: 0.41, maxUFactor: 0.4 },
    });
    expect(at([window1({ code: { nfrc_u_factor: 0.4 } })])).toEqual([]);
    expect(at([window1({ impact: 'impact_rated', code: { nfrc_u_factor: 0.65 } })])).toEqual([]);
    expect(at([window1({ impact: 'impact_rated', code: { nfrc_u_factor: 0.66 } })])[0]).toMatchObject({ status: 'fail' });
    expect(at([window1({ code: { nfrc_u_factor: 0.8 } })], ZONE1)).toEqual([]);
    // Two equal windows at 0.35 and 0.45 average 0.40.
    expect(at([window1({ code: { nfrc_u_factor: 0.35 } }), window2({ code: { nfrc_u_factor: 0.45 } })])).toEqual([]);
    expect(at([window1()])[0]).toMatchObject({ status: 'cannot_check', need: NEED.nfrcU, objectId: WIN });
    expect(at([window1({ code: { nfrc_u_factor: 0.41 } })], {})[0]).toMatchObject({ need: NEED.county });
  });

  it('EN-057: New windows over SHGC 0.25, area-weighted, warn in either zone', () => {
    const at = (windows: ModelObject[]) => of(run([...house(), ...windows], ZONE1), 'EN-057');
    expect(at([window1({ code: { nfrc_shgc: 0.26 } })])[0]).toMatchObject({
      status: 'fail',
      values: { shgc: 0.26, maxShgc: 0.25 },
    });
    expect(at([window1({ code: { nfrc_shgc: 0.25 } })])).toEqual([]);
    expect(at([window1({ code: { nfrc_shgc: 0.2 } }), window2({ code: { nfrc_shgc: 0.3 } })])).toEqual([]);
    // A larger window at 0.30 outweighs a smaller one at 0.20.
    expect(
      at([window1({ code: { nfrc_shgc: 0.2 } }), window2({ width: 72, code: { nfrc_shgc: 0.3 } })])[0],
    ).toMatchObject({ status: 'fail' });
    expect(at([window1()])[0]).toMatchObject({ status: 'cannot_check', need: NEED.nfrcShgc, objectId: WIN });
  });
});

describe('EZD-623 Reminders appear when their trigger object exists and not otherwise (AC-EZD-623-3)', () => {
  type Case = { ids: string[]; on: () => CheckResult[]; off: () => CheckResult[] };
  const renovatedProject = { renovation_cost: 31000, assessed_value: 100000 };
  const cases: Case[] = [
    // The project as a whole: shown once, on the anchor room, when anything is altered.
    { ids: ['EN-013', 'EN-043', 'EN-052', 'EN-055'], on: () => run(altered()), off: () => run(house()) },
    {
      ids: ['EN-003'],
      on: () => run([...house(), window1()]),
      off: () => run([...house(), light(1)]),
    },
    {
      ids: ['EN-003', 'EN-004'],
      on: () => run(altered(), renovatedProject),
      off: () => run(altered(), { renovation_cost: 30000, assessed_value: 100000 }),
    },
    {
      ids: ['EN-004'],
      on: () => run(house({ a: { status: 'new' } })),
      off: () => run(altered()),
    },
    {
      ids: ['EN-004', 'EN-062', 'EN-064', 'EN-065'],
      on: () => run(altered(), { change_of_use: true }),
      off: () => run(altered(), { change_of_use: false }),
    },
    { ids: ['EN-005', 'EN-012', 'EN-053'], on: () => run(altered()), off: () => run([...house(), light(1)]) },
    { ids: ['EN-012', 'EN-053'], on: () => run([...house(), window1()]), off: () => run([...house(), window1({ status: 'existing' }), light(1)]) },
    {
      ids: ['EN-010'],
      on: () => run([...altered(), access()]),
      off: () => run(altered()),
    },
    {
      ids: ['EN-017'],
      on: () => run([...house(), device(uid(700), 'receptacle_duplex')]),
      off: () => run([...house(), device(uid(700), 'receptacle_duplex', { at: { x: 300, y: 60 } })]),
    },
    {
      ids: ['EN-018', 'EN-019', 'EN-027', 'EN-037', 'EN-038', 'EN-039', 'EN-046', 'EN-048', 'EN-059'],
      on: () => run([...house(), hvac(CU_ID, 'condenser')]),
      off: () => run([...altered(), hvac(CU_ID, 'condenser', { status: 'existing' })]),
    },
    {
      ids: ['EN-020'],
      on: () => run([...house(), hvac(AH, 'air_handler', { code: { heating_type: 'heat_pump' } })]),
      off: () => run([...house(), hvac(AH, 'air_handler', { code: { heating_type: 'gas_furnace' } })]),
    },
    {
      ids: ['EN-022', 'EN-059'],
      on: () => run([...house(), duct(DUCT)]),
      off: () => run([...house(), hvac(FAN, 'exhaust_fan')]),
    },
    {
      ids: ['EN-025'],
      on: () => run([...house(), duct(DUCT)]),
      off: () => run([...house(), hvac(REG, 'return', { status: 'existing' }), hvac(FAN, 'exhaust_fan')]),
    },
    {
      ids: ['EN-025'],
      on: () => run([...house(), hvac(REG, 'return')]),
      off: () => run([...house(), hvac(REG, 'return'), duct(DUCT, { startId: REG, status: 'existing' })]),
    },
    {
      ids: ['EN-029', 'EN-030', 'EN-031', 'EN-032', 'EN-046', 'EN-060'],
      on: () => run([...house(), fixture(WH, 'water_heater')]),
      off: () => run([...altered(), fixture(WH, 'water_heater', { status: 'existing' })]),
    },
    {
      ids: ['EN-030'],
      on: () => run([...house(), fixture(WH, 'water_heater', { code: { water_heater_type: 'tank' } })]),
      off: () => run([...house(), fixture(WH, 'water_heater', { code: { water_heater_type: 'tankless' } })]),
    },
    {
      ids: ['EN-029'],
      on: () => run([...house(), fixture(uid(701), 'lavatory')]),
      off: () => run([...house(), fixture(uid(701), 'toilet')]),
    },
    {
      ids: ['EN-033'],
      on: () => run([...house(), fixture(uid(702), 'hood')]),
      off: () => run([...house(), fixture(uid(702), 'range')]),
    },
    { ids: ['EN-044'], on: () => run([...house(), light(1)]), off: () => run(house()) },
    { ids: ['EN-046'], on: () => run([...house(), light(1)]), off: () => run([...house(), device(uid(700), 'smoke_detector')]) },
    {
      ids: ['EN-048'],
      on: () => run([...house(), hvac(AH, 'air_handler')]),
      off: () => run([...house(), hvac(AH, 'air_handler'), duct(DUCT)]),
    },
    {
      ids: ['EN-050'],
      on: () => run([...altered(), hvac(AH, 'air_handler', { status: 'existing' })]),
      off: () => run([...house(), hvac(AH, 'air_handler', { status: 'existing' })]),
    },
    {
      ids: ['EN-054'],
      on: () => run([...house(), light(1)]),
      off: () => run([...house(), light(1, { at: { x: 300, y: 60 } })]),
    },
    // EZD-654 (Q-0789; Settled "Reminder triggers and RC-051"): a New wood-burning fireplace.
    {
      ids: ['EN-014'],
      on: () => run([...house(), fireplace('wood')]),
      off: () => run([...house(), fireplace('gas_logs')]),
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

  it('every Reminder, and every rule listed as one, has a trigger case or is not checked', () => {
    const reminders = FBC_EC_RULES.filter((r) => r.type === 'reminder').map((r) => r.id);
    const covered = new Set([...cases.flatMap((c) => c.ids), ...NOT_CHECKED.ruleIds]);
    expect(reminders.filter((id) => !covered.has(id))).toEqual([]);
    expect(reminders).toHaveLength(35 + FBC_EC_AS_REMINDER.length);
  });

  it('a project-wide Reminder is one Checklist item on the anchor room', () => {
    expect(of(run(altered()), 'EN-043')).toEqual([
      expect.objectContaining({ status: 'reminder', objectId: ROOM_A, objectType: 'room' }),
    ]);
  });
});

describe('EZD-623 list titles (check-panel screen)', () => {
  const words = en as Record<string, unknown>;
  it('EN-002\'s information note reads as a renovated building over 30 % of the structure value', () => {
    expect(words['office.check_panel.rule.en_002']).toBe('Renovated building: cost is over 30% of structure value');
  });
  it('EN-037 to EN-039 list as the Manual J sizing item (Settled row 1)', () => {
    for (const id of ['en_037', 'en_038', 'en_039'])
      expect(words[`office.check_panel.rule.${id}`]).toBe('Size equipment by Manual S from a Manual J load');
  });
});

// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: EN-017's check text ("seal ordinary boxes to the air barrier") names every
// electrical box, so the box of a dedicated or a floor receptacle brings the Reminder as a duplex's does. Never from
// running the code.
describe('EZD-2243 EN-017 on dedicated and floor receptacles', () => {
  it('a New dedicated or floor receptacle in a room bounded by an outer wall brings EN-017; in a room with none it does not', () => {
    for (const kind of ['receptacle_dedicated', 'receptacle_floor']) {
      expect(of(run([...house(), device(uid(700), kind)]), 'EN-017'), kind).toEqual([
        expect.objectContaining({ status: 'reminder' }),
      ]);
      expect(of(run([...house(), device(uid(700), kind, { at: { x: 300, y: 60 } })]), 'EN-017'), kind).toEqual([]);
    }
  });
});
