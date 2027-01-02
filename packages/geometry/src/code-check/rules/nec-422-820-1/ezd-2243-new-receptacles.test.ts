// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the
// appliance rules of NEC 422-820 (1 of 4). Expected results come from the catalog's check text
// (vault/spec/code-rules.json): NE4-012 "a dishwasher GFCI therefore cannot be a receptacle hidden behind the
// dishwasher"; NE4-014 the individual appliance circuit rated not less than the appliance; NE4-015 fastened-in-place
// equipment at most 50 percent "when the circuit also supplies lighting or receptacles"; NE4-024 the disposer cord 36 in.
// at most; NE4-025 the dishwasher receptacle "in the space ADJACENT to the dishwasher space ..., not behind the
// dishwasher"; NE4-028 the hood receptacle "on an INDIVIDUAL branch circuit"; NE4-039 the receptacle "accessible without
// removing the appliance". The receptacle placing the appliance creates sits on the wall behind it
// (cabinets/created-items.ts), in its bay. Never from running the code.
import { describe, expect, it } from 'vitest';
import { F1 } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { necRules422820Part1 } from './index';
import { circuit, dedicated, fixture, floor, runner, uid } from '../nec-240-410-3/ezd-2243-builders';

const { one, none } = runner(necRules422820Part1, expect);
const AP = uid(10);
const C = uid(2);
const D = uid(30);
const D2 = uid(31);

function epoint(serves: string, amps: number, circuitId = C): ModelObject {
  return {
    id: uid(40),
    type: 'utility_point',
    data: {
      geometry: { point: { x: 300, y: 10 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'electric', volts: 120, amps, servesObjectId: serves, circuit: circuitId, protection: null },
    },
  } as ModelObject;
}
// A 24 x 24 dishwasher x 18 to 42, y 96 to 120; its back is the top (y 120) and its bay reaches 3 in. past it.
const dishwasher = (code?: Record<string, unknown>) => fixture(AP, 'dishwasher', { x: 30, y: 108 }, 24, 24, code ? { code } : {});
const BEHIND: Point = { x: 30, y: 121 };

describe('EZD-2243 NEC 422-820 (1 of 4): the receptacle behind an appliance', () => {
  it('NE4-012: a dedicated receptacle behind the dishwasher as its GFCI device warns; a GFCI breaker passes', () => {
    expect(one('NE4-012', [dishwasher(), circuit(C), dedicated(D, BEHIND, { circuit: C, code: { gfci_location: 'receptacle' } })])).toMatchObject({
      objectId: D,
      status: 'fail',
      values: { measure: 'gfci_accessible' },
    });
    none('NE4-012', [dishwasher(), circuit(C), dedicated(D, BEHIND, { circuit: C, code: { gfci_location: 'breaker' } })]);
  });

  it('NE4-025: the dedicated receptacle placing a dishwasher creates behind it warns, as a floor receptacle in its bay does', () => {
    for (const make of [dedicated, floor]) {
      expect(one('NE4-025', [dishwasher(), make(D, BEHIND)])).toMatchObject({ objectId: AP, status: 'fail', values: { measure: 'receptacle_behind' } });
    }
    // In the cabinet beside, 25 in. along, it passes.
    none('NE4-025', [dishwasher(), dedicated(D, { x: 55, y: 121 })]);
  });

  it('NE4-039: a dedicated receptacle behind a dishwasher asks whether it is accessible; not accessible warns', () => {
    expect(one('NE4-039', [dishwasher(), dedicated(D, BEHIND)])).toMatchObject({ objectId: D, status: 'cannot_check', need: 'Receptacle is accessible' });
    expect(one('NE4-039', [dishwasher(), dedicated(D, BEHIND, { code: { accessible: false } })])).toMatchObject({ objectId: D, status: 'fail' });
    none('NE4-039', [dishwasher(), dedicated(D, BEHIND, { code: { accessible: true } })]);
  });

  it('NE4-024: a cord-connected disposer with its dedicated receptacle 17 in. away passes; 40 in. warns', () => {
    // An 8 x 8 disposer x 56 to 64, y 96 to 104.
    const disp = fixture(AP, 'disposal', { x: 60, y: 100 }, 8, 8, { code: { cord_connected: true } });
    none('NE4-024', [disp, dedicated(D, { x: 60, y: 121 })]);
    expect(one('NE4-024', [disp, dedicated(D, { x: 104, y: 100 })])).toMatchObject({ objectId: AP, status: 'fail', values: { measure: 'cord_length' } });
  });

  it('NE4-028: a dedicated receptacle above a hood must be alone on its circuit; shared with another receptacle it warns', () => {
    // A 30 x 20 hood x 45 to 75, y 100 to 120.
    const hood = fixture(AP, 'hood', { x: 60, y: 110 }, 30, 20);
    none('NE4-028', [hood, circuit(C), dedicated(D, { x: 60, y: 121 }, { circuit: C })]);
    expect(one('NE4-028', [hood, circuit(C), dedicated(D, { x: 60, y: 121 }, { circuit: C }), dedicated(D2, { x: 10, y: 60 }, { circuit: C })])).toMatchObject({
      objectId: AP,
      status: 'fail',
      values: { measure: 'individual_circuit' },
    });
  });
});

describe('EZD-2243 NEC 422-820 (1 of 4): appliance circuits (NE4-014, 015)', () => {
  it('NE4-014: a dishwasher whose only other outlet is its own dedicated receptacle is on an individual circuit: 16 A on 15 A warns', () => {
    const objects = [dishwasher(), epoint(AP, 16), circuit(C, { breaker: 15 }), dedicated(D, BEHIND, { circuit: C })];
    expect(one('NE4-014', objects)).toMatchObject({ objectId: AP, status: 'fail', values: { measure: 'circuit_rating', breaker: 15, amps: 16 } });
  });

  it('NE4-015: a 12 A dishwasher on a 20 A circuit that also feeds a dedicated receptacle elsewhere warns (10 A, 50%)', () => {
    const objects = [dishwasher(), epoint(AP, 12), circuit(C), dedicated(D, { x: 100, y: 60 }, { circuit: C })];
    expect(one('NE4-015', objects)).toMatchObject({ objectId: AP, status: 'fail', values: { measure: 'shared_circuit', limit: 10 } });
    none('NE4-015', [dishwasher(), epoint(AP, 10), circuit(C), dedicated(D, { x: 100, y: 60 }, { circuit: C })]);
  });
});
