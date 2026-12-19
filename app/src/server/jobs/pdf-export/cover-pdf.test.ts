// EZD-2110 AC-EZD-2110-1 to -4: the permit set PDF prints A0.0's cover blocks and the symbol key where the set places
// it, read back with pdf.js from the blocks' marked-content tags. Expected values come from the fixture typed below and
// the spec:
// - AC-1 (09h "A0.0 Cover + index + key"; phase-07 EZD-728): the project block (name, address, OWNER, PARCEL, CODE),
//   SCOPE OF WORK, the SHEET INDEX with one row per sheet in set order (number, title), GENERAL NOTES and REQUIRED
//   NOTES numbered 1., 2. in their order. The code edition's middle dot is drawn as a glyph outline (scope-text.ts), so
//   "FBC 9th ed. · NEC 2023" reads "FBC 9th ed. NEC 2023".
// - AC-2 (Q-0787; EZD-619's hand-worked numbers, vault/build/assumptions/EZD-619.md Settled "Test numbers"): room A
//   240" x 252" = 420 SF holds a New wall, room B 360" x 552" = 1,380 SF; 420 of 1,800 SF = 23.3 %, Level 2: the note
//   "Work area 420 SF of 1,800 SF (23.3%) · Alteration level 2" (the dot drawn as an outline). With no New or Demo
//   wall there is no work area and no block.
// - AC-3 (S13 Data shown "SYMBOLS USED ON THIS SHEET", Decision 8; board S13Sheets "SYMBOL KEY"; symbol labels of
//   packages/geometry drawing/symbol-key.ts: "Existing wall to remain", "Existing wall to be removed", "New wall"):
//   On every sheet, each plan sheet prints the key and the cover none; On cover only, A0.0 prints it under "SYMBOLS
//   USED IN THIS SET" and no other sheet does; a demo wall added adds its row, the new wall removed removes its row.
// - AC-4: the client sheet images draw the page through the same calls (client-sheet-images/svg-doc.ts), so the cover
//   and key appear in the image.
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  type KeyPlacement,
  type ModelObject,
  type Point,
  type StoredObject,
} from '@ezdraft/geometry';
import { chain, roomObj, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { defaultSheetSetData, type SetNotes, type Sheet } from '../../../lib/sheets/sheet-set';
import type { ProjectTitleBlock } from '../../../lib/title-block/sheet-title-block';
import { sheetPageSvg } from '../client-sheet-images/svg-doc';
import { withCoverSheet } from './cover-print';
import { writePdf, type PdfSheet } from './write-pdf';

const ROOM_A = uid(100);
const ROOM_B = uid(101);
const W1 = uid(1);
const SET_ID = uid(500);

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];

const stored = (o: ModelObject): StoredObject => ({
  id: o.id,
  type: o.type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data: o.data as never,
});

// Floor 1 with room A (its wall 1 of the given status, the others existing) and room B elsewhere.
function house(wall1: 'new' | 'existing' | 'demo', extra: ModelObject[] = []): StoredObject[] {
  const walls = chain(1, rect(240, 252), 'right').map((w) => ({
    ...w,
    data: { ...w.data, status: w.id === W1 ? wall1 : 'existing' },
  }));
  return [
    { id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } } as unknown as ModelObject,
    ...walls,
    roomObj(ROOM_A, rect(240, 252), 'Kitchen'),
    roomObj(ROOM_B, rect(360, 552, 600, 0), 'Living'),
    ...extra,
  ].map((o) => stored(o as ModelObject));
}

const sheetSet = (keyPlacement: KeyPlacement): StoredObject => ({
  id: SET_ID,
  type: 'sheet_set',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: { ...defaultSheetSetData('permit'), keyPlacement } as never,
});

const SHEETS: Sheet[] = [
  { number: 'A0.0', title: 'Cover', group: 'architectural', viewports: [] },
  { number: 'A1.0', title: 'Existing', group: 'architectural', viewports: [] },
  { number: 'A2.0', title: 'Demo', group: 'architectural', viewports: [] },
  { number: 'A3.0', title: 'Proposed', group: 'architectural', viewports: [] },
  { number: 'E1.0', title: 'Electrical plan', group: 'electrical', viewports: [] },
];

const TITLE_BLOCK: ProjectTitleBlock = {
  company: null,
  companyName: 'Worth Properties LLC',
  licenseNo: 'CGC1530000',
  projectName: 'Golfview kitchen',
  address: '336 Golfview Rd, North Palm Beach, FL 33408',
  codeEdition: 'FBC 9th ed. · NEC 2023',
  scopeOfWork: 'Kitchen remodel',
  owner: 'Jane Smith',
  parcel: '68-43-42-04-00-000-0010',
  drawn: 'JB',
} as ProjectTitleBlock;

const NOTES: SetNotes = {
  general: [
    { id: uid(901), text: 'Verify all dimensions in the field', group: 'general' },
    { id: uid(902), text: 'Protect existing finishes', group: 'general' },
  ],
  required: [{ id: uid(903), text: 'Smoke alarms per FBC R314', group: 'code' }],
};

async function pagesFor(objects: StoredObject[], keyPlacement: KeyPlacement): Promise<Map<string, PdfSheet>> {
  const pages = new Map<string, PdfSheet>(
    SHEETS.map((s) => [s.number, { number: s.number, title: s.title, scaleLabel: 'AS NOTED', stampAreas: true, viewports: [] }]),
  );
  await withCoverSheet(pages, {
    data: { ...defaultSheetSetData('permit'), keyPlacement },
    sheets: SHEETS,
    objects: [...objects, sheetSet(keyPlacement)],
    titleBlock: TITLE_BLOCK,
    notes: NOTES,
  });
  return pages;
}

type TextItem = { type?: string; tag?: string; str?: string; transform?: number[]; width?: number };
type Page = { texts: Map<string, string[]>; strokesIn: (tag: string) => number };

// Gap under which two text items on one line are one printed string (pdf.js splits a string at its spaces, and an
// outlined middle dot leaves a gap of about its width, under 6 pt at these sizes; a row's lead and its text are 18 pt
// or more apart).
const JOIN_GAP_PT = 6;

async function readPdf(pages: Map<string, PdfSheet>): Promise<Page[]> {
  const bytes = await writePdf({ size: '24x36', title: 'set', bookmarks: true, sheets: SHEETS.map((s) => pages.get(s.number)!) });
  const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const out: Page[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent({ includeMarkedContent: true });
    const stack: string[] = [];
    const texts = new Map<string, string[]>();
    let last: { tag: string; y: number; end: number } | null = null;
    for (const item of content.items as TextItem[]) {
      if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
      else if (item.type === 'endMarkedContent') stack.pop();
      else if (typeof item.str === 'string' && item.str !== '') {
        const tag = stack[stack.length - 1] ?? '';
        const x = item.transform?.[4] ?? 0;
        const y = item.transform?.[5] ?? 0;
        const list = texts.get(tag) ?? [];
        const joins = last !== null && last.tag === tag && Math.abs(last.y - y) < 0.5 && x - last.end < JOIN_GAP_PT;
        if (joins && list.length > 0) list[list.length - 1] += ` ${item.str}`;
        else list.push(item.str);
        texts.set(tag, list);
        last = { tag, y, end: x + (item.width ?? 0) };
      }
    }
    const clean = new Map([...texts].map(([k, v]) => [k, v.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s !== '')]));
    const ops = await page.getOperatorList();
    const tags: string[] = [];
    const strokes = new Map<string, number>();
    ops.fnArray.forEach((fn, k) => {
      const a = (ops.argsArray[k] as unknown[] | null)?.[0];
      if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps)
        tags.push(typeof a === 'string' ? a : ((a as { name?: string } | null)?.name ?? ''));
      else if (fn === OPS.endMarkedContent) tags.pop();
      else if (fn === OPS.constructPath) for (const t of tags) strokes.set(t, (strokes.get(t) ?? 0) + 1);
    });
    out.push({ texts: clean, strokesIn: (tag) => strokes.get(tag) ?? 0 });
  }
  return out;
}

const join = (list: string[] | undefined) => (list ?? []).join(' ').replace(/\s+/g, ' ');

describe('EZD-2110 cover sheet A0.0 in the PDF (AC-EZD-2110-1)', () => {
  it('page 1 holds the project block, scope of work, sheet index in set order and the numbered notes', async () => {
    const [cover] = await readPdf(await pagesFor(house('new'), 'every_sheet'));
    const t = cover!.texts;
    expect(t.get('EZ_cover_name')).toEqual(['Golfview kitchen']);
    expect(t.get('EZ_cover_project')).toEqual([
      '336 Golfview Rd, North Palm Beach, FL 33408',
      'OWNER: Jane Smith',
      'PARCEL: 68-43-42-04-00-000-0010',
      'CODE: FBC 9th ed. NEC 2023',
    ]);
    expect(t.get('EZ_cover_scope')).toEqual(['SCOPE OF WORK', 'Kitchen remodel']);
    expect(t.get('EZ_cover_index')).toEqual([
      'SHEET INDEX',
      // One row per sheet: its number, then its title on the same line.
      'A0.0 Cover',
      'A1.0 Existing',
      'A2.0 Demo',
      'A3.0 Proposed',
      'E1.0 Electrical plan',
    ]);
    expect(t.get('EZ_cover_general')).toEqual([
      'GENERAL NOTES',
      '1. Verify all dimensions in the field',
      '2. Protect existing finishes',
    ]);
    expect(t.get('EZ_cover_required')).toEqual(['REQUIRED NOTES', '1. Smoke alarms per FBC R314']);
  });

  it('no other page prints the cover', async () => {
    const pages = await readPdf(await pagesFor(house('new'), 'every_sheet'));
    for (const p of pages.slice(1)) expect(p.texts.has('EZ_cover_index')).toBe(false);
  });
});

describe('EZD-2110 work-area plan on A0.0 (AC-EZD-2110-2)', () => {
  it('prints the floor outline with the work-area room hatched and the note with the code check numbers', async () => {
    const [cover] = await readPdf(await pagesFor(house('new'), 'every_sheet'));
    expect(join(cover!.texts.get('EZ_cover_work_area_note'))).toBe(
      'Work area 420 SF of 1,800 SF (23.3%) Alteration level 2',
    );
    expect(cover!.texts.get('EZ_cover_work_area')).toEqual(['Work area plan', 'NTS', 'Floor 1', 'Hatched: work area']);
    // Room A is hatched (one path of hatch lines); room B is not.
    expect(cover!.strokesIn('EZ_cover_work_area_hatch')).toBe(1);
  });

  it('with no work area the block is left out', async () => {
    const [cover] = await readPdf(await pagesFor(house('existing'), 'every_sheet'));
    expect(cover!.texts.has('EZ_cover_work_area')).toBe(false);
    expect(cover!.texts.has('EZ_cover_work_area_note')).toBe(false);
    expect(cover!.texts.get('EZ_cover_index')?.[0]).toBe('SHEET INDEX');
  });
});

describe('EZD-2110 symbol key where the set places it (AC-EZD-2110-3)', () => {
  const rowsOf = (p: Page) => p.texts.get('EZ_symbol_key_row') ?? [];

  it('On every sheet: each plan sheet prints the key of the symbols used, the cover none', async () => {
    const pages = await readPdf(await pagesFor(house('new'), 'every_sheet'));
    const byNumber = new Map(SHEETS.map((s, i) => [s.number, pages[i]!]));
    expect(byNumber.get('A0.0')!.texts.has('EZ_symbol_key')).toBe(false);
    // EZD-2177: each sheet keys the statuses its view draws; the Existing and Demo views draw no new wall.
    for (const n of ['A1.0', 'A2.0', 'A3.0', 'E1.0']) {
      const p = byNumber.get(n)!;
      expect(p.texts.get('EZ_symbol_key_title')).toEqual(['SYMBOL KEY']);
      expect(p.texts.get('EZ_symbol_key_heading')).toEqual(['SYMBOLS USED ON THIS SHEET']);
      expect(rowsOf(p)).toEqual(
        n === 'A1.0' || n === 'A2.0' ? ['Existing wall to remain'] : ['Existing wall to remain', 'New wall'],
      );
    }
  });

  it('On cover only: A0.0 prints the set key and no other sheet does', async () => {
    const pages = await readPdf(await pagesFor(house('new'), 'cover_only'));
    expect(pages[0]!.texts.get('EZ_symbol_key_heading')).toEqual(['SYMBOLS USED IN THIS SET']);
    expect(rowsOf(pages[0]!)).toEqual(['Existing wall to remain', 'New wall']);
    for (const p of pages.slice(1)) expect(p.texts.has('EZ_symbol_key')).toBe(false);
  });

  it('adding or removing an object type changes the printed key', async () => {
    const demo = await readPdf(await pagesFor(house('demo'), 'cover_only'));
    expect(rowsOf(demo[0]!)).toEqual(['Existing wall to remain', 'Existing wall to be removed']);
    const plain = await readPdf(await pagesFor(house('existing'), 'every_sheet'));
    expect(rowsOf(plain[1]!)).toEqual(['Existing wall to remain']);
  });
});

describe('EZD-2110 client sheet image of the cover (AC-EZD-2110-4)', () => {
  it('the image of A0.0 draws the cover blocks and the key the PDF page prints', async () => {
    const pages = await pagesFor(house('new'), 'cover_only');
    const cover = pages.get('A0.0')!;
    expect(cover.cover).toBeDefined();
    expect(cover.symbolKey).toBeDefined();
    const bare: PdfSheet = { ...cover, cover: undefined, symbolKey: undefined };
    const paths = (svg: string) => (svg.match(/<path /g) ?? []).length;
    // Each printed text is one outline path at least: the cover prints far more than 30 (the index alone is 11).
    expect(paths(sheetPageSvg('24x36', cover, 2400))).toBeGreaterThan(paths(sheetPageSvg('24x36', bare, 2400)) + 30);
  });
});

// EZD-2176 AC-EZD-2176-1, AC-EZD-2176-2 (09h Key "each set shows only the symbols and abbreviations used"): the printed key lists
// under its symbols the library abbreviations the sheet's notes use (the company's GFCI given to the print, the system
// TYP "Typical"), each once, and none on a sheet whose notes use none. On cover only, A0.0 lists those of the set.
describe('EZD-2176 abbreviations in the printed key', () => {
  const GFCI = { name: 'GFCI', meaning: 'Ground-fault circuit interrupter' };
  const note = (n: number, sheet: string, text: string) => ({
    id: uid(950 + n),
    sheet,
    kind: 'keynote' as const,
    at: { x: 4, y: 4 },
    number: n,
    text,
  });
  async function printed(keyPlacement: KeyPlacement, annotations: ReturnType<typeof note>[]) {
    const pages = new Map<string, PdfSheet>(
      SHEETS.map((s) => [s.number, { number: s.number, title: s.title, scaleLabel: 'AS NOTED', stampAreas: true, viewports: [] }]),
    );
    await withCoverSheet(pages, {
      data: { ...defaultSheetSetData('permit'), keyPlacement, annotations },
      sheets: SHEETS,
      objects: [...house('new'), sheetSet(keyPlacement)],
      titleBlock: TITLE_BLOCK,
      notes: NOTES,
      abbreviations: [GFCI],
    });
    return { pages, pdf: await readPdf(pages) };
  }
  const abbreviationsOf = (p: Page) => p.texts.get('EZ_symbol_key_abbreviation') ?? [];

  it('AC-EZD-2176-1, AC-EZD-2176-2: a sheet whose keynotes use GFCI and TYP prints them; the other sheets print none', async () => {
    const { pages, pdf } = await printed('every_sheet', [note(1, 'E1.0', 'GFCI at island'), note(2, 'E1.0', 'GFCI at sink TYP')]);
    const e1 = pdf[SHEETS.findIndex((s) => s.number === 'E1.0')]!;
    expect(e1.texts.get('EZ_symbol_key_abbreviations_title')).toEqual(['ABBREVIATIONS']);
    expect(abbreviationsOf(e1)).toEqual(['GFCI Ground-fault circuit interrupter', 'TYP Typical']);
    expect(e1.texts.get('EZ_symbol_key_row')).toEqual(['Existing wall to remain', 'New wall']);
    expect(pages.get('E1.0')!.symbolKey!.key.abbreviations).toEqual([GFCI, { name: 'TYP', meaning: 'Typical' }]);
    const a1 = pdf[SHEETS.findIndex((s) => s.number === 'A1.0')]!;
    expect(a1.texts.has('EZ_symbol_key_abbreviations_title')).toBe(false);
    expect(abbreviationsOf(a1)).toEqual([]);
    expect(pages.get('A1.0')!.symbolKey!.key.abbreviations).toBeUndefined();
  });

  it('On cover only: A0.0 lists the abbreviations used across the set', async () => {
    const { pdf } = await printed('cover_only', [note(1, 'E1.0', 'GFCI at island'), note(2, 'A1.0', 'Header TYP')]);
    expect(abbreviationsOf(pdf[0]!)).toEqual(['GFCI Ground-fault circuit interrupter', 'TYP Typical']);
    for (const p of pdf.slice(1)) expect(abbreviationsOf(p)).toEqual([]);
  });
});
