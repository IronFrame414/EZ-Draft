// EZD-3084 (2.5D build spec "Stacked symbols on flattened sheets", rules 1 to 4; AC-EZD-3084-1 to -4): expected
// drawn offsets are the acceptance criteria's own numbers and hand-worked from the 10" rule.
import { describe, expect, it } from 'vitest';
import { STACKED_SYMBOL_SPACING_IN, stackedSymbolOffsets, type WallSymbolPlacement } from './index';

const WALL = 240;
const drawn = (symbols: WallSymbolPlacement[], length = WALL) =>
  stackedSymbolOffsets(symbols, length).map((s) => [s.id, s.drawnOffset, s.leader]);

describe('EZD-3084 stackedSymbolOffsets', () => {
  it('spaces symbols at 10"', () => {
    expect(STACKED_SYMBOL_SPACING_IN).toBe(10);
  });

  it('AC-EZD-3084-1: two at 40" draw at 40" and 50"; only the second has a leader, from 40"', () => {
    expect(drawn([{ id: 'a', offset: 40 }, { id: 'b', offset: 40 }])).toEqual([
      ['a', 40, null],
      ['b', 50, { from: 40, to: 50 }],
    ]);
  });

  it('AC-EZD-3084-1: 40", 44" and 48" draw at 40", 50" and 60" with leaders on the second and third', () => {
    const out = stackedSymbolOffsets(
      [
        { id: 'a', offset: 40 },
        { id: 'b', offset: 44 },
        { id: 'c', offset: 48 },
      ],
      WALL,
    );
    expect(out).toEqual([
      { id: 'a', offset: 40, drawnOffset: 40, leader: null },
      { id: 'b', offset: 44, drawnOffset: 50, leader: { from: 44, to: 50 } },
      { id: 'c', offset: 48, drawnOffset: 60, leader: { from: 48, to: 60 } },
    ]);
  });

  it('AC-EZD-3084-2: 40" and 60" draw unchanged with no leader', () => {
    expect(drawn([{ id: 'a', offset: 40 }, { id: 'b', offset: 60 }])).toEqual([
      ['a', 40, null],
      ['b', 60, null],
    ]);
  });

  it('AC-EZD-3084-2: 40" and 50", exactly 10" apart, draw unchanged', () => {
    expect(drawn([{ id: 'a', offset: 40 }, { id: 'b', offset: 50 }])).toEqual([
      ['a', 40, null],
      ['b', 50, null],
    ]);
  });

  it('AC-EZD-3084-3: on a 120" wall, two at 116" draw at 110" and 120" with leaders to 116"', () => {
    expect(drawn([{ id: 'a', offset: 116 }, { id: 'b', offset: 116 }], 120)).toEqual([
      ['a', 110, { from: 116, to: 110 }],
      ['b', 120, { from: 116, to: 120 }],
    ]);
  });

  it('shifting back at the wall end keeps 10" from an earlier symbol (105", 116", 116" on 120" -> 100", 110", 120")', () => {
    expect(drawn([{ id: 'a', offset: 105 }, { id: 'b', offset: 116 }, { id: 'c', offset: 116 }], 120)).toEqual([
      ['a', 100, { from: 105, to: 100 }],
      ['b', 110, { from: 116, to: 110 }],
      ['c', 120, { from: 116, to: 120 }],
    ]);
  });

  it('a group that fits before the inside end is not shifted (100" and 105" on 120" -> 100" and 110")', () => {
    expect(drawn([{ id: 'a', offset: 100 }, { id: 'b', offset: 105 }], 120)).toEqual([
      ['a', 100, null],
      ['b', 110, { from: 105, to: 110 }],
    ]);
  });

  it('only symbols on the same crowded run move; a far symbol stays put', () => {
    expect(drawn([{ id: 'a', offset: 10 }, { id: 'b', offset: 12 }, { id: 'c', offset: 80 }])).toEqual([
      ['a', 10, null],
      ['b', 20, { from: 12, to: 20 }],
      ['c', 80, null],
    ]);
  });

  it('returns nothing for no symbols and the symbol itself for one', () => {
    expect(stackedSymbolOffsets([], 120)).toEqual([]);
    expect(drawn([{ id: 'a', offset: 30 }])).toEqual([['a', 30, null]]);
  });

  it('AC-EZD-3084-4: the input array and its objects are unchanged after the call', () => {
    const input: WallSymbolPlacement[] = [
      { id: 'c', offset: 116 },
      { id: 'a', offset: 116 },
      { id: 'b', offset: 105 },
    ];
    const before = structuredClone(input);
    const refs = [...input];
    stackedSymbolOffsets(input, 120);
    expect(input).toEqual(before);
    input.forEach((s, i) => expect(s).toBe(refs[i]));
  });

  it('AC-EZD-3084-4: the same input in any order gives the same output (ties broken by id)', () => {
    const symbols: WallSymbolPlacement[] = [
      { id: 'b', offset: 40 },
      { id: 'a', offset: 40 },
      { id: 'c', offset: 44 },
      { id: 'd', offset: 116 },
    ];
    const orders = [
      [0, 1, 2, 3],
      [3, 2, 1, 0],
      [1, 3, 0, 2],
      [2, 0, 3, 1],
    ];
    const expected = [
      { id: 'a', offset: 40, drawnOffset: 40, leader: null },
      { id: 'b', offset: 40, drawnOffset: 50, leader: { from: 40, to: 50 } },
      { id: 'c', offset: 44, drawnOffset: 60, leader: { from: 44, to: 60 } },
      { id: 'd', offset: 116, drawnOffset: 116, leader: null },
    ];
    for (const order of orders) {
      expect(stackedSymbolOffsets(order.map((i) => symbols[i]), 120)).toEqual(expected);
    }
  });
});
