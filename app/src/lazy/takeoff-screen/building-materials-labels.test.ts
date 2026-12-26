// EZD-3108 (2.5D build spec "Takeoff > Building materials": Studs and Plates rows; wording for Josh,
// vault/build/assumptions/EZD-3108.md): the Takeoff screen names the stud and plate lines from the screen's own
// messages, puts the Framing trade before Demo, and prices no stud or plate line from its walls.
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

const line = (trade: string, item: string, key: string | null, unit = 'EA'): TakeoffViewLine => ({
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
  sourceIds: ['w1'],
});

describe('EZD-3108 stud and plate lines on the Takeoff screen', () => {
  it('names the stud and plate lines and their trade', () => {
    expect(lineLabel(line('framing', 'studs', ''), t)).toBe('Studs');
    expect(lineLabel(line('framing', 'plates', '', 'LF'), t)).toBe('Plates');
    expect(tradeLabel('framing', t)).toBe('Framing');
  });

  it('puts Framing after Ceiling and before Demo', () => {
    const lines = [
      line('demo', 'demo_wall_length', '', 'LF'),
      line('framing', 'studs', ''),
      line('ceiling', 'act_tile', '2x2'),
    ];
    expect(groupLines(lines, 'trade').map((g) => g.trade)).toEqual(['ceiling', 'framing', 'demo']);
    expect(tradeRows(lines).map((r) => r.trade)).toEqual(['ceiling', 'framing', 'demo']);
  });

  it('reads no catalog item (so no cost) from the walls of a stud or plate line', () => {
    const objectOf = () => ({ data: { attributes: { catalogItemId: 'WALL-ITEM' } } });
    expect(lineItemId(line('framing', 'studs', ''), objectOf)).toBeNull();
    expect(lineItemId(line('framing', 'plates', '', 'LF'), objectOf)).toBeNull();
  });
});
