// EZD-1919: the Measure tool (EZD-231; S06 Measure "Allowed in view only"; Q-0697): the distance between two
// snapped points; it never changes the model and runs without Edit model.
import type { PlanPointerEvent } from '../../plan/input';
import { snapMarker } from '../index';
import {
  initialMeasureState,
  measureText,
  reduceMeasure,
  type MeasureInput,
  type MeasureState,
} from '../measure-tool';
import { EMPTY_FRAME, NO_CONTEXT, freeSnap, type DrawingCore } from './core';
import type { ToolDriver } from './driver';

export type MeasureTool = { id: 'measure'; state: MeasureState };

// A snapped point; a touch measures on the lift (a tap), mouse and pen on the press.
function onMeasurePointer(c: DrawingCore, event: PlanPointerEvent): void {
  const result = freeSnap(c, event.model);
  c.lastSnap = result;
  const at = result.point;
  if (event.kind === 'move') measureInput(c, { type: 'move', at });
  else if (event.kind === (event.pointerType === 'touch' ? 'up' : 'down'))
    measureInput(c, { type: 'press', at });
}

function measureInput(c: DrawingCore, i: MeasureInput): void {
  const t = c.tool;
  if (t === null || t.id !== 'measure') return;
  const step = reduceMeasure(t.state, i);
  if (step.exit) {
    c.selectTool(null);
    return;
  }
  c.tool = { id: 'measure', state: step.state };
  c.emitFrame();
}

export const measureDriver: ToolDriver<MeasureTool> = {
  viewOnly: true,
  pointerWithoutEdit: true,
  init: () => initialMeasureState(),
  pointer: (c, _t, event) => onMeasurePointer(c, event),
  frame(c, t) {
    const { from, to } = t.state;
    return {
      ...EMPTY_FRAME,
      from,
      to,
      marker: c.lastSnap === null ? null : snapMarker(c.lastSnap, NO_CONTEXT),
      opening: null,
      measure: from !== null && to !== null ? measureText(from, to) : undefined,
    };
  },
  escape(c) {
    measureInput(c, { type: 'escape' });
  },
};
