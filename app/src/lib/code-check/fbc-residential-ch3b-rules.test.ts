// EZD-611c (AC-EZD-611c-1 to -4; vault/build/assumptions/EZD-611b.md Settled rows; vault/build/assumptions/EZD-611c.md):
// Florida Residential Ch. 3, R3-046 to R3-078. Expected numbers come only from each rule's catalog check text
// (vault/spec/code-rules.json; Settled row 1): R3-047 65 and 40 percent, R3-049 70 sq ft, R3-050 7 ft, R3-051 5 ft and
// 7 ft, R3-052 7 ft, R3-053 6 ft 8 in., R3-054 5 ft, 7 ft and 50 percent, R3-055 6 ft 8 in., R3-056 78 in. and 36 in.,
// R3-061 15/30/21/24 in., R3-062 6 ft, R3-064 3/16 in. and 48 in., R3-065 9 sq ft, R3-067 60 in. and 24 in., R3-068
// 9 sq ft, 18 in. and 36 in., R3-070 60 in. and 60 in. Fixture rooms are 10' x 10' (100 sq ft; 120" x 120") with 8 ft
// (96") walls unless a case says otherwise.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createRuleRegistry,
  objectCodeFields,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { BATH_CLEARANCE_CODE_MINIMUMS, BATH_CLEARANCE_RULE_IDS, BATH_CLEARANCES_PROJECT_KEY } from '@ezdraft/geometry/checks';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../code-edition/editions';
import { en } from '../../server/messages/catalogs/en';
import {
  FBC_R_CH3_2_META,
  FBC_R_CH3_2_NEED,
  FBC_R_CH3_2_NOT_CHECKED,
  FBC_R_CH3_2_RULES,
  fbcResidentialCh3bRuleSets,
  leastRoomDimension,
} from './fbc-residential-ch3b-rules';
import { FBC_R_CODE } from './fbc-residential-ch3-rules';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';
import { stairObject } from './stair.test-helpers';

type CatalogRule = {
  id: string;
  code: string;
  type: string;
  trigger: string;
  section_now: string;
  section_next: string;
  url: string;
};
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^R3-0(4[6-9]|[5-6]\d|7[0-8])$/.test(r.id));

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(fbcResidentialCh3bRuleSets(CODE_EDITIONS));
type Values = Record<string, unknown>;

function run(objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const statuses = (results: CheckResult[], id: string) => of(results, id).map((r) => r.status);

// ---------------------------------------------------------------------------------------------------------------
// Fixtures. Room A is (0,0)-(120,120) with walls 1-4 (wall 1 along y = 0, wall 2 along x = 120), 96" high.

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const A_RING = rect(120, 120);
const ROOM_A = uid(100);
const W1 = uid(1);

const withCode = <T extends ModelObject>(o: T, code: Values): T => ({ ...o, data: { ...o.data, code } }) as T;
const withStatus = <T extends ModelObject>(o: T, status: string): T => ({ ...o, data: { ...o.data, status } }) as T;

const walls = (ring: Point[] = A_RING, height = 96, status = 'existing') =>
  chain(1, ring, 'right').map(
    (w) => withStatus({ ...w, data: { ...w.data, attributes: { ...w.data.attributes, height } } }, status) as ModelObject,
  );

function room(
  roomType: string | null,
  o: { ring?: Point[]; status?: string; code?: Values; id?: string; ceiling?: unknown; ceilingType?: string } = {},
): ModelObject {
  const r = roomObj(o.id ?? ROOM_A, o.ring ?? A_RING, roomType ?? 'Room');
  const obj = {
    ...r,
    data: {
      ...r.data,
      status: o.status ?? 'new',
      attributes: {
        ...r.data.attributes,
        roomType,
        ceiling: o.ceiling ?? null,
        ceilingType: o.ceilingType ?? null,
      },
    },
  } as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}

function opening(
  id: string,
  kind: 'door' | 'window',
  host: string,
  center: Point,
  o: { status?: string; code?: Values; width?: number; height?: number; sill?: number } = {},
): ModelObject {
  const obj = {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: host, axis: null },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        kind,
        width: o.width ?? 36,
        height: o.height ?? (kind === 'door' ? 80 : 48),
        roughOpening: { width: (o.width ?? 36) + 2, height: (o.height ?? 48) + 2 },
        sillHeight: o.sill ?? (kind === 'door' ? 0 : 36),
        swing: kind === 'door' ? 'left' : null,
        hand: kind === 'door' ? 'left' : null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
const WIN = uid(200);
const DOOR = uid(201);
// A window in room A's south wall (wall 1, outward), centered at x = 60.
const windowA = (o: Parameters<typeof opening>[4] = {}, at = 60) => opening(WIN, 'window', W1, { x: at, y: -2 }, o);
const doorA = (o: Parameters<typeof opening>[4] = {}, at = 60) => opening(DOOR, 'door', W1, { x: at, y: -2 }, o);
// EZD-650: a 96 in. garage door in wall 1, with or without an automatic opener.
const garageDoorA = (opener: boolean): ModelObject => {
  const o = opening(uid(203), 'window', W1, { x: 60, y: -2 }, { width: 96, height: 84, sill: 0 }) as Extract<
    ModelObject,
    { type: 'opening' }
  >;
  return { ...o, data: { ...o.data, attributes: { ...o.data.attributes, kind: 'garage_door', opener } } };
};

function fixture(id: string, kind: string, center: Point, w: number, d: number, status = 'new', code?: Values): ModelObject {
  const o = {
    id,
    type: 'fixture',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status, level: F1, attributes: { kind, width: w, depth: d } },
  } as unknown as ModelObject;
  return code ? withCode(o, code) : o;
}
const waterPoint = (id: string, serves: string, supply?: string): ModelObject => {
  const o = {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: { x: 10, y: 10 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'water', volts: null, amps: null, servesObjectId: serves },
    },
  } as unknown as ModelObject;
  return supply === undefined ? o : withCode(o, { water_supply: supply });
};
const soffit = (id: string, ring: Point[], dropHeight: number): ModelObject =>
  ({
    id,
    type: 'soffit',
    data: { geometry: { boundary: ring }, status: 'new', level: F1, attributes: { dropHeight } },
  }) as unknown as ModelObject;
const beam = (id: string, height: number, spacing: number): ModelObject =>
  ({
    id,
    type: 'beam',
    data: {
      geometry: { roomId: ROOM_A, shift: { x: 0, y: 0 } },
      status: 'new',
      level: F1,
      attributes: {
        placement: 'on_flat',
        heightAff: 84,
        match: 'custom',
        matchRoomId: null,
        width: 6,
        height,
        layout: { by: 'spacing', spacing },
        length: null,
        direction: 'across_ridge',
        endDetail: 'square',
      },
    },
  }) as unknown as ModelObject;

// A single-slope ceiling: high (R) along the west edge x = 0, falling straight to the plate height P at x = 120 (the
// plate set through wall 1's height). Height at x is R - (R - P) x / 120.
const singleSlope = (P: number, R: number) => ({
  ceilingType: 'single_slope',
  ceiling: {
    heightsBy: 'wall',
    wallHeights: [{ wall: W1, height: P }],
    pointHeights: [],
    pitch: null,
    ridge: { start: { x: 0, y: 0 }, end: { x: 0, y: 120 }, height: R },
  },
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-611c-4: every catalog id in the range has a registered rule.

describe('EZD-611c AC-EZD-611c-4 every catalog id in the range has a registered rule', () => {
  it('the range is R3-046 to R3-078: 18 Automatic, 9 Needs data, 6 Reminder (phase-06 EZD-611c row)', () => {
    expect(RANGE).toHaveLength(33);
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([18, 9, 6]);
  });

  it('every id is registered in the app registry for both editions', () => {
    const app = appRuleRegistry();
    for (const edition of [FBC8, FBC9]) {
      const ids = new Set(app.ruleIds(edition));
      expect(RANGE.filter((r) => !ids.has(r.id)).map((r) => r.id), edition).toEqual([]);
    }
  });

  it('each rule carries the catalog code, type, trigger, sections per edition and link', () => {
    const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
    const byId = new Map(FBC_R_CH3_2_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      expect(c.code).toBe(FBC_R_CODE);
      expect(byId.get(c.id), c.id).toMatchObject({
        code: c.code,
        type: TYPE[c.type],
        trigger: c.trigger.replace(/-/g, '_'),
        url: c.url,
        sections: { fbc8_nec2020: c.section_now, fbc9_nec2023: c.section_next },
      });
    }
    expect(Object.keys(FBC_R_CH3_2_META).sort()).toEqual(RANGE.map((r) => r.id).sort());
  });

  it('a result names its section in the project’s edition (R3-047: R303.9 in the 8th, R303.1.1 in the 9th)', () => {
    const objects = [...walls(), room('bedroom'), windowA()];
    expect(of(run(objects, {}, FBC8), 'R3-047')[0]?.section).toBe('R303.9');
    expect(of(run(objects, {}, FBC9), 'R3-047')[0]?.section).toBe('R303.1.1');
  });

  it('every result starts not yet verified (R19)', () => {
    expect(of(run([...walls(A_RING, 83), room('bedroom')]), 'R3-052')[0]?.unverified).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-611c-1 and AC-EZD-611c-2: a failing and a passing fixture for every Automatic and Needs data rule, and
// cannot-check naming the value.

describe('EZD-611c R3-047 required windows face open air', () => {
  const model = (code?: Values) => [...walls(), room('bedroom'), windowA({ code })];
  it('an open yard passes; an enclosed porch fails', () => {
    expect(of(run(model({ window_faces: 'open_yard' })), 'R3-047')).toEqual([]);
    expect(of(run(model({ window_faces: 'enclosed_porch' })), 'R3-047')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: WIN }),
    ]);
  });
  it('a roofed porch 65 percent open passes; 64 fails', () => {
    expect(of(run(model({ window_faces: 'roofed_porch', porch_open_percent: 65 })), 'R3-047')).toEqual([]);
    expect(statuses(run(model({ window_faces: 'roofed_porch', porch_open_percent: 64 })), 'R3-047')).toEqual(['fail']);
  });
  it('a sunroom: the 9th Edition allows it; the 8th needs more than 40 percent open', () => {
    const sun = (p?: number) => model(p === undefined ? { window_faces: 'sunroom' } : { window_faces: 'sunroom', porch_open_percent: p });
    expect(of(run(sun(), {}, FBC9), 'R3-047')).toEqual([]);
    expect(statuses(run(sun(40), {}, FBC8), 'R3-047')).toEqual(['fail']);
    expect(of(run(sun(41), {}, FBC8), 'R3-047')).toEqual([]);
  });
  it('AC-EZD-611c-2 Window faces and Porch open area not set are cannot-check naming them', () => {
    expect(of(run(model()), 'R3-047')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Window faces', objectId: WIN }),
    ]);
    expect(of(run(model({ window_faces: 'roofed_porch' })), 'R3-047')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Porch open area', objectId: WIN }),
    ]);
  });
  it('an existing window, or a window of a bath, is not asked', () => {
    expect(of(run([...walls(), room('bedroom'), windowA({ status: 'existing' })]), 'R3-047')).toEqual([]);
    expect(of(run([...walls(), room('bath'), windowA()]), 'R3-047')).toEqual([]);
  });
});

describe('EZD-611c R3-049 minimum room area 70 sq ft', () => {
  // 120" x 82.8" is 69 sq ft; 120" x 84" is 70.
  const model = (type: string | null, depth: number, status = 'new') => [
    room(type, { ring: rect(120, depth), status }),
  ];
  it('a 69 sq ft bedroom fails; 70 passes; a 69 sq ft kitchen is not checked', () => {
    expect(of(run(model('bedroom', 82.8)), 'R3-049')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { areaSqFt: 69, requiredSqFt: 70 } }),
    ]);
    expect(of(run(model('living', 84)), 'R3-049')).toEqual([]);
    expect(of(run(model('kitchen', 82.8)), 'R3-049')).toEqual([]);
  });
  it('AC-EZD-611c-2 a 69 sq ft room in the work with no type is cannot-check naming Room type; at 70 it is not asked', () => {
    expect(of(run(model(null, 82.8)), 'R3-049')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type', objectId: ROOM_A }),
    ]);
    expect(of(run(model(null, 84)), 'R3-049')).toEqual([]);
    expect(of(run(model(null, 82.8, 'existing')), 'R3-049')).toEqual([]);
  });
});

describe('EZD-611c R3-050 minimum room dimension 7 ft', () => {
  it('an 83" wide bedroom fails; 84" passes', () => {
    expect(of(run([room('bedroom', { ring: rect(83, 130) })]), 'R3-050')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measured: 83, required: 84 } }),
    ]);
    expect(of(run([room('bedroom', { ring: rect(84, 130) })]), 'R3-050')).toEqual([]);
  });
  it('the least dimension of an L-shaped room is its narrower leg (80" of 80" and 90")', () => {
    const L: Point[] = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 80 },
      { x: 90, y: 80 },
      { x: 90, y: 200 },
      { x: 0, y: 200 },
    ];
    expect(leastRoomDimension(L)).toBeCloseTo(80, 6);
    expect(leastRoomDimension(rect(84, 130))).toBeCloseTo(84, 6);
  });
  it('AC-EZD-611c-2 a narrow room with no type is cannot-check naming Room type', () => {
    expect(of(run([room(null, { ring: rect(83, 130) })]), 'R3-050')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type' }),
    ]);
  });
});

describe('EZD-611c R3-051 low-ceiling area not counted toward 70 sq ft', () => {
  // A 6' x 6' soffit (36 sq ft) leaves 64 sq ft of 100 when its bottom is under 7 ft; a 2' x 2' one leaves 96.
  const model = (size: number, drop: number) => [...walls(), room('bedroom'), soffit(uid(300), rect(size, size, 10, 10), drop)];
  it('a 36 sq ft soffit 66" above the floor leaves 64 sq ft: fails; a 4 sq ft one passes; at 84" nothing is taken off', () => {
    expect(of(run(model(72, 30)), 'R3-051')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { countedSqFt: 64, requiredSqFt: 70 } }),
    ]);
    expect(of(run(model(24, 30)), 'R3-051')).toEqual([]);
    expect(of(run(model(72, 12)), 'R3-051')).toEqual([]);
  });
  it('a sloped ceiling: the floor under less than 5 ft does not count (36" to 96": 60 sq ft counts)', () => {
    const r = run([...walls(), room('bedroom', singleSlope(36, 96))]);
    expect(of(r, 'R3-051')).toEqual([expect.objectContaining({ status: 'fail', values: { countedSqFt: 60, requiredSqFt: 70 } })]);
  });
  it('a flat room with no soffit is not checked', () => {
    expect(of(run([...walls(), room('bedroom')]), 'R3-051')).toEqual([]);
  });
});

describe('EZD-611c R3-052 ceiling height 7 ft in habitable rooms and halls', () => {
  it('83" fails, 84" passes, in a bedroom and a hallway', () => {
    for (const type of ['bedroom', 'hallway']) {
      expect(of(run([...walls(A_RING, 83), room(type)]), 'R3-052'), type).toEqual([
        expect.objectContaining({ status: 'fail', values: { measured: 83, required: 84 } }),
      ]);
      expect(of(run([...walls(A_RING, 84), room(type)]), 'R3-052'), type).toEqual([]);
    }
  });
  it('a soffit dropped to 83" fails; to 84" passes', () => {
    expect(statuses(run([...walls(), room('living'), soffit(uid(300), rect(24, 24, 10, 10), 13)]), 'R3-052')).toEqual(['fail']);
    expect(of(run([...walls(), room('living'), soffit(uid(300), rect(24, 24, 10, 10), 12)]), 'R3-052')).toEqual([]);
  });
  it('AC-EZD-611c-2 a low room with no type is cannot-check naming Room type; no wall drawn is cannot-check naming Ceiling height', () => {
    expect(of(run([...walls(A_RING, 82), room(null)]), 'R3-052')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type' }),
    ]);
    expect(of(run([...walls(A_RING, 84), room(null)]), 'R3-052')).toEqual([]);
    expect(of(run([room('bedroom')]), 'R3-052')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Ceiling height', objectId: ROOM_A }),
    ]);
  });
});

describe('EZD-611c R3-053 ceiling height 6 ft 8 in. in baths and laundry', () => {
  it('79" fails and 80" passes in a bath and a laundry; a bath at 80" is under R3-052’s 84" but passes', () => {
    for (const type of ['bath', 'laundry']) {
      expect(of(run([...walls(A_RING, 79), room(type)]), 'R3-053'), type).toEqual([
        expect.objectContaining({ status: 'fail', values: { measured: 79, required: 80 } }),
      ]);
      expect(of(run([...walls(A_RING, 80), room(type)]), 'R3-053'), type).toEqual([]);
      expect(of(run([...walls(A_RING, 80), room(type)]), 'R3-052'), type).toEqual([]);
    }
  });
  it('AC-EZD-611c-2 no wall drawn is cannot-check naming Ceiling height', () => {
    expect(statuses(run([room('bath')]), 'R3-053')).toEqual(['cannot_check']);
  });
});

describe('EZD-611c R3-054 sloped ceiling rooms', () => {
  it('36" to 96": 60 sq ft at 5 ft or more of the required 70 fails', () => {
    expect(of(run([...walls(), room('bedroom', singleSlope(36, 96))]), 'R3-054')).toEqual([
      expect.objectContaining({ status: 'fail', values: { at5ftSqFt: 60, at7ftSqFt: 20, requiredSqFt: 70 } }),
    ]);
  });
  it('60" to 108": all 100 sq ft at 5 ft and 50 sq ft at 7 ft (half of 70 is 35) passes', () => {
    expect(of(run([...walls(), room('bedroom', singleSlope(60, 108))]), 'R3-054')).toEqual([]);
  });
  it('a flat ceiling is not R3-054’s; a sloped ceiling is not R3-052’s', () => {
    expect(of(run([...walls(), room('bedroom')]), 'R3-054')).toEqual([]);
    expect(of(run([...walls(), room('bedroom', singleSlope(36, 96))]), 'R3-052')).toEqual([]);
  });
});

describe('EZD-611c R3-055 headroom over a shower or a tub with a shower head', () => {
  // A 36" x 36" shower at (30, 30): 12..48 each way; a soffit over it 17" down leaves 79", 16" down 80".
  const shower = fixture(uid(400), 'shower_prefab', { x: 30, y: 30 }, 36, 36);
  const over = (drop: number) => soffit(uid(300), rect(50, 50, 5, 5), drop);
  it('79" over the shower fails, on the shower; 80" passes', () => {
    expect(of(run([...walls(), room('bath'), shower, over(17)]), 'R3-055')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(400), values: { measured: 79, required: 80 } }),
    ]);
    expect(of(run([...walls(), room('bath'), shower, over(16)]), 'R3-055')).toEqual([]);
  });
  it('a soffit beside the shower, not over it, does not count', () => {
    expect(of(run([...walls(), room('bath'), shower, soffit(uid(300), rect(30, 30, 80, 80), 30)]), 'R3-055')).toEqual([]);
  });
  it('a tub counts only with a shower head at it', () => {
    const tub = fixture(uid(401), 'tub', { x: 40, y: 20 }, 60, 30);
    const head = fixture(uid(402), 'shower_head', { x: 40, y: 2 }, 4, 4);
    const low = soffit(uid(300), rect(80, 40, 0, 0), 17);
    expect(of(run([...walls(), room('bath'), tub, low]), 'R3-055')).toEqual([]);
    expect(statuses(run([...walls(), room('bath'), tub, head, low]), 'R3-055')).toEqual(['fail']);
  });
  it('AC-EZD-611c-2 no wall drawn is cannot-check naming Ceiling height, on the room', () => {
    expect(of(run([room('bath'), shower]), 'R3-055')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Ceiling height', objectId: ROOM_A }),
    ]);
  });
});

describe('EZD-3119 R3-055 measured over the 30 in. x 30 in. area at the shower head', () => {
  // Catalog R3-055: 6 ft 8 in. (80") over a 30" x 30" area at the showerhead. Room A, 96" walls. A 60" x 36" shower
  // at x 0..60, y 0..36; a head at (15, 1) by its south edge puts the area at x 0..30, y 0..30. A soffit 17" down
  // leaves 79".
  const shower = fixture(uid(410), 'shower_prefab', { x: 30, y: 18 }, 60, 36);
  const head = fixture(uid(411), 'shower_head', { x: 15, y: 1 }, 4, 4);
  const besideHead = soffit(uid(310), rect(20, 36, 40, 0), 17); // x 40..60: over the footprint, clear of the area
  const overHead = soffit(uid(311), rect(20, 36, 0, 0), 17); // x 0..20: over the head's area
  it('AC-EZD-3119-1 a soffit over part of the footprint but not the head’s area passes', () => {
    expect(of(run([...walls(), room('bath'), shower, head, besideHead]), 'R3-055')).toEqual([]);
  });
  it('AC-EZD-3119-1 the soffit over the head’s area fails with the lowest height over it', () => {
    expect(of(run([...walls(), room('bath'), shower, head, overHead]), 'R3-055')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(410), values: { measured: 79, required: 80 } }),
    ]);
  });
  it('a demolished soffit over the head’s area does not count', () => {
    expect(of(run([...walls(), room('bath'), shower, head, withStatus(overHead, 'demo')]), 'R3-055')).toEqual([]);
  });

  // A vaulted ceiling: corners 72", ridge 120" along x = 60, so the height falls 48" over 60" (0.8" per inch) from
  // the ridge to the east and west walls.
  const vault = {
    ceilingType: 'vaulted',
    ceiling: {
      heightsBy: 'point',
      wallHeights: [],
      pointHeights: A_RING.map((at) => ({ at, height: 72 })),
      pitch: null,
      ridge: { start: { x: 60, y: 0 }, end: { x: 60, y: 120 }, height: 120 },
    },
  };
  it('AC-EZD-3119-2 a vaulted ceiling is measured at its lowest point over the head’s area', () => {
    // A 35" x 36" shower at x 0..35, y 42..78, head at (33, 60) by its east edge: the area is x 5..35, lowest at
    // x = 5: 120 - 0.8 x 55 = 76" (the whole footprint would read 72" at x = 0).
    const narrow = fixture(uid(412), 'shower_prefab', { x: 17.5, y: 60 }, 35, 36);
    const eastHead = fixture(uid(413), 'shower_head', { x: 33, y: 60 }, 4, 4);
    expect(of(run([...walls(), room('bath', vault), narrow, eastHead]), 'R3-055')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(412), values: { measured: 76, required: 80 } }),
    ]);
  });
  it('AC-EZD-3119-2 under a vault, a head by the ridge passes though the footprint reaches the low wall', () => {
    // A 60" x 36" shower at x 0..60, y 42..78, head at (58, 60): the area is x 30..60, lowest at x = 30:
    // 120 - 0.8 x 30 = 96". The footprint's west edge (x = 0) is at 72", so with no head it fails at 72".
    const wide = fixture(uid(414), 'shower_prefab', { x: 30, y: 60 }, 60, 36);
    const ridgeHead = fixture(uid(415), 'shower_head', { x: 58, y: 60 }, 4, 4);
    expect(of(run([...walls(), room('bath', vault), wide, ridgeHead]), 'R3-055')).toEqual([]);
    expect(of(run([...walls(), room('bath', vault), wide]), 'R3-055')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(414), values: { measured: 72, required: 80 } }),
    ]);
  });
  it('AC-EZD-3119-2 a tub with no shower head gets no R3-055 result', () => {
    const tub = fixture(uid(416), 'tub', { x: 40, y: 20 }, 60, 30);
    expect(of(run([...walls(), room('bath', vault), tub]), 'R3-055')).toEqual([]);
    expect(of(run([...walls(), room('bath'), tub, overHead]), 'R3-055')).toEqual([]);
  });

  it('AC-EZD-3119-3 a shower with no head drawn is still tested over its whole footprint', () => {
    expect(of(run([...walls(), room('bath'), shower, besideHead]), 'R3-055')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(410), values: { measured: 79, required: 80 } }),
    ]);
  });
  it('AC-EZD-3119-3 a room with no ceiling height is cannot-check naming Ceiling height, never a pass', () => {
    expect(of(run([room('bath'), shower, head]), 'R3-055')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Ceiling height', objectId: ROOM_A }),
    ]);
  });
});

describe('EZD-611c R3-056 beams below the ceiling', () => {
  // 96" ceiling; beams on the flat, 6" wide. Height 20 leaves 76"; 16 leaves 80"; 12 leaves 84".
  const model = (h: number, spacing: number, type: string | null = 'living') => [...walls(), room(type), beam(uid(500), h, spacing)];
  it('a bottom at 76" fails; at 80" with 42" clear passes; at 80" with 34" clear fails; at 84" any spacing passes', () => {
    expect(of(run(model(20, 48)), 'R3-056')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(500), values: { measured: 76, required: 78 } }),
    ]);
    expect(of(run(model(16, 48)), 'R3-056')).toEqual([]);
    expect(of(run(model(16, 40)), 'R3-056')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measured: 80, clearSpacing: 34, requiredClear: 36 } }),
    ]);
    expect(of(run(model(12, 40)), 'R3-056')).toEqual([]);
  });
  it('a beam in a bath is not checked; AC-EZD-611c-2 in a room with no type it asks for Room type, on the room', () => {
    expect(of(run(model(20, 48, 'bath')), 'R3-056')).toEqual([]);
    expect(of(run(model(20, 48, null)), 'R3-056')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type', objectId: ROOM_A }),
    ]);
  });
});

describe('EZD-611c R3-057 minimum bathroom fixtures, R3-058 kitchen sink (whole dwelling)', () => {
  const t = (s: string) => fixture(uid(410), 'toilet', { x: 20, y: 100 }, 20, 28, s);
  const lav = fixture(uid(411), 'lavatory', { x: 60, y: 100 }, 20, 20, 'existing');
  const tub = fixture(uid(412), 'tub', { x: 60, y: 20 }, 60, 30, 'existing');
  it('a demolished toilet with no other toilet left fails, on the room; a new toilet passes', () => {
    expect(of(run([...walls(), room('bath', { status: 'existing' }), t('demo'), lav, tub]), 'R3-057')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { missing: 'toilet' } }),
    ]);
    const newToilet = fixture(uid(413), 'toilet', { x: 100, y: 100 }, 20, 28, 'new');
    expect(of(run([...walls(), room('bath', { status: 'existing' }), t('demo'), newToilet, lav, tub]), 'R3-057')).toEqual([]);
  });
  it('with nothing demolished it does not run', () => {
    expect(of(run([...walls(), room('bath'), lav]), 'R3-057')).toEqual([]);
  });
  const sink = (s: string, id = uid(420)) => fixture(id, 'sink', { x: 60, y: 100 }, 30, 22, s);
  it('a demolished kitchen sink with no sink left in a kitchen fails; a new sink in the kitchen passes', () => {
    expect(statuses(run([...walls(), room('kitchen', { status: 'existing' }), sink('demo')]), 'R3-058')).toEqual(['fail']);
    expect(of(run([...walls(), room('kitchen', { status: 'existing' }), sink('demo'), sink('new', uid(421))]), 'R3-058')).toEqual([]);
  });
  it('AC-EZD-611c-2 the only sink left in a room with no type is cannot-check naming Room type, on that room', () => {
    expect(of(run([...walls(), room(null), sink('demo'), sink('new', uid(421))]), 'R3-058')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type', objectId: ROOM_A }),
    ]);
  });
});

describe('EZD-611c R3-059 sewer or septic', () => {
  const toilet = fixture(uid(410), 'toilet', { x: 20, y: 100 }, 20, 28);
  it('septic warns once, on the first new fixture; sewer passes', () => {
    const lav = fixture(uid(411), 'lavatory', { x: 60, y: 100 }, 20, 20);
    expect(of(run([...walls(), room('bath'), toilet, lav], { sewer_or_septic: 'septic' }), 'R3-059')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(410) }),
    ]);
    expect(of(run([...walls(), room('bath'), toilet], { sewer_or_septic: 'sewer' }), 'R3-059')).toEqual([]);
  });
  it('AC-EZD-611c-2 not set is cannot-check naming it, once, on the room; no new plumbing, not asked', () => {
    expect(of(run([...walls(), room('bath'), toilet]), 'R3-059')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Sewer or septic', objectId: ROOM_A }),
    ]);
    expect(of(run([...walls(), room('bath'), withStatus(toilet, 'existing')]), 'R3-059')).toEqual([]);
  });
});

describe('EZD-611c R3-060 hot and cold water to fixtures', () => {
  const LAV = uid(411);
  const lav = fixture(LAV, 'lavatory', { x: 60, y: 100 }, 20, 20);
  const base = [...walls(), room('bath'), lav];
  it('a hot and a cold point pass; cold only fails; no water point fails', () => {
    expect(of(run([...base, waterPoint(uid(600), LAV, 'hot'), waterPoint(uid(601), LAV, 'cold')]), 'R3-060')).toEqual([]);
    expect(of(run([...base, waterPoint(uid(601), LAV, 'cold')]), 'R3-060')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: LAV, values: { hot: false, cold: true } }),
    ]);
    expect(statuses(run(base), 'R3-060')).toEqual(['fail']);
  });
  it('AC-EZD-611c-2 a point whose Water supply is not set is cannot-check naming it, on the point', () => {
    expect(of(run([...base, waterPoint(uid(600), LAV), waterPoint(uid(601), LAV, 'cold')]), 'R3-060')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Water supply', objectId: uid(600) }),
    ]);
  });
  it('a toilet needs no hot water', () => {
    expect(of(run([...walls(), room('bath'), fixture(uid(410), 'toilet', { x: 20, y: 100 }, 20, 28)]), 'R3-060')).toEqual([]);
  });
  it('the inspector shows Water supply on a water utility point (Settled row 2)', () => {
    expect(objectCodeFields(waterPoint(uid(600), LAV)).map((f) => f.key)).toContain('water_supply');
  });
});

describe('EZD-611c R3-061 fixture clearances', () => {
  // The EZD-228 bath (60" x 96"): a toilet against the back wall, its centerline x from the west wall.
  const BOX = rect(60, 96);
  const TOILET = uid(901);
  const toilet = (x: number) => fixture(TOILET, 'toilet', { x, y: 82 }, 20, 28);
  const model = (x: number) => [...walls(BOX), room('bath', { ring: BOX }), toilet(x)];
  it('a toilet centerline 14 1/2" from the side wall fails (15"); 15" passes', () => {
    expect(of(run(model(14.5)), 'R3-061')).toEqual([
      expect.objectContaining({
        status: 'fail',
        objectId: TOILET,
        values: expect.objectContaining({ measure: 'side', measured: 14.5, required: 15 }),
      }),
    ]);
    expect(of(run(model(15)), 'R3-061')).toEqual([]);
  });
  it('in the app registry its failure replaces EZD-228’s side result on the same toilet (assumptions EZD-228)', () => {
    const r = runCodeCheck({
      model: { objects: model(14.5) },
      edition: FBC9,
      registry: appRuleRegistry(),
      verifiedRuleIds: new Set(),
      project: { [BATH_CLEARANCES_PROJECT_KEY]: BATH_CLEARANCE_CODE_MINIMUMS },
    }).filter((x) => x.objectId === TOILET);
    expect(r.map((x) => x.ruleId)).toContain('R3-061');
    expect(r.map((x) => x.ruleId)).not.toContain(BATH_CLEARANCE_RULE_IDS.side);
  });
});

describe('EZD-611c R3-062 nonabsorbent shower and tub walls 6 ft', () => {
  const shower = (code?: Values, status = 'new') => fixture(uid(400), 'shower_prefab', { x: 30, y: 30 }, 36, 36, status, code);
  it('a 71" finish fails; 72" passes', () => {
    expect(statuses(run([...walls(), room('bath'), shower({ shower_finish_material: 'Tile', shower_finish_height: 71 })]), 'R3-062')).toEqual(['fail']);
    expect(of(run([...walls(), room('bath'), shower({ shower_finish_material: 'Tile', shower_finish_height: 72 })]), 'R3-062')).toEqual([]);
  });
  it('AC-EZD-611c-2 material and height not set are cannot-check naming them', () => {
    expect(of(run([...walls(), room('bath'), shower()]), 'R3-062')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Wall finish material' }),
    ]);
    expect(of(run([...walls(), room('bath'), shower({ shower_finish_material: 'Tile' })]), 'R3-062')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Wall finish height' }),
    ]);
  });
  it('an existing shower, or a tub with no shower head, is not asked', () => {
    expect(of(run([...walls(), room('bath'), shower(undefined, 'existing')]), 'R3-062')).toEqual([]);
    expect(of(run([...walls(), room('bath'), fixture(uid(401), 'tub', { x: 40, y: 20 }, 60, 30)]), 'R3-062')).toEqual([]);
  });
});

describe('EZD-611c R3-064 jalousie windows', () => {
  const model = (code: Values) => [...walls(), room('living'), windowA({ code: { window_type: 'jalousie', ...code } })];
  it('slats under 3/16" fail; 3/16" by 48" pass; 49" long fails', () => {
    expect(statuses(run(model({ jalousie_slat_thickness: 0.15, jalousie_slat_length: 40 })), 'R3-064')).toEqual(['fail']);
    expect(of(run(model({ jalousie_slat_thickness: 0.1875, jalousie_slat_length: 48 })), 'R3-064')).toEqual([]);
    expect(statuses(run(model({ jalousie_slat_thickness: 0.1875, jalousie_slat_length: 49 })), 'R3-064')).toEqual(['fail']);
  });
  it('AC-EZD-611c-2 thickness and length not set are cannot-check naming them; another window type is not asked', () => {
    expect(of(run(model({})), 'R3-064')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Jalousie slat thickness' })]);
    expect(of(run(model({ jalousie_slat_thickness: 0.25 })), 'R3-064')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Jalousie slat length' }),
    ]);
    expect(of(run([...walls(), room('living'), windowA({ code: { window_type: 'casement' } })]), 'R3-064')).toEqual([]);
  });
});

describe('EZD-611c R3-065 safety glazing category', () => {
  const door = (code: Values) => [...walls(), room('living'), doorA({ code })];
  it('Category II passes; Category I passes on a door lite of 9 sq ft or less and fails over 9', () => {
    expect(of(run(door({ glazed_area: 5, glazing_type: 'tempered', glazing_category: 'category_ii' })), 'R3-065')).toEqual([]);
    expect(of(run(door({ glazed_area: 9, glazing_type: 'tempered', glazing_category: 'category_i' })), 'R3-065')).toEqual([]);
    expect(statuses(run(door({ glazed_area: 10, glazing_type: 'tempered', glazing_category: 'category_i' })), 'R3-065')).toEqual(['fail']);
  });
  it('Category I in a large low window (not a door or next to one) fails', () => {
    const win = windowA({ sill: 12, code: { glazed_area: 10, glazing_type: 'tempered', glazing_category: 'category_i' } });
    expect(statuses(run([...walls(), room('living'), win]), 'R3-065')).toEqual(['fail']);
  });
  it('AC-EZD-611c-2 Glazing type and Glazing category not set are cannot-check naming them; glass in no hazardous location is not asked', () => {
    expect(of(run(door({ glazed_area: 5 })), 'R3-065')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazing type' })]);
    expect(of(run(door({ glazed_area: 5, glazing_type: 'laminated' })), 'R3-065')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Glazing category' }),
    ]);
    expect(of(run(door({ glazed_area: 0 })), 'R3-065')).toEqual([]);
  });
});

describe('EZD-611c R3-066 glazing in doors', () => {
  const door = (code?: Values) => [...walls(), room('living'), doorA({ code })];
  it('a glazed door with annealed glass fails; tempered passes; no glass passes', () => {
    expect(of(run(door({ glazed_area: 5, glazing_type: 'annealed' })), 'R3-066')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: DOOR, values: { glazingType: 'annealed' } }),
    ]);
    expect(of(run(door({ glazed_area: 5, glazing_type: 'tempered' })), 'R3-066')).toEqual([]);
    expect(of(run(door({ glazed_area: 0 })), 'R3-066')).toEqual([]);
  });
  it('AC-EZD-611c-2 Glazed area, then Glazing type, not set are cannot-check naming them', () => {
    expect(of(run(door()), 'R3-066')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazed area' })]);
    expect(of(run(door({ glazed_area: 5 })), 'R3-066')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazing type' })]);
  });
});

describe('EZD-611c R3-067 glazing next to doors', () => {
  // Wall 1 is 120" long. A 36" door centered at 100 (82..118) and a 36" window at 60 (42..78): 4" apart. The window
  // at 30 (12..48) is 34" from the door.
  const door = opening(DOOR, 'door', W1, { x: 100, y: -2 }, { status: 'existing', code: { glazed_area: 0 } });
  const model = (at: number, o: Parameters<typeof opening>[4]) => [...walls(), room('living'), door, windowA(o, at)];
  it('a window 4" from a door with its bottom under 60" fails with annealed glass; tempered passes', () => {
    expect(of(run(model(60, { code: { glazing_type: 'annealed' } })), 'R3-067')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: WIN }),
    ]);
    expect(of(run(model(60, { code: { glazing_type: 'tempered' } })), 'R3-067')).toEqual([]);
  });
  it('34" from the door, or with its bottom at 60", it is not next to the door', () => {
    expect(of(run(model(30, { code: { glazing_type: 'annealed' } })), 'R3-067')).toEqual([]);
    expect(of(run(model(60, { sill: 60, height: 20, code: { glazing_type: 'annealed' } })), 'R3-067')).toEqual([]);
  });
  it('AC-EZD-611c-2 Glazing type not set is cannot-check naming it', () => {
    expect(of(run(model(60, {})), 'R3-067')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazing type' })]);
  });
});

describe('EZD-611c R3-068 large low windows', () => {
  // Bottom 12" (under 18) and top 60" (over 36).
  const model = (o: Parameters<typeof opening>[4]) => [...walls(), room('living'), windowA({ sill: 12, ...o })];
  it('a 10 sq ft pane of annealed glass fails; 9 sq ft passes; with its bottom at 18" it passes', () => {
    expect(statuses(run(model({ code: { glazed_area: 10, glazing_type: 'annealed' } })), 'R3-068')).toEqual(['fail']);
    expect(of(run(model({ code: { glazed_area: 9, glazing_type: 'annealed' } })), 'R3-068')).toEqual([]);
    expect(of(run(model({ sill: 18, code: { glazed_area: 10, glazing_type: 'annealed' } })), 'R3-068')).toEqual([]);
  });
  it('AC-EZD-611c-2 Glazed area not set is cannot-check naming it', () => {
    expect(of(run(model({})), 'R3-068')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazed area' })]);
  });
});

describe('EZD-611c R3-070 glazing at tubs and showers', () => {
  // A tub at (60, 30), 60" x 30": 15" from wall 1, so the window in wall 1 is within 60".
  const tub = fixture(uid(401), 'tub', { x: 60, y: 30 }, 60, 30, 'existing');
  const model = (o: Parameters<typeof opening>[4]) => [...walls(), room('bath'), tub, windowA(o)];
  it('a window at the tub with its bottom under 60" fails with annealed glass; tempered passes; bottom at 60" passes', () => {
    expect(statuses(run(model({ code: { glazing_type: 'annealed' } })), 'R3-070')).toEqual(['fail']);
    expect(of(run(model({ code: { glazing_type: 'tempered' } })), 'R3-070')).toEqual([]);
    expect(of(run(model({ sill: 60, height: 20, code: { glazing_type: 'annealed' } })), 'R3-070')).toEqual([]);
  });
  it('a window more than 60" from the tub is not checked', () => {
    const far = fixture(uid(401), 'tub', { x: 60, y: 95 }, 60, 30, 'existing');
    expect(of(run([...walls(), room('bath'), far, windowA({ code: { glazing_type: 'annealed' } })]), 'R3-070')).toEqual([]);
  });
  it('AC-EZD-611c-2 Glazing type not set is cannot-check naming it', () => {
    expect(of(run(model({})), 'R3-070')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazing type' })]);
  });
});

describe('EZD-611c R3-077 garage in a flood hazard area', () => {
  const model = (code?: Values) => [...walls(), room('garage', { code })];
  // EZD-651 (Settled "R3-076 and R3-077 triggers"): its catalog trigger is change-of-use, so it runs only with the
  // project's change of use set to yes.
  const USE = { change_of_use: true };
  it('a garage floor below the base flood elevation fails; at it passes; zone X passes', () => {
    const p = { ...USE, flood_zone: 'ae', base_flood_elevation: 8 };
    expect(of(run(model({ floor_elevation: 7 }), p), 'R3-077')).toEqual([
      expect.objectContaining({ status: 'fail', values: { floorFt: 7, baseFloodFt: 8 } }),
    ]);
    expect(of(run(model({ floor_elevation: 8 }), p), 'R3-077')).toEqual([]);
    expect(of(run(model(), { ...USE, flood_zone: 'x' }), 'R3-077')).toEqual([]);
  });
  it('EZD-651: with change of use no or not set it does not run', () => {
    const p = { flood_zone: 'ae', base_flood_elevation: 8 };
    expect(of(run(model({ floor_elevation: 7 }), p), 'R3-077')).toEqual([]);
    expect(of(run(model({ floor_elevation: 7 }), { ...p, change_of_use: false }), 'R3-077')).toEqual([]);
  });
  it('AC-EZD-611c-2 Flood zone, Base flood elevation and Floor elevation not set are cannot-check naming them', () => {
    expect(of(run(model(), USE), 'R3-077')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Flood zone' })]);
    expect(of(run(model(), { ...USE, flood_zone: 'ae' }), 'R3-077')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Base flood elevation' }),
    ]);
    expect(of(run(model(), { ...USE, flood_zone: 'ae', base_flood_elevation: 8 }), 'R3-077')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Floor elevation', objectId: ROOM_A }),
    ]);
  });
  it('a garage nobody touched is not checked', () => {
    expect(of(run([...walls(), room('garage', { status: 'existing' })], { ...USE, flood_zone: 'ae' }), 'R3-077')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Settled rows 5 and 6: rules on objects the model cannot draw, and Reminders with no trigger in the model.

describe('EZD-611c rules on objects the model cannot draw, and Reminders with no trigger in the model, report not checked', () => {
  it('lists exactly the Settled rows 5 and 6 ids of this range, and the Check list names them for both editions', () => {
    // EZD-646 (Q-0789): R3-046, R3-071 and R3-072 run on the stair. EZD-648 (Q-0789): R3-069 runs on the guard.
    // EZD-649: R3-074 runs on the skylight; EZD-650: R3-078 on the garage door; EZD-651: R3-076 on the Carport room.
    const ids = ['R3-073', 'R3-075'];
    expect([...FBC_R_CH3_2_NOT_CHECKED].sort()).toEqual(ids);
    for (const edition of [FBC8, FBC9]) expect(notCheckedRuleIds(edition)).toEqual(expect.arrayContaining(ids));
  });
  it('none of them gives a result, even in a model full of new work (garage, glazed doors and windows, fixtures)', () => {
    const objects = [
      ...walls(A_RING, 96, 'new'),
      room('garage'),
      windowA({ sill: 12, code: { glazed_area: 10 } }),
      opening(DOOR, 'door', W1, { x: 100, y: -2 }, { code: { glazed_area: 5 } }),
      fixture(uid(400), 'shower_prefab', { x: 30, y: 60 }, 36, 36),
    ];
    const r = run(objects, { change_of_use: true, flood_zone: 'ae' });
    for (const id of FBC_R_CH3_2_NOT_CHECKED) expect(of(r, id), id).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-611c-3: each Reminder appears when its trigger object exists and not otherwise; once per check.

describe('EZD-611c AC-EZD-611c-3 Reminders', () => {
  const reminders = (r: CheckResult[], id: string) => of(r, id).filter((x) => x.status === 'reminder');
  const cases: { id: string; with: () => ModelObject[]; without: () => ModelObject[]; project?: Values; otherwise?: Values }[] = [
    {
      id: 'R3-048',
      with: () => [...walls(), room('living')],
      without: () => [...walls(), room('living')],
      project: { change_of_use: true },
      otherwise: { change_of_use: false },
    },
    {
      // A new glazed door is in a hazardous location (R3-066); two give one checklist item.
      id: 'R3-063',
      with: () => [
        ...walls(),
        room('living'),
        doorA({ code: { glazed_area: 5 } }),
        opening(uid(202), 'door', W1, { x: 20, y: -2 }, { code: { glazed_area: 5 } }),
      ],
      without: () => [...walls(), room('living'), doorA({ code: { glazed_area: 0 } })],
    },
    // EZD-650 (Q-0789; AC-EZD-650-3): a New garage door with an automatic opener brings R3-078; one without does not.
    {
      id: 'R3-078',
      with: () => [...walls(), room('garage'), garageDoorA(true)],
      without: () => [...walls(), room('garage'), garageDoorA(false)],
    },
    // EZD-646 (Q-0789): a New exterior stair brings R3-046; a New interior one does not.
    {
      id: 'R3-046',
      with: () => [...walls(), room('living'), stairObject(uid(402), F1, { location: 'exterior' }, { point: { x: 40, y: 20 } })],
      without: () => [...walls(), room('living'), stairObject(uid(402), F1, {}, { point: { x: 40, y: 20 } })],
    },
  ];

  it('covers every Reminder of the range that has a trigger in the model', () => {
    const notChecked = new Set(FBC_R_CH3_2_NOT_CHECKED);
    const reminderIds = RANGE.filter((r) => r.type === 'Reminder' && !notChecked.has(r.id)).map((r) => r.id);
    expect(cases.map((c) => c.id).sort()).toEqual(reminderIds.sort());
  });

  for (const c of cases) {
    it(`${c.id} appears once when its trigger exists and not otherwise`, () => {
      expect(reminders(run(c.with(), c.project ?? {}), c.id)).toHaveLength(1);
      expect(reminders(run(c.without(), c.otherwise ?? c.project ?? {}), c.id)).toHaveLength(0);
    });
  }
});

describe('EZD-611c AC-EZD-611c-2 the value a rule names is the field’s own label', () => {
  it('every name but Room type and Ceiling height is a Code field label of the inspector or Project settings', () => {
    const labels = new Set(
      Object.entries(en)
        .filter(([k]) => k.startsWith('office.code_object.field.') || k.startsWith('office.code_project.field.'))
        .map(([, v]) => v),
    );
    const unknown = Object.entries(FBC_R_CH3_2_NEED)
      .filter(([k, v]) => k !== 'roomType' && k !== 'ceilingHeight' && !labels.has(v))
      .map(([k]) => k);
    expect(unknown).toEqual([]);
  });
});
