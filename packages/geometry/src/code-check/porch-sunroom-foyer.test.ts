// EZD-670 Porch or lanai, Sunroom and Foyer rooms and their code rules (AC-EZD-670-1 to -4; Q-0791;
// vault/build/assumptions/EZD-670.md Settled rows). Expected values come from the catalog's check text
// (vault/spec/code-rules.json): NE2-108 "not more than 6 ft 6 in. above its walking surface" (78 in.); NE2-115
// "Foyers larger than 60 sq ft", "each wall space 3 ft or more wide" (36 in.); NE2-093 "no point ... more than 6 ft
// from a receptacle"; NE2-005 "receptacles are not required in Category I or II sunrooms" (9th Edition); NE2-047
// "All outdoor receptacles need GFCI"; NE3-151 "listed weather-resistant"; NE2-068 "15 or 20 A ... sunrooms ... and
// similar". Lengths are worked by hand. Model inches, y up.
import { describe, expect, it } from 'vitest';
import { F1, uid, wallObj } from '../rooms/test-utils/fixtures';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, sunroomCategory, type ModelObject, type Point } from '../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult } from './engine';
import { necRuleSets100230Part1 } from './rules/nec-100-230-1';
import { necRuleSets100230Part2 } from './rules/nec-100-230-2';
import { necRuleSets100230Part3 } from './rules/nec-100-230-3';
import { necRuleSets240410Part3 } from './rules/nec-240-410-3';

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function room(id: string, boundary: Point[], roomType: string | null, extra: Record<string, unknown> = {}): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'new',
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null, ...extra },
      closureOverride: null,
    },
  } as ModelObject;
}

type DevOpts = { height?: number; circuit?: string; protection?: 'gfci'; code?: Record<string, unknown> };
function rec(id: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind: 'receptacle_duplex' };
  if (o.height !== undefined) attributes.height = o.height;
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.protection) attributes.protection = o.protection;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}

function circuit(id: string, breaker = 20): ModelObject {
  return {
    id,
    type: 'circuit',
    data: {
      status: 'new',
      level: F1,
      attributes: { panel: uid(900), space: 1, poles: 1, name: 'C', breaker, protection: null, dedicated: false, load: 0 },
    },
  } as ModelObject;
}

function opening(id: string, kind: 'door' | 'window', center: Point, width: number, sillHeight = 0): ModelObject {
  const attributes: Record<string, unknown> =
    kind === 'door' ? { kind, width, height: 80, swing: 'in', hand: 'left' } : { kind, width, height: 80, sillHeight };
  return {
    id,
    type: 'opening',
    data: { geometry: { center, hostWallId: null, axis: null }, status: 'existing', level: F1, attributes },
  } as unknown as ModelObject;
}

const ALL = (editions: string[]) =>
  createRuleRegistry([
    ...necRuleSets100230Part1(editions),
    ...necRuleSets100230Part2(editions),
    ...necRuleSets100230Part3(editions),
    ...necRuleSets240410Part3(editions),
  ]);

function check(objects: ModelObject[], edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects } as never, edition, registry: ALL([edition]), verifiedRuleIds: new Set(), project: {} });
}
const of = (rs: CheckResult[], id: string, objectId?: string) =>
  rs.filter((r) => r.ruleId === id && (objectId === undefined || r.objectId.toLowerCase() === objectId.toLowerCase()));

const LIVING = uid(1);
const PORCH = uid(2);
const D1 = uid(10);
const C1 = uid(20);

// A 12 x 10 ft Living room (y 0 to 120) and a wall along its top edge, (0, 120) to (144, 120), its thickness above
// (left of the drawing direction). The porch's bottom edge lies on the wall's outside face, y 120 + thickness.
const WALL = wallObj(uid(30), { x: 0, y: 120 }, { x: 144, y: 120 }, 'left');
const T = (WALL as Extract<ModelObject, { type: 'wall' }>).data.attributes.thickness;
const living = () => room(LIVING, rect(0, 0, 144, 120), 'living', {});
const porch = (floorLevel = 0) => room(PORCH, rect(0, 120 + T, 144, 216 + T), 'porch_lanai', { floorLevel });
const porchModel = (...extra: ModelObject[]) => [living(), WALL, porch(), ...extra];

describe('EZD-670 AC-EZD-670-1: NE2-108 a receptacle accessible from a porch along the house, not more than 78 in. high', () => {
  it('a porch along a wall of a Living room with no receptacle inside or on the edge of its outline warns', () => {
    const r = of(check(porchModel()), 'NE2-108');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'fail', objectId: PORCH, severity: 'warning' });
  });

  it('a receptacle 78 in. above the porch floor passes; 78 1/16 in. warns', () => {
    expect(of(check(porchModel(rec(D1, { x: 72, y: 170 }, { height: 78 }))), 'NE2-108')).toEqual([]);
    expect(of(check(porchModel(rec(D1, { x: 72, y: 170 }, { height: 78.0625 }))), 'NE2-108')[0]?.status).toBe('fail');
  });

  it('a receptacle on the edge of the outline (the outside face of the house wall) counts; one inside the house does not', () => {
    expect(of(check(porchModel(rec(D1, { x: 72, y: 120 + T }, { height: 18 }))), 'NE2-108')).toEqual([]);
    expect(of(check(porchModel(rec(D1, { x: 72, y: 110 }, { height: 18 }))), 'NE2-108')[0]?.status).toBe('fail');
  });

  it('the height is measured from the porch floor (its floor level)', () => {
    // Floor level -6 in.: a receptacle at 78 in. is 84 in. above the porch floor; at 72 in. it is 78 in.
    const low = (h: number) => [living(), WALL, porch(-6), rec(D1, { x: 72, y: 170 }, { height: h })];
    expect(of(check(low(78)), 'NE2-108')[0]?.status).toBe('fail');
    expect(of(check(low(72)), 'NE2-108')).toEqual([]);
  });

  it('a porch along no wall of another room is not tested and says so', () => {
    const r = of(check([porch()]), 'NE2-108');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'cannot_check', need: 'Porch drawn along a wall of the house' });
  });
});

// A Foyer 96 x 96 in. (64 sq ft). Its wall line runs from (0, 0) around the outline (bottom s 0-96, right 96-192, top
// 192-288, left 288-384). Breaks: a 60 in. door centered at (48, 0), s 18 to 78; a 60 in. door at (96, 46), s 112 to
// 172; a 60 in. door at (52, 96), s 206 to 266; a 66 in. window to the floor (sill 0) at (0, 51), s 300 to 366. Wall
// spaces: 78-112, 172-206, 266-300 (34 in. each) and 366 to 402 (= 18 past the corner at s 384): 36 in.
const FOYER = uid(3);
const foyerModel = (o: { lastWidth?: number; sill?: number; area?: 'small' } = {}, ...extra: ModelObject[]): ModelObject[] => {
  if (o.area === 'small') return [room(FOYER, rect(0, 0, 96, 90), 'foyer'), ...extra]; // 8,640 sq in. = 60 sq ft
  const w = o.lastWidth ?? 66;
  return [
    room(FOYER, rect(0, 0, 96, 96), 'foyer'),
    opening(uid(40), 'door', { x: 48, y: 0 }, 60),
    opening(uid(41), 'door', { x: 96, y: 46 }, 60),
    opening(uid(42), 'door', { x: 52, y: 96 }, 60),
    // Centered at s 300 + w/2 (left edge: y = 96 - (s - 288)), so it ends at s 300 + w.
    opening(uid(43), 'window', { x: 0, y: 96 - (12 + w / 2) }, w, o.sill ?? 0),
    ...extra,
  ];
};

describe('EZD-670 AC-EZD-670-2: NE2-115 a receptacle in each foyer wall space 3 ft or more wide, foyers over 60 sq ft', () => {
  it('a 64 sq ft Foyer with a 36 in. wall space and no receptacle in it warns; with one it passes', () => {
    const r = of(check(foyerModel()), 'NE2-115');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'fail', objectId: FOYER });
    // On the bottom wall at x 9: s 9, in the space 366 to 402 (s 393 past the corner).
    expect(of(check(foyerModel({}, rec(D1, { x: 9, y: 0 }))), 'NE2-115')).toEqual([]);
  });

  it('a 35 in. wall space needs no receptacle', () => {
    // A 67 in. window: it ends at s 367, leaving 367 to 402, 35 in.
    expect(of(check(foyerModel({ lastWidth: 67 })), 'NE2-115')).toEqual([]);
  });

  it('a window with a sill above the floor is wall space', () => {
    // Sill 30 in.: the left wall joins the last space, s 300 to 402, which has no receptacle.
    expect(of(check(foyerModel({ sill: 30 })), 'NE2-115')[0]?.status).toBe('fail');
  });

  it('a Foyer of 60 sq ft needs none (larger than 60 sq ft)', () => {
    expect(of(check(foyerModel({ area: 'small' })), 'NE2-115')).toEqual([]);
  });
});

// A Sunroom 14 x 10 ft (168 x 120 in.) with no receptacle: every wall more than 6 ft from a receptacle.
const SUN = uid(4);
const sunroom = (cat?: string) => [room(SUN, rect(0, 0, 168, 120), 'sunroom', cat === undefined ? {} : { sunroomCategory: cat })];

describe('EZD-670 AC-EZD-670-3: NE2-093 reads Sunroom rooms; NE2-005 leaves out Category I and II at the 9th Edition', () => {
  it('9th Edition: a Category II Sunroom gives no NE2-093 warning; a Category IV one warns', () => {
    expect(of(check(sunroom('ii')), 'NE2-093')).toEqual([]);
    expect(of(check(sunroom('i')), 'NE2-093')).toEqual([]);
    expect(of(check(sunroom('iv')), 'NE2-093')[0]).toMatchObject({ status: 'fail', objectId: SUN });
  });

  it('8th Edition: the Category II Sunroom warns (NE2-005 is 9th Edition only)', () => {
    const rs = check(sunroom('ii'), FBC8);
    expect(of(rs, 'NE2-093')[0]).toMatchObject({ status: 'fail', objectId: SUN });
    expect(of(rs, 'NE2-005')).toEqual([]);
  });

  it('9th Edition: a Sunroom with no category is cannot-check naming the Sunroom category', () => {
    const r = of(check(sunroom()), 'NE2-005');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'cannot_check', need: 'Sunroom category', objectId: SUN });
    expect(of(check(sunroom('iii')), 'NE2-005')).toEqual([]);
  });
});

describe('EZD-670 AC-EZD-670-4: a Porch or lanai receptacle is outdoors and damp; Sunroom and Foyer circuits need AFCI', () => {
  const porchRec = (code: Record<string, unknown>, protection?: 'gfci') =>
    porchModel(rec(D1, { x: 72, y: 170 }, { height: 18, code, ...(protection ? { protection } : {}) }));

  it('a receptacle in a Porch or lanai room with no GFCI warns (NE2-047)', () => {
    expect(of(check(porchRec({ weather_resistant: true })), 'NE2-047', D1)[0]).toMatchObject({ status: 'fail' });
    expect(of(check(porchRec({ weather_resistant: true }, 'gfci')), 'NE2-047', D1)).toEqual([]);
  });

  it('with no weather-resistant mark it warns (NE3-151) and it is not held to NE3-152 (in-use cover)', () => {
    const rs = check(porchRec({ weather_resistant: false, in_use_cover: false }, 'gfci'));
    expect(of(rs, 'NE3-151', D1)[0]).toMatchObject({ status: 'fail' });
    expect(of(rs, 'NE3-152', D1)).toEqual([]);
    expect(of(check(porchRec({ weather_resistant: true }, 'gfci')), 'NE3-151', D1)).toEqual([]);
  });

  it('a New switch in a Porch or lanai room with no Location typed warns as damp (NE3-118); one in a Living room does not', () => {
    const sw = (point: Point): ModelObject =>
      ({ id: D1, type: 'device', data: { geometry: { point }, status: 'new', level: F1, attributes: { kind: 'switch_single' } } }) as ModelObject;
    const r = of(check(porchModel(sw({ x: 72, y: 170 }))), 'NE3-118', D1);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'fail', values: { location: 'damp' } });
    expect(of(check(porchModel(sw({ x: 72, y: 60 }))), 'NE3-118', D1)).toEqual([]);
  });

  it('a 20 A circuit serving a Sunroom or a Foyer needs AFCI (NE2-068); one serving only the porch does not', () => {
    const only68 = (objects: ModelObject[]) =>
      runCodeCheck({
        model: { objects } as never,
        edition: FBC9,
        registry: createRuleRegistry([
          { code: 'NEC', edition: FBC9, rules: necRuleSets100230Part2([FBC9])[0]!.rules.filter((r) => r.id === 'NE2-068') },
        ]),
        verifiedRuleIds: new Set(),
        project: {},
      });
    const sun = [...sunroom('ii'), circuit(C1), rec(D1, { x: 0, y: 60 }, { circuit: C1 })];
    expect(only68(sun)).toEqual([expect.objectContaining({ ruleId: 'NE2-068', status: 'fail', objectId: C1 })]);
    const foyer = [room(FOYER, rect(0, 0, 96, 96), 'foyer'), circuit(C1), rec(D1, { x: 0, y: 48 }, { circuit: C1 })];
    expect(only68(foyer)).toEqual([expect.objectContaining({ ruleId: 'NE2-068', status: 'fail', objectId: C1 })]);
    expect(only68([...porchModel(), circuit(C1), rec(D1, { x: 72, y: 170 }, { circuit: C1 })])).toEqual([]);
  });

  it('the three types and the Sunroom category save and reload on the room', () => {
    for (const [type, extra] of [
      ['porch_lanai', {}],
      ['sunroom', { sunroomCategory: 'iv' }],
      ['foyer', {}],
    ] as const) {
      const r = room(uid(60), rect(0, 0, 120, 120), type, extra);
      const stored = JSON.parse(JSON.stringify({ id: r.id, type: r.type, schema_version: CURRENT_SCHEMA_VERSION, data: r.data }));
      const back = parseStoredObject(stored);
      expect(back.ok, type).toBe(true);
      if (!back.ok || back.object.type !== 'room') throw new Error(type);
      expect(back.object.data.attributes.roomType).toBe(type);
      expect(sunroomCategory(back.object.data.attributes)).toBe(type === 'sunroom' ? 'iv' : null);
    }
  });
});
