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
// EZD-3036 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers": "Working views (Plan,
// Elevation, 3D) can show all layers or any combination"; AC-EZD-3036-1 to -4; vault/build/assumptions/EZD-3036.md):
// the ten model layers. Their eyes are the session's shared store (model-layer-state.ts, the one 3D reads), attached
// once the plan controller that keys it exists. An object whose model layer (geometry modelLayerOf) is hidden is not
// shown, so it is not drawn, hovered, picked or snapped to; the filter's callers pass the object's id for this. The
// old Plumbing and Dimensions overlay eyes are now the Plumbing and Dimensions layers' eyes: each hides both its model
// layer and what the old overlay held (plumbing locations, revision clouds, detail callouts), and the locks stay.
// EZD-3037a (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Working plan"; audit reversal 5
// "all phases shown together by color"; AC-EZD-3037a-2; vault/build/assumptions/EZD-3037a.md): the phase view no
// longer decides what is drawn, and the Phase eyes are gone. Existing and New are always shown; Demo is shown or
// hidden by the Demo model layer's eye alone. `eyes()` reports that, and `setEye('demo', on)` sets the Demo layer, so
// the callers that turn a hidden object's eye on (Show, a room row, a check jump) still reveal a demo object.
import {
  modelLayerOf,
  PLUMBING_LOCATION_TYPE,
  type ModelLayer,
  type ObjectStatus,
  type StoredObject,
} from '@ezdraft/geometry';
import type { PhaseEyes, PhaseFilter } from '../../lib/plan/phase-view';
import type { Objects } from '../model/patches';
import { createModelLayerState, type ModelLayerState } from './model-layer-state';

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
  // EZD-3060: a room line has no model layer (geometry modelLayerOf gives null), so it is drawn with the rooms it
  // bounds, under the Rooms eye and lock (vault/build/assumptions/EZD-3060.md).
  if (type === 'room' || type === 'room_line') out.push('rooms');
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

// EZD-3037a: the phase view's changes still reach the layer listeners (its version is in the layer version), but
// the view hides nothing.
export type LayerPhase = Listenable & { version(): number };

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
    /** EZD-3036: the session's ten model layer eyes, and the model whose objects they sort. */
    attachModelLayers(model: ModelLayerState, objects: () => Objects): void;
    modelLayers(): ModelLayerState;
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

// EZD-3036: the model layer of each object of one objects map, read once per object (a cabinet member's row is read
// from the runs, so only the runs are passed as its model, as the 3D scene does).
type LayerCache = { objects: Objects; runs: StoredObject[] | null; layers: Map<string, ModelLayer | null> };

const stored = (id: string, v: { type: string; schemaVersion: number; data: unknown }): StoredObject => ({
  id,
  type: v.type,
  schema_version: v.schemaVersion,
  data: v.data,
});

export function createLayerSetting(phase: LayerPhase): LayerSetting {
  let model: ModelLayerState = createModelLayerState();
  let readObjects: () => Objects = () => new Map();
  let cache: LayerCache | null = null;
  const layerOfId = (id: string): ModelLayer | null => {
    const objects = readObjects();
    if (cache === null || cache.objects !== objects) cache = { objects, runs: null, layers: new Map() };
    const known = cache.layers.get(id);
    if (known !== undefined) return known;
    const v = objects.get(id);
    if (v === undefined) return null;
    if (cache.runs === null) {
      cache.runs = [];
      for (const [rid, r] of objects) if (r.type === 'cabinet_run') cache.runs.push(stored(rid, r));
    }
    const layer = modelLayerOf(stored(id, v), cache.runs);
    cache.layers.set(id, layer);
    return layer;
  };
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
  // The old overlay eyes follow the model store's Plumbing and Dimensions rows; the snapshot is replaced only when one
  // of them changed, so React's store reads stay stable.
  const mirror = () => {
    const plumbingEye = model.get('plumbing').visible;
    const dimensionsEye = model.get('dimensions').visible;
    if (state.plumbingEye === plumbingEye && state.dimensionsEye === dimensionsEye) {
      own += 1;
      notify();
      return;
    }
    change({ ...state, plumbingEye, dimensionsEye });
  };
  let unsubscribeModel = model.subscribe(mirror);
  const modelShown = (id: string | undefined) => {
    if (id === undefined) return true;
    const layer = layerOfId(id);
    return layer === null || model.get(layer).visible;
  };
  // EZD-3037a: one frozen snapshot per Demo layer state, so React's store reads stay stable.
  const DEMO_ON: PhaseEyes = Object.freeze({ existing: true, demo: true, new: true });
  const DEMO_OFF: PhaseEyes = Object.freeze({ existing: true, demo: false, new: true });
  const phaseEyes = (): PhaseEyes => (model.get('demo').visible ? DEMO_ON : DEMO_OFF);
  const shownObject = (type: string, status: unknown, kind?: unknown, id?: string) =>
    objectVisible(
      phaseEyes(),
      state.roomsEye,
      type,
      status,
      kind,
      state.plumbingEye,
      state.mechanicalEye,
      state.dimensionsEye,
    ) &&
    modelShown(id);
  const shown = (status: unknown) => shownObject('', status);

  return {
    version,
    shown,
    shownObject,
    subscribe,
    get: () => state,
    eyes: phaseEyes,
    setEye(status, on) {
      if (status === 'demo') model.set('demo', { visible: on });
    },
    setRoomsEye(on) {
      if (state.roomsEye === on) return;
      change({ ...state, roomsEye: on });
    },
    setPlumbingEye(on) {
      model.set('plumbing', { visible: on });
    },
    setMechanicalEye(on) {
      if (state.mechanicalEye === on) return;
      change({ ...state, mechanicalEye: on });
    },
    setDimensionsEye(on) {
      model.set('dimensions', { visible: on });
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
    attachModelLayers(next, objects) {
      readObjects = objects;
      cache = null;
      if (next === model) return;
      unsubscribeModel();
      model = next;
      unsubscribeModel = model.subscribe(mirror);
      mirror();
    },
    modelLayers: () => model,
    selectable: {
      version,
      subscribe,
      shown: (status) => shown(status) && objectSelectable(state.locks, '', status),
      shownObject: (type, status, kind, id) =>
        shownObject(type, status, kind, id) && objectSelectable(state.locks, type, status, kind),
    },
  };
}

// EZD-3041 (ticket "Plumbing fixtures are placed with the existing Fixtures tool on the Plan; choosing it turns the
// Plumbing layer on"; AC-EZD-3041-3): each time the drawing's tool changes to Fixtures, the Plumbing layer's eye is
// turned on. Only the change does it, so the eye can be turned off again while the tool stays chosen. Returns the
// unsubscribe.
type ToolUi = { getUi(): { tool: string | null }; subscribe(listener: () => void): () => void };
export function plumbingOnWithFixturesTool(
  drawing: ToolUi,
  layers: Pick<LayerSetting, 'setPlumbingEye'>,
): () => void {
  let tool = drawing.getUi().tool;
  if (tool === 'fixtures') layers.setPlumbingEye(true);
  return drawing.subscribe(() => {
    const next = drawing.getUi().tool;
    if (next === tool) return;
    tool = next;
    if (next === 'fixtures') layers.setPlumbingEye(true);
  });
}
