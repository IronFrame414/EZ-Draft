// EZD-1005 (S07 Layout "Layers (visibility, opacity)"; Controls "Layer row visibility", "Layer opacity (e.g. Ceiling
// 50%)", "Scan mesh layer"; Decisions 5; Q-0500, Q-0775; vault/build/assumptions/EZD-1005.md Settled rows): the 3D
// view's layer rows, in the board's order, and which row each part of the model is drawn under. Display only: a
// row's eye and opacity last for the session and are never saved to the model.
import type { SolidKind } from '@ezdraft/geometry/scene3d';

export type LayerId =
  | 'walls'
  | 'ceiling'
  | 'beams'
  | 'cabinets'
  | 'fixtures'
  | 'lighting'
  | 'demo'
  | 'scan';

// The board's order; the Scan mesh row (not on the board) comes last and only when the project has a scan.
export const LAYER_IDS: readonly LayerId[] = [
  'walls',
  'ceiling',
  'beams',
  'cabinets',
  'fixtures',
  'lighting',
  'demo',
  'scan',
];

// Settled "Opacity control": a click on the value steps 100 → 75 → 50 → 25% and round again.
export const OPACITY_STEPS: readonly number[] = [1, 0.75, 0.5, 0.25];

export function nextOpacity(opacity: number): number {
  const i = OPACITY_STEPS.indexOf(opacity);
  return OPACITY_STEPS[(i + 1) % OPACITY_STEPS.length]!;
}

export type LayerState = { readonly id: LayerId; readonly visible: boolean; readonly opacity: number };

// The board: Demo is off; Settled "Scan mesh row": the scan is off until turned on. Every row starts at 100%.
export function layerDefault(id: LayerId): LayerState {
  return { id, visible: id !== 'demo' && id !== 'scan', opacity: 1 };
}

// The row of a cabinet, countertop, fixture, device or tile shower (assumptions EZD-1005 Open: showers with the
// fixtures, every device with Lighting + devices).
export const LAYER_OF_KIND: Readonly<Record<SolidKind, LayerId>> = {
  cabinet: 'cabinets',
  top: 'cabinets',
  fixture: 'fixtures',
  shower: 'fixtures',
  device: 'lighting',
  // EZD-663 (Q-0775; phase-57 EZD-663 scope): stairs, guards, ramps, lofts, garage doors and glass block with Walls +
  // openings; skylights with the Ceiling; fireplaces, fuel appliances and generators, pools and spas with Fixtures +
  // appliances.
  stair: 'walls',
  guard: 'walls',
  ramp: 'walls',
  loft: 'walls',
  garage_door: 'walls',
  glass_block: 'walls',
  skylight: 'ceiling',
  fireplace: 'fixtures',
  appliance: 'fixtures',
  pool: 'fixtures',
};

// An object marked for demolition is drawn under Demo, whatever it is; anything else under its own row.
export function layerOf(own: LayerId, status: unknown): LayerId {
  return status === 'demo' ? 'demo' : own;
}

// The row's swatch, in the colour the board gives it (assumptions EZD-1005 Open "Swatch colours").
export const LAYER_SWATCH: Readonly<Record<LayerId, `--ez-${string}`>> = {
  walls: '--ez-slate-400',
  ceiling: '--ez-amber-tint',
  beams: '--ez-amber-strong',
  cabinets: '--ez-surface',
  fixtures: '--ez-slate-300',
  lighting: '--ez-slate-700',
  demo: '--ez-red',
  scan: '--ez-canvas-grid',
};
