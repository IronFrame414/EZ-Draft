// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the rules
// of NEC 100-230 (2 of 4), NE2-048 to NE2-082. Expected results come from the catalog's check text
// (vault/spec/code-rules.json): NE2-050 "every kitchen receptacle ... including refrigerator, range, microwave,
// disposal, dishwasher"; NE2-055 "including the washer receptacle"; NE2-056 indoor damp locations; NE2-060 the service
// receptacle within 25 ft of HVAC equipment; NE2-063 small-appliance circuits with NE2-097's "all wall, floor and
// countertop receptacles" and its individual-circuit exception; NE2-064 "the laundry receptacle(s) ... no other
// outlets"; NE2-065 bathroom receptacles; NE2-066 the required vehicle-bay receptacles; NE2-078 a single receptacle on
// an individual circuit; NE2-080 receptacle rating by circuit; NE2-081 the range receptacle. Never from running the code.
import { describe, expect, it } from 'vitest';
import { necRules100230Part2 } from './index';
import {
  circuit,
  dedicated,
  dev,
  duplex,
  fixture,
  floor,
  hvac,
  rect,
  room,
  runner,
  uid,
} from '../nec-240-410-3/ezd-2243-builders';

const { one, none, results } = runner(necRules100230Part2, expect);
const R = uid(1);
const R2 = uid(3);
const C = uid(2);
const C2 = uid(4);
const D = uid(30);
const D2 = uid(31);
const KINDS = [
  ['dedicated', dedicated],
  ['floor', floor],
] as const;
// A 240 x 120 room; a second one beside it, x 260 to 500.
const ROOM = (type: string | null, code?: Record<string, unknown>) => room(R, rect(0, 0, 240, 120), type, code);
const ROOM2 = (type: string) => room(R2, rect(260, 0, 500, 120), type);
// A bathroom by NE2-006: a lavatory and a toilet.
const BATH = () => [ROOM('bath'), fixture(uid(10), 'lavatory', { x: 40, y: 12 }, 20, 18), fixture(uid(11), 'toilet', { x: 40, y: 100 }, 20, 28)];

describe('EZD-2243 NEC 100-230 (2 of 4): GFCI on dedicated and floor receptacles (NE2-050 to 060)', () => {
  it('NE2-050 (9th Edition): a dedicated or floor receptacle in a Kitchen without GFCI warns; GFCI passes', () => {
    for (const [, make] of KINDS) {
      expect(one('NE2-050', [ROOM('kitchen'), make(D, { x: 141, y: 1 })])).toMatchObject({ objectId: D, status: 'fail', values: { measure: 'gfci' } });
      none('NE2-050', [ROOM('kitchen'), make(D, { x: 141, y: 1 }, { protection: 'gfci' })]);
    }
  });

  it('NE2-052: a dedicated or floor receptacle 30 in. from a sink needs GFCI', () => {
    for (const [, make] of KINDS) {
      // The sink covers x 90 to 120, y 1 to 23; the receptacle at (60, 12) is 30 in. from its edge x 90.
      const objects = [ROOM('bedroom'), fixture(uid(10), 'sink', { x: 105, y: 12 }, 30, 22), make(D, { x: 60, y: 12 })];
      expect(one('NE2-052', objects)).toMatchObject({ objectId: D, status: 'fail' });
    }
  });

  it('NE2-054: a dedicated or floor receptacle 50 in. from a tub in a Bedroom needs GFCI', () => {
    for (const [, make] of KINDS) {
      // The tub covers x 150 to 210, y 1 to 31; the receptacle at (100, 12) is 50 in. from its edge x 150.
      const objects = [ROOM('bedroom'), fixture(uid(10), 'tub', { x: 180, y: 16 }, 60, 30), make(D, { x: 100, y: 12 })];
      expect(one('NE2-054', objects)).toMatchObject({ objectId: D, status: 'fail' });
    }
  });

  it('NE2-055: a washer\'s dedicated receptacle, and a floor receptacle, in a Laundry need GFCI; a GFCI breaker protects them', () => {
    for (const [, make] of KINDS) {
      expect(one('NE2-055', [ROOM('laundry'), make(D, { x: 60, y: 1 })])).toMatchObject({ objectId: D, status: 'fail' });
      none('NE2-055', [ROOM('laundry'), circuit(C, { protection: 'gfci' }), make(D, { x: 60, y: 1 }, { circuit: C })]);
    }
  });

  it('NE2-056: a dedicated or floor receptacle in a room marked damp needs GFCI; dry passes', () => {
    for (const [, make] of KINDS) {
      expect(one('NE2-056', [ROOM('other', { location_class: 'damp' }), make(D, { x: 60, y: 1 })])).toMatchObject({ objectId: D, status: 'fail' });
      none('NE2-056', [ROOM('other', { location_class: 'dry' }), make(D, { x: 60, y: 1 })]);
    }
  });

  it('NE2-057: the GFCI exceptions reminder appears with a New dedicated or floor receptacle in a Laundry', () => {
    for (const [, make] of KINDS) {
      expect(one('NE2-057', [ROOM('laundry'), make(D, { x: 60, y: 1 })])).toMatchObject({ objectId: D, status: 'reminder' });
    }
  });

  it('NE2-060: a floor receptacle nearest an air handler, within 25 ft, is its service receptacle and needs GFCI; a dedicated one is not', () => {
    // Air handler 24 x 24 centered at (60, 60): its edge y 48; the receptacle at (60, 1) is 47 in. away.
    const ah = hvac(uid(20), 'air_handler', { x: 60, y: 60 }, 24, 24);
    expect(one('NE2-060', [ROOM('closet'), ah, floor(D, { x: 60, y: 1 })])).toMatchObject({ objectId: D, status: 'fail' });
    none('NE2-060', [ROOM('closet'), ah, floor(D, { x: 60, y: 1 }, { protection: 'gfci' })]);
    // The dedicated receptacle serves its appliance, not the HVAC equipment (NE2-116).
    none('NE2-060', [ROOM('closet'), ah, dedicated(D, { x: 60, y: 1 })]);
  });
});

describe('EZD-2243 NEC 100-230 (2 of 4): required circuits (NE2-063 to 066)', () => {
  it('NE2-063: Kitchen floor receptacles on one 20 A circuit warn; a refrigerator\'s dedicated receptacle on its own circuit is not counted', () => {
    const k = [ROOM('kitchen'), circuit(C), circuit(C2)];
    expect(one('NE2-063', [...k, floor(D, { x: 60, y: 60 }, { circuit: C }), duplex(D2, { x: 120, y: 1 }, { circuit: C })])).toMatchObject({
      objectId: R,
      status: 'fail',
      values: { measure: 'small_appliance', circuits: 1 },
    });
    none('NE2-063', [...k, floor(D, { x: 60, y: 60 }, { circuit: C }), duplex(D2, { x: 120, y: 1 }, { circuit: C2 })]);
    // The dedicated receptacle on its own 20 A individual circuit does not make the second small-appliance circuit.
    const ded = circuit(C2, { dedicated: true });
    expect(one('NE2-063', [ROOM('kitchen'), circuit(C), ded, duplex(D, { x: 60, y: 1 }, { circuit: C }), dedicated(D2, { x: 120, y: 1 }, { circuit: C2 })])).toMatchObject({
      status: 'fail',
      values: { circuits: 1 },
    });
  });

  it('NE2-064: a washer\'s dedicated receptacle alone on a 15 A circuit warns (the laundry circuit is 20 A); a 240 V dryer receptacle is not the laundry receptacle', () => {
    expect(one('NE2-064', [ROOM('laundry'), circuit(C, { breaker: 15, dedicated: true }), dedicated(D, { x: 60, y: 1 }, { circuit: C })])).toMatchObject({
      objectId: R,
      status: 'fail',
      values: { measure: 'laundry_circuit' },
    });
    none('NE2-064', [ROOM('laundry'), circuit(C, { dedicated: true }), dedicated(D, { x: 60, y: 1 }, { circuit: C })]);
    none('NE2-064', [ROOM('laundry'), circuit(C, { breaker: 30, poles: 2, dedicated: true }), dedicated(D, { x: 60, y: 1 }, { circuit: C })]);
    // A floor receptacle in the laundry on a 15 A circuit warns; on 20 A it passes.
    expect(one('NE2-064', [ROOM('laundry'), circuit(C, { breaker: 15 }), floor(D, { x: 60, y: 60 }, { circuit: C })])).toMatchObject({ status: 'fail' });
    none('NE2-064', [ROOM('laundry'), circuit(C), floor(D, { x: 60, y: 60 }, { circuit: C })]);
  });

  it('NE2-064: the laundry circuit may serve several receptacles in the laundry area, the washer\'s dedicated receptacle among them', () => {
    none('NE2-064', [ROOM('laundry'), circuit(C), duplex(D, { x: 60, y: 1 }, { circuit: C }), dedicated(D2, { x: 120, y: 1 }, { circuit: C })]);
  });

  it('NE2-065: a floor receptacle in a bathroom on a 15 A circuit warns; a dedicated one is not a bathroom receptacle of this rule', () => {
    expect(one('NE2-065', [...BATH(), circuit(C, { breaker: 15 }), floor(D, { x: 120, y: 60 }, { circuit: C })])).toMatchObject({
      objectId: R,
      status: 'fail',
      values: { measure: 'bath_circuit' },
    });
    none('NE2-065', [...BATH(), circuit(C, { breaker: 15, dedicated: true }), dedicated(D, { x: 120, y: 1 }, { circuit: C })]);
    // It stays another outlet on the bathroom receptacle circuit, as before.
    const shared = [...BATH(), circuit(C), duplex(D, { x: 120, y: 1 }, { circuit: C }), ROOM2('bedroom'), dedicated(D2, { x: 300, y: 1 }, { circuit: C })];
    expect(one('NE2-065', shared)).toMatchObject({ objectId: R, status: 'fail' });
  });

  it('NE2-066: a floor receptacle in a garage on a 15 A circuit warns; a dedicated one (specific equipment) is not a bay receptacle', () => {
    expect(one('NE2-066', [ROOM('garage'), circuit(C, { breaker: 15 }), floor(D, { x: 120, y: 60 }, { circuit: C })])).toMatchObject({
      objectId: R,
      status: 'fail',
      values: { measure: 'garage_circuit' },
    });
    none('NE2-066', [ROOM('garage'), circuit(C, { breaker: 15, dedicated: true }), dedicated(D, { x: 120, y: 1 }, { circuit: C })]);
  });
});

describe('EZD-2243 NEC 100-230 (2 of 4): receptacle ratings (NE2-078 to 081)', () => {
  it('NE2-078: a single dedicated receptacle rated 15 A on a 20 A individual circuit warns; 20 A passes; not set is named', () => {
    const on = (code?: Record<string, unknown>) => [ROOM('kitchen'), circuit(C, { dedicated: true }), dedicated(D, { x: 60, y: 1 }, { circuit: C, code })];
    expect(one('NE2-078', on({ receptacle_config: 'single', receptacle_amps: 'a15' }))).toMatchObject({ objectId: D, status: 'fail' });
    none('NE2-078', on({ receptacle_config: 'single', receptacle_amps: 'a20' }));
    expect(one('NE2-078', on())).toMatchObject({ status: 'cannot_check', need: 'Single or duplex' });
  });

  it('NE2-079: a dedicated receptacle on a shared circuit behind a 13 A refrigerator names its rating; typed 15 A (12 A most) it warns', () => {
    // A 30 x 30 refrigerator centered at (60, 18): its back edge y 3; the receptacle at (60, 1) is 2 in. behind it.
    const on = (code?: Record<string, unknown>) => [
      ROOM('kitchen'),
      fixture(uid(10), 'refrigerator', { x: 60, y: 18 }, 30, 30, { code: { nameplate_amps: 13 } }),
      circuit(C),
      dedicated(D, { x: 60, y: 1 }, { circuit: C, code }),
      duplex(D2, { x: 200, y: 1 }, { circuit: C }),
    ];
    expect(one('NE2-079', on())).toMatchObject({ objectId: D, status: 'cannot_check', need: 'Receptacle rating' });
    expect(one('NE2-079', on({ receptacle_amps: 'a15' }))).toMatchObject({ objectId: D, status: 'fail' });
    none('NE2-079', on({ receptacle_amps: 'a20' }));
  });

  it('NE2-080: a floor receptacle (15 A, as the duplex) on a 30 A circuit with two receptacles warns; on 20 A it passes', () => {
    const two = (breaker: number) => [ROOM('living'), circuit(C, { breaker }), floor(D, { x: 60, y: 60 }, { circuit: C }), duplex(D2, { x: 200, y: 1 }, { circuit: C })];
    expect(results('NE2-080', two(30)).find((r) => r.objectId === D)).toMatchObject({ status: 'fail', values: { receptacle: 15, breaker: 30 } });
    expect(results('NE2-080', two(20)).filter((r) => r.objectId === D)).toEqual([]);
    // A dedicated receptacle on a shared circuit names its rating.
    const shared = [ROOM('living'), circuit(C, { breaker: 30 }), dedicated(D, { x: 60, y: 1 }, { circuit: C }), duplex(D2, { x: 200, y: 1 }, { circuit: C })];
    expect(results('NE2-080', shared).find((r) => r.objectId === D)).toMatchObject({ status: 'cannot_check', need: 'Receptacle rating' });
  });

  it('NE2-081: the range receptacle reminder appears with a New dedicated receptacle on a 2-pole circuit in a Kitchen; not on a 1-pole one', () => {
    expect(one('NE2-081', [ROOM('kitchen'), circuit(C, { poles: 2, breaker: 50, dedicated: true }), dedicated(D, { x: 60, y: 1 }, { circuit: C })])).toMatchObject({
      objectId: D,
      status: 'reminder',
    });
    none('NE2-081', [ROOM('kitchen'), circuit(C, { dedicated: true }), dedicated(D, { x: 60, y: 1 }, { circuit: C })]);
    none('NE2-081', [ROOM('kitchen'), dev(D, 'receptacle_floor', { x: 60, y: 60 })]);
  });
});
