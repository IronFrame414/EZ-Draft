// EZD-615 AC-EZD-615-1 ("one fixture per case returns the expected amps and pass or fail") and AC-EZD-615-2 (the
// toggle changes the total on the existing-dwelling fixture). Every expected number is from the worked examples in
// vault/spec/sections/09r-load-calc-examples.md (Q-0761) or 09a, never from running the code.
import { describe, expect, it } from 'vitest';
import {
  breakerSizes,
  loadCalcBy,
  loadCalcCase,
  nextSize,
  NO_CHANGE_TEXT,
  SERVICE_SIZES,
  type LoadCalcCaseInput,
} from './load-calc-cases';
import {
  cookingDemand,
  optionalLoadCalc,
  optionalPoolDemand,
  standardLoadCalc,
  type LoadCalcInput,
  type LoadCalcLoad,
} from './load-calc';

type Ok = Extract<ReturnType<typeof optionalLoadCalc>, { ok: true }>;
const ok = (r: ReturnType<typeof optionalLoadCalc>): Ok => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r;
};

// 09r "Toggle fixture: the 09a house under 220.83(A)": the dryer's nameplate is 5,000 (the pool takes nameplate).
const house09a: LoadCalcInput = {
  floorAreaSqFt: 2450,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  serviceAmps: 200,
  loads: [
    { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
    { id: 'disp', name: 'Disposal', kind: 'fixed_appliance', va: 960, motor: true },
    { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 },
    { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
    { id: 'dry', name: 'Dryer', kind: 'dryer', va: 5000 },
    { id: 'rng', name: 'Range', kind: 'range', applianceType: 'range', va: 12000 },
    { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
    { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true },
  ],
};

describe('EZD-615 AC-EZD-615-2 the toggle on the existing-dwelling fixture (09r toggle fixture)', () => {
  it('optional method: pool 50,810, 8,000 + 17,124 = 25,124 VA, 104.7 A', () => {
    const r = ok(optionalLoadCalc(house09a));
    const va = (k: string) => r.lines.filter((l) => l.key === k).map((l) => l.va);
    expect(va('general_lighting')).toEqual([7350]);
    expect(va('small_appliance')).toEqual([3000]);
    expect(va('laundry')).toEqual([1500]);
    // Dishwasher, disposal, microwave, water heater, dryer and range at nameplate.
    expect(va('appliances')).toEqual([1200 + 960 + 1500 + 4500 + 5000 + 12000]);
    // (A): heat strips and cooling, both existing, in the pool.
    expect(va('heating_cooling')).toEqual([9600 + 4200]);
    expect(va('pool')).toEqual([50810]);
    expect(va('pool_first')).toEqual([8000]);
    expect(va('pool_rest')).toEqual([17124]);
    expect(r.totalVa).toBe(25124);
    expect(r.ampsTenths).toBe(1047);
    expect(r.lines.some((l) => l.key === 'largest_motor' || l.key === 'demand')).toBe(false);
  });

  it('the toggle changes the total from 35,868 (standard) to 25,124 (optional), −10,744 VA', () => {
    const off = ok(loadCalcBy(house09a, 'standard'));
    const on = ok(loadCalcBy(house09a, 'optional'));
    expect(off.totalVa).toBe(35868);
    expect(off.ampsTenths).toBe(1495);
    expect(on.totalVa).toBe(25124);
    expect(on.totalVa - off.totalVa).toBe(-10744);
  });

  it('the published necmastery pool: 44,280 → 8,000 + 14,512 = 22,512 (pool arithmetic only)', () => {
    expect(optionalPoolDemand(44280)).toEqual({ first: 8000, rest: 36280, restVa: 14512 });
  });
});

// 09r "Existing load E (the published house without the EV)": pool 36,600, 19,440 VA, 81.0 A.
const E: LoadCalcLoad[] = [
  { id: 'rng', name: 'Range', kind: 'range', applianceType: 'range', va: 12000 },
  { id: 'dry', name: 'Dryer', kind: 'dryer', va: 5000 },
  { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
  { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
  { id: 'ac', name: 'A/C', kind: 'cooling', va: 4000, motor: true },
];
const houseE = (loads: LoadCalcLoad[], serviceAmps = 100, edition?: 'nec2020'): LoadCalcInput => ({
  floorAreaSqFt: 1800,
  // 09r: "Small-appliance and laundry 4,500": two small-appliance circuits and one laundry circuit.
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  serviceAmps,
  loads,
  ...(edition === undefined ? {} : { edition }),
});

describe('EZD-615 09r existing load E', () => {
  it('pool 36,600, 8,000 + 11,440 = 19,440 VA, 81.0 A', () => {
    const r = ok(optionalLoadCalc(houseE(E)));
    expect(r.lines.find((l) => l.key === 'pool')?.va).toBe(36600);
    expect(r.lines.find((l) => l.key === 'pool_rest')?.va).toBe(11440);
    expect([r.totalVa, r.ampsTenths]).toEqual([19440, 810]);
  });
});

const run = (i: Partial<LoadCalcCaseInput> & Pick<LoadCalcCaseInput, 'case' | 'calc'>) =>
  loadCalcCase({ method: 'optional', ...i });

describe('EZD-615 AC-EZD-615-1 case 1: circuits added to an existing panel (09r 1a-1c)', () => {
  const adds: LoadCalcLoad[] = [
    { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 },
    { id: 'sa', name: 'Small-appliance circuit', kind: 'other', va: 1500 },
    { id: 'ind', name: 'Induction cooktop', kind: 'range', applianceType: 'cooktop', va: 7200 },
  ];
  const poles = [{ poles: 1 as const }, { poles: 1 as const }, { poles: 2 as const }];

  it('1a: pool 46,800, 23,520 VA, 98.0 A, spaces 4 needed of 4 open: Pass', () => {
    const r = run({
      case: 'circuits_added',
      calc: houseE([...E, ...adds]),
      newCircuits: poles,
      spaces: 4,
    });
    if (!r.ok || r.case !== 'circuits_added') throw new Error('expected case 1');
    expect(r.calc.lines.find((l) => l.key === 'pool')?.va).toBe(46800);
    expect([r.calc.totalVa, r.calc.ampsTenths]).toEqual([23520, 980]);
    expect(r.spaces).toEqual({ open: 4, needed: 4, pass: true });
    expect([r.ampsPass, r.pass]).toEqual([true, true]);
  });

  it('1b: as 1a with 3 open spaces: Fail on spaces', () => {
    const r = run({
      case: 'circuits_added',
      calc: houseE([...E, ...adds]),
      newCircuits: poles,
      spaces: 3,
    });
    if (!r.ok || r.case !== 'circuits_added') throw new Error('expected case 1');
    expect(r.calc.ampsTenths).toBe(980);
    expect(r.spaces).toEqual({ open: 3, needed: 4, pass: false });
    expect([r.ampsPass, r.pass]).toEqual([true, false]);
  });

  it('1c: plus a second water heater 4,800 (2P): pool 51,600, 25,440 VA, 106.0 A, 6 / 6: Fail on amps', () => {
    const wh2: LoadCalcLoad = {
      id: 'wh2',
      name: 'Water heater 2',
      kind: 'fixed_appliance',
      va: 4800,
    };
    const r = run({
      case: 'circuits_added',
      calc: houseE([...E, ...adds, wh2]),
      newCircuits: [...poles, { poles: 2 }],
      spaces: 6,
    });
    if (!r.ok || r.case !== 'circuits_added') throw new Error('expected case 1');
    expect(r.calc.lines.find((l) => l.key === 'pool')?.va).toBe(51600);
    expect([r.calc.totalVa, r.calc.ampsTenths]).toEqual([25440, 1060]);
    expect(r.spaces).toEqual({ open: 6, needed: 6, pass: true });
    expect([r.ampsPass, r.pass]).toEqual([false, false]);
  });

  it('asks for the open spaces and the service size before it calculates', () => {
    const r = run({ case: 'circuits_added', calc: houseE(E, 0), newCircuits: poles, spaces: null });
    expect(r.ok ? [] : r.errors).toEqual([
      { code: 'missing_case_input', input: 'service_size' },
      { code: 'missing_case_input', input: 'open_spaces' },
    ]);
  });
});

describe('EZD-615 AC-EZD-615-1 case 2: service upgrade (09a worked example)', () => {
  it('standard method 35,868 VA, 149.5 A, next service size 150 A', () => {
    const r = loadCalcCase({ case: 'service_upgrade', method: 'standard', calc: house09a });
    if (!r.ok || r.case !== 'service_upgrade') throw new Error('expected case 2');
    expect([r.calc.totalVa, r.calc.ampsTenths, r.nextServiceAmps]).toEqual([35868, 1495, 150]);
  });

  it('09a sizes: 100, 125, 150, 200, 225, 300, 400 A', () => {
    expect(SERVICE_SIZES).toEqual([100, 125, 150, 200, 225, 300, 400]);
    expect(nextSize(36001, SERVICE_SIZES)).toBe(200);
    expect(nextSize(96001, SERVICE_SIZES)).toBeNull();
  });
});

describe('EZD-615 AC-EZD-615-1 case 3: subpanel feeder (09r 3a-3c)', () => {
  const unit: LoadCalcInput = {
    floorAreaSqFt: 600,
    smallApplianceCircuits: 2,
    laundryCircuits: 0,
    serviceAmps: null,
    loads: [
      { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
      { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
      { id: 'rng', name: 'Range', kind: 'range', applianceType: 'range', va: 8000 },
      { id: 'heat', name: 'Heat', kind: 'heating', va: 5000 },
      { id: 'ac', name: 'Cooling', kind: 'cooling', va: 2400, motor: true },
    ],
  };

  it('3a: every line, 22,930 VA, 95.5 A feeder, 100 A breaker', () => {
    const r = loadCalcCase({ case: 'subpanel_feeder', method: 'standard', calc: unit });
    if (!r.ok || r.case !== 'subpanel_feeder') throw new Error('expected case 3');
    expect(r.calc.lines.map((l) => [l.key, l.va])).toEqual([
      ['general_lighting', 1800],
      ['small_appliance', 3000],
      ['laundry', 0],
      ['subtotal', 4800],
      ['demand', 3630],
      ['fixed_appliances', 5700],
      ['range', 8000],
      ['heating_cooling', 5000],
      ['largest_motor', 600],
      ['total', 22930],
    ]);
    expect(r.calc.lines.find((l) => l.key === 'fixed_appliances')?.detail).toMatchObject({
      percent: 100,
    });
    expect([r.calc.ampsTenths, r.breakerAmps]).toEqual([955, 100]);
  });

  it('3b: 24,000 VA, 100.0 A, 100 A (at the size is enough); 3c: 24,240 VA, 101.0 A, 110 A', () => {
    // An "other" load tops the 3a unit up to the 09r totals: 22,930 + 1,070 = 24,000 and + 1,310 = 24,240.
    const at = (extra: number) => {
      const r = loadCalcCase({
        case: 'subpanel_feeder',
        method: 'standard',
        calc: {
          ...unit,
          loads: [...unit.loads, { id: 'x', name: 'Other', kind: 'other', va: extra }],
        },
      });
      if (!r.ok || r.case !== 'subpanel_feeder') throw new Error('expected case 3');
      return [r.calc.totalVa, r.calc.ampsTenths, r.breakerAmps];
    };
    expect(at(1070)).toEqual([24000, 1000, 100]);
    expect(at(1310)).toEqual([24240, 1010, 110]);
    // Exact VA: one VA over 100 A × 240 needs the next size, though it prints as 100.0 A.
    expect(nextSize(24001, breakerSizes())).toBe(110);
  });

  it('the 2023 Table 240.6(A) list; the 2020 list has no 10 A', () => {
    expect(breakerSizes('nec2023')).toEqual([
      10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250,
      300, 350, 400,
    ]);
    expect(breakerSizes('nec2020')[0]).toBe(15);
    expect(nextSize(2000, breakerSizes('nec2023'))).toBe(10);
    expect(nextSize(2000, breakerSizes('nec2020'))).toBe(15);
  });
});

describe('EZD-615 AC-EZD-615-1 case 4: large add (09r 4a-4c)', () => {
  const large = (loads: LoadCalcLoad[], service: number, edition?: 'nec2020') => {
    const r = run({ case: 'large_add', calc: houseE(loads, service, edition) });
    if (!r.ok || r.case !== 'large_add') throw new Error(JSON.stringify(r));
    return r;
  };
  const ev = (va: number): LoadCalcLoad => ({
    id: 'ev',
    name: 'EV charger',
    kind: 'ev_charger',
    va,
  });

  it('4a: EV 7,680 outside the pool: 19,440 + 7,680 = 27,120 VA, 113.0 A on 100 A: Fail', () => {
    const r = large([...E, ev(7680)], 100);
    expect(r.calc.lines.find((l) => l.key === 'pool')?.va).toBe(36600);
    expect(r.calc.lines.find((l) => l.key === 'ev_charger')?.va).toBe(7680);
    expect([r.calc.totalVa, r.calc.ampsTenths, r.pass]).toEqual([27120, 1130, false]);
  });

  it('4b: EV 5,760 under the 2023 NEC counts 7,200: 26,640 VA, 111.0 A: Fail', () => {
    const r = large([...E, ev(5760)], 100);
    expect(r.calc.lines.find((l) => l.key === 'ev_charger')?.va).toBe(7200);
    expect([r.calc.totalVa, r.calc.ampsTenths, r.pass]).toEqual([26640, 1110, false]);
  });

  it('4b-2020: the same charger under the 2020 NEC counts nameplate: 25,200 VA, 105.0 A: Fail', () => {
    const r = large([...E, ev(5760)], 100, 'nec2020');
    expect(r.calc.lines.find((l) => l.key === 'ev_charger')?.va).toBe(5760);
    expect([r.calc.totalVa, r.calc.ampsTenths, r.pass]).toEqual([25200, 1050, false]);
  });

  it('4c: new heat pump under 220.83(B), the existing A/C removed: 17,840 + 9,600 = 27,440 VA, 114.3 A on 125 A: Pass', () => {
    const loads: LoadCalcLoad[] = [
      ...E.filter((l) => l.id !== 'ac'),
      { id: 'hp', name: 'Heat pump', kind: 'cooling', va: 4800, motor: true, newLoad: true },
      { id: 'strips', name: 'Heat strips', kind: 'heating', va: 9600, newLoad: true },
    ];
    const r = large(loads, 125);
    expect(r.calc.lines.find((l) => l.key === 'pool')?.va).toBe(32600);
    expect(r.calc.lines.find((l) => l.key === 'pool_rest')?.va).toBe(9840);
    const hvac = r.calc.lines.find((l) => l.key === 'heating_cooling');
    expect([hvac?.ref, hvac?.va, hvac?.detail.used]).toEqual(['220.83(B)', 9600, 'heating']);
    expect([r.calc.totalVa, r.calc.ampsTenths, r.pass]).toEqual([27440, 1143, true]);
  });
});

describe('EZD-615 AC-EZD-615-1 case 5: like-for-like panel replacement', () => {
  const circuits = [{ poles: 1 as const }, { poles: 2 as const }, { poles: 2 as const }];
  it('no load calculation; the new panel must have the spaces the existing circuits take', () => {
    const r = loadCalcCase({
      case: 'like_for_like',
      method: 'standard',
      calc: house09a,
      existingCircuits: circuits,
      spaces: 5,
    });
    expect(r).toEqual({
      ok: true,
      case: 'like_for_like',
      text: 'No change in load; service unchanged',
      spaces: { open: 5, needed: 5, pass: true },
      pass: true,
    });
    expect(NO_CHANGE_TEXT).toBe('No change in load; service unchanged');
    const short = loadCalcCase({
      case: 'like_for_like',
      method: 'standard',
      calc: house09a,
      existingCircuits: circuits,
      spaces: 4,
    });
    expect(short.ok && short.case === 'like_for_like' ? [short.spaces, short.pass] : null).toEqual([
      { open: 4, needed: 5, pass: false },
      false,
    ]);
  });
});

describe('EZD-615 09r Table 220.55 rows (standard method and case 3)', () => {
  const cook = (...items: { va: number; applianceType?: string; room?: string }[]) =>
    cookingDemand(items.map((x, i) => ({ id: `c${i}`, ...x })))?.va;

  it('R1-R7', () => {
    expect(cook({ va: 14000, applianceType: 'range' })).toBe(8800); // R1
    expect(
      cook(
        { va: 7200, applianceType: 'cooktop', room: 'k' },
        { va: 4800, applianceType: 'wall_oven', room: 'k' },
      ),
    ).toBe(8000); // R2
    expect(
      cook(
        { va: 7600, applianceType: 'cooktop', room: 'k' },
        { va: 6000, applianceType: 'wall_oven', room: 'k' },
      ),
    ).toBe(8800); // R3
    expect(cook({ va: 12000, applianceType: 'range' }, { va: 10000, applianceType: 'range' })).toBe(
      11000,
    ); // R4
    expect(cook({ va: 4800, applianceType: 'wall_oven' })).toBe(4800); // R5
    expect(cook({ va: 27000, applianceType: 'range' })).toBe(14000); // R6
    expect(
      cook(
        { va: 7200, applianceType: 'cooktop', room: 'k' },
        { va: 4800, applianceType: 'wall_oven', room: 'd' },
      ),
    ).toBe(11000); // R7
  });

  it('column C by count: 3 = 14,000, 4 = 17,000, 5 = 20,000; more than 5 or over 27 kW is the error', () => {
    const r = (n: number) =>
      Array.from({ length: n }, () => ({ va: 8000, applianceType: 'range' }));
    expect(cook(...r(3))).toBe(14000);
    expect(cook(...r(4))).toBe(17000);
    expect(cook(...r(5))).toBe(20000);
    expect(cook(...r(6))).toBeUndefined();
    expect(cook({ va: 27001, applianceType: 'range' })).toBeUndefined();
  });

  it('a range over 27 kW gives the calc error naming the range line', () => {
    const r = standardLoadCalc({
      ...house09a,
      loads: [{ id: 'big', name: 'Range', kind: 'range', va: 28000 }],
    });
    expect(r.ok ? [] : r.errors).toEqual([{ code: 'range_unsupported', loadIds: ['big'] }]);
  });

  it('the standard method prints R2 as one range at 8,000', () => {
    const loads = house09a.loads.filter((l) => l.kind !== 'range');
    const r = ok(
      standardLoadCalc({
        ...house09a,
        loads: [
          ...loads,
          {
            id: 'ct',
            name: 'Cooktop',
            kind: 'range',
            applianceType: 'cooktop',
            room: 'k',
            va: 7200,
          },
          {
            id: 'ov',
            name: 'Wall oven',
            kind: 'range',
            applianceType: 'wall_oven',
            room: 'k',
            va: 4800,
          },
        ],
      }),
    );
    expect(r.lines.find((l) => l.key === 'range')?.va).toBe(8000);
    expect(r.totalVa).toBe(35868);
  });
});

describe('EZD-615 09r EV charger in the standard method by edition', () => {
  it('2023: the larger of nameplate or 7,200; 2020: nameplate', () => {
    const loads = [
      ...house09a.loads,
      { id: 'ev', name: 'EV', kind: 'ev_charger' as const, va: 5760 },
    ];
    const at = (edition?: 'nec2020') =>
      ok(standardLoadCalc({ ...house09a, loads, ...(edition ? { edition } : {}) })).lines.find(
        (l) => l.key === 'ev_charger',
      )?.va;
    expect(at()).toBe(7200);
    expect(at('nec2020')).toBe(5760);
  });

  it('pass compares exact VA: 24,001 VA on 100 A fails though it prints 100.0 A', () => {
    const r = ok(
      standardLoadCalc({
        floorAreaSqFt: 1,
        smallApplianceCircuits: 0,
        laundryCircuits: 0,
        serviceAmps: 100,
        // Demand on 3 VA is 3; the "other" line tops it up to 24,001.
        loads: [{ id: 'x', name: 'Other', kind: 'other', va: 23998 }],
      }),
    );
    expect([r.totalVa, r.ampsTenths, r.service?.pass]).toEqual([24001, 1000, false]);
  });
});
