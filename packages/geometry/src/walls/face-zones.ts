// EZD-3122 (2.5D build spec "Selections and materials > Wall zones": "Each zone has its own selection and its own
// takeoff area"; audit decision row 1 "Keep inside-face"; vault/build/assumptions/EZD-3122.md): the zones of one wall
// face, from its horizontal bands (schema/wall.ts `faces`). Each zone's net area is the wall's inside length (its stored
// line) times the band's height, less the part of each opening hosted on the wall that falls inside the band. An
// opening goes through the wall, so it is taken from both faces. Pure; model inches, areas in square inches and feet.
import type { ModelDocument, ModelObject } from '../schema';
import { wallDirection, type WallFaceSide } from './frame';
import { wallLength, type WallObject } from './wall';

export type FaceZone = {
  /** The band's id, or null for a face with no bands (one zone of the whole face). */
  bandId: string | null;
  /** Inches above the floor. */
  bottom: number;
  top: number;
  /** The band's selection, or null when it has none. */
  selectionId: string | null;
  /** The side's old catalog finish (finishItemId), on a face with no bands only; null on every band. */
  finishItemId: string | null;
  /** Net area: inside length times band height, less the openings inside the band. */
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
  const holes: { lo: number; hi: number; bottom: number; top: number }[] = [];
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
    const net = Math.max(0, gross - cut);
    return {
      bandId,
      bottom,
      top,
      selectionId,
      finishItemId,
      netAreaSqIn: net,
      netAreaSqFt: net / 144,
    };
  };

  const bands = a.faces?.[side] ?? [];
  if (bands.length === 0) return [zone(null, 0, height, null, a.finishItemId?.[side] ?? null)];
  const out: FaceZone[] = [];
  let bottom = 0;
  for (const b of bands) {
    const top = b.top ?? height;
    out.push(zone(b.id, bottom, top, b.selectionId, null));
    bottom = top;
  }
  return out;
}
