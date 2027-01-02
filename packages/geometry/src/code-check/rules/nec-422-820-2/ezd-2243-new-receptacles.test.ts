// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the
// hydromassage tub and spa rules of NEC 422-820 (2 of 4). Expected results come from the catalog's check text
// (vault/spec/code-rules.json): NE4-099 "All 125 V single-phase receptacles ... within 6 ft horizontally of the inside
// walls of the tub must be GFCI protected"; NE4-105 "At least one 125 V, 15 or 20 A general-purpose receptacle located
// between 6 ft and 10 ft from the inside wall of the spa" (a dedicated receptacle serves one appliance, so it is not
// general-purpose; a floor receptacle is); NE4-106 "No receptacle closer than 6 ft ... Receptacles 125 V, 30 A or less
// within 10 ft ... must be GFCI protected". A dedicated receptacle is 240 V when its circuit has 2 poles
// (cabinets/created-items.ts). Distances are worked by hand, never from running the code. Model inches, y up.
import { describe, expect, it } from 'vitest';
import { F1 } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { necRules422820Part2 } from './index';
import { circuit, dedicated, fixture, floor, rect, room, runner, uid } from '../nec-240-410-3/ezd-2243-builders';

const { one, none } = runner(necRules422820Part2, expect);
const C = uid(2);
const D = uid(30);

// A 60 x 30 jetted tub: x 30 to 90, y 45 to 75. 72 in. above its top edge is y = 147.
const tub = fixture(uid(50), 'tub', { x: 60, y: 60 }, 60, 30, { code: { hydromassage: true } });

describe('EZD-2243 NE4-099: 125 V receptacles within 6 ft of a hydromassage tub need GFCI', () => {
  it('a floor receptacle and a 125 V dedicated receptacle 72 in. away without GFCI warn; with GFCI they pass', () => {
    const p: Point = { x: 60, y: 147 };
    expect(one('NE4-099', [tub, floor(D, p)])).toMatchObject({ objectId: D, status: 'fail', values: { measure: 'gfci' } });
    expect(one('NE4-099', [tub, circuit(C), dedicated(D, p, { circuit: C })])).toMatchObject({ objectId: D, status: 'fail' });
    none('NE4-099', [tub, floor(D, p, { protection: 'gfci' })]);
    none('NE4-099', [tub, circuit(C), dedicated(D, p, { circuit: C, protection: 'gfci' })]);
  });
  it('a 240 V dedicated receptacle (2-pole circuit) is not 125 V and is not checked', () => {
    none('NE4-099', [tub, circuit(C, { poles: 2, breaker: 30 }), dedicated(D, { x: 60, y: 147 }, { circuit: C })]);
  });
});

// Room A: x 0 to 200, y 0 to 240; room B: x 200 to 500. The spa's inside wall: x 60 to 120, y 0 to 60, so a device at
// (90, y) is y - 60 in. from it.
const ROOMS = [room(uid(10), rect(0, 0, 200, 240), null), room(uid(11), rect(200, 0, 500, 240), null)];
const SPA = uid(20);
const spa: ModelObject = {
  id: SPA,
  type: 'pool',
  data: {
    geometry: { boundary: rect(60, 0, 120, 60) },
    status: 'new',
    level: F1,
    attributes: { kind: 'spa', indoor: true, selfContained: false, integralGfci: true, rimHeight: null },
  },
} as ModelObject;

describe('EZD-2243 NE4-105: a general-purpose receptacle 6 ft to 10 ft from an indoor spa', () => {
  it('a floor receptacle at 8 ft counts; a dedicated receptacle at 8 ft does not', () => {
    none('NE4-105', [...ROOMS, spa, floor(D, { x: 90, y: 156 })]); // 96 in.
    expect(one('NE4-105', [...ROOMS, spa, circuit(C), dedicated(D, { x: 90, y: 156 }, { circuit: C })])).toMatchObject({
      objectId: SPA,
      status: 'fail',
    });
  });
});

describe('EZD-2243 NE4-106: no receptacle within 6 ft of a spa; 125 V within 10 ft needs GFCI', () => {
  it('a floor or dedicated receptacle 5 ft away warns on distance', () => {
    for (const o of [floor(D, { x: 90, y: 120 }, { protection: 'gfci' }), dedicated(D, { x: 90, y: 120 }, { protection: 'gfci' })]) {
      expect(one('NE4-106', [...ROOMS, spa, o])).toMatchObject({
        objectId: D,
        status: 'fail',
        values: { measure: 'spa_distance', measured: 60, required: 72 },
      });
    }
  });
  it('at 8 ft a floor or 125 V dedicated receptacle without GFCI warns; a 240 V dedicated one needs none', () => {
    expect(one('NE4-106', [...ROOMS, spa, floor(D, { x: 90, y: 156 })]).values).toMatchObject({ measure: 'gfci' });
    expect(
      one('NE4-106', [...ROOMS, spa, circuit(C), dedicated(D, { x: 90, y: 156 }, { circuit: C })]).values,
    ).toMatchObject({ measure: 'gfci' });
    none('NE4-106', [...ROOMS, spa, floor(D, { x: 90, y: 156 }, { protection: 'gfci' })]);
    none('NE4-106', [...ROOMS, spa, circuit(C, { poles: 2, breaker: 30 }), dedicated(D, { x: 90, y: 156 }, { circuit: C })]);
  });
});
