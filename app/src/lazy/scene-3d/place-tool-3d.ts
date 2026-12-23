// EZD-3071 (2.5D build spec "Input and editing > Tools by view", 3D "place on a face"; AC-EZD-3071-4;
// vault/build/assumptions/EZD-3071.md): the 3D place on a face tool's state for the session: on or off, and the
// device kind it places (a duplex receptacle until another is chosen). The rail's button turns it on and off
// (rail-3d.ts); it and the 3D Measure are never on together.
import type { DeviceKind } from '@ezdraft/geometry';
import { createListeners } from '../../editor/shared/value-store';

/** The rail tool's id. */
export const PLACE_ON_FACE_TOOL_ID = 'place-device-3d';
/**
 * Its key on the 3D tab (keyOfEvent text): E for electrical with Shift, as 04's added tools take Shift letters; no
 * command has Shift+E, which elsewhere falls back to plain E (assumptions EZD-3071).
 */
export const PLACE_ON_FACE_KEY = 'Shift+E';

export type PlaceTool3d = {
  on(): boolean;
  set(on: boolean): void;
  kind(): DeviceKind;
  setKind(kind: DeviceKind): void;
  subscribe(listener: () => void): () => void;
};

export function createPlaceTool3d(): PlaceTool3d {
  let on = false;
  let kind: DeviceKind = 'receptacle_duplex';
  const listeners = createListeners();
  return {
    on: () => on,
    set(next) {
      if (next === on) return;
      on = next;
      listeners.notify();
    },
    kind: () => kind,
    setKind(next) {
      if (next === kind) return;
      kind = next;
      listeners.notify();
    },
    subscribe: listeners.add,
  };
}
