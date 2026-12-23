// EZD-1919: the Door and Window tools (EZD-211b): a preview on the wall under the pointer, placed on a click or a
// typed offset; Space flips the preview; the opening frame P211b draws.
import {
  DOOR_TARGET_PX,
  doorTargetAt,
  openingOffsets,
  swingSideOf,
  type DoorSwing,
  type ModelObject,
  type OpeningData,
  type OpeningKind,
  type OpeningObject,
  type WallObject,
} from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { idKey } from '../../shared/ids';
import {
  initialOpeningToolState,
  openingChange,
  reduceOpeningTool,
  type OpeningInput,
  type OpeningStep,
  type OpeningToolState,
} from '../index';
import {
  EMPTY_FRAME,
  findOpening,
  findWall,
  newStatus,
  otherSide,
  wallsIn,
  type DrawingCore,
} from './core';
import type { ToolDriver } from './driver';
import type { OpeningFrame } from './types';

// EZD-650: and the Garage door tool, whose reducer kind is garage_door.
export type OpeningTool =
  | { id: 'door'; state: OpeningToolState }
  | { id: 'window'; state: OpeningToolState }
  | { id: 'garage-door'; state: OpeningToolState }
  // EZD-3062: and the Cased opening tool, whose reducer kind is cased_opening.
  | { id: 'cased-opening'; state: OpeningToolState };

export const isOpeningTool = (t: DrawingCore['tool']): t is OpeningTool =>
  t !== null && (t.id === 'door' || t.id === 'window' || t.id === 'garage-door' || t.id === 'cased-opening');

/** The opening kind a tool places. */
export const openingKindOfTool = (id: OpeningTool['id']): OpeningKind =>
  id === 'garage-door' ? 'garage_door' : id === 'cased-opening' ? 'cased_opening' : id;

// The opening the tool owns, when it is still in the model.
const ownedOpening = (c: DrawingCore, t: OpeningTool): OpeningObject | null =>
  t.state.owned === null ? null : findOpening(c, t.state.owned.id);

export function chipSideOf(c: DrawingCore, data: OpeningData, host: WallObject): DoorSwing {
  if (data.attributes.kind === 'door') return otherSide(data.attributes.swing);
  return c.lastPoint === null ? 'right' : otherSide(swingSideOf(host, c.lastPoint));
}

function openingFrame(c: DrawingCore, t: OpeningTool): OpeningFrame | null {
  const owned = ownedOpening(c, t);
  const ownedHost = owned === null ? null : findWall(c, owned.data.geometry.hostWallId);
  if (owned !== null && ownedHost !== null) {
    return {
      data: owned.data,
      host: ownedHost,
      offsets: openingOffsets(owned, ownedHost, c.walls),
      owned: true,
      chipSide: chipSideOf(c, owned.data, ownedHost),
      dot: owned.data.attributes.kind === 'door',
      chips: true,
    };
  }
  const preview = t.state.preview;
  const previewHost = preview === null ? null : findWall(c, preview.geometry.hostWallId);
  if (preview !== null && previewHost !== null) {
    const wrapped: OpeningObject = { id: '', type: 'opening', data: preview };
    return {
      data: preview,
      host: previewHost,
      offsets: openingOffsets(wrapped, previewHost, c.walls),
      owned: false,
      chipSide: chipSideOf(c, preview, previewHost),
      dot: false,
      chips: true,
    };
  }
  return null;
}

// EZD-212c D9, D10: P211b's opening frame of one selected opening, its host and offsets read from `from`.
export function selectedOpeningFrame(
  c: DrawingCore,
  o: OpeningObject,
  from: readonly ModelObject[],
  dot: boolean,
): OpeningFrame | null {
  const fromWalls = wallsIn(from);
  const hostId = o.data.geometry.hostWallId;
  const host =
    hostId === null ? null : (fromWalls.find((w) => idKey(w.id) === idKey(hostId)) ?? null);
  if (host === null) return null;
  return {
    data: o.data,
    host,
    offsets: openingOffsets(o, host, fromWalls),
    owned: true,
    chipSide: chipSideOf(c, o.data, host),
    dot,
    chips: true,
  };
}

// D:openingWidth: the preview width, else the owned opening's width, else null.
export function openingWidthNow(c: DrawingCore): number | null {
  const t = c.tool;
  if (!isOpeningTool(t)) return null;
  if (t.state.preview !== null) return t.state.preview.attributes.width;
  return ownedOpening(c, t)?.data.attributes.width ?? null;
}

// D:Apply step.
function applyOpeningStep(c: DrawingCore, step: OpeningStep): void {
  if (step.save.length > 0) c.store.applyEdit(step.save.map(openingChange));
  if (step.select !== null) c.link?.select([step.select]);
  c.setUi({ openingWidth: openingWidthNow(c) });
  if (step.message !== null) c.deps.onMessage(step.message);
  if (step.exit) c.selectTool(null);
  c.emitFrame();
}

export function openingInput(c: DrawingCore, i: OpeningInput): OpeningStep | null {
  const t = c.tool;
  if (!isOpeningTool(t) || c.level === null) return null;
  const step = reduceOpeningTool(t.state, i, {
    newId: c.newId,
    walls: c.walls,
    openings: c.openings,
    highs: c.store.getState().numberHighs,
    pixelsPerInch: c.handle.getPixelsPerInch(),
    status: newStatus(c),
  });
  c.tool = { id: t.id, state: step.state };
  applyOpeningStep(c, step);
  return step;
}

function onOpeningPointer(c: DrawingCore, event: PlanPointerEvent): void {
  const kind = event.kind;
  if (kind === 'click' || kind === 'dblclick') return;
  c.lastPoint = event.model;
  const touch = event.pointerType === 'touch';
  openingInput(c, {
    type: 'pointer',
    kind,
    at: event.model,
    screen: event.screen,
    touch,
    wallId: c.handle.wallAt(event.screen),
  });
  const t = c.tool;
  if (touch) {
    c.setUi({ doorTarget: null });
  } else if (kind === 'move' && isOpeningTool(t)) {
    const owned = ownedOpening(c, t);
    const target =
      owned === null
        ? null
        : doorTargetAt(
            owned,
            findWall(c, owned.data.geometry.hostWallId),
            event.model,
            DOOR_TARGET_PX / c.handle.getPixelsPerInch(),
          );
    c.setUi({ doorTarget: target });
  }
}

// D:spaceTap with a door or window tool on: true when the tap saved or flipped.
export function openingSpace(c: DrawingCore, t: OpeningTool): boolean {
  const before = t.state.flipped;
  const step = openingInput(c, { type: 'space' });
  return step !== null && (step.save.length > 0 || step.state.flipped !== before);
}

// One driver for all four: the door, the window, the garage door and the cased opening (EZD-3062) differ only in their reducer's kind.
export const openingDriver = <T extends OpeningTool>(): ToolDriver<T> => ({
  followsModel: true,
  init: (_c, id) => initialOpeningToolState(openingKindOfTool(id)),
  pointer: (c, _t, event) => onOpeningPointer(c, event),
  frame: (c, t) => ({ ...EMPTY_FRAME, opening: openingFrame(c, t) }),
  typed(c, _t, values) {
    openingInput(c, { type: 'typed', values, screen: c.handle.getCursor() });
  },
  escape(c) {
    openingInput(c, { type: 'escape' });
  },
  floorSwitch(c) {
    openingInput(c, { type: 'escape' });
  },
});
