// EZD-2155 (S04 States "Empty wall: no boxes; prompt 'Drag boxes or Auto-fill run'"; S04 Controls "Library row ... |
// Drag onto plan strip or elevation to insert a box", "Auto-fill run | Fills the selected wall run with real boxes in
// 3" increments plus fillers at walls and appliances; shows result for confirmation"; AC-EZD-2155-1, -2, -3;
// vault/build/assumptions/EZD-2155.md): the first cabinet run on a wall, as model changes. Pure: no React, no DOM.
// A new run is an empty run on one face of the wall; the box dropped and the Auto-fill result are then made by the
// same builders an existing run uses (cabinetLibraryInsertChanges, cabinetAutoFillChanges), so each start is one
// `applyEdit`: one undo step removes the run and every box in it.
import {
  CURRENT_SCHEMA_VERSION,
  SNAP_CAPTURE_PX,
  insidePolygon,
  wallFaceOffsets,
  wallLength,
  type CabinetAutoFill,
  type CabinetRun,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { Change } from '../model/patches';
import { idKey } from '../shared/ids';
import type { LibraryRow } from './cabinet-library';
import { cabinetAutoFillChanges, cabinetLibraryInsertChanges, cabinetView } from './cabinet-view';

type Wall = Extract<ModelObject, { type: 'wall' }>;
export type CabinetStartSide = 'left' | 'right';

// What the empty screen reads from the plan under it (editor/features/cabinets.tsx gives it): the model point under
// a pointer, the plan's zoom, and the plan's selection (the wall Auto-fill fills).
export type CabinetPlanTarget = {
  // The plan's model point at a pointer position (client px); null while the plan is not there.
  pointAt(clientX: number, clientY: number): Point | null;
  pixelsPerInch(): number;
  selectedIds(): readonly string[];
  subscribe(listener: () => void): () => void;
  select(ids: readonly string[]): void;
};

// How near a wall a click (to select it) has to land, in screen px: the plan's own snap capture (10 px).
export const START_CAPTURE_PX = SNAP_CAPTURE_PX;
// How far past the wall's face each side is probed for a room.
const ROOM_PROBE = 6;
const SIXTEENTH = 16;

const wallOf = (objects: readonly ModelObject[], wallId: string): Wall | null => {
  const key = idKey(wallId);
  const o = objects.find((x) => x.type === 'wall' && idKey(x.id) === key);
  return o !== undefined && o.type === 'wall' ? o : null;
};

type Frame = { start: Point; d: Point; left: Point; length: number; oL: number; oR: number };

function frameOf(wall: Wall): Frame | null {
  const { start, end } = wall.data.geometry;
  const length = wallLength(wall.data.geometry);
  if (!(length > 0)) return null;
  const d = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  return { start, d, left: { x: -d.y, y: d.x }, length, ...wallFaceOffsets(wall) };
}

// The wall on the floor nearest `at`, when `at` is no more than `reach` inches off its body; null when none is.
// `floorId` null reads every floor.
export function cabinetStartWallAt(
  objects: readonly ModelObject[],
  floorId: string | null,
  at: Point,
  reach: number,
): string | null {
  const want = floorId === null ? null : idKey(floorId);
  let best: { id: string; off: number } | null = null;
  for (const o of objects) {
    if (o.type !== 'wall' || (want !== null && idKey(o.data.level) !== want)) continue;
    const f = frameOf(o);
    if (f === null) continue;
    const rel = { x: at.x - f.start.x, y: at.y - f.start.y };
    const along = rel.x * f.d.x + rel.y * f.d.y;
    const across = rel.x * f.left.x + rel.y * f.left.y;
    // Off the body: past an end along the wall, and past a face across it.
    const past = Math.max(0, -along, along - f.length);
    const side = Math.max(0, across - f.oL, f.oR - across);
    const off = Math.hypot(past, side);
    if (off > reach || (best !== null && off >= best.off)) continue;
    best = { id: o.id, off };
  }
  return best?.id ?? null;
}

// The face of the wall a new run stands against when no pointer says which: the face a room lies on; with a room on
// both sides or on neither, the face on the wall's own line (the face the wall was drawn along).
export function cabinetStartSide(objects: readonly ModelObject[], wall: Wall): CabinetStartSide {
  const fallback: CabinetStartSide = wall.data.attributes.thicknessSide === 'left' ? 'right' : 'left';
  const f = frameOf(wall);
  if (f === null) return fallback;
  const level = idKey(wall.data.level);
  const probe = (across: number): boolean => {
    const p = {
      x: f.start.x + f.d.x * (f.length / 2) + f.left.x * across,
      y: f.start.y + f.d.y * (f.length / 2) + f.left.y * across,
    };
    return objects.some(
      (o) => o.type === 'room' && idKey(o.data.level) === level && insidePolygon(o.data.geometry.boundary, p),
    );
  };
  const onLeft = probe(f.oL + ROOM_PROBE);
  const onRight = probe(f.oR - ROOM_PROBE);
  return onLeft === onRight ? fallback : onLeft ? 'left' : 'right';
}

// The side of the wall `at` is on; inside the wall's body, the side cabinetStartSide gives.
export function cabinetStartSideAt(
  objects: readonly ModelObject[],
  wall: Wall,
  at: Point,
): CabinetStartSide {
  const f = frameOf(wall);
  if (f === null) return cabinetStartSide(objects, wall);
  const across = (at.x - f.start.x) * f.left.x + (at.y - f.start.y) * f.left.y;
  if (across > f.oL) return 'left';
  if (across < f.oR) return 'right';
  return cabinetStartSide(objects, wall);
}

// The run's left end at the face and its direction (schema/cabinet.ts "start is the run's left end at the wall
// face"): on the left face the run goes the way the wall was drawn, from the wall's start; on the right face the
// other way, from the wall's end (the same wall seen from its other side).
function faceLine(f: Frame, side: CabinetStartSide): { start: Point; axis: Point } {
  if (side === 'left') {
    return { start: { x: f.start.x + f.left.x * f.oL, y: f.start.y + f.left.y * f.oL }, axis: f.d };
  }
  return {
    start: {
      x: f.start.x + f.d.x * f.length + f.left.x * f.oR,
      y: f.start.y + f.d.y * f.length + f.left.y * f.oR,
    },
    axis: { x: -f.d.x, y: -f.d.y },
  };
}

// An empty run named `name` on one face of the wall, starting `along` inches from the face's left end.
function emptyRun(
  wall: Wall,
  f: Frame,
  side: CabinetStartSide,
  along: number,
  runId: string,
  name: string,
): CabinetRun {
  const { start, axis } = faceLine(f, side);
  return {
    id: runId,
    type: 'cabinet_run',
    data: {
      geometry: {
        hostWallId: wall.id,
        start: { x: start.x + axis.x * along, y: start.y + axis.y * along },
        axis,
      },
      level: wall.data.level,
      attributes: { name, base: [], upper: [] },
    },
  };
}

const runChange = (run: CabinetRun): Change => ({
  id: run.id,
  value: {
    type: run.type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: run.data as unknown as Record<string, unknown>,
  },
});

export type CabinetStartDrop = {
  wallId: string;
  // Where the row was let go, in model inches.
  at: Point;
  row: LibraryRow;
  width: number;
  runId: string;
  boxId: string;
  name: string;
  catalogItemId: string | null;
};

// AC-EZD-2155-1: a library row dropped by a wall with no run: a run on the face the drop is on, holding that one
// member with its middle at the drop, kept within the wall's length and placed to 1/16" (Q-0207). Empty when the
// wall is not in the model.
export function cabinetStartDropChanges(objects: readonly ModelObject[], drop: CabinetStartDrop): Change[] {
  const run = cabinetStartRunAt(objects, drop);
  const view = run === null ? null : cabinetView([...objects, run], run.data.level, run.id);
  if (view === null) return [];
  // The member and the run listing it (the run's change carries the whole new run).
  return cabinetLibraryInsertChanges(view, drop.row, drop.width, 0, drop.boxId, drop.catalogItemId);
}

// EZD-2178: the empty run a drop `width` wide by a wall starts: on the face the drop is on, its middle at the drop,
// kept within the wall's length and placed to 1/16" (Q-0207). Null when the wall is not in the model. A library row
// (above) and a saved group (lazy/cabinet-run/cabinet-groups.ts) both start their run here.
export function cabinetStartRunAt(
  objects: readonly ModelObject[],
  drop: { wallId: string; at: Point; width: number; runId: string; name: string },
): CabinetRun | null {
  const wall = wallOf(objects, drop.wallId);
  const f = wall === null ? null : frameOf(wall);
  if (wall === null || f === null) return null;
  const side = cabinetStartSideAt(objects, wall, drop.at);
  const { start, axis } = faceLine(f, side);
  const u = (drop.at.x - start.x) * axis.x + (drop.at.y - start.y) * axis.y;
  const left = Math.round((u - drop.width / 2) * SIXTEENTH) / SIXTEENTH;
  const along = Math.min(Math.max(left, 0), Math.max(0, f.length - drop.width));
  return emptyRun(wall, f, side, along, drop.runId, drop.name);
}

export type CabinetStartFill = {
  wallId: string;
  increment: number;
  runId: string;
  name: string;
  newId: () => string;
};

// AC-EZD-2155-2: Auto-fill on a wall with no run: an empty run on the wall's room face, filled by the Auto-fill an
// existing run uses (around openings and appliances already placed). `fill` is null, and there are no changes, when
// the wall is not in the model or has no free stretch.
export function cabinetStartAutoFillChanges(
  objects: readonly ModelObject[],
  input: CabinetStartFill,
): { changes: Change[]; fill: CabinetAutoFill | null } {
  const wall = wallOf(objects, input.wallId);
  const f = wall === null ? null : frameOf(wall);
  if (wall === null || f === null) return { changes: [], fill: null };
  const run = emptyRun(wall, f, cabinetStartSide(objects, wall), 0, input.runId, input.name);
  const withRun = [...objects, run];
  const view = cabinetView(withRun, wall.data.level, run.id);
  if (view === null) return { changes: [], fill: null };
  const r = cabinetAutoFillChanges(view, withRun, input.increment, input.newId);
  // A fill that makes nothing (a wall too short for any box or filler) starts no run.
  if (r.fill === null || r.fill.slots.length === 0) return { changes: [], fill: null };
  return r.changes.some((c) => c.id === run.id) ? r : { changes: [...r.changes, runChange(run)], fill: r.fill };
}

// The one wall among the plan's selected ids, on the floor; null with none or more than one.
export function cabinetStartSelectedWall(
  objects: readonly ModelObject[],
  floorId: string | null,
  ids: readonly string[],
): string | null {
  const want = floorId === null ? null : idKey(floorId);
  const walls = ids
    .map((id) => wallOf(objects, id))
    .filter((w): w is Wall => w !== null && (want === null || idKey(w.data.level) === want));
  return walls.length === 1 ? walls[0]!.id : null;
}

// How many runs the model holds, for the new run's name ("Run 1", "Run 2").
export const cabinetRunCount = (objects: readonly ModelObject[]): number =>
  objects.filter((o) => o.type === 'cabinet_run').length;

export type CabinetStartTap = {
  wallId: string;
  row: LibraryRow;
  width: number;
  runId: string;
  boxId: string;
  name: string;
  catalogItemId: string | null;
};

// EZD-2173 (audit 2026-12-17 N5; AC-EZD-2173-1; vault/build/assumptions/EZD-2173.md): a tap, Enter or Space on a
// library row with a wall selected and no run starts a run on that wall, as a drop on it does: on the face a room lies
// on (cabinetStartSide, the face Auto-fill fills), holding that one member at the face's left end. No pointer says
// where along the wall, so the box stands where a run starts. Empty when the wall is not in the model.
export function cabinetStartTapChanges(objects: readonly ModelObject[], tap: CabinetStartTap): Change[] {
  const wall = wallOf(objects, tap.wallId);
  const f = wall === null ? null : frameOf(wall);
  if (wall === null || f === null) return [];
  const run = emptyRun(wall, f, cabinetStartSide(objects, wall), 0, tap.runId, tap.name);
  const view = cabinetView([...objects, run], run.data.level, run.id);
  if (view === null) return [];
  return cabinetLibraryInsertChanges(view, tap.row, tap.width, 0, tap.boxId, tap.catalogItemId);
}
