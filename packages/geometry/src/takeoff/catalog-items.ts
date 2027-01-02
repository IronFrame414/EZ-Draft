// EZD-2242 (2.5D build spec "Model data > Catalog item": "Takeoff items it adds"; spec readiness audit 2027-01-02 R3:
// "add one line per takeoff item (name, unit, quantity times the number placed, Demo left out)"; AC-EZD-2242-1, -2;
// vault/build/assumptions/EZD-2242.md): the takeoff lines a placed catalog item adds.
// - The objects that link a catalog item (`data.attributes.catalogItemId`: cabinets, devices, fixtures, doors and
//   windows) are counted as the other count lines are: Demo never, and in the `new` scope New only (EZD-3097).
// - For each catalog item placed at least once and each of its takeoff items, one line in no room: the takeoff item's
//   name (which labels the line), its unit, and its quantity times the number of the item's objects counted.
// - A takeoff item that names a box type ("Wall box", "Ceiling box", "Fan-rated box", "Floor box") makes no line of its
//   own: its devices count under that box line (EZD-3111 `boxTypeByItem`), so the box is not counted twice.
// - Trade: the first counted object's: Cabinets for a cabinet, Electrical for an electrical or lighting device,
//   Fixtures for anything else.
// The engine reads only the takeoff items it is given, never the database. Pure: no DOM, no Node API.
import { deviceDiscipline } from '../electrical/device-kinds';
import type { ModelObject } from '../schema';
import { roundTenth, takeoffCounted, type TakeoffOptions } from './takeoff';

export const TAKEOFF_ITEM_LINE_UNITS = ['EA', 'LF', 'SF'] as const;
/** A catalog item's takeoff item as the takeoff reads it (EZD-3029 shape). */
export type TakeoffCatalogItem = {
  readonly name: string;
  readonly unit: (typeof TAKEOFF_ITEM_LINE_UNITS)[number];
  readonly quantity: number;
};
/** Each catalog item's takeoff items, by item id (any case). */
export type TakeoffItemsByItem = Readonly<Record<string, readonly TakeoffCatalogItem[]>>;

// The box line names a takeoff item may give (EZD-3111, app/src/lib/catalog/creates-takeoff.ts BOX_TYPE_NAMES).
const BOX_NAMES = new Set(['wall box', 'ceiling box', 'fan-rated box', 'floor box']);
export const takeoffItemNamesBox = (name: string): boolean =>
  BOX_NAMES.has(name.trim().toLowerCase());

export type TakeoffCatalogItemLine = {
  roomId: null;
  roomName: null;
  trade: 'cabinets' | 'electrical' | 'fixtures';
  item: 'catalog_takeoff_item';
  // `<catalog item id, lower case>:<takeoff item index>`.
  key: string;
  // The takeoff item's name, which the line is labelled by.
  name: string;
  unit: TakeoffCatalogItem['unit'];
  qty: number;
  waste: null;
  total: number;
  count: null;
  sourceIds: string[];
};

function tradeOf(o: ModelObject): TakeoffCatalogItemLine['trade'] {
  if (o.type.startsWith('cabinet')) return 'cabinets';
  if (o.type === 'device')
    return deviceDiscipline(o.data.attributes.kind) === 'plumbing' ? 'fixtures' : 'electrical';
  return 'fixtures';
}

const linkOf = (o: ModelObject): string | null => {
  const a = (o.data as { attributes?: unknown }).attributes;
  const id =
    typeof a === 'object' && a !== null ? (a as { catalogItemId?: unknown }).catalogItemId : null;
  return typeof id === 'string' && id !== '' ? id.toLowerCase() : null;
};

/** The catalog item lines, in the order the items are first placed, then the takeoff items' saved order. */
export function catalogItemTakeoff(
  objects: readonly ModelObject[],
  itemsByItem: TakeoffItemsByItem = {},
  opts: TakeoffOptions = {},
): TakeoffCatalogItemLine[] {
  const byId = new Map(Object.entries(itemsByItem).map(([id, list]) => [id.toLowerCase(), list]));
  if (byId.size === 0) return [];
  const counted = takeoffCounted(opts);
  const placed = new Map<string, ModelObject[]>();
  for (const o of objects) {
    const id = linkOf(o);
    if (
      id === null ||
      !byId.has(id) ||
      !('status' in o.data) ||
      !counted(o as { data: { status: string } })
    )
      continue;
    const list = placed.get(id);
    if (list === undefined) placed.set(id, [o]);
    else list.push(o);
  }
  const out: TakeoffCatalogItemLine[] = [];
  for (const [id, objs] of placed) {
    byId.get(id)!.forEach((t, i) => {
      if (takeoffItemNamesBox(t.name)) return;
      const qty = roundTenth(t.quantity * objs.length);
      out.push({
        roomId: null,
        roomName: null,
        trade: tradeOf(objs[0]!),
        item: 'catalog_takeoff_item',
        key: `${id}:${i}`,
        name: t.name,
        unit: t.unit,
        qty,
        waste: null,
        total: qty,
        count: null,
        sourceIds: objs.map((o) => o.id),
      });
    });
  }
  return out;
}
