// EZD-3109 (2.5D build spec "Takeoff > Building materials": Headers row; ticket spec_ref "counted on a line with no
// size that reads as not set, the way an unset waste factor does today"; wording for Josh,
// vault/build/assumptions/EZD-3109.md): the Takeoff screen names a header line by its size, the not-set line reads
// "Set in Defaults" in its order column and has no total, and no header line is priced from its openings' items.
import { describe, expect, it } from 'vitest';
import { lineItemId, viewLineOf } from '../../lib/takeoff/takeoff-lines';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { lineLabel, orderText, type T } from './labels';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['takeoff-screen'];
const sent = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
) as Record<string, unknown>;
// Only the words the screen is sent: a key it is not sent reads back as itself.
const t: T = (key) => (typeof sent[key] === 'string' ? (sent[key] as string) : key);

// The header lines as the takeoff gives them (@ezdraft/geometry headerTakeoff).
const sized = viewLineOf({
  roomId: 'k',
  roomName: 'Kitchen',
  trade: 'framing',
  item: 'headers',
  key: '2-2x10',
  unit: 'EA',
  qty: 2,
  waste: null,
  total: 2,
  count: null,
  sourceIds: ['d1', 'w1'],
})!;
const notSet = viewLineOf({
  roomId: 'k',
  roomName: 'Kitchen',
  trade: 'framing',
  item: 'headers',
  key: '',
  unit: 'EA',
  qty: 3,
  waste: null,
  total: null,
  count: { unit: 'EA', value: null },
  sourceIds: ['d1', 'w1', 'c1'],
})!;

describe('EZD-3109 header lines on the Takeoff screen', () => {
  it('names a sized line by its size and the not-set line as Headers alone', () => {
    expect(lineLabel(sized, t)).toBe('Headers · 2-2x10');
    expect(lineLabel(notSet, t)).toBe('Headers');
    expect(sized.id).not.toBe(notSet.id);
  });

  it('the not-set line has no total and an order count with no value, as an unset waste factor does', () => {
    expect(sized.total).toBe(2);
    expect(orderText(sized, t)).toBeNull();
    expect(sized.order).toBeNull();
    expect(notSet.total).toBeNull();
    // The Takeoff table shows "Set in Defaults" for an order with no value (TakeoffTable.tsx).
    expect(notSet.order).toEqual({ unit: 'EA', value: null });
    expect(orderText(notSet, t)).toBeNull();
    expect(t('office.takeoff.set_in_defaults')).toBe('Set in Defaults');
  });

  it('reads no catalog item (so no cost) from the doors and windows of a header line', () => {
    const objectOf = () => ({ data: { attributes: { catalogItemId: 'DOOR-ITEM' } } });
    expect(lineItemId(sized, objectOf)).toBeNull();
    expect(lineItemId(notSet, objectOf)).toBeNull();
  });
});
