// EZD-727 (S15c Max file size, Minimum scale check, Stamp box size and position; 08 Department submittal rules;
// vault/build/assumptions/EZD-727.md Settled rows). Expected values: Broward's minimum 3/16" = 1'-0" (08 Broward row
// "plans at least 3/16\" = 1'"), so a 1/8" plan viewport is below it and 3/16" and 1/4" are not; PBC's 10 MB and 80
// characters; West Palm Beach ALL CAPS 30; a file over the limit splits by whole sheets into the fewest files under
// it, " part 1", " part 2"; Fort Lauderdale's 6" x 2" stamp box top left; the S15c default 3" x 3" bottom right is the
// title block's own stamp area.
import { describe, expect, it } from 'vitest';
import { sheetDrawingArea } from '../sheets/sheet-set';
import {
  BYTES_PER_MB,
  belowMinimumScale,
  clearOfStamp,
  limitBytes,
  megabytes,
  packBySize,
  partKey,
  partName,
  stampBoxArea,
  STAMP_GAP_IN,
} from './enforcement';

const BROWARD_MIN = 3 / 16;

describe('EZD-727 minimum scale', () => {
  it('AC-EZD-727-2: a 1/8" plan viewport is below Broward\'s 3/16" = 1\'-0"; 3/16" and 1/4" are not', () => {
    expect(
      belowMinimumScale(BROWARD_MIN, [
        { sheet: 'A1.0', kind: 'plan', scale: '1/4' },
        { sheet: 'A2.0', kind: 'plan', scale: '3/16' },
        { sheet: 'A3.0', kind: 'plan', scale: '1/8' },
      ]),
    ).toEqual([{ sheet: 'A3.0', scale: '1/8' }]);
  });

  it('elevations and not-to-scale viewports are not checked; no minimum checks nothing', () => {
    expect(
      belowMinimumScale(BROWARD_MIN, [
        { sheet: 'A4.0', kind: 'elevation', scale: '1/8' },
        { sheet: 'A5.0', kind: 'plan', scale: 'nts' },
      ]),
    ).toEqual([]);
    expect(belowMinimumScale(null, [{ sheet: 'A3.0', kind: 'plan', scale: '1/8' }])).toEqual([]);
  });
});

describe('EZD-727 max file size', () => {
  it('1 MB is 1,000,000 bytes; sizes print to one decimal', () => {
    expect(BYTES_PER_MB).toBe(1_000_000);
    expect(limitBytes(10)).toBe(10_000_000);
    expect(megabytes(12_340_000)).toBe(12.3);
  });

  // A file of n sheets is 1 MB of fonts and 3 MB per sheet.
  const render = async (run: readonly string[]) => new Uint8Array(1_000_000 + 3_000_000 * run.length);

  it('a file under the limit stays whole', async () => {
    const parts = await packBySize(['A1.0', 'A2.0', 'A3.0'], limitBytes(10), render);
    expect(parts.map((p) => p.items)).toEqual([['A1.0', 'A2.0', 'A3.0']]);
    expect(parts[0]!.bytes.length).toBe(10_000_000);
  });

  it('a file over the limit splits by whole sheets, in order, into the fewest files under it', async () => {
    // 5 sheets = 16 MB; three sheets fit in 10 MB (10), four do not (13): 3 + 2.
    const parts = await packBySize(['A0.0', 'A1.0', 'A2.0', 'A3.0', 'A4.0'], limitBytes(10), render);
    expect(parts.map((p) => p.items)).toEqual([
      ['A0.0', 'A1.0', 'A2.0'],
      ['A3.0', 'A4.0'],
    ]);
    expect(parts.map((p) => p.bytes.length)).toEqual([10_000_000, 7_000_000]);
  });

  it('a single sheet over the limit is a file of its own, not split (the export warns)', async () => {
    const parts = await packBySize(['A0.0', 'A1.0'], limitBytes(3), render);
    expect(parts.map((p) => p.items)).toEqual([['A0.0'], ['A1.0']]);
    expect(parts.every((p) => p.bytes.length > limitBytes(3))).toBe(true);
    const one = await packBySize(['A0.0'], limitBytes(3), render);
    expect(one.map((p) => p.items)).toEqual([['A0.0']]);
  });

  it('no limit keeps the file whole', async () => {
    const parts = await packBySize(['A0.0', 'A1.0', 'A2.0', 'A3.0'], null, render);
    expect(parts).toHaveLength(1);
  });

  it('parts are named " part 1", " part 2", kept whole under the length limit and in capitals when the profile is', () => {
    expect(partName('336 Golfview Rd buildingplans Rev 0.pdf', 1, { upper: false, maxLength: 80 })).toBe(
      '336 Golfview Rd buildingplans Rev 0 part 1.pdf',
    );
    // PBC 80 characters: the head is shortened, the part number kept.
    const long = `${'x'.repeat(76)}.pdf`;
    const named = partName(long, 2, { upper: false, maxLength: 80 });
    expect(named.length).toBe(80);
    expect(named.endsWith(' part 2.pdf')).toBe(true);
    // West Palm Beach ALL CAPS, 30 characters.
    const wpb = partName('336 GOLFVIEW RD ARCHITECTURAL.pdf', 1, { upper: true, maxLength: 30 });
    expect(wpb.length).toBeLessThanOrEqual(30);
    expect(wpb.endsWith(' PART 1.pdf')).toBe(true);
    expect(partKey('combined', 2)).toBe('combined-part-2');
  });
});

describe('EZD-727 stamp box', () => {
  it('the S15c default 3" x 3" bottom right is the title block\'s stamp area', () => {
    expect(
      stampBoxArea('24x36', { stampBoxWidthIn: 3, stampBoxHeightIn: 3, stampBoxPosition: 'bottom_right' }),
    ).toBeNull();
  });

  it('Fort Lauderdale 6" x 2" is drawn at the top left of the drawing area, and the drawings move below it', () => {
    const area = sheetDrawingArea('24x36');
    const box = stampBoxArea('24x36', { stampBoxWidthIn: 6, stampBoxHeightIn: 2, stampBoxPosition: 'top_left' });
    expect(box).toEqual({ x: area.x, y: area.y, width: 6, height: 2 });
    const clear = clearOfStamp(area, box);
    expect(clear.y).toBeCloseTo(area.y + 2 + STAMP_GAP_IN, 9);
    expect(clear.y + clear.height).toBeCloseTo(area.y + area.height, 9);
  });

  it('a box at the bottom lifts the bottom edge of the drawings', () => {
    const area = sheetDrawingArea('24x36');
    const box = stampBoxArea('24x36', { stampBoxWidthIn: 4, stampBoxHeightIn: 4, stampBoxPosition: 'bottom_left' })!;
    expect(box).toEqual({ x: area.x, y: area.y + area.height - 4, width: 4, height: 4 });
    const clear = clearOfStamp(area, box);
    expect(clear.y).toBe(area.y);
    expect(clear.y + clear.height).toBeCloseTo(box.y - STAMP_GAP_IN, 9);
  });
});
