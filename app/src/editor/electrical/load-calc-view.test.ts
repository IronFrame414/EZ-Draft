// EZD-608 (AC-EZD-608-1 "Loading past the threshold turns the bar amber", AC-EZD-608-2 "above 100% red"; S06 Service
// bar "Green below the warning threshold, amber at or above it, red above 100% of service"; S06 Load calc line rows;
// Appliance rating override; vault/build/assumptions/EZD-608.md Settled rows). The house is the 09a worked example
// (2,450 sq ft, 2 small-appliance and 1 laundry circuit, the 09a loads, 200 A service): 35,868 VA, 149.5 A, which is
// 75% of 200 A with 50.5 A spare (board S06Electrical "75% of 200A service", "50.5 A spare"). Other expected numbers
// are worked by hand from the 09a rules and written beside each test.
import { parseStoredObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { applyEditTo, makeEdit, type Change, type Objects } from '../model/patches';
import { roomValue, uid } from '../tools/test-utils/fixtures';
import {
  countChange,
  LOAD_CALC_START,
  loadCalcView,
  loadWarningThreshold,
  overrideChange,
  serviceLevel,
  storedLoadCalc,
  type LoadCalcView,
} from './load-calc-view';
import { electricalObjects, PANEL_A } from './test-fixture';

const HOUSE_LOADS = [
  { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance' as const, va: 1200 },
  { id: 'disp', name: 'Disposal', kind: 'fixed_appliance' as const, va: 960, motor: true },
  { id: 'mw', name: 'Microwave', kind: 'fixed_appliance' as const, va: 1500 },
  { id: 'wh', name: 'Water heater', kind: 'fixed_appliance' as const, va: 4500 },
  { id: 'dry', name: 'Dryer', kind: 'dryer' as const, va: 4000 },
  { id: 'rng', name: 'Range', kind: 'range' as const, va: 12000 },
  { id: 'heat', name: 'Heat strips', kind: 'heating' as const, va: 9600 },
  { id: 'ac', name: 'A/C', kind: 'cooling' as const, va: 4200, motor: true },
];

const houseCalc = (over: Record<string, unknown> = {}) => ({
  method: 'standard',
  floorAreaSqFt: 2450,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  loads: HOUSE_LOADS,
  overrides: {},
  ...over,
});

/** The fixture model without its rooms; the panel gets `calc` (none when undefined) and `serviceSize`. */
function house(
  calc: Record<string, unknown> | 'none' = houseCalc(),
  serviceSize = 200,
  rooms: Point[][] = [],
): Map<string, ObjectValue> {
  const objects = new Map<string, ObjectValue>(
    [...electricalObjects()].filter(([, v]) => v.type !== 'room'),
  );
  const panel = structuredClone(objects.get(PANEL_A)!);
  const attrs = (panel.data as { attributes: Record<string, unknown> }).attributes;
  attrs.serviceSize = serviceSize;
  if (calc !== 'none') attrs.loadCalc = calc;
  objects.set(PANEL_A, panel);
  rooms.forEach((b, i) => objects.set(uid(960 + i), roomValue(b, `Room ${i}`, null)));
  return objects;
}

const done = (v: LoadCalcView) => {
  if (v.state !== 'done') throw new Error(JSON.stringify(v));
  return v;
};

const apply = (objects: Objects, change: Change | null): Objects => {
  expect(change).not.toBeNull();
  return applyEditTo(objects, makeEdit(objects, [change!]), 'forward');
};

describe('EZD-608 service bar colour', () => {
  // 149.5 A of 200 A is 74.75%, shown as 75% (board): the shown percent is what meets the threshold.
  it('AC-EZD-608-1: green below the threshold, amber at or above it', () => {
    expect(serviceLevel(1495, 200, 80)).toBe('ok');
    expect(serviceLevel(1495, 200, 75)).toBe('amber');
    expect(serviceLevel(1495, 200, 74)).toBe('amber');
    expect(serviceLevel(1495, 200, 76)).toBe('ok');
    // 160 A of 200 A is 80%: at the threshold is amber; 158.9 A is 79.45%, shown 79%.
    expect(serviceLevel(1600, 200, 80)).toBe('amber');
    expect(serviceLevel(1589, 200, 80)).toBe('ok');
  });

  it('AC-EZD-608-2: red above 100% of service, whatever the threshold', () => {
    // 149.5 A on a 125 A service is over.
    expect(serviceLevel(1495, 125, 80)).toBe('red');
    expect(serviceLevel(1495, 125, null)).toBe('red');
    // 200.8 A on 200 A prints as 100% yet is above it.
    expect(serviceLevel(2008, 200, 80)).toBe('red');
    // Exactly 100% is not above 100%: amber with a threshold, green without.
    expect(serviceLevel(2000, 200, 80)).toBe('amber');
    expect(serviceLevel(2000, 200, null)).toBe('ok');
  });

  it('Settled: with the threshold Not set there is no amber', () => {
    expect(serviceLevel(1495, 200, null)).toBe('ok');
    expect(serviceLevel(1990, 200, null)).toBe('ok');
  });

  it('reads "Load warning (% of service)" from the Defaults; Not set is null', () => {
    expect(loadWarningThreshold({ load_warning_threshold: 80 })).toBe(80);
    expect(loadWarningThreshold({ load_warning_threshold: null })).toBeNull();
    expect(loadWarningThreshold({})).toBeNull();
  });
});

describe('EZD-608 load calc view of the 09a house', () => {
  it('every line with its basis, in the board order, and the total, amps and service', () => {
    const v = done(loadCalcView(house(), {}, null));
    expect(v.lines.map((l) => [l.key, l.va])).toEqual([
      ['general_lighting', 7350],
      ['small_appliance', 3000],
      ['laundry', 1500],
      ['demand', 6098],
      ['fixed_appliances', 6120],
      ['dryer', 5000],
      ['range', 8000],
      ['heating_cooling', 9600],
      ['largest_motor', 1050],
    ]);
    const basis = Object.fromEntries(v.lines.map((l) => [l.key, l.basis]));
    expect(basis.general_lighting).toEqual({
      key: 'office.electrical.load_calc.basis.area',
      values: { sqft: 2450, each: 3 },
    });
    expect(basis.small_appliance).toEqual({
      key: 'office.electrical.load_calc.basis.circuits',
      values: { count: 2, each: 1500 },
    });
    expect(basis.demand).toEqual({ key: 'office.electrical.load_calc.basis.demand_2' });
    expect(basis.fixed_appliances).toEqual({
      key: 'office.electrical.load_calc.basis.percent_of',
      values: { sum: 8160, percent: 75 },
    });
    expect(basis.range).toEqual({ key: 'office.electrical.load_calc.basis.range_column_c' });
    expect(basis.dryer).toEqual({
      key: 'office.electrical.load_calc.basis.ref',
      values: { ref: '220.54' },
    });
    expect(basis.heating_cooling).toEqual({
      key: 'office.electrical.load_calc.basis.ref',
      values: { ref: '220.60' },
    });
    expect(v.lines.find((l) => l.key === 'range')!.label).toEqual({
      key: 'office.electrical.load_calc.line.range',
      values: { kw: 12 },
    });
    // The rule above Demand stands for the subtotal (board).
    expect(v.lines.filter((l) => l.ruleAbove).map((l) => l.key)).toEqual(['demand']);
    expect(v.totalVa).toBe(35868);
    expect(v.ampsTenths).toBe(1495);
    expect(v.service).toEqual({ amps: 200, percent: 75, spareTenths: 505, level: 'ok', fill: 75 });
  });

  it('AC-EZD-608-1: a 75% threshold turns the bar amber; 80% leaves it green', () => {
    expect(done(loadCalcView(house(), {}, 75)).service?.level).toBe('amber');
    expect(done(loadCalcView(house(), {}, 80)).service?.level).toBe('ok');
  });

  it('AC-EZD-608-2: the same house on a 125 A service is red, 24.5 A over, the bar full', () => {
    // 149.5 A / 125 A = 119.6%, shown 120%; 125 - 149.5 = -24.5 A.
    const v = done(loadCalcView(house(houseCalc(), 125), {}, 80));
    expect(v.service).toEqual({ amps: 125, percent: 120, spareTenths: -245, level: 'red', fill: 100 });
  });

  it('the lines with loads list them; the fixed appliances line holds four', () => {
    const v = done(loadCalcView(house(), {}, null));
    const fixed = v.lines.find((l) => l.key === 'fixed_appliances')!;
    expect(fixed.loads.map((r) => [r.id, r.name, r.va, r.overridden])).toEqual([
      ['dw', { text: 'Dishwasher' }, 1200, false],
      ['disp', { text: 'Disposal' }, 960, false],
      ['mw', { text: 'Microwave' }, 1500, false],
      ['wh', { text: 'Water heater' }, 4500, false],
    ]);
    expect(fixed.overridden).toBe(false);
    const small = v.lines.find((l) => l.key === 'small_appliance')!;
    expect(small.count).toEqual({ field: 'smallApplianceCircuits', value: 2 });
    expect(v.lines.find((l) => l.key === 'laundry')!.count).toEqual({
      field: 'laundryCircuits',
      value: 1,
    });
  });

  it('a missing input is the error naming it', () => {
    const v = loadCalcView(house(houseCalc({ floorAreaSqFt: null })), {}, null);
    expect(v).toMatchObject({ state: 'error', errors: [{ code: 'missing_floor_area' }] });
  });

  it('no panel: nothing to work out', () => {
    const objects = new Map(
      [...electricalObjects()].filter(([, v]) => v.type !== 'panel' && v.type !== 'circuit'),
    );
    expect(loadCalcView(objects, {}, null)).toEqual({ state: 'no_panel' });
  });
});

describe('EZD-608 a panel with no stored load calc', () => {
  // 2,450 sq ft as two rooms: 30 x 45 ft (1,350) and 22 x 50 ft (1,100), in inches.
  const rect = (x: number, w: number, h: number): Point[] => [
    { x, y: 0 },
    { x: x + w, y: 0 },
    { x: x + w, y: h },
    { x, y: h },
  ];
  const rooms = [rect(0, 360, 540), rect(400, 264, 600)];

  it('is worked out from the rooms with 2 small-appliance and 1 laundry circuit (S06 Empty)', () => {
    const v = done(loadCalcView(house('none', 200, rooms), {}, null));
    // 7,350 + 3,000 + 1,500 = 11,850; demand 3,000 + 35% of 8,850 = 6,097.5, half up 6,098; 6,098 / 240 = 25.4 A.
    expect(v.lines.map((l) => l.key)).toEqual([
      'general_lighting',
      'small_appliance',
      'laundry',
      'demand',
    ]);
    expect(v.totalVa).toBe(6098);
    expect(v.ampsTenths).toBe(254);
    expect(storedLoadCalc(house('none'), PANEL_A)).toEqual(LOAD_CALC_START);
  });

  it('with no rooms either, names the square footage', () => {
    expect(loadCalcView(house('none'), {}, null)).toMatchObject({
      state: 'error',
      errors: [{ code: 'missing_floor_area' }],
    });
  });

  it('the first edit stores the start values with it, and the panel still parses', () => {
    const before = house('none', 200, rooms);
    const after = apply(before, countChange(before, PANEL_A, 'laundryCircuits', 2));
    expect(storedLoadCalc(after, PANEL_A)).toEqual({ ...LOAD_CALC_START, laundryCircuits: 2 });
    const p = after.get(PANEL_A)!;
    expect(
      parseStoredObject({ id: PANEL_A, type: p.type, schema_version: p.schemaVersion, data: p.data })
        .ok,
    ).toBe(true);
    // A second laundry circuit adds 1,500 VA at 35% in the demand: 6,098 + 525 = 6,623.
    expect(done(loadCalcView(after, {}, null)).totalVa).toBe(6623);
  });
});

describe('EZD-608 appliance rating override', () => {
  it('changes only that load in this project, marked overridden', () => {
    const before = house();
    // Dishwasher 1,200 -> 1,700: fixed appliances 8,660 x 75% = 6,495, 375 more than 6,120; total 36,243 VA.
    const after = apply(before, overrideChange(before, PANEL_A, 'dw', 1700));
    expect(storedLoadCalc(after, PANEL_A).overrides).toEqual({ dw: 1700 });
    // The load's own rating is kept; the override stands beside it.
    expect(storedLoadCalc(after, PANEL_A).loads.find((l) => l.id === 'dw')?.va).toBe(1200);
    const v = done(loadCalcView(after, {}, null));
    const fixed = v.lines.find((l) => l.key === 'fixed_appliances')!;
    expect(fixed.va).toBe(6495);
    expect(fixed.overridden).toBe(true);
    expect(fixed.loads.find((r) => r.id === 'dw')).toMatchObject({ va: 1700, overridden: true });
    expect(fixed.loads.find((r) => r.id === 'mw')).toMatchObject({ va: 1500, overridden: false });
    expect(v.lines.find((l) => l.key === 'dryer')!.overridden).toBe(false);
    expect(v.totalVa).toBe(36243);
  });

  it('clearing it goes back to the rating it had', () => {
    const once = apply(house(), overrideChange(house(), PANEL_A, 'dw', 1700));
    const cleared = apply(once, overrideChange(once, PANEL_A, 'dw', null));
    expect(storedLoadCalc(cleared, PANEL_A).overrides).toEqual({});
    expect(done(loadCalcView(cleared, {}, null)).totalVa).toBe(35868);
  });

  it('a load with no rating of its own shows the company default; overriding it beats the default', () => {
    const loads = HOUSE_LOADS.map((l) =>
      l.id === 'dry' ? { ...l, va: null, applianceType: 'dryer' } : l,
    );
    const objects = house(houseCalc({ loads }));
    const dryer = (o: Objects) =>
      done(loadCalcView(o, { dryer: 5000 }, null)).lines.find((l) => l.key === 'dryer')!;
    expect(dryer(objects).loads[0]).toMatchObject({ id: 'dry', va: 5000, overridden: false });
    // Dryer 5,600 (over the 5,000 minimum): the line is 5,600.
    const after = apply(objects, overrideChange(objects, PANEL_A, 'dry', 5600));
    expect(dryer(after)).toMatchObject({ va: 5600, overridden: true });
  });

  it('refuses a rating that is not above zero, and a count that is not a whole number', () => {
    expect(overrideChange(house(), PANEL_A, 'dw', 0)).toBeNull();
    expect(overrideChange(house(), PANEL_A, 'dw', Number.NaN)).toBeNull();
    expect(countChange(house(), PANEL_A, 'smallApplianceCircuits', 1.5)).toBeNull();
    expect(countChange(house(), PANEL_A, 'smallApplianceCircuits', -1)).toBeNull();
  });
});
