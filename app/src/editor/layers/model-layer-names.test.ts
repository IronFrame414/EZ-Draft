// EZD-3035 AC-EZD-3035-1 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers"): each of
// the ten model layers has a display name equal to the spec's layer name. Names come from the spec's Layers table.
import { MODEL_LAYERS } from '@ezdraft/geometry/drawing';
import { describe, expect, it } from 'vitest';
import { en } from '../../server/messages/catalogs/en';
import { MODEL_LAYER_NAME_KEYS } from './model-layer-names';

const SPEC_NAMES = [
  'Walls',
  'Demo',
  'Doors and windows',
  'Base cabinets',
  'Wall cabinets',
  'Tall cabinets',
  'Electrical',
  'Lighting',
  'Plumbing',
  'Dimensions',
];

describe('EZD-3035 AC-EZD-3035-1: the ten layer names', () => {
  it('each layer, in order, is named as the spec names it', () => {
    expect(MODEL_LAYERS.map((l) => en[MODEL_LAYER_NAME_KEYS[l]])).toEqual(SPEC_NAMES);
  });
  it('every layer has its own key and no other key is listed', () => {
    expect(Object.keys(MODEL_LAYER_NAME_KEYS).sort()).toEqual([...MODEL_LAYERS].sort());
    expect(new Set(Object.values(MODEL_LAYER_NAME_KEYS)).size).toBe(10);
  });
});
