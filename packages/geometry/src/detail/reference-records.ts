// EZD-906 (S11 Tool: Convert "Click or box-select reference entities to convert"; vault/build/assumptions/EZD-906.md
// Settled "Convert tool": a box picks every entity inside it, by record index in the layer buffer, on visible layers
// only): the box select over ReferenceSnapIndex.shownLayers. Kept here beside EZD-912's referenceSegmentsIn so the
// editor's first download does not carry it (the lazy reference module calls it). One pass over each shown layer (a
// one-off on a drag, so no grid). Pure.
import type { Point } from '../schema';
import type { ReferenceEntityHit, ReferenceSnapLayer } from '../snap/reference-snap';

/**
 * Every shown linework entity lying wholly inside the box between two corners (the index's inches, before the
 * origin is taken off), each with its layer, DXF type code, record index and segments (xy pairs, origin added back),
 * in layer order then entity order. Layers that keep no record indexes give nothing.
 */
export function referenceRecordsIn(
  shown: {
    origin: Point;
    layers: readonly { name?: string; shown: boolean; layer: ReferenceSnapLayer }[];
  },
  a: Point,
  b: Point,
): ReferenceEntityHit[] {
  const { origin } = shown;
  const minX = Math.min(a.x, b.x) - origin.x;
  const minY = Math.min(a.y, b.y) - origin.y;
  const maxX = Math.max(a.x, b.x) - origin.x;
  const maxY = Math.max(a.y, b.y) - origin.y;
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return [];
  const inside = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  const out: ReferenceEntityHit[] = [];
  for (const entry of shown.layers) {
    const l = entry.layer;
    const own = l.segmentEntity;
    const records = l.entityRecord;
    if (!entry.shown || entry.name === undefined || own === undefined || records === undefined) continue;
    // An entity's segments are consecutive: walk them a run at a time.
    let s = 0;
    while (s < l.segments) {
      const ordinal = own[s]!;
      const segments: number[] = [];
      let all = true;
      for (; s < l.segments && own[s] === ordinal; s++) {
        const r = s * 6;
        const x0 = l.lines[r]!;
        const y0 = l.lines[r + 1]!;
        const x1 = l.lines[r + 3]!;
        const y1 = l.lines[r + 4]!;
        if (!inside(x0, y0) || !inside(x1, y1)) all = false;
        else if (all) segments.push(x0 + origin.x, y0 + origin.y, x1 + origin.x, y1 + origin.y);
      }
      const record = records[ordinal];
      if (!all || record === undefined) continue;
      out.push({ layer: entry.name, type: l.entityTypes?.[ordinal] ?? null, segments, record });
    }
  }
  return out;
}
