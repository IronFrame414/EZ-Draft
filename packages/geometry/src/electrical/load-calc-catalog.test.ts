// EZD-1602 (S09:54 "load calc reads ratings from catalog specs first, then standard defaults"; assumptions EZD-607
// "Rating order: catalog item rating, then the appliance default (EZD-614), then the calc error"; vault/build/
// assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602" (b)). The 09a worked example's house (load-calc.test.ts)
// with its dishwasher drawn from the catalog: no rating of its own, linked to an item rated 120 V x 10 A = 1,200 VA, the
// 09a dishwasher. With the item's rating the 220.53 line is 09a's 6,120 VA ((1,200 + 960 + 1,500 + 4,500) x 75%); with
// only the 1,500 VA company default it is (1,500 + 960 + 1,500 + 4,500) x 75% = 6,345 VA.
import { describe, expect, it } from 'vitest';
import { optionalLoadCalc, standardLoadCalc, type LoadCalcInput, type LoadCalcLoad } from './load-calc';

const ITEM = 'A0000000-0000-4000-8000-000000000001';
const KEY = `catalog:${ITEM.toLowerCase()}`;

const loads: LoadCalcLoad[] = [
  { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', applianceType: 'dishwasher', va: null, catalogItemId: ITEM },
  { id: 'disp', name: 'Disposal', kind: 'fixed_appliance', va: 960, motor: true },
  { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 },
  { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
  { id: 'dry', name: 'Dryer', kind: 'dryer', va: 4000 },
  { id: 'rng', name: 'Range', kind: 'range', va: 12000 },
  { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
  { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true },
];

const house = (defaults: Record<string, number>): LoadCalcInput => ({
  floorAreaSqFt: 2450,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  loads,
  serviceAmps: 200,
  defaults,
});

const fixed = (input: LoadCalcInput) => {
  const r = standardLoadCalc(input);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.lines.find((l) => l.key === 'fixed_appliances')?.va;
};

describe('EZD-1602 the load calc reads the linked catalog item first', () => {
  it("the item's rating comes before the company default", () => {
    expect(fixed(house({ dishwasher: 1500, [KEY]: 1200 }))).toBe(6120);
  });

  it('an item with no rating falls to the company default', () => {
    expect(fixed(house({ dishwasher: 1500 }))).toBe(6345);
  });

  it('a project override still comes first', () => {
    expect(fixed({ ...house({ dishwasher: 1500, [KEY]: 900 }), overrides: { dw: 1200 } })).toBe(6120);
  });

  it('neither: the calc error names the load', () => {
    const r = standardLoadCalc(house({}));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContainEqual({ code: 'missing_rating', loadId: 'dw', name: 'Dishwasher' });
  });

  it('the optional method reads it the same way', () => {
    expect(optionalLoadCalc(house({ [KEY]: 1200 })).ok).toBe(true);
    expect(optionalLoadCalc(house({})).ok).toBe(false);
  });
});
