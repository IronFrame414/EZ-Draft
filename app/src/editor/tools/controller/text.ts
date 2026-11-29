// EZD-1919: the Text tool (EZD-216; Q-0683 (a)): a press and its release opens the in-place box for a new note, a
// drag past TEXT_DRAG_PX draws a leader; the box's text is committed here, as are edits of stored notes and
// dimensions opened by a double-click.
import type { PlanPointerEvent } from '../../plan/input';
import { idKey } from '../../shared/ids';
import { initialDimensionState } from '../dimension-tool';
import { dimensionChange, textChange } from '../model-changes';
import {
  initialTextState,
  newNoteData,
  noteText,
  overrideText,
  reduceText,
  withNoteText,
  withOverride,
  type TextInput,
  type TextToolState,
} from '../text-tool';
import { newStatus, type DrawingCore } from './core';
import { dimensionTextAt, placeDimension } from './dimension';
import type { ToolDriver } from './driver';
import { closeBox, openBox } from './text-box';

export type TextTool = { id: 'text'; state: TextToolState };

function onTextPointer(c: DrawingCore, event: PlanPointerEvent): void {
  const t = c.tool;
  if (t === null || t.id !== 'text' || c.textTarget !== null) return;
  const kind = event.kind;
  const i: TextInput | null =
    kind === 'down' || kind === 'up'
      ? { type: kind, at: event.model, screen: event.screen }
      : kind === 'cancel'
        ? { type: 'cancel' }
        : null;
  if (i === null) return;
  const step = reduceText(t.state, i);
  c.tool = { id: 'text', state: step.state };
  if (step.open !== null) openBox(c, { kind: 'note', box: step.open }, step.open.at, '', true);
}

const findAnnotation = (c: DrawingCore, id: string) =>
  c.annotations.find((a) => idKey(a.id) === idKey(id)) ?? null;

export function openTextEdit(c: DrawingCore, id: string, initial?: string): boolean {
  if (c.disposed || !c.enabled || c.level === null) return false;
  const o = findAnnotation(c, id);
  if (o === null) return false;
  if (o.type === 'text') {
    openBox(
      c,
      { kind: 'edit', id: o.id },
      o.data.geometry.position,
      initial ?? o.data.attributes.text,
      true,
    );
    return true;
  }
  // A dimension's box opens on its text: the middle of its line, or the arc's point.
  const g = o.data.geometry;
  const at = g.kind === 'walls' ? g.at : (dimensionTextAt(c, o) ?? c.lastPoint ?? { x: 0, y: 0 });
  openBox(c, { kind: 'edit', id: o.id }, at, initial ?? o.data.attributes.override ?? '', false);
  return true;
}

export function commitText(c: DrawingCore, value: string): boolean {
  const target = c.textTarget;
  if (c.disposed || target === null) return false;
  const level = c.level;
  if (!c.enabled || level === null) {
    closeBox(c);
    return false;
  }
  const isNote =
    target.kind === 'note' ||
    (target.kind === 'edit' && findAnnotation(c, target.id)?.type === 'text');
  const r = isNote ? noteText(value) : overrideText(value);
  if (!r.ok) {
    c.deps.onMessage(
      r.reason === 'unsupported' ? 'office.tools.text.unsupported' : 'office.tools.text.too_long',
    );
    return false;
  }
  closeBox(c);
  if (target.kind === 'note') {
    if (r.value === null) return true;
    const id = c.newId();
    c.store.applyEdit([
      textChange({
        id,
        type: 'text',
        data: newNoteData(target.box, r.value, { level, status: newStatus(c) }),
      }),
    ]);
    c.link?.select([id]);
    return true;
  }
  if (target.kind === 'pending') {
    placeDimension(c, withOverride(target.data, r.value));
    const t = c.tool;
    if (t !== null && t.id === 'dimension')
      c.tool = { id: 'dimension', state: initialDimensionState(t.state.mode) };
    c.emitFrame();
    return true;
  }
  const o = findAnnotation(c, target.id);
  if (o === null) return true;
  if (o.type === 'text') {
    // Q-0683 (a): emptying a note's text leaves it as it was.
    if (r.value !== null && r.value !== o.data.attributes.text)
      c.store.applyEdit([textChange({ ...o, data: withNoteText(o.data, r.value) })]);
  } else if (r.value !== o.data.attributes.override) {
    c.store.applyEdit([dimensionChange({ ...o, data: withOverride(o.data, r.value) })]);
  }
  return true;
}

export function cancelText(c: DrawingCore): void {
  if (c.disposed || c.textTarget === null) return;
  closeBox(c);
  c.emitFrame();
}

export const textDriver: ToolDriver<TextTool> = {
  init: () => initialTextState(),
  pointer: (c, _t, event) => onTextPointer(c, event),
  escape(c, t) {
    const step = reduceText(t.state, { type: 'escape' });
    if (step.exit) c.selectTool(null);
    else c.tool = { id: 'text', state: step.state };
  },
  floorSwitch(c) {
    c.tool = { id: 'text', state: initialTextState() };
  },
};
