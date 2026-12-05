// EZD-911 (S11 Send markup back "DXF exports to layer Z-MARKUP-WP"; 08 Exports "Markup back to architect | PDF overlay
// or DXF layer | Markup layer only"; AC-EZD-911-1; vault/build/assumptions/EZD-911.md Settled "What is exported", "DXF"):
// the markup DXF writer. Markup in, DXF text out; no database, no Storage.
//
// Only the markup is written, every entity on layer Z-MARKUP-WP, in the reference DXF's own coordinates and units
// (markup is stored that way, EZD-907 Settled "Which coordinates markup is stored in"), with the file's own $INSUNITS,
// so the file overlays the architect's drawing as it is. Written with @tarikjabiri/dxf, as the CAD export (EZD-913):
// - Cloud: EZD-232's scallops around its two corners (packages/geometry cloudScallops), each an ARC.
// - Arrow: a LINE from tail to head, and the head a filled triangle (a SOLID HATCH: the writer has no SOLID entity, and
//   the SOLID HATCH is the fill docs/architecture.md DXF "Writer" proves).
// - Text: a TEXT at its point.
// - Dim: the dimension LINE with a tick LINE across each end (as the screen draws it) and its length TEXT at the middle.
// - Comment: a CIRCLE at the pin with its number TEXT inside, and "{author}: {text}" TEXT beside it.
// Sizes are paper sizes at 1/4" = 1'-0" (48 model inches per paper inch), turned into the file's units.
import {
  Colors,
  DxfWriter,
  HatchBoundaryPaths,
  HatchPolylineBoundary,
  HatchPredefinedPatterns,
  LineTypes,
  TextHorizontalAlignment,
  TextVerticalAlignment,
  pattern,
  point3d,
  vertex,
} from '@tarikjabiri/dxf';
import {
  cloudScallops,
  formatLength,
  PLAN_DISPLAY_DENOMINATOR,
  REVISION_SCALLOP_PAPER_IN,
} from '@ezdraft/geometry';

export const MARKUP_LAYER = 'Z-MARKUP-WP';

/** The markup kinds sent back (S11 Decision 8; cabinet tags and plan sketches are not reference markup). */
export const EXPORTED_KINDS = ['cloud', 'comment', 'arrow', 'text', 'dim'] as const;
export type ExportedKind = (typeof EXPORTED_KINDS)[number];

export type Pt = { x: number; y: number };

/** One markup as stored: geometry in the reference DXF's own units. */
export type ExportMarkup = {
  kind: ExportedKind;
  geometry: Record<string, unknown>;
  text: string | null;
  number: number | null;
  authorName: string | null;
};

/** Model inches per paper inch at 1/4" = 1'-0", the scale markup sizes are given at. */
export const MARKUP_MODEL_IN_PER_PAPER_IN = 48;
/** Paper sizes (inches): text, the arrow head (length; its width is half), the dimension tick, the comment pin. */
export const MARKUP_TEXT_PAPER_IN = 1 / 8;
export const MARKUP_HEAD_PAPER_IN = 1 / 8;
export const MARKUP_PIN_RADIUS_PAPER_IN = 3 / 32;

export const isPt = (v: unknown): v is Pt =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as Pt).x === 'number' &&
  typeof (v as Pt).y === 'number' &&
  Number.isFinite((v as Pt).x) &&
  Number.isFinite((v as Pt).y);

/** The outline of a rectangular cloud between two corners, counter-clockwise (EZD-232 rectCloudData). */
export function cloudBoundary(a: Pt, b: Pt): Pt[] {
  const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/** The arrow head's corners: the tip at `to`, the base `head` back along the shaft, `head` / 2 wide. */
export function arrowHead(from: Pt, to: Pt, head: number): [Pt, Pt, Pt] | null {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len < 1e-9) return null;
  const ux = (to.x - from.x) / len;
  const uy = (to.y - from.y) / len;
  const back = { x: to.x - ux * head, y: to.y - uy * head };
  const nx = -uy * head * 0.25;
  const ny = ux * head * 0.25;
  return [to, { x: back.x + nx, y: back.y + ny }, { x: back.x - nx, y: back.y - ny }];
}

/** A dimension's two end ticks, `tick` long, square to the line. */
export function dimTicks(from: Pt, to: Pt, tick: number): [Pt, Pt][] {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len < 1e-9) return [];
  const nx = (-(to.y - from.y) / len) * tick * 0.5;
  const ny = ((to.x - from.x) / len) * tick * 0.5;
  return [
    [
      { x: from.x - nx, y: from.y - ny },
      { x: from.x + nx, y: from.y + ny },
    ],
    [
      { x: to.x - nx, y: to.y - ny },
      { x: to.x + nx, y: to.y + ny },
    ],
  ];
}

/** The dimension's label: its stored length in inches at plan precision 1/2" (as the screen, EZD-907). */
export function dimText(lengthInches: number): string {
  return formatLength(Math.max(0, lengthInches), PLAN_DISPLAY_DENOMINATOR);
}

/** "{author}: {text}" for a comment, "{text}" when the author is unknown. */
export function commentText(m: Pick<ExportMarkup, 'authorName' | 'text'>): string {
  const author = (m.authorName ?? '').trim();
  const text = m.text ?? '';
  return author === '' ? text : `${author}: ${text}`;
}

/**
 * Typed text as one DXF line. The writer puts a TEXT value in the file as it is, one group per line, so a line break
 * (or any other control character) in a markup's text or an author's name would start new group lines: an unreadable
 * file, or entities on another layer (AC-EZD-911-1). Each run of them becomes one space.
 */
export function dxfLine(value: string): string {
  let out = '';
  let gap = false;
  for (const ch of value) {
    const c = ch.codePointAt(0)!;
    // C0 and C1 control characters, DEL, and the Unicode line and paragraph separators.
    if (c <= 0x1f || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) {
      gap = true;
      continue;
    }
    out += gap ? ` ${ch}` : ch;
    gap = false;
  }
  return out.trim();
}

export type MarkupDxfInput = {
  // The reference file's $INSUNITS code (0 unitless, 1 inches, 2 feet, 4 mm, 5 cm, 6 m) and its inches per unit.
  insUnits: number;
  inchesPerUnit: number;
  markups: readonly ExportMarkup[];
};

const norm = (deg: number) => ((deg % 360) + 360) % 360;

export function writeMarkupDxf(input: MarkupDxfInput): string {
  const dxf = new DxfWriter();
  dxf.setUnits(input.insUnits);
  dxf.addLayer(MARKUP_LAYER, Colors.Red, LineTypes.Continuous);
  const layerName = MARKUP_LAYER;
  // Paper inches to the file's units at 1/4" = 1'-0".
  const k = input.inchesPerUnit > 0 ? input.inchesPerUnit : 1;
  const u = (paperIn: number) => (paperIn * MARKUP_MODEL_IN_PER_PAPER_IN) / k;
  const textH = u(MARKUP_TEXT_PAPER_IN);
  const v = (p: Pt) => point3d(p.x, p.y, 0);
  const line = (a: Pt, b: Pt) => dxf.addLine(v(a), v(b), { layerName });
  const text = (at: Pt, typed: string, centred: boolean) => {
    const value = dxfLine(typed);
    if (value === '') return;
    dxf.addText(v(at), textH, value, {
      layerName,
      ...(centred
        ? {
            horizontalAlignment: TextHorizontalAlignment.Center,
            verticalAlignment: TextVerticalAlignment.Middle,
            secondAlignmentPoint: v(at),
          }
        : {}),
    });
  };

  for (const m of input.markups) {
    const g = m.geometry;
    switch (m.kind) {
      case 'cloud': {
        if (!isPt(g.a) || !isPt(g.b)) break;
        for (const s of cloudScallops(cloudBoundary(g.a, g.b), u(REVISION_SCALLOP_PAPER_IN)))
          dxf.addArc(v(s.center), s.radius, norm(s.startAngle), norm(s.endAngle), { layerName });
        break;
      }
      case 'arrow': {
        if (!isPt(g.from) || !isPt(g.to)) break;
        line(g.from, g.to);
        const head = arrowHead(g.from, g.to, u(MARKUP_HEAD_PAPER_IN));
        if (head === null) break;
        const boundary = new HatchBoundaryPaths();
        boundary.addPolylineBoundary(new HatchPolylineBoundary(head.map((p) => vertex(p.x, p.y))));
        dxf.addHatch(boundary, pattern({ name: HatchPredefinedPatterns.SOLID }), { layerName });
        break;
      }
      case 'text': {
        if (!isPt(g.at)) break;
        text(g.at, m.text ?? '', false);
        break;
      }
      case 'dim': {
        if (!isPt(g.from) || !isPt(g.to)) break;
        line(g.from, g.to);
        for (const [a, b] of dimTicks(g.from, g.to, u(MARKUP_HEAD_PAPER_IN))) line(a, b);
        const length =
          typeof g.length === 'number' && Number.isFinite(g.length)
            ? g.length
            : Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y);
        text({ x: (g.from.x + g.to.x) / 2, y: (g.from.y + g.to.y) / 2 }, dimText(length * k), true);
        break;
      }
      case 'comment': {
        if (!isPt(g.at)) break;
        const r = u(MARKUP_PIN_RADIUS_PAPER_IN);
        dxf.addCircle(v(g.at), r, { layerName });
        if (m.number !== null) text(g.at, String(m.number), true);
        text({ x: g.at.x + r * 1.5, y: g.at.y - textH / 2 }, commentText(m), false);
        break;
      }
    }
  }
  return dxf.stringify();
}
