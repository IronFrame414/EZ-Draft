// EZD-809 (AC-EZD-809-1 "A leader ending on nothing shows the warning and 'Snap to blocking' fixes it."; S10 Validation
// "Warning when leaders cross each other", "Warning when labels sit on linework"; S10 Decision 8 "the leader end is not
// on any object or linework within the snap tolerance (a setting under Defaults)"; vault/build/assumptions/EZD-809.md
// Settled "leader_snap_tolerance defaults to Not set", "The three checks", "Fix link and warning text").
// Expected values come from the chosen geometry and the spec: at 3" = 1'-0" one paper inch is 4 model inches
// (paper × 12 ÷ scale), so a 1/16" tolerance reaches 1/4"; the board's part "2x8 blocking" reads "Snap to blocking".
import { describe, expect, it } from 'vitest';
import { detailDataSchema, newDetailData, type DetailData } from '@ezdraft/geometry';
import {
  leaderSnapTolerance,
  legibilityOf,
  nearestPointOnShape,
  snapLeader,
  snapName,
  warningTitle,
} from './detail-legibility';

const L1 = '22222222-2222-4222-8222-222222222222';
const L2 = '22222222-2222-4222-8222-222222222223';
const S1 = '66666666-6666-4666-8666-666666666661';
const S2 = '66666666-6666-4666-8666-666666666662';
const P1 = '44444444-4444-4444-8444-444444444441';
const K4 = '33333333-3333-4333-8333-333333333334';
const A = '55555555-5555-4555-8555-555555555551';
const B = '55555555-5555-4555-8555-555555555552';
const T1 = '77777777-7777-4777-8777-777777777771';
const TOL = 1 / 16;

type Pt = { x: number; y: number };
const pt = (x: number, y: number): Pt => ({ x, y });

const base = (over: Partial<DetailData> = {}): DetailData => ({
  ...newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '3',
    start: 'blank',
    layerId: L1,
    layerName: 'Layer 1',
  }),
  ...over,
});
const line = (id: string, a: Pt, b: Pt, layer = L1): DetailData['shapes'][number] => ({
  id,
  role: 'cut',
  layer,
  kind: 'line',
  a,
  b,
});
const leader = (
  id: string,
  points: Pt[],
  over: Partial<DetailData['leaders'][number]> = {},
): DetailData['leaders'][number] => ({
  id,
  points,
  attachedTo: null,
  text: '',
  partId: null,
  keynoteId: null,
  layer: L1,
  ...over,
});
const blocking: DetailData['parts'][number] = {
  id: P1,
  name: '2x8 blocking',
  size: 'between studs, 16" o.c.',
  qty: 3,
  existing: false,
  libraryPartId: null,
  shapeIds: [S1],
};
// The blocking's line along y = 0 from x = 0 to 10, and a leader ending 3" above it.
const onNothing = (): DetailData =>
  base({
    shapes: [line(S1, pt(0, 0), pt(10, 0))],
    parts: [blocking],
    leaders: [leader(A, [pt(4, 3), pt(8, 6)])],
  });

describe('EZD-809 leader snap tolerance (Defaults)', () => {
  it('is null while Not set and the paper inches once set', () => {
    expect(leaderSnapTolerance({})).toBeNull();
    expect(leaderSnapTolerance({ leader_snap_tolerance: null })).toBeNull();
    expect(leaderSnapTolerance({ leader_snap_tolerance: 0.0625 })).toBe(0.0625);
  });
});

describe('EZD-809 empty-space warning', () => {
  it('AC-EZD-809-1: a leader ending on nothing warns, with the distance and the snap fix', () => {
    const { leaderCheckOff, warnings } = legibilityOf(onNothing(), TOL);
    expect(leaderCheckOff).toBe(false);
    expect(warnings).toEqual([
      {
        kind: 'empty',
        id: `empty:${A}`,
        leaderId: A,
        n: 1,
        at: pt(4, 3),
        distance: 3,
        fix: { to: pt(4, 0), shapeId: S1, partName: 'blocking' },
      },
    ]);
    expect(warningTitle(warnings[0]!)).toEqual({
      key: 'office.detail.warning.empty',
      params: { n: 1 },
    });
  });

  it('AC-EZD-809-1: the fix moves the end onto the blocking and the warning is gone', () => {
    const d = onNothing();
    const fixed = snapLeader(d, legibilityOf(d, TOL).warnings[0]!)!;
    expect(fixed.leaders[0]).toEqual(
      leader(A, [pt(4, 0), pt(8, 6)], { attachedTo: S1 }),
    );
    expect(detailDataSchema.safeParse(fixed).success).toBe(true);
    expect(legibilityOf(fixed, TOL).warnings).toEqual([]);
  });

  it('an end within the tolerance of a line is on it; just past it warns', () => {
    // 1/16" paper at 3" = 1'-0" is 1/4" of the detail.
    const at = (y: number) =>
      legibilityOf({ ...onNothing(), leaders: [leader(A, [pt(4, y), pt(8, 6)])] }, TOL).warnings;
    expect(at(0)).toEqual([]);
    expect(at(0.25)).toEqual([]);
    expect(at(0.3125)).toHaveLength(1);
    expect(at(0.3125)[0]).toMatchObject({ kind: 'empty', distance: 0.3125 });
  });

  it('the tolerance is a paper distance: the same end is on the line at a smaller scale', () => {
    // At 3/4" = 1'-0" the 1/16" reaches 1"; at full size only 1/16".
    const d = { ...onNothing(), leaders: [leader(A, [pt(4, 0.5), pt(8, 6)])] };
    expect(legibilityOf({ ...d, scale: '3/4' }, TOL).warnings).toEqual([]);
    expect(legibilityOf({ ...d, scale: 'full' }, TOL).warnings).toHaveLength(1);
  });

  it('an end inside a closed shape is on that object', () => {
    const d = base({
      shapes: [{ id: S1, role: 'cut', layer: L1, kind: 'rectangle', a: pt(0, 0), b: pt(10, 10) }],
      leaders: [leader(A, [pt(5, 5), pt(14, 12)])],
    });
    expect(legibilityOf(d, TOL).warnings).toEqual([]);
  });

  it('Not set turns the check off and says so; the other checks still run', () => {
    const d = onNothing();
    expect(legibilityOf(d, null)).toEqual({ leaderCheckOff: true, warnings: [] });
    const crossed = {
      ...d,
      leaders: [leader(A, [pt(0, 2), pt(4, 6)]), leader(B, [pt(0, 6), pt(4, 2)])],
    };
    expect(legibilityOf(crossed, null).warnings.map((w) => w.kind)).toEqual(['cross']);
  });

  it('a leader numbers by its keynote, else by its place; a fix on a shape of no part reads "line"', () => {
    const d = base({
      shapes: [line(S1, pt(0, 0), pt(10, 0))],
      keynotes: [{ id: K4, number: 4, text: '2x8 blocking at 54" AFF, each bay', bubble: pt(8, 6) }],
      leaders: [
        leader(A, [pt(4, 3), pt(8, 6)], { keynoteId: K4 }),
        leader(B, [pt(6, 2), pt(12, 9)]),
      ],
    });
    const w = legibilityOf(d, TOL).warnings.filter((x) => x.kind === 'empty');
    expect(w.map((x) => x.n)).toEqual([4, 2]);
    expect(w[0]!.fix).toEqual({ to: pt(4, 0), shapeId: S1, partName: null });
  });

  it('with no shape to snap to it warns without a distance or a fix', () => {
    const d = base({ leaders: [leader(A, [pt(4, 3), pt(8, 6)])] });
    const [w] = legibilityOf(d, TOL).warnings;
    expect(w).toMatchObject({ kind: 'empty', distance: null, fix: null });
    expect(snapLeader(d, w!)).toBeNull();
  });

  it('shapes and leaders on a hidden layer do not count', () => {
    const layers = [
      { id: L1, name: 'Layer 1', visible: true, locked: false },
      { id: L2, name: 'Layer 2', visible: false, locked: false },
    ];
    // The only shape near the end is hidden: the end is on nothing shown.
    const hiddenShape = base({
      layers,
      shapes: [line(S1, pt(0, 0), pt(10, 0), L2)],
      leaders: [leader(A, [pt(4, 0), pt(8, 6)])],
    });
    expect(legibilityOf(hiddenShape, TOL).warnings).toHaveLength(1);
    const hiddenLeader = { ...onNothing(), layers, leaders: [leader(A, [pt(4, 3), pt(8, 6)], { layer: L2 })] };
    expect(legibilityOf(hiddenLeader, TOL).warnings).toEqual([]);
  });

  it('the nearest point on a circle is on its rim, toward the point', () => {
    const circle: DetailData['shapes'][number] = {
      id: S2,
      role: 'cut',
      layer: L1,
      kind: 'circle',
      center: pt(0, 0),
      radius: 2,
    };
    expect(nearestPointOnShape(circle, pt(0, 5))).toEqual(pt(0, 2));
    expect(nearestPointOnShape(line(S1, pt(0, 0), pt(10, 0)), pt(14, 3))).toEqual(pt(10, 0));
  });

  it('the fix link names the part less its leading size words', () => {
    expect(snapName('2x8 blocking')).toBe('blocking');
    expect(snapName('White oak shelf')).toBe('White oak shelf');
    expect(snapName('3/4" plywood')).toBe('plywood');
    expect(snapName('2x4')).toBe('2x4');
  });
});

describe('EZD-809 crossing leaders', () => {
  const two = (a: Pt[], b: Pt[]) =>
    legibilityOf(base({ leaders: [leader(A, a), leader(B, b)] }), null).warnings;

  it('two leaders that cross warn once, where they meet', () => {
    const w = two([pt(0, 0), pt(4, 4)], [pt(0, 4), pt(4, 0)]);
    expect(w).toEqual([{ kind: 'cross', id: `cross:${A}:${B}`, a: 1, b: 2, at: pt(2, 2) }]);
    expect(warningTitle(w[0]!)).toEqual({
      key: 'office.detail.warning.cross',
      params: { a: 1, b: 2 },
    });
  });

  it('leaders that only share an end, or do not meet, do not warn', () => {
    expect(two([pt(0, 0), pt(4, 4)], [pt(0, 0), pt(4, 0)])).toEqual([]);
    expect(two([pt(0, 0), pt(4, 4)], [pt(9, 9), pt(4, 4)])).toEqual([]);
    expect(two([pt(0, 0), pt(4, 0)], [pt(0, 1), pt(4, 1)])).toEqual([]);
  });

  it('a leader ending on the middle of another crosses it; so do two lying along each other', () => {
    expect(two([pt(0, 0), pt(4, 4)], [pt(2, 2), pt(5, 0)])).toMatchObject([
      { kind: 'cross', at: pt(2, 2) },
    ]);
    expect(two([pt(0, 0), pt(4, 0)], [pt(2, 0), pt(6, 0)])).toMatchObject([
      { kind: 'cross', at: pt(3, 0) },
    ]);
  });
});

describe('EZD-809 label on linework', () => {
  // A 1/8" label at 3" = 1'-0" is 1/2" high in the detail: its box runs 1/4" above and below its middle.
  const text = (y: number): DetailData['texts'][number] => ({
    id: T1,
    position: pt(5, y),
    text: 'STEEL ROD',
    paperSize: '1/8',
    layer: L1,
  });

  it('a text whose box a line passes through warns; one clear of the line does not', () => {
    const on = base({ shapes: [line(S1, pt(0, 0), pt(10, 0))], texts: [text(0.2)] });
    const w = legibilityOf(on, null).warnings;
    expect(w).toEqual([{ kind: 'label', id: `label:${T1}`, objectId: T1, at: pt(5, 0.2) }]);
    expect(warningTitle(w[0]!)).toEqual({ key: 'office.detail.warning.label' });
    const clear = base({ shapes: [line(S1, pt(0, 0), pt(10, 0))], texts: [text(0.3)] });
    expect(legibilityOf(clear, null).warnings).toEqual([]);
  });

  it('a leader label on a shape line warns; its own leader line does not count', () => {
    // The label starts 1/8" (a quarter em) right of the label end at (8, 6) and runs right along y = 6.
    const alone = base({ leaders: [leader(A, [pt(4, 3), pt(8, 6)], { text: 'NOTE' })] });
    expect(legibilityOf(alone, null).warnings).toEqual([]);
    const crossed = { ...alone, shapes: [line(S1, pt(8.5, 5), pt(8.5, 7))] };
    expect(legibilityOf(crossed, null).warnings).toMatchObject([{ kind: 'label', objectId: A }]);
    // A line left of the label end is clear of the label.
    const left = { ...alone, shapes: [line(S1, pt(7.9, 5.9), pt(7.9, 7))] };
    expect(legibilityOf(left, null).warnings).toEqual([]);
  });

  it('warnings come empty-space first, then crossings, then labels', () => {
    const d = base({
      shapes: [line(S1, pt(0, 0), pt(10, 0))],
      texts: [text(0)],
      leaders: [leader(A, [pt(0, 2), pt(4, 6)]), leader(B, [pt(0, 6), pt(4, 2)])],
    });
    expect(legibilityOf(d, TOL).warnings.map((w) => w.kind)).toEqual([
      'empty',
      'empty',
      'cross',
      'label',
    ]);
  });
});
