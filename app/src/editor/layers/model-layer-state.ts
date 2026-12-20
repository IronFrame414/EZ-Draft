// EZD-3042 (ticket "read the state through one small store both panels can share"; spec additions
// 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers": "Working views (Plan, Elevation, 3D) can show all
// layers or any combination"): the session's eye and opacity of each of the ten model layers. Display only: never
// saved to the model. The 3D scene reads and writes its ten rows here; the Plan's panel (EZD-3036) is to take the
// same store, so a layer turned off in one is off in the other (vault/build/assumptions/EZD-3042.md Open "Shared
// layer state").
import { MODEL_LAYERS, type ModelLayer } from '@ezdraft/geometry/drawing';

export type ModelLayerRow = { readonly visible: boolean; readonly opacity: number };

export type ModelLayerState = {
  get(id: ModelLayer): ModelLayerRow;
  /** Changes a row; listeners hear of it only when something changed. */
  set(id: ModelLayer, patch: Partial<ModelLayerRow>): void;
  subscribe(listener: () => void): () => void;
};

const SHOWN: ModelLayerRow = { visible: true, opacity: 1 };

/** A new store, every layer shown at 100% unless `initial` says otherwise. */
export function createModelLayerState(
  initial: Partial<Record<ModelLayer, Partial<ModelLayerRow>>> = {},
): ModelLayerState {
  const rows = new Map<ModelLayer, ModelLayerRow>(
    MODEL_LAYERS.map((id) => [id, { ...SHOWN, ...initial[id] }]),
  );
  const listeners = new Set<() => void>();
  return {
    get: (id) => rows.get(id) ?? SHOWN,
    set(id, patch) {
      const now = rows.get(id);
      if (now === undefined) return;
      const next = { visible: patch.visible ?? now.visible, opacity: patch.opacity ?? now.opacity };
      if (next.visible === now.visible && next.opacity === now.opacity) return;
      rows.set(id, next);
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// One store per editor session, keyed by an object the session holds for its life (the editor's plan controller, as
// the 3D memory guard is): the 3D scene takes it on each open, so its rows last while the editor is open, and the
// Plan's panel (EZD-3036) asks for the same key. A new session's store starts with Demo off (spec "3D view").
const sessions = new WeakMap<object, ModelLayerState>();
export function modelLayersFor(session: object): ModelLayerState {
  let s = sessions.get(session);
  if (s === undefined) sessions.set(session, (s = createModelLayerState({ demo: { visible: false } })));
  return s;
}
