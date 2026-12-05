// EZD-633 slot · Code rules: NEC Art. 100-230 (4 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-633 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-100-230-4';
import { slot } from './nec-100-230-4';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-633 rule set slot', () => {
  it('is EZD-633\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-633');
    expect(NOT_CHECKED.ticket).toBe('EZD-633');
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
// EZD-633: the rules themselves are tested in packages/geometry/src/code-check/rules/nec-100-230-4/nec-100-230-4.test.ts,
// except NE2-127, NE2-128 and NE2-157, which read the load calculation as E2.0 works it out and are tested here. Their
// numbers come from the spec's worked examples, never from running the code: 09a (the mockup 06 house, 35,868 VA,
// 149.5 A), 09r "Toggle fixture" (the same house under 220.83, 25,124 VA, 104.7 A) and 09r case 3a (a 600 sq ft unit,
// 22,930 VA, 95.5 A), the 60 C copper ampacities of NE3-058 (12 AWG 20 A, 2 AWG 95 A) and the 09b voltage-drop formula.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { CheckResult, ModelObject } from '@ezdraft/geometry';
import {
  APP_RULE_IDS,
  NOT_CHECKED_IDS as GEOMETRY_NOT_CHECKED,
  panelCalcForCheck,
} from '@ezdraft/geometry/code-check/rules/nec-100-230-4';
import { panelLoadCalc } from '../../../editor/electrical/existing-panel';
import { createRuleRegistry, runCodeCheck } from '@ezdraft/geometry';
import { checkDetail, detailKey } from '../../../editor/check/CheckResultsPanel';
import { createT } from '../../messages/t';
import { en } from '../../../server/messages/catalogs/en';
import { CODE_RULE_SETS, appRuleRegistry } from '../registry';
import { APP_RULES, APPLIANCE_DEFAULTS_PROJECT_KEY } from './nec-100-230-4';

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const F1 = '11111111-1111-4111-8111-111111111111';
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const P = uid(200);
const SUB = uid(201);
const FEED = uid(202);

type CatalogRule = { id: string; section_now: string };
const CATALOG = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE2-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 117 && Number(r.id.slice(4)) <= 161);

describe('EZD-633 NEC Art. 100-230 (4 of 4) in the app', () => {
  it('the not-checked list is NE2-117 and 136 to 141, as the rules say', () => {
    expect([...NOT_CHECKED.ruleIds].sort()).toEqual([...GEOMETRY_NOT_CHECKED].sort());
    // EZD-646 (Q-0789): NE2-124 runs on the stair.
    expect(NOT_CHECKED.ruleIds).toEqual(['NE2-117', 'NE2-136', 'NE2-137', 'NE2-138', 'NE2-139', 'NE2-140', 'NE2-141']);
  });

  it('AC-EZD-633-4: every catalog id NE2-117 to 161 is in the app registry (the "none in 2020" ids at the 9th only)', () => {
    expect(CATALOG).toHaveLength(45);
    const reg = appRuleRegistry(CODE_RULE_SETS);
    const range = (edition: string) => reg.ruleIds(edition).filter((id) => /^NE2-(11[7-9]|1[2-5]\d|16[01])$/.test(id));
    expect([...range(FBC9)].sort()).toEqual(CATALOG.map((c) => c.id));
    const eighth = CATALOG.filter((c) => c.section_now !== 'none in 2020').map((c) => c.id);
    expect([...range(FBC8)].sort()).toEqual(eighth);
    expect(eighth).toHaveLength(41);
    expect(APP_RULES.map((r) => r.id)).toEqual([...APP_RULE_IDS]);
  });

  it('gives the Check panel lines its rules use (wording rows)', () => {
    expect(en[detailKey('NE2-152', 'cannot_check', 'Panel position') as keyof typeof en]).toBe('Panel not placed on the plan');
    expect(en[detailKey('NE2-128', 'fail') as keyof typeof en]).toBe('Voltage drop {percent}% (advisory; the NEC recommends 3%)');
    expect(en[detailKey('NE2-151', 'fail') as keyof typeof en]).toBe(
      'Service conductors run {feet} ft inside before the main disconnect; check the local limit',
    );
    const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
    const r = { ruleId: 'NE2-151', status: 'fail', values: { measure: 'interior_run', feet: 6 } } as unknown as CheckResult;
    expect(checkDetail(t, r, 'Panel A')).toBe('Service conductors run 6 ft inside before the main disconnect; check the local limit');
  });
});

// Builders.
type Calc = Record<string, unknown>;
function panel(o: { id?: string; parent?: string | null; serviceSize?: number | null; status?: string; loadCalc?: Calc; code?: Calc }): ModelObject {
  const id = o.id ?? P;
  return {
    id,
    type: 'panel',
    data: {
      geometry: { point: { x: 0, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        name: id === P ? 'Panel A' : 'Panel B',
        parentPanel: o.parent ?? null,
        serviceSize: o.serviceSize === undefined ? null : o.serviceSize,
        mainBreaker: null,
        spaces: 40,
        ...(o.loadCalc ? { loadCalc: o.loadCalc } : {}),
      },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
function feeder(breaker: number, wire?: string, runLength?: number, material?: string): ModelObject {
  const attributes: Record<string, unknown> = {
    panel: P, space: 1, poles: 2, name: 'Sub feed', breaker, protection: null, dedicated: true, load: 0,
  };
  if (wire) attributes.wire = wire;
  if (runLength !== undefined) attributes.runLength = runLength;
  if (material) attributes.material = material;
  return { id: FEED, type: 'circuit', data: { status: 'new', level: F1, attributes } } as ModelObject;
}

// 09a, with the dryer at its 5,000 VA nameplate (09r Toggle fixture); the standard method's 5,000 VA minimum is the same.
const HOUSE: Calc = {
  method: 'standard',
  floorAreaSqFt: 2450,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  overrides: {},
  loads: [
    { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
    { id: 'disp', name: 'Disposal', kind: 'fixed_appliance', va: 960, motor: true },
    { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 },
    { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
    { id: 'dry', name: 'Dryer', kind: 'dryer', va: 5000 },
    { id: 'rng', name: 'Range', kind: 'range', va: 12000 },
    { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
    { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true },
  ],
};
// 09r case 3a: 600 sq ft, 2 small-appliance circuits, no laundry; dishwasher, water heater, 8 kW range, heat 5,000,
// cooling 2,400 (the motor): 22,930 VA, 95.5 A.
const UNIT_3A: Calc = {
  method: 'standard',
  floorAreaSqFt: 600,
  smallApplianceCircuits: 2,
  laundryCircuits: 0,
  overrides: {},
  loads: [
    { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
    { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
    { id: 'rng', name: 'Range', kind: 'range', va: 8000 },
    { id: 'heat', name: 'Heat', kind: 'heating', va: 5000 },
    { id: 'ac', name: 'Cooling', kind: 'cooling', va: 2400, motor: true },
  ],
};
// 3a's general lighting and small-appliance lines alone: 4,800 VA, after Table 220.45 3,000 + 1,800 x 35% = 3,630 VA
// (15.1 A).
const UNIT_LIGHTS: Calc = { ...UNIT_3A, loads: [] };

const RULE = (id: string) => APP_RULES.find((r) => r.id === id)!;
function results(id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}): CheckResult[] {
  const registry = createRuleRegistry([{ code: 'NEC', edition, rules: [RULE(id)] }]);
  return runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project });
}
const one = (id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) => {
  const list = results(id, objects, edition, project);
  expect(list, id).toHaveLength(1);
  return list[0]!;
};
const subOn = (calc: Calc | undefined, fed: string | null = 'Sub feed') =>
  panel({ id: SUB, parent: P, ...(calc ? { loadCalc: calc } : {}), ...(fed ? { code: { fed_from_circuit: fed } } : {}) });
const main = () => panel({ status: 'existing', serviceSize: 200 });

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-127 subpanel feeder (Settled "NE2-127 subpanel feeder"; 09r case 3)', () => {
  it('3a (95.5 A) on a 90 A feeder breaker warns', () => {
    expect(one('NE2-127', [main(), feeder(90, '2'), subOn(UNIT_3A)])).toMatchObject({
      objectId: SUB,
      status: 'fail',
      values: { measure: 'feeder_breaker', amps: 95.5, breaker: 90 },
    });
  });

  it('3a on a 100 A breaker holds the load, but 2 AWG copper (95 A at 60 C) does not carry the breaker', () => {
    expect(one('NE2-127', [main(), feeder(100, '2'), subOn(UNIT_3A)])).toMatchObject({
      status: 'fail',
      values: { measure: 'feeder_wire', wire: '2', ampacity: 95, breaker: 100 },
    });
  });

  it('3,630 VA (15.1 A) on a 20 A breaker with 12 AWG copper passes; on a 15 A breaker it warns (3,630 > 3,600)', () => {
    expect(results('NE2-127', [main(), feeder(20, '12'), subOn(UNIT_LIGHTS)])).toEqual([]);
    expect(one('NE2-127', [main(), feeder(15, '14'), subOn(UNIT_LIGHTS)])).toMatchObject({ values: { measure: 'feeder_breaker' } });
  });

  it('the feeder is the standard method even with the optional toggle on', () => {
    expect(one('NE2-127', [main(), feeder(90, '2'), subOn({ ...UNIT_3A, method: 'optional' })])).toMatchObject({
      values: { measure: 'feeder_breaker', amps: 95.5 },
    });
  });

  it('cannot check with no Fed from circuit, no load calc, no wire, or wire past the transcribed column', () => {
    expect(one('NE2-127', [main(), feeder(100, '2'), subOn(UNIT_3A, null)])).toMatchObject({ status: 'cannot_check', need: 'Fed from circuit' });
    expect(one('NE2-127', [main(), feeder(100, '2'), subOn(undefined)])).toMatchObject({ status: 'cannot_check', need: 'Load calculation' });
    expect(one('NE2-127', [main(), feeder(20), subOn(UNIT_LIGHTS)])).toMatchObject({ status: 'cannot_check', need: 'Wire' });
    expect(one('NE2-127', [main(), feeder(110, '1'), subOn(UNIT_3A)])).toMatchObject({
      status: 'cannot_check',
      need: 'Wire ampacity (Table 310.16)',
    });
    expect(one('NE2-127', [main(), feeder(20, '12', undefined, 'aluminum'), subOn(UNIT_LIGHTS)])).toMatchObject({
      status: 'cannot_check',
      need: 'Wire ampacity (Table 310.16)',
    });
  });

  it('the Fed from circuit may be typed as its space number on the parent panel', () => {
    expect(one('NE2-127', [main(), feeder(90, '2'), subOn(UNIT_3A, '1')])).toMatchObject({ values: { measure: 'feeder_breaker' } });
  });
});

describe('EZD-633 AC-EZD-633-1 NE2-128 feeder voltage drop (advisory note)', () => {
  // 09b: drop = 2 x K x I x L / CM. 3a at 22,930 / 240 = 95.54 A on 2 AWG copper (K 12.9, 66,360 CM):
  // 200 ft gives 7.43 V, 3.1% of 240 V; 190 ft gives 7.06 V, 2.9%.
  it('200 ft of 2 AWG copper at 3a\'s load is over 3 percent: an information note', () => {
    expect(one('NE2-128', [main(), feeder(100, '2', 200), subOn(UNIT_3A)])).toMatchObject({
      status: 'fail',
      severity: 'note',
      values: { measure: 'voltage_drop', percent: 3.1 },
    });
  });

  it('190 ft passes; with no run length it is not looked at', () => {
    expect(results('NE2-128', [main(), feeder(100, '2', 190), subOn(UNIT_3A)])).toEqual([]);
    expect(results('NE2-128', [main(), feeder(100, '2'), subOn(UNIT_3A)])).toEqual([]);
  });

  it('cannot check with no load calc', () => {
    expect(one('NE2-128', [main(), feeder(100, '2', 200), subOn(undefined)])).toMatchObject({
      status: 'cannot_check',
      need: 'Load calculation',
    });
  });
});

describe('EZD-633 AC-EZD-633-1, AC-EZD-633-2 NE2-157 minimum service (Settled "NE2-157 service against the load calc"; 09a)', () => {
  // calc null: the panel has no load calc.
  const house = (serviceSize: number | null, calc: Calc | null = HOUSE) =>
    [panel({ serviceSize, ...(calc ? { loadCalc: calc } : {}) })];
  it('the 09a house (149.5 A) passes on a 150 A service and warns on 125 A', () => {
    expect(results('NE2-157', house(150))).toEqual([]);
    expect(one('NE2-157', house(125))).toMatchObject({ status: 'fail', values: { measure: 'service_load', amps: 149.5, size: 125 } });
  });

  it('a 90 A service warns on the 100 A floor, even with no calc', () => {
    expect(one('NE2-157', house(90))).toMatchObject({ status: 'fail', values: { measure: 'service_minimum', size: 90, minimum: 100 } });
    expect(one('NE2-157', house(90, null))).toMatchObject({ status: 'fail', values: { measure: 'service_minimum' } });
  });

  it('with the optional toggle on (09r: 25,124 VA, 104.7 A) a 125 A service passes', () => {
    expect(results('NE2-157', house(125, { ...HOUSE, method: 'optional' }))).toEqual([]);
  });

  it('cannot check with no calc (Square footage empty) or no service size', () => {
    expect(one('NE2-157', house(200, null))).toMatchObject({ status: 'cannot_check', need: 'Load calculation' });
    expect(one('NE2-157', house(200, { ...HOUSE, floorAreaSqFt: null }))).toMatchObject({ status: 'cannot_check', need: 'Load calculation' });
    expect(one('NE2-157', house(null))).toMatchObject({ status: 'cannot_check', need: 'Service size' });
  });

  it('a drawn appliance with no rating takes the company default the check run passes, as E2.0 does', () => {
    const dw = {
      id: uid(40),
      type: 'fixture',
      data: { geometry: { center: { x: 10, y: 10 }, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind: 'dishwasher', width: 24, depth: 24 } },
    } as ModelObject;
    const objects = [...house(200, { ...HOUSE, loads: [] }), dw];
    expect(one('NE2-157', objects)).toMatchObject({ status: 'cannot_check', need: 'Load calculation' });
    expect(results('NE2-157', objects, FBC9, { [APPLIANCE_DEFAULTS_PROJECT_KEY]: { dishwasher: 1200 } })).toEqual([]);
  });

  it('runs at both editions', () => {
    expect(one('NE2-157', house(125), FBC8)).toMatchObject({ status: 'fail' });
  });
});

// The check's copy of the load calc reading (geometry panelCalcForCheck) gives what E2.0 gives (panelLoadCalc): the
// same model, with drawn appliances, a panel appliance, rooms and the company defaults, both methods.
describe('EZD-633 the check reads the load calc as E2.0 does', () => {
  it('panelCalcForCheck equals the editor\'s panelLoadCalc', () => {
    const roomObj = {
      id: uid(60),
      type: 'room',
      data: {
        geometry: { boundary: [{ x: 0, y: 0 }, { x: 480, y: 0 }, { x: 480, y: 360 }, { x: 0, y: 360 }] },
        status: 'existing',
        level: F1,
        attributes: { name: 'Room', floorLevel: 0, photos: [], roomType: 'living', floorFinish: '', ceilingType: null, ceiling: null },
        closureOverride: null,
      },
    } as ModelObject;
    const fx = (n: number, kind: string, status = 'new') =>
      ({
        id: uid(n),
        type: 'fixture',
        data: { geometry: { center: { x: 10, y: 10 }, axis: { x: 1, y: 0 } }, status, level: F1, attributes: { kind, width: 24, depth: 24 } },
      }) as ModelObject;
    const defaults = { dishwasher: 1200, disposal: 960, range: 12000, water_heater: 4500 };
    for (const method of ['standard', 'optional'] as const) {
      const p = panel({
        serviceSize: 200,
        loadCalc: { ...HOUSE, method, floorAreaSqFt: null, loads: [{ id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true, existing: false }] },
      });
      ((p.data as { attributes: Record<string, unknown> }).attributes).appliances = [{ kind: 'dryer', va: 5000 }, { kind: 'range', va: 9000 }];
      const objects = [p, roomObj, fx(61, 'dishwasher'), fx(62, 'disposal'), fx(63, 'range'), fx(64, 'water_heater', 'demo')];
      const map = new Map(objects.map((o) => [o.id, { type: o.type, schemaVersion: 0, data: o.data as Record<string, unknown> }]));
      for (const edition of ['nec2023', 'nec2020'] as const) {
        const editor = panelLoadCalc(map, P, defaults, undefined, edition);
        expect(editor?.ok, method).toBe(true);
        expect(panelCalcForCheck({ objects } as never, p as never, defaults, edition)).toEqual(editor);
      }
    }
  });
});
