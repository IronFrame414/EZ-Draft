// EZD-1004 (S07 Controls "Shaded / Lines / X-ray"; assumptions Settled "Lines draws edge lines only"): the edge lines
// of a triangle list. Expected counts are the shapes' own: a square has 4 sides and a box 12 edges; the diagonals
// that split a flat face into triangles are not edges.
import { describe, expect, it } from 'vitest';
import { edgePositions } from './edges';

// A unit square in the plane z = 0 as two triangles sharing the diagonal (0,0)-(1,1).
const SQUARE = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0];

const segments = (p: number[]) => {
  const out: string[] = [];
  for (let i = 0; i < p.length; i += 6) {
    const a = p.slice(i, i + 3).join(',');
    const b = p.slice(i + 3, i + 6).join(',');
    out.push(a < b ? `${a} ${b}` : `${b} ${a}`);
  }
  return out.sort();
};

describe('EZD-1004 edge lines', () => {
  it('a flat square of two triangles has its 4 sides and not the diagonal', () => {
    expect(segments(edgePositions(SQUARE))).toEqual(
      ['0,0,0 1,0,0', '1,0,0 1,1,0', '0,1,0 1,1,0', '0,0,0 0,1,0'].sort(),
    );
  });

  it('the same square with one triangle wound the other way still has 4 sides', () => {
    const turned = [...SQUARE.slice(0, 9), 0, 0, 0, 0, 1, 0, 1, 1, 0];
    expect(edgePositions(turned)).toHaveLength(4 * 6);
  });

  it('two triangles folded along their shared side keep that side', () => {
    // The second triangle stands up from the diagonal: 5 edges.
    const folded = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1];
    expect(edgePositions(folded)).toHaveLength(5 * 6);
  });

  it('a box of 12 triangles has 12 edges', () => {
    // The 8 corners of a 30 x 24 x 34.5 box, and each of its 6 faces as two triangles.
    const c = (i: number) => [i & 1 ? 30 : 0, i & 2 ? 24 : 0, i & 4 ? 34.5 : 0];
    const faces = [
      [0, 1, 3, 2],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 3, 7, 6],
      [0, 2, 6, 4],
      [1, 3, 7, 5],
    ];
    const box = faces.flatMap(([p, q, r, t]) =>
      [p, q, r, p, r, t].flatMap((i) => c(i!)),
    );
    expect(box).toHaveLength(12 * 9);
    expect(edgePositions(box)).toHaveLength(12 * 6);
  });

  it('a triangle with no area is skipped, and nothing gives nothing', () => {
    expect(edgePositions([0, 0, 0, 1, 0, 0, 2, 0, 0])).toEqual([]);
    expect(edgePositions([])).toEqual([]);
  });
});
