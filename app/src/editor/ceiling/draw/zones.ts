// EZD-510 (S05 Controls "Switching zones ... Draws switching zones and dimmers on the RCP (dashed accent lines)"; board
// S05Ceiling zone outline "stroke-dasharray 4 3" in the accent; AC-EZD-510-1, -2; vault/build/assumptions.md EZD-510):
// each switching zone on a shown room draws as a closed dashed outline in the accent (the legend chip's colour,
// whatever the zone's status); a dimmer zone adds the dimmer mark, an S with a subscript D, at its label point. A
// half-drawn zone draws as an open dashed line through its corners, after the stored zones. Moved from rcp-list.ts
// (EZD-1917).
import {
  DRAWING_FONTS,
  measureTextPt,
  type DrawingItem,
  type Point,
  type SwitchZoneData,
} from '@ezdraft/geometry';
import { levelModelObjects } from '../../inspector/inspector-edits';
import type { Objects } from '../../model/patches';
import { PLAN_DIMENSION_TEXT_PT } from '../../plan/batches';
import { PT_TO_MODEL_IN } from '../../plan/glyph-atlas';
import { dashes, ZONE_LAYER } from './parts/shared';
import type { CeilingDrawer } from './types';

/** EZD-510: the zone outline's dash pattern in model inches: dash, gap (board S05Ceiling "4 3"). */
export const ZONE_DASH_IN: readonly number[] = [4, 3];
/** EZD-510: the dimmer mark's letters: S at the plan's text size, the subscript D smaller (the standard symbol). */
export const DIMMER_MARK_PT = PLAN_DIMENSION_TEXT_PT;
export const DIMMER_SUB_PT = 7;
/** EZD-510: the id the half-drawn zone's lines carry; no stored object has it. */
export const ZONE_DRAFT_ID = 'switch-zone-draft';

/** The area centroid of a closed outline, or the corners' mean when it has no area. */
export function zoneLabelPoint(boundary: readonly Point[]): Point {
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  boundary.forEach((p, i) => {
    const q = boundary[(i + 1) % boundary.length]!;
    const cross = p.x * q.y - q.x * p.y;
    a2 += cross;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  });
  if (Math.abs(a2) < 1e-9) {
    const n = boundary.length || 1;
    return {
      x: boundary.reduce((t, p) => t + p.x, 0) / n,
      y: boundary.reduce((t, p) => t + p.y, 0) / n,
    };
  }
  return { x: cx / (3 * a2), y: cy / (3 * a2) };
}

function dashedPath(points: readonly Point[], closed: boolean, objectId: string): DrawingItem[] {
  const items: DrawingItem[] = [];
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++)
    for (const [from, to] of dashes(points[i]!, points[(i + 1) % points.length]!, ZONE_DASH_IN))
      items.push({ kind: 'line', role: 'hidden', layer: ZONE_LAYER, objectId, from, to });
  return items;
}

function letter(text: string, sizePt: number, at: Point, objectId: string): DrawingItem {
  return {
    kind: 'text',
    layer: ZONE_LAYER,
    objectId,
    text,
    font: 'dm-mono-400',
    sizePt,
    widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], text, sizePt),
    at,
    rotationDeg: 0,
    align: 'center',
  };
}

/** The dimmer mark centred on `at`: S, then a smaller D to its right and below its middle (plan y is up). */
export function dimmerMark(at: Point, objectId: string): DrawingItem[] {
  const s = letter('S', DIMMER_MARK_PT, at, objectId);
  const d = letter('D', DIMMER_SUB_PT, at, objectId);
  if (s.kind !== 'text' || d.kind !== 'text') return [];
  const sW = s.widthPt * PT_TO_MODEL_IN;
  const dW = d.widthPt * PT_TO_MODEL_IN;
  const left = at.x - (sW + dW) / 2;
  s.at = { x: left + sW / 2, y: at.y };
  d.at = { x: left + sW + dW / 2, y: at.y - (DIMMER_MARK_PT * PT_TO_MODEL_IN) / 3 };
  return [s, d];
}

/** The switching zones of the shown rooms: each one's dashed outline, and the dimmer mark on a dimmer zone. */
export function zoneItems(
  objects: Objects,
  level: string,
  rooms: ReadonlySet<string>,
): DrawingItem[] {
  let hasZones = false;
  for (const [, v] of objects) if (v.type === 'switch_zone') hasZones = true;
  if (!hasZones) return [];
  const items: DrawingItem[] = [];
  for (const o of levelModelObjects(objects, level)) {
    if (o.type !== 'switch_zone' || !rooms.has(o.data.geometry.roomId.toLowerCase())) continue;
    const data: SwitchZoneData = o.data;
    items.push(...dashedPath(data.geometry.boundary, true, o.id));
    if (data.attributes.dimmer)
      items.push(...dimmerMark(zoneLabelPoint(data.geometry.boundary), o.id));
  }
  return items;
}

/** A half-drawn zone: an open dashed line through its corners. */
export function zoneDraftItems(points: readonly Point[]): DrawingItem[] {
  return points.length < 2 ? [] : dashedPath(points, false, ZONE_DRAFT_ID);
}

export const drawer: CeilingDrawer = {
  id: 'zones',
  order: 600,
  draw: ({ objects, level, rooms, zoneDraft }) => [
    ...zoneItems(objects, level, rooms),
    ...zoneDraftItems(zoneDraft),
  ],
};
