// EZD-735: printing typed text (the scope of work, the project name and address) with the two embedded drawing fonts.
// PDFKit 0.20.2 embeds a font as a subset, and fontkit 2.0.4 cannot subset the composite glyphs of these woff2 files
// (in DM Mono ';', '·', '»', '”' and the accented letters; in Instrument Sans '"', ':', 'j' and others): the
// document's end throws "Offset is outside the bounds of the DataView". The sheets print only text the app writes,
// but a scope of work is whatever the user typed, so each character is checked once per font (a one-glyph subset is
// encoded): characters that subset are written as text (they read back and search), and the others are drawn as their
// glyph outlines, filled, in the same place. A character the font has no glyph for prints as "?".
import * as fontkit from 'fontkit';
import { fonts, type FontName, type SheetDoc } from './write-pdf';

// EZD-2109: the drawing calls these need, so the sheet title block (write-pdf.ts, on a PDFKit document or the client
// sheet images' SVG document) prints typed text the same way.
type PDFDocument = Pick<
  SheetDoc,
  'font' | 'fontSize' | 'fillColor' | 'text' | 'widthOfString' | 'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath' | 'fill'
>;

type KitGlyph = { path: { commands: { command: string; args: number[] }[] }; advanceWidth: number };
type KitFont = {
  unitsPerEm: number;
  hasGlyphForCodePoint(cp: number): boolean;
  glyphForCodePoint(cp: number): KitGlyph;
  createSubset(): { includeGlyph(g: KitGlyph): unknown; encode(): unknown };
};

const kitFonts = new Map<FontName, KitFont>();
const safe = new Map<FontName, Map<number, boolean>>();

function kit(name: FontName): KitFont {
  let f = kitFonts.get(name);
  if (f === undefined) {
    f = fontkit.create(fonts()[name]) as unknown as KitFont;
    kitFonts.set(name, f);
  }
  return f;
}

// True when PDFKit can embed the character as text.
export function subsets(name: FontName, cp: number): boolean {
  let byFont = safe.get(name);
  if (byFont === undefined) {
    byFont = new Map();
    safe.set(name, byFont);
  }
  let ok = byFont.get(cp);
  if (ok === undefined) {
    try {
      const f = kit(name);
      const s = f.createSubset();
      s.includeGlyph(f.glyphForCodePoint(cp));
      s.encode();
      ok = true;
    } catch {
      ok = false;
    }
    byFont.set(cp, ok);
  }
  return ok;
}

export type TextRun = { text: string; outline: boolean };

// The text in runs written as text or drawn as outlines; characters with no glyph become "?", and control characters
// (a tab) a space.
export function textRuns(name: FontName, text: string): TextRun[] {
  const f = kit(name);
  const runs: TextRun[] = [];
  for (const raw of text) {
    let ch = raw;
    const cp0 = ch.codePointAt(0)!;
    if (cp0 < 0x20 || cp0 === 0x7f) ch = ' ';
    else if (!f.hasGlyphForCodePoint(cp0)) ch = '?';
    const outline = !subsets(name, ch.codePointAt(0)!);
    const last = runs.at(-1);
    if (last !== undefined && last.outline === outline) last.text += ch;
    else runs.push({ text: ch, outline });
  }
  return runs;
}

// The width of a run drawn as outlines, in points (each glyph's advance; no kerning, as the text is written with no
// OpenType features).
function outlineWidth(name: FontName, text: string, sizePt: number): number {
  const f = kit(name);
  let w = 0;
  for (const ch of text) w += f.glyphForCodePoint(ch.codePointAt(0)!).advanceWidth;
  return (w * sizePt) / f.unitsPerEm;
}

const TEXT = { lineBreak: false, features: [] as string[], baseline: 'alphabetic' } as const;

// The printed width of `text` in points.
export function textWidth(doc: PDFDocument, name: FontName, sizePt: number, text: string): number {
  let w = 0;
  for (const run of textRuns(name, text)) {
    if (run.outline) w += outlineWidth(name, run.text, sizePt);
    else w += doc.font(name).fontSize(sizePt).widthOfString(run.text, TEXT);
  }
  return w;
}

// Writes `text` with its baseline at (x, y) in points.
export function printText(
  doc: PDFDocument,
  name: FontName,
  sizePt: number,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  const f = kit(name);
  const k = sizePt / f.unitsPerEm;
  let at = x;
  for (const run of textRuns(name, text)) {
    if (!run.outline) {
      doc.font(name).fontSize(sizePt).fillColor(color);
      doc.text(run.text, at, y, TEXT);
      at += doc.widthOfString(run.text, TEXT);
      continue;
    }
    for (const ch of run.text) {
      const glyph = f.glyphForCodePoint(ch.codePointAt(0)!);
      // Font units, y up, to points, y down, from the pen position on the baseline.
      const P = (u: number, v: number): [number, number] => [at + u * k, y - v * k];
      let cur: [number, number] = [at, y];
      let drew = false;
      for (const { command, args } of glyph.path.commands) {
        if (command === 'moveTo') {
          cur = P(args[0]!, args[1]!);
          doc.moveTo(...cur);
        } else if (command === 'lineTo') {
          cur = P(args[0]!, args[1]!);
          doc.lineTo(...cur);
          drew = true;
        } else if (command === 'quadraticCurveTo') {
          const c = P(args[0]!, args[1]!);
          const e = P(args[2]!, args[3]!);
          doc.bezierCurveTo(
            cur[0] + (2 / 3) * (c[0] - cur[0]),
            cur[1] + (2 / 3) * (c[1] - cur[1]),
            e[0] + (2 / 3) * (c[0] - e[0]),
            e[1] + (2 / 3) * (c[1] - e[1]),
            ...e,
          );
          cur = e;
          drew = true;
        } else if (command === 'bezierCurveTo') {
          const c1 = P(args[0]!, args[1]!);
          const c2 = P(args[2]!, args[3]!);
          cur = P(args[4]!, args[5]!);
          doc.bezierCurveTo(...c1, ...c2, ...cur);
          drew = true;
        } else if (command === 'closePath') doc.closePath();
      }
      if (drew) doc.fill(color);
      at += glyph.advanceWidth * k;
    }
  }
}
