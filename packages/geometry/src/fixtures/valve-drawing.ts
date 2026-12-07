// EZD-662 (Q-0789; Q-0705 "standard drafting marks"; phase-57 EZD-662 "Plan symbol: the drafting valve mark (two
// triangles tip to tip, 6 in.) with its tag"; AC-EZD-662-3; vault/build/assumptions/EZD-662.md Settled "Layer and
// wording" for the tags): a valve, regulator or backflow device draws the valve mark centred on its point, two
// triangles whose tips meet at the point, VALVE_MARK_IN long and VALVE_MARK_HEIGHT_IN tall, and its tag beside it on
// the right, 1" clear of the mark (UTILITY_TAG_GAP_IN), as a utility point's "240" tag. Every item is in the valve's status
// layer, 'beyond'. Sizes are model inches; the tag is UTILITY_TEXT_IN tall, turned into points with the drawing's
// annotation scale. Pure.
import type { AnnotationScale } from '../dimensions/items';
import type { DrawingItem } from '../drawing/types';
import type { ModelObject, ValveKind } from '../schema';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import { UTILITY_TAG_GAP_IN, UTILITY_TEXT_IN } from './utility-symbol';

export type ValveObject = Extract<ModelObject, { type: 'valve' }>;

// The mark's length, tip to tip of the two bases (the ticket's 6 in.), and its height (half its length, the usual
// drafting proportion; vault/build/assumptions/EZD-662.md). It picks by the utility point's 6" square
// (selection/shapes.ts utilityPointPickShape), which holds it.
export const VALVE_MARK_IN = 6;
export const VALVE_MARK_HEIGHT_IN = 3;
// The tag of each kind (Settled "Layer and wording"): its kind in capitals (RPZ, PVB, AVB, AAV) unless named here.
export const VALVE_TAGS: Readonly<Partial<Record<ValveKind, string>>> = {
  double_check: 'DC',
  mixing: 'TMV',
  gas_regulator: 'REG',
  backwater: 'BWV',
};
export const valveTag = (kind: ValveKind): string => VALVE_TAGS[kind] ?? kind.toUpperCase();

// The two triangles as four lines: the two diagonals, which cross at the tips on the point, and the two bases; the
// tag beside the mark on the right, placed as a utility point's "240" tag (utility-symbol.ts).
export function valveItems(o: ValveObject, annotation: AnnotationScale): DrawingItem[] {
  const c = o.data.geometry.point;
  const base = { layer: o.data.status, objectId: o.id } as const;
  const [l, r, t, b] = [c.x - VALVE_MARK_IN / 2, c.x + VALVE_MARK_IN / 2, c.y + VALVE_MARK_HEIGHT_IN / 2, c.y - VALVE_MARK_HEIGHT_IN / 2];
  const items: DrawingItem[] = [
    [l, t, r, b],
    [l, b, r, t],
    [l, t, l, b],
    [r, t, r, b],
  ].map(([x1, y1, x2, y2]) => ({ ...base, kind: 'line', role: 'beyond', from: { x: x1!, y: y1! }, to: { x: x2!, y: y2! } }));
  const text = valveTag(o.data.attributes.kind);
  const sizePt = UTILITY_TEXT_IN / annotation.modelInPerPt;
  const widthPt = measureTextPt(DRAWING_FONTS['dm-mono-400'], text, sizePt);
  items.push({
    ...base,
    kind: 'text',
    text,
    font: 'dm-mono-400',
    sizePt,
    widthPt,
    at: { x: c.x + VALVE_MARK_IN / 2 + UTILITY_TAG_GAP_IN + (widthPt * annotation.modelInPerPt) / 2, y: c.y },
    rotationDeg: 0,
    align: 'center',
  });
  return items;
}

/** EZD-662: the marks of the valves among `objects` (a floor's), as a drawing list's `extraItems` (build.ts). */
export function valvePlanItems(objects: readonly ModelObject[], annotation: AnnotationScale): DrawingItem[] {
  return objects.flatMap((o) => (o.type === 'valve' ? valveItems(o, annotation) : []));
}
