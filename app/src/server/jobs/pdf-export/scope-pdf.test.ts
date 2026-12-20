// EZD-735 (AC-EZD-735-1 "one PDF with the scope text and both drawings"; vault/build/assumptions/EZD-735.md Settled
// "Page size and scale": 11x17 landscape (1224 x 792 pt), the two drawings side by side at the largest of 1/4", 3/16",
// 1/8" = 1'-0" that fits, else NTS, each labeled; long scope text runs onto more pages). Expected values by hand from
// the layout in scope-pdf.ts (paper inches; 14 pt lines = 14/72 in):
// - text above the drawings: first baseline 2.1", last 4.2" -> floor(2.1 / (14/72)) + 1 = floor(10.8) + 1 = 11 lines;
// - first page alone: 2.1" to 10.3" -> floor(8.2 x 72 / 14) + 1 = floor(42.17) + 1 = 43 lines;
// - a later page: 0.8" to 10.3" -> floor(9.5 x 72 / 14) + 1 = floor(48.86) + 1 = 49 lines;
// - a drawing column under the text: 17" less two 0.5" margins less the 0.5" gap, halved = 7.75" wide; the band 4.5" to
//   10.5" (6") less the 0.55" label strip less the 0.75" print-mark strip = 4.7" of drawing height.
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import type { DrawingItem, DrawingList } from '@ezdraft/geometry';
import {
  FIRST_PAGE_LINES,
  FIRST_PAGE_SHARED_LINES,
  LATER_PAGE_LINES,
  pickScopeScale,
  scopeColumns,
  scopePages,
  wrapScopeText,
  writeScopePdf,
  type ScopePdfInput,
} from './scope-pdf';

describe('EZD-735 Scope PDF layout', () => {
  it('holds 11 lines above the drawings, 43 on a first page alone and 49 on a later page', () => {
    expect(FIRST_PAGE_SHARED_LINES).toBe(11);
    expect(FIRST_PAGE_LINES).toBe(43);
    expect(LATER_PAGE_LINES).toBe(49);
  });

  it('puts short text and the drawings on one page', () => {
    const pages = scopePages(11);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.lines).toEqual([0, 11]);
    expect(pages[0]!.drawings).toEqual({ x: 0.5, y: 4.5, width: 16, height: 6 });
  });

  it('runs long text onto more pages, then gives the drawings a page of their own', () => {
    // 100 lines: 43 on the first page, 49 on the second, 8 on the third, then the drawings.
    const pages = scopePages(100);
    expect(pages.map((p) => p.lines)).toEqual([
      [0, 43],
      [43, 92],
      [92, 100],
      [100, 100],
    ]);
    expect(pages.slice(0, 3).every((p) => p.drawings === null)).toBe(true);
    expect(pages[3]!.drawings).toEqual({ x: 0.5, y: 0.5, width: 16, height: 10 });
  });

  it('splits a band into BEFORE and AFTER columns, 7.75" wide, under a 0.55" label strip', () => {
    const [before, after] = scopeColumns({ x: 0.5, y: 4.5, width: 16, height: 6 });
    expect(before!.area).toEqual({ x: 0.5, y: 5.05, width: 7.75, height: 5.45 });
    expect(after!.area).toEqual({ x: 8.75, y: 5.05, width: 7.75, height: 5.45 });
    expect(after!.label).toEqual({ x: 8.75, y: 4.5, width: 7.75, height: 0.55 });
  });

  it('picks the largest of 1/4", 3/16", 1/8" that fits both drawings, else NTS', () => {
    const area = { width: 7.75, height: 4.7 };
    // 12' x 10' at 1/4" = 1'-0": 3" x 2.5".
    expect(pickScopeScale([{ width: 144, height: 120 }], area)).toBe('1/4');
    // 30' x 20': 7.5" x 5" at 1/4" is too tall (4.7"); 5.625" x 3.75" at 3/16" fits.
    expect(pickScopeScale([{ width: 144, height: 120 }, { width: 360, height: 240 }], area)).toBe('3/16');
    // 50' x 30': 9.375" wide at 3/16"; 6.25" x 3.75" at 1/8" fits.
    expect(pickScopeScale([{ width: 600, height: 360 }], area)).toBe('1/8');
    // 60' x 40': 7.5" x 5" at 1/8" is too tall.
    expect(pickScopeScale([{ width: 720, height: 480 }], area)).toBe('nts');
  });

  it('wraps words to the width, breaks a word wider than a line, and leaves a blank line between paragraphs', () => {
    const measure = (s: string) => s.length;
    expect(wrapScopeText(['aa bb cc dd', 'eeeeeeeeeeee', 'x\ny'], 5, measure)).toEqual([
      'aa bb',
      'cc dd',
      '',
      'eeeee',
      'eeeee',
      'ee',
      '',
      'x',
      'y',
    ]);
  });
});

// A 12'-0" wall that stays, one removed and one added.
const line = (objectId: string, layer: DrawingItem['layer'], x0: number, y0: number, x1: number, y1: number): DrawingItem => ({
  kind: 'line',
  layer,
  objectId,
  role: 'cut',
  from: { x: x0, y: y0 },
  to: { x: x1, y: y1 },
});
const list = (items: DrawingItem[]): DrawingList => ({ level: 'f1', items, omitted: [] });
const RED = '#c62828';

function input(paragraphs: string[]): ScopePdfInput {
  return {
    title: '336 Golfview Rd Scope Rev 1',
    projectName: 'Golfview kitchen',
    address: '336 Golfview Rd',
    versionLine: 'Rev 1 · Nov 26, 2026',
    paragraphs,
    before: { list: list([line('kept', 'existing', 0, 0, 144, 0), line('gone', 'existing', 0, 0, 0, 120)]), caption: 'Rev 0' },
    after: {
      list: list([
        line('kept', 'existing', 0, 0, 144, 0),
        line('added', 'new', 144, 0, 144, 120),
        line('gone', 'existing', 0, 0, 0, 120),
      ]),
      caption: 'Rev 1',
      tintOf: (item) => (item.objectId === 'gone' ? { color: RED, dashed: true } : null),
    },
  };
}

const load = (bytes: Uint8Array) =>
  getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;

const tagOf = (arg: unknown): string | null =>
  typeof arg === 'string' ? arg : ((arg as { name?: string } | null)?.name ?? null);

// The strokes drawn inside each marked-content tag, with the stroke colour and dash in force.
function strokesByTag(opList: { fnArray: number[]; argsArray: unknown[][] }) {
  const tags: (string | null)[] = [];
  const out: { tags: (string | null)[]; color: string; dashed: boolean }[] = [];
  let color = '';
  let dashed = false;
  opList.fnArray.forEach((fn, i) => {
    const args = opList.argsArray[i] as unknown[];
    if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) tags.push(tagOf(args[0]));
    else if (fn === OPS.endMarkedContent) tags.pop();
    else if (fn === OPS.setStrokeRGBColor) color = String(args[0]).toLowerCase();
    else if (fn === OPS.setDash) dashed = Array.isArray(args[0]) && (args[0] as unknown[]).length > 0;
    else if (fn === OPS.constructPath) {
      const op = args[0] as number;
      if (op === OPS.stroke || op === OPS.closeStroke) out.push({ tags: [...tags], color, dashed });
    }
  });
  return out;
}

const pageText = async (pdf: Awaited<ReturnType<typeof load>>, n: number) =>
  ((await (await pdf.getPage(n)).getTextContent()).items as { str?: string }[])
    .map((i) => i.str ?? '')
    .join(' ')
    // pdf.js splits a line into items at its wide monospace spaces; read runs of spaces as one.
    .replace(/\s+/g, ' ');

describe('EZD-735 Scope PDF writer', () => {
  it('AC-EZD-735-1 writes one 11x17 page with the scope text and both drawings', async () => {
    const pdf = await load(await writeScopePdf(input(['Remove the wall between kitchen and dining.', 'Move the door.'])));
    expect(pdf.numPages).toBe(1);
    const page = await pdf.getPage(1);
    expect(page.view).toEqual([0, 0, 1224, 792]);
    const text = await pageText(pdf, 1);
    for (const s of [
      'Golfview kitchen',
      '336 Golfview Rd',
      'Rev 1',
      'Nov 26, 2026',
      'SCOPE OF WORK',
      'Remove the wall between kitchen and dining.',
      'Move the door.',
      'BEFORE',
      'AFTER',
      // Both drawings at 1/4" = 1'-0" (12' x 10' fits), each captioned with what it shows.
      '1/4" = 1\'-0"',
    ])
      expect(text).toContain(s);
    // The caption separator "·" is drawn as its outline (scope-text.ts), so the scale reads twice, once per drawing.
    expect(text.split('1/4" = 1\'-0"').length - 1).toBe(2);

    const strokes = strokesByTag((await page.getOperatorList()) as never);
    const before = strokes.filter((s) => s.tags.includes('EZ_scope_before') && s.tags.includes('EZ_existing'));
    const after = strokes.filter((s) => s.tags.includes('EZ_scope_after') && !s.tags.includes('EZ_check_dimension'));
    expect(before.length).toBe(2);
    // After: the kept wall and the added one in black, the removed one red and dashed.
    expect(after.filter((s) => s.tags.includes('EZ_existing') || s.tags.includes('EZ_new')).length).toBe(3);
    expect(after.filter((s) => s.color === RED && s.dashed).length).toBe(1);
    expect(before.some((s) => s.color === RED)).toBe(false);
  });

  it('prints typed text whose characters PDFKit cannot embed (";", "é", "·") instead of failing', async () => {
    const pdf = await load(
      await writeScopePdf({ ...input(['Demo tub; new tile — café "niche".']), projectName: 'Peña "bath"' }),
    );
    const text = await pageText(pdf, 1);
    // The characters that embed still read back as text.
    expect(text).toContain('Demo tub');
    expect(text).toContain('new tile');
  });

  it('runs long scope text onto more pages and draws both drawings on the last', async () => {
    const long = Array.from({ length: 60 }, (_, i) => `Item ${i + 1}.`).join('\n');
    const pdf = await load(await writeScopePdf(input([long])));
    // 60 lines: 43 on the first page, 17 on the second, then the drawings' page.
    expect(pdf.numPages).toBe(3);
    expect(await pageText(pdf, 1)).toContain('Item 43.');
    expect(await pageText(pdf, 2)).toContain('Item 60.');
    const last = await pageText(pdf, 3);
    expect(last).toContain('BEFORE');
    expect(last).toContain('AFTER');
    expect(last).not.toContain('Item');
  });
});
