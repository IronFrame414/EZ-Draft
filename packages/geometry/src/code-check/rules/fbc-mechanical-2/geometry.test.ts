// EZD-625 (vault/build/assumptions/EZD-625.md Settled "M-100 and G-090 cooking clearance"): the plan geometry of M-100,
// M-086 and M-088. Heights come from the cabinet elevation (board S04: 34 1/2 in. base boxes under a 1 1/2 in.
// countertop, an 18 in. gap, then the uppers), so an upper box over a base row hangs from 34.5 + 1.5 + 18 = 54 in.
// Model inches, y up.
import { describe, expect, it } from 'vitest';
import type { ModelObject, Point } from '../../../schema';
import { F1, uid } from '../../../rooms/test-utils/fixtures';
import { cabinetsOver, lowestCabinetOver, outlineGap } from '.';

type Rect = Extract<ModelObject, { type: 'fixture' }>;
const range = (at: Point, o: { width?: number; depth?: number } = {}) =>
  ({
    id: uid(1),
    type: 'fixture',
    data: {
      geometry: { center: at, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'range', width: o.width ?? 30, depth: o.depth ?? 26 },
    },
  }) as unknown as Rect;
const box = (n: number, boxType: string, width: number, depth: number, height: number, status = 'new') =>
  ({
    id: uid(n),
    type: 'cabinet_box',
    data: {
      status,
      level: F1,
      attributes: {
        code: 'X', boxType, width, depth, height, faceLayout: 'door_1',
        hingeSide: 'left', finishedEnds: 'none', catalogItemId: null, finish: null,
      },
    },
  }) as unknown as ModelObject;
// A run off every wall from (0, 0) along +x: its front is the axis's left (+y), so its boxes stand on y 0 to depth.
const run = (base: string[], upper: string[]) =>
  ({
    id: uid(60),
    type: 'cabinet_run',
    data: { geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } }, level: F1, attributes: { name: 'Run', base, upper } },
  }) as unknown as ModelObject;
// Base B30 (x 0 to 30), uppers W30 (x 0 to 30, 12 deep) then W24 (x 30 to 54).
const kitchen = (upperStatus = 'new'): ModelObject[] => [
  run([uid(61)], [uid(62), uid(63)]),
  box(61, 'base', 30, 24, 34.5),
  box(62, 'wall', 30, 12, 30, upperStatus),
  box(63, 'wall', 24, 12, 30),
];

describe('EZD-625 M-100 cabinet over a range or cooktop', () => {
  it('finds the upper box whose footprint lies over the range, hanging 54 in. above the floor', () => {
    // A 30 x 26 range at (15, 13): x 0 to 30, y 0 to 26, under W30 only.
    expect(lowestCabinetOver(range({ x: 15, y: 13 }), kitchen())).toEqual({ id: uid(62), bottom: 54, isNew: true });
    expect(cabinetsOver([{ x: 20, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 10 }, { x: 20, y: 10 }], F1, kitchen()).map((c) => c.id)).toEqual([
      uid(62),
      uid(63),
    ]);
  });

  it('a range clear of the uppers, or only touching one, has none over it', () => {
    expect(lowestCabinetOver(range({ x: 100, y: 13 }), kitchen())).toBeNull();
    // x 54 to 84: touches W24's end at x = 54.
    expect(lowestCabinetOver(range({ x: 69, y: 13 }), kitchen())).toBeNull();
    // y 12 to 38: touches the uppers' front at y = 12.
    expect(lowestCabinetOver(range({ x: 15, y: 25 }), kitchen())).toBeNull();
  });

  it('reads whether the box is New, and leaves a demolished box out', () => {
    expect(lowestCabinetOver(range({ x: 15, y: 13 }), kitchen('existing'))?.isNew).toBe(false);
    expect(lowestCabinetOver(range({ x: 15, y: 13 }), kitchen('demo'))).toBeNull();
  });
});

describe('EZD-625 outline gap (M-086, M-088)', () => {
  const sq = (x: number, y: number, s = 10): Point[] => [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ];
  it('is the least distance between the outlines, and 0 when they overlap', () => {
    expect(outlineGap(sq(0, 0), sq(130, 0))).toBe(120);
    expect(outlineGap(sq(0, 0), sq(13, 14))).toBe(5);
    expect(outlineGap(sq(0, 0), sq(5, 5))).toBe(0);
  });
});
