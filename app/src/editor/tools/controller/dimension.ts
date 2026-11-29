// EZD-1919: the Dimension tool (EZD-216; Q-0682; AC-EZD-216-1, -2): linear and angular dimensions from snapped
// points; Tab flips Linear / Angular; a character typed while the line is placed opens the box for its override.
import {
  angularMeasure,
  dimensionLine,
  formatAngle,
  formatDimensionLength,
  linearMeasure,
  wallFaceLine,
  type DimensionData,
  type DimensionObject,
  type Point,
} from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { snapMarker } from '../index';
import {
  initialDimensionState,
  pendingDimension,
  reduceDimension,
  type DimensionContext,
  type DimensionInput,
  type DimensionMode,
  type DimensionToolState,
} from '../dimension-tool';
import { dimensionChange } from '../model-changes';
import { EMPTY_FRAME, NO_CONTEXT, findWall, freeSnap, newStatus, type DrawingCore } from './core';
import type { ToolDriver } from './driver';
import { openBox } from './text-box';
import type { DrawingFrame } from './types';

export type DimensionTool = { id: 'dimension'; state: DimensionToolState };

// A snapped point and the wall under the pointer; a touch presses on the lift (a tap), mouse and pen on the press,
// as Measure.
function onDimensionPointer(c: DrawingCore, event: PlanPointerEvent): void {
  if (c.textTarget !== null) return;
  const result = freeSnap(c, event.model);
  c.lastSnap = result;
  const at = result.point;
  if (event.kind === 'move') dimensionInput(c, { type: 'move', at });
  else if (event.kind === (event.pointerType === 'touch' ? 'up' : 'down'))
    dimensionInput(c, {
      type: 'press',
      at,
      raw: event.model,
      snapKind: result.kind,
      wallId: result.wallId ?? c.handle.wallAt(event.screen),
    });
  else c.emitFrame();
}

function dimensionContext(c: DrawingCore): DimensionContext | null {
  return c.level === null ? null : { level: c.level, walls: c.walls, status: newStatus(c) };
}

export function placeDimension(c: DrawingCore, data: DimensionData): void {
  const id = c.newId();
  c.store.applyEdit([dimensionChange({ id, type: 'dimension', data })]);
  c.link?.select([id]);
}

function dimensionInput(c: DrawingCore, i: DimensionInput): void {
  const ctx = dimensionContext(c);
  const t = c.tool;
  if (t === null || t.id !== 'dimension' || ctx === null) return;
  const step = reduceDimension(t.state, i, ctx);
  if (step.exit) {
    c.selectTool(null);
    return;
  }
  c.tool = { id: 'dimension', state: step.state };
  if (step.place !== null) placeDimension(c, step.place);
  if (c.ui.dimensionMode !== step.state.mode) c.setUi({ dimensionMode: step.state.mode });
  c.emitFrame();
}

export function setDimensionMode(c: DrawingCore, mode: DimensionMode): void {
  if (c.disposed || c.tool === null || c.tool.id !== 'dimension') return;
  dimensionInput(c, { type: 'mode', mode });
}

// The middle of a stored linear dimension's line, from its points or its wall face; null for an auto dimension
// (its box opens at the pointer).
export function dimensionTextAt(c: DrawingCore, o: DimensionObject): Point | null {
  const g = o.data.geometry;
  let from: Point | null = null;
  let to: Point | null = null;
  if (g.kind === 'points') {
    from = g.from;
    to = g.to;
  } else if (g.kind === 'wall_face') {
    const w = findWall(c, g.wallId);
    const face = w === null ? null : wallFaceLine(w, g.face);
    if (face !== null) {
      from = face.from;
      to = face.to;
    }
  }
  if (from === null || to === null) return null;
  const m = linearMeasure(from, to);
  if (m === null) return null;
  const line = dimensionLine(m, o.data.attributes.offset);
  return { x: (line.from.x + line.to.x) / 2, y: (line.from.y + line.to.y) / 2 };
}

// Where the box opens on the dimension being placed: the middle of its line, or the arc's point.
function pendingTextAt(st: DimensionToolState): Point {
  if (st.placing !== null) {
    const line = dimensionLine(st.placing.measure, st.placing.offset);
    return { x: (line.from.x + line.to.x) / 2, y: (line.from.y + line.to.y) / 2 };
  }
  return st.at ?? { x: 0, y: 0 };
}

// The dimension being drawn: its line and length, or the arc's corner to the pointer and the angle.
function dimensionFrame(c: DrawingCore, st: DimensionToolState): DrawingFrame {
  const marker = c.lastSnap === null ? null : snapMarker(c.lastSnap, NO_CONTEXT);
  const base = { ...EMPTY_FRAME, marker, opening: null };
  if (st.placing !== null) {
    const line = dimensionLine(st.placing.measure, st.placing.offset);
    return { ...base, ...line, measure: formatDimensionLength(st.placing.measure.length) };
  }
  if (st.from !== null && st.to !== null) {
    const m = linearMeasure(st.from, st.to);
    return {
      ...base,
      from: st.from,
      to: st.to,
      measure: m === null ? undefined : formatDimensionLength(m.length),
    };
  }
  if (st.walls.length === 2 && st.at !== null) {
    const a = findWall(c, st.walls[0]!);
    const b = findWall(c, st.walls[1]!);
    const m =
      a === null || b === null ? null : angularMeasure(a.data.geometry, b.data.geometry, st.at);
    if (m !== null) return { ...base, from: m.vertex, to: st.at, measure: formatAngle(m.degrees) };
  }
  return base;
}

export const dimensionDriver: ToolDriver<DimensionTool> = {
  init: () => initialDimensionState(),
  pointer: (c, _t, event) => onDimensionPointer(c, event),
  frame: (c, t) => dimensionFrame(c, t.state),
  key(c, t, e) {
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setDimensionMode(c, t.state.mode === 'linear' ? 'angular' : 'linear');
      return true;
    }
    const ctx = dimensionContext(c);
    const pending = ctx === null ? null : pendingDimension(t.state, ctx);
    const printable = [...e.key].length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (pending !== null && (printable || e.key === 'Enter')) {
      openBox(
        c,
        { kind: 'pending', data: pending },
        pendingTextAt(t.state),
        printable ? e.key : '',
        false,
      );
      return true;
    }
    if (e.key === 'Escape') {
      dimensionInput(c, { type: 'escape' });
      return true;
    }
    return false;
  },
  floorSwitch(c, t) {
    c.tool = { id: 'dimension', state: initialDimensionState(t.state.mode) };
  },
};
