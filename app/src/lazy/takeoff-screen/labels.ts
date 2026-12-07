// EZD-1613: a takeoff line's words (Settled "Wording for Josh": line labels and units), shared by the table and the
// inspector.
// EZD-1615: and the CSV's words (takeoffCsvFile).
import {
  itemKey,
  KEY_ONLY_ITEMS,
  keyLabel,
  qtyText,
  tradeKey,
  unitKey,
  type TakeoffViewLine,
} from '../../lib/takeoff/takeoff-lines';
import {
  takeoffCsv,
  takeoffCsvName,
  type TakeoffCsvCosts,
} from '../../lib/takeoff/takeoff-csv';
import type { TakeoffSource } from '../../lib/takeoff/takeoff-ui';
import type { MessageKey } from '../../server/messages/catalog';

export type T = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** "Floor tile", "Fixture · Sink", "Cabinet · B36", "ACT tile · 2x2"; EZD-2033: "Stair", "Tubular skylight". */
export function lineLabel(line: TakeoffViewLine, t: T): string {
  const k = keyLabel(line);
  const named = k === null ? null : 'key' in k ? t(k.key) : k.text;
  if (named !== null && KEY_ONLY_ITEMS.includes(line.item)) return named;
  const own = t(itemKey(line.item));
  if (named === null) return own;
  return `${own} · ${named}`;
}

export const tradeLabel = (trade: string, t: T): string => t(tradeKey(trade));

export const roomLabel = (name: string | null, t: T): string => name ?? t('office.takeoff.no_room');

/** The order count as "12 boxes"; null when the line has none. */
export function orderText(line: TakeoffViewLine, t: T): string | null {
  if (line.order === null || line.order.value === null) return null;
  return `${line.order.value} ${t(unitKey(line.order.unit))}`;
}

export const amountText = (v: number, unit: string, t: T): string =>
  `${qtyText(v, unit)} ${t(unitKey(unit))}`;

export const timeText = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/**
 * EZD-1615 (vault/build/assumptions/EZD-1615.md Settled "Format", "Cost columns", "Wording for Josh"): the shown
 * takeoff's CSV and its file name, "{project} takeoff {source label}.csv". Cost columns only with `costs` (See company
 * costs).
 */
export function takeoffCsvFile(
  input: {
    readonly lines: readonly TakeoffViewLine[];
    readonly source: TakeoffSource;
    readonly projectName: string;
    readonly costs: TakeoffCsvCosts | null;
  },
  t: T,
): { name: string; csv: string } {
  const csv = takeoffCsv(
    input.lines,
    {
      headers: {
        room: t('office.takeoff.group_room'),
        trade: t('office.takeoff.group_trade'),
        item: t('office.takeoff.col.item'),
        source: t('office.takeoff.col.source'),
        qty: t('office.takeoff.col.qty'),
        unit: t('office.takeoff.col.unit'),
        waste: t('office.takeoff.col.waste_pct'),
        total: t('office.takeoff.col.total'),
        order: t('office.takeoff.col.order'),
        unitCost: t('office.takeoff.col.each'),
        cost: t('office.takeoff.col.cost'),
      },
      room: (name) => roomLabel(name, t),
      trade: (trade) => tradeLabel(trade, t),
      item: (line) => lineLabel(line, t),
      source: (line) => t('office.takeoff.objects', { count: line.sourceIds.length }),
      unit: (unit) => t(unitKey(unit)),
      order: (line) => orderText(line, t),
    },
    input.costs,
  );
  const source =
    input.source.kind === 'live' ? t('office.takeoff.csv_live') : input.source.label;
  const name = takeoffCsvName(
    t('office.takeoff.csv_file', { project: input.projectName, source }),
  );
  return { name, csv };
}
