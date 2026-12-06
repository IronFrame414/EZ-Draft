// EZD-901b (11 rules 3, 4, 5; vault/build/assumptions/EZD-901b.md Settled "One draw call per layer", "Zoom
// threshold"): one reference layer buffer (EZD-901a reference-dxf/format.ts) turned into what the plan draws, in the
// worker: line vertices (xyz) with the pattern-hatch lines last, fill triangles (xyz) and text quads on the plan's
// glyph atlas (positions xyz and uvs). The main thread only wraps these arrays, so no main-thread task scales with
// the drawing. Workers may not import editor code, so the atlas cell numbers are copied here and held equal to
// editor/plan/glyph-atlas.ts by reference.test.ts. One space per call: model space (0) by default, or a paper-space
// layout (EZD-905), whose own and view files hold only that space.
// EZD-902 (S11 "Snap to reference"; vault/build/assumptions/EZD-902.md Settled "Snap, measure, dimension"): the layer's
// snap index is built here too: the buffer's own snap points and grid, which linework segments are straight (a
// middle snap), and a grid over the linework (referenceSegmentGrid), so the page only looks cells up.
import {
  DRAWING_FONTS,
  referenceSegmentGrid,
  type ReferenceSnapLayer,
  type ReferenceText,
} from '@ezdraft/geometry';
import {
  ENTITY_TYPE_CODES,
  REFERENCE_GLYPH_CHARS,
  type LayerBuffer,
} from '../../server/jobs/reference-dxf/format';

/** Copies of editor/plan/glyph-atlas.ts (ATLAS_SIZE_PX, ATLAS_CELL_PX, ATLAS_COLUMNS, ATLAS_FONT_PX, ATLAS_PAD_PX, ATLAS_BASELINE_PX). */
export const REFERENCE_ATLAS = {
  sizePx: 1024,
  cellPx: 64,
  columns: 16,
  fontPx: 40,
  padPx: 12,
  baselinePx: 46,
} as const;

export type ReferenceLayerGeometry = {
  // Line vertices, xyz, two per segment; vertices from `hatchFrom` on are pattern-hatch lines.
  lines: Float32Array;
  hatchFrom: number;
  // Fill triangle vertices, xyz.
  fills: Float32Array;
  // Text quads, two triangles per glyph: positions xyz and uvs.
  textPositions: Float32Array;
  textUvs: Float32Array;
  glyphs: number;
  // The box around every drawn vertex (lines, fills, text quads), in the layer's own coordinates; null when nothing
  // is drawn. Built here so the page never walks the arrays (the plan's reference cache clips to it).
  bounds: ReferenceBounds | null;
  // EZD-902: the snap index over `lines` (its first hatchFrom / 2 segments, the linework); layerGeometry always
  // builds it (optional for layers made elsewhere, which then draw without snaps).
  snap?: ReferenceSnapLayer;
};

export type ReferenceBounds = { minX: number; minY: number; maxX: number; maxY: number };

function boundsOf(arrays: Float32Array[]): ReferenceBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const a of arrays) {
    for (let i = 0; i + 1 < a.length; i += 3) {
      const x = a[i]!;
      const y = a[i + 1]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return minX <= maxX && minY <= maxY ? { minX, minY, maxX, maxY } : null;
}

const A = REFERENCE_ATLAS;
const CELL_UV = A.cellPx / A.sizePx;
// Quad corners in em around a pen on the baseline (the atlas cell around one glyph). The plan's own text sits on
// the midline (TEXT_MIDLINE_EM); a reference pen is on the baseline, so that shift is left out.
const X0_EM = -A.padPx / A.fontPx;
const X1_EM = (A.cellPx - A.padPx) / A.fontPx;
const Y0_EM = -(A.cellPx - A.baselinePx) / A.fontPx;
const Y1_EM = A.baselinePx / A.fontPx;
// DM Mono 400 is the atlas's first font, so its cell is the character's place in the atlas list.
const CELL_OF = new Map<number, number>(
  [...REFERENCE_GLYPH_CHARS].map((ch, i) => [ch.codePointAt(0)!, i]),
);

/** The atlas uv rectangle of a code point in DM Mono 400, or null when the atlas does not hold it (or it is a space). */
export function referenceGlyphCell(
  cp: number,
): { u0: number; v0: number; u1: number; v1: number } | null {
  if (cp === 0x20) return null;
  const i = CELL_OF.get(cp);
  if (i === undefined) return null;
  const u0 = ((i % A.columns) * A.cellPx) / A.sizePx;
  const v0 = (Math.floor(i / A.columns) * A.cellPx) / A.sizePx;
  return { u0, v0, u1: u0 + CELL_UV, v1: v0 + CELL_UV };
}

const HATCH = ENTITY_TYPE_CODES.HATCH;
// Entities drawn as straight segments, whose segment middles are snaps (an arc's chords are not).
const STRAIGHT = new Set<number>([
  ENTITY_TYPE_CODES.LINE,
  ENTITY_TYPE_CODES.LWPOLYLINE,
  ENTITY_TYPE_CODES.POLYLINE,
]);

export function layerGeometry(b: LayerBuffer, space = 0): ReferenceLayerGeometry {
  // Segment ranges of this space, split into linework and pattern-hatch lines (11 rule 5).
  const plain: Array<[number, number]> = [];
  const plainStraight: boolean[] = [];
  // EZD-907: each linework entity's DXF type code, for Pick's "{layer} · {type}".
  const plainType: number[] = [];
  // EZD-906 (Tool: Convert): each linework entity's record index in the buffer.
  const plainRecord: number[] = [];
  const hatch: Array<[number, number]> = [];
  const tris: Array<[number, number]> = [];
  const glyphRanges: Array<[number, number]> = [];
  let plainSegs = 0;
  let hatchSegs = 0;
  let triCount = 0;
  let glyphCount = 0;
  for (const [record, e] of b.entities.entries()) {
    if (e.space !== space) continue;
    if (e.segCount > 0) {
      if (ENTITY_TYPE_CODES[e.type] === HATCH) {
        hatch.push([e.segStart, e.segCount]);
        hatchSegs += e.segCount;
      } else {
        plain.push([e.segStart, e.segCount]);
        plainStraight.push(STRAIGHT.has(ENTITY_TYPE_CODES[e.type]));
        plainType.push(ENTITY_TYPE_CODES[e.type]);
        plainRecord.push(record);
        plainSegs += e.segCount;
      }
    }
    if (e.triCount > 0) {
      tris.push([e.triStart, e.triCount]);
      triCount += e.triCount;
    }
    if (e.glyphCount > 0) {
      glyphRanges.push([e.glyphStart, e.glyphCount]);
      glyphCount += e.glyphCount;
    }
  }

  const lines = new Float32Array((plainSegs + hatchSegs) * 6);
  let w = 0;
  const putSegments = (ranges: Array<[number, number]>) => {
    for (const [start, count] of ranges) {
      for (let s = start; s < start + count; s++) {
        const r = s * 4;
        lines[w++] = b.segments[r]!;
        lines[w++] = b.segments[r + 1]!;
        lines[w++] = 0;
        lines[w++] = b.segments[r + 2]!;
        lines[w++] = b.segments[r + 3]!;
        lines[w++] = 0;
      }
    }
  };
  putSegments(plain);
  putSegments(hatch);

  const fills = new Float32Array(triCount * 9);
  w = 0;
  for (const [start, count] of tris) {
    for (let t = start; t < start + count; t++) {
      const r = t * 6;
      for (let k = 0; k < 3; k++) {
        fills[w++] = b.triangles[r + 2 * k]!;
        fills[w++] = b.triangles[r + 2 * k + 1]!;
        fills[w++] = 0;
      }
    }
  }

  const textPositions = new Float32Array(glyphCount * 18);
  const textUvs = new Float32Array(glyphCount * 12);
  let p = 0;
  let u = 0;
  let glyphs = 0;
  for (const [start, count] of glyphRanges) {
    for (let g = start; g < start + count; g++) {
      const r = g * 5;
      const cell = referenceGlyphCell(b.glyphs[r + 4]!);
      if (cell === null) continue;
      const px = b.glyphs[r]!;
      const py = b.glyphs[r + 1]!;
      const em = b.glyphs[r + 2]!;
      const rot = b.glyphs[r + 3]!;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const x0 = X0_EM * em;
      const x1 = X1_EM * em;
      const y0 = Y0_EM * em;
      const y1 = Y1_EM * em;
      const place = (x: number, y: number) => {
        textPositions[p++] = px + x * cos - y * sin;
        textPositions[p++] = py + x * sin + y * cos;
        textPositions[p++] = 0;
      };
      // BL, BR, TR, BL, TR, TL (as editor/plan/glyph-atlas.ts layoutText).
      place(x0, y0);
      place(x1, y0);
      place(x1, y1);
      place(x0, y0);
      place(x1, y1);
      place(x0, y1);
      textUvs.set(
        [
          cell.u0,
          cell.v1,
          cell.u1,
          cell.v1,
          cell.u1,
          cell.v0,
          cell.u0,
          cell.v1,
          cell.u1,
          cell.v0,
          cell.u0,
          cell.v0,
        ],
        u,
      );
      u += 12;
      glyphs += 1;
    }
  }

  const texts = glyphs === glyphCount ? textPositions : textPositions.slice(0, p);
  const straight = new Uint8Array(plainSegs);
  const segmentEntity = new Uint32Array(plainSegs);
  let k = 0;
  plain.forEach(([, count], i) => {
    straight.fill(plainStraight[i] ? 1 : 0, k, k + count);
    segmentEntity.fill(i, k, k + count);
    k += count;
  });
  return {
    lines,
    hatchFrom: plainSegs * 2,
    fills,
    textPositions: texts,
    textUvs: glyphs === glyphCount ? textUvs : textUvs.slice(0, u),
    glyphs,
    bounds: boundsOf([lines, fills, texts]),
    snap: {
      lines,
      segments: plainSegs,
      straight,
      segmentEntity,
      entityTypes: Uint8Array.from(plainType),
      // Only model space is converted (assumptions/EZD-906.md "a paper-space layout is never read"): a layout's
      // entities carry no record, so the Convert tool picks nothing while a layout is shown.
      ...(space === 0 ? { entityRecord: Uint32Array.from(plainRecord) } : {}),
      segmentGrid: referenceSegmentGrid(lines, plainSegs),
      texts: referenceTexts(b, glyphRanges),
      points: b.snapPoints.slice(),
      pointGrid: { ...b.snapGrid },
      pointCells: b.snapCells.slice(),
    },
  };
}

// At most this many spaces are put back between two characters of one line of text.
const TEXT_GAP_SPACES_MAX = 20;

/**
 * EZD-912 (Q-0786; vault/build/assumptions/EZD-912.md Settled "The gray copy": "Text and hatches are kept as lines and
 * text"): the layer's text read back from the buffer's glyph pens. The converter writes one pen per character, along
 * the text's baseline, and none for a space (reference-dxf/convert.ts `text`), so within one entity a run of pens
 * with the same size and turn, each farther along the same baseline, is one line of text; a gap of n character
 * advances between two pens is n − 1 spaces. A new baseline (an MTEXT's next line) starts a new line of text.
 */
export function referenceTexts(
  b: Pick<LayerBuffer, 'glyphs'>,
  ranges: ReadonlyArray<readonly [number, number]>,
): ReferenceText[] {
  const font = DRAWING_FONTS['dm-mono-400'];
  const advance = (cp: number, em: number) =>
    ((font.advances[cp] ?? font.notdefAdvance) / font.unitsPerEm) * em;
  const out: ReferenceText[] = [];
  for (const [start, count] of ranges) {
    let run: (ReferenceText & { along: number; cp: number }) | null = null;
    const close = () => {
      if (run !== null) {
        const { along, cp, ...t } = run;
        out.push({ ...t, width: along + advance(cp, t.em) });
      }
      run = null;
    };
    for (let g = start; g < start + count; g++) {
      const r = g * 5;
      const x = b.glyphs[r]!;
      const y = b.glyphs[r + 1]!;
      const em = b.glyphs[r + 2]!;
      const rot = b.glyphs[r + 3]!;
      const cp = b.glyphs[r + 4]!;
      if (!(em > 0)) continue;
      const ch = String.fromCodePoint(cp);
      const cur: (ReferenceText & { along: number; cp: number }) | null = run;
      if (cur !== null && Math.abs(cur.em - em) <= 1e-4 * em && Math.abs(cur.rot - rot) <= 1e-4) {
        const cos = Math.cos(rot);
        const sin = Math.sin(rot);
        const along = (x - cur.x) * cos + (y - cur.y) * sin;
        const off = -(x - cur.x) * sin + (y - cur.y) * cos;
        if (Math.abs(off) <= 0.05 * em && along > cur.along) {
          const steps = Math.round((along - cur.along) / advance(cur.cp, em));
          const spaces = Math.min(TEXT_GAP_SPACES_MAX, Math.max(0, steps - 1));
          cur.text += ' '.repeat(spaces) + ch;
          cur.along = along;
          cur.cp = cp;
          continue;
        }
      }
      close();
      run = { x, y, em, rot, width: 0, text: ch, along: 0, cp };
    }
    close();
  }
  return out;
}
