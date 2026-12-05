// EZD-811 (AC-EZD-811-1; vault/build/assumptions/EZD-811.md Settled "What the cut makes": "a perpendicular cut across a
// 4 1/2" wall gives 3 rectangles, 1/2", 3 1/2", 1/2" wide by 96""; width = layer thickness ÷ sin(angle); a crossing
// inside an opening's width cuts nothing for that wall). Expected values come from that row and EZD-203's default wall
// (drywall 1/2", stud 3 1/2", drywall 1/2"; 96" high).
import { describe, expect, it } from 'vitest';
import { createWallData } from '../walls/wall';
import type { OpeningData, WallData } from '../schema';
import { sectionCut } from './section-cut';

const LEVEL = '00000000-0000-4000-8000-000000000001';
const WALL = '00000000-0000-4000-8000-000000000002';

// An east-west wall from (0,0) to (120,0); its thickness lies to the right (south): faces at y = 0 and y = -4.5.
function wall(over: Partial<WallData> = {}): { id: string; data: WallData } {
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level: LEVEL });
  if (!made.ok) throw new Error('wall');
  return { id: WALL, data: { ...made.data, ...over } };
}

function opening(centerX: number, width: number): { id: string; data: OpeningData } {
  return {
    id: '00000000-0000-4000-8000-000000000003',
    data: {
      geometry: { center: { x: centerX, y: -2.25 }, hostWallId: WALL, axis: null },
      status: 'existing',
      level: LEVEL,
      attributes: {
        kind: 'door',
        width,
        height: 80,
        roughOpening: { width: width + 2, height: 82 },
        sillHeight: 0,
        swing: 'left',
        hand: 'left',
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
    } as OpeningData,
  };
}

const widths = (rs: ReturnType<typeof sectionCut>) => rs.map((r) => r.b.x - r.a.x);

describe('EZD-811 sectionCut', () => {
  it('a perpendicular cut across a 4 1/2" wall gives 1/2", 3 1/2", 1/2" by 96" rectangles', () => {
    // North to south: from 10" north of the left face to 10" south of the right face.
    const rs = sectionCut({ a: { x: 60, y: 10 }, b: { x: 60, y: -14.5 } }, LEVEL, [wall()]);
    expect(rs.map((r) => r.material)).toEqual(['drywall', 'stud', 'drywall']);
    expect(rs.map((r) => r.layer)).toEqual([0, 1, 2]);
    expect(widths(rs).map((w) => Math.round(w * 1e6) / 1e6)).toEqual([0.5, 3.5, 0.5]);
    for (const r of rs) {
      expect(r.a.y).toBe(0);
      expect(r.b.y).toBe(96);
    }
    // At their distance along the cut: the left face is 10" from the line's first point.
    expect(rs[0]!.a.x).toBeCloseTo(10, 9);
    expect(rs[1]!.a.x).toBeCloseTo(10.5, 9);
    expect(rs[2]!.a.x).toBeCloseTo(14, 9);
    expect(rs[2]!.b.x).toBeCloseTo(14.5, 9);
  });

  it('a cut at 45° gives each layer its thickness ÷ sin 45°', () => {
    const rs = sectionCut({ a: { x: 50, y: 10 }, b: { x: 80, y: -20 } }, LEVEL, [wall()]);
    const k = Math.SQRT2;
    expect(widths(rs)[0]).toBeCloseTo(0.5 * k, 9);
    expect(widths(rs)[1]).toBeCloseTo(3.5 * k, 9);
    expect(widths(rs)[2]).toBeCloseTo(0.5 * k, 9);
  });

  it('the layers follow the cut from the right face when the line starts on that side', () => {
    const rs = sectionCut({ a: { x: 60, y: -14.5 }, b: { x: 60, y: 10 } }, LEVEL, [wall()]);
    expect(rs.map((r) => r.layer)).toEqual([2, 1, 0]);
    expect(rs[0]!.a.x).toBeCloseTo(10, 9);
  });

  it('a crossing inside an opening width cuts nothing for that wall', () => {
    const cut = { a: { x: 60, y: 10 }, b: { x: 60, y: -14.5 } };
    expect(sectionCut(cut, LEVEL, [wall()], [opening(60, 36)])).toEqual([]);
    // Outside the opening's width the wall is cut.
    expect(sectionCut(cut, LEVEL, [wall()], [opening(20, 36)])).toHaveLength(3);
  });

  it('a cut along the wall, a short cut, another level and a demo wall cut nothing', () => {
    expect(sectionCut({ a: { x: 0, y: -2 }, b: { x: 120, y: -2 } }, LEVEL, [wall()])).toEqual([]);
    expect(sectionCut({ a: { x: 60, y: 10 }, b: { x: 60, y: -2 } }, LEVEL, [wall()])).toEqual([]);
    expect(
      sectionCut({ a: { x: 60, y: 10 }, b: { x: 60, y: -14.5 } }, '00000000-0000-4000-8000-000000000009', [wall()]),
    ).toEqual([]);
    expect(
      sectionCut({ a: { x: 60, y: 10 }, b: { x: 60, y: -14.5 } }, LEVEL, [wall({ status: 'demo' })]),
    ).toEqual([]);
  });
});
