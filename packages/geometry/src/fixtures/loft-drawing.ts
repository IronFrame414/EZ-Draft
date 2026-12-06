// EZD-647 (Q-0789; Q-0705 "standard drafting marks"; phase-57 EZD-647 "loft dashed outline (above) with LOFT and its
// area"; AC-EZD-647-3; vault/build/assumptions/EZD-647.md Settled "plan text LOFT", Open "Loft plan symbol"): the
// plan drawing of one loft and its move. Pure.
import type { DrawingItem } from '../drawing/types';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import { formatRoomLabel, interiorPoint, roomAreaSqFt } from '../rooms/area';
import type { ModelObject, Point } from '../schema';

export type LoftObject = Extract<ModelObject, { type: 'loft' }>;

/** The plan text (vault/build/assumptions/EZD-647.md Settled wording "plan text LOFT"). */
export const LOFT_TEXT = 'LOFT';

/** The loft's label: LOFT and its area in whole square feet, as a room label writes it (`LOFT · 60 SF`). */
export const loftLabel = (boundary: readonly Point[]): string =>
  formatRoomLabel(LOFT_TEXT, roomAreaSqFt(boundary));

/**
 * The plan items of one loft, on its status layer: each side of its outline dashed (the hidden role, as a thing above
 * the cut is drawn) and its label inside it in the fixture letter font.
 */
export function loftItems(o: LoftObject, textPt: number): DrawingItem[] {
  const boundary = o.data.geometry.boundary.map((p) => ({ x: p.x, y: p.y }));
  const items: DrawingItem[] = [];
  for (let i = 0; i < boundary.length; i++)
    items.push({
      layer: o.data.status,
      objectId: o.id,
      kind: 'line',
      role: 'hidden',
      from: boundary[i]!,
      to: boundary[(i + 1) % boundary.length]!,
    });
  const text = loftLabel(boundary);
  items.push({
    layer: o.data.status,
    objectId: o.id,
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

/** The loft moved by `d`, every corner. */
export function moveLoft(o: LoftObject, d: Point): LoftObject {
  return {
    ...o,
    data: {
      ...o.data,
      geometry: { boundary: o.data.geometry.boundary.map((p) => ({ x: p.x + d.x, y: p.y + d.y })) },
    },
  };
}
