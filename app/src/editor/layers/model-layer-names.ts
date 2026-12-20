// EZD-3035 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers"): the message key of each
// of the ten model layers' display names. The Plan, Elevation and 3D layer panels (EZD-3036, EZD-3042, EZD-3048)
// import this, so only a page that shows a layer panel sends these words (CLAUDE.md rule 11).
import type { ModelLayer } from '@ezdraft/geometry/drawing';
import type { MessageKey } from '../../server/messages/catalogs/en';

export const MODEL_LAYER_NAME_KEYS = {
  walls: 'office.model_layers.walls',
  demo: 'office.model_layers.demo',
  doors_windows: 'office.model_layers.doors_windows',
  base_cabinets: 'office.model_layers.base_cabinets',
  wall_cabinets: 'office.model_layers.wall_cabinets',
  tall_cabinets: 'office.model_layers.tall_cabinets',
  electrical: 'office.model_layers.electrical',
  lighting: 'office.model_layers.lighting',
  plumbing: 'office.model_layers.plumbing',
  dimensions: 'office.model_layers.dimensions',
} as const satisfies Readonly<Record<ModelLayer, MessageKey>>;
