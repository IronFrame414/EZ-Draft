// EZD-661 (Q-0789; AC-EZD-661-1, AC-EZD-661-2; vault/build/assumptions/EZD-661.md Settled rows): the floor drain's code
// rules, run through the app's whole registry as the Check list runs them.
// - P-066 (catalog check text "Outlet at least 2 in. with removable strainer; drain inlet accessible; not located under
//   or blocked by a permanently installed appliance"): a 1-1/2 in. outlet warns and a 2 in. one passes; no removable
//   strainer warns; a drain inside the outline of a water heater, an air handler or a furnace warns, inside a washer's
//   or a dryer's it does not (Settled "P-066 permanently installed appliance"). A value not set is named in the
//   inspector's words.
// - P-170 (Reminder, "Floor drains and seldom-used traps"): appears for a New floor drain and not without one.
import { runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { F1, uid } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../server/messages/catalogs/en';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';
import { FLOOR_DRAIN_NEED } from './rule-sets/fbc-plumbing-2';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const F2 = '5a1c0e7e-2b5f-4d0a-9d55-1f0c2a6b7e11';
const registry = appRuleRegistry();
const run = (objects: ModelObject[], edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const DRAIN = uid(661);
const OTHER = uid(662);
const AT: Point = { x: 60, y: 60 };
// Far from the drain: (300, 300).
const AWAY: Point = { x: 300, y: 300 };

type Attrs = Record<string, unknown>;
const drain = (attrs: Attrs = {}, o: { status?: string; id?: string } = {}): ModelObject =>
  ({
    id: o.id ?? DRAIN,
    type: 'fixture',
    data: {
      geometry: { center: AT, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind: 'floor_drain', width: 6, depth: 6, ...attrs },
    },
  }) as unknown as ModelObject;
const GOOD = { outletSize: 2, removableStrainer: true, trapSealProtection: 'trap_primer' };

// A 22" x 22" fixture or a 24" x 24" hvac unit centered at `at`: a drain at (60, 60) is inside one centered there.
const fixture = (kind: string, at: Point, o: { status?: string; level?: string } = {}): ModelObject =>
  ({
    id: OTHER,
    type: 'fixture',
    data: {
      geometry: { center: at, axis: { x: 1, y: 0 } },
      status: o.status ?? 'existing',
      level: o.level ?? F1,
      attributes: { kind, width: 22, depth: 22 },
    },
  }) as unknown as ModelObject;
const hvac = (kind: string, at: Point, more: Attrs = {}): ModelObject =>
  ({
    id: OTHER,
    type: 'hvac',
    data: {
      geometry: { center: at, axis: { x: 1, y: 0 } },
      status: 'existing',
      level: F1,
      attributes: { kind, width: 24, depth: 24, ...more },
    },
  }) as unknown as ModelObject;

const p066 = (objects: ModelObject[]) => of(run(objects), 'P-066');

describe('EZD-661 P-066 floor drains (AC-EZD-661-1)', () => {
  it('a 1 1/2 in. outlet warns and a 2 in. outlet passes', () => {
    const small = p066([drain({ ...GOOD, outletSize: 1.5 })]);
    expect(small).toHaveLength(1);
    expect(small[0]).toMatchObject({ status: 'fail', objectId: DRAIN, values: { measured: 1.5, required: 2 } });
    expect(p066([drain(GOOD)])).toEqual([]);
    expect(p066([drain({ ...GOOD, outletSize: 3 })])).toEqual([]);
  });

  it('a drain with no removable strainer warns', () => {
    const r = p066([drain({ ...GOOD, removableStrainer: false })]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'fail', values: { strainer: false } });
  });

  it('inside the outline of a water heater warns; inside a washer or a dryer does not', () => {
    const heater = p066([drain(GOOD), fixture('water_heater', AT)]);
    expect(heater).toHaveLength(1);
    expect(heater[0]).toMatchObject({ status: 'fail', objectId: DRAIN, values: { under: 'water_heater' } });
    // Off to one side but still inside: the heater at (70, 60) spans x 59 to 81.
    expect(p066([drain(GOOD), fixture('water_heater', { x: 70, y: 60 })])).toHaveLength(1);
    expect(p066([drain(GOOD), fixture('washer', AT)])).toEqual([]);
    expect(p066([drain(GOOD), fixture('dryer', AT)])).toEqual([]);
    expect(p066([drain(GOOD), fixture('water_heater', AWAY)])).toEqual([]);
  });

  it('inside the outline of an air handler or a furnace warns; a supply register does not', () => {
    for (const kind of ['air_handler', 'gas_furnace', 'oil_furnace']) {
      const r = p066([drain(GOOD), hvac(kind, AT)]);
      expect(r, kind).toHaveLength(1);
      expect(r[0]?.values, kind).toMatchObject({ under: kind });
    }
    expect(p066([drain(GOOD), hvac('supply', AT)])).toEqual([]);
  });

  it('a demolished water heater or one on another floor does not block the drain', () => {
    expect(p066([drain(GOOD), fixture('water_heater', AT, { status: 'demo' })])).toEqual([]);
    expect(p066([drain(GOOD), fixture('water_heater', AT, { level: F2 })])).toEqual([]);
  });

  it('a value not set is named in the inspector\'s words, never a pass', () => {
    const none = p066([drain()]);
    expect(none).toHaveLength(1);
    expect(none[0]).toMatchObject({ status: 'cannot_check', need: 'Outlet size' });
    const noStrainer = p066([drain({ outletSize: 2 })]);
    expect(noStrainer[0]).toMatchObject({ status: 'cannot_check', need: 'Removable strainer' });
    expect(FLOOR_DRAIN_NEED).toEqual({
      outletSize: en['office.inspector.floor_drain.outlet_size'],
      removableStrainer: en['office.inspector.floor_drain.removable_strainer'],
    });
  });

  it('runs on a New floor drain only, in both editions, and is no longer listed as not checked', () => {
    expect(p066([drain({ ...GOOD, outletSize: 1.5 }, { status: 'existing' })])).toEqual([]);
    expect(of(run([drain({ ...GOOD, outletSize: 1.5 })], FBC8), 'P-066')).toHaveLength(1);
    expect(notCheckedRuleIds(FBC8)).not.toContain('P-066');
    expect(notCheckedRuleIds(FBC9)).not.toContain('P-066');
  });
});

describe('EZD-661 P-170 trap seal protection (AC-EZD-661-2)', () => {
  it('appears for a New floor drain', () => {
    const r = of(run([drain(GOOD)]), 'P-170');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'reminder', objectId: DRAIN });
  });

  it('does not appear without one', () => {
    expect(of(run([fixture('washer', AT, { status: 'new' })]), 'P-170')).toEqual([]);
    expect(of(run([drain(GOOD, { status: 'existing' })]), 'P-170')).toEqual([]);
    expect(of(run([]), 'P-170')).toEqual([]);
  });

  it('appears once for each New floor drain, in both editions, and is no longer listed as not checked', () => {
    expect(of(run([drain(GOOD), drain(GOOD, { id: uid(663) })]), 'P-170')).toHaveLength(2);
    expect(of(run([drain(GOOD)], FBC8), 'P-170')).toHaveLength(1);
    expect(notCheckedRuleIds(FBC8)).not.toContain('P-170');
    expect(notCheckedRuleIds(FBC9)).not.toContain('P-170');
  });
});
