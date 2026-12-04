// EZD-813 (AC-EZD-813-1, AC-EZD-813-2; S10 Extrude to 3D "Extrudes a closed section profile into a simple 3D piece the
// crew can rotate. Disabled unless a closed profile is selected or present. Annotations, freehand marks, open lines
// stay 2D"; S10 Validation "Extrude requires a closed profile"; vault/build/assumptions/EZD-813.md Settled "Which
// profile; default length"; EZD-804 Settled "Closed region for Hatch and Extrude"): which closed profile the Extrude
// button takes, the length it offers, and the extrusion saved on the detail. Pure; no three, no React (the 3D piece is
// built by detail-solid.ts, loaded with import() when it is shown).
// - A closed profile is a closed region (geometry closedRegions): a rectangle, circle, closed polyline, or a loop of
//   lines and arcs whose ends meet within 1/64". A raw stroke, an open polyline, a lone line and every annotation are
//   never one.
// - The profile: the selected closed region (a selected loop edge picks its loop); with none selected, the only closed
//   region when there is exactly one; else none (the button is off).
// - The stored extrusion names the region's anchor shape (`profileShapeId`: the shape itself, or a loop's first edge,
//   as a hatch does) and the length in inches. A profile extruded again takes the new length (never two pieces).
import {
  closedRegions,
  polygonArea,
  readLength,
  type DetailData,
  type DetailRegion,
  type Point,
} from '@ezdraft/geometry';

/** The closed regions of the detail's shapes on shown layers (the ones the canvas draws and a click can pick). */
function shownRegions(d: DetailData): DetailRegion[] {
  const shown = new Set(d.layers.filter((l) => l.visible).map((l) => l.id));
  return closedRegions(d.shapes.filter((s) => shown.has(s.layer)));
}

const regionShapes = (r: DetailRegion): readonly string[] => r.edges ?? [r.shapeId];

/**
 * The closed region the Extrude button takes: the selected one, else the only one; null when there is none to take
 * (nothing closed, several closed and none selected, or only open lines, strokes or annotations selected).
 */
export function extrudeProfile(d: DetailData, selection: readonly string[]): DetailRegion | null {
  const regions = shownRegions(d);
  const picked = new Set(selection);
  // The smallest selected region first, so a selected shape inside a loop picks itself.
  const selected = regions.filter((r) => regionShapes(r).some((id) => picked.has(id)));
  if (selected.length > 0) return selected.reduce((a, b) => (area(b) < area(a) ? b : a));
  if (picked.size > 0) return null;
  return regions.length === 1 ? regions[0]! : null;
}

const area = (r: DetailRegion): number => Math.abs(polygonArea(r.polygon));

/** The polygon of a stored extrusion's profile; null when the shape is gone or its loop no longer closes. */
export function extrusionPolygon(d: DetailData, profileShapeId: string): Point[] | null {
  return closedRegions(d.shapes).find((r) => r.shapeId === profileShapeId)?.polygon ?? null;
}

// A part size is written as its measures joined by × or x ("1 3/4 × 10 × 48", "3/4\" x 11 1/4\"").
const SIZE_SPLIT = /\s*[×xX*]\s*/;

/**
 * Settled "Which profile; default length": the largest measure in the size of the part the profile belongs to
 * ("1 3/4 × 10 × 48" → 48); null when no part holds it or its size has no measure (the length is then typed).
 */
export function defaultExtrudeLength(d: DetailData, region: DetailRegion): number | null {
  const ids = new Set(regionShapes(region));
  const part = d.parts.find((p) => p.shapeIds.some((s) => ids.has(s)));
  if (part === undefined) return null;
  let best: number | null = null;
  for (const piece of part.size.split(SIZE_SPLIT)) {
    const v = readLength(piece.trim().replace(/[“”]/g, '"').replace(/[‘’]/g, "'"));
    if (v !== null && v > 0 && (best === null || v > best)) best = v;
  }
  return best;
}

/** The detail with the profile extruded `length` inches: one extrusion per profile, a new length replaces the old. */
export function withExtrusion(
  d: DetailData,
  id: string,
  profileShapeId: string,
  length: number,
): DetailData {
  const old = d.extrusions.find((e) => e.profileShapeId === profileShapeId);
  if (old !== undefined)
    return {
      ...d,
      extrusions: d.extrusions.map((e) => (e === old ? { ...e, length } : e)),
    };
  return { ...d, extrusions: [...d.extrusions, { id, profileShapeId, length }] };
}

/** The stored extrusions whose profile still closes, with their polygons (what the 3D viewer shows). */
export function shownExtrusions(
  d: DetailData,
): { id: string; polygon: Point[]; length: number }[] {
  const out: { id: string; polygon: Point[]; length: number }[] = [];
  for (const e of d.extrusions) {
    const polygon = extrusionPolygon(d, e.profileShapeId);
    if (polygon !== null) out.push({ id: e.id, polygon, length: e.length });
  }
  return out;
}
