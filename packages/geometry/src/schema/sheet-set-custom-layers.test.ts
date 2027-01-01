// EZD-3082 (ticket: "add an optional customLayers list to sheetSetDataSchema ... optional so stored sets stay valid and
// the schema version stays"; "With no saved combination X-1 shows all ten layers"; AC-EZD-3082-3): the saved X-1 layer
// combination on a sheet set.
import { describe, expect, it } from 'vitest';
import { customSheetLayers } from '../drawing/sheet-layers';
import { CURRENT_SCHEMA_VERSION } from './migrate';
import { sheetSetDataSchema } from './sheet-set';

const STORED = {
  kind: 'permit',
  sheetIds: [],
  size: '11x17',
  keyPlacement: 'every_sheet',
  submittalProfileId: null,
  lastIssuedVersionId: null,
} as const;

// The spec's ten layers, in its order ("Generated views > Layers").
const TEN = [
  'walls',
  'demo',
  'doors_windows',
  'base_cabinets',
  'wall_cabinets',
  'tall_cabinets',
  'electrical',
  'lighting',
  'plumbing',
  'dimensions',
];

describe('EZD-3082 AC-EZD-3082-3: customLayers on the sheet set', () => {
  it('a set stored with no customLayers parses, and X-1 then draws all ten layers', () => {
    const r = sheetSetDataSchema.safeParse(STORED);
    expect(r.success).toBe(true);
    expect(r.data?.customLayers).toBeUndefined();
    expect(customSheetLayers(r.data?.customLayers)).toEqual(TEN);
  });

  it('a saved combination parses and X-1 draws exactly those layers', () => {
    const r = sheetSetDataSchema.safeParse({ ...STORED, customLayers: ['walls', 'doors_windows', 'electrical'] });
    expect(r.success).toBe(true);
    expect(customSheetLayers(r.data?.customLayers)).toEqual(['walls', 'doors_windows', 'electrical']);
  });

  it('a customLayers value naming an unknown layer is refused', () => {
    expect(sheetSetDataSchema.safeParse({ ...STORED, customLayers: ['walls', 'roof'] }).success).toBe(false);
    expect(sheetSetDataSchema.safeParse({ ...STORED, customLayers: ['Walls'] }).success).toBe(false);
  });

  it('a layer named twice is refused', () => {
    expect(sheetSetDataSchema.safeParse({ ...STORED, customLayers: ['walls', 'walls'] }).success).toBe(false);
  });

  it('CURRENT_SCHEMA_VERSION is unchanged by this ticket (9, as before it)', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});
