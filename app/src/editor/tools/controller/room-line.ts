// EZD-3060 (AC-EZD-3060-1 to -3): the Room line tool, drawn with the wall tool's snaps (chainPointer) and typed bar,
// stored as a `room_line` (EZD-3011) with the rooms it splits or closes in the same edit (one undo step). An end on a
// wall's face is stored on the wall's line (onWallLines), so the rooms are found with it whatever side the wall's
// thickness is on.
import type { ToolInput } from '../index';
import { roomLineChanges } from '../model-changes';
import {
  initialRoomLineState,
  onWallLines,
  reduceRoomLine,
  type RoomLineToolState,
} from '../room-line-tool';
import { newStatus, type DrawingCore, type SnapContext } from './core';
import type { ToolDriver } from './driver';
import { chainFrame, chainPointer } from './chain';

export type RoomLineTool = { id: 'room-line'; state: RoomLineToolState };

// The line snaps from its start, as a wall does from the chain's last point.
const roomLineContext = (state: RoomLineToolState): SnapContext => ({
  anchor: state.start,
  referenceDirection: null,
});

function roomLineInput(c: DrawingCore, i: ToolInput): void {
  const t = c.tool;
  const level = c.level;
  if (t === null || t.id !== 'room-line' || level === null) return;
  const step = reduceRoomLine(t.state, i, level);
  c.tool = { id: 'room-line', state: step.state };
  if (step.place !== null) {
    const id = c.newId();
    const data = onWallLines(step.place, c.walls);
    c.store.applyEdit(roomLineChanges(c.store.getState().objects, id, data, c.newId, newStatus(c)));
  }
  if (step.exit) c.selectTool(null);
}

export const roomLineDriver: ToolDriver<RoomLineTool> = {
  init: () => initialRoomLineState(),
  pointer: (c, t, event) =>
    chainPointer(c, event, roomLineContext(t.state), (i) => roomLineInput(c, i)),
  frame: (c, t) => chainFrame(c, t.state.start, false),
  typed(c, _t, values) {
    roomLineInput(c, { type: 'typed', values });
    c.emitFrame();
  },
  escape(c) {
    roomLineInput(c, { type: 'escape' });
    c.emitFrame();
  },
  enter(c) {
    roomLineInput(c, { type: 'enter' });
    c.emitFrame();
  },
  floorSwitch(c, t) {
    if (t.state.start !== null) roomLineInput(c, { type: 'escape' });
  },
};
