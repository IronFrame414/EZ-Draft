// EZD-3060 (2.5D build spec "Input and editing > Tools by view" Plan "Room line"; "Geometry and height rules > Rooms
// and areas": "a room boundary can be closed with a non-wall room line the user draws"; AC-EZD-3060-1 to -3): the Room
// line tool's steps, built like the two-click tools (dimension-tool.ts) and drawn with the wall tool's snaps and typed
// bar (duct-tool.ts). Pure: no React, no DOM, no model writes; the controller saves what a step places.
// - The first press starts the line; the second press ends it and the line is placed (EZD-3011 `room_line`).
// - A typed length (and angle, as the wall tool) ends the line that far from its start, toward the pointer.
// - Two points within the comparison tolerance place nothing (a line of no length closes nothing, room-line.ts); the
//   start stays.
// - Esc drops the started line, else ends the tool.
// - onWallLines: an end inside a wall's thickness (on its face, where the Wall tool's face snap puts it) is stored on
//   the wall's line, where the room outline joins it (EZD-3026 joins a room line to a wall at the wall's line).
import {
  COMPARISON_TOLERANCE_IN,
  resolveTurnDirection,
  wallFaceOffsets,
  type Point,
  type RoomLineData,
  type WallObject,
} from '@ezdraft/geometry';
import type { ToolInput } from './tool-defs';

export type RoomLineToolState = {
  readonly start: Point | null;
  readonly cursor: Point | null;
};

export type RoomLineStep = {
  state: RoomLineToolState;
  place: RoomLineData | null;
  exit: boolean;
};

export const initialRoomLineState = (): RoomLineToolState => ({ start: null, cursor: null });

const step = (state: RoomLineToolState, more: Partial<Omit<RoomLineStep, 'state'>> = {}) => ({
  state,
  place: null,
  exit: false,
  ...more,
});

const pt = (p: Point): Point => ({ x: p.x, y: p.y });

function endAt(state: RoomLineToolState, at: Point, level: string): RoomLineStep {
  const start = state.start;
  if (start === null) return step({ ...state, start: pt(at) });
  if (Math.hypot(at.x - start.x, at.y - start.y) <= COMPARISON_TOLERANCE_IN) return step(state);
  return step(
    { start: null, cursor: state.cursor },
    { place: { geometry: { start: pt(start), end: pt(at) }, level } },
  );
}

function typedEnd(
  state: RoomLineToolState,
  values: Readonly<Record<string, number | null>>,
  level: string,
): RoomLineStep {
  const start = state.start;
  if (start === null) return step(state);
  const length = values.length;
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= COMPARISON_TOLERANCE_IN)
    return step(state);
  const cursor = state.cursor ?? start;
  const dir = resolveTurnDirection({
    previous: null,
    toCursor: { x: cursor.x - start.x, y: cursor.y - start.y },
    turnDeg: values.angle ?? null,
  });
  if (dir === null) return step(state);
  return endAt(state, { x: start.x + dir.x * length, y: start.y + dir.y * length }, level);
}

export function reduceRoomLine(
  state: RoomLineToolState,
  input: ToolInput,
  level: string,
): RoomLineStep {
  switch (input.type) {
    case 'move':
      return step({ ...state, cursor: pt(input.at) });
    case 'press':
      return endAt(state, input.at, level);
    case 'typed':
      return typedEnd(state, input.values, level);
    case 'release':
    case 'double':
    case 'enter':
      return step(state);
    case 'escape':
      if (state.start === null) return step(state, { exit: true });
      return step({ start: null, cursor: state.cursor });
  }
}

// A point within a wall's thickness (between its faces, along its length), moved square onto the wall's line; null
// when it is on no wall of the level.
function ontoWallLine(at: Point, walls: readonly WallObject[], level: string): Point | null {
  const tol = COMPARISON_TOLERANCE_IN;
  for (const w of walls) {
    if (w.data.level.toLowerCase() !== level.toLowerCase()) continue;
    const { start, end } = w.data.geometry;
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length <= tol) continue;
    const d = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
    const along = (at.x - start.x) * d.x + (at.y - start.y) * d.y;
    const across = -(at.x - start.x) * d.y + (at.y - start.y) * d.x;
    const { oL, oR } = wallFaceOffsets(w);
    if (along < -tol || along > length + tol || across < oR - tol || across > oL + tol) continue;
    const s = Math.min(length, Math.max(0, along));
    return { x: start.x + d.x * s, y: start.y + d.y * s };
  }
  return null;
}

/** The line to store: each end on a wall's thickness moved onto that wall's line; the rest as drawn. */
export function onWallLines(data: RoomLineData, walls: readonly WallObject[]): RoomLineData {
  const { start, end } = data.geometry;
  const a = ontoWallLine(start, walls, data.level) ?? start;
  const b = ontoWallLine(end, walls, data.level) ?? end;
  if (Math.hypot(b.x - a.x, b.y - a.y) <= COMPARISON_TOLERANCE_IN) return data;
  return { ...data, geometry: { start: pt(a), end: pt(b) } };
}
