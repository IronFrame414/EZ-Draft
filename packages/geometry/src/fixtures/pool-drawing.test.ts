// EZD-659 (AC-EZD-659-1, -2; phase-57 EZD-659 "the inside wall line and a second line 6 in. outside it (coping), with
// a light water hatch and the label POOL or SPA, in the drawing list on its status layer"; hatch spacing:
// vault/build/assumptions/EZD-659.md). Expected values worked by hand:
// - an 84" x 60" spa with its inside wall at (0,0), (84,0), (84,60), (0,60) has its coping 6" outside each side:
//   (-6,-6), (90,-6), (90,66), (-6,66), the same whichever way the ring runs;
// - level hatch lines 12" apart inside it are at y 12, 24, 36 and 48 (not on the 0 and 60 edges), each 0 to 84;
// - its label SPA sits at the middle, (42, 30);
// - a 16' x 32' pool (192" x 384") at (300,-500) to (492,-116) has coping (294,-506) to (498,-110) and says POOL.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import type { ModelObject } from '../schema';
import { movePool, offsetRingOutward, poolItems, type PoolObject } from './pool-drawing';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const SPA = '00000000-0000-4000-8000-000000000659';
const POOL = '00000000-0000-4000-8000-000000000660';
const p = (x: number, y: number) => ({ x, y });

const pool = (
  id: string,
  kind: 'pool' | 'spa',
  boundary: { x: number; y: number }[],
  status: 'new' | 'existing',
) =>
  ({
    id,
    type: 'pool',
    data: {
      geometry: { boundary },
      status,
      level: F1,
      attributes: {
        kind,
        indoor: kind === 'spa',
        selfContained: false,
        integralGfci: null,
        rimHeight: null,
      },
    },
  }) as PoolObject;

const spa = pool(SPA, 'spa', [p(0, 0), p(84, 0), p(84, 60), p(0, 60)], 'new');
const outdoor = pool(
  POOL,
  'pool',
  [p(300, -500), p(492, -500), p(492, -116), p(300, -116)],
  'existing',
);

describe('EZD-659 pool and spa plan symbol', () => {
  it('the coping is 6" outside the inside wall, either winding', () => {
    expect(offsetRingOutward(spa.data.geometry.boundary, 6)).toEqual([
      p(-6, -6),
      p(90, -6),
      p(90, 66),
      p(-6, 66),
    ]);
    const reversed = [p(0, 60), p(84, 60), p(84, 0), p(0, 0)];
    expect(offsetRingOutward(reversed, 6)).toEqual([p(-6, 66), p(90, 66), p(90, -6), p(-6, -6)]);
  });

  it('a spa draws its inside wall, its coping, a water hatch and SPA on its status layer', () => {
    const items = poolItems(spa, 10);
    expect(items.every((i) => i.layer === 'new' && i.objectId === SPA)).toBe(true);
    const lines = items.filter((i) => i.kind === 'line').map((i) => [i.role, i.from, i.to]);
    expect(lines).toEqual([
      ['beyond', p(0, 0), p(84, 0)],
      ['beyond', p(84, 0), p(84, 60)],
      ['beyond', p(84, 60), p(0, 60)],
      ['beyond', p(0, 60), p(0, 0)],
      ['beyond', p(-6, -6), p(90, -6)],
      ['beyond', p(90, -6), p(90, 66)],
      ['beyond', p(90, 66), p(-6, 66)],
      ['beyond', p(-6, 66), p(-6, -6)],
    ]);
    const hatch = items.find((i) => i.kind === 'hatch');
    expect(hatch?.kind === 'hatch' ? hatch.segments : null).toEqual(
      [12, 24, 36, 48].map((y) => ({ from: p(0, y), to: p(84, y) })),
    );
    const text = items.find((i) => i.kind === 'text');
    expect(text?.kind === 'text' ? [text.text, text.at] : null).toEqual(['SPA', p(42, 30)]);
  });

  it('both are in the drawing list of their floor, the pool with POOL on the existing layer', () => {
    const objects: ModelObject[] = [
      { id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } },
      spa,
      outdoor,
    ];
    const list = buildDrawingList(
      { objects },
      { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
    );
    const of = (id: string) => list.items.filter((i) => i.objectId === id);
    expect(of(SPA).map((i) => i.kind)).toEqual([...Array(8).fill('line'), 'hatch', 'text']);
    const poolItemsDrawn = of(POOL);
    expect(poolItemsDrawn.every((i) => i.layer === 'existing')).toBe(true);
    const texts = poolItemsDrawn
      .filter((i) => i.kind === 'text')
      .map((i) => (i.kind === 'text' ? i.text : ''));
    expect(texts).toEqual(['POOL']);
    const coping = poolItemsDrawn
      .filter((i) => i.kind === 'line')
      .slice(4)
      .map((i) => (i.kind === 'line' ? i.from : null));
    expect(coping).toEqual([p(294, -506), p(498, -506), p(498, -110), p(294, -110)]);
  });

  it('a move shifts every corner and keeps the rest', () => {
    const moved = movePool(spa, p(24, -12));
    expect(moved.data.geometry.boundary).toEqual([p(24, -12), p(108, -12), p(108, 48), p(24, 48)]);
    expect(moved.data.attributes).toEqual(spa.data.attributes);
    expect(moved.data.status).toBe('new');
  });
});

describe('EZD-659 pool and spa in the symbol key', () => {
  it('a floor with a spa and a pool lists Pool then Spa or hot tub, once each', async () => {
    const { usedSymbols } = await import('../drawing/symbol-key');
    const rows = usedSymbols([spa, outdoor, movePool(spa, p(200, 0))], F1).map((s) => [
      s.id,
      s.label,
    ]);
    expect(rows).toEqual([
      ['pool.pool', 'Pool'],
      ['pool.spa', 'Spa or hot tub'],
    ]);
  });
});
