// EZD-3088b (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper"; audit spec Q1: three sizes, all
// landscape, 72 points per inch). AC-EZD-3088b-1: the PDF's pages are 11 x 8 1/2 in = 792 x 612 pt (letter), 17 x 11 in
// = 1224 x 792 pt and 36 x 24 in = 2592 x 1728 pt. AC-EZD-3088b-2: on letter every title block value prints inside the
// title block column (board S13Sheets frame: border h/48 = 8.5/48 in, column w/8 = 1.375 in wide on the right), so
// inside the page and clear of the drawing area, even with long values. Read back with pdf.js, by the field tags
// (/EZ_tb_<field>, /EZ_sheet_title, /EZ_sheet_number, /EZ_sheet_scale, /EZ_tb_label).
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { SheetSize, TitleBlockValues } from '@ezdraft/geometry';
import { sheetDrawingArea } from '../../../lib/sheets/sheet-set';
import { pagePoints, writePdf, type PdfSheet } from './write-pdf';

const LONG: TitleBlockValues = {
  company: {
    name: 'Worth Properties and Remodeling Contractors of the Palm Beaches Incorporated',
    license: 'CGC1541042 CBC1259999 EC13000000',
    contact: ['561-806-8987 extension 1234 main office line', 'office@worthproperties-remodeling.example.com'],
    logoUrl: null,
  },
  projectName: 'Whole house remodel with kitchen, three baths and the laundry room',
  address: '12345 North Golfview Road Extension, Unit 1402, North Palm Beach, Florida 33408-1234',
  codeEdition: 'FBC 9th ed. (2026) Existing Building, Residential, NEC 2023, FFPC 8th ed.',
  scopeOfWork:
    'Kitchen remodel: new cabinets and counters, relocate the sink to the island, new lighting circuits, new range ' +
    'circuit, new dishwasher and disposal, new tile floor throughout',
  owner: 'Margaret Elizabeth Hendricks-Worthington and Jonathan Hendricks-Worthington',
  parcel: '00-43-44-21-01-000-0010-0020-0030-0040',
  revisions: [
    { no: '12', date: '12/31/2026', description: 'Revised per building department comments round three, sheet A-2' },
  ],
  stampAreas: true,
  drawn: 'Jonathan Bishop',
  checked: 'Margaret Hendricks',
  date: 'December 31, 2026',
  scale: '1/4" = 1\'-0" UNLESS NOTED',
  sheetTitle: 'Proposed floor plan with demolition and electrical notes',
  sheetNumber: 'A-2.10-B',
  revision: 'REV 13 ISSUED FOR PERMIT RESUBMITTAL',
  sheetOf: '1 OF 1 SHEETS IN THE PERMIT SET',
};

const sheet = (stampAreas: boolean): PdfSheet => ({
  number: LONG.sheetNumber,
  title: LONG.sheetTitle,
  scaleLabel: LONG.scale,
  stampAreas,
  viewports: [],
  titleBlock: { values: { ...LONG, stampAreas }, logo: null },
});

const load = (bytes: Uint8Array) =>
  getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;

type TextItem = { type?: string; tag?: string; str?: string; transform?: number[]; width?: number };
const TITLE_BLOCK_TAG = /^EZ_(tb_|sheet_title$|sheet_number$|sheet_scale$)/;

describe('EZD-3088b letter pages in the PDF', () => {
  it('AC-EZD-3088b-1 pagePoints: 792 x 612, 1224 x 792 and 2592 x 1728 pt', () => {
    expect(pagePoints('8.5x11')).toEqual({ width: 792, height: 612 });
    expect(pagePoints('11x17')).toEqual({ width: 1224, height: 792 });
    expect(pagePoints('24x36')).toEqual({ width: 2592, height: 1728 });
  });

  const PAGES: [SheetSize, number[]][] = [
    ['8.5x11', [0, 0, 792, 612]],
    ['11x17', [0, 0, 1224, 792]],
    ['24x36', [0, 0, 2592, 1728]],
  ];
  for (const [size, view] of PAGES) {
    it(`AC-EZD-3088b-1 a ${size} PDF's pages are ${view[2]} x ${view[3]} pt`, async () => {
      const pdf = await load(
        await writePdf({ size, title: 'Golfview', bookmarks: true, sheets: [sheet(true), sheet(false)] }),
      );
      expect(pdf.numPages).toBe(2);
      for (let n = 1; n <= pdf.numPages; n++) expect((await pdf.getPage(n)).view).toEqual(view);
    });
  }

  for (const stampAreas of [true, false]) {
    it(`AC-EZD-3088b-2 on letter (${stampAreas ? 'permit' : 'client'}) every title block text prints inside the column`, async () => {
      const pdf = await load(await writePdf({ size: '8.5x11', title: 'Golfview', bookmarks: true, sheets: [sheet(stampAreas)] }));
      const page = await pdf.getPage(1);
      const content = await page.getTextContent({ includeMarkedContent: true });
      const margin = 8.5 / 48;
      // The column in points, PDF y up: x from 11 - margin - 11/8 to 11 - margin, y from margin to 8.5 - margin.
      const left = (11 - margin - 11 / 8) * 72;
      const right = (11 - margin) * 72;
      const area = sheetDrawingArea('8.5x11');
      const stack: string[] = [];
      const tags = new Set<string>();
      let count = 0;
      for (const item of content.items as TextItem[]) {
        if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
        else if (item.type === 'endMarkedContent') stack.pop();
        else if (typeof item.str === 'string' && item.str.trim() !== '') {
          const tag = stack[stack.length - 1] ?? '';
          if (!TITLE_BLOCK_TAG.test(tag)) continue;
          tags.add(tag);
          count++;
          const x = item.transform![4]!;
          const y = item.transform![5]!;
          const where = `${tag} "${item.str}"`;
          expect(x, where).toBeGreaterThanOrEqual(left - 0.5);
          expect(x, where).toBeGreaterThan((area.x + area.width) * 72);
          expect(x + item.width!, where).toBeLessThanOrEqual(right + 0.5);
          expect(y, where).toBeGreaterThanOrEqual(margin * 72 - 0.5);
          expect(y, where).toBeLessThanOrEqual((8.5 - margin) * 72 + 0.5);
        }
      }
      expect(count).toBeGreaterThan(20);
      for (const t of ['EZ_tb_company', 'EZ_tb_license', 'EZ_tb_project', 'EZ_tb_owner', 'EZ_tb_parcel', 'EZ_tb_drawn'])
        expect(tags.has(t), t).toBe(true);
      for (const t of ['EZ_sheet_title', 'EZ_sheet_number', 'EZ_sheet_scale', 'EZ_tb_revision_description', 'EZ_tb_sheet_of'])
        expect(tags.has(t), t).toBe(true);
    });
  }
});
