// EZD-810 (AC-EZD-810-1 "The detail appears on A5.0 with its callout after preview."; vault/build/assumptions/EZD-810.md
// Settled "Check dimension on a detail", "Placement; Sheet select", "Creates the callout"; Open "Placed detail
// block"): the placed detail's block, its spot on the sheet, its title bubble and its check dimension.
// Expected values: the check lengths are the Settled table (1 1/2" → 1.5 × 72 = 108 pt; 3" → 216 pt); the block sizes
// follow the Open row's parts (bubble 1/2", gaps 1/4" and 1/2", check row 1/2"); the 24x36 drawing area is sheet-set's
// (border 24/48 = 1/2" in; notes column 0.3 × 36 = 10.8" one margin left of the 36/8 = 4.5" title block), so it is
// 0.5 .. 19.2 across (18.7" wide) and 0.5 .. 23.5 down (23" high).
import { describe, expect, it } from 'vitest';
import { newDetailData, sheetSvg, type DetailData } from '@ezdraft/geometry';
import {
  DETAIL_GAP_IN,
  detailBlock,
  nextFreeSpot,
  detailCalloutAt,
  detailCalloutLabel,
  detailCheckDimension,
  detailPreview,
  detailScaleLabel,
  detailSheetParts,
  nextSeriesSheet,
  placeDetail,
  type PlacedDetail,
} from './detail-sheet';
import { placedDetailSheets, withDetailSheets } from './detail-series';
import { sheetDrawingArea, sheetsForSet } from './sheet-set';

const L = '00000000-0000-4000-8000-0000000000aa';
const S = '00000000-0000-4000-8000-0000000000bb';
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const C = '00000000-0000-4000-8000-000000000004';

// A detail with one rectangle `w` × `h` real inches.
function detail(number: number, scale: DetailData['scale'], w: number, h: number): DetailData {
  const d = newDetailData({ number, title: 'Floating shelf at range wall', scale, start: 'blank', layerId: L, layerName: 'Layer 1' });
  return { ...d, shapes: [{ id: S, kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: w, y: h } }] };
}

describe('EZD-810 check dimension (Settled table)', () => {
  it('keeps the line at most 3" on paper at each scale; NTS gets none', () => {
    expect(detailCheckDimension('3/4')).toEqual({ label: `4'-0"`, modelIn: 48, paperIn: 3 });
    expect(detailCheckDimension('1')).toEqual({ label: `2'-0"`, modelIn: 24, paperIn: 2 });
    expect(detailCheckDimension('1-1/2')).toEqual({ label: `1'-0"`, modelIn: 12, paperIn: 1.5 });
    expect(detailCheckDimension('3')).toEqual({ label: `1'-0"`, modelIn: 12, paperIn: 3 });
    expect(detailCheckDimension('6')).toEqual({ label: `0'-6"`, modelIn: 6, paperIn: 3 });
    expect(detailCheckDimension('full')).toEqual({ label: `0'-3"`, modelIn: 3, paperIn: 3 });
    expect(detailCheckDimension('nts')).toBeNull();
  });

  it('worked: 1 1/2" is 108 pt and 3" is 216 pt', () => {
    expect(detailCheckDimension('1-1/2')!.paperIn * 72).toBe(108);
    expect(detailCheckDimension('3')!.paperIn * 72).toBe(216);
  });
});

describe('EZD-810 title bubble words', () => {
  it('reads "{n} / {sheet}" and the printed scale', () => {
    const d = detail(3, '1-1/2', 12, 12);
    expect(detailCalloutLabel(d)).toBe('3 / A5.0');
    expect(detailCalloutLabel({ ...d, placement: { sheet: 'A5.1', position: { x: 0.5, y: 0.5 } } })).toBe('3 / A5.1');
    expect(detailScaleLabel('1-1/2')).toBe(`1 1/2" = 1'-0"`);
    expect(detailScaleLabel('3')).toBe(`3" = 1'-0"`);
    expect(detailScaleLabel('full')).toBe('FULL SIZE');
    expect(detailScaleLabel('nts')).toBe('NTS');
  });
});

describe('EZD-810 block', () => {
  it('a 12" × 6" profile at 3" is 3" × 1 1/2" of drawing, then the bubble and the check rows', () => {
    const b = detailBlock(detail(1, '3', 12, 6), '24x36');
    expect(b.drawing).toEqual({ x: 0, y: 0, width: 3, height: 1.5 });
    // Width: the check row, 3" line + 1/4" + 3" bar. Height: 1.5 + 1/4 + 1/2 bubble + 1/2 check row.
    expect(b.width).toBeCloseTo(6.25, 9);
    expect(b.height).toBeCloseTo(2.75, 9);
    expect(b.scale).toBeCloseTo(0.25, 12);
  });

  it('NTS takes a quarter of the drawing area (less the 1/2" gap) and has no check row', () => {
    const b = detailBlock(detail(1, 'nts', 40, 10), '24x36');
    expect(b.check).toBeNull();
    // Quarter of 18.7 × 23, less 1/2": 8.85 × 11; the drawing is 11 - 1/4 - 1/2 = 10.25 high.
    expect(b.drawing.width).toBeCloseTo(8.85, 9);
    expect(b.drawing.height).toBeCloseTo(10.25, 9);
    expect(b.height).toBeCloseTo(11, 9);
  });
});

describe('EZD-810 placement (Settled "Placement")', () => {
  const placed = (id: string, data: DetailData, sheet: string, x: number, y: number): PlacedDetail => ({
    id,
    data: { ...data, placement: { sheet, position: { x, y } } },
  });

  it('the first detail goes to the drawing area corner of A5.0; the next one to its right, 1/2" clear', () => {
    const one = detail(1, '3', 12, 6);
    expect(placeDetail(A, one, [], 'A5.0', '24x36')).toEqual({ sheet: 'A5.0', position: { x: 0.5, y: 0.5 } });
    const two = detail(2, '3', 12, 6);
    // 0.5 + 6.25 + 0.5
    expect(placeDetail(B, two, [placed(A, one, 'A5.0', 0.5, 0.5)], 'A5.0', '24x36')).toEqual({
      sheet: 'A5.0',
      position: { x: 7.25, y: 0.5 },
    });
  });

  it('placing again ignores its own old spot', () => {
    const one = detail(1, '3', 12, 6);
    expect(placeDetail(A, one, [placed(A, one, 'A5.0', 7.25, 0.5)], 'A5.0', '24x36').position).toEqual({ x: 0.5, y: 0.5 });
  });

  it('a row that is full continues under the tallest block', () => {
    // 6' × 1' at 3": 18" × 3" of drawing, so 18" wide: one per row in 18.7".
    const one = detail(1, '3', 72, 12);
    const two = detail(2, '3', 72, 12);
    // Block height 3 + 1.25 = 4.25; next row at 0.5 + 4.25 + 0.5.
    expect(placeDetail(B, two, [placed(A, one, 'A5.0', 0.5, 0.5)], 'A5.0', '24x36')).toEqual({
      sheet: 'A5.0',
      position: { x: 0.5, y: 5.25 },
    });
  });

  it('one that does not fit starts A5.1', () => {
    // 6' × 6' at 3": 18" × 18" drawing, a 19.25" high block; two cannot share 23".
    const one = detail(1, '3', 72, 72);
    const two = detail(2, '3', 72, 72);
    expect(placeDetail(B, two, [placed(A, one, 'A5.0', 0.5, 0.5)], 'A5.0', '24x36')).toEqual({
      sheet: 'A5.1',
      position: { x: 0.5, y: 0.5 },
    });
    expect(nextSeriesSheet('A5.0')).toBe('A5.1');
    expect(nextSeriesSheet('A5.1')).toBe('A5.2');
  });

  it('a full sheet outside the A5 series continues on the details series, not on A4.1', () => {
    // A4.1 is in no set (and on a multi-floor project A1.1 is a floor plan). 19.25" blocks cannot share a sheet.
    const one = detail(1, '3', 72, 72);
    const two = detail(2, '3', 72, 72);
    const three = detail(3, '3', 72, 72);
    expect(placeDetail(C, three, [placed(A, one, 'A4.0', 0.5, 0.5)], 'A4.0', '24x36')).toEqual({
      sheet: 'A5.0',
      position: { x: 0.5, y: 0.5 },
    });
    // A5.0 full too: the next is A5.1.
    const both = [placed(A, one, 'A4.0', 0.5, 0.5), placed(B, two, 'A5.0', 0.5, 0.5)];
    expect(placeDetail(C, three, both, 'A4.0', '24x36')).toEqual({ sheet: 'A5.1', position: { x: 0.5, y: 0.5 } });
    expect(placeDetail(C, three, [placed(A, one, 'A1.0', 0.5, 0.5)], 'A1.0', '24x36').sheet).toBe('A5.0');
  });

  it('the spot right of a neighbour is free when the sums round apart by an ulp (Settled "next free spot")', () => {
    // Text-measured widths are not exact in binary: (x + w) + 1/2 can come out one ulp under x + (w + 1/2).
    const ulp = 2 ** -52;
    const area = { x: 0.5, y: 0.5, width: 20, height: 10 };
    const t = { x: 1 + 3 * ulp, y: 0.5, width: 1.5 + 3 * ulp, height: 1 };
    const spot = nextFreeSpot(1, 1, [t], area)!;
    expect(spot.y).toBe(0.5);
    expect(spot.x).toBeCloseTo(3, 9);
  });

  it('three text-width blocks share the first row of an 11x17 sheet, 1/2" apart', () => {
    const area = sheetDrawingArea('11x17');
    const widths = [2.1, 1.7, 0.3 + 0.6];
    const taken: { x: number; y: number; width: number; height: number }[] = [];
    let right = area.x - DETAIL_GAP_IN;
    for (const w of widths) {
      const spot = nextFreeSpot(w, 1.3, taken, area)!;
      expect(spot.y).toBe(area.y);
      expect(spot.x).toBeCloseTo(right + DETAIL_GAP_IN, 9);
      taken.push({ ...spot, width: w, height: 1.3 });
      right = spot.x + w;
    }
  });

  it('the callout sits at the title bubble centre, under the drawing', () => {
    const d = { ...detail(3, '3', 12, 6), placement: { sheet: 'A5.0', position: { x: 0.5, y: 0.5 } } };
    // Bubble top: 0.5 + 1.5 + 1/4; centre 1/4 lower; x 0.5 + 1/4.
    expect(detailCalloutAt(d, '24x36')).toEqual({ sheet: 'A5.0', x: 0.75, y: 2.5 });
  });
});

describe('EZD-810 continuation sheets', () => {
  const permit = sheetsForSet('permit', []);
  it('A5.1 follows A5.0 when a detail is placed there; applying again changes nothing; the client set keeps its own', () => {
    const once = withDetailSheets(permit, 'permit', ['A5.0', 'A5.1']);
    const numbers = once.map((s) => s.number);
    expect(numbers.slice(numbers.indexOf('A5.0'), numbers.indexOf('A5.0') + 3)).toEqual(['A5.0', 'A5.1', 'E1.0']);
    expect(once.find((s) => s.number === 'A5.1')?.title).toBe('Details');
    expect(withDetailSheets(once, 'permit', ['A5.0', 'A5.1'])).toEqual(once);
    expect(withDetailSheets(once, 'permit', ['A5.0']).map((s) => s.number)).toEqual(permit.map((s) => s.number));
    expect(
      placedDetailSheets([
        { type: 'detail', data: { placement: { sheet: 'A5.1', position: { x: 0, y: 0 } } } },
        { type: 'detail', data: { placement: null } },
        { type: 'floor', data: {} },
      ]),
    ).toEqual(['A5.1']);
    const client = sheetsForSet('client', []);
    expect(withDetailSheets(client, 'client', ['A5.1'])).toEqual(client);
  });
});

describe('EZD-810 the placed detail on the sheet (AC-EZD-810-1)', () => {
  it('draws the profile at its scale and the title bubble "3" over "A5.0", the title in capitals and its scale', () => {
    const d = { ...detail(3, '3', 12, 6), placement: { sheet: 'A5.0', position: { x: 0.5, y: 0.5 } } };
    const parts = detailSheetParts(d, 'A5.0', d.placement.position, '24x36');
    expect(parts.drawing.area).toEqual({ x: 0.5, y: 0.5, width: 3, height: 1.5 });
    const drawing = sheetSvg(parts.drawing.list, { scale: parts.drawing.scale, area: parts.drawing.area }).markup;
    // The rectangle's top edge, 3" long at 3" = 1'-0", along the drawing rect's top.
    // (either direction), and its bottom edge 1 1/2" lower.
    expect(drawing).toMatch(/x1="(0\.5|3\.5)" y1="0\.5" x2="(3\.5|0\.5)" y2="0\.5"/);
    expect(drawing).toMatch(/x1="(0\.5|3\.5)" y1="2" x2="(3\.5|0\.5)" y2="2"/);
    const paper = sheetSvg(parts.paper.list, { scale: 1, area: parts.paper.area }).markup;
    const texts = [...paper.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(texts).toContain('3');
    expect(texts).toContain('A5.0');
    expect(texts).toContain('FLOATING SHELF AT RANGE WALL');
    expect(texts).toContain(`SCALE: 3&quot; = 1&#39;-0&quot;`);
    expect(texts).toContain(`1&#39;-0&quot;`);
    // The bubble: a 1/4" radius circle centred at (0.75, 2.5).
    expect(paper).toMatch(/<path d="M 1 2\.5 A 0\.25 0\.25/);
  });
});

describe('EZD-810 print preview pages (Settled "Print preview", "Phone page size")', () => {
  it('24x36 and 11x17 are landscape sheets with their border; the detail sits at its free spot', () => {
    const d = detail(3, '3', 12, 6);
    const big = detailPreview(A, d, [], 'A5.0', '24x36');
    expect([big.width, big.height]).toEqual([36, 24]);
    expect(big.border).toEqual({ x: 0.5, y: 0.5, width: 35, height: 23 });
    expect(big.sheet).toBe('A5.0');
    const small = detailPreview(A, d, [], 'A5.0', '11x17');
    expect([small.width, small.height]).toEqual([17, 11]);
  });

  it('the phone page is 390 × 844 pt portrait and the detail fits its width (less the 1/4" margins)', () => {
    const page = detailPreview(A, detail(3, '3', 12, 6), [], 'A5.0', 'phone');
    expect(page.width).toBeCloseTo(390 / 72, 12);
    expect(page.height).toBeCloseTo(844 / 72, 12);
    expect(page.border).toBeNull();
    // The 12" side spans 390/72 - 1/2 = 4.91667" from x = 1/4".
    const right = Math.round((0.25 + 390 / 72 - 0.5) * 1e5) / 1e5;
    expect(page.markup).toMatch(new RegExp(`x1="(0\\.25|${right})" y1="0\\.25" x2="(${right}|0\\.25)" y2="0\\.25"`));
    // No check dimension on the phone (its label alone is the text "1'-0"").
    expect(page.markup).not.toContain(`>1&#39;-0&quot;</text>`);
  });
});
