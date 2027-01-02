// EZD-3083 (2.5D build spec "Generated views > Flattened plan sheets": "Each catalog item draws the symbol defined for
// that sheet. A dishwasher is a cabinet box on the floor plan, a dedicated-circuit symbol on the electrical sheet, and
// a supply-and-drain tag on the plumbing sheet"; behavior test 8; AC-EZD-3083-1 to -3;
// vault/build/assumptions/EZD-3083.md): what a placed item draws on a plan sheet from its catalog item's plan
// symbols (EZD-3027, drawn by the symbol library of EZD-3030, drawing/symbols.ts). Pure: the model is read, never
// changed.
//   - An appliance placed as a fixture (it has no model layer of its own) whose catalog item gives the floor plan a
//     cabinet box is a box of its own width and depth on the base cabinet layer: it prints through the sheet's layer
//     row (dark on A-1, A-2 and K-1, gray on E-1 and P-1) in place of its fixture outline; D-1 shows no cabinets, so
//     there it draws as before. On a sheet whose own symbol is another one (E-1 dedicated_circuit, P-1
//     supply_drain_tag) that symbol prints at its place too, dark.
//   - A cabinet box whose catalog item gives a sheet a symbol other than the cabinet box prints that symbol at its
//     centre, dark, beside its own outline (a cabinet's outline is its box).
//   - An item whose catalog item gives the sheet no symbol, or an id the library does not draw, draws by the layer
//     table alone. Devices and plumbing fixtures draw the symbols their kinds are seeded with (EZD-3032, EZD-3079).
import {
  cabinetPlanFootprint,
  createsSymbol,
  modelLayerOf,
  planSymbol,
  sheetLayerRow,
  SYMBOL_ID_LIST,
  SYMBOL_PLAN_SIZE_IN,
  type DrawingItem,
  type DrawingLayer,
  type ModelLayer,
  type ModelObject,
  type Point,
  type SheetKind,
  type StoredObject,
} from '@ezdraft/geometry';
import { viewDataOf, type PlanSymbols, type SheetRole } from '../catalog/view-data';

// The catalog's sheet role a plan sheet kind (the EZD-3074 layer
// table's, @ezdraft/geometry sheet-layers.ts) reads its symbol from. A-1 Existing layout is a floor plan of the
// original layout; a Custom sheet has no role, so its items draw by the layer table alone.
export type PlanSheetKindName =
  | 'floor_plan'
  | 'existing_layout'
  | 'demolition'
  | 'electrical'
  | 'plumbing'
  | 'cabinet_plan'
  | 'custom';

const ROLE_OF_SHEET: Readonly<Record<PlanSheetKindName, SheetRole | null>> = {
  floor_plan: 'floor_plan',
  existing_layout: 'floor_plan',
  demolition: 'demo',
  electrical: 'electrical',
  plumbing: 'plumbing',
  cabinet_plan: 'cabinets',
  custom: null,
};

export function sheetRoleOf(kind: PlanSheetKindName): SheetRole | null {
  return ROLE_OF_SHEET[kind];
}

/** The symbol id an item's plan symbols give a sheet kind, or null when they give it none. */
export function planSymbolFor(
  symbols: PlanSymbols | null | undefined,
  kind: PlanSheetKindName,
): string | null {
  const role = sheetRoleOf(kind);
  if (role === null || symbols == null) return null;
  const id = symbols[role];
  return typeof id === 'string' && id.length > 0 ? id : null;
}
// (Kept here, not in lib/catalog/view-data.ts, so the editor's first load does not carry it.)

/** A stored plan_symbols value (or an item detail's planSymbols) as the catalog reads it; null when none. */
export const planSymbolsOf = (v: unknown): PlanSymbols | null =>
  viewDataOf({
    shape: null,
    plan_symbols: v,
    elevation_symbol: null,
    mounting_height: null,
    discipline: null,
    layer: null,
  }).planSymbols;

/** The plan symbols of the catalog items the model links, by catalog item id (any case). */
export type SheetPlanSymbols = Readonly<Record<string, PlanSymbols>>;

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (typeof v === 'object' && v !== null ? (v as Rec) : {});
const lower = (s: string) => s.toLowerCase();

const DRAWN: ReadonlySet<string> = new Set(SYMBOL_ID_LIST);
// The library's outline marks, turned with the item; the round marks and tags stay upright so their letters read.
const OUTLINES: ReadonlySet<string> = new Set(Object.keys(SYMBOL_PLAN_SIZE_IN));
// The model layer of an appliance drawn as a cabinet box: under the counter, with the base cabinets.
const BOX_LAYER: ModelLayer = 'base_cabinets';

/** The catalog item id an object links (attributes.catalogItemId), or null. */
export function catalogItemIdOf(o: { data: unknown }): string | null {
  const id = rec(rec(o.data).attributes).catalogItemId;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

/** The plan symbols of the catalog item an object links, or null when it links none or the map has none for it. */
function symbolsOf(o: { data: unknown }, symbols: SheetPlanSymbols): PlanSymbols | null {
  const id = catalogItemIdOf(o);
  if (id === null) return null;
  const want = lower(id);
  for (const [k, v] of Object.entries(symbols)) if (lower(k) === want) return v;
  return null;
}

/** The library symbol a catalog item gives a sheet kind; null when none, or when the library does not draw that id. */
export function catalogSheetSymbol(
  symbols: PlanSymbols | null | undefined,
  kind: SheetKind,
): string | null {
  const id = planSymbolFor(symbols, kind);
  return id !== null && DRAWN.has(id) ? id : null;
}

const asStored = (o: ModelObject): StoredObject => ({
  id: o.id,
  type: o.type,
  schema_version: 0,
  data: o.data,
});
const onLevel = (o: ModelObject, level: string) =>
  lower(String(rec(o.data).level ?? '')) === lower(level);
const statusOf = (o: ModelObject): DrawingLayer =>
  (rec(o.data).status as DrawingLayer | undefined) ?? 'new';

function placeOf(
  o: ModelObject,
  model: readonly ModelObject[],
): { at: Point; rotation: number } | null {
  if (o.type === 'fixture') {
    const { center, axis } = o.data.geometry;
    return { at: center, rotation: (Math.atan2(axis.y, axis.x) * 180) / Math.PI };
  }
  if (o.type === 'cabinet_box') {
    const f = cabinetPlanFootprint(o, model);
    if (f === null) return null;
    const [a, b, c, d] = f;
    return {
      at: { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 },
      rotation: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    };
  }
  return null;
}

// The cabinet box of an appliance fixture: the library's box mark (drawing/symbols.ts cabinet_box, a ring of four
// lines) at the fixture's own width and depth, centred on it and turned with its axis, so a 30" range is a 30" box.
function applianceBox(
  o: Extract<ModelObject, { type: 'fixture' }>,
  rotation: number,
  opts: { layer: DrawingLayer; objectId: string },
): DrawingItem[] {
  const at = o.data.geometry.center;
  const { width, depth } = o.data.attributes;
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const p = (dx: number, dy: number): Point =>
    rotation === 0
      ? { x: at.x + dx, y: at.y + dy }
      : { x: at.x + dx * cos - dy * sin, y: at.y + dx * sin + dy * cos };
  const corners = [
    p(-width / 2, -depth / 2),
    p(width / 2, -depth / 2),
    p(width / 2, depth / 2),
    p(-width / 2, depth / 2),
  ];
  return corners.map((from, i) => ({
    layer: opts.layer,
    objectId: opts.objectId,
    kind: 'line' as const,
    role: 'beyond' as const,
    from,
    to: corners[(i + 1) % 4]!,
  }));
}

export type CatalogSymbolDrawing = {
  /** Objects whose own drawing the catalog's box replaces: leave them out of the drawing list. */
  replaced: ReadonlySet<string>;
  /** Objects that printed the sheet's own catalog symbol (lower-case ids). */
  drew: ReadonlySet<string>;
  /** EZD-2244: the library symbol each of those printed (lower-case id to symbol id), read by the sheet's legend. */
  printed: ReadonlyMap<string, string>;
  /** The items to add to the sheet after its layer filter, pens set. */
  items: DrawingItem[];
};

const NONE: CatalogSymbolDrawing = { replaced: new Set(), drew: new Set(), printed: new Map(), items: [] };

/**
 * What the model's catalog-linked appliances and cabinet boxes on `level` draw on a sheet of kind `kind` from their
 * catalog items' plan symbols. `objects` is the viewed model, `textPt` the sheet's label size.
 */
export function catalogSymbolDrawing(
  objects: readonly ModelObject[],
  level: string,
  kind: SheetKind,
  symbols: SheetPlanSymbols | undefined,
  textPt: number,
): CatalogSymbolDrawing {
  const spaces = createdSpaceSymbols(objects, level, kind, symbols, textPt);
  if (symbols === undefined || Object.keys(symbols).length === 0) return spaces ?? NONE;
  const row = sheetLayerRow(kind);
  const replaced = new Set<string>();
  const drew = new Set<string>(spaces?.drew ?? []);
  const printed = new Map<string, string>(spaces?.printed ?? []);
  const items: DrawingItem[] = [...(spaces?.items ?? [])];
  const model = objects.map(asStored);
  for (const o of objects) {
    if ((o.type !== 'fixture' && o.type !== 'cabinet_box') || !onLevel(o, level)) continue;
    const linked = symbolsOf(o, symbols);
    if (linked === null) continue;
    const place = placeOf(o, objects);
    if (place === null) continue;
    const opts = { layer: statusOf(o), objectId: o.id, textPt };
    const draw = (id: string) =>
      planSymbol(id, place.at, OUTLINES.has(id) ? place.rotation : 0, opts);
    const own = catalogSheetSymbol(linked, kind);
    if (o.type === 'fixture') {
      // Only an appliance: a plumbing fixture has its layer and its seeded symbol.
      if (modelLayerOf(asStored(o), model) !== null) continue;
      const box = catalogSheetSymbol(linked, 'floor_plan') === 'cabinet_box' ? 'cabinet_box' : null;
      // A sheet that does not show the base cabinets (D-1) draws the appliance as it did before.
      if (box !== null && row.visible.includes(BOX_LAYER)) {
        replaced.add(lower(o.id));
        const outline = applianceBox(o, place.rotation, opts);
        items.push(
          ...(row.dark.includes(BOX_LAYER)
            ? outline
            : outline.map((i) => ({ ...i, pen: 'gray' as const }))),
        );
      }
      if (own !== null && own !== box) {
        items.push(...draw(own));
        drew.add(lower(o.id));
        printed.set(lower(o.id), own);
      }
    } else if (own !== null && own !== 'cabinet_box' && !drew.has(lower(o.id))) {
      items.push(...draw(own));
      drew.add(lower(o.id));
      printed.set(lower(o.id), own);
    }
  }
  return { replaced, drew, printed, items };
}

// EZD-2241 (spec readiness audit 2027-01-02 R2; AC-EZD-2241-2): an appliance space placed with the Cabinet tool
// (editor/cabinets/appliance-space.ts) draws what its appliance draws from the catalog drawer: E-1 the dedicated-circuit
// symbol when its placing created a circuit (a circuit or dedicated receptacle names it as sourceCabinetId), P-1 the
// supply-and-drain tag when it created a water supply or a drain; the same rule the appliance seed writes its plan
// symbols by (20261222090000_standard_appliances.sql: dedicated_circuit "when it creates a circuit", supply_drain_tag
// "when it creates a water supply or a drain"). Dark, at the box's centre. Null when no box on `level` draws one.
const CREATED_SYMBOL: Partial<Record<SheetKind, string>> = {
  electrical: 'dedicated_circuit',
  plumbing: 'supply_drain_tag',
};

// EZD-2244: createsSymbol (which created objects the symbol stands for) lives in @ezdraft/geometry
// drawing/created-symbol.ts, which the sheet's legend reads too.

function createdSpaceSymbols(
  objects: readonly ModelObject[],
  level: string,
  kind: SheetKind,
  symbols: SheetPlanSymbols | undefined,
  textPt: number,
): CatalogSymbolDrawing | null {
  const id = CREATED_SYMBOL[kind];
  if (id === undefined || !DRAWN.has(id)) return null;
  const sources = new Set<string>();
  for (const o of objects) {
    const s = rec(rec(o.data).attributes).sourceCabinetId;
    if (typeof s === 'string' && createsSymbol(o, kind)) sources.add(lower(s));
  }
  if (sources.size === 0) return null;
  const drew = new Set<string>();
  const printed = new Map<string, string>();
  const items: DrawingItem[] = [];
  for (const o of objects) {
    if (o.type !== 'cabinet_box' || !onLevel(o, level) || !sources.has(lower(o.id))) continue;
    // A box whose own catalog item gives the sheet this symbol already draws it.
    if (symbols !== undefined && catalogSheetSymbol(symbolsOf(o, symbols), kind) === id) continue;
    const place = placeOf(o, objects);
    if (place === null) continue;
    items.push(...planSymbol(id, place.at, OUTLINES.has(id) ? place.rotation : 0, { layer: statusOf(o), objectId: o.id, textPt }));
    drew.add(lower(o.id));
    printed.set(lower(o.id), id);
  }
  return items.length === 0 ? null : { replaced: new Set(), drew, printed, items };
}

/** The objects without the ones the catalog's box replaces. */
export function withoutReplaced<T extends { id: string }>(
  objects: readonly T[],
  d: CatalogSymbolDrawing,
): T[] {
  return d.replaced.size === 0 ? [...objects] : objects.filter((o) => !d.replaced.has(lower(o.id)));
}
