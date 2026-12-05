// EZD-645 (Q-0789; phase-57 EZD-645 "A Stairs and rails section in the Fixtures panel with Stair: click the bottom
// nosing, click the direction of travel, placed with the View's status (EZD-214)"; AC-EZD-645-1; vault/build/
// assumptions/EZD-645.md): the Fixtures tool's stair gesture and the object it places. Pure: no React, no DOM.
//
// The first click sets the middle of the bottom nosing; the second sets the direction of travel going up, from the
// first point toward it. A second click on the first point (closer than STAIR_MIN_DIRECTION_IN) gives no direction
// and places nothing. The stair takes the View's status and the open floor's level, and starts with the values of
// STAIR_DEFAULTS (vault/build/assumptions/EZD-645.md Open "Starting values"), its Code values not set.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ObjectStatus,
  type Point,
  type StairData,
} from '@ezdraft/geometry';
import type { Change } from '../model/patches';

/** A direction click nearer than this to the bottom nosing (model inches) gives no direction. */
export const STAIR_MIN_DIRECTION_IN = 1;

/**
 * A new stair's values: the code limits it must meet (R3-096 width 36 in., R3-099 riser 7 3/4 in., R3-100 tread
 * 10 in., R3-097 headroom 6 ft 8 in., R3-103 landings 36 in. deep, R3-105 a handrail on one side), 14 risers.
 */
export const STAIR_DEFAULTS: StairData['attributes'] = {
  shape: 'straight',
  width: 36,
  riserCount: 14,
  riserHeight: 7.75,
  treadDepth: 10,
  solidRisers: true,
  handrails: 'one_side',
  headroom: 80,
  topLanding: 36,
  bottomLanding: 36,
  location: 'interior',
  nosingProjection: null,
  handrailHeight: null,
  handrailProfile: null,
  underStairEnclosed: null,
  existingHandrailSound: null,
};

export type StairToolState = { from: Point | null; at: Point | null };

export type StairInput =
  | { type: 'click'; at: Point }
  | { type: 'move'; at: Point }
  | { type: 'cancel' };

/** `place` holds the bottom nosing and the direction point of the stair to place. */
export type StairStep = { state: StairToolState; place: [Point, Point] | null };

export const initialStairState = (): StairToolState => ({ from: null, at: null });

export function reduceStair(s: StairToolState, i: StairInput): StairStep {
  const none = (state: StairToolState): StairStep => ({ state, place: null });
  if (i.type === 'cancel') return none(initialStairState());
  if (i.type === 'move') return none({ ...s, at: i.at });
  if (s.from === null) return none({ from: i.at, at: i.at });
  if (Math.hypot(i.at.x - s.from.x, i.at.y - s.from.y) < STAIR_MIN_DIRECTION_IN)
    return none({ ...s, at: i.at });
  return { state: initialStairState(), place: [s.from, i.at] };
}

/** The change that places a stair at `nosing` going up toward `toward`, or null when there is no direction. */
export function placeStair(
  nosing: Point,
  toward: Point,
  ctx: { level: string; newId: () => string; status: ObjectStatus },
): Change | null {
  const dx = toward.x - nosing.x;
  const dy = toward.y - nosing.y;
  const len = Math.hypot(dx, dy);
  if (len < STAIR_MIN_DIRECTION_IN) return null;
  const id = ctx.newId();
  const data = {
    geometry: { point: { x: nosing.x, y: nosing.y }, axis: { x: dx / len, y: dy / len } },
    status: ctx.status,
    level: ctx.level,
    attributes: { ...STAIR_DEFAULTS },
  };
  const parsed = parseStoredObject({
    id,
    type: 'stair',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!parsed.ok) return null;
  return {
    id,
    value: {
      type: 'stair',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data as unknown as Record<string, unknown>,
    },
  };
}
