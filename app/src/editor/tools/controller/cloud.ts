// EZD-1919: the Revision cloud tool (EZD-232; Q-0200): a press, drag and lift (or two clicks) draws a rectangular
// cloud with its delta tag, stored as a manual `revision_cloud`; the new cloud is selected, as a new note is.
import type { PlanPointerEvent } from '../../plan/input';
import { revisionCloudChange } from '../model-changes';
import {
  initialCloudState,
  reduceCloud,
  type CloudInput,
  type CloudToolState,
} from '../revision-cloud-tool';
import { EMPTY_FRAME, type DrawingCore } from './core';
import type { ToolDriver } from './driver';

export type CloudTool = { id: 'revision-cloud'; state: CloudToolState };

function onCloudPointer(c: DrawingCore, event: PlanPointerEvent): void {
  if (c.tool === null || c.tool.id !== 'revision-cloud' || c.level === null) return;
  const kind = event.kind;
  const i: CloudInput | null =
    kind === 'down' || kind === 'up'
      ? { type: kind, at: event.model, screen: event.screen }
      : kind === 'move'
        ? { type: 'move', at: event.model }
        : kind === 'cancel'
          ? { type: 'cancel' }
          : null;
  if (i !== null) cloudInput(c, i);
}

function cloudInput(c: DrawingCore, i: CloudInput): void {
  const t = c.tool;
  if (t === null || t.id !== 'revision-cloud' || c.level === null) return;
  const step = reduceCloud(t.state, i, c.level);
  if (step.exit) {
    c.selectTool(null);
    return;
  }
  c.tool = { id: 'revision-cloud', state: step.state };
  if (step.place !== null) {
    const id = c.newId();
    c.store.applyEdit([revisionCloudChange({ id, type: 'revision_cloud', data: step.place })]);
    c.link?.select([id]);
  }
  c.emitFrame();
}

export const cloudDriver: ToolDriver<CloudTool> = {
  init: () => initialCloudState(),
  pointer: (c, _t, event) => onCloudPointer(c, event),
  // The cloud's rectangle from its first corner to the pointer.
  frame(_c, t) {
    const corner = t.state.corner;
    return {
      ...EMPTY_FRAME,
      rect: corner !== null,
      from: corner?.at ?? null,
      to: t.state.at,
      opening: null,
    };
  },
  // Esc drops a started cloud, else ends the tool.
  escape(c) {
    cloudInput(c, { type: 'escape' });
  },
  floorSwitch(c) {
    c.tool = { id: 'revision-cloud', state: initialCloudState() };
  },
};
