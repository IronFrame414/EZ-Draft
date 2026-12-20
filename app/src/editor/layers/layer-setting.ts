// EZD-218 (S03 Controls — left panel; S03 Decisions "The layer filter is a lock icon on each layer row"; 00g
// "Layer", "Eye", "Layer lock"; 03 Q-0664 "View default"; Q-0678 (a); AC-EZD-218-2, -3): the left panel's layers
// without React. A layer is a Phase row (Existing, Demo, New) or Rooms; overlay rows join when their object kinds
// ship (Q-0674 (b)). The Phase eyes are EZD-214's; this store adds the Rooms eye and every lock. Eyes and locks
// belong to the device session and reset on reload (a new store per editor open).
//
// Membership: an object is in the Phase layer of its status; a room is also in Rooms. It is drawn only when every
// layer it is in is shown, and can be selected only when none of its layers is locked.
// EZD-729 (AC-EZD-729-1; S03 "Layers tab sections: Phase, Overlays, Rooms"; vault/build/assumptions.md EZD-729): the
// Plumbing layer. A sink's derived supply and drain locations and every water or drain utility point are in it, as
// well as in their Phase layer; its eye starts on and resets on reload.
// EZD-731 (AC-EZD-731-1; phase-07 EZD-731 "on a Mechanical layer"; vault/build/assumptions.md EZD-731): the Mechanical
// layer. Every hvac object (air handler, condenser, supply and return registers, of any status) is in it, as well as
// in its Phase layer; its eye starts on and resets on reload.
// EZD-216 (S03 Controls — left panel "Overlay: Dimensions (eye) | Layers > Overlays | Show/hide dimensions"; board
// S03Plan Overlays "Dimensions"; Q-0674 (b); AC-EZD-216-6): the Dimensions layer. Every dimension (auto ones included)
// is in it, as well as in its Phase layer; its eye starts on and resets on reload, and its lock keeps dimensions from
// being picked. Notes are in their Phase layer only.
// EZD-902 (S03 "Overlay: Architect DXF (REF, eye)"; vault/build/assumptions/EZD-902.md Settled "S03 Overlay row"):
// the architect reference's overlay row. `reference` is whether the project has a drawn reference (the editor's
// reference part sets it); its eye starts on, belongs to the device session as the other overlay eyes and hides the
// reference drawing and its snaps. No model object is in it, and the reference has no lock (it is always read only).
// EZD-3073 (AC-EZD-3073-3 "can be hidden with the ... underlay eye"; vault/build/assumptions/EZD-3073.md): the plan
// underlay's overlay row. `underlay` is whether a scaled PDF or plan image is drawn under the plan (the editor's
// underlay part sets it); its eye starts on, belongs to the device session as the other overlay eyes and hides the
// underlay only. No model object is in it and it has no lock (the underlay is never picked).
import { PLUMBING_LOCATION_TYPE, type ObjectStatus } from '@ezdraft/geometry';
import type { PhaseEyes, PhaseFilter, PhaseView } from '../../lib/plan/phase-view';
import { viewShowsType } from '../plan/phase-filter';

export const LAYER_IDS = [
  'existing',
  'demo',
  'new',
  'rooms',
  'plumbing',
  'mechanical',
  'dimensions',
] as const;

export type LayerId = (typeof LAYER_IDS)[number];

export type LayerLocks = Readonly<Record<LayerId, boolean>>;

export type LayerState = Readonly<{
  roomsEye: boolean;
  plumbingEye: boolean;
  mechanicalEye: boolean;
  dimensionsEye: boolean;
  reference: boolean;
  referenceEye: boolean;
  underlay: boolean;
  underlayEye: boolean;
  locks: LayerLocks;
}>;

const isStatus = (s: unknown): s is ObjectStatus => s === 'existing' || s === 'demo' || s === 'new';

// EZD-662 (AC-EZD-662-3; Settled "Layer and wording": all kinds on the Plumbing layer, the gas regulator too): every
// valve, regulator and backflow device.
const inPlumbing = (type: string, kind: unknown) =>
  type === PLUMBING_LOCATION_TYPE ||
  type === 'valve' ||
  (type === 'utility_point' && (kind === 'water' || kind === 'drain'));

// `kind` is the object's attributes.kind, when it has one.
export function objectLayers(type: string, status: unknown, kind?: unknown): LayerId[] {
  const out: LayerId[] = [];
  if (isStatus(status)) out.push(status);
  if (type === 'room') out.push('rooms');
  if (inPlumbing(type, kind)) out.push('plumbing');
  // EZD-743: a duct run is in the Mechanical layer too.
  if (type === 'hvac' || type === 'duct_run') out.push('mechanical');
  // EZD-232: a revision cloud is drawn with the dimensions, so their eye and lock take it too.
  // EZD-811: so is a detail callout.
  if (type === 'dimension' || type === 'revision_cloud' || type === 'detail_callout')
    out.push('dimensions');
  return out;
}

export function objectVisible(
  eyes: PhaseEyes,
  roomsEye: boolean,
  type: string,
  status: unknown,
  kind?: unknown,
  plumbingEye = true,
  mechanicalEye = true,
  dimensionsEye = true,
): boolean {
  return objectLayers(type, status, kind).every((l) =>
    l === 'rooms'
      ? roomsEye
      : l === 'plumbing'
        ? plumbingEye
        : l === 'mechanical'
          ? mechanicalEye
          : l === 'dimensions'
            ? dimensionsEye
            : eyes[l],
  );
}

export function objectSelectable(
  locks: LayerLocks,
  type: string,
  status: unknown,
  kind?: unknown,
): boolean {
  return objectLayers(type, status, kind).every((l) => !locks[l]);
}

type Listenable = { subscribe(listener: () => void): () => void };

// EZD-220: `view`, when the phase gives it, applies the type rule of phase-filter.ts (pins in Existing only).
export type LayerPhase = Listenable & {
  get(): { eyes: PhaseEyes; view?: PhaseView };
  version(): number;
  setEye(status: ObjectStatus, on: boolean): void;
};

export type LayerSetting = PhaseFilter &
  Listenable & {
    get(): LayerState;
    eyes(): PhaseEyes;
    setEye(status: ObjectStatus, on: boolean): void;
    setRoomsEye(on: boolean): void;
    setPlumbingEye(on: boolean): void;
    setMechanicalEye(on: boolean): void;
    setDimensionsEye(on: boolean): void;
    setReference(present: boolean): void;
    setReferenceEye(on: boolean): void;
    setUnderlay(present: boolean): void;
    setUnderlayEye(on: boolean): void;
    setLock(layer: LayerId, on: boolean): void;
    // What selection reads: shown and not locked.
    readonly selectable: PhaseFilter & Listenable;
  };

const UNLOCKED: LayerLocks = Object.freeze({
  existing: false,
  demo: false,
  new: false,
  rooms: false,
  plumbing: false,
  mechanical: false,
  dimensions: false,
});

export function createLayerSetting(phase: LayerPhase): LayerSetting {
  let state: LayerState = Object.freeze({
    roomsEye: true,
    plumbingEye: true,
    mechanicalEye: true,
    dimensionsEye: true,
    reference: false,
    referenceEye: true,
    underlay: false,
    underlayEye: true,
    locks: UNLOCKED,
  });
  let own = 0;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) l();
  };
  const change = (next: LayerState) => {
    state = Object.freeze(next);
    own += 1;
    notify();
  };
  // Both counts only grow, so the sum changes with either.
  const version = () => phase.version() + own;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    const off = phase.subscribe(listener);
    return () => {
      listeners.delete(listener);
      off();
    };
  };
  const shownObject = (type: string, status: unknown, kind?: unknown) =>
    viewShowsType(phase.get().view, type) &&
    objectVisible(
      phase.get().eyes,
      state.roomsEye,
      type,
      status,
      kind,
      state.plumbingEye,
      state.mechanicalEye,
      state.dimensionsEye,
    );
  const shown = (status: unknown) => shownObject('', status);

  return {
    version,
    shown,
    shownObject,
    subscribe,
    get: () => state,
    eyes: () => phase.get().eyes,
    setEye: (status, on) => phase.setEye(status, on),
    setRoomsEye(on) {
      if (state.roomsEye === on) return;
      change({ ...state, roomsEye: on });
    },
    setPlumbingEye(on) {
      if (state.plumbingEye === on) return;
      change({ ...state, plumbingEye: on });
    },
    setMechanicalEye(on) {
      if (state.mechanicalEye === on) return;
      change({ ...state, mechanicalEye: on });
    },
    setDimensionsEye(on) {
      if (state.dimensionsEye === on) return;
      change({ ...state, dimensionsEye: on });
    },
    setReference(present) {
      if (state.reference === present) return;
      change({ ...state, reference: present });
    },
    setReferenceEye(on) {
      if (state.referenceEye === on) return;
      change({ ...state, referenceEye: on });
    },
    setUnderlay(present) {
      if (state.underlay === present) return;
      change({ ...state, underlay: present });
    },
    setUnderlayEye(on) {
      if (state.underlayEye === on) return;
      change({ ...state, underlayEye: on });
    },
    setLock(layer, on) {
      if (state.locks[layer] === undefined || state.locks[layer] === on) return;
      change({ ...state, locks: Object.freeze({ ...state.locks, [layer]: on }) });
    },
    selectable: {
      version,
      subscribe,
      shown: (status) => shown(status) && objectSelectable(state.locks, '', status),
      shownObject: (type, status, kind) =>
        shownObject(type, status, kind) && objectSelectable(state.locks, type, status, kind),
    },
  };
}
