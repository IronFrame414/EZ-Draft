// EZD-3105 (2.5D build spec "Finish and fixture quantities": "Demo: demo wall length and area, demo openings and
// items"; AC-EZD-3105-2; wording for Josh, vault/build/assumptions/EZD-3105.md): the Takeoff screen names the Demo
// group's lines from the screen's own messages, puts the group last, and prices no Demo line.
import { describe, expect, it } from 'vitest';
import {
  groupLines,
  lineItemId,
  tradeRows,
  type TakeoffViewLine,
} from '../../lib/takeoff/takeoff-lines';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { lineLabel, tradeLabel, type T } from './labels';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['takeoff-screen'];
const sent = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
) as Record<string, unknown>;
// Only the words the screen is sent: a key it is not sent reads back as itself.
const t: T = (key) => (typeof sent[key] === 'string' ? (sent[key] as string) : key);

const line = (
  trade: string,
  item: string,
  key: string | null,
  unit = 'EA',
  sourceIds: string[] = ['b1'],
): TakeoffViewLine => ({
  id: `k|${trade}|${item}|${key ?? ''}`,
  roomId: 'k',
  roomName: 'Kitchen',
  trade,
  item,
  key,
  unit,
  qty: 1,
  waste: null,
  total: 1,
  order: null,
  sourceIds,
});

describe('EZD-3105 demo lines on the Takeoff screen', () => {
  it('names the demo wall, opening and item lines', () => {
    expect(lineLabel(line('demo', 'demo_wall_length', '', 'LF'), t)).toBe('Demo wall length');
    expect(lineLabel(line('demo', 'demo_wall_area', '', 'SF'), t)).toBe('Demo wall area');
    expect(lineLabel(line('demo', 'demo_opening', 'door'), t)).toBe('Demo opening · Door');
    expect(lineLabel(line('demo', 'demo_opening', 'window'), t)).toBe('Demo opening · Window');
    expect(lineLabel(line('demo', 'demo_item', 'cabinet:B24'), t)).toBe('Demo item · B24');
    expect(lineLabel(line('demo', 'demo_item', 'fixture:sink'), t)).toBe('Demo item · Sink');
    expect(lineLabel(line('demo', 'demo_item', 'device:recessed_light'), t)).toBe(
      'Demo item · Recessed light',
    );
    expect(tradeLabel('demo', t)).toBe('Demo');
  });

  it('puts the Demo group after every other trade', () => {
    const lines = [
      line('demo', 'demo_item', 'cabinet:B24'),
      line('ceiling', 'act_tile', '2x2'),
      line('cabinets', 'cabinet', 'B24'),
    ];
    expect(groupLines(lines, 'trade').map((g) => g.trade)).toEqual(['cabinets', 'ceiling', 'demo']);
    expect(tradeRows(lines).map((r) => r.trade)).toEqual(['cabinets', 'ceiling', 'demo']);
  });

  it('reads no catalog item (so no cost) for a Demo line', () => {
    const objectOf = () => ({ data: { attributes: { catalogItemId: 'ITEM-1' } } });
    expect(lineItemId(line('cabinets', 'cabinet', 'B24'), objectOf)).toBe('item-1');
    expect(lineItemId(line('demo', 'demo_item', 'cabinet:B24'), objectOf)).toBeNull();
    expect(lineItemId(line('demo', 'demo_opening', 'door'), objectOf)).toBeNull();
  });
});
