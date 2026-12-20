// EZD-3074 AC-EZD-3074-3 (spec additions 2026-12-19-model-2-5d-build-spec.md "Flattened plan sheets": "visible
// layers that aren't dark print gray"): the PDF writer strokes a gray-pen item in SHEET_GRAY_INK, the same constant
// the sheet SVG uses, and a dark item in black. Read back with pdf.js as scope-pdf.test.ts does.
import { describe, expect, it } from 'vitest';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { SHEET_GRAY_INK, type DrawingList } from '@ezdraft/geometry';
import { sheetDrawingArea } from '../../../lib/sheets/sheet-set';
import { viewportAreas } from '../../../lib/sheets/viewport';
import { writePdf } from './write-pdf';

const list: DrawingList = {
  level: '00000000-0000-4000-8000-00000000f100',
  omitted: [],
  items: [
    { kind: 'line', layer: 'existing', objectId: 'wall', pen: 'gray', role: 'cut', from: { x: 0, y: 0 }, to: { x: 144, y: 0 } },
    { kind: 'line', layer: 'new', objectId: 'device', role: 'cut', from: { x: 0, y: 6 }, to: { x: 144, y: 6 } },
  ],
};

const tagOf = (arg: unknown): string | null =>
  typeof arg === 'string' ? arg : ((arg as { name?: string } | null)?.name ?? null);

function strokesByTag(opList: { fnArray: number[]; argsArray: unknown[][] }) {
  const tags: (string | null)[] = [];
  const out: { tags: (string | null)[]; color: string }[] = [];
  let color = '';
  opList.fnArray.forEach((fn, i) => {
    const args = opList.argsArray[i] as unknown[];
    if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) tags.push(tagOf(args[0]));
    else if (fn === OPS.endMarkedContent) tags.pop();
    else if (fn === OPS.setStrokeRGBColor) color = String(args[0]).toLowerCase();
    else if (fn === OPS.constructPath) {
      const op = args[0] as number;
      if (op === OPS.stroke || op === OPS.closeStroke) out.push({ tags: [...tags], color });
    }
  });
  return out;
}

describe('EZD-3074 PDF writer gray pen', () => {
  it('AC-EZD-3074-3 strokes the gray-pen item in SHEET_GRAY_INK and the dark item in black', async () => {
    const [area] = viewportAreas(sheetDrawingArea('11x17'), 1);
    const bytes = await writePdf({
      size: '11x17',
      title: 'Gray pen',
      bookmarks: false,
      sheets: [
        { number: 'E-1', title: 'Electrical', scaleLabel: '1/4" = 1\'-0"', stampAreas: false, viewports: [{ list, scale: 0.25 / 12, area: area! }] },
      ],
    });
    const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
    const strokes = strokesByTag((await (await pdf.getPage(1)).getOperatorList()) as never);
    const gray = strokes.filter((s) => s.tags.includes('EZ_existing'));
    const dark = strokes.filter((s) => s.tags.includes('EZ_new'));
    expect(gray.length).toBe(1);
    expect(dark.length).toBe(1);
    expect(gray[0]!.color).toBe(SHEET_GRAY_INK.toLowerCase());
    expect(dark[0]!.color).toBe('#000000');
  });
});
