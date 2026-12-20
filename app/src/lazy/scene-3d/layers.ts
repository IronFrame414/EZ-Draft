// EZD-1005 (S07 Layout "Layers (visibility, opacity)"; Controls "Layer row visibility", "Layer opacity (e.g. Ceiling
// 50%)", "Scan mesh layer"; Decisions 5; Q-0500, Q-0775; vault/build/assumptions/EZD-1005.md Settled rows): the 3D
// view's layer rows, in the board's order, and which row each part of the model is drawn under. Display only: a
// row's eye and opacity last for the session and are never saved to the model.
// EZD-3042 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers", "3D view"; audit decision
// row 2; AC-EZD-3042-1 to -4; vault/build/assumptions/EZD-3042.md): the rows are the ten model layers, in the spec's
// order and with the Plan's names (geometry drawing MODEL_LAYERS), then Ceiling, Beams and Scan mesh, which the spec
// does not name and decision row 2 keeps. Each object is drawn under the layer modelLayerOf gives it on the Plan;
// an object the Layers table does not name keeps a row by its kind (FALLBACK_OF_KIND).
import { MODEL_LAYERS, type ModelLayer } from '@ezdraft/geometry/drawing';
import type { SolidKind } from '@ezdraft/geometry/scene3d';

/** The rows that are not model layers: the 3D view's own. */
export type ExtraLayerId = 'ceiling' | 'beams' | 'scan';
export type LayerId = ModelLayer | ExtraLayerId;

export const EXTRA_LAYER_IDS: readonly ExtraLayerId[] = ['ceiling', 'beams', 'scan'];

// The ten, then the extra rows; the Scan mesh row comes last and only when the project has a scan.
export const LAYER_IDS: readonly LayerId[] = [...MODEL_LAYERS, ...EXTRA_LAYER_IDS];

export function isModelLayer(id: LayerId): id is ModelLayer {
  return (MODEL_LAYERS as readonly string[]).includes(id);
}

// Settled "Opacity control": a click on the value steps 100 → 75 → 50 → 25% and round again.
export const OPACITY_STEPS: readonly number[] = [1, 0.75, 0.5, 0.25];

export function nextOpacity(opacity: number): number {
  const i = OPACITY_STEPS.indexOf(opacity);
  return OPACITY_STEPS[(i + 1) % OPACITY_STEPS.length]!;
}

export type LayerState = { readonly id: LayerId; readonly visible: boolean; readonly opacity: number };

// Demo is off (spec "3D view": demo items are hidden, 3D shows the proposed condition); Settled "Scan mesh row": the
// scan is off until turned on. Every row starts at 100%.
export function layerDefault(id: LayerId): LayerState {
  return { id, visible: id !== 'demo' && id !== 'scan', opacity: 1 };
}

// The row of a solid whose object modelLayerOf gives no layer (vault/build/assumptions/EZD-3042.md Open "Objects the
// Layers table does not name"): stairs, guards, ramps and lofts with Walls; skylights with the Ceiling; showers,
// pools and spas, fireplaces and fuel appliances (the old Fixtures + appliances row) with Plumbing. Cabinets, tops,
// fixtures, devices and openings normally have a model layer; these are their rows if one cannot be read.
export const FALLBACK_OF_KIND: Readonly<Record<SolidKind, LayerId>> = {
  cabinet: 'base_cabinets',
  top: 'base_cabinets',
  fixture: 'plumbing',
  shower: 'plumbing',
  device: 'electrical',
  stair: 'walls',
  guard: 'walls',
  ramp: 'walls',
  loft: 'walls',
  garage_door: 'doors_windows',
  glass_block: 'doors_windows',
  door: 'doors_windows',
  window: 'doors_windows',
  skylight: 'ceiling',
  fireplace: 'plumbing',
  appliance: 'plumbing',
  pool: 'plumbing',
};

// The row an object is drawn under: its model layer when it has one (modelLayerOf already puts a demo wall, opening
// or item on Demo); else its own row, or Demo when it is marked for demolition (a demo beam or soffit).
export function layerOf(model: ModelLayer | null, own: LayerId, status: unknown): LayerId {
  if (model !== null) return model;
  return status === 'demo' ? 'demo' : own;
}

// The row's swatch (vault/build/assumptions/EZD-3042.md Open "Swatch colours").
export const LAYER_SWATCH: Readonly<Record<LayerId, `--ez-${string}`>> = {
  walls: '--ez-slate-400',
  demo: '--ez-red',
  doors_windows: '--ez-cobalt-tint',
  base_cabinets: '--ez-surface',
  wall_cabinets: '--ez-surface-sunken',
  tall_cabinets: '--ez-slate-300',
  electrical: '--ez-amber',
  lighting: '--ez-slate-700',
  plumbing: '--ez-cobalt',
  dimensions: '--ez-slate-500',
  ceiling: '--ez-amber-tint',
  beams: '--ez-amber-strong',
  scan: '--ez-canvas-grid',
};
