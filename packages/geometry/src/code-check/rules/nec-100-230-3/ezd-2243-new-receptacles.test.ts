// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the rules
// of NEC 100-230 (3 of 4), NE2-083 to NE2-116. Expected results come from the catalog's check text
// (vault/spec/code-rules.json): NE2-083 a 10 A circuit "may NOT supply receptacles"; NE2-084 the bathroom circuit's
// outlets; NE2-085 80 percent (12 A on 15 A); NE2-086 50 percent with lights or receptacles (10 A on 20 A); NE2-087 a
// plug-in appliance on 30 A at most 24 A; NE2-091 "a receptacle installed for a specific appliance ... within 6 ft";
// NE2-095 "a floor receptacle counts toward the wall spacing only if it is within 18 in. of the wall"; NE2-097 "all
// wall, floor and countertop receptacles" on 20 A small-appliance circuits; NE2-098 "no dishwasher"; NE2-108 a porch
// receptacle; NE2-109 the laundry receptacle within 6 ft of the washer; NE2-110 and 111 required garage receptacles "in
// addition to receptacles for specific equipment"; NE2-114 a hallway 10 ft or longer; NE2-116 the HVAC service
// receptacle within 25 ft. Never from running the code.
import { describe, expect, it } from 'vitest';
import { wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject } from '../../../schema';
import { necRules100230Part3 } from './index';
import {
  FBC9,
  circuit,
  dedicated,
  dev,
  duplex,
  electricPoint,
  fixture,
  floor,
  hvac,
  rect,
  room,
  runner,
  uid,
} from '../nec-240-410-3/ezd-2243-builders';

const { one, none, results } = runner(necRules100230Part3, expect);
const R = uid(1);
const R2 = uid(3);
const C = uid(2);
const D = uid(30);
const D2 = uid(31);
const F = uid(10);
// A 240 x 120 room, x 0 to 240, y 0 to 120; a second one beside it, x 260 to 500.
const ROOM = (type: string | null, code?: Record<string, unknown>) => room(R, rect(0, 0, 240, 120), type, code);
const ROOM2 = (type: string) => room(R2, rect(260, 0, 500, 120), type);
const BATH = () => [ROOM('bath'), fixture(uid(11), 'lavatory', { x: 40, y: 12 }, 20, 18), fixture(uid(12), 'toilet', { x: 40, y: 100 }, 20, 28)];

describe('EZD-2243 NEC 100-230 (3 of 4): circuit loads (NE2-083 to 087)', () => {
  it('NE2-083 (9th Edition): a 10 A circuit feeding a dedicated or floor receptacle warns', () => {
    for (const make of [dedicated, floor]) {
      expect(one('NE2-083', [ROOM('bedroom'), circuit(C, { breaker: 10 }), make(D, { x: 60, y: 60 }, { circuit: C })], FBC9)).toMatchObject({
        objectId: C,
        status: 'fail',
        values: { measure: 'ten_amp', load: 'receptacle' },
      });
    }
  });

  it('NE2-084: a 20 A circuit feeding a bathroom floor receptacle and a Bedroom receptacle warns; a bathroom dedicated receptacle is not a bathroom receptacle', () => {
    const shared = (make: typeof floor) => [...BATH(), ROOM2('bedroom'), circuit(C), make(D, { x: 120, y: 60 }, { circuit: C }), duplex(D2, { x: 300, y: 1 }, { circuit: C })];
    expect(one('NE2-084', shared(floor))).toMatchObject({ objectId: C, status: 'fail', values: { measure: 'bath_circuit' } });
    none('NE2-084', shared(dedicated));
  });

  it('NE2-084: a shared laundry circuit still warns when a dryer\'s 240 V dedicated receptacle has its own 2-pole circuit; a washer\'s 125 V one on its own circuit is the laundry circuit', () => {
    // NE2-064 check text: the laundry circuit is 20 A, 120 V, even with a 240 V unit (AC-EZD-2243-3).
    const C3 = uid(5);
    const shared = [ROOM('laundry'), ROOM2('bedroom'), circuit(C), duplex(D, { x: 60, y: 1 }, { circuit: C }), duplex(D2, { x: 300, y: 1 }, { circuit: C })];
    expect(one('NE2-084', shared)).toMatchObject({ objectId: C, status: 'fail', values: { measure: 'laundry_circuit' } });
    const dryer = [circuit(C3, { poles: 2, breaker: 30, dedicated: true }), dedicated(uid(32), { x: 180, y: 1 }, { circuit: C3 })];
    expect(one('NE2-084', [...shared, ...dryer])).toMatchObject({ objectId: C, status: 'fail', values: { measure: 'laundry_circuit' } });
    const washer = [circuit(C3, { dedicated: true }), dedicated(uid(32), { x: 180, y: 1 }, { circuit: C3 })];
    expect(results('NE2-084', [...shared, ...washer]).filter((r) => r.objectId === C)).toEqual([]);
  });

  it('NE2-085: a 13 A refrigerator plugged into its dedicated receptacle on a shared 15 A circuit warns (12 A most); 12 A passes', () => {
    // A 30 x 30 refrigerator centered at (60, 18) covers y 3 to 33; its receptacle at (60, 1) is 2 in. behind it.
    const on = (amps: number) => [
      ROOM('kitchen'),
      fixture(F, 'refrigerator', { x: 60, y: 18 }, 30, 30, { code: { nameplate_amps: amps } }),
      circuit(C, { breaker: 15 }),
      dedicated(D, { x: 60, y: 1 }, { circuit: C }),
      duplex(D2, { x: 200, y: 1 }, { circuit: C }),
    ];
    expect(one('NE2-085', on(13))).toMatchObject({ objectId: F, status: 'fail', values: { measure: 'cord_share', appliance: 13, max: 12 } });
    none('NE2-085', on(12));
  });

  it('NE2-086: a 12 A disposal on a 20 A circuit that also feeds a dedicated receptacle warns (10 A most); alone it is not asked', () => {
    const disposal = fixture(F, 'disposal', { x: 150, y: 12 }, 10, 10);
    const base = [ROOM('kitchen'), disposal, circuit(C), electricPoint(uid(40), { x: 150, y: 1 }, F, C, 12)];
    expect(one('NE2-086', [...base, dedicated(D, { x: 60, y: 1 }, { circuit: C })])).toMatchObject({
      objectId: C,
      status: 'fail',
      values: { measure: 'fastened_share', total: 12, max: 10 },
    });
    none('NE2-086', base);
  });

  it('NE2-087: a 25 A dryer plugged into its dedicated receptacle on a 30 A circuit warns (24 A most); 24 A passes', () => {
    const on = (amps: number) => [
      ROOM('laundry'),
      fixture(F, 'dryer', { x: 60, y: 16 }, 27, 28, { code: { nameplate_amps: amps } }),
      circuit(C, { breaker: 30, poles: 2, dedicated: true }),
      dedicated(D, { x: 60, y: 1 }, { circuit: C }),
    ];
    expect(one('NE2-087', on(25))).toMatchObject({ objectId: C, status: 'fail', values: { measure: 'cord_load', appliance: 25, max: 24 } });
    none('NE2-087', on(24));
  });
});

describe('EZD-2243 NEC 100-230 (3 of 4): receptacles in rooms (NE2-091 to 099)', () => {
  it('NE2-091: a New refrigerator with its dedicated receptacle behind it passes; a floor receptacle 72 in. away passes; 72 1/16 in. warns', () => {
    // The refrigerator covers x 15 to 45, y 3 to 33.
    const fridge = fixture(F, 'refrigerator', { x: 30, y: 18 }, 30, 30);
    none('NE2-091', [ROOM('kitchen'), fridge, dedicated(D, { x: 30, y: 1 })]);
    none('NE2-091', [ROOM('kitchen'), fridge, floor(D, { x: 117, y: 18 })]);
    expect(one('NE2-091', [ROOM('kitchen'), fridge, floor(D, { x: 117.0625, y: 18 })])).toMatchObject({ objectId: F, status: 'fail' });
  });

  // Four duplexes and a fifth receptacle round the 720 in. wall line (s 0, 144, 288, 432, 576, the slot's own FIVE):
  // every point is 72 in. or less from one when the fifth counts.
  const FOUR = () => [duplex(uid(50), { x: 0, y: 0 }), duplex(uid(51), { x: 144, y: 0 }), duplex(uid(52), { x: 240, y: 48 }), duplex(uid(53), { x: 168, y: 120 })];
  it('NE2-095: a floor receptacle 12 in. from the wall counts toward the wall spacing; 20 in. from it does not (over 18 in.)', () => {
    // The fifth at (24, 108) projects to s 576 on the top wall, 12 in. off it (24 in. from the left wall); at (24, 100)
    // it is 20 in. off the top wall.
    none('NE2-093', [ROOM('bedroom'), ...FOUR(), floor(D, { x: 24, y: 108 })]);
    none('NE2-095', [ROOM('bedroom'), ...FOUR(), floor(D, { x: 24, y: 108 })]);
    expect(one('NE2-095', [ROOM('bedroom'), ...FOUR(), floor(D, { x: 24, y: 100 })])).toMatchObject({ objectId: R, status: 'fail' });
  });

  it('NE2-097: a Kitchen floor receptacle on a 15 A shared circuit warns; on a 20 A circuit it passes', () => {
    expect(one('NE2-097', [ROOM('kitchen'), circuit(C, { breaker: 15 }), floor(D, { x: 60, y: 60 }, { circuit: C })])).toMatchObject({
      objectId: D,
      status: 'fail',
      values: { measure: 'small_appliance', breaker: 15 },
    });
    none('NE2-097', [ROOM('kitchen'), circuit(C), floor(D, { x: 60, y: 60 }, { circuit: C })]);
    // The dedicated receptacle of an appliance is on its individual circuit (the exception): not this rule's.
    none('NE2-097', [ROOM('kitchen'), circuit(C, { breaker: 15, dedicated: true }), dedicated(D, { x: 60, y: 1 }, { circuit: C })]);
  });

  it('NE2-098: a small-appliance circuit may feed a Kitchen floor receptacle; a dishwasher\'s dedicated receptacle on it warns', () => {
    const sa = [ROOM('kitchen'), circuit(C), duplex(D2, { x: 120, y: 1 }, { circuit: C })];
    none('NE2-098', [...sa, floor(D, { x: 60, y: 60 }, { circuit: C })]);
    expect(one('NE2-098', [...sa, dedicated(D, { x: 60, y: 1 }, { circuit: C })])).toMatchObject({
      objectId: C,
      status: 'fail',
      values: { measure: 'other_outlet' },
    });
    // A circuit feeding only a Kitchen floor receptacle is a small-appliance circuit: a light on it warns.
    expect(one('NE2-098', [ROOM('kitchen'), circuit(C), floor(D, { x: 60, y: 60 }, { circuit: C }), dev(D2, 'recessed_light', { x: 120, y: 60 }, { circuit: C })])).toMatchObject({
      objectId: C,
      status: 'fail',
    });
  });
});

describe('EZD-2243 NEC 100-230 (3 of 4): required receptacles (NE2-104 to 116)', () => {
  // A 12 x 10 ft Living room (y 0 to 120) and a wall along its top edge; the porch above it, as EZD-670's test draws it.
  const WALL = wallObj(uid(70), { x: 0, y: 120 }, { x: 144, y: 120 }, 'left');
  const T = (WALL as Extract<ModelObject, { type: 'wall' }>).data.attributes.thickness;
  const porchModel = (...extra: ModelObject[]) => [
    room(R, rect(0, 0, 144, 120), 'living'),
    WALL,
    room(R2, rect(0, 120 + T, 144, 216 + T), 'porch_lanai'),
    ...extra,
  ];
  it('NE2-108: a floor receptacle on the porch is accessible from it; a dedicated one is for its equipment', () => {
    none('NE2-108', porchModel(floor(D, { x: 72, y: 170 })));
    expect(one('NE2-108', porchModel(dedicated(D, { x: 72, y: 170 })))).toMatchObject({ objectId: R2, status: 'fail' });
  });

  it('NE2-109: a washer\'s dedicated receptacle behind it is the laundry receptacle (within 6 ft of the washer)', () => {
    const washer = fixture(F, 'washer', { x: 60, y: 16 }, 27, 28);
    none('NE2-109', [ROOM('laundry'), washer, dedicated(D, { x: 60, y: 1 })]);
    expect(one('NE2-109', [ROOM('laundry'), washer])).toMatchObject({ objectId: R, status: 'fail', values: { measure: 'laundry_receptacle' } });
  });

  it('NE2-111: a garage of one vehicle bay with a floor receptacle has its bay receptacle; a dedicated one is for equipment', () => {
    const garage = ROOM('garage', { vehicle_bays: 1 });
    none('NE2-111', [garage, floor(D, { x: 120, y: 60 })]);
    none('NE2-110', [garage, floor(D, { x: 120, y: 60 })]);
    // Only a dedicated receptacle (as before, not counted): the bay still needs its receptacle.
    expect(one('NE2-111', [garage, circuit(C, { dedicated: true }), dedicated(D, { x: 120, y: 1 }, { circuit: C })])).toMatchObject({
      objectId: R,
      status: 'fail',
      values: { measure: 'bay_receptacles' },
    });
  });

  it('NE2-114: a hallway 20 ft long with a floor receptacle passes; with only a dedicated receptacle it warns', () => {
    const hall = room(R, rect(0, 0, 240, 42), 'hallway');
    none('NE2-114', [hall, floor(D, { x: 120, y: 21 })]);
    expect(one('NE2-114', [hall, dedicated(D, { x: 120, y: 1 })])).toMatchObject({ objectId: R, status: 'fail', values: { measure: 'hallway' } });
  });

  it('NE2-116: a floor receptacle 47 in. from a New air handler is its service receptacle; a dedicated one is not', () => {
    const ah = hvac(uid(20), 'air_handler', { x: 60, y: 60 }, 24, 24);
    none('NE2-116', [ROOM('closet'), ah, floor(D, { x: 60, y: 1 })]);
    expect(one('NE2-116', [ROOM('closet'), ah, dedicated(D, { x: 60, y: 1 })])).toMatchObject({ status: 'fail', values: { measure: 'service_receptacle' } });
  });

  it('NE2-115: a dedicated or floor receptacle is not a foyer wall-space receptacle; a duplex in the same place is', () => {
    // A 10 x 10 ft foyer (100 sq ft, over 60) with no opening: its wall line is one wall space.
    const foyer = room(R, rect(0, 0, 120, 120), 'foyer');
    none('NE2-115', [foyer, duplex(D, { x: 60, y: 0 })]);
    expect(one('NE2-115', [foyer, dedicated(D, { x: 60, y: 0 })])).toMatchObject({ objectId: R, status: 'fail' });
    expect(one('NE2-115', [foyer, floor(D, { x: 60, y: 12 })])).toMatchObject({ objectId: R, status: 'fail' });
  });
});
