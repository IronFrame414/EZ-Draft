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

// EZD-3104: where a cabinet line's boxes sit, as the takeoff keys it (`B18|north:<wall id>`, `B24|island:<run id>`;
// @ezdraft/geometry takeoffCabinetKey). Read here, not imported, so the screen does not load the takeoff.
const CABINET_WHERE: Readonly<Record<string, MessageKey>> = {
  north: 'office.takeoff.cabinet_where.north',
  south: 'office.takeoff.cabinet_where.south',
  east: 'office.takeoff.cabinet_where.east',
  west: 'office.takeoff.cabinet_where.west',
  island: 'office.takeoff.cabinet_where.island',
  peninsula: 'office.takeoff.cabinet_where.peninsula',
  run: 'office.takeoff.cabinet_where.run',
};

/** A cabinet line key's code and where it sits (null for a key stored before EZD-3104, the code alone). */
export function cabinetKeyParts(key: string): { code: string; where: MessageKey | null } {
  const bar = key.lastIndexOf('|');
  if (bar < 0) return { code: key, where: null };
  const where = key.slice(bar + 1).split(':')[0] ?? '';
  return { code: key.slice(0, bar), where: CABINET_WHERE[where] ?? null };
}

// EZD-3104: a connection line's key is its utility point's kind.
const CONNECTION_KINDS: readonly string[] = ['water', 'drain', 'gas', 'electric'];

// EZD-3111: a box line's key is its box type (@ezdraft/geometry TAKEOFF_BOX_TYPES), read here for the same reason.
const BOX_TYPES: readonly string[] = ['wall', 'ceiling', 'fan_rated', 'floor'];

/**
 * "Floor tile", "Fixture · Sink", "Cabinet · B36", "ACT tile · 2x2"; EZD-2033: "Stair", "Tubular skylight"; EZD-3104:
 * "Cabinet · B18 · North wall", "Connection · Water supply"; EZD-3111: "Wall box".
 */
export function lineLabel(line: TakeoffViewLine, t: T): string {
  if (line.item === 'cabinet' && line.key !== null && line.key !== '') {
    const { code, where } = cabinetKeyParts(line.key);
    const own = `${t(itemKey(line.item))} · ${code}`;
    return where === null ? own : `${own} · ${t(where)}`;
  }
  if (line.item === 'connection' && line.key !== null && CONNECTION_KINDS.includes(line.key))
    return `${t(itemKey(line.item))} · ${t(`office.takeoff.connection.${line.key}` as MessageKey)}`;
  // EZD-3111: a box line is named by its box type alone ("Wall box").
  if (line.item === 'box' && line.key !== null && BOX_TYPES.includes(line.key))
    return t(`office.takeoff.box.${line.key}` as MessageKey);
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
