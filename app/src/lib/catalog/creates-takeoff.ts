import type { TakeoffBoxType } from '@ezdraft/geometry/takeoff';

// EZD-3029 (2.5D model build spec "Model data > Catalog item": "Takeoff items it adds" and "Items it creates on other
// sheets (a dishwasher adds a dedicated circuit and a supply and drain)"; audit decision row "Spec Q8";
// 20261220140000_catalog_item_creates_takeoff.sql): the items a catalog item creates when placed and the takeoff items it
// adds, as the server reads and writes them. Each is null when the item has none. Nothing reads the values yet (placing
// and removing the created items is EZD-3034; the takeoff lines are a takeoff ticket).

// The kinds of item a catalog item creates (decision row "Spec Q8": circuit, water supply, drain, gas, ice maker box).
export const CREATED_KINDS = ['circuit', 'water_supply', 'drain', 'gas', 'ice_maker_box'] as const;
export type CreatedKind = (typeof CREATED_KINDS)[number];

// The units of a takeoff item.
export const TAKEOFF_ITEM_UNITS = ['EA', 'LF', 'SF'] as const;
export type TakeoffItemUnit = (typeof TAKEOFF_ITEM_UNITS)[number];

// The limits (the ticket; the list lengths are also the database checks').
export const CREATES_MAX = 8;
export const TAKEOFF_ITEMS_MAX = 20;
export const TAKEOFF_ITEM_NAME_MAX = 120;

export type CreatedItem = { kind: CreatedKind };

export type CatalogTakeoffItem = {
  /** 1 to 120 characters. */
  name: string;
  unit: TakeoffItemUnit;
  /** Positive. */
  quantity: number;
};

export type CatalogCreatesData = {
  creates: CreatedItem[] | null;
  takeoffItems: CatalogTakeoffItem[] | null;
};

// Field → column, for the reads and the writes.
export const CREATES_DATA_COLUMNS = {
  creates: 'creates',
  takeoffItems: 'takeoff_items',
} as const satisfies Record<keyof CatalogCreatesData, string>;

export type CreatesDataRow = { creates?: unknown; takeoff_items?: unknown };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function createdOf(v: unknown): CreatedItem | null {
  if (!isObject(v) || Object.keys(v).length !== 1) return null;
  return (CREATED_KINDS as readonly unknown[]).includes(v.kind)
    ? { kind: v.kind as CreatedKind }
    : null;
}

function takeoffItemOf(v: unknown): CatalogTakeoffItem | null {
  if (!isObject(v) || Object.keys(v).length !== 3) return null;
  const { name, unit, quantity } = v;
  if (typeof name !== 'string' || name.length < 1 || name.length > TAKEOFF_ITEM_NAME_MAX)
    return null;
  if (!(TAKEOFF_ITEM_UNITS as readonly unknown[]).includes(unit)) return null;
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) return null;
  return { name, unit: unit as TakeoffItemUnit, quantity };
}

// A list reads whole or not at all: one entry outside the shape (written around the server input check) makes it null.
function listOf<T>(v: unknown, max: number, entry: (e: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: T[] = [];
  for (const e of v) {
    const item = entry(e);
    if (item === null) return null;
    out.push(item);
  }
  return out;
}

/** The created items and takeoff items of a stored row, in their saved order (anything outside the shapes reads null). */
export function createsDataOf(row: CreatesDataRow): CatalogCreatesData {
  return {
    creates: listOf(row.creates, CREATES_MAX, createdOf),
    takeoffItems: listOf(row.takeoff_items, TAKEOFF_ITEMS_MAX, takeoffItemOf),
  };
}

// EZD-3111 (2.5D build spec "Takeoff > Building materials": "Electrical boxes: one per device by box type"; the ticket:
// "A catalog item that names its own box type in its takeoff items (EZD-3029) uses that instead";
// vault/build/assumptions/EZD-3111.md): a takeoff item names a box type when its name, trimmed and in any case, is that
// box type's line name (the Takeoff screen's "Wall box", "Ceiling box", "Fan-rated box", "Floor box"). The first such
// item wins; an item naming none leaves the box to the device's host.
export const BOX_TYPE_NAMES = {
  'wall box': 'wall',
  'ceiling box': 'ceiling',
  'fan-rated box': 'fan_rated',
  'floor box': 'floor',
} as const satisfies Readonly<Record<string, TakeoffBoxType>>;

/** The box type a catalog item's takeoff items name, or null for none. */
export function boxTypeOfTakeoffItems(
  items: readonly CatalogTakeoffItem[] | null,
): TakeoffBoxType | null {
  for (const item of items ?? []) {
    const name = item.name.trim().toLowerCase();
    if (Object.hasOwn(BOX_TYPE_NAMES, name))
      return BOX_TYPE_NAMES[name as keyof typeof BOX_TYPE_NAMES];
  }
  return null;
}

/** The takeoff's boxTypeByItem: each catalog item (by lower-case id) whose takeoff items name a box type. */
export function boxTypeByItemOf(
  rows: readonly { id: string; takeoffItems: readonly CatalogTakeoffItem[] | null }[],
): Record<string, TakeoffBoxType> {
  const out: Record<string, TakeoffBoxType> = {};
  for (const row of rows) {
    const t = boxTypeOfTakeoffItems(row.takeoffItems);
    if (t !== null) out[row.id.toLowerCase()] = t;
  }
  return out;
}
