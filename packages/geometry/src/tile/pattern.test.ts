// EZD-3128 AC-EZD-3128-1..3 (2.5D build spec "Selection types", row Tile or plank; ticket "Stack is a plain grid;
// offset shifts every other row by half of (tile length + grout); diagonal is the stack grid turned 45 degrees;
// herringbone alternates tiles at right angles"). Expected sizes are the AC's own numbers; the herringbone unit's
// sides are layout.ts's two cell steps turned 45 degrees, sqrt 2 (short + grout) and sqrt 2 (long + grout).
import { describe, expect, it } from 'vitest';
import type { Point } from '../schema';
import { clipToConvex } from './layout';
import { tilePatternUnit, unitTileCorners, type TileUnit, type TileUnitInput } from './pattern';

const TILE: Omit<TileUnitInput, 'pattern'> = { width: 12, length: 24, grout: 0.125 };
const unitOf = (i: TileUnitInput): TileUnit => {
  const u = tilePatternUnit(i);
  if (u === null) throw new Error('no unit');
  return u;
};

const area = (ring: readonly Point[]): number => {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a / 2);
};

// The distance between two convex polygons that do not overlap: the least distance from a corner of one to an edge
// of the other.
const segDist = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
const polyDist = (P: Point[], Q: Point[]): number => {
  let d = Infinity;
  for (const [A, B] of [
    [P, Q],
    [Q, P],
  ] as const)
    for (const p of A)
      for (let i = 0; i < B.length; i++) d = Math.min(d, segDist(p, B[i]!, B[(i + 1) % B.length]!));
  return d;
};

// Every tile of a 5 x 5 block of units, in the unit's frame.
function block(u: TileUnit): Point[][] {
  const out: Point[][] = [];
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++)
      for (const t of u.tiles) out.push(unitTileCorners(u, t, i * u.width, j * u.height));
  return out;
}

const centerOf = (p: Point[]) => ({
  x: p.reduce((s, q) => s + q.x, 0) / p.length,
  y: p.reduce((s, q) => s + q.y, 0) / p.length,
});

// For the tiles near the block's middle: no two overlap, none is nearer another than the grout, and every tile has
// neighbors exactly one grout width away.
function checkJoints(u: TileUnit, grout: number) {
  const tiles = block(u);
  const middle = tiles.filter((p) => {
    const c = centerOf(p);
    return Math.abs(c.x - u.width / 2) <= u.width && Math.abs(c.y - u.height / 2) <= u.height;
  });
  expect(middle.length).toBeGreaterThan(0);
  for (const p of middle) {
    let neighbors = 0;
    for (const q of tiles) {
      if (q === p) continue;
      // unitTileCorners answers counter-clockwise corners, as clipToConvex needs.
      const overlap = clipToConvex(p, q);
      expect(overlap.length < 3 ? 0 : area(overlap)).toBeLessThan(1e-6);
      const d = polyDist(p, q);
      expect(d).toBeGreaterThan(grout - 1e-9);
      if (Math.abs(d - grout) < 1e-9) neighbors += 1;
    }
    expect(neighbors).toBeGreaterThanOrEqual(4);
  }
}
describe('EZD-3128 tile pattern unit', () => {
  it('AC-EZD-3128-1 stack: 24 1/8" x 12 1/8" holding one tile', () => {
    const u = unitOf({ pattern: 'stack', ...TILE });
    expect(u.width).toBe(24.125);
    expect(u.height).toBe(12.125);
    expect(u.rotation).toBe(0);
    expect(u.tiles).toEqual([{ x: 12, y: 6, rotation: 0 }]);
  });

  it('AC-EZD-3128-1 offset: two rows (24 1/4" high), the second shifted 12 1/16"', () => {
    const u = unitOf({ pattern: 'offset', ...TILE });
    expect(u.width).toBe(24.125);
    expect(u.height).toBe(24.25);
    expect(u.tiles).toHaveLength(2);
    const [a, b] = u.tiles;
    expect(b!.x - a!.x).toBe(12.0625);
    expect(b!.y - a!.y).toBe(12.125);
    expect(a!.rotation).toBe(0);
    expect(b!.rotation).toBe(0);
    checkJoints(u, 0.125);
  });

  it('AC-EZD-3128-2 diagonal: the stack unit with every tile turned 45 degrees', () => {
    const stack = unitOf({ pattern: 'stack', ...TILE });
    const u = unitOf({ pattern: 'diagonal', ...TILE });
    expect(u.width).toBe(stack.width);
    expect(u.height).toBe(stack.height);
    expect(u.rotation).toBe(45);
    expect(u.tiles).toHaveLength(stack.tiles.length);
    for (const t of u.tiles) expect(t.rotation).toBe(45);
    expect(u.tiles.map(({ x, y }) => ({ x, y }))).toEqual(
      stack.tiles.map(({ x, y }) => ({ x, y })),
    );
    checkJoints(u, 0.125);
  });

  it('AC-EZD-3128-2 herringbone: tiles at right angles, no overlap, a grout joint between neighbors', () => {
    const u = unitOf({ pattern: 'herringbone', ...TILE });
    expect(u.width).toBeCloseTo(Math.SQRT2 * 12.125, 12);
    expect(u.height).toBeCloseTo(Math.SQRT2 * 24.125, 12);
    expect(u.rotation).toBe(0);
    expect(u.tiles).toHaveLength(2);
    const [a, b] = u.tiles.map((t) => t.rotation);
    expect(Math.abs(a! - b!)).toBe(90);
    for (const t of u.tiles) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThan(u.width);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThan(u.height);
    }
    // The unit's area is its two tiles each with its share of joint: 2 (L + g)(S + g).
    expect(u.width * u.height).toBeCloseTo(2 * 24.125 * 12.125, 9);
    checkJoints(u, 0.125);
  });

  it('AC-EZD-3128-3 a grout width of 0 gives tiles that touch with no gap', () => {
    for (const pattern of ['stack', 'offset', 'diagonal', 'herringbone'] as const) {
      const u = unitOf({ pattern, width: 12, length: 24, grout: 0 });
      checkJoints(u, 0);
    }
    const stack = unitOf({ pattern: 'stack', width: 12, length: 24, grout: 0 });
    expect([stack.width, stack.height]).toEqual([24, 12]);
    const offset = unitOf({ pattern: 'offset', width: 12, length: 24, grout: 0 });
    expect(offset.height).toBe(24);
    expect(offset.tiles[1]!.x - offset.tiles[0]!.x).toBe(12);
  });

  it('AC-EZD-3128-3 the same inputs always give the same unit', () => {
    for (const pattern of ['stack', 'offset', 'diagonal', 'herringbone'] as const) {
      const input = { pattern, width: 3, length: 36, grout: 0.0625 };
      expect(tilePatternUnit({ ...input })).toEqual(tilePatternUnit({ ...input }));
    }
  });

  it('a size of zero or less, or a negative grout, gives no unit', () => {
    expect(tilePatternUnit({ pattern: 'stack', width: 0, length: 24, grout: 0.125 })).toBeNull();
    expect(tilePatternUnit({ pattern: 'stack', width: 12, length: -1, grout: 0.125 })).toBeNull();
    expect(tilePatternUnit({ pattern: 'stack', width: 12, length: 24, grout: -0.125 })).toBeNull();
  });
});
