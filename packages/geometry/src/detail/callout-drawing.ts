// EZD-811 (S03 Detail callout; S10 Callout bubble "number, sheet"; vault/build/assumptions/EZD-811.md Settled "Plan bubble
// data": "same marker look as EZD-704's sheet Callout, on the annotation layer; '{n}' before placement and
// '{n} / {sheet}' after"): a plan detail callout as drawing items, on `dimensions` with the other notes. A bubble of
// CALLOUT_RADIUS_PAPER_IN with a line across it, the detail number above and, once the detail is placed on a sheet,
// that sheet below. A section draws its cut line from the first point to the second, with the bubble on the first
// point and a view arrow at the second. Text keeps its paper size at any scale. Pure.
// The plan and the plan sheets add these through buildDrawingList's `options.extraItems` (detailCalloutPlanItems), so
// this code stays out of the editor's first download (11 rule 7; CLAUDE.md rule 11).
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import type { DrawingItem } from '../drawing/types';
import {
  NOTE_PAPER_SIZE,
  PAPER_SIZE_IN,
  type DetailCalloutData,
  type ModelObject,
  type Point,
} from '../schema';
import type { AnnotationScale } from '../dimensions/items';

export type DetailCalloutObject = { id: string; type: 'detail_callout'; data: DetailCalloutData };

/** The bubble's radius, paper inches (EZD-704's sheet callout, sheet-annotations.ts CALLOUT_RADIUS_IN). */
export const CALLOUT_RADIUS_PAPER_IN = 0.25;

const FONT = 'dm-mono-400' as const;

/** What the bubble reads: the detail's number, and its sheet once placed (null before). */
export type CalloutLabel = { number: number; sheet: string | null } | null;

/** The bubble's text: "{n}" before placement, "{n} / {sheet}" after (Settled "Plan bubble data"). */
export function detailCalloutText(label: CalloutLabel): string {
  if (label === null) return '';
  return label.sheet === null ? String(label.number) : `${label.number} / ${label.sheet}`;
}

export function detailCalloutItems(
  o: DetailCalloutObject,
  label: CalloutLabel,
  scale: AnnotationScale,
): DrawingItem[] {
  const perPaper = scale.paperPtPerIn * scale.modelInPerPt;
  const r = CALLOUT_RADIUS_PAPER_IN * perPaper;
  const base = { layer: 'dimensions' as const, objectId: o.id, role: 'dimension' as const };
  const [at, end] = o.data.geometry.points as [Point, Point | undefined];
  const out: DrawingItem[] = [];
  if (end !== undefined) {
    const len = Math.hypot(end.x - at.x, end.y - at.y);
    if (len > r) {
      const u = { x: (end.x - at.x) / len, y: (end.y - at.y) / len };
      out.push({ kind: 'line', ...base, from: { x: at.x + u.x * r, y: at.y + u.y * r }, to: end });
      // The view arrow at the far end: a short head pointing along the cut.
      const head = r * 0.8;
      const back = { x: end.x - u.x * head, y: end.y - u.y * head };
      const side = { x: -u.y * head * 0.5, y: u.x * head * 0.5 };
      out.push({ kind: 'line', ...base, from: end, to: { x: back.x + side.x, y: back.y + side.y } });
      out.push({ kind: 'line', ...base, from: end, to: { x: back.x - side.x, y: back.y - side.y } });
    }
  }
  out.push({ kind: 'arc', ...base, center: at, radius: r, startAngle: 0, endAngle: 360 });
  out.push({ kind: 'line', ...base, from: { x: at.x - r, y: at.y }, to: { x: at.x + r, y: at.y } });
  if (label === null) return out;
  const sizePt = PAPER_SIZE_IN[NOTE_PAPER_SIZE] * scale.paperPtPerIn;
  const text = (t: string, y: number, pt: number): DrawingItem => ({
    kind: 'text',
    layer: 'dimensions',
    objectId: o.id,
    text: t,
    font: FONT,
    sizePt: pt,
    widthPt: measureTextPt(DRAWING_FONTS[FONT], t, pt),
    at: { x: at.x, y },
    rotationDeg: 0,
    align: 'center',
  });
  // Model inches are y up: the number sits in the upper half, the sheet in the lower.
  out.push(text(String(label.number), at.y + r / 2, sizePt));
  if (label.sheet !== null) out.push(text(label.sheet, at.y - r / 2, sizePt * 0.8));
  return out;
}

/** What a bubble reads from its detail's stored data (number, and the sheet once placed); null when it is no detail. */
export function calloutLabelOf(data: unknown): CalloutLabel {
  const d = data as { number?: unknown; placement?: { sheet?: unknown } | null } | null | undefined;
  if (d == null || typeof d.number !== 'number') return null;
  const sheet = d.placement?.sheet;
  return { number: d.number, sheet: typeof sheet === 'string' ? sheet : null };
}

/**
 * The detail callouts among a level's objects as drawing items, for buildDrawingList's `options.extraItems`.
 * `detailData` gives the stored data of a detail by id (details name no level, so they are not among the level's
 * objects).
 */
export function detailCalloutPlanItems(
  onFloor: readonly ModelObject[],
  detailData: (detailId: string) => unknown,
  scale: AnnotationScale,
): DrawingItem[] {
  return onFloor.flatMap((o) =>
    // EZD-2035: a section cut from an elevation is drawn on that elevation, not on the plan.
    o.type === 'detail_callout' && o.data.attributes.elevation === undefined
      ? detailCalloutItems(o, calloutLabelOf(detailData(o.data.attributes.detailId)), scale)
      : [],
  );
}

/** EZD-2035: whether a callout is a section cut from that face of that wall (an elevation's own callouts). */
export function isElevationCalloutOf(data: DetailCalloutData, face: { wallId: string; side: string }): boolean {
  const e = data.attributes.elevation;
  return e !== undefined && e.wallId.toLowerCase() === face.wallId.toLowerCase() && e.side === face.side;
}

/**
 * EZD-2035 (AC-EZD-2035-3 "The elevation keeps a section callout linked to the new detail, '{n}' before placement and
 * '{n} / {sheet}' after"): the section callouts cut from one wall face, drawn in an elevation whose x is
 * `x(s)` for a distance `s` along the wall (y stays the height above the floor), as the plan draws its callouts.
 */
export function detailCalloutElevationItems(
  objects: readonly ModelObject[],
  face: { wallId: string; side: string },
  x: (s: number) => number,
  detailData: (detailId: string) => unknown,
  scale: AnnotationScale,
): DrawingItem[] {
  return objects.flatMap((o) => {
    if (o.type !== 'detail_callout' || !isElevationCalloutOf(o.data, face)) return [];
    const shown: DetailCalloutObject = {
      id: o.id,
      type: 'detail_callout',
      data: { ...o.data, geometry: { points: o.data.geometry.points.map((p) => ({ x: x(p.x), y: p.y })) } },
    };
    return detailCalloutItems(shown, calloutLabelOf(detailData(o.data.attributes.detailId)), scale);
  });
}
