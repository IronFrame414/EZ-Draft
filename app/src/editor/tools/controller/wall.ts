// EZD-1919: the Wall tool (EZD-210b): a chain of walls from snapped clicks or typed lengths.
import type { ToolInput } from '../index';
import {
  initialWallChainState,
  reduceWallChain,
  wallSnapContext,
  type WallChainState,
} from '../index';
import type { DrawingCore } from './core';
import type { ToolDriver } from './driver';
import { chainFrame, chainPointer, finishStep, toolContext } from './chain';

export type WallTool = { id: 'wall'; state: WallChainState };

function wallInput(c: DrawingCore, i: ToolInput): void {
  const t = c.tool;
  if (t === null || t.id !== 'wall' || c.level === null) return;
  const step = reduceWallChain(t.state, i, toolContext(c, c.level));
  c.tool = { id: 'wall', state: step.state };
  finishStep(c, step);
}

export const wallDriver: ToolDriver<WallTool> = {
  init: () => initialWallChainState(),
  pointer: (c, t, event) =>
    chainPointer(c, event, wallSnapContext(t.state), (i) => wallInput(c, i)),
  frame: (c, t) => chainFrame(c, wallSnapContext(t.state).anchor, false),
  typed(c, _t, values) {
    wallInput(c, { type: 'typed', values });
    c.emitFrame();
  },
  escape(c) {
    wallInput(c, { type: 'escape' });
    c.emitFrame();
  },
  enter(c) {
    wallInput(c, { type: 'enter' });
    c.emitFrame();
  },
  floorSwitch(c, t) {
    if (t.state.start !== null) wallInput(c, { type: 'escape' });
  },
};
