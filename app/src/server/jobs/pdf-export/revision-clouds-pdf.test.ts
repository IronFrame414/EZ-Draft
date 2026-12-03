// EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically"; AC-EZD-718-1 "Rev 1 with clouds
// on exactly the changed objects"; vault/build/assumptions/EZD-718.md Settled "Which clouds a sheet shows"): an issued
// revision's PDF clouds the objects it changed, placed where the viewport draws them. Expected places are worked by
// hand from the placement rule (drawing centre at the centre of the viewport's drawing area above its print mark
// strip, packages/geometry splitPrintMarkBand; 1/4" = 1'-0" is 0.25 paper inch per 12 model inches). The PDF is read
// back with pdf.js, as write-pdf.test.ts does.
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { splitPrintMarkBand, type DrawingList } from '@ezdraft/geometry';
import { sheetDrawingArea } from '../../../lib/sheets/sheet-set';
import { viewportAreas } from '../../../lib/sheets/viewport';
import { printedClouds } from '../../../lib/sheets/revision-clouds';
import { viewportObjectRects, writePdf, type PdfViewport } from './write-pdf';

const QUARTER = 0.25 / 12;
const W1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const W2 = 'bbbbbbbb-0000-4000-8000-000000000002';
// Two 12' walls, 6" thick, 4' apart.
const list: DrawingList = {
  level: '00000000-0000-4000-8000-00000000f100',
  omitted: [],
  items: [
    { kind: 'line', layer: 'new', objectId: W1, role: 'cut', from: { x: 0, y: 0 }, to: { x: 144, y: 0 } },
    { kind: 'line', layer: 'new', objectId: W1, role: 'cut', from: { x: 0, y: 6 }, to: { x: 144, y: 6 } },
    { kind: 'line', layer: 'existing', objectId: W2, role: 'cut', from: { x: 0, y: 48 }, to: { x: 144, y: 48 } },
  ],
};
const [area] = viewportAreas(sheetDrawingArea('24x36'), 1);
const vp: PdfViewport = { list, scale: QUARTER, area: area! };

describe('EZD-718 revision clouds in the issued PDF', () => {
  it('finds each object where the viewport prints it', () => {
    const d = splitPrintMarkBand(area!).drawing;
    const cx = d.x + d.width / 2;
    const cy = d.y + d.height / 2;
    // The drawing spans x 0..144 and y 0..48 (centre 72, 24): 144" is 3" on paper, 48" is 1".
    const r = viewportObjectRects(vp).get(W1)!;
    expect(r.x0).toBeCloseTo(cx - 1.5, 9);
    expect(r.x1).toBeCloseTo(cx + 1.5, 9);
    // Model y 0 and 6 are 24" and 18" below the centre: paper y down, 0.5" and 0.375" below.
    expect(r.y1).toBeCloseTo(cy + 0.5, 9);
    expect(r.y0).toBeCloseTo(cy + 0.375, 9);
  });

  it('clouds exactly the revision delta, less clouds removed by hand', () => {
    const rects = [viewportObjectRects(vp)];
    expect(printedClouds(rects, [W1.toUpperCase()], new Set(), 1).map((c) => [c.id, c.rev])).toEqual([[W1, 1]]);
    expect(printedClouds(rects, [W1, W2], new Set([W2]), 2).map((c) => c.id)).toEqual([W1]);
    expect(printedClouds(rects, [], new Set(), 1)).toEqual([]);
  });

  it('clouds a removed object where it stood, placed by the drawing that is left', () => {
    // Settled "Which objects count as changed": a removed object is clouded at its outline in the last sent version.
    // W1 alone is printed (x 0..144, y 0..6: centre (72, 3)); W2, removed, stood at y 48: 45" above that centre,
    // 45/48 = 0.9375" up the paper, over the same 3" run.
    const printed: PdfViewport = {
      list: { ...list, items: list.items.filter((i) => i.objectId === W1) },
      scale: QUARTER,
      area: area!,
      removed: { ...list, items: list.items.filter((i) => i.objectId === W2) },
    };
    const d = splitPrintMarkBand(area!).drawing;
    const cx = d.x + d.width / 2;
    const cy = d.y + d.height / 2;
    const r = viewportObjectRects(printed).get(W2)!;
    expect(r.x0).toBeCloseTo(cx - 1.5, 9);
    expect(r.x1).toBeCloseTo(cx + 1.5, 9);
    expect(r.y0).toBeCloseTo(cy - 0.9375, 9);
    expect(r.y1).toBeCloseTo(cy - 0.9375, 9);
    expect(printedClouds([viewportObjectRects(printed)], [W2], new Set(), 2).map((c) => [c.id, c.rev])).toEqual([
      [W2, 2],
    ]);
  });

  it('prints the cloud and its delta number on the sheet', async () => {
    const clouds = printedClouds([viewportObjectRects(vp)], [W1], new Set(), 1);
    const bytes = await writePdf({
      size: '24x36',
      title: '336 Golfview Rd buildingplans Rev 1',
      bookmarks: true,
      sheets: [
        { number: 'A3.0', title: 'Proposed', scaleLabel: '1/4" = 1\'-0"', stampAreas: true, viewports: [vp], clouds },
      ],
    });
    const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
    const content = await (await pdf.getPage(1)).getTextContent({ includeMarkedContent: true });
    const stack: string[] = [];
    let text = '';
    for (const item of content.items as { type?: string; tag?: string; str?: string }[]) {
      if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
      else if (item.type === 'endMarkedContent') stack.pop();
      else if (typeof item.str === 'string' && stack.includes('EZ_revision_clouds')) text += item.str;
    }
    expect(text).toBe('1');
  });
});
