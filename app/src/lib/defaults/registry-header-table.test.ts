// EZD-3109 (2.5D build spec "Takeoff > Building materials": "Headers: one per opening in new walls, sized by opening
// width from a header table"; AC-EZD-3109-4; vault/build/assumptions/EZD-3109.md): the header table is a company
// Defaults value, empty (Not set) until the owner enters it; its rows must be in rising width and each needs a size.
import { LENGTH_REFUSED_MESSAGE_KEY } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { HEADER_TABLE_KEY, PER_PROJECT_KEYS, STORABLE_KEYS, defaultRow } from './registry';
import {
  checkValue,
  effectiveDefaults,
  formValueOf,
  headerFormProblem,
  headerTableProblem,
  parseFormValue,
} from './values';

const row = defaultRow(HEADER_TABLE_KEY)!;
const TABLE = [
  { width: 36, size: 'A' },
  { width: 72, size: 'B' },
];

describe('EZD-3109 the header table Defaults row', () => {
  it('is a company value with no default, so it reads Not set until entered', () => {
    expect(row).toMatchObject({
      group: 'walls',
      type: 'header_table',
      default: null,
      perProject: false,
    });
    expect(STORABLE_KEYS).toContain(HEADER_TABLE_KEY);
    expect(PER_PROJECT_KEYS).not.toContain(HEADER_TABLE_KEY);
    expect(effectiveDefaults({}).header_table).toBeNull();
    expect(effectiveDefaults({ header_table: TABLE }).header_table).toEqual(TABLE);
  });

  it('stores rows in rising width, each with a size', () => {
    expect(checkValue(row, TABLE)).toEqual({ ok: true });
    expect(checkValue(row, [{ width: 30.0625, size: '2-2x6' }])).toEqual({ ok: true });
    expect(headerTableProblem([{ width: 36, size: '' }])).toBe('size');
    expect(headerTableProblem([{ width: 36, size: '  ' }])).toBe('size');
    expect(headerTableProblem([TABLE[1], TABLE[0]])).toBe('rising');
    // Equal widths are not rising: the second row could never be used.
    expect(headerTableProblem([TABLE[0], { width: 36, size: 'C' }])).toBe('rising');
    for (const bad of [
      [],
      {},
      'A',
      [{ width: 0, size: 'A' }],
      [{ width: 36.01, size: 'A' }],
      [{ width: '36', size: 'A' }],
      [{ width: 36, size: 'A', note: 'x' }],
      [{ width: 36, size: ' A' }],
      [{ width: 36, size: 'x'.repeat(41) }],
    ])
      expect(checkValue(row, bad).ok, JSON.stringify(bad)).toBe(false);
    // A stored value that does not pass reads as Not set.
    expect(effectiveDefaults({ header_table: [TABLE[1], TABLE[0]] }).header_table).toBeNull();
  });

  it('the form shows each row as a length and a size, and reads it back', () => {
    const form = formValueOf(row, TABLE);
    expect(form).toEqual([
      { width: '3\' 0"', size: 'A' },
      { width: '6\' 0"', size: 'B' },
    ]);
    expect(parseFormValue(row, form)).toEqual({ ok: true, value: TABLE });
    expect(formValueOf(row, null)).toEqual([]);
    // Inches typed plainly; spaces round a size are dropped; a blank line is left out; no rows clears the table.
    expect(
      parseFormValue(row, [
        { width: '36', size: ' A ' },
        { width: '', size: '' },
        { width: '72', size: 'B' },
      ]),
    ).toEqual({ ok: true, value: TABLE });
    expect(parseFormValue(row, [])).toEqual({ ok: true, value: null });
    expect(parseFormValue(row, [{ width: ' ', size: '' }])).toEqual({ ok: true, value: null });
  });

  it('AC-EZD-3109-4: a row with no size, or widths not rising, is refused and its problem named', () => {
    const noSize = [{ width: '36', size: '' }];
    expect(parseFormValue(row, noSize).ok).toBe(false);
    expect(headerFormProblem(noSize)).toBe('size');
    const falling = [
      { width: '72', size: 'B' },
      { width: '36', size: 'A' },
    ];
    expect(parseFormValue(row, falling).ok).toBe(false);
    expect(headerFormProblem(falling)).toBe('rising');
    // A width that is not a length is refused with the length message.
    expect(parseFormValue(row, [{ width: 'wide', size: 'A' }])).toEqual({
      ok: false,
      messageKey: LENGTH_REFUSED_MESSAGE_KEY,
    });
    expect(headerFormProblem([{ width: 'wide', size: 'A' }])).toBeNull();
    expect(headerFormProblem([{ width: '36', size: 'A' }])).toBeNull();
  });
});
