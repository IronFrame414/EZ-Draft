// EZD-3123 (ticket: a backsplash "stores only a set height"; an area "stores a start and end offset along the wall and
// a top height"; "Nothing about a backsplash's extent is stored"): the area zones stored on a wall's faces.
import { describe, expect, it } from 'vitest';
import { wallDataSchema } from './wall';

const Z1 = '00000000-0000-4000-8000-0000000000f1';
const SEL = '00000000-0000-4000-8000-0000000000d1';

const wall = (left: unknown[], height = 96) => ({
  geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
  status: 'existing',
  level: '00000000-0000-4000-8000-000000000900',
  attributes: {
    thickness: 4.5,
    thicknessSide: 'left',
    height,
    topCutToCeiling: false,
    bearing: false,
    layers: [{ material: 'stud', thickness: 4.5 }],
    faceAreas: { left, right: [] },
  },
});
const ok = (left: unknown[], height?: number) =>
  wallDataSchema.safeParse(wall(left, height)).success;
const backsplash = { id: Z1, kind: 'backsplash', setTop: 54, selectionId: SEL };
const area = { id: Z1, kind: 'area', start: 0, end: 60, top: 84, selectionId: null };

describe('EZD-3123 wall face area zones', () => {
  it('a backsplash with a set top and an area with start, end and top are valid; none is valid', () => {
    expect(ok([])).toBe(true);
    expect(ok([backsplash, { ...area, id: SEL }])).toBe(true);
    const noAreas: Record<string, unknown> = { ...wall([]).attributes };
    delete noAreas.faceAreas;
    expect(wallDataSchema.safeParse({ ...wall([]), attributes: noAreas }).success).toBe(true);
  });

  it('a backsplash stores nothing of its extent: a start, end or top on it is refused', () => {
    expect(ok([{ ...backsplash, start: 12 }])).toBe(false);
    expect(ok([{ ...backsplash, end: 108 }])).toBe(false);
    expect(ok([{ ...backsplash, top: 54 }])).toBe(false);
    expect(ok([{ id: Z1, kind: 'backsplash', selectionId: null }])).toBe(false);
  });

  it('an area needs start below end, a top above the floor, and nothing above the wall', () => {
    expect(ok([{ ...area, start: 60, end: 60 }])).toBe(false);
    expect(ok([{ ...area, start: -1 }])).toBe(false);
    expect(ok([{ ...area, top: 0 }])).toBe(false);
    expect(ok([{ ...area, top: 97 }])).toBe(false);
    expect(ok([{ ...area, top: 96 }])).toBe(true);
    expect(ok([{ ...backsplash, setTop: 97 }])).toBe(false);
    expect(ok([{ ...area, kind: 'niche' }])).toBe(false);
    expect(ok([{ ...area, setTop: 54 }])).toBe(false);
  });
});
