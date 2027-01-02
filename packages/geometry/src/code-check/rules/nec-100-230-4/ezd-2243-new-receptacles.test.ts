// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the switched
// receptacle of NE2-119 and NE2-120 (vault/spec/code-rules.json: "one or more switch-controlled receptacles may stand
// in for the ceiling or wall lighting outlet" in rooms other than kitchens, bathrooms and, in 2023, laundry areas). A
// floor receptacle on a switch leg stands in; a dedicated receptacle serves its appliance, never the room's lighting.
// Never from running the code.
import { describe, expect, it } from 'vitest';
import { wallObj } from '../../../rooms/test-utils/fixtures';
import { necRules100230Part4 } from './index';
import { dedicated, dev, floor, rect, room, runner, uid, zone } from '../nec-240-410-3/ezd-2243-builders';

const { one, none } = runner(necRules100230Part4, expect);
const R = uid(1);
const Z = uid(5);
const D = uid(30);
// A 10 x 10 ft room with its four walls.
const walled = (roomType: string) => [
  room(R, rect(0, 0, 120, 120), roomType),
  wallObj(uid(40), { x: 0, y: 0 }, { x: 120, y: 0 }),
  wallObj(uid(41), { x: 120, y: 0 }, { x: 120, y: 120 }),
  wallObj(uid(42), { x: 120, y: 120 }, { x: 0, y: 120 }),
  wallObj(uid(43), { x: 0, y: 120 }, { x: 0, y: 0 }),
];
// A switch whose zone holds only the receptacle at (60, 20).
const switched = (make: typeof floor) => [
  zone(Z, R, rect(40, 0, 80, 40)),
  dev(uid(31), 'switch_single', { x: 1, y: 60 }, { zone: Z }),
  make(D, { x: 60, y: 20 }),
];

describe('EZD-2243 NEC 100-230 (4 of 4): a switched floor receptacle, not a dedicated one', () => {
  it('NE2-119: a Living room lit only by a switched floor receptacle passes; by a dedicated receptacle in the zone it warns', () => {
    none('NE2-119', [...walled('living'), ...switched(floor)]);
    expect(one('NE2-119', [...walled('living'), ...switched(dedicated)])).toMatchObject({ objectId: R, status: 'fail' });
  });

  it('NE2-120: a Kitchen lit only by a switched floor receptacle warns under NE2-120; a dedicated receptacle is not a switched receptacle', () => {
    expect(one('NE2-120', [...walled('kitchen'), ...switched(floor)])).toMatchObject({ objectId: R, status: 'fail', values: { measure: 'switched_receptacle' } });
    none('NE2-120', [...walled('kitchen'), ...switched(dedicated)]);
    expect(one('NE2-119', [...walled('kitchen'), ...switched(dedicated)])).toMatchObject({ objectId: R, status: 'fail' });
  });
});
