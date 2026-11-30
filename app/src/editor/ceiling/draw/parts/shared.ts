// EZD-1917: helpers two or more ceiling drawers share (moved from rcp-list.ts unchanged). Not a drawer: the registry
// script lists only the files directly in ceiling/draw/.
import type { DrawingLayer, ModelObject, Point } from '@ezdraft/geometry';
import { levelModelObjects } from '../../../inspector/inspector-edits';
import type { Objects } from '../../../model/patches';

/** The ridge line's dash pattern in model inches: long dash, gap, short dash, gap (board S05Ceiling). */
export const RIDGE_DASH_IN: readonly number[] = [12, 4, 2, 4];

/** Dash segments from `a` to `b` in RIDGE_DASH_IN's pattern; the last dash is cut at `b`. */
export function dashes(
  a: Point,
  b: Point,
  pattern: readonly number[] = RIDGE_DASH_IN,
): [Point, Point][] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) return [];
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const at = (d: number): Point => ({ x: a.x + ux * d, y: a.y + uy * d });
  const out: [Point, Point][] = [];
  let d = 0;
  for (let i = 0; d < length; i = (i + 1) % pattern.length) {
    const step = pattern[i]!;
    if (i % 2 === 0) out.push([at(d), at(Math.min(d + step, length))]);
    d += step;
  }
  return out;
}

export const STATUS_LAYER: Readonly<Record<string, DrawingLayer>> = {
  existing: 'existing',
  demo: 'demo',
  new: 'new',
};

/** EZD-511: half a tile, the ACT minimum border when the Defaults value is not set. */
export const HALF_TILE = 0.5;

/** EZD-510: zones draw in the accent, the legend chip's `--ez-cobalt` (CeilingParts.module.css .zone). */
export const ZONE_LAYER: DrawingLayer = 'new';

type RoomObj = Extract<ModelObject, { type: 'room' }>;
type GridObj = Extract<ModelObject, { type: 'act_grid' }>;

/** EZD-511: the grids on the shown rooms, each with its room. */
export function gridsOn(
  objects: Objects,
  level: string,
  rooms: ReadonlySet<string> | null,
): { grid: GridObj; room: RoomObj }[] {
  let hasGrids = false;
  for (const [, v] of objects) if (v.type === 'act_grid') hasGrids = true;
  if (!hasGrids) return [];
  const all = levelModelObjects(objects, level);
  const roomById = new Map<string, RoomObj>();
  for (const o of all) if (o.type === 'room') roomById.set(o.id.toLowerCase(), o);
  const out: { grid: GridObj; room: RoomObj }[] = [];
  for (const o of all) {
    if (o.type !== 'act_grid') continue;
    const key = o.data.geometry.roomId.toLowerCase();
    const room = roomById.get(key);
    if (room !== undefined && (rooms === null || rooms.has(key))) out.push({ grid: o, room });
  }
  return out;
}
