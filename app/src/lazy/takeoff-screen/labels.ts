// EZD-1613: a takeoff line's words (Settled "Wording for Josh": line labels and units), shared by the table and the
// inspector.
import {
  itemKey,
  keyLabel,
  qtyText,
  tradeKey,
  unitKey,
  type TakeoffViewLine,
} from '../../lib/takeoff/takeoff-lines';
import type { MessageKey } from '../../server/messages/catalog';

export type T = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** "Floor tile", "Fixture · Sink", "Cabinet · B36", "ACT tile · 2x2". */
export function lineLabel(line: TakeoffViewLine, t: T): string {
  const k = keyLabel(line);
  const own = t(itemKey(line.item));
  if (k === null) return own;
  return `${own} · ${'key' in k ? t(k.key) : k.text}`;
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
