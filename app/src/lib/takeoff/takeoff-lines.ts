// EZD-1613 (S19 Takeoff: Controls "Group by Room / Trade", "Line row", "Waste factor input per material"; Data shown;
// States; vault/build/assumptions/EZD-1613.md Settled "Source picker", "Line click", "Unit cost and Cost columns",
// "States", "Wording for Josh"): the Takeoff screen's answers, shared by its table, its left panel part and its
// inspector. No React, no DOM.
// - One line shape for both sources: the working copy's lines (the takeoff worker, @ezdraft/geometry/takeoff) and a
//   sent version's stored lines (EZD-1611c StoredTakeoffLine, read through /api/projects/[id]/takeoff).
// - Each line's label and unit text by message key (the line labels and units of the Settled wording row).
// - Grouping by room (model order, "Not in a room" last) or by trade, and the room and trade filters.
// - The waste materials the owner has not entered ("{n} materials have no waste factor.").
// - The "{n} lines differ from {label}" count: lines compared by room, trade and item (and key) on their totals.
// - The line's catalog item (from its source objects) and its cost, for members with See company costs only.
import type { MessageKey } from '../../server/messages/catalog';

// EZD-3113: the line shape and its reading, in their own file with no message keys, so the page's live takeoff reads
// them without this file's words.
import {
  lineId,
  viewLineOf,
  viewLinesOf,
  type TakeoffOrder,
  type TakeoffViewLine,
} from './takeoff-view-lines';

export { lineId, viewLineOf, viewLinesOf, type TakeoffOrder, type TakeoffViewLine };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The trades in the table's order (09i formulas table, then 1611b and 1611c). */
export const TAKEOFF_TRADES = [
  // EZD-3098: floor area and flooring.
  'flooring',
  'tile',
  'drywall',
  'paint',
  'trim',
  'countertops',
  'cabinets',
  'fixtures',
  'electrical',
  'ceiling',
  // EZD-3108: the stud and plate lines for New walls.
  'framing',
  // EZD-3134: the Selections group (zone, tile and material lines).
  'selections',
  // EZD-3105: the Demo group, last.
  'demo',
] as const;

export const tradeKey = (trade: string): MessageKey =>
  `office.takeoff.trade.${trade}` as MessageKey;

/** EZD-2033: the items whose key label is the whole line label (no "{item} · " before it). */
// EZD-2242: and a catalog takeoff item line, named by its takeoff item's name alone ("Trim kit").
export const KEY_ONLY_ITEMS: readonly string[] = ['code_object', 'catalog_takeoff_item'];

/** The line's own label (Settled wording "line labels"). */
export const itemKey = (item: string): MessageKey => `office.takeoff.item.${item}` as MessageKey;

/**
 * What names the line after its label: a cabinet's code, a fixture's or a device's kind, a wire's circuit, an ACT
 * grid's module, a phase 57 object's type or kind (EZD-2033, its whole label). Kinds read the fixture and device words the inspector already uses; null for none.
 */
export function keyLabel(
  line: Pick<TakeoffViewLine, 'item' | 'key'> & { readonly name?: string | undefined },
): { readonly key: MessageKey } | { readonly text: string } | null {
  // EZD-3134: a Selections line's key is ids (its wall, face and zone, or its selection); its selection's name names it.
  // EZD-2242: a catalog takeoff item line's key is ids (its catalog item and the item's index); its name names it.
  if (line.item.startsWith('selection_') || line.item === 'catalog_takeoff_item')
    return line.name === undefined || line.name === '' ? null : { text: line.name };
  if (line.key === null || line.key === '') return null;
  // EZD-3102: a backsplash line's key is its wall's id and face, which tells lines apart but names nothing.
  if (line.item === 'backsplash') return null;
  if (line.item === 'fixture') return { key: `office.fixtures.kind.${line.key}` as MessageKey };
  // EZD-2033: a phase 57 object's line is named by its type or kind alone ("Stair", "Tubular skylight").
  if (line.item === 'code_object')
    return { key: `office.takeoff.object.${line.key}` as MessageKey };
  if (line.item === 'device') return { key: `office.fixtures.detail.${line.key}` as MessageKey };
  // EZD-3105: a demo opening's key is its opening kind; a demo item's is `cabinet:<code>`, `fixture:<kind>` or
  // `device:<kind>` (@ezdraft/geometry takeoffDemoItemKey), named as the cabinet, fixture and device lines are.
  if (line.item === 'demo_opening')
    return { key: `office.takeoff.opening.${line.key}` as MessageKey };
  if (line.item === 'demo_item') {
    const colon = line.key.indexOf(':');
    const type = line.key.slice(0, colon);
    const what = line.key.slice(colon + 1);
    if (type === 'fixture') return keyLabel({ item: 'fixture', key: what });
    if (type === 'device') return keyLabel({ item: 'device', key: what });
    return { text: colon < 0 ? line.key : what };
  }
  return { text: line.key };
}

/** The unit's text key (Settled wording "units"). */
export function unitKey(unit: string): MessageKey {
  switch (unit) {
    case 'SF':
      return 'office.takeoff.unit.sf';
    case 'LF':
      return 'office.takeoff.unit.lf';
    case 'boxes':
      return 'office.takeoff.unit.boxes';
    case 'sheets':
      return 'office.takeoff.unit.sheets';
    case 'gallons':
      return 'office.takeoff.unit.gal';
    case 'pieces':
      return 'office.takeoff.unit.pcs';
    default:
      return 'office.takeoff.unit.ea';
  }
}

export type GroupBy = 'room' | 'trade';

export type TakeoffFilter = {
  /** The room shown alone; undefined: all rooms; null: "Not in a room". */
  readonly room?: string | null;
  /** The trades left out (unticked). */
  readonly hiddenTrades: ReadonlySet<string>;
};

export const filterLines = (
  lines: readonly TakeoffViewLine[],
  f: TakeoffFilter,
): TakeoffViewLine[] =>
  lines.filter(
    (l) => (f.room === undefined || l.roomId === f.room) && !f.hiddenTrades.has(l.trade),
  );

export type TakeoffGroup = {
  /** `room:<id>`, `room:-` for "Not in a room", or `trade:<trade>`. */
  readonly id: string;
  readonly kind: GroupBy;
  /** The room's name (null: "Not in a room") or the trade. */
  readonly roomName: string | null;
  readonly trade: string | null;
  readonly lines: readonly TakeoffViewLine[];
  /** Under a room, its lines by trade; under a trade, by room. */
  readonly parts: readonly {
    readonly id: string;
    readonly label: string | null;
    readonly lines: readonly TakeoffViewLine[];
  }[];
};

const tradeRank = (t: string) => {
  const i = (TAKEOFF_TRADES as readonly string[]).indexOf(t);
  return i < 0 ? TAKEOFF_TRADES.length : i;
};

/** Rooms in the lines' order (the takeoff lists rooms in model order, "Not in a room" last). */
function roomsOf(lines: readonly TakeoffViewLine[]): { id: string | null; name: string | null }[] {
  const out: { id: string | null; name: string | null }[] = [];
  for (const l of lines)
    if (!out.some((r) => r.id === l.roomId)) out.push({ id: l.roomId, name: l.roomName });
  return [...out.filter((r) => r.id !== null), ...out.filter((r) => r.id === null)];
}

export function groupLines(lines: readonly TakeoffViewLine[], by: GroupBy): TakeoffGroup[] {
  if (by === 'room') {
    return roomsOf(lines).map((r) => {
      const own = lines.filter((l) => l.roomId === r.id);
      const trades = [...new Set(own.map((l) => l.trade))].sort(
        (a, b) => tradeRank(a) - tradeRank(b),
      );
      return {
        id: `room:${r.id ?? '-'}`,
        kind: 'room',
        roomName: r.name,
        trade: null,
        lines: own,
        parts: trades.map((t) => ({
          id: `room:${r.id ?? '-'}|${t}`,
          label: t,
          lines: own.filter((l) => l.trade === t),
        })),
      };
    });
  }
  const trades = [...new Set(lines.map((l) => l.trade))].sort(
    (a, b) => tradeRank(a) - tradeRank(b),
  );
  return trades.map((t) => {
    const own = lines.filter((l) => l.trade === t);
    return {
      id: `trade:${t}`,
      kind: 'trade',
      roomName: null,
      trade: t,
      lines: own,
      parts: roomsOf(own).map((r) => ({
        id: `trade:${t}|${r.id ?? '-'}`,
        label: r.name,
        lines: own.filter((l) => l.roomId === r.id),
      })),
    };
  });
}

/** The left panel's room rows: each room's floor SF (its floor tile line's quantity, when it has one) and line count. */
export function roomRows(
  lines: readonly TakeoffViewLine[],
): { id: string | null; name: string | null; sf: number | null; count: number }[] {
  return roomsOf(lines).map((r) => {
    const own = lines.filter((l) => l.roomId === r.id);
    const floor = own.find((l) => l.item === 'floor_tile');
    return { id: r.id, name: r.name, sf: floor?.qty ?? null, count: own.length };
  });
}

/** The left panel's trade rows, table order, with each trade's line count. */
export function tradeRows(lines: readonly TakeoffViewLine[]): { trade: string; count: number }[] {
  const trades = [...new Set(lines.map((l) => l.trade))].sort(
    (a, b) => tradeRank(a) - tradeRank(b),
  );
  return trades.map((trade) => ({ trade, count: lines.filter((l) => l.trade === trade).length }));
}

/** The waste materials a line uses whose percent the owner has not entered, each once, in line order. */
export function missingWaste(lines: readonly TakeoffViewLine[]): string[] {
  const out: string[] = [];
  for (const l of lines)
    if (l.waste !== null && l.waste.pct === null && !out.includes(l.waste.material))
      out.push(l.waste.material);
  return out;
}

/**
 * Settled "Source picker": the lines that differ between two takeoffs, compared by room, trade and item (and key) on
 * their totals (the total with waste, else the quantity). A line in only one of them counts once.
 */
export function differingLines(
  a: readonly TakeoffViewLine[],
  b: readonly TakeoffViewLine[],
): number {
  const amount = (l: TakeoffViewLine) => l.total ?? l.qty;
  const mapOf = (ls: readonly TakeoffViewLine[]) => {
    const m = new Map<string, number>();
    for (const l of ls) m.set(l.id, (m.get(l.id) ?? 0) + amount(l));
    return m;
  };
  const ma = mapOf(a);
  const mb = mapOf(b);
  let n = 0;
  for (const [id, v] of ma) if (!mb.has(id) || Math.abs(mb.get(id)! - v) > 1e-9) n += 1;
  for (const id of mb.keys()) if (!ma.has(id)) n += 1;
  return n;
}

/** An object as the model store holds it: its data's attributes may name a catalog item. */
export type ObjectLike = { readonly data: Readonly<Record<string, unknown>> };

const attributesOf = (o: ObjectLike | undefined): Record<string, unknown> | null => {
  const a = o?.data.attributes;
  return isRecord(a) ? a : null;
};

/**
 * Settled "Unit cost and Cost columns": the catalog item a line is for, read from its source objects: a floor tile
 * line's room floor finish, an ACT tile line's room ceiling finish, else each source's own catalog item (fixtures,
 * cabinets, doors and windows). One item across the sources gives it; none, or more than one, gives null ("—").
 */
export function lineItemId(
  line: Pick<TakeoffViewLine, 'item' | 'sourceIds'>,
  objectOf: (id: string) => ObjectLike | undefined,
): string | null {
  // EZD-3101: the countertop length and area lines list the cabinets under the counter, whose catalog items are not
  // the counter's, so no item (and no cost) is read from them.
  // EZD-3102: the backsplash line lists the same cabinets, so it takes no item or cost from them either.
  // EZD-3105: a Demo line is work to take out, not an item to buy, so it reads no catalog item (and no cost).
  // EZD-3108: the stud and plate lines list the walls they are framed for, whose catalog items are not the lumber's.
  // EZD-3109: the header lines list the openings they span, whose catalog items are the doors' and windows', not the
  // header's.
  // EZD-3111: a box line lists the devices it holds, whose catalog items are the devices', not the box's.
  if (
    line.item === 'countertop_length' ||
    line.item === 'countertop_area' ||
    line.item === 'backsplash' ||
    line.item.startsWith('demo_') ||
    line.item === 'studs' ||
    line.item === 'plates' ||
    line.item === 'headers' ||
    line.item === 'box' ||
    // EZD-3134 (AC-EZD-3134-4): a Selections line carries no price, so it reads no catalog item and no cost.
    line.item.startsWith('selection_') ||
    // EZD-2242: a catalog takeoff item line lists the objects that add it, whose catalog item is theirs, not the
    // takeoff item's (a trim kit is not the light), so it reads no catalog item and no cost.
    line.item === 'catalog_takeoff_item'
  )
    return null;
  const field =
    line.item === 'floor_tile'
      ? 'floorFinishItemId'
      : line.item === 'act_tile'
        ? 'ceilingFinishItemId'
        : 'catalogItemId';
  const found = new Set<string>();
  for (const id of line.sourceIds) {
    const v = attributesOf(objectOf(id))?.[field];
    if (typeof v === 'string' && v !== '') found.add(v.toLowerCase());
  }
  return found.size === 1 ? [...found][0]! : null;
}

/** The quantity a line is bought in: its order count, else its total, else its quantity (no waste on the line). */
export function costQuantity(line: TakeoffViewLine): number | null {
  if (line.waste !== null && line.waste.pct === null) return null;
  if (line.order !== null && line.order.value !== null) return line.order.value;
  return line.total ?? line.qty;
}

/** Cost = order (or total) × unit cost, to the cent; null when either is missing. */
export function lineCost(line: TakeoffViewLine, unitCost: number | null): number | null {
  const q = costQuantity(line);
  if (q === null || unitCost === null) return null;
  return Math.round(q * unitCost * 100) / 100;
}

export const moneyText = (v: number): string =>
  `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Quantities as the board shows them: one decimal for SF and LF, whole for counts. */
export const qtyText = (v: number, unit: string): string =>
  unit === 'SF' || unit === 'LF' ? v.toFixed(1) : String(Math.round(v));
