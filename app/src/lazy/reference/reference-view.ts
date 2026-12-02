// EZD-904 (S11 Controls, left panel; S11 Permissions "Show/hide and recolor layers, opacity: View projects (view state
// only)"; S11 Decisions 7; AC-EZD-904-1, -2; vault/build/assumptions/EZD-904.md Settled "View state", "Layer list",
// "Options and opacity", "Default colour and recolor"): the reference mode's view state, without React. It belongs
// to the device session, as EZD-218's LayerSetting: a new store per editor open, nothing is ever written to the
// reference row or its file. Each layer starts as the file has it (shown or not, its own colour, snap on); the
// reference at 60% opacity; the EZ model shown. A new list for the same reference (a layout switch, Retry) keeps what
// the user set on each layer by name; a new reference starts again from the file.
// EZD-903 (S11 Decisions 2; S11 "Aligned readout"; vault/build/assumptions/EZD-903.md Settled): the view also holds
// the reference's alignment and floor as the server has them (not view state: the Files tab saves them through the
// alignment route and then sets them here), and the alignment pick under way. A new reference starts not aligned.
import type { ReferenceAlignment } from './alignment';
import type { RecolorToken } from './reference-color';

export const REFERENCE_OPACITY_MIN = 10;
export const REFERENCE_OPACITY_MAX = 100;
export const REFERENCE_OPACITY_STEP = 5;
/** Board S11 "Reference 60%". */
export const REFERENCE_OPACITY_DEFAULT = 60;

export type ReferenceViewLayer = Readonly<{
  name: string;
  count: number;
  fileColor: string;
  visible: boolean;
  recolor: RecolorToken | null;
  snap: boolean;
  converted: boolean;
}>;

export type ReferenceViewState = Readonly<{
  referenceId: string | null;
  fileName: string | null;
  // EZD-921: the architect's revision letter (rev_label) and the received time of the file, for the Files tab.
  revLabel: string | null;
  receivedAt: string | null;
  layers: readonly ReferenceViewLayer[];
  // The layer whose action box shows.
  selected: string | null;
  // Percent, REFERENCE_OPACITY_MIN to MAX in steps of REFERENCE_OPACITY_STEP.
  opacity: number;
  modelEye: boolean;
  // EZD-903: the saved alignment (null: not aligned) and floor (null: any floor).
  alignment: ReferenceAlignment | null;
  floorId: string | null;
}>;

export type ReferenceFileLayer = {
  name: string;
  color: string;
  visible: boolean;
  count: number;
  converted?: boolean;
};

export type ReferenceView = {
  get(): ReferenceViewState;
  subscribe(listener: () => void): () => void;
  setFiles(
    referenceId: string,
    fileName: string | null,
    layers: readonly ReferenceFileLayer[],
    file?: { revLabel?: string | null; receivedAt?: string | null },
  ): void;
  setEye(name: string, on: boolean): void;
  // Shows this layer and hides every other DXF layer (not the model).
  isolate(name: string): void;
  showAll(): void;
  setColor(name: string, token: RecolorToken): void;
  resetColor(name: string): void;
  setSnap(name: string, on: boolean): void;
  setOpacity(percent: number): void;
  setModelEye(on: boolean): void;
  select(name: string | null): void;
  // EZD-903: the alignment and floor as saved.
  setAlignment(alignment: ReferenceAlignment | null, floorId: string | null): void;
};

/** The opacity a slider value stands for: clamped to 10..100 and on a 5 step. */
export function opacityStep(percent: number): number {
  const v = Math.round(percent / REFERENCE_OPACITY_STEP) * REFERENCE_OPACITY_STEP;
  return Math.min(REFERENCE_OPACITY_MAX, Math.max(REFERENCE_OPACITY_MIN, v));
}

/** "{total} · {shown} shown · {converted} converted" counts. */
export function layerCounts(s: ReferenceViewState): {
  total: number;
  shown: number;
  converted: number;
} {
  return {
    total: s.layers.length,
    shown: s.layers.filter((l) => l.visible).length,
    converted: s.layers.filter((l) => l.converted).length,
  };
}

export function createReferenceView(): ReferenceView {
  let state: ReferenceViewState = Object.freeze({
    referenceId: null,
    fileName: null,
    revLabel: null,
    receivedAt: null,
    layers: [],
    selected: null,
    opacity: REFERENCE_OPACITY_DEFAULT,
    modelEye: true,
    alignment: null,
    floorId: null,
  });
  const listeners = new Set<() => void>();
  const change = (next: Partial<ReferenceViewState>) => {
    state = Object.freeze({ ...state, ...next });
    for (const l of [...listeners]) l();
  };
  const mapLayers = (f: (l: ReferenceViewLayer) => ReferenceViewLayer) => {
    let changed = false;
    const layers = state.layers.map((l) => {
      const n = f(l);
      if (n !== l) changed = true;
      return n;
    });
    if (changed) change({ layers });
  };
  const edit = (name: string, patch: Partial<ReferenceViewLayer>) =>
    mapLayers((l) =>
      l.name !== name ||
      Object.entries(patch).every(([k, v]) => l[k as keyof ReferenceViewLayer] === v)
        ? l
        : Object.freeze({ ...l, ...patch }),
    );

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setFiles(referenceId, fileName, files, file) {
      const same = state.referenceId === referenceId;
      const before = new Map(same ? state.layers.map((l) => [l.name, l]) : []);
      const layers = files.map((f) => {
        const kept = before.get(f.name);
        return Object.freeze({
          name: f.name,
          count: f.count,
          fileColor: f.color,
          visible: kept ? kept.visible : f.visible,
          recolor: kept ? kept.recolor : null,
          snap: kept ? kept.snap : true,
          converted: f.converted === true,
        });
      });
      const selected =
        same && layers.some((l) => l.name === state.selected) ? state.selected : null;
      change({
        referenceId,
        fileName,
        revLabel: file?.revLabel ?? null,
        receivedAt: file?.receivedAt ?? null,
        layers,
        selected,
        ...(same ? {} : { alignment: null, floorId: null }),
      });
    },
    setEye: (name, on) => edit(name, { visible: on }),
    isolate: (name) =>
      mapLayers((l) =>
        l.visible === (l.name === name) ? l : Object.freeze({ ...l, visible: l.name === name }),
      ),
    showAll: () => mapLayers((l) => (l.visible ? l : Object.freeze({ ...l, visible: true }))),
    setColor: (name, token) => edit(name, { recolor: token }),
    resetColor: (name) => edit(name, { recolor: null }),
    setSnap: (name, on) => edit(name, { snap: on }),
    setOpacity(percent) {
      const opacity = opacityStep(percent);
      if (opacity !== state.opacity) change({ opacity });
    },
    setModelEye(on) {
      if (on !== state.modelEye) change({ modelEye: on });
    },
    select(name) {
      if (name !== state.selected) change({ selected: name });
    },
    setAlignment(alignment, floorId) {
      change({ alignment, floorId });
    },
  };
}
