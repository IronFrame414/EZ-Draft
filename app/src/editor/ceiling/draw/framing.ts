// EZD-514 (S05 Controls "Framing known ... Enter locations: draw joist or beam lines with direction and spacing"): each
// shown room's framing lines, dashed on the rooms layer under the room's id (a click on one selects the ceiling). A
// line with a spacing draws once at each repeat that crosses the room, the same length as drawn. Drawn under the
// ceiling items. Moved from rcp-list.ts (EZD-1917).
import { roomFraming, type DrawingItem, type FramingLine, type Point } from '@ezdraft/geometry';
import { levelModelObjects } from '../../inspector/inspector-edits';
import type { Objects } from '../../model/patches';
import { dashes } from './parts/shared';
import type { CeilingDrawer } from './types';

export const FRAMING_DASH_IN: readonly number[] = [6, 4];

/** The offsets across `line`, in inches from the drawn line, at which a member of it crosses `ring`. */
export function framingRepeats(line: FramingLine, ring: readonly Point[]): number[] {
  if (line.spacing === null) return [0];
  const L = Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y);
  const nx = -(line.end.y - line.start.y) / L;
  const ny = (line.end.x - line.start.x) / L;
  const across = ring.map((p) => (p.x - line.start.x) * nx + (p.y - line.start.y) * ny);
  const lo = Math.ceil(Math.min(...across) / line.spacing);
  const hi = Math.floor(Math.max(...across) / line.spacing);
  const out: number[] = [];
  for (let k = lo; k <= hi; k++) out.push(k * line.spacing);
  return out;
}

function framingLineItems(
  line: FramingLine,
  ring: readonly Point[],
  objectId: string,
): DrawingItem[] {
  const L = Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y);
  const nx = -(line.end.y - line.start.y) / L;
  const ny = (line.end.x - line.start.x) / L;
  const items: DrawingItem[] = [];
  for (const d of framingRepeats(line, ring)) {
    const a = { x: line.start.x + nx * d, y: line.start.y + ny * d };
    const b = { x: line.end.x + nx * d, y: line.end.y + ny * d };
    for (const [from, to] of dashes(a, b, FRAMING_DASH_IN))
      items.push({ kind: 'line', role: 'hidden', layer: 'rooms', objectId, from, to });
  }
  return items;
}

/** The framing lines of the shown rooms. */
export function framingItems(
  objects: Objects,
  level: string,
  rooms: ReadonlySet<string>,
): DrawingItem[] {
  const items: DrawingItem[] = [];
  for (const o of levelModelObjects(objects, level)) {
    if (o.type !== 'room' || !rooms.has(o.id.toLowerCase())) continue;
    const ring = o.data.geometry.boundary;
    for (const line of roomFraming(o.data.attributes).lines)
      items.push(...framingLineItems(line, ring, o.id));
  }
  return items;
}

export const drawer: CeilingDrawer = {
  id: 'framing',
  order: 300,
  draw: ({ objects, level, rooms }) => framingItems(objects, level, rooms),
};
