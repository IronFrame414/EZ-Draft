// EZD-3027 (2.5D model build spec "Model data > Catalog item": 3D shape, plan symbol per sheet, elevation symbol, default
// size and mounting height, discipline and layer; 20261219150000_catalog_item_view_data.sql): the view data a catalog
// item carries, as the server reads and writes it. Every field is null when the item has none. The default size is the
// item's width, depth and height (a box shape uses them). Sheet roles, not sheet numbers (audit 2026-12-19, decision
// row 2: the numbering is still to be designed). Symbol ids are plain text; their drawing is EZD-3030.

export const SHEET_ROLES = ['floor_plan', 'demo', 'electrical', 'plumbing', 'cabinets'] as const;
export type SheetRole = (typeof SHEET_ROLES)[number];

export const DISCIPLINES = ['electrical', 'lighting', 'plumbing'] as const;
export type Discipline = (typeof DISCIPLINES)[number];

export const LAYERS = [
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
export type Layer = (typeof LAYERS)[number];

// The database checks' limits (symbol ids 1 to 80 characters, a mesh path 1 to 1024).
export const SYMBOL_ID_MAX = 80;
export const MESH_PATH_MAX = 1024;

export type CatalogShape = { kind: 'box' } | { kind: 'mesh'; path: string };
export type PlanSymbols = Partial<Record<SheetRole, string>>;

export type CatalogViewData = {
  shape: CatalogShape | null;
  planSymbols: PlanSymbols | null;
  elevationSymbol: string | null;
  /** Inches to the item's centre. */
  mountingHeight: number | null;
  discipline: Discipline | null;
  layer: Layer | null;
};

export const VIEW_DATA_KEYS = [
  'shape',
  'planSymbols',
  'elevationSymbol',
  'mountingHeight',
  'discipline',
  'layer',
] as const satisfies readonly (keyof CatalogViewData)[];

// Field → column, for the reads and the writes.
export const VIEW_DATA_COLUMNS = {
  shape: 'shape',
  planSymbols: 'plan_symbols',
  elevationSymbol: 'elevation_symbol',
  mountingHeight: 'mounting_height',
  discipline: 'discipline',
  layer: 'layer',
} as const satisfies Record<keyof CatalogViewData, string>;

export type ViewDataRow = {
  shape: unknown;
  plan_symbols: unknown;
  elevation_symbol: string | null;
  mounting_height: number | string | null;
  discipline: string | null;
  layer: string | null;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);

function shapeOf(v: unknown): CatalogShape | null {
  if (!isObject(v)) return null;
  if (v.kind === 'box') return { kind: 'box' };
  if (v.kind === 'mesh' && typeof v.path === 'string') return { kind: 'mesh', path: v.path };
  return null;
}

function planSymbolsOf(v: unknown): PlanSymbols | null {
  if (!isObject(v)) return null;
  const out: PlanSymbols = {};
  for (const role of SHEET_ROLES) {
    const id = v[role];
    if (typeof id === 'string') out[role] = id;
  }
  return out;
}

/** The view data of a stored row (the database checks hold every value; anything else reads as null). */
export function viewDataOf(row: ViewDataRow): CatalogViewData {
  return {
    shape: shapeOf(row.shape),
    planSymbols: planSymbolsOf(row.plan_symbols),
    elevationSymbol: row.elevation_symbol,
    mountingHeight: row.mounting_height === null ? null : Number(row.mounting_height),
    discipline: isOneOf(DISCIPLINES, row.discipline) ? row.discipline : null,
    layer: isOneOf(LAYERS, row.layer) ? row.layer : null,
  };
}
