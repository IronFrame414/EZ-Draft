// EZD-659 (Q-0789; phase-57 EZD-659 "Pool and Spa or hot tub, a rectangle by drag (its inside wall), stored as a
// polygon"; AC-EZD-659-1, -2; vault/build/assumptions/EZD-659.md): the Fixtures tool's pool and spa gesture and the
// object it places. Pure: no React, no DOM.
//
// A press, a drag and the lift give the inside wall from the press corner to the lift corner; a press that does not
// move (a click or a tap) sets the first corner, and the next click sets the other one (the revision cloud's gesture,
// EZD-232). The pool takes the View's status and the open floor's level. It starts Indoor when the middle of its
// rectangle is inside a room of that floor, not a self-contained listed unit, with its Code values not set.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  pointInRing,
  type ModelObject,
  type ObjectStatus,
  type Point,
  type PoolKind,
} from '@ezdraft/geometry';
import type { Change } from '../model/patches';
import { idKey } from '../shared/ids';

/** A press that moves less than this (screen px) before its lift is a click: it sets the first corner only. */
export const POOL_DRAG_PX = 6;
/** A side shorter than this (model inches) places nothing (vault/build/assumptions/EZD-659.md). */
export const POOL_MIN_IN = 12;

export type PoolToolState = {
  corner: { at: Point; screen: Point } | null;
  pressed: boolean;
  at: Point | null;
};

export type PoolInput =
  | { type: 'down'; at: Point; screen: Point }
  | { type: 'move'; at: Point }
  | { type: 'up'; at: Point; screen: Point }
  | { type: 'cancel' }
  | { type: 'escape' };

/** `place` holds the two corners of the rectangle to place; `exit` asks the tool to end. */
export type PoolStep = { state: PoolToolState; place: [Point, Point] | null; exit: boolean };

export const initialPoolState = (): PoolToolState => ({ corner: null, pressed: false, at: null });

export function reducePool(s: PoolToolState, i: PoolInput): PoolStep {
  const none = (state: PoolToolState): PoolStep => ({ state, place: null, exit: false });
  if (i.type === 'escape')
    return s.corner !== null ? none(initialPoolState()) : { state: s, place: null, exit: true };
  if (i.type === 'cancel') return none(initialPoolState());
  if (i.type === 'move') return none({ ...s, at: i.at });
  if (i.type === 'down') {
    if (s.corner === null)
      return none({ corner: { at: i.at, screen: i.screen }, pressed: true, at: i.at });
    return none({ ...s, at: i.at });
  }
  const c = s.corner;
  if (c === null) return none(s);
  if (s.pressed) {
    const dragged = Math.hypot(i.screen.x - c.screen.x, i.screen.y - c.screen.y) >= POOL_DRAG_PX;
    if (!dragged) return none({ corner: c, pressed: false, at: i.at });
  }
  return { state: initialPoolState(), place: [c.at, i.at], exit: false };
}

/** The inside wall between two corners, counter-clockwise from the lowest x and y; null when a side is too short. */
export function poolBoundary(a: Point, b: Point): Point[] | null {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  if (maxX - minX < POOL_MIN_IN || maxY - minY < POOL_MIN_IN) return null;
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
}

/** Whether `p` is inside a room of the floor `level`. */
export function insideRoom(objects: readonly ModelObject[], level: string, p: Point): boolean {
  return objects.some(
    (o) =>
      o.type === 'room' &&
      idKey(o.data.level) === idKey(level) &&
      pointInRing(p, o.data.geometry.boundary),
  );
}

/** The change that places a pool or spa on the rectangle between two corners, or null when it is too small. */
export function placePool(
  kind: PoolKind,
  a: Point,
  b: Point,
  ctx: {
    level: string;
    objects: readonly ModelObject[];
    newId: () => string;
    status: ObjectStatus;
  },
): Change | null {
  const boundary = poolBoundary(a, b);
  if (boundary === null) return null;
  const middle = {
    x: (boundary[0]!.x + boundary[2]!.x) / 2,
    y: (boundary[0]!.y + boundary[2]!.y) / 2,
  };
  const id = ctx.newId();
  const data = {
    geometry: { boundary },
    status: ctx.status,
    level: ctx.level,
    attributes: {
      kind,
      indoor: insideRoom(ctx.objects, ctx.level, middle),
      selfContained: false,
      integralGfci: null,
      rimHeight: null,
    },
  };
  const parsed = parseStoredObject({
    id,
    type: 'pool',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!parsed.ok) return null;
  return {
    id,
    value: {
      type: 'pool',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data as unknown as Record<string, unknown>,
    },
  };
}
