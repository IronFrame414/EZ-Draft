// EZD-640 (Q-0181; Q-0766 "every company can edit, add and delete rows"; Q-0770; vault/spec/sections/09s-common-
// loads-seed.md; assumptions EZD-640). Expected values: the 09s Seed rows (type and calc kind, volts, amps, VA) and Rules
// (VA = volts × amps; refrigerator and washer for reference only), and the calc kinds of assumptions EZD-607 "Which
// fixtures make which lines".
import { describe, expect, it } from 'vitest';
import { createApplianceDefaults } from './defaults-source';
import {
  COMMON_LOADS_SEED,
  COMMON_LOADS_SEED_VA,
  isLoadType,
  loadKindOf,
  nextCustomType,
  parseApplianceRatingsBody,
  ratingVa,
} from './ratings';

// 09s rows 1 to 16: type id, volts, amps, VA.
const SEED_09S: [string, number, number, number][] = [
  ['range', 240, 48.75, 11700],
  ['cooktop', 240, 30.8, 7392],
  ['wall_oven', 240, 15.4, 3696],
  ['microwave', 120, 14, 1680],
  ['hood', 120, 2.5, 300],
  ['refrigerator', 120, 6.5, 780],
  ['dishwasher', 120, 10, 1200],
  ['disposal', 120, 6.3, 756],
  ['washer', 120, 10, 1200],
  ['dryer', 240, 22.5, 5400],
  ['water_heater', 240, 18.75, 4500],
  ['heat_strips', 240, 41.7, 10008],
  ['ac', 240, 17.5, 4200],
  ['ev_charger_32', 240, 32, 7680],
  ['ev_charger_48', 240, 48, 11520],
  ['pool_pump', 240, 10, 2400],
];

describe('EZD-640 the common loads seed', () => {
  it('holds the 16 rows of 09s, with VA = volts × amps', () => {
    expect(COMMON_LOADS_SEED.map((r) => [r.applianceType, r.volts, r.amps, ratingVa(r)])).toEqual(
      SEED_09S,
    );
    expect(COMMON_LOADS_SEED_VA).toEqual(Object.fromEntries(SEED_09S.map((r) => [r[0], r[3]])));
  });

  it('the seeded list saves back through the Settings body as it is (Q-0766)', () => {
    expect(parseApplianceRatingsBody({ rows: COMMON_LOADS_SEED })).toEqual(COMMON_LOADS_SEED);
  });

  it('each type is placed on the line of its 09s calc kind; reference rows are not placed', () => {
    expect(loadKindOf('range')).toEqual({ kind: 'range' });
    expect(loadKindOf('cooktop')).toEqual({ kind: 'range' });
    expect(loadKindOf('wall_oven')).toEqual({ kind: 'range' });
    expect(loadKindOf('dishwasher')).toEqual({ kind: 'fixed_appliance' });
    expect(loadKindOf('disposal')).toEqual({ kind: 'fixed_appliance', motor: true });
    expect(loadKindOf('water_heater')).toEqual({ kind: 'fixed_appliance' });
    expect(loadKindOf('dryer')).toEqual({ kind: 'dryer' });
    expect(loadKindOf('heat_strips')).toEqual({ kind: 'heating' });
    expect(loadKindOf('ac')).toEqual({ kind: 'cooling', motor: true });
    expect(loadKindOf('ev_charger_32')).toEqual({ kind: 'ev_charger' });
    expect(loadKindOf('ev_charger_48')).toEqual({ kind: 'ev_charger' });
    expect(loadKindOf('pool_pump')).toEqual({ kind: 'other', motor: true });
    expect(loadKindOf('refrigerator')).toBeNull();
    expect(loadKindOf('washer')).toBeNull();
    expect(loadKindOf('toaster')).toBeNull();
  });
});

describe('EZD-640 a load the company adds', () => {
  it('gets a new random custom type id, never one in use, and counts as other load', () => {
    // random() = 0 gives "0000000000"; taken, the next draw (0.5 → base-36 "i") is used.
    const draws = [...Array(10).fill(0), ...Array(10).fill(0.5)];
    const id = nextCustomType(['range', 'custom_0000000000'], () => draws.shift()!);
    expect(id).toBe('custom_iiiiiiiiii');
    expect(isLoadType(nextCustomType([]))).toBe(true);
    expect(loadKindOf('custom_iiiiiiiiii')).toEqual({ kind: 'other' });
  });

  it('custom ids are custom_ and 1 to 32 lower-case letters or digits (the 40-character type check)', () => {
    for (const ok of ['custom_1', 'custom_x7k2m9q0ab', `custom_${'a'.repeat(32)}`])
      expect(isLoadType(ok), ok).toBe(true);
    for (const bad of ['custom_', `custom_${'a'.repeat(33)}`, 'custom_X', 'custom_a-b', 'Custom_1'])
      expect(isLoadType(bad), bad).toBe(false);
  });

  it('saves beside the seed rows, each custom id once', () => {
    const hotTub = { applianceType: 'custom_1', name: 'Hot tub', volts: 240, amps: 30 };
    expect(parseApplianceRatingsBody({ rows: [...COMMON_LOADS_SEED, hotTub] })).toEqual([
      ...COMMON_LOADS_SEED,
      hotTub,
    ]);
    expect(parseApplianceRatingsBody({ rows: [hotTub, hotTub] })).toBeNull();
    expect(
      parseApplianceRatingsBody({ rows: [{ ...hotTub, applianceType: 'custom_' }] }),
    ).toBeNull();
  });
});

describe('EZD-640 the browser copy keeps the list for the picker', () => {
  it('is empty until read, then holds the rows in the Add order and tells listeners when a row is renamed', async () => {
    let rows = [
      { applianceType: 'custom_1', name: 'Hot tub', volts: 240, amps: 30 },
      { applianceType: 'dishwasher', name: 'Dishwasher', volts: 120, amps: 10 },
    ];
    const source = createApplianceDefaults(async () => new Response(JSON.stringify({ rows })));
    expect(source.rows()).toEqual([]);
    let told = 0;
    source.subscribe(() => told++);
    await source.load();
    expect(source.rows().map((r) => r.applianceType)).toEqual(['dishwasher', 'custom_1']);
    expect(told).toBe(1);
    // Only the name changes: the VA map is the same, the list is not.
    rows = rows.map((r) => (r.applianceType === 'custom_1' ? { ...r, name: 'Spa' } : r));
    const map = source.get();
    await source.load();
    expect(told).toBe(2);
    expect(source.get()).toBe(map);
    expect(source.rows().find((r) => r.applianceType === 'custom_1')?.name).toBe('Spa');
  });
});
