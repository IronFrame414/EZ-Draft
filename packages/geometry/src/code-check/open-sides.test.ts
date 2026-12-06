// EZD-648 (vault/build/assumptions/EZD-648.md Settled "Open side and drop height"): an open side is a stair, loft or
// ramp edge not along a wall and not under a guard; the drop is the loft's clear height below, the stair's rise at
// that point, the ramp's rise; a guard's typed drop height wins.
import { describe, expect, it } from 'vitest';
import { parseStoredObject, CURRENT_SCHEMA_VERSION, type ModelObject, type Point, type StoredObject } from '../schema';
import { chain, uid, F1 } from '../rooms/test-utils/fixtures';
import { guardDrop, guardOnStair, unguardedDrop, type GuardedObject } from './open-sides';

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const parse = (raw: unknown): ModelObject => {
  const r = parseStoredObject(raw as StoredObject);
  if (!r.ok) throw new Error('did not parse');
  return r.object;
};
let next = 900;
const base = (type: string, geometry: unknown, attributes: unknown) =>
  parse({ id: uid(next++), type, schema_version: CURRENT_SCHEMA_VERSION, data: { geometry, status: 'new', level: F1, attributes } });

const loft = (boundary: Point[], below = 84) =>
  base('loft', { boundary }, { roomId: null, clearHeightAbove: 84, clearHeightBelow: below, access: 'stair', sleepingLoft: false }) as GuardedObject;
const guard = (points: Point[], dropHeight: number | null = null) =>
  base('guard', { points }, { height: 36, infill: 'balusters', largestOpening: null, dropHeight, existingSound: null }) as Extract<
    ModelObject,
    { type: 'guard' }
  >;
const ramp = (rise: number) =>
  base(
    'ramp',
    { boundary: rect(36, 144, 60, 60) },
    { width: 36, rise, run: 144, servesEgressDoor: false, handrails: 'none', handrailHeight: null, topLanding: 36, bottomLanding: 36 },
  ) as GuardedObject;
const stair = () =>
  base(
    'stair',
    { point: { x: 120, y: 60 }, axis: { x: 0, y: 1 } },
    {
      shape: 'straight', width: 36, riserCount: 14, riserHeight: 7.75, treadDepth: 10, solidRisers: true, handrails: 'none',
      headroom: 80, topLanding: 36, bottomLanding: 36, location: 'interior', nosingProjection: null, handrailHeight: null,
      handrailProfile: null, underStairEnclosed: null, existingHandrailSound: null,
    },
  ) as GuardedObject;
// 240 in. square room's walls, on its outline, thickness outward.
const walls = chain(1, rect(240, 240), 'right', F1);
const OPEN: Point[] = [
  { x: 0, y: 60 },
  { x: 240, y: 60 },
];

describe('EZD-648 open sides and drops', () => {
  it('a loft against three walls drops its clear height below at its one open edge; a guard along it clears it', () => {
    const l = loft(rect(240, 60));
    expect(unguardedDrop({ objects: [...walls, l] }, l)).toBe(84);
    expect(unguardedDrop({ objects: [...walls, l, guard(OPEN)] }, l)).toBe(0);
  });
  it('a stair side drops the rise of the tread beside it: 13 risers of 7 3/4 in. at the top tread (100 3/4 in.)', () => {
    const s = stair();
    expect(unguardedDrop({ objects: [s] }, s)).toBe(100.75);
  });
  it('a ramp side drops the ramp rise', () => {
    const r = ramp(18);
    expect(unguardedDrop({ objects: [r] }, r)).toBe(18);
  });
  it("a guard's typed drop height wins; else the drop of the open side it runs along; else unknown", () => {
    const l = loft(rect(240, 60), 96);
    expect(guardDrop({ objects: [l] }, guard(OPEN, 40))).toBe(40);
    expect(guardDrop({ objects: [l] }, guard(OPEN))).toBe(96);
    expect(guardDrop({ objects: [] }, guard(OPEN))).toBeNull();
  });
  it('a guard along a stair side is on the open side of the stair; one along a loft edge is not', () => {
    const side = guard([
      { x: 138, y: 60 },
      { x: 138, y: 190 },
    ]);
    expect(guardOnStair({ objects: [stair()] }, side)).toBe(true);
    expect(guardOnStair({ objects: [stair(), loft(rect(240, 60))] }, guard(OPEN))).toBe(false);
  });
});
