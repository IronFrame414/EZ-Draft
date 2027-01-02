// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the rules
// of NEC 100-230 (1 of 4), NE2-011 to NE2-047. Expected results come from the catalog's check text
// (vault/spec/code-rules.json): NE2-012 and NE2-042 name a GFCI receptacle behind a dishwasher; NE2-035 "receptacles";
// NE2-041 "device fed by two circuits"; NE2-043 to 047 "every receptacle" in the listed locations; NE2-044 "240 V 30 A
// dryer and 50 A range receptacles"; NE2-011 is about the surfaces that get the countertop receptacle rules. Never from
// running the code.
import { describe, expect, it } from 'vitest';
import { necRules100230Part1 } from './index';
import {
  circuit,
  dedicated,
  duplex,
  fixture,
  floor,
  rect,
  room,
  runner,
  top,
  uid,
} from '../nec-240-410-3/ezd-2243-builders';

const { one, none } = runner(necRules100230Part1, expect);
const R = uid(1);
const C = uid(2);
const D = uid(30);
const KINDS = [
  ['dedicated', dedicated],
  ['floor', floor],
] as const;

describe('EZD-2243 NEC 100-230 (1 of 4): dedicated and floor receptacles', () => {
  // A kitchen with a dishwasher x 36 to 60, y 96 to 120 against the top wall, the receptacle behind it.
  const behind = (make: typeof dedicated, code?: Record<string, unknown>) => [
    room(R, rect(0, 0, 120, 120), 'kitchen'),
    fixture(uid(10), 'dishwasher', { x: 48, y: 108 }, 24, 24),
    circuit(C, { protection: 'gfci', dedicated: true }),
    make(D, { x: 48, y: 119 }, { circuit: C, code }),
  ];
  for (const id of ['NE2-012', 'NE2-042']) {
    for (const [name, make] of KINDS) {
      it(`${id}: a GFCI protected ${name} receptacle behind a dishwasher asks where its GFCI is, and warns at the receptacle`, () => {
        expect(one(id, behind(make))).toMatchObject({ objectId: D, status: 'cannot_check', need: 'GFCI device location' });
        expect(one(id, behind(make, { gfci_location: 'receptacle' }))).toMatchObject({ objectId: D, status: 'fail' });
        none(id, behind(make, { gfci_location: 'breaker' }));
      });
    }
  }

  it('NE2-035: the polarity reminder appears on a New dedicated or floor receptacle when it is the only outlet', () => {
    for (const [, make] of KINDS) {
      expect(one('NE2-035', [room(R, rect(0, 0, 120, 120), 'bedroom'), make(D, { x: 60, y: 60 })])).toMatchObject({
        objectId: D,
        status: 'reminder',
      });
    }
  });

  it('NE2-041: a New dedicated or floor receptacle is asked whether two circuits feed it; tied breakers pass', () => {
    for (const [, make] of KINDS) {
      expect(one('NE2-041', [circuit(C), make(D, { x: 0, y: 0 }, { circuit: C })])).toMatchObject({
        status: 'cannot_check',
        need: 'Fed by two circuits',
      });
      expect(
        one('NE2-041', [circuit(C, { code: { handle_tie: false } }), make(D, { x: 0, y: 0 }, { circuit: C, code: { two_circuits: true } })]),
      ).toMatchObject({ objectId: D, status: 'fail' });
      none('NE2-041', [circuit(C, { code: { handle_tie: true } }), make(D, { x: 0, y: 0 }, { circuit: C, code: { two_circuits: true } })]);
    }
  });

  it('NE2-043: a dedicated or floor receptacle 30 in. from a lavatory needs GFCI; with GFCI it passes', () => {
    for (const [, make] of KINDS) {
      // The lavatory covers x 50 to 70, y 91 to 109; the receptacle at (20, 100) is 30 in. from its edge x 50.
      const objects = (protection?: 'gfci') => [
        room(R, rect(0, 0, 120, 120), 'bedroom'),
        fixture(uid(10), 'lavatory', { x: 60, y: 100 }, 20, 18),
        make(D, { x: 20, y: 100 }, protection ? { protection } : {}),
      ];
      expect(one('NE2-043', objects())).toMatchObject({ objectId: D, status: 'fail', values: { measure: 'gfci' } });
      none('NE2-043', objects('gfci'));
    }
  });

  it('NE2-044: a dedicated receptacle on a 2-pole circuit (a range or dryer receptacle) in a Laundry needs GFCI; on a 1-pole circuit it is not 240 V', () => {
    const laundry = (poles: 1 | 2, protection?: 'gfci') => [
      room(R, rect(0, 0, 120, 120), 'laundry'),
      circuit(C, { poles, breaker: 30, dedicated: true, protection: protection ?? null }),
      dedicated(D, { x: 60, y: 119 }, { circuit: C }),
    ];
    expect(one('NE2-044', laundry(2))).toMatchObject({ objectId: D, status: 'fail', values: { measure: 'gfci' } });
    none('NE2-044', laundry(2, 'gfci'));
    none('NE2-044', laundry(1));
    // A floor receptacle is a 125 V receptacle.
    none('NE2-044', [room(R, rect(0, 0, 120, 120), 'laundry'), floor(D, { x: 60, y: 60 })]);
  });

  it('NE2-045: a dedicated or floor receptacle in a bathroom needs GFCI', () => {
    for (const [, make] of KINDS) {
      // A bathroom by NE2-006: a basin and a toilet, as the slot's own test draws it.
      const bath = (protection?: 'gfci') => [
        room(R, rect(0, 0, 120, 120), 'other'),
        fixture(uid(10), 'lavatory', { x: 20, y: 100 }, 20, 18),
        fixture(uid(11), 'toilet', { x: 80, y: 100 }, 18, 28),
        make(D, { x: 119, y: 40 }, protection ? { protection } : {}),
      ];
      expect(one('NE2-045', bath())).toMatchObject({ objectId: D, status: 'fail' });
      none('NE2-045', bath('gfci'));
    }
  });

  it('NE2-046: a dedicated (a freezer or opener receptacle, as the text names) or floor receptacle in a Garage needs GFCI', () => {
    for (const [, make] of KINDS) {
      expect(one('NE2-046', [room(R, rect(0, 0, 240, 240), 'garage'), make(D, { x: 100, y: 239 })])).toMatchObject({
        objectId: D,
        status: 'fail',
      });
      none('NE2-046', [room(R, rect(0, 0, 240, 240), 'garage'), make(D, { x: 100, y: 239 }, { protection: 'gfci' })]);
    }
  });

  it('NE2-047: an outdoor dedicated or floor receptacle (in no room) needs GFCI', () => {
    for (const [, make] of KINDS) {
      expect(one('NE2-047', [room(R, rect(0, 0, 120, 120), 'living'), make(D, { x: 60, y: -12 })])).toMatchObject({
        objectId: D,
        status: 'fail',
      });
      none('NE2-047', [room(R, rect(0, 0, 120, 120), 'living'), make(D, { x: 60, y: -12 }, { protection: 'gfci' })]);
    }
  });

  it('NE2-011: a dedicated or floor receptacle beside a countertop is not asked its surface type (it serves no countertop); a duplex is', () => {
    const base = [room(R, rect(0, 0, 120, 120), 'kitchen'), top(uid(40), rect(0, 95, 120, 120))];
    expect(one('NE2-011', [...base, duplex(D, { x: 60, y: 119 })])).toMatchObject({ status: 'cannot_check', need: 'Surface' });
    none('NE2-011', [...base, dedicated(D, { x: 60, y: 119 })]);
    none('NE2-011', [...base, floor(D, { x: 60, y: 90 })]);
  });
});
