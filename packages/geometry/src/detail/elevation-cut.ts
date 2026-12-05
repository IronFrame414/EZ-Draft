// EZD-2035 (Q-0914 "B"; S10 Entry points "cut from model (section line on a plan or elevation)"; AC-EZD-2035-2 "A
// vertical section line across a wall in elevation gives the same closed regions as EZD-811's perpendicular plan cut
// of that wall ... each cabinet box and countertop the line crosses adds one closed region of its stored depth by its
// height"; vault/build/assumptions/EZD-2035.md): the regions a vertical section line on an elevation cuts.
//
// An elevation is one face of a wall (ElevationFace). A vertical line at a distance `s` along that wall is the plan
// cut perpendicular to the wall at `s`, looking along the wall, from the room in front of the face through the wall:
// - the wall's layers, exactly as EZD-811's sectionCut gives them for that perpendicular plan line (only this wall
//   is cut; an opening at `s` leaves the wall uncut, as there);
// - each cabinet box (`cabinet_box` member) of the runs standing on this face whose width holds `s`: its stored depth
//   out from the face by its stored height (a base box from the floor, an upper from the upper row's bottom);
// - each countertop piece of this face the plan line crosses (its span starts at the wall face or over the base
//   boxes cut there; a piece across a gap out in the room is not cut): the length the line runs inside its outline
//   by its stored thickness, set on the base boxes cut there (else on a standard base, CABINET_BASE_HEIGHT).
// Detail inches, as sectionCut: x along the cut from the room side (0 at the front of the frontmost region), y the
// height above the floor. Left to right. Pure.
import type { ElevationFace, ModelObject, Point, WallData } from '../schema';
import { cabinetRunLayout } from '../cabinets/elevation';
import { CABINET_BASE_HEIGHT } from '../cabinets/autofill';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { sub } from '../vec';
import { wallFaceOffsets } from '../walls/wall';
import { sectionCut } from './section-cut';

export type ElevationCutRegion = {
  /** The wall, cabinet box or countertop piece the region is cut from. */
  objectId: string;
  kind: 'wall_layer' | 'cabinet_box' | 'countertop';
  a: Point;
  b: Point;
};

type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;

const tol = COMPARISON_TOLERANCE_IN;
/** A countertop span starting within this of the wall face, or of the front of the base boxes cut, is this face's. */
export const COUNTERTOP_FACE_GAP_IN = 1;
const lower = (s: string) => s.toLowerCase();

/** The distance along the plan cut line `from`→`to` (as fractions of its length) where it is inside the outline. */
function insideSpans(from: Point, to: Point, outline: readonly Point[]): [number, number][] {
  const d = sub(to, from);
  const ts: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]!;
    const q = outline[(i + 1) % outline.length]!;
    const e = sub(q, p);
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const w = sub(p, from);
    const t = (w.x * e.y - w.y * e.x) / den;
    const u = (w.x * d.y - w.y * d.x) / den;
    if (u >= 0 && u < 1 && t >= 0 && t <= 1) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < ts.length; i += 2) if (ts[i + 1]! - ts[i]! > 1e-12) out.push([ts[i]!, ts[i + 1]!]);
  return out;
}

/** The regions a vertical section at distance `s` along the face's wall cuts (empty when the wall is not found). */
export function elevationSectionCut(
  face: ElevationFace,
  s: number,
  objects: readonly ModelObject[],
): ElevationCutRegion[] {
  const wall = objects.find((o) => o.type === 'wall' && lower(o.id) === lower(face.wallId));
  if (wall === undefined || wall.type !== 'wall') return [];
  const w: WallData = wall.data;
  const { start, end } = w.geometry;
  const len = Math.hypot(end.x - start.x, end.y - start.y);
  if (len <= tol) return [];
  const dir: Point = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
  const n: Point = { x: -dir.y, y: dir.x };
  // Out from the face into the room: +n for the left face, -n for the right.
  const out = face.side === 'left' ? 1 : -1;
  const { oL, oR } = wallFaceOffsets(wall);
  const faceO = face.side === 'left' ? oL : oR;
  const backO = face.side === 'left' ? oR : oL;
  const at = (o: number): Point => ({ x: start.x + dir.x * s + n.x * o, y: start.y + dir.y * s + n.y * o });
  // Each region by its distance out from the face (q0 nearer the face, q1 further), then turned to detail x below.
  const found: { objectId: string; kind: ElevationCutRegion['kind']; q0: number; q1: number; y0: number; y1: number }[] = [];

  // The wall: EZD-811's cut of the perpendicular plan line from 1" in front of the face to 1" behind the back.
  const MARGIN = 1;
  const openings = objects.filter((o): o is Of<'opening'> => o.type === 'opening');
  for (const r of sectionCut(
    { a: at(faceO + out * MARGIN), b: at(backO - out * MARGIN) },
    w.level,
    [{ id: wall.id, data: w }],
    openings.map((o) => ({ id: o.id, data: o.data })),
  ))
    found.push({ objectId: wall.id, kind: 'wall_layer', q0: MARGIN - r.b.x, q1: MARGIN - r.a.x, y0: r.a.y, y1: r.b.y });

  // The boxes of the runs on this face whose width holds `s`.
  let counterOn: number | null = null;
  // How far out from the face the base boxes cut here reach (0 with none).
  let baseDepth = 0;
  for (const run of objects) {
    if (run.type !== 'cabinet_run' || lower(run.data.level) !== lower(w.level)) continue;
    const host = run.data.geometry.hostWallId;
    if (host === null || lower(host) !== lower(wall.id)) continue;
    const layout = cabinetRunLayout(run, objects);
    if (layout.face === null || layout.face.side !== face.side) continue;
    const x = layout.face.offset + layout.face.along * s;
    for (const slot of [...layout.base, ...layout.upper]) {
      if (slot.kind !== 'box' || x < slot.x - tol || x >= slot.x + slot.width - tol) continue;
      const y0 = slot.row === 'base' ? 0 : slot.bottom;
      found.push({ objectId: slot.id, kind: 'cabinet_box', q0: 0, q1: slot.depth, y0, y1: slot.top });
      if (slot.row === 'base') baseDepth = Math.max(baseDepth, slot.depth);
      if (slot.row === 'base' && slot.boxType !== 'tall') counterOn = Math.max(counterOn ?? 0, slot.top);
    }
  }

  // The countertop pieces of the floor along the plan line out from the face (as far as any piece could reach).
  const pieces = objects.filter(
    (o): o is Of<'countertop_piece'> =>
      o.type === 'countertop_piece' && lower(o.data.level) === lower(w.level) && o.data.status !== 'demo',
  );
  if (pieces.length > 0) {
    let reach = 0;
    for (const p of pieces)
      for (const v of p.data.geometry.outline) reach = Math.max(reach, Math.hypot(v.x - at(faceO).x, v.y - at(faceO).y));
    // The line starts 1" behind the face, so a piece whose back edge lies on the face (or a hair behind it, by
    // rounding on an angled wall) is still crossed on both edges; distances are then taken from the face.
    const from = at(faceO - out * MARGIN);
    const to = at(faceO + out * (reach + MARGIN));
    const length = reach + 2 * MARGIN;
    const bottom = counterOn ?? CABINET_BASE_HEIGHT;
    for (const p of pieces)
      for (const [t0, t1] of insideSpans(from, to, p.data.geometry.outline)) {
        // Only a countertop of this face: one that starts at the wall face or over the base boxes cut here. A piece
        // out in the room past a gap (an island's, the opposite wall's) is not on this elevation.
        const q0 = Math.max(0, t0 * length - MARGIN);
        const q1 = t1 * length - MARGIN;
        if (q1 <= tol || q0 > baseDepth + COUNTERTOP_FACE_GAP_IN) continue;
        found.push({
          objectId: p.id,
          kind: 'countertop',
          q0,
          q1,
          y0: bottom,
          y1: bottom + p.data.attributes.thickness,
        });
      }
  }

  if (found.length === 0) return [];
  // Detail x runs from the room side: 0 at the front of the frontmost region, toward the wall.
  const front = Math.max(...found.map((f) => f.q1));
  return found
    .map((f) => ({
      objectId: f.objectId,
      kind: f.kind,
      a: { x: front - f.q1, y: f.y0 },
      b: { x: front - f.q0, y: f.y1 },
    }))
    .sort((p, q) => p.a.x - q.a.x || p.a.y - q.a.y);
}
