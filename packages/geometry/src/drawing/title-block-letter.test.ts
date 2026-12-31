// EZD-3088b AC-EZD-3088b-2 (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper"; audit spec Q1: letter,
// 11x17, 24x36; board S13Sheets frame: border h/48 in, title block column w/8 wide): on letter every title block field
// prints inside the column, so inside the page and clear of the drawing area. Letter is 11" x 8 1/2" landscape: the
// border is 8.5/48 in and the column 11/8 = 1.375" wide and 8.5 - 2 x 8.5/48 tall. The 4.5" x 23" design column scaled
// to that height would be 4.5 x 8.146/23 = 1.594" wide, wider than the column, so on letter the block scales by width,
// 1.375/4.5; 24x36 (k = 1) and 11x17 (height tighter: 10.54/23 < 2.125/4.5) keep their scale.
import { describe, expect, it } from 'vitest';
import {
  fitLine,
  titleBlockItems,
  titleBlockLayout,
  titleBlockScale,
  titleBlockTextWidth,
  type TitleBlockRect,
  type TitleBlockValues,
} from '../index';

const column = (w: number, h: number): TitleBlockRect => ({
  x: w - h / 48 - w / 8,
  y: h / 48,
  width: w / 8,
  height: h - 2 * (h / 48),
});
const COLUMNS = {
  '8.5x11': column(11, 8.5),
  '11x17': column(17, 11),
  '24x36': column(36, 24),
} as const;

const SHORT: TitleBlockValues = {
  company: { name: 'Worth Properties', license: 'CGC1541042', contact: ['561-806-8987', 'worthprop.com'], logoUrl: null },
  projectName: 'Kitchen remodel',
  address: '336 Golfview Rd',
  codeEdition: 'FBC 9th ed. · NEC 2023',
  scopeOfWork: 'Kitchen remodel',
  owner: 'Hendricks',
  parcel: '00-43-44-21-01-000-0010',
  revisions: [{ no: '0', date: '09/29/26', description: 'Permit set' }],
  stampAreas: true,
  drawn: 'JB',
  checked: 'JB',
  date: '10/11/26',
  scale: '1/4" = 1\'-0"',
  sheetTitle: 'Floor plan',
  sheetNumber: 'A-2',
  revision: 'REV 1',
  sheetOf: '3 OF 10',
};

// Every field filled far past its box.
const LONG: TitleBlockValues = {
  company: {
    name: 'Worth Properties and Remodeling Contractors of the Palm Beaches Incorporated',
    license: 'CGC1541042 CBC1259999 EC13000000',
    contact: ['561-806-8987 extension 1234 main office line', 'office@worthproperties-remodeling.example.com'],
    logoUrl: 'https://example.test/logo.png',
  },
  projectName: 'Whole house remodel with kitchen, three baths and the laundry room',
  address: '12345 North Golfview Road Extension, Unit 1402, North Palm Beach, Florida 33408-1234',
  codeEdition: 'FBC 9th ed. (2026) Existing Building, Residential · NEC 2023 · FFPC 8th ed.',
  scopeOfWork:
    'Kitchen remodel: new cabinets and counters, relocate the sink to the island, new lighting circuits, new range ' +
    'circuit, new dishwasher and disposal, new tile floor throughout, patch and paint, replace windows and doors',
  owner: 'Margaret Elizabeth Hendricks-Worthington and Jonathan Hendricks-Worthington',
  parcel: '00-43-44-21-01-000-0010-0020-0030-0040',
  revisions: [
    { no: '12', date: '12/31/2026', description: 'Revised per building department comments round three, sheet A-2' },
    { no: '13', date: '01/15/2027', description: 'Owner change: island moved twelve inches toward the dining room' },
  ],
  stampAreas: true,
  drawn: 'Jonathan Bishop',
  checked: 'Margaret Hendricks',
  date: 'December 31, 2026',
  scale: '1/4" = 1\'-0" UNLESS NOTED',
  sheetTitle: 'Proposed floor plan with demolition and electrical notes',
  sheetNumber: 'A-2.10-B',
  revision: 'REV 13 ISSUED FOR PERMIT RESUBMITTAL',
  sheetOf: '13 OF 130 SHEETS IN THE PERMIT SET',
};

// A text item's extent in paper inches: from its anchor and its own font's widths; the top is the baseline less the
// text size.
function extent(it: Extract<ReturnType<typeof titleBlockItems>[number], { kind: 'text' }>) {
  const w = titleBlockTextWidth(it.text, it.size, it.family);
  const left = it.anchor === 'start' ? it.x : it.anchor === 'middle' ? it.x - w / 2 : it.x - w;
  return { left, right: left + w, top: it.y - it.size, bottom: it.y };
}

const EPS = 1e-9;

function expectInside(values: TitleBlockValues, col: TitleBlockRect) {
  const items = titleBlockItems(values, col);
  const texts = items.filter((it) => it.kind === 'text');
  expect(texts.length).toBeGreaterThan(20);
  for (const it of texts) {
    const e = extent(it);
    const where = `${it.field ?? 'label'} "${it.text}"`;
    expect(e.left, where).toBeGreaterThanOrEqual(col.x - EPS);
    expect(e.right, where).toBeLessThanOrEqual(col.x + col.width + EPS);
    expect(e.top, where).toBeGreaterThanOrEqual(col.y - EPS);
    expect(e.bottom, where).toBeLessThanOrEqual(col.y + col.height + EPS);
  }
  for (const it of items) {
    if (it.kind === 'rect' || it.kind === 'image') {
      expect(it.x).toBeGreaterThanOrEqual(col.x - EPS);
      expect(it.x + it.width).toBeLessThanOrEqual(col.x + col.width + EPS);
      expect(it.y).toBeGreaterThanOrEqual(col.y - EPS);
      expect(it.y + it.height).toBeLessThanOrEqual(col.y + col.height + EPS);
    } else if (it.kind === 'line') {
      for (const x of [it.x1, it.x2]) {
        expect(x).toBeGreaterThanOrEqual(col.x - EPS);
        expect(x).toBeLessThanOrEqual(col.x + col.width + EPS);
      }
      for (const y of [it.y1, it.y2]) {
        expect(y).toBeGreaterThanOrEqual(col.y - EPS);
        expect(y).toBeLessThanOrEqual(col.y + col.height + EPS);
      }
    }
  }
  return texts;
}

describe('EZD-3088b title block on letter', () => {
  it('the letter column is 1.375" wide and the block scales by width, 1.375 / 4.5', () => {
    const col = COLUMNS['8.5x11'];
    expect(col.width).toBeCloseTo(1.375, 9);
    expect(col.height).toBeCloseTo(8.5 - 17 / 48, 9);
    expect(col.x + col.width).toBeCloseTo(11 - 8.5 / 48, 9);
    expect(titleBlockScale(col)).toBeCloseTo(1.375 / 4.5, 9);
    // The seal box and the stamp area are 3" at 24x36: 3 x 1.375 / 4.5 on letter, centred in the column.
    const L = titleBlockLayout(col, true);
    expect(L.seal!.width).toBeCloseTo((3 * 1.375) / 4.5, 9);
    expect(L.stamp!.height).toBeCloseTo((3 * 1.375) / 4.5, 9);
    expect(L.seal!.x - col.x).toBeCloseTo(col.x + col.width - (L.seal!.x + L.seal!.width), 9);
    // The height the width-scaled design leaves goes to the sheet number box, which ends at the column's foot.
    expect(L.sheet.y + L.sheet.height).toBeCloseTo(col.y + col.height, 9);
    expect(L.sheet.height).toBeGreaterThan(1.2 * (1.375 / 4.5));
  });

  it('24x36 and 11x17 keep their scale: 1 and the column height over 23', () => {
    expect(titleBlockScale(COLUMNS['24x36'])).toBeCloseTo(1, 9);
    expect(titleBlockScale(COLUMNS['11x17'])).toBeCloseTo((11 - 22 / 48) / 23, 9);
  });

  for (const [size, col] of Object.entries(COLUMNS)) {
    for (const stampAreas of [true, false]) {
      it(`${size} (${stampAreas ? 'permit' : 'client'}): every text, box and rule stays inside the column, even with long values`, () => {
        expectInside({ ...SHORT, stampAreas }, col);
        expectInside({ ...LONG, stampAreas }, col);
      });
    }
  }

  it('on letter a short value prints whole and a long one is cut with an ellipsis', () => {
    const texts = expectInside(SHORT, COLUMNS['8.5x11']);
    const byField = (f: string) => texts.filter((t) => t.field === f).map((t) => t.text);
    expect(byField('project')).toEqual(['KITCHEN REMODEL']);
    expect(byField('owner')).toEqual(['Hendricks']);
    expect(byField('sheet_number')).toEqual(['A-2']);
    expect(byField('sheet_title')).toEqual(['FLOOR PLAN']);
    const long = expectInside(LONG, COLUMNS['8.5x11']);
    const owner = long.find((t) => t.field === 'owner')!.text;
    expect(owner.endsWith('…')).toBe(true);
    expect(LONG.owner.startsWith(owner.slice(0, -1).trimEnd())).toBe(true);
  });

  it('fitLine keeps a text that fits and cuts one that does not to the width', () => {
    expect(fitLine('A-2', 1, 0.1)).toBe('A-2');
    const cut = fitLine('a very long owner name indeed', 0.5, 0.1);
    expect(cut.endsWith('…')).toBe(true);
    expect(titleBlockTextWidth(cut, 0.1)).toBeLessThanOrEqual(0.5);
  });
});
