// EZD-911 (AC-EZD-911-2 "The PDF has the reference in gray and the markup in red"; vault/build/assumptions/EZD-911.md
// Settled "PDF page and scale", "Revision legend"): the markup PDF read back with pdf.js, as write-pdf.test.ts does.
//
// Expected values:
// - The page is 24x36 landscape, 2592 x 1728 pt (AC-EZD-715-1).
// - Gray is the board's reference stroke #b4bac3 = (180, 186, 195).
// - Red is --ez-red, oklch(0.6 0.19 28), worked by hand with the CSS Color 4 OKLab matrices: a = 0.19 cos 28° = 0.16776,
//   b = 0.19 sin 28° = 0.08920; l' = 0.68574, m' = 0.57660, s' = 0.46979; cubed l = 0.32246, m = 0.19170, s = 0.10368;
//   linear sRGB R = 0.70446, G = 0.05587, B = 0.04085; with the sRGB transfer 0.85672, 0.26214, 0.22338, so
//   (218, 67, 57) = #da4339.
// - Scale: the drawing area is 36 - 2 x 0.5 - 6 = 29" wide and 24 - 2 x 0.5 - 0.4 = 22.6" high. A 240" x 144" room is
//   5" x 3" at 1/4" = 1'-0" (240 / 48), so it prints at 1/4" and its 240" wall is 5" = 360 pt long. 2000" wide is
//   41.7" at 1/4" and 31.25" at 3/16", too wide; 20.8" at 1/8" fits. 4000" is 41.7" even at 1/8": not to scale.
import { describe, expect, it } from 'vitest';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { ExportMarkup } from './write-markup-dxf';
import { tokenRgb } from '../../../editor/plan/color';
import { MARKUP_RED, pickMarkupScale, REFERENCE_GRAY, writeMarkupPdf } from './write-markup-pdf';

const GRAY: [number, number, number] = [180, 186, 195];
const RED: [number, number, number] = [218, 67, 57];

async function load(bytes: Uint8Array) {
  return getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
}

const tagOf = (arg: unknown): string | null =>
  typeof arg === 'string' ? arg : ((arg as { name?: string } | null)?.name ?? null);

// pdf.js gives a stroke colour as "#rrggbb" or as channel numbers.
function rgbOf(args: unknown[]): [number, number, number] | null {
  const [first] = args;
  if (typeof first === 'string' && /^#[0-9a-f]{6}$/i.test(first))
    return [1, 3, 5].map((i) => parseInt(first.slice(i, i + 2), 16)) as [number, number, number];
  const nums = (Array.isArray(first) || ArrayBuffer.isView(first) ? Array.from(first as ArrayLike<number>) : args) as number[];
  if (nums.length < 3 || nums.some((n) => typeof n !== 'number')) return null;
  const scale = nums.every((n) => n <= 1) ? 255 : 1;
  return nums.slice(0, 3).map((n) => Math.round(n * scale)) as [number, number, number];
}

const STROKING = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.closeFillStroke]);

// Each stroked path with the marked-content tag around it and the stroke colour it is drawn in; with the segment
// lengths (pt) of its straight pieces.
async function strokes(bytes: Uint8Array) {
  const page = await (await load(bytes)).getPage(1);
  const { fnArray, argsArray } = (await page.getOperatorList()) as { fnArray: number[]; argsArray: unknown[][] };
  const tags: (string | null)[] = [];
  const colors: ([number, number, number] | null)[] = [null];
  const out: { tag: string | null; color: [number, number, number] | null; lengths: number[] }[] = [];
  fnArray.forEach((fn, i) => {
    const args = argsArray[i] as unknown[];
    if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) tags.push(tagOf(args[0]));
    else if (fn === OPS.endMarkedContent) tags.pop();
    else if (fn === OPS.save) colors.push(colors.at(-1) ?? null);
    else if (fn === OPS.restore) colors.pop();
    else if (fn === OPS.setStrokeRGBColor) colors[colors.length - 1] = rgbOf(args);
    else if (fn === OPS.constructPath) {
      const [op, [buffer]] = args as [number, [ArrayLike<number> | undefined]];
      if (!STROKING.has(op) || !buffer) return;
      const lengths: number[] = [];
      let cur: [number, number] | null = null;
      for (let k = 0; k < buffer.length; ) {
        const code = buffer[k++];
        if (code === 0) {
          cur = [buffer[k]!, buffer[k + 1]!];
          k += 2;
        } else if (code === 1) {
          const p: [number, number] = [buffer[k]!, buffer[k + 1]!];
          if (cur) lengths.push(Math.hypot(p[0] - cur[0], p[1] - cur[1]));
          cur = p;
          k += 2;
        } else if (code === 2) k += 6;
        else if (code === 3) k += 4;
      }
      out.push({ tag: tags.at(-1) ?? null, color: colors.at(-1) ?? null, lengths });
    }
  });
  return { page, out };
}

// The page's text with spaces and item breaks left out. Characters a font cannot embed (DM Mono '·', Instrument
// Sans '.', scope-text.ts) are drawn as outlines, not text (pdf.js may read a control character in their place), so
// they are left out too.
// eslint-disable-next-line no-control-regex -- the control characters pdf.js reads for outlined glyphs
const plain = (s: string) => s.replace(/[\s|·.\u0000-\u001f]/g, '');
async function pageText(bytes: Uint8Array): Promise<string> {
  const page = await (await load(bytes)).getPage(1);
  const items = (await page.getTextContent()).items as { str?: string }[];
  return plain(items.map((i) => i.str ?? '').join(''));
}

// A 20' x 12' room (inches).
const room = [0, 0, 240, 0, 240, 0, 240, 144, 240, 144, 0, 144, 0, 144, 0, 0];
const markups: ExportMarkup[] = [
  { kind: 'cloud', geometry: { a: { x: 24, y: 24 }, b: { x: 96, y: 72 } }, text: null, number: null, authorName: null },
  { kind: 'arrow', geometry: { from: { x: 120, y: 120 }, to: { x: 180, y: 100 } }, text: null, number: null, authorName: null },
  { kind: 'dim', geometry: { from: { x: 0, y: 160 }, to: { x: 240, y: 160 }, length: 240 }, text: null, number: null, authorName: null },
  { kind: 'text', geometry: { at: { x: 150, y: 40 } }, text: 'Verify', number: null, authorName: 'Josh Bishop' },
  { kind: 'comment', geometry: { at: { x: 60, y: 100 } }, text: 'Hold 42 aisle', number: 1, authorName: 'Josh Bishop' },
];
const legend = [
  'Markup on Arch rev C · A-101_FloorPlan_RevC.dxf',
  'Worth Properties · 2026-12-05',
  '1 clouds · 1 comments',
  '1 Josh Bishop: Hold 42 aisle',
];
const texts = [{ at: { x: 100, y: 70 }, heightIn: 6, rotationDeg: 0, value: 'KITCHEN' }];
const input = {
  title: 'A-101 markup',
  segs: room,
  texts,
  markups,
  inchesPerUnit: 1,
  legend,
  notToScale: 'Not to scale',
};

describe('EZD-911 markup PDF', () => {
  it('AC-EZD-911-2 the reference is stroked gray and the markup red', async () => {
    expect(REFERENCE_GRAY).toBe('#b4bac3');
    expect(MARKUP_RED).toBe('#da4339');
    // The same as the app's own reading of the token (the plan canvas's colour maths), to the nearest 1/255.
    const token = tokenRgb('--ez-red');
    expect([token.r, token.g, token.b].map((v) => Math.round(v * 255))).toEqual(RED);
    const { page, out } = await strokes(await writeMarkupPdf(input));
    const [, , w, h] = page.view as number[];
    expect([w, h]).toEqual([2592, 1728]);
    const reference = out.filter((s) => s.tag === 'EZ_reference');
    const markup = out.filter((s) => s.tag === 'EZ_markup');
    expect(reference.length).toBeGreaterThan(0);
    // Cloud, arrow shaft, dimension, comment pin.
    expect(markup.length).toBeGreaterThanOrEqual(4);
    for (const s of reference) expect(s.color).toEqual(GRAY);
    for (const s of markup) expect(s.color).toEqual(RED);
    // Nothing red outside the markup and nothing gray outside the reference.
    for (const s of out.filter((x) => x.tag !== 'EZ_markup')) expect(s.color).not.toEqual(RED);
    for (const s of out.filter((x) => x.tag !== 'EZ_reference')) expect(s.color).not.toEqual(GRAY);
  });

  it('prints the reference at 1/4" = 1\'-0" when it fits: the 240" wall is 360 pt', async () => {
    const { out } = await strokes(await writeMarkupPdf(input));
    const lengths = out.filter((s) => s.tag === 'EZ_reference').flatMap((s) => s.lengths);
    expect(lengths.some((l) => Math.abs(l - 360) < 1e-6)).toBe(true);
    expect(lengths.some((l) => Math.abs(l - 216) < 1e-6)).toBe(true);
    expect(await pageText(await writeMarkupPdf(input))).toContain(plain(`1/4" = 1'-0"`));
  });

  it('picks the largest scale that fits, else none', () => {
    expect(pickMarkupScale({ width: 240, height: 144 })?.label).toBe(`1/4" = 1'-0"`);
    expect(pickMarkupScale({ width: 2000, height: 100 })?.label).toBe(`1/8" = 1'-0"`);
    expect(pickMarkupScale({ width: 4000, height: 100 })).toBeNull();
  });

  it('marks a drawing too big for 1/8" Not to scale', async () => {
    const big = { ...input, segs: [0, 0, 4000, 0] };
    expect(await pageText(await writeMarkupPdf(big))).toContain(plain('Not to scale'));
  });

  it("prints the reference's labels", async () => {
    expect(await pageText(await writeMarkupPdf(input))).toContain('KITCHEN');
  });

  it('prints the revision legend', async () => {
    const text = await pageText(await writeMarkupPdf(input));
    for (const line of legend) expect(text).toContain(plain(line));
  });
});
