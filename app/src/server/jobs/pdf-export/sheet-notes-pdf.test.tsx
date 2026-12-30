// EZD-2111 AC-EZD-2111-1 to -4: the permit set PDF prints the text, keynotes and callouts placed on a sheet with the
// sheet rail, and the sheet's KEYNOTES box, read back with pdf.js from the notes' marked-content tags. The pages are
// built by buildSetPages from a stored set (the export job's and the client sheet images' path), with a database stub
// that answers every read with no rows. Expected values come from the fixture typed below and the spec:
// - AC-1 (S13 Rail: Keynote, Text, Callout; EZD-704 notes are stored in paper inches of the set's size, so a note at
//   (x, y) in. is drawn by the preview at (x, y) of the paper and prints at (72x, 72y) pt from the top-left; pdf.js
//   reads y up, so the page height less that). A text note's first line sits on its point (the preview's alphabetic
//   baseline) and its next line 1.4 note heights below; centred text (a keynote's number, a callout's label and
//   target) is centred on its y, its baseline 0.35 em below. Callout bubble radius 1/4": label 1/8" above the point,
//   target 1/8" below (EZD-704 "a 1/2" bubble, number over sheet number"). Text is selectable: pdf.js reads it back.
// - AC-2 (S13 Data shown "keynotes"; board S13Sheets KEYNOTES; EZD-704 "one row per keynote in number order"): the box
//   lists every keynote on the sheet in number order, whatever order they were placed in; a sheet with none, none.
// - AC-3 (09h "Text prints at fixed paper sizes at any scale: minimum 3/32" on 24x36"): every note text prints at
//   3/32" = 6.75 pt or more on 24x36 and 11x17, the callout's number and target sheet included.
// - AC-4: the client sheet images draw a page through the same calls (client-sheet-images/svg-doc.ts), so the notes
//   appear in the image.
// - AC-EZD-2111-5 (the gate passes): the gate's test step runs the app Vitest project, which takes this file with the
//   existing export, Sheets preview and client sheet image tests (unchanged), so a gate pass includes every check of
//   this ticket.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  type SheetAnnotation,
  type SheetSetKind,
  type SheetSize,
  type StoredObject,
} from '@ezdraft/geometry';
import { defaultSheetSetData, paperInches, sheetNotesColumn, sheetsForSet } from '../../../lib/sheets/sheet-set';
import { KeynotesBlock } from '../../../lazy/sheets-screen/SheetAnnotations';
import { sheetPageSvg } from '../client-sheet-images/svg-doc';
import { buildSetPages } from './set-pages';
import { writePdf, type PdfSheet } from './write-pdf';

const noRows = (() => {
  const query: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'is', 'order', 'limit']) query[m] = () => query;
  query.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
  return { from: () => query } as never;
})();

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOTES_SHEET = 'A-4';
const BARE_SHEET = 'A-0';

// Placed out of number order: keynote 2 first. The keynote texts carry characters the embedded font cannot subset
// (';' in DM Mono), which print as outlines in place.
function notes(sheet = NOTES_SHEET): SheetAnnotation[] {
  return ([
    { id: id(11), sheet: NOTES_SHEET, kind: 'text', at: { x: 10, y: 5 }, text: 'NEW 2X6 WALL\nVERIFY IN FIELD' },
    { id: id(12), sheet: NOTES_SHEET, kind: 'keynote', at: { x: 12, y: 6 }, number: 2, text: 'Patch drywall; match texture' },
    { id: id(13), sheet: NOTES_SHEET, kind: 'keynote', at: { x: 12, y: 7 }, number: 1, text: 'Remove wall to studs' },
    { id: id(14), sheet: NOTES_SHEET, kind: 'callout', at: { x: 14, y: 8 }, callout: 'detail', label: '3', target: 'A-4' },
    { id: id(15), sheet: NOTES_SHEET, kind: 'callout', at: { x: 16, y: 8 }, callout: 'section', label: '1', target: 'A-6' },
    // A cloud is an outline drawn by the revision clouds, not one of these notes.
    {
      id: id(16),
      sheet: NOTES_SHEET,
      kind: 'cloud',
      boundary: [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
        { x: 3, y: 3 },
        { x: 2, y: 3 },
      ],
    },
  ] as SheetAnnotation[]).map((n) => ({ ...n, sheet }));
}

// The cases print a permit set at 24x36 and a client set at 11x17 (EZD-3088a: either kind takes any size; letter is
// a client set here too).
const KIND_OF: Record<SheetSize, SheetSetKind> = { '24x36': 'permit', '11x17': 'client', '8.5x11': 'client' };
const setObject = (size: SheetSize, annotations: SheetAnnotation[]): StoredObject => ({
  id: id(500),
  type: 'sheet_set',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: { ...defaultSheetSetData(KIND_OF[size]), size, annotations } as never,
});

async function pagesFor(size: SheetSize, annotations: SheetAnnotation[] = notes()) {
  return buildSetPages(noRows, {
    tenantId: id(90),
    projectId: id(91),
    objects: [setObject(size, annotations)],
    scopeTrades: [],
    kind: KIND_OF[size],
  });
}

type TextItem = { type?: string; tag?: string; str?: string; transform?: number[]; width?: number };
// One printed string: its text, left x and baseline y (pdf.js, y up), width and font size, in points.
type Run = { str: string; x: number; y: number; width: number; size: number };

// Gap under which two items on one line are one printed string (pdf.js splits a string at its spaces; an outlined ';'
// leaves a gap of its width and the space after it, under 9 pt at 6.75 pt; a KEYNOTES row's number and text are
// about 15 pt apart).
const JOIN_GAP_PT = 9;

async function readPage(size: SheetSize, page: PdfSheet): Promise<Map<string, Run[]>> {
  const bytes = await writePdf({ size, title: 'set', bookmarks: true, sheets: [page] });
  const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const content = await (await pdf.getPage(1)).getTextContent({ includeMarkedContent: true });
  const stack: string[] = [];
  const out = new Map<string, Run[]>();
  for (const item of content.items as TextItem[]) {
    if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
    else if (item.type === 'endMarkedContent') stack.pop();
    else if (typeof item.str === 'string' && item.str.trim() !== '') {
      const tag = stack[stack.length - 1] ?? '';
      const [size0 = 0, , , , x = 0, y = 0] = item.transform ?? [];
      const list = out.get(tag) ?? [];
      const last = list.at(-1);
      if (last !== undefined && Math.abs(last.y - y) < 0.5 && x - (last.x + last.width) < JOIN_GAP_PT) {
        last.str = `${last.str} ${item.str}`.replace(/\s+/g, ' ');
        last.width = x + (item.width ?? 0) - last.x;
      } else list.push({ str: item.str.trim(), x, y, width: item.width ?? 0, size: Math.abs(size0) });
      out.set(tag, list);
    }
  }
  return out;
}

const NOTE_PT = (3 / 32) * 72;
const DROP = 0.35 * NOTE_PT;
const centre = (r: Run) => r.x + r.width / 2;
// Within a point (1/72"): pdf.js measures widths from the font's advances.
const TOL = 1;

describe('EZD-2111 sheet notes in the permit set PDF (AC-EZD-2111-1)', () => {
  it('text, keynote and callout print as selectable text where the preview draws them', async () => {
    const set = await pagesFor('24x36');
    const H = paperInches('24x36').height * 72;
    const t = await readPage('24x36', set.pages.get(NOTES_SHEET)!);

    const text = t.get('EZ_sheet_text')!;
    expect(text.map((r) => r.str)).toEqual(['NEW 2X6 WALL', 'VERIFY IN FIELD']);
    expect(centre(text[0]!)).toBeCloseTo(720, 0);
    expect(Math.abs(text[0]!.y - (H - 360))).toBeLessThan(TOL);
    expect(Math.abs(centre(text[1]!) - 720)).toBeLessThan(TOL);
    expect(Math.abs(text[1]!.y - (H - (360 + 1.4 * NOTE_PT)))).toBeLessThan(TOL);

    const keynotes = t.get('EZ_keynote')!;
    expect(keynotes.map((r) => r.str)).toEqual(['2', '1']);
    expect(Math.abs(centre(keynotes[0]!) - 864)).toBeLessThan(TOL);
    expect(Math.abs(keynotes[0]!.y - (H - (432 + DROP)))).toBeLessThan(TOL);
    expect(Math.abs(keynotes[1]!.y - (H - (504 + DROP)))).toBeLessThan(TOL);

    const callouts = t.get('EZ_callout')!;
    expect(callouts.map((r) => r.str)).toEqual(['3', 'A-4', '1', 'A-6']);
    // Label 1/8" above the point (8 in. = 576 pt), target 1/8" below.
    expect(Math.abs(centre(callouts[0]!) - 1008)).toBeLessThan(TOL);
    expect(Math.abs(callouts[0]!.y - (H - (576 - 9 + DROP)))).toBeLessThan(TOL);
    expect(Math.abs(centre(callouts[1]!) - 1008)).toBeLessThan(TOL);
    expect(Math.abs(callouts[1]!.y - (H - (576 + 9 + DROP)))).toBeLessThan(TOL);
    expect(Math.abs(centre(callouts[2]!) - 1152)).toBeLessThan(TOL);
  });

  it("only the sheet's own notes are on its page, and a cloud is not one of them", async () => {
    const set = await pagesFor('24x36');
    const page = set.pages.get(NOTES_SHEET)!;
    expect(page.notes?.notes.map((n) => n.id)).toEqual([id(11), id(12), id(13), id(14), id(15)]);
    expect(set.pages.get(BARE_SHEET)!.notes).toBeUndefined();
    const bare = await readPage('24x36', set.pages.get(BARE_SHEET)!);
    for (const tag of ['EZ_sheet_text', 'EZ_keynote', 'EZ_callout']) expect(bare.has(tag)).toBe(false);
  });
});

describe('EZD-2111 KEYNOTES box (AC-EZD-2111-2)', () => {
  it('lists every keynote number and text on the sheet in number order, where the preview draws the box', async () => {
    const set = await pagesFor('24x36');
    const page = set.pages.get(NOTES_SHEET)!;
    const t = await readPage('24x36', page);
    expect(t.get('EZ_keynotes')!.map((r) => r.str)).toEqual(['KEYNOTES']);
    expect(t.get('EZ_keynotes_row')!.map((r) => r.str)).toEqual([
      '1',
      'Remove wall to studs',
      '2',
      'Patch drywall match texture',
    ]);
    // The preview's box (SheetAnnotations.tsx KeynotesBlock) for the same notes: its title and row text start at the
    // same x, and each row's centre line is the same y.
    const svg = renderToStaticMarkup(<svg>{KeynotesBlock({ annotations: page.notes!.notes, size: '24x36' })}</svg>);
    const at = [...svg.matchAll(/<text[^>]* x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]*)</g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      str: m[3]!,
    }));
    const H = paperInches('24x36').height * 72;
    const title = at.find((a) => a.str === 'KEYNOTES')!;
    const pdfTitle = t.get('EZ_keynotes')![0]!;
    expect(Math.abs(pdfTitle.x - title.x * 72)).toBeLessThan(TOL);
    const rowText = at.find((a) => a.str === 'Remove wall to studs')!;
    const pdfRow = t.get('EZ_keynotes_row')![1]!;
    expect(Math.abs(pdfRow.x - rowText.x * 72)).toBeLessThan(TOL);
    expect(Math.abs(pdfRow.y - (H - (rowText.y * 72 + DROP)))).toBeLessThan(TOL);
    // The box sits in the notes column.
    const col = sheetNotesColumn('24x36');
    expect(page.notes!.keynotes).toMatchObject({ x: col.x, width: col.width });
  });

  it('a note placed inside the KEYNOTES box area is drawn after the filled box, as the preview layers it (AC-EZD-2111-1)', async () => {
    // One keynote: the box is 0.4 + 0.3 + 0.15 = 0.85" high at the foot of the notes column; the text note sits 0.3"
    // above the column's foot, at its middle, so inside the box.
    const col = sheetNotesColumn('24x36');
    const inside = { x: col.x + col.width / 2, y: col.y + col.height - 0.3 };
    const set = await pagesFor('24x36', [
      { id: id(21), sheet: NOTES_SHEET, kind: 'text', at: inside, text: 'OVER THE BOX' },
      { id: id(22), sheet: NOTES_SHEET, kind: 'keynote', at: { x: 12, y: 6 }, number: 1, text: 'Remove wall to studs' },
    ]);
    const page = set.pages.get(NOTES_SHEET)!;
    const box = page.notes!.keynotes!;
    expect(inside.x).toBeGreaterThan(box.x);
    expect(inside.x).toBeLessThan(box.x + box.width);
    expect(inside.y).toBeGreaterThan(box.y);
    expect(inside.y).toBeLessThan(box.y + box.height);
    // The tags in the order their first text is written in the page's content: the box before every note.
    const order = [...(await readPage('24x36', page)).keys()];
    expect(order.indexOf('EZ_keynotes')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('EZ_sheet_text')).toBeGreaterThan(order.indexOf('EZ_keynotes_row'));
    expect(order.indexOf('EZ_keynote')).toBeGreaterThan(order.indexOf('EZ_keynotes_row'));
    expect(order.indexOf('EZ_keynotes_row')).toBeGreaterThan(order.indexOf('EZ_keynotes'));
  });

  it('a sheet with notes but no keynote prints no box', async () => {
    const set = await pagesFor(
      '24x36',
      notes().filter((n) => n.kind !== 'keynote'),
    );
    const page = set.pages.get(NOTES_SHEET)!;
    expect(page.notes?.keynotes).toBeNull();
    const t = await readPage('24x36', page);
    expect(t.has('EZ_keynotes')).toBe(false);
    expect(t.get('EZ_sheet_text')).toBeDefined();
  });

  it('a sheet with no notes prints no box', async () => {
    const set = await pagesFor('24x36');
    expect((await readPage('24x36', set.pages.get(BARE_SHEET)!)).has('EZ_keynotes')).toBe(false);
  });
});

describe('EZD-2111 fixed paper size (AC-EZD-2111-3)', () => {
  for (const size of ['24x36', '11x17'] as const)
    it(`${size}: every note text prints at 3/32" or more, and a callout prints its number and target sheet`, async () => {
      // On the client set (11x17), the notes are placed on its first sheet.
      const sheet = size === '24x36' ? NOTES_SHEET : sheetsForSet('client', [])[0]!.number;
      const set = await pagesFor(size, notes(sheet));
      const t = await readPage(size, set.pages.get(sheet)!);
      const runs = ['EZ_sheet_text', 'EZ_keynote', 'EZ_callout', 'EZ_keynotes_row'].flatMap((k) => t.get(k) ?? []);
      expect(runs.length).toBeGreaterThan(8);
      for (const r of runs) expect(r.size).toBeGreaterThanOrEqual(NOTE_PT - 1e-6);
      // The note text is the same 3/32" on both sizes: it is not scaled with the paper.
      for (const r of t.get('EZ_sheet_text')!) expect(r.size).toBeCloseTo(NOTE_PT, 3);
      expect(t.get('EZ_callout')!.map((r) => r.str)).toEqual(['3', 'A-4', '1', 'A-6']);
      // The box is in this size's notes column.
      expect(Math.abs(t.get('EZ_keynotes')![0]!.x - (sheetNotesColumn(size).x + 0.15) * 72)).toBeLessThan(TOL);
    });
});

describe('EZD-2111 client sheet images (AC-EZD-2111-4)', () => {
  it("the image of a page draws the notes its PDF page prints", async () => {
    const set = await pagesFor('24x36');
    const page = set.pages.get(NOTES_SHEET)!;
    expect(page.notes).toBeDefined();
    const bare: PdfSheet = { ...page, notes: undefined };
    const paths = (svg: string) => (svg.match(/<path /g) ?? []).length;
    // Each printed text is one outline path at least, and each mark, bubble and the box more: the notes add far more
    // than 20.
    expect(paths(sheetPageSvg('24x36', page, 2400))).toBeGreaterThan(paths(sheetPageSvg('24x36', bare, 2400)) + 20);
  });
});
