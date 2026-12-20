// EZD-803 (S10 Controls Tool: Line "Draws lines with snap, typed length and angle", Tools: Polyline, Rectangle, Circle,
// Arc; Keyboard Esc "Cancel tool"; vault/build/assumptions/EZD-803.md Settled "Shape tools"): the detail canvas's five
// shape tools as one pure reducer, plus their snapping and typed fields.
// - Line: two clicks, or a click and a typed length (and angle).
// - Polyline: clicks (or typed length and angle from the last point); Enter or double-click ends; a click on the
//   first point closes.
// - Rectangle: two corners, or a corner and a typed width × height.
// - Circle: the centre, then a click on the rim or a typed radius.
// - Arc: start and end, then a click on the arc (three points) or a typed radius.
// Snaps are the plan's (EZD-206): endpoints, then midpoints of the detail's own shapes within 10 px, then 90/45°
// from the last point and the 1/2" increment; everything is stored to 1/16" (Q-0207). Pure; no React, no DOM.
import {
  DEFAULT_SNAP_SETTINGS,
  SNAP_CAPTURE_PX,
  arcThroughPoints,
  arcWithRadius,
  circleShape,
  createWallSnapIndex,
  lineShape,
  pointToGrain,
  polylineShape,
  rectangleShape,
  shapeSnapPoints,
  snap,
  typedLineEnd,
  typedRectangle,
  type DetailShape,
  type LineRole,
  type Point,
} from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { TypedLengthField, TypedTool, TypedValues } from '../typed-entry/typed-entry';
import { TURN_ANGLE_FIELD } from '../typed-entry/typed-entry';

export const SHAPE_TOOLS = ['line', 'polyline', 'rectangle', 'circle', 'arc'] as const;
export type ShapeTool = (typeof SHAPE_TOOLS)[number];
export const isShapeTool = (id: string | null): id is ShapeTool =>
  id !== null && (SHAPE_TOOLS as readonly string[]).includes(id);

export type DrawState = { readonly tool: ShapeTool; readonly points: readonly Point[] };
export const startDraw = (tool: ShapeTool): DrawState => ({ tool, points: [] });

export type DrawEvent =
  | { type: 'click'; at: Point; ppi: number }
  | { type: 'typed'; values: TypedValues; cursor: Point }
  | { type: 'finish' }
  | { type: 'cancel' };

/** The new shape's id, line role and layer. */
export type DrawContext = { newId: () => string; role: LineRole; layer: string };

export type DrawStep = {
  state: DrawState;
  shape: DetailShape | null;
  /** True when the event did something (a cancel with nothing started leaves the tool to the caller). */
  handled: boolean;
};

const length = (id: string, label: MessageKey): TypedLengthField => ({
  id,
  label,
  kind: 'length',
  lengthKind: 'positive',
  optional: false,
});

// S10 Tool: Line "typed length and angle"; Settled "Shape tools": W × H, radius. Labels: vault/build/assumptions/EZD-803.md.
export const DETAIL_TYPED_TOOLS: Readonly<Record<ShapeTool, TypedTool>> = {
  line: {
    id: 'detail-line',
    icon: 'straighten',
    fields: [length('length', 'office.typed.field.length'), TURN_ANGLE_FIELD],
  },
  polyline: {
    id: 'detail-polyline',
    icon: 'straighten',
    fields: [length('length', 'office.typed.field.length'), TURN_ANGLE_FIELD],
  },
  rectangle: {
    id: 'detail-rectangle',
    icon: 'rectangle',
    fields: [
      length('width', 'office.typed.field.width'),
      length('height', 'office.detail.field.height'),
    ],
  },
  circle: {
    id: 'detail-circle',
    icon: 'radio_button_checked',
    fields: [length('radius', 'office.detail.field.radius')],
  },
  arc: {
    id: 'detail-arc',
    icon: 'radio_button_checked',
    fields: [length('radius', 'office.detail.field.radius')],
  },
};

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const step = (state: DrawState, shape: DetailShape | null = null, handled = true): DrawStep => ({
  state,
  shape,
  handled,
});

export function reduceDraw(state: DrawState, event: DrawEvent, ctx: DrawContext): DrawStep {
  const drawn = () => ({ id: ctx.newId(), role: ctx.role, layer: ctx.layer });
  const fresh = startDraw(state.tool);
  const pts = state.points;
  switch (event.type) {
    case 'cancel':
      return pts.length === 0 ? step(state, null, false) : step(fresh);
    case 'finish': {
      if (state.tool !== 'polyline' || pts.length === 0) return step(state, null, false);
      return step(fresh, polylineShape(drawn(), pts, false));
    }
    case 'click': {
      const at = pointToGrain(event.at);
      const first = pts[0];
      switch (state.tool) {
        case 'line':
        case 'rectangle':
        case 'circle':
          if (first === undefined) return step({ ...state, points: [at] });
          if (same(first, at)) return step(state);
          if (state.tool === 'line') return step(fresh, lineShape(drawn(), first, at));
          if (state.tool === 'rectangle') return step(fresh, rectangleShape(drawn(), first, at));
          return step(
            fresh,
            circleShape(drawn(), first, Math.hypot(at.x - first.x, at.y - first.y)),
          );
        case 'arc':
          if (pts.length < 2) {
            const last = pts[pts.length - 1];
            return last !== undefined && same(last, at)
              ? step(state)
              : step({ ...state, points: [...pts, at] });
          }
          return step(fresh, arcThroughPoints(drawn(), pts[0]!, pts[1]!, at));
        case 'polyline': {
          // A click on the first point closes (within the snap capture, 10 px).
          if (
            first !== undefined &&
            pts.length >= 3 &&
            Math.hypot(at.x - first.x, at.y - first.y) * event.ppi <= SNAP_CAPTURE_PX
          )
            return step(fresh, polylineShape(drawn(), pts, true));
          const last = pts[pts.length - 1];
          if (last !== undefined && same(last, at)) return step(state);
          return step({ ...state, points: [...pts, at] });
        }
      }
      return step(state);
    }
    case 'typed': {
      const v = event.values;
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (first === undefined || last === undefined) return step(state, null, false);
      switch (state.tool) {
        case 'line': {
          const end = typedLineEnd(first, v.length ?? 0, v.angle ?? null, event.cursor);
          return step(fresh, lineShape(drawn(), first, end));
        }
        case 'polyline': {
          const end = typedLineEnd(last, v.length ?? 0, v.angle ?? null, event.cursor);
          return same(end, last) ? step(state) : step({ ...state, points: [...pts, end] });
        }
        case 'rectangle':
          return step(
            fresh,
            typedRectangle(drawn(), first, v.width ?? 0, v.height ?? 0, event.cursor),
          );
        case 'circle':
          return step(fresh, circleShape(drawn(), first, v.radius ?? 0));
        case 'arc':
          if (pts.length < 2) return step(state, null, false);
          // A radius too small for the chord draws nothing and keeps the two points.
          {
            const arc = arcWithRadius(drawn(), pts[0]!, pts[1]!, v.radius ?? 0, event.cursor);
            return arc === null ? step(state) : step(fresh, arc);
          }
      }
    }
  }
}

/** The shape the tool would make if the cursor were clicked now (the rubber band); null before the first point. */
export function previewShape(
  state: DrawState,
  cursor: Point,
  role: LineRole,
  layer: string,
): DetailShape | null {
  const step = reduceDraw(
    state.tool === 'polyline'
      ? { ...state, points: [...state.points, pointToGrain(cursor)] }
      : state,
    state.tool === 'polyline' ? { type: 'finish' } : { type: 'click', at: cursor, ppi: 0 },
    { newId: () => 'preview', role, layer },
  );
  return step.shape;
}

/**
 * The snapped point under the cursor (the plan's snap order): an endpoint, then a midpoint of the detail's shapes
 * within 10 px, then the square directions from `anchor` (EZD-3025: 0, 90, 180, 270 within 8°) and the 1/2"
 * increment; on the 1/16" grain.
 */
const DETAIL_SNAP_SETTINGS = Object.freeze({ ...DEFAULT_SNAP_SETTINGS, incrementIn: 0.5 });

export function snapDetail(
  shapes: readonly DetailShape[],
  cursor: Point,
  ppi: number,
  anchor: Point | null,
): Point {
  const r = SNAP_CAPTURE_PX / ppi;
  for (const pass of ['ends', 'mids'] as const) {
    let best: Point | null = null;
    let bestD = r;
    for (const s of shapes)
      for (const p of shapeSnapPoints(s)[pass]) {
        const d = Math.hypot(p.x - cursor.x, p.y - cursor.y);
        if (d <= bestD) {
          best = p;
          bestD = d;
        }
      }
    if (best !== null) return pointToGrain(best);
  }
  const result = snap(createWallSnapIndex([]), {
    cursor,
    pixelsPerInch: ppi,
    anchor,
    referenceDirection: null,
    // EZD-3025: the model's 1" grid is for plan drawing; a detail keeps its 1/2" increment.
    settings: DETAIL_SNAP_SETTINGS,
  });
  return pointToGrain(result.point);
}
