// EZD-1919: the Duct run tool (EZD-743; AC-EZD-743-1, -2), drawn like the wall tool and stored as a `duct_run`.
import type { ModelObject } from '@ezdraft/geometry';
import type { ToolInput } from '../index';
import { ductRunChange } from '../model-changes';
import { initialDuctState, reduceDuct, type DuctHvac, type DuctToolState } from '../duct-tool';
import { newStatus, type DrawingCore, type SnapContext } from './core';
import type { ToolDriver } from './driver';
import { chainFrame, chainPointer } from './chain';

export type DuctTool = { id: 'duct'; state: DuctToolState };

// A duct run snaps from its last corner, as a wall chain does.
function ductContext(state: DuctToolState): SnapContext {
  const pts = state.points;
  const last = pts[pts.length - 1] ?? null;
  const prev = pts[pts.length - 2] ?? null;
  return {
    anchor: last,
    referenceDirection:
      last === null || prev === null ? null : { x: last.x - prev.x, y: last.y - prev.y },
  };
}

// A placed run is one edit.
function ductInput(c: DrawingCore, i: ToolInput): void {
  const t = c.tool;
  const level = c.level;
  if (t === null || t.id !== 'duct' || level === null) return;
  const hvacs: DuctHvac[] = c.mechanical.filter(
    (o): o is Extract<ModelObject, { type: 'hvac' }> => o.type === 'hvac',
  );
  const step = reduceDuct(t.state, i, { level, status: newStatus(c), hvacs });
  c.tool = { id: 'duct', state: step.state };
  if (step.place !== null)
    c.store.applyEdit([ductRunChange({ id: c.newId(), type: 'duct_run', data: step.place })]);
  if (step.message !== null) c.deps.onMessage(step.message);
  if (step.exit) c.selectTool(null);
}

export const ductDriver: ToolDriver<DuctTool> = {
  init: (c) => initialDuctState(c.ductSpec ?? undefined),
  pointer: (c, t, event) => chainPointer(c, event, ductContext(t.state), (i) => ductInput(c, i)),
  frame: (c, t) => chainFrame(c, t.state.points[t.state.points.length - 1] ?? null, false),
  typed(c, _t, values) {
    ductInput(c, { type: 'typed', values });
    c.emitFrame();
  },
  escape(c) {
    ductInput(c, { type: 'escape' });
    c.emitFrame();
  },
  enter(c) {
    ductInput(c, { type: 'enter' });
    c.emitFrame();
  },
  floorSwitch(c, t) {
    if (t.state.points.length > 0) ductInput(c, { type: 'escape' });
  },
};
