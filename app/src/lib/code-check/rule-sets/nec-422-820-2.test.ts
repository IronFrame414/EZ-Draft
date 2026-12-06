// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-639 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
  type RuleSet,
} from '@ezdraft/geometry';
import {
  APP_RULE_IDS,
  NOT_CHECKED_IDS as GEOMETRY_NOT_CHECKED,
} from '@ezdraft/geometry/code-check/rules/nec-422-820-2';
import { describe, expect, it } from 'vitest';
import { F1, roomObj, uid } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { createT } from '../../messages/t';
import { en } from '../../../server/messages/catalogs/en';
import { checkDetail, detailKey } from '../../../editor/check/CheckResultsPanel';
import { notCheckedRuleIds } from '../not-checked';
import { NOT_CHECKED } from '../not-checked/nec-422-820-2';
import { CODE_RULE_SETS, appRuleRegistry } from '../registry';
import { APP_RULES, GENERATOR_IDS, alarmPowerTest, slot } from './nec-422-820-2';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-639 rule set slot', () => {
  it("is EZD-639's, and so is its not-checked list", () => {
    expect(slot.ticket).toBe('EZD-639');
    expect(NOT_CHECKED.ticket).toBe('EZD-639');
  });

  it("gives sets only for the editions asked, each rule under its set's code and each rule id once per edition", () => {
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
      const listed = NOT_CHECKED.ruleIds.filter(
        (id) => edition === 'fbc9_nec2023' || !ninthOnly.has(id),
      );
      expect(listed.filter((id) => !ids.has(id))).toEqual([]);
    }
  });
});

// EZD-639: the geometry rules are tested in packages/geometry/src/code-check/rules/nec-422-820-2/nec-422-820-2.test.ts.
// Here: the whole range in the app's registry (AC-4), the smoke alarm rules NE4-121 to 123 built beside EZD-617's R314
// rules (AC-1 to AC-3, Settled "Smoke alarms beside EZD-617"), the not-checked list and the Check panel lines. Expected
// values come from the catalog check text (36 in. from a supply register and from the tip of a fan blade; sealed
// 10-year battery alarms only in a repair or Level 1 alteration) and the Settled fixture (35 in. warns, 36 in. passes).
describe('EZD-639 NEC Art. 422-820 (2 of 2) in the app', () => {
  type CatalogRule = { id: string; type: string };
  const catalog = (
    JSON.parse(
      readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
    ) as CatalogRule[]
  ).filter(
    (r) => /^NE4-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 63 && Number(r.id.slice(4)) <= 137,
  );
  const FBC9 = 'fbc9_nec2023';
  const FBC8 = 'fbc8_nec2020';
  const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];

  it('AC-EZD-639-4: every catalog id NE4-063 to NE4-137 is registered in the app (74 ids; NE4-064 at the 9th Edition only)', () => {
    expect(catalog).toHaveLength(74);
    const registry = appRuleRegistry();
    for (const edition of [FBC8, FBC9]) {
      const ids = new Set(registry.ruleIds(edition));
      const missingIds = catalog.map((c) => c.id).filter((id) => !ids.has(id));
      expect(missingIds, edition).toEqual(edition === FBC9 ? [] : ['NE4-064']);
    }
    expect(APP_RULES.map((r) => r.id)).toEqual([...APP_RULE_IDS]);
    expect(APP_RULES.map((r) => [r.id, r.code, r.type, r.trigger])).toEqual([
      ['NE4-121', 'FBC-R', 'needs_data', 'whole_dwelling'],
      ['NE4-122', 'FBC-R', 'reminder', 'whole_dwelling'],
      ['NE4-123', 'FBC-R', 'automatic', 'whole_dwelling'],
    ]);
    expect(CODE_RULE_SETS.some((s) => s.rules.some((r) => r.id === 'NE4-135'))).toBe(true);
  });

  it("the not-checked list is the rules' own", () => {
    // EZD-658: the Standby generator switches NE4-074 to NE4-078 and NE4-081 on in the app; the geometry list keeps them.
    expect(NOT_CHECKED.ruleIds).toEqual(GEOMETRY_NOT_CHECKED.filter((id) => !GENERATOR_IDS.includes(id)));
    expect(NOT_CHECKED.ninthEditionOnly).toBeUndefined();
    for (const id of ['NE4-085', 'NE4-126'])
      expect(notCheckedRuleIds(FBC9), id).toContain(id);
    // EZD-660: the pool and spa switch NE4-104 to NE4-114 on.
    for (const id of ['NE4-098', 'NE4-104', 'NE4-114', 'NE4-121', 'NE4-122', 'NE4-123', 'NE4-135'])
      expect(notCheckedRuleIds(FBC9), id).not.toContain(id);
  });

  // Smoke alarms in a 120 x 120 room (y up). An alarm at (60, 60); a New alarm triggers R3-117, so every alarm is tested.
  const ROOM = uid(100);
  const ALARM = uid(300);
  const ALARM_2 = uid(301);
  const REG = uid(302);
  const FAN = uid(303);
  const square = (x: number): Point[] => [
    { x, y: 0 },
    { x: x + 120, y: 0 },
    { x: x + 120, y: 120 },
    { x, y: 120 },
  ];
  const room = (id = ROOM, x = 0) => roomObj(id, square(x), 'Room', F1) as ModelObject;
  const device = (
    id: string,
    kind: string,
    point: Point,
    extra: Record<string, unknown> = {},
    code?: Record<string, unknown>,
  ) =>
    ({
      id,
      type: 'device',
      data: {
        geometry: { point },
        status: 'new',
        level: F1,
        attributes: { kind, ...extra },
        ...(code ? { code } : {}),
      },
    }) as ModelObject;
  const alarm = (
    code: Record<string, unknown> = { alarm_power: 'hardwired_battery_backup' },
    id = ALARM,
    at: Point = { x: 60, y: 60 },
  ) => device(id, 'smoke_detector', at, {}, code);
  // A 10 x 10 supply register centered `gap` + 5 in. to the right of the alarm: its near edge is `gap` in. away.
  const register = (gap: number) =>
    ({
      id: REG,
      type: 'hvac',
      data: {
        geometry: { center: { x: 60 + gap + 5, y: 60 }, axis: { x: 1, y: 0 } },
        status: 'existing',
        level: F1,
        attributes: { kind: 'supply', width: 10, depth: 10, mount: 'ceiling' },
      },
    }) as ModelObject;
  // A fan with a 52 in. Blade span (26 in. to its tip) whose tip is `gap` in. from the alarm.
  const fan = (gap: number, bladeSpan: number | null = 52) =>
    device(
      FAN,
      'ceiling_fan',
      { x: 60 + gap + 26, y: 60 },
      bladeSpan === null ? {} : { bladeSpan },
    );

  const run = (objects: ModelObject[], project: Record<string, unknown> = {}, edition = FBC9) =>
    runCodeCheck({
      model: { objects },
      edition,
      registry: appRuleRegistry(),
      verifiedRuleIds: new Set(),
      project,
    });
  const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

  it('AC-EZD-639-1 NE4-123: an alarm 35 in. from a supply register warns; 36 in. passes', () => {
    expect(of(run([room(), alarm(), register(35)]), 'NE4-123')).toMatchObject([
      {
        objectId: ALARM,
        status: 'fail',
        code: 'FBC-R',
        section: 'R314.3',
        values: { measure: 'supply_register', measured: 35, required: 36 },
      },
    ]);
    expect(of(run([room(), alarm(), register(36)]), 'NE4-123')).toEqual([]);
  });

  it('AC-EZD-639-1 NE4-123: an alarm 35 in. from a fan blade tip warns; 36 in. passes; a fan in another room is not measured', () => {
    expect(of(run([room(), alarm(), fan(35)]), 'NE4-123')).toMatchObject([
      { status: 'fail', values: { measure: 'fan_blade', measured: 35, required: 36 } },
    ]);
    expect(of(run([room(), alarm(), fan(36)]), 'NE4-123')).toEqual([]);
    // The fan's center 30 in. right of the alarm but in the next room (x 124 to 244): the alarm at x 100 is in room 1.
    const nextRoom = [
      room(),
      room(uid(101), 124),
      alarm(undefined, ALARM, { x: 100, y: 60 }),
      device(FAN, 'ceiling_fan', { x: 130, y: 60 }, { bladeSpan: 52 }),
    ];
    expect(of(run(nextRoom), 'NE4-123')).toEqual([]);
  });

  it("AC-EZD-639-2 NE4-123: a fan in the alarm's room with no Blade span is named; the Check line says which fan", () => {
    const [r] = of(run([room(), alarm(), fan(20, null)]), 'NE4-123');
    expect(r).toMatchObject({ status: 'cannot_check', need: 'Blade span' });
    expect(checkDetail(t, r!, 'Smoke alarm')).toBe(
      'Blade span not set on the ceiling fan near Smoke alarm',
    );
    expect(
      checkDetail(
        t,
        {
          ...r!,
          status: 'fail',
          need: undefined,
          values: { measure: 'fan_blade', measured: 35, required: 36 },
        } as CheckResult,
        'Smoke alarm',
      ),
    ).toBe(`2' 11" from a supply register or fan blade tip; 3' 0" needed`);
  });

  it('NE4-123 tests the alarms R3-121 tests: an existing alarm is not tested when nothing triggers R3-117', () => {
    const existing = {
      ...alarm(),
      data: { ...(alarm().data as object), status: 'existing' },
    } as ModelObject;
    const existingReg = register(10);
    expect(of(run([room(), existing, existingReg]), 'NE4-123')).toEqual([]);
    expect(
      of(
        run([
          room(),
          existing,
          existingReg,
          device(uid(304), 'receptacle_duplex', { x: 0, y: 30 }),
        ]),
        'NE4-123',
      ),
    ).toHaveLength(1);
  });

  it("AC-EZD-639-1 and -2 NE4-121: R3-125's test, a sealed battery alarm at Level 2 warns, hard-wired passes, not set names Alarm power", () => {
    const ctx = (alteration_level: number) => ({
      model: { objects: [] },
      edition: FBC9,
      project: { alteration_level },
    });
    expect(alarmPowerTest(alarm({ alarm_power: 'sealed_10_year_battery' }), ctx(2))).toMatchObject({
      status: 'fail',
    });
    expect(alarmPowerTest(alarm({ alarm_power: 'sealed_10_year_battery' }), ctx(1))).toEqual({
      status: 'pass',
    });
    expect(alarmPowerTest(alarm({ alarm_power: 'hardwired_battery_backup' }), ctx(2))).toEqual({
      status: 'pass',
    });
    expect(alarmPowerTest(alarm({}), ctx(2))).toEqual({ status: 'missing', need: 'Alarm power' });
  });

  it("NE4-121 and R3-125 give one result, R3-125's, whose line names NE4-121", () => {
    const results = run([room(), alarm({})], { alteration_level: 2 });
    expect(of(results, 'NE4-121')).toEqual([]);
    const [r] = of(results, 'R3-125');
    expect(r).toMatchObject({ status: 'cannot_check', need: 'Alarm power', section: 'R314.6' });
    expect(checkDetail(t, r!, 'Smoke alarm')).toBe(
      'Alarm power not set in Smoke alarm (also NE4-121)',
    );
    const [f] = of(
      run([room(), alarm({ alarm_power: 'sealed_10_year_battery' })], { alteration_level: 2 }),
      'R3-125',
    );
    expect(checkDetail(t, f!, 'Smoke alarm')).toBe(
      'Sealed battery alarms only in a repair or Level 1 alteration (also NE4-121)',
    );
  });

  it('AC-EZD-639-3 NE4-122: with two alarms and R3-117 triggered the R314.4 result appears and names NE4-122; with no alarm neither appears', () => {
    const two = run([
      room(),
      alarm({ alarm_power: 'hardwired_battery_backup' }),
      alarm({ alarm_power: 'hardwired_battery_backup' }, ALARM_2, { x: 20, y: 20 }),
    ]);
    expect(of(two, 'NE4-122')).toEqual([]);
    const r124 = of(two, 'R3-124');
    expect(r124.length).toBeGreaterThan(0);
    expect(r124[0]).toMatchObject({ section: 'R314.4', status: 'cannot_check' });
    expect(checkDetail(t, r124[0]!, 'Smoke alarm')).toBe(
      'Interconnected not set in Smoke alarm (also NE4-122)',
    );
    expect(
      checkDetail(
        t,
        { ...r124[0]!, status: 'fail', need: undefined } as CheckResult,
        'Smoke alarm',
      ),
    ).toBe('Alarms not interconnected (also NE4-122)');
    const noAlarm = run([room(), device(uid(304), 'receptacle_duplex', { x: 0, y: 30 })]);
    expect(of(noAlarm, 'NE4-122')).toEqual([]);
    expect(of(noAlarm, 'R3-124')).toEqual([]);
  });

  it('R3-121 (the bath-door part, EZD-617) names NE4-123 in its line', () => {
    const r = {
      ruleId: 'R3-121',
      code: 'FBC-R',
      status: 'fail',
      values: { measured: 30, required: 36 },
    } as unknown as CheckResult;
    expect(checkDetail(t, r, 'Smoke alarm')).toBe(`2' 6" measured; 3' 0" needed (also NE4-123)`);
  });

  it('the Check panel lines and the Hydromassage field label are in the catalog', () => {
    const line = (
      ruleId: string,
      status: string,
      values: Record<string, unknown> = {},
      need?: string,
    ) =>
      checkDetail(
        t,
        {
          ruleId,
          code: 'NEC',
          status,
          values,
          ...(need ? { need } : {}),
        } as unknown as CheckResult,
        'Tub',
      );
    expect(line('NE4-101', 'reminder')).toBe('Show an access panel for the tub pump');
    expect(line('NE4-098', 'cannot_check', {}, 'Electric point')).toBe('Tub has no electric point');
    expect(line('NE4-135', 'fail', { measure: 'voltage_drop', percent: 3.1 })).toBe(
      'Voltage drop 3.1% (advisory; the NEC recommends 3%)',
    );
    expect(en[detailKey('NE4-101', 'reminder') as keyof typeof en]).toBe(
      'Show an access panel for the tub pump',
    );
    expect(en['office.code_object.field.hydromassage']).toBe('Hydromassage (jetted)');
  });

  it('the jetted tub runs in the app: NE4-098 warns on a tub with no GFCI and NE4-101 lists its Checklist item', () => {
    const TUB = uid(400);
    const C1 = uid(401);
    const objects = [
      {
        id: TUB,
        type: 'fixture',
        data: {
          geometry: { center: { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
          status: 'new',
          level: F1,
          attributes: { kind: 'tub', width: 60, depth: 30 },
          code: { hydromassage: true },
        },
      },
      {
        id: uid(402),
        type: 'utility_point',
        data: {
          geometry: { point: { x: 60, y: 40 } },
          status: 'new',
          level: F1,
          attributes: {
            kind: 'electric',
            volts: 120,
            amps: 15,
            servesObjectId: TUB,
            circuit: C1,
            protection: null,
          },
        },
      },
      {
        id: C1,
        type: 'circuit',
        data: {
          status: 'new',
          level: F1,
          attributes: {
            panel: uid(403),
            space: 1,
            poles: 1,
            name: 'Tub',
            breaker: 20,
            protection: null,
            dedicated: true,
            load: 0,
          },
        },
      },
    ] as ModelObject[];
    const results = run(objects);
    expect(of(results, 'NE4-098')).toMatchObject([
      { objectId: TUB, status: 'fail', values: { measure: 'gfci' } },
    ]);
    expect(of(results, 'NE4-101')).toMatchObject([{ objectId: TUB, status: 'reminder' }]);
  });
});
