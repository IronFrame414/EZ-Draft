// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the rules
// of NEC 240-410 (3 and 4 of 4), NE3-132 to NE3-156, and the Code fields a receptacle takes. Expected results come from
// the catalog's check text (vault/spec/code-rules.json): NE3-132 "every receptacle ... a single receptacle on an
// individual circuit not less than circuit rating"; NE3-133 CO/ALR on aluminum; NE3-135, 143, 150, 155 "every
// receptacle"; NE3-137 to 141 replacements; NE3-139 "a replaced receptacle on a circuit that would need AFCI under
// 210.12" (120 V, 15 and 20 A); NE3-140 and NE3-156 tamper-resistant "where 406.12 requires TR", except "a single (or
// duplex for two) receptacle in dedicated space for an appliance not easily moved"; NE3-144 to 146 receptacles in or on
// a countertop or work surface; NE3-151 and 152 "15 and 20 A, 125/250 V" receptacles in damp and wet locations;
// NE3-153 the 3 ft tub zone; NE3-154 flush boxes in damp locations. Never from running the code.
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../../../schema';
import { objectCodeFields } from '../../needs-fields';
import { necRules240410Part4 } from '../nec-240-410-4';
import { necRules240410Part3 } from './index';
import {
  circuit,
  dedicated,
  dev,
  fixture,
  floor,
  rect,
  room,
  runner,
  top,
  uid,
} from './ezd-2243-builders';

const p3 = runner(necRules240410Part3, expect);
const p4 = runner(necRules240410Part4, expect);
const R = uid(1);
const C = uid(2);
const D = uid(30);
const BEDROOM = () => room(R, rect(0, 0, 120, 96), 'bedroom');
const KINDS = [
  ['dedicated', dedicated],
  ['floor', floor],
] as const;

describe('EZD-2243 NEC 240-410 (3 of 4): ratings and Reminders', () => {
  it('NE3-132: a single dedicated receptacle rated 15 A on a 20 A individual circuit warns; 20 A passes', () => {
    const on = (amps: string) => [BEDROOM(), circuit(C, { dedicated: true }), dedicated(D, { x: 60, y: 0 }, { circuit: C, code: { receptacle_config: 'single', receptacle_amps: amps } })];
    expect(p3.one('NE3-132', on('a15'))).toMatchObject({ objectId: D, status: 'fail', values: { receptacle: 15, breaker: 20 } });
    p3.none('NE3-132', on('a20'));
  });

  it('NE3-133: a New dedicated or floor receptacle on existing aluminum wiring warns; copper passes', () => {
    for (const [, make] of KINDS) {
      const on = (material: 'copper' | 'aluminum') => [BEDROOM(), circuit(C, { status: 'existing', material }), make(D, { x: 60, y: 0 }, { circuit: C })];
      expect(p3.one('NE3-133', on('aluminum'))).toMatchObject({ objectId: D, status: 'fail' });
      p3.none('NE3-133', on('copper'));
    }
  });

  for (const id of ['NE3-135', 'NE3-143', 'NE3-150']) {
    it(`${id}: the Reminder appears on a New dedicated or floor receptacle`, () => {
      for (const [, make] of KINDS) expect(p3.one(id, [BEDROOM(), make(D, { x: 60, y: 0 })])).toMatchObject({ objectId: D, status: 'reminder' });
    });
  }
  it('NE3-136: the Reminder appears on a replaced dedicated or floor receptacle', () => {
    for (const [, make] of KINDS) {
      expect(p3.one('NE3-136', [BEDROOM(), make(D, { x: 60, y: 0 }, { code: { replacement: true } })])).toMatchObject({ objectId: D, status: 'reminder' });
    }
  });
});

describe('EZD-2243 NEC 240-410 (3 of 4): replacements (NE3-137 to 141)', () => {
  it('NE3-137: a replaced dedicated or floor receptacle on a circuit with no ground passes only GFCI protected', () => {
    for (const [, make] of KINDS) {
      const on = (protection?: 'gfci') => [
        BEDROOM(),
        circuit(C, { status: 'existing', code: { equipment_ground: false } }),
        make(D, { x: 60, y: 0 }, { circuit: C, code: { replacement: true }, ...(protection ? { protection } : {}) }),
      ];
      expect(p3.one('NE3-137', on())).toMatchObject({ objectId: D, status: 'fail' });
      p3.none('NE3-137', on('gfci'));
    }
  });

  it('NE3-138: a replaced dedicated or floor receptacle in a Laundry needs GFCI', () => {
    for (const [, make] of KINDS) {
      expect(p3.one('NE3-138', [room(R, rect(0, 0, 120, 96), 'laundry'), make(D, { x: 60, y: 0 }, { code: { replacement: true } })])).toMatchObject({
        objectId: D,
        status: 'fail',
      });
    }
  });

  it('NE3-139: a replaced floor receptacle, or a 120 V dedicated one, in a Bedroom on a 20 A circuit needs AFCI; a 240 V dedicated one does not', () => {
    const on = (make: typeof floor, poles: 1 | 2 = 1) => [
      BEDROOM(),
      circuit(C, { status: 'existing', poles }),
      make(D, { x: 60, y: 0 }, { circuit: C, code: { replacement: true } }),
    ];
    expect(p3.one('NE3-139', on(floor))).toMatchObject({ objectId: D, status: 'fail', values: { afci: false, breaker: 20 } });
    expect(p3.one('NE3-139', on(dedicated))).toMatchObject({ objectId: D, status: 'fail' });
    p3.none('NE3-139', on(dedicated, 2));
  });

  it('NE3-140: a replaced floor receptacle marked not tamper-resistant warns; a dedicated one (dedicated space, 406.12) is not read', () => {
    const on = (make: typeof floor) => [BEDROOM(), circuit(C, { status: 'existing' }), make(D, { x: 60, y: 0 }, { circuit: C, code: { replacement: true, tamper_resistant: false } })];
    expect(p3.one('NE3-140', on(floor))).toMatchObject({ objectId: D, status: 'fail', values: { measure: 'tamper_resistant' } });
    p3.none('NE3-140', on(dedicated));
  });

  it('NE3-141: a replaced dedicated or floor receptacle in a damp room marked not weather-resistant warns', () => {
    for (const [, make] of KINDS) {
      const damp = room(R, rect(0, 0, 120, 96), 'other', { location_class: 'damp' });
      expect(p3.one('NE3-141', [damp, make(D, { x: 60, y: 0 }, { code: { replacement: true, weather_resistant: false } })])).toMatchObject({
        objectId: D,
        status: 'fail',
        values: { measure: 'weather_resistant' },
      });
    }
  });
});

describe('EZD-2243 NEC 240-410 (3 of 4): countertops, damp and wet, tub zone (NE3-144 to 153)', () => {
  it('NE3-144 to 146: a dedicated receptacle typed in a countertop needs a listed countertop assembly; a floor receptacle under a countertop outline is not in it', () => {
    const counter = [room(R, rect(0, 0, 120, 96), 'kitchen'), top(uid(40), rect(0, 0, 120, 25))];
    expect(p3.one('NE3-144', [...counter, dedicated(D, { x: 60, y: 0 }, { code: { surface_type: 'countertop' } })])).toMatchObject({
      status: 'cannot_check',
      need: 'Listed countertop pop-up assembly',
    });
    expect(p3.one('NE3-146', [...counter, dedicated(D, { x: 60, y: 0 }, { code: { surface_type: 'countertop', listed_popup: false } })])).toMatchObject({
      objectId: D,
      status: 'fail',
    });
    expect(p3.one('NE3-145', [...counter, dedicated(D, { x: 60, y: 0 }, { code: { surface_type: 'work_surface' } })])).toMatchObject({
      status: 'cannot_check',
      need: 'Listed work-surface assembly',
    });
    // A floor receptacle whose plan point lies inside the countertop outline (under an overhang).
    for (const id of ['NE3-144', 'NE3-145', 'NE3-146']) p3.none(id, [...counter, floor(D, { x: 60, y: 12 })]);
  });

  it('NE3-151: a New floor receptacle, or a 125 V dedicated one on a 20 A circuit, in a damp room marked not weather-resistant warns; a 240 V one not rated is not read', () => {
    const damp = room(R, rect(0, 0, 120, 96), 'other', { location_class: 'damp' });
    expect(p3.one('NE3-151', [damp, floor(D, { x: 60, y: 0 }, { code: { weather_resistant: false } })])).toMatchObject({ objectId: D, status: 'fail' });
    expect(p3.one('NE3-151', [damp, circuit(C, { dedicated: true }), dedicated(D, { x: 60, y: 0 }, { circuit: C, code: { weather_resistant: false } })])).toMatchObject({
      objectId: D,
      status: 'fail',
    });
    p3.none('NE3-151', [damp, circuit(C, { poles: 2, breaker: 30, dedicated: true }), dedicated(D, { x: 60, y: 0 }, { circuit: C, code: { weather_resistant: false } })]);
  });

  it('NE3-152: an outdoor floor or dedicated receptacle (wet, in no room) marked with no in-use cover warns', () => {
    for (const [, make] of KINDS) {
      expect(p3.one('NE3-152', [BEDROOM(), make(D, { x: 60, y: -24 }, { code: { in_use_cover: false } })])).toMatchObject({
        objectId: D,
        status: 'fail',
        values: { measure: 'in_use_cover' },
      });
    }
  });

  it('NE3-153: a dedicated or floor receptacle 36 in. from a tub is in the zone; 37 in. is not', () => {
    // Tub x 0..60, y 0..30 in a 10 ft x 8 ft bath.
    const tub = fixture(uid(50), 'tub', { x: 30, y: 15 }, 60, 30);
    for (const [, make] of KINDS) {
      const at = (x: number) => [room(R, rect(0, 0, 120, 96), 'bath'), tub, make(D, { x, y: 15 }, { protection: 'gfci' })];
      expect(p3.one('NE3-153', at(96))).toMatchObject({ objectId: D, status: 'fail', values: { distance: 36, zone: 36 } });
      p3.none('NE3-153', at(97));
    }
  });
});

describe('EZD-2243 NEC 240-410 (4 of 4): NE3-154 to 156', () => {
  it('NE3-154 and NE3-155: the Reminders appear on a dedicated or floor receptacle (155 anywhere, 154 not in a dry room)', () => {
    for (const [, make] of KINDS) {
      expect(p4.one('NE3-155', [BEDROOM(), make(D, { x: 60, y: 0 })])).toMatchObject({ objectId: D, status: 'reminder' });
      const damp = room(R, rect(0, 0, 120, 96), 'other', { location_class: 'damp' });
      expect(p4.one('NE3-154', [damp, make(D, { x: 60, y: 0 })])).toMatchObject({ objectId: D, status: 'reminder' });
      p4.none('NE3-154', [BEDROOM(), make(D, { x: 60, y: 0 })]);
    }
  });

  it('NE3-156: a floor receptacle marked not tamper-resistant warns; a dedicated one on its individual circuit is the dedicated-space exception', () => {
    const no = { tamper_resistant: false };
    expect(p4.one('NE3-156', [BEDROOM(), floor(D, { x: 60, y: 0 }, { code: no })])).toMatchObject({ objectId: D, status: 'fail' });
    p4.none('NE3-156', [BEDROOM(), circuit(C, { dedicated: true }), dedicated(D, { x: 60, y: 0 }, { circuit: C, code: no })]);
    // On a shared 20 A circuit the exception does not hold.
    expect(p4.one('NE3-156', [BEDROOM(), circuit(C), dedicated(D, { x: 60, y: 0 }, { circuit: C, code: no })])).toMatchObject({ objectId: D, status: 'fail' });
  });
});

describe('EZD-2243 Code fields: a dedicated or floor receptacle takes the receptacle fields its rules ask for', () => {
  const device = (kind: string) => dev(D, kind, { x: 0, y: 0 }) as ModelObject;
  it('the dedicated and floor receptacles have the duplex\'s receptacle fields', () => {
    const duplexKeys = objectCodeFields(device('receptacle_duplex')).map((f) => f.key);
    for (const key of ['receptacle_config', 'receptacle_amps', 'two_circuits', 'tamper_resistant', 'weather_resistant', 'accessible', 'replacement']) {
      expect(duplexKeys, key).toContain(key);
      expect(objectCodeFields(device('receptacle_dedicated')).map((f) => f.key), key).toContain(key);
      expect(objectCodeFields(device('receptacle_floor')).map((f) => f.key), key).toContain(key);
    }
  });
});
