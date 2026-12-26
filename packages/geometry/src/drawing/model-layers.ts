// EZD-3035 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers"; AC-EZD-3035-1 to -4;
// vault/build/assumptions/EZD-3035.md): the one list of ten layers that Plan, Elevation and 3D share, and the layer
// each object falls on. Object types the spec's table does not name (rooms, text, beams, mechanical, stairs and the
// rest kept by audit decision row 2) have no model layer: modelLayerOf gives null and they keep their present rows.
// Pure: reads stored objects loosely (data is unknown), so it never throws on a shape it does not know.
import type { StoredObject } from '../schema';

/** The ten layers, in the spec's order. */
export const MODEL_LAYERS = [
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
] as const;
export type ModelLayer = (typeof MODEL_LAYERS)[number];
// The display names are app messages (app/src/editor/layers/model-layer-names.ts), kept out of this package so a
// page sends them only when it shows a layer panel.

// The device discipline rule of EZD-3009 (lights and fans are lighting; the ice maker box is plumbing; the rest
// electrical), kept here by kind name until that ticket's deviceDiscipline lands; it then replaces this lookup.
const LIGHTING_DEVICE_KINDS: ReadonlySet<string> = new Set([
  'recessed_light',
  'ceiling_fan',
  'wall_sconce',
  'pendant',
]);
const PLUMBING_DEVICE_KINDS: ReadonlySet<string> = new Set(['ice_maker_box']);
function deviceLayer(kind: unknown): ModelLayer {
  if (typeof kind === 'string' && LIGHTING_DEVICE_KINDS.has(kind)) return 'lighting';
  if (typeof kind === 'string' && PLUMBING_DEVICE_KINDS.has(kind)) return 'plumbing';
  return 'electrical';
}

// EZD-3041 (spec "Layers" Plumbing row "fixtures, supplies and drains"; ticket "appliances such as the range stay off
// it"; vault/build/assumptions/EZD-3041.md): the fixture kinds that are plumbing fixtures. The appliance kinds (range,
// cooktop, hood, refrigerator, dishwasher, washer, dryer, microwave, wall oven) have no model layer, so they keep their
// present rows.
const PLUMBING_FIXTURE_KINDS: ReadonlySet<string> = new Set([
  'toilet',
  'lavatory',
  'tub',
  'shower_prefab',
  'sink',
  'disposal',
  'water_heater',
  'shower_head',
  'shower_handle',
  'floor_drain',
]);

// A base appliance is an appliance whose item has a counter over it (spec "Cabinet heights" 6), such as DW24. No
// stored field says so yet, so an appliance_panel box carries a counter when its code names an under-counter
// appliance: DW (dishwasher). Every other appliance space (RNG30, a refrigerator space) is a tall_cabinets space.
const UNDER_COUNTER_APPLIANCE_CODE = /^DW/i;

/** Run members whose layer follows the row of the run that holds them. */
const ROW_MEMBER_TYPES: ReadonlySet<string> = new Set([
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (typeof v === 'object' && v !== null ? (v as Rec) : {});

/** The row ('base' or 'upper') of the run in `objects` that holds member `id`, or null when no run holds it. */
function rowOf(id: string, objects: readonly StoredObject[]): 'base' | 'upper' | null {
  const want = id.toLowerCase();
  for (const o of objects) {
    if (o.type !== 'cabinet_run') continue;
    const a = rec(rec(o.data).attributes);
    const has = (row: unknown) =>
      Array.isArray(row) && row.some((m) => typeof m === 'string' && m.toLowerCase() === want);
    if (has(a.upper)) return 'upper';
    if (has(a.base)) return 'base';
  }
  return null;
}

const byRow = (row: 'base' | 'upper' | null): ModelLayer =>
  row === 'upper' ? 'wall_cabinets' : 'base_cabinets';

/** The layer of an object by its type and fields, before the demo rule. */
function layerByType(object: StoredObject, objects: readonly StoredObject[]): ModelLayer | null {
  const data = rec(object.data);
  const attributes = rec(data.attributes);
  switch (object.type) {
    case 'wall':
      return 'walls';
    case 'opening':
      return 'doors_windows';
    case 'cabinet_box': {
      const boxType = attributes.boxType;
      if (boxType === 'wall') return 'wall_cabinets';
      if (boxType === 'tall') return 'tall_cabinets';
      if (boxType === 'appliance_panel') {
        const code = typeof attributes.code === 'string' ? attributes.code.trim() : '';
        return UNDER_COUNTER_APPLIANCE_CODE.test(code) ? 'base_cabinets' : 'tall_cabinets';
      }
      return byRow(rowOf(object.id, objects));
    }
    case 'cabinet_trim':
      return byRow(rec(data.geometry).row === 'upper' ? 'upper' : 'base');
    case 'cabinet_run': {
      // The spec names island and peninsula runs (no host wall); a wall-hosted run object keeps its present row, its
      // members carrying their own layers.
      const host = rec(data.geometry).hostWallId;
      return host === null ? 'base_cabinets' : null;
    }
    case 'countertop_piece':
      return 'base_cabinets';
    case 'device':
      return deviceLayer(attributes.kind);
    case 'fixture':
      if (typeof attributes.kind === 'string' && PLUMBING_FIXTURE_KINDS.has(attributes.kind))
        return 'plumbing';
      // EZD-3041: an appliance has no layer of its own, but a demo-status one is still on Demo.
      return data.status === 'demo' ? 'demo' : null;
    case 'tile_shower':
    case 'valve':
      return 'plumbing';
    case 'utility_point':
      // An electric point is an appliance connection; water, drain and gas are supplies and drains.
      return attributes.kind === 'electric' ? 'electrical' : 'plumbing';
    case 'circuit':
      // A dedicated circuit (spec Electrical row).
      return 'electrical';
    case 'dimension':
      return 'dimensions';
    default:
      if (ROW_MEMBER_TYPES.has(object.type)) return byRow(rowOf(object.id, objects));
      return null;
  }
}

/**
 * The model layer `object` falls on, with `objects` the model it is in (a run member's row is read from its run).
 * A demo-status wall, opening or item is demo; dimensions stay dimensions; object types the spec's Layers table does
 * not name give null.
 */
export function modelLayerOf(object: StoredObject, objects: readonly StoredObject[]): ModelLayer | null {
  const layer = layerByType(object, objects);
  if (layer === null || layer === 'dimensions') return layer;
  return rec(object.data).status === 'demo' ? 'demo' : layer;
}
