// EZD-662 (Q-0789; AC-EZD-662-1, AC-EZD-662-2; vault/build/assumptions/EZD-662.md Settled rows): the valve rules, run
// through the app's whole registry as the Check list runs them. Expected ids from the ticket's acceptance criteria and
// the catalog's applies_to text (vault/spec/code-rules.json):
// - P-009 "Testable backflow assembly installed or relocated (RPZ, double check, PVB)"; P-099 "Any backflow
//   preventer"; P-098 "Lawn irrigation connected to potable water": a backflow device set to serve irrigation.
// - P-076 mixing valve, G-052 gas pressure regulator, P-143 backwater valve, P-165 and P-166 air admittance valve,
//   P-167 "Dwelling using AAVs" (whole dwelling, once).
// - P-106 (Settled "P-106 closed system"): a potable RPZ, double check or PVB makes the closed system yes.
import { runCodeCheck, type CheckResult, type ModelObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { F1, uid } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: project as never });
const ids = (results: CheckResult[]) => new Set(results.map((r) => r.ruleId));
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const V = uid(662);
const BACKFLOW = ['rpz', 'double_check', 'pvb', 'avb'];
const valve = (
  kind: string,
  o: { status?: string; serves?: 'potable' | 'irrigation'; id?: string } = {},
): ModelObject =>
  ({
    id: o.id ?? V,
    type: 'valve',
    data: {
      geometry: { point: { x: 60, y: 60 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, serves: BACKFLOW.includes(kind) ? (o.serves ?? 'potable') : null },
    },
  }) as unknown as ModelObject;
const heater = (): ModelObject =>
  ({
    id: uid(663),
    type: 'fixture',
    data: {
      geometry: { center: { x: 200, y: 200 }, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'water_heater', width: 22, depth: 22 },
      code: { water_heater_type: 'tank' },
    },
  }) as unknown as ModelObject;

const VALVE_IDS = ['P-009', 'P-076', 'P-098', 'P-099', 'P-143', 'P-165', 'P-166', 'P-167', 'G-052'];
// The ids each New valve brings, from the acceptance criteria.
const BRINGS: Record<string, string[]> = {
  rpz: ['P-009', 'P-099'],
  double_check: ['P-009', 'P-099'],
  pvb: ['P-009', 'P-099'],
  avb: ['P-099'],
  mixing: ['P-076'],
  gas_regulator: ['G-052'],
  backwater: ['P-143'],
  aav: ['P-165', 'P-166', 'P-167'],
};
const valveIdsIn = (results: CheckResult[]) => VALVE_IDS.filter((id) => ids(results).has(id));

describe('EZD-662 AC-1 backflow devices', () => {
  it('a New RPZ, double check or PVB brings P-009 and P-099 on the device; not P-098 when it serves potable', () => {
    for (const kind of ['rpz', 'double_check', 'pvb']) {
      const results = run([valve(kind)]);
      expect(valveIdsIn(results), kind).toEqual(['P-009', 'P-099']);
      for (const id of ['P-009', 'P-099'])
        expect(of(results, id), `${kind} ${id}`).toEqual([expect.objectContaining({ objectId: V, status: 'reminder' })]);
    }
  });

  it('an atmospheric vacuum breaker brings P-099 and not P-009', () => {
    expect(valveIdsIn(run([valve('avb')]))).toEqual(['P-099']);
  });

  it('a backflow device set to serve irrigation also brings P-098', () => {
    expect(valveIdsIn(run([valve('pvb', { serves: 'irrigation' })]))).toEqual(['P-009', 'P-098', 'P-099']);
    expect(valveIdsIn(run([valve('avb', { serves: 'irrigation' })]))).toEqual(['P-098', 'P-099']);
  });

  it('an Existing or Demo backflow device brings none of them', () => {
    for (const status of ['existing', 'demo'])
      expect(valveIdsIn(run([valve('rpz', { status, serves: 'irrigation' })])), status).toEqual([]);
  });
});

describe('EZD-662 AC-2 mixing valve, regulator, backwater valve and air admittance valve', () => {
  it('each New kind brings its own ids and no other valve id, in both editions', () => {
    for (const edition of [FBC8, FBC9])
      for (const [kind, expected] of Object.entries(BRINGS))
        expect(valveIdsIn(run([valve(kind)], {}, edition)), `${edition} ${kind}`).toEqual(expected);
  });

  it('none appears without its kind: a model with no valve brings none of the valve ids', () => {
    const toilet = {
      id: uid(664),
      type: 'fixture',
      data: {
        geometry: { center: { x: 30, y: 30 }, axis: { x: 1, y: 0 } },
        status: 'new',
        level: F1,
        attributes: { kind: 'toilet', width: 20, depth: 28 },
      },
    } as unknown as ModelObject;
    expect(valveIdsIn(run([toilet]))).toEqual([]);
  });

  it('P-167 appears once for the dwelling, with two air admittance valves', () => {
    const results = run([valve('aav'), valve('aav', { id: uid(665) })]);
    expect(of(results, 'P-167')).toHaveLength(1);
    expect(of(results, 'P-165')).toHaveLength(2);
  });

  it('an Existing air admittance valve in a dwelling with other work still brings P-167, a Demo one does not', () => {
    expect(of(run([heater(), valve('aav', { status: 'existing' })], { closed_water_system: false }), 'P-167')).toHaveLength(1);
    expect(of(run([heater(), valve('aav', { status: 'demo' })], { closed_water_system: false }), 'P-167')).toEqual([]);
  });

  it('no valve id is left in the not checked list', () => {
    for (const edition of [FBC8, FBC9])
      for (const id of VALVE_IDS) expect(notCheckedRuleIds(edition), `${edition} ${id}`).not.toContain(id);
  });
});

describe('EZD-662 P-106 closed system from a potable backflow preventer (Settled row)', () => {
  const p106 = (objects: ModelObject[], project: Values = {}) => of(run(objects, project), 'P-106');

  it('a New storage water heater with a potable RPZ, double check or PVB warns with the project field not set', () => {
    for (const kind of ['rpz', 'double_check', 'pvb'])
      expect(p106([heater(), valve(kind, { status: 'existing' })]), kind).toEqual([
        expect.objectContaining({ status: 'fail', values: { closedSystem: true } }),
      ]);
  });

  it('the device overrides an open system answer', () => {
    expect(p106([heater(), valve('rpz')], { closed_water_system: false })).toEqual([
      expect.objectContaining({ status: 'fail' }),
    ]);
  });

  it('an atmospheric vacuum breaker, an irrigation device or a Demo one leaves it to the project field', () => {
    for (const v of [valve('avb'), valve('rpz', { serves: 'irrigation' }), valve('rpz', { status: 'demo' })]) {
      expect(p106([heater(), v], { closed_water_system: false })).toEqual([]);
      expect(p106([heater(), v])).toEqual([expect.objectContaining({ status: 'cannot_check' })]);
    }
  });
});
