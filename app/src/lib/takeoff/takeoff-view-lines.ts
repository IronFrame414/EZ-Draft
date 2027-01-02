// EZD-1613: one line shape for both sources, the working copy's lines (the takeoff worker) and a sent version's stored
// lines, and its reading. EZD-3113: moved here from takeoff-lines.ts (which re-exports it) so the page's live takeoff
// (lazy/takeoff-screen/live-takeoff.ts) carries no message keys.
export type TakeoffOrder = { readonly unit: string; readonly value: number | null };

export type TakeoffViewLine = {
  /** Room, trade, item and key: the same line in two takeoffs has the same id. */
  readonly id: string;
  readonly roomId: string | null;
  readonly roomName: string | null;
  readonly trade: string;
  readonly item: string;
  readonly key: string | null;
  readonly unit: string;
  readonly qty: number;
  readonly waste: { readonly material: string; readonly pct: number | null } | null;
  readonly total: number | null;
  readonly order: TakeoffOrder | null;
  readonly sourceIds: readonly string[];
  /** EZD-3134: a Selections line's selection name (a stored line's `label`); absent on every other line. */
  readonly name?: string;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const lineId = (l: {
  roomId: string | null;
  trade: string;
  item: string;
  key: string | null;
}): string => `${l.roomId ?? '-'}|${l.trade}|${l.item}|${l.key ?? ''}`;

/**
 * A line from the worker (`count`) or from a stored takeoff (`order`); null when it is not a takeoff line. The stored
 * line is the worker's line with `count` named `order` (EZD-1611c storedTakeoffLine).
 */
export function viewLineOf(raw: unknown): TakeoffViewLine | null {
  if (!isRecord(raw)) return null;
  const trade = str(raw.trade);
  const item = str(raw.item);
  const qty = num(raw.qty);
  if (trade === null || item === null || qty === null) return null;
  const roomId = str(raw.roomId);
  const key = str(raw.key);
  // EZD-3134: the worker's line names its selection in `name`, a stored line in `label`.
  const name = str(raw.name) ?? str(raw.label);
  const w = raw.waste;
  const waste =
    isRecord(w) && typeof w.material === 'string'
      ? { material: w.material, pct: num(w.pct) }
      : null;
  const o = 'order' in raw ? raw.order : raw.count;
  const order =
    isRecord(o) && typeof o.unit === 'string' ? { unit: o.unit, value: num(o.value) } : null;
  const sources = Array.isArray(raw.sourceIds)
    ? raw.sourceIds.filter((s): s is string => typeof s === 'string')
    : [];
  return {
    id: lineId({ roomId, trade, item, key }),
    roomId,
    roomName: str(raw.roomName),
    trade,
    item,
    key,
    unit: str(raw.unit) ?? '',
    qty,
    waste,
    total: num(raw.total),
    order,
    sourceIds: sources,
    ...(name === null ? {} : { name }),
  };
}

export const viewLinesOf = (raw: readonly unknown[]): TakeoffViewLine[] =>
  raw.map(viewLineOf).filter((l): l is TakeoffViewLine => l !== null);

