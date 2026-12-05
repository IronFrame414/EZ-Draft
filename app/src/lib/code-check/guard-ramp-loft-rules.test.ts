// EZD-648 (AC-EZD-648-1 to -4; Q-0789; vault/build/assumptions/EZD-648.md): the guard, ramp and loft code rules
// switched on. Expected numbers come from each rule's catalog check text (vault/spec/code-rules.json), the acceptance
// criteria and the Settled rows; a value at the limit passes. Runs the app's full rule registry, asserting only on this
// ticket's rule ids.
import { runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { GUARD_RAMP_LOFT_NEED, GUARD_RAMP_LOFT_NUMBERS } from './guard-ramp-loft-rules';
import { guardObject, loftObject, rampObject } from './guard-ramp-loft.test-helpers';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';
import { stairObject } from './stair.test-helpers';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
type Values = Record<string, unknown>;

function run(objects: ModelObject[], edition = FBC9, project: Values = {}): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
// Room A, 240 in. square at the origin, its walls on its outline (the inside face), thickness outward.
const A_RING = rect(240, 240);
const ROOM_A = uid(100);
const ROOM_B = uid(101);
const walls = (status = 'existing', first = 1, ring = A_RING, firstStatus = status) =>
  chain(first, ring, 'right', F1).map(
    (w, i) => ({ ...w, data: { ...w.data, status: i === 0 ? firstStatus : status } }) as ModelObject,
  );
function room(roomType: string | null, o: { id?: string; ring?: Point[]; status?: string } = {}): ModelObject {
  const r = roomObj(o.id ?? ROOM_A, o.ring ?? A_RING, 'Room', F1);
  return {
    ...r,
    data: { ...r.data, status: o.status ?? 'existing', attributes: { ...r.data.attributes, roomType } },
  } as ModelObject;
}
const house = (roomType = 'living') => [...walls(), room(roomType)];
function device(id: string, kind: string, point: Point): ModelObject {
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: 'existing', level: F1, attributes: { kind } },
  } as unknown as ModelObject;
}

const LOFT = uid(500);
const GUARD = uid(510);
const RAMP = uid(520);
const STAIR = uid(530);
// A loft across the bottom of room A, 240 in. by 60 in.: three edges along walls (y = 0, x = 0, x = 240), one open
// edge at y = 60.
const LOFT_RING = rect(240, 60);
const OPEN_EDGE: Point[] = [
  { x: 0, y: 60 },
  { x: 240, y: 60 },
];
const loft = (over: Parameters<typeof loftObject>[4] = {}, opts: Parameters<typeof loftObject>[5] = {}) =>
  loftObject(LOFT, F1, LOFT_RING, ROOM_A, over, opts);
const guard = (
  points: Point[] = OPEN_EDGE,
  over: Parameters<typeof guardObject>[3] = {},
  opts: Parameters<typeof guardObject>[4] = {},
) => guardObject(GUARD, F1, points, over, opts);
// A New straight stair, 36 in. wide, bottom nosing middle at (120, 60), going up +y: 14 risers of 7 3/4 in. and 10 in.
// treads, so its sides x = 102 and x = 138 run from y = 60 to 190.
const stair = (opts: Parameters<typeof stairObject>[3] = {}) =>
  stairObject(STAIR, F1, {}, { point: { x: 120, y: 60 }, ...opts });
const STAIR_SIDE: Point[] = [
  { x: 138, y: 60 },
  { x: 138, y: 190 },
];

describe('EZD-648 the guard, ramp and loft rules run', () => {
  it('none of R3-069, R3-110 to R3-114, R3-146, EB-039 and EB-042 is named as not checked in either edition', () => {
    const ids = ['R3-069', 'R3-110', 'R3-111', 'R3-112', 'R3-113', 'R3-114', 'R3-146', 'EB-039', 'EB-042'];
    for (const edition of [FBC8, FBC9]) for (const id of ids) expect(notCheckedRuleIds(edition), id).not.toContain(id);
  });
  it('the numbers are the catalog check text', () => {
    expect(GUARD_RAMP_LOFT_NUMBERS).toMatchObject({
      guardDrop: 30,
      guardHeight: 36,
      stairGuardHeight: 34,
      guardSphere: 4,
      stairGuardSphere: 4.375,
      rampLanding: 36,
      handrailMin: 34,
      handrailMax: 38,
      loftClearHeight: 84,
      sleepingLoftArea: 70,
      sleepingLoftAbove: 36,
      sleepingLoftBelow: 84,
    });
    expect(GUARD_RAMP_LOFT_NUMBERS.egressRampSlope).toBeCloseTo(1 / 12, 12);
    expect(GUARD_RAMP_LOFT_NUMBERS.rampSlope).toBeCloseTo(1 / 8, 12);
    expect(GUARD_RAMP_LOFT_NUMBERS.loftShare).toBeCloseTo(1 / 3, 12);
  });
});

describe('EZD-648 AC-EZD-648-1 R3-112 guard required at an open side', () => {
  it('a loft edge with an 84 in. drop and no guard warns', () => {
    expect(of(run([...house(), loft({ clearHeightBelow: 84 })]), 'R3-112')).toEqual([
      expect.objectContaining({
        objectId: LOFT,
        status: 'fail',
        severity: 'warning',
        values: { measure: 'guard', drop: 84, required: 30 },
      }),
    ]);
  });
  it('the same edge under a guard does not', () => {
    expect(of(run([...house(), loft({ clearHeightBelow: 84 }), guard()]), 'R3-112')).toEqual([]);
  });
  it('a guard along only half the edge still warns', () => {
    const half = guard([
      { x: 0, y: 60 },
      { x: 120, y: 60 },
    ]);
    expect(of(run([...house(), loft(), half]), 'R3-112')).toHaveLength(1);
  });
  it('an edge with a 30 in. drop does not (more than 30 in. needs a guard), and 31 in. does', () => {
    expect(of(run([...house(), loft({ clearHeightBelow: 30 })]), 'R3-112')).toEqual([]);
    expect(of(run([...house(), loft({ clearHeightBelow: 31 })]), 'R3-112')).toHaveLength(1);
  });
  it('a loft with walls all round has no open side; one with no walls at all is open on every side', () => {
    const boxed = loftObject(LOFT, F1, A_RING, ROOM_A);
    expect(of(run([...house(), boxed]), 'R3-112')).toEqual([]);
    expect(of(run([room('living'), loft()]), 'R3-112')).toHaveLength(1);
  });
  it('a New stair with open sides warns at its rise; guards on both sides, or walls, clear it', () => {
    expect(of(run([...house(), stair()]), 'R3-112')).toEqual([
      expect.objectContaining({ objectId: STAIR, status: 'fail', values: { measure: 'guard', drop: 100.75, required: 30 } }),
    ]);
    const left = guardObject(uid(511), F1, [
      { x: 102, y: 60 },
      { x: 102, y: 190 },
    ]);
    expect(of(run([...house(), stair(), guard(STAIR_SIDE), left]), 'R3-112')).toEqual([]);
    // Against the left wall (x = 0) the stair's left side is along it; the right side stays open.
    const atWall = stairObject(STAIR, F1, {}, { point: { x: 18, y: 60 } });
    const rightSide = guard([
      { x: 36, y: 60 },
      { x: 36, y: 190 },
    ]);
    expect(of(run([...house(), atWall, rightSide]), 'R3-112')).toEqual([]);
  });
  it('an Existing loft is not New work: R3-112 does not run on it', () => {
    expect(of(run([...house(), loft({}, { status: 'existing' })]), 'R3-112')).toEqual([]);
  });
});

describe('EZD-648 AC-EZD-648-2 R3-113 guard height and R3-114 guard openings', () => {
  it('R3-113: a 35 in. guard warns and a 36 in. guard passes', () => {
    expect(of(run([...house(), loft(), guard(OPEN_EDGE, { height: 35 })]), 'R3-113')).toEqual([
      expect.objectContaining({
        objectId: GUARD,
        status: 'fail',
        values: { measure: 'guard_height', measured: 35, required: 36 },
      }),
    ]);
    expect(of(run([...house(), loft(), guard(OPEN_EDGE, { height: 36 })]), 'R3-113')).toEqual([]);
  });
  it('R3-113: on the open side of a stair 34 in. above the nosing line passes, 33 in. warns', () => {
    expect(of(run([...house(), stair(), guard(STAIR_SIDE, { height: 34 })]), 'R3-113')).toEqual([]);
    expect(of(run([...house(), stair(), guard(STAIR_SIDE, { height: 33 })]), 'R3-113')).toEqual([
      expect.objectContaining({ values: { measure: 'guard_height', measured: 33, required: 34 } }),
    ]);
  });
  it('R3-114: a 4 1/2 in. opening warns and 4 in. passes (an opening equal to the sphere passes)', () => {
    expect(of(run([...house(), loft(), guard(OPEN_EDGE, { largestOpening: 4.5 })]), 'R3-114')).toEqual([
      expect.objectContaining({
        objectId: GUARD,
        status: 'fail',
        values: { measure: 'largest_opening', measured: 4.5, required: 4 },
      }),
    ]);
    expect(of(run([...house(), loft(), guard(OPEN_EDGE, { largestOpening: 4 })]), 'R3-114')).toEqual([]);
  });
  it('R3-114: on the open side of a stair 4 1/2 in. warns and 4 3/8 in. passes', () => {
    expect(of(run([...house(), stair(), guard(STAIR_SIDE, { largestOpening: 4.5 })]), 'R3-114')).toEqual([
      expect.objectContaining({ values: { measure: 'largest_opening', measured: 4.5, required: 4.375 } }),
    ]);
    expect(of(run([...house(), stair(), guard(STAIR_SIDE, { largestOpening: 4.375 })]), 'R3-114')).toEqual([]);
  });
  it('R3-114: a baluster guard with no largest opening is cannot-check naming it; solid infill is not asked', () => {
    expect(of(run([...house(), loft(), guard()]), 'R3-114')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: GUARD_RAMP_LOFT_NEED.largestOpening }),
    ]);
    expect(GUARD_RAMP_LOFT_NEED.largestOpening).toBe('Largest opening');
    expect(of(run([...house(), loft(), guard(OPEN_EDGE, { infill: 'solid' })]), 'R3-114')).toEqual([]);
  });
  it('a guard over a drop of 30 in. or less is not a required guard: R3-113 and R3-114 do not run', () => {
    const low = [...house(), loft({ clearHeightBelow: 30 }), guard(OPEN_EDGE, { height: 30, largestOpening: 6 })];
    expect(of(run(low), 'R3-113')).toEqual([]);
    expect(of(run(low), 'R3-114')).toEqual([]);
    const typed = [...house(), guard(OPEN_EDGE, { height: 30, largestOpening: 6, dropHeight: 24 })];
    expect(of(run(typed), 'R3-113')).toEqual([]);
  });
});

describe('EZD-648 AC-EZD-648-3 R3-111 ramps', () => {
  const ramp = (over: Parameters<typeof rampObject>[3]) => rampObject(RAMP, F1, { x: 60, y: 60 }, over);
  it('a ramp serving the egress door with 12 in. rise and 120 in. run (1:10) warns, and 144 in. run (1:12) passes', () => {
    expect(of(run([...house(), ramp({ servesEgressDoor: true, rise: 12, run: 120 })]), 'R3-111')).toEqual([
      expect.objectContaining({
        objectId: RAMP,
        status: 'fail',
        values: { measure: 'slope', rise: 12, run: 120, required: 144 },
      }),
    ]);
    expect(of(run([...house(), ramp({ servesEgressDoor: true, rise: 12, run: 144 })]), 'R3-111')).toEqual([]);
  });
  it('another ramp at 12 in. rise and 96 in. run (1:8) passes, and 90 in. run warns', () => {
    expect(of(run([...house(), ramp({ rise: 12, run: 96, handrails: 'one_side', handrailHeight: 36 })]), 'R3-111')).toEqual([]);
    expect(of(run([...house(), ramp({ rise: 12, run: 90, handrails: 'one_side', handrailHeight: 36 })]), 'R3-111')).toHaveLength(1);
  });
  it('landings at least 36 in.; a handrail where steeper than 1:12, 34 to 38 in. high', () => {
    expect(of(run([...house(), ramp({ bottomLanding: 35 })]), 'R3-111')[0]?.values).toMatchObject({ measure: 'bottom_landing' });
    expect(of(run([...house(), ramp({ topLanding: 35 })]), 'R3-111')[0]?.values).toMatchObject({ measure: 'top_landing' });
    expect(of(run([...house(), ramp({ rise: 12, run: 96 })]), 'R3-111')[0]?.values).toMatchObject({ measure: 'handrail' });
    expect(of(run([...house(), ramp({ handrails: 'one_side' })]), 'R3-111')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Handrail height' }),
    ]);
    expect(of(run([...house(), ramp({ handrails: 'both_sides', handrailHeight: 39 })]), 'R3-111')).toHaveLength(1);
    expect(of(run([...house(), ramp({ handrails: 'both_sides', handrailHeight: 38 })]), 'R3-111')).toEqual([]);
  });
});

describe('EZD-648 AC-EZD-648-4 R3-146 lofts and R3-069 glass in guards', () => {
  // A 180 sq ft room: 180 in. by 144 in.
  const ROOM_180 = rect(180, 144);
  const in180 = (w: number, over: Parameters<typeof loftObject>[4] = {}) => [
    room('living', { ring: ROOM_180 }),
    loftObject(LOFT, F1, rect(w, 72), ROOM_A, over),
  ];
  it('8th ed.: in a 180 sq ft room a 61 sq ft loft warns and a 60 sq ft loft passes (one third is 60)', () => {
    // 122 in. by 72 in. is 61 sq ft; 120 in. by 72 in. is 60 sq ft.
    expect(of(run(in180(122), FBC8), 'R3-146')).toEqual([
      expect.objectContaining({ objectId: LOFT, status: 'fail', values: expect.objectContaining({ measure: 'loft_area' }) }),
    ]);
    expect(of(run(in180(120), FBC8), 'R3-146')).toEqual([]);
  });
  it('8th ed.: a loft with 83 in. clear height below warns while 84 in. passes', () => {
    expect(of(run(in180(120, { clearHeightBelow: 83 }), FBC8), 'R3-146')).toEqual([
      expect.objectContaining({ values: { measure: 'clear_height_below', measured: 83, required: 84 } }),
    ]);
    expect(of(run(in180(120, { clearHeightBelow: 84 }), FBC8), 'R3-146')).toEqual([]);
  });
  it('9th ed.: a Sleeping loft of 65 sq ft in a 120 sq ft room, 36 in. above and 84 in. below, passes; at 8th it warns', () => {
    // 120 in. by 144 in. is 120 sq ft; 130 in. by 72 in. is 65 sq ft.
    const objects = [
      room('bedroom', { ring: rect(120, 144) }),
      loftObject(LOFT, F1, rect(130, 72), ROOM_A, { sleepingLoft: true, clearHeightAbove: 36, clearHeightBelow: 84 }),
    ];
    expect(of(run(objects, FBC9), 'R3-146')).toEqual([]);
    expect(of(run(objects, FBC8), 'R3-146')).toHaveLength(1);
  });
  it('a loft whose room was deleted is cannot-check naming the room below', () => {
    const orphan = [room('living', { ring: ROOM_180 }), loftObject(LOFT, F1, rect(120, 72), null)];
    expect(of(run(orphan, FBC8), 'R3-146')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room below' }),
    ]);
  });
  it('R3-069 appears for a New guard with glass infill and not for balusters', () => {
    expect(of(run([...house(), guard(OPEN_EDGE, { infill: 'glass' })]), 'R3-069')).toEqual([
      expect.objectContaining({ objectId: GUARD, status: 'fail', values: { measure: 'glass_infill' } }),
    ]);
    expect(of(run([...house(), guard()]), 'R3-069')).toEqual([]);
  });
});

describe('EZD-648 Settled rows R3-110, R3-123 and R3-009', () => {
  it('R3-110 appears once for a New loft reached by a ladder or alternating tread, not by a stair', () => {
    const ladder = (access: 'ladder' | 'alternating_tread' | 'stair') => [...house(), loft({ access })];
    expect(of(run(ladder('ladder')), 'R3-110')).toEqual([expect.objectContaining({ status: 'reminder', objectId: LOFT })]);
    expect(of(run(ladder('alternating_tread')), 'R3-110')).toHaveLength(1);
    expect(of(run(ladder('stair')), 'R3-110')).toEqual([]);
  });
  it('R3-123: in a 9th ed. project a Bedroom with a sleeping loft open to it and no smoke alarm warns; at 8th it does not', () => {
    const objects = [...house('bedroom'), loft({ sleepingLoft: true })];
    expect(of(run(objects, FBC9), 'R3-123')).toEqual([
      expect.objectContaining({ objectId: ROOM_A, status: 'fail' }),
    ]);
    expect(of(run(objects, FBC8), 'R3-123')).toEqual([]);
    expect(of(run([...objects, device(uid(600), 'smoke_detector', { x: 120, y: 200 })], FBC9), 'R3-123')).toEqual([]);
    expect(of(run([...house('bedroom'), loft()], FBC9), 'R3-123')).toEqual([]);
  });
  it('R3-009 appears for a New guard or loft', () => {
    expect(of(run([...house(), guard()]), 'R3-009')).toEqual([expect.objectContaining({ status: 'reminder', objectId: GUARD })]);
    expect(of(run([...house(), loft()]), 'R3-009')).toEqual([expect.objectContaining({ status: 'reminder', objectId: LOFT })]);
    expect(of(run([...house(), guard(OPEN_EDGE, {}, { status: 'existing' })]), 'R3-009')).toEqual([]);
  });
});

describe('EZD-648 EB-039 and EB-042 guards in an existing house', () => {
  // Wall 1 New: room A is the work area. Alone it is the whole house (Level 3); with an equal room B, half (Level 2).
  const level3 = () => [...walls('existing', 1, A_RING, 'new'), room('living')];
  const level2 = () => [
    ...level3(),
    ...walls('existing', 11, rect(240, 240, 480, 0)),
    room('living', { id: ROOM_B, ring: rect(240, 240, 480, 0) }),
  ];
  const oldGuard = (over: Parameters<typeof guardObject>[3] = {}, points = OPEN_EDGE) =>
    guard(points, over, { status: 'existing' });
  const oldLoft = () => loft({}, { status: 'existing' });

  it('EB-039 (Level 2): an Existing guard over a drop above 30 in. is asked if sound; not sound warns, sound passes', () => {
    expect(of(run([...level2(), oldLoft(), oldGuard()]), 'EB-039')).toEqual([
      expect.objectContaining({ objectId: GUARD, status: 'cannot_check', need: 'Existing guard sound', severity: 'warning' }),
    ]);
    expect(of(run([...level2(), oldLoft(), oldGuard({ existingSound: false })]), 'EB-039')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'guard_sound' } }),
    ]);
    expect(of(run([...level2(), oldLoft(), oldGuard({ existingSound: true })]), 'EB-039')).toEqual([]);
  });
  it('EB-039: a guard with no drop known is asked for it; an Existing loft with an open edge and no guard warns', () => {
    expect(of(run([...level2(), oldGuard()]), 'EB-039')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Drop height' }),
    ]);
    expect(of(run([...level2(), oldLoft()]), 'EB-039')).toEqual([
      expect.objectContaining({ objectId: LOFT, status: 'fail', values: expect.objectContaining({ measure: 'guard' }) }),
    ]);
  });
  it('EB-039 does not run at Level 1 (no New wall, door or window)', () => {
    expect(of(run([...house(), oldLoft(), oldGuard({ existingSound: false })]), 'EB-039')).toEqual([]);
  });
  it('EB-042 (Level 3): an Existing stair with an open side and no guard warns; Level 2 does not run it', () => {
    const oldStair = stair({ status: 'existing' });
    expect(of(run([...level3(), oldStair]), 'EB-042')).toEqual([
      expect.objectContaining({ objectId: STAIR, status: 'fail', values: expect.objectContaining({ measure: 'guard' }) }),
    ]);
    expect(of(run([...level2(), oldStair]), 'EB-042')).toEqual([]);
  });
  it('EB-042: an Existing guard on the open side of a stair not sound warns, sound passes; EB-039 leaves it', () => {
    const oldStair = stair({ status: 'existing' });
    const left = guardObject(uid(511), F1, [{ x: 102, y: 60 }, { x: 102, y: 190 }], { existingSound: true }, { status: 'existing' });
    const bad = [...level3(), oldStair, left, oldGuard({ existingSound: false }, STAIR_SIDE)];
    expect(of(run(bad), 'EB-042')).toEqual([
      expect.objectContaining({ objectId: GUARD, status: 'fail', values: { measure: 'guard_sound' } }),
    ]);
    expect(of(run(bad), 'EB-039')).toEqual([]);
    expect(of(run([...level3(), oldStair, left, oldGuard({ existingSound: true }, STAIR_SIDE)]), 'EB-042')).toEqual([]);
  });
});
