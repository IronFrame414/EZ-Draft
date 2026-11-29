// EZD-1919: the Sketch tool (EZD-223; S03 Sketch; S15d iPad input mode; Q-0392): freehand strokes that clean up on
// lift (`reduceSketch`), kept on this page's markup layer and sent in every frame. Under Pencil only
// (`ipadDrawing`) a touch never draws. No snapping: a sketch is freehand.
import type { Point } from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { sketchModule } from '../sketch-module';
import { initialSketchState, reduceSketch, type SketchState } from '../sketch-tool';
import type { DrawingCore } from './core';
import type { ToolDriver } from './driver';

export type SketchTool = { id: 'sketch'; state: SketchState };

// One pointer step of the stroke; a lift adds the cleaned (or held raw) shape to the page's strokes.
function onSketchPointer(c: DrawingCore, event: PlanPointerEvent, state: SketchState): void {
  const kind = event.kind;
  if (kind === 'click' || kind === 'dblclick') return;
  const step = reduceSketch(
    state,
    {
      kind,
      model: event.model,
      screen: event.screen,
      pointerType: event.pointerType,
      time: c.clock(),
    },
    c.ipadDrawing(),
  );
  if (step.state === state && step.done === null) return;
  c.tool = { id: 'sketch', state: step.state };
  const done = step.done;
  if (done !== null) {
    // A held stroke stays raw; otherwise it is cleaned once the clean-up code is there.
    const mod = sketchModule.peek();
    if (done.held) c.sketches = [...c.sketches, { kind: 'raw', points: [...done.points] }];
    else if (mod !== undefined) c.sketches = [...c.sketches, mod.cleanStroke(done.points)];
    else
      sketchModule.load().then(
        (m) => {
          if (c.disposed) return;
          c.sketches = [...c.sketches, m.cleanStroke(done.points)];
          c.emitFrame();
        },
        () => {
          if (c.disposed) return;
          c.sketches = [...c.sketches, { kind: 'raw', points: [...done.points] }];
          c.emitFrame();
        },
      );
  }
  c.emitFrame();
}

// The stroke being drawn, for every frame.
export const liveStroke = (c: DrawingCore): readonly Point[] | null =>
  c.tool !== null && c.tool.id === 'sketch' ? (c.tool.state.stroke?.points ?? null) : null;

export const sketchDriver: ToolDriver<SketchTool> = {
  init: () => initialSketchState(),
  activate: () => sketchModule.preload(),
  pointer: (c, t, event) => onSketchPointer(c, event, t.state),
  frame: () => null,
  // Esc drops the stroke being drawn, else ends the tool.
  escape(c, t) {
    if (t.state.stroke !== null) {
      c.tool = { id: 'sketch', state: initialSketchState() };
      c.emitFrame();
    } else c.selectTool(null);
  },
  floorSwitch(c, t) {
    if (t.state.stroke !== null) c.tool = { id: 'sketch', state: initialSketchState() };
  },
};
