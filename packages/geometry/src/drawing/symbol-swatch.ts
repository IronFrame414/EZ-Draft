// EZD-2244 (spec readiness audit 2027-01-02 R5; build spec "Every sheet carries" "Legend on discipline sheets: each
// symbol used on the sheet, its name and count"; AC-EZD-2244-1): a symbol key swatch drawn from the symbol library.
// The swatch is the library's plan drawing (planSymbol, the function the plan and the sheets draw the symbol with) at
// rotation 0, scaled evenly to fit the swatch box and centred in it, in paper inches with y down. The preview
// (app/src/lazy/sheets-screen/SymbolKey.tsx) and the PDF (app/src/server/jobs/pdf-export/cover-pdf.ts) both draw
// these marks, so the key cannot differ from the plan. Pure, no DOM.
// The device kinds the library does not draw key their own plan marks (device-marks.ts deviceMark) the same way.
import type { DeviceKind, Point } from '../schema';
import { deviceMark } from './device-marks';
import type { SymbolGlyph } from './symbol-key';
import { planSymbol, type SymbolId } from './symbols';
import type { DrawingItem } from './types';

/** One mark of a swatch, paper inches, y down. */
export type SwatchMark =
  | { kind: 'line'; from: Point; to: Point }
  /** A full circle. */
  | { kind: 'circle'; center: Point; radius: number }
  /** A part of a circle, as the polyline of its points from its start to its end. */
  | { kind: 'polyline'; points: Point[] }
  /** A solid shape (the sheets print it in the poche gray, sheet-svg.ts). */
  | { kind: 'fill'; points: Point[] }
  /** Text centred on `at`, `sizePt` points tall on paper. */
  | { kind: 'text'; text: string; at: Point; sizePt: number };

// The plan drawing's own scale: model inches per point of text (symbols.ts SymbolOptions, the canvas's 0.5).
const MODEL_IN_PER_PT = 0.5;
const ARC_STEP_DEG = 10;

const arcPoints = (c: Point, r: number, a0: number, a1: number): Point[] => {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / ARC_STEP_DEG));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
  });
};
const fullCircle = (i: Extract<DrawingItem, { kind: 'arc' }>) => Math.abs(i.endAngle - i.startAngle) >= 360;

// The model extent each item covers (text by its measured width and its letter height).
function extent(items: readonly DrawingItem[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (p: Point) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };
  for (const i of items) {
    if (i.kind === 'line') {
      grow(i.from);
      grow(i.to);
    } else if (i.kind === 'arc') {
      if (fullCircle(i)) {
        grow({ x: i.center.x - i.radius, y: i.center.y - i.radius });
        grow({ x: i.center.x + i.radius, y: i.center.y + i.radius });
      } else arcPoints(i.center, i.radius, i.startAngle, i.endAngle).forEach(grow);
    } else if (i.kind === 'fill') i.points.forEach(grow);
    else if (i.kind === 'text') {
      const w = (i.widthPt * MODEL_IN_PER_PT) / 2;
      const h = (i.sizePt * MODEL_IN_PER_PT) / 2;
      grow({ x: i.at.x - w, y: i.at.y - h });
      grow({ x: i.at.x + w, y: i.at.y + h });
    }
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}

/**
 * A plan drawing (model inches, y up, at the plan's 0.5 model inches per point of text) fitted into the swatch box at
 * (x, y) (its top-left corner), `width` by `height` paper inches, y down.
 */
export function fitSwatch(items: readonly DrawingItem[], x: number, y: number, width: number, height: number): SwatchMark[] {
  const box = extent(items);
  if (box === null) return [];
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  const s = Math.min(w > 0 ? width / w : Infinity, h > 0 ? height / h : Infinity);
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  // Model (y up) to paper (y down), centred in the swatch.
  const P = (p: Point): Point => ({ x: x + width / 2 + (p.x - cx) * s, y: y + height / 2 - (p.y - cy) * s });
  const out: SwatchMark[] = [];
  for (const i of items) {
    if (i.kind === 'line') out.push({ kind: 'line', from: P(i.from), to: P(i.to) });
    else if (i.kind === 'arc')
      out.push(
        fullCircle(i)
          ? { kind: 'circle', center: P(i.center), radius: i.radius * s }
          : { kind: 'polyline', points: arcPoints(i.center, i.radius, i.startAngle, i.endAngle).map(P) },
      );
    else if (i.kind === 'fill') out.push({ kind: 'fill', points: i.points.map(P) });
    else if (i.kind === 'text')
      out.push({ kind: 'text', text: i.text, at: P(i.at), sizePt: i.sizePt * MODEL_IN_PER_PT * s * 72 });
  }
  return out;
}

/** The library symbol's plan drawing fitted into the swatch. An unknown id draws nothing. */
export function symbolSwatch(id: SymbolId | string, x: number, y: number, width: number, height: number): SwatchMark[] {
  return fitSwatch(planSymbol(id, { x: 0, y: 0 }, 0, { modelInPerPt: MODEL_IN_PER_PT }), x, y, width, height);
}

/** A device kind's own plan mark (one the library does not draw) fitted into the swatch. */
export function deviceSwatch(kind: DeviceKind, x: number, y: number, width: number, height: number): SwatchMark[] {
  const items = deviceMark(kind, { x: 0, y: 0 }, { layer: 'new', objectId: '', textPt: 6.75, modelInPerPt: MODEL_IN_PER_PT });
  return fitSwatch(items, x, y, width, height);
}

/** The swatch of a key glyph drawn from a plan drawing ('symbol', 'device'); null for the key's own glyphs. */
export function glyphSwatch(glyph: SymbolGlyph, x: number, y: number, width: number, height: number): SwatchMark[] | null {
  if (glyph.kind === 'symbol') return symbolSwatch(glyph.id, x, y, width, height);
  if (glyph.kind === 'device') return deviceSwatch(glyph.device, x, y, width, height);
  return null;
}
