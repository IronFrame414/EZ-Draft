// EZD-3087 AC-EZD-3087-1 to -3 (spec additions 2026-12-19-model-2-5d-build-spec.md "Every sheet carries" "Legend on
// discipline sheets: each symbol used on the sheet, its name and count"; ticket "A stacked symbol counts once"): the
// count of each symbol is the number of items drawn with it, each item once.
import { describe, expect, it } from 'vitest';
import type { DEVICE_KINDS, ModelObject } from '@ezdraft/geometry';
import { symbolCounts } from './sheet-key';

const L1 = '11111111-1111-4111-8111-111111111111';
const device = (id: string, kind: (typeof DEVICE_KINDS)[number], x = 0, y = 0): ModelObject => ({
  id,
  type: 'device',
  data: { geometry: { point: { x, y } }, status: 'new', level: L1, attributes: { kind } },
});

describe('EZD-3087 symbol counts', () => {
  it('AC-EZD-3087-1: 5 receptacles, 2 GFCI receptacles, 3 switches and 4 recessed lights count 5, 2, 3 and 4', () => {
    const objects = [
      ...[1, 2, 3, 4, 5].map((n) => device(`r${n}`, 'receptacle_duplex', n * 24)),
      ...[1, 2].map((n) => device(`g${n}`, 'receptacle_gfci', n * 24)),
      ...[1, 2, 3].map((n) => device(`s${n}`, 'switch_single', n * 24)),
      ...[1, 2, 3, 4].map((n) => device(`l${n}`, 'recessed_light', n * 24)),
    ];
    expect(Object.fromEntries(symbolCounts(objects))).toEqual({
      'device.receptacle_duplex': 5,
      'device.receptacle_gfci': 2,
      'device.switch_single': 3,
      'device.recessed_light': 4,
    });
  });

  it('AC-EZD-3087-2: a symbol with no item has no count; one receptacle fewer counts 4', () => {
    const five = [1, 2, 3, 4, 5].map((n) => device(`r${n}`, 'receptacle_duplex', n * 24));
    expect(symbolCounts(five).has('device.switch_single')).toBe(false);
    expect(symbolCounts(five.slice(1)).get('device.receptacle_duplex')).toBe(4);
  });

  it('AC-EZD-3087-3: two items stacked at one spot count one each; an item given twice counts once', () => {
    const outlet = device('a1', 'receptacle_duplex', 48, 48);
    const sw = device('a2', 'switch_single', 48, 48);
    // The same item twice (two marks of one item, or the id in another case) is one item.
    const again = { ...outlet, id: 'A1' };
    expect(Object.fromEntries(symbolCounts([outlet, sw, outlet, again]))).toEqual({
      'device.receptacle_duplex': 1,
      'device.switch_single': 1,
    });
  });
});
