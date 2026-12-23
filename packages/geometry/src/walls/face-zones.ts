// EZD-3122 (2.5D build spec "Selections and materials > Wall zones": "Each zone has its own selection and its own
// takeoff area"; audit decision row 1 "Keep inside-face"; vault/build/assumptions/EZD-3122.md): the zones of one wall
// face, from its horizontal bands (schema/wall.ts `faces`). Each zone's net area is the wall's inside length (its stored
// line) times the band's height, less the part of each opening hosted on the wall that falls inside the band. An
// opening goes through the wall, so it is taken from both faces. Pure; model inches, areas in square inches and feet.
//
// EZD-3123 (spec "Wall zones": a face "also splits by area, such as backsplash between counter and wall cabinets, or a
// shower tile area to a set height"; "Zones follow the model"; vault/build/assumptions/EZD-3123.md): a face's area zones
// (schema/wall.ts `faceAreas`) follow the bands. A backsplash's shape is worked out every time from the counter
// cabinets hosted on the face and the wall cabinets above them (heights by EZD-3017, cabinets/heights.ts): along each
// counter, from the counter top to the lowest wall cabinet bottom above, or to the set top where none is. An area is
// its stored start, end and top. Each area zone's net area is its shape less the openings inside it, and the bands
// behind it lose exactly that area, so the face's zones still sum to the face's net area.
import {
  cabinetHasCounter,
  CABINET_COUNTERTOP_THICKNESS,
  hostedCabinetHeights,
} from '../cabinets/heights';
import { cabinetsOnWall } from '../cabinets/hosting';
import type { ModelDocument, ModelObject, WallFaceArea, WallFaceAreaKind } from '../schema';
import { wallDirection, type WallFaceSide } from './frame';
import { wallLength, type WallObject } from './wall';

/** A rectangle on the face: `lo` to `hi` inches along the wall from its start, `bottom` to `top` above the floor. */
export type FaceZonePiece = { lo: number; hi: number; bottom: number; top: number };

export type FaceZone = {
  /** The band's id, or null for a face with no bands (one zone of the whole face) and for an area zone. */
  bandId: string | null;
  /** EZD-3123: 'band' for a horizontal band (or the whole face), else the area zone's kind. */
  kind: 'band' | WallFaceAreaKind;
  /** EZD-3123: the area zone's id; null on a band. */
  areaId: string | null;
  /** EZD-3123: inches along the wall from its start; a band runs the wall's length. Zero on an empty backsplash. */
  start: number;
  end: number;
  /** Inches above the floor; on an area zone the lowest and highest of its pieces, zero on an empty one. */
  bottom: number;
  top: number;
  /** EZD-3123: the zone's shape before openings, as rectangles that do not overlap. */
  pieces: FaceZonePiece[];
  /** The band's selection, or null when it has none. */
  selectionId: string | null;
  /** The side's old catalog finish (finishItemId), on a face with no bands only; null on every band. */
  finishItemId: string | null;
  /** Net area: inside length times band height, less the openings inside the band and the area zones in front of it. */
  netAreaSqIn: number;
  netAreaSqFt: number;
};

const lower = (id: string) => id.toLowerCase();
type OpeningObject = Extract<ModelObject, { type: 'opening' }>;

// An opening's span along its host wall: its stored offset when set, else its centre projected on the wall's line.
function alongSpan(o: OpeningObject, wall: WallObject): { lo: number; hi: number } | null {
  const half = o.data.attributes.width / 2;
  const stored = o.data.geometry.offset;
  if (typeof stored === 'number') return { lo: stored - half, hi: stored + half };
  const d = wallDirection(wall);
  if (d === null) return null;
  const s = wall.data.geometry.start;
  const c = o.data.geometry.center;
  const along = (c.x - s.x) * d.x + (c.y - s.y) * d.y;
  return { lo: along - half, hi: along + half };
}

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

// The area of rectangle `r` inside the strip from `bottom` to `top`, less the openings inside both.
function netInStrip(
  r: FaceZonePiece,
  holes: readonly FaceZonePiece[],
  bottom: number,
  top: number,
): number {
  const b = Math.max(r.bottom, bottom);
  const t = Math.min(r.top, top);
  if (t <= b || r.hi <= r.lo) return 0;
  const cut = holes.reduce(
    (sum, h) => sum + overlap(h.lo, h.hi, r.lo, r.hi) * overlap(h.bottom, h.top, b, t),
    0,
  );
  return Math.max(0, (r.hi - r.lo) * (t - b) - cut);
}

// A backsplash's shape on the face, from the model: along each counter (a non-demo base-row member hosted on the face
// with its counter flag, cabinetHasCounter), from the counter top (its box top by EZD-3017 plus the counter's
// thickness) up to the lowest bottom of the non-demo wall cabinets above that stretch, else to `setTop`. The wall is
// split at every counter and wall cabinet edge; a stretch where the top is not above the counter has no backsplash.
function backsplashPieces(
  objects: readonly ModelObject[],
  wallId: string,
  side: WallFaceSide,
  length: number,
  setTop: number,
): FaceZonePiece[] {
  const counters: FaceZonePiece[] = [];
  const uppers: FaceZonePiece[] = [];
  for (const { cabinet, offset, group } of cabinetsOnWall(objects, wallId, side)) {
    if (cabinet.data.status === 'demo') continue;
    const lo = Math.max(0, offset);
    const hi = Math.min(length, offset + cabinet.data.attributes.width);
    if (hi <= lo) continue;
    if (group === 'wall') {
      const span = hostedCabinetHeights(cabinet, 'upper', objects);
      if (span !== null) uppers.push({ lo, hi, bottom: span.bottom, top: span.top });
    } else if (cabinetHasCounter(cabinet, 'base')) {
      const span = hostedCabinetHeights(cabinet, 'base', objects);
      if (span !== null)
        counters.push({ lo, hi, bottom: 0, top: span.top + CABINET_COUNTERTOP_THICKNESS });
    }
  }
  const cuts = [...new Set([...counters, ...uppers].flatMap((r) => [r.lo, r.hi]))].sort(
    (a, b) => a - b,
  );
  const pieces: FaceZonePiece[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const lo = cuts[i] as number;
    const hi = cuts[i + 1] as number;
    const inside = (r: FaceZonePiece) => r.lo <= lo && r.hi >= hi;
    const under = counters.filter(inside);
    if (under.length === 0) continue;
    const bottom = Math.max(...under.map((r) => r.top));
    const above = uppers.filter((r) => inside(r) && r.bottom >= bottom);
    const top = above.length === 0 ? setTop : Math.min(...above.map((r) => r.bottom));
    if (top <= bottom) continue;
    const last = pieces[pieces.length - 1];
    // Join a stretch to the one before when they meet at the same heights, so a run reads as few rectangles.
    if (last !== undefined && last.hi === lo && last.bottom === bottom && last.top === top)
      last.hi = hi;
    else pieces.push({ lo, hi, bottom, top });
  }
  return pieces;
}

// An area zone's shape: its stored start, end and top from the floor, clipped to the wall's length and height.
function areaPieces(
  a: WallFaceArea,
  model: ModelDocument,
  wallId: string,
  side: WallFaceSide,
  length: number,
  height: number,
): FaceZonePiece[] {
  if (a.kind === 'backsplash')
    return backsplashPieces(model.objects, wallId, side, length, Math.min(a.setTop, height));
  const lo = Math.max(0, a.start);
  const hi = Math.min(length, a.end);
  const top = Math.min(height, a.top);
  return hi > lo && top > 0 ? [{ lo, hi, bottom: 0, top }] : [];
}

/**
 * The zones of the `side` face of wall `wallId`, from the floor up, or null when the model holds no such wall. A face
 * with no bands is one zone from the floor to the wall's height wearing the side's old finish.
 */
export function faceZones(
  model: ModelDocument,
  wallId: string,
  side: WallFaceSide,
): FaceZone[] | null {
  const found = model.objects.find((o) => o.type === 'wall' && lower(o.id) === lower(wallId));
  if (found?.type !== 'wall') return null;
  const wall: WallObject = found;
  const a = wall.data.attributes;
  const height = a.height;
  const length = wallLength(wall.data.geometry);

  // Each hosted, non-demo opening as a rectangle on the face, clipped to the wall's length and height.
  const holes: FaceZonePiece[] = [];
  for (const o of model.objects) {
    if (o.type !== 'opening' || o.data.status === 'demo') continue;
    const host = o.data.geometry.hostWallId;
    if (host === null || lower(host) !== lower(wall.id)) continue;
    const span = alongSpan(o, wall);
    if (span === null) continue;
    const lo = Math.max(0, span.lo);
    const hi = Math.min(length, span.hi);
    const bottom = o.data.attributes.sillHeight;
    const top = Math.min(height, bottom + o.data.attributes.height);
    if (hi > lo && top > bottom) holes.push({ lo, hi, bottom, top });
  }

  // EZD-3123: each area zone's shape, worked out from the model now.
  const areas = (a.faceAreas?.[side] ?? []).map((area) => ({
    area,
    pieces: areaPieces(area, model, wall.id, side, length, height),
  }));
  const allPieces = areas.flatMap((z) => z.pieces);

  const zone = (
    bandId: string | null,
    bottom: number,
    top: number,
    selectionId: string | null,
    finishItemId: string | null,
  ): FaceZone => {
    const gross = length * (top - bottom);
    const cut = holes.reduce(
      (sum, h) => sum + (h.hi - h.lo) * overlap(h.bottom, h.top, bottom, top),
      0,
    );
    // EZD-3123: the area zones in front of the band take their net area inside it out of the band.
    const taken = allPieces.reduce((sum, r) => sum + netInStrip(r, holes, bottom, top), 0);
    const net = Math.max(0, gross - cut - taken);
    return {
      bandId,
      kind: 'band',
      areaId: null,
      start: 0,
      end: length,
      bottom,
      top,
      pieces: [{ lo: 0, hi: length, bottom, top }],
      selectionId,
      finishItemId,
      netAreaSqIn: net,
      netAreaSqFt: net / 144,
    };
  };

  const areaZone = ({ area, pieces }: (typeof areas)[number]): FaceZone => {
    const net = pieces.reduce((sum, r) => sum + netInStrip(r, holes, 0, height), 0);
    const has = pieces.length > 0;
    return {
      bandId: null,
      kind: area.kind,
      areaId: area.id,
      start: has ? Math.min(...pieces.map((r) => r.lo)) : 0,
      end: has ? Math.max(...pieces.map((r) => r.hi)) : 0,
      bottom: has ? Math.min(...pieces.map((r) => r.bottom)) : 0,
      top: has ? Math.max(...pieces.map((r) => r.top)) : 0,
      pieces,
      selectionId: area.selectionId,
      finishItemId: null,
      netAreaSqIn: net,
      netAreaSqFt: net / 144,
    };
  };

  const bands = a.faces?.[side] ?? [];
  const out: FaceZone[] = [];
  if (bands.length === 0) out.push(zone(null, 0, height, null, a.finishItemId?.[side] ?? null));
  let bottom = 0;
  for (const b of bands) {
    const top = b.top ?? height;
    out.push(zone(b.id, bottom, top, b.selectionId, null));
    bottom = top;
  }
  return [...out, ...areas.map(areaZone)];
}
