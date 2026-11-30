// EZD-615 (09a "Output: every line of math printed on E2.0"; 09r toggle fixture): a load calc by the optional method
// prints its pool lines on E2.0. Expected numbers are the 09r toggle fixture's (pool 50,810; 8,000 + 17,124 = 25,124).
import { optionalLoadCalc } from '@ezdraft/geometry/electrical';
import { describe, expect, it } from 'vitest';
import { LOAD_CALC_LABEL, loadCalcCells } from './panel-sheet-table';

describe('EZD-615 E2.0 cells for the optional method', () => {
  it('prints the pool, the first 8,000 at 100% and the rest at 40%', () => {
    const r = optionalLoadCalc({
      floorAreaSqFt: 2450,
      smallApplianceCircuits: 2,
      laundryCircuits: 1,
      serviceAmps: 200,
      loads: [
        { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
        { id: 'disp', name: 'Disposal', kind: 'fixed_appliance', va: 960 },
        { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 },
        { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
        { id: 'dry', name: 'Dryer', kind: 'dryer', va: 5000 },
        { id: 'rng', name: 'Range', kind: 'range', va: 12000 },
        { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
        { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200 },
      ],
    });
    const rows = loadCalcCells(r);
    const row = (label: string) => rows.find((x) => x[0] === label);
    expect(row(LOAD_CALC_LABEL.pool)?.[3]).toBe('50,810');
    expect(row(LOAD_CALC_LABEL.pool_first)).toEqual([
      'First 8,000 @100%',
      '220.83',
      '8,000 @100%',
      '8,000',
    ]);
    expect(row(LOAD_CALC_LABEL.pool_rest)).toEqual([
      'Rest @40%',
      '220.83',
      '42,810 @40%',
      '17,124',
    ]);
    expect(row(LOAD_CALC_LABEL.total)?.[3]).toBe('25,124 VA');
  });
});
