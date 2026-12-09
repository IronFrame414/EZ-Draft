// EZD-734 (assumptions EZD-734 Settled "Where who signed and when shows"): the Sheets list's tile row line for the tile
// layout sign-off (tile-signoff.ts). Kept apart so the room fields, which word the line with their own messages, do not
// load the Sheets screen's message keys.
import type { MessageKey } from '../../server/messages/catalog';
import type { MessageParams } from '../messages/types';
import { signoffDate, type TileSignoff } from './tile-signoff';

/** The line the Sheets list's tile row shows, or null before any sign-off. */
export function tileSignoffLine(
  s: TileSignoff | null,
): { key: Extract<MessageKey, `office.sheets.tile_${string}`>; params?: MessageParams } | null {
  if (s === null) return null;
  if (s.changed) return { key: 'office.sheets.tile_changed' };
  return { key: 'office.sheets.tile_signed', params: { name: s.printedName, date: signoffDate(s.approvedAt, s.timeZone) } };
}
