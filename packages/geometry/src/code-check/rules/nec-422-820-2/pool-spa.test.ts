// EZD-660 AC-EZD-660-1 to -3: the pool and spa rules NE4-104 to NE4-114. Expected values come from the catalog's
// check text (vault/spec/code-rules.json: NE4-105 a receptacle 6 ft to 10 ft from the inside wall; NE4-106 none closer
// than 6 ft, GFCI within 10 ft; NE4-107 12 ft above the water, 7.5 ft with GFCI, within 5 ft; NE4-108 switches at
// least 5 ft; NE4-110 GFCI unless listed integral GFCI) and the Settled rows of vault/build/assumptions/EZD-660.md
// (horizontal from the inside wall, same room only; water level is the floor plus the rim height). Distances are
// worked by hand, never from running the code. Model inches, y up.
//
// Room A: x 0 to 200, y 0 to 240. Room B: x 200 to 500, y 0 to 240. The spa's inside wall: x 60 to 120, y 0 to 60
// (its middle (90, 30) is in room A). A device at (90, y) is y - 60 from the inside wall.
import { describe, expect, it } from 'vitest';
import { F1, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '../../engine';
import { NOT_CHECKED_IDS, necRuleSets422820Part2, necRules422820Part2 } from './index';

const FBC9 = 'fbc9_nec2023';
type Status = 'new' | 'existing' | 'demo';

const RA = uid(10);
const RB = uid(11);
const SPA = uid(20);
const POOL = uid(21);
const D1 = uid(30);
const D2 = uid(31);
const EP = uid(40);
const C1 = uid(41);
const P1 = uid(42);

function room(id: string, x0: number, x1: number): ModelObject {
  const boundary: Point[] = [
    { x: x0, y: 0 },
    { x: x1, y: 0 },
    { x: x1, y: 240 },
    { x: x0, y: 240 },
  ];
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'existing',
      level: F1,
      attributes: {
        name: 'Room',
        floorLevel: 0,
        photos: [],
        roomType: null,
        floorFinish: '',
        ceilingType: null,
        ceiling: null,
      },
      closureOverride: null,
    },
  } as ModelObject;
}
const ROOMS = [room(RA, 0, 200), room(RB, 200, 500)];

type PoolOpts = {
  status?: Status;
  indoor?: boolean;
  integralGfci?: boolean | null;
  rimHeight?: number | null;
};
function pool(
  kind: 'pool' | 'spa',
  o: PoolOpts = {},
  id = kind === 'spa' ? SPA : POOL,
): ModelObject {
  return {
    id,
    type: 'pool',
    data: {
      geometry: {
        boundary: [
          { x: 60, y: 0 },
          { x: 120, y: 0 },
          { x: 120, y: 60 },
          { x: 60, y: 60 },
        ],
      },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        kind,
        indoor: o.indoor ?? true,
        selfContained: false,
        integralGfci: o.integralGfci === undefined ? true : o.integralGfci,
        rimHeight: o.rimHeight ?? null,
      },
    },
  } as ModelObject;
}
const spa = (o: PoolOpts = {}) => pool('spa', o);

type DevOpts = {
  status?: Status;
  protection?: 'gfci' | 'dual' | null;
  height?: number;
  circuit?: string;
};
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.protection !== undefined) attributes.protection = o.protection;
  if (o.height !== undefined) attributes.height = o.height;
  if (o.circuit !== undefined) attributes.circuit = o.circuit;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes },
  } as ModelObject;
}
const rec = (y: number, o: DevOpts = {}, id = D1) => dev(id, 'receptacle_duplex', { x: 90, y }, o);
const sw = (y: number, o: DevOpts = {}) => dev(D1, 'switch_single', { x: 90, y }, o);
const light = (y: number, o: DevOpts = {}) => dev(D1, 'recessed_light', { x: 90, y }, o);
const fan = (y: number, o: DevOpts = {}) => dev(D1, 'ceiling_fan', { x: 90, y }, o);

function circuit(protection: 'gfci' | null, poles: 1 | 2 = 2, breaker = 50): ModelObject {
  return {
    id: C1,
    type: 'circuit',
    data: {
      status: 'new',
      level: F1,
      attributes: {
        panel: P1,
        space: 1,
        poles,
        name: 'Spa',
        breaker,
        protection,
        dedicated: true,
        load: 0,
      },
    },
  } as ModelObject;
}
function point(o: { protection?: 'gfci' | null; circuit?: string | null } = {}): ModelObject {
  return {
    id: EP,
    type: 'utility_point',
    data: {
      geometry: { point: { x: 130, y: 30 } },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'electric',
        volts: 240,
        amps: 40,
        servesObjectId: SPA,
        circuit: o.circuit === undefined ? C1 : o.circuit,
        protection: o.protection ?? null,
      },
    },
  } as ModelObject;
}

function results(id: string, objects: ModelObject[]): CheckResult[] {
  const rule = necRules422820Part2(FBC9).find((r) => r.id === id);
  if (rule === undefined) throw new Error(id);
  return runCodeCheck({
    model: { objects } as never,
    edition: FBC9,
    registry: createRuleRegistry([{ code: rule.code, edition: FBC9, rules: [rule] }]),
    verifiedRuleIds: new Set(),
  });
}
const one = (id: string, objects: ModelObject[]) => {
  const list = results(id, objects);
  expect(list, id).toHaveLength(1);
  return list[0]!;
};
const none = (id: string, objects: ModelObject[]) => expect(results(id, objects), id).toEqual([]);

describe('EZD-660 AC-EZD-660-1: NE4-105, a receptacle 6 ft to 10 ft from an indoor spa', () => {
  it('an indoor spa with no receptacle warns; one with a receptacle at 8 ft passes', () => {
    expect(one('NE4-105', [...ROOMS, spa()])).toMatchObject({
      status: 'fail',
      objectId: SPA,
      values: { measure: 'spa_receptacle', from: 72, to: 120 },
    });
    none('NE4-105', [...ROOMS, spa(), rec(156)]); // 96 in. = 8 ft
  });

  it('5 ft and 10 ft 1 in. do not count; 6 ft and 10 ft do', () => {
    expect(one('NE4-105', [...ROOMS, spa(), rec(120)]).status).toBe('fail'); // 60 in.
    expect(one('NE4-105', [...ROOMS, spa(), rec(181)]).status).toBe('fail'); // 121 in.
    none('NE4-105', [...ROOMS, spa(), rec(132)]); // 72 in.
    none('NE4-105', [...ROOMS, spa(), rec(180)]); // 120 in.
  });

  it('a receptacle 8 ft away in another room does not count; a 240 V receptacle is not general-purpose', () => {
    // (216, 30) is in room B, 96 in. from the spa's x = 120 wall.
    const other = dev(D1, 'receptacle_duplex', { x: 216, y: 30 });
    expect(one('NE4-105', [...ROOMS, spa(), other]).status).toBe('fail');
    expect(
      one('NE4-105', [...ROOMS, spa(), dev(D1, 'receptacle_240v', { x: 90, y: 156 })]).status,
    ).toBe('fail');
  });

  it('an outdoor spa, a pool and a demolished spa give none; an Existing spa only with a New receptacle in its room', () => {
    none('NE4-105', [...ROOMS, spa({ indoor: false })]);
    none('NE4-105', [...ROOMS, pool('pool')]);
    none('NE4-105', [...ROOMS, spa({ status: 'demo' })]);
    none('NE4-105', [...ROOMS, spa({ status: 'existing' })]);
    expect(one('NE4-105', [...ROOMS, spa({ status: 'existing' }), rec(100)]).status).toBe('fail'); // 40 in.
  });
});

describe('EZD-660 AC-EZD-660-2: NE4-106, receptacle distance and GFCI', () => {
  it('a receptacle 5 ft from the inside wall warns', () => {
    expect(one('NE4-106', [...ROOMS, spa(), rec(120, { protection: 'gfci' })])).toMatchObject({
      status: 'fail',
      objectId: D1,
      values: { measure: 'spa_distance', measured: 60, required: 72 },
    });
  });

  it('at 8 ft not GFCI protected warns; at 8 ft with GFCI passes', () => {
    expect(one('NE4-106', [...ROOMS, spa(), rec(156)])).toMatchObject({
      status: 'fail',
      values: { measure: 'gfci' },
    });
    none('NE4-106', [...ROOMS, spa(), rec(156, { protection: 'gfci' })]);
  });

  it('GFCI by its circuit counts; beyond 10 ft or in another room it is not looked at', () => {
    none('NE4-106', [...ROOMS, spa(), circuit('gfci', 1, 20), rec(156, { circuit: C1 })]);
    none('NE4-106', [...ROOMS, spa(), rec(181)]); // 121 in.
    none('NE4-106', [...ROOMS, spa(), dev(D1, 'receptacle_duplex', { x: 216, y: 30 })]);
  });

  it('a 240 V receptacle 5 ft away warns on distance; at 8 ft it needs no GFCI (not 125 V)', () => {
    expect(
      one('NE4-106', [...ROOMS, spa(), dev(D1, 'receptacle_240v', { x: 90, y: 120 })]).values,
    ).toMatchObject({
      measure: 'spa_distance',
    });
    none('NE4-106', [...ROOMS, spa(), dev(D1, 'receptacle_240v', { x: 90, y: 156 })]);
  });

  it('an Existing receptacle beside an Existing spa is not checked; beside a New spa it is', () => {
    none('NE4-106', [...ROOMS, spa({ status: 'existing' }), rec(156, { status: 'existing' })]);
    expect(one('NE4-106', [...ROOMS, spa(), rec(156, { status: 'existing' })]).status).toBe('fail');
  });
});

describe('EZD-660 AC-EZD-660-3: NE4-108 switches, and the pool Reminders', () => {
  it('a switch 4 ft from the spa inside wall warns and one at 5 ft passes', () => {
    expect(one('NE4-108', [...ROOMS, spa(), sw(108)])).toMatchObject({
      status: 'fail',
      objectId: D1,
      values: { measure: 'spa_distance', measured: 48, required: 60 },
    });
    none('NE4-108', [...ROOMS, spa(), sw(120)]);
  });

  it('a switch in another room is not looked at', () => {
    none('NE4-108', [...ROOMS, spa(), dev(D1, 'switch_single', { x: 204, y: 30 })]); // 84 in., room B
  });

  it('NE4-111 to NE4-113 appear for a project with a pool and not without', () => {
    for (const id of ['NE4-111', 'NE4-112', 'NE4-113', 'NE4-114']) {
      expect(one(id, [...ROOMS, pool('pool', { indoor: false })])).toMatchObject({
        status: 'reminder',
        ruleId: id,
        objectId: POOL,
      });
      expect(
        one(id, [...ROOMS, pool('pool', { indoor: false, status: 'existing' }), rec(156)]).status,
      ).toBe('reminder');
      none(id, [...ROOMS, spa(), rec(156)]);
      none(id, [...ROOMS, pool('pool', { status: 'demo' })]);
    }
  });

  it('NE4-104 and NE4-109 appear once for a New indoor spa', () => {
    for (const id of ['NE4-104', 'NE4-109']) {
      expect(one(id, [...ROOMS, spa()]).status).toBe('reminder');
      none(id, [...ROOMS, spa({ indoor: false })]);
      none(id, [...ROOMS, spa({ status: 'existing' })]);
    }
  });
});

describe('EZD-660 NE4-107: lights and fans over or within 5 ft of an indoor spa', () => {
  it('8 ft above the water without GFCI warns (12 ft needed); with GFCI it passes; 12 ft 6 in. passes', () => {
    expect(one('NE4-107', [...ROOMS, spa(), fan(90, { height: 96 })])).toMatchObject({
      status: 'fail',
      values: { measure: 'spa_light_height', measured: 96, required: 144 },
    });
    none('NE4-107', [...ROOMS, spa(), fan(90, { height: 96, protection: 'gfci' })]);
    none('NE4-107', [...ROOMS, spa(), fan(90, { height: 150 })]);
  });

  it('7 ft with GFCI warns (7.5 ft needed); the rim height raises the water level', () => {
    expect(
      one('NE4-107', [...ROOMS, spa(), fan(90, { height: 84, protection: 'gfci' })]).values,
    ).toMatchObject({
      measured: 84,
      required: 90,
    });
    // 160 in. less a 24 in. rim is 136 in. above the water.
    expect(
      one('NE4-107', [...ROOMS, spa({ rimHeight: 24 }), fan(90, { height: 160 })]).values,
    ).toMatchObject({
      measured: 136,
      required: 144,
    });
  });

  it('a fan over the spa counts; a light 5 ft 10 in. away does not; no height and no ceiling height is cannot-check', () => {
    expect(
      one('NE4-107', [...ROOMS, spa(), dev(D1, 'ceiling_fan', { x: 90, y: 30 }, { height: 96 })])
        .status,
    ).toBe('fail');
    none('NE4-107', [...ROOMS, spa(), fan(130, { height: 96 })]); // 70 in.
    none('NE4-107', [...ROOMS, spa(), light(130)]); // 70 in.
    expect(one('NE4-107', [...ROOMS, spa(), light(90, { height: 150 })])).toMatchObject({
      status: 'cannot_check',
      need: 'Ceiling height',
    });
  });

  it('a recessed light reads the ceiling over it: 8 ft walls give 96 in. above the water, 12 ft needed without GFCI', () => {
    // Room A's four walls, 8 ft (96 in.) high by default, thickness outside the outline.
    const ring: Point[] = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 240 },
      { x: 0, y: 240 },
    ];
    const walls = ring.map(
      (p, i) => wallObj(uid(50 + i), p, ring[(i + 1) % 4]!, 'right') as ModelObject,
    );
    expect(one('NE4-107', [...walls, ...ROOMS, spa(), light(90, { height: 150 })])).toMatchObject({
      status: 'fail',
      values: { measure: 'spa_light_height', measured: 96, required: 144 },
    });
    none('NE4-107', [...walls, ...ROOMS, spa(), light(90, { protection: 'gfci' })]);
  });
});

describe('EZD-660 NE4-110: the outlet supplying a spa', () => {
  it('Listed integral GFCI not set is cannot-check naming it; Yes passes', () => {
    expect(one('NE4-110', [spa({ integralGfci: null })])).toMatchObject({
      status: 'cannot_check',
      need: 'Listed integral GFCI',
    });
    none('NE4-110', [spa({ integralGfci: true })]);
  });

  it('No: the electric point or its circuit must be GFCI; an outdoor spa too', () => {
    expect(one('NE4-110', [spa({ integralGfci: false })])).toMatchObject({
      status: 'cannot_check',
      need: 'Electric point',
    });
    expect(one('NE4-110', [spa({ integralGfci: false }), point(), circuit(null)])).toMatchObject({
      status: 'fail',
      values: { measure: 'gfci' },
    });
    none('NE4-110', [spa({ integralGfci: false }), point(), circuit('gfci')]);
    none('NE4-110', [spa({ integralGfci: false }), point({ protection: 'gfci', circuit: null })]);
    expect(
      one('NE4-110', [spa({ integralGfci: false, indoor: false }), point(), circuit(null)]).status,
    ).toBe('fail');
    none('NE4-110', [spa({ integralGfci: null, status: 'existing' })]);
  });
});

describe('EZD-660: the pool and spa rules leave the not-checked list', () => {
  it('none of NE4-104 to NE4-114 is registered as not checked, and each runs on a drawn spa or pool', () => {
    for (let n = 104; n <= 114; n++) expect(NOT_CHECKED_IDS).not.toContain(`NE4-${n}`);
    const objects = [
      ...ROOMS,
      spa({ integralGfci: null }),
      pool('pool', { indoor: false }, uid(22)),
      rec(120),
      dev(D2, 'switch_single', { x: 90, y: 100 }),
      dev(uid(32), 'recessed_light', { x: 90, y: 90 }, { height: 96 }),
    ];
    const ids = new Set(
      runCodeCheck({
        model: { objects } as never,
        edition: FBC9,
        registry: createRuleRegistry(necRuleSets422820Part2([FBC9])),
        verifiedRuleIds: new Set(),
      }).map((r) => r.ruleId),
    );
    for (let n = 104; n <= 114; n++) expect(ids.has(`NE4-${n}`), `NE4-${n}`).toBe(true);
  });
});
