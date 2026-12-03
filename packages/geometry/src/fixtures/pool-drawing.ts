// EZD-659 (Q-0789; phase-57 EZD-659 "Plan symbol: the inside wall line and a second line 6 in. outside it (coping),
// with a light water hatch and the label POOL or SPA, in the drawing list on its status layer"; AC-EZD-659-1, -2;
// vault/build/assumptions/EZD-659.md): the plan drawing of one pool or spa, and its move. Pure.
import type { DrawingItem } from '../drawing/types';
import { hatchSegments } from '../drawing/hatch';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import { interiorPoint } from '../rooms/area';
import type { ModelObject, Point, PoolKind } from '../schema';

export type PoolObject = Extract<ModelObject, { type: 'pool' }>;

/** The coping line's distance outside the inside wall, in inches (phase-57 EZD-659). */
export const POOL_COPING_IN = 6;
/** The water hatch: level lines 12" apart (vault/build/assumptions/EZD-659.md). */
export const POOL_HATCH = { angleDeg: 0, spacingIn: 12 } as const;
/** The plan label (vault/build/assumptions/EZD-659.md Settled: plan text POOL, SPA). */
export const POOL_LABELS: Readonly<Record<PoolKind, string>> = { pool: 'POOL', spa: 'SPA' };

function signedArea(ring: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    twice += p.x * q.y - q.x * p.y;
  }
  return twice / 2;
}

/**
 * The ring `distance` inches outside `ring`, corner for corner (each corner mitred), whichever way the ring runs.
 */
export function offsetRingOutward(ring: readonly Point[], distance: number): Point[] {
  const n = ring.length;
  const ccw = signedArea(ring) > 0;
  const outward = (a: Point, b: Point): Point => {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    return ccw ? { x: uy, y: -ux } : { x: -uy, y: ux };
  };
  return ring.map((p, i) => {
    const n1 = outward(ring[(i - 1 + n) % n]!, p);
    const n2 = outward(p, ring[(i + 1) % n]!);
    const k = distance / (1 + n1.x * n2.x + n1.y * n2.y);
    return { x: p.x + (n1.x + n2.x) * k, y: p.y + (n1.y + n2.y) * k };
  });
}

/** The coping line of a pool or spa: its inside wall moved POOL_COPING_IN outward. */
export const poolCoping = (o: PoolObject): Point[] =>
  offsetRingOutward(o.data.geometry.boundary, POOL_COPING_IN);

/**
 * The plan items of one pool or spa, on its status layer: the inside wall ring and the coping ring (both in the
 * beyond weight), the water hatch inside the inside wall, and its label at the middle in the fixture letter font.
 */
export function poolItems(o: PoolObject, textPt: number): DrawingItem[] {
  const base = { layer: o.data.status, objectId: o.id } as const;
  const boundary = o.data.geometry.boundary.map((p) => ({ x: p.x, y: p.y }));
  const items: DrawingItem[] = [];
  const ring = (pts: readonly Point[]) => {
    for (let i = 0; i < pts.length; i++)
      items.push({
        ...base,
        kind: 'line',
        role: 'beyond',
        from: pts[i]!,
        to: pts[(i + 1) % pts.length]!,
      });
  };
  ring(boundary);
  ring(poolCoping(o));
  items.push({
    ...base,
    kind: 'hatch',
    role: 'beyond',
    boundary,
    segments: hatchSegments(boundary, POOL_HATCH.angleDeg, POOL_HATCH.spacingIn),
  });
  const text = POOL_LABELS[o.data.attributes.kind];
  items.push({
    ...base,
    kind: 'text',
    text,
    font: 'dm-mono-400',
    sizePt: textPt,
    widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], text, textPt),
    at: interiorPoint(boundary),
    rotationDeg: 0,
    align: 'center',
  });
  return items;
}

/** The pool or spa moved by `d`, every corner. */
export function movePool(o: PoolObject, d: Point): PoolObject {
  return {
    ...o,
    data: {
      ...o.data,
      geometry: { boundary: o.data.geometry.boundary.map((p) => ({ x: p.x + d.x, y: p.y + d.y })) },
    },
  };
}
