// EZD-743 (AC-EZD-743-1, -2; Q-0780; Q-0561; vault/build/assumptions/EZD-743.md Settled "Duct run data, drawing and
// wording"): the duct run tool, drawn like the wall tool. Pure: no React, no DOM.
// - A press starts the run; on a piece of equipment or a register (an hvac object) the point is its centre and the
//   run's start is tied to it.
// - Each further press adds a corner; a press on another hvac object ends the run at its centre, tied to it, and the
//   run is placed.
// - The run is a return run when the register at its end, else at its start, is a return register; otherwise a supply
//   run (vault/build/assumptions/EZD-743.md).
// - A typed length (and turn angle, as the wall tool) adds the next corner that far toward the pointer.
// - Enter or a double-click places the run as drawn (two points or more), with its end on nothing.
// - Esc drops the run being drawn, else ends the tool.
import {
  COMPARISON_TOLERANCE_IN,
  resolveTurnDirection,
  type DuctRunData,
  type DuctRunKind,
  type DuctSize,
  type HvacData,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { ToolInput } from './tool-defs';

export type DuctSpec = { readonly size: DuctSize };

export type DuctToolState = {
  readonly spec: DuctSpec;
  readonly points: readonly Point[];
  readonly startId: string | null;
  readonly cursor: Point | null;
};

export type DuctHvac = { id: string; data: HvacData };

export type DuctContext = {
  level: string;
  status: ObjectStatus;
  hvacs: readonly DuctHvac[];
};

export type DuctStep = {
  state: DuctToolState;
  place: DuctRunData | null;
  message: MessageKey | null;
  exit: boolean;
};

export const DEFAULT_DUCT_SPEC: DuctSpec = { size: { shape: 'round', diameter: 8 } };

export function initialDuctState(spec: DuctSpec = DEFAULT_DUCT_SPEC): DuctToolState {
  return { spec, points: [], startId: null, cursor: null };
}

const step = (state: DuctToolState, more: Partial<Omit<DuctStep, 'state'>> = {}): DuctStep => ({
  state,
  place: null,
  message: null,
  exit: false,
  ...more,
});

/** The hvac object whose outline holds `at`, the smallest first; null when none does. */
export function hvacAt(hvacs: readonly DuctHvac[], at: Point): DuctHvac | null {
  let best: DuctHvac | null = null;
  let bestArea = Infinity;
  for (const h of hvacs) {
    const { center, axis } = h.data.geometry;
    const { width, depth } = h.data.attributes;
    const dx = at.x - center.x;
    const dy = at.y - center.y;
    const u = dx * axis.x + dy * axis.y;
    const v = -dx * axis.y + dy * axis.x;
    const tol = COMPARISON_TOLERANCE_IN;
    if (Math.abs(u) > width / 2 + tol || Math.abs(v) > depth / 2 + tol) continue;
    if (width * depth < bestArea) {
      best = h;
      bestArea = width * depth;
    }
  }
  return best;
}

const same = (a: Point, b: Point) =>
  Math.abs(a.x - b.x) <= COMPARISON_TOLERANCE_IN && Math.abs(a.y - b.y) <= COMPARISON_TOLERANCE_IN;

function kindOf(state: DuctToolState, endId: string | null, ctx: DuctContext): DuctRunKind {
  const find = (id: string | null) =>
    id === null ? undefined : ctx.hvacs.find((h) => h.id.toLowerCase() === id.toLowerCase());
  const end = find(endId)?.data.attributes.kind;
  if (end === 'supply' || end === 'return') return end;
  return find(state.startId)?.data.attributes.kind === 'return' ? 'return' : 'supply';
}

function runData(
  state: DuctToolState,
  points: readonly Point[],
  endId: string | null,
  ctx: DuctContext,
): DuctRunData {
  return {
    geometry: { points: points.map((p) => ({ x: p.x, y: p.y })) },
    status: ctx.status,
    level: ctx.level,
    attributes: {
      kind: kindOf(state, endId, ctx),
      size: { ...state.spec.size },
      startId: state.startId,
      endId,
    },
  };
}

const restart = (state: DuctToolState): DuctToolState => ({
  ...initialDuctState(state.spec),
  cursor: state.cursor,
});

function pressAt(state: DuctToolState, at: Point, ctx: DuctContext, typed: boolean): DuctStep {
  const hit = typed ? null : hvacAt(ctx.hvacs, at);
  if (state.points.length === 0) {
    const p = hit === null ? at : hit.data.geometry.center;
    return step({ ...state, points: [{ x: p.x, y: p.y }], startId: hit?.id ?? null });
  }
  const last = state.points[state.points.length - 1]!;
  const ends =
    hit !== null &&
    (state.startId === null || hit.id.toLowerCase() !== state.startId.toLowerCase());
  const p = ends ? hit.data.geometry.center : at;
  if (same(p, last)) return step(state);
  const points = [...state.points, { x: p.x, y: p.y }];
  if (ends) return step(restart(state), { place: runData(state, points, hit.id, ctx) });
  return step({ ...state, points });
}

function typedAt(
  state: DuctToolState,
  values: Readonly<Record<string, number | null>>,
  ctx: DuctContext,
): DuctStep {
  if (state.points.length === 0) return step(state);
  const length = values.length;
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= COMPARISON_TOLERANCE_IN)
    return step(state);
  const last = state.points[state.points.length - 1]!;
  const prev = state.points.length > 1 ? state.points[state.points.length - 2]! : null;
  const cursor = state.cursor ?? last;
  const dir = resolveTurnDirection({
    previous: prev === null ? null : { x: last.x - prev.x, y: last.y - prev.y },
    toCursor: { x: cursor.x - last.x, y: cursor.y - last.y },
    turnDeg: values.angle ?? null,
  });
  if (dir === null) return step(state);
  return pressAt(state, { x: last.x + dir.x * length, y: last.y + dir.y * length }, ctx, true);
}

export function reduceDuct(state: DuctToolState, input: ToolInput, ctx: DuctContext): DuctStep {
  switch (input.type) {
    case 'move':
      return step({ ...state, cursor: { x: input.at.x, y: input.at.y } });
    case 'release':
      return step(state);
    case 'press':
      return pressAt(state, input.at, ctx, false);
    case 'typed':
      return typedAt(state, input.values, ctx);
    case 'double':
    case 'enter':
      if (state.points.length < 2) return step(restart(state));
      return step(restart(state), { place: runData(state, state.points, null, ctx) });
    case 'escape':
      if (state.points.length === 0) return step(state, { exit: true });
      return step(restart(state));
  }
}
