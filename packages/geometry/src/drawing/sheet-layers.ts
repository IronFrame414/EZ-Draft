// EZD-3074 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Flattened plan sheets" and "Sheets
// and export"; audit decision 2 "the original layout ... will be A-1"; AC-EZD-3074-1 to -3;
// vault/build/assumptions/EZD-3074.md): which of the ten model layers (EZD-3035) each plan sheet shows, which of
// them print dark, and the pure filter that applies a sheet's row to a drawing list. Visible layers that are not dark
// print in the gray pen (SHEET_GRAY_INK, sheet-svg.ts), which the sheet SVG and the PDF writer both use.
import type { StoredObject } from '../schema';
import { hatchSegments } from './hatch';
import { MODEL_LAYERS, modelLayerOf, type ModelLayer } from './model-layers';
import type { DrawingItem, DrawingList } from './types';

/** The plan sheet kinds that carry a layer row. */
export const SHEET_KINDS = [
  'floor_plan',
  'demolition',
  'electrical',
  'plumbing',
  'cabinet_plan',
  'custom',
  'existing_layout',
] as const;
export type SheetKind = (typeof SHEET_KINDS)[number];

export type SheetLayerRow = { visible: readonly ModelLayer[]; dark: readonly ModelLayer[] };

const CABINETS: readonly ModelLayer[] = ['base_cabinets', 'wall_cabinets', 'tall_cabinets'];

/** The fixed rows; Custom takes the layer combination it is given (sheetLayerRow). */
export const SHEET_LAYER_TABLE: Readonly<Record<Exclude<SheetKind, 'custom'>, SheetLayerRow>> = {
  floor_plan: {
    visible: ['walls', 'doors_windows', ...CABINETS, 'dimensions'],
    dark: ['walls', 'doors_windows', ...CABINETS, 'dimensions'],
  },
  demolition: { visible: ['walls', 'demo', 'doors_windows'], dark: ['demo'] },
  electrical: {
    visible: ['walls', 'doors_windows', ...CABINETS, 'electrical', 'lighting'],
    dark: ['electrical', 'lighting'],
  },
  plumbing: {
    visible: ['walls', 'doors_windows', 'base_cabinets', 'tall_cabinets', 'plumbing'],
    dark: ['plumbing'],
  },
  cabinet_plan: { visible: ['walls', 'doors_windows', ...CABINETS], dark: [...CABINETS] },
  existing_layout: {
    visible: ['walls', 'doors_windows', ...CABINETS, 'dimensions'],
    dark: ['walls', 'doors_windows', ...CABINETS, 'dimensions'],
  },
};

/** A sheet kind's row; Custom shows the given combination, all of it dark. */
export function sheetLayerRow(kind: SheetKind, custom: readonly ModelLayer[] = []): SheetLayerRow {
  if (kind === 'custom') return { visible: [...custom], dark: [...custom] };
  return SHEET_LAYER_TABLE[kind];
}

/**
 * EZD-3082 (spec "Generated views > Layers" "one custom sheet that uses the current combination"; AC-EZD-3082-3): the
 * layers X-1 prints from its set's saved combination: all ten when none was saved, in the spec's order. A saved empty
 * combination (every eye off) prints no layer (vault/build/assumptions/EZD-3082.md).
 */
export function customSheetLayers(saved: readonly ModelLayer[] | undefined): ModelLayer[] {
  if (saved === undefined) return [...MODEL_LAYERS];
  const on = new Set(saved);
  return MODEL_LAYERS.filter((l) => on.has(l));
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (typeof v === 'object' && v !== null ? (v as Rec) : {});

/**
 * The model layer one drawing item is on. A dimension item is on `dimensions` and a demo item on `demo` whatever object
 * it belongs to; any other item takes its object's layer, without the demo rule when the drawing does not draw it as
 * demo (the Existing view draws demo objects as existing). Null for items with no model layer (rooms, text, callouts).
 */
function itemLayer(item: DrawingItem, byId: ReadonlyMap<string, StoredObject>, objects: readonly StoredObject[]) {
  if (item.layer === 'dimensions') return 'dimensions';
  if (item.layer === 'demo') return 'demo';
  const object = byId.get(item.objectId.toLowerCase());
  if (object === undefined) return null;
  const layer = modelLayerOf(object, objects);
  if (layer !== 'demo') return layer;
  const data = { ...rec(object.data) };
  delete data.status;
  return modelLayerOf({ ...object, data }, objects);
}

/**
 * The drawing list as sheet `kind` prints it: items on layers the sheet does not show are removed, items on visible
 * layers that are not dark get the gray pen, dark items are kept as they are. `objects` is the model the list was drawn
 * from (an item's layer is read from its object); `custom` is the Custom sheet's layer combination. Items with no model
 * layer are kept unchanged. The input list and its items are not changed.
 */
export function sheetLayerDrawing(
  list: DrawingList,
  kind: SheetKind,
  objects: readonly StoredObject[],
  custom: readonly ModelLayer[] = [],
): DrawingList {
  const row = sheetLayerRow(kind, custom);
  const visible = new Set(row.visible);
  const dark = new Set(row.dark);
  const byId = new Map(objects.map((o) => [o.id.toLowerCase(), o]));
  const items: DrawingItem[] = [];
  for (const item of list.items) {
    const layer = itemLayer(item, byId, objects);
    if (layer === null || dark.has(layer)) items.push(item);
    else if (visible.has(layer)) items.push({ ...item, pen: 'gray' });
  }
  return { ...list, items, omitted: [...list.omitted] };
}

/**
 * EZD-3076 (spec "Sheets and export" row A1 "new walls hatched"; vault/build/assumptions/EZD-3076.md): the new-wall
 * hatch, 45 degrees at 3" in model inches, so a 4 1/2" wall shows at least one hatch line across it.
 */
export const NEW_WALL_HATCH = { angleDeg: 45, spacingIn: 3 } as const;

/**
 * EZD-3076: the drawing list with every New wall's poché hatched: right after each fill of a wall whose drawn layer
 * is `new`, a hatch over the same outline (hatch.ts), on the same layer, object and pen. Other items are kept as they
 * are; the input list is not changed.
 */
export function newWallHatch(list: DrawingList, objects: readonly StoredObject[]): DrawingList {
  const walls = new Set(objects.filter((o) => o.type === 'wall').map((o) => o.id.toLowerCase()));
  const items: DrawingItem[] = [];
  for (const item of list.items) {
    items.push(item);
    if (item.kind !== 'fill' || item.layer !== 'new' || !walls.has(item.objectId.toLowerCase())) continue;
    items.push({
      kind: 'hatch',
      role: 'beyond',
      layer: item.layer,
      objectId: item.objectId,
      ...(item.pen === undefined ? {} : { pen: item.pen }),
      boundary: item.points.map((p) => ({ x: p.x, y: p.y })),
      segments: hatchSegments(item.points, NEW_WALL_HATCH.angleDeg, NEW_WALL_HATCH.spacingIn),
    });
  }
  return { ...list, items, omitted: [...list.omitted] };
}
