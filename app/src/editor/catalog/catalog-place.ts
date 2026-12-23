// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | Drag onto plan places the item. Size snaps to the
// nearest cabinet or wall. | Requires Edit model and edit lock. New object takes the phase from the status-bar
// toggle."; S09 Validation "Placement: size snaps to nearest cabinet or wall"; AC-EZD-1602-1 "A dragged sink snaps to
// the sink base"; vault/build/assumptions/EZD-1602.md Settled rows): what a catalog card dropped on the plan places.
// Pure: no React, no DOM.
//   - Cabinets: a box (or filler or end panel) of the item's size, inserted in the run under the drop at the drop place
//     (as EZD-403's library drag does on the run screen), linked to the item.
//   - Plumbing fixtures and appliances whose sub-category is a fixture kind: a fixture of the item's W × D, linked to
//     the item. A sink dropped inside a sink-base box's outline, or a cooktop inside a base or drawer-base box's, is
//     centred on that box (width and depth midpoints), its width along the box and its front facing the box's front.
//     Anything else snaps to the walls as the Fixtures tool's click does (endpoints, middles, faces, grid), facing
//     down, the panel's starting facing.
//   - Windows and doors: a door or window of the item's width and height on the nearest wall, as the Door and Window
//     tools place one, numbered next in the project.
// Each takes the status a new object takes now (the status-bar Existing / Proposed toggle) and is one edit.
// EZD-3034 (2.5D build spec "Model data > Catalog item" "Items it creates on other sheets"; AC-EZD-3034-1, -3): an
// appliance placed as a fixture also adds the items its creates list names (its circuit, receptacle, supply, drain, gas
// and ice maker box; @ezdraft/geometry cabinets/created-items.ts), each naming it in sourceCabinetId, in the same edit.
import {
  cabinetFootprints,
  CURRENT_SCHEMA_VERSION,
  createWallSnapIndex,
  DEFAULT_DOOR_SIZE,
  DEFAULT_SNAP_SETTINGS,
  DEFAULT_WINDOW_SIZE,
  FIXTURE_KINDS,
  isWallFixtureKind,
  numberNewObjects,
  openingPreview,
  pointInRing,
  SNAP_CAPTURE_PX,
  snap,
  withOpeningSize,
  type FixtureData,
  type FixtureKind,
  type ModelObject,
  type NumberHighs,
  type ObjectStatus,
  type OpeningObject,
  type Point,
  type WallObject,
} from '@ezdraft/geometry';
import {
  CREATED_ITEM_KINDS,
  createdItems,
  type CreatedItemKind,
} from '@ezdraft/geometry/appliance-items';
import type { ItemCategory } from '../../lib/catalog/catalog';
import { cabinetView, cabinetLibraryInsertChanges } from '../cabinets/cabinet-view';
import { LIBRARY_ROWS, type LibraryRow } from '../cabinets/cabinet-library';
import type { Change } from '../model/patches';
import { idKey } from '../shared/ids';
import { FIXTURE_DEFAULT_SIZES, facingAxis } from '../tools/fixture-geometry';
import { openingChange } from '../tools/model-changes';

// The HTML drag type a product card sets (the drawer and the plan are apart in the page).
export const CATALOG_DRAG_TYPE = 'application/x-ezdraft-catalog-item';

// What a card drag carries: the item's id, group, sub-category and size (inches; null when not on record).
export type CatalogDrag = {
  id: string;
  // A custom category's items (EZD-1609) place nothing.
  category: ItemCategory;
  subcategory: string | null;
  width: number | null;
  depth: number | null;
  height: number | null;
  // EZD-3034: the item's name (the created circuit's name), its creates list and its electrical data; absent or null
  // when the item has none (the drawer read sends them when set).
  name?: string;
  creates?: readonly { kind: CreatedItemKind }[] | null;
  electrical?: { va: number; volts: 120 | 240; dedicated: boolean } | null;
};

// What a dropped item becomes.
export type CatalogPlaceKind =
  | { type: 'fixture'; kind: FixtureKind }
  | { type: 'opening'; kind: 'door' | 'window' }
  | { type: 'cabinet'; row: LibraryRow };

// Cabinet sub-categories with no library row of their own that place one (vault/build/assumptions/EZD-1602.md).
const CABINET_ROW_KEYS: Readonly<Record<string, string>> = { tall: 't', panel: 'ep' };

function cabinetRowFor(sub: string, width: number | null): LibraryRow | null {
  const key = CABINET_ROW_KEYS[sub];
  if (key !== undefined) return LIBRARY_ROWS.find((r) => r.key === key) ?? null;
  const rows = LIBRARY_ROWS.filter((r) => r.section === 'boxes' && r.subcategory === sub);
  // Base is two rows (one door to 24", two doors above): the row whose widths hold the item's width.
  return (
    (width === null ? undefined : rows.find((r) => width >= r.min && width <= r.max)) ??
    rows[0] ??
    null
  );
}

// EZD-3034 (vault/build/assumptions/EZD-3034.md): the appliance seed's sub-categories that are not fixture kinds
// themselves (supabase/migrations/20261222090000_standard_appliances.sql), and the kind each places as.
const APPLIANCE_FIXTURE_KINDS: Readonly<Record<string, FixtureKind>> = {
  range_electric: 'range',
  range_gas: 'range',
  cooktop_electric: 'cooktop',
  cooktop_gas: 'cooktop',
  range_hood: 'hood',
  dryer_electric: 'dryer',
  dryer_gas: 'dryer',
  water_heater_electric: 'water_heater',
  water_heater_gas: 'water_heater',
};

/** What an item placed from the catalog becomes; null for an item whose card does not drag (Settled row 1). */
export function catalogPlaceKind(
  item: Pick<CatalogDrag, 'category' | 'subcategory' | 'width'>,
): CatalogPlaceKind | null {
  const sub = item.subcategory;
  if (sub === null) return null;
  switch (item.category) {
    case 'cabinets': {
      const row = cabinetRowFor(sub, item.width);
      return row === null ? null : { type: 'cabinet', row };
    }
    case 'plumbing_fixtures':
    case 'appliances': {
      // EZD-3034: the seeded appliances whose sub-category names a fuel or a variant (EZD-3033) place as their kind.
      const kind = item.category === 'appliances' ? (APPLIANCE_FIXTURE_KINDS[sub] ?? sub) : sub;
      return (FIXTURE_KINDS as readonly string[]).includes(kind) && !isWallFixtureKind(kind)
        ? { type: 'fixture', kind: kind as FixtureKind }
        : null;
    }
    case 'windows_doors':
      return sub === 'door' || sub === 'window' ? { type: 'opening', kind: sub } : null;
    default:
      return null;
  }
}

const positive = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;
const size = (v: number | null, fallback: number) => (positive(v) ? v : fallback);

/** The text a card drag carries; null when the item does not drag. */
export function catalogDragText(item: CatalogDrag): string | null {
  if (catalogPlaceKind(item) === null) return null;
  return JSON.stringify({
    id: item.id,
    category: item.category,
    subcategory: item.subcategory,
    width: item.width,
    depth: item.depth,
    height: item.height,
    ...(item.name === undefined ? {} : { name: item.name }),
    ...(item.creates == null || item.creates.length === 0 ? {} : { creates: item.creates }),
    ...(item.electrical == null ? {} : { electrical: item.electrical }),
  });
}

// EZD-1609: what the editor hands the drawer's cards so they drag (components/catalog-drawer ProductCard `drag`); the drawer
// itself imports no placement code, so the company catalog page loads none.
export const CATALOG_CARD_DRAG = { type: CATALOG_DRAG_TYPE, text: catalogDragText } as const;

// A catalog item id: the link fields are uuids, so anything else is not placed.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The drag a drop carries; null for anything that is not a draggable card. */
export function readCatalogDrag(text: string): CatalogDrag | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !UUID.test(o.id) || typeof o.category !== 'string') return null;
  const drag: CatalogDrag = {
    id: o.id,
    category: o.category as ItemCategory,
    subcategory: typeof o.subcategory === 'string' ? o.subcategory : null,
    width: num(o.width),
    depth: num(o.depth),
    height: num(o.height),
  };
  const created = createdOf(o.creates);
  if (created !== null) drag.creates = created;
  const electrical = electricalOf(o.electrical);
  if (electrical !== null) drag.electrical = electrical;
  if (typeof o.name === 'string') drag.name = o.name;
  return catalogPlaceKind(drag) === null ? null : drag;
}

// EZD-3034: a creates list of known kinds (anything else reads as none).
function createdOf(v: unknown): { kind: CreatedItemKind }[] | null {
  if (!Array.isArray(v)) return null;
  const out: { kind: CreatedItemKind }[] = [];
  for (const e of v) {
    const kind = (e as { kind?: unknown } | null)?.kind;
    if (!(CREATED_ITEM_KINDS as readonly unknown[]).includes(kind)) return null;
    out.push({ kind: kind as CreatedItemKind });
  }
  return out;
}

function electricalOf(v: unknown): CatalogDrag['electrical'] {
  if (typeof v !== 'object' || v === null) return null;
  const { va, volts, dedicated } = v as Record<string, unknown>;
  const n = num(va);
  if (n === null || n < 0 || (volts !== 120 && volts !== 240) || typeof dedicated !== 'boolean')
    return null;
  return { va: n, volts, dedicated };
}

export type CatalogPlaceContext = {
  // The model, read as objects (cabinet-view modelObjects).
  objects: readonly ModelObject[];
  // The open floor.
  level: string;
  status: ObjectStatus;
  newId: () => string;
  // The plan's zoom, for the snap capture.
  pixelsPerInch: number;
  // The project's highest door and window numbers.
  highs: NumberHighs;
  // EZD-3034: the project's Defaults (mounting heights of created devices); absent reads as the spec's numbers.
  defaults?: Readonly<Record<string, unknown>> | null;
};

export type CatalogPlaced = { changes: Change[]; id: string };

const onLevel = (o: ModelObject, level: string) =>
  'level' in o.data && typeof o.data.level === 'string' && idKey(o.data.level) === idKey(level);

const wallsOn = (objects: readonly ModelObject[], level: string): WallObject[] =>
  objects.filter((o): o is WallObject => o.type === 'wall' && onLevel(o, level));

// The box sub-types a fixture kind snaps to (Settled "The rule behind 'Size snaps...'").
const SNAP_BOXES: Partial<Record<FixtureKind, readonly string[]>> = {
  sink: ['sink_base'],
  cooktop: ['base', 'drawer_base'],
};

const unit = (v: Point): Point => {
  const l = Math.hypot(v.x, v.y);
  return { x: v.x / l, y: v.y / l };
};

// The box under `at` that `kind` snaps to: its centre and the fixture axis that puts the fixture's front at the box's
// front. A footprint's corners run back-start, back-end, front-end, front-start (countertops/trace.ts).
function boxSnap(
  kind: FixtureKind,
  at: Point,
  ctx: CatalogPlaceContext,
): { center: Point; axis: Point } | null {
  const types = SNAP_BOXES[kind];
  if (types === undefined) return null;
  for (const f of cabinetFootprints(ctx.objects, ctx.level)) {
    const box = ctx.objects.find((o) => idKey(o.id) === idKey(f.id));
    if (box === undefined || box.type !== 'cabinet_box') continue;
    if (!types.includes(box.data.attributes.boxType)) continue;
    if (!pointInRing(at, f.outline)) continue;
    const [a, b, c, d] = f.outline as [Point, Point, Point, Point];
    const front = unit({ x: d.x - a.x, y: d.y - a.y });
    return {
      center: { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 },
      // The back lies to the left of the axis, so the axis is the front turned a quarter clockwise.
      axis: { x: 0 - front.y, y: front.x + 0 },
    };
  }
  return null;
}

function placeFixture(
  drag: CatalogDrag,
  kind: FixtureKind,
  at: Point,
  ctx: CatalogPlaceContext,
): CatalogPlaced | null {
  const start = FIXTURE_DEFAULT_SIZES[kind];
  const onBox = boxSnap(kind, at, ctx);
  const center =
    onBox?.center ??
    snap(createWallSnapIndex(wallsOn(ctx.objects, ctx.level)), {
      cursor: at,
      pixelsPerInch: ctx.pixelsPerInch,
      anchor: null,
      referenceDirection: null,
      settings: DEFAULT_SNAP_SETTINGS,
    }).point;
  const data: FixtureData = {
    geometry: { center: { x: center.x, y: center.y }, axis: onBox?.axis ?? facingAxis('down') },
    status: ctx.status,
    level: ctx.level,
    attributes: {
      kind,
      width: size(drag.width, start.width),
      depth: size(drag.depth, start.depth),
      catalogItemId: drag.id,
    },
  };
  const id = ctx.newId();
  // EZD-3034: the items the appliance creates, in the same edit.
  const created =
    drag.creates == null || drag.creates.length === 0
      ? []
      : createdItems({
          appliance: { id, type: 'fixture', data },
          creates: drag.creates,
          electrical: drag.electrical ?? null,
          objects: ctx.objects,
          circuitName: drag.name ?? kind,
          defaults: ctx.defaults ?? null,
          newId: ctx.newId,
          status: ctx.status,
        });
  return {
    id,
    changes: [
      {
        id,
        value: {
          type: 'fixture',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: data as unknown as Record<string, unknown>,
        },
      },
      ...created.map((o): Change => ({
        id: o.id,
        value: {
          type: o.type,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: o.data as unknown as Record<string, unknown>,
        },
      })),
    ],
  };
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// The wall nearest `at` whose body, grown by the snap capture, holds it; null with none that near.
function nearestWall(
  at: Point,
  walls: readonly WallObject[],
  captureIn: number,
): WallObject | null {
  let best: WallObject | null = null;
  let bestD = Infinity;
  for (const w of walls) {
    const { start, end } = w.data.geometry;
    const d = segmentDistance(at, start, end);
    if (d <= w.data.attributes.thickness / 2 + captureIn && d < bestD) {
      best = w;
      bestD = d;
    }
  }
  return best;
}

function placeOpening(
  drag: CatalogDrag,
  kind: 'door' | 'window',
  at: Point,
  ctx: CatalogPlaceContext,
): CatalogPlaced | null {
  const walls = wallsOn(ctx.objects, ctx.level);
  const host = nearestWall(at, walls, SNAP_CAPTURE_PX / ctx.pixelsPerInch);
  if (host === null) return null;
  const start = kind === 'door' ? DEFAULT_DOOR_SIZE : DEFAULT_WINDOW_SIZE;
  const width = size(drag.width, start.width);
  const openings = ctx.objects.filter(
    (o): o is OpeningObject => o.type === 'opening' && onLevel(o, ctx.level),
  );
  const r = openingPreview({ kind, host, walls, openings, point: at, width, flipped: false });
  if (!r.ok) return null;
  const sized = withOpeningSize(r.data, { width, height: size(drag.height, start.height) });
  const id = ctx.newId();
  const placed: OpeningObject = {
    id,
    type: 'opening',
    data: {
      ...sized,
      status: ctx.status,
      attributes: { ...sized.attributes, catalogItemId: drag.id },
    },
  };
  const numbered = numberNewObjects<OpeningObject>([placed], ctx.highs).objects[0]!;
  return { id, changes: [openingChange(numbered)] };
}

// The run on the open floor whose base line, grown by its depth and the snap capture, is nearest `at`.
function runAt(at: Point, ctx: CatalogPlaceContext, depth: number) {
  const captureIn = SNAP_CAPTURE_PX / ctx.pixelsPerInch;
  let best: { id: string; along: number; d: number } | null = null;
  for (const o of ctx.objects) {
    if (o.type !== 'cabinet_run' || !onLevel(o, ctx.level)) continue;
    const view = cabinetView(ctx.objects, ctx.level, o.id);
    if (view === null) continue;
    const { start, axis } = o.data.geometry;
    const total = Math.max(view.summary.total, view.summary.upper.total);
    const end = { x: start.x + axis.x * total, y: start.y + axis.y * total };
    const d = segmentDistance(at, start, end);
    if (d > depth + captureIn || (best !== null && d >= best.d)) continue;
    best = { id: o.id, along: (at.x - start.x) * axis.x + (at.y - start.y) * axis.y, d };
  }
  return best;
}

function placeCabinet(
  drag: CatalogDrag,
  row: LibraryRow,
  at: Point,
  ctx: CatalogPlaceContext,
): CatalogPlaced | null {
  const width = size(drag.width, row.width);
  const depth = size(drag.depth, row.depth);
  const height = size(drag.height, row.height);
  const hit = runAt(at, ctx, depth);
  if (hit === null) return null;
  const view = cabinetView(ctx.objects, ctx.level, hit.id);
  if (view === null) return null;
  const id = ctx.newId();
  const changes = cabinetLibraryInsertChanges(view, row, width, hit.along, id, drag.id);
  if (changes.length === 0) return null;
  // The item's own depth and height (Settled "The placed object takes the item's W × D").
  return {
    id,
    changes: changes.map((c) => {
      if (c.id !== id || c.value === null) return c;
      const data = c.value.data as { attributes: Record<string, unknown> };
      return {
        id,
        value: { ...c.value, data: { ...data, attributes: { ...data.attributes, depth, height } } },
      };
    }),
  };
}

/**
 * The edit a card dropped at model point `at` makes, and the id of the object it places; null when nothing is placed
 * there (a door or window off every wall, a cabinet off every run, a box or opening that does not fit).
 */
export function placeCatalogItem(
  drag: CatalogDrag,
  at: Point,
  ctx: CatalogPlaceContext,
): CatalogPlaced | null {
  const kind = catalogPlaceKind(drag);
  if (kind === null || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return null;
  switch (kind.type) {
    case 'fixture':
      return placeFixture(drag, kind.kind, at, ctx);
    case 'opening':
      return placeOpening(drag, kind.kind, at, ctx);
    case 'cabinet':
      return placeCabinet(drag, kind.row, at, ctx);
  }
}
