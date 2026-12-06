// EZD-647 (Q-0789; phase-57 EZD-647 "Ramp (rectangle by drag, bottom edge first)"; AC-EZD-647-2; vault/build/
// assumptions/EZD-644.md Open "Ramp outline"; vault/build/assumptions/EZD-647.md Open "Ramp gesture"): the Fixtures
// tool's ramp gesture and the object it places. Pure: no React, no DOM.
//
// A press, a drag and the lift draw the bottom edge from the press to the lift (a press that does not move sets its
// first end, and the next click the other end). The next click sets how far up the ramp runs: the ramp goes up from
// the bottom edge toward that click, as deep as the click is from the edge's line. The ramp's width is the bottom
// edge's length and its run that depth; its rise starts at run / 12 (the 1:12 limit of R3-111).
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  rampCorners,
  type ObjectStatus,
  type Point,
  type RampData,
} from '@ezdraft/geometry';
import type { Change } from '../model/patches';

/** A press that moves less than this (screen px) before its lift is a click (the pool's gesture). */
export const RAMP_DRAG_PX = 6;
/** A bottom edge or run shorter than this (model inches) places nothing. */
export const RAMP_MIN_IN = 12;

export type RampToolState = {
  // The first end of the bottom edge, while it is drawn.
  start: { at: Point; screen: Point } | null;
  pressed: boolean;
  // The bottom edge, once drawn: the run is set next.
  bottom: [Point, Point] | null;
  at: Point | null;
};

export type RampInput =
  | { type: 'down'; at: Point; screen: Point }
  | { type: 'move'; at: Point }
  | { type: 'up'; at: Point; screen: Point }
  | { type: 'cancel' };

/** `place` holds the bottom edge and the point the run reaches toward. */
export type RampStep = {
  state: RampToolState;
  place: { bottom: [Point, Point]; toward: Point } | null;
};

export const initialRampState = (): RampToolState => ({
  start: null,
  pressed: false,
  bottom: null,
  at: null,
});

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function reduceRamp(s: RampToolState, i: RampInput): RampStep {
  const none = (state: RampToolState): RampStep => ({ state, place: null });
  if (i.type === 'cancel') return none(initialRampState());
  if (i.type === 'move') return none({ ...s, at: i.at });
  if (s.bottom !== null) {
    if (i.type === 'down') return none({ ...s, at: i.at });
    return { state: initialRampState(), place: { bottom: s.bottom, toward: i.at } };
  }
  if (i.type === 'down') {
    if (s.start === null)
      return none({ start: { at: i.at, screen: i.screen }, pressed: true, bottom: null, at: i.at });
    return none({ ...s, at: i.at });
  }
  const st = s.start;
  if (st === null) return none(s);
  if (s.pressed && dist(i.screen, st.screen) < RAMP_DRAG_PX)
    return none({ ...s, pressed: false, at: i.at });
  if (dist(st.at, i.at) < RAMP_MIN_IN) return none(initialRampState());
  return none({ start: null, pressed: false, bottom: [st.at, i.at], at: i.at });
}

/** The ramp's corners from its bottom edge and the point its run reaches toward; null when a side is too short. */
export function rampBoundary(bottom: [Point, Point], toward: Point): Point[] | null {
  const [a, b] = bottom;
  const width = dist(a, b);
  if (width < RAMP_MIN_IN) return null;
  const along = { x: (b.x - a.x) / width, y: (b.y - a.y) / width };
  const left = { x: -along.y, y: along.x };
  const side = (toward.x - a.x) * left.x + (toward.y - a.y) * left.y;
  const run = Math.abs(side);
  if (run < RAMP_MIN_IN) return null;
  const up = side > 0 ? left : { x: -left.x, y: -left.y };
  return rampCorners({ p: a, along, up }, width, run);
}

/** The change that places a ramp, or null when it is too small. */
export function placeRamp(
  bottom: [Point, Point],
  toward: Point,
  ctx: { level: string; newId: () => string; status: ObjectStatus },
): Change | null {
  const boundary = rampBoundary(bottom, toward);
  if (boundary === null) return null;
  const width = dist(boundary[0]!, boundary[1]!);
  const run = dist(boundary[0]!, boundary[3]!);
  const attributes: RampData['attributes'] = {
    width,
    rise: run / 12,
    run,
    servesEgressDoor: false,
    handrails: 'none',
    handrailHeight: null,
    topLanding: 36,
    bottomLanding: 36,
  };
  const id = ctx.newId();
  const parsed = parseStoredObject({
    id,
    type: 'ramp',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { geometry: { boundary }, status: ctx.status, level: ctx.level, attributes },
  });
  if (!parsed.ok) return null;
  return {
    id,
    value: {
      type: 'ramp',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data as unknown as Record<string, unknown>,
    },
  };
}
