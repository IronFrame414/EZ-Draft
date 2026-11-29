// EZD-1919: the Room rectangle tool (EZD-210b): four walls from two snapped corners or typed sizes.
import { initialRoomRectState, reduceRoomRect, type RoomRectState, type ToolInput } from '../index';
import { NO_CONTEXT, type DrawingCore } from './core';
import type { ToolDriver } from './driver';
import { chainFrame, chainPointer, finishStep, toolContext } from './chain';

export type RoomRectTool = { id: 'room-rect'; state: RoomRectState };

function roomRectInput(c: DrawingCore, i: ToolInput): void {
  const t = c.tool;
  if (t === null || t.id !== 'room-rect' || c.level === null) return;
  const step = reduceRoomRect(t.state, i, toolContext(c, c.level));
  c.tool = { id: 'room-rect', state: step.state };
  finishStep(c, step);
}

export const roomRectDriver: ToolDriver<RoomRectTool> = {
  init: () => initialRoomRectState(),
  pointer: (c, _t, event) => chainPointer(c, event, NO_CONTEXT, (i) => roomRectInput(c, i)),
  frame: (c, t) => chainFrame(c, t.state.corner, true),
  typed(c, _t, values) {
    roomRectInput(c, { type: 'typed', values });
    c.emitFrame();
  },
  escape(c) {
    roomRectInput(c, { type: 'escape' });
    c.emitFrame();
  },
  enter(c) {
    roomRectInput(c, { type: 'enter' });
    c.emitFrame();
  },
  floorSwitch(c, t) {
    if (t.state.corner !== null) roomRectInput(c, { type: 'escape' });
  },
};
