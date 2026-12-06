// EZD-815 (AC-EZD-815-1 "An exported detail PDF has an 11x17 page of 1224 × 792 pt with the check dimension measuring
// its labeled length × scale in PDF units"; vault/build/assumptions/EZD-815.md Settled "Export entry and job": "11x17
// is 1224 × 792 pt. The test uses a scaled detail"): the detail PDF writer.
// Expected values: 11x17 is 17 × 72 by 11 × 72 = 1224 × 792 pt (AC); 24x36 is 36 × 72 by 24 × 72 = 2592 × 1728 pt
// (assumptions EZD-715); the phone page is 390 × 844 pt (assumptions EZD-810 Settled "Phone page size"). The check
// dimension of a 1 1/2" = 1'-0" detail is labeled 1'-0" (assumptions EZD-810 Settled "Check dimension on a detail"),
// so it measures 12 model inches × 1.5/12 paper inch per model inch × 72 = 108 pt; a 3/4" detail's is labeled 4'-0",
// 48 × 0.75/12 × 72 = 216 pt. The PDF is read back with pdf.js, as write-pdf.test.ts reads the permit set.
import { describe, expect, it } from 'vitest';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { newDetailData, type DetailData } from '@ezdraft/geometry';
import { detailPreviewParts, type PreviewPage } from '../../../lib/sheets/detail-sheet';
import { writeDetailPdf } from './detail-pdf';

const L = '00000000-0000-4000-8000-0000000000aa';
const S = '00000000-0000-4000-8000-0000000000bb';
const ID = '00000000-0000-4000-8000-000000000001';

// A detail with one rectangle `w` × `h` real inches.
function detail(scale: DetailData['scale'], w = 24, h = 12): DetailData {
  const d = newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale,
    start: 'blank',
    layerId: L,
    layerName: 'Layer 1',
  });
  return {
    ...d,
    shapes: [
      { id: S, kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: w, y: h } },
    ],
  };
}

const pdfOf = (d: DetailData, page: PreviewPage) =>
  writeDetailPdf({
    title: '336 Golfview Rd Detail 3',
    parts: detailPreviewParts(ID, d, [{ id: ID, data: d }], d.sheet, page),
  });

const load = (bytes: Uint8Array) =>
  getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false })
    .promise;

type M = number[];
const mult = (a: M, b: M): M => [
  a[0]! * b[0]! + a[2]! * b[1]!,
  a[1]! * b[0]! + a[3]! * b[1]!,
  a[0]! * b[2]! + a[2]! * b[3]!,
  a[1]! * b[2]! + a[3]! * b[3]!,
  a[0]! * b[4]! + a[2]! * b[5]! + a[4]!,
  a[1]! * b[4]! + a[3]! * b[5]! + a[5]!,
];
const apply = (m: M, x: number, y: number): [number, number] => [
  m[0]! * x + m[2]! * y + m[4]!,
  m[1]! * x + m[3]! * y + m[5]!,
];
const tagOf = (arg: unknown): string | null =>
  typeof arg === 'string' ? arg : ((arg as { name?: string } | null)?.name ?? null);
const STROKING = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.closeFillStroke]);

// Stroked straight segments in PDF user space with the marked-content tags around them.
function strokedSegments(opList: { fnArray: number[]; argsArray: unknown[][] }) {
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  const tags: (string | null)[] = [];
  const out: { a: [number, number]; b: [number, number]; tags: (string | null)[] }[] = [];
  opList.fnArray.forEach((fn, i) => {
    const args = opList.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mult(ctm, args as M);
    else if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps)
      tags.push(tagOf(args[0]));
    else if (fn === OPS.endMarkedContent) tags.pop();
    else if (fn === OPS.constructPath) {
      const [op, [buffer]] = args as [number, [ArrayLike<number> | undefined]];
      if (!STROKING.has(op) || !buffer) return;
      let cur: [number, number] | null = null;
      for (let k = 0; k < buffer.length;) {
        const code = buffer[k++];
        if (code === 0) {
          cur = apply(ctm, buffer[k]!, buffer[k + 1]!);
          k += 2;
        } else if (code === 1) {
          const p = apply(ctm, buffer[k]!, buffer[k + 1]!);
          if (cur) out.push({ a: cur, b: p, tags: [...tags] });
          cur = p;
          k += 2;
        } else if (code === 2) k += 6;
        else if (code === 3) k += 4;
      }
    }
  });
  return out;
}

function textByTag(items: { type?: string; tag?: string; str?: string }[]): Map<string, string> {
  const stack: string[] = [];
  const out = new Map<string, string>();
  for (const item of items) {
    if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps')
      stack.push(item.tag ?? '');
    else if (item.type === 'endMarkedContent') stack.pop();
    else if (typeof item.str === 'string')
      for (const t of stack) out.set(t, (out.get(t) ?? '') + item.str);
  }
  return out;
}

async function checkDimension(bytes: Uint8Array) {
  const pdf = await load(bytes);
  const page = await pdf.getPage(1);
  const content = await page.getTextContent({ includeMarkedContent: true });
  const label = textByTag(content.items as never).get('EZ_check_dimension_label') ?? '';
  const segs = strokedSegments((await page.getOperatorList()) as never).filter((s) =>
    s.tags.includes('EZ_check_dimension'),
  );
  return { pdf, page, label, segs };
}

describe('EZD-815 detail PDF', () => {
  it('AC-EZD-815-1 an 11x17 detail PDF is one 1224 × 792 pt page whose check dimension measures its label × scale', async () => {
    const { pdf, page, label, segs } = await checkDimension(await pdfOf(detail('1-1/2'), '11x17'));
    expect(pdf.numPages).toBe(1);
    expect(page.view).toEqual([0, 0, 1224, 792]);
    expect(label).toBe(`1'-0"`);
    expect(segs).toHaveLength(1);
    const [s] = segs;
    // Horizontal, and 12 model inches × 1.5/12 × 72 = 108 pt long.
    expect(s!.a[1]).toBeCloseTo(s!.b[1], 6);
    expect(Math.hypot(s!.b[0] - s!.a[0], s!.b[1] - s!.a[1])).toBeCloseTo(108, 3);
  });

  it('a 3/4" detail on 24x36: 2592 × 1728 pt, check dimension 4\'-0" of 216 pt', async () => {
    const { page, label, segs } = await checkDimension(await pdfOf(detail('3/4', 48, 24), '24x36'));
    expect(page.view).toEqual([0, 0, 2592, 1728]);
    expect(label).toBe(`4'-0"`);
    expect(segs).toHaveLength(1);
    const [s] = segs;
    expect(Math.hypot(s!.b[0] - s!.a[0], s!.b[1] - s!.a[1])).toBeCloseTo(216, 3);
  });

  it('the phone page is 390 × 844 pt with no check dimension (the drawing is fitted, not at its scale)', async () => {
    const { page, label, segs } = await checkDimension(await pdfOf(detail('1-1/2'), 'phone'));
    expect(page.view).toEqual([0, 0, 390, 844]);
    expect(label).toBe('');
    expect(segs).toHaveLength(0);
  });

  it('an NTS detail prints no check dimension', async () => {
    const { segs } = await checkDimension(await pdfOf(detail('nts'), '11x17'));
    expect(segs).toHaveLength(0);
  });

  it('prints the title bubble text and is not encrypted', async () => {
    const bytes = await pdfOf(detail('1-1/2'), '11x17');
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).not.toContain('/Encrypt');
    const page = await (await load(bytes)).getPage(1);
    const all = ((await page.getTextContent()).items as { str?: string }[])
      .map((i) => i.str ?? '')
      .join(' ');
    expect(all).toContain('FLOATING SHELF AT RANGE WALL');
  });
});
