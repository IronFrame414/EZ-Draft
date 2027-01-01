// EZD-3109 (2.5D build spec "Takeoff > Building materials": "Headers: one per opening in new walls, sized by opening
// width from a header table"; AC-EZD-3109-1 to -3; vault/build/assumptions/EZD-3109.md): the header lines, from New
// walls only, the same in both scopes (as the stud and plate lines, EZD-3108). One header for each opening that is not
// Demo (door, window, garage door, cased opening) hosted in a New wall. Its size is the first row of the Defaults
// header table (rows in rising width) whose width is at least the opening's width (its nominal width, not the rough
// opening). The spec gives no table and the code book has none to copy, so no size is made up: an opening wider than
// every row, or any opening while the table is empty, goes on one line with no size (key '') that reads as not set
// the way an unset waste factor does (no total, an order count with no value: "Set in Defaults").
// A wall's headers go to the first room (model order, not Demo) whose outline runs along one of its faces, else "Not
// in a room", as the stud and plate lines do. In each room the sized lines come in the table's row order, then the
// not-set line. Pure: no DOM, no Node API.
import type { ModelObject } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { wallLength } from '../walls/wall';
import { roomFacePieces, type TakeoffSettings } from './takeoff';

export const TAKEOFF_HEADER_ITEM = 'headers';

export type TakeoffHeaderLine = {
  roomId: string | null;
  roomName: string | null;
  trade: 'framing';
  item: typeof TAKEOFF_HEADER_ITEM;
  // The header size the table gives; '' when not set.
  key: string;
  unit: 'EA';
  qty: number;
  waste: null;
  // The headers to order; null on the not-set line.
  total: number | null;
  // Null on a sized line; on the not-set line an order count with no value (reads "Set in Defaults").
  count: { unit: 'EA'; value: null } | null;
  // The openings the headers are for.
  sourceIds: string[];
};

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Room = Extract<ModelObject, { type: 'room' }>;

const key = (id: string) => id.toLowerCase();
const notDemo = (o: { data: { status: string } }) => o.data.status !== 'demo';
const NOT_SET = '';

// The size for an opening of `width` inches: the first row whose width is at least it; null when none is.
export function headerSizeFor(table: TakeoffSettings['headerTable'], width: number): string | null {
  const row = (table ?? []).find((r) => r.width >= width - COMPARISON_TOLERANCE_IN);
  return row === undefined ? null : row.size;
}

export function headerTakeoff(
  objects: readonly ModelObject[],
  settings: Pick<TakeoffSettings, 'headerTable'>,
): TakeoffHeaderLine[] {
  const table = settings.headerTable ?? [];
  const rooms = objects.filter((o): o is Room => o.type === 'room' && notDemo(o));
  const walls = objects.filter(
    (o): o is Wall =>
      o.type === 'wall' &&
      o.data.status === 'new' &&
      wallLength(o.data.geometry) > COMPARISON_TOLERANCE_IN,
  );
  const openings = objects.filter((o): o is Opening => o.type === 'opening' && notDemo(o));

  // Per room, the opening ids by size ('' for not set).
  const accs = new Map<Room | null, Map<string, string[]>>();
  for (const w of walls) {
    const hosted = openings.filter((o) => {
      const host = o.data.geometry.hostWallId;
      return host !== null && key(host) === key(w.id);
    });
    if (hosted.length === 0) continue;
    const room = rooms.find((r) => roomFacePieces(r, [w], []).length > 0) ?? null;
    const bySize = accs.get(room) ?? new Map<string, string[]>();
    accs.set(room, bySize);
    for (const o of hosted) {
      const size = headerSizeFor(table, o.data.attributes.width) ?? NOT_SET;
      bySize.set(size, [...(bySize.get(size) ?? []), o.id]);
    }
  }

  const sizes = [...new Set(table.map((r) => r.size)), NOT_SET];
  const out: TakeoffHeaderLine[] = [];
  for (const r of [...rooms, null]) {
    const bySize = accs.get(r);
    if (bySize === undefined) continue;
    for (const size of sizes) {
      const ids = bySize.get(size);
      if (ids === undefined) continue;
      const set = size !== NOT_SET;
      out.push({
        roomId: r?.id ?? null,
        roomName: r?.data.attributes.name ?? null,
        trade: 'framing',
        item: TAKEOFF_HEADER_ITEM,
        key: size,
        unit: 'EA',
        qty: ids.length,
        waste: null,
        total: set ? ids.length : null,
        count: set ? null : { unit: 'EA', value: null },
        sourceIds: ids,
      });
    }
  }
  return out;
}
